# 给已开工任务补依赖（人用入口）· 评估

> 日期：2026-12-10（Asia/Shanghai）
> 任务：`task_mxg8phn20c80c6`（normal，工作区 `dsh-commander`）
> 基线：`dsh-commander` v0.3.21（master `6388bdd`；0.3.20 边级档位 `e1b40e5` 已上线，0.3.21 为
> `output.schema` 修复 `a8a2bca`）
> 承接：已验收卡 `task_mxg7vdgl8f9be7` 的 **F2**（没有「不打断任务、直接给已开工任务补依赖」的入口）
> 状态：**评估稿（只做评估）**。本轮不改功能代码、不发版、不安装、不提交
> `dependency-gate-*` 未跟踪文档（含本文件本身，按前几轮口径保持未跟踪）。

---

## 0. 结论速览

| # | 问题 | 结论 |
|---|---|---|
| 1 | 该不该有这个入口 | **该有，但立项定位要改**。本卡原动机「下游先开跑、再验收上游」的**时序**诉求已被 0.3.20 的 `report` 档覆盖（边已存在时）；剩余真实缺口是「边在下游开工后才发现/才成立」，入口应按**关系补录**立项，优先级中低。 |
| 2 | 谁能用 | **v1 只给人**。指挥官保持现状（可建议、不可写）；若后评估确认往返成本高，再开「指挥官只增不删」作为第二阶段。 |
| 3 | 允许哪些状态 | `draft / proposed / queued / running / review / blocked(任意 round)` 允许；`done / cancelled / archived` 拒绝；任务有未决派发确认时拒绝。 |
| 4 | 补完是否立即生效 | **只对下一次派发生效**（首派/续派/返工），当前 turn 不暂停、不打断；要立即停用独立的人 `pause`，不要做「补边即暂停」。 |
| 5 | 语义冲突 | 系统没有「`running` ⇒ 门控已满足」的不变量；门控只是派发前条件（`recover` 本就不检查）。补边不制造新的非法状态，但看板文案要把「等待」读成「下一轮等待」。 |
| 6 | 与 0.3.21 边级档位的关系 | **互补、不合并**：档位管「已有边何时放行」，补边管「边是否存在」。`report` 档吸收时序诉求，不吸收关系补录；不建议把补边做成 `report` 的替代。 |
| 7 | 推荐方案 | **方案 A：人专用依赖编辑器（补/删边）+ 补投接线 + 审计**，约 **3–4 人日**；方案 B（再加指挥官只增不删）约 3.5–5 人日；方案 C（只放开 `blocked round≥2` + 文档）约 0.1–0.2 人日，但不解决 `review`。 |

---

## 1. 基线与证据口径

本文事实分三级，避免把「旧结论」当「本轮实测」：

| 级别 | 来源 | 用途 |
|---|---|---|
| 代码 | master `6388bdd` 的 `src/host/**` 与 `src/client/**` | 行为判断的主证据；行号见 §9 |
| 实跑 | 已归档的隔离真实 Host e2e：`handoff-e2e` 36/36（v0.3.19）、`handoff-e2e` 48/48（v0.3.20，含 GATE/F1） | 「`set_dependencies` 拒绝 running/review」「`[task-handoff]` 恰好一条」等实测事实 |
| 现场 | `docs/validation/gate-report2-2026-12-10/`、`gate-tier-2026-12-10/`、`gate-dual-2026-12-10/`、`gate-mixed-2026-12-10/`（**均未跟踪**） | `report` 档「上游 review 即放行下游」的线上行为 |
| 契约 | `task-state-machine-final.md` §5/§6、`dependency-gate-contract-patch.md` §2–§4 | 设计口径；两者与代码一致时引用 |

> 说明：`dependency-gate-contract-patch.md`、`dependency-gate-acceptance-review-*.md` 与上述
> `gate-*` 验证目录目前都未提交（见 `docs/validation/release-v0.3.21-2026-12-10/REPORT.md` §1 的
> 未提交清单）。本文引用它们只作为实现与现场证据，不改变其未跟踪状态。

---

## 2. 现状：能做什么、不能做什么

### 2.1 唯一写入口与状态守卫

`set_dependencies` 的守卫是硬编码的（`packages/dsh-commander/src/host/tools/index.ts:898-901`）：

```ts
if (!(task.status === 'draft' || task.status === 'proposed' || (task.status === 'blocked' && (task.round ?? 1) === 1))) {
  return failure('invalid_status', `set_dependencies is only allowed in draft/proposed/blocked(round 1), current ${task.status}`)
}
```

配套事实：

- **人没有依赖写入口**：看板只显示依赖，`PATCH /commander/board/tasks/:id` 的白名单只有
  `priority|title|requirement`（`src/host/board/service.ts:209-211`）；人路由只有
  `accept/archive/restore/cancel/pause/continue/repair-reply` 与逐边改档位
  `POST /commander/tasks/:id/dependencies/:depId/unlock`（`src/host/api/server.ts:697-716`）。
  2026-12-09 的 v1 评估已指出「人不能新增/删除依赖，依赖只能指挥官改」是真实缺口。
- **校验是完整的**：`validateDependsOn` 校验 ≤5、非空、无重复、非自身、目标存在、不得指向
  `cancelled` 或「非 done 归档」、全图无环（`src/host/tasks/dependencies.ts:192-222`）。
- **有未决派发确认时拒绝**（`tools/index.ts:832`），与 `edit/block/recover` 一致。
- **审计已具备**：成功写入时写 timeline `type:'set_dependencies'`、`actor`、`changes[{field:'dependsOn',
  before, after}]`、`deps{added,removed}`（`src/host/tasks/audit.ts:73-88`）；拒绝时实测不改
  `dependsOn`、不改 version（`handoff-e2e` 证据 `12-set-dependencies-running.json` /
  `16-set-dependencies-review.json`）。

### 2.2 门控在哪些地方被评估

