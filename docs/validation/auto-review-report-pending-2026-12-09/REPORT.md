# 工作会话回合结束自动进待验收 +「待报」标记（2026-12-09）

任务：`task_mxex61w19b1782`。把「会话已结束、看板仍停在运行中」的空窗补上：
`turn/end` 由 Host 直接把任务从 `running` 推进到 `review`（待验收泳道），并打 `reportPending`
标记（卡片显示「待报」）；`commander_task_report` 到达后清标记，卡片回到正常待验收。
合同：`/Users/lzx/Documents/GitHub/dsh-commander/docs/architecture/auto-review-contract-patch.md`
（`task-state-machine-final.md` 头部已加补丁指引）。

## 1. 改法

| 项 | 改法 |
|---|---|
| 触发 | Host 的 `session/event` 监听在 `turn/end` 时把**归属该回合**的 running 任务推进到 review：只有 1 个 running 任务时直接用；共用会话按 prompt rpcId → brief → 单活跃 → link 归属（`trigger/attribution.ts`），不把 A 的回合记到 B |
| 新边 | `running → review` 的 actor 增加 `host_turn`（保留 `commander_tool`）。`host_turn` 来源允许 acceptance 为空（报告还没整理），其余 actor 仍要求 ≥1 条验收项 |
| 子态 | `TaskRecord.reportPending?: { since, sessionId? }`；review 的子态，不是第 10 个状态；快照/详情/SSE 全量下发；`commander_task_get` 输出 `reportPending: boolean` |
| report 接收 | `review` + `reportPending` 时接受 `delivered/partial`（写验收/摘要/材料并清标记，状态保持 review）与 `blocked`（转 blocked 并清标记）；`no_progress` 拒绝并提示改用 delivered/partial/blocked；普通 review（无标记）仍拒绝 |
| 清标记 | 新增状态机 effect `clearReportPending`：所有离开 review 的迁移（done/blocked/queued/cancelled/archived）统一清；accept 时间线注明「报告未整理即验收」 |
| 兜底 | 待报任务也允许「补投回报」（`canRepairReply` / `repairTaskReply`）：`[session-reply]` 注入失败时可一键重发，指挥官随后 report |
| 界面 | 待验收卡标题行徽标区新增「待报」（`data-tone='report'`，评审列色 + 淡底）；与未读/待确认同形、可区分；未读标记保留 |

不改：九状态枚举、五列泳道、验收权限（`done` 仍只能人 accept，或有未终结后继时指挥官 accept）、
report 的整理职责、前三轮的 chip 自适应/三行栅格/轨道悬停。

## 2. 兜底矩阵（契约 §5）

| 情况 | 表现 | 清除方式 |
|---|---|---|
| report 延迟 | 待验收 + 「待报」 | 下次成功 report |
| report 失败（seq/验收项/会话不匹配） | 「待报」保留、状态不变 | 修正参数重试 report |
| 会话异常结束但 `turn/end` 已发出 | 同正常：待验收 + 「待报」 | report(delivered/partial/blocked)；注入失败可用「补投回报」 |
| 会话异常结束且 `turn/end` 未发出 | 保持「运行中」，不会误标 | 照旧从 running 调 report |
| 回合结束后又起新回合 | 仍是待验收 + 「待报」 | 下一个成功 report |
| 人直接验收 | 允许，时间线注明「报告未整理即验收」 | accept 即清 |
| 取消/归档/续派 | 离开 review | 状态机自动清 |
| 宿主重启 | `reportPending` 持久化，仍显示「待报」 | report / 验收 / 取消 |

## 3. 证据

### 3.1 真实派发→回合结束→report（隔离真实 Host + stub 模型，`tests/e2e/m23-e2e.mjs`）

本轮在已验收环境上跑通完整链路（隔离 `DSH_HOME`，不碰 live）：

