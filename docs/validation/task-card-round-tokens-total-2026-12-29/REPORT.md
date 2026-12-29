# 任务卡「本轮 token 用量」= 主会话 + 子 agent + teammate 合计（v0.5.40 · 2026-12-29）

- 任务：队列第 3 张「修正任务卡本轮 token 为会话及子代理合计」第 1 轮（dsh-commander 工作区）。
- 基线：`master` `a36aa55`（v0.5.39；实现提交 `acbeea2`，annotated tag `v0.5.39`；desktop profile 已安装 0.5.39 未重启）。未回退前两张（v0.5.38 / v0.5.39）的改动；未改 `sessionContext.pct` 既有口径与 `contextThreshold` 轮换逻辑。
- 范围：`packages/dsh-commander` Host + Client；不改 DSH 宿主核心；未触碰无关 dirty 文件（`docs/prototypes/`、`docs/research/…`、`prototype/*` 等）。

## 0. 结论

1. **口径修正**：任务卡「本轮 token 用量」= 主会话本轮 + 其全部 subagent 与 teammate 后代本轮（任意深度嵌套）之和。纳入：所有可达后代会话中，`event.time >= roundStartAt`（当前任务轮）的 `assistant/message` / `assistant/attempt` usage，沿用既有 token 口径 `input + cacheRead + cacheWrite + output`（reasoning 已含在 output，不重复加）。排除：上一轮/历史累计、本轮开始前事件、fork 继承前缀（`seq < inheritedEventCount`）、同一事件重放/重复 seq、同 turn+step 的重复样本（替换）、同一会话同时被列为 subagent 与 teammate 的重复（按会话 id 一次）。**不取**会话级 `tokenUsage` 累计投影。
2. **数据来源（DSH 0.3.0-rc.5 实读 + 真数据）**：后代清单 `ctx.subagents.listDescendants(rootSessionId)`（任意 depth；`teammate ⊆ continuable subagent`，无独立 teammate 实体）；每个会话的完整日志与继承前缀取 `sessionQuery.readSession(sessionId)` 的 `SessionLogSnapshot { events, inheritedEventCount }`（回退 live Session）。真日志样本 `task_my8fvmqvb03122` round 3：主会话 **38,192,989** → 合计 **54,210,947** tokens（3 个子会话 2,992,513 + 3,929,184 + 9,096,261 = 16,017,958），7/7 校验通过。
3. **实时与降级**：子会话 usage 事件经既有 `session/event` → `task.updated` 实时刷新合计；`subagent/catalog` 触发整棵后代树重枚举并补读新后代日志；子会话事件不改主会话 steps / contextPct / activity。读不到/样本无效 → `roundTokensComplete=false`（卡片数值 `≥` 下限 + tooltip 写缺失数/清单不完整），不把缺失当 0；无有效样本保持 `roundTokensTotal` 缺省。旧 Host 只有 `roundTokens` → 旧文案回退，不声称合计。
4. **测试**：typecheck PASS；全量单测/集成/client **1432/1432 PASS**（+17 新用例）；build / verify-bundle PASS（client 1,327,954 B / window 1,205,568 B）；全量 client harness 42 脚本 / 37 份汇总 / **1391 checks / 0 FAIL**（新 `board-round-tokens.mjs` 22/22）；Chrome 生产构建几何 **720/720**（12 场景 × 8 卡 × 断言）；真实数据只读复算 **7/7**。
5. **发布与安装**：`0.5.39 → 0.5.40`；commit / annotated tag / GitHub Release / desktop profile 安装核对见 §5；Host + Client 均改 → 需用户**手动完全退出并重开 DSH** 生效；**未自动重启**。

## 1. 口径与数据来源（实读，不猜）

| 依据 | 位置/样本 | 结论 |
|---|---|---|
| 既有本轮 token | `src/host/query/task-runtime.ts` §5.1 契约 | `roundTokens = inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`，`time >= roundStartAt`，同 turn+step 替换、retry 清槽 |
| 后代遍历 | `@deepseek-ai/dsh-subagent` `listDescendants` / `subagentCatalog` | 根的全部可达后代（任意 depth；visited 去重；`origin==='subagent'`）；teammate 是 Team 开启时的 continuable 后代，无独立实体 |
| 每会话日志 + 继承前缀 | `@deepseek-ai/dsh-session-query` `readSession(): SessionLogSnapshot` | 返回 `events` 与 `inheritedEventCount`；fork 子会话日志保留父会话旧 seq/时间戳（真实 seeded 样本 `session-e98552d3…` inheritedEventCount=1559、`session/end-seed` seq=1559） |
| 继承前缀必须排除 | 同上 + 真实 logs | 否则子会话日志里拷贝的父会话 usage 会被再次计入 → 与主会话重复 |
| 真实任务样本 | `task_my8fvmqvb03122` round 3（review，主会话 `session-381b7bec…`） | 主会话本轮 62 条 assistant/message；3 个子会话 19 / 26 / 73 条；主会话 38,192,989 → 合计 54,210,947 tokens（见 `evidence/real-data-check.json`） |

