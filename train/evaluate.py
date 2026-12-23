"""best.pt 를 테스트셋에서 재고 리포트를 쓴다. Gemini 표본 250문항 결과도 따로 낸다.

python train/evaluate.py --data "D:/Desktop/OPIC/정리" --run full
"""
import argparse

import torch

from common import OUT, keep_awake, read_csv, report, save_predictions
from model import Scorer, eval_loader, predict


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--run", required=True)
    ap.add_argument("--set", choices=["val", "test"], default="test")
    ap.add_argument("--crops", type=int, default=3)
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()

    keep_awake()
    torch.cuda.set_per_process_memory_fraction(0.93)  # 캐시가 쌓여 RAM 으로 넘치기 전에 비우게 한다
    out = OUT / a.run
    ck = torch.load(out / "best.pt", map_location="cpu", weights_only=False)
    model = Scorer(config=ck["config"])
    model.load_state_dict(ck["model"])
    model.cuda()
    rows = [r for r in read_csv(a.split) if r["split"] == a.set]
    amp = torch.bfloat16 if model.whisper else torch.float16  # Whisper 는 fp16 에서 값이 넘친다
    pred = predict(model, eval_loader(rows, a.data, ck["crop"], a.crops, a.batch, a.workers), len(rows), amp)
    save_predictions(out / f"{a.set}_predictions.csv", rows, pred)
    print(report(f"{a.run} {a.set} (에폭 {ck['epoch']}, 음성당 최대 {a.crops}개 크롭 평균)", rows, pred, out / f"{a.set}_report.md"))


if __name__ == "__main__":
    main()
