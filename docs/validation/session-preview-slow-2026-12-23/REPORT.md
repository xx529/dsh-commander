# 任务卡会话快捷预览加载慢：根因、修复与验证（2026-12-23）

任务：排查任务卡「会话预览」长期只有「深度求索中」+ 空白 loading 的问题。

## 1. 根因（代码位置 + 证据）

### 1.1 预览的首屏数据路径

1. `packages/dsh-commander/src/client/session-preview.ts:198` 调用 `sessions.retain(sessionId, { source: 'commanderPreview' })`；`retain` 会调用 `Session.open()`（DSH `dsh-api-session-controller/src/client/sessions/session.ts:419`）。
2. `doOpen()`（同文件 `:753`）把 `openState` 设为 `loading`，然后等待 `SessionEventStream.open(HISTORY_PAGE_OPTIONS)`；`transport.ts:206` 的 `follow()` 带上 `activate: true` 向 Host 发起 `session.follow`。
3. Host `WebController.follow`（`dsh-api-session-controller/src/web/controller.ts:32`）要先把 **opening snapshot** 构造完整才 `yield opening`（`:75`）。构造期间：
   - `sessionQuery.observeSession` 对 live session 走 `SessionObservationReader.live`；`observation.events` getter（`dsh-session-query/src/observation.ts:322-324`）在首次访问时调用 `session.snapshotEvents(0, seq)`，把 **从 seq 0 到当前 seq 的完整事件数组**物化出来；
   - `history()` 再对完整事件数组做 `paginate`（`dsh-api-session-controller/src/history.ts:132`）。`turnWindow.minTurns=2` 只在遇到第 2 个 `turn/start` 时才允许截断；**只有 1 个尚未结束的长回合**（PyCharm 会话实际日志就是 1 个 turn + 30+ step/60 个 tool call）时不会截断，`maxMessages:500` 内会把整个日志都放进首屏 snapshot。
4. 在首帧到达前，客户端 `SessionEventStream` 不会发布任何事件窗口，`Chat` 的 `order/entries` 为空。`ui-chat` 的 `ChatFlow.tsx:96` 却会因为 `session.running === true`（从 session control/list 流已知道）渲染 `<RunningStatus>`「深度求索中」；`ChatView.tsx:263` 同时只显示「载入历史…」/空白。这与用户截图完全一致：**不是没有开始加载，而是首帧 snapshot 未回来，官方 Chat 没有任何 entries**。

### 1.2 为什么会“等很久/永远等”

- `RemoteJournalStream.open()`、`Session.open()`、`SessionEventStream.follow()` **没有首帧超时**；只要 opening snapshot 延迟/挂起，`openState` 会一直是 `loading`。
- `doOpen` 只把 `RemoteError` 归类为 `openState='error'`；其它异常在 `session.ts:773` 被重新抛出，但 **`openState` 不会被设为 error**，继续保持 `loading`。预览旧实现没有观察 `reference.ready` 的 reject，也不提供超时/重试，因此会无限 loading。
- 旧预览只有 `SessionProvider + conversation.content`：首屏未到达时内容区只剩 Chat 的加载提示与 `RunningStatus`，没有任何已有内容/降级/操作按钮。
- `sessions.retain` 触发的 `follow(activate:true)` 还有一个 Host 侧代价：冷会话会 `promote`/resume 一次 Agent（`web/controller.ts:65-72`）。这不是纯只读读取；属于 DSH `SessionEventStream` 的公共接口限制（目前没有无 activate 的 follow 选项）。

### 1.3 实测与复现边界

真实隔离 Host（stub 模型，复制 live PyCharm 会话的日志副本，498 events / 2.16 MB 解压）测量：

| 项目 | 结果 |
|---|---|
| cold `sessionQuery.observeSession(projectionMode='all')` | 61–65 ms（`events` 访问 0 ms） |
| 同会话 attach 后 live observe | 1–4 ms |
| `GET /commander/session-transcript?sessionId=…&limit=30`（既有只读接口） | 81 ms |
| 大会话 + running（stub 慢流）正常预览 | 179–182 ms 出现官方内容（**未能只靠 2 MB 日志复现“很久”**） |
| 小会话 + running（stub 慢流）正常预览 | 约 513 ms 出现官方内容 |
| 在 Host 注入 `observeSession` 5 s 延迟（模拟 opening snapshot 迟到） | **旧问题可稳定复现：界面只显示 loading + 深度求索中**；修复后 620 ms 出现最近消息 fallback，737 ms fallback 就绪，5270 ms 官方完整视图接管 |

结论：**纯日志体积不是充分条件**（2 MB 副本实测仅几十毫秒）；真正的结构性缺陷是**首屏 follow snapshot 是唯一的加载路径，且没有超时/失败兜底/fallback**。单回合长会话让 snapshot 包含整份日志（实际 PyCharm 会话就是单个开放 turn），而任何 Host/传输延迟或 `open` 被拒绝都会让预览停在空白 loading。

