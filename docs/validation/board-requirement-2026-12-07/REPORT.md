# 任务「需求」单值字段 + 同需求自动成组 · 验证记录

- 日期：2026-12-07
- 范围：`dsh-commander` 插件（Host 存储/工具/路由 + Client 看板与明细）
- 契约：`docs/architecture/task-requirement-contract-patch.md`（同步 `task-state-machine-final.md` §3.1/§5.2/§5.3/§5.7/§8.1 与 `implementation-plan.md` §10.3、`m2m3-contract-patch.md` §2.4）
- 上游：关系轨已验收（`docs/validation/board-relation-rail-2026-12-07/REPORT.md`）
- 结论：全绿；旧任务不回填；静止态无轨；两个同需求、无依赖无会话的任务悬停时整组高亮并出现第 3 段琥珀轨；需求 + 依赖 + 共享会话可传递成组。

## 1. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/tasks/requirement.ts` | 新增 `normalizeRequirement()`：trim → 连续空白压一个空格 → 空串=未设置；非字符串/超 80 字拒绝（不截断）。`requirementKey()` 供比较。 |
| `packages/dsh-commander/src/host/config.ts` | `REQUIREMENT_MAX = 80`。 |
| `packages/dsh-commander/src/host/schema.ts` | `TaskRecord.requirement?` + 校验（可选、1..80）；旧记录缺省合法。 |
| `packages/dsh-commander/src/host/tools/index.ts` | `commander_task_create` 新增 `requirement`（写入/校验/描述）；`commander_task_update(action=edit)` 支持改名/空串清空，且改 title 不会误删 requirement；`commander_task_get`/`commander_task_list` 输出加法字段。描述里写明 title=动作、requirement=归属及正反例（见 §5）。 |
| `packages/dsh-commander/src/host/api/state.ts` | 看板/SSE 任务行 `requirement?`。 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts` | `taskSummary` 与 `GET /commander/tasks/:id` 返回 `requirement?`。 |
| `packages/dsh-commander/src/host/board/service.ts` | 人工改板 `PATCH` 白名单加 `requirement`（纠错/改名兜底）；归一化、空串清空、写 `board_edits` + timeline；`[board-edit]` 合并注入含 `requirement:`。 |
| `packages/dsh-commander/src/host/tasks/audit.ts` | 审计字段标签「需求」。 |
| `packages/dsh-commander/src/client/board.ts` | 注册第 3 条关系边 `REQUIREMENT_RELATION`（`accent=var(--dshc-requirement-accent)`），按归一化名称相等建边；`boardRequirementKey()` / `boardRequirementOptions()`（去重候选）。注册顺序=依赖→会话→同需求。 |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 卡片标题下小字显示需求名（任务属性，不带关系色）；`changeRequirement()` 走既有看板 PATCH；轨段模型自动多出第 3 段，无版式改动。 |
| `packages/dsh-commander/src/client/TaskModal.tsx` | 头部新增需求输入框 + `datalist` 已有名称候选；回车/失焦提交，Esc 还原。 |
| `packages/dsh-commander/src/client/store.ts` | 乐观更新支持 `requirement`，空串删除字段。 |
| `packages/dsh-commander/src/client/types.ts` | `TaskView.requirement?`、`BoardPatchRequest.field` 加 `requirement`。 |
| `packages/dsh-commander/src/client/styles.ts` | 琥珀 `--dshc-requirement-accent`（亮 #d99a2b / 暗 #f0b44c）；卡片小字与明细输入样式；轨仍只在 `data-rel-chain=true` 时点亮。 |
| `packages/dsh-commander/src/client/locales.ts` | zh/en 同改：需求字段/卡片/明细候选提示/长度提示。 |
| 测试 | 新增 8 个用例（下文 §3）；harness 新增 7 条需求断言 + 新截图夹具 `board-requirement-shot.mjs`。 |

Host 仍唯一写者；未改状态机、未新增表/事件类型、未动 DSH 宿主/路由/SSE；未安装、未重启 DSH。

## 2. 验收点

| # | 要求 | 结果 | 证据 |
|---|---|---|---|
| 1 | `create` 新增 `requirement`（单值、可空、上限），创建写入；不传为空 | PASS | 单测 `create/edit requirement…`：写入、纯空白不落字段、不传时字段不存在 |
| 2 | `update(edit)` 可改 `requirement` | PASS | 同上：改名、清空、只改 title 不丢归属 |
| 3 | 工具签名/描述/schema/校验/测试同步；描述写清 title≠requirement + 正反例 | PASS | `tools.test.ts` 两条；§5 原文摘录 |
| 4 | 旧任务不回填；不传时行为不变 | PASS | 字段可选、无默认写入；纯 title 创建不产生 `requirement` |
| 5 | 归一化：trim、连续空白归一、上限、空串=未设置 | PASS | 工具/看板单测（换行、制表、80/81 边界、空串） |
| 6 | 明细可查看/编辑（输入 + 已有名选择）；卡片小字显示 | PASS | harness `task modal shows and edits…`；`requirement.png`/`rest.png` |
| 7 | 第 3 种边参与 BFS/悬停整组；第 3 段色可区分；仅高亮态出现 | PASS | 单测 4 条 + harness 3 条；`requirement.png`/`mixed.png` |
| 8 | 明确不做需求卡/多值 tags/标题提取 | PASS | 无新增表/卡；单测 `不按标题自动提取`；空值不成边 |
| 9 | 升级余地说明 | PASS | 契约 §5：新增 `requirements` 表 + `requirementId`，名称降为显示缓存，关系边切换匹配键，轨/BFS 不动 |
| 10 | 单测覆盖 create 写入/归一化/非法拒绝/语义/分组连通/轨段数 | PASS | 新增 8 用例，全量 855/855 |
| 11 | typecheck/test/build/harness 数字 + 视觉核对 | PASS | §3、§4 |
| 12 | 附工具描述片段 | PASS | §5 |

## 3. 验证数字

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **855/855 pass**，0 fail（基线 847，新增 8） |
| `pnpm --filter dsh-commander build` | PASS（`lib/client.js` 846,756 bytes；`lib/window.js` 909.53 kB；host `tsc` 通过） |
| `node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS，18 个脚本合计 621 checks**；`interact.mjs` **259/259**（基线 252，新增 7） |
| `node packages/dsh-commander/tests/e2e/m1-e2e.mjs` | **56/56 PASS，0 FAIL，0 BLOCKED，3 INFO**（真实 Host + stub 模型；仅写 `tests/artifacts/`） |
| 截图夹具 `board-requirement-shot.mjs` | rest：`rails: 6, lit: 0`；requirement：`group: 2, dim: 6, segments: req_a:1, req_b:1`；mixed：`group: 4, dim: 4, segments: mix_dep:2, mix_a:2, mix_b:1, mix_sess:1` |

