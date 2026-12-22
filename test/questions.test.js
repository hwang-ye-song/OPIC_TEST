import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExam, banksFromSurvey, effectiveDifficulty, pickForBanks, SURVEY } from '../src/questions.js';
import { SURVEY_TOPICS, UNEXPECTED_TOPICS, ROLEPLAYS, ADVANCED } from '../src/bank.js';
import { loadExtraBank, mergeBank } from '../src/extraBank.js';
import { countPhrase, finishCoach, localOverallLevel, normalizeMime } from '../src/grader.js';

const survey = ['movies', 'music', 'jogging', 'cafe'];

test('시험지는 15문항, 1차 7 / 2차 8', () => {
  const exam = buildExam({ survey, selfLevel: 4, seed: 42 });
  assert.equal(exam.length, 15);
  assert.equal(exam.filter((q) => q.session === 1).length, 7);
  assert.equal(exam.filter((q) => q.session === 2).length, 8);
  assert.equal(exam[0].type, '자기소개');
});

test('난이도 재조정은 1차 문항을 바꾸지 않는다', () => {
  const easy = buildExam({ survey, selfLevel: 4, adjust: -1, seed: 7 });
  const hard = buildExam({ survey, selfLevel: 4, adjust: 1, seed: 7 });
  assert.deepEqual(easy.slice(0, 7), hard.slice(0, 7));
});

test('난이도가 높으면 어드밴스, 낮으면 쉬운 문항', () => {
  const hard = buildExam({ survey, selfLevel: 5, adjust: 1, seed: 1 });
  assert.match(hard[13].type, /어드밴스/);
  const easy = buildExam({ survey, selfLevel: 2, adjust: -1, seed: 1 });
  assert.doesNotMatch(easy[13].type, /어드밴스/);
});

test('서베이 → 문제 은행 매핑 (거주지는 항상 포함)', () => {
  assert.deepEqual(banksFromSurvey(['walking', 'jogging', 'no_sports']).sort(), ['home', 'jogging']);
  assert.equal(effectiveDifficulty(6, 1), 6);
  assert.equal(effectiveDifficulty(1, -1), 1);
});

test('최종 등급 대체 계산은 1번을 빼고 중앙값', () => {
  const items = [
    { question: { id: 1 }, result: { estimated_level: 'AL' } },
    { question: { id: 2 }, result: { estimated_level: 'IM1' } },
    { question: { id: 3 }, result: { estimated_level: 'IM2' } },
    { question: { id: 4 }, result: { estimated_level: 'IH' } },
  ];
  assert.equal(localOverallLevel(items), 'IM2');
});

test('녹음 mime 정규화', () => {
  assert.equal(normalizeMime('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeMime('audio/mp4'), 'audio/m4a');
});

test('서베이의 여가·취미·운동·여행 항목은 모두 문항이 있다', () => {
  const missing = SURVEY.filter((p) => p.type === 'multi')
    .flatMap((p) => p.options)
    .filter((o) => !SURVEY_TOPICS[o.bank] && o.key !== 'no_sports')
    .map((o) => o.key);
  assert.deepEqual(missing, []);
  for (const o of SURVEY.flatMap((p) => p.options)) if (o.bank) assert.ok(SURVEY_TOPICS[o.bank], o.key);
});

test('문제 은행: 문항 수가 맞고 겹치는 문항이 없다', () => {
  const sets = [
    ...Object.values(SURVEY_TOPICS).map((t) => [t, 3]),
    ...UNEXPECTED_TOPICS.map((t) => [t, 3]),
    ...ROLEPLAYS.map((t) => [t, 3]),
    ...ADVANCED.map((t) => [t, 2]),
  ];
  for (const [t, n] of sets) assert.equal(t.questions.length, n, t.label);
  const all = sets.flatMap(([t]) => t.questions);
  assert.equal(new Set(all).size, all.length);
  for (const t of [...ROLEPLAYS, ...ADVANCED]) for (const b of t.banks) assert.ok(SURVEY_TOPICS[b], `${t.label}: ${b}`);
});

test('롤플레이와 어드밴스는 고른 주제와 이어지고, 맞는 세트가 없으면 공통 세트', () => {
  for (const key of Object.keys(SURVEY_TOPICS).filter((k) => k !== 'home')) {
    for (const sets of [ROLEPLAYS, ADVANCED]) assert.ok(pickForBanks(sets, [key], Math.random).banks.includes(key), key);
  }
  assert.deepEqual(pickForBanks(ROLEPLAYS, [], Math.random).banks, []);
});

test('추가 문항 파일: 맞는 형식만 합치고, 없으면 기본 은행 그대로', () => {
  const base = { topics: { cafe: SURVEY_TOPICS.cafe }, unexpected: UNEXPECTED_TOPICS, roleplays: ROLEPLAYS, advanced: ADVANCED };
  assert.equal(loadExtraBank('/no/such/file.json'), null);
  assert.equal(mergeBank(base, null).extraCount, 0);
  const m = mergeBank(base, {
    topics: { cafe: [['a', 'b', 'c'], ['짧음']], unknown: [['a', 'b', 'c']] },
    roleplays: [{ label: 'x', questions: ['a', 'b', 'c'] }, { label: 'y', questions: ['a'] }],
  });
  assert.equal(m.extraCount, 6);
  assert.equal(m.topics.cafe.sets.length, 2);
  assert.equal(m.roleplays.length, ROLEPLAYS.length + 1);
});

test('말버릇은 받아쓰기에서 직접 세고 3번 미만은 버린다', () => {
  const t = ["Really? I really, REALLY like it. It's reality.", 'You know, you know what I mean'];
  assert.equal(countPhrase(t, 'really'), 3);
  assert.equal(countPhrase(t, 'you know'), 2);
  assert.equal(countPhrase(t, ''), 0);
  const c = finishCoach({ overused: [{ phrase: 'you know' }, { phrase: 'really' }], key_expressions: [{ en: 'a' }, {}] }, t);
  assert.deepEqual(c.overused.map((o) => [o.phrase, o.count]), [['really', 3]]);
  assert.equal(c.key_expressions.length, 1);
});
