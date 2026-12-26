// OPIc 모의고사 프론트엔드: 서베이 → 자가평가 → 사전 점검 → 1차 7문항 → 난이도 재조정 → 2차 8문항 → 채점/결과
import { clearProgress, getAnswers, loadMeta, putAnswer, saveMeta } from './progress.js';
import { deleteRecord, exportHistory, importHistory, loadHistory, renderChart, saveRecord } from './history.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const EXAM_SECONDS = 40 * 60;
const REPLAY_WINDOW = 5; // 질문이 끝난 뒤 다시 듣기가 가능한 시간(초)
const PREFS_KEY = 'opic-mock-prefs';

const state = {
  config: null,
  targetLevel: 'IH',
  practice: false,
  survey: new Set(),
  selfLevel: null,
  seed: 0,
  adjust: 0,
  adjusted: false, // 난이도 재조정을 마쳤는지
  examAt: null, // 진행 중인 시험의 시작 시각. 저장된 답변과 기록을 찾는 이름으로 쓴다
  savedIds: new Set(), // 녹음까지 저장된 문항
  saving: Promise.resolve(),
  record: null, // 결과 화면에 보이는 기록
  questions: [],
  answers: [], // { question, blob, url, mime, duration, result, error, promise }
  endsAt: 0,
  timerId: null,
  current: null, // 진행 중인 문항 컨트롤러
};

// ---------------- 공통 ----------------
function show(name) {
  $$('.screen').forEach((el) => (el.hidden = el.id !== `screen-${name}`));
  const order = ['survey', 'self', 'setup', 'exam', 'result'];
  const stepName = { adjust: 'exam', grading: 'result', start: null }[name] ?? name;
  const at = order.indexOf(stepName);
  $$('#steps li').forEach((li) => {
    const i = order.indexOf(li.dataset.step);
    li.classList.toggle('on', i === at);
    li.classList.toggle('done', at >= 0 && i < at);
  });
  window.scrollTo(0, 0);
}
const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

// ---------------- 음성 (질문 읽기) ----------------
let voice = null;
function pickVoice() {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  voice = vs.find((v) => /en-US/i.test(v.lang) && /female|samantha|jenny|aria|google us/i.test(v.name)) || vs.find((v) => /^en/i.test(v.lang)) || null;
}
window.speechSynthesis?.addEventListener?.('voiceschanged', pickVoice);
pickVoice();

/** 영어로 읽어 준다. 소리가 나지 않은 것 같으면(영어 음성이 없거나 곧바로 끝남) false. */
function speak(text) {
  return new Promise((resolve) => {
    const avatar = $('#avatar');
    const startedAt = performance.now();
    let started = false;
    const words = text.split(/\s+/).length;
    avatar.classList.add('speaking');
    const done = () => {
      clearTimeout(safety);
      avatar.classList.remove('speaking');
      resolve(started && performance.now() - startedAt > words * 80);
    };
    // speechSynthesis가 끝 이벤트를 안 주는 브라우저를 위한 안전장치
    const safety = setTimeout(done, words * 450 + 2500);
    if (!window.speechSynthesis) return void done();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 0.95;
    if (voice) u.voice = voice;
    u.onstart = () => (started = true);
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}

// ---------------- 녹음 ----------------
let stream = null;
async function getStream() {
  if (stream) return stream;
  stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  return stream;
}
function pickMime() {
  const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return cands.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
}
async function startRecorder() {
  const s = await getStream();
  const mime = pickMime();
  const rec = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const startedAt = performance.now();
  rec.start(1000);
  return {
    startedAt,
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = () => {
          const type = rec.mimeType || mime || 'audio/webm';
          resolve({ blob: new Blob(chunks, { type }), mime: type, duration: (performance.now() - startedAt) / 1000 });
        };
        if (rec.state !== 'inactive') rec.stop();
        else rec.onstop();
      }),
  };
}
// 학습 모델 채점 서버는 16kHz 모노 WAV를 받는다. 브라우저에서 바꿔 보내 서버에 ffmpeg가 없어도 되게 한다.
async function toWav16kBase64(blob) {
  const ctx = new AudioContext();
  let decoded;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    ctx.close();
  }
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const buf = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o, t) => [...t].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  buf.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVEfmt ');
  buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true);
  buf.setUint16(22, 1, true);
  buf.setUint32(24, rate, true);
  buf.setUint32(28, rate * 2, true);
  buf.setUint16(32, 2, true);
  buf.setUint16(34, 16, true);
  str(36, 'data');
  buf.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) buf.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return blobToBase64(new Blob([buf], { type: 'audio/wav' }));
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// ---------------- 시작 화면 ----------------
async function init() {
  state.config = await api('/api/config');
  const { levels, mock, hasKey } = state.config;
  $('#targetLevel').innerHTML = levels.map((l) => `<option ${l === 'IH' ? 'selected' : ''}>${l}</option>`).join('');
  $('#modeBadge').textContent = mock ? '모의 채점 모드 (가짜 결과)' : hasKey ? '' : 'API 키 없음: 채점 불가';
  loadPrefs();
  renderSurvey();
  renderSelf();
  showStart();
}

