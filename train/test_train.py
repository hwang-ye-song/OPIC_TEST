"""python -m unittest discover -s train -p "test_*.py" """
import os
import tempfile
import unittest

import numpy as np
import soundfile as sf
import torch
from transformers import Wav2Vec2Config, WavLMConfig

from common import DIMS, SR, crop_starts, qwk, score_metrics, to_half
from make_split import assign, check
from model import Clips, EpochBatches, Scorer, collate


def fake_rows():
    rows = []
    for s in range(60):
        for q in range(3):
            r = {"split": "val" if s < 10 else "train", "speaker_id": f"S{s}", "question_no": str(q),
                 "final_grade(등급)": ["IG", "TM"][s % 2], "seconds": 40.0, "wav_path": f"{s}_{q}.wav"}
            r.update({f"{d}_final": "3.00" for d in DIMS})
            rows.append(r)
    return rows


class Metrics(unittest.TestCase):
    def test_half(self):
        self.assertEqual(list(to_half([0.2, 2.24, 2.25, 4.9, 7])), [1, 2, 2.5, 5, 5])

    def test_qwk(self):
        t = np.array([1, 2, 3, 4, 5.0])
        self.assertAlmostEqual(qwk(t, t), 1)
        self.assertAlmostEqual(qwk(t, t[::-1]), -1)
        self.assertAlmostEqual(qwk(t, np.full(5, 3.0)), 0)

    def test_mae(self):
        t = np.full((4, 4), 3.0)
        self.assertAlmostEqual(score_metrics(t, t + 0.5)["mean"]["mae"], 0.5)


class Split(unittest.TestCase):
    def test_speakers_do_not_leak(self):
        gemini = {"0_0.wav", "9_2.wav"}
        items = assign(fake_rows(), gemini)
        check(items, gemini)
        self.assertEqual({r["speaker_id"] for r in items if r["split"] == "test"}, {f"S{s}" for s in range(10)})
        self.assertEqual(len({r["speaker_id"] for r in items if r["split"] == "val"}), 4)
        self.assertEqual(items, assign(fake_rows(), gemini))

    def test_gemini_outside_test_stops(self):
        with self.assertRaises(SystemExit):
            check(assign(fake_rows(), {"30_0.wav"}), {"30_0.wav"})


class Data(unittest.TestCase):
    def test_crop_starts(self):
        self.assertEqual(crop_starts(10, 30, 3), [0])
        self.assertEqual(crop_starts(90, 30, 3), [0, 30, 60])
        self.assertEqual(crop_starts(90, 30, 1), [30])

    def test_resume_gives_same_batches(self):
        full, rest = EpochBatches(50, 4, 1), EpochBatches(50, 4, 1)
        full.epoch = rest.epoch = 2
        rest.start = 5
        self.assertEqual(list(full)[5:], list(rest))
        self.assertEqual(len(list(full)), 12)

    def test_clips(self):
        with tempfile.TemporaryDirectory() as d:
            sf.write(os.path.join(d, "a.wav"), np.random.default_rng(0).normal(0, 0.1, SR * 5), SR)
            row = {"wav_path": "a.wav", "seconds": "5.00", **{k: "3.5" for k in DIMS}}
            ds = Clips([row], d, crop_s=2, seed=3)
            a, b, c = ds[(0, 0)][0], ds[(0, 0)][0], ds[(0, 1)][0]
            self.assertEqual(len(a), 2 * SR)
            self.assertTrue(torch.equal(a, b))
            self.assertFalse(torch.equal(a, c))
            self.assertEqual(len(Clips([row], d, crop_s=2, eval_crops=3)), 3)


class Model(unittest.TestCase):
    def test_forward_and_padding_mask(self):
        for cls in (Wav2Vec2Config, WavLMConfig):
            with self.subTest(cls.__name__):
                cfg = cls(hidden_size=32, num_hidden_layers=1, num_attention_heads=2, intermediate_size=32,
                                     conv_dim=[16] * 7, num_conv_pos_embeddings=16, num_conv_pos_embedding_groups=2)
                m = Scorer(config=cfg.to_dict(), mean=[3, 3, 3, 3], std=[1, 1, 1, 1]).eval()
                batch = [(torch.randn(SR), np.ones(4, np.float32), 0), (torch.randn(SR // 4), np.ones(4, np.float32), 1)]
                x, n, y, idx = collate(batch)
                z = m(x, n)
                self.assertEqual(z.shape, (2, 4))
                self.assertTrue(torch.isfinite(z).all())
                z.sum().backward()
                self.assertTrue(all(p.grad is None for p in m.encoder.feature_extractor.parameters()))


if __name__ == "__main__":
    unittest.main()
