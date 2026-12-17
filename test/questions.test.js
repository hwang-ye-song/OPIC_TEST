import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExam, banksFromSurvey, effectiveDifficulty } from '../src/questions.js';
import { localOverallLevel, normalizeMime } from '../src/grader.js';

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
  assert.deepEqual(banksFromSurvey(['walking', 'jogging', 'beach']).sort(), ['home', 'jogging']);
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
