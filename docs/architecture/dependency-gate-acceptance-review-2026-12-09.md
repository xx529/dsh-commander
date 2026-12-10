# 任务依赖阻塞与验收语义改造 · 评估

> 日期：2026-12-09
> 基线：`dsh-commander` v0.3.12（commit `1f9bdf1`）
> 状态：**评估稿（只读结论，不改功能代码、不发版、不装插件）**
> 评估对象：用户 2026-12-09 提出的三项改造——
> ① 给任务加「阻塞下游 / 等待上游」两个布尔位；② 移除 `commander_task_accept`；③ 看板卡片出现这两个开关。
> 关联契约：`task-state-machine-final.md`（§6 依赖）、`accept-handoff-contract.md`（验收权限）、`auto-review-contract-patch.md`（回合结束自动进 review）、`docs/NEXT-PHASE.md`（§2 冻结决策）。

---

## 0. 结论表

| # | 判断对象 | 判断 | 一句话结论 | 替代/修正 | 粗估 |
|---|---|---|---|---|---|
| 1 | 验收语义从 commander 侧移除 | **合理** | 与冻结决策和状态机原始决策一致；`commander_task_accept` 是当初为解链路阻塞而开的例外，不是必须保留的能力 | 直接删除；历史 `acceptedBy='commander'` 只读保留 | 0.5–1 人日 |
| 2 | 不再提供自动验收 tool（方案 2） | **合理** | Host 从未"自动"验收，是指挥官可主动调 tool；删掉 tool 即关闭唯一绕过口 | 同步删 `allowCommanderAccept` 设置项（保留旧配置容错） | 含上 |
| 3 | 「阻塞下游 / 等待上游」两个布尔位（方案 1） | **不建议原样** | 节点级双端开关与 `dependsOn` 形成两套真相；默认 `False` 与现状相反；同一关系可被两端各说一套 | 改成**边级门控**（推荐，4–5.5 人日）或**单枚举 `unlockPolicy`**（3–4 人日）；见 §5 | 4–5.5 人日（B）/ 3–4 人日（C） |
| 4 | 两个开关默认 `False` | **不合理** | 升级瞬间要么让全部现存 `dependsOn` 失效（行为突变），要么开关只是装饰（自相矛盾） | 默认保持"验收后解锁"，显式迁移；新语义作为 opt-in | 0.5 人日 |
| 5 | 看板卡片加两个按钮（方案 3） | **合理但需改** | "没有上游或下游"有三种读法：两种会让按钮空转，一种会让真正卡死的卡反而没有按钮 | 按钮绑到"有对应关系"的卡；"控制阻塞关系"真正缺的是依赖编辑器 | 1.5–2 人日 |
| 6 | 每次派发前验证上下游阻塞 | **合理**（现状已具备，只需扩展） | `commander_task_dispatch` 首派与确认两处都已有 `dependenciesMet` 守卫 | 只校验"上游门控"；不要把下游计入放行（会死锁） | 0.5 人日 |
| 7 | 解锁仍通过 context 注入触发推理回复 | **合理** | 现有 `[task-unblocked]` 就是这条路 | 但需重新定义**触发点**：门控关掉后"解锁"没有事件了 | 1–1.5 人日 |

**总判断**：方案 2 直接采纳；方案 1 的意图（把「等验收」从默认行为改为可控策略）成立，但**表达方式应改**；方案 3 的按钮位置需要澄清。推荐路径：**先做 2（0.5–1 人日）**，再按 §5 的 B 或 C 做门控（3–5.5 人日），不建议按当前两布尔位字面实现（6–8.5 人日且有双真相风险）。

---

## 1. 现状核对（先纠正一个事实）

### 1.1 "自动验收"其实是"指挥官可自行验收"

- 状态机里 `review>done` 的 actor 是 `['user_accept', 'commander_accept']`（`packages/dsh-commander/src/host/tasks/state-machine.ts:76`）。
- 工具 `commander_task_accept` 只在**有未终结后继**时放行（`src/host/tools/index.ts:1619-1697`，守卫 `hasPendingDependents` 见 `src/host/tasks/dependencies.ts:40-42`）。
- Host **没有任何**自动 accept 的触发点：`performAccept` 只由人路由 `POST /commander/tasks/:id/accept`（`src/host/api/routes/handlers.ts:712-718`）和该工具调用（`src/host/tasks/actions.ts:59-104`）。

所以现状不是"系统自动验收"，而是"**指挥官被允许替人验收有下游的任务**"。这个区别影响判断：删工具是删一个**授权**，不是删一段自动化。

### 1.2 验收语义本来不该在 commander 侧

- `docs/NEXT-PHASE.md:29` 冻结决策第 9 条：**只有验收必须人触发**。
- `docs/architecture/task-state-machine-final.md:68` 不变量 1、`:98` 迁移表、`:506` 取舍表（`owner 自己 complete` 明确"不吸收，done 仅人 accept"）。
- `docs/architecture/accept-handoff-contract.md:13-16` 自己写明这是**产品取舍**："指挥官拆解的任务可以自己验收并推进链路；链尾必须由人验收"。

