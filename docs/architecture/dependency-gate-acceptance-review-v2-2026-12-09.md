# 任务依赖阻塞与验收语义改造 · 评估 v2

> 日期：2026-12-09
> 基线：`dsh-commander` v0.3.12（commit `1f9bdf1`）
> 状态：**评估稿（只读结论，不改功能代码、不发版、不装插件）**
> 承接：`dependency-gate-acceptance-review-2026-12-09.md`（v1，保留不删）。v1 已定的三条不重做：方案 2 合理；两个节点布尔位原样不建议；默认 `False` 不合理；指挥官若可改开关等于变相验收。
> 本轮输入：用户 2026-12-09 的 4 条澄清——
> ① 指挥官不再有验收行为，但上游进入「待验收」即可解锁下游（例：修复 A → 修复 B → 安装 -(阻塞)-> 推送代码）；
> ② `dependsOn` 语义不动，「阻塞下游 / 等待上游」是**放行策略**，与 `dependsOn` 不重叠（前者=依赖了谁/执行顺序，后者=能不能做/时机与条件）；
> ③ 旧数据默认不阻塞下游、不等待上游，用户认为与当前放行政策一致；
> ④ 用户自认这会改变之前的设计考量。
> 本轮要回答：A 自洽性与风险；B 第 2 点是否成立、第 3 点是否站得住；C 链路走查；D 修订契约、改动面、工作量。

---

## 0. 本轮结论表

| # | 问题 | 结论 | 关键依据 | 建议 |
|---|---|---|---|---|
| A1 | 「待验收即解锁」是否与「验收是人的行为」自洽 | **合理但需限定** | 验收仍只由人 `POST /accept` 完成（`handlers.ts:712-718`）；门控只影响"能否开工"，不改变"谁验收"。自洽的前提是承认验收从**质量门**降级为**事后记账** | 可以自洽，但必须同时回答"谁最终强制验收"，否则链路可以零验收走完 |
| A2 | 用什么状态作为解锁点 | **`review` 太早，`done` 太晚，推荐 `review && 报告已整理`** | 回合结束自动进 review 时允许 `acceptance=[]` 且带 `reportPending`（`state-machine.ts:143-146`、`trigger/status.ts:82-99`）；此时没有 `reportSummary`，指挥官无法写出下游 prompt 所需的上一轮结论 | 门控条件 = `done` 或（`review` 且 `reportPending===undefined`）；逐边可选 `done` / `report` |
| A3 | B 未验收就开工的返工/冲突风险 | **真实且当前无兜底** | 上游 `review→queued` 续派会把上一轮验收归档、清空当前验收（`dispatch/service.ts:422-449`），但没有任何"通知/暂停下游"路径；同会话 attach 只拦 queued/running（`session-occupancy.ts:8-20`），上游返工时若下游占着会话会被 `invalid_target` 拒（`dispatch/service.ts:794,1072-1074`） | 门控方案必须配套"上游重开 → 通知下游/允许暂停"；否则返工只能靠人肉发现 |
| A4 | 能否逐边选择 | **能，且应该逐边** | 门控本质是边属性；节点布尔位对扇入/扇出无法区分（见 C 的扇出反例） | 每对 A→B 存一个解锁条件 |
| B1 | 第 2 点「`dependsOn` 与两个 flag 不重叠」是否成立 | **只在一种解释下成立**：`dependsOn` 只声明关系，放行条件全部由边策略决定 | 现状 `dependsOn` 同时承担关系与门控（`dependencies.ts:9-28`、`dispatch/service.ts:652-655,1016-1018`） | 要么承认"关系 + 默认门控"都在 `dependsOn`，flag 是**逐边覆盖**；要么把默认门控移走并接受行为突变 |
| B2 | 第 3 点「旧数据默认关闭 = 与当前一致」是否站得住 | **不成立**（在"flag 全权决定放行"的解释下）；**成立**（在"缺省=沿用 `dependsOn` 的 done 门控"的解释下） | 旧任务有 `dependsOn`，现状会阻塞；若默认"不阻塞"则升级即放开，与现状相反 | 必须把默认值定义为"继承现状"，不是 `False`/"不阻塞" |
| B3 | 两种解释的行为差异 | 见 §3.3 表 | — | 选解释 III（边级覆盖，缺省=done） |
| C | A→B→安装-(阻塞)→推送 链路走查 | 见 §4 | — | 阻塞标在**边**；解锁时点=安装报告整理完；解除权限只给人 |
| D | 能否按字面做 | **不能同时满足第 2 点与第 3 点** | 字面两布尔 + 默认 false + dependsOn 不动 → 三者互斥 | 给最接近的可实施方案：`dependsOn` 保留 + 边级 `unlock: 'done' \| 'report' \| 'none'`，缺省 `done`（无迁移、旧行为不变） |
| D2 | 工作量 | **6.5–10 人日**（含移除工具、返工通知与看板逐边操作） | 见 §7 | 分两期：P1–P2（1–2）/ P3–P7（5.5–8） |

