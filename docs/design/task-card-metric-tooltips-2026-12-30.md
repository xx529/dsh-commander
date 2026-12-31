# 任务卡元信息 chip · 悬停浮窗内容设计（第 5 轮修订）

> 日期：2026-12-30 · 状态：**设计待确认 · 本轮只做设计与高保真预览，未实现生产功能**
> 第 1 轮：全量设计规格；第 2 轮：高保真视觉预览；第 3 轮：Token 分项/智能体明细/能力名称/移除 verdict；第 4 轮：能力逐行 + 类型/来源标签；第 5 轮：`{来源} → {类型 Icon} → {名称}`。
> 本轮范围：**7 类 chip 有悬停浮窗**；验收证据 chip 仍保留，**暂不做悬停浮窗**，后续再提需求。
> 行号是 2026-12-30 本轮读取时的行号；工作树有其它任务并发改动，字段与契约以文件内容为准。

## 0. 第 5 轮结论

- **本轮 Token**：有子 agent 时，浮窗必须列出「总计 + 主会话 + 每个子 agent / teammate 分项」，本轮 Token 的 chip/浮窗数值使用 **M / B**。当前 Host 内部已有按后代会话 id 的本轮 token Map，但对外只投影聚合；需要新增 `roundTokensByAgent` 读出，**不能拿 DSH 的 `tokenUsage`（会话累计）冒充本轮**。详见 §3.3。
- **智能体**：保留总数，逐个列出 **名称 + 是否工作中 + 当前任务板任务**。名称来自 `subagents.listDescendants` 的 `name/path/label`（当前解析丢弃）；「工作中」只能用 `agents.get(id)?.status === 'running'`，不能用 catalog `activity`（它只表示常驻 Session），也不能只用任务 `in_progress`；任务标题/状态/归属来自 `agentTeam` 投影的 `tasks[].subject/status/ownerId`（当前只读 `enabled`，丢弃 tasks）。需要新增 `sessionAgents` 投影。详见 §3.5。
- **能力**：去掉「未启用 / 已启用 / 状态」行；保留总数，**一行一个能力**。第 5 轮按反馈把行序定为 **`{来源} → {类型 ICON} → {名称}`**：来源保留小胶囊（全局 / 项目 / 外部 / 未知），类型用 12px 图标（MCP 官方标 / Lucide book-open / Lucide wrench / 未知 help）并带 aria/title 类型名；不再把名称放左、标签甩右。同名任务 24 项核对为 **5 MCP + 19 SKILL，全部全局，0 Plugin**；真实 scope 有第三值 `external`（Plugin 恒为 external）。`TaskRecord` 只存名称、未存 kind/source，需新增 `enabledItems` 快照（或旧任务只读 join）。详见 §3.6。
- **验收证据**：chip 仍由现有逻辑显示 `7/7` / `缺 n 项` / `部分交付` / `无验收项`；**本轮不设计悬停**。旧版浮窗规格及预览图 `08-verdict.png` 已移出本轮交付。详见 §3.8。
- **浮窗视觉**：紧凑浮窗 288px，列表浮窗（Token / 智能体 / 能力）336px；保持真实生产样式 + 预览专用浮窗。placement 仍主推「下方展开」避免遮住本卡标题，并保留上方对照图；此项未在用户反馈中被推翻。

---

## 1. 现状核对

### 1.1 渲染入口与顺序

指标行当前由 `BoardCardMetrics` 渲染，仍是 8 类，顺序不变：

`运行时长 → 步数 → 本轮 Token → 上下文 → 智能体 → 能力 → 优先级 → 验收证据`

来源：`packages/dsh-commander/src/client/BoardPage.tsx:498-687`（`BoardCardMetrics`；当前工作树末尾还接了并发的 `densityToggle`，不在本轮设计范围）、`BoardPage.tsx:2293-2307`（调用）。

两种密度（详细 / 紧凑）都渲染这排 chip；本轮不改动 chip 本身，只设计悬停内容。非 verdict chip 当前是带 `title` / `aria-label` 的 `span`；verdict 是 `<button>`（点击打开详情）。

### 1.2 8 类 chip、值字段与本轮浮窗范围

| # | `data-metric` | 当前显示 | 现有真实字段 | 本轮浮窗 |
|---|---|---|---|---|
| 1 | `duration` | 时钟图标 + 紧凑时长 | `TaskRuntimeView.startedAt/endedAt/elapsedMs/sessionRunning`；`showsRun && runtime` | 保留 |
| 2 | `steps` | 列表图标 + 数字 | `TaskRuntimeView.steps`（当前轮 `step/start` 条数，跨全部 turn） | 保留 |
| 3 | `tokens` | 数据库图标 + Token | `roundTokens`（主会话）、`roundTokensTotal`、`roundTokensSubagents`、`roundTokensComplete`、`roundTokensMissing`；**目前无逐 agent 数组** | 改版：按 agent 分项 + M/B |
| 4 | `context` | 环形图标 + 百分比 | running 优先 `runtime.contextPct/contextUsedTokens/contextWindowTokens`；否则 `task.sessionContext.*` | 保留 |
| 5 | `agents` | 机器人图标 + 数字 | `task.sessionMembers.subagents/teammates`（只有计数） | 改版：逐成员名称/状态/任务 |
| 6 | `capability` | 四角星图标 + 数量/`—` | `task.capability.enabledCount/disabledCount/degraded/noSelection/...`（快照无名称/标签） | 改版：逐行「来源 → 类型 Icon → 名称」 |
| 7 | `priority` | 纯文字 P0–P3 | `task.priority` | 保留 |
| 8 | `verdict` | 结论图标 + 短文案 | `acceptanceCount/evidenceInsufficientCount/reportOutcome/reportPending`；历史轮读 `roundView` | **暂不做悬停** |

**出现条件（保持现状）**

- `showsRun = task.status === 'running' && task.runtime !== undefined && task.runtime.round === taskRoundOf(task)`。**`queued` 不显示时长/步数/Token**。来源：`BoardPage.tsx:2176`；`board.ts:1217-1219`。
- 上下文：`isPrimarySession` 且主会话 id 非空且 `contextUsage.pct` 有值；任意状态都可能有，历史轮非主会话时隐藏。来源：`BoardPage.tsx:2180-2190`。
- 智能体：`isPrimarySession` 且 `sessionMembers` 有值且 `subagents > 0`；`teammates` 是子集，不额外重复计数。来源：`BoardPage.tsx:610-629`。
- 能力：`task.capability` 为对象、`status !== 'none'`，并且 `total > 0 || noSelection || degraded`；所有列共用。来源：`board.ts:654-676`；`BoardPage.tsx:630-652`。
- 优先级：所有卡片恒显示；缺省/未知值按 `normal` 显示为 P2。来源：`BoardPage.tsx:653-663`。
- verdict：仅 review 列；当前轮 `reportPending` 时不显示；历史轮由 `roundView.acceptanceTotal/acceptanceEvidence` 派生。来源：`BoardPage.tsx:2203`；`conclusion-tags.ts:55-95`。

### 1.3 状态 × chip 出现矩阵

`✓` = 有数据出现；`—` = 不出现；`条件` 见脚注。`draft/proposed` 同属待派发；`queued/running` 同属运行中；`archived/cancelled` 不在看板列。

| chip | draft / proposed | queued | running | blocked | review（当前轮） | review（历史轮） | done |
|---|---|---|---|---|---|---|---|
| 运行时长 | — | — | ✓（当前轮 runtime） | — | — | — | — |
| 步数 | — | — | ✓（当前轮 runtime） | — | — | — | — |
| 本轮 Token | — | — | 条件（有 Token 值） | — | — | — | — |
| 上下文 | 条件 | 条件 | 条件（runtime 优先） | 条件 | 条件 | 条件（通常无） | 条件 |
| 智能体 | 条件 | 条件 | 条件 | 条件 | 条件 | 条件（通常无） | 条件 |
| 能力 | 条件 | 条件 | 条件 | 条件 | 条件 | 条件 | 条件 |
| 优先级 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 验收证据（chip） | — | — | — | — | ✓（`reportPending` 时 —） | ✓（有 roundView） | — |
| 验收证据（浮窗） | — | — | — | — | **—（暂不做）** | **—（暂不做）** | — |