即：`commander_task_accept` 是为了解决"链路等待人验收"而开的**有意识的例外**，与冻结面冲突。用户说"放在 commander 侧有违原则"，在仓库契约里是有据的。

### 1.3 现在的依赖门控与解锁链路

| 环节 | 实现 | 位置 |
|---|---|---|
| 依赖满足判定 | `dep.status==='done'` 或 `archived && archivedFrom==='done'` | `src/host/tasks/dependencies.ts:9-13` |
| 派生 `ready` | 仅 `draft/proposed` 且依赖全满足 | 同上 `:25-28` |
| 派发守卫 | 首派、确认路径**各校验一次** `dependenciesMet`，未满足返回 `dependency_unmet`、不建确认卡 | `src/host/dispatch/service.ts:652-655`、`:1016-1018` |
| 解锁提醒 | `accept` 首次成功 → `afterAccepted` → 找 `ready` 且 `draft/proposed` 且未提醒的后继 → 一次投一条 `[task-unblocked]` | `src/host/tasks/actions.ts:100-103`、`src/host/tasks/notifications.ts:88-94,163-166` |
| 去重 | 单字段 `dependencyNotifiedAt`（毫秒时间戳） | `src/host/schema.ts:345`、`notifications.ts:96-108` |
| 依赖失效提醒 | `cancel` / 归档 `review` 来源任务 → 对 `draft/proposed` 后继投 `[task-dependency-blocked]` | `notifications.ts:145-160`、`board/service.ts:418` |
| 建卡时 | **不触发**任何依赖通知（`commander_task_create` 无 `afterTasksChanged` 调用） | `src/host/tools/index.ts` create 段 |
| 人工改关系 | **没有任何 UI**；看板 PATCH 只允许 `priority/title/requirement`（`src/host/board/service.ts:204-211`），依赖只能指挥官用 `set_dependencies` 改 | 同上 |

**关键事实**：今天人**完全不能**创建/删除/调整依赖关系。"让人能手动控制阻塞关系"这个目标目前是 0，不是"有个开关不够方便"。

### 1.4 自动进 review 让"验收"成为链路上的固定等待点

`turn/end` 后 Host 立即 `running→review` 并打 `reportPending`（`auto-review-contract-patch.md:30-43`）。因此工作会话一交付，任务就进"待验收"列，而下一条依赖任务按现状必须等 `done`——这就是用户感受到的"下游要等上游验收"。

---

## 2. 方案 1 评估：两个布尔位

### 2.1 两个布尔位能不能表达现有 `dependsOn` 的全部语义

| 场景 | 现状 `dependsOn` | 两个布尔位能否表达 | 说明 |
|---|---|---|---|
| 多前序 A,B → C | 全部 `done` 才放行 | ✅ 能 | `waitUpstream` 对全部入边生效 |
| 前序已验收 | 已满足，直接可派发 | ✅ 能 | `dependencyMet` 不变 |
| 前序被取消/归档（未验收） | 建边时禁止指向 `cancelled`/非 done 归档；已存在的边永久不满足 | ⚠️ 部分 | 关掉门控后可以派发，但 `waitingFor`、badge、`[task-dependency-blocked]` 仍按旧语义报警 → 话术不一致 |
| 链式 A→B→C | 逐级 `done` 才解锁 | ✅ 能（若两端开关都开） | 但任一端关掉，整条链断在该边，且没有机制提示"链已断" |
| 依赖已满足时直接派发 | 守卫放行 | ✅ 能 | 无变化 |
| **门控粒度** | 边级（每对 A→B 一条边） | ❌ 不能 | 节点级开关无法表达"A→B 要等验收、A→C 不用" |
| **门控到哪一步** | 只有 `done` | ❌ 不能 | 无法表达"review 即放行"（而这正是用户痛点的另一解） |

结论：两个布尔位只能表达**"这条边是否门控"**这一维，且是**节点级近似**；表达不了粒度、条件、以及现有校验/展示/提醒的全部语义。要做对，必须把它们串进门控判定的每一个派生函数，成本不在字段，而在"门控"成为一等谓词。

### 2.2 与 `dependsOn` 并存 = 两套真相（具体清单）

假设 B `dependsOn=[A]`、`waitUpstream=false`、A 未验收：

| 消费者 | 仅看 `dependsOn` 时 | 加上布尔位后的矛盾 |
|---|---|---|
| `waitingFor(B)` | `[A]` | 卡上仍显示"等待 A 验收" |
| `isReady(B)` | false | 若派发却放行 → `ready=false` 但可派发 |
| `commander_task_get` / `task_list.dispatchable` | false | 指挥官看到不可派发，工具却接受 |
| `[task-unblocked]` | 永不触发（`isReady=false`） | 下游"已解锁"却收不到提醒 |
| `[task-dependency-blocked]` | A 取消时报警 | 门控已关，报警是误报 |
| 依赖连线/红色边 | waiting | 视觉仍说"在等" |
| `validateDependsOn` / 环检测 | 边必须存在 | 边存在但不门控，环检测仍限制 |
| `set_dependencies` 校验 | 不许指向 cancelled | 语义是"关系"还是"门控"分不清 |

