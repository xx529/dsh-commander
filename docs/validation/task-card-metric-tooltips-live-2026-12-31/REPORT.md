# 任务卡元信息浮窗 · CUA 实机端到端验收（第 2 轮）

- 日期：2026-12-31（02:01–02:28 Asia/Shanghai）
- 任务卡：`task_myafpts4edd235`「演练任务卡元信息浮窗的端到端显示」第 2 轮（本卡全程 running）
- 验收对象：本机正在运行的 DeepSeek Harness Desktop `com.deepseek.dsh`，窗口 `dsh-app://app/`，1920×1080；右侧「任务看板」。live 版本 v0.5.56。
- 依据：`docs/design/task-card-metric-tooltips-2026-12-30.md`（定稿）＋`docs/validation/task-card-metric-tooltips-2026-12-31/REPORT.md`（第 6 轮实现报告）。
- 性质：**只读实机验收**。只做系统指针悬停、键盘 Tab、Esc、方向键/PageUp/PageDown、滚轮、截图；未改产品代码、未提交/发版、未点验收/归档/取消/评论/继续派发；未派生 subagent。为浅色/英文验证临时切换过主题与语言（已还原为深色中文，见 §3）。
- 证据目录：`docs/validation/task-card-metric-tooltips-live-2026-12-31/evidence/`（52 张 PNG）。

## 1. 环境、授权与过程

- `cua.getCapabilities()`：`platform: macos`，`accessibility: true`，`screenRecording: true`，`systemInput: true`，解锁后 `sessionLocked: false`。
- 窗口定向 `win.mouseMove(...)` 返回 `HOVER_UNAVAILABLE`（不能触发 hover）；改用**系统指针** `win.mouseMove([x,y], {useSystemInput:true})`，返回 `hoverRoute: 'system-pointer'`、`systemPointerMoved: true`，真实 hover 成功。窗口定向 click 用于点设置等中性控件（只点过一次看板空白容器取焦点，用于 Tab 验收）。
- **锁屏打断（非产品缺陷）**：02:02:54 macOS 自动锁屏，CUA 返回 `SESSION_LOCKED`；按 computer-use 规范停止 UI 操作并向用户请求解锁，用户回复「已解锁，继续验收」后重新读 `getCapabilities()` 为 `sessionLocked:false` 再继续。锁屏前只有基线截图 `00-board-before-lock.png`；锁屏前/后对比：一开始运行中列有 2 张卡（`task_myafpts4edd235`、`task_my9wtpfu111dbf`），解锁后 `task_my9wtpfu111dbf` 已变为待验收列第 7 轮「部分交付」。**这使本轮失去了唯一一张带子 agent/teammate 的 running 卡**，直接造成 §4 的覆盖缺口（未用派生 subagent 等方式补造状态，保持只读）。
- 看板数字本身在实时变化（运行时长/步数/Token/上下文持续增长）；不同截图间数值不同属正常实时更新。**同一张 AX 树里的 chip 描述与浮窗文本一致**（如 06 帧：chip `15% · 151,723 / 1,000,000 tokens` 与浮窗 `15% / 已用 151,723 tokens / 窗口 1,000,000 tokens`）。
- 读取过的设计口径均来自 `docs/design/task-card-metric-tooltips-2026-12-30.md` 与实现报告；能力项还以只读 SQLite（`~/.dsh/storages/commander/commander.sqlite3`，`mode=ro`）的 `extra_json.capabilities.enabledItems/enabled` 交叉核对。

## 2. 逐项实机验收结果

结论记号：通过 / 不通过 / 未覆盖 / 部分通过。

### 2.1 running 卡（`task_myafpts4edd235`，真实悬停）

