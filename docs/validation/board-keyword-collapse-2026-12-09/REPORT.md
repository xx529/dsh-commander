# 看板：关键词模糊匹配 + 泳道折叠（2026-12-09）

任务：`task_mxfhg8epc00397`。只改 Client；未改 Host、状态机、派发、存储、`inject`/boot。
上一轮的三项兼容约束（「待报」徽标、chip `width:max-content` + 全板统一上限、同需求/同会话轨道、
570 窄宽三行不折叠）保持，见 §5。

## 1. 改法

### 1.1 关键词模糊匹配

| 项 | 实现 |
|---|---|
| 输入 | 筛选条最左新增 `<input type="search">`，168×24，与下拉同高；`board.filter.keyword` |
| 匹配范围 | 任务标题 `task.title`、需求 `boardRequirementKey(task.requirement)`、会话标题 `task.primarySessionTitle`；缺标题时用看板会话索引（`workSessions[].title`，与卡片/筛选同一份 `buildBoardSessionIndex`）兜底 |
| 匹配方式 | `String.prototype.toLowerCase()` + `includes`：大小写不敏感、中文按子串；关键词 `trim()`，全空白视为不筛选；不改变快照 |
| 叠加 | 与优先级 / 工作区 / 会话 / 需求 / 时间共用 `matchesBoardFilter`，按 AND 叠加 |
| 计数 | 顶部「显示 X/Y」继续用 `visibleBoardTasks` 与全量可见卡：关键词天然进入过滤结果 |
| 清空 | `EMPTY_BOARD_FILTER` 增加 `keyword: ''`，「清空筛选」与 `hasBoardFilter` 一并覆盖 |
| 高亮（可选） | `boardKeywordSegments` 把所有命中片段包 `<mark class="dshc-board-keyword-hit">`；零内边距、只加 `color-mix` 底色，不影响标题两行截断与 chip 宽度 |

纯函数在 `src/client/board.ts`：`normalizeBoardKeyword` / `boardKeywordFields` / `boardKeywordMatch` /
`boardKeywordSegments`；`filterBoardTasks(tasks, filter, now, sessionTitles?)` 新增第 4 个可选参数。

### 1.2 泳道折叠

| 项 | 实现 |
|---|---|
| 入口 | 每个列头右侧「计数 + 20×20 折叠按钮」同一组；`aria-expanded`、`aria-controls`、中英文 title/aria-label |
| 收起 | `<section data-collapsed="true">`，**正文不渲染**（卡片移出 DOM 与 tab 顺序），只留列头、标题与计数 |
| 列宽 | 不改 `gridTemplateColumns` / fr；列仍占原宽度，收起不挤其他列（实测见 §2） |
| 计数 | 列计数仍是「该列过滤后任务数」，收起不改变含义；折叠列里的命中卡照常计数 |
| 默认 | 全部展开；状态只存列 id 数组 |
| 刷新保持 | `localStorage['dshc:board-collapsed:v1']`；读取时 `normalizeBoardCollapsed` 过滤未知 id、去重、按看板列顺序归一化，损坏/旧值回落全部展开 |
| 依赖连线 | `DependencyOverlay.layoutKey` 加入折叠集合，收起/展开立即重算；折叠列的卡没有矩形，连线自动跳过 |

## 2. 三档实测（无头 Chrome + 真实 `lib/client.js`）

夹具同屏 6 张卡（五列：1/1/1/2/1），关键词分别命中标题 `API Gateway 重构`（输入小写 `api`）、
需求 `登录 改造`（输入 `登录 改`）、会话标题 `支付回调排查`（任务行无标题、由 `workSessions` 索引提供）。
原始数据 `metrics-{1440,1100,570}-{rest,collapsed}.json` 与 `metrics-1440-collapsed-keyword.json`。

### 2.1 列宽不随折叠变化

| 宽度 | 状态 | 待派发 | 运行中 | 受阻 | 待验收 | 已验收 | 页面横向溢出 |
|---:|---|---:|---:|---:|---:|---:|---|
| 1440 | 展开 | 270.39 | 270.41 | 270.39 | 270.41 | 270.39 | 无（scrollWidth 1440） |
| 1440 | 收起两列 | **270.39** | 270.41 | 270.39 | 270.41 | **270.39** | 无 |
| 1100 | 展开 | 202.39 | 202.41 | 202.39 | 202.41 | 202.39 | 无 |
| 1100 | 收起两列 | **202.39** | 202.41 | 202.39 | 202.41 | **202.39** | 无 |
| 570 | 展开 | 180 | 180 | 180 | 180 | 180 | 无 |
| 570 | 收起两列 | **180** | 180 | 180 | 180 | 180 | 无 |

- 收起列只少 1px 列头下边框（41→40px），宽度坐标逐项相同；折叠按钮宽 20px，未改变列宽。
- 收起列正文矩形为 `null`（不渲染）；未收起列正文高度与展开态一致（1440 733 / 1100 709 / 570 683）。

