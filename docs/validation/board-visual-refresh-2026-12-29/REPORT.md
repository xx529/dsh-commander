# 任务看板视觉优化（v0.5.28 · 2026-12-29）

## 结论

- 第 4 轮 after 设计已落地到 dsh-commander 生产 Client；**Host / 状态机 / native 未改**。
- 版本 **0.5.28** 已发布并安装到 desktop profile（application=restart-required，未自动重启 DSH）；生效方式：先硬刷新（⌘R），若未加载新 Client 则手动 ⌘Q 重开 DSH。

## 用户反馈与落地

用户批准第 4 轮效果图（「就按这个来改动」）。落地内容：

- 标题 15/600/20、`text-wrap: balance`；需求/会话 12/500/18；卡片 padding 12、gap 6；顶栏统一 22px；底栏 padding-top 8；卡片圆角 10、控件/工作区 chip/Timeline 圆角 6。
- 标题下方 body 指标带：时间（时钟、中性）、步数（列表、蓝、只显示数字无“步”）、本轮 tokens（**三层堆叠令牌/硬币圆柱 SVG + `414k`**，琥珀，不用闪电、不走百分比）、上下文（圆环 + `%`，绿/琥珀/红按 50/80）、优先级（旗帜 + 低/普通/高/紧急，低/普通中性、高琥珀、紧急红）。胶囊高 20 / 圆角 6 / padding 0 3 / gap 3 / 图标 10 / 文本 10.5-500-16；背景 accent 7%、描边 accent 16% + border-l1、数字 accent 62% + label-primary；tabular-nums；窄卡 19/10.5。无数据的指标不渲染。
- tokens 口径：本轮累计 `runtime.roundTokens` 数量（如 414k），不是百分比；tooltip 精确值 + `runtime.contextWindowTokens`，不解析 tooltip。上下文仍为最近一次请求占用百分比，tooltip 保留精确值。
- 优先级从需求行右侧移到指标带（不重复）；默认隐藏第 1 轮、普通优先级、正常能力计数；底栏只留任务时间/待验收时间窗与“未选中能力”计数。
- 工作区胶囊恢复主题色（`--dshc-ws-bg/fg/bd` 淡底、文字、图标、描边）+ 3px 左轨；无工作区显示 `未关联工作区` 纯文本；未知工作区保持中性 + tooltip。
- 待验收：轮次切换与结论关键词合并到同一个 `dshc-review-panel`（浅底 3%、1px 10% 描边、8px 圆角、6×8 内边距、hairline 分隔）；保留 tone 图标/语义色、当前标记与右上 verdict。
- 工具栏：搜索框限宽 380px + 图标；筛选徽标仅激活时显示；禁用清空隐藏；空列文案 `暂无任务` 12px tertiary。

## 改动文件

- `packages/dsh-commander/src/client/BoardPage.tsx`：`BoardMetricIcon` / `BoardMetric` / `BoardCardMetrics`（约 393–566 行）；工作区无值文案（1882 行）；`<BoardCardMetrics>` 位于标题后、身份行前（2145 行）；review panel（2194 行）；footer 轮次/能力降噪（2342–2355 行）。
- `packages/dsh-commander/src/client/styles.ts`：v0.5.28 视觉规则段（3862 行起）——字阶、间距、指标带/胶囊、主题色工作区胶囊、review panel、工具栏与窄容器。
- `packages/dsh-commander/src/client/locales.ts`：zh/en 新增 `board.card.metricsLabel`、`durationHint`、`stepsHint`、`tokenHint`、`tokenHintWindow`、`unsetWorkspace`。
- `packages/dsh-commander/tests/client/board-metrics.test.ts`（新增 6 条）：新字阶、胶囊参数、语义色、review panel、窄容器、无数据/直接取 runtime 字段。
- `packages/dsh-commander/tests/client/card-layout.test.ts`、`board-workspace-tone.test.ts`：更新结构断言。
- Client harness：`board-unified-card`、`board-round-time`、`board-conclusion-tags`、`interact`、`board-panel` 更新为新指标/优先级/review panel 语义；`board-unified-card` 33/33。
- `docs/architecture/board-card-runtime-contract-patch.md` §5.3：同步 v0.5.28 展示口径。
- `packages/dsh-commander/package.json`：0.5.27 → 0.5.28；`CHANGELOG.md` 顶部新增 0.5.28。

