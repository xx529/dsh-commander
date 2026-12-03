# 多任务共会话：完成回报归属 + attach 防呆 + 补投回报（2026-12-03）

任务：`task_mx6duakj5a0e82`（第 2 轮，开工实现）。
事故现场：`session-c9ff354b-0110-4866-811e-6452f2532bb4`（只读读取，未修改 live）。

## 1. 根因（实证）

`~/.dsh/sessions/--Users-lzx-Documents-GitHub-dsh-commander--/session-c9ff354b-0110-4866-811e-6452f2532bb4/session.v4.jsonl.zstd`：

| seq | 事件 | 归属 |
|---|---|---|
| 5 | turn/start turn=1 | `task_mx6blee6528f77`（先派，`mode=new`） |
| 9 | user/message `source.rpcId=dispatch-20261203-quick-accept-2` | 先派 prompt |
| 471 | turn/end turn=1 completed | 先派回合结束 |
| 472 | turn/start turn=2 | `task_mx6bsk0p3f6021`（后派，`mode=attach`） |
| 475 | user/message `source.rpcId=dispatch-20261203-confirm-card-ui-2` | 后派 prompt |
| 912 | turn/end turn=2 completed | 后派回合结束 |

- `sessions` 表 key=`workspaceId__sessionId`，只存一个 `taskId`；后派 attach 的 `sessions.upsert` 覆盖先派 link（`src/host/dispatch/service.ts`）。
- 旧注入器 `workLinkOf()` 只读这条 link；turn 1 结束时 link 已指向后派，而后派此刻仍是 `queued` → `task_inactive` 跳过。先派永远收不到 `[session-reply]`；turn 2 结束时后派已 running，于是只收到 turnId=2 那条。
- 同源隐患：`pending` 按 session 合并（忙时只留最后一条），`lastInjected` 也只按单条 link 去重。

## 2. 改动

| 文件 | 改动 |
|---|---|
| `src/host/schema.ts` | `DispatchRecord.requestId?: string` 可选字段 + 校验；旧记录零迁移兼容 |
| `src/host/dispatch/service.ts` | `finishDispatch` 落库 `requestId`；attach 占用护栏（firstCall 快速拒绝 + finishDispatch 权威校验） |
| `src/host/tasks/session-occupancy.ts` | 新增 `occupyingTask()` / `sessionBusyMessage()`（同会话其它 `queued/running` 任务；exclude 同任务） |
| `src/host/trigger/attribution.ts` | 新增 turn→task 归属：`source.rpcId → requestId` → 旧记录 `brief` 原文 → 唯一活跃任务 → link；`findTaskTurn()` 供补投 |
| `src/host/trigger/injection.ts` | 注入改用归属任务判 running/review；忙时按 turn 排队；按 taskId 去重（link 指向该任务时仍写 `lastInjected`，否则进程内 `lastInjectedByTask`）；新增 `repair()` |
| `src/host/api/{server,routes/handlers}.ts` + `src/host/index.ts` | 新路由 `POST /commander/tasks/:id/repair-reply`（人专用；running + 已结束回合；未结束 409；幂等） |
| `src/client/{board,BoardPage,store,state,locales}.ts(x)` | running 卡 hover「补投回报」+ 请求/提示/中英文案 |
| 文档 | `dispatch-prompt-passthrough` / `m2m3-contract-patch` / `implementation-plan` / `task-state-machine-final` / `HANDOVER` 更新 |

不改：任务状态机迁移/actor/验收规则；`sessions` 表结构与 key；`archive`/`openSession` 行为。

## 3. 回归用例

7 组：

1. **两卡共会话**：`tests/unit/injection-shared-session.test.ts` + `tests/integration/shared-session.test.ts`（apply 装配；turn1→task_a、turn2→task_b；随后两次 `commander_task_report` 都进 review）。
2. **归属兜底**：`tests/unit/attribution.test.ts`（rpcId / 旧记录 brief / 唯一活跃任务 / link；注入上下文不误认）。
3. **排队**：同会话忙时两条 turn/end 都排队，flush 后两条都投递。
4. **去重**：同任务同 turn 只投一次；A/B 互不污染；link 覆盖不写错 `lastInjected`。
5. **防呆**：`m1r-attach.test.ts` + e2e（占用 running → invalid_target 带 id/status；占用 review 允许；同任务续派放行；new 不受影响；确认前对方转 running 仍拒绝）。
6. **恢复**：repair-reply 200/409/404；重复点击 duplicate；投递失败不写去重。
7. **既有回归**：typecheck PASS；全量 **711/711**；`build` PASS；m1r e2e **34/34**；m23 e2e **26/26**；client harness 全 PASS（interact **227/227**，含补投按钮）。

## 4. 复测命令

```bash
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build
node packages/dsh-commander/tests/e2e/m1r-e2e.mjs
node packages/dsh-commander/tests/e2e/m23-e2e.mjs
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
```

## 5. 残留风险

- `sessions` link 仍只存最后一个任务：非 link 任务的详情「关联会话」、`stopTaskSessions`（取消/受阻时停会话）仍只看 link；本次只修完成回报归属与 attach 防呆，未改 link 模型。
- 旧 dispatch 记录无 `requestId` 时靠 `brief` 原文匹配；若历史两条 prompt 完全相同会退化到 link 兜底（新记录已精确）。
- attach 防呆是「先检查再派发」，极端并发双派发仍有微窗口；正常串行交互已覆盖。
- 补投回报依赖指挥官可投递；失败返回 502，仍需暂停/受阻兜底。跨进程重启后 10 分钟内由 requestId 幂等，超时重复点击可能重投一次。
