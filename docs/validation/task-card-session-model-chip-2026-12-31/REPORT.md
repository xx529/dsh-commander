# 任务卡元信息新增「会话模型 + 思考强度」chip（v0.5.58）

- 日期：2026-12-31（Asia/Shanghai）
- 任务卡：`task_myb1xh8o432ea8` · 第 1 轮
- 基线：`89a1ef4`（v0.5.57 文档）／`e341c45`（v0.5.57 实现）
- 本机环境：DSH desktop runtime **0.3.0-rc.5**（`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/package.json`）、已装 `dsh-commander 0.5.57`
- 性质：生产实现 + 单测 / 集成 / client harness + 构建 + 发版 + desktop profile 安装（安装返回 `restart-required`；**未自动重启 DSH**）

## 0. 结论先行

1. **数据源真实且 additive**：新增 Host 投影 `TaskView.sessionModel = { provider, providerName?, model, reasoningEffort? }`，来自 DSH 0.3.0-rc.5 已注册的 **`modelSelection` 投影视图** `{ lastUsed, next }`（每个 selection 为 `{ provider, model, reasoningEffort? } | null`），取 `next`（= `pending ?? lastUsed`，与 DSH 模型选择器 UI 的「当前选择」同口径）；`providerName` 来自 `ctx.llm.listProviders()` 的 `{ id, name }`，拿不到只回退 provider id。**旧 Host / 投影未注册 / 投影为 null / 没有主会话 / model 为空 → 字段缺省、不显示 chip，不造假。**
2. **Client 新增第 8 个可悬停 chip（`data-metric="model"`）**：位于「能力」之后、「优先级」之前（`… capability → model → priority → verdict`）；CPU 微芯片线性图标；文案 **`deepseek-flash · 高`**（zh）／**`deepseek-flash · High`**（en）。模型 id 可 `ellipsis` 截断（完整值在 aria-label 与浮窗），思考强度不截断；窄卡不撑破卡片（Chrome 实测 `chip.right ≤ card.right`）。
3. **悬停浮窗 288px**，完全复用现有 7 类的 `MetricTooltip` 交互（hover 350ms / focus 0ms / 离开 120ms / 热切换 80ms / Esc 保留 chip 焦点 / 单浮窗 / `aria-describedby` / `role="tooltip"` / 翻转与夹取 / resize·scroll 重定位 / 触屏抑制 / 每秒计时不适用）。内容：标题 **会话模型**、kicker **当前会话**、hero 模型 id，3 行 **供应商 → 模型 → 思考强度**；providers 值优先 `providerName`（真实例 `tokfans` → `tokfans-deepseek`），缺省回退 provider id。
4. **思考强度缺省 = adapter 默认**（DSH 语义 `omission follows adapter defaults`）：显示 **默认 / Default**，不猜具体档位；常见档位本地化（off/minimal/low/medium/high/xhigh/max → 关闭/极低/低/中/高/极高/最大；En Off/Minimal/Low/Medium/High/Extra high/Max）；未知 id 原样显示（如 `custom-tier`）。
5. **未动既有 7 类浮窗的内容与行为**（`board-metric-tooltip.mjs` 原 105/105 仍通过），**验收证据 chip 仍不悬停**（单测 + harness 均断言）；`MetricTooltip` 本体无改动。
6. **验证**：typecheck PASS；全量单测 / 集成 / client **1533/1533 PASS**；build（host/client/window）PASS；verify-bundle `ok: true`；新增 `board-session-model.mjs` **39/39**、原 `board-metric-tooltip.mjs` **105/105**；全量 client harness **50 脚本 PASS**（Node 24.21.0）；Chrome 实测与截图见 §5/§6。
7. **发布/安装**：`v0.5.58`，release 资产、SHA 与 desktop profile 安装核对见 `docs/validation/release-v0.5.58-2026-12-31/REPORT.md`。安装返回 `restart-required` → **需要用户手动完全退出并重开 DSH 后才在 live 生效**（未重启、未改 live 运行中进程）。

## 1. 真实字段来源（DSH 0.3.0-rc.5 实读）

源码来自本机 `app.asar` 内 `dsh/node_modules/@deepseek-ai/*`（解包只读到 `/tmp/dsh-asar/`，未改 app）；原文摘录见 `evidence/dsh-source-refs.txt`。

