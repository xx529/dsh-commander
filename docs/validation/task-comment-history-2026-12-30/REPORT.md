# 任务卡评论区 · 历史评论展示（v0.5.54 · 2026-12-30）

- 用户确认：`这个设计可以，可以按照这个实现` + 两处调整（评论下方两行小字去掉；评论日期当天不显示日期、非当天显示日期）。
- 设计依据：`docs/design/task-comment-history-2026-12-30.md`（第 1 轮设计稿 + 第 2 轮调整注记）。
- 基线：`85a84be`（v0.5.53 发布 + desktop 安装核对之后）。并行任务 `1382da9` / `85a84be`（密度按钮移至末 chip）在我改源码前已提交，未覆盖；开工时 `git status` 只余本轮将改的文件。
- 范围：Client UI（`TaskComments.tsx` 新增、`comment-history.ts` 新增、`BoardPage.tsx`、`ArchivePane.tsx`、`styles.ts`、`locales.ts`）与测试 / harness / 文档；**未改** Host、存储、路由、状态机、数据契约、`TaskModal` 评论栏；未借机改其它布局。
- 版本：**0.5.54**；发布 / desktop 安装 / 生效方式见 `docs/validation/release-v0.5.54-2026-12-30/REPORT.md`。

## 0. 结论

1. **按确认设计落地**：详细卡评论图标 → 底部评论区 = 头部（评论 + 总数 pill + 收起）→ 历史评论列表（可滚动）→ 固定 composer。再点图标收起（旧实现 no-op）；取消 / Esc 收起并保留草稿；打开时滚到最新。默认最近 **8 个讨论串**、`更早的 N 条` 每次再 8 串；列表 `max-height: min(272px, 42vh)` 内部滚动；长评论按实际渲染溢出（`scrollHeight > clientHeight + 1`）才显示「展开全文」，最多 5 行。
2. **用户调整 A**：任务卡评论区不再渲染「评论只通知指挥官，不改状态、不自动派发」与「独立保存，不随时间线折叠」。`board.comment.persisted` 从 zh / en 字典删除，旧 `.dshc-board-comment-head` 样式删除；`board.comment.hint` 仍被 `TaskModal` 评论栏使用，按边界保留（本轮不改 TaskModal）。placeholder / 字数 / 发送 / 取消保留。
3. **用户调整 B**：评论可见时间为本地绝对时间 —— **当天 `HH:mm`（无日期）**；**非当天同年 `MM-DD HH:mm`**；**跨年 `YYYY-MM-DD HH:mm`**。完整到秒 `YYYY-MM-DD HH:mm:ss` 仍在 `title`、`datetime`、`aria-label`（`aria-label` 为「完整时间 …」）。纯 helper 在 `comment-history.ts`，跨日 / 跨年边界有单测。
4. **取数 / SSE**：看板快照 / `task.updated` 的 task 行（`buildTaskView`）不含 comments；`CommentTray` 打开时调 `store.getTaskDetail` 取 `detail.comments`；`task.updatedAt` 变化 150ms 防抖重拉；发送成功后也用 detail 校准。归档卡 `ArchivePane` 复用同一个 `CommentTray`，订阅 `store` 的 `rev` 当 SSE 刷新信号，打开时同样走 detail（`/commander/archive` 列表行无 comments）。
5. **交互**：发送时本地 pending 行（不落库、不计入 count）；成功：count +1、新评论追加 / 滚到可见 / 高亮、清空并聚焦 textarea、**保持展开**、沿用原 toast；失败：移除 pending、保留草稿与焦点、toast 报错。新回复（SSE）：不在底部或挂到较早讨论串 → 只浮 `↓ N 条新回复` pill，不改 `scrollTop`；点击 pill 先撑开窗口（若旧串被 8 串窗口藏起）再跳转 / 聚焦 / 高亮；在底部且属于最后一串 → 自动滚到可见并高亮、不弹 pill；`aria-live=polite` 只播报计数。
6. **验证**：typecheck PASS；全量 **1477/1477** 单测 / 集成 / client PASS；build / build:native / verify-bundle PASS；全量 client harness PASS（含新 `board-comment-history.mjs` **53/53**）。实现后真实 Chrome 2× 截图见 §5。
7. **未做 / 未验证**：未在 DSH 重启后的 live UI 上人工点击走查（安装返回 `restart-required`，等用户手动重启）；未改 TaskModal 评论栏；未新增 Host `commentCount` / 未读点；chrome 截图是从真实 `lib/client.js` 的 jsdom 快照（真实组件 + 真实样式）再 2× 截图，不是 live DSH 窗口抓屏。

