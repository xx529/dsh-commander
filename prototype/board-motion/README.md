# 任务看板 · 卡片移动动效（原型 + 方案）

> 日期：2026-12-05 · 一次性原型，只回答「卡片怎么移动才像真的移过去」。
> **2026-12-06 更新：本方案已落地生产看板（v0.2.45），生产实现见
> `packages/dsh-commander/src/client/useBoardMotion.ts`；本原型保留作参数与回归对照。**
> 不接真实 store/SSE，不装依赖；生产现状以本仓库当前代码为准（`packages/dsh-commander/src/client/`）。

---

## 0. 一句话结论

跨泳道不再「旧卡消失 / 新卡出现」：**真实卡立即离开源列 → 目标列先保留落点 → 一张固定层 ghost 沿二次曲线飞过去 → 落位时 ghost 与真实卡在同一帧交换**。被挤动的卡全部走 FLIP（transform 从旧位置到 0）；单卡 190–250ms，批量按 6 张一波错峰，同一张卡连续换列时 **latest-wins 重定向**，不排队、不叠加。

---

## 1. 现有生产代码核对（只读）

| 事实 | 位置 | 对动效的影响 |
|---|---|---|
| 固定五列：待派发 / 运行中 / 受阻 / 待验收 / 已验收；`queued` 并入运行中 | `packages/dsh-commander/src/client/board.ts:27-38` | 泳道结构稳定，不做列重排；动效只需要处理卡在列间和列内的位置变化 |
| **没有任务卡拖拽/拖放**：状态只能经工具或人专用路由改 | `board.ts:27-32`（注释明确 “There is no drag/drop”）；`BoardPage.tsx` 全文无 `draggable`/`onDrag*` | 第 7 场景「与拖拽衔接」在生产没有落点；本原型也刻意不做拖拽 |
| 跨列渲染：`grouped[column.id].map(task => <article key={task.id} …>)` | `BoardPage.tsx:606-640` | React key 只在同一父节点内稳定；跨列时旧卡卸载、新卡挂载，**没有共享 DOM 节点**，所以现在是硬切 |
| 列内排序：非待验收按 `createdAt` 升序；待验收未读在前、组内仍按 `createdAt` | `board.ts:150-153`、`board.ts:334-349`、`board.ts:484-492` | 生产里“列内排序”主要发生在待验收卡从未读变已读、以及筛选变化时，不是手动拖拽排序 |
| 卡片 hover 有 `transform: translateY(-1px)` + `transition: transform .14s` | `styles.ts:584-601` | 接 FLIP 时必须临时压制，否则 hover transform 会和动画 transform 叠加 |
| 列宽可拖拽调整；拖拽中根节点带 `data-resizing` | `BoardPage.tsx:416-443`、`BoardPage.tsx:783-793` | 列宽变化时不做跨列飞行；拖动期间短路，松手后重新测量 |
| 依赖覆盖层按卡片位置画 SVG 连线 | `BoardPage.tsx:797-802`、`BoardDependencies.tsx:134-143` | 卡片在 FLIP 中时连线还在用最终布局坐标，会“指错”；动效期间应隐藏或跟随 |
| 看板有两个入口，但都复用 `BoardPage` | `WindowApp.tsx:478`、`index.tsx:152`、`BoardCardEntry.tsx:49-60` | 动效只需在 `BoardPage` 包一层，两个入口同时生效 |
| `WindowApp.tsx:2` 仍写着「五列泳道/拖拽/抽屉」 | `WindowApp.tsx:2` | 这是过期注释；实际没有任务卡拖拽，以 `board.ts` 与 `BoardPage.tsx` 为准 |

**结论**：用户说的“排序”在生产里不是手动拖拽排序，而是排序规则变化（待验收未读/已读、筛选、数量变化）带来的列内位移。原型按真实规则实现，没有发明一套生产没有的拖拽排序。

---

## 2. 动效设计

### 2.1 三个原则

1. **卡是同一个东西**：跨列时视觉上始终有一张卡在移动，不允许“源列消失 + 目标列出现”的硬切。
2. **槽位先让出来**：源列离位、目标列占位都在同一帧完成；被挤动的卡用 FLIP 从旧位置滑到新位置，而不是等飞行结束再跳。
3. **一卡一动画**：同一张卡任意时刻最多一个飞行；新目标到来时从当前姿态中断并重定向，绝不排队堆叠。