| 事实 | 来源（0.3.0-rc.5） |
|---|---|
| `modelSelection` 投影 key = `modelSelection`、`stateVersion: 3` | `@deepseek-ai/dsh-agent/src/model-selection.ts:75-76`（`modelSelectionProjectionDefinition`） |
| 落库状态 `{ lastUsed, pending }`，对外 wire 视图 `{ lastUsed, next = pending ?? lastUsed }` | 同文件 `:82-91` |
| 选择形状 `{ provider: string(min1), model: string(min1), reasoningEffort?: string(min1) } \| null` | 同文件 `:70-74`（`selectionSchema`） |
| request/header 的 `reasoningEffort` 若由 adapter 默认则省略（`adapterDefaults?.reasoningEffort === true`） | 同文件 `:62-64`（`selectionOfHeader`） |
| DSH 选择器「当前选择」= `projected.next ?? defaultSelection` | `@deepseek-ai/dsh-client-ui-model-selection/src/client/directory.ts:173,191` |
| 投影读取面：live `getProjections(session, keys)`；冷缓存 `getProjectionsFromCache(header, keys)`；均返 `{ values: {...} }` | `@deepseek-ai/dsh-session-projection/src/index.ts:562,650` |
| provider 展示名：`LlmProviderInfo { id, name }`，`ctx.llm.listProviders()` 同步返回内存注册表 | `@deepseek-ai/dsh-llm/src/types.ts:232-238`、`src/index.ts:466-470` |
| DSH 桌面 runtime 版本 = `0.3.0-rc.5` | asar 内 `dsh/package.json` |

**本机真实投影数据探查**（只读 `~/.dsh/storages/session_projcache/sessions/*.json`，统计见 `evidence/live-projcache-probe.json`）：

- 扫描 1277 份缓存，1199 份有 `modelSelection` 行；其中 **83 份为 null 选择**（`lastUsed/pending` 皆 null → 我们不出 chip，验证「无数据时降级」是现实场景）；1116 份有当前选择。
- provider：`tokfans` 1106、`deepseek-official` 5、`claude-code` 3、`lumintoken` 1、`shaojuan` 1。
- model：`deepseek-flash` 1109、`deepseek-v4.1-flash-1214` 3、`opus` 3、`gpt-5.6-sol` 1。
- reasoningEffort：缺省 571、`high` 521、`low` 24。
- 真实样例（脱敏、无内容）：`... `{"ver":3,"seq":926,"val":{"lastUsed":{"provider":"tokfans","model":"deepseek-flash"},"pending":null}}``（文件 `8298474d-…json`）→ 视图 `next` 为同一 selection，`reasoningEffort` 缺省 → chip **`deepseek-flash · 默认`**、浮窗 `供应商 tokfans-deepseek / 模型 deepseek-flash / 思考强度 默认`。（`tokfans` → `tokfans-deepseek` 的展示名来自本机 profile 的 `tokfans.displayName`，即 `ctx.llm.listProviders()` 的 `name`。）

> 说明：Host 只读**投影**，不打开会话日志、不调用 LLM/网络。provider 展示名只读 `ctx.llm.listProviders()` 同步内存元数据（失败/缺失只丢展示名，保留 id）。`reasoningEffort` 缺省不补默认档位，UI 文案表达「默认」。

## 2. 改动文件

**Host**（additive；旧 Host 无该字段，Client 自动不显示）
- `packages/dsh-commander/src/host/query/session-model.ts`（新增）：`TaskSessionModel`、`sessionModelFromProjectionRead()`（取 `modelSelection.next`，兜底 `lastUsed`；校验 provider/model 非空；`reasoningEffort` 原样透传）、`createSessionModelTracker()`（live `sessions.get` → `getProjections`；冷会话 `sessionQuery.listSessions` header → `getProjectionsFromCache`；`ctx.llm.listProviders()` → providerName；订阅 `session/event` 的 `model/selection` 与 `request/header`，只有值变化才回调；dispose 幂等）。
- `packages/dsh-commander/src/host/api/state.ts`：`TaskView.sessionModel?` 字段；`buildTaskView` 透传；`SnapshotDeps.sessionModel`；`buildSnapshot` 对全部带 `primarySessionId` 的活跃任务批量 refresh（失败缺省、不抛）。
- `packages/dsh-commander/src/host/index.ts`：创建 tracker、`emitTaskChange` 附带 `sessionModel`、`onModelChange` 重推该主会话下所有任务（含非 running）、传入 API。
- `packages/dsh-commander/src/host/api/server.ts`、`src/host/api/routes/handlers.ts`：`ApiDeps.sessionModel` + `snapshotOf` 传入。

