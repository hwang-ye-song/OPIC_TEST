#!/usr/bin/env node
// Gemini 채점 기준선 측정: AI Hub 전문가 점수와 Gemini 채점이 얼마나 맞는지 잰다.
//
//   node --env-file=.env eval/baseline.mjs sample --data "D:\Desktop\OPIC\정리"
//   node --env-file=.env eval/baseline.mjs run    --data "D:\Desktop\OPIC\정리"
//   node --env-file=.env eval/baseline.mjs report
//
// 무료 등급에 맞춰 천천히(기본 분당 5회) 보내고, 하루 한도에 걸리면 저장하고 멈춘다.
// 다음 날 같은 run 명령을 다시 실행하면 끝난 문항은 건너뛰고 이어서 채점한다.
// 자세한 사용법은 eval/README.md
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { apiKeys, callGemini, gradeAnswer, buildSummaryLines, localOverallLevel, SUMMARY_SCHEMA, QUESTION_SCHEMA } from '../src/grader.js';
import { SUMMARY_SYSTEM, summaryUserPrompt, QUESTION_SYSTEM, questionUserPrompt } from '../src/prompts.js';
import {
  parseCsv, toCsv, rng, shuffle, usableRows, sampleItems, sampleSpeakers, gradeAgreement, pearson, spearman, mae,
  COL, HUB_GRADES, GEMINI_TO_HUB, OPIC_LEVELS, DIMENSIONS,
} from './lib.mjs';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    data: { type: 'string', default: process.env.OPIC_DATA_DIR || '' },
    out: { type: 'string', default: 'eval/out' },
    mode: { type: 'string', default: 'item' }, // item | speaker
    'per-grade': { type: 'string' },
    split: { type: 'string', default: 'val' }, // val | train | all
    seed: { type: 'string', default: '42' },
    rpm: { type: 'string', default: process.env.EVAL_RPM || '5' },
    rpd: { type: 'string', default: process.env.EVAL_RPD || '0' },
    limit: { type: 'string', default: '0' },
    'retry-errors': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    'from-csv': { type: 'string' }, // 다른 모델로 따로 채점한 결과 CSV (export 양식)
    name: { type: 'string', default: 'external' },
    'export-dir': { type: 'string' }, // 채점 모델에 보여 줄 파일만 둘 폴더
  },
});
const cmd = positionals[0];
const OUT = path.resolve(opt.out);
const F = {
  sample: path.join(OUT, 'sample.csv'),
  meta: path.join(OUT, 'sample.json'),
  results: path.join(OUT, 'results.jsonl'),
  state: path.join(OUT, 'state.json'),
  report: path.join(OUT, 'report.md'),
};
const model = process.env.GEMINI_MOCK === '1' ? 'mock' : process.env.GEMINI_MODEL || 'gemini-3.8-flash';