### 2.2 场景规则

| # | 场景 | 规则 |
|---|---|---|
| 1 | **跨泳道移动** | 真实卡从源列移除 → 源列其余卡 FLIP 补位；目标列先插入隐藏落点并把下方卡 FLIP 挤开；ghost 从源位置沿弧线飞到落点；落位帧揭晓真实卡、移除 ghost。不是淡出淡入。 |
| 2 | **列内排序交换** | 所有位置变化的卡同时 FLIP；被操作的那张卡 `z-index: 6` + 更强阴影，经过其它卡时不被压住；不闪、不淡出。 |
| 3 | **空位填补** | 与排序同一套 FLIP；补位卡按“离空位越近越先动”错峰 16ms/行，最多 140ms；目标列插入挤压 +6ms 起始偏移。 |
| 4 | **并发（离开列补位 + 目标列挤压）** | 一次状态变化 = 一个事务：同一帧测 First、改 DOM、测 Last；源列补位与目标列挤压共享同一个时钟，补位延迟包含飞行延迟，不会各动各的。 |
| 5 | **连续快速切换** | 每张卡 latest-wins：取消旧飞行，记录 ghost 当前姿态，从当前位置向新目标重新起飞；已有飞行缩短到 140–200ms；看门狗在 `delay+duration+480ms` 强制揭晓，绝不留下隐藏卡。 |
| 6 | **新卡进入 / 删除** | 新卡按排序落到自己的槽位，槽位先占位，下方卡 FLIP 让位；新卡用 180ms 的 `opacity + translateY(-6px) + scale(0.985→1)` 进入。删除/归档：卡先抬升淡出 150ms，布局立即收起，同列补位同时开始。 |
| 7 | **与拖拽排序衔接** | 生产当前没有拖拽，因此没有需要改的现有交互。若以后加拖拽：拖动中只跟手（直接 transform），**不要跑 FLIP**；松手后把 drop 结果当作一次普通状态事务，交给同一个 `commit` / 飞行层。原型保留了这个边界，但没有实现拖拽。 |

### 2.3 参数表

#### 时长（按位移距离分档）

| 场景 | 距离 / 条件 | 时长 |
|---|---|---|
| 跨泳道飞行 | `< 40px`（同一行微移） | 190ms |
| 跨泳道飞行 | `40–320px`（相邻列） | 210ms |
| 跨泳道飞行 | `320–640px`（隔一列） | 230ms |
| 跨泳道飞行 | `> 640px`（跨多列） | 250ms |
| 跨泳道飞行 | 批量 `> 8` 张 | 200ms（缩短，靠分波控制节奏） |
| 快速连点重定向 | 同一卡 700ms 内再次换列 | 140–200ms（越连越短，避免追不上） |
| 列内 FLIP | `< 24px` | 160ms |
| 列内 FLIP | `24–160px` | 190ms |
| 列内 FLIP | `160–400px` | 210ms |
| 列内 FLIP | `> 400px` | 240ms |
| 批量 FLIP | 一次 > 8 张位置变化 | 180–200ms |
| 新卡进入 | — | 180ms，延迟 40ms |
| 删除 / 归档退场 | — | 150ms（精简模式 100ms） |
| 落位阴影收敛 | — | 170ms |
| 精简模式（无飞行） | — | 120ms FLIP + 120ms 目标淡入 |
| `prefers-reduced-motion` | — | 0ms（即时切换） |

#### 缓动

| 用途 | 曲线 | 说明 |
|---|---|---|
| 飞行路径进度 | `easeInOutCubic`（等价 `cubic-bezier(0.65, 0, 0.35, 1)`） | 两端稍慢、中段快；50% 时正好在路径中点，弧线也在这时最高 |
| 列内 FLIP / 补位 / 挤压 | `cubic-bezier(0.2, 0, 0.2, 1)` | 50% 处约走完 81%，快起缓收；200ms 不会显得拖 |
| 新卡进入 | `cubic-bezier(0.16, 1, 0.3, 1)` | 快速出现、缓慢落定 |
| 删除退场 | `cubic-bezier(0.4, 0, 1, 1)` | 先慢后快，像被抽走 |
| 阴影收敛 | `cubic-bezier(0.22, 1, 0.36, 1)` | 只动 box-shadow，不动布局 |

#### 位移 / 缩放 / 阴影 / 层级

