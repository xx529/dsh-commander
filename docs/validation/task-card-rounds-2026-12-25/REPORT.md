# 待验收卡「轮次切换 / 点轮次文本定位回报 / 图标继续派发」验证记录（2026-12-25 · v0.5.8）

> 依据：`prototype/task-card-round-switch/`（verify 100/100）与用户 3 条反馈。
> 追加要求（0.5.8）：点击「第 N 轮」定位时不自动收起/折叠/隐藏左侧或右侧栏，保持页面布局状态。
> 契约：`docs/architecture/task-card-rounds-contract-patch.md`。
> 只改 `packages/dsh-commander/**`、`docs/**`、`CHANGELOG.md`、`package.json`；未改生产其它代码、未改 DSH 本体。

## 1. 改动位置

### Host（每轮摘要 + 轮次锚点）

| 文件 | 改动 |
|---|---|
| `src/host/schema.ts` | 加法 `TaskRoundAnchor` / `TaskRecord.roundAnchors?` / `ROUND_ANCHOR_MAX=30` + 校验 |
| `src/host/query/task-rounds.ts`（新） | `buildTaskRoundsSummary`：review 卡每轮 `sessionId/sessionTitle/sessionMode/conclusionTags/startedAt/endedAt/acceptanceTotal/acceptanceEvidence/hasReport/reportPending/reportOutcome/anchor/fallbackAnchor` |
| `src/host/api/state.ts` | `TaskView.rounds?`；快照构建时按 task 分组 dispatches + 标题解析覆盖 dispatch sessionId；review 投影 rounds |
| `src/host/tasks/round-anchors.ts`（新） | 监听指挥官 `session/event` 的 `user/message`（带 `anchorKind/taskId/round` metadata）→ 写 `roundAnchors`（事务 + `tasks.put` 保留 version/updatedAt；同 round+kind 最新；≤30） |
| `src/host/index.ts` | 回报注入 source metadata `anchorKind='report'`、`taskId`、`round`；装配 anchor recorder；SSE `task.updated` 带 rounds |
| `src/host/tasks/actions.ts` | 续派请求注入 source metadata `anchorKind='continue'`、`taskId`、`round=当前+1` |
| `src/host/api/routes/handlers.ts` | `GET /commander/tasks/:id` 加法返回 `roundAnchors` |

### Client（轮次切换 / 文本定位 / 图标继续派发）

| 文件 | 改动 |
|---|---|
| `src/client/BoardPage.tsx` | 待验收卡 `‹ 第 N 轮 ›`（无菜单）；本地 `roundViews`；切轮联动 session 标题/关键词/时间/verdict；历史提示条 + 回到当前轮；轮次推进自动回最新；「第 N 轮」文本 = 原生 button → `locateRoundReport`；底部 `.dshc-board-card-icon[data-action=continue]` + tooltip；卡内 `BoardContinueComposer`（1000 字/计数/自动聚焦/Enter/Shift+Enter/Esc/空输入确认/取消保留草稿）；`pendingContinue` 等待行 |
| `src/client/round-locate.ts`（新） | **布局保护**（0.5.8）：会话已显示 → 只滚动/高亮不调用 layout；未显示且宽屏 ≥768 → 才 `selectPanel('conversation')`；未显示且窄屏 <768 → 不调用 selectPanel（否则 DSH 会收起左侧抽屉），只说明条+toast。定位：按 `data-chat-node-key="13:input-message<id>"`（回退 `data-chat-turn`）找节点 → scrollIntoView + 高亮；有界加载更早消息；无回报同轮续派降级；无锚点只说明+toast「不会伪造回报」；模块级说明条/toast/高亮 |
| `src/client/store.ts` | 新 `continueTask`：POST `/continue`，只合并 `pendingContinue` + `refresh()`（不整行覆盖 taskSummary） |
| `src/client/index.tsx` / `BoardCardEntry.tsx` | 注入 `showConversation = layout.selectPanel('conversation')` 到主面板/右侧栏 BoardPage |
| `src/client/types.ts` | `TaskRoundSummaryView` / `TaskRoundAnchorView` / `TaskView.rounds?` / 详情 `roundAnchors?` / dispatch `sessionTitle?` |
| `src/client/locales.ts` | zh/en 同步新增 `board.round.*`、`board.continue.*` |
| `src/client/styles.ts` | `.dshc-round-switch/.dshc-round-step/.dshc-round-label/.dshc-round-hint/.dshc-round-empty`、`.dshc-board-continue*`、`[data-tip]::after`、`[data-continue-open]` 规则（不改既有 `.dshc-board-card-icon` 尺寸） |

