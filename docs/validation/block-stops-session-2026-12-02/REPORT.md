# block 同步停止工作会话（v0.2.13）验证报告

日期：2026-12-02  
分支：`block-stops-session`（worktree：`/Users/lzx/Documents/GitHub/dsh-commander/.agents/worktrees/block-stops-session`）  
任务：task_mx5jglxec0a529

## 1. 拍板点与实现

| # | 拍板 | 实现 |
|---|---|---|
| 1 | block 默认停会话；`keepSession` 只标注；stop 失败 `delivery_failed` 且不写 blocked | `performBlock`（`src/host/tasks/actions.ts`）先 `stopTaskSessions`；工具 action=block 与看板 pause 共用 |
| 2 | 手动 block 写 `block.code='manual'`；手动 block 只能 recover；机器 block 保留 turn/start 自动恢复 | `performBlock` 写 `code:'manual'`；`checkTransition` 对 `host_turn` 只放行 `report_blocked`/spawn 失败 code |
| 3 | recover→running 只改状态，不唤醒/不投递；详情提示打开会话或重新派发 | 未改 recover 的会话行为；抽屉新增 `board.drawer.blockedResumeHint` |
| 4 | stop 成功后 patch work link `status=idle`；timeline 记停止数 | `stopTaskSessions` 成功后 patch；cancel 一并生效 |
| 5 | 看板「暂停会话」补充入口，二次确认 | 新增 `POST /commander/tasks/:id/pause`；卡片/抽屉按钮；`window.confirm` 二次确认 |
| 6 | report(blocked)/spawn 失败写 blocked 的处理 | report(blocked) 同样先停会话，失败不落报告；spawn 失败显式注释并写入文档：失败早于 link/primary 提交，attach 目标可能是用户已有会话，取消会误伤 |
| 7 | 补测试 | 新增 `tests/integration/task-block-sessions.test.ts`（8 例）；补 m2-board pause（2 例）、cancel link idle、state-machine manual/机器 block、client helper |
| 8 | 更新契约/实现文档 | `task-state-machine-final.md`、`task-state-machine-contract-patch.md`、`implementation-plan.md`、`m5-continue-dispatch.md`、`HANDOVER.md`、`session/prompt.ts` |

## 2. 验证结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **634/634 pass**（新增 11 例） |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，2m10s） |
| `node tests/client/harness/run-harness.mjs` | **PASS**（14 个脚本；smoke 53、interact 210、bubble 6、quick 10、counts 33、board-panel 20、attention 58、approval-reject 5、peek-actions 12、expired-click 4、transcript-scroll 6、message-images 15、dispatch-timeout 10、open-session-main 10） |
| `node tests/e2e/m1-e2e.mjs` | **54/54 PASS**，0 FAIL，3 INFO |
| `node tests/e2e/m23-e2e.mjs` | **26/26 PASS**，0 FAIL，2 INFO |

失败路径覆盖：

- block stop 失败：`delivery_failed`，任务 status/version/block/link 均不变。
- report(blocked) stop 失败：`delivery_failed`，不写 blocked/reportSummary。
- 手动 block 后 turn/start：任务保持 blocked，`block.code='manual'` 保留；机器 `report_blocked` 仍自动回 running。
- cancel：成功后 link.status=idle。
- pause：running→blocked(manual)；blocked 只补停残留会话，不重复迁移。

## 3. 产物 SHA

| 文件 | SHA-256 |
|---|---|
| `lib/window.js` | `66945f0e66d0715b53621c98a824b2b4212447c1e40afb9f5ee4848abbe79d1d` |
| `lib/client.js` | `114ea5d16295340d00c3056c3f7713bbc8a186dcba04941f74cb19796efc8003` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `f219bc0e8eb6885d820ef003b671829cdecb4240b59b9d405b6d6b7b3c32075d` |
| `dsh-commander-0.2.13-release.tgz` | `8c0ecbf601f43899068fb66581d98de0b415c1da521a5578a8e66a515a84cdc4` |

release 包内三个产物 SHA 与上表一致；包内 `package.json` 已移除 `scripts.prepare`。

## 4. 发布/安装状态

- 分支 `block-stops-session` 已推送；提交 `a41d1de`；tag `v0.2.13` 已推送。
- GitHub Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.13
  - `dsh-commander-0.2.13-release.tgz`
  - `dsh-commander-shell-darwin-arm64`
  - `dsh-commander-shell-darwin-arm64.sha256`
- 已通过 `plugin_manager` 用 Release 预构建 tarball 安装：`dsh-commander@0.2.13`，返回 `restart-required`（原因 `unmanaged-plugin`）。
- **未重启 DSH**；重启时机由用户决定。
- 安装后核对：`lib/window.js` / `lib/client.js` / `native/dist/darwin-arm64/dsh-commander-shell` 三个 SHA 与第 3 节完全一致。

## 5. 待用户手动重启后验证

1. 对 running 任务调用 `commander_task_update(action=block, reason=...)`：当前回合应立即中断，任务变受阻，timeline 有「已停止 N 个关联会话」。
2. `keepSession:true`：任务受阻但工作会话继续，link 仍 running；看板「暂停会话」可补停。
3. 看板卡片/抽屉「暂停会话」→ 二次确认：running/queued 任务变受阻，会话停止；blocked 任务可补停残留会话。
4. 手动 block 后对工作会话发新消息：任务保持 blocked，不再自动回 running；`recover→running` 后详情提示「打开会话继续或重新派发」。
5. `report(blocked)`：会话先停，任务受阻；spawn 失败写 blocked 不误停 attach 目标。
6. cancel：会话停止且 link 显示 idle。

## 6. 剩余风险

- stop 成功但随后 `transitionTask` 版本冲突：会话已停、任务未 blocked；返回 `task_stale_revision`，重试即可。与 cancel 现有行为一致。
- `keepSession:true` 后人工 block 不 sticky 的风险由 turn/start 守卫消除（任务保持 blocked），但会话仍可能继续跑，直到用户点「暂停会话」。
- spawn 失败不主动停 attach 目标：这是有意的防误伤；若未来要求清理新建会话，需要区分 `sessionCreated` 后再做。
- `recover→running` 不自动投递消息；需要用户打开会话继续或重新派发，已按拍板执行。
