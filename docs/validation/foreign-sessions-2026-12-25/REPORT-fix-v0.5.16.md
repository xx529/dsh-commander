# 运行中列看不到非 commander 会话 — 根因与 v0.5.16 修复验证

日期：2026-12-26
任务：task_my37r0sw42411a（第 1 轮）
涉及包：仅 `packages/dsh-commander` Client 半（`src/client/foreign-sessions.ts` + 测试/文档）。**未改 Host / DSH 宿主 / 状态机 / 审批 / 权限。**

## 1. 用户报告

> 我现在看不到非commander的session 出现在运行中

已硬刷新、重开 DSH，实装 `dsh-commander 0.5.13`（DSH `0.3.0-rc.4`）。

## 2. 根因（已用真实安装的 0.5.15 bundle 复现）

`createForeignSessionsSource` 的默认取服务方式：

```ts
getSessions: () => ctx.get('sessions', false),
getWorkspaces: () => ctx.get('workspaces', false),
```

`asForeignSessionListSource` / `asForeignWorkspacesSource` 再用 `isObservable(value)` 检查 **value 自身**是否有
`getSnapshot()` + `subscribe()`。而真实 DSH 0.3.x 的服务形状是：

| 服务 | 真实类型 | 可订阅快照 |
|---|---|---|
| `ctx.sessions` | `ClientSessions`（`dsh-api-session-controller/src/client/sessions/service.ts:255`，`rootCtx.reflect.provide('sessions', this)` :303） | `readonly list: SnapshotStore<SessionListState>`（:264） |
| `ctx.workspaces` | `WorkspaceController`（`dsh-api-workspace-controller/src/client/service.ts:127`） | `readonly list: WorkspaceSource`（:50/:128；`getSnapshot()` model.ts:366、`subscribe()` :357） |

两个服务对象**都没有**顶层 `getSnapshot`/`subscribe`。因此：

```
asForeignSessionListSource(ctx.get('sessions')) → undefined
→ foreignSnapshot.available = false
→ showForeignToggle = available && owner = false
→ BoardPage 不渲染「显示全部对话」开关，也不渲染任何会话卡
```

**不是开关默认关**（开关根本没出现），**也不是 v0.5.13 统一卡 UI 改坏**（v0.5.13 未改 foreign 文件）。

### 为什么 v0.5.12 的测试没抓到

`tests/client/harness/foreign-sessions.mjs` 的 fake 把服务直接写成快照：

```js
const sessionsService = { getSnapshot: () => listState, subscribe(...), retain(...) }
const workspacesService = { getSnapshot: () => ({ archivedSessionIds }), subscribe: () => () => {} }
```

与真实 DSH 服务形状不符；单测也只喂了 `ObservableSnapshot` 形状。35/35 假绿。

### 复现证据

用**实装 0.5.15 的 `lib/client.js`** + 真实形状 fake 跑同一个 harness（`evidence/before-fix-installed-0.5.15-harness.log`）：

```
FAIL default: show-all checkbox exists and is off
FAIL default: show-all label reads 显示全部对话 / 否
Error: click target missing
```

修复后同一脚本 `35/35 checks passed`（`evidence/foreign-sessions-fix.log`）。

## 3. 修复（仅 `src/client/foreign-sessions.ts`）

```ts
function listCandidates(value: unknown): unknown[] {
  // 先取 value.list（真实 ClientSessions / WorkspaceController），再回退 value 本身（旧 fake / 旧宿主）
}
```

- `asForeignSessionListSource` / `asForeignWorkspacesSource` 遍历候选并做形状校验（`ids`/`byId` 或 `archivedSessionIds`）。
- 其余行为**完全不变**：默认「否」不持久化、候选规则（running / completionUnread；排除 subagent / side / blank / archived / commander）、标签（「用户直接对话」；「指挥官派发」仅在开关开启时）、整卡点击 `uiWorkspace.openSession`、完成未读 `sessionStatus.mark(id,false)`、进行中本地 dismissed（updatedAt 版本）、owner 隐私门、既有筛选、列头计数含会话卡。

## 4. 测试

- 新增 `tests/client/foreign-sessions.test.ts` 3 条：
  1. 真实 `ClientSessions` 形状（有 `retain`/`list`，无顶层 `getSnapshot`）必须被识别；
  2. 真实 `WorkspaceController` 形状必须被识别；
  3. `createForeignSessionsSource` 收到真实形状时 `available:true` 且选出卡片。
  - 在**修复前**源码上跑：`# pass 9 / # fail 3`（3 条新测全红）→ 修复后 12/12。
