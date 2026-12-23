"""질문 + 답변 텍스트(+ 길이·말하기 속도)로 점수를 예측하는 모델. val QWK 가 가장 높은 에폭으로 val·test 예측을 저장한다.

python train/text_train.py --data "D:/Desktop/OPIC/정리" --run text
--asr 로 받아쓰기 csv(wav_path,text)를 주면 사람이 받아쓴 글 대신 그 글을 쓴다. --eval-only 는 학습 없이 예측만 한다.
"""
import argparse
import math
import os
import random
import time

import numpy as np
import torch
from torch import nn
from transformers import AutoConfig, AutoModel, AutoTokenizer

from common import DIMS, OUT, keep_awake, read_csv, report, save_predictions, score_metrics, targets


def features(seconds, text):
    """길이(로그), 단어 수(로그), 초당 단어 수. 셋 다 실제 앱에서도 얻을 수 있다."""
    n = len(text.split())
    return [math.log(max(seconds, 0.5)) - 4.3, math.log1p(n) - 4.6, n / max(seconds, 0.5) - 1.3]


class TextScorer(nn.Module):
    def __init__(self, base, mean, std, config=None):
        super().__init__()
        if config is None:
            self.encoder = AutoModel.from_pretrained(base)
        else:
            config = dict(config)
            self.encoder = AutoModel.from_config(AutoConfig.for_model(config.pop("model_type"), **config))
        h = self.encoder.config.hidden_size
        self.head = nn.Sequential(nn.Linear(h + 3, 256), nn.GELU(), nn.Dropout(0.1), nn.Linear(256, len(DIMS)))
        self.register_buffer("mean", torch.as_tensor(mean).float())
        self.register_buffer("std", torch.as_tensor(std).float())

    def forward(self, tok, extra, pooled=False):
        h = self.encoder(input_ids=tok["input_ids"], attention_mask=tok["attention_mask"]).last_hidden_state.float()
        mask = tok["attention_mask"].unsqueeze(-1)
        v = (h * mask).sum(1) / mask.sum(1)
        z = self.head(torch.cat([v, extra], 1))
        return (z, v) if pooled else z


class Batches:
    def __init__(self, rows, tokenizer, batch):
        self.q, self.a = [r["question"] for r in rows], [r["answer"] for r in rows]
        self.x = torch.tensor([features(float(r["seconds"]), r["answer"]) for r in rows])
        self.y = torch.from_numpy(targets(rows))
        self.tok, self.batch = tokenizer, batch

    def get(self, idx):
        t = self.tok([self.q[i] for i in idx], [self.a[i] for i in idx], truncation="only_second", max_length=512,
                     padding=True, return_tensors="pt")
        return {k: v.cuda() for k, v in t.items()}, self.x[idx].cuda(), self.y[idx].cuda()

    def order(self, seed=None):
        n = len(self.q)
        if seed is None:  # 평가는 길이순으로 묶어 빠르게
            o = sorted(range(n), key=lambda i: len(self.a[i]))
        else:
            o = np.random.default_rng(seed).permutation(n).tolist()
            n -= n % self.batch
        return [o[i:i + self.batch] for i in range(0, n, self.batch)]


@torch.no_grad()
def predict_text(model, data, pooled=False):
    model.eval()
    out = np.zeros((len(data.q), len(DIMS)))
    emb = np.zeros((len(data.q), model.encoder.config.hidden_size), dtype=np.float16) if pooled else None
    for idx in data.order():
        tok, x, _ = data.get(idx)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            z, v = model(tok, x, pooled=True)
        out[idx] = (z.float() * model.std + model.mean).cpu().numpy()
        if pooled:
            emb[idx] = v.float().cpu().numpy()
    return (out, emb) if pooled else out


