"""wav2vec2 점수 회귀 학습.

시험 실행: python train/train.py --data "D:/Desktop/OPIC/정리" --run pilot --limit-train 1000 --limit-val 200 --epochs 3
본 학습  : python train/train.py --data "D:/Desktop/OPIC/정리" --run full --epochs 8
이어하기 : 같은 명령에 --resume
"""
import argparse
import ctypes
import json
import math
import os
import random
import time

import numpy as np
import torch
from torch.utils.data import DataLoader

from common import DIMS, OUT, read_csv, score_metrics, targets
from model import Clips, EpochBatches, Scorer, collate, eval_loader, predict


def pick(rows, n, seed):
    return rows if not n or n >= len(rows) else random.Random(seed).sample(rows, n)


def save(path, obj):
    """쓰는 도중에 꺼져도 이전 체크포인트가 남도록 임시 파일에 쓴 뒤 바꾼다."""
    tmp = f"{path}.tmp"
    torch.save(obj, tmp)
    os.replace(tmp, path)


def keep_awake():
    """학습하는 동안만 Windows 자동 절전을 막는다. 프로세스가 끝나면 저절로 풀린다 (덮개를 닫으면 절전될 수 있음)."""
    if os.name == "nt":
        if not ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001):
            print("[주의] 자동 절전을 막지 못했어요.", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--run", required=True, help="결과 폴더 이름 (train/out/<run>)")
    ap.add_argument("--base", default="facebook/wav2vec2-base")
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--batch", type=int, default=4)
    ap.add_argument("--accum", type=int, default=4)
    ap.add_argument("--crop", type=float, default=30.0)
    ap.add_argument("--eval-crops", type=int, default=3)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--head-lr", type=float, default=1e-3)
    ap.add_argument("--warmup", type=float, default=0.1)
    ap.add_argument("--amp", choices=["fp16", "bf16"], default="fp16")
    ap.add_argument("--grad-ckpt", action="store_true")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit-train", type=int, default=0)
    ap.add_argument("--limit-val", type=int, default=0)
    ap.add_argument("--save-steps", type=int, default=300, help="이 업데이트 수마다 중간 저장")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--resume", action="store_true")
    a = ap.parse_args()

    out = OUT / a.run
    last = out / "last.pt"
    if last.exists() and not a.resume:
        raise SystemExit(f"[중단] {last} 가 이미 있어요. 이어서 하려면 --resume, 새로 하려면 --run 이름을 바꾸세요.")
    if a.resume and not last.exists():
        raise SystemExit(f"[중단] 이어서 할 {last} 가 없어요.")
    out.mkdir(parents=True, exist_ok=True)
    keep_awake()
    random.seed(a.seed), np.random.seed(a.seed), torch.manual_seed(a.seed)
    torch.backends.cudnn.benchmark = True

    rows = read_csv(a.split)
    tr = pick([r for r in rows if r["split"] == "train"], a.limit_train, a.seed)
    va = pick([r for r in rows if r["split"] == "val"], a.limit_val, a.seed)
    y = targets(tr)
    mean, std = y.mean(0), y.std(0)
    yv = targets(va)
    constant = score_metrics(yv, np.tile(mean, (len(va), 1)))["mean"]["mae"]

    sampler = EpochBatches(len(tr), a.batch, a.seed)
    loader = DataLoader(
        Clips(tr, a.data, a.crop, seed=a.seed), batch_sampler=sampler, num_workers=a.workers,
        collate_fn=collate, pin_memory=True, persistent_workers=a.workers > 0,
    )
    val_loader = eval_loader(va, a.data, a.crop, a.eval_crops, a.batch * 2, a.workers)

    amp = torch.float16 if a.amp == "fp16" else torch.bfloat16
    model = Scorer(a.base, mean, std, grad_ckpt=a.grad_ckpt).cuda()
    body = [p for p in model.encoder.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(
        [{"params": body, "lr": a.lr}, {"params": model.head.parameters(), "lr": a.head_lr}], weight_decay=0.01
    )
    batches = len(tr) // a.batch
    updates = math.ceil(batches / a.accum)
    steps = updates * a.epochs
    warm = max(1, int(steps * a.warmup))
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda s: min((s + 1) / warm, max(0.0, (steps - s) / max(1, steps - warm)))
    )
    scaler = torch.amp.GradScaler("cuda", enabled=a.amp == "fp16")

    # 학습 순서와 일정에 영향을 주는 설정이 같아야 이어서 할 수 있다
    plan = {k: getattr(a, k) for k in ("base", "epochs", "batch", "accum", "crop", "lr", "head_lr", "warmup", "amp", "seed")}
    plan["n_train"] = len(tr)
    epoch0, batch0, step, best, history = 0, 0, 0, -math.inf, []
    if a.resume:
        ck = torch.load(last, map_location="cpu", weights_only=False)
        if ck["plan"] != plan:
            raise SystemExit(f"[중단] 설정이 저장된 학습과 달라요.\n저장: {ck['plan']}\n지금: {plan}")
        model.load_state_dict(ck["model"]), opt.load_state_dict(ck["opt"])
        sched.load_state_dict(ck["sched"]), scaler.load_state_dict(ck["scaler"])
        epoch0, batch0, step, best, history = ck["epoch"], ck["batch"], ck["step"], ck["best"], ck["history"]
        print(f"이어서 시작: 에폭 {epoch0 + 1}, 배치 {batch0}, 업데이트 {step}", flush=True)

    def checkpoint(epoch, batch):
        save(last, {
            "model": model.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(),
            "scaler": scaler.state_dict(), "epoch": epoch, "batch": batch, "step": step,
            "best": best, "history": history, "plan": plan,
        })

    print(f"train {len(tr)} / val {len(va)} / 업데이트 {steps} / 평균만 찍을 때 val MAE {constant:.3f}", flush=True)
    for epoch in range(epoch0, a.epochs):
        model.train()
        sampler.epoch, sampler.start = epoch, batch0
        losses, skipped = [], 0
        torch.cuda.reset_peak_memory_stats()
        torch.cuda.synchronize()
        t0 = time.perf_counter()
        tmark, done = None, 0
        for b, (x, lengths, target, _) in enumerate(loader, start=batch0):
            x, lengths, target = (t.cuda(non_blocking=True) for t in (x, lengths, target))
            group = min(a.accum, batches - b // a.accum * a.accum)
            with torch.autocast("cuda", dtype=amp):
                pred = model(x, lengths)
            loss = torch.nn.functional.mse_loss(pred.float(), (target - model.mean) / model.std)
            scaler.scale(loss / group).backward()
            losses.append(loss.detach())
            done += 1
            if (b + 1) % a.accum and b + 1 != batches:
                continue
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_([p for p in model.parameters() if p.requires_grad], 1.0)
            before = scaler.get_scale()
            scaler.step(opt)
            scaler.update()
            skipped += scaler.get_scale() < before
            opt.zero_grad(set_to_none=True)
            sched.step()
            step += 1
            if tmark is None and done >= 5 * a.accum:  # 워커 시작과 첫 배치 준비 시간을 뺀 속도
                torch.cuda.synchronize()
                tmark = (time.perf_counter(), done)
            if step % 10 == 0:
                recent = torch.stack(losses[-10 * a.accum:]).mean().item()
                if not math.isfinite(recent):
                    raise SystemExit("[중단] 손실이 NaN/Inf 예요.")
                print(f"에폭 {epoch + 1} 업데이트 {step}/{steps} 손실 {recent:.4f} lr {sched.get_last_lr()[0]:.2e}", flush=True)
            if step % a.save_steps == 0 and b + 1 != batches:
                checkpoint(epoch, b + 1)
        torch.cuda.synchronize()
        t1 = time.perf_counter()
        per_batch = (t1 - tmark[0]) / (done - tmark[1]) if tmark and done > tmark[1] else float("nan")
        mem = torch.cuda.max_memory_allocated() / 2**30, torch.cuda.max_memory_reserved() / 2**30

        metrics = score_metrics(yv, predict(model, val_loader, len(va), amp))
        rec = {
            "epoch": epoch + 1, "train_loss": torch.stack(losses).mean().item(), "val": metrics,
            "val_mae_constant": constant, "train_seconds": t1 - t0, "seconds_per_batch": per_batch,
            "val_seconds": time.perf_counter() - t1, "val_crops": len(val_loader.dataset),
            "peak_alloc_gib": mem[0], "peak_reserved_gib": mem[1], "amp_skipped": skipped, "resumed_at_batch": batch0,
        }
        history.append(rec)
        m = metrics["mean"]
        print(
            f"== 에폭 {epoch + 1}: 손실 {rec['train_loss']:.4f} | val QWK {m['qwk']:.3f} MAE {m['mae']:.3f} r {m['pearson']:.3f}"
            f" | 학습 {rec['train_seconds']:.0f}초 (배치당 {per_batch:.3f}초) 평가 {rec['val_seconds']:.0f}초"
            f" | GPU {mem[0]:.2f}/{mem[1]:.2f}GiB | 건너뛴 업데이트 {skipped}", flush=True,
        )
        if m["qwk"] > best:
            best = m["qwk"]
            save(out / "best.pt", {
                "model": model.state_dict(), "config": model.encoder.config.to_dict(),
                "crop": a.crop, "epoch": epoch + 1, "val": metrics,
            })
        batch0 = 0
        checkpoint(epoch + 1, 0)
        (out / "history.json").write_text(json.dumps({"args": vars(a), "history": history}, ensure_ascii=False, indent=2), "utf-8")


if __name__ == "__main__":
    main()
