# 工作区摘要更新后设置页不显示/延迟显示 — 根因排查与修复

- 任务：`task_my1dgdg20bc47a`
- 日期：2026-12-24（Asia/Shanghai）
- 环境：macOS 26.7.1；DSH 0.3.0-rc.4（`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar`，Node 24.22.3）；dsh-commander v0.4.17（desktop profile `~/.dsh/profiles/desktop/node_modules/dsh-commander`）；仓库 `master` 基线 `df1bba8`，本轮修复提交 **`206b796`**；本机 Node v22.22.2 / pnpm 11.22.0（测试）
- 本轮**未发布、未安装到 desktop profile、未重启 live**；未写 `~/.dsh`（除只读查询）。

## 0. 结论

**根因：Host 整帧 snapshot 的 `rev` 是「构建开始时」取的值，而构建是异步的。构建期间若有别的 SSE 广播推进了 `hub.rev`，客户端已经按 `id:` 应用了更高 rev；随后到达的 `snapshot` 的 `data.rev` 仍停在旧值 → 客户端 `applySnapshot` 的 rev 守卫（`src/client/state.ts:178`）把整帧当「旧快照」静默丢弃。** 工作区 `summary` 只随 snapshot 下发（没有独立事件），于是设置页一直显示旧值「未填写摘要 0/500」。

**为什么关闭再打开也没用**：DSH 0.3.0-rc.4 的 `SettingsRoot` 在关闭设置时卸载 `SettingsPanel`（`{open && …}`），重开只是重新挂载 `CommanderSettingsSection`。它读的是**同一个页面级 store**（client apply 时创建一次）里的旧 `state.workspaces`；修复前设置页挂载只调 `store.loadConfig()`，**没有 `store.refresh()`**（只有 `BoardPage` 挂载会 `refresh('board')`）。所以重开不会重新拉取工作区列表，仍显示旧快照。

**「几秒」从何而来**：不是固定的启动等待，也不是轮询周期。实测 `commander_workspace_update` 一次调用（含 store patch → snapshot 构建 → 广播）**836 ms**；同一时刻另一个运行中任务在 17:30:59.66 刚收到工具结果，它的 `taskRuntime` 150ms 合并窗口正好落在这次快照构建的 await 窗口里。snapshot 被丢以后没有任何定时重发，**只能等下一次完整 snapshot**（保存配置/工作区、`onTitlesWarmed` 广播、SSE 重连/refresh、看板挂载 refresh、页面刷新）。用户 17:33:53 的截图仍是 0/500，直到 17:40:52 才「现在看到了」——距写入 174 s（截图）到 593 s（确认），不是几秒的定时延迟。

**修复（本轮已做）**：
1. Host：新增 `snapshotAtHubRev()` / `broadcastSnapshot()`。snapshot 构建后先比对 `snapshot.rev` 与 `hub.rev`，不一致就重读（≤5 次，和 SSE attach 原循环同口径）；仍不一致就按当前 `hub.rev` 对齐整帧，并在**同一同步块**里 `broadcast`（中间不再 await）。所有整帧 snapshot 出口统一走它：`commander_workspace_update` 广播、`PUT /commander/config`、`PUT /commander/workspaces`、`onTitlesWarmed`、SSE attach 首帧、`GET /commander/state`（refresh/轮询）。
2. Client：`CommanderSettingsSection` 挂载时 `void store.refresh()`（重新打开设置即重新拉一次整帧快照）。

**验证**：typecheck PASS；`pnpm --filter dsh-commander test` **1231/1231 PASS**；`build` PASS；全量 client harness PASS（settings-v4 50/50）；`m0-e2e` 20/20、`m1-e2e` 56/56。两条新增 rev 对抗测试在旧 Host 代码上**失败**（见 §5），修复后通过。

## 1. 事故时间线（真实数据）

