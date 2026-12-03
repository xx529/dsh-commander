# 浮球改版：去掉待验收数字 + 任务执行中「卫星环绕」方案预览

- 日期：2026-12-03
- 任务：`task_mx70enxi86cf3f`
- 状态：**待验收数字已移除；F 已在 v0.2.26 接入、v0.2.27 调整、v0.2.28 修景深；A–E 仍为预览、未接入。**
- 第 2 轮新增 F：任务数即卫星数、每颗独立轨道；第 3 轮按 `ui.orbActivity='f'` 落地（默认开，可切 off）。
- v0.2.26 发布证据：[release-v0.2.26 REPORT](../release-v0.2.26-2026-12-03/REPORT.md)。
- v0.2.27 发布证据：[release-v0.2.27 REPORT](../release-v0.2.27-2026-12-03/REPORT.md)（推理白环移除 + 卫星加大 + 轨道随机）。
- v0.2.28 发布证据：[release-v0.2.28 REPORT](../release-v0.2.28-2026-12-03/REPORT.md)（景深缩放连续化，消除正/背切换跳变）。

## 先看

本地直接打开（无需启动服务）：

```bash
open docs/validation/orb-activity-2026-12-03/index.html
```

页面里 6 个方案 + 1 个「当前推理画圈」对照同时循环播放，可暂停、切换深色/浅色/透明背景。

静态总览：

- [深色总览](./shots/overview-dark.png)
- [浅色总览](./shots/overview-light.png)

单方案截图 / 短动图（2.33s 慢放一圈，12fps）：

| 方案 | 静态图 | 短动图 |
|---|---|---|
| A 双轨三卫星 | [scheme-a.png](./shots/scheme-a.png) | [scheme-a.gif](./gifs/scheme-a.gif) |
| B 星尘环带 | [scheme-b.png](./shots/scheme-b.png) | [scheme-b.gif](./gifs/scheme-b.gif) |
| C 极轨双星 | [scheme-c.png](./shots/scheme-c.png) | [scheme-c.gif](./gifs/scheme-c.gif) |
| D 任务脉冲群 | [scheme-d.png](./shots/scheme-d.png) | [scheme-d.gif](./gifs/scheme-d.gif) |
| E 缓行星轨 | [scheme-e.png](./shots/scheme-e.png) | [scheme-e.gif](./gifs/scheme-e.gif) |
| **F 任务数即卫星数** | [scheme-f.png](./shots/scheme-f.png) | [scheme-f.gif](./gifs/scheme-f.gif) |
| 对照：推理画圈 | [scheme-reasoning.png](./shots/scheme-reasoning.png) | [scheme-reasoning.gif](./gifs/scheme-reasoning.gif) |

F 的任务密度对照：

- [1 个任务](./shots/scheme-f-1.png) · [2 个任务](./shots/scheme-f-2.png) · [3 个任务](./shots/scheme-f.png) · [5 个任务](./shots/scheme-f-5.png)
- 四联总览：[scheme-f-counts.png](./shots/scheme-f-counts.png)

> 预览的球体直接复用生产 `window-styles.ts` 的球体 CSS；轨道、卫星、景深、前后遮挡由 Canvas 模拟。
> 4× 放大时生产 CSS 的 `conic-gradient` 接缝会变明显（真机 60px 不可见），预览里换成了等效的低饱和青/紫径向层。
> 预览不是最终运行时，也不代表性能实测。

## 1. 已实现：去掉球上的待验收数字

**行为**

- 浮球右上角不再显示 `review / 待验收` 数量；球上没有数字。
- **待验收状态与计数完全保留**：`counts.review`、看板「待验收」列、悬停六列胶囊都照旧。
- 角标优先级原为 `dispatch > approval > review > blocked`。跳过 review 后补算 blocked，避免「有待验收 + 有受阻」时角标消失。
- 审批、待派发、提问数量不受影响。

**改动**

- `packages/dsh-commander/src/client/approval.ts`：新增 `deriveBallBadge()`；`deriveCommanderBadge()` 与 `deriveBadgeHints()` 不改。
- `packages/dsh-commander/src/client/WindowApp.tsx`：原生壳浮球角标改用 `deriveBallBadge()`。
- `packages/dsh-commander/src/client/Overlay.tsx`：DSH 页内浮球（原生壳关闭时）同样改用 `deriveBallBadge()`，两处球保持一致；面板/抽屉/看板计数不受影响。
- `packages/dsh-commander/tests/client/approval.test.ts`：新增 `deriveBallBadge never shows the review count on the ball`，覆盖 review-only、review+blocked、approval、dispatch、缺 counts 五种情况。

