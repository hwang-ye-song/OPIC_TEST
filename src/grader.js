// Gemini API로 녹음 답변을 직접(오디오 그대로) 채점한다.
import { LEVELS } from './questions.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const LEVEL_GUIDE = `
OPIc 등급 기준 (ACTFL 말하기 능력 기준을 단순화한 것):
- NL / NM / NH (Novice): 단어, 외운 표현, 짧은 구 위주. 문장을 스스로 만들지 못하거나 거의 못 함.
- IL (Intermediate Low): 짧고 단순한 문장을 만들 수 있지만 망설임이 많고 익숙한 주제에서만 가능.
- IM1 / IM2 / IM3 (Intermediate Mid): 스스로 문장을 만들어 이어 말함. 일상 주제에서 질문·답변 가능.
  IM1은 문장 나열 수준, IM2는 문장 연결이 늘어남, IM3는 가끔 문단 수준 답변이 나오지만 일관되지 않음.
- IH (Intermediate High): 대부분의 답변이 문단 수준. 현재·과거·미래 시제로 묘사·서술을 꽤 잘 하지만
  어려운 과제(비교, 돌발 상황 해결, 사회 이슈)에서 자주 무너짐.
- AL (Advanced Low): 문단 수준 답변을 일관되게 유지. 시제 전환이 안정적이고 복잡한 상황(롤플레이 문제 해결,
  비교, 이슈)도 연결어를 써서 조리 있게 처리함. 실수가 있어도 의사소통을 방해하지 않음.

중요 원칙:
- 원어민 같은 억양·발음인지가 아니라 "원어민이 아닌 사람과 대화해 본 적 없는 원어민이 이해할 수 있는가(이해 가능성)"와
  유창성(속도, 끊김, 자기수정 빈도)을 더 무겁게 본다. 한국어 억양이 있어도 이해에 지장이 없으면 감점하지 않는다.
- 문항 유형이 요구하는 과제(묘사, 과거 경험 서술, 질문하기, 대안 제시 등)를 실제로 수행했는지 확인한다.
- 답이 너무 짧거나(30초 미만) 질문과 무관하면 낮은 등급을 준다. 무음이면 NL로 처리한다.
- 외운 듯한 스크립트 답변은 실제 실력보다 높게 평가하지 않는다.
`;

const QUESTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING', description: '답변 음성을 영어 그대로 받아쓴 내용 (filler 포함)' },
    scores: {
      type: 'OBJECT',
      description: '각 항목 1~5점',
      properties: {
        task_completion: { type: 'INTEGER' },
        fluency: { type: 'INTEGER' },
        comprehensibility: { type: 'INTEGER' },
        grammar: { type: 'INTEGER' },
        vocabulary: { type: 'INTEGER' },
        discourse: { type: 'INTEGER' },
      },
      required: ['task_completion', 'fluency', 'comprehensibility', 'grammar', 'vocabulary', 'discourse'],
    },
    estimated_level: { type: 'STRING', enum: LEVELS },
    pronunciation_notes: { type: 'STRING', description: '이해를 방해한 발음/억양 문제 (한국어)' },
    strengths: { type: 'ARRAY', items: { type: 'STRING' } },
    improvements: { type: 'ARRAY', items: { type: 'STRING' } },
    better_expressions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { original: { type: 'STRING' }, suggestion: { type: 'STRING' } },
        required: ['original', 'suggestion'],
      },
    },
    feedback: { type: 'STRING', description: '한국어로 3~5문장 종합 코멘트' },
  },
  required: ['transcript', 'scores', 'estimated_level', 'strengths', 'improvements', 'feedback'],
};

const SUMMARY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    overall_level: { type: 'STRING', enum: LEVELS },
    summary: { type: 'STRING' },
    key_strengths: { type: 'ARRAY', items: { type: 'STRING' } },
    key_weaknesses: { type: 'ARRAY', items: { type: 'STRING' } },
    study_plan: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['overall_level', 'summary', 'key_strengths', 'key_weaknesses', 'study_plan'],
};

// 브라우저 MediaRecorder의 mime을 Gemini가 받는 형식으로 맞춘다.
export function normalizeMime(mime = '') {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a') return 'audio/m4a';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'audio/mp3';
  if (base.startsWith('audio/')) return base;
  return 'audio/webm';
}

async function callGemini(parts, schema) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const err = new Error('GEMINI_API_KEY가 설정되어 있지 않습니다. .env 파일을 확인하세요.');
    err.status = 500;
    throw err;
  }
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const res = await fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: schema,
      },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Gemini API 오류 (${res.status}): ${data?.error?.message || res.statusText}`);
    err.status = 502;
    throw err;
  }
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error('Gemini 응답을 JSON으로 읽지 못했습니다.');
    err.status = 502;
    throw err;
  }
}