### 测试 / 文档

- 新增 `tests/unit/task-rounds.test.ts`（5 条）、`tests/integration/task-rounds.test.ts`（3 条）、`tests/client/round-locate.test.ts`（3 条，含布局保护）、`tests/client/harness/board-round-switch.mjs`（50 checks，注册 run-harness）。
- `tests/integration/m3-actions.test.ts` 增补 report/continue 注入 metadata 断言。
- `docs/architecture/task-card-rounds-contract-patch.md`、`CHANGELOG.md` 0.5.7/0.5.8、本报告。
- 截图（jsdom 真实 bundle 渲染 HTML → Chrome 1440×900 截图）：
  - `assets/board-initial.png`（默认当前最新轮 `‹ 第 5 轮 ›`）
  - `assets/board-history-round4.png`（历史轮提示条 + 关键词/verdict/时间联动）
  - `assets/board-continue-composer.png`（卡内 composer + 同款操作图标行）

## 2. 验证结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1267/1267 PASS**（原 1256 + 新增 11；另 m3-actions 增补断言计入原文件） |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | PASS（`ok: true`，failed=[]） |
| 全量 client harness（`run-harness.mjs`，含新 `board-round-switch.mjs`） | PASS；新脚本 **50/50** |
| `node tests/e2e/m23-e2e.mjs` | **32/32 PASS**，0 FAIL，2 INFO（既有 UNVERIFIED） |

关键断言覆盖：
- 轮次控件只有 3 个 button，无 `aria-haspopup`/菜单；默认当前轮；非 review 卡不变；`‹ ›` 边界禁用。
- 切轮：session 标题、关键词、时间窗、verdict 换；当前轮仍 5；历史提示「正在看第 4 轮（历史）· 任务当前第 5 轮」+ 回到当前轮。
- 点文本：`showConversation` 调用；按锚点 key 找到节点并 `scrollIntoView` + 高亮 + toast；无回报同轮续派降级说明条含「不会伪造回报」；无锚点不滚动。
- 继续派发：纯图标同 class/SVG/aria/title/data-tip；composer 自动聚焦、1000 字、计数、空输入确认、取消/Esc 保留草稿、Shift+Enter 不提交、Enter 提交 `store.continueTask`；成功后收起清空；`pendingContinue` 等待行 + 不重开。
- 轮次推进（round+1）→ 自动回当前最新轮。
- Host：快照 rounds（review 有 / running 无）；锚点写入不改 version/updatedAt；continue 注入 metadata round=当前+1 → 下一轮 fallbackAnchor。
- **布局保护（0.5.8）**：多次点轮次文本定位后 `showConversation` 调用数为 0、左右栏状态/宽度/可见性快照不变；窄屏 600px + 会话面板未显示 → 不调用 selectPanel、不收起左栏、说明条写明「为保持当前布局未自动切换」；全程（含 composer/空输入确认/取消/提交/轮次推进）布局快照一致。

## 3. 设计说明 / 已知限制

- **图标规格**：原型独立 demo 手写的是 `.act` 24×22 / 13px / 1.5 描边 / 2px gap；生产既有相邻操作按钮是 `.dshc-board-card-icon` 22×20 / 14px / 1.8 描边 / 1px gap。本轮新按钮**直接复用生产既有 `.dshc-board-card-icon`**（同 class、同 SVG viewBox/尺寸/描边/颜色/间距），未为对齐 demo 数值去改其它列；`aria-label`/`title`/`data-tip` 与 hover/focus-visible tooltip 已补齐。
- **定位走 DOM 锚点**：DSH ChatView 目前不接受 `viewRequest` focus（只支持 tool-call/request），没有公开按消息滚动 API。本轮用 DSH 已渲染的 `data-chat-node-key` / `data-chat-turn` 属性（内部但稳定，已验证）+ 防御性降级；消息未加载时尝试 Chat「加载更早消息」按钮 ≤3 次。**最小 DSH 增强方案**：`ConversationFocusMap` 增加 `message:{messageId}` / `turn:{turn}`，Chat `accepts` 并消费 `viewRequest`，Client 改用 `uiConversation` viewRequest；Host 锚点数据结构不变。未改 DSH 本体。
- **旧记录/旧 Host 降级**：无 `rounds` → Client 回退旧静态轮次文本；无历史关键词 → 不渲染占位 chip（历史轮显示原因条）；无锚点 → 只说明条 + toast，不滚动、不伪造；无 `roundAnchors` → 正常读任务。
- **轮次切换仅 review 详细密度**：其它列（running/done 等）的轮次显示/操作不变；紧凑密度无身份行，不显示轮次切换。
- **锚点写入**不改 `task.version/updatedAt`（`tasks.put` 保留），避免与 `commander_task_report` 的 expectedRevision 冲突；使用 Host 事务写。`deliverContextMessage` 在无 live Agent 的旧宿主回退 `prompt` 时 source 退化为 user，此时不会记录锚点（降级为无锚点说明）。
- 未改验收状态机 / 审批逻辑 / 派发确认门禁；未新增表/SSE 事件/路由。

