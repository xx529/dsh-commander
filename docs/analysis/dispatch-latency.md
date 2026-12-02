# commander_task_dispatch 全链路耗时诊断

> 任务：`task_mx5swq57d52753` · 代码基线：`98e2a0c`（`dsh-commander` v0.2.12）· 诊断日期：2026-12-02
> 范围：只读诊断。未改源码、未发布、未重启；临时解析脚本只落在 `/tmp`，不入库。
> 结论口径：**F = 实测事实**，**I = 由实测推导**，**A = 假设/待验证**。关键判断用 F/I/A 标注；表格中的每个数字都给了来源，或明确标注为“推导/目标值”。

---

## 0. 先回答三个问题

### 0.1 到底哪儿慢？

**不是 Jev，也不是能力面板，主因是“每次调用都重新构建全量派发上下文”。**

| 路径 | 实测工具调用耗时（wall time） | 主要耗时节点 |
|---|---:|---|
| 首次调用 · 显式 `new`（出卡或自动派发） | p50 **7.43 s**，范围 1.74–20.62 s（n=13） | 能力判定 0.4–12.4 s、prompt/agent 启动 2.5–7.1 s、Jev 0.9–2.3 s |
| 首次调用 · 显式 `attach`（出卡或自动派发） | p50 **34.96 s**，范围 27.57–70.22 s（n=15） | **全量上下文 20–40 s + attach 提问提取 20–30 s** |
| 首次调用 · 未给 candidate（模型没锁定目标） | 41.28 s（n=1） | 同上，且跑两段 Jev |
| 确认调用（带 `decisionId`，真正 spawn） | p50 **29.29 s**，范围 20.68–71.73 s（n=8） | **再次全量上下文 17.5–66.4 s**、能力 0.4–7.5 s、prompt 3.4–9.6 s |
| 出卡 + 确认成对（同一任务） | 中位数 **58.03 s**，范围 33.93–100.10 s（n=8 对） | 首次出卡本身只要 1.7–5.2 s，其余几乎全是确认时重读上下文 |

一句话：**“出卡”不慢，慢的是 attach 首调，以及确认后把 286 个会话的标题/日志重新解一遍。** 10.2 s / 12.4 s 的能力判定是“最慢的 new 派发”的主因，但不是全局中位数的主因。

### 0.2 是不是设计问题？

**是，主要是编排/IO 设计问题，不是模型或 Jev 本身慢。**

- 一次 attach 首调约 35 s，其中 Jev 只占 1.6–5.0 s；剩下 25–60 s 是读全量会话标题 + 读 60 个会话的事件日志（F/I）。
- 一次确认 new 调用约 29 s，其中到 capability 开始前就花了 17.5–66.4 s；同一任务首次出卡只用了 1.74 s（F）。**确认路径没有复用首次调用的上下文**，只复用了 `prompt`/`capabilityNeeds`。
- 工具执行是全同步的：`execute` 一路 `await` 到 spawn 完成才返回，模型和用户只能等（F，`tools/index.ts:957`）。
- 会话数 286、工作区 11；全量标题快照受控实测 23.3–36.2 s，header-only 只用 0.323–0.488 s（F，`docs/validation/dispatch-fast-path.md`）。这说明“全量读”不是必要成本，是旧路径。

### 0.3 先改什么最划算？

按“收益/成本/风险”排序：

1. **确认路径复用首次调用的上下文，至少让 `new` 确认走 header-only**（P0，收益最大：确认 p50 29.3 s → 3–6 s，约 -80%～-90%；成本 M）。
2. **给派发上下文加“按 registry rev 失效”的短 TTL 缓存，或把轻量 context snapshot 存进 decision**（P1，attach 首调 35 s → 5–8 s；会话列表 2 s → ms；成本 M）。
3. **给 capability rank/apply 加 3–5 s 外层硬超时，失败快速降级，不要 3 次都等面板超时**（P1，tail 10–12 s → 3–5 s；p50 不变；成本 S）。
4. **限制 attach 提问提取的会话数/总时长**（P1，attach 再省 20–30 s；成本 M，需评测准确率）。
5. **幂等缓存加 in-flight 去重，key 改成 `taskId:requestId`**（P2，防止 20–70 s 长调用被重试后重复建会话；成本 S）。
6. **先补节点级耗时观测**（P2，否则无法验收以上改动；成本 S）。

“结构性但先不做”的方案：把派发改成 job（立即返回 `queued` + jobId，后台执行、SSE 推进度）。这能把用户感知从 30–70 s 降到 1–2 s，但要改工具契约/客户端/状态机，成本 L。

---

## 1. 现状流程摘要（actors / handoffs）

### 1.1 角色与交接

| 角色/组件 | 职责 | 交接给谁 | 交接方式 |
|---|---|---|---|
| 用户 | 下指令、看确认卡、点确认 | 指挥官模型 | Web/原生壳对话 |
| 指挥官模型 | 写 `prompt`、调 `commander_task_dispatch`、把候选/卡给用户 | Host 工具层 | 工具调用（同步等待） |
| `commander_task_dispatch`（Host） | 校验、构建上下文、Jev、建卡/确认、spawn | Store / Jev / sessionController / capability panel | 进程内调用 + HTTP |
| Jev（typesafe） | 工作区选择 + 会话选择（两段） | Host | HTTPS，`AbortSignal.timeout` |
| sessionController / Agent | 创建/恢复会话、接收 prompt、启动首轮 | 工作会话 | 进程内 API + prompt queue |
| capability panel | 对新会话 rank/apply 能力 | Host | 进程内软依赖 |
| Store（`commander` 域） | tasks / dispatches / sessions / config | Host | per-record JSON 写 |
| Client（SSE + 卡片） | 展示 pending 卡、看板状态 | 用户 | SSE `dispatch.updated` / 3 s 轮询降级 |

### 1.2 官方流程 vs 实际流程（重要）

| 项 | 文档/默认口径 | live 实际（只读核对） |
|---|---|---|
| 首次调用 | 工具描述与 `AGENTS.md` 写“首次恒返回 `needs_confirmation`” | live `config.jev.autoDispatch = true`；门控通过时首次调用直接 spawn，返回 `dispatched`（F，`~/.dsh/storages/commander/config/singleton.json`；`service.ts:744-803`） |
| 阈值 | 默认 `workspaceThreshold=0.8`、`sessionThreshold=0.8` | live `0.85 / 0.93`（F）；attach 的 `pSession ≥ 0.93` 更难达到，更容易出卡 |
| Jev 超时 | 默认 `timeoutMs=1500` | live `30000`（F）；单次卡住可加 30 s |
| 确认 TTL | 默认 30 min；live 配置 5 min | `expiresAt` 只用于提醒，不硬失效；过期后仍可确认（F，`decisions.ts:72-76,94-98`） |
| 能力重试 | 3 次（含首次），退避 500/1500 ms | 与代码一致（F，`config.ts:176-177`） |
| 上下文规模 | — | 286 个会话、11 个 allowed 工作区（F，`dec_45713154944c282b80871422.json` 的 `prefilter`） |

> 这张表解释了一个常见误判：**用户看到的“一次派发”在 live 往往是一次 30–70 s 的工具调用，而不是“出卡 2 s + 点确认 2 s”。** 因为 autoDispatch 开着，高置信路径被合并成一次同步 spawn；低置信路径才拆成“出卡 + 确认”，而确认又重读一遍上下文。

---

## 2. 流程架构图

> 图按两条路径拆成 4 张，避免单图过密；节点编号与 §2.5 的语义表、§3 的耗时表一一对应。
> 图中时间是本报告实测/推导的范围，不是承诺值。

### 2.1 图 1：首次调用（入口 → 上下文构建）

```mermaid
flowchart TD
  A["① 工具入口<br/>commander_task_dispatch"] --> B["② 幂等缓存<br/>cache.get(requestId)"]
  B -- 命中 --> Z["返回缓存结果<br/>0 ms（最长 5 min 陈旧）"]
  B -- 未命中 --> C["③ 参数 / 任务 / 状态 / 依赖"]
  C -- 失败 --> R["rejected<br/>unknown_task / task_state / dependency_unmet"]
  C --> D{"④ 已有他人 pending？"}
  D -- 是 --> R2["rejected<br/>pending_dispatch_exists"]
  D -- 否 --> E["⑤ 解析 prompt / capabilityNeeds<br/>hasPriorRound / targetRound"]
  E --> F["⑥ collectDispatchContext"]
  F --> G{"显式 candidate.mode = new？"}
  G -- 是 --> H["headersOnly<br/>listSessions header<br/>0.2–2.3 s"]
  G -- 否 --> I["全量标题快照<br/>≤800 会话，冷日志解码<br/>20–40 s"]
  H --> J["⑦ 会话上下文<br/>286 会话 / 11 工作区"]
  I --> K{"attach 或未定目标？"}
  K -- 是 --> L["⑧ attachSessionQuestions<br/>≤60 会话全量事件日志<br/>20–30 s"]
  K -- 否 --> J
  L --> J
  J --> M["进入图 2：Jev 判定"]
```

**关键判断**
- 代码里幂等缓存在 task 校验**之前**（`service.ts:892`）：命中会直接返回旧结果，跳过状态/依赖检查；这是 P2-1 的一部分，也是“取消后仍返回 dispatched”的风险来源。
- `headersOnly` 只在“调用方显式传 `candidate.mode=new`”时为真（`service.ts:615-617`）；attach、未传 candidate、以及**所有确认调用**都不走快速路径。
- 全量路径一次性读所有 allowed 工作区的会话标题快照，最多 800 个 id（`candidates.ts:155`；`session-records.ts:146-171`）。这不是“只读目标工作区”，而是“为 Jev 工作区段准备全量证据”。
- attach 额外读最多 60 个会话的完整事件日志来提取用户提问（`session-questions.ts:78-115`）。

### 2.2 图 2：首次调用（Jev → 出卡 / 自动派发）

```mermaid
flowchart TD
  A["⑨ Jev workspace 段<br/>1–5 s"] --> B{"ok？"}
  B -- 否 --> C["jev_unavailable<br/>不阻断，继续出卡"]
  B -- 是 --> D{"显式 new？"}
  D -- 是 --> E["跳过 session 段<br/>pSession 合成 1"]
  D -- 否 --> F["⑩ Jev session 段<br/>1–5 s"]
  F --> G{"ok？"}
  G -- 否 --> C
  G -- 是 --> H["⑪ 候选 / pMax / 阈值<br/>live 0.85 / 0.93"]
  E --> H
  C --> H
  H --> I{"autoDispatch = true<br/>且 gate.pass？"}
  I -- 否 --> J["⑫ 建 PendingDecision<br/>task → proposed<br/>SSE dispatch.updated"]
  J --> K["返回 needs_confirmation<br/>（确认卡路径）"]
  I -- 是 --> L["进入图 3/4：spawn<br/>（当前 live 多数走这条）"]
  L --> M["返回 dispatched"]
```

**关键判断**
- `jev.ok=false`（无 key / timeout / network）**不是硬失败**：仍然用 fallback 目标建卡，`reason=jev_unavailable`（`service.ts:717-742`）。
- Jev 是两段串行：workspace 段必须先返回，才能确定 session 段候选（`service.ts:498-578`）。工作区段失败时，会话段不会执行。
- `autoDispatch=true` 且门控通过时，`finishDispatch` 在同一个工具调用里执行（`service.ts:744-803`），所以“首次调用”直接变成“spawn”，没有卡。

### 2.3 图 3：确认调用（校验 → 目标 → 上下文）

```mermaid
flowchart TD
  A["确认调用<br/>decisionId + confirmTarget"] --> B{"requestId 缓存命中？"}
  B -- 是 --> Z["返回缓存结果"]
  B -- 否 --> C["decision.getUsable<br/>unknown / task 不匹配"]
  C -- 失败 --> R["rejected decision_expired"]
  C --> D{"decision.used？"}
  D -- 是 --> Y["replayDispatch<br/>读 dispatches"]
  Y --> Z2["返回 dispatched（回放）"]
  D -- 否 --> E["⑬ 确认校验<br/>task / 状态 / 依赖 / round"]
  E -- 失败 --> R
  E --> F["⑭ 解析 target（不读上下文）"]
  F --> G["⑮ collectDispatchContext（全量，再次）<br/>17–66 s"]
  G --> H{"target.workspaceId 在白名单？"}
  H -- 否 --> R3["rejected invalid_target"]
  H -- 是 --> I{"target.mode = attach？"}
  I -- 是 --> J["collectWorkspaceSessions<br/>2–6 s + 会话存在/归档/冲突"]
  I -- 否 --> K["⑯ capabilityNeeds 归一"]
  J --> K
  K --> L["进入图 4：spawn"]
```

