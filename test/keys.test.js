import test from 'node:test';
import assert from 'node:assert/strict';
import { apiKeys, isKeyProblem, callGemini, friendlyError } from '../src/grader.js';

test('키 목록: 쉼표 구분, 중복 제거, GEMINI_API_KEY 도 포함', () => {
  assert.deepEqual(apiKeys({ GEMINI_API_KEYS: 'a, b,,a', GEMINI_API_KEY: 'c' }), ['a', 'b', 'c']);
  assert.deepEqual(apiKeys({ GEMINI_API_KEY: 'x' }), ['x']);
  assert.deepEqual(apiKeys({}), []);
});

test('키 문제 판별: 402·401·403·잘못된 키는 넘기고 429·503은 안 넘김', () => {
  assert.ok(isKeyProblem(402));
  assert.ok(isKeyProblem(403));
  assert.ok(isKeyProblem(400, 'API key not valid. Please pass a valid API key.'));
  assert.ok(!isKeyProblem(429));
  assert.ok(!isKeyProblem(503));
  assert.ok(!isKeyProblem(400, 'Invalid JSON payload'));
});

function fakeFetch(byKey) {
  const calls = [];
  const fn = async (_url, init) => {
    const key = init.headers['x-goog-api-key'];
    calls.push(key);
    const [status, body] = byKey[key];
    return new Response(JSON.stringify(body), { status });
  };
  fn.calls = calls;
  return fn;
}
const ok = { candidates: [{ content: { parts: [{ text: '{"v":1}' }] } }] };

test('크레딧 소진 키는 건너뛰고 다음 키로, 이후엔 그 키부터', async () => {
  const saved = { fetch: globalThis.fetch, keys: process.env.GEMINI_API_KEYS, warn: console.warn };
  console.warn = () => {};
  try {
    process.env.GEMINI_API_KEYS = 'k1,k2';
    globalThis.fetch = fakeFetch({ k1: [402, { error: { message: 'credits depleted' } }], k2: [200, ok] });
    assert.deepEqual(await callGemini({ system: 's', parts: [], schema: {} }), { v: 1 });
    assert.deepEqual(globalThis.fetch.calls, ['k1', 'k2']);
    assert.deepEqual(await callGemini({ system: 's', parts: [], schema: {} }), { v: 1 });
    assert.deepEqual(globalThis.fetch.calls, ['k1', 'k2', 'k2']);

    // 429 는 다음 키로 넘기지 않고 그대로 에러
    globalThis.fetch = fakeFetch({ k2: [429, { error: { message: 'quota' } }], k1: [200, ok] });
    await assert.rejects(callGemini({ system: 's', parts: [], schema: {} }), (e) => e.httpStatus === 429);
    assert.deepEqual(globalThis.fetch.calls, ['k2']);
  } finally {
    globalThis.fetch = saved.fetch;
    console.warn = saved.warn;
    if (saved.keys === undefined) delete process.env.GEMINI_API_KEYS; else process.env.GEMINI_API_KEYS = saved.keys;
  }
});

test('오류 설명: 하루 한도, 분당 한도, 붐빔은 쉬운 말로, 나머지는 그대로', () => {
  assert.match(friendlyError({ httpStatus: 429, message: 'Generate content requests per day limit exceeded' }), /오늘/);
  assert.match(friendlyError({ httpStatus: 429, message: 'requests per minute' }), /1분/);
  assert.match(friendlyError({ httpStatus: 503, message: 'high demand' }), /붐벼/);
  assert.equal(friendlyError({ message: '그대로' }), '그대로');
});
