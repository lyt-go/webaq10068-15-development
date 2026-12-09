// 根入口（index.html）上的“最新现场简报”小部件。
// 与 /bulletin.html、/review.html、/desk.html 共用同一数据层和白名单渲染器，
// 这样无论验收脚本从根入口还是专用发布页打开，看到的都是同一份最新发布。
import { renderBulletin } from './bulletin.js';
import * as store from './lib/store.js';

const article = document.querySelector('#portal-bulletin-article');
const meta = document.querySelector('#portal-bulletin-meta');
const moreLink = document.querySelector('#portal-bulletin-more');

if (article) {
  async function render() {
    const latest = await store.getLatestPublished();
    if (!latest) {
      article.replaceChildren();
      const empty = document.createElement('p');
      empty.style.cssText = 'color:#5d6b7e;margin:0;padding:14px;text-align:center;border:1px dashed #d8dee8;border-radius:8px';
      empty.textContent = '暂无已发布简报；可前往编辑台保存短稿。';
      article.append(empty);
      if (meta) meta.textContent = '';
      return;
    }
    renderBulletin(article, latest.body);
    if (meta) {
      meta.textContent = `最新发布记录 ${latest.id}${latest.publishedAt ? ` · ${new Date(latest.publishedAt).toLocaleString('zh-CN', { hour12: false })}` : ''}`;
    }
    if (moreLink) moreLink.href = './bulletin.html';
  }

  render().catch((err) => console.error('portal bulletin render failed', err));
  store.subscribe((detail) => {
    if (detail && detail.type === 'focus') return;
    render().catch(console.error);
  });
  window.addEventListener('focus', () => render().catch(console.error));
}
