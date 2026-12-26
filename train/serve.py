"""학습한 모델로 모의고사 답변을 채점하는 로컬 서버. 앱(server.js)이 /api/local/* 요청을 여기로 넘긴다.

python train/serve.py [--port 8765] [--model speaker_both_final]

POST /score    {"id": 3, "question": "...", "wav": "<16kHz 모노 WAV base64>"}
               → 받아쓰기, 이 답변만 보고 낸 항목 점수 4개, 시험 전체를 읽을 때 쓸 숫자들(raw)
POST /summary  {"items": [{"id": 3, "raw": [...]}, ...]}
               → 답변을 모두 함께 읽고 낸 문항별 점수, 평균 점수, 데이터셋 기준 등급
GET  /health
id 는 시험의 문항 번호(1~15)다. 모델이 문항 번호를 참고하고, 등급은 1번 자기소개를 빼고 정한다.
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
from transformers import AutoModel, AutoTokenizer, WhisperForConditionalGeneration, WhisperProcessor

from common import DIMS, OUT, SR
from extract_frozen import encode, split_chunks
from model import WhisperMel
from rater_agreement import GRADES
from speaker_train import SpeakerModel
from text_train import TextScorer, features

WHISPER = "openai/whisper-large-v3-turbo"
WAVLM = "microsoft/wavlm-base-plus"
CHUNK = 30 * SR
BATCH = 2  # 한 번에 GPU 에 넣는 30초 조각 수. 긴 답변에서 8GB 를 넘기면 몇 배로 느려진다


def load_audio(b64):
    x, sr = sf.read(io.BytesIO(base64.b64decode(b64)), dtype="float32")
    if x.ndim > 1:
        x = x.mean(1)
    if sr != SR:  # 브라우저가 16kHz로 못 바꿨을 때를 위한 단순 보간
        x = np.interp(np.arange(0, len(x) * SR / sr) * sr / SR, np.arange(len(x)), x).astype(np.float32)
    return x


def score_dict(scores):
    return {d: round(float(np.clip(v, 1, 5)), 2) for d, v in zip(DIMS, scores)}


def question_number(value):
    return value if isinstance(value, int) else 0


def grade_of(mean_score, cutoffs):
    k = int(np.searchsorted(cutoffs, mean_score, side="right"))
    return {"index": k, "label": GRADES[k], "of": len(GRADES)}


class Models:
    """speaker_train.py 로 만든 화자 단위 모델과 그 재료(받아쓰기, 음성 벡터, 텍스트 모델 묶음)."""

    def __init__(self, run):
        ck = torch.load(OUT / run / "models.pt", map_location="cpu", weights_only=False)
        a = ck["args"]
        if not a.get("frozen") or a.get("no_text_emb") or any(a.get(k) for k in ("oof3", "fluency", "fit_base", "fold_eval")):
            raise SystemExit("[중단] 이 서버는 --oof, --oof2, --frozen 만 쓴 화자 모델을 지원해요.")
        self.run, self.cutoffs, self.max_chunks = run, ck["cuts"], a["max_chunks"]
        self.lock = threading.Lock()

        self.groups = []  # 텍스트 모델: 같은 종류의 묶음 모델끼리 평균 낸다
        for names in (g for g in (a["oof"], a.get("oof2")) if g):
            models = [self.load_text(n) for n in names]
            self.groups.append((AutoTokenizer.from_pretrained(models[0][0]), [m for _, m in models]))
            print(f"불러옴: {', '.join(names)}", flush=True)

        self.proc = WhisperProcessor.from_pretrained(WHISPER)
        self.whisper = WhisperForConditionalGeneration.from_pretrained(WHISPER, dtype=torch.float16).cuda().eval()
        self.mel = WhisperMel(self.whisper.config.num_mel_bins).cuda()
        self.wavlm = AutoModel.from_pretrained(WAVLM).cuda().eval()

        self.speakers = []
        for state in ck["models"]:
            m = SpeakerModel(state["inp.1.weight"].shape[1], a["dim"], a["layers"], a["drop"], state["anorm.weight"].shape[0])
            m.load_state_dict(state)
            self.speakers.append(m.cuda().eval())
        self.raw_size = len(DIMS) + len(self.speakers) * a["dim"]
        print(f"불러옴: {run}, GPU {torch.cuda.memory_allocated() / 2**30:.1f}GiB", flush=True)

    @staticmethod
    def load_text(run):
        ck = torch.load(OUT / run / "best.pt", map_location="cpu", weights_only=False)
        with torch.device("cuda"):  # CPU 에서 만들면 ModernBERT 의 초깃값 계산에만 하나에 9초가 걸린다
            m = TextScorer(ck["base"], [0.0] * len(DIMS), [1.0] * len(DIMS), config=ck["config"])
        m.load_state_dict(ck["model"])
        for layer in m.modules():  # autocast 가 어차피 bf16 으로 바꿔 쓰는 층이라 결과는 같고 GPU 메모리만 준다
            if isinstance(layer, torch.nn.Linear):
                layer.to(torch.bfloat16)
        return ck["base"], m.eval()

    def transcribe(self, x):
        chunks = [x[s:s + CHUNK] for s in range(0, len(x), CHUNK) if len(x) - s >= SR // 2] or [x]
        texts = []
        for i in range(0, len(chunks), BATCH):
            feats = self.proc.feature_extractor(chunks[i:i + BATCH], sampling_rate=SR, return_tensors="pt").input_features
            ids = self.whisper.generate(feats.cuda().half(), language="en", task="transcribe", max_new_tokens=200, num_beams=1)
            texts += self.proc.batch_decode(ids, skip_special_tokens=True)
        return " ".join(t.strip() for t in texts).strip()

    def audio_vectors(self, x):
        """30초 조각마다 Whisper 와 WavLM 벡터 (extract_frozen.py 와 같은 계산)."""
        chunks = split_chunks(x)[: self.max_chunks]
        parts = [encode(chunks[i:i + BATCH], self.whisper.model.encoder, self.mel, self.wavlm, full=True) for i in range(0, len(chunks), BATCH)]
        return torch.from_numpy(np.concatenate([np.concatenate(p, 1) for p in parts])).cuda().float()

    def text_vectors(self, question, text, extra):
        """텍스트 모델들의 평균 예측(4)과 이어 붙인 내부 표현."""
        preds, embs = [], []
        for tokenizer, models in self.groups:
            tok = tokenizer([question], [text], truncation="only_second", max_length=512, return_tensors="pt")
            tok = {k: v.cuda() for k, v in tok.items()}
            with torch.autocast("cuda", dtype=torch.bfloat16):
                out = [m(tok, extra, pooled=True) for m in models]
            preds.append(torch.stack([z.float()[0] * m.std + m.mean for (z, _), m in zip(out, models)]).mean(0))
            embs.append(torch.stack([v.float()[0] for _, v in out]).mean(0))
        return torch.stack(preds).mean(0), torch.cat(embs)

    def read_exam(self, numbers, raw):
        """문항별 raw(텍스트 예측 4개 + 화자 모델마다의 답변 벡터)를 한 시험으로 함께 읽어 문항 점수를 낸다."""
        raw = torch.tensor(raw, dtype=torch.float32).cuda()
        base, vecs = raw[None, :, : len(DIMS)], raw[:, len(DIMS):].chunk(len(self.speakers), 1)
        q = torch.tensor([[n if 1 <= n <= 15 else 2 for n in numbers]]).cuda()
        mask = torch.ones_like(q, dtype=torch.bool)
        out = [m.read(v[None], q, mask, base)[0][0] for m, v in zip(self.speakers, vecs)]
        return torch.stack(out).mean(0).cpu().numpy()

    @torch.inference_mode()
    def score(self, number, question, wav_b64):
        t0 = time.perf_counter()
        x = load_audio(wav_b64)
        seconds = len(x) / SR
        if seconds < 0.5:
            raise ValueError("녹음이 0.5초보다 짧아요.")
        with self.lock:
            text = self.transcribe(x)
            aud = self.audio_vectors(x)
            extra = torch.tensor([features(seconds, text)], dtype=torch.float32).cuda()
            base, emb = self.text_vectors(question, text, extra)
            info = torch.cat([base - 3.0, extra[0]])
            chunks = (aud[None], torch.ones(1, len(aud), dtype=torch.bool).cuda())
            vecs = [m.item_vec(emb[None], info[None], chunks)[0] for m in self.speakers]
            raw = [round(float(v), 5) for v in torch.cat([base, *vecs]).cpu()]
            scores = self.read_exam([number], [raw])[0]
        return {
            "transcript": text,
            "seconds": round(seconds, 2),
            "raw": raw,
            "scores": score_dict(scores),
            "mean": round(float(scores.mean()), 2),
            "elapsed": round(time.perf_counter() - t0, 2),
        }

    @torch.inference_mode()
    def summary(self, items):
        usable = [i for i in items if isinstance(i.get("raw"), list) and len(i["raw"]) == self.raw_size]
        if not usable:
            raise ValueError("예전 채점 모델로 채점한 답변이라 합칠 수 없어요." if items else "채점된 문항이 없어요.")
        numbers = [question_number(i.get("id")) for i in usable]
        with self.lock:
            scores = self.read_exam(numbers, [i["raw"] for i in usable])
        counted = [k for k, n in enumerate(numbers) if n != 1] or list(range(len(usable)))
        mean = float(scores[counted].mean())  # 등급 경계는 1번 자기소개를 뺀 평균으로 정했다
        return {
            "items": [{"id": i.get("id"), "scores": score_dict(s)} for i, s in zip(usable, scores)],
            "mean": round(mean, 2),
            "grade": grade_of(mean, self.cutoffs),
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
                return self.reply(200, {"ok": True, "model": models.run, "dims": DIMS, "grades": GRADES})
            self.reply(404, {"error": "없는 경로"})

        def do_POST(self):
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if self.path == "/score":
                    if not body.get("wav"):
                        return self.reply(400, {"error": "wav 가 필요해요."})
                    return self.reply(200, models.score(question_number(body.get("id")), str(body.get("question", "")), body["wav"]))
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
    ap.add_argument("--model", default="speaker_both_final", help="speaker_train.py 로 만든 run 이름")
    a = ap.parse_args()
    torch.cuda.set_per_process_memory_fraction(0.85)  # 넘치면 느린 공유 메모리로 새는 대신 캐시를 비우고 다시 쓴다
    models = Models(a.model)
    print(f"채점 서버: http://{a.host}:{a.port}", flush=True)
    ThreadingHTTPServer((a.host, a.port), handler(models)).serve_forever()


if __name__ == "__main__":
    main()
