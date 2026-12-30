## v0.5.51 — 运行中派发确认上下文 next-step 注入

- 指挥官会话仍在 running 时，人在看板/浮窗确认派发后，`[dispatch-confirm]` 上下文不再排 next-turn，而是经 `agent.steer()` 进入 next-step inbox，在当前回合的下一个安全 step 被 claim，同一回合内继续 `commander_task_dispatch` 完成派发（不打断当前工具、不覆盖原任务目标）。
- 仅 `injection:'dispatch-confirm'` 启用该优化；`idle`、状态未知、旧宿主无 `steer` 仍走既有 `agent.followup()`（开启新回合）。
- 竞态回退：`steer` 抛错且未入队 → 回退 `followup`；已写入 inbox 后抛错 → 视为已送达不重复；两者都失败 → `prompt_failed` 且不标记送达（同 requestId 可重试）。不用 `inject()`（状态竞态到 idle 会悬挂）。
- 安全边界不变：确认卡协议/路由、`decisionId`/`confirmTarget` 校验、过期/取消/used 重放、任务状态机、评论/续派等其它注入语义均未改；仍需人确认后模型带 `decisionId` 调 `commander_task_dispatch` 才真正派发。
- 验证：typecheck PASS；全量单测/集成/client 1465/1465 PASS；build/verify-bundle/build:native PASS；`m1-e2e.mjs` 67/67 PASS（新增 S4：running 中注入，慢速回合与确认后回复 `slowTurn=16 doneTurn=16` 同一回合）。
- 安装后为 `restart-required`：需手动完全退出并重新打开 DSH 生效（本流程不自动重启）。