## 验证（实读）

- `pnpm --filter dsh-commander typecheck`：**PASS**（`evidence/typecheck.log`）。
- 全量单测：**1347/1347 PASS**（`evidence/test.log`）。
- `pnpm --filter dsh-commander build`：**PASS**；`build:native`：**PASS**（native 哈希未变）。
- `verify-bundle`：**PASS**，client 1,309,861 B（`evidence/verify-bundle.json`）。
- 产物：client `7d34d975…f938`、window `7f824ebc…bd70`、native `ad975b38…7e05`（`evidence/built-sha256.txt`）。
- 全量 client harness：**40 脚本全 PASS**；可汇总的 37 份 **1429/1429 checks**（`evidence/harness.log`）。
- 真实 Chrome 生产构建几何（暗/亮 × 252/220/196/164 卡宽，10 卡统一夹具）：**40/40 PASS**，无页面/卡片横向溢出，运行中卡五项指标、review panel、全部卡优先级均通过（`evidence/geometry.log`、`geometry.json`）。
- 1440/1024 截图几何：无卡片横向越界；1440 卡高约 178/178/258/178/305/178，1024 约 195/195/280/195/357/195（`evidence/screenshot-geometry.json`）。
- 截图：`shots/compare-{light,dark}-{1440,1024}.png`；`shots/after-*` 为 v0.5.28 当前 `lib/client.js` 真实渲染；`shots/before-*` 沿用 v0.5.27 同夹具旧构建。
- 真实组件夹具：`fixture.mjs` 用真实 `lib/client.js` + 6 卡 / 5 列数据；截图用真实 Chrome 临时 profile，无 live DSH。

## 刻意未改 / 未验证 / 风险

- 未改 Host、状态机、路由、权限、DSH 宿主核心、native；无 DDL。
- 未跑 Host e2e（本轮仅 Client 展示改动，Host/工具/派发逻辑未触碰）；未在重启后的 live desktop 页面逐项点击验收（遵守不自动重启）。
- 静态视觉/几何已覆盖 1440、1024、164–252 卡宽与明暗主题；hover/focus/展开、触屏、FLIP 动画、筛选展开、紧凑密度实拍、空态实拍、未读/待确认/继续派发/排队中/owner 组合、未知工作区未做额外截图验证。
- 底栏时间保留现有“今日/→”本地化格式，未改时间语义；卡片高度增加（可读性换密度）。
- 正常能力计数默认隐藏后，完整能力数据仍留在任务 state / 详情；没有删数据字段。

## 发布记录

- 版本：0.5.28
- 实现提交：`9585b5251cba2dc6bbcfb54eba1f7cfa6de7802f`（`feat(board): 任务看板视觉优化 — v0.5.28`）；发布后文档提交：`420931a`。
- annotated tag：`v0.5.28`（tag object `9b7eba4a0674d4a7bc453bf16174bbbcd588e915` → `9585b52…`，已 push master + tag，`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.28>，三个资产已上传并核对 digest（`evidence/gh-release-view.json`、`assets-sha256.txt`、`download-sha256.txt`）。
- tarball：`dsh-commander-0.5.28-release.tgz`，sha256 `81782cd2957c5772ab8069d571981355327f13a9b9326b6adeaa1f1274f44d7c`；`scripts.prepare` 已移除，version 0.5.28（`evidence/package-check.txt`）。
- desktop profile：`plugin_manager install_bundle` 成功，installed `dsh-commander 0.5.28`、`application=restart-required`、`restartReason=unmanaged-plugin`；安装后的 client/window/native 哈希与构建产物一致（`evidence/install-verify.txt`）。
- **未自动重启 DSH**；安装后需要用户手动硬刷新（⌘R），若仍加载旧 Client 再手动完全退出重开 DSH。