| 位置 | 评估什么 | 说明 |
|---|---|---|
| `commander_task_dispatch` 首次调用 | `gatingMet(task)` | 不满足 → `dependency_unmet`，**不生成确认卡**（`src/host/dispatch/service.ts:664-667`） |
| `commander_task_dispatch` 确认调用 | 同上 | 写循环内重读，避免与 accept/编辑竞态（`service.ts:1029-1032`） |
| `ready` / `dispatchable` | `isReady` = `draft/proposed` 且门控满足 | 只对可派发状态有意义（`dependencies.ts:91-93`、`src/host/query/tasks.ts:270-271`） |
| 看板/详情 | `gatingWaitingFor`、`dependencyEdges` | 所有状态都下发，用于 chip 与抽屉（`src/host/api/state.ts:203-255`） |
| 提醒 | `readyDependents` / `backfill` | 只挑 `draft/proposed`（`src/host/tasks/notifications.ts`） |

**不在以下位置评估**，这是本轮语义判断的关键：

- `turn/start`（工作会话开始跑）：不检查依赖；
- `commander_task_report`：不检查依赖，`running/queued/blocked` 与自动待报 `review` 都能报告；
- `recover`：`blocked→running` 只要求 `primarySessionId`（`state-machine.ts:159-165`），**不检查门控**。

所以「`running` 且门控未满足」不是新状态：现有「`block → set_dependencies → recoverTo running`」的
绕行路径已经能构造它（`handoff-e2e` S1/S2 就是这么做的）。门控的语义是**派发前条件**，不是运行期不变量。

### 2.3 三条现实路径的可达性

设下游 `B` 已开工，上游 `A` 未满足门控；`B` 当前状态分 `queued/running/review/blocked`：

| 路径 | 可达状态 | 是否打断 | 丢失项 | 结论 |
|---|---|---|---|---|
| **现状：先 block 再补，再 recover** | 仅 `queued/running` 且 `round=1`；以及「`turn/end` 自动进 review、`reportPending` 还在」的窄窗口（先 `report(blocked)` 落 blocked，再补）。`review` 报告已交付后**完全不可达**；`blocked round≥2` **不可达** | **打断**：`block`/`report(blocked)` 默认先 `stopTaskSessions` → `sessionController.cancel`（`stop-sessions.ts:68-77`）；`recover` 只改状态，**不唤醒、不投递**（契约 §5.4） | 当前 turn 的工作；`recoverTo running` 后任务显示 running 但会话 idle，需要外部再唤起 | 唯一现有路径，但覆盖不全且代价高（F2 的原始结论） |
| **把依赖当新建任务重开** | 任意 | `B` 在 `running` 时仍要先停会话（否则 attach 被占用拒绝）；`B` 在 `review` 且会话 idle 时可不打断 | **任务身份断裂**：轮次、验收、时间线、`primarySessionId` 绑定都留在旧卡；旧卡要 cancel/archive；新卡可 attach 同一会话保留对话 | 可行的人工替代，但不是「编辑」而是「换卡」 |
| **干脆不允许后补** | — | 不打断 | 图上没有边；下一次续派/返工**不被门控**；上游 accept/report 时**没有 `[task-handoff]`**（`dependentsOf` 找不到 B）；只能靠 prompt 口头约束 | 零成本，但把风险留在人的记忆里 |

补充两个精确事实，决定上表：

1. **`review` 已报告后无法 `block`**：`pause` 路由只接受 `running/queued/blocked`
   （`board/service.ts:333-337`）；`performBlock` 只接受 `draft/proposed/queued/running`
   （`actions.ts:137-139`）；`review→blocked` 仅当 `reportPending` 存在时允许指挥官工具做
   （`state-machine.ts:147-149`）。`review` 只留下 accept / continue / rework / cancel / archive。
2. **`round≥2` 的 blocked 不能补**：守卫要求 `(task.round ?? 1) === 1`；`round` 在续派/返工时 +1
   （`dispatch/service.ts:422-449`）。所以「返工过一次」的任务再也走不了这条绕行。

> 重开的精确代价：同一会话可以承载多个任务，但 `sessions` link 只存**最后一个**任务
> （`src/host/tasks/session-occupancy.ts:1-3` 的注释）；新卡 attach 后旧卡的会话关联会被覆盖，
> 这也是「双卡共会话」风险（§3.3、§6）的来源。

### 2.4 打断的真实代价（F2 的量化口径）

`handoff-e2e`（v0.3.19，隔离真实 Host，36/36 PASS）记录的可构造路径是：

```
B 真实 dispatch 跑过一轮
→ report(blocked)：置 blocked（round=1），停止会话
→ set_dependencies(B,[A])：唯一允许的补依赖入口
→ recoverTo running / review：状态与 primarySessionId 保留，但 recover 不唤醒会话
→ 人 accept(A)：B 收到恰好一条 [task-handoff]
```

代价不是「多一次点击」，而是：当前 turn 被 `sessionController.cancel` 中断；`recover` 之后会话仍是
idle，任务状态却已经是 `running`（或 `review`），需要人/指挥官再想办法把会话接上；且这套路径对
`review`（报告已交付）与 `round≥2` 直接不可达。**这正是「不打断补边」的价值所在**，也是本文认为
入口值得做的核心理由——不是为了让下游更早开跑（那已由 `report` 档解决），而是为了让「晚发现的边」
不必以中断为代价。

### 2.5 `[task-handoff]` 的现状

- 触发点：`accept` 首次成功（`tasks/actions.ts:99`）与 `report` 成功且进入 `review`
  （`tools/index.ts:1640,1673`）都会调 `afterHandoff`。
- `afterHandoff` 先给**已开工**（`queued/running/blocked/review`，`notifications.ts:75`）的后继补投
  `[task-handoff]`，再给 `draft/proposed` 且 `ready` 的后继入队 `[task-unblocked]`
  （`notifications.ts:377-380`）；去重落在下游任务的 `handoffSeen`（≤50 键，Host 重启不重复，
  v0.3.20 F4）。
- **缺口**：`set_dependencies` 成功后只调 `afterTasksChanged(taskId)`（`tools/index.ts:934`），
  它只做 `ready` 提醒，**不会**给「已开工、刚被补上新上游边」的下游补投交接材料。补边后若新上游
  早已有 `acceptNote`/`reportSummary`，指挥官不会收到任何材料，直到上游下一次 report/accept。

