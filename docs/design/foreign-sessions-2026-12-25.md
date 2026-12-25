# 运行中列展示非 commander 对话（纯 Client 方案 A）

日期：2026-12-25
范围：dsh-commander Client 半（BoardPage / BoardCardEntry / 新 foreign-sessions 数据源）。**不改 Host / DSH 宿主**，不加路由/字段/DDL。

## 1. 目标与默认行为

- 看板「运行中」列在 commander 任务卡之外，可展示**用户直接发起、未被 commander 派发**的会话：
  - `sessionStatus.running === true`（进行中）；
  - `sessionStatus.completionUnread === true`（完成未读）。
- 筛选区新增「显示全部对话」：
  - **默认「否」= 只显示 commander 派发的任务（等同旧行为）**；
  - 「是」= 运行中列额外显示上述非 commander 会话卡；
  - 每次打开看板回到「否」，不持久化（`BoardFilter.showAllSessions` 纯视图态）。
- 分类标签：
  - 会话卡始终显示「用户直接对话」；
  - commander 任务卡**仅在「显示全部对话」开启时**显示「指挥官派发」；关闭时默认外观不变。
- 列头计数 = 任务卡数 + 当前可见会话卡数；隐藏运行中列时会话卡一并隐藏。
- 清空筛选（`EMPTY_BOARD_FILTER`）会把开关复位为「否」。

## 2. 数据来源（全部为 DSH 已有 Client 服务）

| 数据 | 来源 | 说明 |
|---|---|---|
| 会话目录 / 标题 / cwd / blank / origin / running / updatedAt | `ctx.sessions.list`（`ObservableSnapshot<SessionListState>`） | Host 已按 `remoteAccess.allows({kind:'session', id})` 过滤（api-session-controller `list`）；含 `api-session/added|removed|status|activity` 实时增量 |
| running / completionUnread / completionFailed | `ctx.uiSession.sessionStatus` | Host 阅读记录流（`sessionStatus/follow`）；`completionUnread = manualUnread || completedTurn > readTurn`（主视图可见且聚焦时隐藏自然未读） |
| 标记已读 | `sessionStatus.mark(sessionId, false)` | Host 唯一写者；官方自动 acknowledge 仍兜底（主视图可见+聚焦+内容到达后） |
| 归档集合 | `ctx.get('workspaces').list` 快照 `archivedSessionIds` | 侧栏同源 |
| 跳转 | `ctx.uiWorkspace.openSession(sessionId)` | 切换主区到对应对话（`layout.selectPanel(null)`） |
| commander 归属 | commander 快照 | `binding.sessionId`、`formerCommanders[].sessionId`、`tasks[].primarySessionId`、`tasks[].rounds[].sessionId`、`workSessions[].sessionId` |

数据源实现：`packages/dsh-commander/src/client/foreign-sessions.ts`
（`createForeignSessionsSource`：订阅 sessions / workspaces / sessionStatus / commander store，派生稳定快照；`dismiss()` 与 `markRead()`）。

## 3. 候选规则

对 `ctx.sessions.list.ids`（Host-list 成员）逐项判断：

- 排除：`blank`、`origin === 'subagent'`、`origin === 'side'`、`archivedSessionIds` 内、commander 归属集合内；
- 保留：`running === true` 或 `completionUnread === true`；
- 包含其它工作区；
- **被 attach 进 commander 任务的会话算 commander**（`tasks[].primarySessionId` / `workSessions` 覆盖）；
- 排序：进行中在前（`updatedAt` 降序），完成未读在后（`updatedAt` 降序），再按 id。

## 4. 点击、已读与 dismissed

非 commander 会话卡**整卡点击** → `openSession(sessionId)`（不打开任务详情）：