新增用例：

- Host 工具：`create/edit requirement: normalized single value, title and requirement stay separate`；`requirement rejects non-strings and over-limit values, and is not accepted by other actions`。
- 看板 PATCH：`PATCH board: requirement is normalized, can be cleared, and rejects illegal values`；合并注入用例补 `requirement:  → 任务板关联与需求层`。
- Client 纯函数：同需求成组（含空白归一、单卡/空值不成边、不按标题提取）；需求+依赖+会话传递；轨第 3 段琥珀色；已有需求名去重候选。
- 样式：需求琥珀变量（亮/暗）、卡片 10px 小字、轨仍默认透明、旧外框方案不回退。

## 4. 视觉核对

由真实 `lib/client.js` 在 jsdom 挂载看板后序列化 HTML，再由无头 Chrome 按 1440×900、深色主题渲染。

- 静止态：`rest.png` — 无任何点亮轨；需求以 10px 小字显示在标题下，与关系标记无关。
- 同需求成组：`requirement.png` — 两张同需求、无依赖无会话的卡悬停时整组高亮，右缘 1 段琥珀轨，组外 0.3 暗淡。
- 混合连通：`mixed.png` — 需求（琥珀）+ 依赖（蓝）+ 共享会话（紫）传递成 4 张一组；右缘分段为 `2/2/1/1`，可肉眼区分三色。

## 5. 工具描述片段（证明 title/requirement 分工与例子已写入）

`commander_task_create.description`：

> Create a task draft for the commander board. `title` and `requirement` answer different questions: title = the ACTION (verb-first, what this task does; e.g. "改：create_task 带需求字段"), requirement = the OWNERSHIP (a noun phrase naming the requirement/theme it belongs to; e.g. "任务板关联与需求层"). requirement must be stable, reusable, and must NOT contain an action verb or a version number; it is not a substitute for title (bad: requirement="改：create_task 带需求字段"; bad: title="任务板关联与需求层" alone). Optional; omit = no requirement. Optional dependsOn declares up to 5 prerequisite task ids (all must be accepted before dispatch). Returns {taskId, status:"draft", version, dependsOn, waitingFor, ready}.

参数描述：

> `title`: The action this task performs: verb-first, e.g. "改：create_task 带需求字段" (NOT the requirement name).
>
> `requirement`: Ownership/theme name, a stable noun phrase such as "任务板关联与需求层" (not an action, no version number). Trimmed, whitespace collapsed, max 80 chars, empty = unset. Reuse the same name for tasks of the same requirement.

`commander_task_update.description`：

> … action=edit may set `requirement` (ownership noun phrase; title stays the action — they are complementary, never write the action into requirement) or clear it with an empty string; use this only for corrections/renames. …

## 6. 已知边界 / 不做

- 只存名称，不建需求实体/需求卡/主题层/项目层；不支持多值 tags；不从 title 自动提取。
- 名称比较为归一化后的完全相等（区分大小写），避免把 `UI`/`ui` 误并。
- 旧任务不回填；没有 requirement 的卡不占位、不建边。
- 看板 PATCH 的 requirement 是人工纠错/改名兜底；批量归类/重命名需后续实体层（契约 §5）。
- 静止态 DOM 仍有 `aria-hidden` 透明轨占位（淡入淡出所需），屏幕无像素；组外卡不点亮。