脚注：
- 上下文条件 = 主会话且 `contextUsage.pct` 有值；待派发/受阻/待验收/已验收走 Host 的 `sessionContext`。
- 智能体条件 = 主会话且 `sessionMembers.subagents > 0`。
- 能力条件 = `boardCapabilityBadge(task)` 非 null；`degraded` 且总数为 0 时仍显示 `—`。
- `verdict` chip 仍在 review 列显示；本轮仅不设计其悬停内容，不改变 chip 点击打开详情的既有行为。

### 1.4 截图同名卡能确认什么

截图卡标题：`调研dsh-commander跨实例的Agent协议与架构`。本轮核对到同名真实任务 `task_my8fvmqvb03122`（Commander 本机只读 store，2026-12-30）：
- `status=review`、`priority=normal`、`round=3`；
- `capabilities.enabled` 有 **24 个名称**，`disabledCount=161`、`unclosableCount=4`、`status=applied`；
- 本轮 round 3 的真实 token 证据：主会话 `38,192,989`；三个后代 `adk-beeai` `2,992,513`、`ms-openai` `3,929,184`、`lang-crew-platform` `9,096,261`；合计 `54,210,947`。
- 三个后代来自 `subagentCatalog` v3：`name` 分别为 `adk-beeai`、`ms-openai`、`lang-crew-platform`；`label` 分别为「调研 ADK / official SDK / BeeAI」「调研微软 / OpenAI Agent A2A」「调研 LangGraph / CrewAI / 平台」；`agentTeam.tasks` 为空（`agentTeam.enabled=true`）。
- 所以截图可见值仍作为可见值：`68%`（上下文，不是进度）、`3`（subagent 总数）、`24`（能力名称数）、`P2`、`7/7`（验收证据，chip 保留但无悬停）。`contextUsed/window` 仍不是截图可见值，预览按 128,000 窗口推导为 87,040 / 128,000 并标注。

### 1.5 现有浮层/样式可复用情况

- 没有通用 Tooltip 组件；现有 chip 只有原生 `title` / `aria-label`。原生 `title` 不能控制延迟/样式/结构化内容。
- `WorkTimelinePopover` 是点击触发 dialog：`TaskWorkTimeline.tsx:132-160` 的 fixed + 视口夹取/翻转可借；`166-232` 的 dialog/焦点管理不适用于 hover tooltip。
- 样式可复用 `styles.ts:1519-1538` 的 overlay 底/边框/圆角/阴影 token；列表浮窗使用同一语言，宽度增至 336px。
- 当前工作树有其它并发改动（例如指标行末端的 `densityToggle`）；本轮预览用已构建的 `packages/dsh-commander/lib/client.js` 0.5.51，不包含未提交并发改动，也未修改它们。

---

## 2. 浮窗共用规格

### 2.1 结构

紧凑浮窗（运行时长、步数、上下文、优先级）：

```text
┌──────────────────────────────┐  288px
│ [图标] 标题             kicker │
│ 主指标                          │
│ ──────────────────────────── │
│ 标签      值                    │  2–4 行
└──────────────────────────────┘
```

列表浮窗（Token、智能体、能力）：

```text
┌────────────────────────────────────┐  336px
│ [图标] 标题                     kicker │
│ 主指标（总计 / 总数）                   │
│ ────────────────────────────────── │
│ 摘要行 1（如 主会话 38.2M）              │
│ 摘要行 2（如 子 agent · 3 个 16.0M）     │
│ ────────────────────────────────── │
│ 列表：名称 / Token 分项 / 能力行+标签      │
└────────────────────────────────────┘
```

- 标题 12px/600；主指标 22–24px/650；行 11.5px/17px；`tabular-nums`。
- 列表浮窗可以用「摘要行 + 明细列表」超出 2–4 行；紧凑浮窗仍保持 2–4 行。
- 列表滚动：Token 列表最多 220px 高；智能体列表最多 372px 高；能力列表最多 420px 高；`overflow-y:auto`、细滚动条、`overscroll-behavior:contain`。不提供会改变内容的点击「展开」按钮（保持只读）；内容全部在 DOM 中，读屏可读全部。
- 列表类型浮窗不显示任务标题、ID、长解释句；名称和值即可。能力不显示「未启用/已启用/状态」行。

### 2.2 Token 数值格式（本轮新增，适用于本轮 Token chip 与 Token 浮窗）

本轮 Token 的数值（chip、主指标、摘要、分项、合计）统一用 `M` 或 `B`，不再显示长串原数；可见格式与精确值分离。上下文浮窗的 `已用 / 窗口` 是窗口明细，继续按原 token 数展示（如 `128,000`），便于识别 128K 窗口：

| 原值 `n` | 可见格式 | 示例 |
|---|---|---|
| `n = 0` | `0M` | `0M` |
| `0 < n < 10,000` | `<0.01M` | `<0.01M` |
| `10,000 ≤ n < 1,000,000` | M，2 位小数 | `0.35M` |
| `1,000,000 ≤ n < 1,000,000,000` | M，1 位小数 | `12.4M`、`54.2M` |
| `n ≥ 1,000,000,000` | B，2 位小数 | `1.24B` |

- 四舍五入（half-up）到表格精度；单位 `M` / `B` 大写；chip 不带 `tokens` 后缀，浮窗主指标与行可带 `tokens`。
- 主指标用未舍入的原始合计计算后再格式化；可见分项之和可能因各自四舍五入与总计差一个尾数，**不自动补差、不伪造相等**；排序与判断用原始整数。
- 精确值保留在 `aria-label`（例如 `adk-beeai，2,992,513 tokens（本轮）`），不在可见区展开长串原数；不需要原生 `title`（避免嵌套浮窗）。
- `roundTokensComplete === false` 时主指标/子合计前加 `≥`；个别缺失行显示 `—`，不显示 0。

### 2.3 空值、长文本与滚动

- 没有 chip 就没有浮窗；不显示不存在的条目。
- `0` 是有效值（步数、已启用能力 0 等）；缺失字段/非法值显示 `—` 或省略，不冒充 0。
- 能力名称、Token 行名称可换行（`overflow-wrap:anywhere`）；智能体任务标题单行省略，完整值在 `aria-label`（不嵌套 title）。
- 智能体 > 8 个时列表滚动（372px 约 8 行）；能力 > 约 19 个时滚动（420px 单列逐行）；Token 分项 > 10 个时滚动（220px）。不改变浮窗宽高，不撑高卡片。
- 列表滚动支持鼠标滚轮；键盘焦点在 chip 时，`↓` / `PageDown` 滚动浮窗列表、`↑` / `PageUp` 回滚；Esc 关闭并保留 chip 焦点。焦点不进入浮窗。

### 2.4 只读、点击与无障碍

- 浮窗只读：`role="tooltip"`，无按钮、链接、关闭按钮；不抢焦点，不 trap focus。
- 非 verdict chip 不新增点击动作；点击仍冒泡到卡片打开详情；verdict chip 保持原有点击行为，但本轮不挂悬停。
- 悬停打开 350ms；键盘聚焦 chip 立即打开（0ms）；离开后 120ms 关闭；已有浮窗时移到相邻 chip 用 80ms 热切换；同一时刻只有一个浮窗。
- 触发 chip 打开时设置 `aria-describedby` 指向浮窗；`aria-label` 只保留语义摘要；不用 `aria-live` 播报 hover 内容。
- 能力行里的类型图标 `role="img"` + `aria-label="类型：MCP/SKILL/Plugin/未知"` + `title`；来源仍为可见文字胶囊；名称文本可被读屏顺序读取。图标不是按钮、不接收焦点。
- 原生 `title` 与新浮窗不能同时存在；实现时移除这些 chip 的 `title`，避免双提示。

