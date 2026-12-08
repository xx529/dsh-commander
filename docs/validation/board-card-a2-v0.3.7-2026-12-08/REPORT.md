# 任务卡四点视觉调整 · v0.3.7 实现验证

> 日期：2026-12-08 · 任务 task_mxe13i0e46bd2b
> 基线：v0.3.6（A2 三行身份已发版并装进 profile）
> 范围：只改看板卡片相关 client 代码/样式；未动 Host / 状态机 / 派发。发布与安装见 release 报告。

![v0.3.6 → v0.3.7 对照](shots/compare-v036-v037.png)

---

## 1. 四点逐条

| # | 用户要求 | 实现 |
|---|---|---|
| 1 | 标题字体略大 | 标题 `12.5px → 13.5px`，`600` 字重、两行 clamp、省略号规则不变；标题行高 `17.5px → 18px` |
| 2 | 工作区 icon 与文本同色，恢复旧胶囊 | 工作区行恢复 `.dshc-ws-chip` 胶囊：icon + text 同为工作区 tone 色，12 色板来自 `board-colors.ts`；胶囊 16px 高，嵌在身份行内；长名在同一胶囊内省略，tooltip 保留完整名 + 看板内卡数 |
| 3 | 顺序：标题 → 工作区 → 需求 → 会话 | 三行 DOM 顺序改为 `workspace → requirement → session`；工作区行右侧保持空白状态列，需求=优先级、会话=轮次 |
| 4 | 同需求不再用暖色卡面渐变底 | 删除 `[data-req-match]` 的 `background-image`；改为**需求行首 2px 琥珀 tick + 需求 icon/文字转琥珀**。会话仍是卡顶 2px 紫线；叠加为行内 tick + 卡顶边，不混色、不画第二圈框 |

不变项：未读蓝框、依赖只走 `DependencyOverlay`、静止态无高亮、长文本 ellipsis + 原生 `title`、窄列三行不折叠、底部 hover 动作按钮（打开/删除）保持可用。

---

## 2. 顺序与工作区胶囊

最终卡片结构：

```
标题（13.5px / 600 / 2 行）
[工作区胶囊：icon + 文本同色]                  [空状态列]
[需求 icon + 文本]                             [优先级]
[会话 icon + 文本]                             [第 N 轮]
底部：时长 / 步数 / 时间 | 能力
```

- 工作区胶囊高度 16px、圆角 999px、1px tone 边框、tone 背景；icon 11px（窄列）~12px，文本 10px，同一 `currentColor`。
- 胶囊 `max-width: calc(100% - 状态列宽 - 6px)`，1100 窄列不会撑破；文本超长在胶囊内省略。
- 工作区行右侧**留空**：工作区是范围，不是 per-card 状态；会话数属于会话行。卡数放原生 `title`（完整工作区名 + 看板内 N 张卡），不增加常驻计数。
- 需求行右侧=优先级；会话行右侧=第 N 轮，和上一版一致。

---

## 3. 需求高亮为什么改成行首 tick

- 不再依赖卡面底色：删掉 `[data-req-match]` 的 `background-image`，卡面颜色保持主题 card fill。
- 通道：**需求行首 2px 琥珀 tick + 需求 icon/文字转琥珀**；tick 在行内，不是卡片外框。
- 与「会话=卡顶 2px 紫线」叠加：
  - 需求 tick 在第二行左缘；会话边在卡片顶缘；位置/方向不同。
  - 两者都不改卡片 border/outline，因此不会出现第二圈框。
  - 不混色：tick 与顶部边各自实色，卡面无琥珀底。
- 为什么不用需求行胶囊描边：工作区已经恢复胶囊，再加一枚需求胶囊会让同一张卡出现两个 pill，语义层级反而变糊；行首 tick 更轻，且能与会话顶边明确区分。

---

## 4. 卡高与屏数（120 卡）

| 指标 | v0.3.6 | v0.3.7 | 变化 |
|---|---:|---:|---:|
| 120 卡平均卡高 | 122.5px | **123.0px** | **+0.5px** |
| 120 卡单列滚动高度 | 3140px | 3152px | +12px |
| 120 卡平均屏数（实际 736 列高） | 4.27 屏 | **4.28 屏** | **+0.01 屏** |
| 11 张样例平均卡高 | 123.0px | 123.5px | +0.5px |
| 1100 窄列平均卡高 | 119.9px | 120.4px | +0.5px |

原因：只有标题字号/行高增加（12.5/17.5 → 13.5/18，单行 +0.5px）；工作区胶囊嵌在既有 16px 身份行内，没有增加行高；顺序调整与需求 tick 不改高度。120 张压测标题均为单行，因此总卡高 +0.5px、单列滚动 +12px（24 张 × 0.5）。两行标题卡最多 +1px。

**取舍**：+0.5px/卡换取标题 13.5px 的可读性提升；120 卡屏数只 +0.01，几乎不可感知。

---

## 5. 截图

| 文件 | 内容 |
|---|---|
| `shots/compare-v036-v037.png` | v0.3.6 → v0.3.7 默认 + 同需求改前改后 |
| `shots/board-rest.png` | 默认三行（1440 深色） |
| `shots/board-focus-requirement.png` | 同需求：行首 tick + 文字强调 |
| `shots/board-focus-session.png` | 同会话：卡顶紫线 |
| `shots/board-focus-overlap.png` | 叠加：tick + 顶边，互不混 |
| `shots/board-dim.png` | 暗淡态（叠加聚焦，组外 .27） |
| `shots/board-focus-overlap-1100.png` | 1100 窄列 |
| `shots/board-stress-rest.png` | 120 卡静止 |
| `shots/board-stress-focus.png` | 120 卡聚焦 |

---

## 6. 检查

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **866/866 PASS** |
| `pnpm --filter dsh-commander build` | PASS |
| `pnpm --filter dsh-commander build:native` | PASS |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`, `failed:[]`；client 854,206 B |
| `harness/interact.mjs` | **253/253** |
| `harness/board-panel.mjs` | **56/56** |
| `harness/board-card.mjs` | **13/13** |
| `harness/board-motion.mjs` | **28/28** |

---

## 7. 改动文件（相对 v0.3.6）

- `src/client/BoardPage.tsx`：重排三行；工作区胶囊；`workspaceToneValue`；需求 tick 无 DOM 变化。
- `src/client/styles.ts`：标题 13.5/18；`.dshc-ws-chip` 胶囊；窄列胶囊宽度；删除需求卡面渐变；需求行 tick。
- `src/client/board-colors.ts`：tone CSS 作用域回到 `.dshc-ws-chip[data-tone]`。
- `tests/client/card-layout.test.ts`、`board-styles.test.ts`、`harness/board-panel.mjs`：顺序/字号/胶囊/tick 断言。
- `docs/validation/board-card-a2-v0.3.7-2026-12-08/**`：本报告与截图。

未改 Host、状态机、派发、SSE、存储或其它插件仓库。
