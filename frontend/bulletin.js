// 已发布简报的渲染器：只保留允许的排版标签，剥离一切属性与危险子树。
// 编辑台正文是受信任的本站编辑内容，但渲染到“已发布简报”时仍统一过白名单，
// 本机批注（note）从一开始就不进入这里。

const ALLOWED_TAGS = new Set(['P', 'EM', 'STRONG', 'B', 'BR']);
// 这些标签即使出现在正文里也整棵移除（脚本/嵌入/表单/媒体等）。
const DROP_SUBTREE_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE',
  'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION', 'LABEL',
  'IMG', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'SVG', 'MATH', 'CANVAS',
  'TEMPLATE', 'NOSCRIPT',
]);

function cloneSafe(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    return document.createTextNode(node.data);
  }
  if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
    const fragment = document.createDocumentFragment();
    for (const child of node.childNodes) fragment.append(cloneSafe(child));
    return fragment;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    // 注释、处理指令等一律丢弃。
    return document.createDocumentFragment();
  }

  const tag = node.tagName;
  if (DROP_SUBTREE_TAGS.has(tag)) {
    return document.createDocumentFragment();
  }

  if (ALLOWED_TAGS.has(tag)) {
    const element = document.createElement(tag.toLowerCase());
    // 不复制任何属性：onclick、href、style、class 等都不会到达发布页。
    for (const child of node.childNodes) element.append(cloneSafe(child));
    return element;
  }

  // 其余标签（DIV/SPAN/H1/A/...）不解构为自身，只保留其文本与允许的子排版。
  const unwrapped = document.createDocumentFragment();
  for (const child of node.childNodes) unwrapped.append(cloneSafe(child));
  return unwrapped;
}

/** 把 HTML 文本按白名单清洗后渲染进 article（或任意容器）。 */
export function renderBulletin(article, text) {
  const input = document.createElement('template');
  input.innerHTML = text == null ? '' : String(text);
  article.replaceChildren(cloneSafe(input.content));
  return article;
}

/** 取 HTML 的纯文本（用于列表摘要与验收计数）。 */
export function plainText(html) {
  const input = document.createElement('template');
  input.innerHTML = html == null ? '' : String(html);
  return input.content.textContent || '';
}
