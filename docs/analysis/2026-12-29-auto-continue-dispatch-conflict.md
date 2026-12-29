# 会话自动继续 vs commander 重复派发：只读诊断与方案（待用户决策）

- 日期：2026-12-29
- 阶段：**只读诊断 + 方案设计**。本轮未改代码/配置，未提交、未安装、未重启。等待用户拍板后再另派实现。
- 实读环境：仓库 `/Users/lzx/Documents/GitHub/dsh-commander`（HEAD `038acaa`，工作树已有他人未提交改动，未触碰）；desktop profile 已装 `dsh-commander@0.5.35`、`dsh-client-auto-continue@0.24.1`；DSH `0.3.0-rc.5`（Info.plist）；auto-continue 当前默认模式 `recover`（非自主循环）。
- 证据标记：**【已证实】**=直接读取代码或落盘事件；**【推断】**=由代码+事件推理、尚未实测；**【假设】**=待验证设定。

---

## 0. 结论速览

1. **这不是"commander 有自动重派定时器"的 bug。** commander 没有自动调用 dispatch 的定时器；是 commander 的 LLM 收到 `[session-reply] 本轮无文本回复` 后按既有规则（prompt 4b：review 可续派）自己调用了 `commander_task_dispatch`。**【已证实】**
2. **同一时刻有两个自治写入者回答同一个 `turn/end`**：dsh-commander 把任意 `turn/end` 当"本轮结束"→ `review + reportPending`；`dsh-client-auto-continue` 把同一个可恢复错误当"过 3s 自动继续"。两边都不读对方状态。**【已证实】**
3. **冲突已被现场复现**：本轮任务本身就是样本。错误 turn → commander 续派第 2 轮（queued）→ auto-continue 把「继续」prepend 到 next-turn 最前，抢占第 2 轮 brief → turn 3 跑的是 auto-continue 的消息，却被状态机记成"第 2 轮回合开始"；第 2 轮 brief 一直在队列里没被消费。**【已证实】**
4. **推荐语义**：异常结束的续跑归 **auto-continue**（它本就为 transient error 设计，带 3s grace、退避、连续上限、幂等护栏）；commander 只负责**正常收尾**、报告/验收和**人明确要求的下一轮**。不建议在 error/empty 后由 LLM 自动续派。
5. **推荐路线**：先做 A（commander 单侧止血：异常结束不判轮终 + 派发前看真实会话状态）→ 再做 B（显式"恢复中"子态 + inbox 事件协调 + 单飞归属，这是本仓库内的推荐目标）→ 长期 C（DSH 宿主统一调度/租约，闭合"定时器尚未入队"的暗窗）。D 是立刻可用的产品二选一止血。**是否改 DSH 宿主/第三方插件，是你要拍的板。**

一句话根因：**相同事件被两个互不可见的自治者各自解释为"该继续/该重派"，且队列里没有所有者仲裁；auto-continue 还会把续跑消息插到已排队续派 brief 之前。**

---

## 1. 现场复现（已证实）

本轮任务 `task_my8g7bow5aa4b1`（标题《排查会话自动继续与重复派发的冲突并给出方案》）在工作会话 `session-bffacdfe-d5d3-402a-b6b2-1798c66f6458` 上真实发生了冲突。只读快照来自：

- commander SQLite：`~/.dsh/storages/commander/commander.sqlite3`（复制 db+wal 到 `/tmp` 后 sqlite3 查询，未写 live）
- 工作会话事件日志：`~/.dsh/sessions/--Users-lzx-Documents-GitHub-dsh-commander--/session-bffacdfe-.../session.v4.jsonl.zstd`（解压到 `/tmp` 只读分析）
- 指挥官会话事件日志：`~/.dsh/sessions/--Users-lzx-Documents-deepseek-harness-commander--/session-8534652d-.../session.v4.jsonl.zstd`（同上）

### 1.1 时间线（Asia/Shanghai）

