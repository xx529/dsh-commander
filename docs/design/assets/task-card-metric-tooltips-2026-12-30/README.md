# 任务卡元信息 chip 悬停浮窗 · 第 5 轮高保真效果图

> 日期：2026-12-30 · 状态：**设计预览稿，未上线**  
> 对应规格：[task-card-metric-tooltips-2026-12-30.md](../../task-card-metric-tooltips-2026-12-30.md)  
> 本轮只修改 `docs/design/` 下文档与预览资源；未改生产源码/样式/i18n/测试，未提交、未发版。  
> 第 5 轮按用户反馈：**能力每行改为「来源胶囊 → 类型 ICON → 能力名称」左对齐一行；类型 MCP/SKILL/Plugin/未知改为 12px 图标（带 aria/title 类型名），不再使用文字胶囊，也不再把名称与标签分置两端**。Token / 智能体（第 3 轮已确认）设计保持不变；verdict 仍未做悬停。

## 1. 图片清单（12 张）

所有图片在 `shots/`。看板整体为 1440×1000 CSS px、深色主题、2x DPR（2880×2000 + 说明条）；单类细节为 3x DPR。每张图底部有「设计预览」说明条。

| 文件 | 内容 |
|---|---|
| [00-board-overview-context.png](shots/00-board-overview-context.png) | **review 看板整体**：五列五卡；review 卡「调研dsh-commander跨实例的Agent协议与架构」的 `68%` chip 悬停。verdict chip `7/7` 仍显示，但无浮窗。 |
| [00b-board-overview-context-top.png](shots/00b-board-overview-context-top.png) | 同卡 `68%` 的「上方优先」placement 对照；会盖住本卡标题。保留供确认，不作为主推。 |
| [01-duration.png](shots/01-duration.png) | 同名任务第 3 轮 **running 态**的 `运行时长`：23 分 5 秒、开始/结束/状态（时长/步数夹具）。 |
| [02-steps.png](shots/02-steps.png) | 同一 running 卡的 `步数`：90 步、范围、状态（夹具）。 |
| [03-tokens.png](shots/03-tokens.png) | 同一 running 卡的 `本轮 Token`：54.2M 总计；主会话 38.2M；子 agent/teammate 3 个 16.0M；逐个 `adk-beeai` 3.0M、`ms-openai` 3.9M、`lang-crew-platform` 9.1M（真实证据）。 |
| [04-context.png](shots/04-context.png) | review 卡的 `上下文占用`：68%、已用 87,040 tokens、窗口 128,000 tokens。 |
| [05-agents.png](shots/05-agents.png) | review 卡的 `智能体`：3 个真实名称、各自空闲、任务板为空时 `无任务板任务` + 委托说明。 |
| [05b-agents-many.png](shots/05b-agents-many.png) | Qwen Agent Team 多成员：8 个真实队友名称与任务标题；工作中/空闲、任务状态色；working/任务状态为夹具。 |
| [06-capability.png](shots/06-capability.png) | **能力第 5 轮**：24 项一行一个；行序 `[全局] [MCP/SKILL ICON] 名称`；顶部类型计数也用 ICON（MCP 5 / SKILL 19）；列表顶部（420px 滚动区）。 |
| [06b-capability-scrolled.png](shots/06b-capability-scrolled.png) | 同一 24 项列表滚动到底部：展示剩余 SKILL 行（`roadmap-planning` … `use-case-specification`）；说明高度上限/滚动策略。 |
| [06c-capability-mixed.png](shots/06c-capability-mixed.png) | **混合态示意**：真实名称跨来源拼合；行序 `[全局/项目/外部] [MCP/SKILL/Plugin ICON] 名称`；展示全部标签组合（非同一真实任务）。 |
| [07-priority.png](shots/07-priority.png) | review 卡的 `优先级`：P2、普通、P0–P3 档位。 |

**已移除**：第 2 轮 `shots/08-verdict.png` 不再交付；verdict chip 本身仍由产品逻辑显示，但本轮不设计、不推荐其悬停浮窗。

## 2. 保真依据

