"""작은 공개 LLM 에 LoRA 를 달아 질문 + 답변 글(+ 길이·말하기 속도)로 점수 4개를 예측한다. text_train.py 의 RoBERTa 자리에 LLM 을 넣은 실험.

python train/llm_train.py --data "D:/Desktop/OPIC/정리" --run llm --asr train/out/asr.csv
같은 명령을 다시 실행하면 last.pt 에서 이어서 한다 (에폭 중간 포함). 끝나면 val·test 예측을 저장한다.
"""
import argparse
import math
import os

os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")  # 메모리 조각으로 생기는 OOM 줄이기 (torch 보다 먼저)
import random
import time

import numpy as np
import torch
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from torch import nn
from transformers import AutoModel, AutoTokenizer, BitsAndBytesConfig

from common import DIMS, OUT, keep_awake, read_csv, report, save_predictions, score_metrics, targets
from text_train import features

TARGETS = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]


def prompt(q, a):
    return f"OPIc speaking test.\nQuestion: {q}\nTest taker's answer (speech transcript): {a}"


class LLMScorer(nn.Module):
    def __init__(self, base, mean, std, rank, grad_ckpt, qlora=False):
        super().__init__()
        quant = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16,
                                   bnb_4bit_use_double_quant=True) if qlora else None
        # 허브 커널(triton 필요)은 Windows 에서 못 써서 끈다
        enc = AutoModel.from_pretrained(base, dtype=torch.bfloat16, use_kernels=False, quantization_config=quant,
                                        device_map={"": 0} if qlora else None)
        if qlora:  # 4비트로 올린 가중치는 얼리고 LoRA 만 학습 (QLoRA)
            enc = prepare_model_for_kbit_training(enc, use_gradient_checkpointing=grad_ckpt,
                                                  gradient_checkpointing_kwargs={"use_reentrant": False})
        elif grad_ckpt:
            enc.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
            enc.enable_input_require_grads()
        self.encoder = get_peft_model(enc, LoraConfig(r=rank, lora_alpha=2 * rank, lora_dropout=0.05, target_modules=TARGETS))
        h = enc.config.hidden_size
        self.head = nn.Sequential(nn.Linear(h + 3, 256), nn.GELU(), nn.Dropout(0.1), nn.Linear(256, len(DIMS)))
        self.register_buffer("mean", torch.as_tensor(mean).float())
        self.register_buffer("std", torch.as_tensor(std).float())

    def forward(self, tok, extra):
        h = self.encoder(input_ids=tok["input_ids"], attention_mask=tok["attention_mask"]).last_hidden_state.float()
        mask = tok["attention_mask"].unsqueeze(-1)
        return self.head(torch.cat([(h * mask).sum(1) / mask.sum(1), extra], 1))

    def trainable_state(self):
        keep = {n for n, p in self.named_parameters() if p.requires_grad}
        return {k: v.detach().cpu() for k, v in self.state_dict().items() if k in keep or k in ("mean", "std")}


class Batches:
    def __init__(self, rows, tokenizer, batch, max_len):
        self.text = [prompt(r["question"], r["answer"]) for r in rows]
        self.x = torch.tensor([features(float(r["seconds"]), r["answer"]) for r in rows])
        self.y = torch.from_numpy(targets(rows))
        self.tok, self.batch, self.max_len = tokenizer, batch, max_len

    def get(self, idx):
        t = self.tok([self.text[i] for i in idx], truncation=True, max_length=self.max_len, padding=True, return_tensors="pt")
        return {k: v.cuda() for k, v in t.items()}, self.x[idx].cuda(), self.y[idx].cuda()

    def order(self, seed=None):
        n = len(self.text)
        if seed is None:
            o = sorted(range(n), key=lambda i: len(self.text[i]))
        else:
            o = np.random.default_rng(seed).permutation(n).tolist()
            n -= n % self.batch
        return [o[i:i + self.batch] for i in range(0, n, self.batch)]