- **完成未读**：点击时调用 `sessionStatus.mark(id, false)` 请求 Host 置读；Host 记录流更新后 `completionUnread` 变 false → 卡片消失。官方自动 acknowledge 仍会兜底（同一 Host 的多个前端共享阅读记录）。
- **进行中**：点击时写入**本地** dismissed（`sessionId → updatedAt` 版本），立即隐藏；不写 Host、不落 localStorage、不跨窗口。规则：
  - 仅隐藏 `running && updatedAt <= dismissedAt && !completionUnread` 的卡；
  - `updatedAt` 前进（新的用户提示词 / 新活动）→ 再出现；
  - 新未读（`completionUnread`）→ 再出现；
  - 会话离开 `sessions.list` 后清理对应 dismissed。
- 同一页面的主面板与侧栏页签共用同一数据源 → dismissed 同步；**原生壳窗不接入**。
- 来源：`BoardPage.openForeignSession` + `foreign-sessions.ts` 的 `dismiss` / `markRead`。

## 5. 既有筛选如何作用在会话卡上

`filterForeignSessionCards`：

| 筛选项 | 会话卡行为 |
|---|---|
| 「显示全部对话」= 否 | 一律不显示 |
| priority / sessionId / requirement | 任务维度，不适用 → 有值时隐藏会话卡 |
| workspaceIds | 用 `cwd` 匹配已注册工作区（精确或最长前缀，含子目录）；未匹配 → 隐藏 |
| keyword | 匹配标题或 cwd（大小写不敏感） |
| time（updated） | 按 `updatedAt` 判定 |
| time（created）且范围非「全部」 | 会话目录没有 `createdAt` → 隐藏会话卡（明确说明） |

## 6. 隐私

- 数据源本身已按 `remoteAccess` 过滤（Host 的 `sessions.list` 与 `sessionStatus.follow` 都只给可访问会话）。
- 额外门：读取页面注入的 `__DSH_REMOTE_ACCESS__` 首帧；`{type:'baseline', owner:false}`（非 owner / LiveShare 等）→ 不显示开关与会话卡（不展示任何会话标题 / 路径）。
- 无该全局（测试 / 非 DSH 页面）按 owner 处理。

## 7. 已知限制（明确不做 / 需要 Host 才能解决）

- **Host 重启后未读清空**：DSH 阅读记录只在 Host 内存，重启 / 插件重载后历史按已读（`dsh-client-ui-session-status` README 已声明）。
- **原生壳窗看板不显示会话卡**：壳窗是独立 React 页面，没有 DSH Client 服务（无 `ctx.sessions` / `sessionStatus` / `uiWorkspace`）；`WindowApp` 不传 `foreignSessions`，开关与卡片都不渲染。
- **dismissed 不跨窗口、不持久化**：仅当前页面内存；刷新页面 / 重新打开 DSH 后，仍在运行的会话会重新出现。
- **board 面板盖住对话时 sessionStatus 是否隐藏未读未实测**：DSH 官方 README 已注明主视图保留信号区分不了辅助面板，可能把盖住对话的面板也视为「正在看」而隐藏该会话自然未读（手动未读不受影响）。
- **归属集合来自快照截断**：`tasks` / `workSessions` 各 ≤200；超过上限的旧 commander 关联会话可能被误判为用户对话（当前运行/未读的会话一般较新）。
- **时间筛选的 createdAt**：会话卡无 `createdAt`，按创建时间筛选（非全部）时会话卡隐藏。
- 浮动球计数 / Host `counts` 仍是任务口径；列头计数才包含会话卡。

## 8. 代码与测试

