# 任务「需求」单值字段合同 · 2026-12-07

- 状态：已定稿（下游实现依据）
- 范围：仅 `dsh-commander` 插件（Host 存储/工具/路由 + Client 看板与明细）
- 上游：关系轨已验收（`docs/validation/board-relation-rail-2026-12-07/REPORT.md`）
- 不改 DSH 宿主 / 路由 / SSE；不新增表、不改任务状态机

## 1. 字段

`TaskRecord.requirement?: string` —— 单值「需求/主题」归属名。

- 不传 / 空串 = 未设置；旧任务不回填。
- 归一化：`trim()` → 连续空白（含换行/制表）压成一个空格 → 空串视为未设置。
- 长度上限 `REQUIREMENT_MAX = 80`（归一化后计；超限拒绝，不截断）。
- 只存名称，不建需求实体/需求卡/主题层；不支持多值 tags；**不从 title 自动提取**。

### 1.1 title 与 requirement 的分工（工具描述必须写清）

| 字段 | 语义 | 形态 | 例子 |
|---|---|---|---|
| `title` | 动作：这个任务干什么 | 动词开头 | `改：create_task 带需求字段` |
| `requirement` | 归属：属于哪个需求/主题 | 名词短语，稳定可复用，不带动作词与版本号 | `任务板关联与需求层` |

两者互补不可替代；反例：`requirement = "改：xxx"`（把动作写进归属）、`title = "任务板"`（只有归属没有动作）。

## 2. 写入入口

| 入口 | 变化 |
|---|---|
| `commander_task_create` | 新增可选 `requirement`；创建时写入，不传则不写字段（旧行为不变）。 |
| `commander_task_update(action=edit)` | 允许 `requirement`；仅纠错/改名兜底，空串清空。 |
| `PATCH /commander/board/tasks/:id` | `field` 白名单加 `requirement`（人工纠错）；`value` 允许空串清空；与前两个字段一样写 `tasks` + `board_edits` + 30s `[board-edit]` 合并注入。 |
| `commander_task_get` / `commander_task_list` | 输出加法字段 `requirement?`；列表行用于让指挥官复用已有需求名。 |
| `GET /commander/state`、`GET /commander/tasks/:id` | 快照行/详情加法字段 `requirement?`。 |

校验：非字符串、归一化后超 80 字 → `invalid_request`；`set_dependencies/block/cancel/recover` 不接受 `requirement`（仍按 action 白名单拒绝）。

## 3. 界面

- 看板卡片：标题下方一行小字显示需求名（`需求 · <name>`），是**任务属性**，不是关系标记；未设置不占位。
- 任务明细：头部元信息区提供输入框，`datalist` 从当前快照里已有的需求名去重提供候选（避免同一需求多种写法）；回车/失焦提交，Esc 还原，清空即取消归属。
- 不改静止态视觉：关系轨仍只在悬停/键盘聚焦高亮时出现。

## 4. 关系图

- 注册第 3 条 `BoardRelationEdge`：`id='requirement'`，`accent=var(--dshc-requirement-accent)`（琥珀，与依赖蓝 / 会话紫可区分）。
- 邻接：`requirement` 非空且**完全相等**（归一化后）的可见任务两两相连；只有一张卡时不成边。
- 参加既有合并邻接表的 BFS：可与依赖、共享 session 传递；悬停/聚焦整组高亮、组外 0.3 暗淡、轨只在组内淡入，全部沿用关系轨规则。
- 轨段按注册顺序自动生成：依赖（1）→ 会话（2）→ 同需求（3）。第 5 种起仍是「前 3 段 + 第 4 段色谱」，不新增版式。

## 5. 升级余地（本期不实现）

以后若升级为带 id 的需求实体：

1. 新增 `requirements` 表（`{id, name, createdAt}`）与只读 `GET /commander/requirements`；本期名称成为初始实体名。
2. 任务加法字段 `requirementId?: string`，保留 `requirement` 作为由 id 解析出的显示名（去规范化缓存）；写入口接受 `requirementId` 或名称（名称走查找/创建）。
3. 迁移按现有 `requirement` 去重建实体并回填 `requirementId`，无名称/空值不回填。
4. 关系边 `neighbors` 改为按 `requirementId` 相等匹配，轨段/颜色/BFS 不动；看板卡片与明细读显示名，界面无感。
5. 绝不以 title 作为回退键：title 是动作，会随轮次改写。