**关键判断**
- 确认路径**没有** `headersOnly`：`service.ts:947` 的 `collectDispatchContext` 不带该选项。这是确认调用 20–70 s 的核心原因。
- attach 确认在上下文之后**又**调 `collectWorkspaceSessions`（`service.ts:953`），等于把目标工作区的会话元数据再读一遍。
- `decision.used=true` 时走 `replayDispatch`，只读 dispatch 记录，很快；但只有“同一 decision 已成功提交过”才会命中。
- TTL 过期不会在这里被拒绝：`getUsable` 只检查 decision 是否存在、taskId 是否匹配（`decisions.ts:94-98`）。

### 2.4 图 4：确认调用（spawn → 返回）

```mermaid
flowchart TD
  A["spawnDispatch"] --> B{"mode = new？"}
  B -- 是 --> C["⑰ controller.create<br/>0.2–1 s"]
  C --> D["⑱ runAutoCapability<br/>rank + apply<br/>p50 0.56 s / p95 10.2 s"]
  B -- 否 --> E["复用已有 sessionId"]
  D --> F["⑲ controller.prompt(queue)<br/>new 2.5–7.5 s / attach 0.1 s"]
  E --> F
  F -- accepted=false / throw --> G["task → blocked<br/>rejected delivery_failed"]
  F -- accepted --> H["⑳ dispatches.put<br/>task → queued<br/>sessions.upsert<br/>markUsed + SSE"]
  H --> I["reconcileSessionStatus<br/>turn/start 补偿"]
  I --> J["返回 dispatched"]
```

**关键判断**
- 能力判定只在 `mode=new` 时执行；attach 复用已有会话，不改能力（`spawn.ts:65-92`）。
- `controller.prompt` 是 spawn 里最“不可压缩”的一段：new 会话要等 agent 建立/首轮排队，实测 2.5–7.5 s；attach 只要 0.1 s。
- prompt 成功后才写 `task queued` / dispatch / session link（`service.ts:400-439`），所以任务状态更新在用户感知上晚于“消息已发出”。

### 2.5 节点语义表（输入 / 输出 / 失败分支 / 是否同步阻塞）

| ID | 节点 | 输入 | 输出 | 失败分支 | 同步阻塞？ |
|---|---|---|---|---|---|
| ① | 工具入口 / scope | 工具 args、调用会话 | 进入 service | scope 不符 → 拒绝 | 是 |
| ② | 幂等缓存 | `requestId` | 命中则直接返回旧结果 | 无失败；但可能返回陈旧/跨 task 结果 | 是（内存） |
| ③ | 参数 / 任务 / 状态 / 依赖 | taskId、requestId、task record、依赖表 | 可派发的 task | `unknown_task` / `task_state` / `dependency_unmet` | 是 |
| ④ | 待确认卡检查 | 当前 pending decision | 允许继续 | `pending_dispatch_exists` | 是 |
| ⑤ | prompt / needs / round 解析 | args、task、decision | prompt、capabilityNeeds、targetRound | `invalid_prompt` | 是 |
| ⑥ | 上下文构建 | ctx、stores、commanderSessionId、headersOnly | workspaces + sessions + allowed ids | 空工作区 → `no_workspace`；读失败降级 bare session | 是（await） |
| ⑦ | 会话上下文 | registry ids / listSessions | `DispatchContext` | 读标题失败 → title=''，不阻断 | 是 |
| ⑧ | attach 提问提取 | 候选会话（≤60） | `userQuestions` | 读事件失败 → 空数组 | 是（Promise.all 并行） |
| ⑨ | Jev workspace 段 | task + workspaces | workspace 选择 | `no_key` / `timeout` / `network` → `jev.ok=false` | 是（HTTP） |
| ⑩ | Jev session 段 | workspace + 候选会话 + 提问 | session 选择 | 同上；失败 → `jev_unavailable` | 是（HTTP） |
| ⑪ | 候选 / 分数 / 阈值 | answers + context + mapped | candidates、pMax、reason | 无失败（纯函数） | 是（CPU） |
| ⑫ | 决策 / 卡片 | candidates、reason、prompt | `PendingDecision` + task proposed + SSE | task transition 失败 → `invalidateTask` + rejected | 是（store + SSE） |
| ⑬ | 确认校验 | decision（已取）、task | 可派发 task / 失败 | `decision_expired`、`task_state`、`dependency_unmet` | 是（内存 + store） |
| ⑭ | 目标解析 | confirmTarget / candidate | `ConfirmationCandidate` | 无（后续白名单/attach 校验） | 是（CPU） |
| ⑮ | 确认上下文重建 | ctx、stores | 全量 context | 同 ⑥ | 是（await，最大耗时） |
| ⑯ | 能力需求归一 | args / decision / task | `string[]` | 无（非法项丢弃） | 是（CPU） |
| ⑰ | 创建会话 | workspaceId | sessionId | `session_create_failed` | 是（await） |
| ⑱ | 能力 rank/apply | sessionId、draft、cwd、threshold | `CapabilityPlan` | 3 次失败 → degraded；不阻断 spawn | 是（await + 重试） |
| ⑲ | prompt 投递 | requestId、sessionId、prompt | accepted | `delivery_failed` → task blocked | 是（await） |
| ⑳ | 状态落库 / 返回 | spawn 结果、decision | dispatch/task/session 写入 + 结果 | 版本冲突 → `decision_expired` / `task_state` | 是（store 写） |

---

## 3. 节点耗时表

> 说明：`实测` 优先用真实工具调用 wall time、dispatch/task 记录；`推导` 是用相邻时间戳相减；`受控` 是 2026-11-28 隔离基准（真实 `sessionQuery`，Jev/controller fake）。没有单独埋点的节点明确写“未单独埋点”。

### 3.1 首次调用（出卡或自动派发）

| ID | 节点 | 实测/范围 | 数据来源（样本量） | 同步/异步 | 串行/并行 | 可缓存性 |
|---|---|---|---:|---|---|---|
| ① | 工具入口 / scope | < 1 ms（工具查找）；即时失败总耗时 7–14 ms | 3 次即时失败：2 次 `unknown tool`（只覆盖工具查找）+ 1 次 `task_state`（覆盖到状态机） | 同步 | 串行 | 否 |
| ② | 幂等缓存 | < 1 ms 命中 | 同上；命中直接返回 | 同步 | 串行 | 是（5 min LRU，key 仅 requestId） |
| ③ | 参数/任务/状态/依赖 | 1–5 ms（未单独埋点，上界 14 ms） | 由 1 次 `task_state` rejected 总耗时 14 ms 推导 | 同步 | 串行 | task record 可缓存，但必须校验 |
| ④ | pending 检查 | < 1 ms | 内存 decision（`service.ts:595`） | 同步 | 串行 | 否 |
| ⑤ | prompt/needs/round | < 1 ms | 纯解析 | 同步 | 串行 | 否 |
| ⑥a | 上下文 · headersOnly（显式 new） | **0.2–2.3 s**；受控 0.323–0.488 s | 由 8 次 auto-new 的 `pre - jev` 推导；受控 n=3 | 同步 | 串行（Jev 前） | 是（registry rev + 5–30 s TTL） |
| ⑥b | 上下文 · 全量（attach/未定/确认） | **23.3–36.2 s** 受控；live 推导 25–62 s | 受控 n=5（2 改前 + 3 改后），252 会话；live 15 次 attach 的 `pre - jev` | 同步 | 串行（Jev 前） | 是（同上，收益最大） |
| ⑦ | 会话上下文组装 | 含在 ⑥ 内 | `candidates.ts:315-332` | 同步 | 串行 | 是 |
| ⑧ | attach 提问提取 | **20–30 s**（推导） | 受控 attach 总 58.6/61.2 s − context 23–36 s − Jev 0（n=2） | 同步等待，内部并行 | 跟在 ⑥ 后，Jev 前 | 部分可缓存（按会话 lastActive） |
| ⑨ | Jev 单段（记录值） | p50 **1.64 s** / p95 **3.79 s** / max 6.47 s | 214 条 dispatch 的 `jev.latencyMs`；new 记录的是 workspace 段，attach 记录的是 session 段（见 §4.2 口径缺陷） | 异步 HTTP，但 await | 串行（先） | 可按 task+workspace 快照缓存 |
| ⑩ | Jev 第二段（仅 attach） | 未单独拆分；记录值只保留这一段，与 ⑨ 同分布 | 同上；`service.ts:552` | 异步 HTTP，但 await | 串行（后） | 可按 answers 缓存 |
| ⑪ | 候选/分数/阈值 | < 5 ms | 纯函数 | 同步 | 串行 | 是 |
| ⑫ | 决策/卡片写入 | < 10 ms | store 写 + SSE（未单独埋点） | 同步（SSE broadcast） | 串行 | 否 |
| C1 | 客户端卡片渲染 | < 1 帧；SSE 降级时最多 3 s | `index.ts:114-116`、`store.ts:25/31/38`、`state.ts:26`（未单独埋点） | 客户端异步 | 与 Host 返回并行 | 否 |

**首次调用结论**：显式 new 的“必要成本”是 ⑥a 0.3 s + ⑨/⑩ 1.6–5 s + ⑫ <0.01 s ≈ **2–5 s**；attach 的 20–60 s 里，⑥b + ⑧ 是设计开销，不是 Jev 的锅。

### 3.2 确认调用（真正 spawn）

| ID | 节点 | 实测/范围 | 数据来源（样本量） | 同步/异步 | 串行/并行 | 可缓存性 |
|---|---|---|---:|---|---|---|
| ② | 幂等缓存 | < 1 ms | 内存 | 同步 | 串行 | 是 |
| — | decision 查找 / used / replay | < 1 ms | 内存；replay 读 dispatch record | 同步 | 串行 | 是 |
| ⑬ | task/状态/依赖/round | 1–5 ms | 复用首次 ③ 的 store 校验 | 同步 | 串行 | 部分 |
| ⑭ | target 解析 | < 1 ms | 纯解析 | 同步 | 串行 | 否 |
| ⑮ | 确认上下文重建 | **17.5–66.4 s**（5 个 new 确认样本，到 capability 开始）；受控全量 23.3–36.2 s | `capability.at - confirm start`：37.737 / 18.626 / 17.536 / 66.414 / 19.706 s（n=5）；受控 n=5 | 同步 | 串行 | **是（P0 优化点）** |
| ⑯ | capabilityNeeds 归一 | < 1 ms | 纯函数 | 同步 | 串行 | 否 |
| ⑰ | create 会话 | **0.17–1.07 s** | auto-new 的 `capability.at - decision.createdAt`（n=6，含 create + 少量准备） | 同步 | 串行 | 否 |
| ⑱ | capability rank/apply | p50 **559 ms** / p90 **1.46 s** / p95 **10.23 s** / max **14.02 s** | 94 条 `task.capabilities.durationMs`；6/94 > 5 s | 同步 await | 串行（create 后、prompt 前） | 部分（draft/threshold 可缓存，session 级不可） |
| ⑲ | prompt 投递 / agent 启动 | new **3.4–9.6 s**；attach **~0.1 s** | 5 个 new 确认的 `timelineAt - (capability.at + duration)`；3 个 attach 的 `spawn` 92/99/88 ms | 同步 await | 串行（capability 后） | 否 |
| ⑳ | 状态落库 / 返回 | **35–98 ms** | 5 次 auto-new 的 `toolEnd - dispatchTimelineAt`：84/47/39/35/98 ms | 同步 | 串行 | 否 |
| — | attach 会话列表 | **2.0 s**（live 三次：1.996 / 1.979 / 5.897 s）；文档 0.743–2.263 s | live curl n=3（2026-12-02 15:29 +08:00）；文档 n=4（2026-12-01） | 同步 | 串行（上下文后） | 是（前端已有 30 s 缓存；后端可加） |
| — | `commander_session_list` 工具 | 4.963 s | commander session log n=1（06:15:30Z） | 同步 | 串行 | 是 |

**确认调用结论**：⑮ 是绝对主因；⑱ 是尾延迟；⑲ 是 new 会话不可避免的启动成本；⑳/校验/缓存都可忽略。

### 3.3 两条路径的汇总