@torch.no_grad()
def predict(model, data):
    model.eval()
    out = np.zeros((len(data.text), len(DIMS)))
    for idx in data.order():
        tok, x, _ = data.get(idx)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            z = model(tok, x)
        out[idx] = (z.float() * model.std + model.mean).cpu().numpy()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--run", required=True)
    ap.add_argument("--base", default="Qwen/Qwen3-1.7B-Base")
    ap.add_argument("--asr", required=True, help="받아쓰기 csv (실제 앱과 같은 조건)")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--batch", type=int, default=4)
    ap.add_argument("--accum", type=int, default=4)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--max-len", type=int, default=512)
    ap.add_argument("--save-steps", type=int, default=200, help="이 업데이트마다 last.pt 저장")
    ap.add_argument("--limit-train", type=int, default=0)
    ap.add_argument("--limit-eval", type=int, default=0, help="시험 학습에서 val 일부로만 재기")
    ap.add_argument("--no-grad-ckpt", action="store_true")
    ap.add_argument("--eval-batch", type=int, default=0, help="평가 배치 (기본: 4비트면 학습 배치와 같게, 아니면 4배)")
    ap.add_argument("--qlora", action="store_true", help="기반 모델을 4비트로 올린다 (8GB 에 안 들어가는 큰 모델)")
    ap.add_argument("--seed", type=int, default=42)
    a = ap.parse_args()
    out = OUT / a.run
    out.mkdir(parents=True, exist_ok=True)
    if (out / "test_predictions.csv").exists() or (a.limit_train and (out / "val_predictions.csv").exists()):
        raise SystemExit(f"[끝남] {out} 는 이미 끝났어요.")
    keep_awake()
    torch.cuda.set_per_process_memory_fraction(0.93)
    random.seed(a.seed), np.random.seed(a.seed), torch.manual_seed(a.seed)

    src = {r["wav_path"]: r for r in read_csv(os.path.join(a.data, "manifest.csv"))}
    asr = {r["wav_path"]: r["text"] for r in read_csv(a.asr)}
    parts = {"train": [], "val": [], "test": []}
    for r in read_csv(a.split):
        r["question"], r["answer"] = src[r["wav_path"]]["prompt"], asr[r["wav_path"]]
        parts[r["split"]].append(r)
    if a.limit_train:
        parts["train"] = random.Random(a.seed).sample(parts["train"], a.limit_train)
    if a.limit_eval:
        parts["val"] = random.Random(a.seed).sample(parts["val"], a.limit_eval)

    tokenizer = AutoTokenizer.from_pretrained(a.base)
    tokenizer.padding_side = "right"
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    tr = Batches(parts["train"], tokenizer, a.batch, a.max_len)
    eb = a.eval_batch or (a.batch if a.qlora else a.batch * 4)  # 4B 는 평가 배치 16 에서 OOM 이 났다
    va = Batches(parts["val"], tokenizer, eb, a.max_len)
    y = tr.y.numpy()
    model = LLMScorer(a.base, y.mean(0), y.std(0), a.rank, not a.no_grad_ckpt, a.qlora).cuda()
    params = [p for p in model.encoder.parameters() if p.requires_grad]
    print(f"{a.base}: 학습 파라미터 {sum(p.numel() for p in params) / 1e6:.1f}M, train {len(tr.text)}, val {len(va.text)}", flush=True)
    opt = torch.optim.AdamW([{"params": params, "lr": a.lr}, {"params": model.head.parameters(), "lr": 5e-4}], weight_decay=0.01)
    per_epoch = len(tr.order(0)) // a.accum
    steps = per_epoch * a.epochs
    warm = max(1, steps // 20)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / warm, max(0.0, (steps - s) / max(1, steps - warm))))

    state = {"epoch": 0, "update": 0, "best": -math.inf, "best_epoch": 0, "history": []}
    if (out / "last.pt").exists():
        ck = torch.load(out / "last.pt", map_location="cpu", weights_only=False)
        model.load_state_dict(ck["model"], strict=False)
        opt.load_state_dict(ck["opt"])
        sched.load_state_dict(ck["sched"])
        state = ck["state"]
        print(f"이어서 학습: 에폭 {state['epoch'] + 1}, 업데이트 {state['update']}/{per_epoch}", flush=True)

    def save_last():
        tmp = out / "last.pt.tmp"
        torch.save({"model": model.trainable_state(), "opt": opt.state_dict(), "sched": sched.state_dict(), "state": state}, tmp)
        os.replace(tmp, out / "last.pt")

    while state["epoch"] < a.epochs:
        e = state["epoch"]
        model.train()
        batches = tr.order((a.seed, e))
        t0, losses = time.perf_counter(), []
        start = state["update"] * a.accum
        for b, idx in enumerate(batches[start:per_epoch * a.accum], start):
            tok, x, target = tr.get(idx)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                z = model(tok, x)
            loss = nn.functional.mse_loss(z.float(), (target - model.mean) / model.std)
            (loss / a.accum).backward()
            losses.append(loss.detach())
            if (b + 1) % a.accum:
                continue
            nn.utils.clip_grad_norm_([p for g in opt.param_groups for p in g["params"]], 1.0)
            opt.step()
            sched.step()
            opt.zero_grad(set_to_none=True)
            state["update"] += 1
            u = state["update"]
            if u % 50 == 0:
                done = (b + 1 - start) * a.batch
                sec = (time.perf_counter() - t0) / done
                left = (per_epoch - u) * a.accum * a.batch * sec + (a.epochs - e - 1) * per_epoch * a.accum * a.batch * sec
                print(f"  에폭 {e + 1} 업데이트 {u}/{per_epoch} | 손실 {torch.stack(losses[-50 * a.accum:]).mean().item():.4f} | "
                      f"샘플당 {sec:.3f}초 | 남은 학습 약 {left / 3600:.1f}시간 | GPU {torch.cuda.max_memory_reserved() / 2**30:.1f}GiB", flush=True)
                if not math.isfinite(losses[-1].item()):
                    raise SystemExit("[중단] 손실이 NaN/Inf 예요.")
            if u % a.save_steps == 0:
                save_last()
        save_last()  # 평가에서 멈춰도 학습한 에폭은 남게
        t1 = time.perf_counter()
        m = score_metrics(va.y.numpy(), predict(model, va))["mean"]
        print(f"== 에폭 {e + 1}: val QWK {m['qwk']:.3f} MAE {m['mae']:.3f} r {m['pearson']:.3f} | 학습 {t1 - t0:.0f}초 평가 {time.perf_counter() - t1:.0f}초 | "
              f"GPU {torch.cuda.max_memory_reserved() / 2**30:.1f}GiB", flush=True)
        state["history"].append({"epoch": e + 1, **m})
        if m["qwk"] > state["best"]:
            state["best"], state["best_epoch"] = m["qwk"], e + 1
            torch.save({"model": model.trainable_state(), "base": a.base, "rank": a.rank, "max_len": a.max_len, "epoch": e + 1}, out / "best.pt")
        state["epoch"], state["update"] = e + 1, 0
        save_last()

    model.load_state_dict(torch.load(out / "best.pt", map_location="cpu", weights_only=False)["model"], strict=False)
    for s in ("val",) if a.limit_train else ("val", "test"):  # 시험 학습은 test 를 보지 않는다
        pred = predict(model, Batches(parts[s], tokenizer, eb, a.max_len))
        save_predictions(out / f"{s}_predictions.csv", parts[s], pred)
        print(report(f"{a.run} {s} (에폭 {state['best_epoch']})", parts[s], pred, out / f"{s}_report.md"), flush=True)


if __name__ == "__main__":
    main()