def speaker_fold(speaker, k):
    """화자 이름으로 정해지는 묶음 번호 (실행할 때마다 같다)."""
    import hashlib
    return int(hashlib.md5(speaker.encode()).hexdigest(), 16) % k


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--run", required=True)
    ap.add_argument("--base", default="roberta-base")
    ap.add_argument("--asr", help="받아쓰기 csv")
    ap.add_argument("--eval-only", help="이 run 의 best.pt 로 예측만 한다")
    ap.add_argument("--epochs", type=int, default=5)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--lr", type=float, default=2e-5)
    ap.add_argument("--grad-ckpt", action="store_true", help="큰 모델을 8GB 에 넣을 때")
    ap.add_argument("--limit-train", type=int, default=0)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--folds", type=int, default=0, help="화자 기준 묶음 수. --fold 와 함께 쓰면 그 묶음을 빼고 학습해 예측과 내부 표현을 oof.npz 로 저장")
    ap.add_argument("--fold", type=int, default=-1)
    a = ap.parse_args()
    out = OUT / a.run
    if (out / "best.pt").exists():
        raise SystemExit(f"[중단] {out / 'best.pt'} 가 이미 있어요. --run 이름을 바꾸세요.")
    keep_awake()
    torch.cuda.set_per_process_memory_fraction(0.93)
    random.seed(a.seed), np.random.seed(a.seed), torch.manual_seed(a.seed)

    src = {r["wav_path"]: r for r in read_csv(os.path.join(a.data, "manifest.csv"))}
    asr = {r["wav_path"]: r["text"] for r in read_csv(a.asr)} if a.asr else None
    parts = {"train": [], "val": [], "test": []}
    for r in read_csv(a.split):
        if a.eval_only and r["split"] == "train":
            continue
        r["question"] = src[r["wav_path"]]["prompt"]
        r["answer"] = src[r["wav_path"]]["transcription"] if asr is None else asr[r["wav_path"]]  # 없으면 오류로 멈춘다
        parts[r["split"]].append(r)
    if a.limit_train:
        parts["train"] = random.sample(parts["train"], a.limit_train)
    held = []
    if a.folds:
        held = [r for r in parts["train"] if speaker_fold(r["speaker_id"], a.folds) == a.fold]
        parts["train"] = [r for r in parts["train"] if speaker_fold(r["speaker_id"], a.folds) != a.fold]
        print(f"묶음 {a.fold}/{a.folds}: 학습 {len(parts['train'])} / 빼 둔 학습 문항 {len(held)}", flush=True)
    out.mkdir(parents=True, exist_ok=True)

    if a.eval_only:
        ck = torch.load(OUT / a.eval_only / "best.pt", map_location="cpu", weights_only=False)
        base = ck["base"]
        model = TextScorer(base, [0] * 4, [1] * 4, config=ck["config"])
        model.load_state_dict(ck["model"])
        model.cuda()
        tokenizer = AutoTokenizer.from_pretrained(base)
        epoch = ck["epoch"]
    else:
        tokenizer = AutoTokenizer.from_pretrained(a.base)
        tr, va = Batches(parts["train"], tokenizer, a.batch), Batches(parts["val"], tokenizer, a.batch * 4)
        y = tr.y.numpy()
        model = TextScorer(a.base, y.mean(0), y.std(0)).cuda()
        if a.grad_ckpt:
            model.encoder.gradient_checkpointing_enable()
        opt = torch.optim.AdamW([{"params": model.encoder.parameters(), "lr": a.lr},
                                 {"params": model.head.parameters(), "lr": 5e-4}], weight_decay=0.01)
        steps = len(tr.order(0)) * a.epochs
        warm = max(1, steps // 10)
        sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / warm, max(0.0, (steps - s) / (steps - warm))))
        best, epoch = -math.inf, 0
        for e in range(a.epochs):
            model.train()
            t0, losses = time.perf_counter(), []
            for idx in tr.order((a.seed, e)):
                tok, x, target = tr.get(idx)
                with torch.autocast("cuda", dtype=torch.bfloat16):
                    z = model(tok, x)
                loss = nn.functional.mse_loss(z.float(), (target - model.mean) / model.std)
                opt.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()
                sched.step()
                losses.append(loss.detach())
            m = score_metrics(va.y.numpy(), predict_text(model, va))["mean"]
            loss = torch.stack(losses).mean().item()
            if not math.isfinite(loss):
                raise SystemExit("[중단] 손실이 NaN/Inf 예요.")
            print(f"== 에폭 {e + 1}: 손실 {loss:.4f} | val QWK {m['qwk']:.3f} MAE {m['mae']:.3f} r {m['pearson']:.3f} | {time.perf_counter() - t0:.0f}초 | GPU {torch.cuda.max_memory_reserved() / 2**30:.1f}GiB", flush=True)
            if m["qwk"] > best:
                best, epoch = m["qwk"], e + 1
                torch.save({"model": model.state_dict(), "config": model.encoder.config.to_dict(), "base": a.base, "epoch": epoch}, out / "best.pt")
        model.load_state_dict(torch.load(out / "best.pt", map_location="cpu", weights_only=False)["model"])

    if a.folds:  # 화자 모델 재료: 빼 둔 문항 + val + test 의 예측과 내부 표현
        rows = held + parts["val"] + parts["test"]
        pred, emb = predict_text(model, Batches(rows, tokenizer, 64), pooled=True)
        np.savez(out / "oof.npz", wav_path=np.array([r["wav_path"] for r in rows]), pred=pred.astype(np.float32), emb=emb,
                 held=np.array([len(held)]))
    for s in ("val", "test"):
        pred = predict_text(model, Batches(parts[s], tokenizer, 64))
        save_predictions(out / f"{s}_predictions.csv", parts[s], pred)
        print(report(f"{a.run} {s} (에폭 {epoch})", parts[s], pred, out / f"{s}_report.md"), flush=True)


if __name__ == "__main__":
    main()
