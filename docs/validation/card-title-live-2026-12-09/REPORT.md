# 卡片会话标题需刷新才显示：根因、修复与浏览器验证（2026-12-09）

任务：`task_mxfnroo884ae79`。现象：看板卡片「会话」一行经常停在「标题加载中」，刷新后才出现真实
session 名；会话改名后卡片也不跟着变。边界：只修标题解析与实时更新，不动任务状态语义与依赖档位。

## 1. 根因（分层）

### 1.1 标题从哪来

| 来源 | 说明 |
|---|---|
| 任务行字段 | `buildTaskView` 输出 `primarySessionTitle` / `primarySessionTitleState`（`ready/pending/missing`） |
| 快照解析 | `GET /commander/state` 的快照里 `resolveSessionTitles` 用 `readSessionTitlesCached` 读标题缓存；看板首次打开（`surface=board`）允许冷读 ≤24 个，其余 pending + 60s 后台补读 |
| 单独请求 | 没有；卡片只读快照字段 |

### 1.2 为什么首渲染拿不到

会话刚创建时标题还没生成（自动标题要等首个回合，派发 pin 的标题也可能晚于第一次任务广播）。
快照对拿不到标题的会话给 `primarySessionTitleState=pending`，客户端显示「标题加载中」——这是设计内行为。

### 1.3 为什么事后不更新（两个叠加缺陷）

1. **Host 的 SSE 任务行不带标题**：`src/host/index.ts` 的 `broadcastTaskChange` 调用 `buildTaskView`
   时只传 `lookup/tasks/pendingDispatch/runtime`，**没有 `sessionTitles` / `sessionTitleStates`**。
2. **Host 没有订阅标题事件**：`session/title`（新会话自动标题 / 派发 pin / 用户改名）到达时没有任何
   逻辑重推任务行。DSH 的每个 committed event 都会发到 `session/event`（含 `session/title`），
   能力本来就有，只是没用。
3. **0.3.15 的整行覆盖放大了它**：客户端收到整行 `task.updated` 时覆盖旧行；行里没有标题 →
   占位/旧标题只能靠客户端 carry-forward 保留，**新标题永远进不来**。改名时同样保留旧名，
   只有整包快照（刷新/重连/重开看板）才重新读缓存。

与上一轮「抽屉输入失焦」的关系：同属「SSE 重渲染」，但根因不同——不是 effect 依赖/remount，
而是 Host 行本身缺标题 + 没有标题事件推送。

## 2. 修复

### Host（`src/host/index.ts`）

1. `sessionTitleMemo`（sessionId → 最新标题）+ 未知会话的 cacheOnly 一次性试探：
   `broadcastTaskChange` 生成整行时带上 `sessionTitles` / `sessionTitleStates=ready`，
   普通任务变更（turn/end、report、runtime…）不会再丢标题。
2. 订阅 `session/title`：收到后更新内存表与该会话的标题缓存（单会话读取，标题事件稀疏），
   并对**所有** `primarySessionId === 该会话` 的任务重推整行 → 新会话标题/改名无需刷新即上卡。
3. 派发 pin / 自动标题都在同一事件流里；若标题事件早于任务写入，内存表先记下，
   随后的派发广播会带上标题。

### Client（`src/client/BoardPage.tsx`）

1. **断线重连**后补一次 `store.refresh('board')`（冷读 ≤24 个标题）——普通重连快照只读缓存，
   可能拿不到最新标题。
2. **pending 兜底**：每个会话首次看到「标题 pending」时，4s 后补一次 board 快照（每个会话只一次，
   不轮询），覆盖「断开期间错过标题事件 / 缓存未命中」；Host 正常路径仍由 `session/title` 推送。
3. **不卡在占位**：超过上述 4s 兜底窗口仍无标题时，会话行退回短 id（`#last4`，tooltip 仍显示
   「会话标题加载中 · id」），标题到达后立刻替换为真实名。

### 同一会话多处引用

同会话的所有任务行都会被重推；看板「会话索引」（悬停/筛选）由任务行标题重建，因此同步一致。
非 primary 的 work 会话标题仍来自快照（下一次快照/重连更新）——已知边界，不在本轮范围。

## 3. 验证

### 3.1 自动化

- `tests/integration/m2-board.test.ts` 新增：SSE 打开后发 `session/title` →
  收到带 `primarySessionTitle` + `state=ready` 的 `task.updated`；再发改名 → 新标题；
  随后 `turn/end` 自动待验收的整行仍带标题（不会被冲成 pending）。
- `tests/client/state.test.ts` 新增：整行任务更新把 pending 标题变 ready、同会话改名用新值。

