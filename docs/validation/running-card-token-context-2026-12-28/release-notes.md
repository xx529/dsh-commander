# v0.5.25 — 运行中任务卡：本轮 token 用量 + 会话上下文占用

## 新增

- 运行中详细卡右上角角标：`⏱ 时长 · N 步 · 本轮 12.3k tokens`。累计当前任务轮 provider usage（uncached input + cache read/write + output）；`assistant/message` 与 `assistant/attempt` 结算时随既有 SSE `task.updated` 实时刷新，支持同 step 替换与 retry 重新累加。
- 会话标题后新增 `上下文 47%` chip：口径为最近一次 provider usage 的 prompt 侧 token（input + cache read/write，不含 output）÷ 最近一条 `request/context.contextWindow`，四舍五入封顶 100%。
- 数据缺失（旧 Host、无 usage、无窗口）显示 `本轮 — tokens` / `上下文 —`；非运行中卡和紧凑卡不变。

## 验证

- typecheck PASS；全量测试 **1334/1334**。
- 全量 Client harness 37 脚本 **1424/1424**（`board-unified-card` 29/29）。
- 真实 Chrome 暗/亮 × 252/220/196/164 几何断言 **144/144**，无横向溢出/截断。
- 隔离真实 Host `m1-e2e` **56/56 PASS**；只读真实会话抽查 `177+1866+696192+0 = 698235 == totalTokens`，prompt `696369 / 1048576 = 66%`。

## 生效

本版同时更新 Host 与 Client（`lib/client.js`、`lib/window.js`、`lib/host/query/task-runtime.js`）；安装后请手动 **⌘Q 完全退出并重开 DSH** 生效，未自动重启。`engines.dsh` 不变。

完整证据：`docs/validation/running-card-token-context-2026-12-28/REPORT.md`。
