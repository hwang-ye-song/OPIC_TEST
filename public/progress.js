// 진행 중인 시험 저장. 시험 정보는 localStorage, 녹음과 채점 결과는 IndexedDB에 둔다.
// 저장이 안 되는 브라우저(시크릿 모드 등)에서도 시험은 그대로 볼 수 있어야 하므로, 호출하는 쪽에서 실패를 무시한다.
const META_KEY = 'opic-mock-progress';
const STORE = 'answers';

let dbPromise = null;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('opic-mock', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export function loadMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) || 'null');
    return m?.v === 1 && Array.isArray(m.questions) ? m : null;
  } catch {
    return null;
  }
}

export function saveMeta(meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify({ v: 1, ...meta }));
  } catch {
    /* 저장 공간 부족: 이어하기만 안 될 뿐 시험은 계속한다 */
  }
}

export const putAnswer = (examAt, answer) => run('readwrite', (s) => s.put(answer, `${examAt}:${answer.question.id}`));

/** 이 시험에서 저장된 답변을 문항 순서대로 돌려준다. */
export async function getAnswers(examAt) {
  const range = IDBKeyRange.bound(`${examAt}:`, `${examAt}:\uffff`);
  const list = await run('readonly', (s) => s.getAll(range));
  return list.sort((a, b) => a.question.id - b.question.id);
}

export async function clearProgress() {
  localStorage.removeItem(META_KEY);
  await run('readwrite', (s) => s.clear());
}