**一句话**：用户第 1 点（review 解锁）成立但门槛应精确到"报告已整理"；第 2 点的「不重叠」要靠"`dependsOn` 保留关系与默认门控、flag 做逐边覆盖"才成立；第 3 点在这个定义下才成立；**两条修正合在一起，等价于把门控做成边属性**，不是节点双布尔。

---

## 1. 上一轮结论中本轮不需重做的部分

- 方案 2（移除 `commander_task_accept`）合理，0.5–1 人日，理由见 v1 §1.2/§3。
- 指挥官若能改放行开关，等于把"替人验收"换成"替人放行"，方案 2 原则收益归零（v1 §3.4）——本轮继续成立，且在新口径下更关键（见 §5.4）。
- `dependsOn` 现状语义：全部 `done`（或 done→archived）才放行（`packages/dsh-commander/src/host/tasks/dependencies.ts:9-28`）；派发首派与确认各校验一次（`src/host/dispatch/service.ts:652-655,1016-1018`）。
- 解锁提醒现状：只在 `accept` 后触发，只挑 `draft/proposed` 的下游，一次一条（`src/host/tasks/notifications.ts:88-94,163-166`）。
- 自动进 review：`turn/end` → `running→review` + `reportPending`（`src/host/trigger/status.ts:82-99`），此时允许零验收项（`src/host/tasks/state-machine.ts:143-146`）。

---

## 2. A）「上游进入待验收即解锁下游」是否自洽

### 2.1 自洽性判定：**合理但需限定**

**自洽的部分**：

- 验收动作仍然只有人能触发：`review→done` 的人路由是 `POST /commander/tasks/:id/accept`（`packages/dsh-commander/src/host/api/routes/handlers.ts:712-718`），移除工具后 commander 不写 `done`（`src/host/tasks/state-machine.ts:76` 可收窄为仅 `user_accept`）。
- 门控只决定"下游能否开始"，不决定"上游是否算通过"。两件事在概念上可以分开。

**必须限定的部分**：

- 一旦门控不再要求 `done`，验收就**不再位于关键路径上**。一条 N 级链可以全部停留在 `review` 走完，验收变成纯事后动作；"验收是人的行为"仍然成立，但"验收是关卡"不再成立。用户需要明确要哪一种。
- 如果验收仍要起关卡作用，则必须另设强制点（例如：任务在 `review` 超过 X 时间/链尾必须验收；或 `archived` 前必须 `done`）。当前实现没有这类约束，`archive` 只允许 `review/done/cancelled` 来源（`src/host/board/service.ts` 的 `ARCHIVE_SOURCES`），`review` 可直接归档且不写 `archivedFrom='done'`，后续依赖判定也不会把它当已满足。

### 2.2 B 在 A 未验收就开工的具体风险（对照代码）

| # | 风险 | 触发路径（代码） | 当前是否有兜底 |
|---|---|---|---|
| A-R1 | **上游返工，下游基于旧结论** | 人/指挥官对 A 续派 → `review→queued`，轮次 +1、当前验收清空、上一轮进历史（`dispatch/service.ts:422-449`） | 无。`notifications.ts` 只在 accept/cancel/archive 触发；没有"上游重开"通知，也不会暂停已在下游的任务 |
| A-R2 | **零证据解锁** | `turn/end` 自动进 review 时 `acceptance=[]`、`reportPending` 存在（`state-machine.ts:143-146`、`trigger/status.ts:82-99`）；`review` 不是"报告已整理" | 若门控按裸 `review` 判定，A 只是"回合结束"就放行 B，B 的 prompt 拿不到 A 的 `reportSummary` |
| A-R3 | **同会话 attach 冲突** | review 的会话不被算作占用（`session-occupancy.ts:8-20` 只拦 queued/running），B 可 attach 到 A 的会话；人要求 A 返工时，A 重新派发到同一会话会被 `invalid_target` 拒（`dispatch/service.ts:794,1072-1074`） | 无自动改派；指挥官需换会话或新会话 |
| A-R4 | **上游转 blocked/cancelled 后下游仍在跑** | `review→blocked` 仅在 `reportPending` 时允许（`state-machine.ts:148-150`）；`review→cancelled` 人/工具可做 | `[task-dependency-blocked]` 只发给 `draft/proposed` 下游（`notifications.ts:147-150`），running 的下游收不到 |
| A-R5 | **交接说明丢失** | 人 accept 时才写 `acceptNote`，`readyDependents` 只挑 `draft/proposed` 下游（`notifications.ts:51-54,88-94`） | B 已开工则永远收不到交接说明 |
| A-R6 | **提醒与单确认卡互相顶** | turn/end 同时产生 `[session-reply]` 注入（`trigger/injection.ts`）；新的解锁提醒走 `pump`，而有未决确认卡时 pump 直接 return（`notifications.ts:112`） | 提醒会排队，但两条注入的先后不确定，指挥官可能先处理回复后看到解锁 |