- **真实产品样式/DOM**：`preview.mjs` 通过现有 jsdom harness 加载当前已构建的 `packages/dsh-commander/lib/client.js`（`dsh-commander@0.5.51`，SHA-256 前缀 `d27490c610bcd2a5`），渲染真实 `BoardPage` / `BoardCardMetrics`；看板/卡片 CSS 由 bundle 注入，主题 token 用 `window-styles.ts` 的 `WINDOW_STYLES`，中文文案用 `fallbackTranslate`。未手绘卡片或重写看板样式。
- **工作树边界**：当前工作树有其它任务并发改动（如指标行 `densityToggle` 等），本轮未改它们；预览使用已构建的 0.5.51 bundle，未包含这些未提交并发改动。因此预览重点是浮窗内容与视觉语言，不能替代最新工作树的全量 UI 回归。
- **真实截图环境**：Chrome headless；`prefers-color-scheme: dark`；1440×1000 CSS px；整体 2x DPR、细节 3x DPR；`--hide-scrollbars`。
- **浮窗本身是预览稿**：`preview-tooltip.css` / `preview-tooltip.js` 只在本目录加载，用生产 token 与现有 WorkTimeline 浮层的圆角/边框/阴影量级模拟；生产代码还没有这个浮窗（当前仍是原生 `title`）。`preview.html`（5 卡）与 `preview-running.html`（6 卡，含 06c 混合卡）可直接用 Chrome 打开，hover 可看模拟效果。
- **尺寸**：紧凑浮窗（duration/steps/context/priority）288px；列表浮窗（tokens/agents/capability）336px；能力列表 `max-height:420px` 单列逐行；完整规格见设计文档 §2/§3.6。

## 3. 数据来源（预览为设计夹具，非线上实时状态）

### 3.1 24 项能力标签（第 4–5 轮重点）

真实任务 `task_my8fvmqvb03122`（本机只读 Commander store，2026-12-30）的 24 个 `capabilities.enabled` 名称当前核对为：

- **MCP · 全局（5）**：`AnySearch`、`context7`、`deepwiki`、`Parallel-Search`、`tavily`。
- **SKILL · 全局（19）**：`as-is-process-investigator`、`assumptions-constraints-log`、`autonomous-investigation`、`constraint-detector`、`deliverable-consistency-check`、`diagram-design`、`evidence-gap-review`、`functional-vs-nonfunctional-splitter`、`intelligence-collection-disciplines`、`pm-plan-roadmap`、`process-model-spec`、`process-modelling-and-improvement`、`requirements-gap-auditor`、`requirements-prioritizer`、`roadmap-planning`、`stack-diagram`、`strategy-analysis`、`to-be-process-designer`、`use-case-specification`。
- **Plugin**：该任务无（0）；也没有未知项。

核对依据（只读）：`~/.agents/skills/<name>/SKILL.md`（19 项，global）、`~/.agents/mcp.json`（5 项，global；`Parallel Search` 经 `sanitizeServerName` 变为 `Parallel-Search`）、`/Users/lzx/Documents/research/.agents` 为空、项目 `.mcp.json` 不存在（任务 cwd = `/Users/lzx/Documents/research`）。类型映射 `skill→SKILL`、`mcp→MCP`、`tool→Plugin`；来源 `global→全局`、`project→项目`、`external→外部`。

> **关键限制**：`TaskRecord.capabilities.enabled` 只有名称；当前 `CapabilityPlan` 不存 kind/source。以上标签是**当前配置只读核对**，不是任务记录原值；要锁定历史准确值，需要 Host 在派发时新增 `enabledItems` 快照（详见规格 §3.6/§5）。所以图底写「名称/类型/范围依据当前配置核对」。

### 3.2 06 cap 主图与滚动图

- `06-capability.png` 显示 24 项列表顶部：5 个 MCP 全部可见；SKILL 显示前 14 项（到 `requirements-prioritizer`）；底部被 420px 高度上限截断，表示还有 5 项。
- `06b-capability-scrolled.png` 将同一列表滚到底部：显示剩余 5 项（`roadmap-planning`、`stack-diagram`、`strategy-analysis`、`to-be-process-designer`、`use-case-specification`）及上方部分 SKILL。不是另一个状态/另一个列表。
- 两图的标题/总数/类型图标计数/来源胶囊一致，仅 scrollTop 不同。

### 3.3 06c 混合态（非同一真实任务）

为了让 `MCP/SKILL/Plugin × 全局/项目/外部` 都能在效果图中看到，`preview-running.html` 增加一张示意卡「能力标签混合态示意」（6 项）。**名称来自真实来源，但跨来源拼合，不是同一任务同时启用的记录**：

| 名称 | 类型 | 来源 | 真实来源 |
|---|---|---|---|
| `AnySearch` | MCP | 全局 | `~/.agents/mcp.json` |
| `robot-ssh` | MCP | 项目 | `companion-life-ui/.mcp.json` |
| `autonomous-investigation` | SKILL | 全局 | `~/.agents/skills/...` |
| `computer-use` | SKILL | 外部 | 注入技能（不在受管磁盘根） |
| `htdot-order-supply` | SKILL | 项目 | `test/.agents/skills/ht-order-center-skill/SKILL.md` 的 frontmatter name |
| `dsh-commander` | Plugin | 外部 | `plugin:dsh-commander`（tools/tool 单元，source=external） |

`Plugin` 的 `source` 恒为 `external`，tools 没有项目注册 scope；因此显示 `[外部] [wrench] dsh-commander`，不伪造为全局/项目。真实 scope 是 `global / project / external` 三值，用户要求的两值里没有 external，本规格保留第三标签。

### 3.4 类型图标（第 5 轮新增）