### 2.2 筛选与计数

| 场景 | 目标卡片 | 显示计数 | 列计数 |
|---|---|---:|---|
| 关键词 `api`（标题、大小写） | `t_title` | 1/6 | 运行中 1，其余 0 |
| 关键词 `登录 改`（需求、中文子串） | `t_req` | 1/6 | 待派发 1 |
| 关键词 `支付`（会话标题索引） | `t_session` | 1/6 | 已验收 1 |
| 关键词 `登录`（运行中 + 待派发） | 2 张 | 2/6 | 运行中 1 / 待派发 1 |
| 关键词 `登录` × 工作区 `登录与看板`（AND） | `t_title` | 1/6 | 运行中 1 |
| 清空筛选 | 6 张 | 6/6 | 1/1/1/2/1 |
| 关键词 `登录` + 折叠待派发/已验收 | 可见 `t_title` | **2/6** | 待派发 **1**（卡隐藏）、已验收 **0** |

`1440-collapsed-keyword` 同时证明：折叠不改变筛选语义与列计数含义——待派发正文隐藏但计数仍是过滤后的 1。

### 2.3 刷新保持

`refresh-collapsed.html` 在挂载前写入 `['running','review']`：运行中/待验收两列初始即收起（无正文），
计数仍为 1 / 2，五列栅格与「显示 6/6」不变；harness 里另有「点击折叠 → 重新挂载」的完整往返断言。

## 3. 截图

| 证据 | 内容 |
|---|---|
| [01-rest-1440](shots/01-rest-1440.png) | 全量、五列展开 |
| [02-keyword-title-1440](shots/02-keyword-title-1440.png) / [03-zoom](shots/03-keyword-title-zoom-1440.png) | `api` 命中标题（大小写不敏感）+ 高亮；筛选条放大 |
| [04-keyword-requirement-1440](shots/04-keyword-requirement-1440.png) | `登录 改` 命中需求（中文子串） |
| [05-keyword-session-1440](shots/05-keyword-session-1440.png) | `支付` 命中会话标题（`workSessions` 索引兜底） |
| [06-keyword-and-workspace-1440](shots/06-keyword-and-workspace-1440.png) | 关键词 × 工作区 AND |
| [07-collapsed-1440](shots/07-collapsed-1440.png) | 收起待派发/已验收：只剩列头与计数，列宽不变 |
| [08-collapsed-keyword-1440](shots/08-collapsed-keyword-1440.png) | 折叠 + 关键词：显示 2/6，折叠列计数仍为 1 |
| [09-refresh-collapsed-1440](shots/09-refresh-collapsed-1440.png) | 预置 localStorage 后挂载 = 刷新后保持折叠 |
| [10-rest-1100](shots/10-rest-1100.png) / [11-collapsed-1100](shots/11-collapsed-1100.png) | 1100 两态 |
| [12-rest-570](shots/12-rest-570.png) / [13-collapsed-570](shots/13-collapsed-570.png) | 570 两态：筛选条换行、列宽 180、卡片三行不折叠 |
| [14-keyword-bar-570](shots/14-keyword-bar-570.png) | 570 关键词筛选条（2 倍放大） |
| [15-collapse-head-1440](shots/15-collapse-head-1440.png) / [16-collapse-head-570](shots/16-collapse-head-570.png) | 折叠后的列头 + 计数放大 |

复跑：`bash docs/validation/board-keyword-collapse-2026-12-09/smoke.sh`（先 `pnpm --filter dsh-commander build`）。

## 4. 检查结果（2026-12-09）

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 单测/集成 | `pnpm --filter dsh-commander test` | **914/914 PASS** |
| build | `pnpm --filter dsh-commander build` | exit 0 |
| build:native | `pnpm --filter dsh-commander build:native` | exit 0 |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，878,580 B |
| 关键词/折叠 harness | `node .../harness/board-keyword-collapse.mjs` | **52/52** |
| 全量 client harness | `node .../harness/run-harness.mjs` | **PASS**（20 个脚本，726 checks；其中 smoke 51、board-card 13、board-motion 28、board-hover 7、interact 257、board-panel 83、attention 64） |

## 5. 兼容项复核

| 约束 | 本轮 |
|---|---|
| 「待报」徽标 | 未改卡片徽标渲染与 `isReportPendingTask`；现有 `interact.mjs` 与单测继续覆盖 |
| chip 宽度自适应 + 全板统一上限 | 未改 chip CSS；高亮 `<mark>` 零内边距、只加底色，不影响 `max-content` 计算 |
| 同需求/同会话轨道 | 未改 `boardHighlightGroups` / 轨道 CSS；截图 06 工作区筛选后轨道逻辑原样 |
| 570 三行不折叠 | 测量卡片 3 行 × 16px 不变（卡高 116/136/123）；仅筛选条换行（39→63→95px），不挤压列 |
| 九状态与验收语义 | 未改 `boardColumnOf` / 状态机 / 人专用路由；折叠与关键词都是纯视图状态 |