**Client**
- `packages/dsh-commander/src/client/types.ts`：`TaskSessionModelView`、`TaskView.sessionModel?`。
- `packages/dsh-commander/src/client/metric-tooltip.ts`：`MetricTooltipKind` 增加 `model`（`METRIC_TOOLTIP_KINDS` 8 类）；`MetricTooltipSource.sessionModel`；`reasoningEffortLabel()`、`modelChipValue()`、`modelProviderLabel()`、`buildModel()`；`buildMetricTooltipContent` 增加 `case 'model'`。
- `packages/dsh-commander/src/client/BoardPage.tsx`：`BoardMetricIcon` 加 `model`（CPU 线性图标）；`BoardCardMetrics` 新增 `sessionModel` prop 并在 priority 之前插入 model chip（`tipKey`/`tipSource` 同套注册，`aria-label` 语义摘要）；调用处 `sessionModel={isPrimarySession ? task.sessionModel : undefined}`。
- `packages/dsh-commander/src/client/styles.ts`：model chip accent（label-secondary）/ 可截断结构（`.dshc-model-chip-model` ellipsis、`.dshc-model-chip-effort` flex:none）/ `max-width:100%`；浮窗 model 图标色。
- `packages/dsh-commander/src/client/locales.ts`：zh/en 各 13 个 `board.metricTip.model.*` + `board.metricTip.chip.model`（kicker/供应商/模型/思考强度/默认与档位/aria 摘要）。

**测试 / harness**
- `packages/dsh-commander/tests/unit/task-session-model.test.ts`（新增）：投影解析（next/lastUsed/非法）、live+冷缓存+provider 名称、缺失服务降级、事件驱动刷新与仅变化回调、dispose。
- `packages/dsh-commander/tests/integration/session-model-host.test.ts`（新增）：snapshot 各活跃状态（draft/queued/running/blocked/review/done）都带 sessionModel；SSE `model/selection` 后 `task.updated` 带新值；无 `sessionProjections` 降级；投影 null → 不输出。
- `packages/dsh-commander/tests/client/metric-tooltip.test.ts`：新增 3 条 model 单测（zh/en 文案与行、providerName 回退/默认档位/未知档位、缺模型隐藏）。
- `packages/dsh-commander/tests/client/harness/board-session-model.mjs`（新增，39 checks）：真实 `lib/client.js` + jsdom + Chrome 几何/截图（交互时序、热切换、Esc、SSE 热更新、旧 Host、空模型、英文、浅/深色、窄宽截断）。
- `packages/dsh-commander/tests/client/harness/run-harness.mjs`：把 `board-session-model.mjs` 加入全量清单（49 → 50 脚本）。

**版本 / 文档**
- `packages/dsh-commander/package.json`：`0.5.58`；`CHANGELOG.md` 0.5.58 条目；本报告 + `docs/validation/release-v0.5.58-2026-12-31/REPORT.md`。
- 设计依据沿用 `docs/design/task-card-metric-tooltips-2026-12-30.md`（§2 共用规格、§3 逐 chip 规格；本轮新增 §3.8 模型）。

## 3. 最终文案与布局

**chip（`data-metric="model"`，CPU icon，同排同 tint 胶囊样式）**

| 场景 | zh | English |
|---|---|---|
| 有模型 + 强度 | `deepseek-flash · 高` | `deepseek-flash · High` |
| 强度缺省（adapter 默认） | `deepseek-flash · 默认` | `deepseek-flash · Default` |
| 未知强度 id | `custom-tier` 原样 | 同左 |
| 长模型 id | `.dshc-model-chip-model` 单行 ellipsis；强度不被截断 | 同左 |
| aria-label | `会话模型 deepseek-flash · 思考强度 高` | `Session model deepseek-flash · reasoning effort High` |
| 无 sessionModel / model 为空 | 不渲染 chip（其余 chip 不变） | 同左 |

顺序：`duration → steps → tokens → context → agents → capability → model → priority → verdict`（verdict 仍仅在 review 列、仍是 button、无 tabIndex/title/tipKey/hover）。

**悬停浮窗（288px，紧凑浮窗）**

```
[CPU] 会话模型                       当前会话
deepseek-flash
────────────────────────────────────
供应商                tokfans-deepseek
模型                  deepseek-flash
思考强度              高
```