## 4. 发布与安装

### 4.1 首发 0.5.7（已被 0.5.8 取代）

- 版本：**0.5.7**（patch；Host 加法字段 + Client 三项功能）。
- 提交：
  - 功能 `775b0882f5ed020aa4f8739cef36b97a3185f0fb`（`feat(board): 待验收卡轮次切换、点轮次文本定位回报与图标继续派发（task_my1lwn15249860）`）
  - 发布 `3d29fe945ba25a7ccf11ae595ae841c6b8a87a61`（`chore: release v0.5.7`）
  - annotated tag `v0.5.7` 对象 `974ab2a9e931de62ff49b21df08e3208665ffd7f` → `3d29fe9…`；已 push master 与 tag。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.7>（非 draft / 非 prerelease；published `2026-12-25T09:27:46Z`）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.7-release.tgz` | 3,155,427 | `017664f2e0abcdf9930ce05a381cf11e6312a899f1e7637f5c12c15a956059d7` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：`gh release download v0.5.7` 三文件 SHA 与暂存一致；tarball 113 files、`package.json` 0.5.7 无 `prepare`（`evidence/assets-download-sha256.txt`、`gh-release-view.json`）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：
  - `lib/client.js` `113db6236e641d59472b5549327ac7f8c3e26b93e187518451cd883740b3880b`
  - `lib/window.js` `a5c75b8da1ae0c7b3352568b1dac2b4b2bc6960346a6d1be5b359b71b24e7a73`
  - `lib/host/index.js` `5616512687b0a829a6ae993edc2dd9c82061a7497a7461f7fae44e06d2eb8e90`
  - `lib/host/api/state.js` `d6fa397dd4a3c23d46a7c2bdb867c78d2a824216f3f1dae95f963d144e9d78da`
  - `lib/host/tasks/round-anchors.js` `265077475825b851e1c4c80465fcf6ea76bc537d92dee18b285e20358d51e65c`
  - `lib/host/query/task-rounds.js` `140ffcf9fb4878882bb8f28ce4215ef96edf7bf44afce5f0f33a380cf11afbd3`
  - native `ad975b38…` 未变。
- 安装（desktop profile）：
  - 备份 `/tmp/dsh-commander-before-0.5.7-20261225-172844/`（包 + profile package/lock）。
  - `plugin_manager remove_bundle dsh-commander` → `changed:true / application:restart-required` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.7/dsh-commander-0.5.7-release.tgz` → `stage:enable, enabled:true, version:0.5.7, application:restart-required`（`restartReason: unmanaged-plugin`, warnings `[]`；pnpm exit 0 13.9s）。见 `evidence/plugin-manager-result.txt`。
  - 安装后 `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` 版本 **0.5.7**、无 `prepare`；desktop specifier 指向 v0.5.7 release tarball；`pnpm-lock.yaml` 的 `resolution.integrity = sha512-rmNngMivZb3nnLgqF5WZiXBSLRKjuXq7jfnEFD4aj1261QPbpBdhBbHxuXNtM42VPaOWuMgVK0GdWYlUUb2nKw==` 与本地 tarball 实算一致（`evidence/integrity-check.txt`）。
  - 安装副本 SHA 与仓库构建一致：client `113db623…`、window `a5c75b8d…`、native `ad975b38…`（`evidence/install-verify.txt`）。
- **未重启**：DSH 主进程 pid 5638 / Host pid 5668 仍启动于 `Fri Dec 25 01:21:46 2026`（`evidence/process-state.txt`）；安装未自动重启、未排定时、未杀进程。

### 4.2 补充修订 0.5.8（当前安装）：定位不收起左右侧栏

