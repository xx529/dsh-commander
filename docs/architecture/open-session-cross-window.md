# 壳内审批/提问卡「打开会话」→ DSH 主窗口（跨窗口通道）

> 状态：实现中（2026-12-02）· 任务：`task_mx4gjf5y514e3b` · 基线：`18d275d`（v0.2.9）
> 关联：`docs/architecture/native-shell-contract.md`、`docs/validation/shell-attention-open-session-2026-12-01/REPORT.md`（第 18 轮，壳内会话窗）

## 1. 目标与非目标

**目标**

- 原生壳（Tauri）里的审批卡 / 提问卡，点「打开会话」/卡头 `↗` 后：
  1. 唤起并聚焦 DSH 主窗口（未显示 / 最小化 / 被其他窗口盖住都能回到前台）；
  2. 让主窗口切到该卡对应的 session（调用主窗口 Client 的 `uiWorkspace.openSession(sessionId)`）。
- 壳内**不再有并列的第二入口**：原「打开会话」/卡头 `↗` 就是切主窗口；壳内只读会话窗只作为通道失败时的自动回退（并在卡内提示）。
- 通道不可用 / 超时 / 主窗口拒绝时，卡片内有可见提示；可自动降级到壳内会话窗。
- 不依赖原生壳 Rust 改动（v0.2.9 的 native binary 可继续用）。

**非目标**

- 不改看板、派发卡、页内壳（`shell.overlay`）的既有「打开会话」逻辑。
- 不动壳内图片渲染（v0.2.8 成果）。
- 不让壳窗直接访问 Session Controller / 不把 DSH 内部服务暴露给壳窗。
- 不做「在壳内直接作答」的语义变更。

## 2. 方案对比与结论

| 方案 | 做法 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| A 替换 | 把现有 `↗`/「打开会话」直接改成切主窗口 | 入口最少，符合"点一下"直觉 | 默认改变现有行为，主窗口不可用时没有退路 | 不选（用户明确要求不要默认替换） |
| B 并存 + 可切换（第 20 轮旧结论，已被第 3 轮收敛取代） | 原「打开会话 / ↗」保留壳内窗，另加「去主窗口」 | 默认行为零变化；两个目标各自一键 | 用户实测后明确要求「原打开会话就切 DSH，不要多一个去主窗口」 | 放弃 |
| C 可配置默认 | 设置页选择默认目标，卡片只留一个按钮 | 界面最简 | 需要新增持久化配置、校验、设置 UI、i18n；默认值仍有"替换"争议；用户改配置前拿不到新行为 | 不选（B 已满足一键；将来需要再加） |

**第 3 轮结论（v0.2.11）：入口收敛。** 用户实测 B 后明确要求「原来的打开会话就是切 DSH，没必要多一个去主窗口」；因此不再保留并列入口，所有「打开会话」入口统一切主窗口，壳内只读会话窗只在通道失败时自动回退。

入口收敛的 UI 落点（v0.2.11）：

- 平铺气泡卡卡头 `↗`、展开卡 footer「打开会话」、面板「待处理」sheet 的「打开会话/去会话作答」全部走同一条 Host 跨窗口通道；界面上不再有「去主窗口」按钮。
- 通道失败仍自动回退壳内只读会话窗（卡内提示）；会话不存在/待处理结束只提示。壳内窗不是并列入口。
- 派发卡不加（不是本卡范围）。

## 3. 调用链

```text
[壳窗 /commander/window 页面]
  click「打开会话」/卡头 ↗
    → POST /commander/native/open-session
        headers: X-Commander-Window-Token: <window token>
        body:    { requestId, sessionId, workspaceId?, at }
    → [Host] 校验 token / 新鲜度 / 重放 / 该 session 仍在待处理卡
        → 唤起主窗口（open dsh://open，macOS）
        → SSE broadcast 'native.open-session' { requestId, ackToken, sessionId, … }
    → [DSH 主窗口 Client 半] store.onEvent 收到事件
        → 惰性解析 uiWorkspace
        → uiWorkspace.openSession(sessionId)
        → POST /commander/native/open-session/ack { requestId, ackToken, status, code?, message? }
    → [Host] 用 ack 结果结束 POST；壳窗按结果提示 / 回退
```

**为什么经由 Host 中转，而不是壳窗直接调用？**

- 壳窗加载的是 `/commander/window` 的普通 React 页面，没有 DSH Cordis runtime，也没有 `uiWorkspace`。
- DSH 主窗口的插件 Client 是唯一持有 `uiWorkspace` 的上下文；Host 是同进程、同 origin 的可信中转点。
- 现有每个窗口已经有一条 `/commander/state` SSE（第 18 轮事故后刻意复用一条连接），新增一个事件类型即可，不新开长连接。

## 4. 跨窗口协议

### 4.1 请求（壳窗 → Host）

`POST /commander/native/open-session`

