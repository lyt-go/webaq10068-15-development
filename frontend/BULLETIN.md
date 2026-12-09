# 现场简报（发布与长稿恢复）

本目录除 Vue 工作台外，还有一套纯原生 ES 模块实现的“现场简报”办理链路，
与任务场景对应：值班员在编辑台保存简报，**保存成功即发布**；审读员按原记录
审读已批准稿；当站点存储被占满导致长稿保存被真实配额拒绝时，编辑台提供
“长稿恢复”，生成与原失败记录关联、可关窗后在新窗口继续编辑的恢复稿。

## 入口

| 页面 | 地址 | 作用 |
| --- | --- | --- |
| 编辑台 | `/desk.html` | 录入正文与本机批注；保存即发布；失败提示与“长稿恢复”列表 |
| 发布页面（通常入口） | `/bulletin.html` | 展示最新已发布简报（白名单排版）+ 已批准记录档案 |
| 审读台 | `/review.html` | 已批准记录列表；`/review.html?id=<记录编号>` 按原记录审读 |
| 根门户 | `/`（`index.html`） | 顶部导航 + 最新简报小部件，下方仍是原 Vue 工作台 |
| 兼容别名 | `/publish.html` → `/bulletin.html`；`/read.html` → `/review.html` | 旧入口跳转 |

开发：`npm run dev`（默认 `http://127.0.0.1:5173/`）。
生产构建：`npm run build`（四个主页面 + 两个别名页均为 Rollup 入口），
`npm run preview` 后访问 `http://127.0.0.1:4173/`。
这些页面也是纯静态 ESM，直接用任意静态服务器托管 `frontend/` 目录即可运行。

## 数据与存储约定

- `localStorage["field-bulletin"]`：最新已发布正文 HTML（沿用种子 `desk.js`
  的发布键与“保存成功即发布”方式）。跨窗口通过 `storage` 事件与
  `BroadcastChannel("field-bulletin-events")` 实时刷新。
- IndexedDB 数据库 `field-bulletin-db`，对象仓 `records`（主键 `id`）与
  `meta`：保存全部记录与单调发布序号。记录状态：
  - `published`：保存成功并发布（审读页可见，即“已批准稿”）；
  - `failed`：容量拒绝后的**原失败记录**（不发布）；
  - `recovery`：由失败记录生成的**可重开恢复稿**，`recoveryOf` 指向原失败记录。
- 本机批注保存在记录的 `note` 字段，仅随编辑稿/恢复稿存在；发布与审读渲染
  只使用 `body`，且经 `bulletin.js` 白名单（`p / strong / b / em / br`，
  剥离属性与危险子树），批注文字不会出现在任何已发布页面。

## 长稿恢复流程（与验收场景一致）

1. 编辑台点“保存简报”时，先对 `field-bulletin` 做真实 `localStorage.setItem`；
   存储占满会抛出 `QuotaExceededError`。此时页面明确提示“这次保存没有发布”，
   已发布内容保持不变。
2. 失败记录写入 IndexedDB；点失败提示中的“取回恢复稿”（或恢复面板里失败
   卡片的“由这条失败记录生成恢复稿”）生成 `recovery` 稿，含完整正文、批注
   与 `recoveryOf` 关联。
3. 可关闭原窗口；空间腾出后，新窗口打开 `/desk.html`，在“长稿恢复”中点
   “恢复编辑”（或打开 `/desk.html?recover=<恢复稿id>`）。刷新/重开后关联
   仍然保留，恢复稿状态仍是 `recovery`，不会自动成为已批准稿。
4. 值班员看到期间他人发布的最新短稿后，点“明确提交发布”（或“保存简报”），
   恢复稿沿用原恢复稿编号转为 `published`，关联链保留；发布页与审读页即可
   读到完整正文与允许排版，批注零出现。
5. 历史批准稿（如 A）始终可在 `/review.html?id=<A的记录编号>` 按原记录审读，
   不受最新一期被 C、B 依次更新影响。

页面在 `window.FieldBulletin` 暴露了只读数据句柄（`store`、`renderBulletin`、
`plainText`），便于自动化验收核对。
