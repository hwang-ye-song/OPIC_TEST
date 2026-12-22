// OPIc 모의고사 프론트엔드: 서베이 → 자가평가 → 사전 점검 → 1차 7문항 → 난이도 재조정 → 2차 8문항 → 채점/결과
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const EXAM_SECONDS = 40 * 60;
const REPLAY_WINDOW = 5; // 질문이 끝난 뒤 다시 듣기가 가능한 시간(초)
const HISTORY_KEY = 'opic-mock-history';

const state = {
  config: null,
  targetLevel: 'IH',
  practice: false,
  survey: new Set(),
  selfLevel: null,
  seed: 0,
  adjust: 0,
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

function speak(text) {
  return new Promise((resolve) => {
    const avatar = $('#avatar');
    avatar.classList.add('speaking');
    const done = () => {
      clearTimeout(safety);
      avatar.classList.remove('speaking');
      resolve();
    };
    // speechSynthesis가 끝 이벤트를 안 주는 브라우저를 위한 안전장치
    const safety = setTimeout(done, text.split(/\s+/).length * 450 + 2500);
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 0.95;
    if (voice) u.voice = voice;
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
  renderHistory();
  renderSurvey();
  renderSelf();
  show('start');
}

function renderHistory() {
  const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  $('#historyCard').hidden = !list.length;
  $('#historyList').innerHTML = list
    .slice(0, 10)
    .map((h) => `<li><b>${esc(h.level)}</b><span>${new Date(h.at).toLocaleString('ko-KR')}</span><span class="muted">목표 ${esc(h.target)} · 자가평가 ${esc(h.selfLevel)}단계${h.local ? ` · 학습 모델 ${esc(h.local)}` : ''}</span></li>`)
    .join('');
}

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
          (o) => `<label class="opt"><input type="${p.type === 'single' ? 'radio' : 'checkbox'}" name="${p.id}" value="${o.key}" data-multi="${p.type === 'multi'}">
            ${esc(o.label)} ${p.type === 'multi' && !o.bank ? '<span class="nobank" title="아직 이 주제의 문항이 없습니다"></span>' : ''}</label>`,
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
$('#surveyNext').onclick = () => show('self');

// ---------------- Self Assessment ----------------
function renderSelf() {
  $('#selfList').innerHTML = state.config.selfAssessment
    .map((s) => `<div class="self-item" data-level="${s.level}"><b>${s.level}단계</b><span>${esc(s.text)}</span></div>`)
    .join('');
  $('#selfList').onclick = (e) => {
    const item = e.target.closest('.self-item');
    if (!item) return;
    state.selfLevel = Number(item.dataset.level);
    $$('.self-item').forEach((el) => el.classList.toggle('on', el === item));
    $('#selfNext').disabled = false;
  };
}
$('#selfNext').onclick = () => show('setup');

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
  state.seed = Math.floor(Math.random() * 2 ** 31);
  state.adjust = 0;
  state.answers = [];
  const { questions } = await api('/api/exam', { survey: [...state.survey], selfLevel: state.selfLevel, adjust: 0, seed: state.seed });
  state.questions = questions;
  startExamTimer();
  await runSession(1);
};

// ---------------- 시험 진행 ----------------
function startExamTimer() {
  state.endsAt = Date.now() + EXAM_SECONDS * 1000;
  clearInterval(state.timerId);
  const tick = () => {
    const left = Math.max(0, (state.endsAt - Date.now()) / 1000);
    $('#totalTimer').textContent = fmt(left);
    $('.timer-box').classList.toggle('low', left < 300);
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
  const list = state.questions.filter((q) => q.session === session);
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
      await speak(q.text);
      if (phase !== 'playing') return;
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
  entry.promise = Promise.all([gradeEntry(entry), localEntry(entry)]);
  state.answers.push(entry);
}

async function gradeEntry(entry) {
  entry.error = null;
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

async function summarizeLocalExam() {
  const scored = state.answers.filter((a) => a.local);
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
  const localSummary = summarizeLocalExam();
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
  if (summary.overall_level && summary.overall_level !== '-') {
    const hist = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    const lg = state.localSummary?.grade;
    hist.unshift({ at: Date.now(), level: summary.overall_level, target: state.targetLevel, selfLevel: state.selfLevel, local: lg ? `${lg.label}(${state.localSummary.opic})` : undefined });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(hist.slice(0, 30)));
  }
  renderResult(summary);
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
        const a = state.answers[Number(b.dataset.regrade)];
        await Promise.all([a.error || !a.result ? gradeEntry(a) : null, a.localError ? localEntry(a) : null]);
        if (a.local && !a.localFinal) state.localSummary = await summarizeLocalExam();
        renderResult(state.summary);
      }),
  );
  show('result');
}

// 학습 모델(AI Hub 데이터로 학습) 결과. 점수 체계가 Gemini 채점과 달라 따로 보여 준다.
function renderLocalSummary() {
  const el = $('#localSummary');
  const ls = state.localSummary;
  el.hidden = !state.config.local;
  if (!state.config.local) return;
  if (!ls) {
    el.innerHTML = '<h3>학습 모델 채점</h3><p class="muted small">채점된 문항이 없습니다.</p>';
    return;
  }
  if (ls.error) {
    el.innerHTML = `<h3>학습 모델 채점</h3><p class="error">${esc(ls.error)}</p>`;
    return;
  }
  const g = ls.grade;
  const dots = Array.from({ length: g.of }, (_, k) => `<span class="dot${k <= g.index ? ' on' : ''}"></span>`).join('');
  el.innerHTML = `
    <h3>학습 모델 채점 <span class="muted small">AI Hub 전문가 채점 데이터로 학습한 모델</span></h3>
    <div class="local-grade"><b>${esc(g.label)}</b> <span class="muted">(${g.index + 1}/${g.of}단계, OPIc으로는 대략 ${esc(ls.opic ?? '-')})</span> ${dots}</div>
    <p class="small">문항 평균 점수 <b>${ls.mean}</b>/5 (자기소개 제외 ${ls.counted}문항). 문항별 점수는 아래 각 문항에 있습니다.</p>
    <p class="muted small">Gemini 등급과 따로 매긴 결과입니다. 데이터셋 등급 5단계(IG·TL·TM·TH·NA)를 OPIc 등급에 대략 맞춘 것이라 공식 대응이 아닙니다.</p>`;
}

function localBlock(a) {
  if (!state.config.local) return '';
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
  let body = `<p class="muted small">${esc(q.text)}</p><audio controls src="${a.url}"></audio> <span class="muted small">${fmt(a.duration)}${q.id === 1 ? ' · 최종 등급 계산 제외' : ''}</span>`;
  if (a.error || a.localError) {
    body += `${a.error ? `<p class="error">${esc(a.error)}</p>` : ''}<button data-regrade="${i}">다시 채점</button>`;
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

$('#homeBtn').onclick = () => {
  renderHistory();
  show('start');
};

init().catch((e) => {
  document.body.innerHTML = `<p style="padding:24px">서버에 연결하지 못했습니다: ${esc(e.message)}</p>`;
});