来源：指挥官会话 `session-c7c218d5-b1d1-42f6-926a-137baa7d3aa9` 的 `session.v4.jsonl.zstd`（`~/.dsh/sessions/--Users-lzx-Documents-deepseek-harness-commander--/…`）；football 会话 `session-b0789be3-5137-4e54-bce6-38246cdfc045`；commander sqlite `workspaces.summary_updated_at`。证据：`evidence/incident-timeline.txt`。

| 时刻 (+08) | 事件 |
|---|---|
| 17:30:59.181 | 指挥官 `commander_workspace_update` tool/call（seq 1337） |
| 17:30:59.193 | `summaryUpdatedAt=1798104659193`（sqlite 已落盘 485 字摘要） |
| 17:30:59.664 | **另一运行中任务**（football）`tool/result`（seq 385）；59.666 step/end；60.165 step/start |
| 17:31:00.017 | `commander_workspace_update` tool/result（seq 1338）→ **整个调用 836 ms** |
| 17:33:53.310 | 用户截图（seq 1367）：companion-life-ui 仍「未填写摘要 0/500」 → 距写入 **174 s** |
| 17:40:52.685 | 用户说「现在看到了」（seq 1460）→ 距写入 **593 s**（此前上一条回复刚建议用户刷新页面） |

同会话里 `commander_workspace_list` 的调用耗时 10–16 ms（同一 `collectWorkspaceDirectory` 成本），说明 836 ms 几乎都花在 `onWorkspaceChanged` 里的整帧 snapshot 构建 + 广播上，而不是 patch 本身。

## 2. 完整链路（修复前，带行号）

### 2.1 Host 写入 → 广播

1. `packages/dsh-commander/src/host/tools/index.ts:1355` `commander_workspace_update` 定义；`:1430` `deps.stores.workspaces.patch(entry.id, apply)`；`:1439` `await deps.onWorkspaceChanged?.(record)`（无 try/catch：异常会冒泡）。
2. `src/host/index.ts:502` `onWorkspaceChanged: async () => { await broadcastWorkspaceSnapshot?.() }`；`:878-884` `broadcastWorkspaceSnapshot = async () => { try { sse.broadcast('snapshot', await api.snapshot()) } catch (error) { logger.warn('[commander] workspace snapshot broadcast failed: …') } }`。
3. `src/host/api/server.ts:852` `api.snapshot = () => snapshotOf(deps)`；`src/host/api/routes/handlers.ts:34` `snapshotOf()` → `buildSnapshot({… rev: deps.sse.rev …})`（`:42`，**进入 buildSnapshot 前取 rev**）。
4. `buildSnapshot`（`src/host/api/state.ts:455`）在返回前有大量 `await`：`runtime.ensure`（`:466-471`）、`resolveTaskSessionState`（`:474-485`）、`workTimeline`（`:487-495`）、`resolveSessionTitles`（`:510-517`）、`buildWorkspaceViews`（`:523`，内 `listRegisteredWorkspaces` 再 await）、`resolveWorkspaceNames`（`:525`）。`workspaces` 列表（含 `summary`）在 `:523` 才构造。
5. `src/host/api/sse.ts:89-92` `broadcast(event,data){ rev += 1; for client writeEvent(…, rev) }`；`:37-45` `writeEvent` 写 `event: …\nid: ${rev}\ndata: ${JSON.stringify(data)}`。**广播本身是同步的、无节流、无队列**（唯一 150ms 合并是 `taskRuntime` 的 `task.updated`，见 §3）。

### 2.2 Client 收到 → 设置页