### 2.3 门槛表达：`review` 即放行 vs `done` 才放行，能否逐边选择

**推荐三档，而不是二元**：

| 档位 | 条件 | 语义 | 适用 |
|---|---|---|---|
| `done`（现状） | `dep.status==='done'` 或 done→archived | 验收后才放行（最严） | 质量敏感、返工代价高的交接 |
| `report`（推荐新增） | `dep.status==='review' && dep.reportPending===undefined` | 报告已整理即可开工，人验收仍可拒绝/续派 | 大多数工程链：A 交付并整理结论，B 就能开始 |
| `review`（最松，仅讨论，不实现） | `dep.status==='review'`（含 `reportPending`） | 一结束回合就放行 | 只适合"探索/并行探路"；因 A-R2 不建议进契约 |

**能否逐边选择**：能，且必须逐边。原因：

- 用户举的链 `修复 A → 修复 B → 安装 -(阻塞)-> 推送代码` 里，"阻塞"只标在一条边上，说明用户自己已经在按边思考。
- 节点布尔位对扇出无解：若"安装"同时阻塞"推送代码"和"发版说明"，而只想阻塞前者，节点开关做不到。C 节给反例。
- 逐边还有一个好处：`dependsOn` 的顺序关系与门控解耦后，同一条边可以只作为"顺序提示"，不参与放行。

**判定**：A1 自洽但需限定（验收降级为事后记账，需决定是否另设强制验收点）；A2 推荐 `report`；A3 风险真实，必须配套返工通知；A4 逐边可行。

---

## 3. B）`dependsOn` 与两个 flag 是否重叠

### 3.1 现状事实：`dependsOn` 同时承担"关系"和"门控"

`dependenciesMet` 直接读 `task.dependsOn` 并要求全部 `done`（`src/host/tasks/dependencies.ts:9-18`）；`ready`/`waitingFor`/`dispatchable`/看板徽标/解锁提醒全部建立在这个判定上（`src/host/api/state.ts:180,211-214`、`src/host/query/tasks.ts:255-272`、`src/host/tasks/notifications.ts:88-94`）。

所以"`dependsOn` 语义不用动"这句话，在代码里等价于"**关系 + done 门控都不动**"。

### 3.2 三种解释

| 解释 | `dependsOn` 的职责 | flag 的职责 | 与用户第 2 点 | 与第 3 点（旧数据=现状） |
|---|---|---|---|---|
| **I. 纯关系** | 只声明谁依赖谁（画图、环检测、审计） | 能否放行完全由 flag 决定 | ✅ 字面成立 | ❌ 旧数据 flags 缺省=false → 立即不阻塞，与现状相反 |
| **II. 关系 + 默认门控，flag 只做覆盖** | 关系 + 默认 `done` 门控 | 逐边把门控改宽/改窄（`report`/`done`），缺省=继承 | ✅ 实质成立（flag 是策略，不是第二套依赖） | ✅ 缺省=现状，旧数据无需迁移 |
| **III. 关系 + 默认门控，flag 表示"是否额外阻塞"** | 关系 + `done` 门控 | `true` 才额外阻塞——但 `done` 已是最严，无"更严"可加 | ❌ flag 退化成装饰 | ✅ |

用户第 2 点字面最接近 I，第 3 点字面最接近 III；**I 与第 3 点互斥**，III 与第 2 点互斥。唯一能同时满足两句精神的是 **II**——但必须把"默认 False"改述为"缺省继承 `dependsOn` 的 done 门控"。

**直接回答"两个 flag 会不会退化成装饰"**：

- 若 `dependsOn` 保持现状（即"上游 `done` 才放行"是硬规则），那么：
  - `等待上游=true`：没有可加的约束（`done` 已是最严）→ **装饰**；
  - `等待上游=false`：要么被忽略（装饰），要么必须"放宽 `dependsOn`"→ 那就**改了 `dependsOn` 的语义**，与第 2 点矛盾；
  - `阻塞下游=true/false`：同上，只是从上游看同一件事 → **装饰**。
- 因此：**"`dependsOn` 保持现状"与"两个 flag 有实际作用"不能同时为真**。flag 要有作用，就必须被允许改写某条边的放行条件——这正是解释 II 的"逐边覆盖"，也就是边级门控。

### 3.3 两种解释的行为差异表

设旧任务 B `dependsOn=[A]`（无任何 flag/边策略记录），逐场景：

