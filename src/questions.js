// OPIc 스타일 문제 은행.
// 실제 OPIc 문항을 그대로 옮긴 것이 아니라, 공개된 시험 구성(자기소개 → 서베이 주제 콤보 →
// 돌발 주제 → 롤플레이 → 어드밴스)을 따라 새로 작성한 사설 문항입니다.

import { SURVEY_TOPICS, UNEXPECTED_TOPICS, ROLEPLAYS, ADVANCED } from './bank.js';
import { loadExtraBank, mergeBank } from './extraBank.js';

const BANK = { topics: SURVEY_TOPICS, unexpected: UNEXPECTED_TOPICS, roleplays: ROLEPLAYS, advanced: ADVANCED };
// 저장소에 없는 개인용 문항(local/extra-bank.json)이 있으면 같이 출제한다.
const bank = mergeBank(BANK, loadExtraBank());
export const bankInfo = { extra: bank.extraCount };

export const SELF_INTRO = "Let's start the interview now. Tell me a little bit about yourself.";
export const SAMPLE_QUESTION = 'This is a sample question. Please tell me what you did yesterday.';

export const LEVELS = ['NL', 'NM', 'NH', 'IL', 'IM1', 'IM2', 'IM3', 'IH', 'AL'];

// ----- Background Survey (실제 시험의 4개 파트 구성을 따름. 문구는 새로 작성) -----
// bank: 이 항목을 고르면 해당 문제 은행에서 콤보 문항이 나올 수 있음 (null이면 출제 주제가 아닌 항목)
export const SURVEY = [
  {
    id: 'job',
    title: 'Part 1. 현재 어떤 일을 하고 계신가요?',
    type: 'single',
    options: [
      { key: 'job_company', label: '사업 / 회사', bank: 'work' },
      { key: 'job_home', label: '재택근무 / 재택사업', bank: 'work' },
      { key: 'job_teacher', label: '교사 / 교육자', bank: 'work' },
      { key: 'job_none', label: '일 경험 없음' },
    ],
  },
  {
    id: 'student',
    title: 'Part 2. 현재 학생이신가요?',
    type: 'single',
    options: [
      { key: 'student_yes', label: '예', bank: 'school' },
      { key: 'student_no', label: '아니요' },
    ],
  },
  {
    id: 'living',
    title: 'Part 3. 현재 어디에서 살고 계신가요?',
    type: 'single',
    options: [
      { key: 'live_alone', label: '개인 주택이나 아파트에 혼자 거주' },
      { key: 'live_friends', label: '친구나 룸메이트와 함께 주택이나 아파트에 거주' },
      { key: 'live_family', label: '가족과 함께 주택이나 아파트에 거주' },
      { key: 'live_dorm', label: '학교 기숙사' },
      { key: 'live_military', label: '군대 막사' },
    ],
  },
  {
    id: 'leisure',
    title: 'Part 4-1. 여가 활동 (복수 선택)',
    type: 'multi',
    options: [
      { key: 'movies', label: '영화 보기', bank: 'movies' },
      { key: 'performance', label: '공연 보기', bank: 'performance' },
      { key: 'concert', label: '콘서트 보기', bank: 'concert' },
      { key: 'museum', label: '박물관 가기', bank: 'museum' },
      { key: 'park', label: '공원 가기', bank: 'park' },
      { key: 'camping', label: '캠핑하기', bank: 'camping' },
      { key: 'beach', label: '해변 가기', bank: 'beach' },
      { key: 'sports_watch', label: '스포츠 관람', bank: 'sports_watch' },
      { key: 'home_improvement', label: '주거 개선', bank: 'home_improvement' },
      { key: 'cafe', label: '카페 / 커피전문점 가기', bank: 'cafe' },
      { key: 'games', label: '게임하기', bank: 'games' },
      { key: 'sns', label: 'SNS에 글 올리기', bank: 'sns' },
      { key: 'tv', label: 'TV / 리얼리티쇼 시청', bank: 'tv' },
      { key: 'news', label: '뉴스 보기 / 듣기', bank: 'news' },
      { key: 'shopping', label: '쇼핑하기', bank: 'shopping' },
      { key: 'drive', label: '드라이브하기', bank: 'drive' },
      { key: 'volunteer', label: '자원봉사하기', bank: 'volunteer' },
    ],
  },
  {
    id: 'hobby',
    title: 'Part 4-2. 취미나 관심사 (복수 선택)',
    type: 'multi',
    options: [
      { key: 'music', label: '음악 감상하기', bank: 'music' },
      { key: 'instrument', label: '악기 연주하기', bank: 'instrument' },
      { key: 'singing', label: '혼자 노래 부르기', bank: 'singing' },
      { key: 'writing', label: '글쓰기', bank: 'writing' },
      { key: 'drawing', label: '그림 그리기', bank: 'drawing' },
      { key: 'photo', label: '사진 촬영하기', bank: 'photo' },
      { key: 'stocks', label: '주식 투자하기', bank: 'stocks' },
      { key: 'reading', label: '독서', bank: 'reading' },
      { key: 'cooking', label: '요리하기', bank: 'cooking' },
      { key: 'pets', label: '애완동물 기르기', bank: 'pets' },
    ],
  },
  {
    id: 'sports',
    title: 'Part 4-3. 즐기는 운동 (복수 선택)',
    type: 'multi',
    options: [
      { key: 'jogging', label: '조깅', bank: 'jogging' },
      { key: 'walking', label: '걷기', bank: 'jogging' },
      { key: 'hiking', label: '하이킹 / 트레킹', bank: 'hiking' },
      { key: 'yoga', label: '요가', bank: 'yoga' },
      { key: 'gym', label: '헬스', bank: 'gym' },
      { key: 'swimming', label: '수영', bank: 'swimming' },
      { key: 'cycling', label: '자전거', bank: 'cycling' },
      { key: 'ball_sports', label: '축구 / 농구 / 야구', bank: 'ball_sports' },
      { key: 'racket_sports', label: '배드민턴 / 테니스 / 탁구', bank: 'racket_sports' },
      { key: 'no_sports', label: '운동을 전혀 하지 않음', bank: null },
    ],
  },
  {
    id: 'travel',
    title: 'Part 4-4. 휴가나 출장 (복수 선택)',
    type: 'multi',
    options: [
      { key: 'home_vacation', label: '집에서 보내는 휴가', bank: 'home_vacation' },
      { key: 'domestic_travel', label: '국내 여행', bank: 'domestic_travel' },
      { key: 'overseas_travel', label: '해외 여행', bank: 'overseas_travel' },
      { key: 'domestic_trip', label: '국내 출장', bank: 'domestic_trip' },
      { key: 'overseas_trip', label: '해외 출장', bank: 'overseas_trip' },
    ],
  },
];
export const SURVEY_MIN_MULTI = 12;