| 路径 | n | 中位数 | 范围 | 主要构成 |
|---|---:|---:|---:|---|
| 首次 new（含出卡/自动） | 13 | 7.43 s | 1.74–20.62 s | 能力 0.4–12.4 s + prompt 2.5–7.1 s + Jev 0.9–2.3 s |
| 首次 attach | 15 | 34.96 s | 27.57–70.22 s | 全量上下文 20–40 s + 提问提取 20–30 s + Jev 1.6–5.0 s |
| 首次未给 candidate | 1 | 41.28 s | 41.28 s | 全量上下文 + 两段 Jev |
| 确认调用（new + attach） | 8 | 29.29 s | 20.68–71.73 s | 上下文重建 17.5–66.4 s + 能力/prompt |
| 出卡 + 确认成对 | 8 对 | 58.03 s | 33.93–100.10 s | 首次 1.7–5.2 s + 确认 20.7–71.7 s |
| 立即失败（含 2 次 unknown tool） | 3 | 8 ms | 7–14 ms | 工具查找/参数/状态失败，不读上下文 |

> 这些是**工具执行 wall time**，不含模型在两次调用之间的推理/用户读卡时间；真实用户等待只会更长。

---

## 4. 数据来源与样本

### 4.1 任务记录（capability 耗时）

- 路径：`~/.dsh/storages/commander/tasks/*.json`
- 样本：150 条 task record，时间窗口 **2026-11-17T15:38Z – 2026-12-02T07:25Z**；其中 94 条有 `capabilities.durationMs`。
- 分布：min 327 ms / p50 **559 ms** / p90 **1.46 s** / p95 **10.23 s** / max **14.02 s**。
- 慢样本（>5 s，6 条）：7532 / 10230 / 10471 / 12119 / 12447 / 14015 ms。
- 已知线索核对：384 / 496 / 1354 / 10230 / 12447 ms 均能在记录中找到原值（F）。其中 10230 出现在 `task_mx4kweuecc2566`，12447 出现在 `task_mx5khhkzb27dd8`。

### 4.2 派发记录（Jev 耗时 / outcome）

- 路径：`~/.dsh/storages/commander/dispatches/*.json`
- 样本：214 条 dispatch record；时间窗口 **2026-11-17T15:56Z – 2026-12-02T07:25Z**。
- outcome：`auto` 149 / `confirmed` 57 / `overridden` 8。
- Jev `latencyMs`：n=214，min 335 ms / p50 **1641 ms** / p90 **3064 ms** / p95 **3785 ms** / p99 **5467 ms** / max **6474 ms**。
- Jev 失败：12/214（5.6%）；9 次 timeout（记录值 1501–1503 ms，旧默认 1.5 s）、3 次 network（5005–5008 ms）。
- **口径缺陷**：两段式 Jev 合并时 `mergedCall = {...sessionCall}`，`latencyMs` 只保留 session 段，workspace 段耗时丢失（F，`service.ts:562-567`）。new 派发只跑 workspace 段，记录的是 workspace 段；attach 跑两段，只记录 session 段。所以 214 条是“最后一次调用”的分布，不是两段总和；attach 的真实 Jev 总耗时更高。

### 4.3 真实工具调用 wall time（最硬的证据）

- 路径：`~/.dsh/sessions/--Users-lzx-Documents-deepseek-harness-commander--/session-c0034fe8-9ab2-42c5-b174-fd40036c8d07/session.v4.jsonl.zstd`（解压到 `/tmp` 只读解析）。
- 样本：40 次 `commander_task_dispatch` 工具调用，时间窗口 **2026-12-01T16:25Z – 2026-12-02T07:25Z**（本地 12-02 00:25–15:25）。
- 分类：first-new 13、first-attach 15、first-none 1、confirm 8、instant reject 3。
- 每次耗时 = `tool/result.time - tool/call.time`；这是模型实际等待的工具执行时间。
- 另有 1 次 `commander_session_list` 工具 4.963 s。

### 4.4 受控基准（把“读会话”与“Jev/agent”拆开）

- 文档：`docs/validation/dispatch-fast-path.md`（2026-11-28，隔离 DSH，真实 `sessionQuery`，Jev/controller fake）。
- 数据规模：11 个 allowed 工作区、252 个非归档会话、目标工作区 40 个根会话。
- 关键数字（F）：
  - `collectDispatchContext` 全量：23.3 / 33.4 s（改前 n=2）与 24.6 / 28.9 / 36.2 s（改后 n=3）。
  - `collectDispatchContext({headersOnly:true})`：0.323 / 0.421 / 0.488 s（n=3）。
  - 显式 new 受控总耗时：0.282–0.505 s（n=6，中位 ≈0.39 s）。
  - 显式 attach 受控总耗时：58.6 / 61.2 s（n=2；Jev fake 0）。
  - 换算到 live 的常数：Jev 小请求 0.345/0.349/1.881 s；会话段 3.392 s；提交阶段 6.164 s。
- 结论引用：该文档已明确指出“**显式 attach 仍走旧全量读；attach 仍然慢**”“**confirm 仍走旧全量读**（未做 I1 confirm 复用）”。本轮 live 数据与这个结论一致。

### 4.5 会话列表 / 快照 / SSE

- 会话列表 HTTP（`GET /commander/sessions?workspaceId=…&limit=20`）：
  - live 只读探测 2026-12-02 15:29 +08:00，3 次：**1.996 / 1.979 / 5.897 s**（dsh-commander 工作区，200 OK，响应 4,227 B，`truncated:true`）。
  - 文档 2026-12-01，4 个工作区：**2.263 / 1.221 / 1.647 / 0.743 s**（`docs/validation/dispatch-sessions-timeout-2026-12-01/REPORT.md`）。
- `/commander/state` 快照：3 次 **3.4 / 2.3 / 2.0 ms**（178,270 B，37 个任务）。页面/看板快照不是瓶颈。
- SSE：Host 在 `onPendingDispatch` 同步 `broadcast`（`index.ts:114-116`）；客户端 SSE 打开超时 8 s、静默 45 s 降级、轮询 3 s（`store.ts:25/31/38`、`state.ts:26`）。**没有单独测到 decision 卡渲染时间**；代码路径判断为非瓶颈，SSE 降级时最多多 3 s。

### 4.6 Host 日志

- `~/.dsh/logs/dsh-capability-diag.jsonl`：57,867 行，主要是 capability-settings 插件的 `applyRecord` / `pre-step` / `verify`，没有 commander 的派发阶段耗时。
- 唯一用于本报告的记录：本任务新会话 `session-9ebdd1e2-47c6-49be-aea7-8b97f6f18e03` 在 **2026-12-02T07:25:24.826Z** 的 `applyRecord`（source=startup），用来给“controller.create 完成”定位。
- `capability.ts:307` 有 `logger.info(... elapsedMs=...)`，但没有落到可检索的文件；因此本报告的能力耗时以 task record 的 `durationMs` 为准。**这是观测缺口，不是数据矛盾。**

### 4.7 不能证明的事

- 不能证明“Jev 本身是主因”：p50 1.64 s，远小于 attach/confirm 的 20–70 s。
- 不能证明“会话列表 2 s 是主因”：它只加在 attach 确认/卡片 UI 上，量级远小于 ⑮。
- 不能把受控基准的 0.4 s 当成 live 端到端：它把 Jev/agent 替换成了 fake；本报告只用它拆“读会话”这一项。
- 不能给出 decision 卡渲染的精确毫秒：没有埋点；只有代码路径和 3 s 轮询降级上界。

---

## 5. 瓶颈结论与排序

### 5.1 按耗时贡献排序（以最慢的 attach/confirm 路径为准）

| 排名 | 瓶颈 | 贡献（典型） | 证据 | 性质 |
|---:|---|---:|---|---|
| 1 | 确认路径重复全量上下文（⑮） | 17.5–66.4 s | `capability.at - confirm start`，n=5；受控 23–36 s | **设计问题（重复调用）** |
| 2 | attach 首调全量上下文（⑥b） | 20–40 s | 受控 23.3–36.2 s，n=5；live attach pre 27–70 s | **设计问题（读放大）** |
| 3 | attach 提问提取（⑧） | 20–30 s | 受控 attach 58.6/61.2 s − context 23–36 s，n=2 | **设计问题（读放大）** |
| 4 | capability rank/apply（⑱） | p50 0.56 s；tail 10.2–14.0 s | 94 条记录；6 条 >5 s | 必要成本 + 超时/重试放大 |
| 5 | new 会话 prompt/agent 启动（⑲） | 2.5–7.5 s | auto-new 推导 n=6；确认 new n=5 | **必要成本**（但可异步化） |
| 6 | Jev 调用（记录值；new 1 段 / attach 最后 1 段） | p50 1.64 s；p95 3.79 s；max 6.47 s | 214 条记录 | 必要成本（外部依赖） |
| 7 | attach 会话列表（确认时） | 2–6 s | live n=3；文档 n=4 | 可缓存 |
| 8 | 状态落库 / 返回（⑳） | 35–98 ms | n=5 | 必要成本 |
| 9 | 卡片渲染 / SSE | <1 帧；降级 3 s | 代码路径 | 非瓶颈 |

### 5.2 实测 vs 理想（目标值，不是承诺）

| 场景 | 实测 | 理想（估算） | 差距 | 主要可省 |
|---|---:|---:|---:|---|
| 首次 new 出卡（低置信或 `jev_unavailable`） | 1.74 / 2.33 / 3.19 / 5.24 s（n=4，中位 ≈2.76 s） | 1.5–3.0 s | 接近 | 几乎没有；Jev 是下限 |
| 首次 attach 出卡 | 38.07 / 70.22 / 35.30 s（n=3，中位 38.07 s） | 3–6 s | **-85%～-90%** | ⑥b + ⑧ |
| 确认 new | 41.69 / 28.69 / 25.90 / 71.73 / 32.13 s（n=5，中位 32.13 s） | 3–6 s | **-80%～-90%** | ⑮（复用上下文） |
| 确认 attach | 22.02 / 29.88 / 20.68 s（n=3，中位 22.02 s） | 1–3 s | **-85%～-95%** | ⑮ + 会话列表 |
| 首次 new（含出卡/自动） | 5.11–20.62 s（n=13，中位 7.43 s） | 4–8 s | 中位接近；尾部 -50% | ⑱ 尾延迟 |
| 首次 attach（含出卡/自动） | 27.57–70.22 s（n=15，中位 34.96 s） | 4–8 s | **-80%～-90%** | ⑥b + ⑧ |

**必要成本下限**：Jev 1.6 s + 上下文 0.3–0.5 s + create 0.2 s + capability 0.5 s + prompt 3–5 s ≈ **5–8 s**。所以“new 派发”很难做到 2 s 以内，除非把 prompt/agent 启动也异步化；“attach/confirm”则完全可以从 30–70 s 压到 3–8 s。

### 5.3 为什么“能力 10.2 / 12.4 s”不是全局主因

- capability p50 只有 **559 ms**；52/94 在 600 ms 内；6/94 超过 5 s。
- 10.2 s / 12.4 s 只出现在少数 new 派发：`task_mx4kweuecc2566`（10.230 s）和 `task_mx5khhkzb27dd8`（12.447 s）。对应工具调用总耗时 17.88 s / 20.62 s，能力占 57% / 60%。
- 所以：**它是“最慢的 new 派发”的主因，是尾延迟；不是 attach/confirm 中位数的主因。**
- 另一个放大因素：capability 没有 commander 外层 timeout，rank/apply 各 3 次、退避 500/1500 ms；最坏情况会叠加面板自身超时（配置里 Jev 超时 30 s，面板超时另计）。本轮没有抓到“3 次都超时”的样本，但代码路径允许。

### 5.4 为什么“会话列表 0.74–2.26 s”也不是主因

- 它只出现在两个位置：确认 attach 的 `collectWorkspaceSessions`（⑮ 之后）和客户端自定义选择器。
- 量级 2–6 s，相比 ⑮ 的 17.5–66.4 s 小一个数量级。
- 但它有“贴边超时”的历史（前端曾 2.5 s 超时，接口 2.263 s；后改成 10 s + 30 s 缓存）。这说明链路对 IO 抖动很敏感，应该缓存/header-only，但不应优先于 ⑮。

### 5.5 为什么“低置信出卡再走一遍”特别慢

- 出卡本身不慢：4 个首次 new 出卡样本中位 ≈2.76 s。
- 慢在确认：确认调用重新执行全量 `collectDispatchContext`，而首次调用已经把候选/分数/目标算过一遍。只有 `prompt` / `capabilityNeeds` 被复用。
- 8 对“出卡 + 确认”的工具执行总耗时中位 **58.03 s**，最坏 **100.10 s**；这还不含用户读卡/模型推理时间。
- live 阈值 `sessionThreshold=0.93` 让 attach 更容易落到低置信卡，等于把最慢的确认路径触发得更频繁（F：live 配置；I：与 8/40 的 confirm 比例一致）。

