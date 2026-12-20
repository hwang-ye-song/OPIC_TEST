"""화자 기준 train/val/test 분할.

- test: AI Hub 공식 val 화자 전체. Gemini 기준선 250문항이 여기에 들어 있어 같은 문항으로 비교할 수 있다.
- val : AI Hub 공식 train 화자 중 10%를 등급 비율에 맞춰 뽑는다. 모델 선택에만 쓴다.
- train: 나머지.
"""
import argparse
import collections
import csv
import os
import random
import wave
from concurrent.futures import ThreadPoolExecutor

from common import DIMS, OUT, SPLIT_FIELDS, read_csv


def seconds(path):
    with wave.open(path) as w:
        return w.getnframes() / w.getframerate()


def assign(rows, gemini, val_ratio=0.1, seed=42):
    """rows 에 새 split 을 붙인다. 한 화자는 한 split 에만 들어간다."""
    grade = {r["speaker_id"]: r["final_grade(등급)"] for r in rows if r["split"] == "train"}
    by_grade = collections.defaultdict(list)
    for s in sorted(grade):
        by_grade[grade[s]].append(s)
    rng = random.Random(seed)
    val = set()
    for g in sorted(by_grade):
        val.update(rng.sample(by_grade[g], max(1, round(len(by_grade[g]) * val_ratio))))
    out = []
    for r in rows:
        split = "test" if r["split"] == "val" else ("val" if r["speaker_id"] in val else "train")
        item = {
            "split": split,
            "speaker_id": r["speaker_id"],
            "question_no": r["question_no"],
            "grade": r["final_grade(등급)"],
            "in_gemini": int(r["wav_path"] in gemini),
            "seconds": f"{r['seconds']:.2f}",
            "wav_path": r["wav_path"],
        }
        item.update({d: r[f"{d}_final"] for d in DIMS})
        out.append(item)
    return out


def check(items, gemini):
    owner = collections.defaultdict(set)
    for r in items:
        owner[r["speaker_id"]].add(r["split"])
    leaked = [s for s, v in owner.items() if len(v) > 1]
    if leaked:
        raise SystemExit(f"[중단] 여러 split 에 걸친 화자가 있어요: {leaked[:5]}")
    in_test = {r["wav_path"] for r in items if r["split"] == "test"}
    if gemini - in_test:
        raise SystemExit(f"[중단] Gemini 표본 중 {len(gemini - in_test)}개가 테스트셋에 없어요.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True, help="manifest.csv 가 있는 정리 폴더")
    ap.add_argument("--gemini-sample", required=True, help="eval/out/sample.csv")
    ap.add_argument("--min-seconds", type=float, default=0.5, help="이보다 짧은 음성은 뺀다")
    ap.add_argument("--val-ratio", type=float, default=0.1)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--out", default=str(OUT / "split.csv"))
    a = ap.parse_args()

    rows = [r for r in read_csv(os.path.join(a.data, "manifest.csv")) if r["wav_path"].strip()]
    with ThreadPoolExecutor(8) as ex:  # duration_s 열에는 -10 같은 값이 있어 wav 헤더를 쓴다
        lengths = list(ex.map(lambda r: seconds(os.path.join(a.data, r["wav_path"])), rows))
    for r, s in zip(rows, lengths):
        r["seconds"] = s
    kept = [r for r in rows if r["seconds"] >= a.min_seconds]
    gemini = {r["wav_path"] for r in read_csv(a.gemini_sample)}
    items = assign(kept, gemini, a.val_ratio, a.seed)
    check(items, gemini)

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, SPLIT_FIELDS)
        w.writeheader()
        w.writerows(items)

    print(f"음성 {len(rows)}개 중 {len(rows) - len(kept)}개 제외 ({a.min_seconds}초 미만)")
    for s in ("train", "val", "test"):
        xs = [r for r in items if r["split"] == s]
        grades = collections.Counter(r["grade"] for r in xs)
        total = sum(float(r["seconds"]) for r in xs) / 3600
        print(f"{s:5} 문항 {len(xs):6} 화자 {len({r['speaker_id'] for r in xs}):5} {total:6.1f}시간 {dict(sorted(grades.items()))}")
    print(f"Gemini 표본 {sum(r['in_gemini'] for r in items)}개가 test 에 포함됨 → {a.out}")


if __name__ == "__main__":
    main()
