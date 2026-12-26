"""켜 둔 채점 서버(serve.py)가 학습 때 저장한 val 예측과 같은 점수를 내는지 확인한다. 집계한 숫자만 출력한다.

python train/check_serve.py --data "D:/Desktop/OPIC/정리" [--speakers 4] [--url http://127.0.0.1:8765]
"""
import argparse
import base64
import collections
import json
import os
import time
import urllib.request

import numpy as np

from common import DIMS, OUT, read_csv
from rater_agreement import GRADES


def post(url, body):
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=120))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--url", default="http://127.0.0.1:8765")
    ap.add_argument("--model", default="speaker_both_final")
    ap.add_argument("--speakers", type=int, default=4)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()

    saved = {r["wav_path"]: [float(r[f"{d}_pred"]) for d in DIMS] for r in read_csv(OUT / a.model / "val_predictions.csv")}
    prompt = {r["wav_path"]: r["prompt"] for r in read_csv(os.path.join(a.data, "manifest.csv"))}
    asr = {r["wav_path"]: r["text"] for r in read_csv(OUT / "asr.csv")}
    exams = collections.defaultdict(list)
    for r in read_csv(OUT / "split.csv"):
        if r["split"] == "val":
            exams[r["speaker_id"]].append(r)
    picked = np.random.default_rng(a.seed).choice(sorted(exams), a.speakers, replace=False)

    diff, same, elapsed, hit = [], [], [], 0
    for s in picked:
        items = []
        for r in exams[s]:
            with open(os.path.join(a.data, r["wav_path"]), "rb") as f:
                wav = base64.b64encode(f.read()).decode()
            t0 = time.perf_counter()
            out = post(f"{a.url}/score", {"id": int(r["question_no"]), "question": prompt[r["wav_path"]], "wav": wav})
            elapsed.append(time.perf_counter() - t0)
            same.append(out["transcript"] == asr[r["wav_path"]].strip())
            items.append({"id": int(r["question_no"]), "raw": out["raw"]})
        res = post(f"{a.url}/summary", {"items": items})
        diff += [abs(i["scores"][d] - p) for i, r in zip(res["items"], exams[s]) for d, p in zip(DIMS, saved[r["wav_path"]])]
        hit += res["grade"]["index"] == GRADES.index(exams[s][0]["grade"])
        print(f"{len(elapsed)}문항, 최대 차이 {max(diff):.3f}, 문항당 {np.mean(elapsed):.2f}초", flush=True)
    diff = np.array(diff)
    print(f"화자 {a.speakers}명, 문항 {len(same)}개 | 저장된 예측과의 점수 차이 평균 {diff.mean():.3f} 최대 {diff.max():.3f}")
    print(f"받아쓰기가 똑같은 문항 {np.mean(same):.1%} | 문항당 평균 {np.mean(elapsed):.2f}초 최대 {np.max(elapsed):.2f}초 | 등급이 맞은 화자 {hit}/{a.speakers}")


if __name__ == "__main__":
    main()
