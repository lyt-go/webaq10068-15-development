// 现场简报统一数据层。
//
// 办理方式沿用种子实现：编辑台“保存简报”成功即发布，发布落点是同源
// localStorage 的 `field-bulletin`（与旧版 desk.js 完全兼容）。当站点
// 存储被占满时，这一步会抛出真实的 QuotaExceededError —— 此时本次保存
// 不得发布，而是把“原失败记录”和与之关联的“可重开恢复稿”写入
// IndexedDB（独立配额，关窗后仍在），供新窗口的编辑台取回继续编辑。
//
// 已发布记录的档案、审读列表、恢复稿队列也保存在 IndexedDB；
// localStorage 只承担“最新已发布正文”的发布闸门与跨窗口 storage 事件。

export const LS_LATEST_KEY = 'field-bulletin';
export const LS_RECORDS_KEY = 'field-bulletin-records-v1';

const DB_NAME = 'field-bulletin-db';
const DB_VERSION = 1;
const STORE_RECORDS = 'records';
const STORE_META = 'meta';

const CHANGE_EVENT = 'field-bulletin:change';

let dbPromise = null;
let broadcast = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECORDS)) {
        const store = db.createObjectStore(STORE_RECORDS, { keyPath: 'id' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('seq', 'seq', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll() {
  const db = await openDb();
  const tx = db.transaction(STORE_RECORDS, 'readonly');
  return idbRequest(tx.objectStore(STORE_RECORDS).getAll());
}

async function idbGet(id) {
  const db = await openDb();
  const tx = db.transaction(STORE_RECORDS, 'readonly');
  return idbRequest(tx.objectStore(STORE_RECORDS).get(id));
}

async function idbPut(record) {
  const db = await openDb();
  const tx = db.transaction(STORE_RECORDS, 'readwrite');
  await idbRequest(tx.objectStore(STORE_RECORDS).put(record));
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
  return record;
}

async function metaGet(key, fallback = null) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_META, 'readonly');
    const row = await idbRequest(tx.objectStore(STORE_META).get(key));
    return row ? row.value : fallback;
  } catch {
    return fallback;
  }
}

async function metaSet(key, value) {
  const db = await openDb();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbRequest(tx.objectStore(STORE_META).put({ key, value }));
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('meta transaction aborted'));
  });
}

// ---- localStorage 记录兜底（IndexedDB 不可用时） -------------------------

function lsReadRecords() {
  try {
    const raw = localStorage.getItem(LS_RECORDS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function lsWriteRecords(list) {
  localStorage.setItem(LS_RECORDS_KEY, JSON.stringify(list));
}

// ---- 事件（同页 CustomEvent + 跨窗口 storage / BroadcastChannel） ---------

const listeners = new Set();

function ensureBroadcast() {
  if (broadcast || typeof BroadcastChannel === 'undefined') return broadcast;
  broadcast = new BroadcastChannel('field-bulletin-events');
  broadcast.onmessage = (event) => emitToListeners(event.data || { type: 'remote' });
  return broadcast;
}

function emitToListeners(detail) {
  for (const fn of [...listeners]) {
    try {
      fn(detail);
    } catch {
      /* 单个订阅者出错不影响其他页面逻辑 */
    }
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  ensureBroadcast();
  return () => listeners.delete(fn);
}

export function onChange(detail) {
  emitToListeners(detail);
  try {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail }));
  } catch {
    /* ignore */
  }
  try {
    ensureBroadcast()?.postMessage(detail || { type: 'change' });
  } catch {
    /* ignore */
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === LS_LATEST_KEY || event.key === LS_RECORDS_KEY) {
      emitToListeners({ type: 'storage', key: event.key });
    }
  });
  window.addEventListener('focus', () => emitToListeners({ type: 'focus' }));
}

// ---- 编号与排序 -----------------------------------------------------------

