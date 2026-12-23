"""wav2vec2·WavLM + 4개 점수 회귀 헤드, 데이터셋, 추론."""
import os
import time

import numpy as np
import torch
from torch import nn
from torch.utils.data import DataLoader, Dataset
from transformers import AutoConfig, AutoModel, WhisperConfig, WhisperFeatureExtractor, WhisperModel

from common import DIMS, SR, crop_starts, load_crop, targets


class WhisperMel(nn.Module):
    """Whisper 입력(30초 log-mel)을 GPU 에서 만든다. 입력은 load_crop 처럼 분산 1로 맞춘 음성."""

    def __init__(self, n_mels):
        super().__init__()
        fe = WhisperFeatureExtractor(feature_size=n_mels)
        self.register_buffer("filters", torch.from_numpy(fe.mel_filters).float(), persistent=False)
        self.register_buffer("window", torch.hann_window(400), persistent=False)

    def forward(self, x):
        x = nn.functional.pad(x.float() * 0.1, (0, max(0, 30 * SR - x.shape[1])))[:, : 30 * SR]  # 대화 음성의 보통 크기로
        spec = torch.stft(x, 400, 160, window=self.window, return_complex=True)[..., :-1].abs() ** 2
        mel = torch.clamp(self.filters.T @ spec, min=1e-10).log10()
        mel = torch.maximum(mel, mel.amax((1, 2), keepdim=True) - 8.0)
        return (mel + 4.0) / 4.0