## 2. 修法

### 2.1 首屏未就绪时先显示“最近消息” fallback

- 复用插件的既有只读接口 `GET /commander/session-transcript?sessionId=&limit=40`（Host `handleSessionTranscript`，原生壳已使用），不新增 Host 写路径。
- `SessionPreviewBody`（`packages/dsh-commander/src/client/SessionPreview.tsx:66`）在 `useSession` 的 `openState` 非 `open/error` 持续 **600 ms** 后显示 fallback；用户/助手消息用官方 `MarkdownText` 渲染（user 气泡 + assistant markdown + 图片），并标记“最近消息 / 完整会话视图仍在加载”。
- 只作为**过渡层**：官方 `conversation.content` Factory 仍挂载并在首帧到达后接管；`openState === 'open'` 时 fallback 自动卸载。`openState === 'error'` 时交回官方错误态。
- fallback 自身 4 s fetch 超时；失败显示错误提示；底部有「重试」「打开会话」。

### 2.2 超时 / 失败 / 重试 / 取消

`session-preview.ts` 观察 `reference.ready`：

- `reference.ready` resolved → phase `ready`，清掉定时器；
- 800 ms 未完成 → `slow=true`，界面提示“会话历史加载较慢，可重试或直接打开会话”；
- 15 s 未完成 → `timedOut=true`，提示“加载时间较长，可重试或直接打开会话”（官方首屏仍在后台等待，fallback 已显示）；
- `reference.ready` rejected → phase `failed`，显示失败文案（`board.preview.loadFailed`）；
- 新增 `preview.reload()`：释放旧 `SessionReference` 后重新 `retain` 同一目标（`attempt` 递增，fallback 重新拉取）；
- 「关闭」/Esc/遮罩/右上角仍是取消，释放引用并清定时器；「打开会话」仍是二次跳转。

### 2.3 图像/样式

fallback 样式追加在 `styles.ts` 末尾（`.dshc-preview-fallback*`、`.dshc-preview-banner`），只影响预览弹层，不改看板列/卡片排版。

## 3. 验证

- `pnpm --filter dsh-commander typecheck`：通过
- `pnpm --filter dsh-commander test`：**1229/1229 pass**（新增 3 条 session-preview 测试：ready reject、slow/timedOut、reload）
- `pnpm --filter dsh-commander build`：通过；`lib/client.js` 1,126,046 B / sha256 `daf77c3e…`；`lib/window.js` 1,069,850 B / sha256 `386fb2b6…`
- `interact.mjs`：**277/277 pass**（新增 3 条 fallback 断言；另修正 fixture 的 `workspaceId`，匹配 0.4.15 的 workspace 名称兜底行为）
- `smoke.mjs`：58/58 pass
- 真实隔离 Host + 真实 DSH Web（延迟 `observeSession` 5 s 模拟卡住）：
  - `firstDialog=6 ms`
  - `firstFallback=620 ms`（fallback 出现）
  - `firstFallbackReady=737 ms`（最近消息文本 6469+ 字符就绪，显示“会话历史加载较慢，可重试或直接打开会话”）
  - 官方内容于 5270 ms 接管，fallback 卸载，无 console errors。
- 真实隔离 Host（无延迟）：大日志 running 预览 179–182 ms 正常显示官方内容，无回归。
- 未改动 Host 生产代码；未改会话数据/状态。

截图：

- 官方首屏迟到时显示最近消息 fallback：[fallback-while-official-loading.png](fallback-while-official-loading.png)
- 延迟结束后官方完整视图接管：[official-after-delay.png](official-after-delay.png)

## 4. 遗留风险 / 限制

1. **DSH 公共接口限制**：`sessions.retain`/`SessionEventStream.follow` 硬编码 `activate:true`，冷会话预览仍可能触发 Host resume/promotion（`web/controller.ts:65-72`），属于旧实现的只读语义瑕疵；本轮无法在插件侧关闭。若需彻底只读，需 DSH 核心提供无 activate 的 follow 选项。
2. fallback 只有 user/assistant 文本与图片；工具调用卡/折叠/文件卡仍要等官方完整视图（fallback 明确标注“最近消息”，官方视图到达后接管）。若 Host 首屏永久不返回，用户可看到最近消息并选择「打开会话」或「重试」。
3. 非 `RemoteError` 的打开异常仍由 DSH 的 `doOpen` 抛出；本插件现在通过 `reference.ready` 捕获并展示失败/重试，但 `Session.openState` 本身在 DSH 内仍可能停在 loading（直到 release/retry）。重试会释放旧引用再新建，规避该状态。
4. 超时阈值 15 s 为常量（`SESSION_PREVIEW_TIMEOUT_MS`）；首批 fallback 600 ms（`FALLBACK_AFTER_MS`）。如线上延迟分布不同可调整。
5. 复现/截图使用隔离 `DSH_HOME`、stub 模型和 live PyCharm 会话日志的只读副本，不代表用户 live 数据被改动。