- **MCP**：Simple Icons 的 MCP 官方标，复用 DSH 能力面板 `dsh-capability-settings/lib/client/composer-capability.js:51-55` 的 `EntryMcpIcon`；12×12、`fill=currentColor`，绿色。
- **SKILL**：Lucide `book-open`（同文件 `:48-50` 的 `EntrySkillIcon`）；12×12、线性 2.2，品牌蓝。
- **Plugin**：Lucide `wrench`（同文件 `:56-58` 的 `EntryToolIcon`；DSH Tools 域图标，`tool` 即 Plugin）；12×12、线性 2.2，紫罗兰 `#a78bfa`（能力面板已有 plugin 色）。
- **未知**：Lucide `circle-help`（面板无现成 unknown 标，采用同套线性图标）；12×12，三级文字灰。
- 每个图标都设在 `span[role=img]` 上，`aria-label="类型：MCP/SKILL/Plugin/未知"`，并带 `title` 便于 hover 看类型名；图标不抢名称、不接收焦点。完整表与 SVG 来源见规格 §3.6。

### 3.5 review 卡与 running 态（第 3 轮延续）

- review 卡标题「调研dsh-commander跨实例的Agent协议与架构」；`status=review`、`priority=normal`、`round=3`。`subagentCatalog` 3 个真实 `name/label`：`adk-beeai`、`ms-openai`、`lang-crew-platform`；`agentTeam.enabled=true`、`tasks=[]`；`sessionMembers.subagents=3, teammates=3`。
- 截图 `68%` 作为 `sessionContext.pct`；`used/window` 按 128,000 窗口推导；`7/7` 的 verdict chip 保留但不做悬停。
- `preview-running.html` 将同一任务作为第 3 轮 running 态示例：Token 数值来自 `docs/validation/task-card-round-tokens-total-2026-12-29/evidence/real-data-check.json:13,18-19,32,43,54`（主 38,192,989；`adk-beeai` 2,992,513；`ms-openai` 3,929,184；`lang-crew-platform` 9,096,261；子合计 16,017,958；总计 54,210,947）。时长 23 分 5 秒、步数 90 为预览夹具。
- 05/05b 的智能体设计与数据来源同第 3 轮：05 的 3 个 `空闲` 为夹具（任务板为空来自真实快照）；05b 的 8 个名字/任务标题真实，working/任务状态为夹具。
- Qwen 卡能力 15 项仍用于 preview-running 页交互；其标签为当前配置推导，未作为独立截图交付，也不属于 24 项主样例。

## 4. 与规格的差异 / 未覆盖

- **能力标签是当前配置核对值**，不是 `TaskRecord` 原生字段；历史准确值需要新增 `enabledItems`。旧 Host/旧任务无快照时只能名称列表 + `类型与来源暂不可用`，不猜标签。
- **scope 三值**：真实 `source` 有 `external`；Plugin 恒 external，`computer-use` 也是 external 注入 SKILL。预览没有把 Plugin 硬归为全局/项目；需要产品确认第三标签是否接受。
- 06 主图只覆盖 24 项现状（全部全局、0 Plugin）；06c 是跨来源真实名称拼合示意，不是真实任务。项目 SKILL/MCP 与 Plugin 标签的完整组合只在该示意的 6 行里展示。
- 能力排序为 `MCP → SKILL → Plugin → 未知`、同类型按名称 A→Z；不设组头。是否改为显式分组/按来源排序仍待确认。
- 未展示：Token 不完整/缺失/旧 Host 无分项变体；智能体历史/旧 Host 无明细；能力无名称/降级/未选中/无标签变体；浅色、英文。
- 生产实现尚未开始：`enabledItems`、CapabilitySummary/DTO、真实 hover/滚动/Esc 键盘交互均未实现；截图是强制打开状态。未改生产源码/样式/i18n/测试，未提交、未发版。

## 5. 复现

```bash
# 1) review 预览（5 卡）+ running 预览（6 卡，含 06c 混合卡）
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node docs/design/assets/task-card-metric-tooltips-2026-12-30/preview.mjs
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  DSH_PREVIEW_VARIANT=running \
  node docs/design/assets/task-card-metric-tooltips-2026-12-30/preview.mjs

# 2) 截图（写 /tmp/dshc-metric-tooltip-raw + shots/ 原始图）
node docs/design/assets/task-card-metric-tooltips-2026-12-30/shoot.mjs

# 3) 加底部预览说明条（覆盖 shots/ 成品）
python3 docs/design/assets/task-card-metric-tooltips-2026-12-30/caption.py
```

依赖：当前 `packages/dsh-commander/lib/client.js`、`/tmp/dshc-harness-modules/node_modules`（jsdom/react/react-dom）、本机 Chrome、Pillow。`preview.html` / `preview-running.html` 已落盘，可直接打开预览 hover（仅模拟）。