### 2.6 0.3.20/0.3.21 的边级档位现状

- `unlock?: Record<depId,'done'|'report'>` 存在**下游**任务上；缺省 `done`，旧数据零迁移；只由人经
  `POST /commander/tasks/:id/dependencies/:depId/unlock` 修改（`handlers.ts:723-780`），
  指挥官工具传 `unlock` 直接拒绝（`tools/index.ts:895-897`）。逐边档位路由不限制任务状态——只要
  边已存在，`review/running` 的下游也能改档；所以「边存在、只是忘了设 report」不需要补边入口。
- 门控谓词：`done` 档 = 上游 `done` 或 `done→archived`；`report` 档 = 上游 `review` +
  `reportPending` 已清 + `reportOutcome='delivered'`（旧数据用 `review + reportSummary` 兼容）
  （`dependencies.ts:14-21,27-32,52-58`）。
- 现场证据（未跟踪）：`gate-report2-2026-12-10/DOWNSTREAM-DUAL-REPORT.md` 记录两条 `report` 边的
  上游都停在 `review`、下游已被放行并进入 `running`；`gate-tier-2026-12-10/DOWNSTREAM-REPORT.md`
  记录「报告后档在上游 review 阶段即放行」，同目录 `DOWNSTREAM-ACCEPT.md` 记录「验收后档要等
  done」。0.3.20 的隔离真实 Host e2e 也覆盖了 GATE 场景（`handoff-e2e` 48/48，
  `docs/validation/dependency-gate-2026-12-09/REPORT.md` §4）。

---

## 3. Q1：该不该有这个入口

### 3.1 先纠正一个前提：原卡的「补投场景」已被 `report` 档覆盖

本卡背景写的是「下游先开跑、再验收上游目前只能走 report(blocked) → set_dependencies → recover」。
这句话在 0.3.20 之前成立；0.3.20 之后，只要**边已存在**，把该边设为 `report` 档即可（逐边档位路由
不限制任务状态，下游已开工也能改）：

1. 上游 `A` 报告交付 → 进入 `review`（`reportPending` 清）；
2. 下游 `B` 的 `A` 边为 `report` 档 → 门控立即满足 → `B` 可派发、可运行；
3. 人稍后再验收 `A`；`B` 同时会经 `[task-handoff]` 拿到 `A` 的 `acceptNote`（或
   `reportSummary` 兜底），下次写 prompt 时带上。

`gate-report2` 的现场记录（两条 `report` 边、两个上游都还是 `review`、下游已经 `running`）就是这条
路径的实测。**所以「下游先跑、上游后验收」不再是需要补边的场景；它是 `report` 档的正常用法。**
本卡真正剩下的缺口只有一个：**边在下游开工之后才被发现/才成立**（下文称「关系补录」）。

### 3.2 「有它」解决什么

| # | 收益 | 现状下的损失 |
|---|---|---|
| R1 | 关系真相：看板依赖条/连线/闭环/搜索过滤与实际一致 | 图是错的，直到人工重开卡 |
| R2 | 下一轮门控：`review→queued` 续派、返工、首派自动等上游 | 只能靠 prompt 口头约束，命令工具不会拦 |
| R3 | 不打断：不用 `block→recover` 的会话中断 | 中断 turn；`recover` 不唤醒；覆盖不到 review/round≥2 |
| R4 | 覆盖 `review`：已报告待验收的任务也能补 | 现状**完全不可达**（见 §2.3） |
| R5 | 覆盖 `blocked round≥2` | 现状守卫直接拒绝 |
| R6 | 交接材料：补边后把新上游已有的 `acceptNote`/`reportSummary` 补投给指挥官 | 现状要等上游下一次 report/accept，可能永远等不到 |
| R7 | 审计/可撤销：谁在何时补了哪条边、原值是什么 | 现状只有指挥官工具；人无入口 |

### 3.3 「没有它」用什么替代（至少三种）

| 维度 | 有入口（方案 A） | 替代 1：先 block 再补（现状唯一路径） | 替代 2：把依赖当新建任务重开 | 替代 3：干脆不允许后补 |
|---|---|---|---|---|
| 可达状态 | `draft/proposed/queued/running/review/blocked(任意 round)` | `queued/running` 且 round=1；以及自动待报 review 的窄窗口 | 任意（新建卡） | — |
| `review`（报告已交付）能否补 | 能 | **不能**（无法 block） | 能（取消/归档旧卡 + 新建） | 不能 |
| `blocked round≥2` 能否补 | 能 | **不能** | 能 | 不能 |
| 是否打断当前 turn | **不打断** | **打断**（`stopTaskSessions`） | running 时同样要停；review 空闲会话可不打断 | 不适用 |
| 是否保留会话 | 保留 | 保留 `sessionId`，但会话被停、`recover` 不唤醒 | 可 attach 同会话（review 空闲时），但任务身份变了 | 保留 |
| 是否保留任务历史 | 保留 | 保留 | **丢失**（轮次/验收/时间线留在旧卡） | 保留 |
| 下一轮是否门控 | 是 | 是 | 是 | **否** |
| 交接材料能否补投 | 可（补边后触发） | 可（accept 后触发） | 可（新边，等上游下次 accept/report） | **不可**（没有边） |
| 审计 | timeline `actor=user` + before/after | timeline `actor=commander` | 新卡 + 旧卡取消 | 无 |
| 人工操作成本 | 一次编辑 | 多次：block → get → 补 → recover → 等 | 多次：停/取消旧卡 → 建新卡 → 派发/attach | 零 |
| 实现成本 | 3–4 人日（方案 A） | 0（现状） | 0（人工操作） | 0 |
| 残留风险 | 误加/成环/下一轮被挡 | 中断 + 覆盖不全 + recover 语义坑 | 任务身份断裂、双卡共会话、历史分散 | 图失真、无门控、无交接 |

**三个替代各自的致命点**：

- 替代 1 的「review 已交付后不可达」不是理论问题：`review` 是任务停留时间最长的状态之一，也是
  「下游已跑完一轮、人还在验收上游」最常见的时点；这条替代恰好在最需要的时候失效。
