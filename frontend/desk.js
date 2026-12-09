import { renderBulletin, plainText } from './bulletin.js';
import * as store from './lib/store.js';

const $ = (selector) => document.querySelector(selector);

const draft = $('#draft');
const note = $('#note');
const notice = $('#notice');
const publishedArticle = $('#published');
const currentMeta = $('#current-meta');
const previewArticle = $('#preview');
const sessionLine = $('#session-line');
const recoveryList = $('#recovery-list');
const pendingCount = $('#pending-count');
const pendingSummary = $('#pending-summary');
const saveBtn = $('#save');
const submitBtn = $('#submit');

// session.kind: 'new' | 'recovery' | 'published'
// 恢复稿会话始终携带原失败记录编号，保证关联不丢。
let session = { kind: 'new', recordId: null, failedId: null };
let busy = false;

// 失败当下的内存快照，供“取回恢复稿”按钮直接生成恢复稿。
let lastFailure = null;

const timeText = (ts) => {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return String(ts);
  }
};

function setBusy(value) {
  busy = value;
  saveBtn.disabled = value;
  submitBtn.disabled = value;
}

function showNotice(kind, nodes) {
  notice.className = `bb-notice visible ${kind}`;
  notice.replaceChildren();
  if (typeof nodes === 'string') {
    notice.textContent = nodes;
  } else if (Array.isArray(nodes)) {
    for (const node of nodes) notice.append(node);
  } else if (nodes) {
    notice.append(nodes);
  }
}

function clearNotice() {
  notice.className = 'bb-notice';
  notice.replaceChildren();
}

function makeLink(text, href, { target = '_blank', className = 'bb-link', testId = null } = {}) {
  const a = document.createElement('a');
  a.textContent = text;
  a.href = href;
  if (target) a.target = target;
  a.rel = 'noopener';
  if (className) a.className = className;
  if (testId) a.dataset.testid = testId;
  return a;
}

function renderPreview() {
  renderBulletin(previewArticle, draft.value);
}

async function renderCurrentPublished() {
  const latest = await store.getLatestPublished();
  if (!latest) {
    publishedArticle.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'bb-empty';
    empty.textContent = '还没有已发布简报。';
    publishedArticle.append(empty);
    currentMeta.textContent = '当前没有已发布记录。';
    return;
  }
  renderBulletin(publishedArticle, latest.body);
  const linkage = latest.recoveryOf ? ` · 关联原失败记录 ${latest.recoveryOf}` : '';
  currentMeta.textContent =
    `当前已发布：记录编号 ${latest.id}` +
    (latest.publishedAt ? ` · 发布于 ${timeText(latest.publishedAt)}` : '') +
    (latest.legacy ? '（来自本地发布键）' : '') +
    linkage;
  $('#open-published-page').href = './bulletin.html';
  $('#open-review-page').href = `./review.html?id=${encodeURIComponent(latest.id)}`;
}