| 时间 | 来源/seq | 事件 | 含义 |
|---|---|---|---|
| 16:32:51 | session seq 7–8 | 第 1 轮 brief 插入 `next-turn`（start 0），`turn/start` turn 1 | 正常派发开局 |
| 16:33:46 | seq 81 | `turn/end` turn 1，`reason=error`："Concurrency limit exceeded for account, please retry later"（`code=PI_AI_ERROR`） | 可恢复错误，转折点 |
| 16:33:46 | task timeline | "工作会话回合结束，自动进入待验收（待报告）" | task: `running → review` + `reportPending` |
| 16:33:49 | seq 82–83 | `agent/inbox/spliced`：`source.kind=plugin:dsh-client-auto-continue`，"继续 (上一步工具「read」可能未完成…)" 插入 start 0；`turn/start` turn 2 | grace 3s 到点，auto-continue 接着跑（仍是第 1 轮的活） |
| 16:34:29 | commander turn 58 | `[session-reply] 本轮无文本回复`（turnId=1）；LLM 推理："First empty reply … Per rule: same session continue with prompt requiring self-check" | commander 把"空回复"解释成"该续派" |
| 16:34:46–16:35:08 | commander session / task timeline | 调 `commander_task_dispatch` → `needs_confirmation dec_d45198…`；16:35:02 用户 `[dispatch-confirm] 自定义`；16:35:08 "第 2 轮派发到…（attach）· confirmed" | `review → queued`，round 2，brief 写入 `next-turn` |
| 16:35:08 | seq 111 | round 2 brief（"续派：先自检状态，再补交付…"）插入 `next-turn` start 0 | 第 2 轮排队中 |
| 16:35:09 | seq 114 | `turn/end` turn 2，`reason=error` 同上 | auto-continue 的第 2 回合也失败 |
| 16:35:12 | seq 115–119 | auto-continue 再插入"继续"：先 start 1 → 被 cancel → 再 start 0（**prepend**）→ `turn/start` turn 3 → seq 119 消费 start 0 | **抢占**：round 2 brief 被挤到后面 |
| 16:35:12 | task timeline / tasks | "工作会话回合开始"记在 round 2；`tasks.status=running, round=2, updated_at=16:35:12` | 实际运行的是 turn 3（auto-continue「继续」），round 2 brief 未跑 |
| 16:47:39 | session snapshot | 673 events；仍无 round 2 brief 的 `user/message`，turn 3 仍在跑 | 排队 brief 滞留 12 分钟以上 |

**关键读法**：

- `turn/start` turn 2 发生时任务还是 `review`，而 `trigger/status.ts` 只允许 `queued/blocked → running`；因此这一回合从未被记成 running。
- 16:35:08 的续派把任务变回 `queued`（round 2）。16:35:09 turn 2 结束时任务是 `queued`，`reviewAtTurnEnd` 只找 `running` 任务，所以这次 `turn/end` 也没有转 review。
- 16:35:12 的 turn 3 是一个 `queued` 任务收到的任意 `turn/start`，于是被顺手记为"round 2 回合开始"——**round 2 的 brief 还在 next-turn 队列里**。这正是"任务显示 running/round 2，但真正在跑的是上一轮的自动继续"。
- 16:47:39 快照仍未见到 round 2 brief 的 `user/message` / 被 claim 的证据（`agent/inbox/spliced` 只消费了 seq 117 插入的 continue）；**【推断】**brief 仍在 `next-turn` 队列中。本回合结束、宿主消费队列时它很可能再开一个 turn（`agent.ts:405-420`）。
- **16:50 补记（预测已发生）**：第 1 轮最终答复后，turn 3 于 16:50:48 `turn/end reason=completed` → task `running→review`（reportPending，timeline ordinal 7，round 2）；16:50:49 seq 752 `turn/start` turn 4；16:50:50 seq 755 `user/message` 正是 round 2 brief（`source.kind=user`，开头"续派：先自检状态…"）。**此时 task 仍是 `review`、updated 16:50:49，timeline 没有新的"回合开始"**——因为 `turn/start` 只在 `queued/blocked` 才转 running（`trigger/status.ts:120-128`）。这再次现场证实：round 2 brief 真的在上一轮答复后被消费，而 `review` 状态不回 running，看板显示与真实回合继续脱节。

### 1.2 不是孤例（只读统计）

- commander 会话在 **16:21–16:36** 收到 **5 次** `[session-reply] 本轮无文本回复`（涉及 4 个任务：`task_my8dq22y8e3c2f` ×1、`task_my8esjsg8a5885` ×2、`task_my8g7bow5aa4b1` ×1、`task_my8g999af93515` ×1）；其中 **4 次**在 5 分钟内跟着同任务的 `commander_task_dispatch`。
- 另有 3 个工作会话呈同一形态：`turn/end reason=error`（同一句 "Concurrency limit exceeded…"）→ 恰好约 3s 后 `plugin:dsh-client-auto-continue` 的「继续」插入：
  - `session-5f498a8c-…`：16:29:45、16:33:00、16:33:39 三次 error → 3s 后各插入一次；
  - `session-79441b02-…`：16:35:07 error → 16:35:10 插入；
  - `session-1843ed56-…`：16:21:41、16:34:28 error → 3s 后插入；之后一次 `completed`。