function showStart() {
  show('start');
  renderResume();
  renderHistory();
}

// 서베이와 자가평가는 지난번 선택을 그대로 채워 둔다.
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (Array.isArray(p.survey)) state.survey = new Set(p.survey);
    if (p.selfLevel) state.selfLevel = Number(p.selfLevel);
  } catch {
    /* 망가진 값이면 빈 상태로 시작 */
  }
}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ survey: [...state.survey], selfLevel: state.selfLevel }));
  } catch {
    /* 저장 못 해도 시험에는 지장 없음 */
  }
}

// ---------------- 지난 결과 ----------------
function renderHistory() {
  const list = loadHistory();
  $('#historyEmpty').hidden = !!list.length;
  $('#exportBtn').hidden = !list.length;
  renderChart($('#historyChart'), list, state.config.levels);
  $('#historyList').innerHTML = list
    .map((h, i) => {
      const tags = [h.practice && '연습', h.mock && '가짜 채점'].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('');
      const info = `<b>${esc(h.level)}</b><span>${new Date(h.at).toLocaleString('ko-KR')}</span>${tags}<span class="muted">목표 ${esc(h.target)} · 자가평가 ${esc(h.selfLevel)}단계${h.local ? ` · 학습 모델 ${esc(h.local)}` : ''}</span>`;
      return h.report ? `<li><button class="row-btn" data-open="${i}">${info}<span class="more">보고서 보기</span></button></li>` : `<li>${info}</li>`;
    })
    .join('');
  $$('#historyList [data-open]').forEach((b) => (b.onclick = () => openRecord(list[Number(b.dataset.open)])));
}
addEventListener('resize', () => {
  if (state.config && !$('#screen-start').hidden) renderChart($('#historyChart'), loadHistory(), state.config.levels);
});

$('#exportBtn').onclick = exportHistory;
$('#importFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let msg;
  try {
    const n = importHistory(await file.text(), state.config.levels);
    msg = n ? `기록 ${n}개를 불러왔습니다.` : '새로 불러올 기록이 없습니다.';
  } catch (err) {
    msg = `불러오지 못했습니다: ${err instanceof SyntaxError ? '백업 파일이 아니거나 파일이 손상되었습니다.' : err.message}`;
  }
  renderHistory();
  $('#historyMsg').textContent = msg;
};

/** 저장된 기록을 결과 화면에 다시 보여 준다. 녹음은 기록에 남기지 않는다. */
function openRecord(rec) {
  state.record = rec;
  state.targetLevel = rec.target;
  state.answers = rec.report.items.map((i) => ({ ...i }));
  state.localSummary = rec.report.localSummary ?? null;
  renderResult(rec.report.summary);
}

function buildRecord(summary) {
  const lg = state.localSummary?.grade;
  return {
    at: state.examAt,
    level: summary.overall_level,
    target: state.targetLevel,
    selfLevel: state.selfLevel,
    adjust: state.adjust,
    practice: state.practice || undefined,
    mock: state.config.mock || undefined,
    local: lg ? `${lg.label}(${state.localSummary.opic})` : undefined,
    report: { summary, coach: null, localSummary: state.localSummary, items: reportItems(state.answers) },
  };
}
const reportItems = (answers) =>
  answers.map(({ question, duration, result, error, local, localError, localFinal }) => ({
    question, duration, result, error, localError, localFinal,
    local: local && { scores: local.scores, transcript: local.transcript },
  }));

function storeRecord(rec) {
  // 등급이 안 나온 시험은 기록하지 않는다
  if (!state.config.levels.includes(rec.level)) return;
  if (!saveRecord(rec)) $('#resultNote').textContent = '저장 공간이 부족해 이 기록을 저장하지 못했습니다. 처음 화면에서 백업을 받은 뒤 오래된 기록을 지워 주세요.';
}

// ---------------- 이어하기 ----------------
function saveProgress(phase) {
  if (!state.examAt) return;
  if (phase) state.phase = phase;
  saveMeta({
    at: state.examAt,
    phase: state.phase,
    targetLevel: state.targetLevel,
    practice: state.practice,
    survey: [...state.survey],
    selfLevel: state.selfLevel,
    seed: state.seed,
    adjust: state.adjust,
    adjusted: state.adjusted,
    questions: state.questions,
    remaining: Math.max(0, (state.endsAt - Date.now()) / 1000),
    savedIds: [...state.savedIds],
  });
}

// 답변 저장은 순서대로 하나씩. 시험이 끝나 지운 뒤에 늦게 온 저장은 버린다.
function persist(entry) {
  const at = state.examAt;
  state.saving = state.saving
    .then(async () => {
      if (!at || state.examAt !== at) return;
      const { promise, url, ...data } = entry;
      await putAnswer(at, data);
      state.savedIds.add(entry.question.id);
      saveProgress();
    })
    .catch((e) => console.warn('답변을 저장하지 못했습니다 (이어하기 불가):', e));
  return state.saving;
}