- `tests/client/harness/foreign-sessions.mjs` 的 fake 改为真实形状（`sessionsService.list` / `workspacesService.list`，服务本身无顶层 `getSnapshot`）。
  - 改 fake + 修复前：harness 直接 FAIL（`show-all checkbox exists and is off` → `click target missing`）。

## 5. 验证结果（v0.5.15 基线 + 修复）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | PASS | `evidence/typecheck-fix.log` |
| 全量单测 | **1286/1286** PASS | `evidence/test-fix.log` |
| build（client + host + window） | PASS | `evidence/build-fix.log` |
| build:native | PASS | `evidence/build-native-fix.log` |
| foreign-sessions harness | **35/35** PASS | `evidence/foreign-sessions-fix.log` |
| 全量 client harness | PASS（含 foreign-sessions） | `evidence/harness-fix.log` |
| verify-bundle | PASS | `evidence/verify-bundle-fix.json` |

构建产物 SHA（与安装包逐项一致）：

```
06fdc6fb6d38be6a4e249e988c01c60a2bf4941267e46c2e503f168e19461887  lib/client.js
4c49bb30b849787e6ba0314eaa40197534da4387625b1f0a2c5e023042636f1f  lib/window.js
28b71d7e97342aba407c4bbc4924eab6cba0bb356d449f8e0968a7e9dfdfe935  native/dist/darwin-arm64/dsh-commander-shell
```

## 6. 发布与安装

- commit `5e86e39`（`fix(board): 运行中列 foreign-sessions 数据源读取 sessions.list / workspaces.list…`），master 已推送；annotated tag `v0.5.16`（tag object `a2c293e`，指向 `5e86e39`）。
  - 发布前 `git fetch` 时并发会话已推到 v0.5.14（`c9325be`）、v0.5.15（`e8bbe43`/`4b40d3a`）；已 rebase 到 `4b40d3a` 之上、改版本号为 **0.5.16**（未强推）。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.5.16
  - 资产：`dsh-commander-0.5.16-release.tgz`（SHA `2c2dfc268d749ad35e35a2ec30e2efb51d0c4a495d98b7071ba6b1efabff986e`）、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`
  - 回读：`gh release view` 三资产齐全、非 draft / 非 pre-release；`gh release download` 后本地 SHA 与上传前一致。
- 安装：`plugin_manager remove_bundle` → `install_bundle …/v0.5.16/dsh-commander-0.5.16-release.tgz`，返回 `version 0.5.16`、`restart-required`。
- 安装后核对（`evidence/install-verify-fix.txt`）：版本 `0.5.16`；`lib/client.js` / `lib/window.js` / native shell 三个 SHA 与仓库构建**逐项一致**。
- 安装前备份：`evidence/pre-install-backup-fix.txt`（0.5.15 全目录 + profile package.json / lockfile）。

**未自动重启 DSH**（遵循 AGENTS.md 强制规则）。仅 Client 改动 → 先硬刷新（⌘R）；若仍无效果再 ⌘Q 重开。

## 7. 开启路径与当前数据

- 修复生效后：看板 → 上方筛选区「显示全部对话」→ 选「是」→「运行中」列出现非 commander 会话卡（默认仍为「否」，每次打开看板复位，不持久化）。
- 修复当下的实况（只读扫描 `~/.dsh/storages/session_projcache/sessions/*.json` + commander 只读库副本）：
  - 处于进行中（`turnBoundary.openTurnStartSeq != null`）的 3 个会话全部是 commander 关联（`session-21fedee6…` 第 53 任、`session-3e388b5d…` 本会话、`session-97989f6b…` 另一路 work）→ 当前**没有** running 的非 commander 根会话。
  - 存在 1 个非 commander 候选 `session-cdd3fdaf-210d-4b67-9446-dc1ab5d42f6f`（title「查看工作区文件及内容」，cwd `/Users/lzx/Documents/sunteng/htdot-order-demand-skill/test`，00:31:24 已结束 turn）；其未读标记在 Host 内存，重启后已清空，因此按当前规则可能不作为完成未读卡出现。
- 结论：**开关之前根本没渲染**，修复后才可开启；开启后能否看到卡片取决于当下是否真的存在符合条件的会话。

## 8. 未改 / 已知限制（不变）

- Host、DSH 宿主、任务状态机、审批、权限均未改。
- 阅读记录只在 Host 内存，Host 重启后未读清空。
- 原生壳独立窗（无 DSH Client 服务）不显示会话卡。
- dismissed 只存在当前页面内存，不跨窗口、不持久化。