| 参数 | 取值 |
|---|---|
| 飞行路径 | 二次曲线：水平方向 `dx * progress`；垂直方向 `dy * progress - sin(πt) * arc` |
| 弧线高度 | `arc = min(48px, 12px + |dx| * 0.04)`，最高 48px；同列排序不飞、不画弧 |
| 缩放 | `1 → 1.035`（中段峰值）`→ 1`；只缩放飞行 ghost，不缩放真实卡 |
| 飞行阴影 | 静态抬升：`0 24px 50px -14px rgba(0,0,0,.62), 0 10px 22px rgba(0,0,0,.34), 0 0 0 1px` 状态色 52%；**不逐帧动画 box-shadow** |
| 落位阴影 | 170ms 从抬升阴影收敛到卡片常态阴影 |
| 排序卡 | `z-index: 6` + `0 12px 28px -10px rgba(0,0,0,.45)`，让交换时从上方经过 |
| 飞层 | 看板根节点 `isolation: isolate`；飞层 `position: fixed; z-index: 30`；ghost `z-index: 100 + 序号` |
| 目标落点 | 真实卡保留占位，`border: 1px dashed` + 状态色 5% 底色；批量排队中的目标槽先不画虚线，避免满屏虚线 |
| 来源 | 真实卡离开源列后不保留占位；源列立即补位 |

#### 错峰

| 场景 | 错峰 |
|---|---|
| 源列补位 | 离空位第 1 张 0ms，之后每行 +16ms，单卡最多 140ms（含飞行延迟） |
| 目标列挤压 | 离插入点第 1 张 +6ms，之后每行 +16ms，最多 140ms |
| 批量飞行 | 单波并发上限 **6 张**；第 7 张起排队到下一波，波间隔 220ms；排队期间 ghost 停在源位、源列补位也延后、目标槽只留空位 |
| 列内排序 | 被操作卡 0ms；其它位移卡按距离 6–28ms |
| 快速连点 | 0ms，立即从当前姿态重定向 |

### 2.4 中断与重定向

- 每张卡在 `flights` 里最多一条记录；新事务开始时先 `suspend`：
  - 记录 ghost 当前的 `getBoundingClientRect()`（包含正在进行的 transform）；
  - 取消旧动画、移除旧 ghost、解除真实卡隐藏；
  - 用这个“当前姿态”作为下一次飞行的 First，而不是用真实卡的目标位置。
- 如果新目标还是同一列：从当前姿态继续飞到最终槽位；如果换了列：直接改飞新列目标。
- 重定向时长：基础时长与剩余距离取小，且同一卡 700ms 内重定向次数越多越短（`200 - count*18`，下限 140ms）。
- 兜底：每张飞行都有看门狗（`delay + duration + 480ms`）；超时强制揭晓真实卡并移除 ghost。切到后台标签页时立即 `settle` 所有飞行，避免隐藏卡卡死。
- 结果：快速连点 5 次（70ms 间隔）后，最终列正确、只有 1 个 DOM 节点、0 个 ghost、0 个隐藏卡（原型自检 PASS）。

### 2.5 和硬切相比，差在哪

| 维度 | 现在（硬切） | 原型（移动 + FLIP） |
|---|---|---|
| 跨列 | 旧卡瞬间消失、新卡瞬间出现；用户要重新找卡 | 同一张卡沿路径飞过去，源列和目标列同时让位/挤压 |
| 身份感 | 只能靠标题再认一次 | 飞行中卡一直可见，落位帧连续 |
| 层级 | 飞行中没有抬升 | ghost 抬升（阴影 + 3.5% 缩放），落位归位 |
| 排序 | 列内位置瞬间跳变 | 所有位移卡从旧位置滑到新位置；被操作卡抬升经过 |
| 补位 | 空位瞬间被填 | 从空位向外依次补位，有“波浪”感 |
| 快速连点 | 每次都是一次硬切，看不出过程 | latest-wins 重定向，能看见卡改主意 |
| 降级 | 无 | reduced-motion 即时；低性能无飞行；大批量分波 |

### 2.6 拖拽衔接（当前不做）

生产没有任务卡拖拽；`board.ts:27-32` 明确“There is no drag/drop”，`BoardPage.tsx` 也没有 `draggable`。如果未来要加：

