# 任务卡「智能体」浮窗子 agent 全部「状态未知」根因与修复

- 日期：2027-01-01（Asia/Shanghai）
- 任务：`task_mybr2b69dc439b` 第 1 轮
- 被查任务：`task_mybq1dg77078a9`「调研DSH的时间感知与time context注入设计及其他harness对比」
  （主会话 `session-674335f6-b3b1-4961-a61d-cb18b277fb4a`，第 1 轮结束后）
- 用户原话：「任务板对于子agent的状态为什么是有未知的状态，是不是bug？」
- 修复版本：**v0.5.61**

## 1. 结论先行

**是 dsh-commander 的状态归类 bug，不是 DSH 平台数据缺口。**

- 截图里的 6 个成员（claude-time / aider-time / codex-time / cline-time / gemini-time / openhands-time）
  是 `subagent` 工具派生的 **continuable subagent**，`kind:'child'`、`mode:'continuable'`；
  根 `agentTeam.tasks = []`（根会话未开 Agent Team）→ teammate=false、kicker「主会话」，
  「无任务板任务 + 委托说明」是**正确预期**，这部分不是 bug。
- 「状态未知」的代码来源：Host `workingOf` 只把 `agents.get(id)?.status === 'running'` 判为 `working:true`；
  当 `agents.get(id)` 返回 `undefined` 时**漏掉 `working` 字段** → Client `agentToneOf()` 得到 `unknown` → 文案「状态未知」。
- 但 DSH 的 live Agent 注册表**只含存活 Agent**（`AgentRegistry.get` 文档：「undefined when no live agent has that id」）；
  子 agent 回合结算后由 `watchLocalSettlement` → `finishDisposal` → `handle.dispose()` 移出注册表。
  DSH 官方 `list_agents` 对同一事实使用 `agents.get(id)?.status === 'running' ? 'running' : 'inactive'`，
  并写明 `inactive` = 「no turn is executing; it does not indicate task completion, success, or failure」。
  因此 **get 不到 = 当前没有执行中的回合 = 空闲**，不是未知。
- 截图时点核对：6 个子 agent 的第 1 轮都在 23:51:19 前 `completed`；根会话 23:57:52 turn/end；
  任务 23:57:52 进 review；截图文件 mtime 23:59:15。**当时 6 个都不在执行中 → 正确显示应为「6 空闲」**。
  平台自己在 23:51:05 的 `list_agents` 也已输出 5 个 `[inactive]` + codex-time `[running]`
  （codex-time 于 23:51:19 结束）。
- 「状态未知」以后只保留给：**没有 `agents` 服务（旧宿主）、`agents.get` 读取抛错、返回状态值非法**；
  `agents.get` 返回空（未加载/已释放）→ `working:false` → 「空闲」。
  diagnostic 行（目录不可读/不支持）不判工作态。

## 2. 现场只读核对（证据）

数据只读自 `~/.dsh` 的会话日志 / 投影缓存 / commander sqlite 副本与已安装 DSH 0.3.0-rc.5 解包源码；
没有向 Research 会话或任务发送任何指令、没有改它、没有重派。核对期间（00:06）用户对 Research 会话
发起了第 2 轮新消息（turn 2，seq 1065 起），本报告只采用**第 1 轮 / 截图时点**的证据；第 2 轮使子会话
timing 继续变化，不属于本报告时点。稳定证据见 `evidence/research-session-evidence.json`。

### 2.1 这 6 个成员是什么

根会话 `subagentCatalog`（seq 351-359，version 3）记了 6 条 `subagent/catalog`：

| 展示名 | child session id | mode | 委托 label |
|---|---|---|---|
| claude-time | `ce2f2b60-6f39-4ce4-8f94-6383bdcf41f8` | continuable | 核实 Claude Code 时间感知 |
| aider-time | `03c2100b-78b2-46fe-9bdd-28e0d0e2ce18` | continuable | 核实 Aider 时间感知 |
| codex-time | `762b033f-79be-4fe4-8c51-28b836e1dc82` | continuable | 核实 Codex CLI 时间感知 |
| cline-time | `f3c0856c-45fe-4f45-80f2-d47a1a088257` | continuable | 核实 Cline 时间感知 |
| gemini-time | `8c43671a-8dcc-47d1-bbf5-fd6d91944dd0` | continuable | 核实 Gemini CLI 时间感知 |
| openhands-time | `0fa38162-1db6-4094-b4af-397065aa6974` | continuable | 核实 OpenHands 时间感知 |

根 `agentTeam` 投影：`{ id: 'session-674335…', tasks: [], nextTaskNumber: 1 }`（没有 `enabled:true`）。
→ teammate=0、无任务板任务，正确。6 个都是 Agent Teams 之外的普通子 agent。

### 2.2 这 6 个在第 1 轮都真的结束了

从 6 个子会话日志（`~/.dsh/sessions/--Users-lzx-Documents-research--/<childId>/session.v4.jsonl.zstd`）
读 turn 1：`turn/start` 存在、`turn/end.data.reason.kind === 'completed'`。
(同一时点从投影缓存读到的 `subagentTiming.lastTurnCompleted=true`、`turnBoundary.openTurnStartSeq=null`，
与日志一致。)

