# 看板卡片改造（悬停图标 / 运行时长与步数 / 去掉上下游计数 / hover 视觉）· 验收报告

> 日期：2026-12-03（Asia/Shanghai）
> 基线：五列看板（queued 并入运行中）未提交改动之上；未改状态机、派发、五列映射与计数口径。
> 结论：**PASS**。typecheck / test 749 / build / cargo check / harness 全绿；未发版、未安装；版本仍 `0.2.30`。

## 1. 需求对照

| 用户需求 | 实现 |
|---|---|
| 去掉卡片「上游 N / 下游 N」 | 删除卡片 `下游 N` 文本与整块依赖 gate（前置进度/展开列表）；依赖关系仍在任务详情抽屉的「依赖」区展示。 |
| 操作区改图标，顺序 打开会话 → 暂停会话 → 补投回报 → 取消 | 四个固定顺序的图标按钮（`data-action=open-session/pause/repair-reply/cancel`），验收/归档图标排在其后；每个按钮有中文 `title` + `aria-label`，无可见文字。 |
| 补投回报只在 running 但 session 已停时出现 | Host 下发 `runtime.turnStateKnown` + `runtime.sessionRunning`；Client 仅在 `running && turnStateKnown && !sessionRunning` 时渲染。正常回合在跑不显示。 |
| running 卡显示当前轮已运行时长 + 步数，自增，暂停/结束停止 | Host 下发 `runtime.startedAt/endedAt/steps`；Client `<BoardRunStat>` 每秒本地 tick，`endedAt` 存在时冻结。任务离开 running（暂停/验收/结束）后不再渲染统计。 |
| hover 轻抬升 + 边框提亮，不改变底色色相，左侧状态色条原色 | hover 只 `translateY(-1px)`、提亮上/右/下三边、加柔和阴影；不写 `background`，不写整块 `border-color`。依赖高亮同样只染三边。 |
| 键盘 focus-visible 2px 强调环，与 hover 区分 | `outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px;`；hover 无 outline。 |

## 2. Host 新增字段 / 接口与数据来源

细节契约见 [`docs/architecture/board-card-runtime-contract-patch.md`](../../architecture/board-card-runtime-contract-patch.md)。增量全部为**可选加法字段**，不新增路由、不改存储。

`GET /commander/state` 的 `tasks[]` 与 SSE `task.updated.task`：

```ts
runtime?: {
  round: number
  startedAt: number
  endedAt?: number
  elapsedMs: number
  steps: number
  sessionRunning: boolean
  sessionLive: boolean
  turnStateKnown: boolean
}
```

数据来源：

- **轮起点**：当前轮 `dispatches[].createdAt`（`taskId` + `round`）；找不到则退化为 `task.createdAt`。
- **步数**：主会话事件 `step/start`，只统计 `time >= 轮起点`，跨该轮所有 turn 累计。
- **是否仍在跑**：最后 `turn/start` 晚于最后 `turn/end`，并用 `sessions` 服务是否仍持有 live Session 交叉校验；**不**用 `task.status` / `lastActivityAt` 猜。
- **SSE 刷新**：`session/event` 的 `turn/start` / `step/start` / `turn/end` 增量更新，变化后广播既有 `task.updated`（整行 TaskView，含 `runtime`）；复用 Client 现有 `task.updated` 合并逻辑，未新增事件名。
- **快照**：只对 `running` 任务懒水合一次会话事件；读失败按未知处理（`turnStateKnown=false`，不显示补投）。

新增实现：`src/host/query/task-runtime.ts`（纯函数 + 增量 tracker）；接入 `src/host/index.ts`、`src/host/api/state.ts`、`src/host/api/server.ts`、`src/host/api/routes/handlers.ts`。

## 3. 步数口径与 trace 的差异

- trace（dsh-trace-inspect）的「轮次 · 步」是**当前 turn 内**的 step 序号；
- 卡片「N 步」是**当前任务轮内全部 turn** 的 `step/start` 总数（含审批/续跑产生的后续 turn）。
- 两者不改状态机；报告与契约补丁已写明差异。

## 4. 界面与可访问性