| 检查 | 结果 | 证据 |
|---|---|---|
| 派发后任务进入运行中/已自动待验收并绑定工作会话 | PASS `status=review`（stub 回合很快，自动推进先于轮询） | `e2e/20b-task1-auto-review.json` |
| `turn/end` → 任务自动进待验收并带 `reportPending`（不等 report） | PASS：`status=review`，`reportPending={since, sessionId}`，`acceptance=[]` | `e2e/20b-task1-auto-review.json` |
| `turn/end` → 指挥官仍收到 `[session-reply]`（注入未受影响） | PASS，带 taskId/sessionId/turnId/seq/truncated | `e2e/21-session-reply-injection.json` |
| `commander_task_report` → review + acceptance≥1 + evidence_present | PASS：`acceptance=1`，`reportSummary` 落库 | `e2e/23-task1-review.json` |
| report 成功后「待报」消失 | PASS：`reportPending` 字段不再出现 | `e2e/23-task1-review.json` |
| 其余 M2/M3/M5 链路（PATCH/幂等/注入/accept/continue/archive/restore） | PASS | `e2e/summary.json` |

汇总：**29/29 PASS，0 FAIL，2 INFO（均为既有 UNVERIFIED：审批 pending 跳过注入、live 看板走查）**。

### 3.2 单测/集成（Host 状态机与工具）

- `tests/unit/auto-review.test.ts`（新增）5 条：turn/end→review+待报、queued/blocked 不动、已 review 不重复迁移、
  共用会话按 turn 归属（turn1→task_a、turn2→task_b）、待报任务人直接验收清标记。
- `tests/unit/report-tool.test.ts` +6 条：待报任务 delivered/partial 清标记、缺验收项拒绝且保留标记、
  blocked 清标记并写 `report_blocked`、no_progress 拒绝、普通 review 仍拒绝、`commander_task_get.reportPending`。
- `tests/unit/state-machine.test.ts` +3 条：`host_turn` 无验收进 review、`review→blocked` 仅待报允许、离开 review 清 `reportPending`。
- `tests/integration/m2-board.test.ts` / `task-runtime.test.ts` / `shared-session.test.ts` 更新为自动待验收语义：
  SSE 整行带 `reportPending`、计数 review=1、待报任务 report 后标记消失、待报可补投回报。
- 客户端：`board.test.ts`（`isReportPendingTask`、待报可补投）、`card-layout.test.ts`（徽标只随待报渲染）、
  `board-styles.test.ts`（tone 样式）、`locales.test.ts`（中英两份字典）。

全量：**908/908 PASS，0 fail**。

### 3.3 浏览器渲染（真实 `lib/client.js` + 真实 CSS，无头 Chrome）

同一「待验收」列三张卡：待报卡（待报 + 未读）、报告已整理卡（无徽标）、只有未读的普通卡。
夹具断言：恰好 1 张 `data-report-pending='true'`，徽标文本 `待报|未读`；普通卡徽标数 0。

![待验收列](shots/02-review-column-zoom-1440.png)

完整面板：[01-review-column-1440.png](shots/01-review-column-1440.png)。
复跑：`bash docs/validation/auto-review-report-pending-2026-12-09/smoke.sh`。

