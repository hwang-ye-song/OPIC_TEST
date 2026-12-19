import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toCsv, qwk, gradeAgreement, sampleItems, spearman, GEMINI_TO_HUB, COL } from '../eval/lib.mjs';
import { LEVELS } from '../src/questions.js';

test('CSV: 따옴표·쉼표·줄바꿈이 든 칸을 왕복', () => {
  const rows = [{ a: 'x, "y"', b: 'line1\nline2' }, { a: '1', b: '' }];
  assert.deepEqual(parseCsv('\ufeff' + toCsv(rows, ['a', 'b'])), rows);
});

test('QWK: 완전 일치는 1, 완전 반대는 음수', () => {
  assert.equal(qwk([0, 1, 2, 3, 4], [0, 1, 2, 3, 4], 5), 1);
  assert.ok(qwk([0, 1, 2, 3, 4], [4, 3, 2, 1, 0], 5) < 0);
});

test('QWK: 손으로 계산한 값과 일치', () => {
  // 관측 가중합 3/16, 기대 가중합 (102/6)/16 → 1 - 3/17 = 0.8235...
  assert.ok(Math.abs(qwk([0, 1, 2, 2, 3, 4], [0, 2, 2, 3, 3, 3], 5) - 14 / 17) < 1e-9);
});

test('등급 일치 지표', () => {
  const a = gradeAgreement(['IG', 'TL', 'TM', 'TH'], ['IG', 'TM', 'TM', 'NA']);
  assert.equal(a.exact, 0.5);
  assert.equal(a.adjacent, 1);
  assert.equal(a.mae, 0.5);
  assert.equal(a.bias, 0.5);
});

test('Gemini 9단계가 모두 AI Hub 5단계로 대응됨', () => {
  for (const l of LEVELS) assert.ok(GEMINI_TO_HUB[l], l);
});

test('Spearman: 순서가 같으면 1', () => {
  assert.equal(spearman([1, 2, 3, 4], [10, 20, 20, 40]) > 0.9, true);
});

test('표본: 등급별 개수, 화자 고르게, 시드 고정', () => {
  const rows = [];
  for (const g of ['IG', 'TL', 'TM', 'TH', 'NA'])
    for (let s = 0; s < 3; s++)
      for (let q = 2; q <= 15; q++)
        rows.push({ [COL.grade]: g, [COL.speaker]: `${g}${s}`, [COL.qno]: String(q), [COL.wav]: `${g}${s}_${q}` });
  const a = sampleItems(rows, { perGrade: 6, seed: 1 });
  const b = sampleItems(rows, { perGrade: 6, seed: 1 });
  assert.equal(a.length, 30);
  assert.deepEqual(a.map((r) => r[COL.wav]), b.map((r) => r[COL.wav]));
  const perSpeaker = {};
  a.forEach((r) => { perSpeaker[r[COL.speaker]] = (perSpeaker[r[COL.speaker]] ?? 0) + 1; });
  assert.ok(Object.values(perSpeaker).every((n) => n === 2));
});