1. 拖动中用 `pointermove` 直接改 transform，**不要**触发 commit/FLIP；源槽用一个占位元素保留。
2. 松手时把 drop 结果写成一次普通状态变化，交给同一个 `commit`；`carried` 的当前 pointer 位置就是飞行的 First。
3. 拖动期间禁用 hover 抬升和依赖覆盖层；拖到列边缘需要自动滚动时，先滚动再测量，不要边滚边 FLIP。
4. 拖拽排序如果引入“手动顺序”，需要先改 Host/契约的数据模型；只改客户端动画不够。当前原型不实现这部分。

---

## 3. 技术方案

### 3.1 为什么是 FLIP + ghost，而不是 CSS transition

- 跨列时 React 会把旧 `<article>` 卸载、在新列重新挂载；没有共享 DOM 节点，直接给卡片写 `transition` 无法从旧位置开始。
- 直接动画 `top/left/width/height` 会触发布局和重排，列内滚动容器尤其容易抖。
- 方案：**First（旧 rect）→ Last（新 rect）→ Invert（transform 到旧位置）→ Play（transform 到 0）**；跨列额外用一张 fixed ghost 走弧线，真实卡在目标槽隐藏等待落位。
- 只动 `transform` / `opacity`；`will-change` 只在动画期间加，结束后移除。
- 没有采用 View Transitions API：它也能跨 DOM 做快照，但落点占位、z-index、连续中断和“同一张卡改主意”的控制不如手写 FLIP 直接；还依赖浏览器/壳的版本行为。当前实现零依赖、纯 Web API。

### 3.2 生产接入点（只改 Client）

建议新增 `packages/dsh-commander/src/client/useBoardMotion.ts`（或 `board-motion.ts`），在 `BoardPage.tsx` 里挂一次；样式追加到 `styles.ts`。不需要 Host、路由、store、DSH 宿主支持。

```ts
// 形态示意，不是生产代码
useBoardMotion({
  boardRef,                 // .dshc-board
  layout: grouped,          // 五列 id + 顺序（board.ts 已给出）
  signature,                // 列 id/顺序/已读状态拼成的稳定签名
  revision: state.rev,      // 或 tasks 变化
  reducedMotion,            // matchMedia
})

// 内部事务：
// 1) 上一次 layout effect 结束时缓存 rectsRef: Map<taskId, Rect>
// 2) 本次 layout effect（DOM 已更新、paint 前）：
//    - 对仍在飞行的卡，读 ghost 当前 rect 覆盖 rectsRef
//    - 测 Last；diff 出 moved / added / removed / reordered
//    - 跨列卡：克隆目标节点到 flight layer，隐藏真实卡，从旧 rect 飞向新 rect
//    - 同列卡：给真实节点写 transform(dx,dy) → WAAPI 到 0
//    - 更新 rectsRef
// 3) 清理：取消/重定向、看门狗、滚动/resize 刷新
```

关键点：

1. **First 从上一帧缓存来**：不能等 DOM 更新后再找旧节点（跨列已卸载）。`rectsRef` 在每次 layout effect 结束、滚动、resize 后刷新。
2. **用 `useLayoutEffect`**：DOM 已更新、浏览器尚未 paint；在这里隐藏目标卡、创建 ghost、启动 WAAPI，不会闪。
3. **卡片查询**：`boardRef.current.querySelectorAll('[data-task-id]')`，按 `data-column` / DOM 顺序算列与 index；不需要改 card 组件结构。若想省掉查询，可给 `<article>` 加稳定 `ref` 回调。
4. **ghost 内容**：跨列旧节点已卸载，用**目标节点 clone** 放到旧 rect；标题/卡片主体一致，状态色会随新状态变。若要求“状态色落位才变”，在 clone 上冻结旧的 `data-status`（代价是多一次快照）。
5. **hover transform 冲突**：动画期间给卡片加 `.is-motion`，CSS 里 `transition: none`，并临时取消 hover 的 `translateY(-1px)`；结束后移除。否则 WAAPI 结束的一瞬间可能被 `.14s` 的 transform transition 再带一下。
6. **依赖覆盖层**：事务开始时给根节点加 `data-motion="true"`，CSS 把 `.dshc-dep-overlay` 淡出（或 `display:none`）；落位后恢复并重算。悬停状态下的连线短暂消失，比连线指向错误位置好。
7. **列宽拖拽**：`data-resizing="true"` 时短路；`pointerup` 后清空缓存重新测量，不做跨列飞行。
8. **筛选/切 tab**：筛选可能一次增删很多卡；`> 20 张` 直接 120ms 淡入淡出或即时，不逐个飞。切到回收站时销毁动效状态。
9. **计数徽标**：立即更新数字，不做滚数；卡片落位与计数同一帧，避免“卡还在飞、数字已变”的割裂。
10. **零运行时依赖**：只用 React、`Element.animate`、`ResizeObserver`、`matchMedia`；不引入 FLIP 库。