**计数边界（已写进契约 §5.1.1 与实现）**

- 只计 `event.time >= roundStartAt`（`roundStartAtOf`：优先本轮 dispatch.createdAt，否则 task.createdAt）；该轮所有 turn 相加，不按 turn 号截断（子会话/主会话各自 turn 编号不同）。
- 每会话所有 token fold 均过滤 `seq < inheritedEventCount`（fork 继承前缀）；缺失 seq 的旧 fake 事件保留（真实日志恒有 seq，seq 从 0 开始，`0` 是合法 seq 不作为缺失）。
- 每会话独立 `lastSeq` 水位：水合读到的日志 + 后续同一/更小 seq 的重放不重复累计；`assistant/attempt` stream 与最终 `assistant/message` 同 turn+step 替换；retry-started 清替换槽后累加。
- 后代 id 去重并排除根自身；teammate 与 subagent 并集、同一 id 只计一次。
- 未改 `sessionContext.pct` / `contextPct`（仍只看主会话最近 provider usage 与 window），也未改 `contextThreshold` 轮换。

## 2. 改动（文件:行）

**Host**

- `packages/dsh-commander/src/host/session/session-records.ts`：`:453-506` 新增 `SessionLogRead` / `readSessionLog`（`readSession` → events+inheritedEventCount；回退 live Session 的 `inheritedEventCount`，缺失按 0；全部失败返回 `undefined`）；`readSessionEvents` 委托它。
- `packages/dsh-commander/src/host/dsh-types.ts`：`:155-176` `SessionLike` 加 `inheritedEventCount?`；`SessionsQueryService.readSession` 返回加 `inheritedEventCount?`。
- `packages/dsh-commander/src/host/query/task-runtime.ts`（核心）
  - `:32-70` `TaskRoundRuntime` 加法字段 `roundTokensTotal / roundTokensComplete / roundTokensSubagents / roundTokensMissing`；`:72-95` `RuntimeState` 增 `descendants`（每会话 state）/`descendantsKnown`/`mainMissing`/`refreshingDescendants`；`:105-120` deps 增 `readLog` / `listDescendants`。
  - `:230-298` 新增 `DescendantUsage` 与导出 `foldSessionRoundTokens(events, roundStartAt, inheritedEventCount)`（与主会话同口径；过滤继承前缀；返回 tokens/lastUsage/sawUsageEvent）；`computeRoundRuntime` 的 token 部分改为调用它（`:382`），新增 input `inheritedEventCount?`。
  - `:450-475` `defaultListDescendants`（`ctx.get('subagents').listDescendants` → 去重 id；缺失/抛错 → undefined）。
  - `:480-604` tracker：`usageFromLog`（完整日志 fold + 每会话 lastSeq 水位）、`recomputeTokenAggregate`（主+后代 → total/complete/missing/subagents；缺失不伪造 0）、`loadDescendants`（枚举、保留旧水位、只读新后代完整日志、失败留 missing 占位）、`refreshDescendants`（并发去重）。
  - `:606-694` `hydrate`：`readSessionLog` 读主会话（区分失败 vs 空日志）→ `computeRoundRuntime` → 建 state → `loadDescendants`；`ensure`：清单未知时重试枚举 + 既有 live/活动刷新。
  - `:746-807` 子会话事件分支：只更新后代 token（缺失日志重读恢复；继承前缀跳过；retry/替换同主会话）；`subagent/catalog` 整树刷新；不触碰主会话 steps/context/activity。
  - `:844-850` 主会话 catalog 事件 → 刷新后代 → 重新算合计；`:425-428` `viewOf` 输出新字段。
- 未改 `src/host/index.ts` / `api/*`：runtime 整行既有 SSE 链路自带新字段；snapshot 仍对所有 running 任务 `ensure`；子会话事件经既有 `session/event` 订阅。

**Client**

- `src/client/types.ts:319-326` `TaskRuntimeView` 加法字段。
- `src/client/BoardPage.tsx:527-565`：`roundTokenValue = roundTokensTotal ?? roundTokens`；`aggregate`/`partial` 判定；按 aggregate/partial/partial-unknown 选 tooltip key（含 window 后缀）；`partial` 时 value 加 `≥` 前缀。
- `src/client/locales.ts:543-548`（zh）/`:1792-1797`（en）：6 条新文案（合计 / 合计+window / 部分缺失（缺失数）/…window / 清单不完整 /…window）；`board.card.tokenHint*` 旧文案保留给旧 Host。
- 未改 styles / 布局规则（数值前缀 `≥` 复用既有胶囊；几何回归通过）。

