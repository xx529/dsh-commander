# 任务卡元信息 chip 悬停浮窗 · 生产实现（第 6 轮）

- 日期：2026-12-31
- 任务：`task_my9wtpfu111dbf`
- 设计依据（唯一依据）：`docs/design/task-card-metric-tooltips-2026-12-30.md`（第 5 轮定稿）+ `docs/design/assets/task-card-metric-tooltips-2026-12-30/README.md`（06 系列为最新）。
- 用户确认：第 6 轮「设计可以了，可以开始实现，新开一个session吧」。前 5 轮未改生产代码；本轮按定稿落地。

## 1. 交付范围

7 类 chip 的只读悬停浮窗：`duration / steps / tokens / context / agents / capability / priority`；`verdict` chip 保留显示与点击，**不做悬停**（无 `role=tooltip`、无 `aria-describedby`、不加 `tabIndex`）。

### 1.1 Host 数据投影（加法字段，旧 Host / 旧任务降级）

| 投影 | 字段 | 说明 |
|---|---|---|
| 能力快照 | `CapabilityPlan.enabledItems?: CapabilityEnabledItem[]` | 派发 `jev.rank` 选中项时落库 `id/name/kind/source/origin?/channel?/hostInjected?/toolCount?`；仅 `applied` 写；`kind` 缺失/非法不写快照项（名称仍保留在 `enabled`，不按名字猜）。schema 校验接受可选字段，旧记录缺省合法。 |
| 能力摘要 | `TaskView.capability.enabled?: string[]`、`.enabledItems?: CapabilityEnabledItem[]` | `capabilitySummary()` 恒返回 `enabled`（`plan.enabled` 拷贝），仅 plan 有快照时返回 `enabledItems`；旧 Host 无这两个字段。 |
| 本轮 Token 分项 | `TaskRoundRuntime.roundTokensByAgent?: { sessionId, tokens?, missing }[]` | 仅后代（不含主会话），顺序 = `listDescendants` 目录顺序；`tokens` 仅有效样本给；`missing` = 日志读不到或本轮有 usage 载体但样本无效；仅 `descendantsKnown=true` 时输出，不编造。聚合口径不变。 |
| 智能体逐成员 | `TaskView.sessionAgents?: TaskSessionAgentView[]` | 每成员：`id/name/rawName?/label?/path?/mode?/kind?/teammate/working?/tasks?/diagnostic?/reason?`。`name = path ?? name ?? label ?? 短 id`；`working = agents.get(id)?.status === 'running'`（无服务/找不到 → 缺省）；`tasks` 来自 `agentTeam.tasks`，`ownerId === id` 权威，`ownerId` 缺失时仅 `ownerName` 在成员 rawName/path 唯一匹配才归属；`teammate = teamEnabled && kind==='child' && mode==='continuable'`。 |
| 接线 | 快照 + SSE `task.updated` | `buildSnapshot` / `emitTaskChange` 同时传 `sessionMembers` 与 `sessionAgents`；刷新触发：`subagent/catalog`、`team/mode`、`team/task`、`agent/status`（Cordis 事件，防御性注册；快照 `refresh()` 每次重读 `agents.get` 兜底）。 |

### 1.2 Client 实现

- 新增 `src/client/metric-tooltip.ts`（纯内容构建器：7 类、zh/en、降级、排序、任务选择）与 `src/client/MetricTooltip.tsx`（控制器 + 只读浮窗视图 + 能力类型 SVG + placement）。
- `BoardPage.tsx`：7 类 chip 接入 `MetricTooltipContext`（`tabIndex=0`、移除原生 `title`、`aria-describedby` 仅打开时设置、hover/focus/leave/keydown 事件）；浮窗渲染在 BoardPage 根节点内（固定定位、z-index 35）；打开详情遮罩时收起浮窗。`verdict` 原样。
- `board.ts`：新增 `formatRoundTokens`（M/B，half-up，§2.2 全档位）与 `formatExactTokenCount`；`BoardCapabilityBadge` 透传 `enabledNames` / `enabledItems`。本轮 Token chip 与浮窗所有可见数值统一 M/B，精确原值只在 `aria-label`。
- `styles.ts`：`dshc-metric-tip-*` 样式（紧凑 288px / 列表 336px、max-width calc(100vw-24px)、padding 12/12/10、radius 12、主题 token、阴影、箭头、140ms 入场动画 + reduced-motion、列表 220/372/420px 滚动 + 细滚动条 + overscroll contain、能力行 gap 6px 单行 22px 省略、状态点/任务状态色、类型图标配色）。
- `locales.ts`：zh / en 各新增 76 个 `board.metricTip.*` key（标题、kicker、行标签、状态、空态、能力来源/类型、aria 文案）；旧 key 保留。
- 交互：hover 350ms / focus 0ms / 离开 120ms / 已有浮窗热切换 80ms / 同一时刻仅一个；Esc 关闭并保留 chip 焦点；焦点在 chip 时 ↑↓ / PageUp/PageDown 滚动列表（preventDefault），焦点不进入浮窗；浮窗可滚动、鼠标可移入浮窗（移入取消未到期关闭计时，离开按 120ms 关，与预览 `preview-tooltip.js` 一致）；默认下方 gap 8px、视口 12px 边距、放不下翻转上方、水平夹取、箭头跟随；resize/scroll(capture) 重定位，chip 出 DOM/视口关闭；running 时长每秒刷新、SSE 更新原地刷新；触屏 1s 内不模拟 hover。
- 能力浮窗：`{来源胶囊} → 6px → {类型图标 12px} → 6px → {名称}`，单行 22px，名称超长省略 + `title` + 读屏全名；类型图标 `span[role=img]` + `aria-label`/`title`「类型：MCP/SKILL/Plugin/未知」（en `Type: …`）；顶部类型计数为图标+数字（只列非零，MCP→SKILL→Plugin→未知）；排序同类型名称 A→Z 大小写不敏感，无分组标题；不显示「未启用/已启用/状态」行。

