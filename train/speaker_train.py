"""화자 단위 모델: 한 사람의 답변(최대 15개)을 한꺼번에 보고 문항 점수와 최종 등급을 함께 예측한다.

재료는 text_train.py --folds K --fold i 로 만든 oof.npz 들이다. 학습 문항은 그 문항을 빼고 학습한 모델의 예측과
내부 표현을 쓰고, val·test 는 K 개 모델의 평균을 쓴다. 고르는 것은 val 로만 한다.

python train/speaker_train.py --data "D:/Desktop/OPIC/정리" --oof text_f0 text_f1 text_f2 text_f3 --asr train/out/asr.csv --run speaker
"""
import argparse
import collections
import json
import os

import numpy as np
import torch
from torch import nn

from common import keep_awake, DIMS, OUT, read_csv, report, save_predictions, score_metrics, targets
from rater_agreement import GRADES, cutoffs, speaker_means
from text_train import features


def load_oof(runs):
    """문항별 예측(4)과 내부 표현. 학습 문항은 한 묶음에서, val·test 는 묶음 평균."""
    pred, emb, n, folds = {}, {}, collections.Counter(), []
    for run in runs:
        folds.append({})
        z = dict(np.load(OUT / run / "oof.npz"))  # NpzFile 은 열 때마다 다시 읽으므로 한 번에 꺼낸다
        held, P, Em = int(z["held"][0]), z["pred"], z["emb"].astype(np.float32)
        for i, w in enumerate(z["wav_path"]):
            w = str(w)
            p, e = P[i], Em[i]
            if i < held:  # 학습 문항: 그 문항을 본 적 없는 모델의 값
                pred[w], emb[w], n[w] = p, e, -1
            else:
                folds[-1][w] = (p, e)
            if i >= held and n[w] >= 0:
                pred[w] = pred.get(w, 0) + p
                emb[w] = emb.get(w, 0) + e
                n[w] += 1
    for w, k in n.items():
        if k > 0:
            pred[w], emb[w] = pred[w] / k, emb[w] / k
    return pred, emb, folds


def join_oof(groups, rows=None):
    """여러 문항 모델의 묶음 결과를 하나로: 예측은 평균, 내부 표현은 이어 붙인다.
    rows(학습 문항)를 주면 평균 대신, 학습 문항의 묶음 예측에서 최소제곱으로 구한 항목별 가중치(합은 1)로 합친다."""
    G = [load_oof(g) for g in groups if g]
    mix = lambda P: np.mean(P, 0)
    if rows:
        Z = np.stack([[g[0][r["wav_path"]] for g in G] for r in rows])  # (문항, 모델, 4)
        Y = targets(rows)
        W = np.stack([np.linalg.lstsq(Z[:, 1:, d] - Z[:, :1, d], Y[:, d] - Z[:, 0, d], rcond=None)[0] for d in range(4)])
        W = np.c_[1 - W.sum(1), W]
        print("문항 모델 가중치 (항목 x 모델)\n", W.round(3), flush=True)
        mix = lambda P: (np.asarray(P).T * W).sum(1).astype(np.float32)
    cat = lambda v: (mix([p for p, _ in v]), np.concatenate([e for _, e in v]))
    one = {w: cat([(g[0][w], g[1][w]) for g in G]) for w in G[0][0]}
    F = [{w: cat([g[2][k][w] for g in G]) for w in G[0][2][k]} for k in range(len(G[0][2]))]
    return {w: p for w, (p, _) in one.items()}, {w: e for w, (_, e) in one.items()}, F


def load_frozen(folder, max_chunks):
    """extract_frozen.py 결과: 문항별 (조각 수, 1280+2304) 배열. 앞에서부터 max_chunks 조각까지."""
    out = {}
    for f in sorted(os.listdir(folder)):
        if not f.endswith(".npz") or f.startswith("limit_"):
            continue
        z = dict(np.load(os.path.join(folder, f)))
        feat = np.concatenate([z["whisper"], z["wavlm"]], 1)
        o = np.concatenate([[0], np.cumsum(z["counts"])])
        for i, w in enumerate(z["wav_path"]):
            out[str(w)] = feat[o[i]:o[i] + min(int(z["counts"][i]), max_chunks)]
    return out


