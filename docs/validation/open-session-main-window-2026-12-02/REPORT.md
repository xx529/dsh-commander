# 壳内审批/提问卡「去主窗口」跨窗口通道（第 20 轮）

> 任务：`task_mx4gjf5y514e3b` · 日期：2026-12-02 · 基线：`18d275d`（v0.2.9）
> 分支/工作树：`feature/open-session-main-window` @ `/Users/lzx/Documents/GitHub/dsh-commander/.agents/worktrees/feature/open-session-main-window`
> 约束：本轮**未发布 release、未重装 profile、未重启 DSH**；Host/Client 改动需要发布轮重装 + 重启后做 live 走查。

## 1. 结论

- 采用 **B「并存 + 可切换」**：审批/提问卡保留原 `↗` /「打开会话」（壳内只读会话窗，行为不变），新增「去主窗口」按钮；点它走 Host 跨窗口通道，唤起并聚焦 DSH 主窗口，再由主窗口 Client 调用 `uiWorkspace.openSession(sessionId)`。
- 默认行为**没有被替换**：不点「去主窗口」时，原入口完全走旧路径 `open_session_window`。
- 通道失败分两级：**通道不可用/超时/ui 服务缺失 → 自动退回壳内会话窗 + 卡内提示**；**会话已删/待处理已结束/通道明确拒绝 → 只给明确提示，不打开空壳窗**。
- 未改原生壳 Rust（v0.2.9 的 native binary 可继续用），未改图片渲染、看板、派发卡、页内壳。

## 2. 方案对比（为什么选 B）

| 方案 | 做法 | 取舍 | 结论 |
|---|---|---|---|
| A 替换 | 原「打开会话」直接改成切主窗口 | 入口少，但默认改变用户现有行为；主窗口不可用时无退路 | 不选 |
| **B 并存 + 可切换** | 原入口保留；新增「去主窗口」 | 默认零变化；两个目标各自一键；失败可回退；只多一个按钮 | **选 B** |
| C 可配置默认 | 设置页选默认目标，卡片只留一个按钮 | 界面最简，但要新增持久化配置/校验/设置 UI/i18n；默认值仍有"替换"争议 | 不选（B 已给一键；将来需要再加） |

## 3. 协议与鉴权（细节见 `docs/architecture/open-session-cross-window.md`）

```text
壳窗点击「去主窗口」
  → POST /commander/native/open-session
      X-Commander-Window-Token: <windowPage.token>
      { requestId, sessionId, workspaceId?, at }
  → Host：
      token 常量时间比较；at ±15s；requestId 30s 去重；
      sessionId 必须命中当前 live 原生审批/提问卡（业务级来源校验）；
      spawn `open dsh://open` 唤起主窗口；
      等主窗口 SSE client（最多 5s）；
      broadcast `native.open-session` { requestId, ackToken, sessionId, … }
  → 主窗口 Client：
      store.onEvent('native.open-session') → uiWorkspace.openSession(sessionId)
      → POST /commander/native/open-session/ack { requestId, ackToken, status, code?, message? }
  → Host：ackToken 常量时间比较；settle POST（成功/失败/2.5s 超时）