1. `src/client/store.ts:259-307` `onFrame`：`const next = applyEvent(state, frame)`（`:274`）→ `publish({...next, connection:'live'})`（`:306`）→ `useSyncExternalStore` 订阅者重渲染。
2. `src/client/state.ts:226-228` `if (frame.event === 'snapshot') return applySnapshot(state, data)`。
3. `src/client/state.ts:175-211` `applySnapshot`：**`:178` `if (snapshot.rev < state.rev) return state`**（`state.rev` 来自之前 `commander.status`/`task.updated` 等帧的 `id:`，`frameRev` 见 `:362`；`applyEvent` 非 snapshot 分支 `:230-231` 用 `frameRev` 推进 `rev`）。通过守卫后 `:196` `workspaces: normalizeWorkspaces(snapshot.workspaces)`。
4. `src/client/SettingsSection.tsx:152` `const [workspaces, setWorkspaces] = useState([])`；`:245-257` `useEffect([state.workspaces])`：若 `workspacesDirty.current` 为 true 只做删除行清理后 `return`；否则 `setWorkspaces(state.workspaces.map(toDraft))`。摘要预览/`textarea` 渲染在 `:1100` 一带（`settings.workspace.summaryPreviewEmpty` = 「未填写摘要」）。
5. `workspacesDirty` 只在用户编辑工作区控件时置 true（`:590 updateWorkspace`）；保存成功（`:364`）、放弃（`:439`）复位；组件卸载后 ref 丢弃。

### 2.3 关闭/重开设置

- DSH 0.3.0-rc.4 安装包 `@deepseek-ai/dsh-client-ui-settings-general/src/client/SettingsRoot.tsx:266-277`：`{open && (<Portal><SettingsPanel …/></Portal>)}` → 关闭卸载 `SettingsPanel`，重开重新挂载。`SettingsSectionView.tsx:12-14` `renderSlot('settings.section', {close}, {only:id})` → 重新挂载 `CommanderSettingsSection`。证据摘录：`evidence/dsh-settings-remount-evidence.txt`。
- 组件挂载 effect（修复前 `SettingsSection.tsx:180-183`）只 `store.loadConfig()`。**没有** `store.refresh()`；`store.refresh` 只在 `BoardPage.tsx:849/860/886` 挂载/刷新时、`store.bind`/`rotateCommander`/`start()` 等调用。因此重开仍是同一个页面级 `state.workspaces` 旧值。
- 其他客户端刷新路径：`store.start()`（`store.ts:852-861`）→ `refresh()` + `startStream()`；SSE `error` → `refresh()`（`:309-321`）；`checkStreamIdle` 每 5s 检查、45s 无帧 → 停流并 `startPolling()`；`pollOnce` 每 `POLL_INTERVAL_MS=3000` 一次 `fetchSnapshot`（`:371-389`）；`EventSource` 没有手动重连周期（浏览器自带重连，`error` 时 `refresh()`）。心跳 15s。**正常 SSE 在线时没有轮询**。

## 3. 「构建期间 rev 前进」是实际可能的（不是纸面）

- 同一时刻还有另一个 running 任务（football）。它的工作会话在 17:30:59.664 产出 `tool/result`、59.666 `step/end`、60.165 `step/start`（都在 update 的 836ms 窗口内）。
- `src/host/query/task-runtime.ts:84` `RUNTIME_NOTIFY_WINDOW_MS = 150`；`:378-379` `tool/call|tool/result → scheduleNotify(task.id)`；`:311` 150ms 定时器 `flushNotify` → `:304 deps.onRuntime?.(taskId)`。
- `src/host/index.ts:413-415` `onRuntime → broadcastTaskChange(task)` → `:216` `sse.broadcast('task.updated', …)`（rev+1）与 `:231` `sse.broadcast('tasks.changed', …)`（rev+1）。
- 另有 `commander.status` 广播（`index.ts:640`；`session/commander-events.ts:125-130` 在 `tool/call`/`assistant/message` 时触发）。
- 这些广播与 `buildSnapshot` 的 await 交错即可把 `hub.rev` 推进 1~N；`snapshot.rev` 仍为构建开始时的值 → 被 `state.ts:178` 丢弃。

## 4. 候选逐项核实