**这不是实现细节，是语义定义问题**：同一条边，`dependsOn` 说"依赖"，`waitUpstream=false` 说"不等"，二者只能有一个是真。

### 2.3 默认 `False` 的升级后果

`False` 有两种落地方式，都不可接受：

- **方式一：不迁移，直接按新默认读** → 现存所有 `dependsOn` 边立即失去门控。正在等待的任务突然变"可派发"，`backfill`（`src/host/index.ts:200` 调 `dependencyNotifier.backfill()`）会在启动后集中补提醒，可能一次涌入多条；与"单确认卡"（`service.ts:656-660`）叠加后表现为"一堆任务突然都能派了"。
- **方式二：不接线到判定** → 开关只是看板上的装饰，改了不影响任何行为，违反用户本意。

**唯一自洽的选择**：默认保持"验收后解锁"（即逻辑上 `True`），新语义作为人/指挥官显式 opt-out；存量记录无需迁移即可保持现状。

### 2.4 节点级 vs 边级

用户要的是"任务卡上的两个按钮"，但门控本质是**边**的属性：

- 一张卡可能同时是上游和下游，两个开关各自作用于"全部出边/全部入边"，无法对单条边说话。
- "阻塞下游"在没有下游的卡上无效果；"等待上游"在没有上游的卡上无效果——这正是方案 3 的歧义来源（§4）。
- 边级表达（每对象 `A→B` 一个 `gate` 或 `released` 标记）既满足"人可手动干预"，又保持 `dependsOn` 唯一真相，且按钮天然出现在"这条边"的上下文里。

### 2.5 两个开关的合成语义没有定义（必须先定）

对边 A→B，未验收时：

| 组合 | `A.blockDownstream` | `B.waitUpstream` | 结果 |
|---|---|---|---|
| 1 | false | false | 放行 |
| 2 | true | false | ？A 想阻塞，B 说自己不等 |
| 3 | false | true | ？B 想等，A 说自己不阻塞 |
| 4 | true | true | 阻塞 |

- **OR（任一为真即阻塞）**：上游有"否决权"，B 说"不等"也会被 A 拦住；用户可能觉得"我明明关了 B 的等待"。
- **AND（都真才阻塞）**：更容易静默放行；关掉一端 = 解除，但两端都要维护，误设概率翻倍。
- **端点各管各的（即放弃双端判定）**：`A.blockDownstream` 只决定"A 作为上游时是否门控"，`B.waitUpstream` 退化为默认继承/展示，不参与判定——这实际上已经把双布尔位降成一个"边级门控"，不如直接做 §5 B。

无论选哪种，都必须在契约里写死并给 UI 明确提示（例如卡片上标"由上游 A 强制阻塞"）。

### 2.6 结论

**合理但需改**。意图（门控可选、人可干预）成立；表达方式建议改为边级门控（§5 B）或单枚举 `unlockPolicy`（§5 C），并保持默认行为不变。若坚持节点级双布尔，至少需要：默认保持现状、定义 OR/AND、门控接入全部派生函数、迁移回填、通知去重改造。

---

## 3. 方案 2 评估：移除 `commander_task_accept`

### 3.1 合理性

**合理**，理由三条：

1. 与冻结决策 `NEXT-PHASE.md:29` 和状态机 `:68/:98/:506` 一致；
2. 它是指挥官绕过"人握最后一关"的唯一口；
3. 保留它时，即使门控改成 opt-in，指挥官仍可通过"验收 + 门控"双重手脚推进链路，原则问题不会因加开关而消失。

### 3.2 删除后的连锁影响（不是删一个函数）

- 工具面：`COMMANDER_TOOL_NAMES` 少一项（`src/host/tools/index.ts:31`）；`buildSpecs` 的返回（`:1701`）。
- system prompt：4a/4g 提到该工具、4k 整段删（`src/host/session/prompt.ts:16,24,26`）。
- 设置项：`allowCommanderAccept` 的 schema（`src/host/schema.ts:94,501`）、`PUT /commander/config` 校验（`src/host/api/validation.ts:114,139-142`）、GET 回显（`handlers.ts:425`）、设置页开关与文案（`SettingsSection.tsx:200,304`）、`tests/client/settings-v4.*`、`harness/settings-v4.mjs`。
- 状态机 actor：`commander_accept` 可从白名单移除（`state-machine.ts:76`），`performAccept` 的 `actor` 参数保留（人路由仍用 `user`）。
- 历史数据：`acceptedBy='commander'`、带 `acceptNote` 的 done 任务保留；看板"指挥官验收"标识继续可显示（`TaskModal.tsx:917`）。
- 交接说明链路：`acceptNote` 仍由人验收写入，`[task-unblocked]` 仍携带（`notifications.ts:51-54`）——**前提是这条解锁提醒还会发生**；门控关掉后它不会发生（见 §6.3）。
- 配置兼容：`isCommanderConfig` 只校验已知字段，旧记录里残留 `allowCommanderAccept` 不会导致加载失败；但 `validateConfigPatch` 的 `rejectUnknown` 会拒绝旧客户端继续发送该字段——如果先发 Host 再让页面硬刷新，中间窗口保存配置会 400。建议先保留接收但不再生效，下个版本再删。