---

## 3. 逐 chip 浮窗规格

### 3.1 运行时长 `duration`

**出现**：`showsRun && runtime !== undefined`；running 当前轮。**来源**：`TaskRuntimeView.startedAt/endedAt/elapsedMs/sessionRunning`；主指标用 `formatRunDuration(elapsed, t)`。来源：`BoardPage.tsx:522-538`；`board.ts:881-931`。

```text
[时钟] 运行时长                    第 3 轮
23 分 5 秒
────────────────────────────────────
开始      今日 16:21
结束      今日 16:45
状态      已冻结
```

- 样例：同名任务第 3 轮 running 态预览，`startedAt=now-1,385,000`、`endedAt=now`（固定 2026-12-30 16:45）→ 23 分 5 秒；该时长/步数为预览夹具，Token 为真实证据。
- 计时中省略「结束」行，状态「计时中」；`endedAt` 缺省且 `sessionRunning=false` 时冻结，状态「已冻结」；`startedAt` 非法省略开始行；0/非法毫秒按 0 显示 `0 秒`；无 runtime/轮次不符不显示。
- 中文：标题 `运行时长`；kicker `第 {round} 轮`；标签 `开始/结束/状态`；状态 `计时中/已冻结`。English: `Elapsed`; `Round {round}`; `Started/Ended/Status`; `Running/Frozen`。

### 3.2 步数 `steps`

**出现**：同 `showsRun`；0 步也显示。**来源**：`TaskRuntimeView.steps`（当前轮 `step/start` 条数，跨全部 turn；不是工具调用次数）。来源：`BoardPage.tsx:539-548`；`task-runtime.ts:4-7,43-46`。

```text
[列表] 步数                        第 3 轮
90 步
────────────────────────────────────
范围      本轮 · 全部 turn
状态      已冻结
```

- 样例：running 预览 `steps=90`。
- `steps` 缺失/非法显示 `—`；0 显示 `0 步`；无 runtime/轮次不符不显示。
- 中文：`步数`，`范围/状态`，`本轮 · 全部 turn`，`计时中/已冻结`。English: `Steps`; `Scope/Status`; `This round · all turns`; `Running/Frozen`。

### 3.3 本轮 Token `tokens`（改版）

**出现**：同 `showsRun`，且 `runtime.roundTokensTotal ?? runtime.roundTokens` 有值；仍是 running 当前轮。**来源**：主会话 `roundTokens`；后代合计 `roundTokensSubagents`；总计 `roundTokensTotal`；完整性 `roundTokensComplete`；缺失数 `roundTokensMissing`。

**当前字段事实（本轮重新核对）**

- `TaskRoundRuntime`（对外）只有聚合：`roundTokens`、`roundTokensTotal`、`roundTokensComplete`、`roundTokensSubagents`、`roundTokensMissing`；**没有逐 agent 数组**。来源：`task-runtime.ts:36-74`；`types.ts:310-340`。
- Host 内部 `RuntimeState.descendants: Map<string, DescendantUsage>` **已有**按后代会话 id 的本轮 `roundTokens?`、`missing`、水位；`usageFromLog()` 用 `foldSessionRoundTokens()` 折出；`recomputeTokenAggregate()` 求和。但 `viewOf()` 不投影这个 Map。来源：`task-runtime.ts:96-98,234-244,492-538`；`defaultListDescendants()` 只取 `id`，丢掉 name/label/mode（`:445-470`）。
- DSH `tokenUsage` 投影是**单会话全会话累计**（四桶：uncachedInput / output / cacheRead / cacheWrite），不是当前轮；本机同一任务根会话 `tokenUsage.totals` = 90,591,129，而 round 3 `roundTokens` = 38,192,989。**不得用它冒充本轮**。来源：`app.asar/dsh/node_modules/@deepseek-ai/dsh-token-meter/src/projection.ts:15-21,70-74`；`usage-projection.ts:111-144`；本机只读投影缓存 `session-381b7bec-…json`；`~/.dsh/profiles/desktop/node_modules/dsh-better-sidebar/lib/types/shared/context-types.d.ts:588-603`。
- DSH 没有现成的「按 agent 分项 token」服务/字段；需要 Commander Host 新增只读投影。**不需要改 DSH 或存储 schema**。

**需要新增的 Host 投影（建议）**

```ts
interface TaskRoundTokenAgent {
  sessionId: string
  tokens?: number          // 当前轮该后代会话已知用量；读不到/样本无效时缺省
  missing: boolean         // 日志读不到，或本轮有 usage 载体但无有效样本
}
// TaskRoundRuntime 新增
roundTokensByAgent?: TaskRoundTokenAgent[]   // 仅后代，不含主会话；旧 Host 缺省
```

- 数据来源：沿用 `state.descendants` 的每 id `roundTokens/missing`；`name` / `label` / `teammate` 从 `sessionAgents`（§3.5）按 sessionId join；主会话用 `roundTokens`（不放进数组）。
- 聚合口径不变：`Σ后代已知 tokens + roundTokens = roundTokensTotal`；缺失不计为 0。`teammate` 是子集，不重复加。
- 需要把 `subagents.listDescendants()` 的 `name/path/label/mode` 与 `agentTeam` 任务归属保留下来（现在 `defaultListDescendants` 只取 id、`parseDescendantRows` 只取 id/kind/mode）；`team/mode` 变化须让 teammate 标记刷新（当前 runtime 事件集未包含 `team/mode`，需补或复用 session-members tracker）。
- 旧 Host / 失败降级：没有 `roundTokensByAgent` 时只显示现有聚合（主会话、后代合计；不列名字）；`descendantsKnown=false` 时不编造；个别 `missing` 行显示 `—`，合计加 `≥`。

**浮窗结构（真实样例）**

```text
[数据库] 本轮 Token                    第 3 轮
54.2M tokens
──────────────────────────────────────
主会话                          38.2M
子 agent / teammate · 3 个      16.0M
──────────────────────────────────────
adk-beeai                        3.0M
ms-openai                        3.9M
lang-crew-platform               9.1M
```

- 主指标（hero）就是**总计**；不再重复一行总计。摘要行：`主会话` 与 `子 agent / teammate · N 个`（小计）；下方逐个名称。
- 分项顺序按 `sessionAgents` 的目录顺序（创建顺序），不按 token 排名，避免运行中频繁跳位；teammate 是子集，分组名已覆盖。
- 真实样例：`docs/validation/task-card-round-tokens-total-2026-12-29/evidence/real-data-check.json:13,18-19,32,43,54`：
  - 主会话 `38,192,989` → `38.2M`；三个后代 `2,992,513` / `3,929,184` / `9,096,261` → `3.0M` / `3.9M` / `9.1M`；
  - 子合计 `16,017,958` → `16.0M`；总计 `54,210,947` → `54.2M`。
  - 名称/label 来自本机 `subagentCatalog` v3 只读缓存 `session-381b7bec-d01c-4bcc-ba1c-f8ec69d9ea55.json`；不是 JSON 里的字段，需按 sessionId join。
