# 看板卡片移动动效 · v0.2.45 落地验证（2026-12-06）

## 1. 范围与结论

- 任务：把 `prototype/board-motion` 的 FLIP + fixed ghost 方案落到生产看板。
- 结论：已落地，**只改插件 Client**；Host/路由/存储/SSE/DSH 宿主零改动。
- 生产代码：`packages/dsh-commander/src/client/useBoardMotion.ts`（DOM/WAAPI 编排）、
  `board-motion.ts`（纯计划/参数）、`BoardPage.tsx`（挂载）、`styles.ts`（飞层/目标槽/降级）。
- 未引入任务卡拖拽；未新增运行时依赖；未新增 API。
- 发布：`v0.2.45`，Release tarball 已安装到 Desktop profile，**需要用户手动重启 DSH 生效**（未自动重启）。

## 2. 原型参数 → 生产实现对照

| 参数 | 原型 | 生产实现 |
|---|---|---|
| 跨列时长 | 190 / 210 / 230 / 250ms；批量 200ms | `MOTION_TIMING.flight` + `flightDurationFor()`，完全一致 |
| 列内 FLIP | 160 / 190 / 210 / 240ms；批量 200ms | `MOTION_TIMING.flip` + `flipDurationFor()` |
| 进入 / 删除 | 180ms（延迟 40ms）/ 150ms | `MOTION_TIMING.enter/exit`，lite 120/100ms |
| 飞行缓动 | `cubic-bezier(0.65,0,0.35,1)` | `MOTION_EASING.flight`，WAAPI timing function |
| FLIP 缓动 | `cubic-bezier(0.2,0,0.2,1)` | `MOTION_EASING.flip` |
| 弧高 | `min(48px, 12px + 0.04*|dx|)`；首行 0 | `flightArcHeight()` + 列 body top |
| ghost 缩放 | 1 → 1.035 → 1 | 16 段 keyframe 的 `sin(πt)` 包络 |
| 飞行阴影 | 静态抬升，不逐帧动 | CSS `.dshc-board-flight-card` 静态阴影 |
| z-index | 排序 6 / 飞层 30 / ghost 100+ | CSS + inline，`isolation: isolate` |
| 源列补位 | 16ms/行，封顶 140ms | `fillDelayFor()` |
| 目标挤压 | +6ms 起始 | `fillDelayFor()` |
| 批量分波 | 6 张/波，220ms | `planBoardMotion()` + `MOTION_TIMING` |
| 快速连点 | latest-wins，140–200ms | `carried` + `retargetDurationFor()`；看门狗 `+480ms` |
| reduced-motion | 0ms 即时 | `resolveMotionMode()` |
| 低性能 | 120ms FLIP 无飞行 | `isLowPerformanceDevice()` → lite |
| >80 可见卡 | 本次精简 | `resolveMotionMode()` |
| 可见区 +80px | 只动可见区 | `nearBoard()` 过滤飞行/FLIP/进入/退场 |
| 拖拽 | 生产没有，原型不做 | 未引入 |

## 3. 改动文件

生产：
- `packages/dsh-commander/src/client/board-motion.ts`（新增，纯逻辑）
- `packages/dsh-commander/src/client/useBoardMotion.ts`（新增，DOM/WAAPI）
- `packages/dsh-commander/src/client/BoardPage.tsx`（挂载 ref / 飞层 / enabled）
- `packages/dsh-commander/src/client/styles.ts`（飞层、目标槽、排序抬升、落位、降级）
- `packages/dsh-commander/package.json`（0.2.44 → 0.2.45）

测试/文档：
- `tests/client/board-motion.test.ts`（新增，13 项）
- `tests/client/board-styles.test.ts`（+1 项动效样式断言）
- `tests/client/harness/board-motion.mjs`（新增，28 项）
- `tests/client/harness/run-harness.mjs`（加入动效 harness）
- `tests/client/harness/README.md`
- `prototype/board-motion/**`（方案/原型/截图，已入库）

## 4. 测试结果

环境：macOS 26.7.1 / Apple M1 / Node 22.22.2 / pnpm 11.22.0 / jsdom（可选依赖 /tmp/dshc-harness-modules）。

- `pnpm --filter dsh-commander typecheck`：PASS。
- `pnpm --filter dsh-commander test`：**833/833 PASS**。
  - 新增 `board-motion.test.ts` 13/13；覆盖参数表、降级分支、补位错峰、批量分波、latest-wins 重定向、排序抬升、54/120 卡 planner。
- `pnpm --filter dsh-commander build`：PASS（host/client/window）。
- `pnpm --filter dsh-commander build:native`：PASS（Rust release）。
- Client harness（`run-harness.mjs`）：
  - `board-motion.mjs`：**28/28 PASS**；
  - 全量 17 个脚本最终 PASS（smoke 51、board-card 13、board-motion 28、interact 260、settings-v4 43、bubble 6、quick 10、counts 34、board-panel 53、attention 64、approval-reject 5、peek-actions 12、expired-click 4、transcript-scroll 6、message-images 15、open-session-main 10、window-ball 7）。
  - 备注：全量首次运行 `peek-actions` 出现 2 项既有 peek 时序失败（approval direct allow）；单跑 12/12，随后全量 PASS。与看板动效改动无交互。

### 动效 harness 覆盖

- 跨列：1 个 ghost + 1 个目标槽；源列/目标列邻居 FLIP；落位后 ghost/目标槽清空；`data-motion-active` 复位。
- 列内排序：0 ghost、≥2 张 FLIP、恰好 1 张 `data-motion-sort`；顺序正确；动画结束清属性。
- 快速连点：每次更新最多 1 个 ghost；最终列正确；无残留 ghost/目标槽；同一任务 1 个 DOM 节点。
- reduced-motion：0 ghost、0 目标槽、`data-motion-mode=instant`、最终落位正确。
- 无残留 ghost / 隐藏卡断言。

