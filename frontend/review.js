import { renderBulletin, plainText } from './bulletin.js';
import * as store from './lib/store.js';

const listView = document.querySelector('#list-view');
const detailView = document.querySelector('#detail-view');
const recordList = document.querySelector('#record-list');
const detailArticle = document.querySelector('#detail-article');
const detailMeta = document.querySelector('#detail-meta');
const detailStatus = document.querySelector('#detail-status');
const detailTitle = document.querySelector('#detail-title');

const timeText = (ts) => {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return String(ts);
  }
};

function recordCard(record) {
  const card = document.createElement('a');
  card.className = 'bb-record-card';
  card.href = `./review.html?id=${encodeURIComponent(record.id)}`;
  card.dataset.testid = 'review-record';
  card.dataset.id = record.id;

  const head = document.createElement('div');
  head.className = 'bb-rec-head';
  const badge = document.createElement('span');
  badge.className = 'bb-badge published';
  badge.textContent = '已批准';
  head.append(badge);
  const idCode = document.createElement('code');
  idCode.className = 'bb-rec-id';
  idCode.textContent = record.id;
  head.append(idCode);
  const time = document.createElement('time');
  time.textContent = timeText(record.publishedAt || record.createdAt);
  head.append(time);
  card.append(head);

  const title = document.createElement('div');
  title.className = 'bb-record-title';
  const firstLine = plainText(record.body).split(/\n|。/)[0]?.trim() || '简报记录';
  title.textContent = firstLine.slice(0, 60);
  card.append(title);

  const snippet = document.createElement('div');
  snippet.className = 'bb-record-snippet';
  const text = plainText(record.body).replace(/\s+/g, ' ').trim();
  snippet.textContent = text.length > 140 ? `${text.slice(0, 140)}…` : text;
  card.append(snippet);

  const cta = document.createElement('span');
  cta.className = 'bb-record-cta';
  cta.textContent = '按原记录审读 →';
  card.append(cta);
  return card;
}

async function renderList() {
  listView.hidden = false;
  detailView.hidden = true;
  const published = await store.listPublished();
  recordList.replaceChildren();
  if (!published.length) {
    const empty = document.createElement('p');
    empty.className = 'bb-empty';
    empty.textContent = '暂无已批准记录。';
    recordList.append(empty);
    return;
  }
  for (const record of published) recordList.append(recordCard(record));
}

async function renderDetail(id) {
  listView.hidden = true;
  detailView.hidden = false;
  detailArticle.replaceChildren();
  detailMeta.textContent = '正在读取记录…';

  const record = await store.getRecord(id);
  if (!record) {
    detailTitle.textContent = '找不到该原记录';
    detailMeta.textContent = `记录编号：${id}`;
    const empty = document.createElement('p');
    empty.className = 'bb-empty';
    empty.textContent = '该记录不存在，可能存储已被清除。请返回列表选择其他已批准记录。';
    detailArticle.append(empty);
    return;
  }

  if (record.status !== 'published') {
    detailStatus.className = 'bb-badge failed';
    detailStatus.textContent = record.status === 'recovery' ? '恢复稿 · 尚未批准发布' : '被拒记录 · 未发布';
  } else {
    detailStatus.className = 'bb-badge published';
    detailStatus.textContent = '已批准';
  }

  detailTitle.textContent = '按原记录审读';
  detailMeta.textContent =
    `原记录编号：${record.id}` +
    (record.publishedAt ? ` · 批准/发布于 ${timeText(record.publishedAt)}` : '') +
    (record.recoveryOf ? ` · 由恢复稿提交，关联原失败记录 ${record.recoveryOf}` : '') +
    ` · 正文 ${(record.body || '').length} 字符`;
  renderBulletin(detailArticle, record.body);

  // 批注是本机编辑资料，审读页刻意不渲染 note 字段。
  window.scrollTo(0, 0);
}

async function route() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id') || (window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '');
  if (id) {
    await renderDetail(id);
  } else {
    await renderList();
  }
}

store.subscribe((detail) => {
  if (detail && detail.type === 'focus') return;
  route().catch(console.error);
});
window.addEventListener('focus', () => route().catch(console.error));

route().catch((err) => {
  console.error(err);
  detailMeta.textContent = '读取记录失败';
});

window.FieldBulletin = { store, renderBulletin, plainText };
