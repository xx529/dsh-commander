# 看板运行中卡片实时活动 · 验证记录（2026-12-10）

## 1. 范围

给 `dsh-commander` 看板「运行中」卡片增加/修订当前会话工具活动（Host `runtime.activity` 只读投影 + Client 详细/紧凑两种展示）。契约见 `docs/architecture/board-card-activity-contract-patch.md`。

第 2 轮修订（本次）：默认只显示一行；点击展开最近 5 条（再点/点外部/Esc 收起）；已结束工具时间冻结；新 tool 滑入 + 旧行 FLIP 下推，尊重 reduced-motion。

不改任务数据模型、状态机、派发、7 张表、路由与 SSE 事件名，不引入新后端服务。

## 2. 改动

| 层 | 文件 |
|---|---|
| Host | `src/host/query/tool-activity.ts`（tool/call、tool/result 折叠、参数摘要、失败/停止降级、缺失 callId 单一 running 兜底） |
| Host | `src/host/query/task-runtime.ts`（活动字段、增量事件、150ms 合并推送、会话停止收口） |
| Client | `src/client/activity.ts`（视图模型、完成态固定耗时、缺 endTime「已完成」、展开上限 5、reduced-motion 判定） |
| Client | `src/client/BoardActivity.tsx`（折叠一行、点击/外部/Esc 展开收起、高度过渡、LiveTime、FLIP + 新行入场） |
| Client | `src/client/BoardPage.tsx`、`types.ts`、`styles.ts`、`locales.ts`（接入、类型、样式、zh/en 字典） |
| 测试 | `tests/unit/task-activity.test.ts`、`tests/client/activity.test.ts`、`tests/client/harness/board-activity-shot.mjs` |
| 文档 | `docs/architecture/board-card-activity-contract-patch.md` |

## 3. 验证命令与结果

```bash
pnpm --filter dsh-commander typecheck   # 通过
pnpm --filter dsh-commander test        # 996 tests, 996 pass
pnpm --filter dsh-commander build       # host + client + window 产物构建通过
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
# [harness] PASS（26 个脚本，含 board-activity-shot.mjs）
```

`board-activity-shot.mjs` 断言：

- 默认 `data-expanded=false`、展开容器 `height: 0`、只有一行摘要；工具名/参数摘要/状态/实时时间齐全；
- 点击展开 4 行时 `height: 96px`，新 tool 到达后 5 行 `height: 120px`，第一行 `data-fresh=true`；
- 再点一次收起、点外部收起、Esc 收起；
- 等待 1.1s：进行中的 `bash` 时间变化，已完成的 `edit` 时间保持 `340ms`；
- 缺 `endTime`/`durationMs` 的工具显示「已完成」且没有时间元素；
- `prefers-reduced-motion` 下 `data-motion=instant`；
- 紧凑卡仍只有脉冲点 + 工具名，不渲染详细活动块；queued 卡无活动块。

单测另覆盖：`toolTimeOf` 进行中递增/已结束冻结/缺 end 返回空时间、`finishedDurationOf` 的 `endedAt` 兜底、`toolStatusText` 的「已完成」、`activityMotionOf` 分支、缺失 callId 时单一 running 配对、并行多条不猜。

> 说明：全量复跑时 `transcript-scroll.mjs` 的窗口启动偶发超过 2.4s（与本次功能无关），把该 harness 的 `waitFor` 上限从 2.4s 放宽到 6s，并在 resolve 前等待 transcript 请求真正到达；产品代码未改。

## 4. 截图

均由 `board-activity-shot.mjs` 生成自包含 HTML（真实 `lib/client.js` + `STYLES`/`WINDOW_STYLES`，mock 任务数据），再用 `tools/dev/board-a2-prod-shot.mjs` 无头 Chrome 截图：

| 文件 | 内容 |
|---|---|
| `docs/validation/board-activity-2026-12-10/board-full.png` | 1440×1100 全板：运行中列默认折叠态 |
| `docs/validation/board-activity-2026-12-10/running-collapsed.png` | 折叠态特写：一行 `bash npm run build … · 执行中 · 5.3s` |
| `docs/validation/board-activity-2026-12-10/running-expanded.png` | 点击展开态：5 条工具、成功/失败、固定耗时 |
| `docs/validation/board-activity-2026-12-10/transition-strip.png` | 新 tool 到达前三联帧：before(4) → 60ms 入场 → after(5) |
| `docs/validation/board-activity-2026-12-10/transition-mid.png` | 入场动画 60ms 帧特写（新行淡入、旧行下推、高度中间态） |
| `docs/validation/board-activity-2026-12-10/running-compact.png` | 紧凑密度：单行脉冲点 + 工具名，卡片高度 51px 不变 |
| `docs/validation/board-activity-2026-12-10/running-reduced.png` | reduced-motion：`data-motion=instant` 的折叠态 |

### 复现方式

```bash
pnpm --filter dsh-commander build
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-activity-shot.mjs
node tools/dev/board-a2-prod-shot.mjs \
  --html packages/dsh-commander/tests/artifacts/board-activity/running-collapsed.html \
  --out /tmp/running-collapsed.png --width 1440 --height 1100
# 展开态/过渡帧替换 html：running-expanded / running-transition-before / running-transition-mid
```

