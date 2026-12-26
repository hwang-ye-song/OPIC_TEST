// 로컬에서 학습한 채점 모델(train/serve.py)에 답변을 넘긴다. Gemini 채점과 따로 돌고, 꺼져 있으면 앱은 Gemini만 쓴다.

export const LOCAL_DIMS = {
  Task_Completion: '과제 수행',
  Delivery: '전달력',
  Accuracy: '정확성',
  Appropriateness: '적절성',
};

// AI Hub 최종 등급 5단계와 대략적인 OPIc 대응 (공식 대응 아님, eval/lib.mjs 와 같은 표)
export const HUB_TO_OPIC = { IG: 'NL~NH', TL: 'IL', TM: 'IM1~IM3', TH: 'IH', NA: 'AL' };

// LOCAL_SCORER_URL=0 이면 끈다.
export function localScorerUrl(env = process.env) {
  if (env.LOCAL_SCORER_URL === '0') return '';
  return (env.LOCAL_SCORER_URL || 'http://127.0.0.1:8765').replace(/\/+$/, '');
}

export async function callLocal(path, body, { url = localScorerUrl(), fetchImpl = fetch, timeoutMs = 120_000 } = {}) {
  if (!url) {
    const err = new Error('로컬 채점 모델이 꺼져 있습니다 (LOCAL_SCORER_URL=0).');
    err.status = 503;
    throw err;
  }
  let res;
  try {
    res = await fetchImpl(`${url}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const err = new Error(`로컬 채점 서버에 연결하지 못했습니다 (${url}). python train/serve.py 를 켜 두세요.`);
    err.status = 503;
    err.cause = e;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `로컬 채점 서버 오류 (${res.status})`);
    err.status = res.status === 400 ? 400 : 502;
    throw err;
  }
  return data;
}

export async function localAvailable(opts = {}) {
  try {
    return Boolean((await callLocal('/health', null, { timeoutMs: 1500, ...opts })).ok);
  } catch {
    return false;
  }
}

// 브라우저가 보낸 16kHz WAV(base64)와 질문으로 문항 점수를 받는다. 문항 번호(1~15)도 모델이 참고한다.
export function scoreLocal({ question, wavBase64 }, opts) {
  return callLocal('/score', { id: question?.id, question: question?.text ?? '', wav: wavBase64 }, opts);
}

// 시험 전체 답변을 함께 읽고 낸 문항 점수와 등급을 받는다.
export async function summarizeLocal(items, opts) {
  const out = await callLocal('/summary', { items: items.map((i) => ({ id: i.id, raw: i.raw })) }, opts);
  return { ...out, opic: HUB_TO_OPIC[out.grade?.label] ?? null };
}
