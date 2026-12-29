# 优先级 P 级表达 + 去旗帜图标（v0.5.31 · 2026-12-29）

## 结论

- 优先级显示改为 P 级：`urgent → P0`、`high → P1`、`normal → P2`、`low → P3`，中英文界面统一；P0 最高。
- 优先级指标带 chip 去掉旗帜 SVG/图标，只保留纯文本 P0–P3；其它指标（时间/步数/tokens/上下文/verdict）的图标和 v0.5.29 居中 wrapper 未动。`data-priority` / `data-level` 仍为 `low/normal/high/urgent`，语义色由 data-level 保持：P0 红、P1 琥珀、P2/P3 中性。
- 版本 **0.5.31**；仅 Client 半改动；已发布并安装 desktop profile（application=restart-required，未自动重启 DSH）；生效方式：手动硬刷新（⌘R），必要时手动完全退出重开 DSH。

## 改动

- `packages/dsh-commander/src/client/locales.ts`：中英文 `board.priority.low/normal/high/urgent` 改为 P3/P2/P1/P0（中文 700–703 行；英文 1933–1936 行）。tooltip 自动变为 `优先级：P1` / `Priority: P1`；筛选、TaskModal 表单/菜单同源。
- `packages/dsh-commander/src/client/BoardPage.tsx`：`BoardMetricIcon` 的 kind 去掉 priority，删除旧旗帜路径；`BoardMetric.icon` 改为可选并仅在传入时渲染 `.dshc-card-metric-icon`；priority 指标调用移除 `icon={<BoardMetricIcon kind="priority" />}`（约 553–563 行）。`BoardMetric` 仅文本时由既有 `align-items:center` 居中。
- 未改 styles.ts：胶囊高度 20 / 圆角 6 / padding 0 3 / gap 3（窄卡 19/5）和语义色规则沿用 v0.5.30；v0.5.29 图标 wrapper（inline-flex 10×10/line-height:0/svg display:block）保留给其它指标。
- 测试：`board-metrics.test.ts` 新增 v0.5.31 纯文本/无 flag 断言；`card-layout.test.ts` 更新无 priority icon 断言；`locales.test.ts` 中英映射断言 P0–P3；`board-unified-card.mjs` 更新四档 P 级/tooltip、priority 无 SVG/wrapper、其它指标 wrapper 仍在；`interact.mjs` 中文界面断言 P2。

## 验证

- typecheck PASS；全量单测 **1350/1350**（在 clean worktree 基于本轮提交重跑；工作区出现并发 native dirty 文件，未纳入本轮且未触碰，详见风险）。
- build / verify-bundle PASS；client **1,310,239 B**，window **1,191,727 B**；native 未改。
- 全量 client harness **40 脚本 PASS**；37 份汇总 **1430/1430** checks；`board-unified-card` 34/34。
- Chrome 生产构建几何（6 卡夹具，暗/亮 × 252/220/196/164 卡宽）：**80/80 PASS**。每 case 10 项：无页面/卡片横向溢出、verdict 仍在指标带且无重复、review 指标 `25% | P1 | 5/5`、P 级映射正确、四档齐备（P0–P3）、priority 无 SVG/wrapper、其它指标 icon 仍在、priority 值盒中心与胶囊中心 `0.0px`。
- 1x 截图 priority 墨迹中心：6 个样本全部 `-0.5px`（1x 量化粒度 0.5px，允许 ±0.5px），`cssValueCenterDeltaPx` 全部 0.0；`evidence/priority-pixel-center.json`。
- 1440/1024 × 明暗截图无卡片横向溢出；1440 running 卡 281→258px（P2 不再折行），review 1440 仍 305px、1024 仍 331px；164–252 宽无溢出。
- 对照截图：`shots/priority-1440-light.png`、`priority-1440-dark.png`、`priority-1024-light.png`、`priority-1024-dark.png`（before = 已安装 v0.5.30 + 旧英文 High/Low/Normal/Urgent 夹具；after = 当前 v0.5.31 构建）。
- 完整前/后图：`shots/before-*` / `shots/after-*`；几何：`evidence/geometry-164-252.json`；摘要：`evidence/summary.json`。

## 发布记录

- 版本：0.5.31
- 实现提交：`a73039b5bb9d36249f3d4f889b243bc2d1dbc3a0`（`feat(board): 优先级改 P0–P3 纯文本，去掉旗帜图标 — v0.5.31`）；annotated tag：`v0.5.31`（tag object `80d8e27aab6eb802bb505a4d7375ef00a60c03fc` → `a73039b…`）；master 已 push。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.31>；三资产已上传并核对 digest（`evidence/gh-release-view.json`、`assets-sha256.txt`、`download-sha256.txt`）。
- tarball：`dsh-commander-0.5.31-release.tgz`，sha256 `d3532b4ff830cd313c60653553a6f149f9a6b53b64bc18da0b533883b17ca184`；`scripts.prepare` 已移除，version 0.5.31；由 clean worktree `a73039b` 构建，packed client sha256 `da28270768f5ec4eb88ffdebc3d64633e09d6ba0849867536319f8421cc15fd0`，packed host question-bridge 与已安装 v0.5.30 baseline 哈希一致（不含并发 dirty 改动，`evidence/package-check.txt`）。
- desktop profile：`plugin_manager install_bundle` 成功，installed `dsh-commander 0.5.31`、`application=restart-required`、`restartReason=unmanaged-plugin`；安装后 client/window/native 哈希与 clean 构建产物一致（`evidence/install-verify.txt`）。
- **未自动重启 DSH**；安装后需要用户手动硬刷新（⌘R），若仍加载旧 Client 再手动完全退出重开 DSH。

## 未验证 / 风险

- 未改 Host、状态机、路由、权限、DSH 宿主核心、native；未跑 Host e2e。
- 未在重启后的 live desktop 逐项点击验收；hover/focus/展开、触屏、FLIP、紧凑密度、空态实拍、多状态角标组合未额外截图验证。
- 工作区在验证期间出现并发 native dirty 改动（`approval-bridge.ts`、`question-bridge.ts`、`downstream-signal.ts`、`native-question.test.ts` 等，非本轮改动）；未触碰、未纳入本轮提交/构建；当前工作区全量测试因该并发未完成改动有 1 个 native-question 失败，因此本轮在基于本轮提交的 clean worktree 中重跑单测与构建，1350/1350 PASS、Release 构建不包含该并发改动。
- 1x 像素法允许 ±0.5px；P 级文案更短未引入布局风险。