---

## 6. 设计问题清单

> 类型：**快修** = 1 天内、低风险；**结构** = 需要改契约/缓存/编排，1 天以上。
> 收益是“该问题单独修复”的估算；多项叠加时收益会重叠。

### P0-1 确认路径重复全量上下文重建（结构，但可先做 header-only 快修）

- **现象**：同一任务首次出卡 1.74 s，确认 41.69 s；确认 new 中位 32.13 s，其中到 capability 开始 17.5–66.4 s。
- **根因**：`service.ts:947` 再次 `collectDispatchContext`，不带 `headersOnly`；不复用 `PendingDecision` 里的候选/分数/上下文。attach 还在 `service.ts:953` 再调 `collectWorkspaceSessions`。
- **影响**：每次确认多付 17–66 s；出卡+确认总耗时中位 58 s；用户点确认后仍要等半分钟以上。
- **建议**：在 decision 里存轻量 context snapshot（workspace/session id + title + lastActive + archived），或按 registry rev 缓存；确认只做“白名单 + 目标会话仍存在/未归档”的增量校验；`target.mode=new` 时强制 `headersOnly:true`。**收益**：确认 p50 29.3 s → 3–6 s（-80%～-90%）。**成本**：M（1–2 d）。**风险**：等待期间工作区被禁用/会话被归档；需要 rev 或短 TTL + 二次校验。

### P0-2 确认 new 没有走 header-only（快修）

- **现象**：首次 new 的上下文 0.2–2.3 s；确认 new 的上下文 17.5–66.4 s。
- **根因**：`service.ts:615-617` 只在 `explicitNew` 时传 `headersOnly`；`service.ts:947` 的确认调用不传。
- **影响**：new 确认多付 20–40 s；而确认阶段根本不需要“候选会话标题”来做 Jev（Jev 已经跑过）。
- **建议**：确认且 `target.mode=new` 时传 `headersOnly:true`；attach 确认也只需要 registry ids + header 校验，标题可选。**收益**：-70%～-90% 确认耗时。**成本**：S（0.5 d）。**风险**：白名单/归档校验仍要 registry；不能只靠 header 就跳过存在性检查。

### P1-1 全量会话标题快照是默认路径（结构）

- **现象**：286 个会话、11 个工作区时，全量上下文 20–40 s；header-only 0.32–0.49 s。
- **根因**：`candidates.ts:315-332` → `collectSessions` → `readSessionsByIds`（`candidates.ts:155`）→ `readTitleSnapshotResults`（`session-records.ts:146-171`），按 4 并发分块解码冷日志。
- **影响**：attach/未定/确认的首屏等待主因；随会话数线性增长；每次调用都重复。
- **建议**：建 session metadata index（title/lastActive/archived，按 registry rev 增量更新）或短 TTL 缓存；Jev workspace 段只需要每个工作区最近 10 条标题，不需要全量；改成“先 workspace 段，再只读选中工作区的会话”。**收益**：23–36 s → 0.5–2 s。**成本**：L（3–5 d）。**风险**：标题新鲜度/缓存失效；需要定义 rev 和回退策略。

### P1-2 attach 提问提取读 60 个会话的完整事件日志（结构偏中）

- **现象**：attach 首调 27.6–70.2 s；受控 attach 58.6/61.2 s（context 23–36 s，Jev fake 0）。
- **根因**：`session-questions.ts:84` 对最多 60 个会话 `Promise.all(readSessionUserQuestions)`；每个都走 `readSessionEvents`（`session-records.ts:324-335`）读完整事件。
- **影响**：额外 20–30 s；大 session 会拖慢并造成 IO/内存峰值；60 路并行不可控。
- **建议**：只对 Jev 候选 top-N（如 10–20）读提问；按 lastActive/大小跳过冷会话；缓存每会话提问摘要（lastActive 变才重读）；加总超时（如 2 s）降级为标题。**收益**：-20～30 s。**成本**：M（2–3 d）。**风险**：Jev 会话段证据变少，attach 准确率可能下降，需要评测。

### P1-3 capability 同步阻塞且无外层超时（快修）

- **现象**：p50 559 ms，p90 1.46 s，p95 10.23 s，max 14.02 s；6/94 >5 s；new 派发中占 10–60%。
- **根因**：`spawn.ts:79-89` await `runAutoCapability`；`capability.ts:189-279` rank/apply 各 3 次重试（500/1500 ms 退避），没有 commander 外层 timeout；最坏会叠加面板自身超时。
- **影响**：new spawn 尾延迟 10–12 s；失败重试进一步放大；prompt 必须等它完成。
- **建议**：外层硬超时 3–5 s；失败直接 `degraded`，不要 3 次都等面板超时；缓存 panel config/threshold；按 task draft hash 缓存 rank 结果。**收益**：tail 10–12 s → 3–5 s，p50 不变。**成本**：S（0.5–1 d）。**风险**：能力降级率上升；首轮工具可用性下降，需要产品接受。

### P2-1 幂等缓存无 in-flight 去重、key 不含 taskId（快修）

- **现象**：长调用 20–70 s；模型/宿主重试时可能重复 spawn；H4 注释明确提到“19 s 长派发第一次工具调用版本冲突失败但 brief 已发出，指挥官重试会重复派发”。
- **根因**：`service.ts:193-220` 只在完成后 `cache.set`；`service.ts:892` 只按 `requestId` 取；`service.ts:986-987` 完成后才写；没有 pending promise/状态。
- **影响**：重复建会话/重复 prompt；放大慢和资源消耗；同一 requestId 跨 task 可能返回错误结果。
- **建议**：key 用 `${taskId}:${requestId}`；缓存 Promise/状态（running/done）；在途命中直接 await 同一 promise；完成后 TTL。**收益**：消除重复 spawn；**成本**：S（0.5 d）；**风险**：需处理失败重试语义。

### P2-2 节点耗时不可见 / Jev 延迟只记一段（快修，观测）

- **现象**：只能从工具 wall time + records 反推；Jev `latencyMs` 两段式只保留 session 段；capability 用面板的 `elapsedMs`，不是 commander 端到端。
- **根因**：无 phase instrumentation；`service.ts:562-567` 的 `mergedCall` 覆盖 `latencyMs`；`capability.ts:306` 取 `appliedRecord.elapsedMs`。
- **影响**：无法快速回答“哪段慢”；优化无法验收；attach 两段 Jev 总耗时不可见。
- **建议**：在 dispatch record 或结构化日志里加 `phases: {contextMs, questionsMs, jevWorkspaceMs, jevSessionMs, capabilityMs, promptMs, dbMs, totalMs}`；Jev 延迟求和；capability 同时记 commander 侧 duration 和 panel elapsedMs。**收益**：诊断从小时级到分钟级。**成本**：S（0.5 d）。**风险**：schema 字段新增需契约；日志量可控。

### P2-3 TTL 不硬失效，过期卡片仍可确认（快修，语义）

- **现象**：`expiresAt` 5 min（live），但 `prune` 恒返回 0；`getUsable` 不检查 `now`；过期后仍能确认。
- **根因**：`decisions.ts:72-76`、`decisions.ts:94-98`。
- **影响**：UI 显示“已过期”但操作仍成功；语义混乱；不是慢的主因。
- **建议**：明确产品语义：要么硬失效并提示重发，要么把 UI 文案改成“提醒阈值”。**收益**：语义一致。**成本**：S。**风险**：产品决策。

### P2-4 autoDispatch=true 与“首次恒出卡”契约不一致（快修，文档/契约）

- **现象**：工具描述与 `AGENTS.md` 写“首次恒返回 needs_confirmation”；live `autoDispatch=true`，`service.ts:744-803` 直接 spawn；29 次首次调用中有 21 次直接 `Dispatched`，只有 8 次出卡。
- **根因**：配置与文档未同步；`config.ts:85` 的 `AUTO_DISPATCH=false` 常量并未被 service 使用（service 读 `config().jev.autoDispatch`）。
- **影响**：诊断者/用户按“两次调用”估算，实际一次 30–70 s；人工确认被绕过。
- **建议**：统一产品口径；若保留 auto，更新工具描述/AGENTS/看板提示；若回到全确认，关 auto。**收益**：预期一致。**成本**：S。**风险**：产品行为变化。

### P2-5 同步工具模型，无 job/进度（结构）

- **现象**：工具 `execute` 全 await，模型等待 20–70 s；无进度、无取消。
- **根因**：`tools/index.ts:957-968`。
- **影响**：用户感知“卡住”；模型上下文超时/重试；无法取消。
- **建议**：长派发改 job：立即返回 `queued` + jobId，Host 后台执行，SSE 推进度/结果；或至少分阶段返回并允许 cancel。**收益**：用户感知 1–2 s。**成本**：L（5–10 d，改工具契约/客户端）。**风险**：大。

### P3-1 会话列表接口 2–6 s，且重复读 registry（快修/中）

- **现象**：live 1.996 / 1.979 / 5.897 s；文档 0.743–2.263 s；确认 attach 额外加 2–6 s。
- **根因**：`candidates.ts:232-295` 的 `collectWorkspaceSessions` → `readSessionsByIds`（20 个 id，冷日志解码）；`collectWorkspaceDirectory` 与 `registryWorkspacesOf` 各调一次 `registry.list()`。
- **影响**：attach 确认 +2–6 s；卡片自定义选择器体验差。
- **建议**：列表走 header-only（标题可缺省）；后端按 registry rev 缓存 30 s（前端已有 30 s 缓存）；合并两次 registry.list。**收益**：2 s → 0.1–0.3 s。**成本**：M。**风险**：标题缺失；缓存失效。

### P3-2 全局单 pending，新卡会作废旧卡（可选）

- **现象**：`decisions.create` 开头 `map.clear()`；新卡覆盖旧卡；`pending_dispatch_exists` 又阻止第二张卡。
- **根因**：`decisions.ts:83`；`service.ts:595-598`。
- **影响**：多任务并行时旧卡失效，用户需重发；不是慢的主因。
- **建议**：多 pending keyed by decisionId，或明确单卡并给 UI 提示。**收益**：交互一致性。**成本**：M。**风险**：状态机/卡片队列改动。

---

## 7. 一次真实派发的时序样本

### 7.1 样本：`task_mx5swq57d52753`（本任务自身的派发）

- 派发记录：`dec_45713154944c282b80871422`（outcome=auto，target=425e43bd…/new，session=session-9ebdd1e2…）。
- 工具调用：`2026-12-02T07:25:22.971Z` → 结果 `07:25:28.081Z`，**5.107 s**（本地 15:25:22.971 → 15:25:28.081，+08:00）。
- live 配置：`autoDispatch=true`、threshold 0.85/0.93、Jev timeout 30 s、confirm TTL 5 min。

| 相对 t0 | 事件 | 证据 | 段耗时 |
|---:|---|---|---:|
| 0 ms | 工具调用开始 | session log `tool/call` 07:25:22.971Z | — |
| +1,820 ms | 建 decision（上下文 + Jev 完成） | dispatch `createdAt` 07:25:24.791Z | **1.820 s** |
| +1,855 ms | 新会话创建标记 | capability diag `applyRecord` 07:25:24.826Z（session-9ebdd1e2…） | +35 ms |
| +2,032 ms | capability 开始 | task `capabilities.at` 07:25:25.003Z | +177 ms |
| +2,532 ms | capability 结束（500 ms） | `durationMs=500` | **0.500 s** |
| +5,009 ms | task timeline “派发到…” | task timeline `at` 07:25:27.980Z | **2.477 s**（prompt + agent 启动 + 状态写） |
| +5,052 ms | 工作会话回合开始 | task timeline “工作会话回合开始” 07:25:28.023Z | +43 ms |
| +5,110 ms | 工具结果返回 | session log `tool/result` 07:25:28.081Z | +58 ms |

**拆解**：
- 上下文 + Jev：1.820 s = 上下文 ≈0.371 s（header-only）+ Jev workspace 段 **1.449 s**。
- 会话创建 + capability：≈0.68 s（create 35–212 ms + capability 500 ms）。
- prompt/agent 启动 + 状态写：≈2.48 s。
- 返回/序列化：≈0.10 s。

> 这次是“快”的样本：显式 `mode=new`，走 header-only，Jev 只有 1.449 s，capability 只有 500 ms。它说明 **new 路径的合理区间是 5 s 左右**；attach/confirm 的 30–70 s 不是不可避免。

### 7.2 对照样本：同一任务“出卡 → 确认”

`task_mx4gjf5y514e3b`（2026-12-01T17:25Z；本地 12-02 01:25，+08:00）：