- 不完整：主指标 `≥54.2M tokens`，摘要 `子 agent / teammate · 3 个  ≥16.0M`，缺失行 `—`，底部/摘要后加一条 `缺 N 个子会话用量`（`roundTokensMissing` 缺省用 `子会话清单不完整`）；不预测缺失值。
- 旧 Host 只有 `roundTokens`：主指标主会话值，摘要 `主会话` 一行；若需要可加一行 `仅主会话`（或 kicker），不声称子 agent 合计。
- 旧 Host 有聚合 `roundTokensSubagents` 但无 `roundTokensByAgent`：显示主会话 + 子合计，摘要后显示 `子 agent 明细暂不可用`；不列匿名假名。
- Token 值与上下文窗口无关：Token 浮窗不重复 `contextWindowTokens`；见 §3.4。旧 `title` 里把窗口写进 Token 提示的口径本轮废弃。

**文案**

- 中文：标题 `本轮 Token`；kicker `第 {round} 轮` / `总计` 由主指标承担；标签 `主会话` / `子 agent / teammate · {n} 个` / `子 agent 明细暂不可用` / `缺 {n} 个子会话用量` / `子会话清单不完整`。
- English: `Tokens this round`; `Main session` / `Subagents / teammates · {n}` / `Subagent breakdown unavailable` / `{n} sub-session(s) missing usage` / `Sub-session list incomplete`.
- M/B formatting per §2.2.

### 3.4 上下文 `context`

**出现**：`isPrimarySession && sessionId !== '' && contextUsage.pct !== undefined`；任意状态。running 当前轮优先 `runtime.contextPct/contextUsedTokens/contextWindowTokens`；否则 `task.sessionContext.*`。来源：`BoardPage.tsx:589-609,2180-2190`。

**来源**：`pct`、`usedTokens`、`windowTokens`；最近一次 provider usage 的 prompt 侧 token / 最近 `request/context.contextWindow`，会话语义，不是任务进度。来源：`task-runtime.ts:12-16,294-309`；`types.ts:326-331,467-475`。

```text
[环形] 上下文占用        主会话 · 最近一次请求
68%
────────────────────────────────────
已用      87,040 tokens
窗口      128,000 tokens
```

- 样例：截图 `68%`；`used/window` 按真实 128,000 窗口推导（`87,040 / 128,000`），截图未显示，预览已标注。
- 只有百分比：已用/窗口显示 `—`；`pct` 缺省 chip 不出现；不反推假 token。
- 文案：`上下文占用`；kicker `主会话 · 最近一次请求`；`已用/窗口`；English: `Context used`; `Main session · latest request`; `Used/Window`.

### 3.5 智能体 `agents`（改版）

**出现**：`isPrimarySession` 且 `sessionMembers` 有值且 `subagents > 0`；`teammates` 是子集。来源：`BoardPage.tsx:610-629`；`session-members.ts:15-20,61-71`。

**需要的真实数据（已核对 DSH 0.3.0-rc.5 解包源码）**

| 浮窗信息 | 真实来源 | 当前 Commander 状态 |
|---|---|---|
| 名称 | `ctx.subagents.listDescendants(root)` 的 `name?`（catalog v3，`path?` 为根到成员路径，`label?` 为创建说明） | `parseDescendantRows()` 只保留 `id/kind/mode`，**丢弃** |
| 是否 teammate | `agentTeam.enabled === true` + `kind:'child' && mode:'continuable'`（teammate ⊆ subagent，不重复计数） | 现有 `membersFromDescendantRows()` 只算计数，不保留每成员 |
| 是否工作中 | `ctx.agents.get(id)?.status === 'running'`（`AgentStatus = 'idle'|'running'`）；无 `agents` 服务 → 未知；**服务可用但 get 不到 → 空闲（2027-01-01 修正，见下）** | 当前完全没有按成员读 |
| 当前任务 | `agentTeam` Session projection 的 `tasks[]`：`subject`、`status`（pending/in_progress/completed，deleted 已被投影过滤）、`ownerId`（SessionId，权威）、`ownerName?`（可缺省）；匹配 `ownerId === agent.id` | `teamEnabledFromProjectionRead()` 只读 `enabled`，**丢弃 tasks** |
| 任务板开关/失败 | 同一投影 `agentTeam.enabled` / `failure?`；Team 关闭时无任务 | 现有只读 `enabled` |

关键来源行：
- `app.asar/dsh/node_modules/@deepseek-ai/dsh-subagent/src/list-children.ts:18-24,117-140`：`name?/label?/path?/mode/activity`；`activity` 只表示会话常驻（`control-types.ts` 说明），**不是正在跑回合**。
- `.../dsh-tool-subagent-control/src/list-agents.ts:22-36`：官方 `list_agents` 也用 `agents.get(id)?.status === 'running'` 判断工作态，名字回退 `path ?? id`。
- `.../dsh-agent/src/runtime-types.ts:130-136`：`AgentStatus = 'idle' | 'running'`。
- `.../dsh-agent-team/src/types.ts:61-103`：`TeamTaskView`（`subject/status/ownerId/ownerName?`）；`projection.ts:175-181` 过滤 `deleted`；`task-board.ts:153-155` claim 写 `ownerId/ownerName`；`reassign` 也是按 `ownerId`。
- 任务 `status` 没有「已认领但未运行」独立状态；`in_progress` 只表示任务被认领/在进行，**不能单独当工作中**。工作态以 `agents.status` 为准。
- `agentTeam.tasks` 无时间戳/历史，多个 `in_progress` 按投影顺序取第一条；无法判断“最新”。

> **2027-01-01 口径修正（v0.5.61，task_mybr2b69dc439b）**：上文「找不到 → 未知」把两种事实混为一谈。
> DSH 的 live Agent 注册表只包含存活 Agent：`dsh-agent/src/index.ts:644-650` 的 `get()` 文档写明
> 「undefined when no live agent has that id」；子 agent 回合结算后
> `dsh-subagent/src/manager.ts:1172,1199,1241,1304` 会 `finishDisposal` → `handle.dispose()` 并从
> `resident` 移除，此时 `agents.get(id) === undefined`。DSH 官方
> `dsh-tool-subagent-control/src/list-agents.ts:21-23` 的 `statusOf` 正是
> `agents.get(id)?.status === 'running' ? 'running' : 'inactive'`，并说明 inactive 是
> 「no turn is executing; it does not indicate task completion, success, or failure」。
> 因此 **get 不到 = 当前没有执行中的回合 = 空闲**，不是未知。修订后的 `working`：
> agents 服务可用时 `working = agents.get(id)?.status === 'running'`（get 返回空 / 返回 idle → false；
> 返回 running → true）；只有无 agents 服务、读取抛错或状态值非法才 `undefined`（状态未知）；
> diagnostic 行不判工作态。`空闲` 仍只表示无执行中回合，不代表完成/成功/失败（「已完成」只用于任务状态）。
> 这正是截图 6 个已结算 continuable subagent 全部显示「状态未知」的原因。

**需要新增的 Host 投影（建议）**

```ts
interface TaskSessionAgentTaskView {
  id: string
  subject: string
  status: 'pending' | 'in_progress' | 'completed'
  ready?: boolean
}
interface TaskSessionAgentView {
  id: string
  name: string                 // Host 确定性展示名：path ?? name ?? label ?? 短 id
  rawName?: string
  label?: string
  path?: string
  mode?: 'continuable' | 'one-shot' | 'external' | 'unknown'
  kind?: 'child' | 'diagnostic'
  teammate: boolean
  working?: boolean            // true=agents.status running；false=非 running；undefined=未知
  tasks?: TaskSessionAgentTaskView[]  // ownerId === id 的非 deleted 任务
}
// TaskView 新增
sessionAgents?: TaskSessionAgentView[]
```