> 飞层定位注意：原型把飞层放在 `position: fixed` 的 viewport 层。生产里如果 DSH 壳的某个祖先有 `transform` / `filter` / `contain`，fixed 的包含块会变成该祖先；这时用 `boardRef.getBoundingClientRect()` 把 ghost 坐标换算到该容器，或把飞层 portal 到 `document.body`。无论放哪，飞层都要 `pointer-events: none`，且 z-index 留在看板自己的 stacking context 内，避免压过 DSH 的弹窗。

生产最小接入示意（只加三处，不动卡片内部结构）：

```tsx
// BoardPage.tsx
const boardRef = React.useRef<HTMLDivElement | null>(null)
const flightLayerRef = React.useRef<HTMLDivElement | null>(null)
useBoardMotion({
  boardRef,
  flightLayerRef,
  grouped,                       // 五列 id 顺序 + readState 派生后的顺序
  signature: boardLayoutSignature(grouped, readState),
  revision: state.rev,
})

return (
  <div className="dshc-board dshc-root" ref={boardRef}>
    {/* …现有的 header / filters / columns 不动… */}
    <div className="dshc-flight-layer" ref={flightLayerRef} aria-hidden="true" />
  </div>
)
```

卡片渲染处不需要改 JSX；hook 用 `[data-task-id]` 找到现有 `<article>`，按 `data-column` / DOM 顺序算列和 index。`grouped` 每次 render 都是新对象，所以必须用 `signature` 跳过 hover/drawer 之类的无关 render；`readState` 改变时要让 signature 变，才能触发列内排序动效。

### 3.3 只改客户端，不碰 Host

- 动效不改变任何状态、存储、路由或派发规则；`grouped` 与 `readState` 都是现成的 Client 派生数据。
- 不新增 HTTP/SSE、不动 `commander` 域、不改 `transitionTask`。
- 生产落地的验证：`pnpm --filter dsh-commander typecheck`、`test`、`build:client`、`node tests/client/harness/run-harness.mjs`；发布后按现有流程更新插件并硬刷新（客户端改动，不需要 Host 支持，也不要自动重启 DSH）。
- 纯逻辑（diff、时长分档、延迟、重定向策略）建议拆成无 DOM 的 `planBoardMotion()` 放 `tests/client` 单测；DOM/WAAPI 部分用现有 client harness 验证。

### 3.4 长列表与性能边界

- 只测/只动**可见区 + 80px 缓冲**的卡；起点或终点在视口外的卡直接 snap，不飞。
- 一次事务最多动画 **60–80 张**；超过 80 张自动降到精简（120ms FLIP、无飞行）；超过 160 张建议即时。
- 批量飞行分波：单波 6 张，波间 220ms；排队卡留在源位，不提前显示目标虚线。
- 列 body 加 `overflow-anchor: none`，避免浏览器 scroll anchoring 在卡片增删时自己补滚动。
- 滚动/resize 时刷新 rects；飞行中用户滚动，直接取消并落位（fixed ghost 跟滚动容器不一致，重定向体验更差）。
- 测量口径：
  - `performance.now()` 包住一次事务的测量/DOM/动画创建，记录 p50/p95；
  - `PerformanceObserver({ entryTypes: ['longtask'] })` 记录 >50ms 长任务；
  - rAF 时间戳算掉帧（60Hz 预算 16.7ms，120Hz 8.3ms）；
  - 统计每次事务的 `getBoundingClientRect` 次数与动画数；
  - 目标：桌面 p95 事务 JS < 8ms、低端机 < 12ms；单次移动无 >50ms 长任务、掉帧 ≤2 帧；长列表 54–120 张时仍不掉帧。
- 原型 HUD 会显示 `事务 Xms · 飞 N · FLIP N`；54 张打乱时实测约 3–7ms（M1 headless，仅 JS 事务，不含 GPU，不作为生产验收值）。这只是把口径跑通，真实数字要在目标机器和真实 DOM 上测。

---

## 4. 降级