- **图标顺序**：`open-session → pause → repair-reply → cancel`；`accept/archive` 仅在其后，不插队。
- **隐藏/出现**：操作区默认 `opacity:0; pointer-events:none`，但保留 `min-height:20px`；`hover`、`:focus-within`、`:focus-visible` 时显示。CDP 实测卡片高度 normal=147px、hover=147px，无跳高。
- **键盘**：卡片 `onKeyDown` 忽略来自内部按钮的事件，避免按 Enter/Space 点图标时误开详情；按钮自身可 Tab 聚焦，focus 时操作区显示。
- **queued 徽标**：卡片的「排队中」徽标仍在独立 badges 行，不被运行统计/图标挤掉（harness 继续断言）。
- **hover 视觉**：CDP 实测 hover 前后背景色不变（深色 `rgb(27,30,35)`），上边框提亮到 `rgb(154,161,171)`，左边框仍为运行中列色条 `rgb(79,209,224)`；无整卡偏蓝。

## 5. 验证证据（2026-12-03）

| 项 | 命令 | 结果 |
|---|---|---|
| typecheck | `tsc -p tsconfig.host.json --noEmit && tsc -p tsconfig.client.json --noEmit` | PASS |
| test | `node --test tests/unit/*.test.ts tests/integration/*.test.ts tests/client/*.test.ts` | **749/749 pass** |
| build | `tsc -p tsconfig.host.json` + `tsdown` + `wrap-client` + `tsdown --config tsdown.window.config.ts` | PASS |
| cargo check | `CARGO_HOME=… cargo check --offline` | PASS（仅既有 5 条 warning） |
| harness | `DSH_COMMANDER_HARNESS_MODULES=… node tests/client/harness/run-harness.mjs` | **PASS**：smoke 53/53、interact 230/230、bubble 6/6、quick 10/10、counts 34/34、board-panel 48/48、attention 64/64、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout PASS、open-session-main 10/10、window-ball 7/7 |

新增/更新的关键测试：

- `tests/unit/task-runtime.test.ts`：轮起点、跨轮过滤、step 计数、turn/end 冻结、dead session、未知回合态、增量事件不重复计数。
- `tests/integration/task-runtime.test.ts`：快照 runtime、turn/end 后仍 running 但已停、live 丢失、`step/start` 触发 `task.updated` SSE 且带新步数。
- `tests/client/state.test.ts`：`task.updated` 合并 runtime。
- `tests/client/board.test.ts`：补投回报只在 `turnStateKnown && !sessionRunning` 时可见；正常在跑/旧 Host 不显示。
- `tests/client/board-styles.test.ts`：hover 不写 background/不覆盖左边框、2px focus ring、操作区预留 20px、图标按钮尺寸。
- `tests/client/harness/interact.mjs`：卡片无上下游/gate、运行统计行、hover 四图标顺序与中文 label、正常在跑无补投、停后出现补投、queued 徽标仍在。

## 6. 截图对照（深/浅主题）

截图由无头 Chrome 加载**当前 `styles.ts` + 原生壳 token**，用 CDP `CSS.forcePseudoState` 强制 `:hover` / `:focus-visible` 后截取（非 jsdom 伪造）。

| 场景 | 浅色 | 深色 |
|---|---|---|
| 改造前 normal | [before-light-normal.png](assets/before-light-normal.png) | [before-dark-normal.png](assets/before-dark-normal.png) |
| 改造前 hover（整卡变色 + 纯文字操作） | [before-light-hover.png](assets/before-light-hover.png) | [before-dark-hover.png](assets/before-dark-hover.png) |
| 改造后 normal（操作区预留空间） | [after-light-normal.png](assets/after-light-normal.png) | [after-dark-normal.png](assets/after-dark-normal.png) |
| 改造后 hover（抬升 + 边框提亮 + 四图标） | [after-light-hover.png](assets/after-light-hover.png) | [after-dark-hover.png](assets/after-dark-hover.png) |
| 改造后 focus-visible（2px 强调环 + 图标可见） | [after-light-focus.png](assets/after-light-focus.png) | [after-dark-focus.png](assets/after-dark-focus.png) |

## 7. 边界

- 未改 `src/host/tasks/state-machine.ts`、dispatch、schema/存储字段、五列映射与计数口径。
- 未改 `src/host/tools/index.ts` 的工具描述（仍英文）；未新增工具/路由。
- 未发版、未安装（安装另开卡）；版本仍 `0.2.30`。
- 工作区既有的五列看板未提交改动与 `tools/index.ts` 英文描述原样保留；本任务只在其上增量修改，未 reset/checkout/stash，未 `git add -A`。
- 旧 Host 不返回 `runtime` 时，Client 不显示运行统计与补投回报；其余卡片行为不变。

---

# 后续卡：任务详情补全（goal + 每一次修改的审计 timeline）· 验收报告

