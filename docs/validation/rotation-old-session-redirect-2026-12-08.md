# R6 验证记录：换任后旧会话提问（转投 / 换任提醒）

- 日期：**2026-12-08（Asia/Shanghai）**
- 范围：只改「换任与会话接续」；不改派发判定，不动看板。
- 契约：`docs/architecture/rotation-contract-patch.md` §3.5（v1.4，2026-12-08 补）
- 结论：**行为矩阵 1/2/3 全部通过；单元 10、集成 5、全量 884、隔离 e2e 25/25 全绿。**

---

## 1. 先查清的事实（带文件与行号）

| 问题 | 事实 |
|---|---|
| 换任判定 / 谁写「当前任」 | `config.commander.sessionId` 是唯一真源；`commitRotation()` 原子写 config（新会话 + generation），再把旧 link 标 `retired`：`packages/dsh-commander/src/host/session/binding.ts:351-387`。到点判定在 `src/host/rotation/config.ts`，触发在 `src/host/rotation/service.ts:349-487`（`turn/end` + 投递前兜底 + 手动）。 |
| 旧会话 `commander_*` 为什么失效 | 工具注册一次、按会话放行：`when: commanderOnly` 比较 agent 的 sessionId 与 `config.commander.sessionId`，退役旧会话不相等 → 工具不可见：`src/host/tools/index.ts:1700-1705`、`:1733`。不是权限白名单/agent 安装问题。 |
| 是否有「新一任会话」引用 | 有：`config.commander.sessionId` + `config.commander.rotation.generation` + `generationStartedAt`；标题 `第 N 任 · YYYY-MM-DD` 由 `src/host/rotation/title.ts` 生成。 |
| 如何判断新会话是否已有对话 | 读新会话事件，只认 `type='user/message'` 且 `source.kind='user'` 且有非空文本；交接简报 `source.kind='commander-handoff'` 不算开场。见 `redirect.ts` 的 `hasUserConversation()`。 |
| 现有消息投递通道 | `deliverer.deliverUserMessage(text, requestId)` → `sessionController.prompt({ mode:'queue' })`：`src/host/session/deliver.ts:183-214`。R6 复用这条通道，不新造链路。 |
| 换任后旧会话是否还能触发轮换检查 | 不能；`rotation.attach()` 只处理 `session.id === config.commander.sessionId` 的 `turn/end`（`service.ts:432-446`），R6 不改这一点。 |

---

## 2. 实现

新增 `packages/dsh-commander/src/host/rotation/redirect.ts`，在 Host 组合根 `src/host/index.ts:258-278` 注册到 Cordis `agent/pre-step` waterfall。

为什么选 `agent/pre-step`：

- 它在 claimed 消息**写入会话日志、调用模型之前**被 await（`dsh-agent-loop/src/agent.ts` 的 `preStep → dispatch.waterfall('agent/pre-step') → step`）；
- 因此可以在同一个 step 里补一条 context，也可以在返回 decision 前把用户原话投到另一个会话；
- 旧会话的 `commander_*` 工具可用性仍由原 `when` 判定，**本模块不放开工具**。

分流（全部基于已提交的 config，不基于「到点」）：

1. `agent.id` 是 `sessions` 里 `role='commander'` 且 `status='retired'`；
2. 该 link 的 `generation` 小于当前 `config.commander.rotation.generation`；
3. 本 step claimed 的消息里有 `source.kind='user'` 的非空文本。

满足后：

- 新会话**没有**真实用户消息 → `deliverer.deliverUserMessage()` 转投原话；旧会话注入 `commander-rotation-redirect`，模型只回「已转到新会话」。
- 新会话**已有**真实用户消息，或已有排队中（`inbox.nextTurn`）但首条事件尚未落盘的用户输入 → 不转投；旧会话注入 `commander-rotation-notice`。
- 新会话已归档（`workspaceRegistry.archivedSessionIds`）→ 不转投，notice 提醒先恢复/重新绑定。
- 转投失败 → 不写「已开场」内存标记，notice 带失败原因，下次仍可重试。

并发：多个旧会话同时提问时，`serial()` 串行化「检查是否为空 → 转投」，并用进程内 `openingClaim` 缓存已确认的代际；重启后回退为读会话日志。`hasPendingUserInput` 额外检查新会话 `agent.inbox.nextTurn`（只认真实用户 prompt，不认 `nextStep` 里的交接简报），覆盖「用户已在新会话输入、首条事件尚未落盘」的竞态。读事件失败按「无法确认空会话」处理，**宁可不转投**。