| 条件 | 行为 |
|---|---|
| `prefers-reduced-motion: reduce` | 即时切换：不飞、不 FLIP、0ms；状态与排序仍然立即正确 |
| 低性能设备启发式（`hardwareConcurrency ≤ 4` 或 `deviceMemory ≤ 4`） | 默认精简：跨列不飞，120ms FLIP + 目标 120ms 淡入 |
| 手动选择「精简」 | 同上，可随时切换 |
| 手动选择「即时」 | 全部跳变，用于排查/极低性能 |
| `document.hidden` | 当前事务走精简；切后台立即 settle 所有飞行 |
| 可见卡 > 80 | 本次自动精简，并提示一次 |
| 可见卡 > 160 / 一次变化 > 120 | 建议即时；原型未到该规模，阈值留给生产调 |
| 列宽拖拽中 / 切 tab / 回收站 | 短路，不做动效 |
| 首屏、无历史 rect | 不做进入动画；首帧直接正确布局 |

原型右上角可手动切换 **完整 / 精简 / 即时**，可以直接对比降级后的效果；`?mode=lite|instant` 也能直接打开。

---

## 5. 可运行原型

```bash
# 方式一：直接双击
open prototype/board-motion/index.html

# 方式二：本地静态服务（推荐，URL 参数更稳）
python3 -m http.server 4316 --directory prototype/board-motion
# → http://127.0.0.1:4316/
```

零依赖、纯静态，不需要构建。

### 5.1 演示控件

| 控件 | 行为 |
|---|---|
| **跨泳道移动** | 运行中第一张 → 待验收；完整展示源列补位 + 目标列插入 + 弧线飞行 |
| **列内排序** | 待验收的未读卡标记已读，触发未读组 → 已读组的列内 FLIP |
| **移走补位** | 从卡最多的列移走第二张到受阻；看下方卡依次补位 |
| **批量轮转** | 每列第二张同时移到下一列（单卡列跳过；基础数据 4 张一波），看多列并发协作 |
| **全部打乱** | 全部卡随机换列，压力帧；超过 6 张自动分波 |
| **快速连点 ×5** | T-1042 每 78ms 换一次目标列，看中断/重定向，不堆积 |
| **新增任务** | 新卡落到待派发末尾，看进入动画；插入位置与排序规则一致 |
| **归档一张** | 从已验收/待验收移走一张，看退场 + 补位 |
| **压测 +40** | 追加 40 张合成卡（共 54 张），配合「全部打乱」看大批量；点重置移除 |
| 卡片底部「切到 …」 | 逐张换列，手动试任意路径/任意速度 |
| 待验收卡「未读/已读」 | 手动触列内排序；和生产的未读优先规则一致 |
| 右上「完整 / 精简 / 即时」 | 对比正常/降级 |
| 右上「浅色/深色」 | 看两套主题下的层级与阴影 |

> 飞行中真实卡在目标槽隐藏、ghost 不接收点击；因此“同一张卡快速连点”用顶部脚本演示。生产里这种连续状态变化来自 Host/SSE/工具，不会依赖点同一张卡。

### 5.2 截图

所有截图由 `shot.mjs` 通过 CDP 打开页面、在 `capture` 模式下暂停 WAAPI 到指定时间点后截取，不是碰运气截的中间帧。

| 起始（t=0） | 移动中（t=110ms） |
|---|---|
| ![起始](shots/01-start.png) | ![移动中](shots/02-mid-flight.png) |
| 卡已抬升、源列槽位刚空、目标列已占位 | ghost 在路径中点，源列补位、目标列挤压同时进行 |

| 落位（t=duration-1） | 补位中间态（t=120ms） |
|---|---|
| ![落位](shots/03-landed.png) | ![补位](shots/04-fill-mid.png) |
| ghost 到达落点、真实卡即将揭晓 | 从运行中移走到已验收：ghost 已离开源列，源列第三张往上补位 |

| 列内排序（t=100ms） | 批量轮转（t=104ms） |
|---|---|
| ![排序](shots/07-sort-mid.png) | ![批量](shots/05-batch-mid.png) |
| 已读卡下移、未读卡上移；被操作卡 z 抬升 | 4 张卡同时换列（单卡列不参与），四列都在补位/挤压 |

| 浅色主题（t=110ms） | 全部打乱压力帧（t=104ms） |
|---|---|
| ![浅色](shots/06-light-mid.png) | ![压力](shots/08-shuffle-stress.png) |
| 看阴影/层级在浅色下是否仍成立 | 全部随机换列，6 张一波；这是压力画面，不是默认演示 |