// ----- Self Assessment (6단계, 문구는 새로 작성) -----
export const SELF_ASSESSMENT = [
  { level: 1, text: '영어 단어 열 개 정도를 말할 수 있는 수준입니다.' },
  { level: 2, text: '물건, 색깔, 숫자, 음식처럼 기본적인 단어는 말할 수 있지만, 완전한 문장이나 간단한 질문은 어렵습니다.' },
  { level: 3, text: '나와 내 일상, 가까운 사람과 장소에 대해 짧은 문장으로 기본 정보를 말할 수 있고, 간단한 질문도 할 수 있습니다.' },
  { level: 4, text: '나, 일상, 일·학교, 취미에 대해 간단한 대화를 할 수 있고, 익숙한 주제에서는 문장을 쉽게 만들고 필요한 것을 물어볼 수 있습니다.' },
  { level: 5, text: '익숙한 주제와 개인·사회적 관심사에 대해 자신 있게 말할 수 있습니다. 과거·현재·미래의 일을 문장끼리 연결해 설명하고, 예상치 못한 상황에도 대처할 수 있습니다.' },
  { level: 6, text: '개인적·사회적·전문적 주제에 대해 내 의견을 근거와 함께 말하며 토론할 수 있고, 어려운 주제도 정확하고 자세하게 설명할 수 있습니다.' },
];