- English：`Session model / Current session / deepseek-flash / Provider / Model / Reasoning`（值 `tokfans-deepseek / deepseek-flash / High`）。
- 供应商值 = `providerName ?? provider`（没有 providerName 的真实数据如 `deepseek-official` 就显示 `deepseek-official`；`provider` 为空时不渲染供应商行）；无额外解释性长句、无按钮/链接、无原生 title。
- 交互/无障碍全部复用现有 `MetricTooltip`：hover 350ms / focus 0ms / 离开 120ms / 热切换 80ms / 单浮窗 / Esc 关闭并保留 chip 焦点 / `aria-describedby` 仅在打开时设置 / `role="tooltip"` / 无 aria-live / 下方 gap 8px + 视口 12px 边距 / 放不下翻转上方 / 水平夹取 / resize·scroll 重定位 / 触屏不触发。
- **未改任何既有 7 类浮窗内容**：`metric-tooltip.ts` 只在末尾新增 model 分支与辅助函数；`MetricTooltip.tsx` 0 改动；`BoardPage.tsx` 既有 7 类 chip JSX 未动（只在 priority 之前追加 model 块）。`board-metric-tooltip.mjs` 105/105 回归通过。

## 4. 场景与降级

| 场景 | 行为 |
|---|---|
| running 当前轮 | `TaskView.sessionModel` 由快照/SSE 下发；当前轮 / 主会话显示 |
| review / done（board 活跃卡） | 主会话且当前轮 → 显示；历史轮 `isPrimarySession=false` → 全部 metrics 照旧但**不显示 model chip**（不把当前会话模型冒充历史轮） |
| archived | 归档面板是独立紧凑卡（`ArchivePane`），本来就没有元信息 chip 行 → 不加 chip（本任务只改「元信息行」）；Host 对 archived 不在 `/commander/state` 活跃快照内，未另造投影 |
| queued / draft 且已有 model 选择（新会话 `model/selection`） | 有 `sessionModel` 就显示（与上下文/能力同类：有数据即可） |
| 旧任务 / 无 session / 无 `primarySessionId` | `sessionModel` 缺省 → 纯不显示，不占位、不出现 — 或假值 |
| 投影为 `{lastUsed:null,next:null}` / 未注册 `modelSelection` / 无 `sessionProjections` 服务 | 字段缺省 → 不显示（本机 83 份 null 投影是真实场景） |
| `providerName` 缺失 / `llm` 不可用 | 浮窗回退 provider id；仍能显示模型/强度 |
| `reasoningEffort` 缺省 | 显示「默认 / Default」，不猜具体档位（DSH 语义：adapter 默认） |
| 未知 reasoningEffort id | 原样显示，不伪造本地化档位 |
| `model` 为空/纯空白 | `modelChipValue` 返回 null → 不渲染 chip、不注册浮窗 |
| session 切换 / SSE 刷新 | Host 订阅 `session/event` 的 `model/selection`、`request/header` → tracker refresh → 值变化触发 `onModelChange` → 重推该会话绑定任务整行 `task.updated`；Client 原地更新 chip 与已打开浮窗；移除 `sessionModel` → chip 消失、浮窗关闭（harness 已测） |

## 5. 验证记录

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test`（unit + integration + client） | **1533/1533 PASS**（含新增 unit 4 + integration 3 + client 3；无失败） |
| `pnpm --filter dsh-commander build`（host + client + window） | PASS |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`（sizeBytes 1,460,633） |
| 新 harness `board-session-model.mjs`（真实 `lib/client.js` + jsdom，Node 24.21.0） | **39/39 PASS**，6 张 PNG 到 `tests/artifacts/board-session-model/shots/`（已复制 `evidence/`） |
| 既有 `board-metric-tooltip.mjs` 回归（7 类浮窗原样） | **105/105 PASS**（23 张截图） |
| 全量 client harness（`run-harness.mjs` 清单 50 脚本；Node 24.21.0；逐个执行） | **50/50 PASS**，0 FAIL（`/tmp/harness-loop.log`） |
| 产出证据 | `evidence/harness-result.json`（39 checks + Chrome geometry）、`evidence/live-projcache-probe.json`、`evidence/dsh-source-refs.txt`、6 张截图 |

> 说明：全量 harness 在本次环境用 `bash` 循环逐个执行清单脚本（同 `run-harness.mjs` 的参数/环境）；`run-harness.mjs` 的父进程 `spawnSync` 在本会话 Node 环境下会让 `smoke.mjs` 在 59/59 输出后不退出（与本次改动无关的 Node harness 进程问题，单独直接执行 smoke 立即 exit 0），故用等价循环取得全量证据；清单本身已加入 `board-session-model.mjs`。

