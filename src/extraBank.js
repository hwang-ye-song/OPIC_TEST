// 개인용 추가 문항: local/extra-bank.json 이 있으면 기본 문제 은행에 더한다.
// local/ 폴더는 .gitignore에 있어서 저장소에 올라가지 않는다.
//
// 형식:
// {
//   "source": "출처 메모",
//   "topics":     { "cafe": [["묘사", "루틴", "과거 경험"], ...] },
//   "unexpected": [{ "label": "...", "questions": ["묘사", "루틴", "과거 경험"] }],
//   "roleplays":  [{ "label": "...", "banks": ["cafe"], "questions": ["질문하기", "문제 해결", "관련 경험"] }],
//   "advanced":   [{ "label": "...", "banks": ["cafe"], "questions": ["비교/변화", "사회적 이슈"] }]
// }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_PATH = fileURLToPath(new URL('../local/extra-bank.json', import.meta.url));

export function loadExtraBank(path = DEFAULT_PATH) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`[extra-bank] 파일을 읽지 못했어요: ${e.message}`);
    return null;
  }
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (e) {
    console.warn(`[extra-bank] JSON 형식이 잘못되어 추가 문항 없이 시작해요: ${e.message}`);
    return null;
  }
}

const isSet = (q, n) => Array.isArray(q) && q.length === n && q.every((t) => typeof t === 'string' && t.trim());
const list = (v) => (Array.isArray(v) ? v : []);

/** 기본 은행과 추가 은행을 합친다. 형식이 맞지 않는 세트와 모르는 주제는 건너뛴다. */
export function mergeBank(base, extra) {
  let extraCount = 0;
  const topics = {};
  for (const [key, t] of Object.entries(base.topics)) {
    const more = list(extra?.topics?.[key]).filter((q) => isSet(q, 3));
    extraCount += more.length * 3;
    topics[key] = { label: t.label, sets: [t.questions, ...more] };
  }
  const add = (name, n) => {
    const more = list(extra?.[name])
      .filter((s) => typeof s?.label === 'string' && isSet(s.questions, n))
      .map((s) => ({ label: s.label, banks: list(s.banks), questions: s.questions }));
    extraCount += more.length * n;
    return [...base[name], ...more];
  };
  return { topics, unexpected: add('unexpected', 3), roleplays: add('roleplays', 3), advanced: add('advanced', 2), extraCount };
}