| 调用 | 耗时 | 关键时间点 | 拆解 |
|---|---:|---|---|
| 首次出卡（低置信） | **1.742 s** | 上下文 header-only + Jev 0.903 s + 建卡 | 卡本身很便宜 |
| 确认（真正 spawn） | **41.687 s** | 确认开始 17:25:41.467Z；capability 开始 17:26:19.204Z | **上下文+create 37.737 s** + capability 0.582 s + prompt/落库 3.369 s |

> 同一任务、同一目标，首次 1.74 s，确认 41.69 s；差出来的 37.7 s 就是确认路径重新构建全量上下文。**这不是 Jev 慢，也不是用户思考慢，是 Host 重复读。**

### 7.3 时序图（本任务样本）

```mermaid
sequenceDiagram
  autonumber
  participant C as 指挥官/模型
  participant T as 工具入口
  participant D as DispatchService
  participant X as 上下文/Store
  participant J as Jev
  participant S as sessionController
  participant P as CapabilityPanel
  participant W as 工作会话

  C->>T: commander_task_dispatch(taskId, requestId, prompt)
  Note over T: t=0，工具同步执行
  T->>D: dispatchTask(args)
  D->>D: cache / task / status / deps / pending（<1 ms）
  D->>X: collectDispatchContext(headersOnly)（≈0.37 s）
  D->>J: workspace 段（1.449 s）
  J-->>D: workspace choice
  D->>D: 候选/分数/阈值（pWorkspace=0.98）
  D->>D: 建 decision + auto gate（<1 ms）
  D->>S: controller.create（≈0.2 s）
  S-->>D: session-9ebdd1e2…
  D->>P: rank + apply（0.500 s）
  P-->>D: applied 11 skills
  D->>S: controller.prompt(queue)（≈2.4 s 至接受）
  S-->>W: 首条消息入队
  D->>X: task→queued + dispatch + session link（≈0.1 s）
  D-->>T: dispatched
  T-->>C: 结果（t=5.107 s）
```

### 7.4 哪几段是用户可感知等待

1. **模型调用工具到工具返回**：整个 5.1 s / 29 s / 70 s 都是用户看到的“执行中”；没有进度条。
2. **首次 attach 的 20–40 s 上下文 + 20–30 s 提问提取**：用户只看到“派发中”，没有中间反馈。
3. **确认后的 17–66 s 上下文重建**：用户已经点了确认，仍然要等；这是最反直觉的一段。
4. **new 会话 agent 启动 2.5–7.5 s**：必要成本，但可以和“返回 queued”解耦。
5. **SSE 降级时最多 +3 s**：只在 SSE 断线时发生；不是主路径。
6. **用户读卡/决策时间**：不计入工具耗时，但属于产品设计内的等待。

---

## 8. 复现与校验（只读）

> 以下命令只读 `~/.dsh` 与本地 HTTP GET，不写 live、不重启。

```bash
# 1) 任务能力耗时分布
python3 - <<'PY'
import json, glob, os, statistics
vals=[]
for f in glob.glob(os.path.expanduser('~/.dsh/storages/commander/tasks/*.json')):
    c=json.load(open(f))['record'].get('capabilities') or {}
    if isinstance(c.get('durationMs'),(int,float)): vals.append(c['durationMs'])
vals.sort()
print(len(vals), vals[:5], statistics.median(vals), vals[-5:])
PY

# 2) 派发记录 Jev 耗时 / outcome
python3 - <<'PY'
import json, glob, os, collections, statistics
lat=[]; out=collections.Counter()
for f in glob.glob(os.path.expanduser('~/.dsh/storages/commander/dispatches/*.json')):
    r=json.load(open(f))['record']; out[r.get('outcome')]+=1
    v=(r.get('jev') or {}).get('latencyMs')
    if isinstance(v,(int,float)): lat.append(v)
lat.sort()
print(len(lat), lat[0], statistics.median(lat), lat[-1], out)
PY

# 3) 真实工具调用耗时（先把会话日志解压到 /tmp）
zstd -dc "$HOME/.dsh/sessions/--Users-lzx-Documents-deepseek-harness-commander--/session-c0034fe8-9ab2-42c5-b174-fd40036c8d07/session.v4.jsonl.zstd" > /tmp/commander-session.jsonl
python3 - <<'PY'
import json
ev=[json.loads(l) for l in open('/tmp/commander-session.jsonl') if l.strip()]
calls={d['data']['callId']:d for d in ev if d.get('type')=='tool/call'}
for d in ev:
    if d.get('type')!='tool/result': continue
    data=d['data']; msg=data.get('message') or {}
    cid=data.get('toolCallId') or (data.get('source') or {}).get('callId') or (msg.get('source') or {}).get('callId')
    c=calls.get(cid)
    if c and c['data'].get('name')=='commander_task_dispatch':
        print(d['time']-c['time'], c['data'].get('arguments','')[:80])
PY

# 4) 会话列表接口（只读 GET，注意会占用 Host 一点 IO）
for i in 1 2 3; do
  curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" \
    "http://127.0.0.1:55286/commander/sessions?workspaceId=425e43bd-708a-4781-828f-a4d9cb7350e8&limit=20"
done
```

---

## 9. 开放问题与风险

### 9.1 需要产品/架构确认

1. **autoDispatch 是否应保持开启？** 开启后高置信派发一次 30–70 s，但绕过人工确认；关闭后每次都要“出卡 + 确认”，如果 P0 不先修，确认会更慢。建议先修 P0，再决定 auto 的开/关。
2. **可接受的派发延迟目标是多少？** 如果目标 5 s，new 路径需要异步化 prompt/agent；如果目标 10 s，P0/P1 足够。
3. **capability 是否必须早于首轮 prompt？** 如果面板支持 `pending_replay_on_agent_created`，可以考虑先 prompt 后 apply，用重放补偿；但要确认首轮工具可见性。
4. **attach 的提问提取是否必须 60 个会话？** 需要评测“top-N + 标题”对 attach 准确率的影响；现有 v0.2.9 报告已提示 attach 不重筛能力，但没有评测提问裁剪。
5. **header-only 丢失 recentSessionTitles 是否可接受？** 对 confirm/new 确认路径无所谓（Jev 已跑过）；对首次 attach 有影响，不能直接套用。

### 9.2 风险

- **缓存陈旧**：工作区被禁用、会话归档、标题变化；必须用 registry rev 或短 TTL + 二次校验。
- **能力降级**：外层超时会让更多派发落到 degraded；用户可能看到“能力未筛选”的会话。
- **重复 spawn**：在 P2-1 修复前，长调用被重试仍可能重复建会话；这是当前最危险的正确性问题之一。
- **单 pending 覆盖**：多任务并行时旧卡失效；用户可能以为卡丢了。
- **文档/行为漂移**：`AGENTS.md`/工具描述与 live autoDispatch 不一致，会持续误导诊断和验收。

### 9.3 证据缺口

- 没有 decision 卡渲染的精确耗时；只有代码路径和 3 s 轮询上界。
- 没有 capability rank 与 apply 的分段耗时；只有合并后的 `durationMs`。
- 没有 attach 两段 Jev 的分别耗时；记录值只保留 session 段。
- 没有 Host 结构化派发日志；只能靠 session event log + records 反推。
- 受控基准是 2026-11-28、252 会话；live 现在 286 会话，数字会略高；本报告用 live 工具耗时交叉验证，但没有重跑隔离基准。

---

## 10. 建议的下一步

1. **先做观测（0.5 d）**：按 §6 P2-2 加 phase 计时（log-only 即可），跑 10 次真实派发，确认 ⑮/⑱/⑲ 的实际占比。
2. **再做 P0（1–2 d）**：确认路径复用 context snapshot + `new` 确认 header-only；目标是确认 p50 < 6 s。
3. **再做 P1（2–4 d）**：上下文/会话元数据缓存、attach 提问裁剪、capability 外层超时；目标是 attach 首调 < 10 s、自动 attach < 8 s。
4. **最后评估 P2-5（job 化）**：如果产品要求“点了就有反馈”，再把 spawn 拆成后台 job + SSE 进度；否则 5–10 s 的同步派发已经可接受。

> 推荐交接：`to-be-process-designer`（把“出卡/确认/自动”三条路径重画成目标流程）、`benefit-hypothesis-writer`（把“确认 p50 29.3 s → 6 s”写成可验收的收益假设）。

---

## 11. attach 会话内容读取路径（第 2 轮补充）

> 本轮问题：attach 要看 session 内容，宿主有没有标准查询接口，还是 dsh-commander 自己去解包 jsonl？
> 结论先行：**宿主有标准接口，dsh-commander 也确实在用标准接口；commander 没有读 `~/.dsh` 下的会话 jsonl。真正“解包”的是宿主（session-query + session-persistence-jsonl），而且宿主的标准“精确读取”按设计就是整包读取。**
> 宿主源码口径：live 的 `DeepSeek Harness.app` 版本 **0.2.2-rc.3**（`Info.plist`），源码位于该 app 的 `app.asar` 内；下面引用的是 app.asar 内的 `dsh/node_modules/...` 源文件行号。

### 11.1 先给结论

| 问题 | 结论 | 证据 |
|---|---|---|
| commander 是否直接读 `~/.dsh/**/session.v4.jsonl.zstd`？ | **否**。commander 只读 `~/.dsh/storages/commander/**` 的任务/派发记录；会话内容一律走 `ctx.sessionQuery`。 | 全仓搜索 `readFile`/`.jsonl`/`zstd`/`~/.dsh`，commander 只对 materials/window-page/commander 存储使用 fs；会话读取均经 `dsh-types.ts:125-133` 的接口 |
| 宿主是否有标准查询接口？ | **有**。`ctx.sessionQuery`（`SessionQueryEngine`）+ 5 个模型工具 `session_search` / `session_event_search` / `session_trace` / `session_event_trace` / `session_event_read`。 | `dsh-session-query/src/index.ts:100-420`；`dsh-tool-session-query/src/operations.ts` |
| 标准接口支持分页/按需/增量吗？ | **搜索有游标分页；精确读取没有分页/增量**。`searchSessions`/`searchEvents` 分页（limit 20/100），但 live 关闭；`readSession`/`readTitleSnapshots` 整包；`readEvent` 有界输出但内部仍整包加载。 | `dsh-session-query-sqlite/src/index.ts:80-82,269-343`；`dsh-session-query/src/index.ts:198-212,265-276,369-408`；`dsh-session-query/README.zh.md:154` |
| commander 的 attach 为什么会读整包？ | 它需要会话标题（`readTitleSnapshots`）和候选会话的用户提问（`readSession`），这两个 API 在宿主侧都按“完整日志 + 回放校验”实现。 | `candidates.ts:155`；`session-questions.ts:56-84`；宿主 `cold-read.ts:32-56` |
| attach 首调慢的主因是读会话内容还是别的节点？ | **读会话内容**。标题快照要读 286 个会话；提问提取要读目标工作区最多 60 个（本样本 38 个）；Jev 1.6–5 s、registry/候选计算是次要的。 | §11.4；§5.1 排名 2/3 |

> 一句话：**不是 commander 自解包，是 commander 调用了宿主的“整包精确读取”；宿主内部再把 zstd JSONL 解成完整事件数组。** attach 的 20–40 s 主要不是“解析提问”的算法，而是“为了拿标题/提问，先把 286 个会话的整包日志解一遍”。

### 11.2 真实调用链（文件:行号）

#### A. attach 首调的“标题快照”路径（读 286 个会话）

```text
attach 首调
└─ service.ts:617  collectDispatchContext({ headersOnly: explicitNew })
   └─ candidates.ts:315-332  collectDispatchContext
      └─ candidates.ts:124-211  collectSessions
         └─ candidates.ts:155  readSessionsByIds(ctx, allIds.slice(0, 800))
            └─ session-records.ts:223-248  readSessionsByIds
               └─ session-records.ts:146-171  readTitleSnapshotResults
                  └─ session-records.ts:157-162  4 个 chunk 并发
                     └─ dsh-types.ts:133  ctx.sessionQuery.readTitleSnapshots(ids)
                        └─ 宿主 dsh-session-query/src/index.ts:265-276  readTitleSnapshots
                           └─ corpus.ts:141-233  SessionCorpus.projectMany
                              └─ corpus.ts:180-206  resolvePersisted
                                 └─ corpus.ts:282-304  inspectPersisted
                                    └─ cold-read.ts:32-56  readColdSessionLog
                                       └─ persistence.open + handle.read(0, undefined)  ← 整包
                                          └─ session-persistence-jsonl/src/index.ts:803-815  readStoredLog
                                             └─ generation.ts:257-281  readStableJsonlFile
                                                └─ fs.readFile(path)  ← 整个 zstd 文件
                                             └─ index.ts:1007-1080  readZstdPrefix
                                                └─ format.ts:388-484  SessionLogScanner
                                                   └─ JSON.parse(line) 逐行
```