- 触发这批的**直接**错误是模型商的 `Concurrency limit exceeded`。**【推断】**这与当时大量并发会话/子代理挤占账号并发有关；**冲突机制与具体错误无关**，任何 `error / max-tokens / 无可见输出` 都走同一条路（见 §2）。

---

## 2. 链路与代码证据

### 2.1 dsh-commander 侧：任何 `turn/end` 都当"本轮结束"，`review` 可续派

| 事实 | 证据 |
|---|---|
| 9 个状态与边；`review → queued` = 续派（round+1）；`queued→running` 只由 `turn/start` | `packages/dsh-commander/src/host/tasks/state-machine.ts:57-90`（77 行 review>queued；65 行 queued>running） |
| `turn/end` 时对 `running` 任务**不区分 reason**，一律 `running→review` + `reportPending` | `packages/dsh-commander/src/host/trigger/status.ts:82-97,129-137` |
| 注入给指挥官的 reason 白名单含 `completed/error/blocked/max-tokens` | `packages/dsh-commander/src/host/config.ts:309`；过滤在 `trigger/injection.ts:367-373` |
| 注入文本只有最后 assistant 文本 + `taskId/sessionId/turnId/seq/truncated`，**没有 reason**；空文本变 `[session-reply] 本轮无文本回复` | `packages/dsh-commander/src/host/trigger/injection.ts:93-102` |
| 系统提示：收到 `[session-reply]` 就"读最后回复，决定回一句或调后续工具"；4b 明确"任务在 draft/proposed/review 时可以继续 commander_task_dispatch" | `packages/dsh-commander/src/host/session/prompt.ts:16,18` |
| `turn/start` 只在任务 `queued/blocked` 时转 `running`；`review` 时不动 | `packages/dsh-commander/src/host/trigger/status.ts:120-128` |
| 自动入 review 的契约本来就写"异常结束同正常结束"、"回合结束后会话又起新回合仍是待验收+待报"——没有给自动继续留口 | `docs/architecture/auto-review-contract-patch.md` §5；`docs/architecture/task-state-machine-final.md:61-62,92` |
| 派发占用只按 **task.status**（queued/running），注释直接写"占用方已 review（会话空闲）不算占用"；不查 live 会话 | `packages/dsh-commander/src/host/tasks/session-occupancy.ts:9,13-40` |
| `commander_task_dispatch` 只接受 draft/proposed/review；queued/running/blocked 会被拒 | `packages/dsh-commander/src/host/dispatch/service.ts:677-679,1042-1044` |
| 派发落地即写 `status:'queued'`（不等真正 turn/start），然后 `prompt(mode:'queue')` | `dispatch/service.ts:444,498-508`；`dispatch/spawn.ts:150-158` |
| `source.kind !== 'user'` 的 prompt 被 `isUserPromptEvent` 过滤；auto-continue 的 turn 取不到 prompt → 走 `single`/`link` 归属 | `trigger/attribution.ts:56-64,157-206`（199-200 单活跃任务兜底） |
| **没有自动重派定时器**：`autoDispatch` 只是跳过确认（仍需 LLM 先调 dispatch）；`setInterval` 只有会话对账（30min，补 running→review）等 | `dispatch/service.ts:852-915`；`tasks/session-reconcile.ts:25-31,269-348`；prompt 规则来自 LLM |
| `requestId` 幂等缓存在内存、TTL 5min，仅对同一 requestId 生效；续派要求每轮新 requestId | `dispatch/service.ts:244-272,1003-1034`；prompt 4b/2d 要求"每轮必须用新的 requestId" |
| 已有读取 inbox 的先例（rotation redirect 的"新会话已有人类排队输入"用 `agent.inbox.nextTurn`） | `src/host/index.ts:634-642` |

**结论**：commander 的"重派"是**提示词驱动的 LLM 行为**，不是 Host 后台重试。只要 `turn/end(error)` 让它回到 `review` 并注入"本轮无文本回复"，LLM 就会按协议续派——本轮及同批多次空回复都紧随同任务续派（5 次空回复中 4 次在 5 分钟内续派）。

### 2.2 提供"自动继续保护"的是谁：`dsh-client-auto-continue@0.24.1`