### 3.3 结论

**合理**，可独立先做（0.5–1 人日）。删除不会自动解决用户痛点，只恢复原则；痛点的另一半必须靠门控方案。

### 3.4 关键补充：如果指挥官还能改开关，方案 2 的原则收益会被抵消

用户方案 1 写明"commander 可在创建/更新任务时改"这两个开关。若成立，则：

- 指挥官把 A 的"阻塞下游"关掉，B 立即可以派发——效果等同于指挥官自己验收 A，但**更隐蔽**：任务仍停在 `review`（未验收），看板上没有"指挥官验收"标识，也没有 `acceptNote` 交接说明。
- 与方案 2 的目标（验收语义回到人）直接冲突：只是把"指挥官替人验收"换成"指挥官替人放行"，人依然不是最后一关。
- 且这条路径没有 `hasPendingDependents` 这类约束，指挥官可对任何任务、任何下游生效。

**建议**：若保留门控开关，**改开关必须是人专用**（或至少"解除门控"必须人确认），指挥官只能创建依赖、不能解除门控。否则方案 2 只删了工具，没删语义。这条应作为方案是否成立的前置决策（见 Q7）。

---

## 4. 方案 3 评估：看板卡片按钮

### 4.1 "没有上游或下游任务的任务卡" 的三种读法与后果

原句在中文里至少三种读法：

| 读法 | 卡片范围 | 后果 |
|---|---|---|
| **A. 无任何边（孤立卡）** | `dependsOn` 为空且没有后继 | 按钮出现但**没有任何边可作用**：开关只能作为"未来关系的默认策略"，当前视图无可见效果；而真实链路卡（都有边）一个按钮都没有，与"动态干预"目标相反 |
| **B. 缺任一侧（链头或链尾）** | 至少一侧为空 | 链头卡没有上游，"等待上游"按钮无效果；链尾卡没有下游，"阻塞下游"无效果——一半按钮是空操作 |
| **C. 有对应一侧（推荐）** | 有下游才出"阻塞下游"，有上游才出"等待上游" | 每个按钮都有明确作用对象；但此时"阻塞下游"仍是**针对全部出边**的批量开关，不是单边控制 |

另有第四种可能意图：**按钮不是开关，而是"建立关系"的入口**（选一张上游/下游卡）。若是这个意思，两态按钮无法表达，需要选择器 + 新路由，是另一个功能。

### 4.2 "让人能手动控制阻塞关系"的真实缺口

- 现状：看板只显示依赖（`BoardDependencies.tsx` 只读、`TaskModal.tsx` 只读列表），人**不能**新增/删除依赖；依赖只能指挥官 `set_dependencies`（且仅 `draft/proposed/blocked(round1)`，`tools/index.ts:845-849`）。
- 因此"手动控制阻塞关系"至少包含两件事：**控制关系本身**（谁等谁）与**控制关系是否门控**（等不等）。两个布尔位只做后者，且在孤立卡上连后者都做不了。
- 如果只做开关不做依赖编辑器，人依然无法给一张孤立卡"接上"上下游，开关永远是空转。

### 4.3 按钮的后端与审计成本

- 新写入口：`PATCH /commander/board/tasks/:id` 当前白名单只有 `priority/title/requirement`（`board/service.ts:209-211`），加字段属于契约变更，需要 `docs/architecture` 先行。
- 审计：看板人工改动走 `board_edits` + 30s 合并注入 `[board-edit]`（`board/service.ts:33-36, 60-71`），注入文本循环只认三个字段（`:63`），加门控字段要扩展 union 与注入文案，否则指挥官不知道开关被改过。
- 并发：`patchTask` 用 `editId` 幂等，不带 `expectedRevision`；而指挥官侧 `set_dependencies` 用 CAS。人改开关与指挥官改依赖并发时需要明确谁赢（建议开关带 `expectedRevision` 或至少 last-write-wins + timeline 记录）。
- i18n：中英两份字典同改（`src/client/locales.ts`），client harness 有 key 覆盖测试。

### 4.4 结论

**合理但需改**：按钮应出现在"有对应边"的卡上（读法 C），且应表达为**对具体边的操作**；若目标是"控制关系"，需要依赖编辑器，不是两个开关。

---

## 5. 替代方案对比

