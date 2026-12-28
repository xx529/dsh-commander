# v0.5.27 — 全状态任务卡：会话标题后显示当前会话上下文占比

## 新增

- 待派发（有会话信息时）、运行中（含排队中）、受阻、待验收、已验收的详细卡，都会在会话标题字段后显示当前会话的上下文占比 `NN%`（无数据时运行中卡 `—`，非运行中卡不显示）。
- Host 新增 `TaskView.sessionContext = { pct, usedTokens, windowTokens }`：来自 DSH `sessionProjections` 的 `contextPressure` 投影（live 用 `getProjections`，冷会话用 `getProjectionsFromCache` + listSessions header），口径与 `runtime.contextPct` 一致（pressureTokens ÷ contextWindow，min(100, round)，不使用 projectedTokens）。
- 实时：`assistant/message` / `assistant/attempt` / `request/context` 后刷新投影，值变化才重推该会话绑定任务的整行 `task.updated`；不新增路由、事件名或存储字段。
- 运行中卡仍优先 `runtime.context*`；`runtime` 仍只属于 running；待验收看历史轮时不显示当前会话占比；紧凑卡不变。

## 验证

- typecheck PASS；全量测试 **1341/1341**（新增单测 5 + 集成 2）。
- build / build:native / verify-bundle PASS；全量 Client harness 37 脚本 **1427/1427**（`board-unified-card` 32/32）。
- 真实 Chrome 暗/亮 × 252/220/196/164 几何断言 **144/144**，无横向溢出。
- 隔离真实 Host DSH 0.3.0-rc.5 `m1-e2e`（临时鉴权适配）**57/57 PASS**，review 任务 `sessionContext={pct:0, usedTokens:12, windowTokens:128000}`。

## 生效

Host + Client 均改（`lib/client.js`、`lib/window.js`、`lib/host/query/session-context.js`、`lib/host/index.js` 等；native 未改）；安装后请手动 **⌘Q 完全退出并重开 DSH** 生效，未自动重启。`engines.dsh` 不变。

完整证据：`docs/validation/session-context-all-statuses-2026-12-28/REPORT.md`。