> 关键帧更像“真的移动”还是“换了个地方出现”，重点看 02 和 04：卡身、标题、状态色全程连续，落点虚线在飞行期间一直存在。

### 5.3 自检

```bash
node prototype/board-motion/probe.mjs
```

CDP 驱动真实页面，28 项检查全部 PASS：

- 五列/14 卡初始状态；
- 跨列落位、源列补位、目标列插入、无 ghost/隐藏卡；
- 列内排序位置变化、动画清空；
- 快速连点最终落位、无堆积、无重复节点、发生重定向；
- 精简模式落位且无飞行、事务标记为 lite；
- 即时模式立即落位、无动画残留；
- 新增卡进入待派发末尾、无退场残留；
- 归档后总数恢复、补位完成；
- 卡片「切到」按钮可切列；
- 批量轮转无残留、总数不变；
- 54 卡压测 + 全部打乱后无 ghost/隐藏卡、总数不变。

### 5.4 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 页面壳、工具栏、五列容器、飞层 |
| `styles.css` | 深/浅主题、列/卡片样式、飞层/落点/排序抬升 |
| `app.js` | 假数据、五列渲染、FLIP/ghost 事务、批量分波、快速连点、降级、截图模式 |
| `shot.mjs` | CDP 截图；等待 `data-capture-ready` 后截取 |
| `probe.mjs` | CDP 自检（28 项） |
| `README.md` | 本文件 |
| `shots/` | 关键帧截图 |

### 5.5 原型边界

- 数据全在内存，刷新即还原；没有接真实 `store`/SSE。
- 没有实现生产没有的拖拽排序；列内排序用“待验收未读/已读”触发，和生产规则一致。
- 新增/归档是演示动作，不写任何持久化；归档不真的进回收站。
- 压测卡是合成数据，用于看 54 张时的分波和事务耗时，不代表真实任务分布。
- 截图里的 HUD 事务毫秒是 headless M1 上的 JS 事务耗时；真实性能要在目标机器上按 §3.4 口径测。

---

## 6. 需要拍板的点

1. **时长手感**：跨列 210–250ms、列内 190–240ms 是否合适？如果觉得慢，可以整体减 20ms；如果觉得快，优先加飞行而不是加 FLIP。
2. **弧线高度/缩放**：弧线最高 48px、缩放 3.5%；是否够“抬起来”，还是希望更克制（24px / 2%）？
3. **目标落点虚线**：现在飞行期间目标槽保留虚线；批量排队中的槽位不画虚线。是否保留这个提示，还是只留空白？
4. **批量策略**：单波 6 张、波间 220ms；「全部打乱」是压力演示，日常批量是否应该像「批量轮转」一样限制每列动一张？
5. **快速连点策略**：确认 latest-wins + 越连越短（140ms 下限），还是希望排队（每次完整播完）？排队会让最终落位明显延迟，但轨迹更“完整”。
6. **新卡进入**：`opacity + -6px + scale` 是否足够？还是希望卡片高度展开（更贵，需要动 layout）？
7. **删除/归档退场**：现在是原地抬升淡出。要不要改成飞向顶部的「回收站」页签（更有方向感，但跨出看板边界，z-index 和滚动要额外处理）？
8. **依赖覆盖层**：动效期间隐藏连线（当前建议）还是跟着动画重画？隐藏更便宜，重画在 hover 时更连续。
9. **状态色切换时机**：ghost 现在用目标状态色（起飞即变）；是否要冻结源状态色，落位再变？
10. **拖拽**：确认当前不计划做任务卡拖拽；如果未来要做，先改 Host/契约的数据模型，再复用本方案的飞行层。

---

## 7. 结论

- 从代码看，硬切的根因是跨列 React 重挂载 + 没有共享元素；排序/补位是同一父节点内的瞬间 DOM 重排。两者都不需要 Host 改动。
- 方案的最小闭环是：**一次事务测 First/Last + 跨列 fixed ghost + 同列 FLIP + 一个 per-card 的 latest-wins 控制器**。
- 原型已经把这套闭环跑通，并用 28 项 CDP 自检覆盖了落位、补位、排序、连点、降级、批量与 54 卡压力场景；剩下的主要是手感参数和几个产品取舍，见 §6。