| 方案 | 内容 | 是否单一真相 | 表达力 | 人工干预 | 工作量 | 评价 |
|---|---|---|---|---|---|---|
| **A. 最小** | 只删 `commander_task_accept` + 设置项；依赖语义不动；链路由人逐步验收 | ✅ | 现状 | 无 | 0.5–1 人日 | 恢复原则，但不解决"人等"痛点；可立即做 |
| **A+E** | A + **交接说明解耦**：人验收时，无论下游是否已开始，都把 `acceptNote` 送达到指挥官（新增注入或 `commander_task_get` 可读 + 一次提醒） | ✅ | 现状 | 无 | +0.5–1 人日 | 低成本修补"下游提前开始后收不到交接说明"的隐患（见 §6.3） |
| **B. 边级门控**（推荐） | `dependsOn` 仍是唯一关系来源；边加 `gate: 'accepted' \| 'released'`（缺省 `accepted`），或在下游记 `releasedDependencies: string[]`；人可对未满足的依赖逐条"放行/收回" | ✅ | 高（可逐边、可加"review 即放行"） | 强（逐边放行） | 4–5.5 人日 | 最贴合"人控制阻塞关系"，且反向可撤销、可审计 |
| **C. 单枚举** | 下游任务一个 `unlockPolicy: 'on_accept' \| 'on_deliver'`，缺省 `on_accept` | ✅（描述同一依赖强度） | 中（节点级，但语义明确） | 中（整卡切换） | 3–4 人日 | 比两布尔位少一半状态，且能直接解"等验收"痛点 |
| **D. 用户原案** | 两个布尔位 + 按钮 + 全链路门控 | ❌ | 中 | 中（但常空转） | 6–8.5 人日 | 不建议按字面做 |

**推荐**：先 A+E（1–2 人日）恢复原则并修补交接说明；再按对"人工干预粒度"的要求在 B / C 中二选一。若用户坚持"每个任务两个开关"的形态，建议把它实现成 C 的两个派生展示（"本任务等待上游：开/关"、"本任务阻塞下游：开/关"，实际存储仍是边级或单枚举），避免双真相。

---

## 6. 可行性：改动面清单（按推荐路径 B 列出，D 在此基础上多出迁移与去重改造）

### 6.1 存储与字段

| 层 | 位置 | 改动 |
|---|---|---|
| 记录 | `src/host/schema.ts:304-352` | B：`gates?: Record<depId, 'accepted' \| 'released'>` 或 `releasedDependencies?: string[]`；C：`unlockPolicy?: 'on_accept' \| 'on_deliver'`；D：`blockDownstream?/waitUpstream?: boolean` |
| 校验 | `schema.ts:713`（`isTaskRecord`） | 新增可选字段校验；D 需布尔；B 需键必须是 `dependsOn` 子集 |
| 迁移 | 无任务迁移框架（只有 `schedule/migration.ts`） | D 的 `False` 默认必须回填全部存量任务；B/C 缺省值即旧行为，**无需迁移**（这是选 B/C 的主要理由） |
| 视图 | `src/host/api/state.ts:180,211-214`、`src/host/query/tasks.ts:255-272` | `waitingFor`/`ready`/`dispatchable` 必须用"门控谓词"重算，不能两套 |

### 6.2 派发前校验

| 位置 | 改动 |
|---|---|
| `src/host/dispatch/service.ts:652-655`（首派） | 由 `dependenciesMet` 换成 `gatingUnmet(task)`：只判**上游门控**；错误码仍 `dependency_unmet`，message 区分"上游未验收"与"上游已放行/无需门控" |
| `:1016-1018`（确认路径） | 同上；确认卡创建后开关被改也要拒绝（现状会重读依赖，天然覆盖） |
| `src/host/tasks/dependencies.ts` | 新增 `gatingUnmet`/`gatedWaitingFor`；保留 `dependencyMet` 作为"满足"判定 |
| `src/host/query/tasks.ts:271`、`tools/index.ts:482,674` | `ready`/`waitingFor` 改用门控版，否则 agent 看到"不可派发"而工具接受，或反之 |
| 下游方向 | **不要**在派发时校验"下游是否在等"——那会让父任务永远派不出去，直接死锁 |

### 6.3 解锁注入链路（`[task-unblocked]`）

现状：`accept` → `afterAccepted` → `readyDependents`（要求后继 `draft/proposed` + `isReady` + 未提醒）→ 一次一条 → `deliverContextMessage` → 写 `dependencyNotifiedAt`（`actions.ts:102`、`notifications.ts:88-94,114-143`）。

门控改动后必须新增的触发点与语义：

| 触发 | 现状 | 改动后需要 |
|---|---|---|
| 人 accept 上游 | 已触发 | 门控为 `accepted` 的边照旧；`released` 边不需要（早已放行） |
| 人/指挥官把边从 gating 改 released | 无 | `afterTasksChanged`（已有入口）需登记；并清 `dependencyNotifiedAt` 以免"曾经提醒过"挡住 |
| 下游建卡时就没有门控（released，或 `dependsOn` 为空） | **create 不通知**，但 create 响应已含 `ready` | 指挥官在 create 响应里能看到 `ready=true`，无需补提醒；只有"建卡后才解锁"才需要通知（见上一行） |
| 上游 cancel/archive | `afterDependencyInvalidated` 对全部 `draft/proposed` 后继发 `[task-dependency-blocked]` | 需按门控过滤，只对仍被阻塞的后继发；已放行的不应误报 |
| 去重 | 单字段 `dependencyNotifiedAt` | 门控来回切换会需要"再次提醒"，需在门控变化时清除该字段；`dependencyNotifiedAt` 是全局单值，无法区分"因哪条边就绪" |

