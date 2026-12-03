# 任务详情审计 timeline 契约补丁（goal / userRequest / 每次修改）

> 日期：2026-12-03（Asia/Shanghai）
> 背景：任务详情只显示标题/状态/优先级/轮次/工作区/更新时间，缺少 goal；被改过的卡在 timeline 里只有「创建」和「现在」。
> 结论：`tasks.timeline` 升级为**结构化审计事件**（仍是任务记录内的有界数组，不新增表），详情抽屉直接渲染；「版本 N（审计）」入口保留并展示同一份 Host 持久化数据。

## 1. 存储位置与持久化边界

- 位置：`commander` 域 **`tasks` 表 → `TaskRecord.timeline`**（per-record 持久化）。没有新增 `taskEvents` 表，也没有前端推断/投影。
- 刷新、重读存储、重启后仍在：`GET /commander/tasks/:id` 原样返回 `task.timeline`；SSE `task.updated` 仍只负责刷新信号，详情重读以 Host 存储为准。
- 上限：仍按 `appendTimeline` 的 ≤100 条、超限折叠最旧 20 条为一条 `status` 摘要；`created` 保留。
- **归档不再压缩 timeline**（修订 `implementation-plan.md` §4.3-8 与 `m2m3-contract-patch.md` §2.5）：归档只追加一条 `status`「已归档（原状态 …）」，历史审计事件保留，避免归档后审计丢失。上限仍由 `appendTimeline` 约束。

## 2. `TaskTimelineItem` 加法字段

旧记录完全兼容；字段全部可选。

```ts
type TaskTimelineActor = 'user' | 'commander' | 'host'

interface TaskTimelineChange { field: string; before?: unknown; after?: unknown }

interface TaskTimelineItem {
  at: number
  type: /* 旧类型 */ | 'edit' | 'set_dependencies' | 'block' | 'recover' | 'cancel'
  text: string
  actor?: TaskTimelineActor       // 人 / 指挥官 / Host
  changes?: TaskTimelineChange[]  // 字段级 before → after
  deps?: { added?: string[]; removed?: string[] } // set_dependencies 的增删 taskId
  reason?: string                 // block / recover 原因
  sessionId?: string
  seq?: number
  round?: number
}
```

旧 `user_edit` / `status` / `dispatch` / `report` / `accept` 等类型保留；新写入优先用上述新类型。旧记录没有 `actor/changes` 时，客户端只按明确中文前缀（用户/指挥官/整理报告）回退推断，猜不出就不显示操作者。

## 3. 事件与写入点

| 事件 | type | actor | 写入点 | 差异/对象 |
|---|---|---|---|---|
| 人改标题/优先级 | `edit` | `user` | `src/host/board/service.ts` `patchTask` | `changes[{field:'title'|'priority', before, after}]`；同一次写仍落 `board_edits`（注入用） |
| 指挥官改标题/优先级/进度/能力项 | `edit` | `commander` | `src/host/tools/index.ts` `commander_task_update action=edit` | 逐字段 `changes`；只记实际变化的字段 |
| 依赖增删 | `set_dependencies` | `commander` | 同上 `action=set_dependencies` | `deps.added/removed` + 文案里带任务标题 |
| 标记受阻 | `block` | `commander` / `user` / `host` | `src/host/tasks/actions.ts` `performBlock`、`src/host/dispatch/service.ts` 派发失败 | `reason` + `status before → blocked` |
| 恢复 | `recover` | `commander` | `src/host/tools/index.ts` `action=recover` | 原 `block.reason` + `status blocked → recoverTo` |
| 取消 | `cancel` | `commander` / `user` | 工具与看板两条 cancel 路径 | `status before → cancelled` + 停会话数量 |
| 派发 | `dispatch` / `continue` | `host` | `src/host/dispatch/service.ts` | `round`、工作区名、mode、sessionId |
| 整理报告 | `report` | `commander` | `src/host/tools/index.ts` `commander_task_report` | 结论/验收条数/材料数（结论与验收项本体仍在 task/round 字段） |
| 验收 | `accept` | `user` / `commander` | `src/host/tasks/actions.ts` `performAccept` | `status review → done` + 交接说明摘要 |
| 回合开始 | `status` | `host` | `src/host/trigger/status.ts` | `status before → running`（仅状态真变化时） |

## 4. 详情展示

- **goal**：详情体顶部新增「任务目标」区块，展示 `detail.task.goal` 全文；长文本默认 12em 内滚动，可展开全文；`goal` 为空时显示「未填写任务目标」空态，不隐藏区块。
- **userRequest**：取最近一次 dispatch 的 `userRequest`，在 goal 区块内展示原话并标注来源（指挥官会话 / 看板），附「仅展示/审计，不进入派发 prompt」说明；逐轮 `userRequest` 仍在各轮展开区保留。
- **timeline**：按轮次分组渲染；`edit` 行展示字段级 before → after，`set_dependencies` 行展示 `+ 新增 / − 移除`，`block/recover/cancel` 行带原因；每行显示时间、操作者徽标、变更内容。
- **旧 boardEdits 去重**：同 `at` 的 `user_edit` 行用 `board_edits` 的 diff 补全差异，不再单独渲染；没有对应 timeline 行的历史 `boardEdits` 才单独成行。这样不会出现两份互相矛盾的历史。
- **「版本 N（审计）」**：入口保留在依赖区块内；展开后展示 `version/updatedAt/dependsOn/... + timeline + boardEdits`，其中 timeline 与上方渲染是同一份 Host 数据，便于对账。
- **依赖区块**：保留（卡片已移除依赖展示后它是唯一入口），不做删减。

## 5. 兼容与回滚

- 只做加法：旧 timeline 记录、旧 Host 载荷仍可读取；Client 对缺失 `actor/changes/deps` 的记录保持原有文案渲染。
- 回滚：新字段与事件类型不被旧代码识别时会走 `default`（状态行）显示；旧 Host 不返回 `changes` 时 Client 回退 `boardEdits` 文案。
- 不改状态机迁移图、actor 权限、看板五列口径与卡片组件。

## 6. 验证锚点

- `tests/unit/task-audit.test.ts`：事件构造、diff、依赖增删、schema。
- `tests/integration/task-audit.test.ts`：人改标题 / 指挥官编辑 / 依赖换卡 / block→recover 全链路；重开 storage domain 重读校验；archive 保留审计。
- `tests/client/harness/interact.mjs`：goal 空态/全文、userRequest 来源、actor 徽标、before→after、依赖增删、block/recover 两行、版本审计入口。