| 候选 | 结论 | 证据 |
|---|---|---|
| SSE snapshot 是否真广播 | **代码路径存在且无条件执行**（`tools/index.ts:1439 → index.ts:502/878 → api.broadcastSnapshot`）；异常会被 catch 并 `logger.warn`。该时段 Host 无持久化日志可查（未发现对应日志文件），**无法证明当时是否抛异常**；但 836ms 的调用耗时与「随后 snapshot 被丢」的机制一致。 | `host/index.ts:878-884`、`sse.ts:89-92`；`evidence/incident-timeline.txt` |
| `snapshot.rev` 被 rev 守卫过滤 | **成立（已复现）**。构建开始取 rev，异步构建期间其它广播推进 `hub.rev`，客户端 `state.rev` 先前进 → `snapshot.rev < state.rev` → `applySnapshot` 直接 `return state`。整帧（含 workspaces）被丢。 | `state.ts:42` / `:178`；§5 复现 |
| `workspacesDirty` 未保存改动阻止同步 | **本次不是**。该 ref 只在 `updateWorkspace`（`:590`）置 true；本次用户只是展开摘要查看，未编辑；且关闭重开=卸载重挂载，ref 重新初始化为 false，不可能阻止。**但确实是真实设计限制**：有未保存编辑时外部 snapshot 的 workspaces 更新被有意跳过（`:245-257`），且没有提示。 | `SettingsSection.tsx:245-257,590`；用户截图 `0/500` 无输入 |
| `broadcastWorkspaceSnapshot` 时序/异常/节流 | 没有节流或 debounce；`broadcast` 同步 `rev+=1` 并 `write`。唯一的 150ms 合并是 `taskRuntime` 的 `task.updated`，与 snapshot 广播无关（它恰是「构建期间 rev 前进」的来源）。 | `sse.ts:89-92`、`task-runtime.ts:84,311` |
| 前端 store 缓存/节流 | 无。store 收到帧就同步 `applyEvent` → `publish`；唯一丢帧条件就是 `state.ts:178`。 | `store.ts:274,306` |
| 启动快照未拉完 | **不是**。SSE 首帧 `snapshot` 由 `sse.attach` 在 attach 时写出（`sse.ts:78`），`handleSse` 先 await 构建（`server.ts:275-284`），不会先给半成品；且初始快照本就早于 17:30:59 的写入。 | `server.ts:275-284`、`sse.ts:68-88` |
| 轮询/重连周期造成「几秒」 | 正常 SSE 在线不轮询；`POLL_INTERVAL_MS=3000` 只在 SSE 不可用/断开时（`store.ts:27,358-389`）。快照被丢后**没有**定时重发：只能等下一次 snapshot 事件（保存配置/工作区、标题预热广播、SSE 重连/refresh、看板挂载 refresh、页面刷新）。 | `store.ts:217-225,309-326,371-389`；`handlers.ts:54,601,645` |
| 启动/构建耗时 | 用 live sqlite **副本**测 `buildSnapshot`（654 tasks / 36 workspaces，无真实 host 服务，属**下界**）：冷 57.9ms，随后 41–46ms（5 次）。真实 Host 有 sessionLive/title/sessionState/workTimeline 等，耗时更高。 | `evidence/snapshot-benchmark.txt` |
| 设置页是否有主动刷新 | **修复前没有**（仅 `loadConfig()`）；`BoardPage` 有 `refresh('board')`。修复后挂载时 `store.refresh()`。 | `SettingsSection.tsx:180-192`、`BoardPage.tsx:849` |

## 5. 隔离复现（修复前失败 → 修复后通过）

1. **回归测试**：`packages/dsh-commander/tests/integration/workspace-summary.test.ts`
   - `:163` 「快照构建期间插入了别的广播（rev 前进）时，工作区摘要的 snapshot 仍不会被 rev 守卫丢弃」：用可门控的 fake `workspaceRegistry.list()` 把 `workspace_update` 的 `buildSnapshot` 卡在 `buildWorkspaceViews`，在门内 `ctx.emit('session/event', assistant/message)`（→ `commander.message` + `commander.status` 各一次广播），再放行。把 SSE 帧按顺序喂给真实的 `src/client/state.ts` 的 `applyEvent`。
   - `:241` 「GET /commander/state（refresh/轮询）的快照同样对齐 rev」：直接改 store 后并发发 `assistant/message`，验证 `GET /commander/state` 的 body 也能被 `applySnapshot` 接受。
   - 在旧 Host 代码上（`git stash` 掉 host 改动后）两条均 **not ok**（`# pass 3 # fail 2`，期望值 `summary` 为空）；修复后 5/5 PASS。
