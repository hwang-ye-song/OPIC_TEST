// Gemini API로 녹음 답변을 직접(오디오 그대로) 채점한다.
import { LEVELS } from './questions.js';
import { QUESTION_SYSTEM, questionUserPrompt, SUMMARY_SYSTEM, summaryUserPrompt, COACH_SYSTEM, coachUserPrompt } from './prompts.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

// 필드 순서가 곧 생성 순서다. 근거(받아쓰기, 과제 확인, 지표) → 점수 → 등급 근거 → 등급 → 피드백.
const ordered = (properties, required) => ({
  type: 'OBJECT',
  properties,
  required: required ?? Object.keys(properties),
  propertyOrdering: Object.keys(properties),
});
const STR = { type: 'STRING' };
const STR_LIST = { type: 'ARRAY', items: STR };
const INT = { type: 'INTEGER' };

export const QUESTION_SCHEMA = ordered({
  transcript: STR,
  audio_quality: { type: 'STRING', enum: ['clear', 'noisy', 'silent', 'mostly_korean'] },
  task_check: ordered({
    required_task: STR,
    performed: { type: 'STRING', enum: ['yes', 'partial', 'no'] },
    note: STR,
  }),
  metrics: ordered({
    approx_words: INT,
    long_pauses: INT,
    self_corrections: INT,
    tenses_used: STR_LIST,
    connectors_used: STR_LIST,
    text_type: { type: 'STRING', enum: ['words', 'phrases', 'sentences', 'strings_of_sentences', 'paragraph'] },
  }),
  scores: ordered({
    task_completion: INT,
    fluency: INT,
    comprehensibility: INT,
    grammar: INT,
    vocabulary: INT,
    discourse: INT,
  }),
  level_reasoning: STR,
  estimated_level: { type: 'STRING', enum: LEVELS },
  pronunciation_notes: STR,
  strengths: STR_LIST,
  improvements: STR_LIST,
  better_expressions: {
    type: 'ARRAY',
    items: ordered({ original: STR, suggestion: STR }),
  },
  feedback: STR,
});

export const SUMMARY_SCHEMA = ordered({
  floor_evidence: STR,
  ceiling_evidence: STR,
  overall_level: { type: 'STRING', enum: LEVELS },
  confidence: { type: 'STRING', enum: ['low', 'medium', 'high'] },
  summary: STR,
  key_strengths: STR_LIST,
  key_weaknesses: STR_LIST,
  next_level_gap: STR,
  study_plan: STR_LIST,
});

export const COACH_SCHEMA = ordered({
  overused: { type: 'ARRAY', items: ordered({ phrase: STR, alternatives: STR_LIST, tip: STR }) },
  key_expressions: { type: 'ARRAY', items: ordered({ en: STR, ko: STR, use: STR }) },
});

// 브라우저 MediaRecorder의 mime을 Gemini가 받는 형식으로 맞춘다.
export function normalizeMime(mime = '') {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a') return 'audio/m4a';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'audio/mp3';
  if (base.startsWith('audio/')) return base;
  return 'audio/webm';
}

// 키 목록: GEMINI_API_KEYS=키1,키2 (앞에서부터 사용) 또는 GEMINI_API_KEY 하나
export function apiKeys(env = process.env) {
  const list = [env.GEMINI_API_KEYS, env.GEMINI_API_KEY]
    .filter(Boolean)
    .flatMap((v) => v.split(','))
    .map((k) => k.trim())
    .filter(Boolean);
  return [...new Set(list)];
}

// 크레딧 소진(402), 잘못되었거나 막힌 키(400 API_KEY_INVALID, 401, 403)일 때만 다음 키로 넘어간다.
// 한도 초과(429)는 넘기지 않는다: 같은 사용자의 키라도 한도를 늘리려고 돌려 쓰면 Google 약관 위반이다.
export function isKeyProblem(status, message = '') {
  if (status === 402 || status === 401 || status === 403) return true;
  return status === 400 && /api[_ ]?key|credit|billing/i.test(message);
}

// Gemini가 붐빌 때는 답 없이 몇 분씩 붙잡기도 해서 기다리는 시간을 정해 둔다.
// 자동으로 다시 부르지는 않는다: 무료 등급은 하루 20회(시험 한 번에 17회)뿐이고, 실패한 요청도 횟수에 들어간다.
const TIMEOUT_MS = 90_000;
async function fetchGemini(url, init) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const err = new Error(e.name === 'TimeoutError' ? 'Gemini가 90초 안에 답하지 않았습니다.' : `Gemini에 연결하지 못했습니다 (${e.message}).`);
    err.status = 502;
    throw err;
  }
}