async function dropProgress() {
  state.examAt = null;
  await state.saving;
  await clearProgress().catch(() => {});
}

function renderResume() {
  const m = loadMeta();
  $('#resumeCard').hidden = !m;
  if (!m) return;
  $('#resumeText').textContent =
    m.phase === 'grading'
      ? `${new Date(m.at).toLocaleString('ko-KR')}에 본 시험의 채점이 끝나지 않았습니다. 저장된 답변으로 채점을 이어서 합니다.`
      : `${new Date(m.at).toLocaleString('ko-KR')}에 시작한 시험 · ${m.savedIds.length} / ${m.questions.length} 문항 완료 · 남은 시간 ${fmt(m.remaining)}`;
}

$('#discardBtn').onclick = async () => {
  await dropProgress();
  renderResume();
};

$('#resumeBtn').onclick = async () => {
  const m = loadMeta();
  if (!m) return renderResume();
  const btn = $('#resumeBtn');
  btn.disabled = true;
  $('#resumeError').textContent = '';
  try {
    const saved = await getAnswers(m.at);
    if (m.phase !== 'grading') await getStream();
    Object.assign(state, {
      targetLevel: m.targetLevel, practice: m.practice, survey: new Set(m.survey), selfLevel: m.selfLevel,
      seed: m.seed, adjust: m.adjust, adjusted: m.adjusted, questions: m.questions,
      examAt: m.at, phase: m.phase, savedIds: new Set(saved.map((a) => a.question.id)),
      localSummary: null, record: null, saving: Promise.resolve(),
    });
    state.answers = saved.map((a) => ({ ...a, url: URL.createObjectURL(a.blob) }));
    state.answers.forEach(startGrading);
    if (m.phase === 'grading') await finishExam();
    else {
      startExamTimer(m.remaining);
      await runSession(m.adjusted ? 2 : 1);
    }
  } catch (e) {
    $('#resumeError').textContent = `이어서 하지 못했습니다: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
};

$('#pauseBtn').onclick = async () => {
  $('#pauseBtn').disabled = true;
  await state.saving;
  saveProgress();
  location.reload(); // 녹음·타이머·채점 요청을 한 번에 멈추는 가장 확실한 방법
};

$('#startBtn').onclick = () => {
  state.targetLevel = $('#targetLevel').value;
  state.practice = $('#practiceMode').checked;
  show('survey');
};

// ---------------- Background Survey ----------------
function renderSurvey() {
  const parts = state.config.survey;
  $('#surveyParts').innerHTML = parts
    .map(
      (p) => `<div class="survey-part"><h3>${esc(p.title)}</h3>${p.options
        .map(
          (o) => `<label class="opt"><input type="${p.type === 'single' ? 'radio' : 'checkbox'}" name="${p.id}" value="${o.key}" data-multi="${p.type === 'multi'}"${state.survey.has(o.key) ? ' checked' : ''}>
            ${esc(o.label)}</label>`,
        )
        .join('')}</div>`,
    )
    .join('');
  $('#surveyParts').onchange = updateSurvey;
  updateSurvey();
}
function updateSurvey() {
  const inputs = $$('#surveyParts input');
  state.survey = new Set(inputs.filter((i) => i.checked).map((i) => i.value));
  const multi = inputs.filter((i) => i.checked && i.dataset.multi === 'true').length;
  const singlesDone = state.config.survey.filter((p) => p.type === 'single').every((p) => inputs.some((i) => i.name === p.id && i.checked));
  const min = state.config.surveyMinMulti;
  $('#surveyCount').innerHTML = `Part 4 선택 <b>${multi}</b> / ${min}개 이상${singlesDone ? '' : ' · Part 1~3에 답해 주세요'}`;
  $('#surveyNext').disabled = !(singlesDone && multi >= min);
}
$('#surveyNext').onclick = () => {
  savePrefs();
  show('self');
};

// ---------------- Self Assessment ----------------
function renderSelf() {
  $('#selfList').innerHTML = state.config.selfAssessment
    .map((s) => `<div class="self-item${s.level === state.selfLevel ? ' on' : ''}" data-level="${s.level}"><b>${s.level}단계</b><span>${esc(s.text)}</span></div>`)
    .join('');
  $('#selfNext').disabled = !state.selfLevel;
  $('#selfList').onclick = (e) => {
    const item = e.target.closest('.self-item');
    if (!item) return;
    state.selfLevel = Number(item.dataset.level);
    $$('.self-item').forEach((el) => el.classList.toggle('on', el === item));
    $('#selfNext').disabled = false;
  };
}
$('#selfNext').onclick = () => {
  savePrefs();
  show('setup');
};

// ---------------- Pre-Test Setup ----------------
$('#micTestBtn').onclick = async () => {
  const btn = $('#micTestBtn');
  try {
    btn.disabled = true;
    $('#micStatus').textContent = '녹음 중… 말해 보세요';
    const rec = await startRecorder();
    await sleep(3000);
    const { blob } = await rec.stop();
    const a = $('#micTestAudio');
    a.src = URL.createObjectURL(blob);
    a.hidden = false;
    $('#micStatus').textContent = '재생해서 목소리가 들리는지 확인하세요.';
  } catch (e) {
    $('#micStatus').textContent = `마이크를 사용할 수 없습니다: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
};

$('#sampleBtn').onclick = async () => {
  const q = { id: 0, text: state.config.sampleQuestion, type: '샘플', topic: '샘플 문항' };
  await runQuestion(q, { sample: true });
  show('setup');
};

$('#setupNext').onclick = async () => {
  $('#setupError').textContent = '';
  try {
    await getStream();
  } catch (e) {
    $('#setupError').textContent = `마이크 권한이 필요합니다: ${e.message}`;
    return;
  }
  await dropProgress(); // 이어하지 않은 지난 시험은 새 시험을 시작할 때 지운다
  state.seed = Math.floor(Math.random() * 2 ** 31);
  state.adjust = 0;
  state.adjusted = false;
  state.answers = [];
  state.savedIds = new Set();
  state.localSummary = null;
  state.record = null;
  const { questions } = await api('/api/exam', { survey: [...state.survey], selfLevel: state.selfLevel, adjust: 0, seed: state.seed });
  state.questions = questions;
  state.examAt = Date.now();
  startExamTimer();
  saveProgress('exam');
  await runSession(1);
};

// ---------------- 시험 진행 ----------------
function startExamTimer(seconds = EXAM_SECONDS) {
  state.endsAt = Date.now() + seconds * 1000;
  let ticks = 0;
  clearInterval(state.timerId);
  const tick = () => {
    const left = Math.max(0, (state.endsAt - Date.now()) / 1000);
    $('#totalTimer').textContent = fmt(left);
    $('.timer-box').classList.toggle('low', left < 300);
    if (++ticks % 10 === 0) saveProgress(); // 5초마다 남은 시간 저장
    if (left <= 0) {
      clearInterval(state.timerId);
      state.timeUp = true;
      state.current?.forceSubmit?.();
    }
  };
  state.timeUp = false;
  tick();
  state.timerId = setInterval(tick, 500);
}

async function runSession(session) {
  const list = state.questions.filter((q) => q.session === session && !state.answers.some((a) => a.question.id === q.id));
  for (const q of list) {
    if (state.timeUp) break;
    const ans = await runQuestion(q, {});
    if (ans) submitAnswer(q, ans);
  }
  if (state.timeUp) return finishExam();
  if (session === 1) show('adjust');
  else finishExam();
}

$$('#screen-adjust [data-adjust]').forEach(
  (btn) =>
    (btn.onclick = async () => {
      state.adjust = Number(btn.dataset.adjust);
      // 같은 seed로 다시 만들면 1차는 그대로이고 2차만 난이도에 맞게 바뀐다.
      const { questions } = await api('/api/exam', { survey: [...state.survey], selfLevel: state.selfLevel, adjust: state.adjust, seed: state.seed });
      state.questions = [...state.questions.filter((q) => q.session === 1), ...questions.filter((q) => q.session === 2)];
      state.adjusted = true;
      saveProgress();
      await runSession(2);
    }),
);

/**
 * 한 문항을 진행한다. Play → (재생 종료 후 5초 안에 1회 Replay) → 자동 녹음 → Next.
 * 연습 모드: 질문 텍스트 표시, 다시 듣기 무제한, 녹음 멈춤/다시 녹음/미리 듣기 가능.
 */
function runQuestion(q, { sample = false }) {
  show('exam');
  const practice = state.practice;
  const total = state.questions.length || 15;
  $('#sessionLabel').textContent = sample ? 'Sample' : `${q.session}차`;
  $('#qCounter').textContent = sample ? '샘플 문항' : `Question ${q.id} of ${total}`;
  $('#progressBar').style.width = sample ? '0%' : `${((q.id - 1) / total) * 100}%`;
  $('.timer-box').hidden = sample;
  $('#pauseBox').hidden = sample;
  $('#qText').textContent = q.text;
  $('#qText').hidden = !practice;
  $('#practiceTools').hidden = true;
  $('#preview').hidden = true;
  $('#examError').textContent = '';

  const playBtn = $('#playBtn');
  const replayBtn = $('#replayBtn');
  const recStartBtn = $('#recStartBtn');
  const nextBtn = $('#nextBtn');
  const setStatus = (t) => ($('#status').textContent = t);
  const setRec = (on, label) => {
    $('#recDot').classList.toggle('on', on);
    $('#recLabel').textContent = label;
  };

  playBtn.disabled = false;
  replayBtn.disabled = true;
  recStartBtn.hidden = false;
  recStartBtn.disabled = true;
  recStartBtn.textContent = '지금 답변 시작';
  nextBtn.disabled = true;
  setStatus('Play 버튼을 눌러 질문을 들으세요.');
  setRec(false, '대기 중');
  $('#recTimer').textContent = '0:00';

  return new Promise((resolve) => {
    let replayUsed = false;
    let recorder = null;
    let recorded = null; // 연습 모드에서 멈춘 녹음
    let recTick = null;
    let windowTimer = null;
    let phase = 'idle'; // idle → playing → window → recording → stopped → done

    const clearWindow = () => {
      clearInterval(windowTimer);
      windowTimer = null;
    };

    const play = async () => {
      phase = 'playing';
      clearWindow();
      playBtn.disabled = true;
      replayBtn.disabled = true;
      setStatus('질문을 재생하는 중…');
      const heard = await speak(q.text);
      if (phase !== 'playing') return;
      if (!heard) {
        // 질문을 못 들은 채 녹음이 시작되지 않도록 글로 보여 준다
        $('#qText').hidden = false;
        $('#examError').textContent = '이 브라우저에서 영어 음성을 재생하지 못해 질문을 글로 보여 드립니다. Chrome이나 Edge로 열면 음성으로 들을 수 있습니다.';
      }
      openWindow();
    };

    const openWindow = () => {
      phase = 'window';
      recStartBtn.disabled = false;
      const canReplay = practice || !replayUsed;
      replayBtn.disabled = !canReplay;
      if (!canReplay) return startRec();
      let left = REPLAY_WINDOW;
      const tick = () => {
        setStatus(`${left}초 안에 Replay를 누르면 한 번 더 들을 수 있습니다. 이후 녹음이 자동으로 시작됩니다.`);
        if (left-- <= 0) {
          clearWindow();
          startRec();
        }
      };
      tick();
      windowTimer = setInterval(tick, 1000);
    };

    const startRec = async () => {
      if (phase === 'recording' || phase === 'done') return;
      clearWindow();
      phase = 'recording';
      replayBtn.disabled = true;
      recStartBtn.disabled = practice ? false : true;
      recStartBtn.textContent = practice ? '■ 녹음 멈추기' : '지금 답변 시작';
      if (!practice) recStartBtn.hidden = true;
      setStatus('답변하세요. 끝나면 Next를 누르세요.');
      setRec(true, '녹음 중');
      try {
        recorder = await startRecorder();
      } catch (e) {
        $('#examError').textContent = `녹음을 시작하지 못했습니다: ${e.message}`;
        return;
      }
      recTick = setInterval(() => ($('#recTimer').textContent = fmt((performance.now() - recorder.startedAt) / 1000)), 250);
      setTimeout(() => phase === 'recording' && (nextBtn.disabled = false), 1000);
    };

    const stopRec = async () => {
      clearInterval(recTick);
      setRec(false, '녹음 완료');
      const r = await recorder.stop();
      recorder = null;
      return r;
    };

    const finish = (ans) => {
      phase = 'done';
      clearWindow();
      clearInterval(recTick);
      nextBtn.onclick = replayBtn.onclick = playBtn.onclick = recStartBtn.onclick = null;
      state.current = null;
      resolve(ans);
    };

    playBtn.onclick = play;
    replayBtn.onclick = () => {
      replayUsed = true;
      play();
    };
    recStartBtn.onclick = async () => {
      if (phase === 'window' || phase === 'playing') {
        speechSynthesis?.cancel();
        $('#avatar').classList.remove('speaking');
        return startRec();
      }
      if (practice && phase === 'recording') {
        phase = 'stopped';
        recorded = await stopRec();
        $('#preview').src = URL.createObjectURL(recorded.blob);
        $('#preview').hidden = false;
        $('#practiceTools').hidden = false;
        recStartBtn.disabled = true;
        nextBtn.disabled = false;
        setStatus('녹음을 들어 보고, 다시 녹음하거나 Next를 누르세요.');
      }
    };
    $('#retryBtn').onclick = () => {
      if (phase !== 'stopped') return;
      recorded = null;
      $('#practiceTools').hidden = true;
      nextBtn.disabled = true;
      phase = 'window';
      startRec();
    };
    nextBtn.onclick = async () => {
      nextBtn.disabled = true;
      if (phase === 'recording') recorded = await stopRec();
      finish(recorded);
    };
    // 시험 시간이 끝나면 지금까지 녹음한 것을 제출하고 종료
    state.current = {
      forceSubmit: async () => {
        speechSynthesis?.cancel();
        if (phase === 'recording') recorded = await stopRec();
        finish(recorded && recorded.duration > 1 ? recorded : null);
      },
    };
  });
}

// ---------------- 채점 ----------------
function submitAnswer(question, rec) {
  const entry = {
    question, blob: rec.blob, url: URL.createObjectURL(rec.blob), mime: rec.mime, duration: rec.duration,
    result: null, error: null, local: null, localError: null,
  };
  state.answers.push(entry);
  persist(entry);
  startGrading(entry);
}

/** 아직 결과가 없는 채점만 요청하고, 끝나는 대로 저장한다. */
function startGrading(entry) {
  const jobs = [];
  if (!entry.result) jobs.push(gradeEntry(entry).then(() => persist(entry)));
  if (!entry.local) jobs.push(localEntry(entry).then(() => persist(entry)));
  entry.promise = Promise.all(jobs);
}

// 브라우저는 한 서버에 동시에 6개까지만 요청한다. Gemini가 느릴 때 학습 모델 채점까지 막히지 않게 4개로 줄인다.
const MAX_GRADING = 4;
let grading = 0;
const gradingQueue = [];
async function takeGradingSlot() {
  if (grading >= MAX_GRADING) await new Promise((r) => gradingQueue.push(r)); // 끝난 요청이 자리를 넘겨준다
  else grading++;
}
function freeGradingSlot() {
  const next = gradingQueue.shift();
  if (next) next();
  else grading--;
}

async function gradeEntry(entry) {
  entry.error = null;
  await takeGradingSlot();
  try {
    const audioBase64 = await blobToBase64(entry.blob);
    const { result } = await api('/api/grade', {
      question: entry.question,
      audioBase64,
      mimeType: entry.mime,
      durationSec: entry.duration,
      targetLevel: state.targetLevel,
    });
    entry.result = result;
  } catch (e) {
    entry.error = e.message;
  } finally {
    freeGradingSlot();
  }
}

// 학습 모델 채점: Gemini와 따로 돌고, 실패해도 Gemini 결과에는 영향이 없다.
async function localEntry(entry) {
  if (!state.config.local) return;
  entry.localError = null;
  try {
    const { local } = await api('/api/local/score', { question: entry.question, wavBase64: await toWav16kBase64(entry.blob) });
    entry.local = local;
  } catch (e) {
    entry.localError = e.message;
  }
}

async function summarizeLocalExam(answers) {
  const scored = answers.filter((a) => a.local);
  if (!scored.length) return null;
  try {
    const { summary } = await api('/api/local/summary', { items: scored.map((a) => ({ id: a.question.id, raw: a.local.raw })) });
    // 시험 전체를 보고 다시 합친 점수를 문항에 붙인다
    summary.items.forEach((it, k) => (scored[k].localFinal = it.scores));
    return summary;
  } catch (e) {
    return { error: e.message };
  }
}

async function finishExam() {
  clearInterval(state.timerId);
  show('grading');
  await state.saving;
  saveProgress('grading');
  const all = state.answers;
  const update = () => {
    const done = all.filter((a) => (a.result || a.error) && (!state.config.local || a.local || a.localError)).length;
    $('#gradingStatus').textContent = `${done} / ${all.length} 문항 채점 완료`;
    $('#gradingBar').style.width = `${all.length ? (done / all.length) * 100 : 100}%`;
  };
  update();
  const iv = setInterval(update, 400);
  await Promise.all(all.map((a) => a.promise));
  clearInterval(iv);
  update();
  $('#gradingStatus').textContent = '종합 평가를 만드는 중…';

  let summary = null;
  const localSummary = summarizeLocalExam(all);
  const graded = all.filter((a) => a.result);
  if (graded.length) {
    try {
      ({ summary } = await api('/api/summary', {
        items: graded.map((a) => ({ question: a.question, result: a.result })),
        targetLevel: state.targetLevel,
        selfLevel: state.selfLevel,
        adjust: state.adjust,
      }));
    } catch (e) {
      summary = { overall_level: '-', summary: `종합 평가 실패: ${e.message}`, key_strengths: [], key_weaknesses: [], study_plan: [] };
    }
  } else {
    summary = {
      overall_level: '-',
      summary: all.length ? '채점된 문항이 없습니다. 아래 문항별 오류를 확인하세요.' : '녹음된 답변이 없습니다.',
      key_strengths: [],
      key_weaknesses: [],
      study_plan: [],
    };
  }

  state.localSummary = await localSummary;
  const rec = buildRecord(summary);
  state.record = rec;
  storeRecord(rec);
  // 채점에 실패한 문항이 있으면 녹음을 남겨 두고, 처음 화면에서 다시 채점할 수 있게 한다.
  const failed = all.some((a) => a.error) || (graded.length > 0 && rec.level === '-');
  if (!failed) await dropProgress();
  renderResult(summary);
  if (failed) $('#resultNote').textContent = '채점을 다 끝내지 못해 녹음을 저장해 두었습니다. 처음 화면의 이어하기로 다시 채점하면 최종 등급도 새로 계산합니다.';
  if (graded.length) loadCoach(rec);
}

// 말버릇과 외울 표현: 등급이 나온 뒤 따로 만든다. 받아쓰기만 있으면 지난 기록에서도 만들 수 있다.
async function loadCoach(rec) {
  const redraw = () => state.record === rec && renderCoach(rec);
  rec.coachState = 'loading';
  redraw();
  try {
    const { coach } = await api('/api/coach', {
      items: rec.report.items.filter((i) => i.result).map((i) => ({ question: i.question, result: { transcript: i.result.transcript } })),
      level: rec.level,
      targetLevel: rec.target,
    });
    rec.report.coach = coach;
    delete rec.coachState;
    storeRecord(rec);
  } catch (e) {
    rec.coachState = e.message;
  }
  redraw();
}

// ---------------- 결과 ----------------
const SCORE_LABELS = {
  task_completion: '과제 수행',
  fluency: '유창성',
  comprehensibility: '이해 가능성(발음)',
  grammar: '문법',
  vocabulary: '어휘',
  discourse: '문장 연결/구성',
};

function renderResult(summary) {
  const rec = state.record;
  $('#resultDate').textContent = rec ? `${new Date(rec.at).toLocaleString('ko-KR')} · 자가평가 ${rec.selfLevel}단계` : '';
  $('#resultNote').textContent = '';
  resetDelete();
  renderCoach(rec);
  const levels = state.config.levels;
  $('#overallLevel').textContent = summary.overall_level;
  const gap = levels.indexOf(summary.overall_level) - levels.indexOf(state.targetLevel);
  $('#targetCompare').textContent =
    summary.overall_level === '-' ? '' : gap >= 0 ? `목표 ${state.targetLevel} 달성` : `목표 ${state.targetLevel}까지 ${-gap}단계`;
  const conf = { low: '낮음', medium: '보통', high: '높음' }[summary.confidence];
  $('#summaryText').innerHTML = `<p>${esc(summary.summary)}</p>${
    summary.next_level_gap ? `<p class="small"><b>다음 등급으로 가려면:</b> ${esc(summary.next_level_gap)}</p>` : ''
  }${conf ? `<p class="muted small">판정 신뢰도: ${conf}</p>` : ''}`;
  const li = (arr) => (arr?.length ? arr.map((x) => `<li>${esc(x)}</li>`).join('') : '<li class="muted">-</li>');
  $('#strengths').innerHTML = li(summary.key_strengths);
  $('#weaknesses').innerHTML = li(summary.key_weaknesses);
  $('#plan').innerHTML = li(summary.study_plan);
  renderLocalSummary();

  state.summary = summary;
  $('#questionResults').innerHTML = state.answers.map((a, i) => questionCard(a, i)).join('');
  $$('#questionResults [data-regrade]').forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        b.textContent = '채점 중…';
        const { record, answers } = state;
        const a = answers[Number(b.dataset.regrade)];
        await Promise.all([a.error || !a.result ? gradeEntry(a) : null, a.localError ? localEntry(a) : null]);
        const localSummary = a.local && !a.localFinal ? await summarizeLocalExam(answers) : record.report.localSummary;
        persist(a);
        record.report.items = reportItems(answers);
        record.report.localSummary = localSummary;
        storeRecord(record);
        if (state.record !== record) return; // 그사이 다른 화면으로 갔으면 저장만 한다
        state.localSummary = localSummary;
        renderResult(state.summary);
      }),
  );
  show('result');
}

