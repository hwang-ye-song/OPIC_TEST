// OPIc 스타일 문제 은행.
// 실제 OPIc 문항을 그대로 옮긴 것이 아니라, 공개된 시험 구성(자기소개 → 서베이 주제 콤보 →
// 돌발 주제 → 롤플레이 → 어드밴스)을 따라 새로 작성한 사설 문항입니다.

// 서베이에서 고를 수 있는 주제. 각 주제마다 3문항 콤보(묘사 → 루틴/습관 → 과거 경험).
export const SURVEY_TOPICS = {
  movies: {
    label: '영화 보기',
    questions: [
      'You indicated in the survey that you like to watch movies. What kinds of movies do you like to watch? Who is your favorite actor or actress, and why do you like that person?',
      'Tell me about what you usually do when you go to the movies. Where do you go, who do you go with, and what do you do before and after the movie?',
      'Tell me about a memorable movie you saw recently or a long time ago. What was the movie about, who did you see it with, and why was it so memorable?',
    ],
  },
  music: {
    label: '음악 감상',
    questions: [
      'You indicated that you enjoy listening to music. What kind of music do you like? Who are your favorite singers or composers?',
      'When and where do you usually listen to music? What devices do you use? Describe your typical routine of listening to music.',
      'Think about how your taste in music has changed over the years. What kind of music did you like when you were younger, and how is it different from now?',
    ],
  },
  park: {
    label: '공원 가기',
    questions: [
      'You said that you go to the park. Describe your favorite park. Where is it, what does it look like, and what can people do there?',
      'What do you usually do when you go to the park? Who do you go with and how often do you go? Tell me about a typical visit.',
      'Tell me about a special or unexpected experience you had at a park. When was it, what happened, and why do you still remember it?',
    ],
  },
  jogging: {
    label: '조깅 / 걷기',
    questions: [
      'You indicated that you go jogging or walking. Where do you usually go jogging or walking? Describe the place in detail.',
      'Tell me about your jogging or walking routine. When do you go, how long do you exercise, and what do you do before and after?',
      'Tell me about how you first started jogging or walking. Why did you start, and how has it changed your life since then?',
    ],
  },
  cafe: {
    label: '카페 가기',
    questions: [
      'You indicated that you like going to cafes. Describe a cafe you often go to. What does it look like and what makes it special?',
      'What do you usually do at a cafe? What do you order, who do you go with, and how long do you usually stay?',
      'Tell me about a memorable experience you had at a cafe. What happened, who were you with, and how did you feel?',
    ],
  },
  domestic_travel: {
    label: '국내 여행',
    questions: [
      'You indicated that you like to travel within your country. Where do you like to go, and why do you like those places?',
      'Tell me about how you usually prepare for a trip. What do you do before you leave, and what do you pack?',
      'Tell me about the most memorable domestic trip you have taken. Where did you go, who did you go with, and what happened during the trip?',
    ],
  },
  home_vacation: {
    label: '집에서 보내는 휴가',
    questions: [
      'You said that you spend your vacations at home. What do you usually do at home during your vacation?',
      'Who do you like to spend time with when you are on vacation at home? What do you do together?',
      'Tell me about a memorable vacation you spent at home. What did you do, and why was it special?',
    ],
  },
  cooking: {
    label: '요리하기',
    questions: [
      'You indicated that you enjoy cooking. What kinds of dishes do you like to cook? Tell me about your favorite dish to make.',
      'Describe the process of making one of your favorite dishes, step by step, from shopping for ingredients to serving it.',
      'Tell me about a time when something went wrong while you were cooking. What happened and how did you handle it?',
    ],
  },
  home: {
    label: '집 / 거주지',
    questions: [
      'I would like to know where you live. Describe your home to me. What does it look like, and how many rooms does it have? Which room do you like the most?',
      'What do you usually do at home on weekdays and on weekends? Describe your typical day at home from morning to night.',
      'Tell me about any changes that have happened to your home since you first moved in. What was it like before, and what has changed?',
    ],
  },
  overseas_travel: {
    label: '해외 여행',
    questions: [
      'You indicated that you like to travel abroad. Which countries or cities have you visited? Describe one of those places in detail.',
      'What do you usually do when you travel overseas? Tell me about the kinds of things you like to do and see in other countries.',
      'Tell me about a memorable or unexpected thing that happened during one of your trips abroad. What happened and how did you deal with it?',
    ],
  },
  shopping: {
    label: '쇼핑하기',
    questions: [
      'You said that you like shopping. Where do you usually go shopping? Describe the store or shopping area you like the most.',
      'Tell me about your shopping habits. When do you go shopping, who do you go with, and what do you usually buy?',
      'Tell me about a memorable shopping experience. Maybe you found a great deal, or something went wrong. Describe what happened.',
    ],
  },
};