- 数据来源：`listDescendants` 行（保留 name/label/path/mode/kind/parentId/depth）；`agentTeam` 同一 projection 的 tasks；`agents.get(id)?.status`；`teammate` 用现有 `agentTeam.enabled + kind/mode` 口径。
- `ownerName` 可缺省；匹配先 `ownerId === id`；`ownerId` 缺失时仅在 `ownerName` 与该 agent 名称唯一匹配时兜底，不按名字猜测。真实唯一 `in_progress` 样本的 `ownerName` 缺失，说明不能依赖它。
- 刷新：现有 `subagent/catalog`、`team/mode`、`team/task` 覆盖成员/任务变化；`agent/status` 事件是 Cordis 事件，跨 scope 是否投递需实现时验证（或快照/轮询兜底）；`team/mode` 要更新 teammate 标记。
- 新增字段是加法；旧 Host 缺省不破旧 Client；新 Host 旧 Client 忽略。
- `sessionMembers` 仍保留（计数），但每成员明细由 `sessionAgents` 提供；`subagents` 数量仍以现有 `sessionMembers.subagents` 为准，`sessionAgents` 应与之同源、同去重。

**浮窗结构（review 样例：任务板为空）**

```text
[机器人] 智能体                   主会话 · Agent Team
3
────────────────────────────────────
状态             0 工作中 · 3 空闲
────────────────────────────────────
○ adk-beeai                       空闲
  无任务板任务
  委托：调研 ADK / official SDK / BeeAI
○ ms-openai                       空闲
  无任务板任务
  委托：调研微软 / OpenAI Agent A2A
○ lang-crew-platform              空闲
  无任务板任务
  委托：调研 LangGraph / CrewAI / 平台
```

- 真实样例：`subagentCatalog` 3 个名字/标签来自同名任务真实投影；`agentTeam.tasks` 为空（所以每行显示空态 + 创建 label 作为委托说明；label 不是实时任务）。
- **任务板有任务时的多成员样例**（Qwen 真实快照，8 个 teammate 名字/任务标题；working/task 状态为预览夹具）：

```text
[机器人] 智能体                   主会话 · Agent Team
8
────────────────────────────────────
状态      2 工作中 · 6 空闲
任务      2 进行中 · 1 待处理 · 5 已完成
────────────────────────────────────
● scout                             工作中
  进行中 · 迁移盘点：旧 Qwen 能力→C++ 落点 + 网关改接评估
● wire-dev                          工作中
  进行中 · C++ WSS 客户端 qwen_wire（TLS/RFC6455）
○ adapter-dev                       空闲
  已完成 · C++ Qwen Realtime 适配器 + ReplyPermit 控制面
○ service-dev                       空闲
  待处理 · C++ 回环 HTTP 服务 + main + 本地构建
...
```

**行结构 / 状态色 / 排序**

- 行 1：状态图标（6px 圆点）+ `name`（11.5px/600，省略）+ 状态（右侧 10.5px）；行 2：任务文本（10.5px/15px，单行省略，完整值在 `aria-label`）；行 3 可选：`委托：{label}`（仅无任务板任务时，10px/元数据色）。
- 状态色：`working` 实心圆点 + 运行中青 `--dshc-col-running`；`idle` 空心圆环 + 三级文字；未知虚线/灰。任务文本：`进行中` 运行中青；`待处理` 待验收琥珀；`已完成` 已验收绿；`已认领 · 未运行` 中性/警告（不要显示成进行中）。
- 状态口径：`working=true` → `工作中`；`working=false` → `空闲`；`working=undefined` → `状态未知`。**「已完成」只用于任务状态**，不是 agent 状态；agent 可能空闲但还有已完成任务，或空闲且已认领但未运行。用户说的「已完成」由任务行表达，不伪造 `AgentStatus='done'`。
- 任务选择优先级：`in_progress` → `pending` → `completed`；同一优先级取投影顺序第一条，多于一条时任务文本后加 `+N`（或摘要 `任务` 行显示计数）。`in_progress` 且 `working=false` 显示 `已认领 · 未运行`；`working` 未知时保留 `进行中`（任务状态）。
- 空任务：显示 `无任务板任务`；若有 `label`，下一行 `委托：{label}`；无 label 不显示空行。
- 排序：`working` 在前，其次 `idle`，最后未知；组内按 catalog/目录顺序，保持创建顺序；状态变化会重排（预览中 working 在顶部）。
- 成员数多：列表 `max-height:372px`，约 8 行内全显示；超过时竖向滚动（细滚动条）；不提供点击折叠/展开按钮（read-only），滚轮/键盘 ↑↓/PageUp/PageDown 可滚。顶部摘要 `状态`、`任务` 行帮助快速扫。
- `teammate`：全部成员是 teammate 时用 kicker `主会话 · Agent Team`（不逐行重复）；混合时在 teammate 行的状态前加 `teammate` 小标签。`teammate` 是子集，不再加一遍 token/总数。
- 旧 Host 无 `sessionAgents`：浮窗只显示总数 + `teammate` 计数（或 `明细暂不可用`），不编名字/任务；`agents` 缺失时 `working` 未知，不显示实心绿/青点。`diagnostic` 行可显示短 id + `目录不可读`，不伪装名字。
- 中文：`智能体`；`主会话` / `主会话 · Agent Team`；`状态`；`工作中/空闲/状态未知`；`任务`；`进行中/待处理/已完成/已认领 · 未运行/无任务板任务`；`委托`；`+{n}`。
- English: `Agents`; `Main session` / `Main session · Agent Team`; `Status`; `Working/Idle/Unknown`; `Tasks`; `In progress/Pending/Completed/Claimed · not running/No board task`; `Brief`; `+{n}`.

### 3.6 能力 `capability`（第 5 轮改版：来源 → 类型 Icon → 名称）

**出现**：`boardCapabilityBadge(task)` 非 null；所有列。**看板快照当前**只有 `enabledCount/disabledCount/degraded/noSelection/unclosableCount`，**无名称数组**；`TaskRecord.capabilities.enabled` 有 24 个名称。来源：`board.ts:654-676`；`types.ts:265-277`；`BoardPage.tsx:630-652`。

**24 个名称的真实分类（2026-12-30 只读核对当前配置）**

- **MCP · 全局（5）**：`AnySearch`、`context7`、`deepwiki`、`Parallel-Search`、`tavily`。
- **SKILL · 全局（19）**：`as-is-process-investigator`、`assumptions-constraints-log`、`autonomous-investigation`、`constraint-detector`、`deliverable-consistency-check`、`diagram-design`、`evidence-gap-review`、`functional-vs-nonfunctional-splitter`、`intelligence-collection-disciplines`、`pm-plan-roadmap`、`process-model-spec`、`process-modelling-and-improvement`、`requirements-gap-auditor`、`requirements-prioritizer`、`roadmap-planning`、`stack-diagram`、`strategy-analysis`、`to-be-process-designer`、`use-case-specification`。
- **Plugin**：任务无（0）。没有「未知」项。
- 本次任务工作区 `/Users/lzx/Documents/research` 的 `.agents` 为空；19 个 SKILL 都在 `~/.agents/skills/<name>/SKILL.md`，5 个 MCP 在 `~/.agents/mcp.json`；当前无项目级能力命中。
- `Parallel-Search` 的配置键是 `Parallel Search`；面板 `sanitizeServerName` 把空格替换为 `-`（`dsh-capability-settings/lib/mcp/config-file.js:78-84`），会话/工具视图也使用 `Parallel-Search`。
- **重要语义**：以上类型/来源是**当前配置只读核对**的结果，不是 `TaskRecord` 里持久化的字段；任务派发后配置可能漂移。若要保证历史准确，必须新增 `enabledItems` 快照（见 §5）。

**类型 / 来源标签系统**