---

## 3. 注入的 context 文案（逐字模板）

`buildContextMessage` 统一包 `<system-reminder>`，`source.form='notice'`，折叠摘要见 `summary`。

### 3.1 已转投（`source.kind='commander-rotation-redirect'`）

```text
<system-reminder>
[commander-rotation] 已换任：这条消息已转到新会话
你正在第 {旧任} 任指挥官会话（旧会话，已退役）里提问。这条消息已作为当前会话的开场转投过去：
- 当前会话：第 {新任} 任 · {YYYY-MM-DD HH:mm}（ID：{newSessionId}，标题：{标题}）
请只回复一句：「已转到新会话（第 {新任} 任，ID：{newSessionId}），请在新会话继续。」不要回答用户问题本身，也不要调用 commander_* 工具。
</system-reminder>
```

摘要：`已换任 · 这条消息已转到新会话（第 N 任）`

### 3.2 未转投（`source.kind='commander-rotation-notice'`）

```text
<system-reminder>
[commander-rotation] 已换任：请到新会话继续
你正在第 {旧任} 任指挥官会话（旧会话，已退役）里提问；当前已是第 {新任} 任指挥官会话：
- 当前会话：第 {新任} 任 · {YYYY-MM-DD HH:mm}（ID：{newSessionId}，标题：{标题}）
{当前会话已经有对话，这条消息没有转投。 | 当前会话已被归档，无法接收这条消息。 | 系统尝试把这条消息转投到当前会话，但失败了（原因）。}
{请提醒用户：换任已生效，请打开上面的新会话继续。 | 先在侧栏恢复该会话… | 打开/恢复新会话后重试。}不要在本会话执行任务，也不要调用 commander_* 工具。
</system-reminder>
```

摘要：`已换任 · 请到新会话继续` / `已换任 · 新会话已归档` / `已换任 · 转投失败`

所有时间用 Host 本地时区 `YYYY-MM-DD HH:mm`（`formatLocalDateTime`），与换任标题的本地日期一致；跨午夜时显示的是本地自然日，不做 UTC 换算。

---

## 4. 行为矩阵与验证

| # | 场景 | 实现行为 | 证据 |
|---|---|---|---|
| 1 | 换任前 | 一切照旧；不接管 | e2e「换任前：旧会话正常回复 / 不注入换任 context」；单测「换任前 / 当前会话 / 非 retired / 旧代际不高于当前」 |
| 2 | 换任后 + 旧会话提问 + 新会话**尚无对话** | 原话经现有 prompt 通道转投，成为新会话开场；旧会话保留原话并注入 redirect，模型回一句「已转到新会话」 | e2e 8 条 PASS（旧会话 redirect、含新会话 ID/任次、原话保留、新会话收到开场、两边都有回复）；单测 1；集成 1 |
| 3 | 换任后 + 旧会话提问 + 新会话**已有对话** | 不转投；旧会话注入 notice，含新会话 ID/时间/跳转提示；不执行 commander_* | e2e 6 条 PASS（notice、含 ID/时间/跳转、新会话未收到问题、旧会话回复的是换任提醒）；单测 2；集成 2 |
| 4a | 换任恰好发生在用户输入过程中 | 只有 config 提交后、且旧 link 已 retired 的消息才接管；未提交前的消息仍由旧会话正常回答（矩阵 1）。`turn/end` 之后下一次提问按 2/3 分流 | 单测矩阵 1 组；e2e 换任前/后两段连续验证 |
| 4b | 新会话被归档 | 不转投；notice 提醒恢复/重新绑定 | 单测 4；集成 3 |
| 4c | 多个旧会话同时提问 | 串行判定；只有第一条成为新会话开场，其余得到 notice | 单测 6 |
| 4d | 跨午夜/时区 | 当前任时间与标题都用 Host 本地时间；换任到点仍用既有本地 00:00 判定，R6 未改 | 单测时间正则；e2e 实机输出 `2026-12-08 22:00` 与本机 `date` 一致 |
| 4e | 用户已在新会话输入、但首条用户事件尚未落盘 | 检查新会话 `agent.inbox.nextTurn`；有排队用户输入即不转投，旧会话得到 notice | 单测「排队中的用户输入」；集成「nextTurn 输入」 |

补充边界：新会话事件读不到 → 不转投（单测 10）；转投抛错 → notice + 下次可重试（单测 5）；只有交接简报（`commander-handoff`）不算已有对话（单测 3）。