function snippetOf(body, max = 140) {
  const text = plainText(body).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function statusBadge(record) {
  const badge = document.createElement('span');
  if (record.status === 'failed') {
    badge.className = 'bb-badge failed';
    badge.textContent = '被拒原记录';
  } else if (record.status === 'recovery') {
    badge.className = 'bb-badge recovery';
    badge.textContent = '恢复稿 · 待提交';
  } else {
    badge.className = 'bb-badge published';
    badge.textContent = '已批准/已发布';
  }
  return badge;
}

function buildRecCard(record) {
  const card = document.createElement('div');
  card.className = `bb-rec-card is-${record.status}`;
  card.dataset.id = record.id;
  card.dataset.status = record.status;

  const head = document.createElement('div');
  head.className = 'bb-rec-head';
  head.append(statusBadge(record));
  const idCode = document.createElement('code');
  idCode.className = 'bb-rec-id';
  idCode.textContent = record.id;
  head.append(idCode);
  const time = document.createElement('time');
  time.textContent = timeText(record.failedAt || record.updatedAt || record.createdAt);
  head.append(time);
  card.append(head);

  const snippet = document.createElement('div');
  snippet.className = 'bb-rec-snippet';
  snippet.textContent = snippetOf(record.body) || '（空正文）';
  card.append(snippet);

  const meta = document.createElement('div');
  meta.className = 'bb-rec-meta';
  const chars = document.createElement('span');
  chars.textContent = `正文 ${(record.body || '').length} 字符`;
  const notes = document.createElement('span');
  notes.textContent = `本机批注 ${(record.note || '').length} 字`;
  meta.append(chars, notes);
  if (record.status === 'recovery' && record.recoveryOf) {
    const link = document.createElement('span');
    link.append(document.createTextNode('关联原失败记录：'));
    const code = document.createElement('code');
    code.textContent = record.recoveryOf;
    link.append(code);
    meta.append(link);
  }
  if (record.status === 'failed' && record.errorName) {
    const err = document.createElement('span');
    err.textContent = `拒绝原因：${record.errorName}`;
    meta.append(err);
  }
  card.append(meta);

  const actions = document.createElement('div');
  actions.className = 'bb-rec-actions';

  if (record.status === 'recovery') {
    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'bb-btn small';
    loadBtn.dataset.action = 'load';
    loadBtn.dataset.id = record.id;
    loadBtn.dataset.testid = 'load-recovery';
    loadBtn.textContent = '恢复编辑';
    actions.append(loadBtn);

    const openLink = makeLink('在新窗口打开这份恢复稿', `./desk.html?recover=${encodeURIComponent(record.id)}`, {
      className: 'bb-btn secondary small',
    });
    openLink.dataset.testid = 'open-recovery-window';
    actions.append(openLink);
  } else if (record.status === 'failed') {
    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'bb-btn small warn';
    createBtn.dataset.action = 'create';
    createBtn.dataset.id = record.id;
    createBtn.dataset.testid = 'create-recovery-for-record';
    createBtn.textContent = '由这条失败记录生成恢复稿';
    actions.append(createBtn);
  }
  card.append(actions);
  return card;
}

async function renderRecoveryList() {
  const pending = await store.listPending();
  const failedCount = pending.filter((r) => r.status === 'failed').length;
  const recoveryCount = pending.filter((r) => r.status === 'recovery').length;
  pendingCount.textContent = `待处理 ${pending.length}`;
  pendingSummary.textContent = pending.length
    ? `同一站点现有 ${pending.length} 份待处理稿：${failedCount} 份被拒原记录、${recoveryCount} 份可重开恢复稿。恢复稿与原失败记录一一关联，取回不会自动发布。`
    : '暂无待处理稿。';
  recoveryList.replaceChildren();
  if (!pending.length) {
    const empty = document.createElement('p');
    empty.className = 'bb-empty';
    empty.textContent = '暂无被拒记录或恢复稿。保存遇到容量拒绝后，会在这里出现可取回的恢复稿。';
    recoveryList.append(empty);
    return;
  }
  for (const record of pending) recoveryList.append(buildRecCard(record));
}

async function refreshAll() {
  await Promise.all([renderCurrentPublished(), renderRecoveryList()]);
}

function updateSessionLine() {
  if (session.kind === 'recovery') {
    sessionLine.innerHTML = '';
    sessionLine.append(
      document.createTextNode('已载入长稿恢复稿 '),
      Object.assign(document.createElement('code'), { textContent: session.recordId }),
      document.createTextNode('，它仍与本次长稿的原失败记录 '),
      Object.assign(document.createElement('code'), { textContent: session.failedId || '（未关联）' }),
      document.createTextNode(' 关联。取回恢复稿不会把它变成已批准稿；确认无误后请点“明确提交发布”。'),
    );
  } else if (session.kind === 'published') {
    sessionLine.innerHTML = '';
    sessionLine.append(
      document.createTextNode('当前编辑内容对应已发布记录 '),
      Object.assign(document.createElement('code'), { textContent: session.recordId }),
      session.failedId
        ? document.createTextNode(`（由恢复稿提交，仍关联原失败记录 ${session.failedId}）。`)
        : document.createTextNode('，保存成功即发布。'),
    );
  } else {
    sessionLine.textContent = '当前为新稿。沿用办理方式：点击“保存简报”成功即发布为最新已发布简报。';
  }
}

async function loadRecovery(id) {
  const record = await store.getRecord(id);
  if (!record) {
    showNotice('error', `找不到恢复稿记录：${id}`);
    return;
  }
  let recovery = record;
  if (record.status === 'failed') {
    // 直接打开失败记录时，先补生成关联恢复稿再载入。
    recovery = await store.createRecovery(record.id);
  }
  draft.value = recovery.body || '';
  note.value = recovery.note || '';
  session = {
    kind: 'recovery',
    recordId: recovery.id,
    failedId: recovery.recoveryOf || recovery.failedId || (record.status === 'failed' ? record.id : null),
  };
  updateSessionLine();
  renderPreview();
  try {
    history.replaceState(null, '', `./desk.html?recover=${encodeURIComponent(recovery.id)}`);
  } catch {
    /* some environments forbid replaceState */
  }
  showNotice('info', [
    Object.assign(document.createElement('h3'), { textContent: '恢复稿已载入，可以继续编辑' }),
    Object.assign(document.createElement('p'), {
      textContent: `已恢复完整正文 ${(recovery.body || '').length} 字符与本机批注 ${(recovery.note || '').length} 字；末段按原记录保留一次。该稿仍是待提交稿，不会自动发布。`,
    }),
    Object.assign(document.createElement('p'), {
      textContent: `关联链：恢复稿 ${recovery.id} → 原失败记录 ${session.failedId || '—'}。`,
    }),
  ]);
  draft.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function handleSave() {
  if (busy) return;
  const body = draft.value;
  const noteText = note.value;
  clearNotice();
  setBusy(true);
  try {
    const options = { body, note: noteText };
    if (session.kind === 'recovery' && session.recordId) {
      // 从恢复稿继续编辑：提交时沿用恢复稿编号，保住与原失败记录的关联。
      options.id = session.recordId;
      options.recoveryOf = session.failedId;
    }
    const record = await store.publishRecord(options);
    session = {
      kind: 'published',
      recordId: record.id,
      failedId: record.recoveryOf || session.failedId || null,
    };
    updateSessionLine();
    await refreshAll();
    const nodes = [
      Object.assign(document.createElement('h3'), { textContent: '保存成功，已发布为最新简报' }),
      Object.assign(document.createElement('p'), {
        textContent: `办理方式沿用“保存成功即发布”。记录编号：${record.id}${record.recoveryOf ? `（关联原失败记录 ${record.recoveryOf}）` : ''}。`,
      }),
      Object.assign(document.createElement('div'), { className: 'bb-notice-actions' }),
    ];
    const actions = nodes[nodes.length - 1];
    actions.append(
      makeLink('在发布页面查看', './bulletin.html', { className: 'bb-btn small' }),
      makeLink(`按原记录审读这条记录`, `./review.html?id=${encodeURIComponent(record.id)}`, {
        className: 'bb-btn secondary small',
      }),
    );
    showNotice('ok', nodes);
  } catch (err) {
    await handleSaveFailure(body, noteText, err);
  } finally {
    setBusy(false);
  }
}

async function handleSaveFailure(body, noteText, err) {
  const quota = store.isQuotaError(err);
  // 落一条真实的原失败记录（IndexedDB 仍有独立配额），失败本身绝不产生发布记录。
  let failed = null;
  try {
    failed = await store.recordFailedSave({ body, note: noteText, error: err });
  } catch (persistErr) {
    console.error('失败记录持久化失败', persistErr);
  }
  lastFailure = { failedId: failed?.id || null, body, note: noteText, error: err };
  await renderRecoveryList();

  const reason = quota
    ? '浏览器给本站的存储空间已被占满，写入触发真实的容量拒绝（QuotaExceededError）。'
    : `保存被拒绝：${err?.message || String(err)}`;

  const nodes = [
    Object.assign(document.createElement('h3'), { textContent: '这次保存没有发布' }),
    Object.assign(document.createElement('p'), { textContent: reason }),
    Object.assign(document.createElement('p'), {
      textContent:
        '正文仍完整保留在本编辑窗口中（包括独立末段），但不会覆盖已发布简报；关掉窗口前，请先用下面的恢复操作取得可重开的恢复稿。',
    }),
  ];

  const actions = document.createElement('div');
  actions.className = 'bb-notice-actions';

  if (failed) {
    const recoveryBtn = document.createElement('button');
    recoveryBtn.type = 'button';
    recoveryBtn.className = 'bb-btn warn';
    recoveryBtn.id = 'create-recovery';
    recoveryBtn.dataset.testid = 'create-recovery';
    recoveryBtn.textContent = '取回恢复稿（生成可重开的长稿恢复稿）';
    recoveryBtn.addEventListener('click', () => createRecoveryFromFailure(failed.id, recoveryBtn));
    actions.append(recoveryBtn);
  }

  const listHint = Object.assign(document.createElement('span'), {
    className: 'bb-action-hint',
    textContent: '也可以稍后在下方“长稿恢复”列表中操作。',
  });
  actions.append(listHint);
  nodes.push(actions);
  showNotice('error', nodes);
}

async function createRecoveryFromFailure(failedId, button) {
  if (!failedId) {
    showNotice('error', '原失败记录尚未落盘，无法生成恢复稿；请重新保存一次。');
    return;
  }
  if (button) button.disabled = true;
  try {
    const recovery = await store.createRecovery(failedId);
    session = { kind: 'recovery', recordId: recovery.id, failedId: failedId };
    updateSessionLine();
    await renderRecoveryList();

    const nodes = [
      Object.assign(document.createElement('h3'), { textContent: '恢复稿已准备好，可以重开' }),
      Object.assign(document.createElement('p'), {
        textContent: `恢复稿编号 ${recovery.id} 已保存 B 的完整正文（${(recovery.body || '').length} 字符）与本机批注（${(recovery.note || '').length} 字），并关联原失败记录 ${failedId}。`,
      }),
      Object.assign(document.createElement('p'), {
        textContent: '现在可以关掉原编辑窗口。空间腾出后，在新窗口打开编辑台，从“长稿恢复”里点“恢复编辑”（或用下面的链接直接打开）。取回恢复稿不会发布它。',
      }),
      Object.assign(document.createElement('div'), { className: 'bb-notice-actions' }),
    ];
    const actions = nodes[nodes.length - 1];
    actions.append(
      makeLink('在新窗口继续编辑这份恢复稿', `./desk.html?recover=${encodeURIComponent(recovery.id)}`, {
        className: 'bb-btn',
        target: '_blank',
        testId: 'recovery-window-link',
      }),
    );
    const listLink = makeLink('查看长稿恢复列表', './desk.html#recovery-panel', {
      className: 'bb-btn secondary small',
      target: '_self',
    });
    actions.append(listLink);
    showNotice('ok', nodes);
  } catch (err) {
    console.error(err);
    showNotice('error', `生成恢复稿失败：${err?.message || String(err)}`);
    if (button) button.disabled = false;
  }
}

// ---- 事件绑定 -------------------------------------------------------------

saveBtn.addEventListener('click', () => handleSave());
submitBtn.addEventListener('click', () => handleSave());

draft.addEventListener('input', renderPreview);

recoveryList.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, id } = button.dataset;
  if (action === 'load') {
    await loadRecovery(id);
  } else if (action === 'create') {
    button.disabled = true;
    try {
      const recovery = await store.createRecovery(id);
      await renderRecoveryList();
      await loadRecovery(recovery.id);
    } catch (err) {
      button.disabled = false;
      showNotice('error', `生成恢复稿失败：${err?.message || String(err)}`);
    }
  }
});

store.subscribe((detail) => {
  // 其他窗口发布/恢复后，本页的当前发布与恢复队列实时刷新。
  if (!detail || detail.type === 'focus') return;
  renderCurrentPublished().catch(console.error);
  renderRecoveryList().catch(console.error);
});
window.addEventListener('focus', () => {
  renderCurrentPublished().catch(console.error);
  renderRecoveryList().catch(console.error);
});

// ---- 初始化 ---------------------------------------------------------------

(function init() {
  // 与种子版一致：编辑框先载入本地最新发布正文作为基线（没有则用示例）。
  draft.value = localStorage.getItem(store.keys.LS_LATEST_KEY) ?? '<p>北岭步道开放</p>';
  note.value = '';
  renderPreview();
  updateSessionLine();
  refreshAll().catch((err) => console.error('初始化失败', err));

  const params = new URLSearchParams(window.location.search);
  const recoverId = params.get('recover');
  if (recoverId) {
    loadRecovery(recoverId).catch((err) => showNotice('error', `打开恢复稿失败：${err?.message || String(err)}`));
  }

  // 供验收脚本/调试使用的只读句柄。
  window.FieldBulletin = { store, renderBulletin, plainText };
})();