> 日期：2026-12-03（Asia/Shanghai）
> 基线：上节「看板卡片改造」之上；未改任务状态机迁移图、看板五列口径、卡片组件。
> 结论：**PASS**。typecheck / test 756 / build / harness / m23 e2e 全绿；未发版、未安装；版本仍 `0.2.30`。

## 1. 需求对照

| 用户需求 | 实现 |
|---|---|
| 详情展示完整 goal；长文本可折叠/滚动；goal 为空时显示空态 | 详情体顶部新增「任务目标」区块；全文 `white-space: pre-wrap`，默认 12em 内滚动，>240 字给「展开全文/收起」；空串显示「未填写任务目标」，区块不隐藏。 |
| 有 userRequest 原话时可见并标注来源（展示/审计，不进 prompt） | goal 区块展示最近一次 dispatch 的 `userRequest` 原文，带来源徽标（指挥官会话 / 看板）和「仅展示/审计，不进入派发 prompt」说明；逐轮 userRequest 仍在各轮展开区保留。 |
| timeline 记录 edit（标题/优先级/进度/能力项，含改前→改后） | 人改板与指挥官 `action=edit` 均写 `type:'edit'` + `actor` + `changes[]`；客户端按字段渲染 `before → after`，空 diff 显示「无变化」。 |
| set_dependencies 写明增删了哪张卡 | 写 `type:'set_dependencies'` + `deps.added/removed`（taskId）+ 文案里的任务标题；客户端渲染 `+ 新增 / − 移除`。 |
| block / recover / cancel 记录 | 分别写 `type:'block' / 'recover' / 'cancel'`，带 `actor`、`reason`、`status before → after`；recover 带原受阻原因。 |
| dispatch 记录第几轮、派到哪个工作区/会话 | dispatch/continue 项带 `round`、工作区名称、mode、`sessionId`，`actor:'host'`。 |
| report 记录结论与验收项 | report 项带结论摘要、验收条数、证据不足数、材料数（结论/验收本体仍在本轮报告区），`actor:'commander'`。 |
| accept 记录 | accept 项带轮次、来源（人/指挥官）、交接说明摘要与 `review → done`。 |
| 审计落 Host 持久化，刷新/重读存储仍在 | 全部写入 `commander` 域 `tasks` 表 → `TaskRecord.timeline`；详情只读 Host 数据，前端不做审计推断。 |
| 「版本 N（审计）」保留且与新 timeline 对齐 | 入口保留在依赖区块；展开 JSON 同时展示 `version/updatedAt/dependsOn… + timeline`，timeline 与上方渲染同源（不再并列第二份历史）。 |
| 依赖区块保留 | 未删减；卡片仍不展示依赖。 |

## 2. 新增审计事件类型与存储位置

**存储位置：`commander` 域 `tasks` 表 → `TaskRecord.timeline`（per-record JSON，无新表）。** 真实环境下文件位于 `DSH_HOME/storages/commander/tasks/<taskId>.json` 的 `record.timeline`；`version` 是同一记录的 CAS 版本，不当作事件计数。

新增 `type`：

| type | 触发 | 关键字段 |
|---|---|---|
| `edit` | 人改标题/优先级；指挥官改标题/优先级/进度/能力项 | `actor`, `changes[{field,before,after}]` |
| `set_dependencies` | 指挥官 `action=set_dependencies` | `actor`, `deps{added,removed}`, `changes[{field:'dependsOn',before,after}]` |
| `block` | 暂停/标记受阻/派发失败 | `actor`, `reason`, `changes[{field:'status',before,after:'blocked'}]` |
| `recover` | 指挥官 `action=recover` | `actor`, 原 `reason`, `changes[{field:'status',before:'blocked',after}]` |
| `cancel` | 人取消/指挥官取消 | `actor`, `changes[{field:'status',before,after:'cancelled'}]` |

旧类型 `created/dispatch/session_stop/report/status/user_edit/accept/rework/continue/continue_request` 保留；`TaskTimelineItem` 只做加法字段 `actor/changes/deps/reason`。归档不再压缩既有 timeline（只追加「已归档」状态行），避免审计在归档时丢失；上限仍 ≤100 条、超限按既有规则折叠。

写入点：`src/host/board/service.ts`（人改板/cancel/archive/restore/pause）、`src/host/tools/index.ts`（edit/set_dependencies/block/recover/cancel/report）、`src/host/tasks/actions.ts`（accept/block/continue_request）、`src/host/dispatch/service.ts`（dispatch/派发失败）、`src/host/trigger/status.ts`（回合开始）。