function renderCoach(rec) {
  const el = $('#coachCard');
  const coach = rec?.report.coach;
  const usable = rec?.report.items.some((i) => i.result?.transcript);
  el.hidden = !coach && !usable;
  if (el.hidden) return;
  if (!coach) {
    const loading = rec.coachState === 'loading';
    el.innerHTML = `<h3>말버릇과 외울 표현</h3>${
      loading
        ? '<p class="muted small">답변 전체를 읽고 표현을 고르는 중…</p>'
        : `${rec.coachState ? `<p class="error">${esc(rec.coachState)}</p>` : ''}<button id="coachBtn">표현 만들기</button>`
    }`;
    if (!loading) $('#coachBtn').onclick = () => loadCoach(rec);
    return;
  }
  const over = coach.overused?.length
    ? `<ul class="overused">${coach.overused
        .map((o) => `<li><b>${esc(o.phrase)}</b> <span class="muted">${esc(o.count)}번</span> → ${esc([].concat(o.alternatives ?? []).join(', '))}<span class="small">${esc(o.tip)}</span></li>`)
        .join('')}</ul>`
    : '<p class="muted small">3번 이상 되풀이한 말버릇은 찾지 못했습니다.</p>';
  el.innerHTML = `
    <h3>자주 쓴 말버릇과 대체 표현</h3>${over}
    <h3>외워 둘 표현 ${coach.key_expressions?.length ?? 0}개</h3>
    <ol class="key-expr">${(coach.key_expressions ?? [])
      .map((k, i) => `<li><button class="say" data-say="${i}" aria-label="듣기">▶</button><div><b>${esc(k.en)}</b><span>${esc(k.ko)}</span><span class="small">${esc(k.use)}</span></div></li>`)
      .join('')}</ol>`;
  el.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speak(coach.key_expressions[Number(b.dataset.say)].en)));
}