**验证**

```bash
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
```

## 2. 六个方案对比

| # | 方案 | 点 / 轨道 | 倾角（短/长轴） | 周期 | 拖尾 | 脉冲 | 推荐落地实现 | 窗口 | 估算代价 |
|---|---|---|---|---|---|---|---|---|---|
| A | 双轨三卫星 | 3 点 / 2 轨（反向） | 69° / 76°（0.36 / 0.24） | 7.6s / 10.4s | 0.55 / 0.42 rad | 无 | CSS 3D + 双层 z 序 | 76px | 1 个合成层，3 点，约 0.1–0.3% CPU |
| B | 星尘环带 | 6 点 / 1 轨 | 73°（0.29） | 12.8s | 0.22 rad | 呼吸（3.4s） | Client SVG/CSS | 76px | 纯合成动画，约 <0.1% CPU |
| C | 极轨双星 | 2 点 / 2 极轨 | 47° / 52°（0.66 / 0.58） | 5.4s / 6.8s | 1.5 / 1.2 rad | 无 | Client Canvas + native 扩窗 | **100px** | Canvas rAF，约 0.5–0.9% CPU；窗面积 +73% |
| D | 任务脉冲群 | `min(5, running+queued)` 点 / 1 轨 | 70°（0.34） | 8.8s | 0.5 rad | 有（3.4s） | Client DOM + rAF | 76px | 最多 5 点，约 0.2–0.5% CPU |
| E | 缓行星轨 | 2 点 / 1 轨 | 81°（0.155） | 15.5s | 2.1 rad | 无 | CSS 3D | 76px | 纯合成动画，约 <0.1% CPU |
| **F** | **任务数即卫星数** | **N 点 / N 条独立轨（N=1–5，默认 3）** | **63°–80°（0.18–0.66 各种组合）** | **7.2–11.6s** | **0.35–0.5 rad** | 无（切换时 420ms 淡入淡出） | **Client Canvas（0.2.26 已接入）** | 76px | 最多 5 点 + 5 条细轨，约 0.2–0.6% CPU |

> 周期、倾角、拖尾都可在接入时微调；这里给的是预览里实际使用的参数。
> CPU 数字是按点数/帧数/合成面积的量级估算，**不是真机 profile 结果**；接入后应在 macOS 活动监视器与 `NativeWindow` 的 `Power` 面板复测。

### A · 双轨三卫星（推荐先接）

两条倾斜轨道反向绕行，3 颗卫星分主次（2 暖金 + 1 冷蓝）；近大远小、远侧压暗、短拖尾。两条轨道交叉，3D 感来自「环面倾斜 + 前后遮挡 + 反向相位」，和推理态的单青点圆轨差异最大。

- 实现：CSS 3D 两条轨道，背后层 `z-index:0`、球体 `z-index:1`、前面层 `z-index:2`；或者一个覆盖 Canvas（预览就是后者）。
- 代价：3 个点、2 条细环；无 rAF，无 filter。`will-change: transform` 只加在轨道容器上。
- 接入：`WindowApp` 浮球按钮内新增 `.dshcn-activity` 节点；由 `running + queued > 0` 驱动。

### B · 星尘环带

一条宽扁轨道上撒 6 颗不等距星尘，亮度和半径各自呼吸；没有明确「卫星」，更像运行中的星环。最克制，适合「有任务在跑但不想被频繁提醒」。

- 实现：SVG `<ellipse>` + 6 个 `<circle>`，CSS `offset-path` 或 SMIL；也可以纯 CSS 用 6 个关键帧。
- 代价：纯合成，最低；6 个节点，无逐帧 JS。
- 风险：和推理态都是「单环」，区分度主要靠点数、颜色和呼吸，不如 A/C。

### C · 极轨双星（立体感最强，但需扩窗）

两条接近极轨的陡峭椭圆交叉，2 颗卫星 5.4s / 6.8s 反向掠过球面，长拖尾从球后穿出。需要把球窗从 76 扩到 100，球体仍保持 60px 居中。

- 实现：窗口页（client bundle）里的 Canvas 2D；按 3D 轨道投影 + 球体遮挡剔除，拖尾用分段线。真正的 native Rust 侧 Canvas 需要新增绘制层与 IPC，成本更高，这里不推荐。
- 代价：Canvas rAF；窗面积 100²/76² = +73%；需要同步改 `BALL_SIZE`、`.dshcn-ball` 的 inset、hover 命中半径和气泡锚点。
- 风险：native 改动 + 重装 + 重启，回归面比纯 client 大。