- 已装、已启用：`~/.dsh/profiles/desktop/package.json`（dependencies；`dsh.profile.bundles` 含 `dsh-client-auto-continue`）；配置条目 `~/.dsh/profiles/desktop/cordis.patch.yml:129-138`。
- 当前配置只有 `locale: zh` + 5 条 `sessionModes`（都是 recover/default，**没有 loop/off**）；本轮会话不在表里 → 走默认 `recover`。其余全默认（`src/shared/core.ts:206-243`）：`graceMs=3000`、`cooldownMs=20000`、`backoffFactor=2`、`backoffMaxMs=300000`、`maxConsecutive=3`、`resumeSilentTurns=true`、`resumeCompletedTurns=false`（所以不是自主循环）、`usePluginSource=true`、`loopGuard=true`、`scanOnBoot=true`。
- **触发**（`src/host/engine.ts:1555-1699`）：
  - `turn/end reason=error`（可分类的临时错误）→ `onTurnFailure` → `schedule('turn/end:error')`（E:1682-1693,1718-1751）；
  - `max-tokens` → `schedule`（E:1694-1697）；
  - `no-visible-output`，或 `completed` 但本轮只有推理/无可见输出（`turnOutput==='silent'`）→ `schedule`（E:1582-1598）；
  - `completed` 且有可见文本：非 loop 模式只清计数，**不**续跑（E:1627-1632）；
  - `aborted`（用户 Stop）/`blocked`/实时 `interrupted`：不续跑（E:1633-1681）；loop guard 的 aborted-hook 例外。
  - 启动扫描（`scanOnBoot`，每 ≤3s 扫、只扫 `freshMs=15min`）负责宿主重启遗留的 interrupted；与内置的 `@deepseek-ai/dsh-session-auto-resume` 在重启场景重叠（见 §2.3）。
- **节奏/上限/取消**（`engine.ts:1874-1924,1958-1986`）：
  - `schedule` 设 `setTimeout(grace=3000ms)`，到点 `fireWhenOnline` → `agent.followup`；每会话同时只有一个 pending；**`schedule` 不检查 inbox 或任务状态**；
  - 冷却：20s 起，×2 退避，封顶 300s；冷却中的失败不丢，延后重试；
  - `maxConsecutive=3`；到顶打印 gaveUp 并不再排程；`completed` 且可见输出才清零连续计数（E:1607-1632）；
  - 取消：`turn/start` → `cancelPending("宿主自行开启新回合")`（E:1553）；任意 `turn/end` 先无条件 cancel 再重判（E:1566）；`user/message` 且 `source.kind==='user'`（非自己回显）→ cancel + 清零（E:1701-1709）；`pause`/`pause1h`/插件卸载也取消；
  - 刷新/重启：`scanOnBoot` 扫描窗口 15min；子代理默认不续跑（`resumeSubagentSessions=false`）。
- **队列语义**（`engine.ts:792-822,2300-2309`）：`agent.followup(message)` → 写入 `next-turn` 队列末尾 + wakeDriver；若 `inbox.nextTurn.length>0`，插件会在宿主同步的 `agent/inbox/inserted` 回调里把这条自己发的消息 **`inbox.prepend('next-turn', message)` 到队首**（`prioritizedFollowups`）。这就是 16:35:12 抢占 round 2 brief 的直接机制。
- **来源标记**：默认 `source.kind='plugin:dsh-client-auto-continue'`（`src/shared/core.ts:9`；E:2300-2303）；设 `usePluginSource=false` 时变 `user`，就区分不了。commander 的 dispatch prompt 走 `sessionController.prompt`，事件里 `source.kind='user'` + `rpcId`（对 auto-continue 来说这就是"用户介入"→ 会清零计数/取消 pending）。
- **它看不到 commander**：在插件 `src/` 与 `lib/index.js` grep `commander` 0 命中；不读任务/link/inbox 状态；`schedule()` 只 `console.info('[auto-continue] …3000ms 后自动发送…')`（E:1921-1923），**没有**"已排程/即将发送"的公开事件或可查询字段；status SSE `/api/auto-continue-bridge` 的 state 帧只有 `stats / paused / recoveryAttempts(都已发送过) / sessionPolicy`（`src/index.ts:215-230`），**没有 pending/scheduled**；排程也不触发 emitState。最早能观察到的公开信号是 grace 到点、`followup` 之后的 `agent/inbox/spliced`（session 事件）/ `agent/inbox/inserted`（ctx 事件）/ 下一 turn 的 `user/message`。
- 也没有"取消已排程 continue"的 API；可用的只有 `POST /api/auto-continue-action`（`set-session-mode` 写 settings；resume/pause1h/unpause 等），桥受宿主鉴权。

