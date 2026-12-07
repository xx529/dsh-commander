# 看板关系轨（方案 A，仅高亮时显示）· 验证记录

- 日期：2026-12-07
- 范围：`dsh-commander` Client 关系视觉层
- 设计依据：`prototype/board-relations/README.md` 方案 A「关系轨」（`task_mxczc3ct2b4a01`）
- 结论：全绿；静态无轨/无虚线框；高亮态组内按关系种类显示右缘 4px 分段轨；组外暗淡且无轨；键盘 focus 与 hover 同源；新增关系只注册即可多一段。

## 1. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/board.ts` | 新增 `boardRelationRail()`：按注册顺序把关系 id 转成轨段；1~4 种各一段，5+ 保留前 3 段、第 4 段压成剩余关系色谱。`BoardRelationEdge.accent` 注释改为「关系轨段色」。 |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 移除 `--dshc-rel-ring*` / `data-rel-secondary`（双层虚线外框）；卡片内渲染 `aria-hidden` 的 `.dshc-rel-rail`，段数=关系种类、段色=`--dshc-rel-seg`；仅在 `data-rel-chain=true`（BFS 组内）时可见。新增 `data-rel-count`。 |
| `packages/dsh-commander/src/client/styles.ts` | 删除 `[data-rel-chain]`/`[data-rel-active]` 的 dashed outline 与 `::after` 第二圈；新增绝对定位右缘 4px 轨（`opacity:0` 静止，组内 `opacity:1` + 同色辉光）、锚点只用主关系色染边框、`prefers-reduced-motion` 与 `data-motion` 下关闭轨过渡。 |
| `packages/dsh-commander/tests/client/board.test.ts` | 新增轨段模型单测：0/1/2/4 段、5 种关系的「前 3 + 色谱」、未知 id 兜底色。 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 旧「统一虚线外框」断言改为轨断言；锁死 `--dshc-rel-ring` / `data-rel-secondary` 不再出现。 |
| `packages/dsh-commander/tests/client/harness/interact.mjs` | 关系断言改为轨：静止无亮轨、组内 q:1 / p:2 / r:1 段、段色蓝/紫、组外无亮轨、blur/移出恢复。 |
| `packages/dsh-commander/tests/client/harness/board-relations-shot.mjs` | 新增截图夹具：用真实 `lib/client.js` 在 jsdom 挂载看板，导出静止/高亮两份自包含 HTML。 |

Host / 路由 / 存储 / SSE / 任务数据模型未改动；未安装、未重启 DSH。

## 2. 验收点

| 验收点 | 结果 | 证据 |
|---|---|---|
| 静止态无轨、无蓝/紫虚线框 | PASS | `rest.png`；夹具记录 `lit: 0`（`data-rel-chain=true` 卡片 0 张）；样式断言 `--dshc-rel-ring` / `data-rel-secondary` 已不存在 |
| 悬停/focus 任一关联卡，组内出现对应段数与颜色的竖轨 | PASS | `highlight.png`；组内 4 张：`task_rel_q:2`、`task_rel_p:2`（依赖蓝 + 会话紫）、`task_rel_r:1`（蓝）、`task_rel_s:1`（紫） |
| 组外暗淡且无轨 | PASS | 夹具记录 `dim: 7`；组外卡的 `data-rel-chain=false`，轨 `opacity:0` |
| 移开恢复静止态 | PASS | harness `leaving the group hover restores every card and hides the rails`、`blur clears the transitive highlight group and every rail` |
| 键盘 focus 与 hover 同源 | PASS | harness `mouse hover pulls the same transitive group and rails`；focus 用例同上 |
| 新增关系类型无需改编排 | PASS | `boardRelationRail` 单测：注册第 3/4/5 条后段数自动跟随，5+ 走「3 段 + 色谱」；版式只认段/色变量 |
| 不引起布局跳动 | PASS | 轨 `position:absolute; right:4px; top/bottom:9px`，不占流；卡片原有 hover `translateY(-1px)` 与 FLIP 保持 |
| 动效 | PASS | 轨 `opacity/filter .16s`；`prefers-reduced-motion` 与 `[data-motion=true]` 下 `transition:none` |

触屏等价入口：点按卡片仍走原有 `onClick → openDrawer`；抽屉的 `drawer?.taskId` 会固定 `activeTaskId`，因此打开详情即显示整组与轨，无需新增手势。

## 3. 验证数字

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **847/847 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（`lib/client.js` 839,842 bytes；`lib/window.js` 905.06 kB 级构建产物） |
| `node .../harness/run-harness.mjs` | **PASS，17 个脚本合计 614 checks** |
| `interact.mjs` | **252/252** |
| 截图夹具 | rest：`rails: 4`（DOM 中透明占位）, `lit: 0`；highlight：`group: 4`, `dim: 7`, 分段 `q:2 p:2 r:1 s:1` |

## 4. 截图

- 静止态：`docs/validation/board-relation-rail-2026-12-07/rest.png`
- 高亮态：`docs/validation/board-relation-rail-2026-12-07/highlight.png`

截图由真实 `lib/client.js` 在 jsdom 中渲染后序列化，再由无头 Chrome 按 1440×900、深色主题渲染。jsdom 没有真实布局，依赖连线覆盖层（SVG）按实测矩形绘制，因此在截图里不出现；这与本次关系轨改动无关，生产运行时会照常出现（harness 已覆盖依赖连线）。

## 5. 已知边界

- 静止态卡片的 DOM 中仍有 `aria-hidden` 的透明轨占位（`opacity:0; pointer-events:none`），这是淡入淡出所必需；屏幕上不产生任何像素，组外卡同样不点亮。
- 悬停清单沿用现有头部 `共享会话` 提示与卡片 `title`；未新增设计稿里的右侧浮层 portal（不在本次验收范围）。
- 方案 A 的 5+ 关系视觉上限为 4 段（前 3 + 色谱），完整种类仍由关系 id 与后续清单承载。
