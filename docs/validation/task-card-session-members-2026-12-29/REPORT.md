# 任务卡显示主会话的子 agent / teammate 数（v0.5.34 · 2026-12-29）

> 范围：`packages/dsh-commander` Host 新增只读计数通道 `sessionMembers`，Client 在 `BoardCardMetrics` 渲染两枚 `icon + 数量` 胶囊；不改状态机、存储、路由语义与原生壳。
> 基线：`origin/master` `7285987`（v0.5.33）。
> 证据：`evidence/`（typecheck/test/build/harness/geometry/real-data-check、产物 SHA）、`shots/`（Chrome 截图）。

## 0. 结论

1. **数据来源与口径**（DSH 0.3.0-rc.5 实读）：根 session 的 `subagentCatalog` 子树（`ctx.subagents.listDescendants(rootSessionId)`，只读、不加载 Agent）→ `subagents`；`agentTeam` 投影 `enabled === true` 时其中 **continuable** 后代 → `teammates`。根自身（Lead）不计；含孙级；按 Session id 去重；历史累计（不分 active/inactive）。DSH rc.5 没有独立 teammate 实体，**teammate ⊆ subagent**、可重叠；Team 关闭 → teammates 0。旧 `team/member` 只是历史名册，不参与计数。
2. **Host / Client**：`TaskView.sessionMembers = { subagents, teammates }` 加法字段（旧 Host 缺省 → 不显示）；snapshot 批量 refresh + `subagent/catalog` / `team/mode` / `team/task` 事件驱动刷新后重推整行 `task.updated`。卡片在 context 与 priority 之间显示两枚同规范 tint 胶囊：**DSH `agents-outline` 机器人图标 + 子 agent 数**、**`users-outline` 双成员图标 + teammate 数**（**只显示 ICON + 数量**，文字说明在 `title`/`aria-label`）；0 / 缺省不显示。
3. **验证**：typecheck PASS；全量 **1373/1373**；build / verify-bundle PASS；全量 client harness **41 脚本 / 1445/1445 checks**；Chrome 生产构建几何 **924/924**（明暗 × 1440/1024 × 自然与强制 164–252 窄卡，8 卡/场景，含 6 张截图）；真实数据只读核对 **6/6**（693 个带主会话任务中 21 个有 subagent：19 subagent-only + 2 both；样本 14/14、1/0、3/0、0/0；含孙级真实会话 7/7，depth 1–2，与原始日志一致）。
4. **发布**：版本 **0.5.34** 已发 GitHub Release 并安装 desktop profile；**未自动重启 DSH**。Host + Client 均改（新增 `lib/host/query/session-members.js`）→ 需要用户手动 **⌘Q 完全退出并重开 DSH** 生效。

## 1. 口径与数据来源（实读，不猜）

已读安装包 `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/`（`@deepseek-ai/dsh` `0.3.0-rc.5`）：

| 依据 | 位置 | 结论 |
|---|---|---|
| `subagentCatalog` 投影 | `dsh-subagent/src/catalog.ts:130-140` | 父 Session 拥有直接子级目录；`inheritedEventCount` 之前的事件（fork 继承）不计；条目带 `childId` / `mode`（continuable、one-shot、external、unknown）/ `name` / `label` |
| 递归遍历 | `dsh-subagent/src/list-children.ts:83-148` | `listDescendants(rootSessionId)`：稳定 pre-order、visited 去重、external 为叶、one-shot/unknown 可继续；unknown mode / 不可读子目录产生 diagnostic；**不加载 Agent** |
| 公开服务面 | `dsh-subagent/src/index.ts:465-467` | `SubagentRuntime.listDescendants(rootSessionId, signal?)` |
| Team 开关 | `dsh-agent-team/src/index.ts:94-97` | `agentTeams.isEnabled()` = 根的 `agentTeam` 投影 `enabled === true`；`team/mode` 事件写入根 Session |
| Team 成员校验 | `dsh-agent-team/src/task-board.ts:238-241` | `member = descendants.find(entry => entry.kind !== 'diagnostic' && entry.mode === 'continuable' && entry.id === target)` |
| `list_agents` 定义 | `dsh-tool-subagent-control/README.md:62` | “lists the root and all reachable continuable descendants” —— 可寻址成员只包含 continuable 后代；根是 `lead` |
| teammate 无独立实体 | `dsh-agent-team/README.md:12,63,126` | “adds a durable shared task board to an existing subagent tree”；“teammates are subagents”；历史 `team/member` 只保留在日志，不授权 |
| Team 模式 | `dsh-agent-team/README.md:28` | 默认关闭；关闭只隐藏 Team 工具/引导，子 agent 树仍在 → Team 关闭时 teammate=0 |