### 2.3 DSH 宿主给得出什么、给不出什么（决定方案空间）

从 `app.asar` 内 `dsh/node_modules/@deepseek-ai/…` 与 commander 的 `dsh-types.ts` 核对：

- **可读**：`ctx.agents.get(sessionId)` → `agent.status`、`agent.inbox.nextTurn` / `.nextStep`（`dsh-agent/src/runtime-types.ts:77-79`）、`agent.whenIdle()`；`ctx.sessionController.state()` 返回 `{running, queue, …}`（`queue` 把 nextTurn 映射为 queued）。**没有** `agent.pending` / `session.pendingInputs` 之类。
- **可订阅**：`agent/inbox/inserted|claimed|discarded`（ctx 事件；`claimed` 带 `turn`——是"消息→turn"的权威映射）；持久事件 `agent/inbox/spliced`（含 `target/start/inserted[].source.kind/outcome`）经 `ctx.on('session/event')` 可读。没有专门的"队列清空"事件。
- **队列会被宿主自动消费**：`turn/end` 后 loop 立刻 `if (!inbox.hasPending) return false` 否则继续下一 turn（`dsh-agent-loop/src/agent.ts:405-420`；`while (await this.turn())` 273 行）。所以 `turn/end completed` ≠ 会话空闲；静止信号是 `agent.status==='idle'` / `whenIdle()`。
- **`sessionController.prompt(mode:'queue')` ≡ `agent.followup`**：都是 next-turn 队列（`commands.ts:399-400`），prompt 多做 requestId 幂等/来源标注。两个机制共用同一条队列。
- **宿主没有 task/round/dispatch 语义**；只有 `MessageSource.kind`（user、plugin:…、goal、schedule、session-auto-resume、retry…）与 `rpcId`。`source.rpcId` 只标识请求、不标识 turn（turn 归属用 `claimed.turn` 或按 `turn/start…turn/end` 区间）。
- **其它也会自动喂队列的生产者**（长期协调必须一并纳入）：`goal-round-driver`（仅 active+armed 且 idle、无他人排队时 followup）、`dsh-schedule`（到点）、`dsh-session-auto-resume`（宿主重启后遗留 turn；desktop bundles 已含）、`dsh-llm-retry`（同一 turn 内重试请求，不产新 turn）、subagent 回父消息等。
- **结论**：宿主能给出"已入队/已开始/仍在跑"的权威观测点；但"3 秒后会发送"的 timer 只存在于 auto-continue 私有内存里——**这是 commander 单侧怎么查都补不上的暗窗**。

### 2.4 为什么互相看不到

| 关注点 | commander | auto-continue |
|---|---|---|
| 何时算"结束/该继续" | `turn/end` 出现就 `running→review` | 按 `turn/end.reason` 分类；`error/max-tokens/silent` 过 3s 发"继续" |
| 会话真实状态读的是 | `task.status`（只信任务态），不查 `agent.status` / inbox | `agents` 的 live agent / session 事件；不读任务 |
| 队列写入 | `sessionController.prompt(mode:'queue')`，source.kind=`user` + rpcId | `agent.followup`，source.kind=`plugin:…`，并会 prepend 到队首 |
| 对方状态 | 看不到"已排程继续"，只在事后的 turn/start、inbox 事件出现时才会撞上 | 不知道有 commander 的第 2 轮 brief；把它当普通 user 消息排队，甚至 prepend 到它前面 |
| 定时器可见性 | 无 | 私有 `states` Map；SSE 无 pending 字段；无查询/取消 API |

---

