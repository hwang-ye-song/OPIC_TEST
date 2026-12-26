import test from 'node:test';
import assert from 'node:assert/strict';
import { callLocal, localAvailable, localScorerUrl, scoreLocal, summarizeLocal } from '../src/localScorer.js';

const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });

test('주소: 기본값, 끝 슬래시 제거, 0이면 끔', () => {
  assert.equal(localScorerUrl({}), 'http://127.0.0.1:8765');
  assert.equal(localScorerUrl({ LOCAL_SCORER_URL: 'http://gpu:9000/' }), 'http://gpu:9000');
  assert.equal(localScorerUrl({ LOCAL_SCORER_URL: '0' }), '');
});

test('서버가 꺼져 있으면 503, 상태 확인은 false', async () => {
  const down = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(callLocal('/score', {}, { fetchImpl: down }), (e) => e.status === 503 && /serve\.py/.test(e.message));
  assert.equal(await localAvailable({ fetchImpl: down }), false);
  assert.equal(await localAvailable({ fetchImpl: reply(200, { ok: true }) }), true);
  await assert.rejects(callLocal('/health', null, { url: '' }), (e) => e.status === 503);
});

test('채점 요청: 질문 글과 WAV를 넘기고, 400 오류 메시지는 그대로', async () => {
  let sent;
  const fetchImpl = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ scores: { Delivery: 3 } }), { status: 200 });
  };
  const out = await scoreLocal({ question: { id: 3, text: 'Tell me about your house.' }, wavBase64: 'UklGRg==' }, { fetchImpl });
  assert.equal(sent.url, 'http://127.0.0.1:8765/score');
  assert.deepEqual(sent.body, { id: 3, question: 'Tell me about your house.', wav: 'UklGRg==' });
  assert.equal(out.scores.Delivery, 3);
  await assert.rejects(scoreLocal({ question: { text: 'q' }, wavBase64: 'x' }, { fetchImpl: reply(400, { error: '녹음이 0.5초보다 짧아요.' }) }),
    (e) => e.status === 400 && e.message === '녹음이 0.5초보다 짧아요.');
});

test('종합: 원점수만 넘기고 OPIc 대략 대응을 붙인다', async () => {
  let body;
  const fetchImpl = async (_u, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ mean: 3.1, grade: { index: 2, label: 'TM', of: 5 }, items: [] }), { status: 200 });
  };
  const out = await summarizeLocal([{ id: 2, raw: [1, 2], transcript: '버림' }], { fetchImpl });
  assert.deepEqual(body, { items: [{ id: 2, raw: [1, 2] }] });
  assert.equal(out.opic, 'IM1~IM3');
});
