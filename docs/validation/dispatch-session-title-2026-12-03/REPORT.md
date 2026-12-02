# 派发新会话时由模型带上 10–15 字会话标题（2026-12-03）

> 任务：`task_mx6bledm4c08f2`（dsh-commander 工作区）。用户诉求：派发新 session 时连同标题一起带上——模型调用 tool 时传入新 session 的标题（约 10–15 字），Host 建 work session 时用它命名；未传保持默认；attach 不改已有会话标题；看板与会话列表能看到该标题。
> 边界：不动看板排序与其他不相关逻辑；本轮只做代码 + 测试，**未 bump 版本、未发布、未重装、未重启**。

## 1. 现状核对（改前）

- **没有写标题的入参**：`commander_task_dispatch` 的输入面只有 `taskId/candidate/decisionId/confirmTarget/prompt/capabilityNeeds/userRequest/requestId`；`DispatchTaskArgs` 没有标题字段。
- 仓库里已有的 `sessionTitle` 全是**只读展示**：
  - `ConfirmationCandidate.sessionTitle`（attach 候选的已有会话标题，Jev 候选用）；
  - `TaskView.primarySessionTitle` / `workSessions[].title`（0.2.19 看板悬停用，快照期从 DSH 会话读）；
  - native 审批/问题桥、`DispatchCard`/`BubbleAttention` 的展示字段。
- 建会话走 `src/host/dispatch/spawn.ts` 的 `sessionController.create({workspaceId})`；**`create` 不接受 title**（`dsh-api-session-controller` 的 `SessionCreateRequest` 只有 `workspaceId/cwd/sessionId/agentPreset`）。宿主另有 `sessionController.rename({sessionId,title})`（`SessionRenameRequest`，user 来源，钉住标题）——换代标题已用这条路径（`rotation/generation-defaults.ts`，口径见 rotation 补丁 §5.4）。
- 结论：无需新造机制，**新增一个可选入参 + create 成功后调 rename** 即可；attach 路径不碰。

## 2. 交付

### 2.1 新参数名

`commander_task_dispatch({ ..., sessionTitle?: string })`

- 给**新建**工作会话起的标题，建议 10–15 字，最多 **40 码点**；`trim` + 折叠空白（标题是单行展示文案）。
- 空串/全空白 = 未传（保持现有默认自动标题）；超长/非字符串 → `rejected('invalid_session_title')`，在建确认卡/写盘之前拒绝。
- 首次调用可传（存进内存 pending decision）；确认调用可省略（复用）或补传/覆盖。

### 2.2 Host 链路改动点

| 文件 | 改动 |
|---|---|
| `src/host/tools/index.ts` | `commander_task_dispatch` 参数新增 `sessionTitle`（含给模型的中文说明：10–15 字、仅 new、attach 不改）；工具描述同步；`execute` 原样转给 dispatch service |
| `src/host/dispatch/service.ts` | `sessionTitleOf()` 归一化/校验（≤40 码点，空串=未传）；入口校验；首次调用把标题写进 pending decision；确认调用「本次入参 > decision 值」；`finishDispatch` **仅在 `mode='new'`** 时把标题交给 spawn 并写 `DispatchRecord.sessionTitle`；`attach` 丢弃标题 |
| `src/host/dispatch/spawn.ts` | `SpawnInput.sessionTitle?`；`sessionController.create()` 成功后调 `rename({ sessionId, title })`（user 来源钉住，自动标题不覆盖）；3s 超时、不可用/抛错只 `warn`，**不阻断**派发 |
| `src/host/dispatch/decisions.ts` | `PendingDecision.sessionTitle?`（确认调用省略时复用） |
| `src/host/schema.ts` | `DispatchRecord.sessionTitle?`（加法式可选字段；任务详情 `dispatches[]` 可查） |
| 契约 | `docs/architecture/implementation-plan.md` §9.1、`docs/architecture/m1-contract-patch.md` §1.2.1（加法式） |

### 2.3 默认命名 / attach / 失败语义

