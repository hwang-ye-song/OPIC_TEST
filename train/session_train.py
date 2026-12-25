"""시험 전체(한 화자의 질문 15개와 답변 15개, 답변 음성)를 한 번에 읽고 문항마다 점수를 내는 모델.

문항을 하나씩 채점하면 같은 사람 안의 답변 차이를 배우기 어렵다. 여기서는 모델이 다른 답변을 글자 단위로 비교하면서 채점한다.
답변 글 뒤에 그 답변의 30초 음성 조각 벡터(extract_frozen.py)를 '음성 토큰'으로 끼워 넣는다.

python train/session_train.py --data "D:/Desktop/OPIC/정리" --asr train/out/asr.csv --frozen train/out/frozen --run session_mb
--base 에 Qwen3 같은 LLM 을 주면 --lora 로 학습하고, 시험 끝에 붙인 '점수' 자리에서 점수를 읽는다.
--folds 4 --fold i 는 그 묶음 화자를 빼고 학습해 speaker_train.py 에 넣을 oof.npz 를 만든다. 전체 순서는 session_plan.sh 에 있다.
중간에 꺼져도 같은 명령으로 마지막으로 끝난 에폭 다음부터 잇는다.
"""
import argparse
import json
import os
import pickle
import random
import time

import numpy as np
import torch
from torch import nn
from transformers import AutoConfig, AutoModel, AutoTokenizer

from common import DIMS, OUT, keep_awake, read_csv, report, save_predictions, score_metrics, targets
from rater_agreement import GRADES, cutoffs, speaker_means
from speaker_train import load_frozen
from text_train import features, speaker_fold


def within_r(y, p, speakers):
    """화자 평균을 뺀 값끼리의 상관 (항목 평균). 같은 사람 안에서 어느 답변이 나은지 맞히는 정도."""
    i = np.unique(speakers, return_inverse=True)[1]
    n = np.bincount(i)
    d = [v - (np.stack([np.bincount(i, v[:, k]) for k in range(v.shape[1])], 1) / n[:, None])[i] for v in (y, p)]
    return float(np.mean([np.corrcoef(d[0][:, k], d[1][:, k])[0, 1] for k in range(y.shape[1])]))


