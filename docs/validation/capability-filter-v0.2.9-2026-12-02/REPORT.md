# 能力筛选修复 v0.2.9 验证（2026-12-02）

任务：`task_mx4xczr616a097`（dsh-commander 工作区）。上一轮只定位；本轮按用户原则实施、发布、安装。

## 1. 改动与原则对应

| 用户原则 | 实现 |
|---|---|
| 所有派发都走能力筛选 | `spawnDispatch` 对 `mode='new'` **一律**调用 `runAutoCapability`，不再看 `workspace.capabilityPolicy.mode`；`attach` 不调用（原则 6） |
| 0 项 = 没有合适能力，不能全开 | rank 成功但 0 项过阈值时，提交 `apply({plan: []})`；记录 `status=applied`、`reason=no_capability_selected`、`enabled=[]`、`disabledCount` |
| timeout/失败退避重试最多 3 次 | rank/apply 对 `timeout`/`network`/5xx/`write-failed`/异常重试，**总尝试 3 次（含首次）**，退避 500ms → 1500ms；429/529 沿用面板重试，不叠加 |
| 3 次失败回退工作区默认能力 | `fallback + degraded:true`，不调用 apply（不增不减）；任务继续派发，不再静默全开 |
| 新 session 执行前选择；draft 只落 needs | `commander_task_create`/`commander_task_update(action=edit)` 只写 `TaskRecord.capabilityNeeds`；spawn 在 `controller.prompt` 前 rank/apply |
| attach 不改当前能力 | 保留原行为；另见 `task_mx4yl3e5757d4a` |
| 失败可见 | `capabilitySummary`/看板卡片/任务列表/任务抽屉/`commander_task_get`/`commander_task_dispatch` 文本均带 `degraded + reason + failedStage/attempts/errorCode` |

## 2. 关键实现

- `packages/dsh-commander/src/host/dispatch/capability.ts`
  - 0 项：`apply({sessionId, plan: [], cwd})`；`disabledCount` 取 apply 返回的 `disabled` 计数；`unclosableCount` 取 rank 中 `applicable=false` 的数量。
  - 重试：rank/apply 各最多 3 次；失败码 `timeout|network|exception|write-failed|unknown` 可重试；`auth|bad-request|no-config|empty-capabilities|context-too-long|rate-limit|overloaded|bad-response` 不重试。
  - 日志：每次重试 `logger.warn`（attempt/max、code、elapsedMs、摘要）；最终降级 `logger.warn`（stage/code/attempts/elapsedMs/摘要）；成功 `logger.info`。
  - `capabilitySummary` 透出 `degraded/reason/failedStage/attempts/errorCode/errorSummary/unclosableCount/disabledCount`；旧 `status=fallback` 记录也按 degraded 显示。
- `packages/dsh-commander/src/host/dispatch/service.ts`
  - `PendingDecision.capabilityNeeds`；首次调用把 `args.capabilityNeeds`（或任务落库值）写入 decision 与 task；auto 路径显式传给 `finishDispatch`；confirm 省略时复用 decision/task 值，传了以最新值为准。
  - `TaskRecord.capabilityNeeds` 可在 draft 落库（create）或 `task_update(action=edit)` 修改；空数组显式清空。
- `packages/dsh-commander/src/host/tools/index.ts`
  - `commander_task_create`/`commander_task_update` 支持 `capabilityNeeds`；`commander_task_get` 输出 `capabilityNeeds` + `capabilities`（含 degraded/reason/attempts/errorCode/disabledCount/unclosableCount）。
- Client：看板卡片、任务列表、任务抽屉显示降级/未选中/不可关闭项；`settings.workspace.*` 文案改为“new 派发统一筛选；inherit 仅失败兜底/旧会话”。

## 3. 空 plan 的实际写入

```json
{ "sessionId": "<new session>", "plan": [] }
```

面板语义：`plan=[]` 是“目标集合为空”，关闭当前会话全部**可应用**能力；`applicable=false` 的基础/安全/宿主注入项不会被关闭，数量记录为 `unclosableCount`。`apply` 返回的 `disabled` 计数写入 `disabledCount`。

## 4. 失败可见性

- 任务记录：`capabilities.status='fallback'`、`degraded=true`、`reason='rank_failed'|'apply_failed'`、`failedStage`、`attempts`、`errorCode`、`errorSummary`。
- 看板/详情：`能力降级：<reason>`（含 errorCode/attempts）；0 项显示“未选中能力 (0/N)”；不可关闭项显示数量。
- 工具：`commander_task_get` 的 `capabilities` 与 `commander_task_dispatch` 渲染文本。
- 日志：`[commander] capability rank attempt 1/3 failed code=timeout elapsedMs=...`、`[commander] capability degraded: stage=rank code=timeout attempts=3 ...`。

## 5. 测试

- `pnpm --filter dsh-commander typecheck`：PASS
- `pnpm --filter dsh-commander test`：**583/583 PASS**
  - 单测：0 项空 plan、rank timeout/network 3 次重试、429 不叠加、apply 失败 3 次、degraded summary、needs 归一化、draft 落 needs 不触发 panel。
  - 集成：0 项空 plan、timeout/5xx 3 次重试 degraded、auto needs 进 draft、confirm 复用 needs、attach 不 rank/apply。