### D · 任务脉冲群

卫星数量 = 当前 `running + queued`（封顶 5），同一轨道等距分布；整组随 3.4s 节奏脉冲，任务越多环越密。数量本身成为信息。

- 实现：DOM + 一个 rAF（或 CSS 变量 `--activity-count` 控制 5 个点）；任务数变化时才重建节点。
- 代价：最多 5 点；rAF 只在有任务时启动。
- 注意：3D 环上任意时刻最多 2–3 个点在前半圈，落在球后的点会被遮挡；数量信息需要看一个周期，不是一帧。

### E · 缓行星轨

极扁轨道、2 颗慢速卫星（15.5s 一圈），拖尾拉成两段淡星轨。最安静，适合「有任务在跑但不想被频繁提醒」。

- 实现：纯 CSS 关键帧；拖尾用渐变伪元素或 SVG `stroke-dasharray`。
- 代价：最低。
- 风险：太慢、太淡，任务刚开始时不容易注意到。

### F · 任务数即卫星数（0.2.26 接入，0.2.27 调整）

**落地状态**：`src/client/OrbActivity.tsx` + `src/client/orb-activity.ts`，由 `WindowApp.tsx` 浮球渲染；`ui.orbActivity` 默认 `'f'`，设置页可切 off；`ui.orbIncludeQueued` 默认 false。配置变更通过新增 SSE `commander.config` 即时推送到球窗口。

3 个 running 任务 → 3 颗卫星，每颗一条**独立轨道**；不是同一条轨道上放 3 个点。

0.2.28 变更：

- 景深缩放改为随 z 连续变化，移除 `behind` 布尔量在正/背分界的 0.8× 尺寸跳变与 0.52× 透明度跳变。
- 尺寸只保留轻微近大远小（约 ±6% 透视 + ±4% 深度），主要用透明度/暗影表现远近；球缘也不再有布尔遮挡边界。

0.2.27 变更：

- 推理态的白色环绕（`.dshcn-orbit` / `.dshcn-satellite`）已移除，只保留「正在思考」文案。
- 卫星点从 1.9–2.25 加大到 **3.05–3.5**；轨道半径收到 28.6–30.8，76px 窗内不裁切。
- 轨道改为**按 taskId 随机生成**：半径/椭圆度/倾角/速度/方向/初相在约束内随机；新卫星避开在场和最近 16 条历史轨道；任务生命周期内不换轨。
- 球后的卫星不再硬遮挡，改为透过玻璃球可见的暗影，保证 N 个任务始终能看到 N 颗卫星。

规则：

- `satelliteCount = clamp(0, 5, running)`；`running = 0` 时不显示任何轨道和点。
- **只算 running**；`queued` 默认不计入。若以后需要「排队中也提示」，加二档开关 `ui.orbIncludeQueued`，默认 `false`。
- 每条轨道在以下约束内随机（不固定槽位）：
  - 半径 `28.6–30.8`，短/长轴比 `0.16–0.62`
  - 屏幕倾角 `-1.2–1.2 rad`，周期 `7.0–12.8s`
  - 方向随机（顺/逆），初相 `0–1`
  - 卫星半径 `3.05–3.5`，拖尾 `0.38–0.66 rad`
- 相似判定：倾角差 <0.28、椭圆度差 <0.16、半径差 <1.8、周期差 <1.2 同时成立则重试；最多 48 次，失败也保证有一条。
- 历史避让：最近 16 条已生成轨道参与避让，所以新任务/新一轮不会立刻复用刚消失的轨道。

- 任务数变化时逐颗淡入/淡出（预览 420ms，透明度 + 点半径一起过渡），不整组闪烁、不重排已有卫星。
- 槽位分配建议：running 任务按 `createdAt`（或 `updatedAt`）稳定排序，第 i 个任务固定用第 i 个槽位；任务结束后释放槽位，新任务优先补最小空槽。这样 3→2 时不会把第 3 颗「瞬移」成别的轨道。
- 任意时刻球后的卫星会以暗影形式透出，不再“消失”；3 个任务通常能数到 3 颗，5 个任务能看到 5 颗（部分较暗）。

实现：

- 窗口页 Canvas 2D：一个覆盖层按 3D 轨道投影 + taskId 轨道表 + 球后暗影 + 分段拖尾；不碰 native。
- 代价：最多 5 点、5 条细轨，76px 下 0.2–0.6% CPU 量级；`running = 0` 停 rAF，页面隐藏时停，`prefers-reduced-motion` 只画一帧。
- 纯 CSS 也能做，但 5 条不同椭圆路径需要 5 组 keyframes/offset-path，维护成本比 Canvas 高，不推荐。