| 维度 | 真实取值 | 展示标签（中文） | 说明 |
|---|---|---|---|
| 类型 | `skill` | `SKILL` | 技能（文件系统/注入技能） |
| 类型 | `mcp` | `MCP` | MCP server（地址/stdio） |
| 类型 | `tool` | `Plugin` | 面板的 tools 插件单元；DSH 没有 `kind:"plugin"`；`kind:"tool"` 对应 Plugin |
| 来源 | `global` | `全局` | 全局技能目录 / 全局 MCP 配置 |
| 来源 | `project` | `项目` | 工作区 `.agents|.dsh|.claude/skills`、`<项目>/.mcp.json` |
| 来源 | `external` | `外部` | 插件/运行时注入；**Plugin 恒为 external**（tools 无项目注册 scope） |
| 未知 | 缺字段/join 不到 | `未知`（或省略该标签） | 不按名字猜；整行标签都缺时用列表底部一行说明 |

DSH 权威来源：`jev.rank` 返回 `kind:"skill"|"mcp"|"tool"` 与 `source?:"project"|"global"|"external"`（`dsh-capability-settings/lib/types/jev/types.d.ts:182-215`；`lib/jev/rank.js:417-450`；`apply.js:85-87,221,279,316,378-380`）。**真实 scope 是三值而非二值**；用户说的「全局 / 项目」在 24 项中全为全局，Plugin 则不落入二分，必须显示「外部」而不是硬套全局/项目。`computer-use` 是注入 SKILL（`external`），也说明 `external` 不只用于 Plugin。

**类型图标表（12px，优先复用 DSH 能力面板图标）**

| 类型 | 图标 / 来源 | SVG 规格 | 颜色 | 可访问语义 / hover 提示 |
|---|---|---|---|---|
| MCP | Simple Icons 的 MCP 官方标；直接复用 `dsh-capability-settings/lib/client/composer-capability.js:51-55` 的 `EntryMcpIcon` | `viewBox="-2 -2 28 28"`，`fill="currentColor"`，12×12；内联 path 见 `preview-tooltip.js` `TYPE_META.MCP.svg` | `var(--dsw-alias-state-success-primary)`（绿，和 DSH 能力面板 MCP 语义一致） | `role="img"` + `aria-label="类型：MCP"` + `title="类型：MCP"` |
| SKILL | Lucide `book-open`；复用 `composer-capability.js:48-50` 的 `EntrySkillIcon` | `viewBox="0 0 24 24"`，`fill="none"`，`strokeWidth=2.2`，`strokeLinecap/Join=round`，12×12 | `var(--dsw-alias-brand-primary)`（品牌蓝） | `role="img"` + `aria-label="类型：SKILL"` + `title="类型：SKILL"` |
| Plugin | Lucide `wrench`；复用 `composer-capability.js:56-58` 的 `EntryToolIcon`（DSH 的 Tools 域图标；`tool` 即 Plugin） | `viewBox="0 0 24 24"`，`fill="none"`，`strokeWidth=2.2`，`strokeLinecap/Join=round`，12×12 | `#a78bfa`（与 DSH 能力面板 `.skp-dock-tag-plugin` / `.skp-decision-src-plugin` 的紫罗兰一致） | `role="img"` + `aria-label="类型：Plugin"` + `title="类型：Plugin"` |
| 未知 | Lucide `circle-help`（面板没有现成 unknown 标，采用同套 Lucide 线性图标） | `viewBox="0 0 24 24"`，`circle cx=12 cy=12 r=10`，`path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"`，`path d="M12 17h.01"`；`strokeWidth=2.2`，12×12 | `var(--dsw-alias-label-tertiary)` | `role="img"` + `aria-label="类型：未知"` + `title="类型：未知"` |

> 图标本身不带可见文字；颜色只给 12px 图标，名称仍是 `--dsw-alias-label-primary` 的主要可读文本。图标有 `title` 原生 hover 提示（类型名），不额外嵌套一层 tooltip。Plugin 用扳手而不是拼图：DSH 的 Tools 域现有图标就是 Lucide `wrench`，同一域复用最一致；拼图仅是用户建议的可选形状，不是现有体系。

**浮窗结构（06 主图）**

```text
✦ 能力                 [MCP图标] 5  [SKILL图标] 19
24 项
──────────────────────────────────────
[全局]  [MCP图标] AnySearch
[全局]  [MCP图标] context7
[全局]  [MCP图标] deepwiki
[全局]  [MCP图标] Parallel-Search
[全局]  [MCP图标] tavily
[全局]  [SKILL图标] as-is-process-investigator
[全局]  [SKILL图标] assumptions-constraints-log
...                         滚动查看其余 5 项
```

- 主指标 `24 项`；kicker 也是图标计数：`[MCP图标] 5  [SKILL图标] 19`（只列非零类型，图标带类型 aria/title），不再用 `MCP 5 · SKILL 19` 文本；不列「未启用/已启用/状态」行。
- **行序固定为 `{来源} → {类型 ICON} → {名称}`**，全部左对齐、同一行；不再名称在左标签甩右。来源是小胶囊（9.5px，`全局` 中性，`项目` 品牌蓝浅底/蓝字，`外部` 虚线中性，`未知` 虚线），紧跟 12px 类型图标，再跟名称。
- 间距：来源胶囊 → 6px → 类型图标（12×12）→ 6px → 名称；行 `min-height:22px`、`padding:3px 0`、垂直居中；同一列表各行等高（单行）。行间保留极淡分隔线。
- 名称：11.5px/16px、500，`--dsw-alias-label-primary`；**保持一行**，超出用省略号，`title` + 文本本身提供完整名称（读屏可读）；不换行以免 24 行高度参差。对当前 24 个名称，336px 宽度下都能单行显示。若未来出现超长 name，省略号 + hover 原生 title；不把整行撑高。
- 颜色权重：名称 primary；来源胶囊 tertiary/品牌色浅底；类型图标 12px 用 MCP 绿 / SKILL 蓝 / Plugin 紫 / 未知灰；图标不填充大色块、不抢名称。图标是视觉辅助，来源是文字，名称是主读内容。
- 类型顺序：`MCP → SKILL → Plugin → 未知`；同类型内按名称 A→Z（大小写不敏感）。**不做分组标题**：来源/图标已经表达类型与来源；24 行时组头会额外占高度。来源不作为排序键。原 `enabled` 列表顺序不表达优先级，不使用。
- 高度：列表 `max-height:420px`（约 19 行）；超过滚动，保持 336px 宽和固定最大高度；不隐藏总数/类型图标计数。建议细滚动条 + 底部渐隐/滚动提示；键盘焦点在 chip 时仍可用 ↑/↓ / PageUp/PageDown 滚动。预览使用 `--hide-scrollbars`，因此 `06b-capability-scrolled.png` 展示了滚动到底部后的剩余行。
- 混合态（`06c-capability-mixed.png`）：用**真实名称跨来源拼合**展示未在本任务出现的标签组合（非同一真实任务）：

```text
✦ 能力              [MCP图标] 2  [SKILL图标] 3  [Plugin图标] 1
6 项
──────────────────────────────────────
[全局]  [MCP图标] AnySearch
[项目]  [MCP图标] robot-ssh
[全局]  [SKILL图标] autonomous-investigation
[外部]  [SKILL图标] computer-use
[项目]  [SKILL图标] htdot-order-supply
[外部]  [Plugin图标] dsh-commander
```

  名称/来源证据：`AnySearch`（全局 `~/.agents/mcp.json`）、`robot-ssh`（`companion-life-ui/.mcp.json`）、`autonomous-investigation`（全局技能目录）、`computer-use`（注入技能，external）、`htdot-order-supply`（`test/.agents/skills/ht-order-center-skill/SKILL.md` 的 frontmatter name）、`dsh-commander`（`plugin:dsh-commander`，Plugin/external）。这是标签系统示意，不宣称同一任务同时启用这 6 项。

**数据字段与缺口（关键）**

