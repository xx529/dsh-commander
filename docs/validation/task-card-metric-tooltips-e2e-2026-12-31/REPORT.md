# 第 7 轮 · CUA 真实 DSH 界面端到端验收（进行中）

- 日期：2026-12-31
- 任务：`task_my9wtpfu111dbf`
- 环境：DSH 桌面窗口（1920×1080，`dsh-app://app/`），desktop profile 已装 `dsh-commander@0.5.56`，用户已于 01:50 手动重启（进程启动时间 1:50）。
- 状态：**第 7 轮被锁屏中断的部分记录（已关闭）** — 解锁后由测试会话的 live 实机验收（`docs/validation/task-card-metric-tooltips-live-2026-12-31/REPORT.md`，52 张截图）完成。该报告确认：Tab 聚焦即开（在窗口已激活 + 系统指针条件下复测通过），第 7 轮记录的「聚焦无浮窗」是窗口未激活的假象，不是缺陷；唯一缺陷是优先级档位折行的 P3（第 8 轮已修复，见 `docs/validation/task-card-metric-tooltips-p3-priority-wrap-2026-12-31/REPORT.md`）。

## 1. 已实机观察到的事实

### 1.1 看板与卡片（真实 live 数据）

- 看板右侧栏「任务看板」可见（`main` slot），实时更新；01:57–02:02 期间看板有 2 张 running 卡：
  - `task_my9wtpfu111dbf`「设计任务卡元信息 chip 的悬停浮窗内容」第 7 轮 running：chips `6:27` / `43` / `18.0M` / `45%` / 智能体 `2`（teammate 2）/ 能力 `—`（aria「能力降级」）/ `P2`。无验收证据 chip（running 列）。
  - `task_myafpts4edd235`「演练任务卡元信息浮窗的端到端显示」第 2 轮 running：chips `0:51` / `8` / `0.31M` / `6%` / 能力 `2` / `P2`（无智能体 chip）。
- 待验收列有 `task_my8fvmqvb03122`（旧任务，能力 24 项）等。
- 新 0.5.56 文案已在实机生效（证明新 client bundle 已加载）：
  - Token aria：`本轮 Token，17,960,894 tokens（主会话 + sub agent + teammate 合计）`、`本轮 Token，305,121 tokens（主会话 + sub agent + teammate 合计）` → 可见值 `18.0M` / `0.31M`（M/B 新格式）。
  - 能力 aria：`能力降级`（我们这张卡派发时能力面板不可用 → degraded，chip 显示 `—`）；测试卡 `能力 2 项`。
  - 上下文 aria：`会话上下文已用 45% · 最近一次请求 445,234 / 1,000,000 tokens`。
  - 智能体 aria：`智能体 2 个 · teammate 2 个`。
  - 验收证据 button aria：`验收结论：证据 8/8` / `7/7`（review 卡）。

### 1.2 CUA 能力与输入路径

- `cua.getCapabilities()`：macOS；accessibility=true、screenRecording=true、systemInput=true；keyboard 仅 app 级。
- **窗口定向 `win.mouseMove`** → `HOVER_UNAVAILABLE`（AX hover 不支持，未发送输入）。
- **系统指针 `win.mouseMove(..., {useSystemInput:true})`** → `SYSTEM_INPUT_APPROVAL_TIMED_OUT`（等待用户批准超时，未发送输入；未再次请求）。
- **窗口定向 `win.click`** 有效：点击看板卡片区域打开了 `TaskModal`（任务详情）；用 AX `invoke('关闭详情')` 关闭。说明窗口定向指针事件能到达看板。
- **`dsh.pressKey('Tab')`（app 级）** 有效：连续 Tab 能移动 DOM 焦点；`win.getAccessibilityTree` 的 `focused` 行可读到当前焦点。
- **`win.drag`** 有效但只是产生文本选择（从 chip 拖到聊天区，选中了聊天文本），没有观察到浮窗。

### 1.3 发现的疑似缺陷（待复测/定位）

- 连续 Tab 把焦点落到 `task_my9wtpfu111dbf` 的 **运行时长 chip**：
  - AX：`AXGroup focused "运行时长 4 分 42 秒"`，截图可见该 chip 的蓝色 focus-visible 描边。
  - **没有出现浮窗**：截图无浮窗；AX 树中无 tooltip 内容（无「开始/计时中/已冻结」、无 `metricTip` 原始 key、无 `role=tooltip` 节点），等数秒后复查仍无。
  - 设计依据 §2.4 / §4：「键盘聚焦 chip 立即打开（0ms）」。**若属实为缺陷（focus 未打开浮窗）**。
- 可能原因（待验证，不排除是 CUA 后台按键/窗口未激活的伪影）：
  1. 窗口未激活时 CUA 通过 AX 改焦点、Chrome 未派发 focus 事件；解锁后先 `app.activate()` 再 Tab 复测。
  2. 若激活后仍不打开，需在 live 页面查 DOM/控制台（DevTools 或其它只读诊断）定位。
- 另一条无需系统指针的候选路径（待解锁后试）：**窗口定向右键点击 chip**（`click(..., {mouseButton:'right'})`）→ mousedown 聚焦（应 0ms 打开浮窗）+ 原生菜单；Esc 关菜单后焦点仍在 chip 上；再用 Tab 逐个 chip 热切换截图。

### 1.4 证据文件

- `evidence/00-board-initial.png` — 01:56 看板全窗口（running 1 张：本任务卡）。
- `evidence/01-board-running-after-modal.png` — 02:02 看板（running 2 张：本任务 + 测试卡；待验收 2 张）。
- `evidence/02-tab-focus-duration-no-tooltip.png` — Tab 聚焦运行时长 chip（focus 描边可见、无浮窗）。

## 2. 待办（解锁后继续）— 已由 live 报告与第 8 轮修复完成

> 以下待办在解锁后已由 live 实机验收报告（`task-card-metric-tooltips-live-2026-12-31`）与第 8 轮 P3 修复（`task-card-metric-tooltips-p3-priority-wrap-2026-12-31`）处理；本文件保留作第 7 轮锁屏前的部分证据。

1. `cua.getCapabilities()` 复查解锁 → 继续 CUA。
2. 先 `dsh.activate()` 让 DSH 窗口前台，再 Tab 复测 focus 0ms 打开浮窗；若仍不打开则定位并修复（可能需发补丁版本）。
3. 逐项实测 7 类浮窗（running 卡：duration/steps/tokens/context/agents/capability-degraded/priority；测试卡：capability 2 项新快照；review 卡：旧任务能力降级、上下文、智能体、优先级）。
4. 实测 hover 350ms / 离开 120ms / 热切换 80ms / Esc / 翻转 / 浅色 / 英文 / 验收证据 chip 无浮窗。
5. 问题记录、修复、重测、发版与安装（如需）。
6. 完成本报告并提交。