| 类别 | 结果 | 实机所见（AX 文本 · 几何） | 截图 |
|---|---|---|---|
| 运行时长 | **通过** | `运行时长 第 2 轮 9 分 43 秒 开始 今日 02:01 状态 计时中`；288×128，top=240（chip bottom=232，gap 8）。保持悬停时 hero 由 `9 分 43 秒` 原地刷新到 `9 分 55 秒`（同次悬停，AX 随后读到 `9 分 56 秒`）。 | `02-duration-early.png`（淡入早期帧）、`03-running-duration-hover.png` |
| 步数 | **通过** | `步数 第 2 轮 35 步 范围 本轮 · 全部 turn 状态 计时中`；288×128，top=240。0 步/缺失未遇到。 | `04-running-steps-hover.png` |
| 本轮 Token | **部分通过** | `本轮 Token 第 2 轮 3.6M tokens`，`主会话 3.6M`；336×107，top=240；M/B 格式正确，无长串原数；同一行 AX `aria-label` 为 `主会话，3,558,402 tokens（本轮）`（精确原值只在读屏语义）。**本卡 `sessionMembers.subagents=0`，无子 agent/teammate，只出现「主会话」一行；未出现子小计、逐名称分项、`≥`/`—` 缺失态、>10 行滚动**。 | `05-running-tokens-hover.png` |
| 上下文占用 | **通过** | `上下文占用 主会话 · 最近一次请求 15% 已用 151,723 tokens 窗口 1,000,000 tokens`；288×128，top=240；同一 AX 树的 chip 描述 `会话上下文已用 15% · 最近一次请求 151,723 / 1,000,000 tokens` 完全一致；窗口数用原值带千分位，符合 §2.2。 | `06-running-context-hover.png` |
| 智能体 | **未覆盖（本卡无 chip）** | 本卡 `subagents=0`，指标行没有机器人/智能体 chip（`01/51` 可见）；未为凑用例去派生 subagent。智能体浮窗改在 review 卡验证（§2.2）。 | `01-board-after-unlock.png`、`51-final-board-restored.png` |
| 能力 | **通过（当前数据仅 SKILL 类型）** | `能力` / 顶部 `[SKILL 图标] 2` / `2 项`；行序 `外部 [SKILL] computer-use` → `全局 [SKILL] dsh-teammate-charters-for-coding`；每行 `来源胶囊 → 6px 类型图标 → 名称`，来源在类型图标之前，无「已启用/未启用」行；与只读 SQLite `enabledItems` 一致（computer-use=skill/external/origin plugin/dsh-cua；dsh-teammate-charters-for-coding=skill/global）。336×147，top=240。 | `07-running-capability-hover.png` |
| 优先级 | **通过（含 1 个 P3 观感，见问题 1）** | `优先级 P2 P2 含义 普通 档位 P0 紧急 > P1 高 > P2 普通 > P3 低`；288×145，top=240；kicker/hero=P2，含义=普通。档位文字折成两行（`低` 落单），见 §3。 | `08-running-priority-hover.png` |

### 2.2 review 卡（真实悬停，含旧任务降级）

| 卡（任务） | 上下文 | 智能体 | 能力 | 优先级 / 验收证据 |
|---|---|---|---|---|
| **设计任务卡元信息 chip 的悬停浮窗内容** `task_my9wtpfu111dbf`（第 7 轮，刚转 review；原另一张 running 卡） | 通过：`上下文占用 主会话 · 最近一次请求 48% 已用 479,348 tokens 窗口 1,000,000 tokens`（与 chip 描述一致） | 通过：kicker `主会话 · Agent Team`，hero `2`，`状态 0 工作中 · 0 空闲 · 2 状态未知`；host-dev / client-dev 均「状态未知 / 无任务板任务 / 委托：实现 Host 数据投影与单测 / 实现 Client 悬停浮窗与测试」；无「任务」汇总行（无任务板任务） | 通过（空态/降级）：`能力 — 能力降级 判定/应用失败后已回退到工作区默认能力（未增删）`；未编造名称或标签 | 优先级通过（同为 P2，档位折行同问题 1）；**验收证据 `部分交付` 悬停 → 无浮窗**（AX 无 tooltip） |
| **调研 MiniCPM-o 5.5 架构、实时推理与智能体设计** `task_mya7ajja77b6a9`（review，旧任务） | 通过：`64% 已用 637,532 tokens 窗口 1,000,000` | 通过：kicker `主会话`（非 Agent Team 组），hero `2`，`0 工作中 · 0 空闲 · 2 状态未知`；report-reviewer / round2-reviewer；均 `无任务板任务` + 委托说明 | 通过（旧任务降级）：`11 项`（无顶部类型图标计数）＋`类型与来源暂不可用`＋11 个纯名称（无来源胶囊/无类型图标），顺序=任务记录 `enabled`；未按名字猜类型 | 优先级通过；**验收证据 `证据 8/8` 悬停 → 无浮窗** |
| **调研dsh-commander跨实例的Agent协议与架构** `task_my8fvmqvb03122`（review，旧任务） | 通过：`68% 已用 682,929 tokens 窗口 1,000,000` | 通过：kicker `主会话 · Agent Team`，hero `3`，`0 工作中 · 0 空闲 · 3 状态未知`；adk-beeai / ms-openai / lang-crew-platform 逐成员，`无任务板任务` + 三条 `委托：…`；此卡位于底部，浮窗**自动翻转上方** | 通过（旧任务降级）：`24 项`＋`类型与来源暂不可用`＋24 个纯名称（顺序=任务记录 `enabled`）；列表 `AXList bounds=[1466,319,310,420]` 即 `max-height:420` 生效、可滚（滚轮与键盘均见 §2.3）；整窗 336×525 翻转到芯片上方 `top=225` | 优先级通过（同为 P2）；**验收证据 `证据 7/7` 悬停 → 无浮窗** |

