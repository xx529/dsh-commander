# 依赖连线 hover 档位文字标签 — 验证报告（2026-12-10）

任务：`task_mxgbc992253751`（normal · 工作区 dsh-commander）。补齐 0.3.21 遗留的呈现缺口：
hover 依赖连线时除线型外，再显示与卡片 chip / 抽屉一致的档位文字（**验收后 / 报告后**）。
只补呈现，不改门控语义、不改档位值、不动状态机；本轮不发版。

功能提交：`cb9c310` `feat(client): 依赖连线 hover 显示档位文字标签（验收后/报告后）`（master）；
本报告提交：`ada4612`。两者已普通快进推送到 `origin/master`（`6388bdd..ada4612`），未 force push、未改历史。

## 1. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/board.ts` | 抽出 `dependencyEdgeCurve`（路径与标签共用锚点）、`dependencyEdgePointAt`、`dependencyEdgeLabelWidth`、`placeDependencyLabel`、档位标签常量与放置规则 |
| `packages/dsh-commander/src/client/BoardDependencies.tsx` | 依赖覆盖层接收 `t`；按落位规则为每条边生成标签；标签单独一层绘制在连线之上；`data-tier/data-dep-label/data-label-*` 供 harness 断言 |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 向覆盖层传 `t`（字典随 locale 变化时重算标签） |
| `packages/dsh-commander/src/client/styles.ts` | 标签药丸与文字样式：`card-fill` 底、`border-l2` 边、浅阴影；report 档文字用 success 色 |
| `packages/dsh-commander/tests/client/board.test.ts` | 曲线/取点/宽度/落位/边界单元测试（5 条） |
| `packages/dsh-commander/tests/client/harness/board-edge-label.mjs` | 新增 client harness，18 条断言（见 §4） |
| `packages/dsh-commander/tests/client/harness/board-edge-label-live.mjs` | 三档宽截图用的真实 `lib/client.js` 页面服务（9417，仅测试） |
| `packages/dsh-commander/tests/client/harness/run-harness.mjs` / `README.md` | 登记新 harness |

文案直接复用既有 key，未新增字典：

| 档位 | 整词（≥640） | 短词（兜底） | 单字（<640） |
|---|---|---|---|
| `done` | `board.card.depModeDone` = 验收后 | `board.card.depModeDoneShort` = 验收 | `✓` |
| `report` | `board.card.depModeReport` = 报告后 | `board.card.depModeReportShort` = 报告 | `◐` |

整词与 chip 的第 4 行长档位、抽屉依赖区的 `board.gate.done/report` **逐字相同**（harness 断言）。

## 2. 明确规则（写进说明）

### 2.1 档位文案降级阶梯

按覆盖层实测宽度 `wrap.clientWidth`：

1. **≥ 640px（1440 / 1100 档）**：优先整词「验收后 / 报告后」；
2. 整词落位失败（被卡片内容或已放标签挡住）→ 退短词「验收 / 报告」；
3. 短词也失败 → 退单字 `✓ / ◐`；
4. 单字仍无空位 → 该条标签不画（连线保留）。
5. **< 640px（570 档）**：直接只画单字 `✓ / ◐`，不再尝试文字，避免窄板下标签互相挤压。

570 采用单字符号的依据：570 时五列横向滚动、可视区只容 2–3 列，同屏依赖链更密；
`✓/◐` 与卡片 chip 的 compact 档位是同一套符号，含义与鼠标悬停前一致。

### 2.2 落位规则（不遮挡卡片内容、不出看板列区）

- 标签坐标来自连线三次贝塞尔曲线上的采样点（优先 t=0.5，再向两端 0.42/0.58/0.34/0.66/… 搜索），
  因此始终**钉在线上**。
- 标签药丸盒必须同时满足：
  1. 完整落在 `.dshc-board-columns-wrap` 可视区内（左右/上下各留 2px）——即“不越出列区可视边界”；
  2. 不与**全板任意卡片的内容框**相交（内容框 = 卡片矩形按 padding `10px 12px` 内缩）；
  3. 不与同一次绘制中已放下的其它标签相交。
- 跨列边：药丸落在两列卡片之间的列间空隙（宽度约 39px），横向必然骑在两侧列的边框/内边距上，
  但**不进入任何卡片的内容框**；同列边：药丸落在两卡之间的竖直空隙，完整留在本列内。
- 卡片 padding 以内的区域（边框、状态色条、内边距）允许被药丸轻微覆盖，这是“贴线标签”的既定取舍；
  实测三档 `contentOverlaps` 均为 `[]`。
- 覆盖层仍不接收指针事件（`pointer-events: none`），标签不会挡住 hover、点击与拖动。

### 2.3 与既有覆盖层逻辑的兼容

- 标签在同一个 `draw()` 里随连线一起测量、一起 `setEdges`；`layoutKey`（列宽 fr / 隐藏列 / `state.rev` / 任务数）
  变化会触发的 `useLayoutEffect` 重算，标签一并重算。
- 锚点仍只认真实渲染的 `[data-task-id]`：隐藏列（泳道折叠）后卡片不在 DOM，链上缺锚点的边与其标签一起跳过；
  恢复列后重新量、重新放。
