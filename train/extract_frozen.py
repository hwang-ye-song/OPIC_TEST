"""고정된(학습하지 않은) 음성 인코더로 답변 전체를 30초 조각마다 벡터로 저장한다. 화자 모델의 음성 재료.

- Whisper large-v3-turbo 인코더 마지막 층 평균 (1280)
- WavLM-base-plus 4·8·12층 평균을 이어 붙인 것 (2304)
조각은 앞에서부터 30초씩, 마지막 조각이 2초보다 짧으면 버린다(전체가 짧으면 그대로 한 조각).
2,000문항씩 나눠 저장해서 꺼졌다 켜져도 끝난 묶음은 건너뛴다.

python train/extract_frozen.py --data "D:/Desktop/OPIC/정리" --out train/out/frozen [--limit 100]
"""
import argparse
import os
import time

import numpy as np
import soundfile as sf
import torch
from torch.utils.data import DataLoader, Dataset
from transformers import AutoModel, WhisperModel

from common import OUT, SR, keep_awake, read_csv
from model import WhisperMel

CH = 30 * SR
LAYERS = (4, 8, 12)


def split_chunks(x):
    x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
    chunks = [x[s:s + CH] for s in range(0, max(len(x), 1), CH)]
    if len(chunks) > 1 and len(chunks[-1]) < 2 * SR:
        chunks = chunks[:-1]
    return chunks


class Whole(Dataset):
    def __init__(self, paths):
        self.paths = paths

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, i):
        x, sr = sf.read(self.paths[i], dtype="float32")
        if x.ndim > 1:
            x = x.mean(1)
        return i, split_chunks(x)


@torch.no_grad()
def encode(chunks, wh, mel, wl, full=False):
    """full: WavLM 에 항상 30초로 채워 넣는다. 뽑을 때는 거의 모든 묶음에 30초 조각이 있어 30초로 채워졌으므로,
    답변 하나씩 처리하는 serve.py 는 이렇게 해야 같은 값이 나온다 (group norm 이 채운 구간까지 본다)."""
    lens = torch.tensor([len(c) for c in chunks])
    x = torch.zeros(len(chunks), CH)
    for j, c in enumerate(chunks):
        x[j, :len(c)] = torch.as_tensor(c)
    x = x.cuda()
    if wh is None:
        a = torch.zeros(len(chunks), 0, device=x.device)
    else:  # Whisper: 30초 mel, 한 칸 20ms
        h = wh(mel(x).half()).last_hidden_state.float()
        n = (lens // 320).clamp(1, h.shape[1]).cuda()
        m = (torch.arange(h.shape[1], device=h.device)[None] < n[:, None]).unsqueeze(-1).float()
        a = (h * m).sum(1) / m.sum(1)
    # WavLM: 실제 길이만큼만 (채운 0 은 넣지 않으려고 길이별로 묶음 안에서 마스크)
    L = CH if full else int(lens.max())
    with torch.autocast("cuda", dtype=torch.float16):
        hs = wl(x[:, :L], output_hidden_states=True).hidden_states
    f = wl._get_feat_extract_output_lengths(lens).clamp(1).cuda()
    m2 = (torch.arange(hs[0].shape[1], device=x.device)[None] < f[:, None]).unsqueeze(-1).float()
    b = torch.cat([(hs[k].float() * m2).sum(1) / m2.sum(1) for k in LAYERS], 1)
    return a.half().cpu().numpy(), b.half().cpu().numpy()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--out", default=str(OUT / "frozen"))
    ap.add_argument("--shard", type=int, default=2000)
    ap.add_argument("--chunks", type=int, default=12, help="한 번에 GPU 에 넣는 조각 수")
    ap.add_argument("--limit", type=int, default=0, help="속도 측정용: 앞 n 문항만")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--no-whisper", action="store_true", help="WavLM 만 (Whisper large 인코더가 느려서)")
    a = ap.parse_args()
    keep_awake()
    os.makedirs(a.out, exist_ok=True)
    rows = read_csv(a.split)
    if a.limit:
        rows = rows[:a.limit]
    wh = mel = None
    if not a.no_whisper:
        wh = WhisperModel.from_pretrained("openai/whisper-large-v3-turbo", dtype=torch.float16).encoder.cuda().eval()
        mel = WhisperMel(wh.config.num_mel_bins).cuda()
    wl = AutoModel.from_pretrained("microsoft/wavlm-base-plus").cuda().eval()

    for s0 in range(0, len(rows), a.shard):
        path = os.path.join(a.out, f"{'limit_' if a.limit else ''}{s0 // a.shard:03d}.npz")
        if os.path.exists(path):
            continue
        part = rows[s0:s0 + a.shard]
        ds = Whole([os.path.join(a.data, r["wav_path"]) for r in part])
        dl = DataLoader(ds, batch_size=None, num_workers=a.workers, prefetch_factor=8 if a.workers else None)
        t0, A, B, counts, buf = time.perf_counter(), [], [], np.zeros(len(part), np.int32), []
        res = {}

        def flush():
            if not buf:
                return
            a_, b_ = encode([c for _, c in buf], wh, mel, wl)
            for k, (i, _) in enumerate(buf):
                res.setdefault(i, []).append((a_[k], b_[k]))
            buf.clear()

        for i, chunks in dl:
            for c in chunks:
                buf.append((i, c))
                if len(buf) >= a.chunks:
                    flush()
        flush()
        for i in range(len(part)):
            counts[i] = len(res[i])
            A += [v[0] for v in res[i]]
            B += [v[1] for v in res[i]]
        np.savez(path + ".tmp.npz", wav_path=np.array([r["wav_path"] for r in part]), counts=counts,
                 whisper=np.stack(A), wavlm=np.stack(B))
        os.replace(path + ".tmp.npz", path)
        dt = time.perf_counter() - t0
        print(f"묶음 {s0 // a.shard}: 문항 {len(part)} 조각 {counts.sum()} | {dt:.0f}초 (문항당 {dt / len(part):.3f}초) "
              f"| 남은 문항 {len(rows) - s0 - len(part)} 약 {(len(rows) - s0 - len(part)) * dt / len(part) / 3600:.1f}시간", flush=True)


if __name__ == "__main__":
    main()