### 1.3 最终采用的取值（设计文档仍标「待确认」项，按推荐默认落地）

1. 能力标签持久化：派发时把 rank 的 `kind/source` 随 `enabledItems` 快照落库（不依赖配置回查）。
2. Scope 三值保留：`global / project / external`；Plugin（`kind:'tool'`）恒 `external`，不硬塞全局/项目。
3. 能力排序：`MCP → SKILL → Plugin → 未知`，同类型名称 A→Z 大小写不敏感，不设组头；来源不作排序键。
4. Agent 名称/工作态/任务：新增 `sessionAgents`；名称 `path ?? name ?? label ?? 短 id`；非 Team/无任务板显示「无任务板任务」+ 有 `label` 时「委托：{label}」。
5. 同一 agent 多任务：`in_progress → pending → completed` 取投影顺序首条，同优先级多于一条时文本后 `+N`；`in_progress` 且 `working=false` 显示「已认领 · 未运行」。
6. Token 分项范围：仅 running 当前轮，经 `roundTokensByAgent` 输出；不拿 DSH 会话累计 `tokenUsage` 冒充本轮。
7. Placement：默认下方，放不下翻转上方（00b 上方图仅作对照，不采用上方优先）。
8. 验收证据：本轮不做悬停。
9. 旧任务无 `enabledItems`：只显示 `enabled` 名称列表 + 一行「类型与来源暂不可用」；**不做**实时配置只读 join（避免配置漂移/同名跨域误标）。旧 Host 连名称也没有时不显示假名称/假标签，沿用既有空态文案。
10. 单个能力 `kind` 缺失/非法：Host 不写入该快照项，但名称仍在 `enabled`；Client 以 `enabled` 为权威列表，缺项用未知图标 + 未知来源胶囊，行数与 hero（`enabledCount`）一致；`enabledItems` 多出的未选中名称不显示。
11. 浮窗移入：鼠标进入浮窗取消尚未到期的关闭计时（否则无法悬停查看/滚动）；离开浮窗按 120ms 关闭。

## 2. 关键改动文件

Host：
- `packages/dsh-commander/src/host/schema.ts`
- `packages/dsh-commander/src/host/dispatch/capability.ts`
- `packages/dsh-commander/src/host/query/task-runtime.ts`
- `packages/dsh-commander/src/host/query/session-members.ts`
- `packages/dsh-commander/src/host/api/state.ts`
- `packages/dsh-commander/src/host/api/server.ts`
- `packages/dsh-commander/src/host/index.ts`

Client：
- `packages/dsh-commander/src/client/MetricTooltip.tsx`（新）
- `packages/dsh-commander/src/client/metric-tooltip.ts`（新）
- `packages/dsh-commander/src/client/BoardPage.tsx`
- `packages/dsh-commander/src/client/board.ts`
- `packages/dsh-commander/src/client/styles.ts`
- `packages/dsh-commander/src/client/locales.ts`
- `packages/dsh-commander/src/client/types.ts`

测试：
- `packages/dsh-commander/tests/unit/{capability,session-members,task-runtime-aggregate}.test.ts`（追加）
- `packages/dsh-commander/tests/client/metric-tooltip.test.ts`（新，26 条）
- `packages/dsh-commander/tests/client/harness/board-metric-tooltip.mjs`（新，97 checks）
- `packages/dsh-commander/tests/client/{board-metrics,card-layout,duration-capsule,round-tokens-total}.test.ts`、`tests/client/harness/{README.md,board-duration-width,board-panel,board-round-tokens,board-session-members,board-unified-card,run-harness}.mjs`（适配 M/B 与无原生 title）

