# v0.5.32 — 外壳作答/审批后撤回页内待操作卡

## 修复

- 用户反馈：在 dsh-commander 外壳界面作答/审批后，DSH 应用内仍残留同一个待操作框（已提交答案、模型已继续推理也不消失）。
- 根因：native 桥为双处操作在 `next()` 后与壳答案 `Promise.race`；壳先答时整体 waterfall 已返回，但转发给 gateway / 页内 Client 的那份 remote event 永远挂着。DSH gateway 只在 `request.signal` abort 时向页内 Client 发 cancel，桥没有把自己的结算转成这个 abort，于是页内 `PendingQuestion` / `PendingApproval` 卡片永久 pending。
- 修复（全部在 dsh-commander Host 半）：新增 `downstream-signal.ts`，在 `next()` 前把 `request.signal` 换成桥可控 signal（原 signal 取消照常透传，race 结束恢复）；壳结算时 `withdraw()` abort 下游 signal → gateway cancel → 页内问题卡/审批卡关闭。问答、审批同构；重复提交仍返回 null/false；只读 request 降级旧行为。顺带清理 finally/abort 路径的 reminder timer 泄漏。
- 验证：全量 **1362/1362**；typecheck / build / verify-bundle PASS；全量 client harness PASS（37 份汇总 1430/1430 checks）；gateway 契约仿真与修复前后对照 BEFORE/AFTER PASS。
- 部署：Host 改动（新增 `lib/host/native/downstream-signal.js`，改 question-bridge / approval-bridge）；Client / Window / native 未改。安装后需手动完全退出并重开 DSH（未自动重启）。