export async function gradeAnswer({ question, audioBase64, mimeType, durationSec, targetLevel }) {
  if (process.env.GEMINI_MOCK === '1') return mockGrade(question, durationSec);

  const prompt = `당신은 OPIc(Oral Proficiency Interview - computer) 공인 채점자 수준의 영어 말하기 평가자입니다.
첨부된 오디오는 한국인 수험자가 아래 질문에 영어로 답한 녹음입니다. 오디오를 직접 듣고 발음, 억양, 속도, 끊김까지 반영해 평가하세요.

[문항 번호] ${question.id} / 15
[문항 유형] ${question.type}
[주제] ${question.topic}
[질문] ${question.text}
[답변 길이] 약 ${Math.round(durationSec || 0)}초
[수험자 목표 등급] ${targetLevel || '미정'} (피드백을 이 목표 기준으로 맞춰 주세요. 등급 판정 자체는 목표와 무관하게 객관적으로)
${LEVEL_GUIDE}
출력 규칙:
- transcript는 들리는 그대로 영어로 받아쓰기 (um, uh 같은 filler도 포함).
- scores는 각 1~5점 정수.
- estimated_level은 이 한 문항만 보고 판단한 등급.
- strengths, improvements, feedback, pronunciation_notes는 한국어로.
- better_expressions는 수험자가 실제로 말한 표현(original)과 더 자연스러운 영어 표현(suggestion) 2~4개.`;

  return callGemini(
    [{ text: prompt }, { inline_data: { mime_type: normalizeMime(mimeType), data: audioBase64 } }],
    QUESTION_SCHEMA,
  );
}

// 실제 시험처럼 1번 자기소개는 최종 등급 계산에서 뺀다.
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

  const lines = items
    .map(
      (i) =>
        `#${i.question.id} [${i.question.type}] 판정 ${i.result?.estimated_level ?? '없음'} / 점수 ${JSON.stringify(
          i.result?.scores ?? {},
        )}\nQ: ${i.question.text}\nA(받아쓰기): ${i.result?.transcript ?? '(채점 실패)'}`,
    )
    .join('\n\n');

  const prompt = `당신은 OPIc 채점자입니다. 아래는 한 수험자의 15문항 모의고사 문항별 채점 결과입니다.
실제 OPIc처럼 시험 전체를 하나의 샘플로 보고 최종 등급을 판정하세요. 개별 문항 등급의 평균이 아니라,
수험자가 "일관되게 유지할 수 있는" 수준을 기준으로 합니다 (상위 등급 과제에서 반복적으로 무너지면 그 등급은 주지 않음).
1번 자기소개는 실제 시험처럼 등급 판정에서 제외하고, 나머지 문항으로 판정하세요.
[자가평가 단계] ${selfLevel ?? '미정'} / [2차 난이도 재조정] ${adjustLabel(adjust)}
${LEVEL_GUIDE}
[목표 등급] ${targetLevel || '미정'}
[참고: 문항 등급 중앙값] ${fallback}

${lines}

출력: overall_level, summary(한국어 4~6문장), key_strengths/key_weaknesses(한국어 각 3개 내외),
study_plan(목표 등급까지 가기 위한 구체적인 연습 방법 한국어 3~5개).`;

  try {
    return await callGemini([{ text: prompt }], SUMMARY_SCHEMA);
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

// ----- 화면 테스트용 가짜 채점 -----
function mockGrade(question, durationSec) {
  const lv = durationSec > 60 ? 'IH' : durationSec > 30 ? 'IM2' : 'IL';
  return {
    transcript: `(모의 채점) ${question.topic} 문항에 대한 답변 받아쓰기 예시입니다. Um, I usually...`,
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
    overall_level: level,
    summary: '모의 모드 종합 결과입니다. 실제 Gemini 채점이 아닙니다.',
    key_strengths: ['끝까지 답변을 이어갔습니다.'],
    key_weaknesses: ['답변 길이가 일정하지 않습니다.'],
    study_plan: ['매일 한 주제씩 2분 동안 녹음하고 다시 들어 보기'],
  };
}