| 字段 | 必填 | 约束 |
|---|---|---|
| `X-Commander-Window-Token` | 是 | 与 `/commander/window` 页面注入的 `windowPage.token` 常量时间比较 |
| `requestId` | 是 | `[A-Za-z0-9_-]{8,64}`，壳窗每次点击新生成 |
| `sessionId` | 是 | 1–200 字符，Host 侧必须能匹配到一张 live 原生审批/提问卡 |
| `workspaceId` | 否 | ≤200；若待处理卡带 workspaceId 且请求不同 → 拒绝 |
| `at` | 是 | Unix ms；与 Host 时间差 > 15s 拒绝 |

成功响应（HTTP 200）：

```json
{ "ok": true, "status": "switched" }
```

主窗口明确失败（HTTP 200，壳窗可读）：

```json
{ "ok": false, "status": "failed", "code": "session_unavailable", "message": "..." }
```

超时（HTTP 200）：

```json
{ "ok": false, "status": "timeout", "code": "ack_timeout" }
```

拒绝（HTTP 4xx/5xx，`{ok:false,code,message}`）：

| code | HTTP | 含义 | 壳窗处理 |
|---|---|---|---|
| `invalid_request` | 400 | 字段/格式错误 | 显示失败 |
| `forbidden` | 403 | token 不匹配 | 显示失败（不降级） |
| `not_pending` | 403 | session 不在 live 待处理卡（已处理/已结束） | 显示「该待处理已结束或已处理」 |
| `stale_request` | 408 | `at` 超出新鲜窗口 | 显示失败 |
| `replayed` | 409 | 同 requestId 重放 | 显示失败 |
| `busy` | 429 | 并发挂起请求过多（> 8） | 显示失败 |
| `channel_unavailable` | 503 | 主窗口 Client 未连上（等待 5s 后仍无） | 回退壳内会话窗 + 提示 |

### 4.2 转交（Host → 主窗口）

SSE 事件：`native.open-session`

```json
{ "requestId": "req_...", "ackToken": "<32 hex>", "sessionId": "...", "workspaceId": "...", "at": 1700000000000 }
```

- `ackToken` 每次请求随机生成，只出现在 Host → 主窗口的 SSE 帧里，壳窗看不到；ack 必须带回。
- 主窗口只处理本事件；壳窗的 store 也收到但没有任何 `onEvent` 处理器，忽略。

### 4.3 回执（主窗口 → Host）

`POST /commander/native/open-session/ack`

```json
{ "requestId": "...", "ackToken": "...", "status": "switched" }
{ "requestId": "...", "ackToken": "...", "status": "failed", "code": "session_unavailable", "message": "..." }
```

- Host 只接受「当前挂起表里存在」的 requestId；ackToken 常量时间比较。
- 第一个合法 ack 生效；重复 ack / 超时后 ack 返回 404/409，不改变壳窗结果。
- 请求超时 2.5s（主窗口通常 <100ms 完成）。

## 5. 鉴权与重放防护

**谁能发**

- 只有被 Host 以 `/commander/window?token=<windowPage.token>` 提供过页面的壳窗（token 写在 `window.__COMMANDER_SHELL__.token`，同时下发 `HttpOnly; SameSite=Strict` cookie）。
- 不是任意 loopback 进程：无 token 的 POST 直接 403。
- 令牌是进程级、所有壳窗共享；这符合"本插件宿主签发的窗口"信任边界，不引入按窗口 ACL。

**来源校验**

1. token 常量时间比较（`timingSafeEqual`，长度不等直接失败）。
2. **业务级来源校验**：sessionId 必须命中当前 live 的原生审批/提问卡（`nativeApprovals.list()` / `nativeQuestions.list()`）。这比"任意 sessionId"强：即使 token 泄漏，也只能打开本来就在待处理卡上的会话，不能借通道遍历/切换任意会话；同时天然覆盖"会话已删/已结束"。
3. 若请求带 `workspaceId`，且待处理卡有 workspaceId，则必须一致。

**重放防护**

- `requestId` 在 Host 侧保留 30s（最多 128 条）；重复 requestId → 409 `replayed`。
- `at` 与 Host 时间差 > 15s → 408 `stale_request`。
- ack 使用一次性 `ackToken`；请求条目在 ack 或超时后立即删除。
- SSE 不回放历史事件（只有 `snapshot` 首帧），主窗口不会重放旧打开请求。

**残留信任边界（明确写入风险）**

- `/commander/*` 其它 loopback 写路由目前不校验 token；本通道是第一个校验窗口 token 的写路由，不改变其它路由的既有信任模型。
- 能读 loopback 的本机进程仍可看到 SSE（含 ackToken），因此本通道防的是"跨源网页/无 token 的误调用/重放"，不是防本机同用户恶意进程。

## 6. 主窗口唤起

- 用 DSH Desktop 自带的 `dsh://open` 深链接：主进程 `open-url` → `focusPrimaryWindow()`，内部执行 `window.restore()`（最小化）+ `window.show()` + `window.focus()`；窗口被关闭/销毁时也会重建。
- Host 侧 `spawn`：
  - macOS：`open dsh://open`
  - Windows：`cmd /c start "" "dsh://open"`
  - Linux：`xdg-open dsh://open`
