// 기준선 측정에 쓰는 순수 함수 모음 (CSV 읽기, 표본 추출, 등급 대응, 일치도 지표).
// API 호출이나 파일 입출력이 없어서 test/eval.test.js 에서 바로 검사한다.

// ----- CSV -----
// manifest.csv 는 받아쓰기에 쉼표·따옴표·줄바꿈이 들어 있어 RFC 4180 방식으로 읽는다.
export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // utf-8-sig BOM
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows.filter((r) => !(r.length === 1 && r[0] === ''));
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

export function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}

// ----- 등급 -----
// AI Hub 최종 등급 5단계. 대략적인 OPIc 대응은 IG≈NL~NH, TL≈IL, TM≈IM, TH≈IH, NA≈AL (공식 대응 아님).
export const HUB_GRADES = ['IG', 'TL', 'TM', 'TH', 'NA'];
export const GEMINI_TO_HUB = {
  NL: 'IG', NM: 'IG', NH: 'IG',
  IL: 'TL',
  IM1: 'TM', IM2: 'TM', IM3: 'TM',
  IH: 'TH',
  AL: 'NA',
};
export const OPIC_LEVELS = ['NL', 'NM', 'NH', 'IL', 'IM1', 'IM2', 'IM3', 'IH', 'AL'];

// 매니페스트 열 이름 (organize_opic_data.py 가 만든 그대로)
export const COL = {
  grade: 'final_grade(등급)',
  self: 'self_grade(난이도)',
  speaker: 'speaker_id',
  qno: 'question_no',
  wav: 'wav_path',
  split: 'split',
};

// 전문가 4개 항목 ↔ 우리 채점 6개 항목 대응. 전문가 점수는 두 채점자 평균(1~5, 0.5 단위).
export const DIMENSIONS = {
  Task_Completion: (s) => s.task_completion,
  Delivery: (s) => (s.fluency + s.comprehensibility) / 2,
  Accuracy: (s) => (s.grammar + s.vocabulary) / 2,
  Appropriateness: (s) => s.discourse,
};

// ----- 표본 추출 -----
// 시드가 같으면 항상 같은 순서가 나오는 난수 (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function usableRows(rows, { split = 'val', skipQ1 = true } = {}) {
  return rows.filter(
    (r) =>
      r[COL.wav] &&
      HUB_GRADES.includes(r[COL.grade]) &&
      (split === 'all' || r[COL.split] === split) &&
      !(skipQ1 && Number(r[COL.qno]) === 1),
  );
}

// 문항 단위: 등급마다 perGrade 개. 한 화자에 몰리지 않게 화자를 돌아가며 한 문항씩 뽑는다.
export function sampleItems(rows, { perGrade, seed }) {
  const rand = rng(seed);
  const out = [];
  for (const g of HUB_GRADES) {
    const bySpeaker = new Map();
    for (const r of rows.filter((x) => x[COL.grade] === g)) {
      if (!bySpeaker.has(r[COL.speaker])) bySpeaker.set(r[COL.speaker], []);
      bySpeaker.get(r[COL.speaker]).push(r);
    }
    const queues = shuffle([...bySpeaker.keys()].sort(), rand).map((s) => shuffle(bySpeaker.get(s), rand));
    let taken = 0;
    while (taken < perGrade && queues.some((q) => q.length)) {
      for (const q of queues) {
        if (taken >= perGrade) break;
        if (q.length) { out.push(q.shift()); taken++; }
      }
    }
  }
  return out;
}

// 화자 단위: 등급마다 perGrade 명, 각자의 모든 문항(1번 포함, 실제 시험처럼 15문항)
export function sampleSpeakers(rows, { perGrade, seed }) {
  const rand = rng(seed);
  const out = [];
  for (const g of HUB_GRADES) {
    const speakers = [...new Set(rows.filter((r) => r[COL.grade] === g).map((r) => r[COL.speaker]))].sort();
    for (const s of shuffle(speakers, rand).slice(0, perGrade)) {
      out.push(...rows.filter((r) => r[COL.speaker] === s).sort((a, b) => Number(a[COL.qno]) - Number(b[COL.qno])));
    }
  }
  return out;
}

// ----- 지표 -----
// 2차 가중 카파 (Quadratic Weighted Kappa). a, b 는 0..k-1 정수 배열.
export function qwk(a, b, k) {
  const n = a.length;
  if (!n) return NaN;
  const O = Array.from({ length: k }, () => Array(k).fill(0));
  const ha = Array(k).fill(0);
  const hb = Array(k).fill(0);
  for (let i = 0; i < n; i++) { O[a[i]][b[i]]++; ha[a[i]]++; hb[b[i]]++; }
  let num = 0;
  let den = 0;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) {
      const w = ((i - j) ** 2) / ((k - 1) ** 2);
      num += w * O[i][j];
      den += w * (ha[i] * hb[j]) / n;
    }
  }
  return den === 0 ? 1 : 1 - num / den;
}

export function pearson(x, y) {
  const n = x.length;
  if (n < 2) return NaN;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}

function ranks(v) {
  const idx = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const r = Array(v.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}

export const spearman = (x, y) => pearson(ranks(x), ranks(y));
export const mae = (x, y) => x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / (x.length || NaN);

// 등급 비교 한 묶음: 정확 일치, ±1 일치, MAE(단계), QWK, 혼동 행렬
export function gradeAgreement(truth, pred) {
  const t = truth.map((g) => HUB_GRADES.indexOf(g));
  const p = pred.map((g) => HUB_GRADES.indexOf(g));
  const n = t.length;
  const confusion = HUB_GRADES.map(() => HUB_GRADES.map(() => 0));
  t.forEach((ti, i) => confusion[ti][p[i]]++);
  return {
    n,
    exact: t.filter((v, i) => v === p[i]).length / n,
    adjacent: t.filter((v, i) => Math.abs(v - p[i]) <= 1).length / n,
    mae: mae(t, p),
    bias: p.reduce((s, v, i) => s + v - t[i], 0) / n, // +면 Gemini가 후하게 줌
    qwk: qwk(t, p, HUB_GRADES.length),
    confusion,
  };
}