class Sessions:
    """화자마다 (질문 토큰, 답변 토큰, 음성 조각, 길이 특징, 채점자 점수) 를 미리 만들어 둔다."""

    def __init__(self, rows, tok, answers, audio, raters, rater_ids, causal, human=None, max_answer=400):
        by = {}
        for r in rows:
            by.setdefault(r["speaker_id"], []).append(r)
        self.ids = list(by)
        self.rows = [sorted(by[s], key=lambda r: int(r["question_no"])) for s in self.ids]
        self.causal = causal
        self.sep = tok.sep_token_id if not causal else tok.encode("\n", add_special_tokens=False)[0]
        self.cls = [tok.cls_token_id] if not causal else []
        enc = lambda t: tok.encode(t, add_special_tokens=False)
        ans = lambda t: enc(("Answer: " if causal else "") + t)[:max_answer]
        self.items = []
        for v in self.rows:
            one = []
            for r in v:
                no, w = int(r["question_no"]), r["wav_path"]
                s, r1, r2 = raters[os.path.basename(w)[:-4]]
                o = {"q": enc(f"Question {no}: {r['question']}"), "a": ans(answers[w]), "h": ans(human[w]) if human else None,
                     "score": enc(f"Score {no}:") if causal else [], "no": no, "au": audio[w] if audio else None,
                     "x": features(float(r["seconds"]), answers[w]), "y": [[float(s[d][j]) for d in range(4)] for j in (0, 1)],
                     "rid": [rater_ids.setdefault(r1, len(rater_ids)), rater_ids.setdefault(r2, len(rater_ids))]}
                o["n"] = len(o["q"]) + max(len(o["a"]), len(o["h"] or [])) + len(o["score"]) + 3 + (len(o["au"]) if audio else 0)
                one.append(o)
            self.items.append(one)
        self.grade = np.array([GRADES.index(v[0]["grade"]) for v in self.rows])

    def __len__(self):
        return len(self.ids)

    def build(self, i, rng=None, a=None):
        """토큰 줄, 음성 토큰 자리, 답변 번호표(점수를 읽을 토큰에만 0 이상). rng 를 주면 학습용으로 답변을 빼고 섞는다."""
        one = self.items[i]
        it = list(range(len(one)))
        if rng is not None:
            it = [j for j in it if rng.random() >= a.drop] or it
            while len(it) > 1 and sum(one[j]["n"] for j in it) > a.max_tokens:  # 아주 긴 시험은 답변을 더 빼서 메모리를 지킨다
                it.pop(int(rng.integers(len(it))))
            if rng.random() < a.shuffle:
                it = [it[j] for j in rng.permutation(len(it))]
        ids, seg, apos, avec = list(self.cls), [-1] * len(self.cls), [], []
        for n, j in enumerate(it):
            o = one[j]
            mark = -1 if self.causal else n
            text = o["h"] if rng is not None and o["h"] and rng.random() < a.mix_human else o["a"]
            ids += o["q"] + [self.sep] + text
            seg += [-1] * (len(o["q"]) + 1) + [mark] * len(text)
            if o["au"] is not None:
                c = len(o["au"])
                apos += range(len(ids), len(ids) + c)
                avec.append(o["au"])
                ids += [self.sep] * c
                seg += [mark] * c
            ids.append(self.sep)
            seg.append(mark)
        if self.causal:  # 뒤쪽 답변까지 다 읽은 다음 점수를 낸다
            for n, j in enumerate(it):
                s = one[j]["score"]
                ids += s + [self.sep]
                seg += [-1] * (len(s) - 1) + [n, -1]
        pick = [one[j] for j in it]
        t = lambda v, d=torch.long: torch.as_tensor(np.asarray(v), dtype=d).cuda(non_blocking=True)
        return {"ids": t(ids), "seg": t(seg), "apos": t(apos), "avec": t(np.concatenate(avec), torch.float32) if avec else None,
                "x": t([o["x"] for o in pick], torch.float32), "n": len(it), "y": t([o["y"] for o in pick], torch.float32),
                "rid": t([o["rid"] for o in pick]), "body": t([o["no"] != 1 for o in pick], torch.float32),
                "grade": t([self.grade[i]])}


class SessionScorer(nn.Module):
    def __init__(self, base, audio_dim, mean, causal, lora=0, ckpt=False):
        super().__init__()
        # 허브 커널(triton 필요)은 Windows 에서 못 써서 끈다
        self.encoder = AutoModel.from_pretrained(base, dtype=torch.bfloat16 if causal else torch.float32, attn_implementation="sdpa",
                                                 use_kernels=False)
        self.encoder.config.use_cache = False
        h = self.encoder.config.hidden_size
        self.scale = float(self.encoder.get_input_embeddings().weight.detach().float().std())
        if ckpt:
            self.encoder.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        if lora:
            from peft import LoraConfig, get_peft_model
            self.encoder = get_peft_model(self.encoder, LoraConfig(
                r=lora, lora_alpha=2 * lora, lora_dropout=0.05,
                target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]))
        self.audio = nn.Sequential(nn.LayerNorm(audio_dim), nn.Linear(audio_dim, 512), nn.GELU(), nn.Linear(512, h),
                                   nn.LayerNorm(h, elementwise_affine=False)) if audio_dim else None
        self.head = nn.Sequential(nn.Linear(h + 3, 256), nn.GELU(), nn.Dropout(0.1), nn.Linear(256, len(DIMS)))
        self.grade = nn.Sequential(nn.Linear(h, 128), nn.GELU(), nn.Dropout(0.1), nn.Linear(128, len(GRADES)))
        self.norm = nn.LayerNorm(h) if causal else nn.Identity()
        self.register_buffer("mean", torch.as_tensor(mean).float())

    def forward(self, b):
        e = self.encoder.get_input_embeddings()(b["ids"])
        if b["avec"] is not None and self.audio is not None:
            e = e.index_copy(0, b["apos"], (self.audio(b["avec"]) * self.scale).to(e.dtype))
        h = self.encoder(inputs_embeds=e[None], attention_mask=torch.ones_like(b["ids"])[None]).last_hidden_state[0].float()
        m = b["seg"] >= 0
        n = torch.zeros(b["n"], device=h.device).index_add(0, b["seg"][m], torch.ones(int(m.sum()), device=h.device))
        v = torch.zeros(b["n"], h.shape[1], device=h.device).index_add(0, b["seg"][m], h[m]) / n[:, None]
        v = self.norm(v)
        w = b["body"] if b["body"].sum() > 0 else torch.ones_like(b["body"])  # 등급은 1번 자기소개를 빼고
        return self.head(torch.cat([v, b["x"]], 1)) + self.mean, self.grade((v * w[:, None]).sum(0) / w.sum()), v