关键点：
- `readTitleSnapshots` 名字像“读标题快照”，但宿主实现是 `projectMany` → `inspectPersisted` → `readColdSessionLog`：**对每个冷会话读完整日志，再 fold title**（`dsh-session-query/src/index.ts:265-276`；`corpus.ts:141-233`）。
- commander 还把 id 切成 4 个 chunk 并发调用（`session-records.ts:157-162`），而宿主每次 `projectMany` 默认再开 4 个持久化读 worker（`dsh-session-query/src/config.ts:10-11`；`corpus.ts:218-220`）。理论峰值是 **4×4=16 个冷日志并发解包**；这是性能抖动/IO 争抢的一个来源，未做 A/B，不能断言是净收益还是净损失。

#### B. attach 首调的“用户提问”路径（读目标工作区最多 60 个会话）

```text
service.ts:498-578  requestJev
└─ service.ts:548-550  context.sessions.filter(workspaceId === chosen)
   └─ service.ts:550 / session-questions.ts:78-84  attachSessionQuestions
      └─ session-questions.ts:83  head = 前 60 个候选
      └─ session-questions.ts:84  Promise.all(readSessionUserQuestions)
         └─ session-questions.ts:56-57  readSessionUserQuestions
            └─ session-records.ts:324-348  readSessionEvents
               └─ session-records.ts:334  ctx.sessionQuery.readSession(sessionId)
                  └─ 宿主 dsh-session-query/src/index.ts:198-212  readSession
                     └─ corpus.ts:100-129  SessionCorpus.load
                        └─ cold-read.ts:32-56  readColdSessionLog  ← 同一个整包读取
                     └─ Session.create(...) 回放校验
                     └─ loaded.events.map(snapshotSessionEvent)  ← 全量克隆
```

关键点：
- 这一步拿到的是**完整事件数组**，commander 随后只筛 `user/message`（`session-questions.ts:30-50,56-72`），其余事件全部丢弃。
- `readSessionEvents` 对 live session 优先走 `sessionQuery.readSession`（宿主内部用 live `snapshotEvents()`，不读磁盘）；只有该调用失败/不可用时才回退 `ctx.get('sessions').get()` / `snapshotEvents()`（`session-records.ts:332-344`）。attach 候选里大量是冷会话，所以主路径仍是 `sessionQuery.readSession` 的整包读取。
- 如果读者只记住一件事：**为了拿 20–30 条用户提问，宿主把每个会话的完整日志解包、回放校验、克隆，然后 commander 丢掉 99% 的事件。**

#### C. 确认 attach 的重复读取

```text
service.ts:947  collectDispatchContext(...)  ← 再次全量标题快照（同 A）
service.ts:953  collectWorkspaceSessions(...)
└─ candidates.ts:232-295  collectWorkspaceSessions
   └─ candidates.ts:259  readSessionsByIds(registryIds)  ← 目标工作区 20 个会话再整包读一次
```

确认路径**不调用** `attachSessionQuestions`（它不跑 Jev），所以确认 attach 的内容读取是“286 个标题快照 + 20 个会话列表”，不是“60 个提问”。但这两步仍然都是整包读取。

### 11.3 宿主标准接口清单：能力、分页、性能

| 接口/工具 | 用途 | 分页/按需/增量 | 是否整包 | 实测/文档性能 |
|---|---|---|---|---|
| `ctx.sessionQuery.listSessions()` | 列全部逻辑会话 header（live+persisted） | 无分页；只元数据 | **否**，不读日志 | header-only 路径 0.323–0.488 s（252 会话，受控 n=3） |
| `ctx.sessionQuery.readSession(id)` | 完整事件日志 + 回放校验 | 无分页；无增量 | **是** | 单会话成本随日志线性；本次 286 会话批量整包 warm 10.35 s（§11.4），不是单会话值 |
| `ctx.sessionQuery.readTitleSnapshots(ids)` | 批量标题（每个会话 fold title） | 无分页；批量 | **是**（每个冷会话整包） | 23.3–36.2 s（252 会话，受控 n=5） |
| `ctx.sessionQuery.readEvent({seq,before,after})` | 一个事件 + 邻接窗口 | 窗口最大 50（`readWindowMax`） | **是**（内部先 `_corpus.load` 整包，再 slice） | 不省解析；只省输出/克隆 |
| `ctx.sessionQuery.listEvents(id)` / `readSurface(id)` / `filterEvents(id)` | 逐事件记录/当前表层/过滤 | 无分页 | **是**（文档明确“精确读取回放整个日志”） | 与整包解析同量级 |
| `ctx.sessionQuery.searchSessions(request)` | 跨会话全文搜索 | **游标分页**，默认 20/最大 100 | 后端 FTS5 索引，不逐次整包 | live **关闭**（`openAt: never`） |
| `ctx.sessionQuery.searchEvents(request)` | 会话内全文搜索 | **游标分页**，默认 20/最大 100 | 后端 FTS5 索引 | live **关闭**；调用会抛 `SESSION_QUERY_SEARCH_DISABLED` |
| `session_search` / `session_event_search` | 模型侧搜索工具 | 工具对模型无游标，内部翻页到上限 | 走 `searchSessions`/`searchEvents` | 同上，live 关闭全文后端 |
| `session_event_read` | 模型侧单事件读取 | 可选 `before`/`after` 邻接 | 走 `readEvent` → 仍整包 | 不是“按需只读一段” |
| `session_trace` / `session_event_trace` | 血缘/替换追踪 | 无分页 | 精确读取整包 | 与 `readSession` 同量级 |
| `SessionHandle.read(offset,length)`（持久化底层） | 逻辑切片 | 支持 offset/length | **底层仍 `readStoredLog` 整文件解码后再 slice** | 不是物理分页 |

证据：
- 标准服务与 API：`dsh-session-query/src/index.ts:100-420`；`dsh-session-query/README.zh.md:36-44`。
- “精确读取回放整个日志”的官方限制：`dsh-session-query/README.zh.md:154`。
- 搜索分页与关闭：`dsh-session-query-sqlite/src/index.ts:80-82,269-343`（`openAt: never` 时 `_assertSearchEnabled` 在请求规范化前抛 `SESSION_QUERY_SEARCH_DISABLED`）。
- 模型工具：`dsh-tool-session-query/src/operations.ts:220-250`；`dsh-tool-session-query/README.zh.md`（5 个只读工具、搜索无游标、`session_event_read` 邻接）。
- live 为什么关闭搜索：`~/.dsh/profiles/desktop/cordis.patch.yml:135-150` 的注释记录了 2026-11-12 的决策：887 个会话、`~/.dsh/sessions` 631 MB、索引库 1.13 GB + WAL 998 MB；`node:sqlite` 同步 API 在主线程建索引导致界面长时间卡死，所以改回 `:memory:` + `openAt: never`。当前实测已有 **1,233 个日志 / 935 MB**（2026-12-02），比当时更大。

> 注意：profile 里 `session_search` 等 5 个工具 schema 仍挂载（本次 commander 会话的 `request/header` 里能看到），但 sqlite 后端 `openAt: never` 会让底层 `ctx.sessionQuery.searchSessions`/`searchEvents` 直接抛 `SESSION_QUERY_SEARCH_DISABLED`；精确读取工具不受影响。profile 注释说的“搜索退化为仅匹配会话标题/工作区名”是外层体验/降级，不代表底层 FTS 查询可用。不要因为“工具在列表里”就认为全文搜索可用。

### 11.4 成本拆解：I/O、解压、JSON 解析、提取、拼接

#### 数据量（只读实测）

- 全机 `~/.dsh/sessions`：**1,233 个 `session.v4.jsonl.zstd`，935.3 MB**；单文件中位 355 KB、p90 1.88 MB、最大 18.2 MB。
- 一次真实 attach 的 286 个候选会话：**378 MB 压缩**；按本机实测约 3.2×，约 **1.2 GB 解压后**；**400,680 条事件**；**1,857 条真实用户提问**。
- 该 attach 的目标工作区（`dsh-capability-settings`）：**38 个会话 / 78.5 MB 压缩 / 262 MB 解压 / 82,136 条事件 / 325 条提问**。提问提取上限是 60 个会话（`session-questions.ts:83`），本样本 38 个全部会读。

#### 本机 warm 基准（只读，/tmp 脚本）

对 38 个目标会话逐个测：

| 阶段 | 耗时 | 占比 | 说明 |
|---|---:|---:|---|
| 读压缩文件（`fs.readFileSync`） | 124 ms | 4.6% | warm page cache；冷盘会更高 |
| zstd 解压（`zstd -dc`） | 646 ms | 24.0% | 含进程启动/管道开销；宿主用原生解码，通常更快 |
| 逐行 `JSON.parse` | 1,911 ms | **71.1%** | 82,136 行；这是 CPU 主项 |
| 用户提问提取 | 6 ms | 0.2% | 只遍历已解析事件，几乎免费 |
| 合计 | 2,687 ms | 100% | 不含宿主回放校验/克隆 |

对 286 个会话做单进程批量（避免 286 次进程启动）：

| 阶段 | 耗时 | 说明 |
|---|---:|---|
| `zstd -dc` 286 个文件 → 1.2 GB | 4.18 s | 含读 378 MB + 写 1.2 GB；宿主不写文件 |
| 逐行 `JSON.parse` + 提取 | 6.17 s | 400,680 行；1,857 条提问 |
| 合计 warm | **10.35 s** | 对比宿主受控 23.3–36.2 s（252 会话） |

**结论：**
- **JSON 解析是 CPU 主项**（38 样本 71%，286 样本约 60%）；zstd 解压次之；原始 I/O 在 warm 下占比很小（冷盘会上升）；提问提取/标题 fold/拼接/截断都 <1%。
- 宿主端到端比 warm 基准慢约 2–3.5 倍，差额来自：冷盘 I/O、`readStableJsonlFile` 的 stat/可能二次读（`generation.ts:257-281`）、`Session.create` 回放校验、`events.map(snapshotSessionEvent)` 全量克隆（`index.ts:200-210`；`corpus.ts:122-126`）、以及 16 路并发争抢。**这部分没有单独埋点，不能从现有记录精确拆分。**
- **同一“整包”下，`readSession` 比 `readTitleSnapshots` 更贵**：`readTitleSnapshots` 只用借来的 events 做一次 `foldSessionTitle`，不克隆事件（`corpus.ts:199-202`；`index.ts:265-276`）；`readSession` 还要 `Session.create` 回放并 `map(snapshotSessionEvent)` 克隆全部事件（`index.ts:198-212`）。所以 38 个提问会话的 `readSession` 成本可以和 286 个标题会话的 `readTitleSnapshots` 同一量级（前者单会话更重）。
- **是否一次读整个 jsonl**：是。`readStableJsonlFile` 直接 `fs.readFile(path)`（`generation.ts:270-272`）读整个文件；`readStoredLog` 解码整个 buffer（`session-persistence-jsonl/src/index.ts:803-815`）；`SessionHandle.read(offset,length)` 只是解码后切片（`storage.ts:120-180`）；`readSession` 返回全部事件。**代码里没有单文件大小上限**；唯一的“窗口”是 `readEvent` 的 `before/after ≤ 50`（`SESSION_QUERY_READ_WINDOW_MAX=50`），但它不减少底层读取。
- **拼接/截断**：`attachSessionQuestions` 对每会话最多 1200 字符、总量最多 45,000 字符（`config.ts:121-125`），最终 Jev 请求体远小于 1.2 GB 输入；这一段的 CPU/内存占比 <1%，不是瓶颈。
- **缓存**：持久化后端有一个 `coldLogMemo`，最多 2 条（`session-persistence-jsonl/src/index.ts:69`）；session-query 有 `preparedSessionCacheSize=5`（`dsh-session-query/src/config.ts:13-14`），只服务 `observeSession`，不服务 `readSession`/`readTitleSnapshots`。对 286 个会话的批量读取，这两个缓存基本不命中。

### 11.5 对 P0/P1 的影响