## 3. 冲突时序（Mermaid）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant C as 指挥官 LLM
    participant H as commander Host
    participant A as auto-continue
    participant S as 工作 session/inbox

    S->>H: turn/end reason=error（16:33:46，seq81）
    H->>H: 无条件 running→review + reportPending
    H-->>C: [session-reply] 本轮无文本回复（不含 reason）
    A->>A: schedule「继续」grace=3000ms
    A->>S: followup → next-turn[0]（16:33:49 seq82）
    S->>H: turn/start turn2
    H->>H: task=review，不是 queued/blocked → 不计 running
    C->>H: commander_task_dispatch（16:34:46）
    H-->>C: needs_confirmation；task 仍 review
    U->>H: [dispatch-confirm] 自定义（16:35:02）
    H->>H: 16:35:08 review→queued round2（round+1）
    H->>S: prompt(mode=queue) round2 brief → next-turn[0]（seq111）
    S->>H: turn/end turn2 error（16:35:09，seq114）
    H->>H: task=queued ≠ running → 不触发 review
    A->>S: grace 到点 followup「继续」→ prepend next-turn[0]（16:35:12 seq115-117）
    S->>H: turn/start turn3（seq118）
    H->>H: queued→running「round2 回合开始」【误记】
    Note over S: 真正在跑 turn3 = auto-continue「继续」；round2 brief 仍在 next-turn，未被 claim
