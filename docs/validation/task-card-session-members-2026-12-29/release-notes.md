## v0.5.34 — 任务卡显示主会话的子 agent / teammate 数

### 新增

- 任务卡标题下指标带（context 之后、priority 之前）新增两枚 **ICON + 数量** 胶囊：
  - `agents-outline` 机器人线性图标 + 子 agent 数（根 session 的 subagent 后代）
  - `users-outline` 双成员线性图标 + teammate 数（Agent Teams 的 continuable 成员）
- 只显示数量，语义与完整数字在 `title` / `aria-label`；0、字段缺省、旧 Host、无主会话、紧凑卡与待验收历史轮均不显示。
- 同一套 tint 胶囊 / 10px 图标居中 wrapper（v0.5.29 规范），沿用 flex-wrap 与窄卡容器查询。

### 口径

- subagents = 根 `subagentCatalog` 子树内所有可达后代（排除根自身；含孙级；continuable / one-shot / external / unknown；按 Session id 去重；历史累计）。
- teammates = 根 `agentTeam.enabled === true` 时，上述后代里的 continuable teammate（`list_agents` / Team task member 只认 continuable；排除根 Lead）。DSH 0.3.0-rc.5 的 teammate 是 subagent 的子集；Team 关闭 → 0。
- 数据源：`ctx.subagents.listDescendants(root)`（只读投影、不加载 Agent）+ `agentTeam` 投影；snapshot 批量刷新 + `subagent/catalog` / `team/mode` / `team/task` 事件驱动刷新并重推整行 `task.updated`。

### 验证

- typecheck PASS；全量 **1373/1373**；build / verify-bundle PASS（client 1,314,644 B / window 1,195,173 B）。
- 全量 client harness 41 脚本 / 1445 checks / 0 FAIL；新增 `board-session-members.mjs` 15/15。
- Chrome 生产构建几何 **924/924**：暗/亮 × 1440/1024 × 自然与 252/220/196/164 窄卡，8 卡/场景；无溢出、顺序正确、图标居中、0 不显示。
- 真实数据只读核对 6/6：693 个带主会话任务中 21 个有 subagent（19 subagent-only + 2 both）；样本 14/14、1/0、3/0、0/0；含孙级真实会话 7/7。

### 安装后生效

- Host + Client 均改（新增 `lib/host/query/session-members.js`）；已安装 desktop profile v0.5.34，**未自动重启 DSH**。
- 请手动 **⌘Q 完全退出并重开 DSH** 生效（仅硬刷新加载不到新 Host 字段）。