---

## 5. 验证命令与结果

工作目录：`/Users/lzx/Documents/GitHub/dsh-commander`

```bash
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build
node packages/dsh-commander/tests/e2e/r6-e2e.mjs
```

结果：

- `typecheck`：Host + Client 全绿。
- 全量 `test`：**884/884 pass**（含新增 `tests/unit/rotation-redirect.test.ts` 10 条、`tests/integration/rotation-redirect.test.ts` 5 条）。
- `build`：Host/Client/window 产物生成成功。
- `r6-e2e.mjs`：**25/25 PASS**，隔离 profile（`DSH_HOME=tests/artifacts/r6/e2e/probe-root/home`），stub 模型不联网，不碰 live。

e2e 操作步骤（脚本已固化为 `tests/e2e/r6-e2e.mjs`）：

1. `dsh --profile r6e2e --from-default-profile web --dump-default-config`，`dsh plugin --profile r6e2e add file:packages/dsh-commander`；
2. 用 `--patch` 加载 `tests/e2e/probes/r6-e2e-probe.mjs`（直接向任意会话 prompt + 读原始事件 + `probe-stub` 模型）；
3. `PUT /commander/config` 设 stub 模型 + 开换任；`POST /commander/binding {mode:'new',cwd}` 绑定第 1 任；
4. 换任前 `POST /r6/prompt` 向第 1 任提问，断言正常回复、无接管 context；
5. `POST /commander/rotation {force:true}` 得到第 2 任；`POST /r6/prompt` 向旧任提问 → 断言新会话收到开场、旧会话 `commander-rotation-redirect`；
6. 再向旧任提问 → 断言新会话不再收到该问题、旧会话 `commander-rotation-notice`。

证据文件（脚本生成，不手改）：`tests/artifacts/r6/e2e/{summary.json,commands.log,rotation.json,state-after-rotation.json,scenario2-old-events.json,scenario2-new-events.json,scenario3-old-events.json,scenario3-new-events.json}`。

---

## 6. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/rotation/redirect.ts` | 新增接管器（判定、转投、context 文案、串行/缓存、归档/失败兜底） |
| `packages/dsh-commander/src/host/index.ts` | 组合根注册 `agent/pre-step`；复用 `deliverer`/`readSessionEvents`/`readSessionTitles`/`archivedSessionIds` |
| `packages/dsh-commander/tests/unit/rotation-redirect.test.ts` | 新增 10 条单测 |
| `packages/dsh-commander/tests/integration/rotation-redirect.test.ts` | 新增 5 条 Host 装配测试 |
| `packages/dsh-commander/tests/e2e/r6-e2e.mjs` | 新增隔离 e2e（25 checks） |
| `packages/dsh-commander/tests/e2e/probes/r6-e2e-probe.mjs` | 新增 e2e 探针（任意会话 prompt/原始事件/stub 模型） |
| `docs/architecture/rotation-contract-patch.md` | v1.4：§0 表第 11 行、§3.5、U4、实现落点 |
| `docs/architecture/implementation-plan.md` | §5.6 增加 R6 一行（指向 §3.5） |
| `docs/validation/rotation-old-session-redirect-2026-12-08.md` | 本文件 |

未改：派发判定、确认卡、看板、工具 `when`、schema/表、DSH 事件类型、依赖。

---

## 7. 已知限制

1. **旧会话的回复由模型生成**：context 明确要求「只回一句已转到新会话 / 只提醒换任」，但最终措辞受模型影响；若模型不遵循，用户仍能看到旧会话里的 context 卡摘要（`source.form='notice'`）。e2e 用 stub 验证了「旧会话确有 assistant 回复 + context 存在」，未验证真实模型的指令遵循率。
2. **`openingClaim` 是进程内状态**：重启后会重新读事件 + `inbox.nextTurn` 判断；如果在新会话首条用户消息落盘前 Host 崩溃并重启，极端情况下同一旧问题可能被再次转投。正常投递（prompt accepted）后用户消息会随首轮 step 落盘。
3. **归档判定依赖 `workspaceRegistry.archivedSessionIds`**：服务缺失时按未归档处理，最终由投递失败兜底。
4. **只处理文本**：纯图片/附件消息不接管（`userInputs` 要求非空文本）；这类消息仍在旧会话按原逻辑处理。
5. 旧会话的 `commander_*` 工具**仍然不可用**（设计如此）；R6 只负责把对话导回当前任。
