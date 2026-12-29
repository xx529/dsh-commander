# 任务卡成员计数合并为一枚「智能体 N」（v0.5.35 · 2026-12-29）

> 第 2 轮：按用户反馈把 v0.5.34 的两枚成员胶囊（subagents / teammates）合并为一枚「智能体 N」。
> 范围：仅 Client（`BoardPage.tsx` / `locales.ts` / `styles.ts`）+ 测试 / 契约 / CHANGELOG；**Host、`sessionMembers` 字段、统计口径与刷新机制均未改**。
> 基线：`origin/master` `e597a5d`（v0.5.34）。
> 证据：`evidence/geometry.json`、`evidence/summary.json`、`evidence/*.log`、`shots/before-*` / `shots/after-*`（12 张）。

## 0. 结论

1. **根因**：v0.5.34 把 `sessionMembers.subagents` 与 `sessionMembers.teammates` 分别渲染成两枚胶囊。但 DSH 0.3.0-rc.5 中 teammate 是 subagent 的子集（同一批人，不是互斥两类，不能相加），于是 6 个子 agent（其中 6 个 teammate）被显示成「6、6」两枚，用户看到的就是「只有 6 个智能体，为什么显示了 2 个 6」。
2. **修复**：`BoardCardMetrics` 只渲染**一枚** `data-metric="agents"` 胶囊（context 之后、priority 之前）——DSH `agents-outline` 机器人线性图标 + **N = `sessionMembers.subagents`** 总数。`title` / `aria-label` = 「智能体 {n}：子 agent {n}，其中 teammate {teammates}」/ `Agents {n}: {n} subagents, including {teammates} teammates`（teammates=0 时如实写 0）。**不再渲染** `data-metric="subagents"` / `data-metric="teammates"` 两枚，也删除了 `users-outline` 图标；0 / 无数据 / 旧 Host 缺字段仍不显示；不改其它指标顺序与视觉。
3. **验证**：typecheck PASS；全量 **1373/1373**；build / verify-bundle PASS（client 1,312,821 B）；全量 client harness **41 脚本 / 1447/1447 checks**；Chrome 生产构建 before/after 矩阵 **1152/1152**（24 场景 = 明/暗 × 1440/1024 × 自然 + 1440 强制 252/220/196/164 窄卡，9 卡/场景）。**before 11 枚成员胶囊（4 卡各 2 枚 + 3 卡各 1 枚）→ after 6 枚（有成员数据的 6 卡各恰好 1 枚，0 枚卡 3 张）**。
4. **发布**：版本 **0.5.35** 已发 GitHub Release 并安装 desktop profile；**未自动重启 DSH**。仅 Client 侧改动 → 先手动硬刷新 `⌘R`，仍加载旧 Client 时再完全退出重开 DSH。

## 1. 根因 / 口径（沿用 v0.5.34，不改）

- `sessionMembers.subagents` = 根 `subagentCatalog` 子树全部可达后代（排除根、含孙级、按 Session id 去重、历史累计）；`sessionMembers.teammates` = `agentTeam.enabled === true` 时其中 `kind:'child' && mode:'continuable'` 的后代（`list_agents` / Team task member 只认 continuable；根 Lead 不计）。
- **teammate ⊆ subagent**（重叠，不能相加）。上一轮分别画两枚，导致「同一个 6 出现两次」。本轮只把 **subagents** 作为「智能体 N」；`teammates` 仅进 tooltip/aria 明细。
- 显示条件：`Math.trunc(subagents) > 0` 才显示；`subagents = 0`（含旧 teammate-only 合成态 `{0,2}`）、无数据、旧 Host 缺字段 → 不显示。
- Host 端 `src/host/query/session-members.ts`、`sessionMembers` 字段、snapshot/SSE 刷新**一行未改**；无统计口径变化。

## 2. 改动（文件:行）

- `packages/dsh-commander/src/client/BoardPage.tsx`
  - `:392` `BoardMetricKind`：`subagents | teammates` 两 kind → 单一 `agents`。
  - `:433-444` 只保留 `kind === 'agents'` 的 `agents-outline` 机器人图标；删除 `teammates` 的 `users-outline` 分支。
  - `:561-587`：`agentCount = members.subagents`、`teammateCount = members.teammates`（只用于 hint）；`agentCount > 0` 时只推**一枚** `key="agents" kind="agents"`，`value={String(agentCount)}`，`title={t('board.card.agentsHint', { n, teammates })}`；旧两枚的 `metrics.push` 删除。
  - `:490` `BoardCardMetrics` 的 `members` prop、`:2201` `members={isPrimarySession ? task.sessionMembers : undefined}` 不变。