- 替代 2 的「重开」在 `running` 时并不省打断（仍要停会话才能 attach），且旧卡的验收/轮次历史
  留在回收站；它是「换任务」，不是「补关系」。
- 替代 3 的「不补」会让 `dependsOn` 与真实关系脱节；后续返工/续派不受门控，`[task-handoff]` 也
  不会到达（`dependentsOf` 只认 `dependsOn`），等于把风险完全交给人的记忆。

### 3.4 判定

**该有。** 但优先级和叙事要改：

- 不要以「下游先跑、上游后验收」立项——这条已由 `report` 档覆盖；
- 以「**关系补录：下游开工后才发现/才成立的边**」立项，价值是 R1–R7；
- 如果用户只想要最小成本，方案 C（文档 + 放开 `blocked round≥2`）可以先做，但它不解决 `review`，
  也不消除打断；建议至少把「`report` 档 + 重开」写成正式替代路径，再决定是否做 A。

---

## 4. Q2：若做，约束怎么定

### 4.1 谁能用：v1 只给人

| 操作 | 人 | 指挥官 | 理由 |
|---|---|---|---|
| 新增依赖（只增） | ✅ 新入口 | ❌ v1 不变（方案 B 再开「只增不删」） | 补边会改变「下一轮能不能派发」，属于调度约束；与 `unlock`/`accept`/`cancel` 的人专用边界一致 |
| 删除依赖（放宽） | ✅ 新入口 | ❌ 现状与建议一致 | 删边 = 放宽门控；指挥官若能删，等于变相放行（v2 评估 §5.4 的原则） |
| 改档位 | ✅ 现有 `unlock` 路由 | ❌ 契约明确拒绝 | 同上 |
| 暂停/停止会话 | ✅ `pause` | ✅ `block` | 已有边界，不改 |

选「只人」而不是「人+指挥官」的四个具体理由：

1. **与代码现状冲突最小**：放宽工具守卫会直接推翻 `handoff-e2e` R1 的两条拒绝断言
   （running / review）与 `tests/integration/task-update-tools.test.ts` 的 queued 拒绝用例；新开人路由
   不动这些契约。
2. **审计 actor 干净**：人写 `actor=user`，指挥官写 `actor=commander`；两者混用会让「谁决定等上游」
   变得难追。
3. **避免指挥官给自己加隐形刹车**：指挥官给 `review` 任务补边后，它自己的下一次续派就会被
   `dependency_unmet` 挡住；这应当是人知情的决定，而不是指挥官单方面的调度选择。
4. **本卡本来就是「人用入口」**：指挥官发现晚依赖时，在回报里说明「建议给 B 补 A 依赖」即可；
   人到看板一步完成，往返只有一次。

> 方案 B（第二阶段）的边界若要做：**只增不删、任何非终态、不写 `unlock`**；删边/放宽仍只人。
> 这样即使指挥官判断错，人仍能用「删边」兜底，且不会出现「指挥官放宽门控」的越权。

### 4.2 状态白名单

| 状态 | 补边 | 理由 | 生效点 |
|---|---|---|---|
| `draft` | ✅（现状已允许） | 未派发，纯规划 | 立即影响 `ready`/首个 confirm |
| `proposed` | ✅（现状已允许） | 同上 | 同上 |
| `queued` | ✅ 新 | 已派发、首条消息已投递；改关系不改变这条消息 | 下一次派发（本轮已投递的消息不可撤回） |
| `running` | ✅ 新 | 当前 turn 不受影响；补边是给「下一轮」加约束 | 下一次派发（`turn/end→review` 之后） |
| `review` | ✅ 新 | **唯一能不打断地补边的窗口**；补完续派/返工被门控 | 下一次 `continue/rework` 派发 |
| `blocked`（含 round≥2） | ✅ 新（放宽现状 round=1） | 已停，无运行期副作用；补完可决定 recover 到哪 | 下一次派发（注意 `recoverTo running` 不检查门控） |
| `done` / `cancelled` / `archived` | ❌ | 终态；补边无意义且会制造不可解释的门控 | — |
| 有未决派发确认 | ❌ | 与 `edit/block/recover` 一致，避免和确认卡竞态（`tools/index.ts:832`） | — |

`blocked` 为什么要放开 round≥2：round 限制原本是「依赖编辑只在开工前」的副产物；补边入口既然承认
「开工后也能改」，继续按 round 拦就没有语义依据——`blocked` 已经停了，round 多少都不影响写边的安全性。

### 4.3 补完是否立即生效：只对下一次派发生效

| 下游状态 | 补边后立即发生什么 | 下一次派发 |
|---|---|---|
| `draft/proposed` | `gatingWaitingFor`/`ready` 立即变；若所有边满足，`afterTasksChanged` 入队 `[task-unblocked]` | 立即（confirm 前会再校验一次） |
| `queued` | 无状态变化；首条消息已在途 | 本轮跑完 → review → 下一次派发被门控 |
| `running` | 无状态变化；当前 turn 继续 | 同上 |
| `review` | 无状态变化；chip 显示「等待」 | `continue/rework` 派发被 `dependency_unmet` 拦住 |
| `blocked` | 无状态变化 | `recoverTo running` **不检查门控**（显式越权）；之后的下一次派发才检查 |

**不采用「已成行的下游重新等门控」**：那等价于自动暂停，会重蹈 F2 的打断成本，而且当前 turn 的
产出可能已经有效。门控本来就是派发前条件；把「补边」解释成「立即停工」是语义扩张，不建议。

**不采用「自动暂停」**：要立即停就用人 `pause`（会 `stopTaskSessions` 并写 `blocked(manual)`），
这是一个独立、显式、有 reason 的动作；补边只做关系，不做执行控制。两者分开，审计才不会混。

### 4.4 要不要打断当前会话：不打断

补边路由**不调用** `stopTaskSessions`，不取消 turn，不改 `primarySessionId`，不写 `block`。
它只写 `dependsOn`（+ `unlock` 归一化 + timeline + 通知）。这是本入口存在的全部意义。

### 4.5 档位默认与「同一事务选档」