## 3. 和「推理画圈」怎么区分

现状（0.2.27 起）：

- 推理态的白色环绕（`.dshcn-orbit` + `.dshcn-satellite`）已移除；「正在思考」文案、unread 的绿色核心/声呐保留。
- 预览页里的「推理画圈（对照）」仍是第 2 轮的历史对照，真机已没有这条白环。

新执行态（6 个方案共同点）：

- **2 颗以上点**；B 是 6 颗星尘，D 随任务数 1–5，F 是每个 running 任务一颗。
- **倾斜椭圆**，不是正圆；有短轴/长轴比。
- **前后景深**：连续近大远小、远侧压暗、球后暗影（不做布尔遮挡跳变）。
- **暖金/紫/银** 与推理态的青色区分；C 的轨道会伸出球缘，A/B/D/E/F 在 76px 窗内压在球缘附近。
- F 的轨道**逐颗独立且随机**（半径/椭圆度/倾角/速度/方向/初相），点数和任务数绑定，并在任务生命周期内稳定。
- **两种状态可同时存在**：推理环保持 `z-index:1`；执行态背后层 `z-index:0`、前面层 `z-index:2`（或一个覆盖 Canvas）。不要复用 `.dshcn-orbit` / `dshcn-orbit-spin`，新类名统一 `.dshcn-activity-*`。
- 现有 `is-unread` 会隐藏推理环；执行态**不要**被 unread 隐藏，只降低不透明度（例如 `opacity: .55`），否则「任务还在跑」会被「回合完成」盖掉。

## 4. 选型建议（供你拍板）

1. **首选 F**：用户明确要「3 个任务看到 3 颗卫星、轨道各不相同」；F 正好是这个语义，且只改 client、默认 off。建议作为第一档接入。
2. **轻量备选 A**：如果不想上 Canvas，A 用 CSS 3D 做 3 颗固定卫星，76px 内最省；但它不随任务数变化。
3. **如果愿意改 native 窗**：C 的立体感最好，但要接受 `BALL_SIZE` 76→100、气泡锚点/hover 命中区回归。
4. D 是「数量即信息」的早期版本，但所有点共用一条轨道；F 已经用异轨替代它，D 保留作对照。
5. B 最省电但最像推理环；E 最安静但存在感最弱。两者更适合「低打扰模式」，不建议作为唯一执行态。

## 5. 选型后怎么接（具体到文件）

### 5.1 状态源

不新增任务字段、不改状态机、不改计数逻辑。只读快照：

```ts
// WindowApp.tsx
const activeTasks = view.counts.running ?? 0 // F 默认不含 queued
// 快照缺 counts 时用 tasks 兜底（F 默认只算 running）：
// boardColumnCounts(view.tasks).filter(c => c.id === 'running')
//   .reduce((n, c) => n + c.count, 0)
const activityCount = Math.min(5, activeTasks) // 0 → 不显示活动轨道
const activityOn = activityCount > 0
```

- `running`：F 默认只看它；`satelliteCount = clamp(0, 5, running)`。
- `queued`：F 默认不计入；如果以后想「排队中也提示」，加二档开关 `ui.orbIncludeQueued`，默认 `false`。
- `review` 不参与执行态；本轮已经不再在球上显示它的数字。
- 槽位稳定性：running 任务按稳定字段排序后依次占 1–5 号轨道；任务结束释放槽位，新任务补最小空槽，避免已有卫星换轨。

### 5.2 开关（默认关）

建议加 `ui.orbActivity: 'off' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f'`，默认 `'off'`；`'off'` 时球上只有现有推理环和 unread，不新增任何节点。若要接 F，建议直接用 `'f'`。

需要改的地方：

- Host：`src/host/config.ts`（默认值）、`src/host/schema.ts`（校验/白名单）、`src/host/api/server.ts` 的 config 读写路由。
- 类型：`src/client/types.ts` 的 `UiConfig` / `ConfigPatch` / `ConfigView`。
- Client：`src/client/WindowApp.tsx` 读 `view.config?.ui?.orbActivity`；`src/client/SettingsSection.tsx` 在「外观」组加下拉/开关；`src/client/locales.ts` zh/en 两份字典同改。
- Host 配置改动属于 boot 变更：**重装 + 重启 DSH**；不能只靠浏览器硬刷新。
- 如果只想先做实验、不想动 Host：可以先用 client 本地 `localStorage` 开关 + URL 参数，但设置页不可见，不推荐作为长期方案。

### 5.3 浮球组件接入点