- `src/client/locales.ts:527`（zh）/ `:1761`（en）：删除 `board.card.subagentsHint` / `teammatesHint`，新增 `board.card.agentsHint` =「智能体 {n}：子 agent {n}，其中 teammate {teammates}」/ `Agents {n}: {n} subagents, including {teammates} teammates`。
- `src/client/styles.ts:3981`：只保留 `.dshc-card-metric[data-metric='agents']` accent（次级文字），删除 subagents / teammates 两条 accent。
- `src/client/types.ts`：`TaskSessionMembersView` 与 `TaskView.sessionMembers` 不变（Host 字段不变）。
- 契约 `docs/architecture/board-card-runtime-contract-patch.md` §5.5 更新为「v0.5.35 Client 合并为单枚「智能体 N」」。
- 测试：
  - `tests/client/card-layout.test.ts:313-345`：断言唯一 `kind="agents"` / `BoardMetricIcon kind="agents"`、`value={String(agentCount)}`、tooltip 参数 `teammates`、旧 `kind="subagents"` / `kind="teammates"` / `key="teammates"` / users-outline 路径不存在、顺序 `context → agents → priority → verdict`。
  - `tests/client/board-styles.test.ts:46-55`：agents accent、旧两条 accent 已删除、容器查询保留。
  - `tests/client/harness/board-session-members.mjs`（17 checks）：仅一枚 agents 胶囊（旧胶囊 0 个）、both 14/14、running 6/6（截图同款「迁移 Qwen Realtime 到 C++ 并改接测试页面」）、subagent-only 1/0、全 teammate 2/2、teammate-only 合成态 0/2 不显示、none/旧 Host 不显示、tooltip 精确（含 teammate 0）、实时更新仍只一枚。
  - `CHANGELOG.md` 顶部新增 0.5.35。

## 3. 验证

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/Client | **1373/1373 PASS** | `evidence/test.log` |
| `pnpm build` | PASS | `evidence/build.log` |
| verify-bundle | `ok=true`, `failed=[]`, client **1,312,821 B** | `evidence/verify-bundle.json` |
| 全量 client harness | **41 脚本 / 38 份汇总 / 1447 checks / 0 FAIL**；`board-session-members` 17/17 | `evidence/harness.log` |
| Chrome before/after 几何 | **1152/1152**；24 场景（12 before + 12 after）；after 每场景 85 checks | `evidence/geometry.json` |
| 每卡成员胶囊数 | before：4 卡 2 枚 + 3 卡 1 枚（合计 11）；after：**6 卡各 1 枚（合计 6），0 枚卡 3 张**；12 个 after 场景逐卡一致 | `evidence/summary.json` |
| 产物 SHA256 | client `a2028170…`；window `873e5150…`（共享 locale 重建，1,193,667 B）；host session-members 未改 `ed95728f…`；native 未改 `ad975b38…` | `evidence/built-sha256.txt` |

**Chrome 矩阵**：9 卡 fixture（draft 12/9、proposed 1/0、queued 2/2、running 6/6、blocked 3/0、review 14/14、done 0/0、legacy 无字段、旧 teammate-only 0/2）。after 断言（每场景 85 checks × 12）：

- 页面/每卡无横向溢出、无越界子节点；9 卡渲染；
- 每卡指标 kind 精确：有成员的 6 卡 `context → agents → priority`（running 前有 duration/steps/tokens；review 尾部 verdict 仍在）；`t-zero-teamonly`、`t-done`、`t-legacy` 无 agents 胶囊；
- 每卡 `memberPills` = 1（有成员）或 0（0/旧 Host/合成态）；**max ≤ 1**；旧 `subagents`/`teammates` kind 全 0；
- agents 胶囊值精确（12/1/2/6/3/14）、`title===aria` 精确（含「子 agent N，其中 teammate M」）、机器人图标路径（不是 users-outline）、图标中心偏差 ≤0.75px（实测 0）、chip 不溢出。
- before 只记录几何/胶囊分布（用于前后量化）：before 4 卡显示 2 枚（t-draft、t-queued、t-running、t-review），3 卡 1 枚，2 卡 0 枚 → after 2 枚卡 0、1 枚卡 6、0 枚卡 3。