| # | 场景 | 现状（`done` 门控） | 解释 I：flag 全权 | 解释 II：flag 缺省=继承 |
|---|---|---|---|---|
| 1 | A 在 `running`，B `draft`，尝试派 B | `dependency_unmet`，无确认卡（`service.ts:652-655`） | **允许派发**（无门控）；`ready=true`、无等待徽标 | 拒绝（继承 done 门控）→ 与现状一致 |
| 2 | A 在 `review`（报告已整理），B `draft` | 拒绝，等 `done` | 允许 | 缺省仍拒绝；若该边显式设为 `report` 则允许 |
| 3 | A 在 `review`（`reportPending`，未整理），B `draft` | 拒绝 | 允许（更早） | 缺省拒绝；设为 `report` 也拒绝（等报告） |
| 4 | A 被 `cancel`，B `draft` | 建边时禁止；已存在的边永久不满足，并收到 `[task-dependency-blocked]`（`notifications.ts:145-160`） | **允许派发**；但仍会收到"依赖已取消"提醒（若提醒逻辑不按门控过滤）→ 误报 | 缺省拒绝 + 提醒；设为"不门控"才允许 |
| 5 | A 从 `done` 归档，B `draft` | 满足（`dependencyMet` 认 done→archived） | 满足（无门控） | 满足 |
| 6 | B 已 `running`，A 从 `review` 续派回 `queued`（返工） | 不可能发生（B 起不来） | 可能；无通知、无暂停、会话可能冲突 | 若该边是 `report`/`review` 放行则可能；需配套返工通知 |
| 7 | `commander_task_get` 的 `ready` / `waitingFor` | `ready` 仅在依赖 done 时 true | 恒 true / waitingFor 空（与显示矛盾） | 与现状一致；`report` 边在报告到达后 true |
| 8 | 看板依赖徽标"等待 A 验收" | 按 `waitingFor` 显示 | 不再显示或显示但可派发（两套话术） | 显示，且按该边门控档位区分"等待 A 报告/验收" |

**升级瞬间的差异**：

- 解释 I：所有旧任务（含正在等待的任务）在升级后立刻"可派发"。`backfill` 只补 `ready`（`index.ts:200`），若门控谓词改掉，会在启动时集中补提醒；若不改 `ready`，则工具与看板互相矛盾。
- 解释 II：缺省=现状，**零迁移**，只有显式改过边策略的任务行为变化。

### 3.4 第 3 点判定

- 在解释 I 下：**不成立**。旧数据 `dependsOn` 明确阻塞，默认关闭即放开，行为相反。
- 在解释 II 下：**成立**，但前提是把"不阻塞/不等待"改述为"**沿用 `dependsOn` 的默认 `done` 门控，不额外加严也不放宽**"。这不是"默认 False"，而是"默认继承"。
- 结论：**用户第 2 点与第 3 点不能按字面同时成立**，必须二选一改述；选 II 代价最小、兼容最好。

### 3.5 对既有设计的改变必须显式记账（回应用户第 4 点）

用户自己承认这会改变之前的设计考量。具体改动的是三条已写死的契约：

1. `docs/NEXT-PHASE.md:29` 冻结决策第 9 条"只有验收必须人触发"——本轮不推翻验收权限，但**推翻"验收是下游开工的前提"**。
2. `docs/architecture/task-state-machine-final.md:591-592` 决策 7/8："依赖用 `dependsOn` + 派生 `ready`；不新增等待状态；accept 后提醒"。加入 `report`/`none` 档后，`ready` 不再等价于"依赖 done"，提醒也不再只由 accept 触发。
3. `docs/architecture/task-state-machine-final.md:24` 与 `:506` 的"done 仅人 accept"保持不变，但"验收 = 关卡"的隐含假设被移除。

建议：本轮方案落地前先写一份 contract patch，明确"验收从关卡降级为事后审计"，并说明是否另设强制验收点（Q1）；否则代码、看板文案、指挥官 prompt 会各自解释一套。

### 3.6 B 的结论

**第 2 点「不重叠」只在解释 II 下成立**：`dependsOn` 负责"谁依赖谁 + 默认验收门控"，边级 `unlock` 负责"这条边用哪个放行档位"。**第 3 点在 II 下成立且无需迁移**。若坚持"`dependsOn` 只声明关系、flag 全权放行"，则第 3 点必须改写为"升级会一次性放开所有旧依赖"，并准备迁移与提醒风暴的处理。

---

## 4. C）链路走查：修复 A → 修复 B → 安装 -(阻塞)-> 推送代码

### 4.1 建模

四个任务：`T1=修复A`、`T2=修复B`、`T3=安装`、`T4=推送代码`。
关系：`T1→T2`、`T2→T3` 为**顺序边**（只声明先后）；`T3→T4` 为**阻塞边**（时机门控）。
按推荐方案，门控存在下游任务的边上：`T4.unlock={T3:'report'}`；顺序边设为 `unlock:'none'`，在图上只表达顺序、不拦截派发。下面先按**保守配置**（三条边都用 `report` 档）走一遍，再按**用户例子的字面配置**（只有安装→推送门控）走一遍，两者差异正是"顺序 ≠ 时机"的核心。

> 注意：用户例子里只标了"安装 -(阻塞)-> 推送"一条边，这已经说明门控是边级的；节点级的"安装.阻塞下游"会同时影响安装的所有下游（若有"发版说明"等），见 4.4 反例。

### 4.2 走查（保守配置：三条边都按 `report` 放行）

