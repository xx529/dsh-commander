# 看板：同会话轨道、去顶边/共享条、工作区名放宽、无关联悬停、间隙迟滞（2026-12-08）

任务卡：`task_mxer0nyefb5b3f`。只改 Client 看板卡片视觉与悬停渲染；未改筛选逻辑、派发、
任务状态机、依赖连线。改动留在工作区，未强制推送。

## 1. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/BoardPage.tsx` | 删顶部「共享会话」横条；卡片悬停改用 `createHoverHysteresis`（进入取消/离开延迟/离开看板立即清）；高亮并集加入依赖；工作区行删空状态列。 |
| `packages/dsh-commander/src/client/board.ts` | `boardHighlightGroups` 增加 `dependency` 与 `related`（锚点 + 同需求 + 同会话 + 依赖并集）；新增 `BOARD_HOVER_CLEAR_MS=120` 与 `createHoverHysteresis`。 |
| `packages/dsh-commander/src/client/styles.ts` | 同会话改为会话行首 2px 紫轨（与同需求琥珀轨同一形态）；删卡顶 2px 紫边、删共享会话条样式；工作区胶囊不再预留 52px 状态列，未读卡停在徽标左缘。 |
| 测试 | 单测更新高亮并集/迟滞语义与样式断言；`interact` / `board-panel` 同步新语义；新增 `tests/client/harness/board-hover.mjs`。 |
| 截图夹具 | `board-a2-shot.mjs` 新增 `focus-isolated`（无关联）与长工作区名样本。 |

## 2. 轨道与去除项

- **同需求**：需求行首 2px 琥珀竖轨（`--dshc-requirement-accent`），行内 icon/文字轻强调。
- **同会话**：会话行首 2px 紫竖轨（`--dshc-session-accent`），几何与需求轨完全一致
  （`left:-7px; top:2px; bottom:2px; width:2px; border-radius:2px`），只换颜色。
- **叠加**：两条轨各在自己的身份行，天然错开；不再有卡顶边、第二圈外框或右缘分段轨。
- **删除**：看板顶部「共享会话：…」横条（含样式）、卡片顶部 2px 紫线。
- 依赖不画轨，沿用 `DependencyOverlay` 连线；但依赖关系纳入悬停高亮并集。

## 3. 悬停语义与迟滞

- 悬停/键盘聚焦锚点卡 → 高亮并集 = 锚点 + 同需求组 + 同会话组 + 依赖连通分量。
- 并集外全部 `data-card-dim=true`；**没有任何关联时并集只有锚点自己**，其余仍暗淡。
- 静止态（无悬停/无抽屉）没有任何高亮或暗淡。
- 迟滞实现：选**「离开后延迟清除 + 进入新卡取消」**，120ms（在 80–150ms 区间内）。
  - 理由：改动只在现有逐卡 `mouseenter/mouseleave` 边界上，不需要按指针坐标重算最近卡，
    也不给卡片塞不可见 padding（会改变点击/命中几何）。跨 8px 空隙时旧卡只挂一个计时器，
    新卡 enter 立即取消；真正离开看板根节点 `onMouseLeave` 立即清除，不拖尾。
  - 键盘语义不变：focus 立即高亮，blur 立即清除（内部子元素聚焦不误清）。
- 事件证据：`hover-harness.log` 中 `10 gap crossings ... flicker:0`，每次 `leave-gap`
  锚点仍是旧卡、`enter-next` 立即切到新卡；快速扫过 5 张的 `seen` 顺序为
  `h_a>h_b>h_c>h_d>h_e`；停在空隙 170ms 后收起；离开看板根节点立即收起。

## 4. 工作区名称宽度

- 工作区行不再渲染右侧空状态列（原先固定 52px），胶囊 `max-width: 100%`。
- 未读卡（`data-unread=true`）把右界停在「未读」徽标左缘：
  `max-width: calc(100% - 30px)`（徽标 9px×2 字 + 左右 5px + 1px 边框）。
- 仅真溢出才省略；行 `title` 始终带完整名称与卡数。

无头 Chrome 实测（`focus-overlap.html`，1440×900）：

| 卡 | 未读 | 胶囊右界 | 行右界 | 徽标左界 | 间隙 | 文本 client/scroll | 截断 |
|---|---|---|---|---:|---:|---:|---|
| `task_rel_s` 长名 | 是 | 1085.6 | 1115.6 | 1085.6 | 0 | 167 / 210 | 是 |
| `task_doc` 长名 | 否 | 268.4 | 268.4 | — | — | 197 / 210 | 是 |
| `task_rel_p` 短名 | 是 | 978.2 | 1115.6 | 1085.6 | 107.4 | 60 / 60 | 否 |

即：长名未读卡右界与徽标左缘重合；无未读卡的胶囊能到行尾；短名不截断。

## 5. 轨道色 vs 筛选激活底色

| 状态 | 形态 | 颜色 | 生命周期 |
|---|---|---|---|
| 同需求高亮 | 需求行首 2px 竖轨 + icon/文字强调 | 琥珀 `#d99a2b`（暗色 `#f0b44c`） | 仅悬停/聚焦/抽屉期间 |
| 同会话高亮 | 会话行首 2px 竖轨 + icon/文字/×N 强调 | 紫 `#7c3aed`（暗色 `#c4b5fd`） | 仅悬停/聚焦/抽屉期间 |
| 筛选激活（需求/会话） | 整个字段 16% 同色底 + 加粗 + icon 着色 | 需求琥珀 / 会话紫 | 点击后常驻，与悬停无关 |
| 筛选激活（工作区） | 胶囊描边 + 外圈 | 工作区 tone 色 | 点击后常驻 |

两者可同时存在：轨道在字段外侧（`left:-7px`），筛选激活是字段自身底色/描边；因此
「关系轨亮起」与「筛选已锁定」能用位置和底色区分，不会互相冒充。

## 6. 截图（真实 `lib/client.js` + 真实 CSS，无头 Chrome 1440×900，深色）

| 状态 | 截图 |
|---|---|
| 静止：无轨、无暗淡、无顶边/共享条 | ![静止](shots/rest.png) |
| 同需求：需求行琥珀轨 | ![同需求](shots/focus-requirement.png) |
| 同会话：会话行紫轨 | ![同会话](shots/focus-session.png) |
| 叠加：需求轨 + 会话轨同时存在 | ![叠加](shots/focus-overlap.png) |
| 无关联：只亮自己，其余暗淡 | ![无关联](shots/focus-isolated.png) |

五态联系表（上→下、左→右：静止 / 同需求 / 同会话 / 叠加 / 无关联）：

![五态联系表](shots/contact-sheet.png)

## 7. 验证

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 单测/集成 | `pnpm --filter dsh-commander test` | **890/890 pass**，0 fail |
| build | `pnpm --filter dsh-commander build` | exit 0（client 865,904 bytes） |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]` |
| 全量 client harness | `DSH_COMMANDER_HARNESS_MODULES=… node …/run-harness.mjs` | PASS（smoke 51、board-card 13、board-motion 28、**board-hover 7**、interact 257、board-panel 83，其余全 PASS） |
| 悬停事件日志 | `node …/board-hover.mjs` | 7/7 PASS，`flicker:0`；见 `hover-harness.log` |

## 8. 边界

- 未改筛选逻辑（会话/需求两维与字段点击、`data-filter-active`、`aria-pressed` 原样保留）。
- 未改派发、任务状态机、列映射/排序、依赖连线绘制。
- 未安装、未重启 DSH、未写 `~/.dsh`；未 force push。