**统计口径（写死并测试）**

- **subagents**：根 Session 的 `subagentCatalog` 子树内所有可达后代（任意 depth，含孙级；`continuable` / `one-shot` / `external` / `unknown`；按 Session id 去重；历史累计，不区分 running）。**排除根自身**。`listDescendants` 的 diagnostic 行（unknown mode / 子目录不可读）本身是父目录已记录的 child id，计入 subagents、不计 teammate。fork 继承事件（`seq < inheritedEventCount`）按投影口径排除。
- **teammates**：根 `agentTeam` 投影 `enabled === true` 时，上述后代里 `kind:'child' && mode:'continuable'` 的去重数（= `list_agents` 中除 `lead` 外的可寻址成员 / 可领 Team task 的 member）；排除根 Lead。**Team 关闭（或无投影）→ 0**。因 teammate ⊆ subagent，**Host 计数层不可能出现“teammate only”**（只有 subagent-only / both / none）；Client 展示层仍独立支持四态（直接给 `sessionMembers:{subagents:0,teammates:2}` 也只显示 teammate）。
- **无会话 / 无数据**：任务无 `primarySessionId` → 不带字段；无 `subagents` 服务 / `listDescendants` 抛错 / 空目录 → `{0,0}` 或字段缺省，Client 都不显示；旧 Host 无字段 → 不显示。
- **不重叠去重**：subagent 与 teammate 是重叠口径（不互斥），两者各自按 Session id 去重；不做 “subagent - teammate”。

**真实数据核对**（`evidence/real-data-check.json`，只读 `~/.dsh/storages/commander/commander.sqlite3` + `session_projcache` + zstd 原始日志）：

- 带 `primary_session_id` 的任务 693 个；其中 21 个主会话有 subagent（19 个 subagent-only；2 个 both）。
- `task_mxou33ls1c8c1c` / `task_mxnh68rd26e58e`（同一根 `session-7c6879d2…`，Team on）：`subagents=14, teammates=14`；原始日志 14 条 `subagent/catalog`、全部 continuable、`team/mode enabled=true`、`inheritedEventCount=0`，一致。
- `task_mxpzt3bi919d36`：`1/0`（原日志 1 条 catalog）；`task_mx78ix8o210467`：`3/0`（原日志 3 条 catalog，无 team/mode）；`task_my86rdoo53af02`：`0/0`。全部与原始日志独立计数一致。
- 含孙级的真实会话 `session-1c57c360…`（非 task 主会话）：`subagents=7, teammates=7`，depth 1–2（其中 1 个孙级），与递归原始日志 7 个 childId 一致。

## 2. 改动（文件:行）

**Host**

- 新增 `packages/dsh-commander/src/host/query/session-members.ts`（283 行）
  - `:15-20` `TaskSessionMembers`；`:23-31` `SessionMembersTracker` 接口。
  - `:36-88` `parseDescendantRows`、`membersFromDescendantRows(rows, teamEnabled)`、`teamEnabledFromProjectionRead(read)`：subagents=去重全部行，teammates=Team 开启时 `kind:'child' && mode:'continuable'` 去重。
  - `:91-283` `createSessionMembersTracker`：live 根 `sessionProjections.getProjections(session, ['agentTeam'])`；冷根 `sessionQuery.listSessions()` header → `getProjectionsFromCache(header, ['agentTeam'])`；`ctx.subagents.listDescendants(root)`；`refresh()` 批量；`subscribe()` 监听 `subagent/catalog` / `team/mode` / `team/task`（`:89`），用 `descendantsByRoot` 把后代会话的 catalog 事件归因回根，微任务后刷新、值变化才回调。任何缺失/异常 → 缓存清除、字段缺省。
- `src/host/api/state.ts`：`:126-128` TaskView `sessionMembers?`；`:203-206` SnapshotDeps 读取器；`:284`/`:354` `buildTaskView` 透传；`:526-536` 快照对全部带 `primarySessionId` 的活跃任务批量 refresh（失败 → undefined）；`:642-643` 行上挂 `sessionMembers`。
- `src/host/index.ts`：`:230,247` `emitTaskChange` 附 tracker 缓存；`:477-487` 创建/订阅/dispose（`onMembersChange` → `taskIndex.idsByPrimarySession` → `broadcastTaskChange`）；`:940` 传给 API。
- `src/host/api/server.ts:145-148` ApiDeps；`src/host/api/routes/handlers.ts:50` snapshotOf 透传。