**契约 / 测试 / 验证**

- `docs/architecture/board-card-runtime-contract-patch.md` §5.1 改题 + 新增 §5.1.1（字段、数据源、继承前缀、去重、实时、缺失降级、Client 规则）。
- 新增单测 `tests/unit/task-runtime-aggregate.test.ts`（10）：继承前缀 fold、主+subagent+teammate+孙级合计去重、跨轮+继承排除、`computeRoundRuntime` 继承截断、部分缺失 ≥ 下限、清单不可枚举、全无 usage 保持 undefined、实时 catalog/子会话增量/替换/retry/重复 seq/主指标不受影响、缺失恢复（两次）。
- 新增集成 `tests/integration/task-runtime-aggregate-host.test.ts`（3）：真实 Host `apply` 快照带合计、SSE 子会话 usage 实时更新、无 subagents 服务退化为 incomplete 下限。
- 新增 Client `tests/client/round-tokens-total.test.ts`（4）：源码 total 回退/partial/未知/旧文案、zh/en 文案与占位符、types 字段。
- 更新 `tests/client/board-metrics.test.ts` / `card-layout.test.ts` 源码断言；`tests/client/harness/run-harness.mjs` 注册新脚本。
- 新增 harness `tests/client/harness/board-round-tokens.mjs`（22 checks）：合计完整/部分缺失/清单未知/旧 Host 回退/指标顺序/图标/实时 SSE 转完整与转 partial/旧 Host 数据回退。
- 验证夹具：`docs/validation/task-card-round-tokens-total-2026-12-29/{fixture.mjs,scripts/{cdp.mjs,geometry.mjs,real-data-check.mjs},evidence/,shots/}`。

## 3. 验证

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1432/1432 PASS**（+17） | `evidence/test.log` |
| `pnpm --filter dsh-commander build`（host + client + window） | PASS | `evidence/build.log` |
| verify-bundle | `ok=true`, `failed=[]`，client 1,327,954 B | `evidence/verify-bundle.json` |
| 全量 client harness | 42 脚本 / 37 份汇总 / **1391 checks / 0 FAIL**；新 `board-round-tokens` **22/22** | `evidence/harness.log` |
| Chrome 生产构建几何 | **720/720**：12 场景（明/暗 × 1440/1024 × 自然+252/220/196/164），8 卡/场景（4 种 running token 形态 + 1.2M + queued/review/done） | `evidence/geometry.json`、`shots/` |
| 真实数据只读复算 | **7/7**：主会话 38,192,989 → 合计 54,210,947（3 子会话） | `evidence/real-data-check.json` |
| 产物 SHA256 | client `9a8ed207…` / window `503098b8…` / host task-runtime `11a35721…` / session-records `bec22808…` / native 未改 `ad975b38…` | `evidence/built-sha256.txt` |

几何断言：页面/每卡无横向溢出、无越界子节点；running 5 卡（完整合计 20k、部分缺失 ≥12.3k、清单未知 ≥5k、旧 Host 12.3k、1.2M）的 token 值/精确值/title==aria/图标居中 ≤0.75px/chip 无溢出/顺序 duration→steps→tokens→context→priority；tooltip 含「主会话 + 子 agent + teammate 合计」；非 running 卡不渲染 tokens。截图命名 `shots/tokens-<viewport>-<theme>-<width>.png`（自然宽 + 164 窄卡）。

## 4. 合计示例 / 前后对照

真实任务 `task_my8fvmqvb03122`（round 3，review；只读 `~/.dsh` 数据 + 原始 zstd 日志复算）：

| 会话 | 角色 | 本轮 assistant/message | 本轮 tokens（同既有口径） |
|---|---|---|---|
| `session-381b7bec…` | 主会话 | 62 | 38,192,989 |
| `a8531075…` | subagent（continuable） | 19 | 2,992,513 |
| `13948d9d…` | subagent（continuable） | 26 | 3,929,184 |
| `f4825096…` | subagent（continuable） | 73 | 9,096,261 |
| **合计** | | **180** | **54,210,947** |

- v0.5.39（旧）卡片：`38192989`（主会话）→ 显示 38.2M。
- v0.5.40（新）卡片：`roundTokensTotal = 54,210,947` → 显示 54.2M；`roundTokens` 仍 38,192,989；`roundTokensSubagents = 16,017,958`；`roundTokensComplete = true`；`roundTokensMissing = 0`。
- 单测合成示例：主 1,175 + sub 15 + teammate 30 + 孙 10 = **1,230**（`roundTokensTotal`），`roundTokensSubagents=55`，完整。

## 5. 发布与安装

