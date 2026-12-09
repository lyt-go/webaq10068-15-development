import { renderBulletin, plainText } from './bulletin.js';
import * as store from './lib/store.js';

const article = document.querySelector('#bulletin');
const meta = document.querySelector('#bulletin-meta');
const archiveList = document.querySelector('#archive-list');

const timeText = (ts) => {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return String(ts);
  }
};

async function renderLatest() {
  const latest = await store.getLatestPublished();
  if (!latest) {
    meta.textContent = '暂无已发布简报。';
    article.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'bb-empty';
    empty.textContent = '还没有已发布简报，请先在编辑台保存一份短稿。';
    article.append(empty);
    return;
  }
  renderBulletin(article, latest.body);
  meta.textContent =
    `当前最新发布记录：${latest.id}` +
    (latest.publishedAt ? ` · 发布于 ${timeText(latest.publishedAt)}` : '') +
    (latest.recoveryOf ? ` · 由恢复稿提交（关联原失败记录 ${latest.recoveryOf}）` : '') +
    (latest.legacy ? ' · 来自本地发布键' : '');
}

async function renderArchive() {
  const published = await store.listPublished();
  archiveList.replaceChildren();
  if (!published.length) {
    const empty = document.createElement('p');
    empty.className = 'bb-empty';
    empty.textContent = '暂无已批准记录。';
    archiveList.append(empty);
    return;
  }
  for (const record of published) {
    const card = document.createElement('a');
    card.className = 'bb-record-card';
    card.href = `./review.html?id=${encodeURIComponent(record.id)}`;
    card.dataset.testid = 'archive-record';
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
    title.textContent = firstLine.slice(0, 48);
    card.append(title);

    const snippet = document.createElement('div');
    snippet.className = 'bb-record-snippet';
    const text = plainText(record.body).replace(/\s+/g, ' ').trim();
    snippet.textContent = text.length > 120 ? `${text.slice(0, 120)}…` : text;
    card.append(snippet);

    const cta = document.createElement('span');
    cta.className = 'bb-record-cta';
    cta.textContent = '按原记录审读 →';
    card.append(cta);

    archiveList.append(card);
  }
}

async function render() {
  await Promise.all([renderLatest(), renderArchive()]);
}

store.subscribe((detail) => {
  if (detail && detail.type === 'focus') return;
  render().catch(console.error);
});
window.addEventListener('focus', () => render().catch(console.error));
window.addEventListener('storage', (event) => {
  if (event.key === store.keys.LS_LATEST_KEY) render().catch(console.error);
});

render().catch((err) => {
  meta.textContent = '读取简报失败';
  console.error(err);
});

window.FieldBulletin = { store, renderBulletin, plainText };