文件：`packages/dsh-commander/src/client/WindowApp.tsx`，浮球分支（`if (!panelVisible)` 的 `<button className="dshcn-ball">`）。

```tsx
<button
  type="button"
  className={`dshcn-ball${...}`}
  data-busy={view.busy}
  data-activity={activityOn ? variant : undefined}
  data-activity-count={activityOn ? activityCount : undefined}
  ...
>
  <span className="dshcn-orb-surface" aria-hidden="true">
    <span className="dshcn-core" />
    <span className="dshcn-rim" />
    <span className="dshcn-sonar dshcn-sonar-1" />
    <span className="dshcn-sonar dshcn-sonar-2" />
  </span>
  {/* 现有推理环保持原样 */}
  <span className="dshcn-orbit" aria-hidden="true">
    <span className="dshcn-satellite" />
  </span>
  {/* 新执行态：放在 orbit 后面，类名独立 */}
  {activityOn ? (
    <span className={`dshcn-activity dshcn-activity-${variant}`} aria-hidden="true">
      {/* A/B/D/E: 若干 dot 节点；C: <canvas className="dshcn-activity-canvas" /> */}
    </span>
  ) : null}
</button>
```

样式：`packages/dsh-commander/src/client/window-styles.ts`

- 新增 `.dshcn-activity*`，不要改 `.dshcn-orbit*` 的既有断言。F 用 `<canvas class="dshcn-activity-canvas">` 覆盖 60px 球体，`running` 数变化时只改槽位与淡入淡出。
- 球窗口 76px、球体 60px；新轨道半径必须 ≤ 34（含点半径与 hover 1.055 的放大），否则会被窗口裁掉。
- `data-activity` 的 CSS 只负责显隐；动画统一加 `prefers-reduced-motion: reduce` 时 `animation: none`。
- 页面失焦/窗口隐藏时暂停：纯 CSS 用 `animation-play-state: paused`；Canvas 用 `document.visibilitychange` 停止 rAF。
- 若选 C：`src/host/native/window-page.ts` 不需要改（页面 bundle 不变）；改 `native/tauri/src/main.rs` 的 `BALL_SIZE`、`.dshcn-ball` inset、`BUBBLE_BALL_INSET` 与 hover 命中半径，再 `pnpm --filter dsh-commander build:native`。

### 5.4 测试与验收

接入时至少补：

- 单测：`deriveBallBadge` 已覆盖；再加「running/queued → activityCount」纯函数测试。
- client harness：浮球在 `counts.review > 0` 时**没有** `.dshcn-badge`；`counts.running+queued > 0` 且开关开时有 `.dshcn-activity`，开关关时没有；`prefers-reduced-motion` 下没有动画。
- `pnpm --filter dsh-commander typecheck && pnpm --filter dsh-commander test && pnpm --filter dsh-commander build`
- 若动 native：`build:native` + 隔离 profile 的 `tools/dev/native-shell-shot.mjs` / `native-shell-smoke.mjs`，不要在 live 上跑。
- 本轮只验证预览，不触发重装/重启。

## 6. 复现预览产物

```bash
node docs/validation/orb-activity-2026-12-03/capture.mjs
```

- 依赖：Google Chrome（无头）、`ffmpeg`。
- 页面参数：`?capture=1` 冻结动画；`window.__orbPreview.setTime(t)` 控制帧；`stageRect(id)` 给截图脚本定位。
- 产物：`shots/`（6 张方案静态图 + F 的 1/2/5 对照 + F 四联图 + 2 张总览）、`gifs/`（7 个 304×304 GIF，含 F）、`frames/`（中间帧，可删）。
- F 的截图入口：`window.__orbPreview.setCount('f', n, true)` 后截 `stageRect('f')`；密度四联截 `densityRect()`。
- 只读写本目录，不接触 live DSH。

## 7. 边界与备注

- 不改任务状态与计数逻辑；`review` 数据、看板、悬停胶囊都保留，只是球上不显示数字。F 的颗数只读 `running`，不写任务。
- 新动效（含 F）只做预览，未接入；接入时默认关，选型后再开。
- 不复用推理画圈作为执行态；新类名、新 keyframes、独立显隐。
- 76px 窗内轨道半径上限约 34；A/B/D/E 都按这个约束建模。C 明确需要 100px 窗。
- 预览的球体 CSS 去掉了 `conic-gradient` 层（4× 放大时接缝明显，真机 60px 不可见），其余与生产一致；这是预览差异，不是生产改动。
- CPU 数字是量级估算，不是 profile 结论；接入后需在真机复测功耗。