// 문항 유형 (채점 프롬프트에 전달해서 과제 수행 기준을 맞춘다)
export const TYPE = {
  intro: '자기소개',
  describe: '묘사',
  routine: '루틴/습관',
  past: '과거 경험',
  rp_ask: '롤플레이: 질문하기',
  rp_solve: '롤플레이: 문제 해결/대안 제시',
  rp_exp: '롤플레이: 관련 경험',
  compare: '어드밴스: 비교/변화',
  issue: '어드밴스: 사회적 이슈',
};

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const pick = (arr, rand) => arr[Math.floor(rand() * arr.length)];
function shuffle(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 서베이 선택값(옵션 key 목록)에서 문제 은행 key 목록을 뽑는다. */
export function banksFromSurvey(selected = []) {
  const set = new Set(selected);
  const banks = new Set();
  for (const part of SURVEY) {
    for (const o of part.options) if (set.has(o.key) && o.bank) banks.add(o.bank);
  }
  // 실제 시험처럼 거주지 문항은 항상 후보에 넣는다.
  banks.add('home');
  return [...banks];
}

/** 난이도 (1~6). 자가평가 단계 + 재조정(-1 쉽게, 0 비슷하게, +1 어렵게) */
export function effectiveDifficulty(selfLevel = 4, adjust = 0) {
  return Math.min(6, Math.max(1, Number(selfLevel || 4) + Number(adjust || 0)));
}

const TRIO = [TYPE.describe, TYPE.routine, TYPE.past];
const trio = (questions, topic) => questions.map((text, i) => ({ text, type: TRIO[i], topic }));

/** 수험자가 고른 주제에 맞는 세트에서 뽑고, 없으면 주제 제한이 없는 세트에서 뽑는다. */
export function pickForBanks(sets, banks, rand) {
  const matched = sets.filter((s) => s.banks.some((b) => banks.includes(b)));
  return pick(matched.length ? matched : sets.filter((s) => !s.banks.length), rand);
}

/**
 * 15문항 시험지를 만든다. 같은 seed면 1차(1~7번)는 재조정 값과 상관없이 항상 같다.
 *  1차: 1 자기소개 / 2-4 서베이 주제 A / 5-7 서베이 주제 B
 *  난이도 재조정
 *  2차: 8-10 돌발(난이도 낮으면 서베이 주제 C) / 11-13 롤플레이 / 14-15 어드밴스(난이도 낮으면 쉬운 묘사)
 *  롤플레이와 어드밴스도 서베이에서 고른 주제와 이어지는 세트에서 나온다.
 */
export function buildExam({ survey = [], selfLevel = 4, adjust = 0, seed = Date.now() } = {}) {
  const rand = seeded(seed);
  const banks = shuffle(banksFromSurvey(survey), rand);
  // 1차에 쓸 두 주제 (서베이 주제가 부족하면 은행 전체에서 보충)
  const allBanks = shuffle(Object.keys(bank.topics), rand);
  const pool = [...banks, ...allBanks.filter((b) => !banks.includes(b))];
  const [a, b, c] = pool.slice(0, 3).map((key) => trio(pick(bank.topics[key].sets, rand), bank.topics[key].label));

  const items = [{ text: SELF_INTRO, type: TYPE.intro, topic: '자기소개' }, ...a, ...b];

  // 1차 이후로 rand 소비 순서를 고정하기 위해 2차 재료를 먼저 다 뽑아 둔다.
  const chosen = banks.filter((x) => x !== 'home');
  const unexpected = pick(bank.unexpected, rand);
  const rp = pickForBanks(bank.roleplays, chosen, rand);
  const adv = pickForBanks(bank.advanced, chosen, rand);
  const easyPairSrc = pick(bank.unexpected.filter((u) => u.label !== unexpected.label), rand);

  const d = effectiveDifficulty(selfLevel, adjust);

  if (d <= 2) items.push(...c);
  else items.push(...trio(unexpected.questions, `돌발: ${unexpected.label}`));

  [TYPE.rp_ask, TYPE.rp_solve, TYPE.rp_exp].forEach((type, i) =>
    items.push({ text: rp.questions[i], type, topic: `롤플레이: ${rp.label}` }),
  );

  if (d >= 4) {
    items.push({ text: adv.questions[0], type: TYPE.compare, topic: `어드밴스: ${adv.label}` });
    items.push({ text: adv.questions[1], type: TYPE.issue, topic: `어드밴스: ${adv.label}` });
  } else {
    items.push({ text: easyPairSrc.questions[0], type: TYPE.describe, topic: `돌발: ${easyPairSrc.label}` });
    items.push({ text: easyPairSrc.questions[1], type: TYPE.routine, topic: `돌발: ${easyPairSrc.label}` });
  }

  return items.map((q, i) => ({ id: i + 1, session: i < 7 ? 1 : 2, ...q }));
}