- 现有 `TaskRecord.capabilities.enabled: string[]` 只有名称；`dispatch/capability.ts:245-247` 的 `submitted` / `apiPlan` 丢弃了 rank 的 `kind`（当前 `RankItemLike` 甚至没声明 `source`），`schema.ts:270-296` 没有 kind/source；`capabilitySummary()` 也只给计数（`capability.ts:331-360`）。因此 **06 的 24 个标签只能通过当前配置核对，不能从任务记录精确还原**。
- 推荐新增持久化快照（additive）：`CapabilityPlan.enabledItems?: CapabilityEnabledItem[]`，在 `runAutoCapability` 选中项时落库：

```ts
interface CapabilityEnabledItem {
  id: string              // rank item.id（cap_…）
  name: string            // rank item.name（MCP 为净化后的 serverName）
  kind: 'skill' | 'mcp' | 'tool'   // tool = Plugin
  source?: 'project' | 'global' | 'external'
  origin?: 'bundled' | 'plugin' | 'preset'
  channel?: string
  hostInjected?: boolean
  toolCount?: number
}
// CapabilityPlan.enabledItems?: CapabilityEnabledItem[]
```

  同时加入 `capabilitySummary` / `TaskView.capability`（名称、计数、items 一次下发），避免每卡 detail 请求。旧数据 `enabledItems` 缺省 → 仍可显示 `enabled` 名称，但**不显示假标签**；可回退按需读取 `GET /commander/tasks/:id` 的 `capabilities.enabled`（无标签）或只读 join：
  - `capabilityPanel.skills.sessionList(cwd, sessionId)` → `source`（`project-*`/`user-*`/`external`）；
  - `capabilityPanel.mcp.list(cwd, sessionId)` → `scope`（`global`/`project`）及 runtime `external`；
  - `capabilityPanel.tools.list({sessionId})` → `unit/kind/origin`（tools 恒 external）。
  - 只能作为旧任务/演示的降级；配置漂移、同名跨域、`Parallel Search`→`Parallel-Search` 都可能 join 错；查不到 → 未知/省略标签，绝不按名字猜。
- **Plugin 没有项目 scope**：tools 单元只有全局工具注册；rank 对 tool 恒 `source:"external"`、`origin:"plugin"`。所以 Plugin 行显示 `[外部] [wrench] dsh-commander`，不写 `[全局]`/`[项目]`。若产品坚持二分 scope，需要产品确认把「外部」合并到哪一类，或改数据模型——本规格不建议伪造。
- 旧 Host 无 `enabledItems`：仅名称列表（无类型图标/来源胶囊）+ 一行 `类型与来源暂不可用`；若单个 `kind` 缺失，该行用 unknown help 图标（aria `类型：未知`）；若单个 `source` 缺失，该行来源胶囊显示 `未知`；不要显示不存在的类别。整表无标签时不刷 24 个未知图标。
- `enabled=[]` / `noSelection` / degraded 沿用第 3 轮空态文案；不显示假名称；没有名称时也不显示标签。
- 文案：`能力`；来源文字 `全局`/`项目`/`外部`/`未知`；类型图标语义 `类型：MCP` / `类型：SKILL` / `类型：Plugin` / `类型：未知`；`类型与来源暂不可用`。English: `Capabilities`; `Global`/`Project`/`External`/`Unknown`; icon semantics `Type: MCP` etc.; `Types and sources unavailable`.

### 3.7 优先级 `priority`

保持第 1 轮规格：所有卡片恒显示；缺省/未知按 normal P2；没有 `priorityReason` 字段，不显示原因。

```text
优先级                              P2
P2
────────────────────────────────────
含义      普通
档位      P0 紧急 > P1 高 > P2 普通 > P3 低
```

- 中文：`优先级`；`含义/档位/来源`；`普通`；`P0 紧急 > P1 高 > P2 普通 > P3 低`；缺省 `未设置 · 按 P2 显示`。
- English: `Priority`; `Meaning/Scale/Source`; `Normal`; `P0 Urgent > P1 High > P2 Normal > P3 Low`; `Not set · shown as P2`.

### 3.8 验收证据 `verdict`（本轮暂不做）

- **chip 保留**：仍按现有 review 逻辑显示 `7/7` / `缺 n 项` / `部分交付` / `无验收项`；`reportPending` 时仍无 chip；点击仍打开详情。
- **本轮不提供悬停浮窗**：不设置 `role="tooltip"` / `aria-describedby`，不设计字段行、文案、状态变体、历史轮 `reportOutcome` 口径。预览交付删除 `08-verdict.png`，README 不再推荐 verdict 图。
- 后续再提需求时重新设计；不要使用 `conclusionTags` 或 `reportSummary` 替代 verdict 理由。

---

## 4. 交互与视觉建议

- 触发对象：仅 7 类 chip；verdict 不做悬停。悬停整卡不触发。
- 时序：hover 350ms；focus 0ms；离开 120ms；相邻 chip 热切换 80ms；同一时刻只有一个。Esc 关闭并保留焦点；滚动/resize 重新定位，chip 出 DOM/视口则关闭。
- Placement：主推下方（预览证明上方会盖住本卡标题）；上方优先对照保留在 `00b`。浮窗不遮住触发 chip；视口 12px 边距；超过则翻转/夹取。实现时可按规格选择上方，但本预览采用下方。
- 宽：紧凑 288px；列表 336px；`max-width: calc(100vw - 24px)`；视口窄时收缩。固定定位 portal 挂在 BoardPage 根节点，避免被列滚动容器裁剪；z-index 与 WorkTimeline 同层（35），不能高于详情遮罩（40）。
- 颜色：沿用主题 token；智能体状态色见 §3.5；Token 用警告色；能力/上下文/verdict 视觉遵循 chip 原色（verdict 不再有浮窗）。
- 列表滚动：见 §2.3；不把列表做成点击展开，保持只读；滚动条/底部渐隐提示还有内容。
- 可访问性：`role="tooltip"`；`aria-describedby` 仅打开时设置；`aria-label` 语义摘要 + 精确 token 值；不 `aria-live`；Esc 关闭；键盘聚焦触发；列表滚动键见 §2.3。
- 实时更新：running 时长每秒更新、SSE 更新 token/状态时，保持当前浮窗打开原地更新；`tabular-nums` 防抖。Deep-link 不使用。
- 触屏：不模拟 hover；点击仍走既有打开详情。

---

## 5. 实现交接与字段缺口

### 5.1 需要新增的 Host 投影（本轮只写规格，不实现）

| 浮窗 | 需要的数据 | 最小新增投影 | 来源 / 当前状态 |
|---|---|---|---|
| Token | 每个后代的当前轮 token | `TaskRoundRuntime.roundTokensByAgent?: {sessionId,tokens?,missing}[]` | Host 内部 `state.descendants` Map 已有；`viewOf()` / `TaskRoundRuntime` 未输出；DSH 无现成 per-agent 投影 |
| 智能体 | 每成员名称、工作态、任务、teammate | `TaskView.sessionAgents?: TaskSessionAgentView[]` | `listDescendants` name/label/path 被 `parseDescendantRows` 丢弃；`agents.get(id)?.status` 未读；`agentTeam.tasks` 被 `teamEnabledFromProjectionRead` 丢弃 |
| 能力 | 名称 + 类型 Icon + 来源 | `CapabilityPlan.enabledItems?: CapabilityEnabledItem[]`（含 `id,name,kind,source,origin?`，随任务持久化）；摘要/DTO 同步下发；旧任务按需 detail/只读 join | `TaskRecord.capabilities.enabled` 只有名称；`capabilitySummary()` / snapshot 只保留计数；`GET /commander/tasks/:id` 有 `enabled` 名称但无 kind/source |
| 验收证据 | — | **不新增** | 本轮不做悬停 |