/** 화면에 보여 줄 오류 설명. 자주 만나는 두 경우만 쉬운 말로 바꾼다. */
export function friendlyError(e) {
  if (e.httpStatus === 429) {
    return /per day/i.test(e.message)
      ? '오늘 쓸 수 있는 Gemini 무료 횟수를 다 썼습니다. 한도가 풀린 뒤 다시 채점해 주세요.'
      : 'Gemini 요청이 너무 잦습니다. 1분쯤 뒤에 다시 채점해 주세요.';
  }
  if (e.httpStatus === 503) return 'Gemini 서버가 붐벼 채점하지 못했습니다. 잠시 뒤 다시 채점해 주세요.';
  return e.message;
}

let activeKey = 0; // 마지막으로 성공한 키부터 다시 쓴다

export async function callGemini({ system, parts, schema, model: modelOverride }) {
  const keys = apiKeys();
  if (!keys.length) {
    const err = new Error('GEMINI_API_KEY가 설정되어 있지 않습니다. .env 파일을 확인하세요.');
    err.status = 500;
    throw err;
  }
  const model = modelOverride || process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.1, // 같은 답변에 같은 점수가 나오도록 낮게
      responseMimeType: 'application/json',
      responseSchema: schema,
    },
  });

  let res;
  let data;
  for (let tried = 0; tried < keys.length; tried++) {
    const idx = (activeKey + tried) % keys.length;
    res = await fetchGemini(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': keys[idx] },
      body,
    });
    data = await res.json().catch(() => ({}));
    if (res.ok || !isKeyProblem(res.status, data?.error?.message)) {
      if (idx !== activeKey) console.warn(`[gemini] ${activeKey + 1}번 키를 쓸 수 없어 ${idx + 1}번 키로 바꿨어요.`);
      activeKey = idx;
      break;
    }
    console.warn(`[gemini] ${idx + 1}번 키 오류 (${res.status}): ${data?.error?.message ?? ''}`);
  }
  if (!res.ok) {
    const err = new Error(`Gemini API 오류 (${res.status}): ${data?.error?.message || res.statusText}`);
    err.status = 502;
    err.httpStatus = res.status; // 429(한도 초과) 판별용
    err.details = data?.error?.details ?? [];
    throw err;
  }
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error('Gemini 응답을 JSON으로 읽지 못했습니다.');
    err.status = 502;
    err.httpStatus = 200;
    throw err;
  }
}

export async function gradeAnswer({ question, audioBase64, mimeType, durationSec, targetLevel }) {
  if (process.env.GEMINI_MOCK === '1') return mockGrade(question, durationSec);

  return callGemini({
    system: QUESTION_SYSTEM,
    parts: [
      { inline_data: { mime_type: normalizeMime(mimeType), data: audioBase64 } },
      { text: questionUserPrompt({ question, durationSec, targetLevel }) },
    ],
    schema: QUESTION_SCHEMA,
  });
}

export function localOverallLevel(items) {
  const idx = items
    .filter((i) => i?.question?.id !== 1)
    .map((i) => LEVELS.indexOf(i?.result?.estimated_level))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  if (!idx.length) return 'NL';
  return LEVELS[idx[Math.floor(idx.length / 2)]];
}

const adjustLabel = (a) => ({ '-1': '쉬운 질문', 0: '비슷한 질문', 1: '어려운 질문' })[a] ?? '미정';

export async function summarizeExam({ items, targetLevel, selfLevel, adjust }) {
  const fallback = localOverallLevel(items);
  if (process.env.GEMINI_MOCK === '1') return mockSummary(fallback);

  const lines = buildSummaryLines(items);

  try {
    return await callGemini({
      system: SUMMARY_SYSTEM,
      parts: [{ text: summaryUserPrompt({ lines, targetLevel, selfLevel, adjustLabel: adjustLabel(adjust), medianLevel: fallback }) }],
      schema: SUMMARY_SCHEMA,
    });
  } catch (e) {
    return {
      overall_level: fallback,
      summary: `종합 평가 생성에 실패해 문항별 등급의 중앙값으로 최종 등급을 계산했습니다. (${e.message})`,
      key_strengths: [],
      key_weaknesses: [],
      study_plan: [],
    };
  }
}

// 종합 판정 프롬프트에 넣을 문항별 요약. (기준선 측정 스크립트도 같은 형식을 쓴다)
export function buildSummaryLines(items) {
  return items
    .map(({ question: q, result: r }) => {
      if (!r) return `### Q${q.id} [${q.type}] 채점 실패`;
      return [
        `### Q${q.id} [${q.type}] ${q.topic}${q.id === 1 ? ' (판정 제외)' : ''}`,
        `질문: ${q.text}`,
        `문항 등급: ${r.estimated_level} / 점수: ${JSON.stringify(r.scores ?? {})}`,
        `과제 수행: ${r.task_check?.performed ?? '-'} (${r.task_check?.note ?? ''})`,
        `답변 형태: ${r.metrics?.text_type ?? '-'} / 시제: ${(r.metrics?.tenses_used ?? []).join(', ')} / 연결어: ${(r.metrics?.connectors_used ?? []).join(', ')}`,
        `등급 근거: ${r.level_reasoning ?? '-'}`,
        `받아쓰기: ${r.transcript}`,
      ].join('\n');
    })
    .join('\n\n');
}