@torch.no_grad()
def predict(model, data):
    """문항 행, 점수, 화자별 등급 확률, 문항별 내부 표현."""
    model.eval()
    out, prob, emb = [], [], []
    for i in range(len(data)):
        with torch.autocast("cuda", dtype=torch.bfloat16):
            z, g, v = model(data.build(i))
        out.append(z.float().cpu().numpy()), prob.append(g.float().softmax(-1).cpu().numpy())
        emb.append(v.float().half().cpu().numpy())
    return [r for v in data.rows for r in v], np.concatenate(out).astype(float), np.stack(prob), np.concatenate(emb)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--asr", required=True)
    ap.add_argument("--frozen", help="extract_frozen.py 결과 폴더. 없으면 글만 쓴다")
    ap.add_argument("--max-chunks", type=int, default=8)
    ap.add_argument("--run", required=True)
    ap.add_argument("--base", default="answerdotai/ModernBERT-base")
    ap.add_argument("--lora", type=int, default=0, help="LLM 을 LoRA 로 학습할 때의 r")
    ap.add_argument("--grad-ckpt", action="store_true")
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--accum", type=int, default=4, help="화자 몇 명마다 한 번 업데이트할지")
    ap.add_argument("--lr", type=float, default=5e-5)
    ap.add_argument("--head-lr", type=float, default=3e-4)
    ap.add_argument("--drop", type=float, default=0.15, help="학습 때 답변을 무작위로 빼는 비율")
    ap.add_argument("--shuffle", type=float, default=0.5, help="학습 때 답변 순서를 섞는 비율")
    ap.add_argument("--mix-human", type=float, default=0.0, help="학습 때 자동 받아쓰기 대신 사람이 받아쓴 글을 쓰는 비율")
    ap.add_argument("--max-tokens", type=int, default=5500, help="학습 때 시험 하나의 최대 토큰 수 (넘으면 답변을 뺀다)")
    ap.add_argument("--rater-bias", type=float, default=0.1)
    ap.add_argument("--grade-w", type=float, default=0.2)
    ap.add_argument("--limit", type=int, default=0, help="동작 확인용: 가장 긴 시험 이만큼만")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--folds", type=int, default=0)
    ap.add_argument("--fold", type=int, default=-1, help="이 묶음의 학습 화자를 빼고 학습한 뒤 그 화자들도 예측해 oof.npz 로 저장")
    a = ap.parse_args()
    out = OUT / a.run
    if (out / "result.json").exists():
        raise SystemExit(f"[중단] {out} 가 이미 있어요. --run 이름을 바꾸세요.")
    out.mkdir(parents=True, exist_ok=True)
    keep_awake()
    torch.cuda.set_per_process_memory_fraction(0.93)
    random.seed(a.seed), np.random.seed(a.seed), torch.manual_seed(a.seed)

    src = {r["wav_path"]: r for r in read_csv(os.path.join(a.data, "manifest.csv"))}
    answers = {r["wav_path"]: r["text"] for r in read_csv(a.asr)}
    human = {w: r["transcription"] for w, r in src.items()} if a.mix_human else None
    raters, rater_ids = pickle.load(open(OUT / "raters.pkl", "rb")), {}
    parts = {"train": [], "val": [], "test": [], "held": []}
    for r in read_csv(a.split):
        r["question"] = src[r["wav_path"]]["prompt"]
        held = a.folds and r["split"] == "train" and speaker_fold(r["speaker_id"], a.folds) == a.fold
        parts["held" if held else r["split"]].append(r)
    if a.limit:
        for p in parts:
            size = {}
            for r in parts[p]:
                size[r["speaker_id"]] = size.get(r["speaker_id"], 0) + len(answers[r["wav_path"]])
            keep = set(sorted(size, key=size.get)[-a.limit:])
            parts[p] = [r for r in parts[p] if r["speaker_id"] in keep]
    causal = AutoConfig.from_pretrained(a.base).model_type.startswith(("qwen", "llama", "gemma", "mistral"))
    tok = AutoTokenizer.from_pretrained(a.base)
    audio = load_frozen(a.frozen, a.max_chunks) if a.frozen else None
    adim = next(iter(audio.values())).shape[1] if audio else 0
    make = lambda p: Sessions(parts[p], tok, answers, audio, raters, rater_ids, causal, human if p == "train" else None)
    tr, va = make("train"), make("val")
    L = [sum(o["n"] for o in v) for v in tr.items]
    print(f"학습 화자 {len(tr)}명, 검증 {len(va)}명 | 시험 하나의 토큰 수 평균 {np.mean(L):.0f} 최대 {np.max(L)}, "
          f"{a.max_tokens} 넘는 시험 {np.mean(np.array(L) > a.max_tokens):.1%}", flush=True)

    model = SessionScorer(a.base, adim, targets(parts["train"]).mean(0), causal, a.lora, a.grad_ckpt).cuda()
    bias = nn.Embedding(len(rater_ids) + 1, 4).cuda()  # 채점자마다 항목별로 후하거나 짠 정도. 모델은 채점자를 뺀 점수를 배운다
    nn.init.zeros_(bias.weight)
    enc = [p for p in model.encoder.parameters() if p.requires_grad]
    rest = [p for n, p in model.named_parameters() if not n.startswith("encoder.") and p.requires_grad] + [bias.weight]
    opt = torch.optim.AdamW([{"params": enc, "lr": a.lr}, {"params": rest, "lr": a.head_lr}], weight_decay=0.01, fused=True)
    steps = a.epochs * (len(tr) // a.accum)
    warm = max(1, int(0.08 * steps))
    sch = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / warm, max(0.0, (steps - s) / max(1, steps - warm))))
    cuts = cutoffs(*speaker_means(parts["train"], targets(parts["train"])))
    print(f"학습할 값 {sum(p.numel() for p in enc + rest) / 1e6:.1f}M개 | 업데이트 {steps}번", flush=True)

    best, hist, state, first, last, avg, navg = -1, [], None, 1, out / "last.pt", None, 0
    weights = lambda: {n: q.detach().float().cpu().clone() for n, q in model.named_parameters() if q.requires_grad}

    def check(name, ep, note=""):
        """val 로 재고, 지금까지 중 가장 좋으면 저장한다."""
        nonlocal best, state
        rows, p, prob, _ = predict(model, va)
        y = targets(rows).astype(float)
        m, wr = score_metrics(y, p)["mean"], within_r(y, p, [r["speaker_id"] for r in rows])
        x, g = speaker_means(rows, p)
        cut = float((np.searchsorted(cuts, x, side="right") == g).mean())
        print(f"== {name}: val QWK {m['qwk']:.4f} MAE {m['mae']:.4f} r {m['pearson']:.4f} 화자 안 r {wr:.3f} | "
              f"등급 직접 {(prob.argmax(1) == va.grade).mean():.3f} 경계 {cut:.3f}{note}", flush=True)
        hist.append({"name": name, "epoch": ep, **{k: float(v) for k, v in m.items()}, "within": wr, "cut": cut})
        if m["pearson"] + m["qwk"] > best:
            best, state = m["pearson"] + m["qwk"], weights()
            save_predictions(out / "val_predictions.csv", rows, p)
            np.savez(out / "val_grade.npz", speaker=np.array(va.ids), prob=prob)
            report(f"{a.run} val ({name})", rows, p, out / "val_report.md")
            torch.save({"model": state, "bias": bias.weight.detach().cpu(), "args": vars(a), "rater_ids": rater_ids, "name": name}, out / "best.pt")

    if last.exists():  # 중간에 꺼졌으면 마지막으로 끝난 에폭 다음부터 잇는다
        ck = torch.load(last, map_location="cpu", weights_only=False)
        model.load_state_dict(ck["model"], strict=False), bias.load_state_dict(ck["bias"])
        opt.load_state_dict(ck["opt"]), sch.load_state_dict(ck["sch"])
        first, best, hist, avg, navg = ck["epoch"] + 1, ck["best"], ck["hist"], ck["avg"], ck["navg"]
        state = torch.load(out / "best.pt", map_location="cpu", weights_only=False)["model"]
        print(f"에폭 {ck['epoch']} 다음부터 이어서 학습", flush=True)
        del ck
    for ep in range(first, a.epochs + 1):
        rng = np.random.default_rng([a.seed, ep])  # 이어서 학습해도 순서가 같다
        model.train()
        t0, tot, k = time.time(), 0.0, 0
        for n, i in enumerate(rng.permutation(len(tr))[: len(tr) // a.accum * a.accum]):
            b = tr.build(i, rng, a)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                z, g, _ = model(b)
            r = bias(b["rid"])
            loss = ((z.float()[:, None] + r - b["y"]) ** 2).mean() + a.rater_bias * (r ** 2).mean()
            loss = loss + a.grade_w * nn.functional.cross_entropy(g.float()[None], b["grade"])
            (loss / a.accum).backward()
            tot, k = tot + loss.item(), k + 1
            if (n + 1) % a.accum == 0:
                nn.utils.clip_grad_norm_(enc + rest, 1.0)
                opt.step(), opt.zero_grad(set_to_none=True), sch.step()
            if (n + 1) % 200 == 0:
                print(f"  에폭 {ep} 화자 {n + 1}/{len(tr)} | 손실 {tot / k:.4f} | 화자당 {(time.time() - t0) / k:.2f}초", flush=True)
        check(f"에폭 {ep}", ep, f" | 손실 {tot / k:.4f} {time.time() - t0:.0f}초 GPU {torch.cuda.max_memory_allocated() / 2**30:.1f}GiB")
        now = weights()
        if ep > a.epochs // 2:  # 뒤쪽 절반 에폭의 가중치 평균
            navg += 1
            avg = now if avg is None else {n: avg[n] + (now[n] - avg[n]) / navg for n in avg}
        torch.save({"model": now, "bias": bias.state_dict(), "opt": opt.state_dict(), "sch": sch.state_dict(), "epoch": ep,
                    "best": best, "hist": hist, "avg": avg, "navg": navg}, out / "last.tmp")
        os.replace(out / "last.tmp", last)
    if navg > 1:
        model.load_state_dict(avg, strict=False)
        check(f"뒤쪽 {navg}에폭 가중치 평균", 0)
    model.load_state_dict(state, strict=False)
    te = predict(model, make("test"))
    save_predictions(out / "test_predictions.csv", te[0], te[1])  # 점수는 내지 않는다. 마지막에 fuse.py 로 한 번만 잰다
    if a.folds:
        got = [predict(model, make("held")), predict(model, va), te]
        np.savez(out / "oof.npz", wav_path=np.array([r["wav_path"] for g in got for r in g[0]]),
                 pred=np.concatenate([g[1] for g in got]).astype(np.float32), emb=np.concatenate([g[3] for g in got]),
                 held=np.array([len(got[0][0])]))
    (out / "result.json").write_text(json.dumps({"history": hist, "args": vars(a)}, ensure_ascii=False, indent=2), "utf-8")
    last.unlink(missing_ok=True)
    print("끝", flush=True)


if __name__ == "__main__":
    main()