- 默认 `done`（最严，与旧数据一致，零迁移）。
- 人若想让新边按「报告后」放行，**推荐 v1 沿用已有逐边浮层**再改一次（第二次写入，独立审计），
  而不是在补边对话框里同事务写 `unlock`。理由：`unlock` 的审计语义是「放行策略变更」，与
  「关系补录」是两件事；合并写入会让一条 timeline 同时表达两种决策，回看时难拆。
- 如果实测发现「补边后必改档」占多数，再评估在补边对话框里加一个「档位」选择，但仍落两条
  change（`dependsOn` + `unlock.<id>`）并标明来源。这是 UX 优化，不是 v1 必需。

### 4.6 删除/放宽：只人，且与「补边」同一入口

- 人可以在同一编辑器里删边（包括从已开工任务删）。删边 = 放宽门控，必须人做。
- 指挥官 v1 不能删；方案 B 也只增不删。
- 删边后要清 `dependencyNotifiedAt`、归一化 `unlock`（丢被删边的档位）、必要时重新入队/补投。

### 4.7 入口形态与并发

- **形态**：任务抽屉「依赖」区加「添加依赖」+ 每行「移除」；添加时从看板可见任务里选（≤5，
  搜索标题），确认框明确写「该任务正在运行；补边只影响下一次派发，不暂停当前会话」。
  逐边档位仍用现有 chip 浮层；补边成功给 5 秒「撤销」（复用放宽档位的交互模式）。
- **API**：新增人专用 `POST /commander/tasks/:id/dependencies`
  body `{dependsOn: string[], expectedRevision?: number, reason?: string}`（全量替换，语义同
  `set_dependencies`；也可拆 add/remove 两个 action，但全量替换更容易做 CAS 与撤销）。
  校验复用 `validateDependsOn`，并在写事务内**再校验一次**（单进程 Node 下 mutate 是同步的，
  可消除「预检通过、写时成环」的并发窗口）。
  不走现有 `PATCH /commander/board/tasks/:id`：那条路是「展示元数据」通道，白名单只有
  `priority/title/requirement`，且带 30 秒合并注入与 `board_edits` 幂等；依赖变更需要立即生效、
  CAS、专属审计与 handoff 补投，独立路由更干净。
- **并发**：`expectedRevision` CAS，冲突 409 并要求刷新；有 pending dispatch 时 409；
  写后广播 `task.updated` + 调 notifier。
- **审计**：timeline `type:'set_dependencies'`、`actor:'user'`、`changes[{field:'dependsOn',
  before, after}]`、`deps{added,removed}`、可选 `reason`；文案「用户补依赖（任务已开工）」。
- **撤销**：5 秒内用旧数组再写一次（带同一 `expectedRevision`）；过期后靠再编辑。没有通用 undo，
  但「写回旧值」在 CAS 下是安全的。

---

## 5. Q3：语义冲突

### 5.1 补边后上游未验收时，已在跑的下游算不算违规

**不算。** 依据：

- 代码里不存在「`status=running` ⇒ `gatingMet=true`」的断言；`turn/start`、`report` 都不查门控
  （§2.2）。
- 现有 `block → set_dependencies → recoverTo running` 已经能构造「running + 门控未满足」；
  `handoff-e2e` S1/S2 就是靠这个构造的。补边只是让这个状态更常见，**没有引入新的非法状态**。
- 门控的契约定位是「派发前守卫」（`task-state-machine-final.md` §6.2），不是运行期不变量。

**但需要把「等待」的读法改掉**：`running` 卡上的依赖 chip 不能写「等待 A 验收」，否则会让人以为
任务没在跑。建议文案改成「下一轮等待 A（验收后/报告后）」；`blocked` 卡同理。若未来要定义
「running + 未满足」为异常，建议先做**可见性**（抽屉/卡片标注），不要自动停。

### 5.2 门控对在跑任务是「暂停」还是「只影响下一轮派发」

**只影响下一轮派发。** 理由：

- 与现有门控的唯一执行点一致（dispatch）；
- 不重蹈打断成本（§2.4）；
- 当前 turn 的产出可能已经有效，自动停会制造半成品；
- 需要立即停的场景真实存在，但应由人显式 `pause`（有 reason、可审计、会停会话），
  而不是由「补边」这个关系编辑动作隐式触发。

### 5.3 与 `[task-handoff]` 补投如何配合

补边成功后，按下游状态分三路（建议新增 notifier 方法 `afterDependenciesBackfilled(downstreamId)`）：

| 下游状态 | 新上游是否已有材料 | 动作 |
|---|---|---|
| `draft/proposed` | 任意 | 走现有 `afterTasksChanged(taskId)`：若因此 `ready` 且 `dependencyNotifiedAt` 为空，入队 `[task-unblocked]`（带全部上游材料）；不 ready 则只清 `dependencyNotifiedAt` |
| `queued/running/blocked/review` | 有 `acceptNote` 或 `reportSummary` | **立即补投一条 `[task-handoff]`**（只针对新边/新材料的 `handoffSeen` 去重）；文案沿用现有「不要重复派发、不要改状态、下次写 prompt 带上」 |
| `queued/running/blocked/review` | 没有材料（上游还在 running/blocked，或报告为空） | 不投；等上游下次 `accept`/`report delivered` 时，`afterHandoff(upstreamId)` 会经 `dependentsOf` 找到这条新边并投递 |

补投顺序：**先写边、再投递**，这样注入里的 `dependsOn=` 与 `commander_task_get` 一致。若同一次
补边新增了多个上游，按 `dependsOn` 顺序收集，一次补投**一条消息**（内含全部新上游材料，去重键不变）。

**可选（建议 v2 再做）**：给指挥官投一条 `[task-dependencies-changed]`（「B 被补上了 A 依赖，
下一轮将等待 A（验收后）」），让它在下次派发前就知道。v1 可以不做——下一次 `dependency_unmet`
的文案会点名边与档位，信息足够；先做会多一条注入通道和一套去重键。

### 5.4 与 report / 续派 / 返工 / recover 的交互

