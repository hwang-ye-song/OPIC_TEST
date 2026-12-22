"""여러 모델의 예측을 합친다. 가중치와 보정은 val 에서만 정하고 test 는 마지막에 한 번 잰다.

python train/fuse.py --runs full wavlm text --run fuse_all
"""
import argparse
import json

import numpy as np

from common import DIMS, OUT, qwk, read_csv, report, save_predictions, score_metrics, targets

ALPHAS = [0.1, 1, 10, 100, 1000]
STRETCH = np.arange(1.0, 1.51, 0.02)


def load(runs, name):
    base = None
    cols = []
    for r in runs:
        rows = {x["wav_path"]: x for x in read_csv(OUT / r / f"{name}_predictions.csv")}
        base = base or list(rows.values())
        if set(rows) != {x["wav_path"] for x in base}:
            raise SystemExit(f"[중단] {r} 의 {name} 문항이 다른 모델과 달라요.")
        cols.append([[float(rows[x["wav_path"]][f"{d}_pred"]) for d in DIMS] for x in base])
    return base, np.concatenate(cols, 1), targets(base)


def with_speaker(rows, x):
    """문항마다 같은 화자의 나머지 문항 예측 평균을 열로 덧붙인다. 다른 문항이 없으면 자기 값을 쓴다."""
    spk = np.array([r["speaker_id"] for r in rows])
    other = x.copy()
    for s in np.unique(spk):
        m = spk == s
        if m.sum() > 1:
            other[m] = (x[m].sum(0) - x[m]) / (m.sum() - 1)
    return np.concatenate([x, other], 1)


def ridge_params(x, y, alpha):
    mx, my, sx = x.mean(0), y.mean(0), x.std(0)
    z = (x - mx) / sx
    return {"mx": mx, "sx": sx, "w": np.linalg.solve(z.T @ z + alpha * np.eye(z.shape[1]), z.T @ (y - my)), "my": my}


def stretch_params(y, p):
    """회귀 예측은 평균 쪽으로 쏠려 QWK 가 깎인다. 항목마다 평균에서 벌리는 배율을 QWK 로 고른다."""
    c = p.mean(0)
    s = np.array([STRETCH[np.argmax([qwk(y[:, i], c[i] + k * (p[:, i] - c[i])) for k in STRETCH])] for i in range(y.shape[1])])
    return {"c": c, "s": s}


def apply(params, v):
    """저장한 합치기 값으로 점수를 낸다. 채점 서버(serve.py)도 이 함수를 쓴다."""
    p = {k: np.asarray(x, dtype=float) for k, x in params.items() if k in ("mx", "sx", "w", "my", "c", "s")}
    out = (np.asarray(v, dtype=float) - p["mx"]) / p["sx"] @ p["w"] + p["my"]
    if "c" in p:
        out = np.clip(p["c"] + p["s"] * (out - p["c"]), 1, 5)
    return out


def ridge(x, y, alpha):
    return lambda v, p=ridge_params(x, y, alpha): apply(p, v)


def stretch(y, p):
    return lambda v, q=stretch_params(y, p): q["c"] + q["s"] * (v - q["c"])


def folds(rows, k=5):
    ids = sorted({r["speaker_id"] for r in rows})
    f = dict(zip(np.random.default_rng(0).permutation(ids).tolist(), [i % k for i in range(len(ids))]))
    return np.array([f[r["speaker_id"]] for r in rows])


def cross(x, y, f, alpha):
    p = np.zeros_like(y, dtype=float)
    for k in np.unique(f):
        p[f == k] = ridge(x[f != k], y[f != k], alpha)(x[f == k])
    return p


def fit(x, y, f):
    alpha = min(ALPHAS, key=lambda a: ((cross(x, y, f, a) - y) ** 2).mean())
    oof = cross(x, y, f, alpha)
    params = {**ridge_params(x, y, alpha), **stretch_params(y, oof), "alpha": alpha}
    # val 점수는 배율도 다른 화자에서 정한 교차 검증 값
    honest = np.zeros_like(oof)
    for k in np.unique(f):
        honest[f == k] = stretch(y[f != k], oof[f != k])(oof[f == k])
    return (lambda v: apply(params, v)), honest, alpha, params


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", nargs="+", required=True)
    ap.add_argument("--run", required=True)
    ap.add_argument("--save", action="store_true", help="모든 모델을 합친 가중치와 등급 경계를 fuser.json 으로 저장 (채점 서버용)")
    ap.add_argument("--speaker", action="store_true", help="같은 화자의 다른 문항 예측 평균도 넣는다 (시험 한 번의 답변 전체를 보는 실제 앱과 같은 조건)")
    a = ap.parse_args()
    out = OUT / a.run
    out.mkdir(parents=True, exist_ok=True)
    rv, xv, yv = load(a.runs, "val")
    rt, xt, yt = load(a.runs, "test")
    if a.speaker:
        xv, xt = with_speaker(rv, xv), with_speaker(rt, xt)
    f = folds(rv)
    print(f"{'모델':28} {'val':>18} {'test':>18}   (평균 QWK / MAE, 보정 뒤 val 은 교차 검증)")
    combos = [[i] for i in range(len(a.runs))] + ([list(range(len(a.runs)))] if len(a.runs) > 1 else [])
    for c in combos:
        cols = [4 * i + j for i in c for j in range(4)]
        if a.speaker:
            cols += [4 * len(a.runs) + k for k in cols]
        name = "+".join(a.runs[i] for i in c)
        if len(c) == 1:
            v, t = (score_metrics(y, x[:, cols])["mean"] for x, y in ((xv, yv), (xt, yt)))
            print(f"{name + ' (그대로)':28} {v['qwk']:9.3f} / {v['mae']:.3f} {t['qwk']:10.3f} / {t['mae']:.3f}")
        model, honest, alpha, params = fit(xv[:, cols], yv, f)
        pt = model(xt[:, cols])
        v, t = score_metrics(yv, honest)["mean"], score_metrics(yt, pt)["mean"]
        print(f"{name + ' (보정)':28} {v['qwk']:9.3f} / {v['mae']:.3f} {t['qwk']:10.3f} / {t['mae']:.3f}  alpha {alpha}")
    if a.save:
        from rater_agreement import cutoffs, speaker_means

        train = [r for r in read_csv(OUT / "split.csv") if r["split"] == "train"]
        params.update(runs=a.runs, speaker=a.speaker, dims=DIMS, cutoffs=cutoffs(*speaker_means(train, targets(train))))
        with open(out / "fuser.json", "w", encoding="utf-8") as fp:
            json.dump({k: v.tolist() if isinstance(v, np.ndarray) else v for k, v in params.items()}, fp, indent=1)
        print("저장:", out / "fuser.json")
    save_predictions(out / "val_predictions.csv", rv, honest)
    save_predictions(out / "test_predictions.csv", rt, pt)
    print(report(f"{a.run} val (교차 검증)", rv, honest, out / "val_report.md"))
    print(report(f"{a.run} test", rt, pt, out / "test_report.md"))


if __name__ == "__main__":
    main()