## 1. 用户调整逐条

| 用户原话 | 落地 |
|---|---|
| 「评论下方的小字『只通知指挥官...』和「独立保存，不随...」就不需要了」 | `BoardPage.tsx` 不再渲染 `board.comment.hint` / `board.comment.persisted`（旧 `BoardCommentComposer` 移除）；`CommentTray.tsx` 无这两行；`board.comment.persisted` zh/en 键删除；`.dshc-board-comment-head` 旧样式删除。`TaskModal` 的评论栏仍用 `board.comment.hint` → key 保留、该处不改。单测 + harness 都断言两行文案不出现、persisted 键不存在。 |
| 「评论中的日期，如果是非当天要显示日期，如果是当天就可以不用」 | `formatCommentTime(at, now)`：同日 `HH:mm`；同年非同日 `MM-DD HH:mm`；跨年 `YYYY-MM-DD HH:mm`。`time.dateTime` = ISO；`title` = `YYYY-MM-DD HH:mm:ss`；`aria-label` = `完整时间 {full}`。`formatCommentFullTime` 到秒。边界用例覆盖 00:00:01、23:59:59、跨年、闰日、非法 at。 |

## 2. 改动

### 2.1 生产代码

| 文件:行 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/comment-history.ts:1-116` | 新增纯 helper：`COMMENT_THREAD_WINDOW=8` / `STEP=8` / `CLAMP_LINES=5` / `NEAR_BOTTOM=24` / `HIGHLIGHT_MS=1600` / `REFRESH_DEBOUNCE_MS=150`；`sortComments`、`commentThreadsOf`（按 `parentId` 一级分组；孤立 parentId 当顶层）、`commentWindow`（hidden 为窗口外消息数）、`formatCommentTime`、`formatCommentFullTime`。 |
| `packages/dsh-commander/src/client/TaskComments.tsx:87-641` | 新增 `CommentTray`：头部 / count / 收起；空、加载、失败重试；按线程渲染顶层+回复；作者（你/指挥官）、第 N 轮、评论时状态、时间、通知状态；长文夹取测量与展开；窗口 + 更早；pending 行；发送（成功本地落 commentId 后 `load('sse')` 校准、失败保留草稿）；SSE 防抖重拉；新回复 pill / 自动滚动 / 跳转聚焦；`aria-live` 计数播报；Esc 收起并保留草稿；focus 归还 opener。 |
| `packages/dsh-commander/src/client/BoardPage.tsx:41, 1398-1399, 1977-1982, 2078, 2536, 2596-2608` | import `CommentTray`；`commentDrafts` 换成 `commentOpenByTask`；`toggleCommentOpen` / `closeCommentTray`；评论图标点击改 toggle；移除旧 `BoardCommentComposer`（原 364-441）与 `submitCommentDraft` / `patchCommentDraft` 等；在详细卡片段之后常驻挂载 `<CommentTray …>`（紧凑卡 `open=false`）。`commentTask` 仍保留给 `TaskModal` 的 `onComment`。 |
| `packages/dsh-commander/src/client/ArchivePane.tsx:12, 63-68, 316-319, 359-372` | import `CommentTray`；删旧评论状态/函数（`commentText`/`commentSubmitting`/`openComment`/`submitComment`）；`useSyncExternalStore(store.subscribe, () => store.getSnapshot().rev)` 当刷新信号；归档卡 comment 按钮加 `aria-expanded` 并 toggle；评论区换 `<CommentTray>`（`taskUpdatedAt = 评论区打开 ? rev : task.updatedAt`），`onToast` 续用 `commentNotice`。 |
| `packages/dsh-commander/src/client/locales.ts:532, 542+ / 1824, 1834+` | 删 `board.comment.persisted`（zh/en）与 `BoardPage` 的 `board.comment.hint` 渲染；新增评论区 24 个 `board.comment.*` 键（zh/en 同批）：countAria、collapse、empty、loading、loadFailed、retry、expand、showLess、older、olderAria、newReplies、newReplyOne、jumpNew、authorYou、atStatus、atStatusTitle、notNotified、notNotifiedTitle、notified、pending、historyAria、repliesAria、timeAria、trayAria。`hint` 仅留给 TaskModal。 |
| `packages/dsh-commander/src/client/styles.ts:3849-3935（约）` | 删除 `.dshc-board-comment-head` 3 行；追加 `.dshc-ct-*` 评论区样式（head/count/collapse、history、scroll、list/thread/replies、msg/avatar/meta/ctx/was/time/text clamp/expand、delivery、new pill、more、state/loading/error、compose 分隔线、`dshc-ct-sr`、reduced-motion）。全部用现有 token；沿用 `.dshc-board-comment` 外框 / tint 与真实 textarea / meta / actions / `.dshc-button`。 |
| `packages/dsh-commander/src/client/styles.ts:1816 附近` | 清理仅旧归档评论 textarea 用的 `.dshc-archive-comment` / `-actions` / `.dshc-field-textarea` 规则；保留 `.dshc-archive-comment-open`、`-notice`。 |

`board.comment.hint` 仍被 `TaskModal.tsx:1082` 使用 → 未动；`TaskModal` 评论栏整体未改（按边界）。文档里旧设计稿保留原样，仅头注说明两处调整。

### 2.2 测试 / harness / docs

- 新增 `packages/dsh-commander/tests/client/comment-history.test.ts`（11 test）：当天 HH:mm / 非当天同年 MM-DD HH:mm / 跨年 YYYY-MM-DD HH:mm / 非法 at 不显示 1970 / 完整时间到秒；线程分组稳定排序 + 孤立 parentId 降级 + 回复不能回复；窗口 8 串 hidden=消息数（含回复）且不拆串；两行文案移除、`persisted` 键删除、`hint` 仍保留；新 i18n 键双份。
- 新增 `packages/dsh-commander/tests/client/harness/board-comment-history.mjs`（真实 `lib/client.js` + jsdom，**53/53**）：打开拉 detail；分组 / 作者 / 轮次 / 状态 / 日期 / 未通知；两行小字移除；toggle + 草稿保留；发送中 pending / 成功追加 + 保持展开 + 清空 + 聚焦 + toast / 失败保留草稿；长评论展开/收起（模拟 scrollHeight 溢出）；10 串窗口 + 更早的 N 条；新回复 pill（不在底部不抢 scrollTop；点击后聚焦并高亮；在底部自动滚、不弹 pill）；空态 / 错误 + 重试；归档卡走 detail 并复用评论区。
- `tests/client/card-layout.test.ts`：旧断言 `BoardCommentComposer` → `<CommentTray`；`harness/run-harness.mjs` 注册新脚本；`harness/README.md` 增一行说明。
- `CHANGELOG.md` 顶部加 `0.5.54`；`packages/dsh-commander/package.json` version 0.5.53 → 0.5.54。
- `docs/design/task-comment-history-2026-12-30.md` 头注第 2 轮确认与两处调整。
- `docs/validation/task-comment-history-2026-12-30/REPORT.md`（本文件）+ `evidence/`。

## 3. 行为 / 边界口径

### 3.1 日期

| 情况 | 可见文本 | `title` / `aria-label` / `datetime` |
|---|---|---|
| 当天（本地日历日） | `HH:mm` | `YYYY-MM-DD HH:mm:ss` / `完整时间 …` / ISO |
| 非当天、同年 | `MM-DD HH:mm` | 同上 |
| 跨年 | `YYYY-MM-DD HH:mm` | 同上 |
| at 缺失 / 0 / 负 / NaN / Infinity | 不渲染 `<time>`（不显示 1970） | — |

- `now` 取渲染时 `Date.now()`；同一份可见时间由 `formatCommentTime(at, now)` 计算。跨午夜自动重算依赖下一次渲染（评论区通常不会长时间停留跨日，未额外加午夜定时器）。
- 本次只改看板卡内 `CommentTray` 的时间；`TaskModal` 时间线的评论时间显示保持原样。

### 3.2 分组与窗口

- 顶层评论（无 `parentId`）+ 其 `parentId` 指向顶层评论的回复；顶层按 `at` 升序，同 `at` 按输入数组顺序稳定；回复按 `at` 升序。`parentId` 指向不存在/非顶层（API 不产生）→ 该条当顶层渲染，不丢消息、不伪造第二层。
- 默认窗口 = 最近 8 个讨论串（串不拆散）；`更早的 N 条` 的 N = 窗口外的消息总数（含这些串的回复）；点击每次 `threadLimit += 8`，用 scrollHeight 差值补 scrollTop 保持锚点。重开评论区重置窗口为 8 串。
- 列表 `max-height: min(272px, 42vh)`；6px `::-webkit-scrollbar` 细滚动条；`overscroll-behavior: contain`；列表容器 `tabindex=0`、`role=group`、`aria-label=已有评论`；`role=group aria-label=指挥官回复` 包回复组。空/加载/错误态不渲染滚动容器。

### 3.3 发送状态机

`idle → submitting → success | failure`；submitting 时 textarea / 发送 / 取消 / 收起按钮 disabled。Enter 发送（非 Shift、非 IME composing）；Shift+Enter 换行；Esc 关闭（保留草稿 + toast）。只关闭不丢草稿；关闭后重开不重新拉 detail（updatedAt 未变时）。成功后 `onSaved(taskId)` 让 `BoardPage.refreshDrawer` 生效；toast 沿用 `board.comment.saved` / `savedNotNotified`（按 `notified`）。`notified=false` 时本地评论不带 `notifiedAt` → 显示「未通知指挥官」。发送成功后立刻用 `commentId` 落本地评论（`at=Date.now()`、`round/status` 取当前任务），`load('sse')` 再以 detail 校准。

### 3.4 新回复（SSE）

- `task.updatedAt` 变化 → 150ms 防抖 → `load('sse')`（seq 守卫丢弃过期响应）；与当前 `comments` 按 id 求差。
- 在底部（`scrollHeight - scrollTop - clientHeight <= 24`）且新消息都属于最后一串 → 滚到底 + 高亮 1.6s，不弹 pill。
- 不在底部或新回复挂到非最后一串 → `unseenIds` 累积，只浮 `.dshc-ct-new` button（`aria-label=查看 N 条新回复`）；**不改 scrollTop**。点击：窗口撑到全部讨论串（防旧串被 8 串窗口藏起）→ `scrollIntoView nearest` + 聚焦 msg（`tabindex=-1`）→ 高亮。点击前滚动不发生。
- `aria-live=polite` 视隐 region 只输出「1 条新回复 / N 条新回复」；在底部自动滚时该 region 为空（靠高亮可见）。
- 若后台刷新失败且已有列表 → 保持列表不打断；首次 / 重试失败且无列表 → error 态 + 重试。

### 3.5 长文 / 无障碍 / i18n

- 未展开文本一律 `data-clamp=true`（CSS `-webkit-line-clamp:5`）；`useLayoutEffect` 量所有 `[data-clamp=true]` 文本的 `scrollHeight > clientHeight + 1` 后才把该 id 标为可展开；`展开全文` / `收起` button（`data-action=comment-expand`、`aria-expanded`）。展开态按 comment.id 记在本次打开；关闭后清空。`pre-wrap`+`anywhere`。
- `aria-label`：tray region（评论区：N 条评论 / 加载前 评论）、countAria、collapse、olderAria、jumpNew、timeAria、error role=alert、loading/pending role=status；time `datetime/title/aria-label`；发送 toast 的 role=status 由现有 gate toast 承担。
- i18n：新增 24 键 zh/en 双份；`board.comment.persisted` 删；`board.comment.hint` 仍留 TaskModal。`locales.test.ts` 的引用键 / 双语等集断言通过（全量测试里）。
- reduced-motion：`.dshc-ct-spinner { animation:none }`。

## 4. 验证结果

| 项 | 命令 | 结果 | 证据 |
|---|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测 / 集成 / client | `pnpm --filter dsh-commander test` | **1477 / 1477 PASS**（新增 11 条 comment-history 单测） | `evidence/test.log` |
| build | `pnpm --filter dsh-commander build` | PASS（host + client + window） | `evidence/build.log` |
| build:native | `pnpm --filter dsh-commander build:native` | PASS（native 源码未改，重构建成功） | `evidence/build-native.log` |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，sizeBytes 1388018 | `evidence/verify-bundle.json` |
| 全量 client harness | `DSH_COMMANDER_HARNESS_MODULES=… node …/run-harness.mjs` | PASS（exit 0；新 `board-comment-history.mjs` **53/53**） | `evidence/harness.log`（`== board-comment-history.mjs` 段） |
| 实现后截图 | jsdom 真 `lib/client.js` 快照 + Chrome 1440×1000 暗色 DPR 2× | 见 §5 | `evidence/after-board-1440-dark.png` / `after-card-comment-history-2x.png` |
| 构建 SHA | `shasum -a 256` | client `7d9bfa2c…06f4` / window `9fa38320…6d63` / host index `e26494b3…9288`（未变）/ native `ad975b38…7e05`（未变） | `evidence/built-sha256.txt` |

- 全量 harness 包含既有 `board-round-switch.mjs` 34/34（评论入口打开 / 取消旧断言仍过）、`board-drawer-input.mjs`（TaskModal 评论栏未改）、`interact.mjs`、`board-density-toggle-chip.mjs` 等；harness 末行 PASS 列表仍打印历史脚本集合，但 exit 0 且日志中有 `== board-comment-history.mjs` 与 `53/53 checks passed`。
- 新 harness 的 jsdom 环境里用 `Object.defineProperty(Element.prototype, 'scrollHeight'/'clientHeight')` 模拟溢出与滚动底部；真实 Chrome 的溢出测量另见 §5 的卡片截图（见「未验证点」关于过长回复）。

## 5. 实现后效果（真实构建产物 + 真实样式）

`evidence/after-*.png` 的生成方式：用**当前构建产物 `packages/dsh-commander/lib/client.js`** 在 jsdom 中渲染真实 `BoardPage`（与既有 harness 同一套槽位 / store 替身；`getTaskDetail` 返回 4 条示意评论，2 个讨论串：昨天 12:00 一组、今天 10:05 一组），点真实评论图标，等 `CommentTray` 的 detail 拉取完成；把真实 DOM + 真实 `STYLES` 快照到静态 HTML，再用无头 Chrome 1440×1000、暗色、**DPR 2×** 截图（并设置 focus 呈现实 textarea `:focus`）。

- `evidence/after-board-1440-dark.png`：整页 2880×2000。
- `evidence/after-card-comment-history-2x.png`：目标卡裁剪，561×1141。
- 图里可直接看到：**评论 4** + 收起；两个讨论串（每个都是「你 → 指挥官」一级缩进 + 竖线）；**昨天的时间为 `12-29 12:00` / `12-29 12:01`，当天为 `10:05` / `10:06`**；**没有**「评论只通知指挥官…」和「独立保存，不随时间线折叠」两行；placeholder / `0/4000` / 发送评论 / 取消仍保留；textarea 为真实焦点环。
- 该截图卡是 1440 视口下 252.41px 的待验收卡；卡高 542.5px，评论区真实内容高 199px（无内部滚动）。截图为示意评论数据（非真实记录 / 非 live DSH 窗口抓屏）。

## 6. 未验证 / 近似点

- **未在手动重启后的 live DSH 中做真实点击 / 截图走查**：安装返回 `restart-required`，流程不自动重启；需用户手动完全退出并重开 DSH 后实机确认。
- 真实 Chrome 截图来自 jsdom 真组件快照（真实 DOM / CSS / 文字）；「展开全文」按钮依赖真实布局测量，jsdom 快照不含该状态，故实现后截图没有截到展开按钮（harness 用 `scrollHeight` 替身验证了该逻辑；设计稿 06 图有高保真展开态）。
- 真实 Chrome 中未单独测 4000 字长文滚动 / 键盘 Tab 顺序 / 屏幕阅读器播报；这些依据 DOM 属性与 jsdom 行为断言。
- `TaskModal` 的评论栏保持旧样（本轮边界）：那里仍有 `board.comment.hint` 小字。
- 未新增「关闭态评论图标未读点」「重试通知」按钮、未读计数等设计稿里列为待确认 / 需 Host 元数据的项。
- 归档卡上的评论区是 `CommentTray` 复用（旧 `ArchivePane` 无历史区）；真实归档数据截图沿用设计稿 09/11 图（`docs/design/assets/task-comment-history-2026-12-30/`），本轮未重新出归档截图。
- 跨午夜时区边界：`formatCommentTime` 用本地日历日；没有加跨夜自动刷新计时器（下次渲染时自然更新）。

## 7. 附：复跑

```bash
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build && pnpm --filter dsh-commander build:native
node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-comment-history.mjs packages/dsh-commander/lib/client.js
```