**Client**

- `src/client/types.ts:447` `TaskView.sessionMembers?`；`:468-475` `TaskSessionMembersView`。
- `src/client/BoardPage.tsx`：`:392` `BoardMetricKind` + `subagents`/`teammates`；`:433-446` `agents-outline` 机器人线性图标（DSH primitives 同源路径）；`:448-460` `users-outline` 双成员线性图标；`:490` `BoardCardMetrics` 新 `members` prop；`:575-601` 在 context 之后、priority 之前推两枚 `BoardMetric`（`value={String(count)}`，`title/aria=board.card.*Hint`，0 不渲染）；`:2201` 只在 `isPrimarySession` 传 `task.sessionMembers`（历史轮不冒充）。
- `src/client/styles.ts:3981-3982` 两枚指标的 accent（subagents 次级文字 / teammates 看板强调）——复用同一条指标带与既有容器查询，无新布局宽度规则。
- `src/client/locales.ts:527-528`（zh）/ `:1762-1763`（en）新增两条 hint；卡片只显示 ICON + 数字。

**契约 / 测试 / 验证**

- `docs/architecture/board-card-runtime-contract-patch.md` 新增 §5.5（字段、口径、数据源、实时、降级）。
- `tests/unit/session-members.test.ts`（新，7 条）：none / subagent-only / both、Team 关闭、孙级、去重、diagnostic、非法输入、live/冷读、缺服务、抛错清缓存、事件归因/变化回调。
- `tests/integration/session-members-host.test.ts`（新，2 条）：真实 Host `apply` 快照带 `sessionMembers`（live/冷/无主会话），SSE `subagent/catalog` → 3/2、`team/mode` → 3/0；缺 `subagents` 降级。
- `tests/client/card-layout.test.ts:313`、`tests/client/board-styles.test.ts:46`：DOM 顺序、icon wrapper、仅数字 value、hint、口径/样式断言。
- `tests/client/harness/board-session-members.mjs`（新，15 checks）+ `run-harness.mjs` 列表：both / subagent-only / teammate-only（展示层）/ none / 旧 Host / 实时更新 / zh-en / 图标居中 / 顺序。 
- 验证夹具：`docs/validation/task-card-session-members-2026-12-29/{fixture.mjs,scripts/{cdp.mjs,geometry.mjs,real-data-check.mjs}}`、`evidence/`、`shots/`。

## 3. 验证

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（exit 0） | `evidence/typecheck.log` |
| 全量单测/集成/Client | **1373/1373 PASS**（1362 baseline + 11 new） | `evidence/test.log` |
| `pnpm build`（host + client + window） | PASS | `evidence/build.log` |
| verify-bundle | `ok=true`, `failed=[]`, client 1,314,644 B | `evidence/verify-bundle.json` |
| 全量 client harness | **41 脚本 / 38 份汇总 / 1445 checks / 0 FAIL**；`board-session-members` 15/15 | `evidence/harness.log` |
| Chrome 生产构建几何 | **924/924** 断言：12 场景（明/暗 × 1440 自然+252/220/196/164 强制 + 1024 自然），8 卡/场景 = 96 卡例 | `evidence/geometry.json` |
| 真实数据只读核对 | **6/6**（见 §1；693 任务分布、5 个 task 样本 + 1 个孙级真实会话） | `evidence/real-data-check.json` |
| 产物 SHA256 | client `d7cb509e…` / window `64bb1373…` / host session-members `ed95728f…` / native 未改 `ad975b38…` | `evidence/built-sha256.txt` |

**Chrome 几何/截图覆盖**：真实 `lib/client.js` 内嵌 CSS + 8 卡 fixture（both 14/14、sub only 2/0、team only 0/2、none 0/0、旧 Host 缺省，覆盖 draft/proposed/queued/running/blocked/review/done）。每场景断言：

- 页面 / 每张卡无横向溢出、无越界子节点（`metricOut=0`）；
- 指标顺序 `context → subagents → teammates → priority → verdict`（running 前面保留 duration/steps/tokens；只有 subagent 时紧跟 context，只有 teammate 时同理）；
- `subagents`/`teammates` 都有 `.dshc-card-metric-icon` wrapper + 线性 SVG；图标中心与 value 中心偏差 ≤0.75px（实测 0）；`title===aria-label` 且含数量与“子 agent / teammate”；chip 自身不溢出；
- 0、缺省（旧 Host）不出现对应指标；
- 1440/1024 自然宽度 + 1440 强制 252/220/196/164 窄卡，暗/亮两主题全过。

