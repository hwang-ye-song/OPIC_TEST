"""전문가 두 명의 채점 일치도(사람 기준선)를 원본 라벨 zip 에서 계산한다.

python train/rater_agreement.py --labels <TL.zip> <VL.zip> [--run pilot]
--run 을 주면 그 학습의 val 예측도 같은 문항에서 비교하고, 화자 등급 일치율을 낸다.
"""
import argparse
import collections
import json
import os
import zipfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from common import DIMS, OUT, qwk, read_csv, targets, to_half

GRADES = ["IG", "TL", "TM", "TH", "NA"]


def read_raters(path):
    out = {}
    with zipfile.ZipFile(path) as z:
        for n in z.namelist():
            if n.endswith(".json"):
                r = json.loads(z.read(n).decode("utf-8-sig"))["rating"]
                v = [[r[d].get(k) for k in ("rater1", "rater2", "rater_final")] for d in DIMS]
                out[os.path.basename(n)[:-5]] = (v, r[DIMS[0]].get("rater1_id"), r[DIMS[0]].get("rater2_id"))
    return out


def agree(a, b):
    """항목별 [QWK, 정확 일치, ±0.5, ±1]"""
    a, b = to_half(a), to_half(b)
    gap = np.abs(a - b)
    return np.array([[qwk(a[:, i], b[:, i]), *((gap[:, i] <= t).mean() for t in (0, 0.5, 1))] for i in range(len(DIMS))])


def show(title, m):
    print(f"{title:28}", *(f"{d} {x:.3f}" for d, x in zip(DIMS, m[:, 0])),
          "| 평균 QWK {:.3f} 정확 {:.3f} ±0.5 {:.3f} ±1 {:.3f}".format(*m.mean(0)), flush=True)


def speaker_means(rows, scores):
    """1번 자기소개를 뺀 문항 점수의 화자 평균과 최종 등급."""
    d = collections.defaultdict(list)
    for r, x in zip(rows, scores):
        if int(r["question_no"]) != 1:
            d[r["speaker_id"], GRADES.index(r["grade"])].append(x.mean())
    return np.array([np.mean(v) for v in d.values()]), np.array([k[1] for k in d])


def cutoffs(x, g):
    """등급 k 이상/미만을 가장 잘 나누는 평균 점수 경계."""
    cand = np.unique(x)
    return np.array([cand[np.argmax([((x >= c) == (g >= k)).mean() for c in cand])] for k in range(1, 5)])


def show_grade(title, cuts, x, g):
    gap = np.abs(np.searchsorted(cuts, x, side="right") - g)
    print(f"{title:28} 화자 {len(g)} 정확 {(gap == 0).mean():.3f} ±1 {(gap <= 1).mean():.3f}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", nargs="+", required=True)
    ap.add_argument("--run")
    a = ap.parse_args()
    with ProcessPoolExecutor(len(a.labels)) as ex:
        raters = {k: v for part in ex.map(read_raters, a.labels) for k, v in part.items()}
    rows = read_csv(OUT / "split.csv")

    score, bad, mismatch = {}, 0, 0
    for r in rows:
        v = raters.get(os.path.splitext(os.path.basename(r["wav_path"].replace("\\", "/")))[0])
        try:
            s = np.array(v[0], dtype=float)
            ok = np.isfinite(s).all() and (s[:, :2] >= 1).all() and (s[:, :2] <= 5).all()
        except (TypeError, ValueError):
            ok = False
        if not ok:
            bad += 1
            continue
        mismatch += not np.allclose(s[:, :2].mean(1), s[:, 2])
        score[r["wav_path"]] = s
    print(f"문항 {len(rows)} / 두 채점자 점수가 온전치 않은 문항 {bad} / 평균이 최종 점수와 다른 문항 {mismatch}")
    print("채점자 수", len({i for v in raters.values() for i in v[1:]}))

    for name in ("train", "val", "test", "all"):
        s = np.array([score[r["wav_path"]] for r in rows if name in ("all", r["split"]) and r["wav_path"] in score])
        show(f"[{name} {len(s)}] 채점자1 vs 2", agree(s[..., 0], s[..., 1]))
        if name == "val":
            show("  채점자1 vs 최종", agree(s[..., 0], s[..., 2]))
            show("  채점자2 vs 최종", agree(s[..., 1], s[..., 2]))

    if a.run:
        by = {r["wav_path"]: r for r in rows}
        p = [r for r in read_csv(OUT / a.run / "val_predictions.csv") if r["wav_path"] in score]
        pred = np.array([[float(r[f"{d}_pred"]) for d in DIMS] for r in p])
        s = np.array([score[r["wav_path"]] for r in p])
        show(f"[{a.run}] 모델 vs 최종", agree(s[..., 2], pred))
        show(f"[{a.run}] 모델 vs 채점자1", agree(s[..., 0], pred))
        show(f"[{a.run}] 모델 vs 채점자2", agree(s[..., 1], pred))
        tr = [r for r in rows if r["split"] == "train"]
        cuts = cutoffs(*speaker_means(tr, targets(tr)))
        pr = [by[r["wav_path"]] for r in p]
        print("등급 경계(문항 평균 점수)", cuts.round(2))
        show_grade("전문가 최종 점수 → 등급", cuts, *speaker_means(pr, s[..., 2]))
        show_grade("채점자1 점수 → 등급", cuts, *speaker_means(pr, s[..., 0]))
        show_grade("채점자2 점수 → 등급", cuts, *speaker_means(pr, s[..., 1]))
        show_grade(f"{a.run} 예측 → 등급", cuts, *speaker_means(pr, pred))


if __name__ == "__main__":
    main()