// 서베이에서 고르지 않아도 출제되는 돌발 주제.
export const UNEXPECTED_TOPICS = [
  {
    label: '재활용',
    questions: [
      'I would like to know about recycling in your country. How do people recycle, and what kinds of items do they separate?',
      'Tell me about how you recycle at home. What is the process, and how often do you take out the recyclables?',
      'Have you ever had a problem related to recycling? Tell me what happened and how you dealt with it.',
    ],
  },
  {
    label: '은행',
    questions: [
      'Describe a bank you usually go to. Where is it, and what does it look like inside?',
      'What do you usually do when you visit a bank? Describe the steps from the moment you walk in.',
      'Tell me about a memorable experience you had at a bank. What happened, and how was it resolved?',
    ],
  },
  {
    label: '날씨 / 계절',
    questions: [
      'Describe the weather and seasons in your country. Which season do you like the most, and why?',
      'How has the weather in your country changed compared to when you were a child?',
      'Tell me about a time when the weather affected your plans. What happened and what did you do?',
    ],
  },
];

// 롤플레이 세트: 11번 질문하기, 12번 문제 해결, 13번 관련 경험.
export const ROLEPLAYS = [
  {
    label: '콘서트 예매',
    questions: [
      'I would like to give you a situation and ask you to act it out. You want to buy tickets for a concert. Call the ticket office and ask three or four questions to get the information you need.',
      'I am sorry, but there is a problem I need you to resolve. When you arrive at the concert hall, you find out that the tickets you bought are for the wrong date. Call the ticket office, explain the situation, and suggest two or three alternatives to solve the problem.',
      'That is the end of the situation. Have you ever had a problem when making a reservation or buying tickets? Tell me what happened in detail and how you solved it.',
    ],
  },
  {
    label: '호텔 예약',
    questions: [
      'I would like you to act out a situation. You are planning to stay at a hotel. Call the hotel and ask three or four questions about the room and the facilities.',
      'I am sorry, but there is a problem. When you check in, the hotel says there is no record of your reservation. Explain the situation to the receptionist and offer two or three alternatives.',
      'That is the end of the situation. Have you ever had an unexpected problem while staying somewhere during a trip? Tell me what happened and how it turned out.',
    ],
  },
];

// 어드밴스 문항: 14번 비교/변화, 15번 사회적 이슈.
export const ADVANCED = [
  [
    'Compare the way people use technology today with the way they used it five or ten years ago. What are the biggest changes, and how have they affected daily life?',
    'Some people are worried about how much time young people spend on their smartphones. What concerns do people have about this issue, and what do you think should be done about it?',
  ],
  [
    'Talk about how housing in your country has changed over the years. How are homes today different from homes in the past?',
    'What are some issues or concerns that people in your country have about housing these days? Explain in detail.',
  ],
];

export const SELF_INTRO = "Let's start the interview now. Tell me a little bit about yourself.";
export const SAMPLE_QUESTION = 'This is a sample question. Please tell me what you did yesterday.';

export const LEVELS = ['NL', 'NM', 'NH', 'IL', 'IM1', 'IM2', 'IM3', 'IH', 'AL'];

