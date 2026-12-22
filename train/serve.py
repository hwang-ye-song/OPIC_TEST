"""학습한 모델로 모의고사 답변을 채점하는 로컬 서버. 앱(server.js)이 /api/local/* 요청을 여기로 넘긴다.

python train/serve.py [--port 8765]

POST /score    {"question": "...", "wav": "<16kHz 모노 WAV base64>"}
               → 받아쓰기, 모델 4개의 원점수 16개, 합친 항목 점수 4개
POST /summary  {"items": [{"id": 1, "raw": [...16개]}, ...]}
               → 같은 응시자의 다른 문항까지 참고해 다시 합친 문항별 점수, 평균 점수, 데이터셋 기준 등급
GET  /health
"""
import argparse
import base64
import io
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import soundfile as sf
import torch
from transformers import AutoTokenizer, WhisperForConditionalGeneration, WhisperProcessor

from common import DIMS, OUT, SR, crop_starts
from fuse import apply
from model import Scorer
from rater_agreement import GRADES
from text_train import TextScorer, features

WHISPER = "openai/whisper-large-v3-turbo"
CHUNK = 30 * SR


def load_audio(b64):
    x, sr = sf.read(io.BytesIO(base64.b64decode(b64)), dtype="float32")
    if x.ndim > 1:
        x = x.mean(1)
    if sr != SR:  # 브라우저가 16kHz로 못 바꿨을 때를 위한 단순 보간
        x = np.interp(np.arange(0, len(x) * SR / sr) * sr / SR, np.arange(len(x)), x).astype(np.float32)
    return x


def grade_of(mean_score, cutoffs):
    k = int(np.searchsorted(cutoffs, mean_score, side="right"))
    return {"index": k, "label": GRADES[k], "of": len(GRADES)}