### 3.2 真实浏览器（真实 `lib/client.js` + 真实 EventSource，页面不刷新）

| 阶段 | 会话行文本 | `window.__loads` |
|---|---|---|
| 初始快照（标题 pending） | **标题加载中** | 1 |
| SSE 推标题（模拟 `session/title` → 整行） | **导出流程重构** | 1 |
| SSE 推改名 | **导出流程重构 v2** | 1 |

截图：`shots/01-pending.png`、`shots/02-title.png`、`shots/03-renamed.png`；
原始观察：`browser-observations.json`。

### 3.3 待用户实机验收（本版重启后）

1. 新派发一张卡（会话刚建、不刷新）→ 卡片会话行从占位自动变真实标题；
2. 在侧栏把该会话改名 → 卡片标题跟着变；
3. 断网/重连一次 → 标题仍正确。

## 4. 门禁（本轮）

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **921/921 PASS** |
| `verify-bundle` | `ok:true`，885,211 B |
| `run-harness.mjs`（21 个脚本） | **PASS**（含 0.3.16 的 `board-drawer-input 14/14`） |
| `m23-e2e.mjs`（隔离真实 Host） | **29/29 PASS** |

## 5. 已知边界

- 会话标题由 DSH 生成/重命名；若某会话始终没有标题，卡片在 4s 兜底窗口后显示短 id（`#last4`），
  不会一直停在「标题加载中」。
- `<workSessions>` 非主链接的标题仍只在快照时刷新（悬停提示可能滞后到下一次快照）。

## 6. 发布与 Desktop 安装（v0.3.17，含 0.3.16 抽屉输入修复）

| 项 | 值 |
|---|---|
| 版本 | **0.3.17** |
| 功能提交 | `14f8dfd` `fix(board): 会话标题实时上卡（无需刷新），改名即时同步` |
| 发布提交 | `50fedc0` `chore: release v0.3.17`（master 已推送） |
| Tag | annotated `v0.3.17`，tag object `bf7d7b2e…`，指向 `50fedc0…` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.17 |
| Release notes | 已注明「**同时包含 0.3.16 的抽屉输入失焦修复与本次卡片标题实时更新**」 |
| 资产 | tgz 2,864,425 B `e16b94c8…`（下载后 cmp 一致）/ shell 5,799,664 B `1c5c6e67…` / sha256 均 `uploaded` |
| 塔包 | 88 files，`version=0.3.17`，`scripts.prepare` 已移除；四个产物与仓库构建逐项一致 |

安装：

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0317-20261209-132740/dsh-commander`（旧 0.3.16） |
| 安装方式 | `plugin_manager remove_bundle` → `install_bundle .../v0.3.17/dsh-commander-0.3.17-release.tgz` |
| 结果 | `version=0.3.17`，`application=restart-required`，`restartReason=unmanaged-plugin`，14.7s |
| 安装后核对 | 版本 `0.3.17`，`scripts.prepare` 不存在；client `a3645d99…`、window `7e6d6c40…`、host `f7f3a722…`（新）、native `1c5c6e67…` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → v0.3.17 Release URL |
| live client | graph `dsh-commander` rev → `68c24fbb5d1b`；按该 rev 取回 885,281 B = 已装 client.js 885,211 B + 70 B sourceMappingURL（前缀相等） |

## 7. 生效方式：**需要重启 DSH**（本轮含 Host 改动）

- Client 半已热更新（live rev `68c24fbb5d1b`，bundle 前缀等于已装 `lib/client.js`）。
- 标题事件推送在 **Host 半**（`lib/host/index.js` 新增 `session/title` 订阅与 `sessionTitleMemo`）；
  安装返回 `restart-required`，运行中的 Host 不会重新加载 → **改名/新标题的实时推送必须重启后生效**。
- 仅硬刷新（不重启）时：0.3.16 的抽屉输入修复生效；标题只有 Client 兜底（pending 4s 补读、重连补读），
  **会话改名不会实时跟随**。因此本版按「需要重启」交付。

重启方式：菜单栏 DeepSeek Harness → 退出（`osascript -e 'quit app "DeepSeek Harness"'`）后重开。
重启后一次性验收（两处一起）：

1. 打开任意待验收卡 → 继续派发 → 连续打字（含中文输入法）并让会话产生更新：焦点不丢、Enter 提交、
   Shift+Enter 换行（0.3.16 修复）；
2. 新派发一张卡（会话刚建）不刷新 → 卡片会话行从占位自动变真实标题；
3. 在侧栏把该会话改名 → 卡片标题跟着变；
4. 断线重连一次 → 标题仍正确。