| 时刻 | 事件 | 谁解锁谁 | 状态变化 | 注入/确认 |
|---|---|---|---|---|
| t0 | 建 4 张卡 | — | 全 `draft` | `commander_task_create` 返回 `ready`/`dependsOn`（`tools/index.ts` create） |
| t1 | 指挥官派 T1 | 系统（无上游） | `draft→(proposed)→queued→running` | 首派恒确认（`dispatch/service.ts` 已定） |
| t2 | T1 开始 | T1 无上游门控，直接可跑 | `turn/start → running`（`trigger/status.ts:124`） | — |
| t3 | T1 `turn/end` | **不解锁 T2**（T1 报告未整理） | `running→review` + `reportPending`（`trigger/status.ts:82-99`） | `[session-reply]` 注入指挥官 |
| t4 | 指挥官 `commander_task_report(T1)` | 报告到达 → **解锁 T2**（若 T1→T2 边为 `report`） | 清 `reportPending`（`tools/index.ts:1574`） | Host 投 `[task-unblocked]`，文案应改为"已进入待验收且报告已整理" |
| t5 | 指挥官 `commander_task_dispatch(T2)` | T2 的边已满足 | 确认 → `queued→running` | 首派确认；若 T1 的 `acceptNote` 还没有（人未验收），prompt 拿不到交接说明 |
| t6 | 人验收 T1 | 不影响 T2（已放行） | `review→done`，写 `acceptNote`（`actions.ts:59-104`） | 现有 `afterAccepted` 只找 `draft/proposed` 下游（`notifications.ts:88-94`）→ **T2 已 running，交接说明丢失** |
| t7 | T2 报告整理 → 解锁 T3；T3 完成后报告整理 | 解锁 T4 | T3 `review`（无 `reportPending`） | `[task-unblocked]` → 指挥官派 T4 |
| t8 | 人验收 T3 | 若此时人认为安装不对，续派 T3 返工 | `review→queued`，round+1，验收清空（`dispatch/service.ts:422-449`） | **T4 已 running**；无通知、无暂停；若 T4 占着 T3 的会话，T3 重派会 `invalid_target`（`service.ts:794,1072-1074`） |

### 4.2.1 用户例子的字面配置：只有 `安装→推送` 门控

`T1→T2`、`T2→T3` 设为 `unlock:'none'`（顺序边、不门控），`T3→T4` 为 `report` 门控。时间线变成：

| 时刻 | 事件 | 结果 |
|---|---|---|
| t0 | 建 4 张卡 | 全 `draft`；T2/T3 的依赖被标为"顺序"，但不阻塞 |
| t1 | 派 T1 | `queued→running` |
| t1' | **T2 立刻可派**（不等 T1） | 若指挥官此时派 T2，T2 与 T1 并行；"先修复 A 再修复 B"**不会自动发生** |
| t1'' | **T3 也可派**（T2 未完成也行） | 安装可能与修复并行，风险由人判断 |
| t3 | T3 报告整理完 | 解锁 T4 |
| t4 | 派 T4 | 唯一被门控的一跳 |

**结论（C 的关键）**：顺序边不门控 ⇒ `dependsOn` 只是图上的箭头，**不保证执行顺序**。用户说"`dependsOn` 说明执行顺序"，但只有加上门控（`report`/`done`）才真正保证顺序；"顺序但不等"实际语义是"允许重叠的先后关系"。若用户要的是"必须先 A 后 B"，那条边必须门控；若要的是"可以重叠但记录先后"，就不门控。这个选择必须逐边显式表达，不能靠一个全局默认。

### 4.3 阻塞标在节点还是边

| 维度 | 节点布尔位（用户原案） | 边级门控（推荐） |
|---|---|---|
| 语义 | "T3 被验收前，所有下游都不能开" | "T3 到 T4 这条边要等 T3 报告/验收" |
| 扇出 | 误伤：T3 的其它下游被一起阻塞 | 精确 |
| 扇入 | T4 的"等待上游"同时约束所有上游，粒度粗 | 每条入边可不同档位 |
| 审计 | 只能记录"T3 改过开关" | 可记录"T3→T4 由 done 改为 report，谁改的" |
| 与 `dependsOn` 关系 | 两套真相 | 一条边一个策略，仍是单一真相 |

### 4.4 扇出反例（说明节点开关不够）

`T3=安装` 同时有下游 `T4=推送代码` 和 `T5=写发版说明`。人只希望"推送代码"等安装验收，"写发版说明"可以并行。节点开关 `T3.阻塞下游=true` 会同时拦住 T5；`false` 则 T4 也放行。边级 `T4.unlock(T3)='done'`、`T5.unlock(T3)='none'` 才能表达。**这个例子本身不能区分节点/边（因为链上每个节点只有一个下游），所以用户用这条链无法验证节点方案的正确性。**

### 4.5 权限：谁能解除阻塞