| 交互 | 行为 | 说明 |
|---|---|---|
| `commander_task_report` | **不检查门控** | 运行中的 B 仍可报告；`delivered/partial` → `review`，`blocked` → `blocked`，`no_progress` → `running`。报告本身不会因补边被拒 |
| 续派（`review` → 派发新一轮） | **被门控** | `dispatch` 首次与确认两处都查 `gatingMet`；未满足 → `dependency_unmet`，不建卡 |
| 返工（`review→queued`） | **被门控** | 返工走 `continue` 批注 + 指挥官 `dispatch`，同样过门控；若上游未满足，返工也会被挡。逃生口：删边、改 `report` 档（上游已 delivered 时）、验收上游 |
| `recoverTo running/review` | **不检查门控** | 显式越权路径：补边后仍可 recover 到 running 继续当前轮。这是现有契约，不建议改（改了会破坏 `handoff-e2e` 的构造路径）；但文档与提示要写明「recover 不是门控逃生口，是当前轮续跑」 |
| `turn/end` 自动进 review | 不受影响 | 回合结束仍 `running→review` + `reportPending`；补边不会阻止进 review |

### 5.5 看板展示冲突

| 现象 | 现状 | 建议 |
|---|---|---|
| `running` 卡显示「等待 A 验收」chip | 会显示（chip 对所有状态渲染，`BoardPage.tsx:1095-1140`） | 文案改「下一轮等待 A」；tooltip 说明「当前轮不受影响」 |
| 上游卡「阻塞 N」把已开工下游计入 | `blockingDownstreamCount` 统计所有未终结下游（`dependencies.ts:111-121`） | 语义是「下一轮会被挡」，不是「下游在等」；tooltip 说明；可选加「后补」标记 |
| 抽屉「等待」计数 | `gatingWaitingFor` 对所有状态都算 | 同上；对 started 状态加「下一轮」前缀 |
| 时间线 | `set_dependencies` 行会显示 | 补边写 `actor=user`；文案「用户补依赖（任务已开工）」，与指挥官的「指挥官更新依赖」区分 |

---

## 6. Q4：风险与兜底

| # | 风险 | 触发 | 影响 | 兜底/建议 |
|---|---|---|---|---|
| R1 | **误加依赖把在跑任务卡死** | 给 `running/review` 的 B 补了未满足的 A 边 | B 下一次续派/返工被 `dependency_unmet` 挡住 | 不是永久死锁：上游 `done/cancelled/archived` 都满足边；人可删边、改 `report` 档（若 A 已 delivered）、验收 A、取消 B。UI 加确认文案 + 5 秒撤销；错误文案点名边与档位 |
| R2 | **依赖成环** | 补边形成 A→B→…→A | 图无效、门控永假 | `validateDependsOn` 全图 DFS 拒绝；建议在写事务内再校验一次（单进程 Node 的 mutate 同步执行，可消除大部分并发窗口） |
| R3 | **并发覆盖** | 人与指挥官（方案 B）同时改同一任务 | 丢改动/环 | CAS `expectedRevision`；冲突 409；写事务内重校验 |
| R4 | **与 report 交互** | B 在补边后报告并进 review | 人以为 B 已完成，但续派被挡 | report 不需要改；看板 review 列的「下一轮等待」chip 提示；指挥官收到 `[task-handoff]` 时知道材料已到 |
| R5 | **返工被挡** | 人要求 B 返工，A 未满足 | `continue` 发出但 `dispatch` 被 `dependency_unmet` 拒 | 错误文案给出「删边/改档/先验收 A」三条路；prompt 4h 已规定依赖未满足时不派发（不生成确认卡），指挥官会停在 `dependency_unmet`，决策权回到人 |
| R6 | **recover 绕过门控** | 补边后 `recoverTo running` | 任务继续跑，门控暂时不生效 | 保持现状（显式越权）；文档写明；UI 在 recover 前提示「该任务有未满足的依赖边」可作为后续优化 |
| R7 | **审计不足/难撤销** | 人补错边 | 无法追责/恢复 | timeline `actor=user` + before/after + `deps` + reason；5 秒撤销；过期后写回旧数组（CAS） |
| R8 | **误加后想立即停** | 补边后意识到必须马上停 | 当前 turn 继续 | 用独立 `pause`（停会话 + blocked(manual)）；补边不自动停 |
| R9 | **没有材料可补投** | 新上游还在 running | B 收不到 `[task-handoff]` | 等上游下次 accept/report；`afterHandoff` 会重新找到新边；不预投空材料 |
| R10 | **通知风暴** | 一次补多条边/上游材料多 | 多条 handoff | 一次一条消息（内含全部新材料）、`handoffSeen` 去重、按 `dependsOn` 顺序；与 `[task-unblocked]` 的单条 pump 不混用 |
| R11 | **旧数据/兼容** | 旧任务无 `unlock` | 无影响 | 零迁移；补边只写 `dependsOn`，`normalizeUnlock` 保留/丢弃正确 |
| R12 | **pending dispatch 竞态** | 补边时另一个卡有待确认 | 确认卡的目标/门控与写入不一致 | 与工具一致：有 pending 时 409，先处理卡 |

---

## 7. Q5：与 0.3.21 边级档位的关系

### 7.1 `report` 档已经覆盖了什么

- **时序**：上游 `review`（报告 delivered）即可放行下游，验收可以后置；`gate-report2` 现场记录
  两条 `report` 边、上游都还是 `review`、下游已 running。
- **交接**：`report delivered` 会触发 `afterHandoff`，已开工下游收 `[task-handoff]`，材料进入下次
  prompt；`accept` 后的 `acceptNote` 也会补投（v0.3.19 P2）。
- **逐边**：扇出/扇入都能按边配置，不需要节点开关。
- **可撤销**：收紧立即生效 + 5 秒撤销 + `↺` 恢复默认；审计 `type:'gate'`、`actor=user`。

**结论**：只要边已存在（档位路由不限制任务状态），原卡的「下游先跑、上游后验收」诉求
**不需要补边**；`report` 档是一等路径，不是绕过。

### 7.2 `report` 档没有覆盖什么

