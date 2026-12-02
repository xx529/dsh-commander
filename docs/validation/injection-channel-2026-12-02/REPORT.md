# 派发确认注入通道修复（v0.2.12）

日期：2026-12-02
任务：`task_mx4yzs51e9e793`（dsh-commander 工作区）
基线：v0.2.11（已发布安装）
结论：**问题在 commander 插件 Host/Client 的投递选层，不在 DSH 宿主渲染层。** 派发卡此前把 `[dispatch-confirm]` 当普通用户消息经 `POST /commander/message` → `sessionController.prompt` 写入，DSH 按 `source.kind='user'` 正确渲染成用户气泡；现在改走同路由的 `injection:'dispatch-confirm'` 标记，Host 用 `agent.followup` + 自定义 `source.kind='commander-dispatch-confirm'` 投递，DSH 原生上下文卡渲染，不再产生用户气泡/用户发言。

## 1. 问题层定位与责任边界

### 1.1 修复前 live 证据

当前指挥官会话 `session-c0034fe8-9ab2-42c5-b174-fd40036c8d07`（debug JS 日志已解压核对）：

- `seq:279` `user/message`，正文：
  ```text
  [dispatch-confirm] 自定义
  decisionId=dec_d843b858aa9d3565e8d820d5 taskId=task_mx4gjf5y514e3b
  target=workspaceId:425e43bd-708a-4781-828f-a4d9cb7350e8;mode:new
  ```
  `source: {"kind":"user","rpcId":"req_msg_mx4ywzlx_ZV6oupV7Q0Yi"}`。
- 同一会话还有 `seq:527` 的另一条同类消息（本轮派发时产生）。
- 截图 `before-dispatch-confirm.png`：同一段文本在主对话中是右对齐用户气泡。

### 1.2 分层结论

| 层 | 结论 | 证据 |
|---|---|---|
| DSH 宿主（消息/渲染） | **无缺陷**。`user/message` 以 `source.kind !== 'user'` 时，Trajectory 渲染为 context 节点；Markdown 导出 `collectTurns` 只收集 `source.kind === 'user'`；用户消息数/标题/活动也不把 context 当用户输入。 | `dsh-client-ui-trajectory/src/client/trajectory-message-definitions.ts:161`；`dsh-session-log-export/src/markdown.ts:121`；`dsh-session-title/src/index.ts:138` |
| commander 插件 Host | **根因**：`POST /commander/message` 只有 `sessionController.prompt` 用户消息通道；派发卡没有可用的注入标记。`deliverContextMessage` 已有上下文注入，但冷会话兜底仍回退 `prompt`，会丢失 source。 | `src/host/session/deliver.ts`、`src/host/api/routes/handlers.ts` |
| commander 插件 Client | **根因**：派发卡三动作调用 `store.send()`（用户消息通道，且带乐观用户气泡）；面板对 `[dispatch-confirm]` 的折叠只遮住了插件面板，主对话仍按用户消息落盘。 | `src/client/Overlay.tsx`、`BubbleApp.tsx`、`WindowApp.tsx`、`store.ts` |
| 结论 | 在 **commander 插件 Host+Client** 修；DSH 宿主无需改动。不能只在 UI 遮罩：历史里 source 仍是 user。 | 本报告 §2 |

### 1.3 同类注入核对（修改后统一走上下文通道）

| 注入 | source.kind | 投递方法 | 核对 |
|---|---|---|---|
| `[dispatch-confirm]` | `commander-dispatch-confirm` | `deliverContextMessage` + `agent.followup` | 新增集成测试 + live 注入探针 |
| `[board-edit]` | `commander-board-edit` | 同上 | `m23-e2e` 26/26；artifact `tests/artifacts/m2/e2e/13-board-edit-injection.json` 可见 source |
| `[task-continue]` | `commander-task-continue` | 同上 | `m3-actions` 集成测试断言 source.kind + form |
| `[task-unblocked]` | `commander-task-unblocked` | 同上 | `task-dependencies` 集成测试断言 source.kind + requestId |
| `[session-reply]` | `commander-session-reply` | 同上 | `m23-e2e`；artifact `tests/artifacts/m3/e2e/21-session-reply-injection.json` 可见 source |
| `[commander-handoff]` | `commander-handoff` | `buildContextMessage` + `agent.inject` | rotation 集成测试既有断言（`form:'notice'`） |