- 用户补充要求：「点击了第几轮，在 session 区域定位时候，不要自动收起左侧或者右侧的栏，保持页面的布局状态」。
- 提交：
  - 修复 `4c3abf2f632e8bb52aef41c5880a8bbb56c3c1dc`（`fix(board): 点击轮次文本定位不自动收起左右侧栏，保持页面布局`）
  - 发布 `8e2c2795b235291ed139008ce7ae64b75f03acaa`（`chore: release v0.5.8`）
  - annotated tag `v0.5.8` 对象 `15eef7ef9fcfb8f481c5761315335c8f8e58a3fa` → `8e2c279…`；已 push master 与 tag。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.8>（非 draft / 非 prerelease；published `2026-12-25T09:47:41Z`）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.8-release.tgz` | 3,156,146 | `96b1c924867cdd90e36f247e11709bdca06e4cd5ad74314dd794307a108cce8c` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：三文件 SHA 与暂存一致；tarball 113 files、`package.json` 0.5.8 无 `prepare`（`evidence/assets-download-sha256.txt`、`gh-release-view.json`）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：client `fc7f01659c015a06e3102b75fc71114fedf5fd76fa02e71d1a4a4a4d3b21a4d3`、window `40117087fadcd3ad214d17c0588b0d3fba75e7f35dbf5c3b50c77884de641576`（均因 0.5.8 layout 修复变化）；Host `index.js`/`state.js`/`round-anchors.js`/`task-rounds.js` 与 native `ad975b38…` 同 0.5.7 未变。
- 安装（desktop profile）：
  - 备份 0.5.7：`/tmp/dsh-commander-before-0.5.8-20261225-174825/`。
  - `plugin_manager remove_bundle dsh-commander` → 移除 0.5.7 → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.8/dsh-commander-0.5.8-release.tgz` → `stage:enable, enabled:true, version:0.5.8, application:restart-required`（`restartReason: unmanaged-plugin`, warnings `[]`；pnpm exit 0 10.9s）。见 `evidence/plugin-manager-result.txt`。
  - 安装后 `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` 版本 **0.5.8**、无 `prepare`；desktop specifier 指向 v0.5.8 tarball；`pnpm-lock.yaml` integrity `sha512-oUd7NBoJUue9O7QXk4Mj//e3o+Ib8MlCRvwGqeHxKagTdyR3f+ukZGUKHn9QSpe8ZzbIT/yZhcs11YuHixfRLw==` 与本地 tarball 实算一致（`evidence/integrity-check.txt`）。
  - 安装副本 SHA 与仓库构建一致：client `fc7f0165…`、window `40117087…`、native `ad975b38…`（`evidence/install-verify.txt`）。
- **未重启**：DSH 主进程 pid 5638 / Host pid 5668 仍启动于 `Fri Dec 25 01:21:46 2026`；安装未自动重启、未排定时、未杀进程。
- 验证：typecheck / **1267/1267** tests / build / verify-bundle PASS / 全量 client harness PASS（board-round-switch **50/50**）/ m23-e2e 32/32。

## 5. 生效方式

- 0.5.7/0.5.8 **Host + Client 均改**（新增 Host 字段/锚点监听/注入 metadata，新增 Client 文件 `round-locate.ts`）→ 必须 **⌘Q 完全退出并重新打开 DSH** 后生效；仅硬刷新页面不够。
- `plugin_manager` 返回 `restart-required`；由用户自行决定重启时机。重启后建议验收：
  - 待验收卡会话行出现 `‹ 第 N 轮 ›`，默认当前最新轮；`‹ ›` 可切历史轮并显示提示条。
  - 点「第 N 轮」文本 → 主对话滚到该轮回报并高亮（或同轮续派记录 + 不会伪造回报说明条 + toast）。
  - **布局**：点击轮次定位时左右栏保持原展开/收起状态与宽度（会话已显示时只滚动+高亮，不调用任何 layout；窄屏不调用 selectPanel）。
  - 悬停待验收卡 → 底部操作区出现循环箭头图标（同款 `.dshc-board-card-icon`）；点击展开 composer；空输入先确认；提交后出现「继续派发」徽标/等待行。
- 未做重启后 live 人工验收（未替用户重启）。

## 6. 证据清单（`docs/validation/task-card-rounds-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`verify-bundle.json`、`harness.log`、`board-round-switch.log`、`m23-e2e.log`、`built-sha256.txt`、`refs.txt`、`commits.txt`、`gh-release-view.json`、`assets-download-sha256.txt`、`install-verify.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