```

**谁能发**：只有被 Host 用 `/commander/window?token=…` 提供过页面、因而持有 `windowPage.token` 的壳窗。无 token/错 token → 403，不唤起、不广播。

**来源校验**：token + sessionId 必须仍在 Host 的 live 审批/提问卡列表 +（若卡有 workspaceId）workspaceId 必须一致。因此即使 token 泄漏，也只能打开本来就在待处理卡上的会话。

**重放防护**：requestId 30s LRU + `at` 新鲜度；ackToken 一次性随机值（只在 Host→主窗口 SSE 帧里）；请求条目 ack/超时后立即删除。

**残留边界**：其它 `/commander/*` loopback 写路由仍不校验 token；本通道防跨源网页/无 token 误调用/重放，不防本机同用户恶意进程读取 SSE。

## 4. 改动文件

**Host**

- `packages/dsh-commander/src/host/native/open-session-channel.ts`（新）：通道状态机、token/新鲜度/重放/待处理卡校验、focus、SSE 广播、ack 结算、超时、dispose。
- `packages/dsh-commander/src/host/api/server.ts`：新增两条 POST 路由；SSE `?client=main` 角色解析。
- `packages/dsh-commander/src/host/api/sse.ts`：`SseClient.role` + `mainClientCount()`。
- `packages/dsh-commander/src/host/index.ts`：装配通道（token / pending cards / main count / focus）。

**Client（主窗口 / DSH Client 半）**

- `packages/dsh-commander/src/client/open-session-channel.ts`（新）：监听 `native.open-session`、惰性解析 `uiWorkspace`、`openSession`、ack、脏帧/重复 requestId 防护。
- `packages/dsh-commander/src/client/lazy-services.ts`：抽出 `resolveUiWorkspace`。
- `packages/dsh-commander/src/client/index.tsx`：主窗口 store 标 `clientRole: 'main'`；安装通道监听。
- `packages/dsh-commander/src/client/state.ts`：`commanderStreamUrl()`。
- `packages/dsh-commander/src/client/store.ts`：`clientRole` 选项；SSE URL 带 `?client=`；订阅 `native.open-session`。

**Client（壳窗 / window 半）**

- `packages/dsh-commander/src/client/open-session.ts`（新）：壳窗请求 + 结果映射 + 降级决策（纯函数）。
- `packages/dsh-commander/src/client/shell-bridge.ts`：`openSessionInMainWindow()`。
- `packages/dsh-commander/src/client/BubbleAttention.tsx`：审批/提问行动区加「去主窗口」；zh/en 文案。
- `packages/dsh-commander/src/client/BubbleApp.tsx`：主窗口动作 + 降级/提示接线；`clientRole: 'window'`。
- `packages/dsh-commander/src/client/WindowApp.tsx`：`clientRole: 'window'`（只改 store 角色，不动卡片逻辑）。

**测试/契约**

- 新：`tests/unit/native-open-session.test.ts`、`tests/integration/native-open-session-route.test.ts`、`tests/client/open-session.test.ts`、`tests/client/open-session-channel.test.ts`、`tests/client/harness/open-session-main.mjs`。
- 改：`tests/client/harness/attention.mjs`（新按钮、成功/回退/not_pending）、`tests/client/harness/run-harness.mjs`、`tests/client/harness/README.md`、`tests/unit/sse.test.ts`。
- 新契约：`docs/architecture/open-session-cross-window.md`。

## 5. 测试与验证（2026-12-02，工作树内）

### 5.1 静态与全量测试

```text
pnpm --filter dsh-commander typecheck   exit 0
pnpm --filter dsh-commander test        612/612 PASS
pnpm --filter dsh-commander build       exit 0
```

新增测试覆盖：

- Host 单元（12 条）：token 缺失/错误 403 无副作用；stale 408；replay 409；无 live 卡 403 not_pending；workspace 不一致 403；无主窗口 client 仍 focus 后 503；ackToken 错误 403 后正确 ack 仍生效；主窗口 failed 透传；2.5s 超时；busy 429；dispose；平台 focus 命令；token 比较长度安全。
- HTTP 集成（4 条）：路由 token 校验；真实 `createCommanderApi` 路由 → 转交 → ack → 壳窗响应；ack 无 pending 404；无主窗口 503。
- Client 主窗口（6 条）：事件解析；正常 openSession + ack switched；uiWorkspace 缺失 ack ui_unavailable；同步抛错 ack session_unavailable；脏帧/其它事件/重复 requestId 忽略；ack HTTP/网络失败不抛；SSE URL 角色。
- 壳窗（6 条）：请求 body/header；timeout/unavailable/not_pending/session_unavailable 映射；无 token 不 fetch；网络错误回退；404 旧 Host 回退；拒绝码不降级。
- SSE 单元：mainClientCount 只数 `?client=main`。
- harness（真实构建产物 `lib/window.js` / `lib/client.js`）：
  - `attention.mjs` 58/58：旧 `↗` 仍 `open_session_window`；新「去主窗口」POST 带 session/workspace/token；成功不打开壳窗；503 回退且提示；403 not_pending 只提示；`?client=window`。
  - `open-session-main.mjs` 10/10：主窗口 bundle 以 `?client=main` 连 SSE；`native.open-session` → `uiWorkspace.openSession` → ack switched；uiWorkspace 缺失/抛错 → ack failed；重复/脏帧不重复执行。
  - 全量 harness：`[harness] PASS`（smoke 53、interact 207、bubble 6、quick 10、counts 33、board-panel 20、attention 58、approval-reject 5、peek-actions 12、expired-click 4、transcript-scroll 6、message-images 15、dispatch-timeout 1、open-session-main 10）。

### 5.2 主窗口唤起（真实命令）

在当前机器执行：

```text
$ open dsh://open
open exit=0
$ lsappinfo front
ASN:0x0-0x31e41e1:
"LSDisplayName"="DeepSeek Harness"
```

说明 `dsh://open` 深链接把 DSH 主窗口带到前台（`focusPrimaryWindow` 在最小化时 `restore()`，窗口销毁时重建）。`System Events` 的 AX 查询因本机未授权辅助功能而失败，未作为证据。

### 5.3 构建产物

```text
lib/client.js  SHA-256 768c4202f5a8282fdcee106e3da504868a0a99a8f313baff980b509297a4f299 (519,681 B)
lib/window.js  SHA-256 7ec6adfe87279e245b76e8bc62f8820a3b427624bf95cd3fb7e71277d189ec66 (674,497 B)
native shell   SHA-256 8e0eaea15fed25132220da4359b4c3f5759a60a56b7808ea4dab837e15c1b048 (未改 Rust，工作树 prepare 重建)
```

## 6. 未完成（必须发布轮做）

1. **live 端到端未验证**：主窗口 client 监听、Host 路由、focus 需要新包安装 + 重启 DSH；本轮按协作约束未做。
2. 合并 `feature/open-session-main-window` 到 master（本轮不动 master，避免打断另一会话）。
3. 版本号 + release + 重装 + 重启 + live 走查（见 §7）。

## 7. 发布轮手动验证步骤

### 7.1 主窗口唤起并切换

1. 确认 DSH 主窗口在某个会话 A；把 DSH 窗口切到后台/最小化（`Cmd+M`）。
2. 在某个工作会话触发需要审批的命令（或提问），让壳气泡出现审批/提问卡。
3. 点卡上的「去主窗口」。
4. 期望：DSH 主窗口恢复/到前台，并切到该卡对应 session（侧栏选中 + 对话内容为该 session）。

### 7.2 主窗口未打开（窗口已关闭、DSH 仍在运行）

1. 点 DSH 主窗口红色关闭按钮（macOS 不退出 app，Host 继续运行；必要时确认托盘/底座仍在）。
2. 在壳卡点「去主窗口」。
3. 期望：DSH 主窗口被重新创建并切到 session；若 5s 内主窗口 Client 没连上，壳卡提示「主窗口通道不可用，已在壳内打开」并回退壳内会话窗。
4. 构造失败场景（可选）：在关闭主窗口后立即点按钮，观察是否走回退。

### 7.3 workspace 已删 / 会话已不存在

1. 触发审批卡，记下其 sessionId / workspace 路径。
2. 只删 workspace 目录（`mv <workspace> <workspace>.bak`），不删 DSH 里的 workspace/session。
3. 点「去主窗口」：期望仍能切到 session（`openSession` 只按 sessionId retain，不依赖 workspace 路径）；之后恢复目录。
4. 若要验证明确提示：在 DSH 侧归档/删除该 session（或让待处理先结束），再点「去主窗口」。期望卡内提示「该待处理已结束或已处理，无法打开」或「会话已不存在或已结束，无法打开」，且**不**打开空的壳内会话窗。

### 7.4 通道失败提示

- 无主窗口 client → 503 → 壳内回退 + 「主窗口通道不可用，已在壳内打开」。
- ack 超时 → 壳内回退 + 「主窗口未响应，已在壳内打开」。
- 主窗口 ack `ui_unavailable` → 壳内回退 + 同上。
- 403 forbidden / 409 replayed / 408 stale → 只提示「无法切到主窗口，请稍后再试」，不回退。

### 7.5 旧入口不回归

- 点卡头 `↗` 和展开卡「打开会话」：仍打开壳内只读会话窗（不是主窗口）。

## 8. 剩余风险

- ack 在切换成功但回包失败时，壳窗会超时并再开一个壳内会话窗（双窗）；概率低（同源 POST）。
- 主窗口被 Electron 挂起导致 ack > 2.5s → 回退；可后续把 ack 等待调到 4s。
- 多主窗口（当前 Desktop 单主窗口）会先到先得；将来多窗口需定向。
- 面板「待处理」sheet 里的卡片仍是旧 no-op（不在本轮气泡卡范围）。
- 壳窗 token 在 `__COMMANDER_SHELL__` 可读；当前壳窗只渲染本插件内容。未来若壳窗渲染不可信 HTML，需改为 HttpOnly cookie 同源自动携带。