## 2. 改动与注入事件数据结构

### 2.1 请求/协议

`POST /commander/message` 增加白名单字段：

```json
{
  "text": "[dispatch-confirm] 自定义\ndecisionId=dec_… taskId=task_…\ntarget=workspaceId:…;mode:new",
  "requestId": "req_inj_…",
  "injection": "dispatch-confirm"
}
```

- `injection` 只接受 `dispatch-confirm`（当前）。
- 文本必须以 `[dispatch-confirm] <action>` 开头，否则 400 `invalid_request`，不写任何会话事件。
- 不带 `injection` 的请求完全保持原来的用户消息语义（面板输入不受影响）。

### 2.2 落盘事件（durable `user/message`）

```json
{
  "role": "user",
  "content": [{ "type": "text", "text": "<system-reminder>\n[dispatch-confirm] …\n</system-reminder>" }],
  "source": {
    "kind": "commander-dispatch-confirm",
    "form": "notice",
    "summary": "派发确认 · 自定义",
    "protocol": "dispatch-confirm",
    "action": "adopt|custom|cancel",
    "decisionId": "dec_…",
    "taskId": "task_…",
    "target": "workspaceId:…;mode:…",
    "requestId": "req_inj_…"
  }
}
```

- `source.kind` 非 `user` → DSH 主对话渲染上下文卡，不计入用户消息/导出「用户发言」。
- `requestId` 进入 source，日志可按它关联一次注入；`deliverContextMessage` 增加 512 条 / 10 分钟 requestId 去重（`agent.followup` 本身不幂等）。
- 冷会话：`sessionController.resolveAgent(sessionId)` 恢复 Agent 后仍走 `followup`，不再退回用户 `prompt`；只有宿主没有可恢复结果（旧版本）才保留原 prompt 兜底并在日志标明 source 会退化为 user。

### 2.3 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/api/validation.ts` | `injection` 白名单 + 校验 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts` | 解析 `[dispatch-confirm]` 信封；注入分支不进消息环/SSE；DeliverError 映射 |
| `packages/dsh-commander/src/host/session/deliver.ts` | source metadata、requestId 去重、冷会话 `resolveAgent`、失败不静默退化为用户消息 |
| `packages/dsh-commander/src/host/dsh-types.ts` | `SessionControllerService.resolveAgent?` 最小面 |
| `packages/dsh-commander/src/host/session/prompt.ts` | 指挥官提示：确认选择以上下文注入到达 |
| `packages/dsh-commander/src/client/state.ts` / `store.ts` | `postMessage(..., injection)` + `sendInjection`（无乐观用户气泡） |
| `packages/dsh-commander/src/client/Overlay.tsx` / `BubbleApp.tsx` / `WindowApp.tsx` | 三个壳界面的派发卡动作改走 `sendInjection('dispatch-confirm', …)` |
| `packages/dsh-commander/src/client/dispatch.ts` / `DispatchCard.tsx` | 注释同步；模板文本不变 |
| `packages/dsh-commander/tests/**` | 新增/更新单测、集成、harness |
| `docs/architecture/**`、`docs/ARCHITECTURE.md`、`docs/HANDOVER.md` | 确认卡通道契约改为上下文注入（不新增确认路由） |

## 3. 测试与验证

### 3.1 自动化

