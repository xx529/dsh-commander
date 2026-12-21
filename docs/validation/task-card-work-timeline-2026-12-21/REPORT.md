# 任务卡 C「进度徽章」：工作会话 Timeline 接入与 v0.4.8 发布

- 任务：`task_mxwrbd8s364535`（第 2 轮；用户拍板方案 **C · 进度徽章**）
- 日期：2026-12-21
- 版本：`0.4.8`
- 代码提交：`481a1dd feat: 任务卡 C 进度徽章接入工作会话 Timeline（task_mxwrbd8s364535）`
- 版本提交：`b3395fc chore: release v0.4.8`
- tag：`v0.4.8`（annotated tag `5dea8a8f20fbbd5cbeceb8640e95a4dec6428640` → `b3395fc`）
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.4.8

## 1. 用户拍板规则的实现结果

| 规则 | 实现 |
|---|---|
| 只有任务状态 `running` / `blocked` 的任务卡显示 Timeline | Host 在 `buildTaskView` 与投影读取器按 `showsWorkTimeline(status)` 双重 gate；Client `workTimelineForCard` 再按同一白名单 gate。`queued` 即使在运行中列、即使快照带旧字段，也不渲染。 |
| `draft` / `proposed` / `queued` / `review` / `done` / `cancelled` / `archived` 不显示且不占位 | Client 在 detailed 卡分支按条件渲染：`undefined` 时没有 DOM，没有 margin/padding 占位。`cancelled` / `archived` 已在回收站，不进入活跃卡；仍由纯函数白名单覆盖。 |
| 整数百分比：未完成封顶 99，整树 done 才 100 | `workTimelinePercent()`：clamp 后 `toFixed(0)` 四舍五入，`progress < 1` 先封顶 99；`progress=1` 才 100。Host 未完成进度同样封顶 0.9999。 |
| 插件未开启 / 无数据 / 空树 / 仅 retired / 全 pending 且 0% → 整块省略 | 插件未注册 → `values` 无 `timeline` → undefined；`error` / `activeTreeId` 缺失/失效 / 空树 → undefined；仅 retired → measure 无节点 → undefined；全 pending 且 0% → Client `workTimelineShouldRender=false`。Host 在 `buildTaskView` 也会丢掉该字段，不输出半截数据。 |
| active 但 0% → 显示 0% + 当前阶段 | 纯函数/harness 覆盖：0% 仍保留，闭徽章显示当前 active 叶阶段。 |
| 51px 紧凑密度不显示 | 紧凑卡分支不渲染；`workTimelineForCard({compact:true})` 返回 undefined；密度切到紧凑时已打开浮层自动关闭，切回详细卡恢复。 |
| attach/复用会话按工作会话 Timeline 显示 | 读取 `task.primarySessionId` 对应的 Session，不看旧轮 assignments；同会话多个 running/blocked 任务会显示同一棵树。 |
| timeline 为会话级，不回退旧轮 assignments | 没有读 task 的审计 `timeline` 表，也没有按 round 切换。 |

## 2. 数据链路与派生

- Host：`src/host/work-timeline.ts` 从 `ctx.get('sessionProjections')` 调用 `getProjections(liveSession, ['timeline'])`（兼容旧 `snapshot()`），取 `values.timeline`；要求 `activeTreeId` 命中 `trees[]`，校验 `error` 与任务/权重形状，然后按 DSH Timeline `measureAll` 同口径重算：
  - sibling 权重按 `timeShare / max(timeShare)` 归一；叶 done → 1，否则 `done[0]/done[1]`；
  - 组状态聚合 done / active / blocked / paused / pending；非 done 进度封顶 0.9999；
  - `parts` 输出 done / active / pending / blocked（paused 的余量归 pending，与 DSH 原生一致）；
  - `stages` 输出非 retired 顶层阶段；父子树时 `children` 递归带出子任务；
  - `planTitle = tree.title`；`updatedAt = max(tree.createdAt, tree.lastTaskUpdate, 任务 updatedAt)`；
  - `stages` 中不返回 retired；measure 也忽略 retired。