// 학습 모델(AI Hub 데이터로 학습) 결과. 점수 체계가 Gemini 채점과 달라 따로 보여 준다.
function renderLocalSummary() {
  const el = $('#localSummary');
  const ls = state.localSummary;
  el.hidden = !state.config.local && !ls;
  if (el.hidden) return;
  if (!ls) {
    el.innerHTML = '<h3>학습 모델 채점</h3><p class="muted small">채점된 문항이 없습니다.</p>';
    return;
  }
  if (ls.error) {
    el.innerHTML = `<h3>학습 모델 채점</h3><p class="error">${esc(ls.error)}</p>`;
    return;
  }
  const g = ls.grade;
  if (!g) return void (el.hidden = true);
  const dots = Array.from({ length: Math.min(10, Number(g.of) || 0) }, (_, k) => `<span class="dot${k <= g.index ? ' on' : ''}"></span>`).join('');
  el.innerHTML = `
    <h3>학습 모델 채점 <span class="muted small">AI Hub 전문가 채점 데이터로 학습한 모델</span></h3>
    <div class="local-grade"><b>${esc(g.label)}</b> <span class="muted">(${Number(g.index) + 1}/${Number(g.of)}단계, OPIc으로는 대략 ${esc(ls.opic ?? '-')})</span> ${dots}</div>
    <p class="small">문항 평균 점수 <b>${esc(ls.mean)}</b>/5 (자기소개 제외 ${esc(ls.counted)}문항). 문항별 점수는 아래 각 문항에 있습니다.</p>
    <p class="muted small">Gemini 등급과 따로 매긴 결과입니다. 데이터셋 등급 5단계(IG·TL·TM·TH·NA)를 OPIc 등급에 대략 맞춘 것이라 공식 대응이 아닙니다.</p>`;
}

