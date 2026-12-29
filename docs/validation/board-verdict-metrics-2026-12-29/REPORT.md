# 待验收证据 chip 移入指标带 + 优先级英文显示（v0.5.30 · 2026-12-29）

## 结论

- 待验收卡的证据统计 verdict（`✓ 5/5`、缺证据、部分交付等现有状态与语义色）已从顶行右上角 flags 移到标题下 `BoardCardMetrics` 指标带；顶行和 review panel 不再重复显示。review panel 继续保留轮次切换与结论关键词。
- 优先级显示文案在中英文界面统一改为 `Low / Normal / High / Urgent`；内部枚举、排序/筛选语义、图标、语义色、胶囊尺寸/对齐/布局不变。
- 版本 **0.5.30**；仅 Client 半改动；已发布并安装 desktop profile（application=restart-required，未自动重启 DSH）；生效方式：手动硬刷新（⌘R），必要时手动完全退出重开 DSH。

## 改动

- `packages/dsh-commander/src/client/BoardPage.tsx`：`BoardCardMetrics` 增加 `verdict` / `onVerdictClick`（469–477 行）；在指标带渲染 `.dshc-card-metric.dshc-concl-verdict`（约 562–578 行），保留原生 button、`data-tone`、`data-metric="verdict"`、aria-label、点击/键盘开详情；移除 `cardBadges` 的 conclusion 分支；卡片调用处传 `verdict={conclusion}` 与 `onVerdictClick`（2154–2155 行）。
- `packages/dsh-commander/src/client/styles.ts`：新增 `.dshc-card-metric.dshc-concl-verdict` 指标胶囊覆盖（4002–4018 行：accent 取 `--dshc-concl-tone`、10.5px/16px/500、gap 3、hover 12% 底/32% 边、文本 62% tone + label-primary）；复用现有 `.dshc-card-metric-icon` 居中 wrapper 与 v0.5.29 `svg display:block`。
- `packages/dsh-commander/src/client/locales.ts`：中文 `board.priority.low/normal/high/urgent` 改为 `Low/Normal/High/Urgent`（700–703 行）；英文原本已是同值（1933–1936 行）。`board.card.priorityHint` 仍为「优先级：{priority}」/「Priority: {priority}」。
- 测试：`board-metrics.test.ts` 新增 v0.5.30 verdict 迁移/样式断言（78 行）；`board-styles.test.ts` 更新 verdict 指标样式断言；`locales.test.ts` 断言中英四档英文映射；`board-unified-card.mjs` 更新 flags 计数、verdict 位置、英文优先级、owner 计数；`board-conclusion-tags.mjs` 更新 verdict 位置断言；`interact.mjs` 中文界面断言 `Normal`。
- 新增 `docs/validation/board-verdict-metrics-2026-12-29/`：真实构建夹具、before/after 截图、Chrome 几何、证据。

## 验证（实读）

- typecheck PASS；全量单测 **1349/1349**。
- build / verify-bundle PASS；client **1,310,807 B**，window **1,192,165 B**；native 未改。
- 全量 client harness **40 脚本 PASS**；37 份汇总 **1430/1430** checks；`board-unified-card` 34/34。
- Chrome 几何（真实构建、暗/亮 × 252/220/196/164 卡宽，6 卡夹具）：**48/48 PASS**；每个 case 检查无页面/卡片横向溢出、verdict 仅在 `.dshc-card-metrics`、顶行/review panel 无 verdict、review 指标为 `25% | High | 5/5`、所有优先级均为英文。
- 1440/1024 明暗截图：无卡片横向溢出；after 1024 review 卡高度由 357 → 331px（verdict 移出顶行后少一行 flags）。
- 对照截图：`shots/verdict-1440-light.png`、`verdict-1440-dark.png`、`verdict-1024-light.png`、`verdict-1024-dark.png`（before = 已安装 v0.5.29 client，after = 当前 v0.5.30 构建；同一 6 卡夹具；before 的翻译函数沿用当前英文优先级，因此 before 也能对照英文标签）。
- 完整前后图：`shots/before-*` / `shots/after-*`；几何：`evidence/geometry-164-252.json`；摘要：`evidence/summary.json`。

## 发布记录

- 版本：0.5.30
- 实现提交：`9c0314eed71df180291c4ceadbfa661eccec74ef`（`feat(board): 待验收证据 chip 移入指标带 + 优先级英文显示 — v0.5.30`）；annotated tag：`v0.5.30`（tag object `eebc9118486a897f27edf7c8ce08b08093593f7e` → `9c0314e…`）；master 已 push。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.30>；三资产已上传并核对 digest（`evidence/gh-release-view.json`、`assets-sha256.txt`、`download-sha256.txt`）。
- tarball：`dsh-commander-0.5.30-release.tgz`，sha256 `ce03dc70ee23e67bb11ba5d7002f668e7a4345e07ed5e4b62c2fbab6a30d1374`；`scripts.prepare` 已移除，version 0.5.30（`evidence/package-check.txt`）。
- desktop profile：`plugin_manager install_bundle` 成功，installed `dsh-commander 0.5.30`、`application=restart-required`、`restartReason=unmanaged-plugin`；安装后 client/window/native 哈希与构建产物一致（`evidence/install-verify.txt`）。
- **未自动重启 DSH**；安装后需要用户手动硬刷新（⌘R），若仍加载旧 Client 再手动完全退出重开 DSH。

## 未验证 / 风险

- 未改 Host、状态机、路由、权限、DSH 宿主核心、native；未跑 Host e2e（本轮仅 Client 展示改动）。
- 未在重启后的 live desktop 逐项点击验收；hover/focus/展开、触屏、FLIP、紧凑密度、空态实拍、多状态角标组合未额外截图验证。
- 英文优先级变长后使用 nowrap 胶囊；164–252px 几何已覆盖，不换行错位、不溢出；更极端长 locale/自定义工作区名未验证。
- 1x 截图像素对齐沿用 v0.5.29 结论（允许 ±0.5px）；本轮未改图标对齐实现。