- **版本**：`0.5.39 → 0.5.40`（`packages/dsh-commander/package.json:3`）。
- **提交与 tag**：实现提交 `0532c1c4ccf71f18ad2b7c8d1aa650f75b4a3944`（`fix(board): 任务卡本轮 token = 主会话 + 子 agent + teammate 合计 — v0.5.40`）；annotated tag `v0.5.40`（tag object `bf7698132170c372e67b3a8056eb82d3d0186205` → `0532c1c`，`git cat-file -t` = tag）；`master` 与 tag 已 push（`evidence/refs-lsremote.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.40>（`evidence/gh-release-view.json`）。
- **Release 资产**（回下载 SHA 与本地一致：`evidence/assets-sha256.txt` / `evidence/download-sha256.txt`）：
  - `dsh-commander-0.5.40-release.tgz` — SHA256 `10a6cd0b78d4501308fa712ee6c55a2eb475f2f0f54bfebe077be95e6c7db464`（3,342,416 B；122 files；解包 `version 0.5.40`、**无 `scripts.prepare`**；包内 `lib/client.js 9a8ed207…` / `lib/window.js 503098b8…` / `lib/host/query/task-runtime.js 11a35721…` / `lib/host/session/session-records.js bec22808…` / native shell `ad975b38…` 与仓库构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop profile 安装**：旧版 0.5.39 备份到 `/tmp/dsh-commander-before-release-0.5.40/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（changed=true, application=restart-required, warnings=[]）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.40/dsh-commander-0.5.40-release.tgz` → `enabled=true, version=0.5.40, application=restart-required, restartReason=unmanaged-plugin, warnings=[]`；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.40`、无 `scripts.prepare`、profile dependency 指向 v0.5.40 release tarball；`lib/client.js` / `lib/window.js` / `lib/host/query/task-runtime.js` / `lib/host/session/session-records.js` / native shell 五项 SHA 与仓库构建逐项一致。
- **生效方式**：Host + Client 均改 → 用户**手动完全退出并重开 DSH（⌘Q 后重开）**生效；只硬刷新无法加载新的 Host 字段；未创建任何重启任务/定时脚本。

## 6. 未验证 / 风险

- **未在重启后的 live desktop 逐项点击验收**（按规则不自动重启）；证据来自生产构建 bundle 的 jsdom harness、Chrome 几何/截图、真实投影缓存+原始日志复算、Host 集成测试（fake ctx）。未在本轮重跑隔离真实 DSH 0.3.0-rc.5 全流程 e2e。
- **teammate 语义基于 rc.5**：无独立 teammate 实体，teammate 是 Team 开启时的 continuable 后代（⊆ subagent）；若未来 DSH 增加独立 teammate 类型/成员 API，需要改后代枚举映射（当前按 `listDescendants` 返回的后代 id 并集）。
- **旧 DSH 无 `subagents` 服务**：新 Host 只能报主会话下限并标 `complete=false`（Client 显示 `≥` + 「子会话清单不完整」）；这是有意的诚实降级，不是完整合计。旧 **Commander Host**（不返回新字段）→ Client 回退旧文案，不声称合计。
- **继承前缀依赖 `readSession` 的 `inheritedEventCount`**：live 回退路径读 `Session.inheritedEventCount`；极旧宿主缺该字段时按 0（可能把 seeded fork 的继承前缀计入，但旧宿主通常无 fork seeded 子会话）。DSH 0.3.0-rc.5 实读日志确认该字段存在。
- **性能**：hydration 会读取每个后代的完整日志（按任务轮过滤），紧接到 catalog 增员也会补读新后代日志；运行中任务规模较大（几十个后代、长日志）时首次/新增后代水合成本增加，但只在 hydrate/catalog 时发生。未做大样本压测。
- **子会话事件归属**依赖已枚举的 `descendants` 映射；若 `subagent/catalog` 事件丢失且后代在此之后活动，可能要等 `subagents` 服务/下一次重建或 catalog 事件才能补读（`ensure` 只在清单未知时重试枚举，已知后不每快照重列）。DSH rc.5 的正常链路下 catalog 事件随子会话创建写入父日志（与 session-members 相同依赖）。
- 几何验证为 1x DPR、Chrome headless；`≥` 前缀在极端窄卡仍走既有 flex-wrap（与所有指标一致），未测 2x/hiDPI。
- **真实样本只有一个带子会话的 review 任务**（live 数据分布：只有 `task_my8fvmqvb03122` 这一个可复算的带后代任务，3 个子会话无嵌套）；嵌套/更深链路由单测与真实会话 catalog 统计（前期 session-members 调研含 depth 2 样本）覆盖，而非 live 任务实算。
- **结论关键词**：`positive` 合计口径已修正 / `positive` 真实数据前后 38.2M→54.2M / `positive` 缺失时显示≥下限 / `neutral` teammate 含于 subagent / `warn` 需手动完全退出重开 DSH
