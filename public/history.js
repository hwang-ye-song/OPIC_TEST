// 지난 시험 기록: 저장, 백업/불러오기, 등급 추이 그래프.
const KEY = 'opic-mock-history';
const MAX_RECORDS = 200;
const MAX_REPORTS = 30; // 이보다 오래된 기록은 보고서를 빼고 등급만 남긴다
const CHART_POINTS = 20;

export function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const withoutReport = ({ report, ...rest }) => rest;

/** 최신순으로 저장한다. 공간이 부족하면 오래된 보고서부터 뺀다. 저장하지 못하면 false. */
function store(list) {
  let out = [...list]
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_RECORDS)
    .map((r, i) => (i < MAX_REPORTS ? r : withoutReport(r)));
  for (;;) {
    try {
      localStorage.setItem(KEY, JSON.stringify(out));
      return true;
    } catch {
      const i = out.findLastIndex((r) => r.report);
      if (i < 0) return false;
      out = out.with(i, withoutReport(out[i]));
    }
  }
}

export const saveRecord = (rec) => store([rec, ...loadHistory().filter((r) => r.at !== rec.at)]);
export const deleteRecord = (at) => store(loadHistory().filter((r) => r.at !== at));

export function exportHistory() {
  const data = JSON.stringify({ app: 'opic-mock', version: 1, exported: Date.now(), records: loadHistory() });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `opic-records-${new Date().toLocaleDateString('sv-SE')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

// 백업 파일은 밖에서 들어온 데이터라, 화면이 기대하는 모양인지 확인하고 받는다.
function cleanRecord(r, levels) {
  if (!r || !Number.isFinite(r.at) || !levels.includes(r.level)) return null;
  const items = r.report?.items;
  if (!r.report?.summary || !Array.isArray(items)) return withoutReport(r);
  return {
    ...r,
    report: {
      ...r.report,
      items: items.filter((i) => i?.question?.text).map((i) => ({ ...i, question: { ...i.question, id: Number(i.question.id) || 0 } })),
    },
  };
}

/** 이미 있는 기록은 그대로 두고 없는 것만 더한다. 더한 개수를 돌려준다. */
export function importHistory(text, levels) {
  const parsed = JSON.parse(text);
  if (parsed?.app !== 'opic-mock' || !Array.isArray(parsed.records)) throw new Error('이 앱의 백업 파일이 아닙니다.');
  const current = loadHistory();
  const have = new Set(current.map((r) => r.at));
  const fresh = parsed.records.map((r) => cleanRecord(r, levels)).filter((r) => r && !have.has(r.at));
  if (fresh.length && !store([...current, ...fresh])) throw new Error('저장 공간이 부족합니다.');
  return fresh.length;
}

// ---------------- 등급 추이 그래프 ----------------
const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
}
const day = (at) => new Date(at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });

/** box 안에 그래프를 그린다. 가짜 채점(mock) 기록은 빼고, 그릴 점이 2개 미만이면 그리지 않는다. */
export function renderChart(box, records, levels) {
  box.replaceChildren();
  const pts = records
    .filter((r) => !r.mock && levels.includes(r.level))
    .sort((a, b) => a.at - b.at)
    .slice(-CHART_POINTS);
  box.hidden = pts.length < 2;
  if (box.hidden) return;

  const target = levels.includes(pts.at(-1).target) ? pts.at(-1).target : null;
  const W = Math.max(280, box.clientWidth);
  const H = 220;
  const pad = { l: 44, r: 56, t: 16, b: 28 };
  const idx = pts.map((p) => levels.indexOf(p.level));
  const lo = Math.max(0, Math.min(...idx, target ? levels.indexOf(target) : Infinity) - 1);
  const hi = levels.length - 1;
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / (pts.length - 1);
  const y = (v) => pad.t + ((hi - v) * (H - pad.t - pad.b)) / Math.max(1, hi - lo);

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, width: W, height: H, tabindex: 0, role: 'img',
    'aria-label': `예상 등급 추이. 최근 ${pts.length}회, 처음 ${pts[0].level}, 마지막 ${pts.at(-1).level}. 값은 아래 목록에도 있습니다.`,
  });
  for (let v = lo; v <= hi; v++) {
    svg.append(
      el('line', { class: 'grid', x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }),
      el('text', { x: pad.l - 10, y: y(v) + 4, 'text-anchor': 'end' }, levels[v]),
    );
  }
  if (target) {
    const ty = y(levels.indexOf(target));
    svg.append(el('line', { class: 'target', x1: pad.l, x2: W - pad.r, y1: ty, y2: ty }));
    // 마지막 점의 등급 이름과 겹치면 생략한다 (같은 높이면 목표 달성이라 점 이름으로 충분하다)
    if (target !== pts.at(-1).level) svg.append(el('text', { x: W - pad.r + 10, y: ty + 4 }, '목표'));
  }
  svg.append(el('path', { class: 'line', d: idx.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('') }));
  idx.forEach((v, i) => svg.append(el('circle', { class: 'pt', cx: x(i), cy: y(v), r: 5 })));
  svg.append(el('text', { class: 'end', x: W - pad.r + 10, y: y(idx.at(-1)) + 4 }, pts.at(-1).level));
  const every = Math.ceil(pts.length / Math.max(2, Math.floor((W - pad.l - pad.r) / 70)));
  pts.forEach((p, i) => {
    if ((pts.length - 1 - i) % every === 0) svg.append(el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, day(p.at)));
  });

  // 가까운 회차에 붙는 세로선과 설명
  const cross = el('line', { class: 'cross', y1: pad.t, y2: H - pad.b, visibility: 'hidden' });
  svg.insertBefore(cross, svg.querySelector('.line'));
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  let at = pts.length - 1;
  const showAt = (i) => {
    at = Math.min(pts.length - 1, Math.max(0, i));
    const p = pts[at];
    cross.setAttribute('x1', x(at));
    cross.setAttribute('x2', x(at));
    cross.setAttribute('visibility', 'visible');
    const b = document.createElement('b');
    b.textContent = p.level;
    const s = document.createElement('span');
    s.textContent = `${new Date(p.at).toLocaleDateString('ko-KR')}${p.target ? ` · 목표 ${p.target}` : ''}`;
    tip.replaceChildren(b, s);
    tip.hidden = false;
    tip.style.left = `${Math.min(W - tip.offsetWidth, Math.max(0, x(at) - tip.offsetWidth / 2))}px`;
    const above = y(idx[at]) - tip.offsetHeight - 12;
    tip.style.top = `${above >= 0 ? above : y(idx[at]) + 12}px`;
  };
  const hide = () => {
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
  };
  svg.onpointermove = (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    showAt(Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (pts.length - 1)));
  };
  svg.onpointerleave = hide;
  svg.onfocus = () => showAt(at);
  svg.onblur = hide;
  svg.onkeydown = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    showAt(at + step);
  };
  box.append(svg, tip);
}