- `src/client/foreign-sessions.ts`：纯选择器 + 数据源（owner / commander 归属 / dismissed / 筛选兼容）。
- `src/client/ForeignSessionCard.tsx`：会话卡（标签 / 运行中 / 未读 / 工作区 / 时间）。
- `src/client/BoardPage.tsx`：订阅、开关、计数、点击/已读、筛选接入。
- `src/client/index.tsx` / `BoardCardEntry.tsx`：注入数据源（主面板 + 侧栏页签）。
- `src/client/board.ts`：`BoardFilter.showAllSessions`（默认 false）。
- `src/client/approval.ts` / `lazy-services.ts`：`completionUnread` / `completionFailed` / `mark` 类型与透传。
- `tests/client/foreign-sessions.test.ts`（9 条单测）；`tests/client/harness/foreign-sessions.mjs`（35 checks，jsdom + 真实 lib/client.js）。
- 测试证据见 `docs/validation/foreign-sessions-2026-12-25/REPORT.md`。

## 9. 2026-12-26 修复：数据源必须从服务对象的 `.list` 取（v0.5.15 → v0.5.16）

**症状**：实装 0.5.13 / 0.5.14 / 0.5.15 后「运行中」列看不到非 commander 会话；筛选面板里也没有「显示全部对话」开关。

**根因**：`foreign-sessions.ts` 的 `asForeignSessionListSource` / `asForeignWorkspacesSource` 把
`ctx.sessions` / `ctx.workspaces` **服务对象本身**当作可订阅快照（要求顶层 `getSnapshot()` + `subscribe()`）。
DSH 0.3.x 的真实形状不是这样：

- `ctx.sessions` 是 `ClientSessions`（`dsh-api-session-controller/src/client/sessions/service.ts:255`），
  快照是它自己的 `readonly list: SnapshotStore<SessionListState>`（:264），通过
  `rootCtx.reflect.provide('sessions', this)`（:303）提供 —— **服务本身没有** `getSnapshot`/`subscribe`。
- `ctx.workspaces` 是 `WorkspaceController`（`dsh-api-workspace-controller/src/client/service.ts:127`），
  可订阅的 `readonly list: WorkspaceSource`（:50/:128；`getSnapshot()` :38、`subscribe()` :44）；
  **服务本身也没有** `getSnapshot`/`subscribe`。

因此 `asForeignSessionListSource(ctx.get('sessions'))` 恒返回 `undefined` →
`foreignSnapshot.available === false` → `showForeignToggle = available && owner = false`
→ BoardPage **不渲染「显示全部对话」开关、也不渲染任何会话卡**；列头计数 = 只有任务。
（与用户是否打开开关无关 —— 开关本身就没出现。）

**为什么 v0.5.12 的测试没抓到**：`tests/client/harness/foreign-sessions.mjs` 的 fake
`sessionsService` 直接写成 `{ getSnapshot, subscribe }`（把服务当快照），与真实 DSH 服务形状不符；
单测 `asForeignSessionListSource` 也只喂了 `ObservableSnapshot` 形状。真实服务形状没有覆盖。

**修复（仅 `src/client/foreign-sessions.ts`）**：

- 新增 `listCandidates(value)`：先取 `value.list`，再回退 `value` 本身（同时兼容旧 fake / 旧宿主）。
- `asForeignSessionListSource` / `asForeignWorkspacesSource` 遍历候选并做形状校验（ids/byId 或 archivedSessionIds）。
- 其余行为（默认「否」、候选规则、标签、点击跳转、`mark(id,false)`、dismissed 版本、owner 隐私门、
  既有筛选、列头计数）**完全不变**。

**测试**：`tests/client/foreign-sessions.test.ts` 新增 3 条（真实 `ClientSessions`/`WorkspaceController`
形状 → 必须识别；`createForeignSessionsSource` 收到真实形状时 `available:true` 且选出卡片）；
`tests/client/harness/foreign-sessions.mjs` 的 fake 改成真实形状（`sessionsService.list` /
`workspacesService.list`，服务本身无顶层 `getSnapshot`）。
改 fake 后、修复前：harness 直接 FAIL（开关缺失 / click target missing）；修复后 35/35。

**未改**：Host / DSH 宿主 / 状态机 / 审批 / 权限；默认「否」不持久化；非 owner 不展示；原生壳窗不显示（已知限制不变）。