> 说明：设计只要求旧任务「enabled 名称列表 + 类型与来源暂不可用」；实测两条旧任务均未显示类型图标/来源胶囊，也未猜标签。第三张（新 review）能力是 `status=fallback/degraded`，走既有能力空态文案，未造假名称。

### 2.3 交互、placement、键盘与主题

| 项目 | 结果 | 实测 / 证据 |
|---|---|---|
| 默认下方 · gap 8px | **通过** | 多个 chip 实测 tooltip top = chip bottom + 8：运行中卡 240 vs 232；MiniCPM 上下文 513 vs 505；旧卡上下文 786 vs 778。`03/04/05/06/07/08/13/18/35`。 |
| 靠底部翻转上方 · gap 8px | **通过** | 旧卡 `智能体`：chip top 758，tooltip `[1419,449,336,301]` → 449+301=750=758−8；旧卡 `能力 24 项`：tooltip `[1453,225,336,525]` → 225+525=750=758−8。`19/20`。 |
| 不溢出视口（12px 边距） | **通过（已观测项）** | 所有截获浮窗均在 [12,1908]×[12,1068] 内：如能力 24 右 1789、底 750；MiniCPM 能力底 936；上下文底 914。**水平夹取未被触发**（可见 chip 不在视口右缘，未覆盖）。 |
| hover 出现延迟（设计 350ms） | **通过（定性；毫秒精度未量化）** | 系统指针移动返回后 ≤120ms 的 AX 快照尚无 tooltip（`02` 的 AX 无浮窗），随后截图已出现（`02` 是淡入早期帧，`03` 稳定）。无浮窗→Token 的轮询中，指针进入后 AX 在 0.55–0.7s 内首次读到浮窗；受 CUA 树读取/派发延迟影响，不能给出 350ms 的精确读数。 |
| 离开 120ms 消失 | **通过（定性）** | 从步数 chip 移到看板空白后，相邻两次 AX 快照（约 0.79s 仍有 → 1.03s 无）之间消失；之后 10 次轮询均为 0 个 tooltip。精确毫秒同受轮询粒度限制。 |
| hot-switch 80ms · 同一时刻只有一个浮窗 | **通过（定性）** | 运行时长→步数→Token→上下文→能力→优先级连续热切换，每帧 `AXUserInterfaceTooltip` 数量均为 1，内容为当前 chip；横跨 4 张卡 Tab 到每个 chip 时同样始终最多 1 个。无重叠/残留。`04`~`08`、`13`~`20`。 |
| Esc 关闭且焦点保留 | **通过** | 能力 24 项浮窗打开时按 Esc → 下一次 AX 快照 tooltip 数 0；焦点仍在该 chip（`AXGroup focused … 描述=能力 24 项`）。Tab 打开运行时长后 Esc：focus 仍 `[934] AXGroup focused … 运行时长 16 分 9 秒`（描述数字继续随计时更新）。`24/25/26`。 |
| Tab 聚焦立即打开（0ms） | **通过** | 点看板空白容器取得 `看板` 焦点后 Tab：第 17 步落到运行时长 chip，**同一次 Tab 往返后的快照**里 tooltip 已存在（无需等待 hover 计时的 350ms）；继续 Tab 依次是步数、Token、上下文、能力 2、优先级、折叠按钮……每枚 chip 出对应浮窗，验收证据按钮不出浮窗。`25`、`27`。 |
| 焦点不进入浮窗 | **通过** | 在聚焦的「能力 24 项」chip 上 PageDown/PageUp/Arrow Down/Up 滚动后，`focused` 始终是该 chip，不是 tooltip 内节点。`28`~`31`。 |
| 鼠标可移入浮窗（取消关闭计时） | **通过** | 能力 24 项浮窗打开时把系统指针从 chip 移到浮窗内 `[1600,500]`（此次移动 94ms），0.3s 后 tooltip 仍在（AX 仍有 `能力 24 项 …`）；随后 Esc 可关闭。`23/24`。 |
| 列表滚动 · 滚轮 | **通过** | 能力 24 项列表初始首项 `autonomous-investigation` 在 `y=325,h=16`；`win.scroll` −10 行后变为 `y=319,h=1`（被滚出上边缘）；继续滚至底部可见 `functional-vs-nonfunctional-splitter` 等末尾项；`21/22`。 |
| 列表滚动 · 键盘 | **通过** | ArrowDown 44px/步：首项 `y 325 → 281 → 237`；ArrowUp `→ 281`；PageDown 后首项 `y=319,h=1`（到下方）；PageUp 回到 `y=325,h=16`（回顶）；`28`~`31`。 |
| 实时更新原地刷新 | **通过** | 保持悬停时长 hero `9 分 43 秒 → 9 分 55 秒`；期间步数 33→35、Token 2.6M→…→14M、上下文 12%→…→29% 随 SSE 持续变化；tooltip 位置/内容保持对应 chip。 |
| 无原生 title 双提示 | **通过（观测）** | 持续悬停期间只出现 1 个 `AXUserInterfaceTooltip`（metric 浮窗），chip 节点无 `help` 原生 title 属性；未出现第二个原生提示。 |
| `role=tooltip` / 只读 | **通过（AX 语义）** | 浮窗在 AX 中为 `AXGroup subrole=AXUserInterfaceTooltip`，内部无 AXButton/AXLink；未发现可点击项。 |
| resize / scroll 后重新定位 | **未覆盖** | 运行中列 1 张卡、待验收列 3 张卡内容均未溢出，滚轮不能让列滚动（`33`：旧卡 y 691 未变）；CUA `getCapabilities().methods` 无窗口 resize；尝试 Cmd+=（`34`）未改变布局。未制造/伪造替代场景。 |
| 横向夹取（视口右缘） | **未覆盖** | 可见 chip 不在右缘，未触发夹取分支。 |
| 触屏 1s 抑制 | **未覆盖** | 未在触屏环境。 |
| `aria-describedby` 仅打开时设置 / 无 `aria-live` | **未直接验证** | CUA 的 AX 树不能读 DOM 属性；可确认的是 role 语义与视觉浮窗。实现单测见第 6 轮报告。 |
| 深色主题观感 | **通过** | 深色下浮窗为深灰底、12px 圆角、细边框/阴影、箭头指向 chip；标题/hero/分隔线/两列行（label 左、value 右）与设计一致；无错位/截断（除问题 1）。`03`~`22`。 |
| 浅色主题（代表项） | **通过** | 切「浅色」后：能力 2 项（`41`）与 MiniCPM 上下文（`43`）浮窗为浅底深字、边框/图标/来源胶囊可辨、对比度好。注：浅色下悬停某卡时其他卡会被 DSH 淡化，移开后恢复（`41/43` vs `44`），与浮窗无关，仅记录。 |
| 英文（代表项） | **通过** | 切 English 后无漏 key：`Capabilities / Type: SKILL 2 / 2 items / External / Global / computer-use / dsh-teammate-charters-for-coding`（`47`）；`Agents / Main session · Agent Team / 2 / Status 0 working · 0 idle · 2 unknown / Unknown / No board task / Brief: …`（`48`）。仅验证这两类，其余类英文未逐一截图。 |