class Speakers:
    def __init__(self, rows, pred, emb, answers, audio=None):
        by = collections.defaultdict(list)
        for r in rows:
            by[r["speaker_id"]].append(r)
        self.ids = list(by)
        self.rows = [sorted(by[s], key=lambda r: int(r["question_no"])) for s in self.ids]
        L = max(len(v) for v in self.rows)
        S, E = len(self.ids), next(iter(emb.values())).shape[0]
        self.emb = np.zeros((S, L, E), np.float32)
        self.x = np.zeros((S, L, 7 + FLU_DIM), np.float32)  # 예측 4 + 길이·단어 수·말 빠르기 (+ 유창성)
        self.q = np.zeros((S, L), np.int64)
        self.y = np.zeros((S, L, 4), np.float32)
        self.ry = np.zeros((S, L, 2, 4), np.float32)  # 채점자 두 명의 점수 (--rater-bias 일 때)
        self.rid = np.zeros((S, L, 2), np.int64)
        self.mask = np.zeros((S, L), bool)
        self.grade = np.array([GRADES.index(v[0]["grade"]) for v in self.rows])
        for i, v in enumerate(self.rows):
            for j, r in enumerate(v):
                w = r["wav_path"]
                self.emb[i, j] = emb[w]
                self.x[i, j, :4] = (pred[w] - 3.0) / 1.0
                self.x[i, j, 4:7] = features(float(r["seconds"]), answers[w])
                if FLU_DIM:
                    self.x[i, j, 7:] = FLU[w]
                self.q[i, j] = int(r["question_no"])
                self.y[i, j] = [float(r[d]) for d in DIMS]
                if RATERS is not None:
                    v, a1, a2 = RATERS[os.path.basename(w)[:-4]]
                    self.ry[i, j] = [[float(v[k][0]) for k in range(4)], [float(v[k][1]) for k in range(4)]]
                    self.rid[i, j] = [RATER_IDS.setdefault(a1, len(RATER_IDS)), RATER_IDS.setdefault(a2, len(RATER_IDS))]
                self.mask[i, j] = True
        self.aud = None
        if audio is not None:
            C = max(len(audio[r["wav_path"]]) for v in self.rows for r in v)
            D = next(iter(audio.values())).shape[1]
            self.aud = np.zeros((S, L, C, D), np.float16)
            self.amask = np.zeros((S, L, C), bool)
            for i, v in enumerate(self.rows):
                for j, r in enumerate(v):
                    c = audio[r["wav_path"]]
                    self.aud[i, j, :len(c)], self.amask[i, j, :len(c)] = c, True
        self.base = np.stack([[pred[r["wav_path"]] for r in v] + [np.zeros(4)] * (L - len(v)) for v in self.rows]).astype(np.float32)

    def rater(self, idx):
        return torch.from_numpy(self.ry[idx]).cuda(), torch.from_numpy(self.rid[idx]).cuda()

    def tensors(self, idx):
        f = lambda a: torch.from_numpy(a[idx]).cuda()
        aud = (f(self.aud).float(), f(self.amask)) if self.aud is not None else None
        return f(self.emb), f(self.x), f(self.q), f(self.mask), f(self.base), f(self.y), torch.from_numpy(self.grade[idx]).cuda(), aud

    def flat(self, out):
        """화자×문항 배열을 rows 순서의 문항 목록으로 편다."""
        rows = [r for v in self.rows for r in v]
        return rows, np.concatenate([out[i, :len(v)] for i, v in enumerate(self.rows)])


RATERS, RATER_IDS = None, {}
FLU, FLU_DIM = None, 0  # --fluency: 문항별 유창성 특징 (학습 문항 기준으로 표준화)