- **边不存在**：`report` 只能改已有边的档位；它不能让一条不存在的边出现。
- **晚发现的关系**：下游已经按「无上游」跑了一轮，事后才知道它其实依赖 A；此时 `report` 档无对象。
- **没有边就没有 `depId`**：档位路由要求 `depId ∈ dependsOn`（`handlers.ts:738`）；`review` 或
  `round≥2` 的任务若缺这条边，`report` 档根本无从设置。

所以两者的关系是**正交**的：

| 维度 | `unlock` 档位 | 补边入口 |
|---|---|---|
| 回答的问题 | 这条边**何时**放行 | 这条边**是否存在** |
| 作用对象 | 已有 `dependsOn` 的某一条边 | `dependsOn` 列表本身 |
| 写入者 | 只人 | 建议只人 |
| 审计 | `type:'gate'` | `type:'set_dependencies'` |
| 生效 | 立即可放行/收紧 | 下一次派发 |
| 与报告的关系 | `report` 档直接消费报告 | 补边后可把已有报告作为交接材料补投 |

### 7.3 要不要合并

**不合并。** 理由：

1. 语义不同：档位是「放行策略」，补边是「关系事实」；合并会让「补一条边」被误读成「放行」。
2. 审计不同：`gate` 时间线记录 before/after 档位；`set_dependencies` 记录 before/after 列表。
   合并成一条会让「谁决定等上游」与「谁决定何时放行」混在一起。
3. 权限可以不同：档位严格只人；补边若未来开给指挥官，也只能「只增不删」，不应顺带获得改档能力。
4. 交互可以复用：补边对话框可以提示「该上游报告已就绪；如需按报告放行，请在边浮层改为报告后」，
   但不替用户写 `unlock`。

**唯一可接受的合并形态**：同一对话框里先补边、再让用户显式勾选档位，最终仍写两条 change、两个
timeline 事件（或一条事件里两个 `changes`，但语义要分开标注）。这是 UX 层面的合并，不是数据模型合并。

### 7.4 对优先级的影响

`report` 档上线后，补边的「高频动机」被吸收，剩下的是「低频但真实」的关系补录。建议：

- 若用户近期的主要痛点是「下游要等上游验收」→ **不用做补边**，教 `report` 档 + `[task-handoff]`；
- 若痛点是「下游跑了一半才发现依赖 A，现在只能打断/重开」→ 做方案 A；
- 无论做不做，都建议把「`report` 档 + 重开」写成官方替代路径，避免下次又用 `block→补→recover`
  去构造。

---

## 8. Q6：方案、推荐、工作量、拍板点

### 8.1 方案对比

| 方案 | 内容 | 覆盖 `review` | 覆盖 round≥2 blocked | 不打断 | 权限 | 工作量 | 评价 |
|---|---|---|---|---|---|---|---|
| **A（推荐）人专用依赖编辑器** | 新路由 `POST /commander/tasks/:id/dependencies`（全量替换/CAS）+ 抽屉编辑 UI + 补投 `[task-handoff]` + timeline 审计 + 5 秒撤销 | ✅ | ✅ | ✅ | 只人 | **3–4 人日** | 一次做对；同时补上「人不能编辑依赖」的历史缺口；与 `unlock` 权限模型一致 |
| **B：A + 指挥官只增不删** | 工具 `set_dependencies` 放宽到非终态、只允许 superset、不写 `unlock`；删边仍只人 | ✅ | ✅ | ✅ | 人 + 指挥官（受限） | 3.5–5 人日 | 指挥官可自服务；但会推翻 `handoff-e2e` R1 与现有单测断言，需改测试；有「给自己加隐形刹车」风险 |
| **C：最小放宽** | 只把 `blocked(round=1)` 放宽到任意 round + 文档明确「补边必须先 block」 | ❌ | ✅ | ❌ | 指挥官（现状） | 0.1–0.2 人日 | 只补一个边角；不解决 review 与打断；适合「先不做入口」的过渡 |
| **D：维持现状/不做** | 文档写清替代路径（block 绕行、重开、口头约束） | ❌ | ❌ | ❌ | — | 0 | 零风险，但 F2 缺口保留 |

### 8.2 推荐：方案 A

理由按重要性排序：

1. **它解决现有替代都解决不了的两个格子**：`review`（报告已交付）与 `blocked round≥2`。
2. **它不打断**，正面回答 F2；这是本卡存在的理由。
3. **它同时补上「人不能编辑依赖」的历史缺口**（v1 评估已指出）；即使没有「补投」动机，人编辑依赖
   也是看板应有的能力。
4. **权限模型最干净**：关系编辑与档位编辑都只人，审计 actor 分明；指挥官继续用 `create`/`draft`
   阶段的 `set_dependencies`，不越界。
5. **实现面可控**：无 schema 变更、无迁移；复用 `validateDependsOn`、`unlock` 路由、`handoffSeen`、
   timeline、5 秒撤销等既有件。

**不建议 v1 直接做 B**：`set_dependencies` 守卫的放宽会破坏已有 e2e/单测契约，且「指挥官给自己加
刹车」的收益不明显；等 A 上线后看真实往返频率，再决定是否开 B。

### 8.3 工作量粗估（方案 A）

| 项 | 内容 | 人日 |
|---|---|---|
| H1 | Host 新路由 + 校验（复用 `validateDependsOn`、写事务内复检）+ CAS + pending 冲突 + timeline + `unlock` 归一化 + 清 `dependencyNotifiedAt` | 0.75–1 |
| H2 | 通知接线：`afterDependenciesBackfilled`（started → `[task-handoff]`；draft → `[task-unblocked]`）、可选 `[task-dependencies-changed]` | 0.25–0.5 |
| C1 | 抽屉依赖编辑器（添加/移除、任务选择、≤5、确认文案、5 秒撤销）+ i18n 中英 + 样式 | 1.5–2 |
| T1 | 单测（状态矩阵、CAS、环、档位保留、通知）+ 集成（人路由）+ 真实 Host e2e（在 `handoff-e2e` 旁新增场景，不改现有 R1 拒绝断言）+ 回归 | 0.75–1 |
| **合计** | — | **3–4 人日** |