- 非 live 的 blocked：用 `sessionQuery.listSessions()` 取 SessionHeader，再 `getProjectionsFromCache(header, ['timeline'])` 零 I/O 读持久投影缓存；缓存缺失就省略，不解析会话日志。
- 快照：`SnapshotDeps.workTimeline(task)` 并行读取 running/blocked 且 `primarySessionId` 非空的任务，`buildTaskView` 只接受白名单状态与可渲染结果。`GET /commander/state` 与 SSE `task.updated` 同一构造器。
- SSE：监听 `session/event` 的 `plugin:timeline/*`，合并当前 tick 后重推受影响主会话的 running/blocked 任务；另在状态/任务变更的异步路径里 await 读取器（含缓存兜底）再发 `task.updated`。
- Client：`TaskWorkTimeline.tsx` 的 `WorkTimelineBadge` / `WorkTimelinePopover`；`BoardPage` 持唯一 `workTimelineOpen`（taskId + 真实 button 锚点），浮层渲染在 BoardPage 根层（列滚动容器之外，fixed，364px，`max-width: calc(100vw - 24px)`，上下翻转 + 左右夹取）。Esc / 关闭按钮把焦点还给触发器，点外关闭。状态离开白名单、被筛选、切紧凑、开抽屉、task.updated 删除字段时浮层立即卸载。
- CSS：新增 `dshc-wtl-*` 全部走 DSH 语义令牌（无硬编码主题 hex）；容器查询按卡片内容宽 200px / 166px 依次收起当前前缀、品牌字与微进度条；含 reduced-motion 降级。

## 3. 文件

主要新增：`src/host/work-timeline.ts`、`src/client/TaskWorkTimeline.tsx`、`src/client/work-timeline.ts`。
主要修改：`src/host/api/state.ts`、`src/host/api/server.ts`、`src/host/api/routes/handlers.ts`、`src/host/index.ts`、`src/host/dsh-types.ts`、`src/client/BoardPage.tsx`、`src/client/types.ts`、`src/client/locales.ts`（zh/en 同改）、`src/client/styles.ts`、`docs/architecture/implementation-plan.md`。

测试新增：`tests/unit/work-timeline.test.ts`（10）、`tests/integration/work-timeline-host.test.ts`（2）、`tests/client/work-timeline.test.ts`（6）、`tests/client/work-timeline-styles.test.ts`（4）、`tests/client/harness/board-work-timeline.mjs`（33 checks）；`run-harness.mjs` 已加入新脚本。

## 4. 验证结果（2026-12-21）

- `pnpm --filter dsh-commander typecheck`：PASS（Host + Client）。
- `pnpm --filter dsh-commander test`：**1213/1213 PASS**（首跑遇到 `session-content.test.ts` 时间预算断言偶发，单文件复跑 10/10，全量复跑 1213/1213）。
- `pnpm --filter dsh-commander build`：PASS；`build:native`：PASS。
- `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander`：`ok: true`，无 bundled React，size 1101577。
- 新 harness `board-work-timeline.mjs`：**33/33 PASS**。覆盖：状态白名单（queued/review/done/draft/proposed 带旧字段也不显示）、75% 闭徽章、浮层位于列容器之外、4 阶段 + 当前 note + 四色图例、点击不打开详情、Esc/点外/关闭按钮/焦点归还、running→review 后徽章与浮层即时消失、全 pending 0% 省略、active 0% 显示、紧凑密度隐藏与恢复、CSS 容器查询与语义令牌。
- 全量 client harness：32 个脚本中 31 通过；唯一失败为 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274）。**同一失败在安装前的 live v0.4.7 旧 client 上原样复现**（273/274），不是本轮引入。
- 生产 CSS 截图（真实 `lib/client.js` + jsdom 导出 HTML，独立 Chrome 渲染）：暗/亮主题、252 / 196 / 164 宽；见 `evidence/open-252-dark.png`、`open-252-light.png`、`open-196-dark.png`、`open-164-dark.png`、`closed-252-dark.png`、`closed-164-dark.png`。196 保留品牌字+微条，164 隐藏品牌字+微条、保留百分比与当前阶段。

## 5. 发布与安装