**交接说明（`acceptNote`）的隐患**：`readyDependents` 只挑 `draft/proposed` 的后继（`notifications.ts:91`）。如果下游因门控放松而**已经 running**，人验收上游时 `acceptNote` 不会投递，指挥官永远拿不到交接说明——这会让"验收交接"机制在实际链路里静默失效。方案 A+E 就是修这个：accept 后对所有"依赖它的未终结任务"（不限状态）投一次交接说明，或让 `commander_task_get` 可读 `acceptNote` 并由提醒引用。

### 6.4 看板与路由

| 位置 | 改动 |
|---|---|
| `src/host/board/service.ts:204-211` | 新增字段或新路由（建议 `POST /commander/tasks/:id/gates` 或 `PATCH` 扩展）；不接受裸 `status` |
| `board/service.ts:20,60-71,233-298` | `BoardField` 扩展（若走 board-edit），`[board-edit]` 文本增加开关行；或走独立 timeline 类型 `gate`（B 建议独立，不混入元数据编辑） |
| `src/host/api/routes/handlers.ts` | 新路由校验 + `task.updated`/`tasks.changed` 广播 |
| `src/client/types.ts`、`state.ts`（normalize） | TaskView 新字段；**客户端白名单不放行会被静默丢弃**（历史上踩过） |
| `src/client/BoardPage.tsx:117-135,926-960` | 卡片动作按钮（现有 `BoardCardAction` 结构可直接复用） |
| `src/client/BoardDependencies.tsx`、`TaskModal.tsx:283-321` | 抽屉里对每条未满足依赖给"放行/收回"，并显示是谁放行、何时 |
| `src/client/store.ts`（如 `acceptTask` 同层） | 新 action + 乐观更新/失败回滚 |
| `src/client/locales.ts` | 中英两份同改，否则 `locales.test.ts` 挂 |

### 6.5 与 report / acceptance 的联动

- `commander_task_report` 不受影响（仍写 `review`）；`accept` 仍写 `done`，只是 actor 回到只有 `user_accept`。
- `hasPendingDependents` 仍被 `TaskView`（`api/state.ts:213`）和抽屉"验收时是否弹交接说明框"（`TaskModal.tsx:861`）使用，**保留**。
- `acceptNote`/`acceptedBy` 字段保留；`acceptedBy='commander'` 只存在于历史记录。
- `reportPending` 与门控无直接关系；但若采用 `unlockPolicy='on_deliver'`（C 的另一种取值），"交付"应定义为 **report 已整理**（无 `reportPending`），否则下游会基于未整理的报告开工。

### 6.6 设置项

- `allowCommanderAccept` 删除：`schema.ts:94,501`、`api/validation.ts:114,139-142`、`handlers.ts:425,470`、`SettingsSection.tsx:200,304`、`client/types.ts:786,800`、locales。
- 兼容窗口：先保留 Host 侧接收但无效，等页面与客户端都升级后再删；或在 `rejectUnknown` 里保留该键一版。

### 6.7 测试与文档

- 删除/改写：`tests/integration/commander-accept-tool.test.ts`（整文件）、`tests/integration/m1-tools-scope.test.ts`、`tests/unit/tools.test.ts`、`tests/client/settings-v4.test.ts`、`tests/client/harness/settings-v4.mjs`。
- 新增：门控谓词单测（多前序、放行、撤销、环、取消）、dispatch 两处守卫、通知触发/去重、看板开关路由（CAS/审计）、client 渲染、e2e A→B→C（放行与不放行两条路径）。
- 契约文档：`task-state-machine-final.md §6`、`accept-handoff-contract.md`（标记被本改造取代）、`implementation-plan.md §9/§10`、`AGENTS.md` 看板条目。

### 6.8 现存任务兼容矩阵

| 存量形态 | 不迁移（B/C 缺省=旧行为） | 若按 D 默认 False 且迁移 |
|---|---|---|
| 有 `dependsOn`、在 `draft/proposed` 等待 | 保持等待 | 需回填为"门控开"，否则升级后突然可派 |
| 在 `review`（等验收） | 不变；人验收 | 不变 |
| 在 `running/queued` | 不受门控影响（门控只在派发前） | 同上；但若门控被事后关闭，已在跑的任务不会被撤回——需在 UI 说明"只影响未来派发" |
| 历史 `done` 带 `acceptedBy='commander'` | 原样展示 | 原样展示 |
| 配置里残留 `allowCommanderAccept` | 加载容错，忽略 | 同 |

---

## 7. 风险清单