## 3. 展示与去重口径

- 抽屉 timeline 以 `detail.timeline` 为唯一脊柱；旧的 `boardEdits` 只用于补 legacy 差异：**同 `at`** 的 `user_edit` 行合并显示，不再额外成行；没有对应 timeline 的历史 `boardEdits` 才单独渲染。
- 操作者徽标：`人 / 指挥官 / 系统`。旧记录无 `actor` 时只按明确前缀回退（用户/指挥官/整理报告），猜不出不显示。
- 事件行显示：时间 + 事件类型 + 操作者 + 变更内容；`edit` 显示字段级 `before → after`，`set_dependencies` 显示增删对象，`block/recover/cancel` 显示原因。
- 详情读 `GET /commander/tasks/:id`，刷新的触发仍复用现有 `task.updated` → `updatedAt` 变化 → 重读详情；未新增事件名/路由。

## 4. 验证证据（2026-12-03）

| 项 | 命令 | 结果 |
|---|---|---|
| typecheck | `tsc -p tsconfig.host.json --noEmit && tsc -p tsconfig.client.json --noEmit` | PASS |
| test | `node --test tests/unit/*.test.ts tests/integration/*.test.ts tests/client/*.test.ts` | **756/756 pass**（新增 `tests/unit/task-audit.test.ts` 5 条、`tests/integration/task-audit.test.ts` 2 条） |
| build | `tsc -p tsconfig.host.json` + `tsdown` + `wrap-client` + `tsdown --window` | PASS |
| harness | `node tests/client/harness/run-harness.mjs` | **PASS**：smoke 53 / interact **239** / bubble 6 / quick 10 / counts 34 / board-panel 48 / attention 64 / approval-reject 5 / peek-actions 12 / expired-click 4 / transcript-scroll 6 / message-images 15 / dispatch-timeout / open-session-main 10 / window-ball 7 |
| m23 e2e | `node tests/e2e/m23-e2e.mjs`（隔离 DSH_HOME + stub 模型） | **27/27 PASS，0 FAIL，2 INFO**（INFO 为既有 live 走查/审批 pending 限制；新增「GET tasks/:id timeline 含结构化 edit」断言） |

### 三类改动的实测（`tests/integration/task-audit.test.ts`）

1. **改一次标题**：人改板 `旧标题 → 新标题` 后 timeline 最后一项为 `type:'edit', actor:'user'`，`changes:[{field:'title',before:'旧标题',after:'新标题'}]`；`board_edits` 同 `at` 落盘，客户端按 at 去重。
2. **改一次依赖**：`dep_a → dep_b` 写 `deps:{added:['dep_b'],removed:['dep_a']}`，文案含「新增 新前置 / 移除 旧前置」。
3. **block→recover**：block 行含 `reason='外部依赖未就绪'` 与 `status → blocked`；recover 行含原原因与 `blocked → proposed`，两条都在。

### 刷新 / 重读存储 / 重启

- `tests/integration/task-audit.test.ts` 在全部写入后用**同一 medium 重新 open domain + createStores**，重新读出 7 条 timeline（`created, edit, edit, set_dependencies, set_dependencies, block, recover`），`changes/deps/actor` 原样存在；`board_edits` 也仍在。
- 真实 Host e2e 结束后**直接读取存储文件**：`tests/artifacts/m2/e2e/host/home/storages/commander/tasks/task_mx7qcwp1bfc34a.json` 的 `record.timeline` 含 `edit(actor=user, changes)`、`dispatch(actor=host)`、`report(actor=commander)`、`accept(actor=user)`、归档/恢复 `status(actor=user)`，归档后历史未被压缩。
- **真实进程重启未在本卡执行**（不重启用户 live DSH）；已用「重开 storage domain + 直接重读存储文件」覆盖持久化语义，最终进程级重启验证留给安装阶段。

## 5. 约束与边界

- 未改 `src/host/tasks/state-machine.ts` 的迁移图/actor 权限/守卫；只给 `transitionTask` 增加可选的 `timelineExtra` 审计附加字段。
- 未改看板五列映射、计数口径、卡片组件；依赖区块仍在详情抽屉。
- 工作区既有未提交改动原样保留：未 `git reset/checkout/stash`，未 `git add -A / git add .`；本卡只改自己涉及的文件。
- 未发版、未安装；版本仍 `0.2.30`。
- 已知上限：timeline 仍 ≤100 条并折叠最旧 20 条；如需无界审计，后续另开表/归档卡。