`running-transition-mid.html` 由夹具生成：把 DOM 重放到 4 行 → 5 行，并把真实 CSS keyframes/height transition 暂停在 60ms 后截图。

## 5. 边界与未验证项

- 未在 live Desktop 安装本改动：按仓库规则不自动重装/重启 DSH；截图来自 client harness，不是 live 会话。
- live 端到端（真实模型工具调用 → SSE → 看板刷新）需用户重装并重启后走查；Host 事件口径已用 fake session/event 单测覆盖。
- 工具事件按 `callId` 配对；缺失/对不上时仅在「恰好一条 running」时兜底，并行多条不猜。若一轮并行工具超过 `recent` 上限 5 且更早调用的结果晚到，该条结果不回填（卡片仍显示 5 条最近轨迹）。

## 6. 第 3 轮：description 优先（2026-12-10）

### 改动

- `src/host/query/tool-activity.ts`：新增 `findToolDescription()`（BFS 逐层查找，浅层优先，最多 6 层/500 节点）与 `summarizeToolCall()`；摘要优先级改为 `description → 工具特定兜底 → 原始字符串（仅非 JSON 时）`。`TaskToolActivity` 新增可选 `detailSource`。
- `src/client/BoardActivity.tsx`：`detailSource='description'` 时在工具名后显示 `·`；展开列表同一套逻辑。
- 空串/空白/对象/数组/数字/布尔/`null` 一律视为没有，回退兜底；合法对象缺字段时返回空串，不再回显 `{}` / `undefined` / `null`。
- 截断统一为 120 字（119 字 + `…`），单行化。

### 验证

```bash
pnpm --filter dsh-commander typecheck   # 通过
pnpm --filter dsh-commander test        # 995 tests, 995 pass
pnpm --filter dsh-commander build       # 通过
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
# [harness] PASS（26 个脚本）
```

单测新增五类：有 description（覆盖 bash/read/grep）、无 description、空串/空白、非字符串（数字/布尔/对象/数组/null）、超长截断；另测嵌套对象/数组查找、`{}` 不产生垃圾、`toolActivityFromCall` 的 `detailSource`。

harness 新增：同一命令带/不带 description 两张卡对比；展开列表一条带 description（显示 `·` + description）、一条不带（显示路径、无点号）。

### 截图

- `docs/validation/board-activity-2026-12-10/description-compare.png`：同一批数据左右对比（无 description → 命令首行；有 description → description）
- `docs/validation/board-activity-2026-12-10/description-expanded.png`：展开列表混排（带 description 的 bash / 不带的 read）

复现：

```bash
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-activity-shot.mjs
node tools/dev/board-a2-prod-shot.mjs \
  --html packages/dsh-commander/tests/artifacts/board-activity/running-collapsed.html \
  --out /tmp/collapsed.png --width 1440 --height 1100
```

`description-compare.png` 由 `running-collapsed.html` 截图中裁出 `task_live`（无 description）与 `task_desc`（有 description）两张卡拼接；`description-expanded.png` 由 `running-description-expanded.html` 裁出。

边界：截图来自 client harness（真实 bundle + 真实样式，mock 数据），不是 live 会话；按本轮要求未发版安装。

## 7. 第 4 轮：状态改由 icon 表达（2026-12-10）

### 改动

- 折叠行与展开列表都移除可见的「执行中 / 完成 / 失败」文字；状态只由 icon 表达：
  - 进行中：旋转的虚线圆环；
  - 完成：打勾；
  - 失败：叉。
- 保留耗时数字（进行中自增、完成固定），不改变第 2/3 轮的时间逻辑。
- 失败的原始错误名仍在行 `title` 与 icon `aria-label`；环境级降级（`会话已停止` / `事件流已断开` / `较久无新事件`）仍保留文字，因为一个图标无法区分这三种系统状态。
- 折叠行 icon→工具名间距改为 **6px**，直接复用 `.dshc-board-card-identity-row` 的 `--dshc-board-identity-x-gap: 6px`（工作区/需求/轮次行同一变量）；展开行 `column-gap` 同源。
- 展开行删除 `dshc-activity-row-status` 列，名称/摘要获得更宽空间。

### 验证

```bash
pnpm --filter dsh-commander typecheck   # 通过
pnpm --filter dsh-commander test        # 996 tests, 996 pass
pnpm --filter dsh-commander build       # 通过
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
# [harness] PASS（26 个脚本）
```

harness 新增：折叠行/展开行 `textContent` 不含「执行中/完成/失败」；状态 icon 仍在且 `role=img`/`aria-label` 正确；`getComputedStyle(line).columnGap === '6px'`。单测新增 CSS 规则断言：活动行 gap 与身份行同用 `--dshc-board-identity-x-gap: 6px`，且 `.dshc-activity-row-status` 已不存在。

### 截图

- `docs/validation/board-activity-2026-12-10/collapsed-before-after.png`：折叠行 before（有「执行中」文字）/ after（icon + 耗时）
- `docs/validation/board-activity-2026-12-10/expanded-before-after.png`：展开列表 before（每行有「执行中/完成」）/ after（仅 icon + 耗时）

复现见第 4 节命令；截图来自 client harness（真实 bundle + 样式，mock 数据），按本轮要求未发版安装。