- 不改 DSH、不新增表/路由；需在 Commander `TaskRecord.capabilities`（`CapabilityPlan`）加可选 `enabledItems` 快照（现有 extra_json 的一部分，additive，旧记录缺省回退）。
- `sessionAgents` 与 `roundTokensByAgent` 的关联键是 `sessionId`；主会话不在 token 数组中，主会话用量仍用 `roundTokens`。
- 需要保留 `subagents.listDescendants()` 的 `name/path/label/mode` 与 `agentTeam` 的 `tasks`；`session-members.ts` 现有 `parseDescendantRows` 只保留 `id/kind/mode`（`:35-54`），`teamEnabledFromProjectionRead` 只读 enabled（`:73-80`）；`task-runtime.ts` 仅取 id（`:445-470`）。
- `agent/status` 事件跨 scope 投递需实现验证；至少快照读取 `agents.get`，事件缺失时由刷新兜底。Team 任务变化已有 `team/task` 事件；`team/mode` 需刷新 teammate 标记。
- Token 实时：`session/event` 的 `assistant/message|assistant/attempt|llm/retry-started` 已在 `RUNTIME_EVENT_TYPES`；`subagent/catalog` 已触发重枚举，把行元数据带进 `state.descendants` 即可；`team/mode` 目前不在 runtime 事件集，需补或复用 tracker。

### 5.2 DSH 数据源（证据）

- `task-runtime.ts:96-98,234-244,492-538`：内部按后代 id 的 `descendants` Map 与 aggregate；`:36-74` 对外无分项。
- `task-runtime.ts:165-176,246-292`：token fold = input + cacheRead + cacheWrite + output；同 turn+step 替换、retry 清槽、过滤 fork 继承前缀；`roundStartAt` 当前轮。
- `session-members.ts:35-54,73-80,180-203`：现有只保留 id/kind/mode，只读 agentTeam.enabled。
- `app.asar/dsh/node_modules/@deepseek-ai/dsh-subagent/src/list-children.ts:18-24,117-140`：`name?/label?/path?/mode/activity`；`activity` 不等于回合运行。
- `app.asar/dsh/node_modules/@deepseek-ai/dsh-tool-subagent-control/src/list-agents.ts:22-36`：官方 `list_agents` 用 `agents.get(id)?.status === 'running'`。
- `app.asar/dsh/node_modules/@deepseek-ai/dsh-agent/src/runtime-types.ts:130-136`：`AgentStatus = 'idle' | 'running'`。
- `app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-team/src/types.ts:61-103`：`TeamTaskView`；`projection.ts:175-181` 过滤 deleted；`task-board.ts:153-155` claim 写 ownerId。
- `app.asar/dsh/node_modules/@deepseek-ai/dsh-token-meter/src/projection.ts:15-21,70-74`；`usage-projection.ts:111-144`：`tokenUsage` 是**全会话累计**，不是本轮；`better-sidebar` 类型 `lib/types/shared/context-types.d.ts:588-603` 同口径。不要用它做本轮分项。
- 真实数据：
  - `docs/validation/task-card-round-tokens-total-2026-12-29/evidence/real-data-check.json:13,18-19,32,43,54`（主 38,192,989；后代 2,992,513 / 3,929,184 / 9,096,261；合计 54,210,947）。
  - 同名任务 `task_my8fvmqvb03122` 只读 store：`capabilities.enabled` 24 个名称、`disabledCount=161`、`unclosableCount=4`；`agentTeam.enabled=true, tasks=[]`；`subagentCatalog` 3 个名称/label（`adk-beeai` / `ms-openai` / `lang-crew-platform`）。
  - Qwen Agent Team 真实样例（只读 projection cache `session-1843ed56-eafc-4989-b3dc-32db6e6805d6.json`）：8 个 named teammate 与 14 条真实任务；预览只取 8 个名字与任务标题，working/状态为夹具。
- `task_mxou33ls1c8c1c` 真实 14 个 teammate 名字（`docs/validation/task-card-session-members-2026-12-29/REPORT.md:37-38`）可用于“很多成员”滚动验收；当前没有 per-agent 本轮 token 的现成投影。
- 能力标签来源（`dsh-capability-settings` 1.22.3 只读）：`lib/jev/rank.js:417-450` 的 `kind/source`；`lib/jev/apply.js:85-87,221,279,316,378-380,398` 的 `skill/mcp/tool` 与 `project/global/external` 映射；`lib/types/jev/types.d.ts:182-215`；`lib/types/mcp/types.d.ts:69-106`；`lib/types/skills/types.d.ts:74-92`；`lib/mcp/config-file.js:78-84`（`Parallel Search`→`Parallel-Search`）；`lib/remote.js:42-47,77-78,143-151,182-184` 的 `skills.sessionList/mcp.list/tools.list/jev.rank`。24 项的当前配置证据：`~/.agents/skills/<name>`（19）与 `~/.agents/mcp.json`（5）；`/Users/lzx/Documents/research/.agents` 为空；项目 `.mcp.json` 不存在。

### 5.3 待确认

1. **能力标签的持久化与语义**：推荐在派发时把 rank 的 `kind/source` 随 `enabledItems` 快照落库；否则 06 的 24 项只能靠当前配置回查，历史配置漂移后无法保证准确。旧任务无快照时可只显示名称/不显示标签，或只读 join 当前面板（有漂移风险）。同时 `enabled` 是派发时选中/提交记录，不是会话实时全量；文案按任务记录语义。
2. **Scope 三值**：DSH 真实来源有 `global/project/external`；Plugin/tool 恒为 `external` 且没有项目注册 scope。用户反馈的「全局/项目」二值需要产品确认是否接受第三标签「外部」（本规格建议必须保留，不硬塞全局/项目）。
3. **能力排序/分组**：本规格按 `MCP → SKILL → Plugin → 未知`、同类型按名称排序，不设组头；若要按类型分组（组头+计数）或按来源排序，需产品确认。
4. **Agent 名称/工作态/任务**：新 `sessionAgents` 字段与 `agent/status` 刷新时机；非 Team subagent 无任务板任务，只能显示 `无任务板任务` + 创建 label；是否接受。
5. **同一 agent 多任务**：`agentTeam.tasks` 无时间戳；本规格按投影顺序取首条 + `+N`。若需“最新任务”，需 DSH 补时间戳/任务顺序契约。
6. **Token 分项范围**：`runtime.roundTokensByAgent` 仅 running 当前轮可给；review/blocked/done 当前没有 token chip，如未来要在这些状态显示历史分项，需另设计 session 级 tracker/缓存（日志成本 N 个后代）。
7. **placement**：预览主推下方、00b 上方对照；是否把 meta chip 默认改为下方仍需确认。
8. **验收证据**：本轮不做悬停；后续再提需求。

### 5.4 验收口径（实现时）

- 7 类浮窗内容与 §3 一致；verdict chip 保留但无任何悬停触发/浮窗 DOM。
- Token：chip 与浮窗全部 M/B；无长串原数；有子 agent 时列出每个名称与分项、主会话、子合计、总计；缺失显 `—`/`≥`；无分项时回退不造假。
- 智能体：名称、工作中/空闲/未知、任务状态、ownerId 归属正确；空任务显示空态+委托；>8 列表滚动；非 Team/旧 Host 降级。
- 能力：一行一个，顺序 `{来源} → {类型 Icon} → {名称}`；类型图标带 MCP/SKILL/Plugin/未知语义，来源为文字胶囊；无「未启用/已启用/状态」行；24 项样例为 5 MCP + 19 SKILL 全部全局、0 Plugin；无标签数据时回退，不按名字猜测。
- 只读、Esc、hover/focus、单浮窗、placement、滚动、无双重 title；中文/英文无漏 key。
- 生产源码/样式/i18n/测试不变（本轮只改 `docs/design/`）。

---

## 6. 结论关键词

`来源 → 类型Icon → 名称` · `MCP/SKILL/Plugin 图标` · `全局/项目/外部` · `enabledItems 快照` · `Token/Agents 不变`