- best-effort：spawn 失败只 warn，不阻断后续 SSE 转交；主窗口 Client 收到事件后还会 `window.focus()` 兜底。
- macOS 已验证 DSH 主进程代码：`focusPrimaryWindow`（`app.asar/lib/main.js`）明确处理 `isMinimized() → restore()`。

## 7. 降级策略

| 情况 | 行为 | 理由 |
|---|---|---|
| 主窗口 Client 未连上（等待 5s） | 503 `channel_unavailable`；壳窗自动 `open_session_window` + 卡内提示「主窗口通道不可用，已在壳内打开」 | 通道挂了不代表会话不可用；保留可读的会话窗退路 |
| 请求超时（2.5s 无 ack） | 同上（提示「主窗口未响应，已在壳内打开」） | 超时可能是主窗口卡顿；壳内窗仍能看内容 |
| 主窗口 ack `ui_unavailable` | 同上（回退） | uiWorkspace 服务晚到/缺失时，壳内窗仍可用 |
| 主窗口 ack `session_unavailable` | **不**回退，提示「会话已不存在或已结束」 | 会话都没了，打开壳内窗只会得到空/错误页；明确提示更诚实 |
| `not_pending`（待处理已结束/已处理） | **不**回退，提示「该待处理已结束或已处理」 | 业务级来源校验失败；会话可能还在，但已没有"这张卡"可对齐 |
| 旧 Host 没有新路由（404/405） | 按通道不可用回退 + 提示 | 兼容"壳窗先更新、Host 后更新"的中间态 |
| workspace 目录被删但 session 仍在 | 主窗口正常切换（`openSession` 只按 sessionId retain，不依赖 workspace 路径） | workspaceId 只是归因/展示；DSH 的 session 仍可打开 |
| 主窗口明确失败 `forbidden/stale/replayed` | 不回退，提示失败 | 不绕过鉴权/重放判断 |

## 8. 入口收敛与回退（v0.2.11）

- 所有「打开会话」入口（气泡卡头 `↗`、展开卡 footer「打开会话」、面板「待处理」sheet 的「打开会话/去会话作答」）统一调用 `openSessionWithFallback`：
  1. 先走 `POST /commander/native/open-session`（主窗口切换）；
  2. 通道不可用/超时/ui 服务缺失 → 自动 `open_session_window` 回退，并在卡内提示；
  3. 会话不存在/待处理结束/明确拒绝 → 只提示，不打开空壳窗。
- **不再有**「去主窗口」按钮或任何并列的第二入口；壳内只读会话窗只作为回退路径存在。
- 回退提示文案已经说明「已在壳内打开」，因此不额外加「在壳内打开」次级按钮（避免重新引入并列入口）。

## 9. 测试映射

| 验证项 | 层 |
|---|---|
| token 缺失/错误 403、不广播、不唤起 | Host 单元 |
| 新鲜度、重放、busy | Host 单元 |
| session 不在待处理卡 → 403 not_pending | Host 单元 |
| 无主窗口 client → 503 + 仍尝试唤起 | Host 单元 |
| ack token 错误 / 超时 / 成功 / 失败 | Host 单元 |
| `open dsh://open` 平台命令 | Host 单元（注入 focus 函数；命令构造单测） |
| 主窗口 Client：收到事件 → `uiWorkspace.openSession` → ack | Client 单元 |
| uiWorkspace 缺失 / openSession 抛错 → ack failed | Client 单元 |
| 壳窗结果映射、降级决策 | Client 单元 + harness |
| 旧 `↗` 仍 invoke `open_session_window` | harness |
| 新按钮 POST body/header、成功不 invoke、失败回退/提示 | harness |
| 主窗口唤起并切换、最小化后唤起 | live 手动（需重装+重启后） |

## 10. 未覆盖 / 风险

- **live 端到端未验证**：Host + client 改动需要重装 profile + 重启 DSH；本轮按协作约束不做，待发布轮验证。
- **主窗口隐藏但仍存活**：Electron `hide()` 不销毁 renderer，SSE 仍连着；`dsh://open` 能 `show()`。若窗口被系统挂起导致 ack > 2.5s，会走超时回退。
- **多主窗口**：当前 Desktop 是单主窗口；若将来多窗口，`?client=main` 会让所有主窗口都 ack，Host 取第一个（先到先得），需要改成定向。
- **面板 sheet 里的卡片**（`WindowApp` 的「待处理」sheet）本次未接线：那里的 `onOpenSession` 仍是 no-op（既有问题，不属于本轮「气泡卡」范围）。
- **token 在壳窗 DOM 中可读**：壳窗只渲染本插件内容；若未来壳窗渲染不可信 HTML，需要把 token 从 `__COMMANDER_SHELL__` 移到 HttpOnly cookie + 同源请求自动携带（当前 fetch 已同源，可为后续收紧）。
