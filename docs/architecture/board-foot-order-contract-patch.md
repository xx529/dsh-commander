# 任务卡脚注字段顺序统一契约补丁（2026-12-25 · 第 9 轮）

> 状态：v0.5.6 已实现。仅 Client 渲染顺序与窄卡可显示性修正；无 Host 字段/DDL/迁移，不改验收状态机/审批逻辑/角标/关键词。
> 用户：「这个运行中 时间放前面，执行时长和步数放后面，其他状态的任务卡也统一这个先后顺序」。

## 1. 统一顺序

所有状态的任务卡共用 `BoardPage.tsx` 的同一个 `.dshc-board-card-foot`（只有一份渲染代码）：

1. **时间**（最前）：`.dshc-board-card-when` —— review 的「最后一轮起止 + 时长」或其它列/旧记录的回退单时间（`formatBoardTime`）；「今日」/日期规则沿用 v0.5.5。
2. `data-when-sep="true"` 的 `·`（仅 `showsRun && cardTime !== ''`）。
3. **运行时长 → 步数**：`<BoardRunStat>`（仅 `task.status === 'running'` 且 `runtime.round === taskRoundOf(task)`；内部仍 `formatRunDurationCompact(elapsed)` → `·` → `steps` 文案，没有新增指标/改写文案）。
4. **能力计数**（最右）：`.dshc-board-card-cap`（原有内容/条件不变，仍在 run-group 之后）。
5. 操作按钮仍是 hover/focus 时绝对定位接管，不参与字段顺序。

重排前：`<BoardRunStat> · when`（运行中卡是 `时长 · 步数 · 时间`）；重排后：`when · <BoardRunStat>`（`时间 · 时长 · 步数`）。其它状态原本只有时间（+能力），现在仍时间在前、能力在后。没有任何按列的状态分支顺序。

## 2. 窄卡规则（不退化 + 一处收尾）

- 既有 `@container card (max-width:208px)` 规则保留：对旧的普通时间卡（非 `data-round-time='true'`）隐藏绝对时间，保留「时长 · 步数」；其它列旧行为不变。
- v0.5.4 引入的 review 区间时间在 ≤208px 被旧的 `.dshc-board-card-when` 隐藏规则吞掉（旧规则 specificity 低，但新规则没写 `display`）。本轮在 `.dshc-board-card-when[data-round-time='true']` 上加 `display:inline`（specificity 0,2,0 > 0,1,0），使 review 区间在窄卡仍显示，并继续沿用「`→` 后拆两段优先换行 / 能力计数换到下一行」的规则（原型 252/220/196/164 实测不变）。
- 未新增/删除其它媒体查询；未改脚注高度、字号、间距的字面规则。

## 3. 测试

- `tests/client/card-layout.test.ts`：源码顺序断言 `when < data-when-sep < <BoardRunStat> < cap`、只有一份 `BoardRunStat`。
- `tests/client/harness/board-round-time.mjs`（**42/42**）：真实 bundle + jsdom；新增状态 fixtures：draft/proposed/queued/running/blocked/review/done；runtime 固定 `13:59`、`38 步`：
  - running 文本 = `今日 11:37 · 13:59 · 38 步`，DOM 顺序 `when < when-sep < run < steps < cap`；
  - review 时间区间在能力计数之前；draft / queued / blocked 今日 `今日 10:15` 在能力前；proposed / done 非今日旧日期在能力前；
  - 非 running 无 `.dshc-board-card-run` / `.dshc-board-card-steps`；
  - CSS 断言 `data-round-time` 的 `display:inline` 与旧 narrow 隐藏规则均存在。
- 原型 `prototype/task-card-round-time/`：新增 `?view=order` 7 个状态样例 + `shots/order-w252.png`；verify **144/144**（原 125 + 19 顺序/截图/无溢出断言）；原 review 四档宽度 125 项仍全过。
- 全量 **1256/1256** 测试；全量 client harness（32 scripts）；m23-e2e 32/32；typecheck/build/build:native/verify-bundle PASS。
- 无 Host 改动、无新字段/DDL；旧 Host 兼容不变。