## 6. 改动文件

- `packages/dsh-commander/src/client/board.ts`：`BoardFilter.keyword`；关键词匹配/分段纯函数；折叠归一化与切换；
  `matchesBoardFilter` / `filterBoardTasks` 增加会话标题索引参数。
- `packages/dsh-commander/src/client/BoardPage.tsx`：关键词输入、命中高亮、列头折叠按钮与折叠状态（localStorage）、
  折叠列不渲染正文、依赖覆盖层 layoutKey。
- `packages/dsh-commander/src/client/styles.ts`：关键词输入、折叠按钮/列头组、命中高亮；折叠不改列宽。
- `packages/dsh-commander/src/client/locales.ts`：`board.filter.keyword*`、`board.columns.collapse/expand`（zh/en）。
- `packages/dsh-commander/tests/client/board.test.ts`、`board-styles.test.ts`：新增 5 组纯逻辑/样式断言。
- `packages/dsh-commander/tests/client/harness/board-keyword-collapse.mjs`（新，52 checks）、
  `board-keyword-collapse-shot.mjs`（新，截图夹具）、`run-harness.mjs`、`README.md`。
- `tools/dev/board-align-shot.mjs`：测量输出增加列矩形/折叠态/筛选条/关键词命中。
- `docs/validation/board-keyword-collapse-2026-12-09/**`：本报告、三档 metrics、16 张截图、smoke.sh。

## 7. 发布与 Desktop 安装（v0.3.13）

| 项 | 值 |
|---|---|
| 版本 | **0.3.13** |
| 功能提交 | `9229f04` `feat(board): 筛选条加关键词模糊匹配，泳道可折叠并记住状态` |
| 发布提交 | `b599ea7` `chore: release v0.3.13`（master 已推送） |
| Tag | annotated `v0.3.13`，tag object `445834089fea…`，指向 `b599ea73987b…`，远端已核对 |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.13 |
| 资产 | tgz 2,862,277 B `49a81b12…`（下载后 `cmp` 一致）/ shell 5,799,664 B `1c5c6e67…` / sha256 均 `uploaded` |
| 塔包 | 88 files，`version=0.3.13`，`scripts.prepare` 已移除；包内 client `7f85e217…` / window `cb7f2e9a…` / host `e07e8dc1…` / native `1c5c6e67…` 与仓库构建逐项一致 |

安装：

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0313-20261209-102751/dsh-commander`（旧 0.3.12） |
| 安装方式 | `plugin_manager remove_bundle` → `install_bundle .../v0.3.13/dsh-commander-0.3.13-release.tgz` |
| 结果 | `version=0.3.13`，`application=restart-required`，`restartReason=unmanaged-plugin`，9.4s |
| 安装后核对 | client `7f85e217…`、window `cb7f2e9a…`、host `e07e8dc1…`（与 0.3.12 相同）、native `1c5c6e67…`（相同）；`scripts.prepare` 不存在 |

### 生效方式：**硬刷新即可**（实测，无需重启宿主）

本轮只改 Client；Host 产物 `lib/host/index.js` 与 0.3.12 逐字节相同。安装完成后直接读取 live 宿主
（PID 34046，启动于 09:16:09，早于 10:27 的安装）的插件图与 bundle：

| 项 | 值 |
|---|---|
| live graph rev | `2cb5cf4c4ba8`（`/plugins/events`，见 `sse-graph.json`） |
| `dsh-commander` rev / url | `475e351b1213` / `plugins/??dsh-commander/client.js&rev=475e351b1213` |
| live bundle | 878,752 B（仓库 878,682 B + 70 B sourceMappingURL） |
| 新符号抽查 | `dshc:board-collapsed:v1` 1 处、`dshc-board-column-collapse` 6 处、`dshc-board-filter-input` 6 处、`board.filter.keywordPlaceholder` 3 处、`dshc-board-keyword-hit` 2 处 |
| 宿主进程 | PID 34046 自 09:16:09 持续运行，安装期间未重启 |

- 注入行每次 index 渲染都带当前 graph，页面重新加载即按新 rev 取到新 bundle；用户 **Cmd+Shift+R 硬刷新**即可，
  **不需要重启 DSH**。
- `install_bundle` 的 `restart-required` 是 plugin-manager 对「插件列表外条目」的保守口径；本轮无 Host 变更，可忽略。
- `remove_bundle`/`install_bundle` 期间浮动窗原生壳进程可能被重建（二进制 SHA 未变），DSH 宿主进程未重启。
- 若硬刷新后仍是旧界面，再刷一次或清站点缓存即可，仍不需要重启。

## 8. 边界确认

- 未改 Host、状态机、派发、存储、`inject`/boot；未新增运行时依赖；`lib/` 未手改。
- 未 force push、未改历史、未 kill 宿主；`tests/artifacts/**` 未提交。