（方案 B 在 A 上 +0.5–1 人日，主要为工具守卫、`handoff-e2e` R1 断言改写与额外矩阵测试。
方案 C 约 0.1–0.2 人日，只改守卫 + 文档。）

### 8.4 需要用户拍板的点

| # | 拍板点 | 推荐 | 影响 |
|---|---|---|---|
| Q1 | 是否现在做入口，还是先接受「`report` 档 + 重开/暂停」的替代 | 做 A；若近期没有晚发现依赖的实例，可先做 C 并观察 | 决定是否投入 3–4 人日 |
| Q2 | 权限：只人 / 人+指挥官只增 | **只人**（B 作为后续可选项） | 决定是否改工具守卫与既有测试 |
| Q3 | `running` 是否允许补 | **允许**（不打断，下一轮生效） | 决定是否要自动暂停（建议不要） |
| Q4 | `review`（报告已交付）是否允许补 | **允许** | 决定是否覆盖最重要的缺口 |
| Q5 | `blocked round≥2` 是否放开 | **放开** | 与 Q1 的取舍；放开后 round 不再是限制 |
| Q6 | 默认档位 | **done**；不在补边事务里写 `report` | 决定是否需要「同事务选档」的额外交互 |
| Q7 | 补边后是否立即补投 `[task-handoff]` | **是**（有材料时） | 决定 H2 的工作量与指挥官下次 prompt 是否带材料 |
| Q8 | 是否给指挥官发 `[task-dependencies-changed]` | v1 可不做；v2 再看 | 决定是否多一条注入通道 |
| Q9 | 是否允许人从已开工任务删边 | **允许**（放宽只人） | 决定「误加」的兜底是否一键可达 |
| Q10 | 是否要「补边即暂停」复合动作 | **不要**；暂停独立 | 决定是否把执行控制塞进关系编辑 |

---

## 9. 附录：代码锚点与证据索引

### 9.1 代码锚点（master `6388bdd`）

| 事实 | 位置 |
|---|---|
| `set_dependencies` 状态守卫 | `packages/dsh-commander/src/host/tools/index.ts:898-901` |
| 有 pending dispatch 时拒绝 | `tools/index.ts:832` |
| 成功后只调 `afterTasksChanged` | `tools/index.ts:934` |
| `report` 来源与目标状态 | `tools/index.ts:1565,1568` |
| `report` 成功触发 handoff | `tools/index.ts:1640,1673` |
| 依赖校验（≤5/无环/终态） | `src/host/tasks/dependencies.ts:192-222` |
| 门控谓词 / `gatingMet` / `isReady` | `dependencies.ts:14-21,27-32,52-58,76-78,91-93` |
| 出边阻塞计数 | `dependencies.ts:111-121` |
| 派发门控（首次 / 确认） | `src/host/dispatch/service.ts:664-667,1029-1032` |
| `review→blocked` 需待报 | `src/host/tasks/state-machine.ts:147-149` |
| `blocked→running` 不查门控 | `state-machine.ts:159-165` |
| `pause` 只收 running/queued/blocked | `src/host/board/service.ts:333-337` |
| `block` 状态白名单与停会话 | `src/host/tasks/actions.ts:131-170` |
| `stopTaskSessions` → `sessionController.cancel` | `src/host/tasks/stop-sessions.ts:30-77` |
| `[task-handoff]` 目标状态与去重 | `src/host/tasks/notifications.ts:75,281-331,377-380` |
| `afterTasksChanged` | `notifications.ts:456` |
| 人专用 `unlock` 路由（可复用模板） | `src/host/api/routes/handlers.ts:723-780`、`src/host/api/server.ts:697-716` |
| 看板只显示、不编辑依赖 | `src/client/BoardDependencies.tsx`、`src/client/TaskModal.tsx:285-321` |
| 卡片依赖 chip | `src/client/BoardPage.tsx:1095-1140` |
| 视图 `gatingWaitingFor`/`dependencyEdges` | `src/host/api/state.ts:203-255` |
| 列表 `dispatchable` | `src/host/query/tasks.ts:270-271` |
| 依赖 timeline 审计 | `src/host/tasks/audit.ts:73-88` |

### 9.2 契约与验证

| 结论 | 证据 |
|---|---|
| 门控是派发守卫，不是 ready | `docs/architecture/task-state-machine-final.md` §6.2 |
| `set_dependencies` 状态白名单 | 同文件 §5.4（`:108`）与守卫代码 |
| `recover` 只改状态、不唤醒 | 同文件 §5.4（`:238`） |
| 两档门控/触发/审计 | `docs/architecture/dependency-gate-contract-patch.md` §2–§4 |
| `set_dependencies` 拒绝 running/review（实测原文） | `docs/validation/handoff-e2e-2026-12-09/REPORT.md` §1.2；e2e `packages/dsh-commander/tests/e2e/handoff-e2e.mjs` |
| `[task-handoff]` 恰好一条、不重复派发 | 同上 §2（S1/S2）；`handoff-e2e` 36/36 |
| 0.3.20 门控上线与 GATE 场景 | `docs/validation/dependency-gate-2026-12-09/REPORT.md` §1–§4 |
| 0.3.21 发版与安装 | `docs/validation/release-v0.3.21-2026-12-10/REPORT.md` |
| `report` 档上游 review 即放行下游 | `docs/validation/gate-report2-2026-12-10/DOWNSTREAM-DUAL-REPORT.md`（未跟踪） |
| `done` 档要等 done | `docs/validation/gate-tier-2026-12-10/DOWNSTREAM-ACCEPT.md`（未跟踪） |
| `report` 档在 review 时放行 | `docs/validation/gate-tier-2026-12-10/DOWNSTREAM-REPORT.md`（未跟踪） |

---

## 10. 边界

- 本文只做评估：未改功能代码、未改契约正文、未发版、未安装、未重启 DSH。
- 未提交 `dependency-gate-*` 未跟踪文档（评估稿、设计稿、`gate-*` 验证目录）；本文也保持未跟踪。
- 未在 live Desktop 上做真实看板操作；线上行为引用的是已归档的验证记录与代码事实。
- 工作量是粗估，不含「指挥官只增不删」（方案 B）与「补边对话框内同事务选档」的额外交互。