- GitHub Release `v0.4.8` 已发布，资产：`dsh-commander-0.4.8-release.tgz`（3,114,481 bytes，110 files，`scripts.prepare` 已移除）、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`。
- 回下载核对：tarball SHA256 **`51116d1e52f891cbaac6a87a41605d0d184e3cc63ad8f4e40fee78e4949b2aab`**；与上传前一致，tarball 内三产物与仓库构建 SHA 逐项一致。
- 三产物 SHA256：
  - `lib/client.js` `775ff6af4f754e90965fe2590da4809f700c29f57f223c7e151cc05f59721d43`
  - `lib/window.js` `8afe38b1a8c5e4df4a4eba8d93396a98e632f2dbb598d4996c40a57e4e53983b`
  - `native/dist/darwin-arm64/dsh-commander-shell` `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`
- 安装到 `~/.dsh/profiles/desktop/node_modules/dsh-commander`：`plugin_manager remove_bundle dsh-commander` → `install_bundle` GitHub Release tarball；结果 `0.4.8`，旧包备份 `/tmp/dsh-commander-before-0.4.8-20261221-1705/dsh-commander`。安装副本三产物 SHA 与仓库/回下载 tarball 全部 MATCH。
- 安装返回 `restart-required`（`unmanaged-plugin`），但当前 Host **同一进程已热重载**：`/commander/health.timeline.applyStartedAt=17:07:24`（`processStartedAt=10:30:00`，见 `evidence/live-health.json`），`/commander/state` 已出现新字段。**无需现在手动重启即可生效；未自动重启 DSH、未创建定时任务、未杀 DSH 进程。**

## 6. live 真实任务验证（desktop profile，50123）

- 17:08:13 快照（`evidence/live-state.json`，已脱敏只保留 task 状态与 workTimeline）：
  - `task_mxwzgi3h64d889` running：progress **0.8571428571428571 → 86%**，7 stages（6 done + 1 active），`planTitle=DSH 钉钉 IM connector 开源实现调研`；
  - `task_mxwrbd8s364535`（本任务）running：progress **0.7692307692307693 → 77%**，4 stages（17:08 为 3 done + 1 pending；17:12 更新后第 4 阶段 active），`planTitle=任务卡 Timeline 进度徽章实现与发布`；
  - `task_mxx0l4kubd388e` review：无 workTimeline；`task_mxwr49a975de9e` draft：无 workTimeline。
- 17:12 通过 live SSE 订阅 + 一次 Timeline 任务备注更新，收到 `task.updated` 帧（rev 177 等），`workTimeline.updatedAt` 从 `1797844298125` 变为 `1797844342787`、当前阶段 active；见 `evidence/live-sse-evidence.json`。旧状态帧与新状态帧的先后说明：session/event 广播有短暂旧投影帧，随后正确帧到达，最终 UI 收敛。
- 17:13 用独立 Chrome context 打开 live 壳面板 URL（`?panel=1&role=panel`，使用当前壳 token，不输出 token），切到看板：
  - 截图 `evidence/live-board-running-77.png`：`task_mxwrbd8s364535` 卡显示 **77%** 徽章（当前阶段「发版并安装 desktop live」）；其他 review/draft 卡无 Timeline 徽章；
  - 点击真实徽章截图 `evidence/live-board-popover-77.png`：浮层显示计划标题、77%、`3 / 4 阶段已完成`、四段图例（已完成 77% / 进行中 23%）、4 个阶段与当前备注「v0.4.8 已发版并安装 desktop；live 验证进行中。」、`来自工作会话 Timeline`、更新时间 12-21 17:12；`data-ready=true`、`data-placement=bottom`、焦点在关闭按钮、`inColumn=false`。
- live 鉴权回归：上一轮 `/tmp/dshc-r2-live-check.mjs` 9/9 PASS（`evidence/live-auth-regression.json`）。
- 17:17 将本任务 Timeline 4 个阶段全部置 done 后，live `/commander/state` rev 315 的 `task_mxwrbd8s364535.workTimeline` 变为 `progress=1, status=done`、4 个 stage 全 done（`evidence/live-state-complete.json`）。此前 `task_mxwzgi3h64d889` 从 running（17:08 带 86% workTimeline）进入 review 后，17:13 live 看板截图中已不再显示 Timeline 徽章。

- 当前 live 没有 blocked 任务，未人为改用户任务状态；blocked 分支由 Host 集成测试（blocked 任务带 workTimeline、review/queued/done/draft/proposed 不带）与 Client harness 的合成 blocked 卡覆盖。嵌套父子树由 Host 派生单测与 Client 纯逻辑测试覆盖（浮层缩进列表）。
- `task_mxwpeduhfc56c6` 未作为当前运行卡使用。

## 7. 验收清单

1. 打开当前桌面端看板（若页面未刷新，按需刷新一次让新 Client bundle 生效），确认 running 卡（例如本任务）有「Timeline … %」徽章，review / draft / done 等卡没有徽章且无空占位。
2. 点徽章：确认计划标题、整数百分比、四段图例、阶段与当前备注；Esc/点外/关闭按钮关闭并归还焦点（Esc/关闭按钮）。
3. 切紧凑密度：徽章消失；切回详细：恢复。窄列 196/164 宽度可对照 `evidence/` 中截图。
4. 等本任务从 running 进入 review（或手动移动任一 running→review）后：徽章与浮层消失。
5. 若想验证 blocked：将任一有工作会话 Timeline 的 running 任务暂停/标记受阻，确认显示；该分支已在集成/harness 中构造覆盖。

## 8. 已知限制

- Timeline 只在 `sessionProjections` 有 `timeline` 投影时可用；未启用插件 / 未建立计划树 / 投影缓存未命中 → 按降级规则省略，不读日志。
- 仅选 `activeTreeId` 的树，不展示非活动树或旧轮 assignments。
- `workTimeline.updatedAt` 是树内最大更新时间，不是 Host 拉取时刻；没有额外 `asOfSeq` 字段。
- 空阶段/全 retired/全 pending 0% 在 Host 侧不输出字段；Client 仍保留 `workTimelineShouldRender` 兜底旧 Host。