| 项目 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **623/623 PASS** |
| `pnpm --filter dsh-commander build` | PASS（client.js 521,510 B；window.js 676,579 B） |
| `pnpm --filter dsh-commander build:native` | PASS（release） |
| client harness（`run-harness.mjs`） | **PASS**：smoke 53/53、interact 210/210、bubble 6/6、quick 10/10、counts 33/33、board-panel 20/20、attention 58/58、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout 1/1、open-session-main 10/10 |
| `m23-e2e.mjs`（隔离真实 Host） | **26/26 PASS**，0 FAIL；board-edit/session-reply 注入 source 可在 artifacts 核对 |

关键用例：

- `tests/integration/host.test.ts`：
  - `POST message injection=dispatch-confirm`：200、`controller.prompts.length === 0`、消息环无 user echo、Agent `followup` 收到 `<system-reminder>` 原文、source 含 kind/protocol/action/taskId/decisionId/target/requestId。
  - 冷会话：`resolveAgent` 返回 Agent 时仍 followup、不 prompt、source 保留。
  - 重复 requestId 只投一次。
  - 非协议文本 400 且不写事件。
- `tests/client/injection.test.ts`：`sendInjection` 不新增本地消息、POST body 带 `injection`；失败只出 notice。
- `tests/integration/m3-actions.test.ts` / `task-dependencies.test.ts`：task-continue / session-reply / task-unblocked 的 source.kind + form + requestId。
- `tests/client/harness/interact.mjs`：三种派发卡动作都走 `dispatch-confirm` 注入通道，模板文本不变。

### 3.2 修复前/后截图

| 图 | 说明 |
|---|---|
| `before-dispatch-confirm.png` | 修复前（v0.2.11 live 指挥官主对话）：`[dispatch-confirm] 自定义 …` 是右对齐用户气泡 |
| `before-commander.png` / `before-scroll1.png` | 修复前会话与滚动位置上下文（同一真实会话） |
| `after-restart.png` | 由重启脚本在 v0.2.12 生效后自动截取；应在同一指挥官会话看到上下文卡而不是用户气泡（若脚本尚未执行，见 §5 状态） |

## 4. 发布、安装与重启

| 项 | 值 |
|---|---|
| 版本 | `0.2.12` |
| 修复 commit | `ed7a1cf` |
| 发布 commit | `00ea1a9` |
| tag | `v0.2.12`（annotated `d7b0125`，deref `00ea1a9`） |
| GitHub Release | <https://github.com/xx529/dsh-commander/releases/tag/v0.2.12> |
| Release tarball | `dsh-commander-0.2.12-release.tgz` |
| tarball SHA256 | `86104eb18e4ea61fbb12832625db813de681ec02f98caa3ce73520615e68eca6` |
| 安装方式 | `plugin_manager` remove v0.2.11 → install v0.2.12 Release URL |
| 安装结果 | `version 0.2.12`，`application: restart-required` |
| 安装前备份 | `/tmp/dsh-commander-before-v0.2.12-20261202-102759/dsh-commander`（v0.2.11） |

三产物 SHA（仓库构建 = tarball 内 = 安装副本）：

| 产物 | SHA256 |
|---|---|
| `lib/window.js` | `62c7a1501a5c0596b8c9985c8ec2696e7bc57c05c9d566f42ae577c99ab74e58` |
| `lib/client.js` | `af0ff2d4facaf02ee699d9bc33a097db35ad4c0581fc97fa4bc519bb2760e64e` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88` |

## 5. 重启作业：已取消（用户要求手动重启）

### 5.1 事故与取消

- 2026-12-02 10:32:51 曾通过 `launchctl submit -l com.dsh.commander.injection.restart.20261202` 排定 600s 后自动重启（PID 30210，预计 10:42:51 执行）。
- 用户在触发前要求：**dsh-commander 不要自动重启 DSH，由用户手动重启**。
- 2026-12-02 **10:40:20** 取消：

```text
# 取消前
30210  -15  com.dsh.commander.injection.restart.20261202
30210  /bin/bash /tmp/dshc-restart-injection/restart-and-smoke.sh
dsh_pid_before=10465