2. **独立脚本**：`evidence/repro-rev-race.mjs`（隔离 fake storage，不碰 live）。
   - 修复前输出：`FRAME snapshot id=5 {"rev":2,…}`，`CLIENT state.rev= 4 ws-a summary= ""`（同一条流里 `commander.message id=3`、`commander.status id=4` 把 state.rev 推到 4；snapshot.rev=2 被丢）。
   - 修复后输出：`FRAME snapshot id=5 {"rev":4,…}`，`CLIENT state.rev= 4 ws-a summary= "复现摘要-应显示在设置页"`。
   - 日志：`evidence/repro-before-fix.txt` / `evidence/repro-after-fix.txt`。
3. **settings-v4 harness**：`tests/client/harness/settings-v4.mjs` 增加 `refreshCalls`/`loadConfigCalls` 断言（`:198-200`）与卸载-重挂载后 `refreshCalls === 2`（`:355`）。旧 client bundle 上 `48/50`（两条 FAIL：挂载 refreshCalls=0）；修复后 `50/50`。
4. **「旧代码上失败」证据**：见 §5.1；修复后全套见 §7。

## 6. 修复改动

文件（7 个，均为本轮修改；`git diff` 完整见 `evidence/fix.diff`）：

| 文件 | 改动 |
|---|---|
| `src/host/api/routes/handlers.ts` | 新增 `snapshotAtHubRev(deps, options)`（`:78`）：`snapshotOf` 后比较 `snapshot.rev !== deps.sse.rev` → 重读（≤5 次）；仍不一致 `{...snapshot, rev: deps.sse.rev}` 兜底。新增 `broadcastSnapshot(deps)`（`:90`）：取对齐快照，再在同步紧跟的同一段里 `deps.sse.broadcast('snapshot', snapshot)`（中间无 await）。`onTitlesWarmed`（`:54`）、`PUT /commander/config`（`:601`）、`PUT /commander/workspaces`（`:645`）改用它；`handleStateJson`（`:502`）改为 `snapshotAtHubRev(deps, options)`。 |
| `src/host/api/server.ts` | `handleSse` 改用 `snapshotAtHubRev(deps)`（`:278`）；`createCommanderApi` 增加 `broadcastSnapshot: () => broadcastSnapshot(deps)`（`:853`）；`CommanderApi` 接口加 `broadcastSnapshot`（`:867`）。 |
| `src/host/index.ts` | `broadcastWorkspaceSnapshot` 改调 `await api.broadcastSnapshot()`（`:880`），catch 原样保留。 |
| `src/client/SettingsSection.tsx` | 挂载 effect 增 `void store.refresh()`（`:189-192`）：重开设置即重新拉整帧快照。 |
| `tests/integration/workspace-summary.test.ts` | 新增两条 rev 对抗测试（`:163`、`:241`）+ SSE 帧解析 helper。 |
| `tests/client/harness/settings-v4.mjs` | 新增 `refreshCalls` 计数与挂载/重开断言（`:198-200`、`:355`）。 |
| `tests/unit/commander-route-auth.test.ts` | `stubApi()` 补 `broadcastSnapshot` 字段（`CommanderApi` 新成员）。 |

设计说明：
- 重读 5 次沿用 `handleSse` 原循环的既有口径；高频广播下兜底 rebase 后立即 broadcast（同步，不再 await），避免再被插队。
- 只在 rev 不一致时重读（正常情况下不多花一次 `buildSnapshot`）。
- 没改客户端 rev 守卫（它是防「乱序旧快照覆盖新状态」的正确保护），修的是 Host 产出「rev 陈旧却仍广播」的快照。
- 没改契约文档（rev 单调/客户端按 rev 丢弃乱序已有；本次是让 snapshot 的 rev 名实相符）。