const die = (msg) => { console.error(`\n[중단] ${msg}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);
const pct = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '-');
const num = (v, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : '-');

// ---------------------------------------------------------------- sample
function cmdSample() {
  if (!opt.data) die('--data 로 정리 폴더(manifest.csv 가 있는 곳)를 지정하세요.');
  if (fs.existsSync(F.sample) && !opt.force) {
    die(`${F.sample} 가 이미 있어요. 같은 표본으로 이어서 측정하려면 그대로 run 하고, 새로 뽑으려면 --force 를 붙이세요.`);
  }
  const manifest = path.join(opt.data, 'manifest.csv');
  if (!fs.existsSync(manifest)) die(`${manifest} 를 찾지 못했어요.`);
  const all = parseCsv(fs.readFileSync(manifest, 'utf8'));
  const seed = Number(opt.seed);
  const mode = opt.mode;
  let rows;
  if (mode === 'item') {
    const perGrade = Number(opt['per-grade'] ?? 50);
    rows = sampleItems(usableRows(all, { split: opt.split, skipQ1: true }), { perGrade, seed });
  } else if (mode === 'speaker') {
    const perGrade = Number(opt['per-grade'] ?? 4);
    rows = sampleSpeakers(usableRows(all, { split: opt.split, skipQ1: false }), { perGrade, seed });
  } else die('--mode 는 item 또는 speaker 예요.');

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(F.sample, '\ufeff' + toCsv(rows, Object.keys(all[0])));
  fs.writeFileSync(F.meta, JSON.stringify({ mode, split: opt.split, seed, created: new Date().toISOString() }, null, 2));

  const count = Object.fromEntries(HUB_GRADES.map((g) => [g, rows.filter((r) => r[COL.grade] === g).length]));
  const speakers = new Set(rows.map((r) => r[COL.speaker])).size;
  const calls = rows.length + (mode === 'speaker' ? speakers : 0);
  console.log(`표본 ${rows.length}문항 (화자 ${speakers}명, split=${opt.split}, mode=${mode})`);
  console.log('등급별:', count);
  console.log(`필요한 API 호출: ${calls}회 → 분당 ${opt.rpm}회 기준 약 ${Math.ceil(calls / Number(opt.rpm))}분 (하루 한도에 걸리면 나눠서 진행)`);
  console.log(`저장: ${F.sample}`);
}

// ---------------------------------------------------------------- run
// 무료 등급의 하루 한도는 태평양 시간 자정에 초기화된다.
const ptDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

function quotaInfo(err) {
  const details = err.details ?? [];
  const violations = details.flatMap((d) => d.violations ?? []);
  const ids = violations.map((v) => `${v.quotaId ?? ''} ${v.quotaMetric ?? ''}`).join(' ');
  const retry = details.find((d) => String(d['@type'] ?? '').includes('RetryInfo'))?.retryDelay;
  const retryMs = retry ? Math.ceil(parseFloat(retry) * 1000) : 0;
  return { daily: /PerDay/i.test(ids), ids: ids.trim(), retryMs };
}

// export 명령이 만든 양식에 다른 모델의 채점 결과를 채운 CSV를 results 와 같은 모양으로 읽는다
const SCORE_KEYS = ['task_completion', 'fluency', 'comprehensibility', 'grammar', 'vocabulary', 'discourse'];
function loadCsvResults(file, name) {
  const map = new Map();
  const keyFile = [path.join(OUT, 'answer_key_do_not_share.csv'), path.join(path.dirname(file), 'answer_key_do_not_share.csv')].find((f) => fs.existsSync(f)) ?? '';
  const idToWav = keyFile ? new Map(parseCsv(fs.readFileSync(keyFile, 'utf8')).map((r) => [r.id, r.wav_path])) : new Map();
  for (const r of parseCsv(fs.readFileSync(file, 'utf8'))) {
    const level = String(r.estimated_level ?? '').trim().toUpperCase();
    const id = String(r.id ?? '').trim().padStart(3, '0');
    r.wav_path = r.wav_path || idToWav.get(id);
    if (!r.wav_path || !level) continue;
    const scores = Object.fromEntries(SCORE_KEYS.map((k) => [k, parseFloat(r[k])]));
    map.set(r.wav_path, { key: r.wav_path, kind: 'item', ok: OPIC_LEVELS.includes(level), model: name, result: { estimated_level: level, scores } });
  }
  return map;
}

function loadResults() {
  if (opt['from-csv']) return loadCsvResults(opt['from-csv'], opt.name);
  const map = new Map();
  if (!fs.existsSync(F.results)) return map;
  for (const line of fs.readFileSync(F.results, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); map.set(r.key, r); } catch { /* 중간에 끊긴 줄은 무시 */ }
  }
  return map;
}

const toQuestion = (r) => ({
  id: Number(r[COL.qno]),
  type: r.question_type || '-',
  topic: (r.question_type || '').replace(/^연계질문:/, '') || '-',
  text: r.prompt,
});

function mimeOf(p) {
  const ext = path.extname(p).toLowerCase();
  return ({ '.wav': 'audio/wav', '.mp3': 'audio/mp3', '.m4a': 'audio/m4a', '.flac': 'audio/flac', '.ogg': 'audio/ogg' })[ext] ?? 'audio/wav';
}

async function cmdRun() {
  if (!fs.existsSync(F.sample)) die('먼저 sample 명령으로 표본을 만드세요.');
  const mock = process.env.GEMINI_MOCK === '1';
  if (!mock && !apiKeys().length) die('.env 에 GEMINI_API_KEY(또는 GEMINI_API_KEYS) 를 넣고 node --env-file=.env 로 실행하세요.');
  if (!mock) console.log(`API 키 ${apiKeys().length}개 (크레딧 소진·키 오류 때만 다음 키로 넘어가요)`);
  if (!opt.data) die('--data 로 정리 폴더를 지정하세요 (또는 .env 에 OPIC_DATA_DIR).');

  const meta = readJson(F.meta, { mode: 'item' });
  const sample = parseCsv(fs.readFileSync(F.sample, 'utf8'));
  const results = loadResults();
  const rpm = Math.max(0.1, Number(opt.rpm));
  const rpd = Number(opt.rpd);
  const limit = Number(opt.limit);
  const gap = Math.ceil(60000 / rpm);

  const state = readJson(F.state, {});
  if (state.date !== ptDate()) Object.assign(state, { date: ptDate(), used: 0 });
  const saveState = () => fs.writeFileSync(F.state, JSON.stringify(state, null, 2));

  // 할 일 목록: 문항 채점 → (화자 모드면) 화자별 종합 판정
  const done = (key) => results.get(key)?.ok || (results.has(key) && !opt['retry-errors']);
  // 등급을 번갈아 가며 채점해서, 하루 한도로 중간에 멈춰도 그때까지의 결과가 등급별로 고르게 쌓이게 한다
  const byGrade = HUB_GRADES.map((g) => sample.filter((r) => r[COL.grade] === g && !done(r[COL.wav])));
  const pending = [];
  for (let i = 0; byGrade.some((q) => i < q.length); i++) byGrade.forEach((q) => q[i] && pending.push(q[i]));
  const ordered = meta.mode === 'item' ? pending : sample.filter((r) => !done(r[COL.wav]));
  const jobs = ordered.map((r) => ({ kind: 'item', key: r[COL.wav], row: r }));
  if (meta.mode === 'speaker') {
    for (const s of new Set(sample.map((r) => r[COL.speaker]))) {
      if (!done(`summary:${s}`)) jobs.push({ kind: 'summary', key: `summary:${s}`, speaker: s });
    }
  }
  const total = sample.length + (meta.mode === 'speaker' ? new Set(sample.map((r) => r[COL.speaker])).size : 0);
  console.log(`모델 ${model}${mock ? ' (모의)' : ''} · 남은 호출 ${jobs.length}/${total} · 분당 ${rpm}회${rpd ? ` · 하루 ${rpd}회까지 (오늘 ${state.used}회 사용)` : ''}`);
  if (!jobs.length) return console.log('모두 끝났어요. report 명령으로 결과를 보세요.');

  const out = fs.createWriteStream(F.results, { flags: 'a' });
  let sent = 0;
  let last = 0;

  for (const [i, job] of jobs.entries()) {
    if (limit && sent >= limit) { console.log(`--limit ${limit} 에 도달해 멈춰요.`); break; }
    if (rpd && state.used >= rpd) { stopForToday(`설정한 하루 ${rpd}회를 다 썼어요.`); break; }

    let call;
    if (job.kind === 'item') {
      const wav = path.join(opt.data, ...job.row[COL.wav].split(/[\\/]/));
      if (!fs.existsSync(wav)) {
        out.write(JSON.stringify({ key: job.key, kind: 'item', ok: false, error: `파일 없음: ${wav}` }) + '\n');
        continue;
      }
      call = () => gradeAnswer({
        question: toQuestion(job.row),
        audioBase64: fs.readFileSync(wav).toString('base64'),
        mimeType: mimeOf(wav),
        durationSec: Number(job.row.duration_s) || 0,
        targetLevel: '',
      });
    } else {
      // 화자의 문항 결과가 모두 있어야 종합 판정을 할 수 있다
      const rows = sample.filter((r) => r[COL.speaker] === job.speaker);
      const items = rows.map((r) => ({ question: toQuestion(r), result: results.get(r[COL.wav])?.result ?? null }));
      if (items.some((it) => !it.result)) { console.log(`  ${job.speaker}: 문항 채점이 덜 끝나 종합 판정은 다음에 해요.`); continue; }
      const median = localOverallLevel(items);
      call = mock
        ? async () => ({ overall_level: median, confidence: 'low', summary: '모의' })
        : () => callGemini({
          system: SUMMARY_SYSTEM,
          parts: [{ text: summaryUserPrompt({ lines: buildSummaryLines(items), targetLevel: '', selfLevel: null, adjustLabel: '미정', medianLevel: median }) }],
          schema: SUMMARY_SCHEMA,
        });
    }

    // 재시도: 분당 한도(429)·서버 혼잡(5xx)은 기다렸다 다시, 하루 한도는 저장 후 종료
    let record;
    for (let attempt = 1; ; attempt++) {
      const wait = last + gap - Date.now();
      if (wait > 0 && !mock) await sleep(wait);
      last = Date.now();
      const t0 = Date.now();
      try {
        const result = await call();
        record = { key: job.key, kind: job.kind, ok: true, model, ms: Date.now() - t0, at: new Date().toISOString(), result };
        if (!mock) { state.used++; saveState(); }
        break;
      } catch (err) {
        if (!mock) { state.used++; saveState(); }
        const status = err.httpStatus ?? 0;
        if ([400, 401, 402, 403, 404].includes(status) && /key|credit|billing|permission|not found|model/i.test(err.message)) {
          // 키·결제·모델 설정 문제는 모든 문항에서 똑같이 실패하므로 기록하지 않고 바로 멈춘다
          console.log(`\n설정 문제로 멈춰요 (등록된 키 ${apiKeys().length}개 모두 실패): ${err.message}\n키나 결제 설정을 고친 뒤 같은 명령을 다시 실행하세요. (이 문항은 실패로 기록하지 않았어요)`);
          out.end();
          return summaryLine();
        }
        if (status === 429) {
          const q = quotaInfo(err);
          if (q.daily) { stopForToday(`Google 무료 등급 하루 한도에 걸렸어요. (${q.ids || '일일 한도'})`); out.end(); return summaryLine(); }
          const ms = Math.max(q.retryMs, Number(process.env.EVAL_MIN_WAIT_MS ?? 60000));
          console.log(`  분당 한도에 걸려 ${Math.round(ms / 1000)}초 기다려요. ${q.ids}`);
          await sleep(ms);
          if (attempt < 6) continue;
        } else if ((status >= 500 || status === 0 || status === 200) && attempt < 4) {
          const ms = 60000 * attempt; // 503 재시도도 무료 요청 수에 들어가서 길게 기다렸다 보낸다
          console.log(`  일시 오류(${status || '네트워크'}), ${ms / 1000}초 뒤 다시: ${err.message}`);
          await sleep(ms);
          continue;
        }
        record = { key: job.key, kind: job.kind, ok: false, model, at: new Date().toISOString(), error: err.message };
        break;
      }
    }
    out.write(JSON.stringify(record) + '\n');
    results.set(job.key, record);
    sent++;
    const tag = record.ok
      ? job.kind === 'item'
        ? `${job.row[COL.grade]} → ${record.result.estimated_level}`
        : `종합 ${record.result.overall_level}`
      : `실패: ${record.error}`;
    console.log(`[${i + 1}/${jobs.length}] ${job.key.split(/[\\/]/).pop()} ${tag}`);
  }
  out.end();
  summaryLine();

  function summaryLine() {
    const ok = [...results.values()].filter((r) => r.ok).length;
    console.log(`\n완료 ${ok}/${total}. 중간 결과도 report 명령으로 볼 수 있어요.`);
  }
}

function stopForToday(reason) {
  // 태평양 시간 자정 = 한국 시간 17:00 (서머타임 기간엔 16:00)
  const now = new Date();
  const pt = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const toMidnight = new Date(pt); toMidnight.setHours(24, 0, 0, 0);
  const reset = new Date(now.getTime() + (toMidnight - pt));
  const kst = reset.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  console.log(`\n${reason}\n진행 상황은 저장했어요. 한도는 ${kst}(한국 시간)에 초기화되니 그 뒤에 같은 run 명령을 다시 실행하세요.`);
}

// ---------------------------------------------------------------- report
function cmdReport() {
  if (!fs.existsSync(F.sample)) die('표본이 없어요. sample → run 을 먼저 하세요.');
  const meta = readJson(F.meta, { mode: 'item' });
  const sample = parseCsv(fs.readFileSync(F.sample, 'utf8'));
  const results = loadResults();
  const graded = sample
    .map((r) => ({ row: r, res: results.get(r[COL.wav]) }))
    .filter((x) => x.res?.ok && GEMINI_TO_HUB[x.res.result?.estimated_level]);
  const failed = sample.filter((r) => results.get(r[COL.wav]) && !results.get(r[COL.wav]).ok).length;
  if (!graded.length) die('아직 채점된 문항이 없어요.');

  const L = [];
  const models = [...new Set(graded.map((x) => x.res.model))].join(', ');
  L.push(`# 채점 기준선: ${[...new Set(graded.map((x) => x.res.model))].join(', ')}`, '');
  L.push(`- 모델: ${models} · 표본: ${meta.mode} 모드, split=${meta.split}, seed=${meta.seed}`);
  L.push(`- 채점 완료 ${graded.length}/${sample.length}문항 (실패 ${failed})`);
  L.push('- 정답: 문항 등급은 그 화자의 AI Hub 최종 등급(전문가 2인), 항목 점수는 전문가 2인 평균', '');

  // 1) 문항 단위 등급
  const truth = graded.map((x) => x.row[COL.grade]);
  const pred = graded.map((x) => GEMINI_TO_HUB[x.res.result.estimated_level]);
  const ga = gradeAgreement(truth, pred);
  const rho = spearman(graded.map((x) => OPIC_LEVELS.indexOf(x.res.result.estimated_level)), truth.map((g) => HUB_GRADES.indexOf(g)));
  L.push('## 1. 문항 단위 등급 일치', '');
  L.push('모델 등급(NL~AL)을 AI Hub 5단계로 바꿔 비교: NL·NM·NH→IG, IL→TL, IM1~3→TM, IH→TH, AL→NA', '');
  L.push('| 지표 | 값 | 읽는 법 |', '|---|---|---|');
  L.push(`| QWK | **${num(ga.qwk)}** | 0.6 이상이면 쓸 만, 0.8 이상이면 사람 채점자 수준 |`);
  L.push(`| 정확 일치 | ${pct(ga.exact)} | 5단계가 똑같이 맞은 비율 |`);
  L.push(`| ±1단계 일치 | ${pct(ga.adjacent)} | 한 단계 차이까지 허용 |`);
  L.push(`| MAE | ${num(ga.mae, 2)}단계 | 평균 몇 단계 틀리는지 |`);
  L.push(`| 치우침 | ${ga.bias >= 0 ? '+' : ''}${num(ga.bias, 2)}단계 | +면 Gemini가 후함, -면 짬 |`);
  L.push(`| Spearman (9단계 그대로) | ${num(rho)} | 대응표 없이 순서만 비교 |`, '');
  L.push('혼동 행렬 (행: 전문가, 열: 모델)', '');
  L.push(`| | ${HUB_GRADES.join(' | ')} |`, `|---|${HUB_GRADES.map(() => '---').join('|')}|`);
  ga.confusion.forEach((row, i) => L.push(`| **${HUB_GRADES[i]}** | ${row.join(' | ')} |`));
  L.push('');

  // 2) 항목 점수
  L.push('## 2. 항목 점수 (1~5점) 비교', '');
  L.push('대응: Task_Completion←과제 수행, Delivery←(유창성+이해 가능성)/2, Accuracy←(문법+어휘)/2, Appropriateness←구성·연결', '');
  L.push('사람 기준선은 "전문가 한 명 vs 두 명 평균"의 차이(= 두 채점자 차이 / 2)예요. Gemini MAE가 이것에 가까울수록 사람 수준이에요.', '');
  L.push('| 항목 | Pearson | MAE | 평균 차이(Gemini−전문가) | 사람 기준선 MAE |', '|---|---|---|---|---|');
  for (const [dim, f] of Object.entries(DIMENSIONS)) {
    const pairs = graded
      .map((x) => [f(x.res.result.scores ?? {}), parseFloat(x.row[`${dim}_final`]), parseFloat(x.row[`${dim}_diff`])])
      .filter(([g, e]) => Number.isFinite(g) && Number.isFinite(e));
    const g = pairs.map((p) => p[0]);
    const e = pairs.map((p) => p[1]);
    const human = pairs.filter((p) => Number.isFinite(p[2])).reduce((s, p) => s + p[2] / 2, 0) / pairs.length;
    const diff = g.reduce((s, v, i) => s + v - e[i], 0) / g.length;
    L.push(`| ${dim} | ${num(pearson(g, e))} | ${num(mae(g, e), 2)} | ${diff >= 0 ? '+' : ''}${num(diff, 2)} | ${num(human, 2)} |`);
  }
  L.push('');

  // 3) 등급별·문항 유형별
  L.push('## 3. 등급별 / 문항 유형별 정확 일치', '');
  L.push('| 전문가 등급 | 문항 수 | 정확 일치 | Gemini 등급 분포 |', '|---|---|---|---|');
  for (const g of HUB_GRADES) {
    const xs = graded.filter((x) => x.row[COL.grade] === g);
    if (!xs.length) continue;
    const dist = {};
    xs.forEach((x) => { const l = x.res.result.estimated_level; dist[l] = (dist[l] ?? 0) + 1; });
    const distStr = OPIC_LEVELS.filter((l) => dist[l]).map((l) => `${l} ${dist[l]}`).join(', ');
    L.push(`| ${g} | ${xs.length} | ${pct(xs.filter((x) => GEMINI_TO_HUB[x.res.result.estimated_level] === g).length / xs.length)} | ${distStr} |`);
  }
  L.push('');
  const typeOf = (r) => (r.question_type?.startsWith('연계질문') ? '연계질문' : r.question_type || '-');
  L.push('| 문항 유형 | 문항 수 | 정확 일치 | QWK |', '|---|---|---|---|');
  for (const t of [...new Set(graded.map((x) => typeOf(x.row)))].sort()) {
    const xs = graded.filter((x) => typeOf(x.row) === t);
    const a = gradeAgreement(xs.map((x) => x.row[COL.grade]), xs.map((x) => GEMINI_TO_HUB[x.res.result.estimated_level]));
    L.push(`| ${t} | ${xs.length} | ${pct(a.exact)} | ${xs.length >= 10 ? num(a.qwk) : '-'} |`);
  }
  L.push('');

  // 4) 화자 단위 (speaker 모드)
  const speakers = [...new Set(sample.map((r) => r[COL.speaker]))];
  const finals = speakers
    .map((s) => ({ s, grade: sample.find((r) => r[COL.speaker] === s)[COL.grade], res: results.get(`summary:${s}`) }))
    .filter((x) => x.res?.ok && GEMINI_TO_HUB[x.res.result?.overall_level]);
  if (meta.mode === 'speaker' && finals.length) {
    const a = gradeAgreement(finals.map((x) => x.grade), finals.map((x) => GEMINI_TO_HUB[x.res.result.overall_level]));
    const medians = finals.map((x) => {
      const items = sample.filter((r) => r[COL.speaker] === x.s).map((r) => ({ question: toQuestion(r), result: results.get(r[COL.wav])?.result }));
      return GEMINI_TO_HUB[localOverallLevel(items)];
    });
    const b = gradeAgreement(finals.map((x) => x.grade), medians);
    L.push('## 4. 화자 단위 최종 등급 (실제 서비스와 같은 방식)', '');
    L.push('| 방식 | 화자 수 | QWK | 정확 일치 | ±1 일치 |', '|---|---|---|---|---|');
    L.push(`| Gemini 종합 판정 | ${a.n} | **${num(a.qwk)}** | ${pct(a.exact)} | ${pct(a.adjacent)} |`);
    L.push(`| 문항 등급 중앙값 | ${b.n} | ${num(b.qwk)} | ${pct(b.exact)} | ${pct(b.adjacent)} |`, '');
  }

  L.push('## 주의', '');
  L.push('- AI Hub 5단계와 OPIc 등급의 대응은 공식이 아니라 추정이에요. 대응표가 틀리면 정확 일치가 낮게 나올 수 있어서, 순서만 보는 Spearman도 같이 봐요.');
  L.push('- 문항 단위 비교의 정답은 화자 전체 등급이라, 한 문항만 잘하거나 못한 경우도 "틀림"으로 잡혀요. 실제 서비스 정확도는 4번(화자 단위)이 더 가까워요.');
  if (graded.length < 100) L.push(`- 표본이 ${graded.length}개라 지표가 흔들릴 수 있어요.`);

  const md = L.join('\n') + '\n';
  const reportPath = opt['from-csv'] ? path.join(OUT, `report-${opt.name}.md`) : F.report;
  fs.writeFileSync(reportPath, md);
  console.log(md);
  console.log(`저장: ${reportPath}`);
}

// ----------------------------------------------------------------
// ---------------------------------------------------------------- export
// 다른 모델(웹 채팅 등)로 같은 표본을 직접 채점해 보려고, 지시문·문항 목록·빈 결과 양식을 파일로 꺼낸다.
function cmdExport() {
  if (!fs.existsSync(F.sample)) die('먼저 sample 명령으로 표본을 만드세요.');
  const sample = parseCsv(fs.readFileSync(F.sample, 'utf8'));
  const dir = path.resolve(opt['export-dir'] || path.join(OUT, 'export'));
  const keyFile = path.join(OUT, 'answer_key_do_not_share.csv'); // 정답 대응표는 내보내는 폴더 밖에 둔다
  fs.mkdirSync(dir, { recursive: true });
  const dataDir = opt.data || '(정리 폴더)';

  const prompt = [
    '# 채점 지시문 (Gemini 기준선과 같은 내용)',
    '',
    '아래 "시스템 지시문"을 새 대화의 첫 메시지(또는 시스템/커스텀 지시)로 넣고,',
    '문항마다 음성 파일을 첨부한 뒤 "문항별 메시지"의 빈칸을 items.csv 값으로 채워 보내세요.',
    '응답 JSON에서 scores 6개와 estimated_level 을 results.csv 의 같은 id 줄에 적으면 됩니다.\n',
    '음성은 audio 폴더의 번호 파일(001.wav ...)을 올리세요. 원본 파일 이름에는 전문가 등급이 들어 있어요.',
    '',
    '## 시스템 지시문',
    '',
    '```',
    QUESTION_SYSTEM,
    '',
    '## 출력 형식',
    '아래 키를 가진 JSON 하나로만 답한다. 필드 순서도 이대로 (근거 → 점수 → 등급 → 피드백).',
    JSON.stringify(Object.keys(QUESTION_SCHEMA.properties)),
    `scores: ${JSON.stringify(SCORE_KEYS)} 각 1~5 정수`,
    `estimated_level: ${OPIC_LEVELS.join(' | ')} 중 하나`,
    '```',
    '',
    '## 문항별 메시지 (음성 첨부와 함께)',
    '',
    '```',
    questionUserPrompt({ question: { id: '{question_no}', type: '{question_type}', topic: '{question_type}', text: '{prompt}' }, durationSec: 0, targetLevel: '' })
      .replace('약 0초', '약 {duration_s}초'),
    '```',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'prompt.md'), prompt);

  // 파일 이름·경로에 전문가 등급이 들어 있어서, 번호만 붙인 음성 복사본을 만든다.
  // 순서도 등급을 번갈아 섞어서 앞에서부터 일부만 채점해도 등급이 고르게 된다.
  const byGrade = HUB_GRADES.map((g) => sample.filter((r) => r[COL.grade] === g));
  const ordered = [];
  // 다섯 개 묶음마다 등급이 하나씩 들어가되, 묶음 안 순서는 섞어서 규칙이 보이지 않게 한다
  const rand = rng(Number(opt.seed) + 1);
  for (let i = 0; byGrade.some((q) => i < q.length); i++) ordered.push(...shuffle(byGrade.map((q) => q[i]).filter(Boolean), rand));
  const audioDir = path.join(dir, 'audio');
  fs.mkdirSync(audioDir, { recursive: true });
  const pad = (n) => String(n).padStart(3, '0');
  let missing = 0;
  const items = ordered.map((r, i) => {
    const id = pad(i + 1);
    const src = opt.data ? path.join(opt.data, ...r[COL.wav].split(/[\\/]/)) : '';
    const dst = path.join(audioDir, `${id}${path.extname(r[COL.wav]) || '.wav'}`);
    if (src && fs.existsSync(src)) { if (!fs.existsSync(dst)) fs.copyFileSync(src, dst); } else missing++;
    return { id, audio_file: dst, question_no: Number(r[COL.qno]), question_type: r.question_type, prompt: r.prompt, duration_s: r.duration_s };
  });
  fs.writeFileSync(path.join(dir, 'items.csv'), '\ufeff' + toCsv(items, Object.keys(items[0])));
  // 번호 ↔ 원본 경로 대응표. 채점하는 모델에는 보여 주지 않는다.
  fs.writeFileSync(keyFile, '\ufeff' + toCsv(ordered.map((r, i) => ({ id: pad(i + 1), wav_path: r[COL.wav] })), ['id', 'wav_path']));
  if (!fs.existsSync(path.join(dir, 'results.csv')) || opt.force) {
    fs.writeFileSync(path.join(dir, 'results.csv'), '\ufeff' + toCsv(items.map((x) => ({ id: x.id })), ['id', ...SCORE_KEYS, 'estimated_level']));
  }
  if (missing) console.log(`음성 ${missing}개를 찾지 못했어요. --data 를 확인하세요.`);

  console.log(`저장: ${dir}\n  prompt.md   지시문\n  audio\\      번호만 붙인 음성 복사본 (001.wav ~)\n  items.csv   문항 ${items.length}개 (번호, 음성 경로, 질문) — 등급 정보 없음\n  results.csv 빈 결과 양식 (id, 점수 6개, estimated_level)\n  정답 대응표: ${keyFile} (이 폴더 밖에 따로 둠)`);
  console.log(`채운 뒤 비교: node --env-file=.env eval/baseline.mjs report --from-csv "${path.join(dir, 'results.csv')}" --name 모델이름`);
}

const commands = { sample: cmdSample, run: cmdRun, report: cmdReport, export: cmdExport };
if (!commands[cmd]) {
  console.log(`사용법: node --env-file=.env eval/baseline.mjs <sample|run|report> [옵션]
  sample  --data <정리 폴더> [--mode item|speaker] [--per-grade N] [--split val|train|all] [--seed 42] [--force]
  run     --data <정리 폴더> [--rpm 5] [--rpd 0] [--limit N] [--retry-errors]
  report  [--from-csv 다른모델결과.csv --name 이름]
  export  --data <정리 폴더>   다른 모델로 직접 채점할 지시문·문항 목록·빈 결과 양식
자세한 설명: eval/README.md`);
  process.exit(cmd ? 1 : 0);
}
await commands[cmd]();