**截图（`shots/`，12 张）**：`before-1440-dark-natural.png` / `after-1440-dark-natural.png`（截图同款 6/6 running + 14/14 review）、`before-1440-light-natural.png` / `after-1440-light-natural.png`、`before-1440-light-164.png` / `after-1440-light-164.png`、`before-1440-dark-164.png` / `after-1440-dark-164.png`、`before-1024-light-natural.png` / `after-1024-light-natural.png`、`before-1024-dark-natural.png` / `after-1024-dark-natural.png`。

对照示例（1440 暗色，截图同款 running 6/6）：before = `25% [robot 6] [users 6] P1` 两枚；after = `25% [robot 6] P1` 一枚，`title` =「智能体 6：子 agent 6，其中 teammate 6」。review 14/14：before `25% 14 14 P1 5/5` → after `25% 14 P1 5/5`。

## 4. 发布与安装

- **版本**：`0.5.34 → 0.5.35`。实现提交 `cd432e2c6ce55487eade5c1cca73ca364363dd7c`（`fix(board): 两枚成员胶囊合并为一枚「智能体 N」 — v0.5.35`）；annotated tag `v0.5.35`（tag object `3dc3ae3569aafff7dd1ec749633593109b9cdf7b` → `cd432e2…`，`git cat-file -t` = `tag`）；`master` 与 tag 已 push（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.35>。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets-sha256.txt` / `evidence/download-sha256.txt` / `evidence/gh-release-view.json`）：
  - `dsh-commander-0.5.35-release.tgz` — SHA256 `5e92c7105c5c39b788a066f81ba44e68e6931bc5e42e92ba1a92a621b2ac13c9`（3,222,411 B，119 files；解包后 **无 `scripts.prepare`**、version `0.5.35`；`lib/client.js a2028170…` / `lib/window.js 873e5150…` / host session-members 未改 `ed95728f…` / native 未改 `ad975b38…` 与仓库构建一致；`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **安装 desktop profile**：旧包（0.5.34）备份到 `/tmp/dsh-commander-before-release-0.5.35/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（application `restart-required`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.35/dsh-commander-0.5.35-release.tgz` → **version `0.5.35`、application `restart-required`**（`restartReason: unmanaged-plugin`，warnings `[]`）。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.35`、无 `prepare`、profile 依赖指向 v0.5.35 release tarball；`lib/client.js` / `lib/window.js` / `lib/host/query/session-members.js` / native shell 四项 SHA 与仓库构建逐项一致。
- **生效方式**：仅 Client 侧改动（`lib/client.js` 重建 + 共享 locale 的 `lib/window.js` 重建；Host / native 未改）→ 先手动**硬刷新（⌘R）**；若仍加载旧 Client，再手动完全退出并重开 DSH。**未自动重启**、未创建任何重启任务。

## 5. 未验证 / 风险

- 未在重启后的 live desktop 页面逐项点击验收（按规则不自动重启）。证据来自真实生产构建的 jsdom harness、Chrome 生产构建前后矩阵与截图、Host 集成测试（Host 未改）。
- `teammates` 仅用于 tooltip 明细；若未来 DSH 把 teammate 拆成独立非 subagent 类型，需重评「智能体 N」总数口径（本轮按用户确认保持 N=subagents）。
- 旧 teammate-only 合成态 `{0,2}` 按 `N=subagents=0` 规则不显示（Host 不会产生：teammate ⊆ subagent）；已在 harness 覆盖。
- 窄卡 164/196 下 `agents` 胶囊因少了一枚通常与 context 同行或按既有 flex-wrap 换行；无溢出、无错位（几何 924→ 本轮 1152/1152）。未做高 DPI/其他字体专项验收。
- 仅 Client 侧改动，Host 文件与 native 不变；`lib/window.js` 因共享 locale 重建（内容变化，需随 release 安装）。`dsh` CLI（PATH）仍是 0.2.2-rc.2，未做 rc5 隔离真实 Host e2e。

## 6. 结论关键词

- `positive` 两枚成员胶囊合并为一枚智能体 N
- `positive` 6/6 只显示一个 6
- `positive` tooltip 写明子 agent N，其中 teammate M
- `neutral` 口径未改 teammate ⊆ subagent
- `warn` 仅 Client 改动 先硬刷新 ⌘R