- **不传标题**：不调 `rename`，行为与改前完全一致（DSH 按首条用户消息生成默认标题）。
- **attach**：`target.mode==='attach'` 时标题在 `finishDispatch` 被丢弃，永不调用 `rename`；已有会话标题保持原样。
- **rename 失败**（未挂 `session-title` 服务/超时/抛错）：只记 `warn`，派发照常完成，任务状态机不变。

## 3. 验证

命令与结果（本工作区当前树，分支 `feature/dispatch-session-title`）：

```bash
pnpm --filter dsh-commander typecheck   # PASS
pnpm --filter dsh-commander test        # 685/685 PASS（新增 8 条会话标题用例）
pnpm --filter dsh-commander build       # PASS
node packages/dsh-commander/tests/e2e/m1-e2e.mjs   # 56/56 PASS（新增 2 条标题断言）
```

新增单测/集成断言（`tests/integration/dispatch.test.ts`）：

1. 首次调用传标题 → pending decision 存 trim 后的值；确认省略标题 → `rename` 收到该标题；`DispatchRecord.sessionTitle` 落库。
2. 首次不传、确认调用补传 → 生效并落库。
3. attach 传标题 → `renames=0`、record 无 `sessionTitle`、`sessionCreated=false`。
4. 全空白标题 = 未传 → `renames=0`、record 无字段。
5. 41 码点标题 → `rejected('invalid_session_title')`，不建确认卡、任务仍是 draft。
6. `rename` 抛错 → 派发仍 `dispatched`，任务 queued、`primarySessionId` 已写，record 仍记标题。
7. autoDispatch 打开 → 单次调用直接派发也会 rename。
8. 工具层：参数面包含 `sessionTitle`；`execute` 把 `sessionTitle` 原样转给 service（真实 DSH validator 路径）。

真实 Host e2e（隔离 profile + stub 模型，m1-e2e）新增断言，两条均 PASS：

- `S1 新会话标题=模型传入的 sessionTitle（DispatchRecord 落库）` —— `sessionTitle=M1 e2e 派发标题`
- `S1 会话标题可在任务详情 sessions[] 读到（与看板/会话列表同源）` —— `sessionTitle=M1 e2e 派发标题`

m1r / m23 复跑：见 §5。

## 4. 可验证方式（发布/重装后）

1. 让指挥官对新任务派发新会话，并在 tool 参数里带 `sessionTitle`（10–15 字），例如：
   `commander_task_dispatch({taskId, candidate:{workspaceId, mode:'new'}, prompt, sessionTitle:'订单导出开关灰度上线', requestId})`。
2. `GET /commander/tasks/<id>`：
   - `dispatch.sessionTitle` / `dispatches[].sessionTitle` = 传入值；
   - `sessions[0].sessionTitle` = 传入值（Host 从 DSH 会话标题读）；
   - `task.primarySessionId` 指向新会话。
3. `GET /commander/state`：该任务 `primarySessionTitle` = 传入值（看板悬停同源）。
4. DSH 会话列表：新会话标题显示为传入值（`session/title` 事件，user 来源）。
5. 回归：同一工具不传 `sessionTitle` 时，新会话仍是默认自动标题；`mode:'attach'` 时传 `sessionTitle` 不改变已有会话标题。

## 5. 门禁结果

- typecheck：PASS
- 全量单测/集成：**685/685 PASS**
- build：PASS（host/client/window）
- `m1-e2e.mjs`：**56/56 PASS**，0 FAIL，0 BLOCKED，3 INFO（新增 2 条标题断言均 PASS）
- `m1r-e2e.mjs`：**33/33 PASS**，0 FAIL，1 INFO
- `m23-e2e.mjs`：**26/26 PASS**，0 FAIL，2 INFO

> 注：本工作区当时有**另一个并行任务**（`task_mx6blee6528f77` 快捷验收）在改 client 文件；本轮只提交本任务文件，未触碰对方的 client WIP。

## 6. 未做 / 后续

- 未 bump 版本、未构建 Release、未 `install_bundle`、未重启 DSH（live 仍是 0.2.19；发布后生效，重启由用户决定）。
- 未改看板排序、未改 Client 展示（`primarySessionTitle` 复用 0.2.19 已有字段）。