- 建依赖：指挥官可（`commander_task_create.dependsOn`，`tools/index.ts:410`；`commander_task_update(action=set_dependencies)`，`:845-849`）。
- 改门控档位 / 解除阻塞：**只应给人**。理由见 v1 §3.4：指挥官能放宽 = 变相验收，且没有 `acceptNote`、没有 `done` 记录，更难审计。
- 人解除时写 timeline（actor/at/before/after/reason），并触发 `afterTasksChanged` 通知指挥官（它是执行者，需要知道可以派了）。

### 4.6 与当前实现的差异点（逐条）

| # | 当前 | 新语义 | 需要改的位置 |
|---|---|---|---|
| C1 | `T2`/`T3` 必须等上游 `done` | 顺序边可无门控，立即派发 | `dispatch/service.ts:652-655,1016-1018`；`dependencies.ts` |
| C2 | `T4` 等 `T3 done` | 等 `T3` 报告整理（`review` 且无 `reportPending`） | 新增门控档位与谓词 |
| C3 | 解锁只在 `accept` 后 | 新增"报告到达"触发 | `notifications.ts` + `tools/index.ts` report 成功路径 | 
| C4 | 文案"已验收通过" | 改为"已进入待验收/报告已整理" | `notifications.ts:47` |
| C5 | `acceptNote` 只投给 `draft/proposed` 下游 | 下游可能已 running，需另投 | `notifications.ts:51-54,88-94` |
| C6 | 上游返工无通知 | 需 `[task-upstream-reopened]` 或等效提醒 | `dispatch/service.ts` 续派成功后、`notifications.ts` |
| C7 | 看板依赖边按 `done` 着色 | 按门控档位显示"待报告/待验收/已放行" | `client/BoardDependencies.tsx:126`、`TaskModal.tsx:283-321` |
| C8 | 会话占用只拦 queued/running | 上游返工时下游可能占着同一会话；需在 UI 提示改派或换会话 | `session-occupancy.ts` 仅提示，不改占用规则 |

---

## 5. D）修订后的契约草案（可实施版）

### 5.1 数据模型

保留 `dependsOn`（关系 + 默认门控），在**下游任务**上增加逐边放行档位：

```ts
/** 逐边放行档位；缺省视同 'done'（维持现状）。键必须是 dependsOn 的子集。 */
unlock?: Record<string, 'done' | 'report' | 'none'>
```

- `done`：上游验收后才放行（现状）。
- `report`：上游报告整理完（`review` 且无 `reportPending`）即可放行；人验收仍在后面。
- `none`：只声明顺序关系，不门控（用户例子里的"修复 A → 修复 B"这类顺序边）；上游取消也不报警。
- `unlock` 不复制 `dependsOn`；`dependsOn` 仍是唯一关系来源，环检测、画图、校验都用它。
- 旧记录无 `unlock` → 全部按 `done`，与现状完全一致（**无迁移**）。
- 不新增节点布尔位。若 UI 要显示"阻塞下游/等待上游"，由边策略派生。

### 5.2 门控判定

```ts
function edgeUnlocked(dep: TaskRecord, mode: 'done' | 'report' | 'none' | undefined): boolean {
  if (dep.status === 'done' || (dep.status === 'archived' && dep.archivedFrom === 'done')) return true
  if (mode === 'none') return true
  if (mode === 'report') return dep.status === 'review' && dep.reportPending === undefined
  return false // 缺省 'done'
}
```

- `dependenciesMet` 保持不变（物理满足）；新增 `gatingUnmet(task)` 用于 dispatch 与提醒。
- `ready` / `dispatchable` 改用门控判定；`waitingFor` **保持物理未满足**（画图与关系展示），新增 `gatingWaitingFor`（真正拦着派发的那几条），供错误消息、`[task-unblocked]` 与卡片主徽标使用。两者分开，避免"显示在等但能派"或"说能派但派不了"。
- 派发守卫只判上游（不要判下游，见 v1 R9）。

### 5.3 触发与注入

| 事件 | 动作 |
|---|---|
| `commander_task_report` 成功且任务在 `review`、`reportPending` 清除 | 对 `unlock[taskId]==='report'` 的下游入队并 pump |
| 人 `accept` 成功 | 对 `unlock==='done'`（或缺省）的下游入队 |
| 人改边档位 | 清下游 `dependencyNotifiedAt`，入队，pump |
| 上游从 `review`/`done` 回到 `queued/blocked`、或 `cancelled/archived` | 对 `done`/`report` 档位已放行、且 `running/queued` 的下游投 `[task-upstream-reopened]`（新文案），列出上游与当前状态；`none` 边不投；Host 不自动停下游 |
| Host 启动 | 补 ready 提醒；新增：门控边指向 cancelled/非 done archived 的，补一次 blocked 提醒 |

- 去重：`dependencyNotifiedAt` 单字段仍然会用，但必须新增"边档位变化时清除"；投递键带门控档位（`task-unblocked-${id}-${mode}-${at}`），避免把"report 放行"和"done 放行"混为一次。
- 文案：`[task-unblocked]` 按 `mode` 分两种措辞；`[task-upstream-reopened]` 新增。