class Scorer(nn.Module):
    def __init__(self, base="facebook/wav2vec2-base", mean=None, std=None, config=None, grad_ckpt=False):
        super().__init__()
        kind = (config or {}).get("model_type") or ("whisper" if "whisper" in base else None)
        self.whisper = kind == "whisper"
        if self.whisper:  # Whisper 는 인코더만 쓴다
            cfg = WhisperConfig(**{k: v for k, v in config.items() if k != "model_type"}) if config else None
            whole = WhisperModel(cfg) if cfg else WhisperModel.from_pretrained(base)
            self.encoder = whole.encoder
            self.mel = WhisperMel(self.encoder.config.num_mel_bins)
        elif config is None:
            self.encoder = AutoModel.from_pretrained(base, layerdrop=0.0)
        else:  # 체크포인트에서 복원할 때는 사전학습 가중치를 다시 받지 않는다
            config = dict(config)
            self.encoder = AutoModel.from_config(AutoConfig.for_model(config.pop("model_type"), **config))
        if not self.whisper:
            self.encoder.freeze_feature_encoder()
        if grad_ckpt:
            self.encoder.gradient_checkpointing_enable()
        h = self.encoder.config.hidden_size
        self.head = nn.Sequential(nn.Linear(h, 256), nn.GELU(), nn.Dropout(0.1), nn.Linear(256, len(DIMS)))
        self.register_buffer("mean", torch.as_tensor(mean if mean is not None else [3.0] * len(DIMS)).float())
        self.register_buffer("std", torch.as_tensor(std if std is not None else [1.0] * len(DIMS)).float())

    def forward(self, x, lengths):
        """표준화된 점수를 돌려준다. 실제 점수는 unscale() 로 바꾼다."""
        # wav2vec2-base 와 wavlm-base-plus 는 group norm 모델이라 attention_mask 없이 0으로 채운 입력을 쓰고, 평균만 실제 구간에서 낸다.
        if self.whisper:  # 30초로 채운 입력, 인코더 한 칸은 20ms (320샘플)
            h = self.encoder(self.mel(x).to(self.encoder.conv1.weight.dtype)).last_hidden_state
            frames = (lengths // 320).clamp(1, h.shape[1])
        else:
            h = self.encoder(x).last_hidden_state
            frames = self.encoder._get_feat_extract_output_lengths(lengths).clamp(1, h.shape[1])
        mask = (torch.arange(h.shape[1], device=h.device)[None] < frames[:, None]).unsqueeze(-1)
        pooled = (h.float() * mask).sum(1) / mask.sum(1)
        return self.head(pooled)

    def unscale(self, z):
        return z.float() * self.std + self.mean


class Clips(Dataset):
    """학습은 무작위 위치의 크롭 한 개, 평가는 음성마다 고르게 뽑은 크롭 여러 개."""

    def __init__(self, rows, data, crop_s=30.0, eval_crops=0, seed=0):
        self.paths = [os.path.join(data, r["wav_path"]) for r in rows]
        self.total = [int(float(r["seconds"]) * SR) for r in rows]
        self.y = targets(rows)
        self.crop = int(crop_s * SR)
        self.train = eval_crops == 0
        self.seed, self.epoch = seed, 0
        self.index = (
            [(i, None) for i in range(len(rows))]
            if self.train
            else [(i, s) for i in range(len(rows)) for s in crop_starts(self.total[i], self.crop, eval_crops)]
        )

    def __len__(self):
        return len(self.index)

    def __getitem__(self, key):
        # 학습 샘플러는 (번호, 에폭)을 준다. 크롭 위치가 에폭·번호로 정해져 이어서 학습해도 같은 크롭이 나온다.
        k, epoch = key if isinstance(key, tuple) else (key, 0)
        i, start = self.index[k]
        if start is None:
            room = max(0, self.total[i] - self.crop)
            start = int(np.random.default_rng((self.seed, epoch, i)).integers(room + 1))
        return torch.from_numpy(load_crop(self.paths[i], start, self.crop)), self.y[i], i


def collate(batch):
    lengths = torch.tensor([len(b[0]) for b in batch])
    # 학습 가능한 최소 길이(0.5초)보다 짧아지지 않게 채운다
    x = torch.zeros(len(batch), max(int(lengths.max()), SR // 2))
    for j, b in enumerate(batch):
        x[j, : len(b[0])] = b[0]
    return x, lengths, torch.from_numpy(np.stack([b[1] for b in batch])), torch.tensor([b[2] for b in batch])


class EpochBatches:
    """에폭마다 순서를 섞고, start 번째 배치부터 시작할 수 있는 배치 샘플러."""

    def __init__(self, n, batch, seed):
        self.n, self.batch, self.seed = n, batch, seed
        self.epoch, self.start = 0, 0

    def __len__(self):
        return self.n // self.batch - self.start

    def __iter__(self):
        epoch, start = self.epoch, self.start
        order = np.random.default_rng((self.seed, epoch)).permutation(self.n)
        for b in range(start, self.n // self.batch):
            yield [(int(k), epoch) for k in order[b * self.batch : (b + 1) * self.batch]]


def eval_loader(rows, data, crop_s, crops, batch, workers):
    ds = Clips(rows, data, crop_s, eval_crops=crops)
    # Windows 에서는 워커를 띄우는 데 1분 안팎이 걸려 에폭마다 새로 띄우지 않고 유지한다
    return DataLoader(
        ds, batch_size=batch, num_workers=workers, collate_fn=collate, pin_memory=True, persistent_workers=workers > 0
    )


@torch.no_grad()
def predict(model, loader, n, amp_dtype):
    """음성마다 크롭 예측을 평균 낸 점수 (n, 4)."""
    model.eval()
    total, count = np.zeros((n, len(DIMS))), np.zeros(n)
    t0 = time.perf_counter()
    for b, (x, lengths, _, idx) in enumerate(loader, 1):
        if b % 200 == 0:
            print(f"  평가 {b}/{len(loader)} 배치, {time.perf_counter() - t0:.0f}초", flush=True)
        with torch.autocast("cuda", dtype=amp_dtype):
            z = model(x.cuda(non_blocking=True), lengths.cuda(non_blocking=True))
        np.add.at(total, idx.numpy(), model.unscale(z).cpu().numpy())
        np.add.at(count, idx.numpy(), 1)
    if (count == 0).any():
        raise RuntimeError("예측이 없는 음성이 있어요.")
    return total / count[:, None]