## 7. 验证结果（2026-12-24，隔离；未触碰 live）

| 项 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| 全量测试 | `pnpm --filter dsh-commander test` | **1231/1231 PASS**（含本轮新增 2 条；`evidence/test-all.log`） |
| build | `pnpm --filter dsh-commander build` | PASS（host + client + window；`evidence/build.log`） |
| client harness | `DSH_COMMANDER_HARNESS_MODULES=… node tests/client/harness/run-harness.mjs` | **PASS 全部 32 脚本**（`evidence/harness-all.log`）；settings-v4 **50/50** |
| m0 e2e | `node tests/e2e/m0-e2e.mjs` | 20/20 PASS（`evidence/m0-e2e.log`） |
| m1 e2e | `node tests/e2e/m1-e2e.mjs` | 56/56 PASS，3 INFO（`evidence/m1-e2e.log`） |
| m23 e2e | `node tests/e2e/m23-e2e.mjs` | 32/32 PASS，2 INFO（`evidence/m23-e2e.log`） |
| bundle 校验 | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | PASS（`evidence/verify-bundle.json`） |

构建产物 SHA256（`evidence/built-sha256.txt`；与安装副本不同属预期，本轮未安装）：
- `lib/client.js` `ec34333c92a5b1228d6436ad5135cb98d1d65b7aa0237284f09ab42c5287e4ea`
- `lib/window.js` `c00176dcf4c1567979baa225839dcf9f933aa42ea34dcb5f0e236f486e0af1a7`
- `lib/host/index.js` `365384ebb99b5b9e80763b18e3b802e6c590eb5ea90f3465e2007f65cece225b`
- `lib/host/api/routes/handlers.js` `056c5eb0620be9460448c3c73793f0cca595a174b8a7c641f08ee4162d69fb23`
- `lib/host/api/server.js` `131302ef5f514d8a7a1f05f3b1ded2ba46efab090088305c83027ad5d665c48d`

## 8. 影响范围

- **所有整帧 snapshot 的消费方都受影响（不只设置页）**：任何「只随 snapshot 下发、没有独立增量事件」的字段，在 snapshot 被 rev 守卫丢掉后都会停在旧值，直到下一次完整快照。例如 `workspaces`（设置页摘要/白名单/权限）、`dependencyDefaultMode`（依赖默认档位）、`metrics`、`archiveSummary`、`workSessions`、`capabilityPanel`。
- 同一根因也影响 `PUT /commander/config`、`PUT /commander/workspaces`、`onTitlesWarmed` 的 snapshot 广播（都原样用 `sse.broadcast('snapshot', await snapshotOf(deps))`，已一并修）；SSE attach 首帧、HTTP `GET /commander/state`（refresh/轮询）原实现也有同一竞态，本次统一用 `snapshotAtHubRev`。
- 普通 `task.updated` / `tasks.changed` / `commander.status` 等**增量事件不受影响**（`frameRev` 用 `id:` 推进，不经过 `applySnapshot` 守卫）。
- 修复前的「等待恢复」窗口没有固定值：依赖下一次 snapshot 事件；用户最终「看到了」很可能是因为按上一条回复建议刷新了页面（新 store `rev=0`，`GET /commander/state` 首帧直接接受）。

## 9. 发布建议与风险（本轮未执行）

