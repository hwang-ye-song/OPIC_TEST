"""후보 모델이 지금 최고 모델에 보탬이 되는지 val 에서만 비교한다 (test 는 읽지 않는다).

python train/compare_val.py --base speaker_both --add session_mb session_q17
합치는 가중치와 보정값은 화자 기준 교차 검증으로 정하고, 차이의 범위는 화자를 다시 뽑아(부트스트랩) 낸다.
"""
import argparse

import numpy as np

from common import OUT, read_csv, score_metrics, targets
from fuse import cross, fit, folds, load, with_speaker
from rater_agreement import cutoffs, speaker_means
from session_train import within_r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", nargs="+", default=["speaker_both"])
    ap.add_argument("--add", nargs="+", required=True)
    ap.add_argument("--boot", type=int, default=200)
    a = ap.parse_args()
    split = read_csv(OUT / "split.csv")
    info = {r["wav_path"]: r for r in split}
    train = [r for r in split if r["split"] == "train"]
    cuts = cutoffs(*speaker_means(train, targets(train)))
    combos = [a.base] + [[x] for x in a.add] + [a.base + [x] for x in a.add] + ([a.base + a.add] if len(a.add) > 1 else [])
    ref, draws = None, None
    print(f"{'모델':44} {'QWK':>6} {'MAE':>6} {'화자 안 r':>8} {'등급':>6}   지금 최고와의 QWK 차이 (95% 범위)")
    for runs in combos:
        rows, x, y = load(runs, "val")
        x, f = with_speaker(rows, x) if len(runs) > 1 else x, folds(rows)
        _, p, alpha, _ = fit(x, y, f)
        flat = cross(x, y, f, alpha)  # 등급은 QWK 용으로 벌리기 전 점수로 매긴다
        spk = np.array([r["speaker_id"] for r in rows])
        order = np.argsort([r["wav_path"] for r in rows])  # 파일마다 문항 순서가 달라도 같은 문항끼리 비교
        m = score_metrics(y, p)["mean"]
        sx, g = speaker_means([info[r["wav_path"]] for r in rows], flat)
        acc = (np.searchsorted(cuts, sx, side="right") == g).mean()
        yo, po, so = y[order], p[order], spk[order]
        if draws is None:
            rng, by = np.random.default_rng(0), [np.flatnonzero(so == s) for s in np.unique(so)]
            draws = [np.concatenate([by[k] for k in rng.integers(0, len(by), len(by))]) for _ in range(a.boot)]
        q = np.array([score_metrics(yo[j], po[j])["mean"]["qwk"] for j in draws])
        diff = ""
        if ref is None:
            ref = q
        else:
            d = q - ref
            diff = f"{d.mean():+.4f} ({np.percentile(d, 2.5):+.4f} ~ {np.percentile(d, 97.5):+.4f})"
        print(f"{' + '.join(runs)[:44]:44} {m['qwk']:6.4f} {m['mae']:6.4f} {within_r(y, p, spk):8.3f} {acc:6.3f}   {diff}", flush=True)


if __name__ == "__main__":
    main()