- `pnpm --filter dsh-commander build`：PASS
- client harness（临时 jsdom）：PASS（smoke/interact/bubble/quick/counts/board-panel/attention/approval-reject/peek-actions/expired-click/transcript-scroll/message-images/dispatch-timeout）
- `node packages/dsh-commander/tests/e2e/m1-e2e.mjs`：**54/54 PASS**
  - S1：`status=applied`，`enabled=["probe-skill-m1"]`，`disabledCount=0`。
  - S2（panel absent）：`status=fallback`，`degraded=true`，`failedStage=rank`，`attempts=0`，`errorCode=panel_unavailable`，派发继续。
- `pnpm --filter dsh-commander build:native`：PASS（native shell SHA 未变）

## 6. 发布与安装

- 版本：`0.2.9`（`packages/dsh-commander/package.json`）
- 提交：`bdf47c5`（fix）、`18d275d`（chore: release v0.2.9）
- tag：`v0.2.9` → `18d275dd1065ae4f6ed5f691933bc1704f481ffa`
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.9
  - `dsh-commander-0.2.9-release.tgz`：`050a95d8d15adf8e03214f83cf7767049b959f92452c1ec9d21cdfbc2dd13e6e`
  - `dsh-commander-shell-darwin-arm64`：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
  - `.sha256` 已上传
- 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.9/dsh-commander-0.2.9-release.tgz`
  - 结果：`enabled=true`、`version=0.2.9`、`restart-required`（`unmanaged-plugin`）
  - 安装副本 SHA 与仓库构建一致：
    - `lib/window.js`：`0bb6db143ffdb7dd0eebf29e754ed5be757f6ac16340808173eb99fe0efcb830`
    - `lib/client.js`：`169d38a94d55dca6005e56893fdacd5a83f2562fb6871a271909cd0912a87719`
    - native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
  - 备份：`/tmp/dsh-commander-before-release-0.2.9/dsh-commander`

## 7. 重启

- **需要重启 DSH 才能生效**：`restart-required`（unmanaged-plugin）。
- 影响：会短暂关闭当前 DSH 窗口（Web GUI 端口会变化）。
- 重启后核对：`/commander/health` 的 `ok:true`，插件版本 `0.2.9`。
- 回滚：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/tmp/dsh-commander-before-release-0.2.9/dsh-commander` → 重启。

## 8. 修后 live 只读校验

脚本：`verify-capability-plan.mjs`（同目录）。用法：

```bash
node docs/validation/capability-filter-v0.2.9-2026-12-02/verify-capability-plan.mjs \
  --task task_xxx --session session-xxx
```

它读取 `~/.dsh/storages/commander/tasks/<task>.json` 与 `~/.dsh/dsh-capability-settings/session-capabilities.json`，输出并比对：

1. `task.capabilities.enabled`（提交给 apply 的 rank 过滤结果）；
2. 会话覆盖里为 true 的 skills/MCP/tools 键；
3. `disabledCount` / `unclosableCount` / `degraded` / `reason`。

**注意作用域**：`session-capabilities.json` 只存 **session 级覆盖**；全局技能、全局 MCP、preset 工具不在该文件里（rank 的 `enabledInSession` 才能看到它们）。因此脚本只对“会话文件里存在的 key”做硬比对，不在文件里的计划项标记为 `not in session-level map (global/preset/其他域)`，不能据此判定未生效。最终以能力面板会话视图为准；脚本的 `--rank rank.json --threshold 0.7` 可对 rank 过滤结果做第三组独立比对（rank.json 从面板 rank 预览导出，脚本本身不调用 panel）。

预期：正常 applied 且计划项属于 session 级时，集合 1 与集合 2 一致；0 项时集合 1 为空、会话条目存在，session 级可应用项全 false（全局/preset 除外）；degraded 时任务带 `degraded=true` 且 reason/errorCode 可读。

## 9. 剩余风险

1. **冷会话 `apply` 返回 `pending`**：面板在 `agent/created` 后重放；commander 目前不消费重放结果。若重放失败，会话可能仍是默认能力，需后续补回执。
2. **attach 不重筛**：已有会话（包括历史 fallback 的全开会话）继续沿用；已另建 `task_mx4yl3e5757d4a`。
3. **`capabilityPolicy.mode` 不再作为 new 会话开关**：17 个 inherit 工作区的 new 派发现在也会筛选；若用户要保留“显式 inherit 例外”，需要重新裁定。
4. **幂等缓存 5 分钟**：同一 `requestId` 重放会返回旧 dispatched 结果（含 degraded），不会重新判定；换新 requestId/新一轮才会重判。这是为了避免重复建会话。
5. **面板 5xx/网络错误重试会放大耗时**：最坏 3 次 × 面板 30s 超时；本次未设 commander 外层 timeout（避免切断面板自身重试）。