// ----- Background Survey (실제 시험의 4개 파트 구성을 따름. 문구는 새로 작성) -----
// bank: 이 항목을 고르면 해당 문제 은행에서 콤보 문항이 나올 수 있음 (null이면 아직 문항 없음)
export const SURVEY = [
  {
    id: 'job',
    title: 'Part 1. 현재 어떤 일을 하고 계신가요?',
    type: 'single',
    options: [
      { key: 'job_company', label: '사업 / 회사' },
      { key: 'job_home', label: '재택근무 / 재택사업' },
      { key: 'job_teacher', label: '교사 / 교육자' },
      { key: 'job_none', label: '일 경험 없음' },
    ],
  },
  {
    id: 'student',
    title: 'Part 2. 현재 학생이신가요?',
    type: 'single',
    options: [
      { key: 'student_yes', label: '예' },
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
      { key: 'park', label: '공원 가기', bank: 'park' },
      { key: 'cafe', label: '카페 / 커피전문점 가기', bank: 'cafe' },
      { key: 'shopping', label: '쇼핑하기', bank: 'shopping' },
      { key: 'concert', label: '콘서트 보기', bank: null },
      { key: 'museum', label: '박물관 가기', bank: null },
      { key: 'camping', label: '캠핑하기', bank: null },
      { key: 'beach', label: '해변 가기', bank: null },
      { key: 'sports_watch', label: '스포츠 관람', bank: null },
      { key: 'tv', label: 'TV / 리얼리티쇼 시청', bank: null },
      { key: 'games', label: '게임하기', bank: null },
    ],
  },
  {
    id: 'hobby',
    title: 'Part 4-2. 취미나 관심사 (복수 선택)',
    type: 'multi',
    options: [
      { key: 'music', label: '음악 감상하기', bank: 'music' },
      { key: 'cooking', label: '요리하기', bank: 'cooking' },
      { key: 'instrument', label: '악기 연주하기', bank: null },
      { key: 'singing', label: '혼자 노래 부르기', bank: null },
      { key: 'reading', label: '독서', bank: null },
      { key: 'pets', label: '애완동물 기르기', bank: null },
      { key: 'drawing', label: '그림 그리기', bank: null },
    ],
  },
  {
    id: 'sports',
    title: 'Part 4-3. 즐기는 운동 (복수 선택)',
    type: 'multi',
    options: [
      { key: 'jogging', label: '조깅', bank: 'jogging' },
      { key: 'walking', label: '걷기', bank: 'jogging' },
      { key: 'yoga', label: '요가', bank: null },
      { key: 'gym', label: '헬스', bank: null },
      { key: 'swimming', label: '수영', bank: null },
      { key: 'cycling', label: '자전거', bank: null },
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
      { key: 'domestic_trip', label: '국내 출장', bank: null },
      { key: 'overseas_trip', label: '해외 출장', bank: null },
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

const combo = (bankKey, topicLabel) =>
  SURVEY_TOPICS[bankKey].questions.map((text, i) => ({
    text,
    type: [TYPE.describe, TYPE.routine, TYPE.past][i],
    topic: topicLabel ?? SURVEY_TOPICS[bankKey].label,
  }));

/**
 * 15문항 시험지를 만든다. 같은 seed면 1차(1~7번)는 재조정 값과 상관없이 항상 같다.
 *  1차: 1 자기소개 / 2-4 서베이 주제 A / 5-7 서베이 주제 B
 *  난이도 재조정
 *  2차: 8-10 돌발(난이도 낮으면 서베이 주제 C) / 11-13 롤플레이 / 14-15 어드밴스(난이도 낮으면 쉬운 묘사)
 */
export function buildExam({ survey = [], selfLevel = 4, adjust = 0, seed = Date.now() } = {}) {
  const rand = seeded(seed);
  const banks = shuffle(banksFromSurvey(survey), rand);
  // 1차에 쓸 두 주제 (서베이 주제가 부족하면 은행 전체에서 보충)
  const allBanks = shuffle(Object.keys(SURVEY_TOPICS), rand);
  const pool = [...banks, ...allBanks.filter((b) => !banks.includes(b))];
  const [a, b, c] = pool;

  const items = [{ text: SELF_INTRO, type: TYPE.intro, topic: '자기소개' }, ...combo(a), ...combo(b)];

  // 1차 이후로 rand 소비 순서를 고정하기 위해 2차 재료를 먼저 다 뽑아 둔다.
  const unexpected = pick(UNEXPECTED_TOPICS, rand);
  const rp = pick(ROLEPLAYS, rand);
  const adv = pick(ADVANCED, rand);
  const easyPairSrc = pick(UNEXPECTED_TOPICS.filter((u) => u !== unexpected), rand);

  const d = effectiveDifficulty(selfLevel, adjust);

  if (d <= 2) items.push(...combo(c));
  else
    unexpected.questions.forEach((text, i) =>
      items.push({ text, type: [TYPE.describe, TYPE.routine, TYPE.past][i], topic: `돌발: ${unexpected.label}` }),
    );

  [TYPE.rp_ask, TYPE.rp_solve, TYPE.rp_exp].forEach((type, i) =>
    items.push({ text: rp.questions[i], type, topic: `롤플레이: ${rp.label}` }),
  );

  if (d >= 4) {
    items.push({ text: adv[0], type: TYPE.compare, topic: '어드밴스' });
    items.push({ text: adv[1], type: TYPE.issue, topic: '어드밴스' });
  } else {
    items.push({ text: easyPairSrc.questions[0], type: TYPE.describe, topic: `돌발: ${easyPairSrc.label}` });
    items.push({ text: easyPairSrc.questions[1], type: TYPE.routine, topic: `돌발: ${easyPairSrc.label}` });
  }

  return items.map((q, i) => ({ id: i + 1, session: i < 7 ? 1 : 2, ...q }));
}
