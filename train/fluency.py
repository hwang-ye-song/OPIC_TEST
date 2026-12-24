"""음성 에너지로 말한 구간과 쉰 구간을 나눠 유창성 특징을 csv 로 저장한다 (GPU 를 쓰지 않음).

python train/fluency.py --data "D:/Desktop/OPIC/정리" --asr train/out/asr.csv --out train/out/fluency.csv

특징 (문항마다):
  speech_ratio   말한 시간 / 전체 시간
  pauses_pm      0.25초 이상 쉰 횟수 (말한 1분당)
  long_pm        1초 이상 쉰 횟수 (말한 1분당)
  pause_mean     쉰 구간 평균 길이 (초)
  run_mean       쉬지 않고 이어 말한 구간 평균 길이 (초)
  artic_rate     받아쓴 단어 수 / 말한 시간 (초당 단어)
  lead_silence   답을 시작하기까지 걸린 시간 (초)
  energy_std     말한 구간의 음량 변화 (dB 표준편차)
"""
import argparse
import csv
import os
import time
from multiprocessing import Pool

import numpy as np
import soundfile as sf

from common import OUT, read_csv

HOP, WIN = 0.01, 0.025
COLS = ["speech_ratio", "pauses_pm", "long_pm", "pause_mean", "run_mean", "artic_rate", "lead_silence", "energy_std"]


def runs(b):
    """불리언 배열에서 True 가 이어진 구간들의 (시작, 길이)."""
    d = np.diff(np.concatenate([[0], b.astype(np.int8), [0]]))
    s, e = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
    return s, e - s


def one(job):
    path, words = job
    x, sr = sf.read(path, dtype="float32", always_2d=True)
    x = x.mean(1)
    hop, win = int(sr * HOP), int(sr * WIN)
    n = max(1, (len(x) - win) // hop + 1)
    idx = np.arange(win)[None, :] + hop * np.arange(n)[:, None]
    fr = x[np.minimum(idx, len(x) - 1)]
    db = 10 * np.log10((fr ** 2).mean(1) + 1e-10)
    thr = max(np.percentile(db, 95) - 30, -60)  # 큰 소리 기준 30dB 아래는 쉰 것으로
    sp = db > thr
    s, l = runs(sp)  # 0.1초 미만의 말 조각(잡음)은 버리고, 0.25초 미만의 쉼은 말로 메운다
    for a, k in zip(s, l):
        if k < 10:
            sp[a:a + k] = False
    s, l = runs(~sp)
    for a, k in zip(s, l):
        if k < 25 and a > 0 and a + k < n:
            sp[a:a + k] = True
    total, speech = n * HOP, sp.sum() * HOP
    if speech < 0.5:
        return [0, 0, 0, 0, 0, 0, total, 0]
    first, last = np.flatnonzero(sp)[[0, -1]]
    inner = ~sp[first:last + 1]
    ps, pl = runs(inner)
    rs, rl = runs(sp)
    pause = pl * HOP
    m = speech / 60
    return [speech / total, len(pause) / m, (pause >= 1.0).sum() / m, pause.mean() if len(pause) else 0.0,
            rl.mean() * HOP, words / speech, first * HOP, db[sp].std()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--asr", required=True)
    ap.add_argument("--out", default=str(OUT / "fluency.csv"))
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    words = {r["wav_path"]: len(r["text"].split()) for r in read_csv(a.asr)}
    rows = [r for r in read_csv(a.split) if r["wav_path"] in words][: a.limit or None]
    jobs = [(os.path.join(a.data, r["wav_path"]), words[r["wav_path"]]) for r in rows]
    t0 = time.perf_counter()
    with Pool(a.workers) as pool:
        feats = pool.map(one, jobs, chunksize=64)
    tmp = a.out + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["wav_path"] + COLS)
        for r, v in zip(rows, feats):
            w.writerow([r["wav_path"]] + [f"{float(t):.4f}" for t in v])
    os.replace(tmp, a.out)
    F = np.array(feats)
    print(f"{len(rows)}문항 {time.perf_counter() - t0:.0f}초")
    for c, m, s in zip(COLS, F.mean(0), F.std(0)):
        print(f"  {c:13} 평균 {m:7.3f}  표준편차 {s:7.3f}")


if __name__ == "__main__":
    main()