| # | 风险 | 触发条件 | 后果 | 兜底/缓解 |
|---|---|---|---|---|
| R1 | 双属性与 `dependsOn` 语义冲突 | 两布尔位与边共存且不接线 | 同一关系两套结论；工具、UI、注入各说一套 | 选边级/单枚举；门控谓词唯一实现并被所有派生函数复用 |
| R2 | 默认值造成升级突变 | 默认 `False` 且已接线 | 存量依赖瞬间失效，启动集中补提醒 | 默认保持现状；D 方案必须写迁移 |
| R3 | 解锁提醒重复/漏发 | 门控反复切换、多上游分批 accept | 重复打扰，或就绪无人知 | 门控变化清 `dependencyNotifiedAt`；投递键带原因；一次一条保持 |
| R4 | 门控关闭后交接说明静默丢失 | 下游提前开始，上游后验收 | `acceptNote` 永远到不了指挥官 | 方案 E：accept 后对全部未终结后继投交接说明（或工具可读） |
| R5 | 人改开关不可逆/无审计 | 只写布尔、不记 timeline | 无法回答"谁在何时放行"；误设难追 | 强制 timeline（actor/at/before/after）+ 可选理由；抽屉展示 |
| R6 | 误设导致永久卡死 | 上游取消/归档但边仍门控 | 下游永远不可派，且无提醒 | 看板对"门控且依赖已终态"的卡给强提示 + 一键放行/改依赖；启动扫描补提醒（现有 `backfill` 只补 ready，不补 broken） |
| R7 | 放行后无法收回 | 下游已 queued/running | 人收回开关也不停止下游 | 契约写明"门控仅派发前生效"；收回只影响未派发任务；如需强停用 cancel |
| R8 | 按钮位置歧义导致兜底失效 | 按字面"无上下游客"实现 | 真正卡死的卡（有上游）没有按钮 | 采用读法 C：有对应边才出按钮；孤立卡另给"添加依赖"入口 |
| R9 | 下游方向的派发校验造成死锁 | 按"每次派发前验证上下游"字面把下游也计入 | 父任务永远派不出去 | 只校验上游门控；下游约束属于下游自己的派发 |
| R10 | 旧客户端保存配置 400 | 删除 `allowCommanderAccept` 后 `rejectUnknown` | 设置页保存失败 | 先保留接收一版；或前端先发 |
| R11 | 人改开关与指挥官 `set_dependencies` 并发 | 两边同时写 | 覆盖/丢改动 | 开关写入口带 `expectedRevision`；冲突返回 stale 并要求刷新 |
| R12 | 提醒风暴 | 建卡即 ready + 启动 backfill + 批量放行 | 多张确认卡排队，指挥官上下文被提醒占满 | 保持"一次一条 + 单确认卡"；建卡通知加节流/只对显式放行动作 |
| R13 | 指挥官借改开关绕过人验收 | 开关对指挥官可写 | 等价于恢复"指挥官替人验收"，方案 2 形同虚设且更难审计 | 解除门控只给人；指挥官只可建依赖；必要时加确认卡 |

---

## 8. 建议方案与迁移步骤草稿

### 8.1 分阶段（推荐路径）

| 阶段 | 内容 | 预估 | 可独立发布 |
|---|---|---|---|
| P0 | 契约先行：新增本文档结论 + 修改 `task-state-machine-final.md §6`、`accept-handoff-contract.md`（标记被取代） | 0.5 人日 | — |
| P1 | 移除 `commander_task_accept` + `allowCommanderAccept`（含 prompt/设置/测试/旧配置容错） | 0.5–1 人日 | ✅ |
| P2 | 交接说明解耦（E）：accept 后对全部未终结后继投 `acceptNote`（或 `commander_task_get` 可读） | 0.5–1 人日 | ✅ |
| P3 | 门控：B（边级放行，推荐）或 C（`unlockPolicy`）；门控谓词统一接入 dispatch/query/state/notifier | 2–3 人日 | ✅ |
| P4 | 看板卡片/抽屉的逐边"放行/收回" + 路由 + 审计 + i18n + client 测试 | 1–1.5 人日 | ✅ |
| P5 | 集成/e2e/文档/构建 | 1 人日 | — |

合计：**P1 0.5–1 / P1+P2 1–2 / 全量 5.5–8 人日**（B 路径）。若选 C 路径约少 1–1.5 人日。

### 8.2 迁移步骤草稿（B 路径，无存储迁移）

1. 加字段 `releasedDependencies?: string[]`（或 `gates`），校验必须是 `dependsOn` 子集。
2. 新增 `gateSatisfied(task, dep)`：依赖 `done`（或 done→archived）**或** 依赖 id ∈ `releasedDependencies`。
3. `dependenciesMet` 保持"物理满足"；新增 `gatingUnmet` 供 dispatch 与提醒使用；`ready`/`waitingFor` 改用门控版。
4. 解锁提醒：accept 后按门控过滤；放行/收回动作后调 `afterTasksChanged` 并清 `dependencyNotifiedAt`。
5. 看板：未满足依赖行加"放行"；已放行行加"收回"；timeline 记 `gate`（actor/at/before/after）。
6. 兜底：启动时扫"门控且依赖为 cancelled/非 done archived"的任务，投一次提醒（替代只补 ready 的 backfill）。
7. 回滚：删字段不影响旧读取（可选字段）；把 `releasedDependencies` 视为空即回到旧行为。**注意**：删除字段不可在已放行的任务上回滚其历史效果（已派发的下游不会停）。

