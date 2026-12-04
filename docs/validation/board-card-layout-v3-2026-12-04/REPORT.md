# 看板任务卡 A v3 落地报告

- 日期：2026-12-04
- 设计基线：[`docs/design/board-card-layout/variant-a-layered.html`](../../design/board-card-layout/variant-a-layered.html)（A v3）与 [`README.md` §0.1](../../design/board-card-layout/README.md)
- 范围：只改 `packages/dsh-commander` 的 Client 卡片渲染、样式、i18n、纯函数与测试；未改 Host、未改其它插件、未安装、未重启 DSH。
- 结论：三段结构、三项统一胶囊、卡内状态移除、时长/步数合并、窄列降级与 hover 操作让位均已落地；typecheck / 778 项单测 / build / client harness 全绿。

## 1. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/BoardPage.tsx` | 卡片固定三段：标题行（标题 + 动作徽标）、胶囊行（工作区 / 优先级 / 轮次）、底行（时长 · 步数 · 时间 \| 能力）；`BoardRunStat` 改为紧凑时长 + 步数片段；工作区传「工作区：{name}」tooltip。 |
| `packages/dsh-commander/src/client/styles.ts` | 删除左侧状态色条与卡内状态样式；新增卡片容器查询（`container-name: card`）、三项共用 18px chip shell（`:is(...)`）、优先级语义 tint、轮次中性胶囊、底行运行组/能力让位、操作图标绝对定位到右下角。 |
| `packages/dsh-commander/src/client/board.ts` | 新增 `formatRunDurationCompact(ms)`：`m:ss`（超 1 小时 `h:mm:ss`），秒补零、非法值归零。 |
| `packages/dsh-commander/src/client/locales.ts` | zh/en 新增 `board.card.steps`、`board.card.workspaceHint`、`board.card.priorityHint`；沿用 `board.card.runStat` 作完整时长 tooltip。 |
| `packages/dsh-commander/tests/client/card-layout.test.ts` | 新增三段结构源码回归：段顺序、三枚胶囊、徽标在标题行、无状态节点、底行组合与操作不占行。 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 改为锁 v3 样式：共用 chip shell、语义色、底行/容器查询、hover 让位、状态色条移除。 |
| `packages/dsh-commander/tests/client/board.test.ts` | 新增 `formatRunDurationCompact` 边界用例。 |
| `packages/dsh-commander/tests/client/locales.test.ts` | zh/en 双侧校验新增 key 的实际文案。 |
| `packages/dsh-commander/tests/client/harness/board-panel.mjs` | 真实 DOM 断言从旧 meta 行改为「工作区 → 优先级 → 轮次」胶囊行。 |
| `packages/dsh-commander/tests/client/harness/interact.mjs` | 运行卡断言改为紧凑时长、步数、绝对时间三段。 |

## 2. 命令与结果

```text
$ pnpm --filter dsh-commander typecheck
$ tsc -p tsconfig.host.json --noEmit && tsc -p tsconfig.client.json --noEmit
# exit 0（无错误）

$ pnpm --filter dsh-commander test
# tests 778 / pass 778 / fail 0

$ pnpm --filter dsh-commander build
# build:host 通过
# lib/client.cjs 587.63 kB → lib/client.js 587845 bytes
# lib/window.js 723.14 kB
# exit 0

$ DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
    node packages/dsh-commander/tests/client/harness/run-harness.mjs
# [harness] PASS（smoke + interact + bubble + quick + counts + board-panel + ...）
# interact 241/241、board-panel 48/48、smoke 53/53
```

## 3. 视觉验证点

1. **三段结构**：`card-layout.test.ts` 锁定 `head → chips → foot` 的源码顺序；harness 在真实渲染的 DOM 中确认卡片同时存在标题行、胶囊行、底行，且旧 `dshc-board-card-meta` 不再出现。
2. **胶囊统一**：`board-styles.test.ts` 断言 `:is(.dshc-ws-chip, .dshc-board-priority, .dshc-board-round)` 共用 `18px / 999px / 0 6px / 10px / 16px / 1px`；harness 断言三枚胶囊按工作区 → 优先级 → 轮次同排；工作区保留 `dshc-ws-chip` 的 12 色 tone 与 5px 色点。
3. **状态移除**：样式中不再有 `data-status` 左侧色条与 `.dshc-board-card-status`；源码不再渲染状态词；queued 仅保留「排队中」徽标（harness 继续覆盖 queued 在运行中列）。
4. **时长/步数合并**：`formatRunDurationCompact` 单测覆盖 `0:00 / 0:07 / 5:15 / 59:59 / 1:05:03`；harness 断言运行卡底行同时有紧凑时长、`{steps} 步`、绝对时间，完整「已运行 5 分 15 秒」只进 tooltip。
5. **hover 让位**：`board-styles.test.ts` 断言操作条 `position:absolute; right:7px; bottom:5px` 且默认 `opacity:0`，能力计数 `margin-left:auto` 并在 hover/focus 淡出；操作条不再有 `min-height`，卡片高度不因 hover 变化。
6. **窄列降级**：容器查询 `@container card (max-width: 205px)` 只隐藏绝对时间与其分隔符，时长/步数保留；单测直接解析该规则，防止误伤运行组。

## 4. 生效方式

- 已发布 **v0.2.32** 并安装到当前 Desktop profile（详见 [`release-v0.2.32-2026-12-04`](../release-v0.2.32-2026-12-04/REPORT.md)）；安装器返回 `restart-required`，**需要你手动重启 DSH**，重启后硬刷新 Web 页面。
- 本次只改 Client 既有文件、未改 Host、未新增 `lib/` 文件；未自动重启 DSH，未改其它插件或宿主代码。
- 其它未完成任务的改动（权限策略 C 方案等）未混入本次提交、构建与安装包。