| 方案 | 能绕开“会话内容读取”吗？ | 对 attach 首调 | 对 confirm attach | 备注 |
|---|---|---|---|---|
| `headersOnly: true`（首次 new） | **能** | 不适用（new 不走 attach 问题） | 不适用 | 只 `listSessions`，0.2–2.3 s；不读标题/日志 |
| `headersOnly: true`（attach） | **部分** | 避开 286 个标题快照；**仍要读提问**（最多 60 个整包） | 避开 286 个标题快照；仍要 `collectWorkspaceSessions`（20 个整包） | 提问/会话列表是独立的 `readSession`/`readSessionsByIds` |
| context snapshot（confirm 复用） | **能，前提是 snapshot 里带够数据** | 不适用 | 可同时避开标题快照 + 会话列表 | 需要存 title/lastActive/archived/questions，或至少存候选与目标 |
| 标题 metadata index/cache | **能**（只替换 `readTitleSnapshots`） | 23–36 s → 0.3–1 s | 17–66 s 里的标题部分消失 | 风险是标题新鲜度 |
| 提问 cache（按 session revision） | **能**（只替换提问提取） | 20–30 s → 0.1–1 s（重复调用） | confirm 不跑提问，收益小 | 首次调用仍需读一次 |
| 只读 top-N 提问（10–20） | **部分**（少读几个整包） | 38 个 → 10 个，约 3–4× 少读 | 不适用 | Jev 会话段证据变少，需评测 |

**attach 首调的主因判定（F/I）：**
- 标题快照：受控 23.3–36.2 s（252 会话），占 attach 总耗时 58.6–61.2 s 的约 40–60%。
- 提问提取：受控 attach 总耗时减 context 后约 20–30 s，占约 35–50%。
- Jev 两段：1.6–5.0 s，占约 5–10%。
- `collectWorkspaces`/候选排序/`attachRecentSessionTitles`：毫秒到几十毫秒，不是主因。
- 所以：**attach 首调慢是“读会话内容”本身，不是候选算术，也不是 Jev。** 只优化 Jev/阈值不会解决 20–40 s 的等待。

### 11.6 优化选项（按收益/成本/风险排序）

| 选项 | 做法 | 预估收益 | 成本 | 风险 |
|---|---|---|---:|---|
| **1. 标题 metadata index/cache** | 用 `listSessions()` 的 header + 自维护/宿主 projection 的 title/lastActive；不要每次 `readTitleSnapshots` 全量 | 标题 23–36 s → 0.3–1 s；confirm 的 ⑮ 大头消失 | M（1–2 d） | 标题陈旧；需 registry rev 或短 TTL |
| **2. 提问缓存（按 session revision）** | 以 `lastActiveAt`/文件 revision 为 key，缓存每会话的用户提问；只重读变化的会话 | 重复 attach 20–30 s → 0.1–1 s；首次不变 | M（1–2 d） | 提问新鲜度；缓存失效策略 |
| **3. 只读 top-N 提问** | 只对最近活跃的 10–20 个候选读 `readSession`；其余只用标题 | 38 个整包 → 10 个，约 3–4× 少读（20–30 s → 5–8 s） | S/M（1 d） | Jev 会话段准确率下降，需评测 |
| **4. 后台 FTS5 索引 + `searchEvents`** | 在 worker/后台建索引，用 `eventFilters: type=user/message` + seq/time 范围分页查询，替代全量解析 | 查询 ms 级；不再逐次解包 | L（3–5 d + 运维） | profile 已记录：887 会话/631 MB 时索引 1.13 GB+WAL 998 MB，主线程建索引卡死；当前 1,233/935 MB 更重 |
| **5. 宿主 `readRecentEvents` / `readRecentUserMessages`** | 在持久化层按 zstd frame 索引/尾部偏移读最近 N 条，返回投影而不是全量事件 | 10–100×（按需读最后几帧） | L（5–10 d，宿主契约） | 需要 frame index/尾部读；fork/继承/替换事件语义要处理 |
| **6. 调并发（4×4 → 1×4 / 2×4）** | 减少 commander 的 4 chunk，让宿主 4 worker 自己调度；先做 A/B | 不确定；可能减少 IO 争抢，也可能更慢 | S（0.5 d） | 需要真实基准；不能凭感觉改 |
| **7. 用 `readEvent` 当“按需读”** | 只读一个事件 + 邻接窗口 | **不建议**：内部仍 `_corpus.load` 整包，省不了解析 | — | 会误以为优化了 |
| **8. 加大 `coldLogMemo`/prepared cache** | 缓存完整日志 | 对 286 个会话内存不可接受（1.2 GB+），且批量不命中 | — | OOM/GC 压力；不建议 |

**优先级建议：**
- **P0**：在 decision/context snapshot 里存“轻量会话元数据 + 提问摘要 + 目标”；确认路径不再 `readTitleSnapshots`/`readSession`。这和第 1 轮 P0 是同一件事，只是现在明确了它绕开的是“整包内容读取”。
- **P1**：标题 metadata index + 提问缓存 + top-N；attach 首调从 35 s 级别降到 8–10 s 级别。
- **P2**：后台 FTS5 索引或宿主 `readRecent*` API；这是结构性改造，不要在主线程重建索引（profile 已经踩过）。

### 11.7 证据与限制

**实测（F）：**
- commander 没有直接读会话 jsonl：全仓 `readFile`/`.jsonl`/`zstd`/`~/.dsh` 搜索结果只涉及 materials/window-page/commander 存储；会话读取全部经 `dsh-types.ts:125-133`。
- 调用链与整包读取：`cold-read.ts:32-56` 的 `handle.read(0, undefined)`；`generation.ts:257-281` 的 `fs.readFile`；`format.ts:388-484` 的逐行 `JSON.parse`；`session-query/src/index.ts:198-212` 的 `Session.create` 回放 + 全量克隆。
- 数据量：286 会话 / 378 MB 压缩 / 1.2 GB 解压 / 400,680 事件 / 1,857 提问（本次真实 attach 的 `prefilter.sessionIds`）。
- warm 基准：38 会话 2.687 s（读 124 ms、解压 646 ms、解析 1,911 ms、提取 6 ms）；286 会话 10.35 s（解压 4.18 s、解析 6.17 s）。
- live 搜索关闭：`~/.dsh/profiles/desktop/cordis.patch.yml:135-150`；`session-query-sqlite/src/index.ts:335-344`。
- 受控基准：`docs/validation/dispatch-fast-path.md`（252 会话；全量 23.3–36.2 s；header-only 0.323–0.488 s；attach 58.6–61.2 s）。

**限制（I/A）：**
- warm 基准未清 page cache；冷盘 I/O 会更高；没有在 live Host 上做逐节点插桩。
- 宿主回放校验/克隆/格式恢复的 CPU 没有单独测；只能从“warm 10.35 s vs host 23.3–36.2 s”推断其存在与量级。
- 搜索接口没有 live 性能数据：`openAt: never`，任何 search 在请求规范化前就失败；不能拿 SQLite FTS5 的文档性能当 live 实测。
- 4×4=16 并发只是代码路径推导，没有做 1×4/2×4/4×4 的 A/B；不能断言“降并发一定更快”。

### 11.8 本节结论

**标准接口 vs 自解包：宿主有标准接口，commander 没有自解包；但标准精确读取是“整包读取 + 回放校验”，不是按需/增量读取。** attach 的 20–40 s 主要来自：
1. `readTitleSnapshots` 对 286 个会话逐个整包解码（为了标题）；
2. `readSession` 对目标工作区最多 60 个会话逐个整包解码（为了几十条用户提问）；
3. 宿主对每个整包做回放校验/全量克隆，commander 随后丢弃绝大部分事件。

**因此 P0/P1 的正确方向不是“让 commander 少解析 jsonl”（它本来就没解析），而是：**
- **不要再为标题/提问付整包读取的代价**：decision snapshot、标题 metadata index、提问缓存、top-N；
- **长期**再考虑把全文搜索索引或“最近 N 条”读取下沉到宿主后台/持久化层，避免主线程整包解码。

---

## 12. 首次 new 派发 7.43s 分解（第 3 轮补充）

> 口径：13 次真实 first-new 工具调用（2026-12-01T16:25Z – 2026-12-02T07:25Z）。其中 **9 次 auto-dispatch、4 次 needs_confirmation**；7.426 s 是 13 次合并后的 p50，落在 **auto-dispatch** 样本上。**卡片路径（只出卡、不 spawn）的 p50 是 2.760 s，不是 7.43 s。**
> 数据来源：commander 会话 `tool/call`/`tool/result`、dispatch record、task record、工作会话 `turn/start` 事件；未改源码、未重启。

### 12.1 先校正一个口径：7.43 s 不是“首次出卡时间”

| 口径 | n | p50 | p95 | 范围 |
|---|---:|---:|---:|---:|
| first-new 全部（自动 + 出卡） | 13 | **7,426 ms** | 20,619 ms | 1,742–20,619 ms |
| first-new **auto-dispatch**（直接 spawn） | 9 | **10,431 ms** | 20,619 ms | 5,107–20,619 ms |
| first-new **needs_confirmation**（只出卡） | 4 | **2,760 ms** | 5,243 ms | 1,742–5,243 ms |

为什么 p50 落在 auto：9 次 auto 的耗时整体更高；排序后第 7 个是 auto 的 7.426 s。**所以 7.43 s 已经包含“建会话 + 能力判定 + agent 冷启动 + prompt 接纳 + 落库返回”；它不是“出卡”的成本。**
这也直接回答了“new 少了读日志为什么还有 7 s”：**它把 attach 的 20–40 s 日志读取，换成了 create + capability + prompt/agent 冷启动的 5–8 s。**

### 12.2 p50 样本逐节点拆解（实际 7,426 ms 的那一次）

样本：`task_mx4fcfey79beca` / `req-20261202-multicard-01` / `dec_5a2f8c30d2c9fbcbba0615d6`，2026-12-02T02:13:51.689Z 开始，02:13:59.115Z 结束。

| 节点 | 实测 | 占 7.43 s | 证据/算法 |
|---|---:|---:|---|
| 上下文 `collectDispatchContext(headersOnly)` | **213 ms** | 2.9% | `decision.createdAt - toolStart - jev`（header-only，不读日志） |
| Jev workspace 段 | **1,626 ms** | 21.9% | dispatch `jev.latencyMs` |
| 建 decision / 卡片决策 | < 10 ms | ~0.1% | 纯内存 + 候选计算；card 路径的 tail 实测 p50 17.5 ms |
| `controller.create`（会话记录） | **289 ms** | 3.9% | `capabilities.at - decision.createdAt` |
| capability rank/apply | **492 ms** | 6.6% | `capabilities.durationMs` |
| `controller.prompt` + agent 冷启动/接纳 | **4,630 ms** | **62.4%** | 工作会话首个 `turn/start` −（`capabilities.at + durationMs`） |
| task 落库 + dispatch/session 写入 + 工具返回 | **176 ms** | 2.4% | `tool/result.time - turn/start` |
| **合计** | **7,426 ms** | 100% | — |

**关键结论：p50 样本里最大的一段不是 Jev，也不是 capability，而是 `controller.prompt` 等到的 agent 冷启动/接纳，4.63 s，占 62%。**

工具自身开销：参数校验/scope 实测 <1 ms（3 次即时失败总耗时 7–14 ms）；output schema 校验、结果序列化和 `tool/result` 事件写入包含在最后 176 ms 的“落库/返回”里，没有单独拆分，相对 7.43 s <2%。

`controller.prompt` 的同步语义（宿主源码）：
- `spawn.ts:95` `await controller.prompt(...)`；
- `dsh-api-session-controller/src/commands.ts:324` 先 `resolveAgent`（冷会话要 resume/创建 Agent）；
- `commands.ts:376` `agent.followup(message)` 接纳消息；
- `commands.ts:386` 返回 `{ accepted: true }`。
- 它**不等待模型生成回复**，但**确实等待 Agent 冷启动 + prompt 被接纳**。所以 4.63 s 是“agent 冷启动/接纳”，不是“模型思考”。

> 注意：4.63 s 是从 capability 结束到工作会话 `turn/start` 的差值；它包含 `controller.prompt` 的 await，也包含 prompt 被接纳后调度到 `turn/start` 的时间。现有记录没有把这两者分开（§12.7）。

### 12.3 节点级 p50/p95（跨样本；中位数不可相加）