class Models:
    def __init__(self, item_fuser, exam_fuser):
        with open(OUT / item_fuser / "fuser.json", encoding="utf-8") as f:
            self.item = json.load(f)
        with open(OUT / exam_fuser / "fuser.json", encoding="utf-8") as f:
            self.exam = json.load(f)
        if self.item["runs"] != self.exam["runs"] or not self.exam["speaker"]:
            raise SystemExit("[중단] 문항용과 시험 전체용 합치기가 같은 모델 목록이어야 하고, 시험 전체용은 --speaker 로 만든 것이어야 해요.")
        self.lock = threading.Lock()
        self.runs = []
        for run in self.item["runs"]:
            ck = torch.load(OUT / run / "best.pt", map_location="cpu", weights_only=False)
            if "crop" in ck:  # 음성 모델
                m = Scorer(config=ck["config"])
                m.load_state_dict(ck["model"])
                self.runs.append(("audio", m.cuda().eval(), ck["crop"]))
            else:
                m = TextScorer(ck["base"], [0.0] * len(DIMS), [1.0] * len(DIMS), config=ck["config"])
                m.load_state_dict(ck["model"])
                self.runs.append(("text", m.cuda().eval(), AutoTokenizer.from_pretrained(ck["base"])))
            print(f"불러옴: {run}", flush=True)
        self.proc = WhisperProcessor.from_pretrained(WHISPER)
        self.whisper = WhisperForConditionalGeneration.from_pretrained(WHISPER, dtype=torch.float16).cuda().eval()
        print(f"불러옴: {WHISPER}, GPU {torch.cuda.memory_allocated() / 2**30:.1f}GiB", flush=True)

    @torch.inference_mode()
    def transcribe(self, x):
        chunks = [x[s:s + CHUNK] for s in range(0, len(x), CHUNK) if len(x) - s >= SR // 2] or [x]
        feats = self.proc.feature_extractor(chunks, sampling_rate=SR, return_tensors="pt").input_features
        ids = self.whisper.generate(feats.cuda().half(), language="en", task="transcribe", max_new_tokens=200, num_beams=1)
        return " ".join(t.strip() for t in self.proc.batch_decode(ids, skip_special_tokens=True)).strip()

    @torch.inference_mode()
    def audio_scores(self, model, x, crop_s, crops=3):
        crop = int(crop_s * SR)
        clips = [x[s:s + crop] for s in crop_starts(len(x), crop, crops)]
        clips = [(c - c.mean()) / np.sqrt(c.var() + 1e-7) for c in clips]
        lengths = torch.tensor([len(c) for c in clips])
        # 학습·평가 때 30초보다 짧은 음성은 배치 안의 긴 음성에 맞춰 30초까지 0으로 채워졌다.
        # group norm 이 채운 구간까지 보고 정규화하므로, 같은 점수가 나오게 여기서도 30초로 채운다.
        batch = torch.zeros(len(clips), crop)
        for j, c in enumerate(clips):
            batch[j, :len(c)] = torch.from_numpy(c)
        with torch.autocast("cuda", dtype=torch.float16):
            z = model(batch.cuda(), lengths.cuda())
        return model.unscale(z).mean(0).cpu().numpy()

    @torch.inference_mode()
    def text_scores(self, model, tokenizer, question, text, seconds):
        tok = tokenizer([question], [text or " "], truncation="only_second", max_length=512, return_tensors="pt")
        extra = torch.tensor([features(seconds, text)], dtype=torch.float32)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            z = model({k: v.cuda() for k, v in tok.items()}, extra.cuda())
        return (z.float() * model.std + model.mean)[0].cpu().numpy()

    def score(self, question, wav_b64):
        t0 = time.perf_counter()
        x = load_audio(wav_b64)
        seconds = len(x) / SR
        if seconds < 0.5:
            raise ValueError("녹음이 0.5초보다 짧아요.")
        with self.lock:
            text = self.transcribe(x)
            raw = []
            for kind, model, extra in self.runs:
                raw.append(self.audio_scores(model, x, extra) if kind == "audio" else self.text_scores(model, extra, question, text, seconds))
        raw = np.concatenate(raw)
        scores = apply(self.item, raw[None])[0]
        return {
            "transcript": text,
            "seconds": round(seconds, 2),
            "raw": [round(float(v), 4) for v in raw],
            "scores": {d: round(float(v), 2) for d, v in zip(DIMS, scores)},
            "mean": round(float(scores.mean()), 2),
            "elapsed": round(time.perf_counter() - t0, 2),
        }

    def summary(self, items):
        items = [i for i in items if isinstance(i.get("raw"), list) and len(i["raw"]) == 4 * len(self.runs)]
        if not items:
            raise ValueError("채점된 문항이 없어요.")
        x = np.array([i["raw"] for i in items], dtype=float)
        other = x.copy()
        if len(x) > 1:  # fuse.with_speaker 와 같은 계산: 같은 응시자의 나머지 문항 평균
            other = (x.sum(0) - x) / (len(x) - 1)
        scores = apply(self.exam, np.concatenate([x, other], 1))
        counted = [k for k, i in enumerate(items) if i.get("id") != 1] or list(range(len(items)))
        mean = float(scores[counted].mean())
        return {
            "items": [{"id": i.get("id"), "scores": {d: round(float(v), 2) for d, v in zip(DIMS, s)}} for i, s in zip(items, scores)],
            "mean": round(mean, 2),
            "grade": grade_of(mean, self.exam["cutoffs"]),
            "counted": len(counted),
        }


def handler(models):
    class H(BaseHTTPRequestHandler):
        def reply(self, code, body):
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                return self.reply(200, {"ok": True, "runs": models.item["runs"], "dims": DIMS, "grades": GRADES})
            self.reply(404, {"error": "없는 경로"})

        def do_POST(self):
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if self.path == "/score":
                    if not body.get("wav"):
                        return self.reply(400, {"error": "wav 가 필요해요."})
                    return self.reply(200, models.score(str(body.get("question", "")), body["wav"]))
                if self.path == "/summary":
                    return self.reply(200, models.summary(body.get("items") or []))
                self.reply(404, {"error": "없는 경로"})
            except ValueError as e:
                self.reply(400, {"error": str(e)})
            except Exception as e:  # 서버는 계속 살아 있게 한다
                print("[오류]", repr(e), flush=True)
                self.reply(500, {"error": f"채점 서버 오류: {e}"})

        def log_message(self, fmt, *args):
            pass

    return H


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--item-fuser", default="fuse_asr", help="문항별 즉시 채점에 쓰는 합치기 (fuse.py --save)")
    ap.add_argument("--exam-fuser", default="fuse_asr_speaker", help="시험이 끝난 뒤 다시 합치는 데 쓰는 합치기 (fuse.py --speaker --save)")
    a = ap.parse_args()
    models = Models(a.item_fuser, a.exam_fuser)
    print(f"채점 서버: http://{a.host}:{a.port}", flush=True)
    ThreadingHTTPServer((a.host, a.port), handler(models)).serve_forever()


if __name__ == "__main__":
    main()