### 2.4 取证图索引（均在 `evidence/`）

- 基线/过程：`00-board-before-lock.png`（锁屏前 2 张 running）、`01-board-after-unlock.png`、`51-final-board-restored.png`（还原深色中文）
- running 7 类：`03` 运行时长、`04` 步数、`05` 本轮 Token（仅主会话）、`06` 上下文、`07` 能力（2 项 SKILL）、`08` 优先级；`02` 淡入早期帧
- review：`09`/`10`/`11`/`12`（新 review：上下文/智能体/能力降级/verdict）、`13`~`17`（MiniCPM：上下文/智能体/能力 11 旧降级/优先级/verdict）、`18`~`22`（旧 68%：上下文/智能体/能力 24 旧降级/滚动上/滚动下）、`35`/`36`（旧卡优先级/verdict）
- 交互：`23` 移入浮窗、`24` Esc 后、`25` Tab 焦点 + 浮窗、`26` Esc 后焦点保留、`27` Tab 下一 chip、`28`~`31` 键盘滚动、`32`~`34` 滚动/resize 尝试、`37`~`50` 设置/浅色/英文/还原

## 3. 问题清单

### 问题 1（P3 · 轻微观感）：优先级浮窗「档位」值折行，「低」字孤行

- 复现步骤：系统指针悬停任意 P2 优先级 chip（本次为 `task_myafpts4edd235` 的 P2，以及三张 review 卡的 P2），等待浮窗出现并看 `档位` 行。
- 期望：设计 §3.7 的单行样例 `P0 紧急 > P1 高 > P2 普通 > P3 低`（一行展示）。
- 实际：在 288px 紧凑浮窗里该值折成两行，第一行 `P0 紧急 > P1 高 > P2 普通 > P3`，第二行只剩孤字 `低`（AX 文本值 bounds `h=33`，同列其他值 `h=16`）。未截断，但排版与设计稿单行样例不一致。
- 截图：`docs/validation/task-card-metric-tooltips-live-2026-12-31/evidence/08-running-priority-hover.png`（另有 `16/35` 复现）。
- 严重级别：**P3（轻微观感）**；不影响内容/功能/可读性。建议 `档位` 值 `white-space:nowrap` 或调整该行宽度/字号/文案断行，或把 label 列缩窄。

