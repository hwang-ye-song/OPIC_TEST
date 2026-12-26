import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS, SURVEY, SURVEY_MIN_MULTI, SELF_ASSESSMENT, SAMPLE_QUESTION, bankInfo, buildExam } from './src/questions.js';
import { apiKeys, coachExam, friendlyError, gradeAnswer, summarizeExam } from './src/grader.js';
import { LOCAL_DIMS, localAvailable, localScorerUrl, scoreLocal, summarizeLocal } from './src/localScorer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// 녹음 파일은 base64 JSON으로 받는다. Gemini 인라인 요청 한도(20MB)보다 작게 제한.
app.use(express.json({ limit: '18mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/config', async (_req, res) => {
  res.json({
    survey: SURVEY,
    surveyMinMulti: SURVEY_MIN_MULTI,
    selfAssessment: SELF_ASSESSMENT,
    sampleQuestion: SAMPLE_QUESTION,
    levels: LEVELS,
    mock: process.env.GEMINI_MOCK === '1',
    hasKey: apiKeys().length > 0,
    local: await localAvailable(),
    localDims: LOCAL_DIMS,
  });
});

app.post('/api/exam', (req, res) => {
  const { survey, selfLevel, adjust, seed } = req.body || {};
  res.json({
    questions: buildExam({
      survey: Array.isArray(survey) ? survey : [],
      selfLevel: Number(selfLevel) || 4,
      adjust: Number(adjust) || 0,
      seed: Number(seed) || Date.now(),
    }),
  });
});

app.post('/api/grade', async (req, res) => {
  const { question, audioBase64, mimeType, durationSec, targetLevel } = req.body || {};
  if (!question?.text || !audioBase64) {
    return res.status(400).json({ error: 'question과 audioBase64가 필요합니다.' });
  }
  try {
    const result = await gradeAnswer({ question, audioBase64, mimeType, durationSec, targetLevel });
    res.json({ result });
  } catch (e) {
    console.error('[grade]', e.message);
    res.status(e.status || 500).json({ error: friendlyError(e) });
  }
});

app.post('/api/summary', async (req, res) => {
  const { items, targetLevel, selfLevel, adjust } = req.body || {};
  if (!Array.isArray(items)) return res.status(400).json({ error: 'items가 필요합니다.' });
  try {
    res.json({ summary: await summarizeExam({ items, targetLevel, selfLevel, adjust }) });
  } catch (e) {
    console.error('[summary]', e.message);
    res.status(e.status || 500).json({ error: friendlyError(e) });
  }
});

// 말버릇과 외울 표현. 채점과 따로 부르고, 실패해도 등급에는 영향이 없다.
app.post('/api/coach', async (req, res) => {
  const { items, level, targetLevel } = req.body || {};
  if (!Array.isArray(items)) return res.status(400).json({ error: 'items가 필요합니다.' });
  try {
    res.json({ coach: await coachExam({ items, level, targetLevel }) });
  } catch (e) {
    console.error('[coach]', e.message);
    res.status(e.status || 500).json({ error: friendlyError(e) });
  }
});

// 로컬 학습 모델 채점 (train/serve.py). Gemini 채점과 별개로, 같은 답변을 한 번 더 채점한다.
app.post('/api/local/score', async (req, res) => {
  const { question, wavBase64 } = req.body || {};
  if (!question?.text || !wavBase64) return res.status(400).json({ error: 'question과 wavBase64가 필요합니다.' });
  try {
    res.json({ local: await scoreLocal({ question, wavBase64 }) });
  } catch (e) {
    console.error('[local/score]', e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post('/api/local/summary', async (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'items가 필요합니다.' });
  try {
    res.json({ summary: await summarizeLocal(items) });
  } catch (e) {
    console.error('[local/summary]', e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, async () => {
  const mode = process.env.GEMINI_MOCK === '1' ? '모의 채점 모드' : apiKeys().length ? `Gemini 채점 (키 ${apiKeys().length}개)` : 'API 키 없음';
  const local = localScorerUrl() ? ((await localAvailable()) ? `학습 모델 채점 켜짐 (${localScorerUrl()})` : '학습 모델 채점 서버 꺼짐') : '학습 모델 채점 끔';
  if (bankInfo.extra) console.log(`개인용 추가 문항 ${bankInfo.extra}개를 불러왔어요 (local/extra-bank.json)`);
  console.log(`OPIc 모의고사: http://localhost:${port}  (${mode}, ${local})`);
});