| 成员 | 第 1 轮 turn/end 时间 |
|---|---|
| claude-time | 2026-12-31 23:45:16.561 |
| aider-time | 2026-12-31 23:50:54.335 |
| codex-time | 2026-12-31 23:51:19.366 |
| cline-time | 2026-12-31 23:51:00.847 |
| gemini-time | 2026-12-31 23:47:47.958 |
| openhands-time | 2026-12-31 23:51:02.718 |

根会话第 1 轮 `turn/end`：2026-12-31 23:57:52.188；commander `tasks.status_entered_at` 同一毫秒
（进 review）；`updated_at` 23:58:36.747；用户截图文件 mtime **23:59:15.615**。
→ 截图时 6 个子 agent 的 turn 都已结束，且都已完成结算。

### 2.3 平台自己的 `list_agents` 当时怎么说

Research 主会话第 1 轮有 4 次 `list_agents` 调用（`tool/call` → `tool/result`）；
最后一条在 seq 853（23:51:05.818）：

```text
Subagent capacity: running=1, limit=64
lead [running] — root agent
claude-time [inactive] — 核实 Claude Code 时间感知
aider-time [inactive] — 核实 Aider 时间感知
codex-time [running] — 核实 Codex CLI 时间感知
cline-time [inactive] — 核实 Cline 时间感知
gemini-time [inactive] — 核实 Gemini CLI 时间感知
openhands-time [inactive] — 核实 OpenHands 时间感知
```

前 3 次（23:38:25 / 23:39:42 / 23:44:45）是 `running=6`、6 个全 `[running]`。
即：同一个平台工具对**同样这 6 个成员**，在运行时报 `running`，结束后报 `inactive`，从不报 unknown。

### 2.4 DSH 0.3.0-rc.5 源码（已安装 app.asar 解包只读）

| 位置 | 事实 |
|---|---|
| `dsh-agent/src/index.ts:644-650` | `get(id: SessionId): Agent \| undefined`：「Look up a live agent... undefined when no live agent has that id」；`get` 仅从 `this.store`（live registry）取。 |
| `dsh-agent/src/index.ts:585-605` | `enter` → `detach` 路径删除 registry 条目（`this.store.delete(entry.id)`）并发 `agent/disposed`。 |
| `dsh-subagent/src/manager.ts:1172,1199,1241,1304` | `watchLocalSettlement`：子 agent idle、inbox 无待处理输入 → `close(activation, () => finishDisposal(activation,false))` → `handle.dispose()`，`resident.delete(childId)`。**结算后立刻释放**。 |
| `dsh-tool-subagent-control/src/list-agents.ts:21-23` | 官方 `list_agents` 的状态函数：`agents.get(id)?.status === 'running' ? 'running' : 'inactive'`；注释「Report turn activity without exposing whether the child is loaded」。 |
| `dsh-tool-subagent-control/src/list-agents.ts:53` | 给模型的文案：「running means it is working; inactive means no turn is executing; it does not indicate task completion, success, or failure」。 |
| `dsh-subagent/src/list-children.ts:138` | `activity: sessions.get(entry.id) === undefined ? 'inactive' : 'running'` 只表示「listing 是否观察到常驻 Session」（`control-types.ts:32-35` 明确「does not encode a durable outcome」）；**不是**工作态，设计未采用它。 |

### 2.5 dsh-commander 中「状态未知」的产生链

| 位置（v0.5.60，修复前） | 事实 |
|---|---|
| `packages/dsh-commander/src/host/query/session-members.ts:428-440`（安装版 `lib/host/query/session-members.js:328-342`） | `workingOf`：`agent = get.call(agentsService, sessionId)`；`agent === undefined \|\| null \|\| typeof !== 'object'` → `return undefined`；否则 `return agent.status === 'running'`。 |
| `session-members.ts:269` | `workingOf` 返回 `undefined` 时构造的 view **不带 `working` 字段**。 |
| `packages/dsh-commander/src/client/metric-tooltip.ts:390-395` | `agentToneOf`：`working === true → 'working'`，`=== false → 'idle'`，否则 `'unknown'`。 |
| `metric-tooltip.ts:434-453` | 按 tone 汇总：`unknown > 0` 显示 `0 工作中 · 0 空闲 · 6 状态未知`。 |
| `src/client/locales.ts:1332,1337` | `statusLineUnknown` / `unknown` 文案「状态未知」。 |

所以截图 `0 工作中 · 0 空闲 · 6 状态未知` 的唯一原因是：6 个都已结算 → `agents.get` 返回 `undefined`
→ Host 不发 `working` → Client 当 `unknown`。**没有别的失败点**（目录、名字、label、mode 都读到了）。

## 3. 修复

只改 Host 的归类语义（`src/host/query/session-members.ts`）：

- `workingOf`（修复后 L443-455）：
  - `agents.get` 返回 `undefined` / `null` → **`false`**（当前无执行回合：未加载/已释放；与 DSH `list_agents` 的 `inactive` 同口径）；
  - 返回对象：`status === 'running'` → `true`；`status === 'idle'` → `false`；其它/缺失 → `undefined`；
  - 没有 `agents` 服务、`get` 不是函数、调用抛错 → `undefined`（未知不伪装）。
