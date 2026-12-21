"""데이터 읽기, 오디오 크롭, 지표 등 공통 함수."""
import csv
import ctypes
import json
import os
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 16000
DIMS = ["Task_Completion", "Delivery", "Accuracy", "Appropriateness"]
SPLIT_FIELDS = ["split", "speaker_id", "question_no", "grade", "in_gemini", "seconds"] + DIMS + ["wav_path"]
ROOT = Path(__file__).resolve().parent
OUT = ROOT / "out"


def keep_awake():
    """학습하는 동안만 Windows 자동 절전을 막는다. 프로세스가 끝나면 저절로 풀린다 (덮개를 닫으면 절전될 수 있음)."""
    if os.name == "nt":
        if not ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001):
            print("[주의] 자동 절전을 막지 못했어요.", flush=True)


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def targets(rows):
    return np.array([[float(r[d]) for d in DIMS] for r in rows], dtype=np.float32)


def load_crop(path, start, length):
    """파일 전체를 읽지 않고 start 샘플부터 length 샘플만 읽는다. 음량은 평균 0, 분산 1로 맞춘다."""
    x, sr = sf.read(str(path), start=start, frames=length, dtype="float32")
    if sr != SR or x.ndim != 1:
        raise ValueError(f"16kHz 모노가 아니에요: {path} (sr={sr}, shape={x.shape})")
    return (x - x.mean()) / np.sqrt(x.var() + 1e-7)


def crop_starts(total, length, n):
    """평가용 크롭 시작점. 긴 음성은 처음부터 끝까지 고르게 n곳, 짧은 음성은 한 곳."""
    if total <= length:
        return [0]
    return sorted({int(round(s)) for s in np.linspace(0, total - length, n)}) if n > 1 else [(total - length) // 2]


# ---------------------------------------------------------------- 지표
def to_half(x):
    """예측값을 실제 점수처럼 1~5점, 0.5 단위로 맞춘다."""
    return np.clip(np.floor(np.asarray(x, dtype=np.float64) * 2 + 0.5) / 2, 1, 5)


def qwk(true, pred):
    """1~5점 0.5 단위(9단계) 이차 가중 카파."""
    t = np.rint((to_half(true) - 1) * 2).astype(int)
    p = np.rint((to_half(pred) - 1) * 2).astype(int)
    obs = np.zeros((9, 9))
    np.add.at(obs, (t, p), 1)
    weight = (np.arange(9)[:, None] - np.arange(9)[None, :]) ** 2
    expected = np.outer(obs.sum(1), obs.sum(0)) / obs.sum()
    denom = (weight * expected).sum()
    return float(1 - (weight * obs).sum() / denom) if denom else float("nan")


def pearson(a, b):
    return float(np.corrcoef(a, b)[0, 1]) if np.ptp(a) > 1e-6 and np.ptp(b) > 1e-6 else float("nan")


def score_metrics(true, pred):
    """항목별 QWK·MAE·Pearson. 예측은 1~5로 자르고, MAE는 반올림 전 값으로 잰다."""
    pred = np.clip(pred, 1, 5)
    out = {
        d: {
            "qwk": qwk(true[:, i], pred[:, i]),
            "mae": float(np.abs(true[:, i] - pred[:, i]).mean()),
            "pearson": pearson(true[:, i], pred[:, i]),
        }
        for i, d in enumerate(DIMS)
    }
    out["mean"] = {k: float(np.mean([out[d][k] for d in DIMS])) for k in ("qwk", "mae", "pearson")}
    return out


# ---------------------------------------------------------------- 저장과 리포트
def save_predictions(path, rows, pred):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["wav_path", "speaker_id", "in_gemini"] + DIMS + [f"{d}_pred" for d in DIMS])
        for r, t, p in zip(rows, targets(rows), np.clip(pred, 1, 5)):
            w.writerow([r["wav_path"], r["speaker_id"], r["in_gemini"], *t, *(f"{v:.3f}" for v in p)])


def report(title, rows, pred, path):
    """전체와 Gemini 기준선 문항의 지표를 .md 와 .json 으로 저장하고 글로 돌려준다."""
    true, pred = targets(rows), np.clip(pred, 1, 5)
    gemini = np.array([str(r["in_gemini"]) == "1" for r in rows])
    result, lines = {}, [f"# {title}", ""]
    for key, name, m in (("all", "전체", np.ones(len(rows), bool)), ("gemini_items", "Gemini 기준선과 같은 문항", gemini)):
        if not m.any():
            continue
        result[key] = score_metrics(true[m], pred[m])
        lines += [f"## {name} ({int(m.sum())}문항)", "", "| 항목 | QWK | MAE | Pearson |", "|---|---|---|---|"]
        for k in DIMS + ["mean"]:
            v = result[key][k]
            lines.append(f"| {'평균' if k == 'mean' else k} | {v['qwk']:.3f} | {v['mae']:.3f} | {v['pearson']:.3f} |")
        lines.append("")
    Path(path).write_text("\n".join(lines), "utf-8")
    Path(path).with_suffix(".json").write_text(json.dumps(result, ensure_ascii=False, indent=2), "utf-8")
    return "\n".join(lines)
