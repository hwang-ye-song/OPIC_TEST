"""원본 라벨 zip 에서 지금까지 안 쓰던 항목을 뽑아 pickle 로 저장한다 (이 PC 안에서만 쓴다).

python train/labels_extra.py --labels <TL.zip> <VL.zip>      # → train/out/labels_extra.pkl

문항마다: 질문 유형, 콤보(질문 묶음)별 등급, 최종 등급, 스스로 고른 난이도, 채점자 이름(항목별), 채점자 두 명의 점수,
사람이 받아쓴 글, 단어별 시작·끝 시각, 음향 88개·어휘·문장 구조 특징.
"""
import argparse
import json
import os
import pickle
import zipfile
from multiprocessing import Pool

import numpy as np

from common import DIMS, OUT

COMBOS = ["Combo0_Q1", "Combo1_Q2_Q4", "Combo2_Q5_Q7", "Combo3_Q8_Q10", "Combo4_Q11_Q13", "Combo5_Q14_Q15"]


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return np.nan


def part(job):
    path, k, n = job
    out = {}
    with zipfile.ZipFile(path) as z:
        names = sorted(x for x in z.namelist() if x.endswith(".json"))[k::n]
        for name in names:
            o = json.loads(z.read(name).decode("utf-8-sig"))
            r, u, s = o["rating"], o["utterance"], o["speaker"]
            words = [(num(w.get("start")), num(w.get("end"))) for w in u.get("words") or []]
            out[os.path.basename(name)[:-5]] = {
                "qno": o["prompt"]["Question_number"], "qtype": o["prompt"]["Question_type"],
                "relation": o["prompt"]["Interview_Relation"].get("interview_question"),
                "combo": [s["level"].get(c) for c in COMBOS], "final": s["level"].get("final"),
                "self": s.get("self_grade"), "abroad": s["interview"].get("영어권_거주_여부"),
                "rid": [(r[d].get("rater1_id"), r[d].get("rater2_id")) for d in DIMS],
                "scores": np.array([[num(r[d].get(x)) for x in ("rater1", "rater2", "rater_final")] for d in DIMS], np.float32),
                "text": u.get("transcription") or "", "span": (num(u.get("start")), num(u.get("end"))),
                "words": np.array(words, np.float32).reshape(-1, 2),
                "ac": {a: num(v) for a, v in o["acoustic_feature"].items()},
                "lex": {a: num(v) for a, v in o["lexical_feature"].items()},
                "syn": {a: num(v) for a, v in o["syntactic_feature"].items()},
            }
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", nargs="+", required=True)
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args()
    out = {}
    with Pool(a.workers) as pool:
        for d in pool.imap_unordered(part, [(p, k, a.workers) for p in a.labels for k in range(a.workers)]):
            out.update(d)
    meta = {}
    for f in ("ac", "lex", "syn"):  # 사전 → 이름 순서가 같은 배열 하나로
        cols = sorted({c for v in out.values() for c in v[f]})
        for v in out.values():
            v[f] = np.array([v[f].get(c, np.nan) for c in cols], np.float32)
        meta[f] = cols
    with open(OUT / "labels_extra.pkl", "wb") as f:
        pickle.dump({"items": out, "cols": meta}, f)
    print(len(out), {k: len(v) for k, v in meta.items()})


if __name__ == "__main__":
    main()