### 5.4 权限与审计

- 改 `unlock`：人专用路由（建议 `POST /commander/tasks/:id/dependencies/:depId/unlock`，body `{mode:'done'|'report'}`），带 `expectedRevision`。
- 指挥官：只能通过 `set_dependencies` 建/删边；**不能改 `unlock`**。若确实需要放宽，只能请求人（例如注入一条 `[task-release-request]`，人在看板点"放行"）。
- 审计：timeline 记 `type:'gate'`、actor、before/after、可选 reason；看板抽屉展示"谁在何时把 A→B 改为 report 放行"。
- 回退：人可改回 `done`；只影响未来派发，已在跑的下游不自动停（如需强停，走 cancel）。

### 5.5 看板

- 卡片：有入边且未满足的卡，显示"等待 A 报告/验收"；不新增节点布尔按钮。
- 抽屉依赖行：每条边一个档位选择（done/report）+ 当前状态；人可改。
- 卡片快捷动作保持现有集合（accept/pause/cancel/archive），不放"改门控"（避免误触），放抽屉里。
- i18n 中英两份同改。

### 5.6 兼容与迁移

- 无存储迁移：缺省 `done`。
- 旧 `acceptedBy='commander'` 保留展示；`allowCommanderAccept` 按 v1 §3.2 的兼容窗口处理。
- `dependsOn` 校验不变（≤5、无环、不得指向 cancelled/非 done 归档）。若某边设为 `report` 且上游后来被 cancel，边永久不满足 → 走 §5.3 的 blocked 提醒与人工放行。

### 5.7 与用户原案的映射

| 用户原案 | 可实施版 |
|---|---|
| 阻塞下游（节点布尔） | 上游侧查看/编辑所有出边的档位；存储仍在边上 |
| 等待上游（节点布尔） | 下游侧查看/编辑所有入边的档位；存储仍在边上 |
| 默认 False（不阻塞） | 缺省 = `done` 门控（维持现状）；显式可选 `report` 提前放行，`none` 只声明顺序 |
| 指挥官可改 | 只能建边，不能改档位；放宽需人确认 |
| 看板"无上下游卡"出按钮 | 有对应边的卡/抽屉出逐边选择；孤立卡不显示（无作用对象） |

---

## 6. 改动面清单（可实施版）

| 层 | 文件 | 改动 |
|---|---|---|
| 存储 | `src/host/schema.ts:304-352`、`:713`（`isTaskRecord`） | `unlock?: Record<string,'done'\|'report'\|'none'>`；键为 `dependsOn` 子集 |
| 门控 | `src/host/tasks/dependencies.ts` | `edgeUnlocked`/`gatingUnmet`/`gatedWaitingFor`；保留 `dependencyMet` |
| 派发 | `src/host/dispatch/service.ts:652-655,1016-1018` | 用 `gatingUnmet`；错误码与文案区分档位 |
| 查询/视图 | `src/host/query/tasks.ts:255-272`、`src/host/api/state.ts:180,211-214`、`tools/index.ts:482,674` | `ready`/`waitingFor` 用门控版；TaskView 增 `unlock` |
| 报告触发 | `src/host/tools/index.ts` report 成功路径（`:1574` 附近） | 清 `reportPending` 后触发 `afterReportReady` |
| 通知 | `src/host/tasks/notifications.ts` | 新增 `afterReportReady`/`afterGateChanged`/`afterUpstreamReopened`；文案分档；去重键与清除 |
| 返工通知 | `src/host/dispatch/service.ts` 续派成功处 | 上游 `review→queued` 后对已放行下游投 `[task-upstream-reopened]` |
| 路由 | `src/host/api/routes/handlers.ts`、`src/host/api/validation.ts` | 人专用改档位路由；`expectedRevision`；非法边 id |
| 看板 | `src/client/TaskModal.tsx:283-321`、`BoardDependencies.tsx`、`types.ts`、`state.ts`（normalize）、`store.ts`、`locales.ts` | 逐边档位选择与展示；中英文案；白名单放行 |
| 卡片徽标 | `src/client/board.ts`、`BoardPage.tsx` | "等待 A 报告/验收"状态；不改快捷按钮集合 |
| 测试 | 单测 `dependencies`/`notifications`/`state-machine`；集成 `task-dependencies`/`dispatch`/`m3-actions`；client harness | 档位判定、report 触发、返工通知、人改档位审计、旧数据缺省=done |
| 文档 | `task-state-machine-final.md §6`、`accept-handoff-contract.md`、`implementation-plan.md §9` | 以本报告 §5 为准 |

---

## 7. 工作量重估（对比 v1）

