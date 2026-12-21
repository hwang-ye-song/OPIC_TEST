"""best.pt 를 테스트셋에서 재고 리포트를 쓴다. Gemini 표본 250문항 결과도 따로 낸다.

python train/evaluate.py --data "D:/Desktop/OPIC/정리" --run full
"""
import argparse
import csv
import json

import numpy as np
import torch

from common import DIMS, OUT, keep_awake, read_csv, score_metrics, targets
from model import Scorer, eval_loader, predict


def table(title, m, n):
    lines = [f"## {title} ({n}문항)", "", "| 항목 | QWK | MAE | Pearson |", "|---|---|---|---|"]
    for k in DIMS + ["mean"]:
        lines.append(f"| {'평균' if k == 'mean' else k} | {m[k]['qwk']:.3f} | {m[k]['mae']:.3f} | {m[k]['pearson']:.3f} |")
    return lines + [""]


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
    out = OUT / a.run
    ck = torch.load(out / "best.pt", map_location="cpu", weights_only=False)
    model = Scorer(config=ck["config"])
    model.load_state_dict(ck["model"])
    model.cuda()
    rows = [r for r in read_csv(a.split) if r["split"] == a.set]
    pred = predict(model, eval_loader(rows, a.data, ck["crop"], a.crops, a.batch, a.workers), len(rows), torch.float16)
    true = targets(rows)
    pred = np.clip(pred, 1, 5)

    with open(out / f"{a.set}_predictions.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["wav_path", "speaker_id", "in_gemini"] + DIMS + [f"{d}_pred" for d in DIMS])
        for r, t, p in zip(rows, true, pred):
            w.writerow([r["wav_path"], r["speaker_id"], r["in_gemini"], *t, *(f"{v:.3f}" for v in p)])

    result = {"epoch": ck["epoch"], "all": score_metrics(true, pred)}
    lines = [f"# {a.run} {a.set} 리포트", "", f"에폭 {ck['epoch']}의 모델, 음성당 최대 {a.crops}개 크롭 평균.", ""]
    lines += table("전체", result["all"], len(rows))
    g = np.array([r["in_gemini"] == "1" for r in rows])
    if g.any():
        result["gemini_items"] = score_metrics(true[g], pred[g])
        lines += table("Gemini 기준선과 같은 문항", result["gemini_items"], int(g.sum()))
    (out / f"{a.set}_metrics.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), "utf-8")
    (out / f"{a.set}_report.md").write_text("\n".join(lines), "utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