## 5. 性能

| 测量 | 环境 | 结果 |
|---|---|---|
| `planBoardMotion` 54 卡 | Node 22.22.2 / Apple M1；200 次 | p50 **0.049ms** / p95 **0.096ms** |
| `planBoardMotion` 120 卡 | 同上 | p50 **0.104ms** / p95 **0.186ms** |
| Client 事务（jsdom） | jsdom + 固定 rect/WAAPI stub；n=24；多次运行 | p50 **1.58–2.19ms** / p95 **2.47–5.35ms** |

口径说明：
- planner 测量只包含纯计划（diff、分波、延迟、时长），不含 DOM。
- jsdom 事务测量取 `useLayoutEffect` 内 `data-motion-last-ms`：包含 DOM 测量、计划、ghost 克隆/挂载、WAAPI 创建；**不含真实 layout/paint/GPU**，不能代表 live FPS。
- 真实浏览器帧率需在 Desktop 重启后人工走查；目标：单次移动无 >50ms 长任务、60Hz 掉帧 ≤2 帧、p95 事务 JS < 8ms（桌面）/ < 12ms（低端机）。

## 6. 发布与安装

- 分支：`master`；功能 commit `f5c1511`，release commit `f020158`。
- tag：`v0.2.45`（annotated，解引用 `f020158`）；已推 `origin/master` 与 `origin/v0.2.45`。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.45
  - `dsh-commander-0.2.45-release.tgz` SHA `3941566dae15fc3053d2b0284860a6db72ffa1ea143d5298505811211181bae2`
  - `dsh-commander-shell-darwin-arm64` SHA `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`
  - `dsh-commander-shell-darwin-arm64.sha256`
- Desktop profile 安装版本：`dsh-commander@0.2.45`（Release tarball，非本地路径）。
- 安装后 SHA 与仓库构建逐项一致：
  - `lib/window.js` `f30ea968e8605a5c39fd3982adc0dc6739f65c93b365eb5473d38a3bc06aa711`
  - `lib/client.js` `1b60981ca74e9ea11b41f77a0736f32fb238bcaefc0ef8081e441b2ef2fd7bbd`
  - native shell `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`
- `plugin_manager` 返回 `application: restart-required`，`nextStep` 为提示用户重启；**没有自动重启**。
- 旧版备份：`/tmp/dsh-commander-before-v0.2.45-20261206-004110/dsh-commander`（0.2.44）。

## 7. 已知取舍

1. 抽屉打开 / 回收站 tab / 列宽拖拽时 `enabled=false`：先落位、不播动效。原因：飞层 z-index 30 不能压住抽屉（抽屉 z-index 6），也避免和 resize 互相测量。待验收「打开详情 → 标记已读 → 列内排序」因此发生在抽屉打开期间，live 看到的是关闭抽屉后的最终落位；同列排序动效由 harness 的 `same-column reorder` 和筛选触发的同列位移覆盖。
2. ghost 使用**当前目标节点**克隆：普通跨列时状态色/徽标立即切到目标状态；快速重定向时不会显示上一跳内容。
3. 删除/归档仍是原地抬升淡出，不飞向回收站。
4. 未做任务卡拖拽；生产当前没有拖拽。
5. 目标槽虚线是原型方案的一部分；批量排队中的槽位先留空、不提前画虚线。

## 8. 重启后人工验证步骤（由用户手动重启）

1. 手动重启 DSH（安装返回 `restart-required`；不自动重启）。
2. 打开「任务看板」，确认看板正常渲染、无 console 报错；在设置/插件页确认版本 `0.2.45`。
3. **跨列**：把一张「运行中」卡切到「待验收」（工具/人专用路由）。预期：卡抬升并沿弧线飞到目标槽，源列下方卡片上移补位，目标列下方卡片让位；落位时卡出现在新列，无闪烁。
4. **补位**：把「运行中」中间一张卡移到别的列。预期：卡离开后，下方卡片依次上移；目标列插入位置让位。
5. **列内排序**：在待验收列有 2+ 张卡时，改变同列顺序（例如用筛选让卡离开/回到该列，或 Host/测试数据更新 `createdAt` 顺序）。预期：同列卡从旧位置滑到新位置，被操作卡有抬升阴影；不闪。
6. **快速连点**：通过工具/测试连续快速改同一张卡的状态（目标列 A→B→C→A，间隔约 70ms）。预期：始终只有一张卡在飞，从当前位置改向新目标；最终落到最后状态，无卡卡死/残影。
7. **降级**：
   - 系统开启「减少动态效果」后刷新/重开看板：状态切换即时，无飞行/FLIP；
   - 若设备 `hardwareConcurrency <= 4` 或 `deviceMemory <= 4`：默认精简（120ms FLIP，无飞行）；
   - 单列卡很多、可见卡 >80：本次自动精简。
8. **依赖覆盖层**：悬停/打开依赖链时触发一次跨列，预期连线在动效期间淡出，落位后恢复并重新指向正确卡片。
9. **列宽拖拽**：拖动列宽时卡片不飞、不抖；松手后布局稳定。

## 9. 回退

- 旧包在 `/tmp/dsh-commander-before-v0.2.45-20261206-004110/dsh-commander`（0.2.44）。
- 如需回退：`plugin_manager remove_bundle dsh-commander`，再装回 0.2.44 的 Release tarball（或把备份目录放回 profile），重启 DSH。此回退步骤需用户确认后执行。