class SpeakerModel(nn.Module):
    def __init__(self, emb_dim, d=128, layers=2, drop=0.2, aud_dim=0, use_text=True):
        super().__init__()
        self.use_text = use_text
        if aud_dim:  # 조각 벡터 → 문항 벡터 (조각마다 가중치를 배워 평균)
            self.anorm = nn.LayerNorm(aud_dim)
            self.ain = nn.Sequential(nn.Dropout(drop), nn.Linear(aud_dim, d), nn.GELU())
            self.apool = nn.Linear(d, 1)
        self.inp = nn.Sequential(nn.Dropout(drop), nn.Linear(emb_dim, d))
        self.xin = nn.Linear(7 + FLU_DIM, d)
        self.qemb = nn.Embedding(20, d)
        self.norm = nn.LayerNorm(d)
        layer = nn.TransformerEncoderLayer(d, 4, d * 2, drop, batch_first=True, norm_first=True)
        self.enc = nn.TransformerEncoder(layer, layers)
        self.item = nn.Linear(d, 4)
        self.grade = nn.Sequential(nn.Linear(d, d), nn.GELU(), nn.Dropout(drop), nn.Linear(d, len(GRADES)))
        nn.init.zeros_(self.item.weight), nn.init.zeros_(self.item.bias)  # 처음엔 문항 모델 예측 그대로

    def item_vec(self, emb, x, aud=None):
        """답변 하나만 보고 만드는 벡터. 문항 번호와 다른 답변은 read 에서 본다 (serve.py 가 문항마다 저장해 둔다)."""
        h = self.xin(x)
        if self.use_text:
            h = h + self.inp(emb)
        if aud is not None:
            a, am = aud
            a = self.ain(self.anorm(a))
            w = self.apool(a).squeeze(-1).masked_fill(~am, -1e4).softmax(-1)
            h = h + (w.unsqueeze(-1) * a).sum(-2)
        return h

    def forward(self, emb, x, q, mask, base, aud=None):
        return self.read(self.item_vec(emb, x, aud), q, mask, base)

    def read(self, h, q, mask, base):
        h = self.norm(h + self.qemb(q))
        h = self.enc(h, src_key_padding_mask=~mask)
        items = base + self.item(h)  # 문항 모델 예측을 다른 답변을 보고 고친다
        m = (mask & (q != 1)).unsqueeze(-1).float()  # 등급은 1번 자기소개를 빼고
        return items, self.grade((h * m).sum(1) / m.sum(1).clamp(min=1))


@torch.no_grad()
def run_model(models, data, bs=64):
    items, probs = [], []
    for m in models:
        m.eval()
        it, pr = [], []
        for i in range(0, len(data.ids), bs):
            emb, x, q, mask, base, _, _, aud = data.tensors(np.arange(i, min(i + bs, len(data.ids))))
            a, g = m(emb, x, q, mask, base, aud)
            it.append(a.cpu().numpy()), pr.append(g.softmax(-1).cpu().numpy())
        items.append(np.concatenate(it)), probs.append(np.concatenate(pr))
    return np.mean(items, 0), np.mean(probs, 0)


def evaluate(data, items, probs, cuts, train_rows=None):
    rows, flat = data.flat(items)
    m = score_metrics(targets(rows), flat)["mean"]
    acc = (probs.argmax(1) == data.grade).mean()
    x, g = speaker_means(rows, flat)
    via_cut = (np.searchsorted(cuts, x, side="right") == g).mean()
    return m, acc, via_cut