```

---

## 4. 候选方案对比（请用户决定）

先定一个语义前提：**意外停止后由谁负责继续**。这决定后面选什么。下面的推荐组合基于"auto-continue 负责异常续跑，commander 负责正常收尾与人工指令"。

| 方案 | 机制 | 优点 | 改动面 / 成本 | 风险与 UX 影响 | 能否根治 |
|---|---|---|---|---|---|
| **A 最小止血（commander 单侧硬门禁）** | ① `turn/end` 只有 `completed` 且有可见输出才 `running→review`；`error/max-tokens/silent` 保持 running（标恢复中），不再注入"本轮无文本回复"；② `commander_task_dispatch` 派发前读 `agent.status`、`inbox.nextTurn/nextStep`，有 running/排队就拒；最近的可恢复 `turn/end` 在稳定窗前也拒；③ pending 确认在会话状态变化时失效；④ `queued→running` 只接受匹配本轮 dispatch 的 prompt（rpcId） | 直接掐断"错误→review→空回复→续派"闭环；只改 commander；不依赖宿主/第三方；保留 auto-continue 的恢复能力 | Host：`trigger/status.ts`、`dispatch/service.ts`、`session-occupancy.ts`、`state-machine.ts`/schema（可能加字段）、测试；约数天 | 仍看不到 3s/冷却定时器，需一个短稳定窗（例如 ≥ grace+余量）来兜底；auto-continue 放弃后无人告诉 commander，需 watchdog；review 出现变晚，需解释文案 | 对本轮实际路径基本根治；暗窗只能缩小，非完全 |
| **B 推荐（显式"恢复中"子态 + 队列协调）** | A + 给 `TaskRecord` 加 `awaitingAutoContinue` 子态（仍是 running，不是第 10 状态）：`turn/end(error/silent/max-tokens)` → running+恢复中，不 review、不发"无文本回复"；订阅 `agent/inbox/inserted`、`session/event` 的 `agent/inbox/spliced`、`user/message`：看到 `plugin:dsh-client-auto-continue` → 同轮恢复（不增 round）；其 success（completed+可见输出）才 review。watchdog：`agent.status=idle`+inbox 空+超过窗口 → "自动继续未接管"→ review + notice。`queued` 只由**匹配本轮 dispatch 的 turn**（rpcId/`claimed.turn`）进入 running；旧确认/迟到 prompt 按 epoch 取消或合并 | 状态机第一次能表达"会话在自动恢复"；同一轮不会重复计；看板/验收看到真实状态；仍只要 commander；覆盖了 UX/确认流/验收 | Host schema + state machine + trigger + dispatch gate + 少量看板徽标 + 测试（需用本轮的 session fixture 回放）；约一周 | 依赖 `usePluginSource`（默认 true；false 时退化成"任何 pending 即忙"）；定时器仍不可见→靠 watchdog 时间窗；需要新的"自动继续未接管"通知 | **是（commander 域）**；与 C 配合可完全闭合 |
| **C 长期根治（DSH 宿主统一调度 / 单飞租约）** | 宿主给每会话一个 input coordinator：user / commander dispatch / auto-continue / goal / schedule / auto-resume 入队前 `claim`（owner+epoch）；auto-continue 在**排程时**（不等发送）声明 `scheduled continuation`；commander 按 `(taskId, round, dispatchId)` 声明；胜者执行，败者拒绝/合并；提供 `scheduled/cancelled/claimed` 事件和查询；旧 epoch 的迟到 prompt 丢弃 | 唯一能闭合"3s 定时器尚未入队"的暗窗；覆盖所有自动生产者；不依赖 source 字符串/时间启发式 | DSH 宿主 + auto-continue + commander 三边；跨版本、周期长、成本高 | 要用户同意改宿主/官方/第三方；发布与兼容成本；仍需先把产品语义定清楚 | **是（跨系统）** |
| **D 即刻止血（产品二选一 / 关一侧）** | 对 commander 派发的工作会话关闭 auto-continue（`sessionModes[sessionId]='off'`，或全局关），重试只走 commander 续派；或反过来保留 auto-continue，把 commander 规则改成"异常结束不得续派"（提示词 + 硬门禁）；也可做成"每任务选谁负责" | 小时级；立刻不撞；无需新状态；可逆 | 配置/提示词或很小的门禁；近零成本（但 `sessionModes` 要写用户 profile，不能擅自改） | 关 auto-continue 会失去瞬时错误兜底/幂等护栏/重启恢复；只靠 commander 的 LLM 重试更慢更不稳；非根治、易反复 | 否（除非作为永久单一 owner 的产品决定并补接管入口） |

**推荐**：**B 为目标，A 先落地，C 作为后续平台方向；D 只做临时开关。**

理由：auto-continue 本来就为 transient error 设计（3s 宽限、指数退避、连续上限 3、幂等/循环护栏），本轮的真实错误正是可恢复的 provider 限流；而 commander 的"重试"是一次 LLM 轮次 + Jev/确认（本例从 turn/end 到重派落地花了 82 秒），比 auto-continue 慢得多且依赖模型判断。让异常恢复归 auto-continue，commander 不掺和，才符合两者的设计意图。

---

## 5. 推荐方案的预期行为（B 生效后）

| 场景 | 发生什么 | 任务状态 / 看板 | 谁动作 |
|---|---|---|---|
| **正常完成** | `turn/end completed` + 可见输出 | `running→review(待报)` → `[session-reply]` → commander report → review；人验收 `done` | 与现在一致：commander 整理，人验收 |
| **自动继续成功** | error/max-tokens/silent → 保持 running+恢复中 → 3s 后 auto-continue 同轮续跑 → 成功 `completed`+可见输出 | 全程同一 round；不出现 queued；不增轮；成功后一次性 review(待报) | auto-continue 恢复；commander 只收尾报告，不重派 |
| **自动继续失败** | 连续 3 次失败 / 插件放弃 / 不再有 turn；watchdog 见 `idle`+inbox 空+超过窗口 | 恢复中 → `review(待报)` + "自动继续未接管" notice；轮次不变；不自动开新轮 | commander 提示用户；可 report(blocked) 或等用户决定 |
| **确需重派** | 人在 review 发起续派，或用户明确要求下一轮；门禁查：agent 空闲、inbox 空、非恢复中 → `review→queued(round+1)` | 新轮 queued → **只有本轮 dispatch 的 turn** 才 `running`（rpcId/claimed.turn 匹配）；若期间 auto-continue 先入队，派发被拒且确认作废 | commander 走确认流；用户确认；不会误把自动继续当新一轮 |
| **人工暂停/取消** | 用户停止会话 → `turn/end aborted`；auto-continue 对用户 aborted 不续跑；blocked/cancel 清 pending | 取消/受阻终态；看板不再计时；pending 确认作废 | 用户；auto-continue 不再排程 |
| **人工插话** | 用户直接给工作会话发消息（`source.kind='user'`） | 仍同一轮 running；auto-continue 取消 pending、清重试计数；不触发重派 | 用户直接控制 |

**UX/状态机/确认流/验收影响**：

- 状态枚举不变（仍 9 个；看板五列不变），新增的是 `running` 子态（类似现有 `reportPending` 的子态做法）或新的徽标文案（"恢复中 / 自动继续未接管"）。
- `queued` 的语义收紧为"派发已受理，等待**本轮自己的**首 turn"——不再是"任何 turn 都算开跑"的占位。
- 确认卡在自动继续接管/任务状态变化时 **作废**；用户再点确认得到 `decision_expired`，不会把旧 brief 发出去；不是静默重派。
- 人验收流程不变：`done` 仍只能人 accept；只是 `review` 不再在错误 turn 后马上出现（等自动继续成功或明确失败）。
- `[session-reply]` 不再把"异常空回复"送给 LLM 当"请你续派"；可改为给 auto-continue 让路，仅在"自动继续未接管"时给 commander 一条带 reason 的通知。

**分阶段路线（建议；本轮均不执行）**：

1. **Phase 0（现在，产品决定）**：确认 §6 的语义归属与接管规则。若要立刻止血，可在设置里临时关闭对 commander 工作会话的 auto-continue（D），或约定"收到 `本轮无文本回复` 不续派"（但现在只是提示词约束，不够硬）。
2. **Phase 1（短期止血，A）**：`turn/end` 按 reason 分类 + dispatch 前真实会话忙检查 + pending 确认失效；先挡住观测到的闭环。建议同一批补"本轮事件 fixture"回放测试。
3. **Phase 2（推荐目标，B）**：`awaitingAutoContinue` 子态 + inbox/source 事件协调 + 同轮识别 + watchdog + 看板徽标 + `queued` 归属修正。实现后重跑本轮场景回放，验证"不再多开一轮、round 不误记"。
4. **Phase 3（长期，C）**：立项 DSH 宿主统一会话调度/租约，把 auto-continue、goal、schedule、session-auto-resume 全部纳入；同时可推 auto-continue 提供"排程即公布 + 可取消"的协调信号。

---

## 6. 需要你拍板的问题

1. **语义归属（最关键）**：意外停止后（error / max-tokens / 无可见输出）由谁负责继续？
   - 推荐：**auto-continue 负责异常续跑；commander 只负责正常收尾 + 人明确要求的下一轮**（A/B 的前提）。
   - 备选：commander 全权负责（则需对 commander 派发的工作会话关闭 auto-continue，并补更强的 commander 重试）。
2. **接管规则**：自动继续连续失败 3 次（或 watchdog 判定未接管）后，是"提示人、由人点重派"，还是"commander 自动续派"？推荐**人工接管**，不做自动重派。
3. **改动权限**：是否允许改 DSH 宿主 / 官方插件 / 第三方 auto-continue？只改 commander 仓库就到 B；要闭合 timer 暗窗必须走 C（需对方配合）。是否先做 A 不待 C？
4. **UX 取舍**：是否接受"异常结束不再马上进待验收"，改为显示 **"恢复中 / 自动继续未接管"**，只有成功或明确失败才进 review？`queued` 是否同意收紧为"本轮 dispatch 专属占位"？
5. **来源标记依赖**：auto-continue 的 `usePluginSource=true`（当前默认）才能认出它的消息；若你所用的其它 profile 设了 false，是否接受"退化为任意 inbox 非空即忙"的保守策略？
6. **是否立刻止血**：要不要在实现前先临时关闭对 commander 派发工作会话的 auto-continue，或先只改提示词"异常/空回复不续派"？

---

## 7. 缺口 / 未确认

- **没有受控复现/仿真**：证据是只读的现场事件（本轮 + 3 个其它会话）与代码阅读，不是隔离环境的对照实验；没有跑测试或改代码。
- **没读到 auto-continue 的实时 SSE state**（`/api/auto-continue-bridge` 需鉴权，返回 unauthorized）；配置来自 `cordis.patch.yml` + 源码默认值；其私有 `pendingTimer` 本就没有公开接口。
- **round 2 brief 是否仍在 `agent.inbox.nextTurn`**：由缺少 `user/message`/claim 事件推断；未直接调 API 读 `agent.inbox`（鉴权/只读）。截至 16:47:39 的快照它未被执行。
- **本轮结束后**：按宿主 `agent.ts:405-420` 的行为，`turn/end` 后会继续消费 next-turn 中排队的 round 2 brief，很可能再开一个 turn（这是现场遗留，本轮不能改）。**16:50 已证实发生**（见 §1.1 补记）：turn 4 起于 16:50:49、消费的正是 round 2 brief，但 task 仍显示 review。要避免请在用户侧停会话/取消任务。
- 现场只观测到 `error` 这一类 reason；`max-tokens` / `no-visible-output` / `interrupted` 路径仅来自代码。
- **未测试** 内置 `dsh-session-auto-resume`（重启遗留 turn）与 auto-continue 启动扫描的重叠；未评估 goal/schedule 生产者与 commander 的类似冲突（同一模式）。长期方案需要一并治理。
- 未验证修复后的行为与测试；`docs/architecture/**` 契约尚未更新（按约定应先改契约再改代码，属于后续实现阶段）。

---

## 8. 结论关键词（≤16 字）

| 关键词 | 语气 |
|---|---|
| 双写者无仲裁 | risk |
| 异常结束误判终轮 | warn |
| 自动继续队首抢占 | warn |
| 单一归属+恢复态 | positive |
| 宿主统一租约 | neutral |
