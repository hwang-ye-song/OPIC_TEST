"""Whisper 로 음성을 받아써 csv(wav_path,text)로 저장한다. 중간에 꺼져도 같은 명령으로 이어서 한다.

python train/transcribe.py --data "D:/Desktop/OPIC/정리" --sets val test --out train/out/asr.csv
"""
import argparse
import csv
import os
import time

import soundfile as sf
import torch
from torch.utils.data import DataLoader, Dataset
from transformers import WhisperForConditionalGeneration, WhisperProcessor

from common import OUT, SR, keep_awake, read_csv

CHUNK = 30 * SR


class Chunks(Dataset):
    """음성을 겹치지 않는 30초 조각으로 나눈다. 0.5초보다 짧은 끝 조각은 버린다."""

    def __init__(self, rows, data):
        self.items = []
        for i, r in enumerate(rows):
            n = int(float(r["seconds"]) * SR)
            starts = [s for s in range(0, n, CHUNK) if n - s >= SR // 2] or [0]
            self.items += [(i, os.path.join(data, r["wav_path"]), s, k == len(starts) - 1) for k, s in enumerate(starts)]

    def __len__(self):
        return len(self.items)

    def __getitem__(self, k):
        i, path, start, last = self.items[k]
        x, _ = sf.read(path, start=start, frames=CHUNK, dtype="float32")
        return i, x, last


class Collate:  # Windows 워커로 넘기려면 모듈 수준에 있어야 한다
    def __init__(self, extractor):
        self.extractor = extractor

    def __call__(self, b):
        x = self.extractor([v[1] for v in b], sampling_rate=SR, return_tensors="pt").input_features
        return [v[0] for v in b], x, [v[2] for v in b]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--sets", nargs="+", default=["val", "test"])
    ap.add_argument("--out", default=str(OUT / "asr.csv"))
    ap.add_argument("--model", default="openai/whisper-large-v3-turbo")
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    keep_awake()
    torch.cuda.set_per_process_memory_fraction(0.93)

    done = {r["wav_path"] for r in read_csv(a.out)} if os.path.exists(a.out) else set()
    order = {s: k for k, s in enumerate(a.sets)}
    rows = sorted((r for r in read_csv(a.split) if r["split"] in order), key=lambda r: order[r["split"]])
    rows = [r for r in rows if r["wav_path"] not in done][: a.limit or None]
    total = sum(float(r["seconds"]) for r in rows)
    print(f"이미 끝난 {len(done)}개를 빼고 {len(rows)}개, {total / 3600:.1f}시간", flush=True)

    proc = WhisperProcessor.from_pretrained(a.model)
    model = WhisperForConditionalGeneration.from_pretrained(a.model, dtype=torch.float16).cuda().eval()

    loader = DataLoader(Chunks(rows, a.data), batch_size=a.batch, num_workers=2, collate_fn=Collate(proc.feature_extractor), pin_memory=True)
    texts, seconds, t0, said = {}, 0.0, time.perf_counter(), 0
    new = not os.path.exists(a.out)
    with open(a.out, "a", encoding="utf-8" if not new else "utf-8-sig", newline="") as f, torch.inference_mode():
        w = csv.writer(f)
        if new:
            w.writerow(["wav_path", "text"])
        for idx, x, last in loader:
            ids = model.generate(x.cuda(non_blocking=True).half(), language="en", task="transcribe", max_new_tokens=200, num_beams=1)
            for i, t, end in zip(idx, proc.batch_decode(ids, skip_special_tokens=True), last):
                texts.setdefault(i, []).append(t.strip())
                if end:  # 조각은 순서대로 오므로 마지막 조각이 나오면 한 음성이 끝난다
                    w.writerow([rows[i]["wav_path"], " ".join(texts.pop(i))])
                    seconds += float(rows[i]["seconds"])
            f.flush()
            if time.perf_counter() - t0 > said + 60:
                said = time.perf_counter() - t0
                print(f"{seconds / total:.1%} | 실시간의 {seconds / said:.0f}배 | 남은 시간 {(total - seconds) / max(seconds, 1) * said / 60:.0f}분", flush=True)
    print(f"완료: {len(rows)}개, {(time.perf_counter() - t0) / 60:.1f}분", flush=True)


if __name__ == "__main__":
    main()