- 本轮**不发布、不安装、不重启 live**（按任务要求）。改动含 Host（`lib/host/**`）与 Client（`lib/client.js`）两半 → 需**重装 + 重启 DSH**（安装是快照式；只重启不生效），并硬刷新页面。发布走仓库 AGENTS.md 的 Release 预构建 tarball 流程（版本号、`typecheck/test/build/build:native`、SHA、tag、Release）。
- 风险：
  1. `snapshotAtHubRev` 在 rev 不一致时最多重读 5 次 `snapshotOf`（每次 `buildSnapshot` 有成本，live 下可能上百 ms）→ 高频广播时可能把一次广播拖慢到数秒。正常情况下（rev 一致）不多花一次。建议发版后观察 `commander_workspace_update` 调用耗时。
  2. 5 次仍不一致时把 `snapshot.rev` 直接对齐 `hub.rev`（内容来自刚读的整帧）。这放弃了「绝不接受内容略旧快照」的严格性，换取不再丢整帧；`buildSnapshot` 本来也不是事务性快照，属既有口径。若不能接受，可改为只重读不兜底（但那会退化为「高频广播时仍丢」）。
  3. 设置页挂载 `store.refresh()` 多一次 `GET /commander/state`；`refresh()` 会 `applySnapshot` 全量（`messages` 全量替换等）——与 `BoardPage` 现有做法一致。对 `GET` 的 `rev` 守卫仍要求 `snapshot.rev >= state.rev`，已由 `snapshotAtHubRev` 保证。
  4. 未验证 live：本轮只用 fake/隔离环境与构建产物；未重装、未在 desktop profile 走查。重启后的 live 验收需用户手动执行。
- 发布建议：先发一个补丁版本（如 v0.4.18），在隔离 profile e2e 通过后，按 Release 流程上传 tarball；安装后让用户重启 DSH 并硬刷新，按 §10 的验收步骤复测。

## 10. 建议的 live 验收（用户手动）

1. 装新包、重启 DSH、硬刷新页面；打开「更多 → 设置 → 指挥官 → 工作区」，展开 `companion-life-ui` 摘要，应显示 485 字。
2. 在指挥官会话让另一个任务运行中（保持有 `task.updated` 广播）时调用 `commander_workspace_update` 改摘要：不刷新页面，设置页应马上（下一次 `state.workspaces` 更新）显示新摘要。
3. 关闭再打开「更多 → 设置 → 指挥官」：应仍显示新摘要（挂载 `store.refresh()` 的兜底）。
4. 保存一次其它设置（`PUT /commander/config`）后同样观察 snapshot 广播的 rev 是否对齐（可看 SSE 帧 `id` 与 `data.rev`：广播帧应为 `data.rev = id - 1`，attach 首帧为 `data.rev = id`）。

## 11. 未确认 / 限制

- 没有该时段 Host 的持久化日志（DSH host console 未落盘到可查文件），无法 100% 证明 17:30:59 那次广播确实被 rev 守卫丢弃（而不是 `sse.clientCount()==0` 或异常被 catch）。但：① 该机制已用真实 `applyEvent`/`applySnapshot` 在隔离环境稳定复现（同一条 SSE 流、同样的 `id`/`rev` 关系）；② 时间线上同时段确有另一个运行中任务的 `tool/result`，其 `taskRuntime` 150ms 合并广播正好落在 836ms 的构建窗口内；③ 其余候选（dirty 守卫、启动快照、轮询周期、节流）都有代码证据排除。**结论：机制明确，具体那次触发事件属高置信推断**。
- `buildSnapshot` 基准用的是 live sqlite 副本 + fake ctx（无真实 `sessionQuery`/`sessionProjections`/`sessions` 等服务）→ 41–58ms 是下界；真实 836ms 来自会话日志的时间差（工具调用→结果）。
- 用户「现在看到了」的恢复路径没有直接证据（无 SSE 客户端日志）；推测为按上一条回复建议刷新页面。
- 未做的：发布、安装、重启 live；未跑 `build:native`（本轮无 native 改动）；未跑其它 e2e（m1r/m23 等，非本改动面）。

## 12. 证据文件

`docs/validation/workspace-summary-latency-2026-12-24/evidence/`：
`incident-timeline.txt`（时间线）、`snapshot-benchmark.txt`（buildSnapshot 基准）、`repro-rev-race.mjs`（复现脚本）、`repro-before-fix.txt` / `repro-after-fix.txt`、`fix.diff`、`test-all.log`、`build.log`、`harness-all.log`、`m0-e2e.log`、`m1-e2e.log`、`verify-bundle.json`、`built-sha256.txt`、`dsh-settings-remount-evidence.txt`、`bench-snapshot-live.mjs`。