def train_one(tr, va, seed, a, cuts):
    torch.manual_seed(seed), np.random.seed(seed)
    model = SpeakerModel(tr.emb.shape[-1], a.dim, a.layers, a.drop, tr.aud.shape[-1] if tr.aud is not None else 0,
                         not a.no_text_emb).cuda()
    params = list(model.parameters())
    if a.rater_bias:  # 채점자마다 항목별로 후하거나 짠 정도. 모델은 채점자를 뺀 점수를 배운다
        bias = nn.Embedding(len(RATER_IDS) + 1, 4).cuda()
        nn.init.zeros_(bias.weight)
        params.append(bias.weight)
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=0.05)
    best, state, best_ep = -1, None, 0
    for ep in range(a.fixed_epochs or a.epochs):
        model.train()
        perm = np.random.permutation(len(tr.ids))
        for i in range(0, len(perm), a.batch):
            emb, x, q, mask, base, y, g, aud = tr.tensors(perm[i:i + a.batch])
            if a.item_drop:  # 답변 일부를 가려 몇 문항만 있어도 버티게
                keep = torch.rand(mask.shape, device=mask.device) > a.item_drop
                keep[:, 0] = True
                mask_in = mask & keep
            else:
                mask_in = mask
            items, logit = model(emb, x, q, mask_in, base, aud)
            if a.rater_bias:
                ry, rid = tr.rater(perm[i:i + a.batch])
                b = bias(rid)  # (B, L, 2, 4)
                l_item = ((items.unsqueeze(2) + b - ry) ** 2).mean((-1, -2))[mask].mean() + a.rater_bias * (b ** 2).mean()
            else:
                l_item = ((items - y) ** 2).mean(-1)[mask].mean()
            l_grade = nn.functional.cross_entropy(logit, g)
            loss = l_item + a.grade_w * l_grade
            if a.within_w:  # 같은 화자 안에서 문항끼리의 차이(화자 평균을 뺀 값)를 따로 맞힌다
                mf = mask.unsqueeze(-1).float()
                cnt = mf.sum(1, keepdim=True).clamp(min=1)
                di = items - (items * mf).sum(1, keepdim=True) / cnt
                dy = y - (y * mf).sum(1, keepdim=True) / cnt
                loss = loss + a.within_w * ((di - dy) ** 2).mean(-1)[mask].mean()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        it, pr = run_model([model], va)
        m, acc, _ = evaluate(va, it, pr, cuts)
        score = m["qwk"] + acc * 0.2  # 문항 점수 위주, 등급도 같이
        if a.fixed_epochs or score > best:
            best, best_ep = score, ep + 1
            state = {k: v.detach().clone() for k, v in model.state_dict().items()}
    model.load_state_dict(state)
    return model, best_ep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split", default=str(OUT / "split.csv"))
    ap.add_argument("--asr", required=True)
    ap.add_argument("--oof", nargs="+", required=True)
    ap.add_argument("--run", required=True)
    ap.add_argument("--fluency", nargs="+", help="fluency.py 결과 csv (말한 구간·쉰 구간 특징)")
    ap.add_argument("--within-w", type=float, default=0, help="화자 안 문항 차이 손실의 가중치")
    ap.add_argument("--train-val", action="store_true", help="val 화자도 학습에 넣는다 (--fixed-epochs 와 함께, val 점수는 의미 없음)")
    ap.add_argument("--fixed-epochs", type=int, default=0, help="에폭을 고르지 않고 이만큼 학습한 마지막 모델을 쓴다")
    ap.add_argument("--fold-eval", action="store_true", help="val·test 를 묶음 모델별로 따로 넣고 출력 평균")
    ap.add_argument("--oof2", nargs="+", help="두 번째 텍스트 모델의 묶음 run 들")
    ap.add_argument("--oof3", nargs="+", help="세 번째 모델(시험 전체를 읽는 session_train.py)의 묶음 run 들")
    ap.add_argument("--fit-base", action="store_true", help="문항 모델들의 예측을 평균 대신 학습 문항에서 구한 가중치로 합친다")
    ap.add_argument("--epochs", type=int, default=60)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--dim", type=int, default=128)
    ap.add_argument("--layers", type=int, default=2)
    ap.add_argument("--drop", type=float, default=0.2)
    ap.add_argument("--item-drop", type=float, default=0.15)
    ap.add_argument("--grade-w", type=float, default=0.5)
    ap.add_argument("--seeds", type=int, default=5)
    ap.add_argument("--frozen", help="extract_frozen.py 결과 폴더 (음성 조각 벡터)")
    ap.add_argument("--max-chunks", type=int, default=8, help="문항마다 앞에서부터 쓸 30초 조각 수 (1 = 앞 30초만)")
    ap.add_argument("--no-text-emb", action="store_true", help="텍스트 내부 표현은 빼고 예측값·길이만")
    ap.add_argument("--rater-bias", type=float, default=0, help="0 보다 크면 채점자별 치우침을 함께 배운다 (값은 치우침 크기 벌점)")
    ap.add_argument("--test", action="store_true", help="test 예측도 저장 (마지막에 한 번만)")
    a = ap.parse_args()
    out = OUT / a.run
    out.mkdir(parents=True, exist_ok=True)

    keep_awake()
    pred, emb, F1 = join_oof([a.oof, a.oof2, a.oof3], [r for r in read_csv(a.split) if r["split"] == "train"] if a.fit_base else None)

    def view(k):
        """val·test 문항에 묶음 k 모델의 값만 쓴다 (묶음마다 내부 표현의 축이 달라 평균 내면 안 맞는다)."""
        P, E = dict(pred), dict(emb)
        for w, (p, e) in F1[k].items():
            P[w], E[w] = p, e
        return P, E
    answers = {r["wav_path"]: r["text"] for r in read_csv(a.asr)}
    parts = collections.defaultdict(list)
    for r in read_csv(a.split):
        if r["wav_path"] in pred:
            parts[r["split"]].append(r)
    print({k: len(v) for k, v in parts.items()}, flush=True)
    if a.rater_bias:
        import pickle
        global RATERS
        RATERS = pickle.load(open(OUT / "raters.pkl", "rb"))
    if a.fluency:
        global FLU, FLU_DIM
        V, n = collections.defaultdict(list), 0
        for path in a.fluency:  # 여러 csv 의 열을 이어 붙인다
            rows = read_csv(path)
            cols = [c for c in rows[0] if c != "wav_path"]
            for r in rows:
                V[r["wav_path"]] += [float(r[c]) for c in cols]
            n += len(cols)
        V = {w: np.array(v, np.float32) for w, v in V.items() if len(v) == n}
        T = np.stack([V[r["wav_path"]] for r in parts["train"]])
        mu, sd = T.mean(0), T.std(0) + 1e-6
        FLU, FLU_DIM = {w: np.clip((v - mu) / sd, -5, 5) for w, v in V.items()}, n
    audio = load_frozen(a.frozen, a.max_chunks) if a.frozen else None
    if a.train_val:  # 설정을 정한 뒤 val 화자도 학습에 넣는다. val 문항은 화자마다 묶음 하나의 값을 쓴다
        import hashlib
        P, E = dict(pred), dict(emb)
        views = [view(k) for k in range(len(F1))]
        for r in parts["val"]:
            Pk, Ek = views[int(hashlib.md5(r["speaker_id"].encode()).hexdigest(), 16) % len(F1)]
            P[r["wav_path"]], E[r["wav_path"]] = Pk[r["wav_path"]], Ek[r["wav_path"]]
        tr = Speakers(parts["train"] + parts["val"], P, E, answers, audio)
    else:
        tr = Speakers(parts["train"], pred, emb, answers, audio)
    va = Speakers(parts["val"], *(view(0) if a.fold_eval else (pred, emb)), answers, audio)

    def run_all(models, split):  # --fold-eval: 묶음마다 따로 넣고 출력을 평균
        if not a.fold_eval:
            return run_model(models, va if split == "val" else Speakers(parts[split], pred, emb, answers, audio))
        outs = [run_model(models, Speakers(parts[split], *view(k), answers, audio)) for k in range(len(F1))]
        return np.mean([o[0] for o in outs], 0), np.mean([o[1] for o in outs], 0)

    cuts = cutoffs(*speaker_means(parts["train"], targets(parts["train"])))

    # 기준: 문항 모델 예측만 (oof 평균) 으로 낸 점수와 등급
    rows, flat = va.flat(va.base)
    m0 = score_metrics(targets(rows), flat)["mean"]
    x, g = speaker_means(rows, flat)
    print(f"기준(문항 모델) val QWK {m0['qwk']:.3f} MAE {m0['mae']:.3f} | 등급(경계) {(np.searchsorted(cuts, x, side='right') == g).mean():.3f}", flush=True)

    models = []
    for s in range(a.seeds):
        m, ep = train_one(tr, va, 100 + s, a, cuts)
        it, pr = run_model([m], va)
        mm, acc, cut_acc = evaluate(va, it, pr, cuts)
        print(f"seed {s}: 최고 에폭 {ep} | val QWK {mm['qwk']:.3f} MAE {mm['mae']:.3f} | 등급 직접 {acc:.3f} 경계 {cut_acc:.3f}", flush=True)
        models.append(m)
    it, pr = run_all(models, "val")
    mm, acc, cut_acc = evaluate(va, it, pr, cuts)
    print(f"== {a.seeds}개 평균: val QWK {mm['qwk']:.3f} MAE {mm['mae']:.3f} | 등급 직접 {acc:.3f} 경계 {cut_acc:.3f}", flush=True)
    rows, flat = va.flat(it)
    save_predictions(out / "val_predictions.csv", rows, flat)
    print(report(f"{a.run} val", rows, flat, out / "val_report.md"), flush=True)
    res = {"val": {"qwk": mm["qwk"], "mae": mm["mae"], "grade_direct": float(acc), "grade_cut": float(cut_acc)},
           "baseline_val": {"qwk": m0["qwk"], "mae": m0["mae"]}, "args": vars(a)}
    if a.test:
        te = Speakers(parts["test"], pred, emb, answers, audio)
        it, pr = run_all(models, "test")
        mt, acc_t, cut_t = evaluate(te, it, pr, cuts)
        rows, flat = te.flat(it)
        save_predictions(out / "test_predictions.csv", rows, flat)
        print(report(f"{a.run} test", rows, flat, out / "test_report.md"), flush=True)
        print(f"== test: QWK {mt['qwk']:.3f} | 등급 직접 {acc_t:.3f} 경계 {cut_t:.3f}", flush=True)
        res["test"] = {"qwk": mt["qwk"], "mae": mt["mae"], "grade_direct": float(acc_t), "grade_cut": float(cut_t)}
    (out / "result.json").write_text(json.dumps(res, ensure_ascii=False, indent=2), "utf-8")
    torch.save({"models": [m.state_dict() for m in models], "args": vars(a), "cuts": cuts}, out / "models.pt")


if __name__ == "__main__":
    main()
