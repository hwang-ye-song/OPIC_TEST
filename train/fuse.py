"""여러 모델의 예측을 합친다. 가중치와 보정은 val 에서만 정하고 test 는 마지막에 한 번 잰다.

python train/fuse.py --runs full wavlm text --run fuse_all
"""
import argparse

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


def ridge(x, y, alpha):
    mx, my, sx = x.mean(0), y.mean(0), x.std(0)
    z = (x - mx) / sx
    w = np.linalg.solve(z.T @ z + alpha * np.eye(z.shape[1]), z.T @ (y - my))
    return lambda v: (v - mx) / sx @ w + my


def stretch(y, p):
    """회귀 예측은 평균 쪽으로 쏠려 QWK 가 깎인다. 항목마다 평균에서 벌리는 배율을 QWK 로 고른다."""
    c = p.mean(0)
    s = np.array([STRETCH[np.argmax([qwk(y[:, i], c[i] + k * (p[:, i] - c[i])) for k in STRETCH])] for i in range(y.shape[1])])
    return lambda v: c + s * (v - c)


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
    adjust, model = stretch(y, oof), ridge(x, y, alpha)
    # val 점수는 배율도 다른 화자에서 정한 교차 검증 값
    honest = np.zeros_like(oof)
    for k in np.unique(f):
        honest[f == k] = stretch(y[f != k], oof[f != k])(oof[f == k])
    return (lambda v: np.clip(adjust(model(v)), 1, 5)), honest, alpha


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", nargs="+", required=True)
    ap.add_argument("--run", required=True)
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
        model, honest, alpha = fit(xv[:, cols], yv, f)
        pt = model(xt[:, cols])
        v, t = score_metrics(yv, honest)["mean"], score_metrics(yt, pt)["mean"]
        print(f"{name + ' (보정)':28} {v['qwk']:9.3f} / {v['mae']:.3f} {t['qwk']:10.3f} / {t['mae']:.3f}  alpha {alpha}")
    save_predictions(out / "val_predictions.csv", rv, honest)
    save_predictions(out / "test_predictions.csv", rt, pt)
    print(report(f"{a.run} val (교차 검증)", rv, honest, out / "val_report.md"))
    print(report(f"{a.run} test", rt, pt, out / "test_report.md"))


if __name__ == "__main__":
    main()
