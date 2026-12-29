# dsh-commander v0.5.39 — 会话轮换新增「上下文用量阈值」条件

## 新增

- 在现有「会话轮换 / 交接」机制上新增触发条件：**当前任指挥官会话的上下文用量达到设定阈值时自动切换下一任**（复用既有门控、确定性交接简报、提交/退役、标题与工具审计、失败退避流程）。
- 设置界面（DSH 设置 →「会话轮换」→「轮换策略」）新增：
  - 开关 `上下文用量达到阈值时轮换`（`commander.rotation.contextThresholdEnabled`，默认 **false**）
  - 阈值 `上下文用量阈值（%）`（`commander.rotation.contextThresholdPct`，**上下文窗口百分比**，整数 **1–99**，默认 **80**；达到或超过即触发）
  - 显示当前占用；未开启总开关/条件时为禁用态；非法值有可读错误并被 Host 以 400 拒绝。
- 口径：DSH `token-meter` 的 `contextPressure` 会话投影（与 DSH 会话 UI 的 occupancy 一致）：`used = projectedTokens ?? pressureTokens`（优先 `projectedTokens`，压缩后立即下降）÷ `contextWindow`，`pct = min(100, round(...))`；任务卡既有 `sessionContext.pct` 口径未改。
- 触发：`periodDue || contextDue`（OR），仍在 `turn/end` / 投递前 / 手动路由的安全边界执行，**不新增定时器**；同时满足只换一次；并发单飞（第二个 409 `rotation_busy`）；失败沿用 10 分钟退避；投影缺失/无窗口/读取失败 → 不触发上下文条件且不影响周期条件；`rotation.enabled=false` 时两种条件均不生效；`force=true` 仍跳过条件判定。
- API 加法字段：`POST /commander/rotation` 响应 `trigger: period | context | both | forced`；`state.rotation` 追加 `periodDue/contextDue/contextThresholdEnabled/contextThresholdPct/contextPct`，`due` 表示任一条件已满足；`GET /commander/config` 回显新配置。

## 验证

- typecheck PASS；全量测试 **1415/1415**（+16）；`build` / `verify-bundle` PASS（client 1,324,637 B / window 1,202,853 B）。
- 全量 client harness **38 份汇总 / 1462 checks / 0 FAIL**；settings-v4 **71/71**（含开关、默认值、越界拦截、保存 payload、头部摘要）。
- 报告：`docs/validation/rotation-context-threshold-2026-12-29/REPORT.md`。

## 部署

- Host + Client 均改。安装 v0.5.39 后请**手动完全退出并重开 DSH** 生效（**不自动重启**）；这也是首次让新配置字段与 Host 触发逻辑一并生效。
- 新配置默认关闭，升级不会改变既有轮换行为；如需启用：设置 →「会话轮换」→ 开启「启用轮换」与「上下文用量达到阈值时轮换」→ 填写阈值 → 保存。