function localBlock(a) {
  if (a.localError) return `<p class="error small">학습 모델 채점 실패: ${esc(a.localError)}</p>`;
  if (!a.local) return '';
  const s = a.localFinal || a.local.scores;
  const bars = Object.entries(state.config.localDims)
    .map(([k, label]) => {
      const v = Number(s[k] ?? 0);
      return `<div><div class="small">${label} <b>${v.toFixed(1)}</b>/5</div><div class="bar local"><div style="width:${v * 20}%"></div></div></div>`;
    })
    .join('');
  return `<b class="small">학습 모델 점수${a.localFinal ? ' (시험 전체를 참고해 보정)' : ''}</b><div class="scores">${bars}</div>
    <details class="small"><summary>학습 모델이 들은 내용 (Whisper 받아쓰기)</summary><div class="transcript">${esc(a.local.transcript)}</div></details>`;
}

function questionCard(a, i) {
  const q = a.question;
  const r = a.result;
  const head = `<summary><b>Q${q.id}</b><span>${esc(q.type)} · ${esc(q.topic)}</span><span class="lv">${r ? esc(r.estimated_level) : a.error ? '오류' : '…'}</span></summary>`;
  let body = `<p class="muted small">${esc(q.text)}</p>${a.url ? `<audio controls src="${a.url}"></audio> ` : ''}<span class="muted small">${fmt(a.duration)}${q.id === 1 ? ' · 최종 등급 계산 제외' : ''}</span>`;
  if (a.error || a.localError) {
    body += `${a.error ? `<p class="error">${esc(a.error)}</p>` : ''}${a.blob ? `<button data-regrade="${i}">다시 채점</button>` : ''}`;
  }
  if (a.error) {
    body += localBlock(a);
  } else if (r) {
    const scores = Object.entries(SCORE_LABELS)
      .map(([k, label]) => {
        const v = Number(r.scores?.[k] || 0);
        return `<div><div class="small">${label} <b>${v}</b>/5</div><div class="bar"><div style="width:${v * 20}%"></div></div></div>`;
      })
      .join('');
    const ex = (r.better_expressions || [])
      .map((e) => `<li class="expr"><del>${esc(e.original)}</del> → <ins>${esc(e.suggestion)}</ins></li>`)
      .join('');
    body += `
      <div class="scores">${scores}</div>
      <p>${esc(r.feedback)}</p>
      ${r.level_reasoning ? `<p class="small"><b>등급 근거:</b> ${esc(r.level_reasoning)}</p>` : ''}
      ${r.pronunciation_notes ? `<p class="small"><b>발음/억양:</b> ${esc(r.pronunciation_notes)}</p>` : ''}
      <div class="grid2"><div><b class="small">잘한 점</b><ul>${(r.strengths || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
      <div><b class="small">고칠 점</b><ul>${(r.improvements || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div></div>
      ${ex ? `<b class="small">더 자연스러운 표현</b><ul>${ex}</ul>` : ''}
      <b class="small">받아쓰기</b><div class="transcript">${esc(r.transcript)}</div>
      ${localBlock(a)}`;
  }
  return `<details class="qres"${i === 0 ? ' open' : ''}>${head}<div class="body">${body}</div></details>`;
}

$('#homeBtn').onclick = showStart;

function resetDelete() {
  $('#deleteBtn').hidden = !loadHistory().some((h) => h.at === state.record?.at);
  $('#deleteConfirm').hidden = true;
}
$('#deleteBtn').onclick = () => {
  $('#deleteBtn').hidden = true;
  $('#deleteConfirm').hidden = false;
};
$('#deleteNo').onclick = resetDelete;
$('#deleteYes').onclick = () => {
  deleteRecord(state.record.at);
  state.record = null;
  showStart();
};

init().catch((e) => {
  document.body.innerHTML = `<p style="padding:24px">서버에 연결하지 못했습니다: ${esc(e.message)}</p>`;
});
