# steer 注入改为用户侧消息 · 验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxn1catv75167d` 第 1 轮
- 范围：只改 `dsh-commander` 的 steer 消息构造/呈现；不改其它注入类型、任务数据模型、投递时机或状态机。
- 结论：steer 以普通用户消息气泡呈现（`role='user'`、`source.kind='user'`），正文只含 instruction；审计元信息保留在 durable source；typecheck 与全量测试通过。

## 改动前后呈现对照

改前（上下文注入卡，`source.kind='commander-steer'`，`<system-reminder>` 包裹）：

```text
<system-reminder>
[commander-steer] 指挥官补充指令（追加到当前任务，不替换原目标；当前步骤完成后生效）
把范围收窄到只修登录，其余不要动
---
taskId=task_steer sessionId=session-work round=1 requestId=steer-req-1 insertedAt=2026-12-14T12:00:00.000Z
</system-reminder>
```

改后（普通用户消息气泡，`source.kind='user'` + `commanderSteer:true`）：

```text
把范围收窄到只修登录，其余不要动
```

消息结构示例：

```json
{
  "role": "user",
  "content": [{ "type": "text", "text": "把范围收窄到只修登录，其余不要动" }],
  "source": {
    "kind": "user",
    "commanderSteer": true,
    "actor": "commander",
    "taskId": "task_steer",
    "targetSessionId": "session-work",
    "round": 1,
    "commanderSessionId": "session-commander",
    "steerKey": "...",
    "at": 1234,
    "chars": 17,
    "requestId": "steer-req-1"
  }
}
```

## 改动文件

- `packages/dsh-commander/src/host/tasks/steering.ts`：新增 `buildSteerUserMessage()`，steer 消息改为用户消息正文 + 审计 source；`isSteerSource()` 同时识别新 `kind='user'`（`commanderSteer:true` / `steerKey`）与旧 `kind='commander-steer'` 事件；`listSteerAudits()` / durable 去重兼容旧事件。
- `packages/dsh-commander/src/host/trigger/attribution.ts`：`isUserPromptEvent()` 用 `isSteerSource()` 排除 steer 用户消息，保持 turn 初始 prompt 归属语义不变。
- `packages/dsh-commander/src/host/tools/index.ts`：`commander_task_steer` 的 instruction 参数说明改为用户侧 steering 消息。
- `packages/dsh-commander/tests/unit/steer-tool.test.ts`：断言 `role='user'`、正文等于 instruction、无 `<system-reminder>`、无 `[commander-steer]`、无元信息行、审计字段保留、旧事件兼容去重。
- `packages/dsh-commander/tests/unit/attribution.test.ts`：断言 steer 用户消息不计入 turn prompt、不破坏多任务归属。
- `docs/architecture/steering-contract-patch.md`：更新契约并新增 §10 修订记录。
- `docs/architecture/injection-preview-title-patch.md`：标注 steer 不再生成上下文卡标题（旧事件保持固化）。

## 语义核对

- 仍调用 `agent.steer()` 追加到 next-step inbox；不 cancel、不打断当前工具、不覆盖原目标、不改变任务状态。
- `requestId` 幂等/`steerKey` 去重不变；内存 TTL + durable 事件扫描两层检查不变。
- 其它注入类型（task-continue / task-status / dispatch-confirm / handoff 等）构造逻辑未动。
- 旧会话已有的系统提醒形式 steer 事件不改写；仍可被 `listSteerAudits()` 读取并参与持久去重。

## 验证结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过 |
| `node --test packages/dsh-commander/tests/unit/steer-tool.test.ts packages/dsh-commander/tests/unit/attribution.test.ts` | **14/14 通过** |
| `pnpm --filter dsh-commander test` | **1114/1114 通过** |

未安装、未重启、未 push。