## 4. 门禁

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 单测/集成 | `pnpm --filter dsh-commander test` | **908/908 PASS** |
| build | `pnpm --filter dsh-commander build` | exit 0 |
| build:native | `pnpm --filter dsh-commander build:native` | exit 0 |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，868,486 B |
| interact / board-panel / board-card / board-motion / board-hover | harness | **257/257、83/83、13/13、28、7/7**（`flicker:0`） |
| M2/M3 隔离 e2e | `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **29/29 PASS** |

## 5. 改动文件

- Host：`src/host/{schema.ts, trigger/status.ts, trigger/injection.ts, tasks/state-machine.ts, tasks/actions.ts, tools/index.ts, api/state.ts, api/routes/handlers.ts}`
- Client：`src/client/{BoardPage.tsx, board.ts, styles.ts, locales.ts, types.ts}`
- 契约：`docs/architecture/auto-review-contract-patch.md`（新增）、`task-state-machine-final.md`（补丁指引）
- 测试：`tests/unit/{auto-review,report-tool,state-machine}.test.ts`、`tests/integration/{m2-board,task-runtime,shared-session}.test.ts`、`tests/client/{board,card-layout,board-styles}.test.ts`、`tests/e2e/m23-e2e.mjs`
- 夹具/证据：`tests/client/harness/board-report-pending-shot.mjs`、`docs/validation/auto-review-report-pending-2026-12-09/**`

`tests/artifacts/**` 未提交。

## 6. 发布与 Desktop 安装（v0.3.12）

| 项 | 值 |
|---|---|
| 版本 | **0.3.12** |
| 功能提交 | `bdb92cf` `feat(board): 工作会话回合结束自动进待验收并标「待报」` |
| 发布提交 | `ae15b6a` `chore: release v0.3.12`（master 已推送） |
| Tag | annotated `v0.3.12`，tag object `a5f9d5a4…`，指向 `ae15b6a…`，远端已核对 |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.12 |
| 资产 | tgz 2,857,929 B `9a66b0f7…`（下载后 cmp 一致）/ shell 5,799,664 B `1c5c6e67…` / sha256 均 `uploaded` |
| 塔包 | 88 files（与 0.3.9 文件集一致），`version=0.3.12`，`scripts.prepare` 已移除；包内 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、native shell 与仓库构建逐项一致；`lib/host/{trigger/status,tools/index,tasks/state-machine}.js` 均含 `reportPending` |

安装：

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0312-20261209-011855/dsh-commander`（旧 0.3.11） |
| 安装方式 | `plugin_manager remove_bundle` → `install_bundle .../v0.3.12/dsh-commander-0.3.12-release.tgz` |
| 结果 | `version=0.3.12`，`application=restart-required`，`restartReason=unmanaged-plugin`，8.8s |
| 安装后核对 | client `0ef7d8b1…`、window `420df281…`、native `1c5c6e67…`、`lib/host/trigger/status.js` `a8bb8e0a…`（新）；`scripts.prepare` 不存在 |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → v0.3.12 Release URL |

## 7. 生效方式：**需要重启 DSH**（本轮含 Host 改动）

与只改 Client 的 0.3.10 / 0.3.11 不同，本轮 `turn/end → review` 的推进在 **Host 半**（`lib/host/trigger/status.js` 等），
Host 模块在插件激活时加载、安装是快照式的：`install_bundle` 返回 `restart-required`（`unmanaged-plugin`），
运行中的插件 fiber 不会被重新激活。

实测（未重启宿主）：

- Client 半已热更新：live graph 里 `dsh-commander` rev `00ff08e08a81 → 7e7b39860be7`，
  `GET /plugins/??dsh-commander/client.js&rev=7e7b39860be7` 返回 868,633 B，含 `pendingReport` / `isReportPendingTask` / `reportPending`。
- Host 半仍是旧代码（未重新 import），所以**现在硬刷新只能看到新 Client，但任务不会自动进待验收**（旧 Host 不写 `reportPending`，看板也就不会出现「待报」）。

结论：

1. **需要重启 DSH**（菜单栏 DeepSeek Harness → 退出，或 `osascript -e 'quit app "DeepSeek Harness"'` 后重开）；
   重启后 Client/Host 都是 0.3.12，页面重新加载即生效，无需额外操作。
2. 重启后按验收线索走一遍：派发一张卡 → 工作会话回合结束 → 看板「待验收」列出现该卡 + 「待报」→
   指挥官 `commander_task_report` 后标记消失。
3. 不想重启时，硬刷新只会拿到新 Client（徽标代码在，但旧 Host 不产生 `reportPending`），不能完成验收。