# 取消后
not-in-list
no-restart-proc
dsh_pid_after=10465
```

- `launchctl print gui/$(id -u)` 已无该 label；再次 `bootout` 返回 `No such process`（确认已移除）。
- 未发现 plist 文件（`launchctl submit` 一次性作业，不落 `~/Library/LaunchAgents`），因此无需备份/删除 plist。
- `/tmp/dshc-restart-injection/` 已删除（含可执行脚本与日志目录）；取消前的脚本日志保存在本目录 `restart-cancelled.log`。
- 本目录的 `restart-and-smoke.sh` 已改为**拒绝执行**的事故证据（`exit 1`），保留仅为追溯，不得再用于自动重启。
- 同类 `com.dsh.commander.*restart*` / 注入探针作业与 plist：`launchctl list` 与 `~/Library/LaunchAgents` 均无匹配。
- **当前 DSH 进程未被重启**：PID 仍为 `10465`（监听 54735），窗口未被关闭。
- **越过原定触发时间 10:42:51 后复核（10:43:02）**：PID 仍为 `10465`，`launchctl list` 无该 label，无重启进程。

### 5.2 规则固化

`AGENTS.md` 已新增「重启规则（强制）」：发布/安装后只提示「需要重启生效」，不创建 launchd/定时重启、不 spawn 重启脚本、不调用 `osascript quit`/`open -a`、不杀 DSH 进程；Host/Client 改动由用户决定重启时机。

### 5.3 重启后验证（待用户手动重启）

`post-restart-check.py` 仅保留为**手动**探针：用户手动重启后，可运行

```bash
python3 docs/validation/injection-channel-2026-12-02/post-restart-check.py <commander-port> docs/validation/injection-channel-2026-12-02
```

它会检查 health/版本/三产物，发一条带 `injection:'dispatch-confirm'` 的取消探针（假 decisionId/taskId），确认 `source.kind='commander-dispatch-confirm'` 且无新增用户气泡，并写 `post-restart-check.json`。**本轮未执行；不能把重启后项目写成已验证。**

## 6. 待人工验证清单（不要写成已验证）

1. 真实点派发卡「采用建议」「自定义」「取消」三种按钮（本轮自动化覆盖三模板 + 注入通道；live 物理点击需在重启后复测）。
2. 主对话中上下文卡的样式/展开原文是否符合预期（弱化、可折叠、与用户气泡可区分）。
3. 导出/分享里不再出现 `[dispatch-confirm]` 用户发言（DSH Markdown 导出按 source.kind 过滤，已有代码证据；需人工抽查一次）。
4. 会话日志/看板事件类型显示 `commander-dispatch-confirm`（raw log 已有自动断言；看板 UI 是否有合适展示位需人工看）。
5. 会话过期/重复/超时语义在 live 三选择下仍正常（集成测试覆盖 decision_expired/重复 requestId；live 需抽查）。

## 7. 剩余风险

- **旧宿主兼容**：若 DSH 版本没有 `sessionController.resolveAgent`，冷会话上下文注入仍会回退 `prompt`（source 变为 user）。当前 live 0.2.2-rc.2 有该方法；日志会明确告警。
- **客户端/宿主混装**：旧 Host + 新 Client 会因未知 `injection` 字段返回 400；按发布流程整包安装可避免。
- **注入去重是进程内**：重启后同一 requestId 会重新投递；派发卡每次点击使用新 requestId，正常路径不受影响。
- **派发确认仍由指挥官模型调工具**：Host 只负责投递形态；模型若不按提示解析 `<system-reminder>` 中的 `[dispatch-confirm]`，属模型行为，需 prompt 回归（已更新提示词）。
- **live 物理点击与视觉**：本轮未在重启前对 v0.2.12 做真实按钮点击；见 §6。