export function makeId(prefix) {
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${stamp}-${rand}`;
}

function byCreatedAsc(a, b) {
  return (a.createdAt || 0) - (b.createdAt || 0);
}

function publishedOrder(a, b) {
  return (b.seq ?? b.publishedAt ?? 0) - (a.seq ?? a.publishedAt ?? 0);
}

async function nextSeq() {
  const current = Number(await metaGet('publishedSeq', 0)) || 0;
  const next = current + 1;
  await metaSet('publishedSeq', next);
  return next;
}

// ---- 记录读写 -------------------------------------------------------------

export async function listRecords() {
  let records = [];
  try {
    records = await idbGetAll();
  } catch {
    records = [];
  }
  if (!records.length) {
    records = lsReadRecords();
  } else {
    // IndexedDB 为主；合并 localStorage 兜底里可能存在的记录。
    const ids = new Set(records.map((r) => r.id));
    for (const extra of lsReadRecords()) {
      if (!ids.has(extra.id)) records.push(extra);
    }
  }
  return records.sort(byCreatedAsc);
}

export async function getRecord(id) {
  if (!id) return null;
  try {
    const rec = await idbGet(id);
    if (rec) return rec;
  } catch {
    /* fall through */
  }
  return lsReadRecords().find((r) => r.id === id) || null;
}

export async function putRecord(record) {
  try {
    await idbPut(record);
    return record;
  } catch {
    const list = lsReadRecords().filter((r) => r.id !== record.id);
    list.push(record);
    lsWriteRecords(list);
    return record;
  }
}

export async function listPublished() {
  const records = await listRecords();
  return records.filter((r) => r.status === 'published').sort(publishedOrder);
}

export async function listPending() {
  const records = await listRecords();
  return records
    .filter((r) => r.status === 'failed' || r.status === 'recovery')
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
}

export async function getLatestPublished() {
  const published = await listPublished();
  if (published[0]) return published[0];
  // 兼容种子版本：旧 desk.js 直接把最新正文写在 field-bulletin。
  let legacy = null;
  try {
    legacy = localStorage.getItem(LS_LATEST_KEY);
  } catch {
    legacy = null;
  }
  if (legacy != null && legacy !== '') {
    return {
      id: 'legacy-field-bulletin',
      status: 'published',
      kind: 'bulletin',
      body: legacy,
      note: '',
      createdAt: null,
      publishedAt: null,
      legacy: true,
    };
  }
  return null;
}

// ---- 发布与失败/恢复流程 --------------------------------------------------

export function isQuotaError(err) {
  if (!err) return false;
  if (err && err.quota === true) return true;
  const name = err.name || '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  const msg = String(err.message || '');
  return /quota|exceeded the quota|存储空间|容量|配额/i.test(msg);
}

function toQuotaError(err) {
  if (isQuotaError(err) && err instanceof Error) return err;
  const wrapped = new Error(
    `浏览器给本站的存储空间已满，写入被拒绝：${err?.message || String(err)}`,
  );
  wrapped.name = 'QuotaExceededError';
  wrapped.quota = true;
  wrapped.cause = err;
  return wrapped;
}

/**
 * 保存并发布（保存成功即发布）。
 * 第一步对 localStorage `field-bulletin` 做真实同步写入 —— 存储占满时这里
 * 抛出 QuotaExceededError，调用方必须改走 recordFailedSave，且不得发布。
 */
export async function publishRecord(input) {
  const body = typeof input.body === 'string' ? input.body : '';
  const note = typeof input.note === 'string' ? input.note : '';

  // 真实容量提交闸门（与种子 desk.js 的 setItem 完全同款）。
  try {
    localStorage.setItem(LS_LATEST_KEY, body);
  } catch (err) {
    throw toQuotaError(err);
  }

  const now = Date.now();
  const existing = input.id ? await getRecord(input.id) : null;
  const seq = await nextSeq();

  let record;
  if (existing && (existing.status === 'recovery' || existing.status === 'failed')) {
    // 恢复稿被明确提交：沿用恢复稿编号，状态转为已批准/已发布，
    // 并始终保留与原失败记录的关联链。
    record = {
      ...existing,
      status: 'published',
      kind: 'bulletin',
      body,
      note: note !== '' ? note : existing.note || '',
      seq,
      publishedAt: now,
      failedAt: null,
      errorName: null,
      errorMessage: null,
      recoveryOf: existing.recoveryOf || existing.failedId || input.recoveryOf || null,
      updatedAt: now,
    };
  } else {
    record = {
      id: input.id || makeId('FB'),
      status: 'published',
      kind: 'bulletin',
      body,
      note,
      recoveryOf: input.recoveryOf || existing?.recoveryOf || null,
      seq,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      publishedAt: now,
      failedAt: null,
      errorName: null,
      errorMessage: null,
    };
  }

  await putRecord(record);
  await metaSet('currentPublishedId', record.id);
  onChange({ type: 'published', id: record.id });
  return record;
}

/** 记录一次真实的容量拒绝，落为“原失败记录”（不发布）。 */
export async function recordFailedSave(input) {
  const now = Date.now();
  const err = input.error;
  const failed = {
    id: makeId('FAIL'),
    status: 'failed',
    kind: 'bulletin',
    body: typeof input.body === 'string' ? input.body : '',
    note: typeof input.note === 'string' ? input.note : '',
    errorName: err?.name || 'QuotaExceededError',
    errorMessage: err?.message || 'Storage quota exceeded',
    quota: isQuotaError(err),
    createdAt: now,
    updatedAt: now,
    failedAt: now,
    recoveryOf: null,
    recoveryDraftId: null,
  };
  await putRecord(failed);
  onChange({ type: 'failed', id: failed.id });
  return failed;
}

/** 由原失败记录生成可重开的恢复稿（完整正文 + 本机批注 + 关联链）。 */
export async function createRecovery(failedId) {
  const failed = await getRecord(failedId);
  if (!failed) throw new Error(`找不到原失败记录：${failedId}`);
  const now = Date.now();
  const recovery = {
    id: makeId('REC'),
    status: 'recovery',
    kind: 'recovery-draft',
    body: failed.body || '',
    note: failed.note || '',
    recoveryOf: failed.id,
    failedId: failed.id,
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
  };
  await putRecord(recovery);
  await putRecord({ ...failed, recoveryDraftId: recovery.id, updatedAt: now });
  onChange({ type: 'recovery', id: recovery.id });
  return recovery;
}

export const keys = { LS_LATEST_KEY, LS_RECORDS_KEY, DB_NAME };

/** 测试/验收用的只读调试句柄。 */
export const api = {
  listRecords,
  listPublished,
  listPending,
  getRecord,
  getLatestPublished,
  publishRecord,
  recordFailedSave,
  createRecovery,
  isQuotaError,
  makeId,
  keys,
};