**Chrome 实测（真实 layout，来自 `evidence/harness-result.json`）**
- zh model 浮窗 **288px** 宽；英文同样 288px；圆角 12px / z-index 35 / 下方 gap 8px / 视口 12px 内。
- zh chip `deepseek-flash·高`：`chip.right(523.53) ≤ card.right(563.80)`，无 chip 溢出；长模型自定义卡：`chip.right(1397.98) ≤ card.right(1410.98)`，模型文本 `clipped=true`（ellipsis 生效，不撑破卡片）。
- 浅色主题背景 `rgb(242,244,247)`、文字深色；与深色 `rgb(36,40,46)` 不同（走主题 token）。
- 浮窗文本去空白后 = `会话模型当前会话deepseek-flash供应商tokfans-deepseek模型deepseek-flash思考强度高`。

**jsdom 交互/内容断言（39 checks 分为）**：chip 文案/位置/无 title/tabIndex/aria；focus 0ms 打开；单浮窗 + aria-describedby + role=tooltip；标题/kicker/hero/3 行；只读无 button/link/aria-live；Esc 保留焦点；priority→model 热切换（80ms）单浮窗；hover 350ms 延迟/离开 120ms；无 providerName 回退 id、无 effort=默认；未知 effort 原样；长模型可截断且 aria 保留完整名；旧 Host/空模型无 chip 且其它 chip 不变；SSE 热更新 chip + 已开浮窗 + 移除关闭；English 文案；verdict 聚焦/悬浮不打开浮窗。

## 6. 关键截图（`evidence/`）

| 文件 | 内容 |
|---|---|
| `zh-model.png` | 中文深色：chip `deepseek-flash · 高` + 288px 浮窗（供应商 tokfans-deepseek / 模型 / 思考强度 高） |
| `en-model.png` | English 深色：`deepseek-flash · High`；`Session model / Current session / Provider tokfans-deepseek / Model / Reasoning High` |
| `light-model.png` | 浅色主题同内容（token 自适应可读） |
| `zh-model-default.png` | 无 providerName + 无 effort：`deepseek-v4.1-flash-1214 · 默认`；浮窗 `deepseek-official / … / 默认` |
| `zh-model-custom.png` | 未知 effort `custom-tier` 原样 + 长模型名 + providerName `Custom Gateway` |
| `overview-dark-model.png` | 看板总览：running/review/done 各状态卡上的 model chip 与旧 Host 卡无 chip 对照 |

## 7. 未覆盖 / 待确认

- **live Desktop 实机 UI 走查**：本次未重启 DSH（安装返回 `restart-required`）；需用户手动完全退出并重开 DSH 后在 live 看板悬停新 chip 复验（本报告的 Chrome 截图来自真实 `lib/client.js` 渲染，不是 live 窗口截图）。
- **archived 归档面板**：其卡片本来无元信息行与 chip；本轮未向 ArchivePane 添加 chip（不属「元信息行」范围）。如需要归档卡也显示，需另立需求。
- **review 历史轮**：按现有 `isPrimarySession` 约束，历史轮不显示 model chip（避免用当前会话模型冒充历史轮）；如需历史轮各自模型，需要 Host 按 round/session 投影历史选择（本轮未取）。
- **真实「模型切换中」pending 与运行中 lastUsed 的瞬时差异**：取 `next = pending ?? lastUsed` 与 DSH 选择器一致；live 只在 harness 用例与投影数据探针中验证，未在真实 desktop UI 触发切换后观察（待重启后复验）。
- **未知 effort 的展示**：原样 id（如 `custom-tier`）而非 DSH 目录里的 provider-authored name；未接 `llm.listModels()`（网络/异步，Host 不读）。
- **`tokfans-deepseek` 展示名**来自 `ctx.llm.listProviders()` 的 `name`（本机 profile 的 displayName）；未单独验证 provider 未注册时（如 provider 已从 catalog 移除）的表现——此时按实现回退 provider id，单测覆盖了 `llm` 不可用/缺失的路径。

## 8. 结论关键词

`真实投影 modelSelection` · `第八枚悬停 chip` · `供应商 providerName 浮窗` · `模型·强度紧凑可截断` · `1533 单测 + 39 harness 全绿待手动重启`