截图（`shots/`）：`members-1440-light-natural.png`、`members-1440-dark-natural.png`、`members-1024-light-natural.png`、`members-1024-dark-natural.png`、`members-1440-light-164.png`、`members-1440-dark-164.png`。

## 4. 发布与安装

- **版本**：`0.5.33 → 0.5.34`。实现提交 `a4b11e0ddb390833345cf7feacef80066a5eccc4`（`feat(board): 任务卡显示主会话子 agent / teammate 数 — v0.5.34`）；annotated tag `v0.5.34`（tag object `11141b5660f6512a715b58ca755d59f4d17e3125` → `a4b11e0…`，`git cat-file -t` = `tag`）；`master` 与 tag 已 push（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.34>。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets-sha256.txt` / `evidence/download-sha256.txt` / `gh-release-view.json`）：
  - `dsh-commander-0.5.34-release.tgz` — SHA256 `e668442133f2fe52c356b25bcd418700aa4aab0fd78baabdb27ddf59d994b7f3`（3,222,622 B，119 files；解包后 **无 `scripts.prepare`**、version `0.5.34`；`lib/client.js d7cb509e…` / `lib/window.js 64bb1373…` / `lib/host/query/session-members.js ed95728f…` / native `ad975b38…` 与仓库构建一致；仅比 v0.5.33 多 `lib/host/query/session-members.js`；`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **安装 desktop profile**：旧包（0.5.33）备份到 `/tmp/dsh-commander-before-release-0.5.34/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（applied）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.34/dsh-commander-0.5.34-release.tgz` → **version `0.5.34`、application `restart-required`**（`restartReason: unmanaged-plugin`，warnings `[]`）。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.34`、无 `prepare`、profile 依赖指向 v0.5.34 release tarball；`lib/client.js` / `lib/window.js` / `lib/host/query/session-members.js` / native shell 四项 SHA 与仓库构建逐项一致。
- **生效方式**：Host + Client 均改（新增 `lib/host/query/session-members.js`）→ 用户**手动 ⌘Q 完全退出并重开 DSH**（只硬刷新加载不到新 Host 字段）；**未自动重启**、未创建任何重启任务。
- 说明：打包时发现 `lib/host/store/commands.js` 是历史遗留构建产物（源文件已不存在、未被引用），已在本地 `lib/` 删除后重打包，确保 release 只比 v0.5.33 多一个新 Host 文件；`lib/` 不入库，不影响源码与 git 提交。

## 5. 未验证 / 风险

- **未在重启后的 live desktop 页面逐项点击验收**（按规则不自动重启）。证据来自真实构建 bundle 的 jsdom/harness、Chrome 生产构建几何/截图、真实投影缓存 + 原始日志核对、Host 集成测试（fake ctx）；未做 DSH 0.3.0-rc.5 隔离真实 Host e2e（v0.5.27 曾用临时 rc5 副本，本次未重复）。
- **teammate 口径是推断出的当前语义**：DSH 0.3.0-rc.5 无独立 teammate 实体/成员 API，`teammate = team 开启时 continuable 后代`（依据 `list_agents` / task-board member 校验）。若后续 DSH 增加独立 teammate 类型/成员计数 API，需要改 `session-members.ts` 的映射。旧 `team/member` 历史名册未计入（按 DSH“历史记录不授权”语义）。
- **`subagents` 含 diagnostic 行**（unknown mode / 子目录不可读）；这是父 catalog 实际记录的 child id，但如果后续要严格只计可完整解析的 child，需要调整并重新评估。
- **旧宿主兼容**：`engines.dsh` 仍允许 0.2.x/更早 0.3.x；无 `subagents` 服务时 `sessionMembers` 字段缺省（不显示），未在 0.2.x 实机验证。
- **刷新边界**：只监听 `subagent/catalog` / `team/mode` / `team/task`；若 session 被删除或投影变化但没有这些事件，计数在下一次快照 refresh 时才更新。
- 几何验证的 0.75px 居中容差与 1x 像素取整；窄卡 164 下两枚新指标会换到下一行（flex-wrap，既有规范），不保证与旧版行高相同（内容增加）。
- 本机 `dsh` CLI（PATH）为 0.2.2-rc.2；桌面 0.3.0-rc.5 的验证通过 app.asar 实读与真实数据核对完成。

## 6. 结论关键词

- `positive` 子 agent / teammate 分列 ICON+数量
- `positive` 真实计数 14/14 与日志一致
- `positive` 0 与旧 Host 缺省不显示
- `neutral` teammate 是 continuable 子集
- `warn` 需手动完全退出重开 DSH
