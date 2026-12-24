"""발음 점수 특징: 영어 글자 CTC 모델(wav2vec2-base-960h)로 받아쓴 문장이 소리와 얼마나 맞는지 잰다.
중간에 꺼져도 같은 명령으로 이어서 한다. 음성은 이 PC 밖으로 나가지 않는다 (모델만 내려받음).

python train/gop.py --data "D:/Desktop/OPIC/정리" --asr train/out/asr.csv --out train/out/gop.csv

특징 (문항마다):
  gop        (받아쓴 문장의 로그확률 - 가장 좋은 경로의 로그확률) / 글자 수. 0 에 가까울수록 발음이 문장과 잘 맞는다
  lp_char    받아쓴 문장의 로그확률 / 글자 수
  conf       말한 구간(빈칸이 아닌 프레임)의 평균 최고 확률
  wer        CTC 모델이 그대로 받아쓴 결과와 Whisper 받아쓰기의 단어 오류율 (1 로 자름)
"""
import argparse
import csv
import os
import re
import time

import numpy as np
import soundfile as sf
import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset
from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor

from common import OUT, SR, keep_awake, read_csv

COLS = ["gop", "lp_char", "conf", "wer"]
PIECE = 60 * SR  # 한 번에 넣는 길이


class Wavs(Dataset):
    def __init__(self, rows, data):
        self.rows, self.data = rows, data

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        x, sr = sf.read(os.path.join(self.data, self.rows[i]["wav_path"]), dtype="float32", always_2d=True)
        x = x.mean(1)
        x = (x - x.mean()) / (x.std() + 1e-7)
        return i, torch.from_numpy(x)


def wer(ref, hyp):
    r, h = ref.split(), hyp.split()
    if not r:
        return 1.0
    d = np.arange(len(h) + 1)
    for i in range(1, len(r) + 1):
        prev, d[0] = d.copy(), i
        for j in range(1, len(h) + 1):
            d[j] = min(prev[j] + 1, d[j - 1] + 1, prev[j - 1] + (r[i - 1] != h[j - 1]))
    return min(1.0, d[-1] / len(r))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--asr", required=True)
    ap.add_argument("--out", default=str(OUT / "gop.csv"))
    ap.add_argument("--model", default="facebook/wav2vec2-base-960h")
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    keep_awake()
    text = {r["wav_path"]: r["text"] for r in read_csv(a.asr)}
    done = {r["wav_path"] for r in read_csv(a.out)} if os.path.exists(a.out) else set()
    rows = [r for r in read_csv(a.split) if r["wav_path"] in text and r["wav_path"] not in done][: a.limit or None]
    print(f"이미 끝난 {len(done)}개를 빼고 {len(rows)}개", flush=True)

    proc = Wav2Vec2Processor.from_pretrained(a.model)
    model = Wav2Vec2ForCTC.from_pretrained(a.model).cuda().eval().half()
    vocab = proc.tokenizer.get_vocab()
    blank = proc.tokenizer.pad_token_id
    loader = DataLoader(Wavs(rows, a.data), batch_size=None, num_workers=4, prefetch_factor=4)

    new = not os.path.exists(a.out)
    t0 = time.perf_counter()
    with open(a.out, "a", encoding="utf-8", newline="") as f, torch.inference_mode():
        w = csv.writer(f)
        if new:
            w.writerow(["wav_path"] + COLS)
        for k, (i, x) in enumerate(loader):
            r = rows[i]
            lp = torch.cat([model(x[s:s + PIECE][None].cuda().half()).logits[0].float().log_softmax(-1)
                            for s in range(0, len(x), PIECE) if len(x) - s >= SR // 4] or
                           [model(F.pad(x, (0, SR))[None].cuda().half()).logits[0].float().log_softmax(-1)])
            ref = re.sub(r"[^A-Z' ]", "", text[r["wav_path"]].upper().replace("-", " "))
            ref = " ".join(ref.split())
            ids = [vocab["|" if c == " " else c] for c in ref if ("|" if c == " " else c) in vocab]
            T = lp.shape[0]
            best = lp.max(-1)
            hyp = proc.decode(best.indices.cpu().numpy())
            speech = best.indices != blank
            conf = best.values[speech].exp().mean().item() if speech.any() else 0.0
            if ids and len(ids) <= T:
                nll = F.ctc_loss(lp[:, None], torch.tensor([ids]).cuda(), torch.tensor([T]), torch.tensor([len(ids)]),
                                 blank=blank, reduction="sum", zero_infinity=True).item()
                lpc = -nll / len(ids)
                gop = (-nll - best.values.sum().item()) / len(ids)
            else:
                lpc, gop = -10.0, -10.0
            w.writerow([r["wav_path"]] + [f"{v:.4f}" for v in (max(gop, -10), max(lpc, -10), conf, wer(ref, hyp))])
            if (k + 1) % 2000 == 0:
                f.flush()
                el = time.perf_counter() - t0
                print(f"{k + 1}/{len(rows)} | 문항당 {el / (k + 1):.3f}초 | 남은 {(len(rows) - k - 1) * el / (k + 1) / 3600:.1f}시간", flush=True)
    print(f"끝 {time.perf_counter() - t0:.0f}초", flush=True)


if __name__ == "__main__":
    main()