### 8.3 若用户坚持 D（两布尔位）的最小可行改法

1. 默认值改为"保持现状"（新任务写入 `true`，存量不写按 `true` 读）；UI 上开关显示为"取消默认门控"。
2. 合成语义定死为 **OR**（上游可否决），UI 标注"由上游强制阻塞"。
3. 门控接入全部派生函数（§6.2/6.3），`dependencyNotifiedAt` 在开关变化时清除。
4. 按钮只在有对应边时出现；孤立卡另做"添加依赖"入口，否则开关空转。
5. 工作量：6–8.5 人日，且后续若再加"review 即放行"等条件会再翻一倍——这是不推荐的原因。

---

## 9. 需要用户拍板的歧义点

| # | 问题 | 选项 | 影响 |
|---|---|---|---|
| Q1 | 两个开关的默认值 | (a) 保持现状=验收后才解锁（推荐） / (b) 默认不门控 | 决定是否要存量迁移、是否升级突变 |
| Q2 | 两端开关谁说了算 | OR（上游可否决）/ AND（都开才阻塞）/ 只看下游 | 决定"我关了等待"会不会仍被上游拦住 |
| Q3 | "上游"范围 | 直接 `dependsOn` / 全部祖先（传递闭包） | 传递闭包在门控放松后与"已满足"判定不一致，需额外计算 |
| Q4 | 按钮出现在哪类卡 | 无任何边（字面）/ 缺任一侧 / 有对应一侧（推荐） | 决定按钮是否空转、兜底是否可达 |
| Q5 | 按钮是"开关"还是"建立关系" | 开关 / 依赖编辑器 / 两者 | 若目标是"手动控制关系"，两态按钮不够 |
| Q6 | 放行后能否收回、对在途任务是否生效 | 只影响未来派发（推荐）/ 也停已派发 | 涉及是否要接 cancel/stop-session |
| Q7 | 是否允许指挥官参与放行 | 只能人（推荐，与验收一致）/ 指挥官可请求 | 若允许，等于把"人工关"换成"指挥官请求"，需新确认流程 |
| Q8 | 删除 `allowCommanderAccept` 的兼容窗口 | 保留一版接收 / 立即删 | 旧客户端设置页保存是否会 400 |
| Q9 | 交接说明在门控关闭后如何送达 | 不送 / 全部后继都送（推荐）/ 只在报告里带 | 决定 `acceptNote` 机制是否名存实亡 |
| Q10 | "每次派发前验证上下游"是否包含下游 | 只上游（推荐）/ 上下游都验 | 后者会死锁 |

---

## 10. 工作量汇总（人日，1 名熟悉本仓库的开发者，含测试与文档，不含发布/安装）

| 方案 | 内容 | 粗估 |
|---|---|---|
| A | 仅移除指挥官验收 + 设置项 + prompt + 测试 | 0.5–1 |
| A+E | A + 交接说明解耦 | 1–2 |
| C | 单枚举 `unlockPolicy`（含 A） | 3–4 |
| B | 边级放行（含 A、E、看板逐边操作） | 4–5.5 |
| B+全量 | 含 e2e/文档/兜底扫描 | 5.5–8 |
| D | 用户原案字面实现（两布尔 + 按钮 + 迁移 + 去重） | 6–8.5 |

---

## 附录 A：证据索引

| 结论 | 证据 |
|---|---|
| 验收必须人触发是冻结决策 | `docs/NEXT-PHASE.md:29`；`docs/architecture/task-state-machine-final.md:68,98,506` |
| 指挥官验收是例外/取舍 | `docs/architecture/accept-handoff-contract.md:13-16` |
| 自动验收并不存在 | `state-machine.ts:76`、`tools/index.ts:1619-1697`、`actions.ts:59-104` |
| 依赖满足=done | `tasks/dependencies.ts:9-13` |
| 派发两处守卫 | `dispatch/service.ts:652-655,1016-1018` |
| 解锁提醒只挑 draft/proposed | `tasks/notifications.ts:88-94,114-143` |
| 单字段去重 | `schema.ts:345`、`notifications.ts:96-108` |
| 建卡不通知 | `tools/index.ts` create 段 |
| 看板不能改依赖 | `board/service.ts:204-211`、`BoardDependencies.tsx`、`TaskModal.tsx:283-321` |
| 回合结束自动进 review | `docs/architecture/auto-review-contract-patch.md:30-43` |
| 依赖连线/徽标是只读展示 | `src/client/BoardDependencies.tsx:14-66` |

> 本文只做评估，未改动任何功能代码、未改契约正文、未发版、未安装插件。