// ----- 표현 코칭: 말버릇과 외울 표현 -----
const plain = (s) => String(s ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim();

/** 받아쓰기들에서 표현이 나온 횟수 (대소문자·문장부호 무시, 단어 단위) */
export function countPhrase(transcripts, phrase) {
  const p = plain(phrase);
  if (!p) return 0;
  return transcripts.reduce((n, t) => {
    const hay = ` ${plain(t)} `;
    let from = 0;
    let hit;
    while ((hit = hay.indexOf(` ${p} `, from)) >= 0) {
      n += 1;
      from = hit + p.length + 1;
    }
    return n;
  }, 0);
}

export const OVERUSED_MIN = 3;

/** 모델이 고른 말버릇을 실제 받아쓰기에서 세어 확인한다. 3번 미만이면 버린다. */
export function finishCoach(raw, transcripts) {
  const overused = (raw?.overused ?? [])
    .map((o) => ({ ...o, count: countPhrase(transcripts, o?.phrase) }))
    .filter((o) => o.count >= OVERUSED_MIN)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const key_expressions = (raw?.key_expressions ?? []).filter((k) => k?.en).slice(0, 10);
  return { overused, key_expressions };
}

export async function coachExam({ items, level, targetLevel }) {
  const spoken = items.filter((i) => i?.result?.transcript);
  const transcripts = spoken.map((i) => i.result.transcript);
  if (process.env.GEMINI_MOCK === '1') return finishCoach(mockCoach(), transcripts);
  if (!spoken.length) return { overused: [], key_expressions: [] };
  const lines = spoken
    .map(({ question: q, result: r }) => `### Q${q.id} [${q.type}] ${q.topic}\n질문: ${q.text}\n답변: ${r.transcript}`)
    .join('\n\n');
  const raw = await callGemini({
    system: COACH_SYSTEM,
    parts: [{ text: coachUserPrompt({ lines, level, targetLevel }) }],
    schema: COACH_SCHEMA,
  });
  return finishCoach(raw, transcripts);
}

// ----- 화면 테스트용 가짜 채점 -----
function mockGrade(question, durationSec) {
  const lv = durationSec > 60 ? 'IH' : durationSec > 30 ? 'IM2' : 'IL';
  return {
    transcript: `(모의 채점) ${question.topic} 문항에 대한 답변 받아쓰기 예시입니다. Um, I usually...`,
    audio_quality: 'clear',
    task_check: { required_task: question.type, performed: 'partial', note: '모의 결과' },
    metrics: { approx_words: 80, long_pauses: 2, self_corrections: 1, tenses_used: ['present'], connectors_used: ['and', 'so'], text_type: 'strings_of_sentences' },
    level_reasoning: '모의 모드라 실제 근거는 없습니다.',
    scores: { task_completion: 3, fluency: 3, comprehensibility: 4, grammar: 3, vocabulary: 3, discourse: 3 },
    estimated_level: lv,
    pronunciation_notes: '모의 모드라 실제 발음 분석은 하지 않았습니다.',
    strengths: ['질문의 핵심에 답하려고 했습니다.'],
    improvements: ['과거 시제를 일관되게 써 보세요.', '연결어(However, Plus, So)를 더 써 보세요.'],
    better_expressions: [{ original: 'I go to park', suggestion: 'I go to the park' }],
    feedback: 'GEMINI_MOCK=1 상태의 가짜 결과입니다. 실제 채점을 하려면 GEMINI_API_KEY를 설정하세요.',
  };
}

function mockSummary(level) {
  return {
    floor_evidence: '모의 결과',
    ceiling_evidence: '모의 결과',
    overall_level: level,
    confidence: 'low',
    summary: '모의 모드 종합 결과입니다. 실제 Gemini 채점이 아닙니다.',
    next_level_gap: '모의 결과',
    key_strengths: ['끝까지 답변을 이어갔습니다.'],
    key_weaknesses: ['답변 길이가 일정하지 않습니다.'],
    study_plan: ['매일 한 주제씩 2분 동안 녹음하고 다시 들어 보기'],
  };
}

function mockCoach() {
  return {
    overused: [{ phrase: 'usually', alternatives: ['most of the time', 'normally'], tip: '모의 결과입니다.' }],
    key_expressions: Array.from({ length: 10 }, (_, i) => ({
      en: `This is sample expression number ${i + 1}.`,
      ko: `예시 표현 ${i + 1}번입니다.`,
      use: '모의 결과입니다.',
    })),
  };
}