设计文档随本轮入库：`docs/design/task-card-metric-tooltips-2026-12-30.md`、`docs/design/assets/task-card-metric-tooltips-2026-12-30/`。

## 3. 验证结果

| 门禁 | 结果 | 证据 |
|---|---|---|
| typecheck（host+client） | PASS | `evidence/typecheck.log` |
| 全量单测 / 集成 / client | **1522/1522 PASS** | `evidence/test.log` |
| build（host / client / window） | PASS | `evidence/build.log` |
| verify-bundle（client.js） | `ok: true`，1,453,367 B | `evidence/verify-bundle.json` |
| 全量 client harness（Node 24，49 脚本） | **PASS，exit 0** | `evidence/harness-full.log` |
| 新 harness `board-metric-tooltip.mjs` | **97/97 checks**，20 张 Chrome 截图 | `evidence/harness-metric-tooltip.log` |
| 隔离 `m1-e2e`（派发/能力面板） | 67/67 PASS | `evidence/m1-e2e.log` |
| 隔离 `m23-e2e`（看板/报告/验收） | 32/32 PASS（2 INFO 为既有 UNVERIFIED） | `evidence/m23-e2e.log` |
| 真实旧任务（只读 sqlite `task_my8fvmqvb03122`） | `capability.enabled` 24 个名称，无 `enabledItems` → Client 只列名称 + 「类型与来源暂不可用」 | `evidence/real-old-task-capability.json` |

### 3.1 真实渲染 / 实机态（Chrome headless，真实 `lib/client.js` + jsdom）

`board-metric-tooltip.mjs` 用真实构建产物与设计证据中的真实数据（主会话 38,192,989；三个后代 2,992,513 / 3,929,184 / 9,096,261；合计 54,210,947；24 个真实能力名；Qwen 8 个真实 teammate 名与任务标题）覆盖：

- 7 类 chip 渲染、顺序、可聚焦、无原生 title、aria 语义；verdict 无悬停。
- hover 350ms / focus 0ms / 离开 120ms / 热切换 80ms / 单浮窗 / `aria-describedby` 仅打开时挂载 / Esc 保留焦点。
- 下方默认、下方放不下翻转上方、右缘夹取 + 箭头跟随、上下都放不下夹取、scroll(capture)/resize 重定位、出视口/SSE 移除 chip 关闭。
- 键盘 ↑↓/PageUp/PageDown 滚动并 preventDefault；焦点不进入浮窗。
- 触屏抑制；running 时长每秒刷新；SSE 原地更新（tokens / agents 重排）；浮窗只读（无 button/a、无 aria-live、不抢焦点）。
- 中文 7 类、英文 6 类、浅色 3 类、未知类型图标（`类型：未知` / `Type: Unknown`）、未知来源胶囊、旧任务仅名称、旧 Host 无 `sessionAgents`。
- Chrome 实测：紧凑 288px / 列表 336px、radius 12、z-index 35、能力列表 max-height 420px 可滚、浅色主题 token 生效。

截图（20 张在 `packages/dsh-commander/tests/artifacts/board-metric-tooltip/shots/`，生成物不入库）；本报告 evidence 复制了代表图：`zh-tokens.png`、`zh-capability.png`、`zh-agents-many.png`、`zh-capability-names.png`、`en-capability-unknown.png`、`light-capability.png`。

### 3.2 说明

- 全量 harness 在本机 Node v22.22.2 下会在使用 Chrome CDP WebSocket 的脚本收尾处触发 Node 自身的 `ERR_INVALID_ARG_TYPE (MessageEvent)`（与产品无关）；改用 Node v24.19.0 重跑即 exit 0、无 FAIL。新 harness 单跑 Node 22 也完成 97/97 检查（仅退出时同一 Node 缺陷）。
- `agent/status` 跨 scope 的真实投递未在本机隔离实例中专门实测；实现为防御性监听 + 每次快照 `refresh()` 重读 `agents.get` 兜底，工作态变化在快照刷新时仍会更新。

## 4. 未覆盖 / 待确认

- 未在用户 live DSH Desktop 实例上人工点击走查（按约束未触碰 live；需安装后由用户手动重启再实机确认）。
- 能力列表「底部渐隐/滚动提示」是设计中的建议项，本轮未实现（已有细滚动条 + 键盘滚动 + 固定 max-height）。
- 旧任务不按当前配置回查类型/来源（按设计推荐，避免漂移），因此旧任务只显示名称 + 不可用说明。
- 极端窄屏仅由 `max-width: calc(100vw - 24px)` 与样式/单测覆盖；Chrome 几何实测在 1440 宽完成。