| 项 | 内容 | 人日 |
|---|---|---|
| P1 | 移除 `commander_task_accept` + `allowCommanderAccept`（v1 方案 2） | 0.5–1 |
| P2 | 交接说明解耦（accept 后对所有未终结下游送达） | 0.5–1 |
| P3 | 逐边 `unlock` 字段 + 门控谓词 + dispatch/query/state 接入 | 1.5–2 |
| P4 | report/accept/gate 三类触发 + 文案 + 去重 + 启动补提醒 | 1–1.5 |
| P5 | 上游返工通知（`[task-upstream-reopened]`） | 0.5–1 |
| P6 | 人专用改档位路由 + 审计 + 看板逐边 UI + i18n | 1.5–2 |
| P7 | 单测/集成/e2e/文档/构建 | 1–1.5 |
| **合计** | 可分两期：P1–P2（1–2）→ P3–P7（5.5–8） | **6.5–10** |

v1 对"边级门控"估 4–5.5 人日，本轮上调，原因是：新增了"report 档位"（不是简单 done/released 二值）、明确要求返工通知与逐边 UI，且要在 `ready`/`waitingFor`/徽标/注入四处保持同一谓词。

若只做"review 即放行 + 只删工具"的最小版：P1 + 把门控条件从 `done` 改成 `review`（约 1–1.5 人日），但会踩 A-R2/A-R3，不建议上线。

---

## 8. 若坚持字面方案（两个节点布尔 + 默认 false + dependsOn 不动）

**不能按字面做**，三条约束互斥：

1. 第 2 点要求 `dependsOn` 只管关系 → 放行由 flag 决定；
2. 第 3 点要求旧数据"默认不阻塞 = 与当前一致" → 但当前 `dependsOn` 是阻塞的；
3. 第 1 点要求"上游待验收即解锁" → 需要一个比 `done` 更宽的档位信号。

最接近用户意图、且逻辑自洽的落地：

1. `dependsOn` 保留关系与**默认 done 门控**（第 2 点的"顺序"部分成立；"放行全交给 flag"不成立，但效果可接受）。
2. 每边一个 `unlock` 档位（`done`/`report`），默认 `done`——这就是"阻塞下游/等待上游"的实际落点，只是存在边上、不是节点布尔。
3. 默认不是 `False` 而是"继承"：旧数据零迁移、行为不变（第 3 点的**意图**成立）。
4. 人可逐边改档位/放行；指挥官不能改（保住方案 2 的原则）。
5. 看板：有边的卡/抽屉出逐边控制；孤立卡不出（无对象）。

如果用户坚持"每个任务两个开关"的**交互形态**，可以做成抽屉里的两张汇总卡（"本任务解锁下游的条件"、"本任务等待上游的条件"），但**写入仍落到每条边**，避免扇出误伤与双真相。

---

## 9. 需要拍板的问题（本轮更新）

| # | 问题 | 推荐 | 影响 |
|---|---|---|---|
| Q1 | 验收还是不是关卡？ | 是（但允许事后验收，需另设强制点如"链尾必须验收"） | 决定 review 解锁是否会把验收彻底架空 |
| Q2 | 解锁点三选一 | `report`（review 且报告已整理） | 决定 A-R2（零证据）是否发生 |
| Q3 | 门控粒度 | 边级 | 决定扇出是否误伤、审计是否可行 |
| Q4 | 旧数据默认 | 继承 `done`（行为不变） | 决定是否需要迁移/是否升级突变 |
| Q5 | 谁能改放行 | 只给人 | 决定方案 2 的原则是否真的恢复 |
| Q6 | 上游返工如何处理下游 | 通知 + 人在看板决定停/继续（Host 不自动停） | 决定返工是否会造成静默污染 |
| Q7 | 交接说明何时送达 | accept 后对所有未终结下游送 | 决定下游提前开工后能否拿到交接 |
| Q8 | 是否保留节点双开关的 UI 形态 | 可保留为汇总入口，存储落边 | 决定用户界面与实现的对齐 |

---

## 附录 A：本轮新增证据索引

| 结论 | 证据 |
|---|---|
| 自动进 review 允许零验收 | `src/host/tasks/state-machine.ts:143-146`、`src/host/trigger/status.ts:82-99` |
| 报告到达清 `reportPending` | `src/host/tools/index.ts:1574` |
| 续派返工轮次与验收归档 | `src/host/dispatch/service.ts:422-449` |
| 会话占用只拦 queued/running | `src/host/tasks/session-occupancy.ts:8-20` |
| 同会话占用拒绝 attach | `src/host/dispatch/service.ts:794,1072-1074` |
| 解锁只在 accept 后、只挑 draft/proposed | `src/host/tasks/notifications.ts:88-94,163-166` |
| 交接说明注入 | `src/host/tasks/notifications.ts:51-54` |
| 有未决确认卡时 pump 停止 | `src/host/tasks/notifications.ts:112` |
| 人验收路由 | `src/host/api/routes/handlers.ts:712-718` |
| 依赖边着色按 done | `src/client/BoardDependencies.tsx:126` |

> 本文只做评估，未改动任何功能代码、未改契约正文、未发版、未安装插件。v1 报告保持不变。