### 其他

- 本轮**未发现** P0/P1/P2 功能缺陷：7 类（除无法出现的 running 智能体）文案/数值/顺序/降级/placement/键盘/Esc 均与定稿一致。
- 覆盖缺口（**不是缺陷**，见 §4）：Token 子项与 working/idle 态等未覆盖，不能据此声称全量通过。

## 4. 未覆盖项与原因

1. **本轮 Token 的子小计 + 逐名称分项 + `≥`/`—` 缺失态 + >10 行滚动**：解锁后唯一 running 卡（本卡）全程 `subagents=0`，只显示 `主会话` 一行。轮初另一张 running 卡 `task_my9wtpfu111dbf`（当时有 2 个 teammate、18.0M）在锁屏期间转 review，review 不显示 Token chip。按只读约束未派生 subagent 或改状态补造。
2. **智能体 working=true / idle=false + 任务板任务/任务计数 + `+N` + 混合 teammate 标签**：三张可见卡的 7 个 agent 全是 review 后的 `状态未知`，任务均为空（`无任务板任务` + 委托）。因此只验证了「未知 / 无任务板任务 / 委托 / 全 teammate kicker / 非 teammate kicker」；未验证 working/idle 实心/空心点、任务三态文案与排序。
3. **能力 MCP / Plugin / 未知类型图标 + 来源「项目/未知」**：当前唯一带 `enabledItems` 的卡只有 2 个 SKILL（external/global）；旧任务按设计不显示类型/来源。未观察到 MCP/Plugin/unknown 图标与未知胶囊。
4. **scroll/resize 重定位、横向夹取、触屏抑制**：见 §2.3。
5. **ARIA DOM 属性逐项**（`aria-describedby`/`aria-live`）与 350ms/80ms/120ms/0ms 的毫秒级精度：CUA 只能读 AX 树/截图，无法读 DOM 属性；时序为定性观察。
6. 英文仅代表项（Capabilities、Agents）验证，未逐类验证 7 类英文。

## 5. 结论与关键词

**结论：核心可见路径通过，但不能给「全量通过」。** 运行中卡 6 类可见浮窗（含 Token 仅主会话）与三张 review 卡全部可悬停项实测通过；M/B 格式、token 精确值只入 aria-label、上下文 chip/浮窗同源一致、能力来源→类型图标→名称与旧任务降级均符合定稿；hot-switch 单浮窗、Esc 保留焦点、Tab 聚焦立即打开、PageUp/PageDown/方向键/滚轮滚动、移入浮窗保持、上方翻转与 12px 视口边距均通过。发现 **1 个 P3 观感问题**（优先级档位折行孤字）。受锁屏期间另一张 running 卡转 review 影响，**Token 子分项与智能体 working/idle、任务行等未覆盖**；待有带子 agent/teammate 的 running 卡时需补验。

关键词：`核心可见路径通过` · `Token 仅主会话` · `旧任务降级正确` · `P3 优先级折行` · `子分项/working 态未覆盖`

证据：本报告 + `docs/validation/task-card-metric-tooltips-live-2026-12-31/evidence/`（52 张 PNG）。