- 滚动/窗口 resize 的 rAF 重绘路径未改；标签与连线同帧更新。
- 标签避让使用**全板**卡片内容，而不只是 hover 链上的卡片，避免标签压到链外卡片。

## 3. 三档实测（真实浏览器，`board-edge-label-live.mjs`）

测量脚本直接读取 DOM：标签药丸 rect、全板卡片 rect + `getComputedStyle` padding、`columns-wrap` rect。
原始数据见 `browser-observations.json`。

| 档位 | wrap 宽 | hover 卡 | 连线 | 标签 | tier | 标签盒（相对 wrap） | 压卡片内容 | 出 wrap |
|---|---|---|---|---|---|---|---|---|
| 1440 | 1440 | 推送代码（跨列） | 2 | 验收后 / 报告后 | full / full | 276.9–315.9 × 120.7–136.7；276.9–315.9 × 186.2–202.2 | `[]` | 否 |
| 1440 | 1440 | 补充回滚步骤（同列） | 1 | 验收后 | full | 135.7–174.7 × 330.9–346.9 | `[]` | — |
| 1100 | 1100 | 推送代码（跨列） | 2 | 验收后 / 报告后 | full / full | 208.9–247.9 × 119.4–135.4；208.9–247.9 × 184.9–200.9 | `[]` | 否 |
| 570 | 570 | 推送代码（跨列） | 2 | ✓ / ◐ | glyph / glyph | 189–207 × 117.4–133.4；189–207 × 187.4–203.4 | `[]` | 否 |

截图（`shots/`）：

| 图 | 内容 |
|---|---|
| `01-1440-cross-column.png` | 1440：hover 推送代码，列间显示「验收后」「报告后」两个整词标签 |
| `02-1440-same-column.png` | 1440：hover 补充回滚步骤，同列两卡之间显示「验收后」 |
| `03-1100-cross-column.png` | 1100：两档整词标签，不压卡片内容、不出列区 |
| `04-570-glyph.png` | 570：退化为 `✓` / `◐` 单字，位置仍在列间空隙、不压内容 |

## 4. 验证

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **951/951 PASS** |
| `pnpm --filter dsh-commander build:client` | exit 0，`lib/client.js` 935,996 B |
| 新 harness `board-edge-label.mjs` | **18/18 PASS** |
| 全量 client harness（25 脚本） | **PASS**（含 `board-edge-label 18/18`、`board-dependency-gate 31/31`、`interact 257/257`、`board-keyword-hide 54/54`） |

新 harness 覆盖：

1. hover 跨列链：2 条连线 + 2 条标签，文案「验收后 / 报告后」与 chip long / 抽屉 gate key 逐字一致；
2. 标签盒不压任何卡片内容框（按 12/10 内缩）且不越出可视区；
3. 同列边：验收后 / 报告后各一条标签，落在两卡之间；
4. 覆盖层宽 570：tier 全部退化为 `glyph`，符号 `✓/◐` 与 chip compact 一致；
5. 卡片上下位移后 `layoutKey` 重算，标签 y 从 `228,292` 变为 `238,292`，且仍不压内容；
6. 隐藏「运行中」列后连线与标签清空（0 edge / 0 label），恢复列并重新 hover 后 2 条标签回来；
7. 离开 hover 超过迟滞（120ms）后覆盖层与标签清空。

复跑：

```bash
pnpm --filter dsh-commander build:client
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-edge-label.mjs packages/dsh-commander/lib/client.js
# 截图/实测：
node packages/dsh-commander/tests/client/harness/board-edge-label-live.mjs --port 9417
# 浏览器打开 1440/1100/570，hover「推送代码」/「补充回滚步骤」
```

## 5. 生效方式：**只改 Client → 硬刷新即可**

- 本轮只动 `src/client/**`（覆盖层、样式、helper）与测试/文档；**未动 Host**，没有改 `inject`、`dsh.client`
  或新增 `lib/` 文件，不需要重装/重启。
- 新 bundle 进入运行中的安装后，**硬刷新**（Cmd+Shift+R）即可加载标签。
- 本轮**不发版**：线上 0.3.21 仍是旧 Client，标签要等后续发布卡安装新 Release 后才可见；
  安装后仍只需硬刷新，无需重启 DSH。
- 已构建 `lib/client.js`（gitignored），仓库内产物 SHA 供发布卡复用。

## 6. 边界与未做

- 不改门控语义、档位值、任务状态机；标签纯只读展示。
- 不做触屏/无 hover 的常显标签；570/触屏仍以抽屉与 chip 为入口。
- 标签不接收 hover，因此单字 `✓/◐` 无 tooltip；语义由 chip compact 档位与 570 规则说明承担。
- 未做暗色主题专项截图；标签使用与卡片/浮层同一套主题 token（`card-fill`、`border-l2`、`label-secondary`、`state-success-primary`）。
- 设计文档 `docs/design/dependency-gate-ui-2026-12-09*` 与 `docs/architecture/dependency-gate-*` 仍按用户要求未提交；
  `tests/artifacts/**` 为生成物未提交。
- 未 force push、未改历史；本轮只提交 master 上的功能提交与本报告（已推送 origin/master）。