- `agentsFromDescendantRows`（L265）：**diagnostic 行不调用 `workingOf`** —— 目录不可读的行没有可信工作态，不因 `get` 返回空而误标「空闲」。
- 类型注释/口径同步更新（`TaskSessionAgentView.working` 的注释、模块头注释、注释与 DSH 依据）。
- 设计文档 `docs/design/task-card-metric-tooltips-2026-12-30.md` §3.5 追加 2027-01-01 口径修正。

Client 不需要改：`working:false` 的 tone / 文案 / 排序已有实现和测试（「空闲」）。

### 3.1 新增/调整的测试

- `tests/unit/session-members.test.ts:274`（调整原用例）：`agents.get` 返回 `undefined`（s-dup2）→ 期望 `working:false`（原来是 undefined）。
- `tests/unit/session-members.test.ts:344`（新增）：只有无 agents 服务 / 读取抛错 / `status` 非法才是未知；
  `agents.get` 返回 `undefined` 或 `null` → false。
- `tests/integration/session-members-host.test.ts:139`（新增）：走真实 `apply(ctx)` → `GET /commander/state` 快照，
  断言 running 子 agent → `working:true`、已释放子 agent → `working:false`、读取抛错 → 缺省。

## 4. 门禁与验证

| 门禁 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | 终端输出；见 `evidence/` 下 test/build 日志 |
| 全量单测 / 集成 / client | **1541 / 1541 PASS**（原 1539 + 2） | `evidence/test.log` |
| build（host / client / window） | PASS | `evidence/build.log` |
| verify-bundle（client.js） | `ok: true` | `evidence/verify-bundle.json` |
| `board-metric-tooltip.mjs` harness（真实 client.js + jsdom + Chrome） | **109/109 PASS**（23 张截图） | `evidence/harness-board-metric-tooltip.log` |
| 全量 client harness | PASS，exit 0 | `evidence/harness-full.log` |

`lib/client.js`、`lib/window.js`、`lib/host/index.js`、native shell 的 SHA 与 v0.5.60 相同；
变更在 `lib/host/query/session-members.js`（v0.5.60 → v0.5.61）：

```
session-members.js  修复后 d5d0702f55496572cfc188a51272c4d9d5bb3f050ec35ea4101da6e4505bc7e3
```

### 4.1 备注

- 首次在 00:09（Asia/Shanghai）用默认时区跑 `board-metric-tooltip.mjs` 得 108/109：
  唯一失败是「duration 行…今日 HH:mm」，因为 harness 的 `NOW = Date.now()` 夹具跨了零点
  （`startedAt = NOW - 2015000` 落到前一天），是既有的日期边界夹具问题，与本改动无关。
  用 `TZ=UTC`（同一时刻仍为 12-31）重跑即 **109/109 PASS**；全量 harness 同样在 `TZ=UTC` 下跑。
- 本轮没有直接调用 live Host 的 `agents.get`（没有在运行中的 DSH 进程里执行代码），
  证据链为：平台自己的 `list_agents` 输出 + 子会话日志 turn 1 `completed` + DSH 0.3.0-rc.5 源码
  + dsh-commander 代码路径。任何一条链都指向同一结论：已结算子 agent 不应为「状态未知」。

## 5. 发版与 desktop 安装

已发布 **v0.5.61**：实现提交 `8608923…`、annotated tag `v0.5.61`、GitHub Release
<https://github.com/xx529/dsh-commander/releases/tag/v0.5.61>（tgz sha256 `f55020ae…e2ce`）；
并已安装到 desktop profile（`dsh-commander@0.5.61`、bundleListed=true、安装文件 SHA 与仓库构建一致）。
`plugin_manager set_bundle` 返回 **`restart-required`**；**未自动重启 DSH**，需用户手动完全退出并重开。
完整资产/安装/网络绕行记录见 `docs/validation/release-v0.5.61-2027-01-01/REPORT.md`。

## 6. 未覆盖 / 建议

- 未在用户手动重启后的 live 桌面逐卡悬停复验；live 进程仍是 v0.5.60 的旧归类，
  需重装 + 手动重启后才生效（本轮已安装到 desktop profile）。
- 本轮没有测「无 agents 服务」以外的旧 DSH 行为；Host 对旧宿主仍保持 `undefined`/未知降级。
- 建议（未做，避免扩大改动）：在「智能体」浮窗悬停说明里补一句「空闲 = 当前无执行中回合（不代表完成/失败）」，
  用户就不用把「空闲」误解为「已完成」；当前已有设计说明「已完成只用于任务状态」。
- 同类的 `activity` 字段（list-children.ts:138）只是「目录遍历是否观察到常驻 Session」，**不要**拿来做工作中判断。
- 未改 DSH 核心、未改 Research 任务/会话、未重派、未重启 DSH。

## 7. 3–5 关键词

`状态未知` · `agents.get` · `inactive` · `子 agent 结算释放` · `dsh-commander 归类 bug`