| 节点 | 路径 | n | p50 | p95 | 范围 | 说明 |
|---|---|---:|---:|---:|---:|---|
| 总耗时 | 全部 | 13 | 7,426 | 20,619 | 1,742–20,619 | n 小，p95 接近 max |
| 总耗时 | auto | 9 | 10,431 | 20,619 | 5,107–20,619 | 含 spawn |
| 总耗时 | card | 4 | 2,760 | 5,243 | 1,742–5,243 | 不含 spawn |
| 上下文 | auto | 9 | 371 | 2,267 | 8–2,267 | header-only；p50 样本 213 |
| 上下文 | card | 4 | 808 | 926 | 223–926 | header-only；含卡片前的上下文 |
| Jev | auto | 9 | 1,669 | 2,329 | 888–2,329 | workspace 段 |
| Jev | card | 4 | 1,806 | 5,006 | 903–5,006 | 5,006 是 `jev_unavailable`（network） |
| create | auto | 9 | 299 | 1,074 | 172–1,074 | `capabilities.at - createdAt` |
| capability | auto | 8 | 965 | 12,447 | 384–12,447 | 2/8 >10 s；p50 样本 492 |
| prompt/agent | auto | 8 | 4,602 | 6,860 | 2,441–6,860 | 冷启动/接纳，不是模型生成 |
| task 落库/返回 | auto | 9 | 223 | 493 | 108–493 | p50 样本 176 |
| 卡片决策 tail | card | 4 | 18 | 172 | 14–172 | decision + task proposed + SSE |

> 表里的 p50 是各节点各自的 p50，**不能相加得到 7.43 s**；7.43 s 的精确分解看 §12.2 的同一个样本。小样本（n=4/8/9）的 p95 接近 max，只能当“范围”看，不能当稳定分位数。

### 12.4 必要成本 vs 可优化

| 节点 | 是否必要 | 能否并行/延后/预热 | 判断 |
|---|---|---|---|
| 上下文 headersOnly 0.2–2.3 s | 必要（Jev 需要 workspace/session 证据） | 可缓存/预热 | 小头；p50 样本 0.21 s |
| Jev 1.6 s p50 | 必要（auto 门控/卡片分数）；显式 target 时可讨论跳过 | 外部 HTTP；默认在 create 前，不能与 create/capability 并行；显式 target 时可提前 create（见优化表） | 第二大；可缓存/跳过但影响置信度 |
| decision/卡片 <20 ms | 必要 | — | 可忽略 |
| `controller.create` 0.3 s | 必要（新会话身份） | 可预创建 blank session，但收益小 | 小头 |
| capability 1.0 s p50 / 12.4 s tail | 必要（按 capability-settings 过滤工具） | 可加超时/降级；与 agent 冷启动有潜在重叠；可异步 apply（面板支持 pending replay） | 中头；tail 可优化 |
| `controller.prompt` + agent 冷启动 4.6 s | **当前架构下必要**（新会话必须有一个 Agent） | 可预热 Agent/blank session pool；可异步接纳（先返回 queued） | **大头**；结构性优化 |
| task 落库/SSE/返回 0.2 s | 必要 | — | 小头 |
| 页面/SSE 渲染 | 不阻塞工具 | — | 工具不等待页面可见 |

**prompt 是否同步阻塞？** 是，`spawn.ts:95` 一路 await 到 `accepted`；但它只等到“Agent 接纳 prompt”，不等模型生成。**工具返回是否等待页面可见？** 否：`onPendingDispatch`/`onTaskUpdated` 只是 SSE `broadcast`（`index.ts:114-116`），没有页面 ack；`/commander/state` 实测 2–3 ms；客户端渲染异步。正常 SSE 下卡片 <1 帧可见；SSE 断线降级时客户端最多等 3 s 轮询（`store.ts:25-38`、`state.ts:26`），这是用户感知的旁路，不增加工具耗时。**capability 能否并行/延后？** 当前串行（`spawn.ts:67-98`：create → capability → prompt）；capability 需要 sessionId，不能与 Jev 并行；和 agent 冷启动有潜在重叠，但需要确认顺序/首轮工具可见性。面板已有 `pending_replay_on_agent_created` 语义（v0.2.9 报告 §9.1），理论上可先 prompt 后 apply，但 commander 目前不消费重放结果。

### 12.5 与 attach/confirm 对比：为什么 new 没读日志还要 7 s

| 路径 | 主要成本 | p50 |
|---|---|---:|
| first-new auto | create 0.3 + capability 1.0 + **agent 冷启动 4.6** + Jev 1.7 + context 0.4 | 10.43 s |
| first-new card | context 0.8 + Jev 1.8 + 卡片 0.02 | 2.76 s |
| first-attach | 标题快照 23–36 + 提问 20–30 + Jev 1.6–5 | 34.96 s |
| confirm new | 重新上下文 17–66 + capability + agent 冷启动 | 29.29 s（new 确认中位 32.13） |

- new 相比 attach **省掉了 20–60 s 的日志读取**，但新增了 **agent 冷启动 4.6 s + capability 1.0 s + create 0.3 s**；所以落在 5–10 s 是合理的，不是“还有隐藏的 30 s”。
- **没有“工具 → 页面 → Host”的多次往返。** 工具调用是 model → Host tool executor → dispatch service；页面只收 SSE，且工具不等待页面。唯一的网络往返是 Jev HTTPS（p50 1.6 s）。
- 所以 7 s 是**一条串行 Host 链**：context → Jev → create → capability → prompt/agent cold start → store；不是 UI 往返或反复序列化。

### 12.6 可优化项与对“首次出卡时间”的影响

| 优化 | 改动 | 对 7.43 s auto 的预估 | 对首次出卡（2.76 s）的影响 | 成本/风险 |
|---|---|---|---:|---|
| **预热 agent / blank session pool** | 在目标工作区预创建 blank session 并 `resolveAgent`，派发时复用 | **-4.0～-4.6 s** → 2.8–3.4 s | 无（卡片不 spawn） | L；需宿主/控制器支持 named blank session（DSH `createSession` 注释支持复用 blank session，`agent.ts:214-230`，但 commander 当前未用）；孤儿会话/资源风险高 |
| **异步 prompt 接纳** | `spawn` 先写 queued 并返回，后台 `controller.prompt`；失败再补偿 blocked | **-4.6 s 工具延迟**，但工作会话实际开跑时间不变 | 无 | L；投递失败/状态语义/可观测性，风险中高 |
| **显式 target 时跳过/缓存 Jev** | `candidate.mode=new` 且 workspace 已给定，auto 路径不再等 Jev workspace 段 | **-1.6 s** → 5.8 s | 卡片路径 -1.6 s（若也跳过）；但失去分数/门控 | S/M；只应在用户显式选择时做 |
| **Jev/context 缓存** | 按 task/prompt/workspace rev 缓存；重复派发复用 | 首次不变；重试 -1.6～-2.4 s | 重复出卡 -1～-2 s | M；陈旧/一致性 |
| **capability 外层超时/降级** | 3–5 s 硬超时；失败直接 degraded；必要时与 agent resolve 重叠 | p50 -0.3～-1 s；tail 12.4→3–5 s | 无（卡片不跑 capability） | S/M；能力降级率上升 |
| **create 与 Jev 并行（显式 target）** | target 已知时先 create，再等 Jev | -0.2～-0.3 s | 无 | S；需要保证 target 不被 Jev 改写 |
| **减少 post/SSE/返回** | 合并 store 写/广播；结果裁剪 | -0.1～-0.2 s | 无 | S；收益小 |
| **首次出卡专项：Jev/context 缓存/跳过** | 重复调用读缓存；显式 target 的首次调用可跳过 Jev | 不影响 7.43 auto | 重复出卡 **2.76 → 1.0–1.5 s**（估）；无缓存的首次出卡 Jev 1.6 s 是下限 | M；陈旧/候选过期；跳过 Jev 会失去分数/门控 |

**优先级结论：**
- 如果目标是“**首次出卡快**”：先做 **Jev/context 缓存/跳过**；agent 冷启动和 capability 不在这条路径上，改了也不会让卡片更早出现。
- 如果目标是“**自动派发/确认后的真正落地快**”：先做 **agent 预热或异步 prompt 接纳**（-4.6 s），再做 capability 超时/重叠（-0.5～-1 s）。
- 如果目标是“**总派发时间**”：P0 仍是确认路径复用上下文（§6 P0-1）；new 路径的 7 s 是另一条独立的、以 agent 冷启动为主的账。

### 12.7 数据缺口与建议补的 phase 计时

**缺口（不要编造）：**
- first-new 只有 13 个样本（9 auto / 4 card），p95 不稳定，n<20 的 p95 基本等于 max。
- 没有节点级埋点：4.63 s 的 prompt 段把“`resolveAgent` 冷启动”“`agent.followup` 接纳”“调度到 `turn/start`”混在一起；没有 `controller.prompt` 返回时刻。
- `controller.create` 的 0.3 s 是“decision → capability.at”的差值，可能含少量 create 后的准备，不是纯 create。
- 没有页面/SSE 的精确耗时；只有代码路径判断“不阻塞”和 `/commander/state` 2–3 ms。
- capability 只有合并后的 `durationMs`，没有 rank/apply 分段；`prompt` 没有宿主内部的 agent 启动分段。

**建议补的 phase（log-only 即可，不改行为）：**
1. commander `firstCall`：`contextMs`、`jevWorkspaceMs`、`jevSessionMs`、`decisionMs`、`totalMs`。
2. `spawnDispatch`：`createMs`、`capabilityRankMs`、`capabilityApplyMs`、`promptAdmissionMs`、`dbWriteMs`、`totalMs`。
3. 宿主 `commands.prompt`：`resolveAgentMs`、`followupMs`、`acceptedMs`；工作会话 `turn/start` 的 `time`。
4. 客户端：`sseReceivedAt`、`cardRenderedAt`（仅用于“用户感知”，不参与 Host 耗时）。
5. 用 `performance.now()` 单调时钟；把 phase 写进 dispatch record（或结构化日志），按路径（auto/card/attach/confirm）分别统计 30+ 样本。

### 12.8 本节结论

- **7.43 s 是 first-new 的合并 p50，且样本是 auto-dispatch；它不是“出卡时间”。** 出卡 p50 是 2.76 s；auto new 是 10.43 s。
- **7.43 s 的 p50 样本里：agent 冷启动/接纳 62.4%，Jev 21.9%，capability 6.6%，create 3.9%，context 2.9%，落库返回 2.4%。**
- **必要成本**：Jev（置信/候选）、context（证据）、capability（工具过滤）、agent 冷启动（新会话必须有 Agent）；其中 agent 冷启动是最大且最“固定”的一项。
- **可优化**：agent 预热/异步接纳（最大，-4.6 s，但结构性、风险高）；显式 target 跳过/缓存 Jev（-1.6 s）；capability 超时/重叠（-0.5～-1 s）；create 并行（-0.3 s）。
- **不要用 7.43 s 评估“首次出卡”**；卡片路径没有 spawn，优化 agent/capability 不会让卡片更早出现。要卡片快，先做 Jev/context 缓存。

---

### 附：证据文件索引

| 证据 | 路径 |
|---|---|
| 本任务派发记录 | `~/.dsh/storages/commander/dispatches/dec_45713154944c282b80871422.json` |
| 本任务 task record | `~/.dsh/storages/commander/tasks/task_mx5swq57d52753.json` |
| live 配置 | `~/.dsh/storages/commander/config/singleton.json` |
| live profile 的 session-query 挂载/关闭搜索记录 | `~/.dsh/profiles/desktop/cordis.patch.yml:135-150` |
| 宿主 session-query 源码（DSH 0.2.2-rc.3 app.asar） | `app.asar!/dsh/node_modules/@deepseek-ai/dsh-session-query/src/index.ts`、`corpus.ts`、`cold-read.ts` |
| 宿主 jsonl 持久化源码 | `app.asar!/dsh/node_modules/@deepseek-ai/dsh-session-persistence-jsonl/src/index.ts`、`generation.ts`、`format.ts`、`storage.ts` |
| 宿主 sqlite 搜索后端源码 | `app.asar!/dsh/node_modules/@deepseek-ai/dsh-session-query-sqlite/src/index.ts` |
| 宿主 session-query 工具源码 | `app.asar!/dsh/node_modules/@deepseek-ai/dsh-tool-session-query/src/operations.ts` |
| 指挥官会话事件日志 | `~/.dsh/sessions/--Users-lzx-Documents-deepseek-harness-commander--/session-c0034fe8-9ab2-42c5-b174-fd40036c8d07/session.v4.jsonl.zstd` |
| 能力诊断日志（仅时间戳） | `~/.dsh/logs/dsh-capability-diag.jsonl` |
| 受控基准 | `docs/validation/dispatch-fast-path.md` |
| 会话列表超时报告 | `docs/validation/dispatch-sessions-timeout-2026-12-01/REPORT.md` |
| 能力筛选 v0.2.9 报告 | `docs/validation/capability-filter-v0.2.9-2026-12-02/REPORT.md` |
| 派发门控契约 | `docs/architecture/implementation-plan.md` §9 |
| 状态机契约 | `docs/architecture/task-state-machine-final.md` |
