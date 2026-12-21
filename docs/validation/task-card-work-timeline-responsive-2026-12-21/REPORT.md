# Timeline 进度徽章响应式布局修复（第 3 轮）与 v0.4.9 发布

- 任务：`task_mxwrbd8s364535`
- 日期：2026-12-21
- 版本：`0.4.9`
- 代码提交：`0e4b5bf fix: 修复 Timeline 进度徽章窄宽泳道响应式布局（task_mxwrbd8s364535）`
- 版本提交：`982a04a chore: release v0.4.9`
- tag：`v0.4.9`（annotated tag `b6394b938156b87be9198455f1cd01e5380cd1c5` → `982a04a`）
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.4.9

## 1. 用户反馈与根因

用户反馈（附截图）：

1. 窄泳道时进度条消失；
2. 宽泳道时百分比没有统一右对齐，进度条仍然很短、右边大片空白。

v0.4.8 实际 CSS 根因（用 Chrome CDP 在 live 量得，`evidence/live-layout-metrics.json`）：

| 场景 | 卡片宽 | 徽章宽 | top 行宽 | bar | 右侧空白 |
|---|---:|---:|---:|---|---:|
| 修复前 live 1100 视口（本任务卡） | 188px | 162px | 148px | `display:none`，0px | — |
| 修复前 live 2000 视口（本任务卡） | 368px | 342px | 324px | 100px（`max-width:100px`） | 109.2px |
| 修复后 live 1100 视口（本任务卡 71%） | 188px | 162px | 148px | 77.7px，`display:flex` | 0px |
| 修复后 live 1440 视口（本任务卡 71%） | 256px | 230px | 212px | 84.9px，`display:flex` | 0px |
| 修复后 live 2000 视口（本任务卡 71%） | 368px | 342px | 324px | 196.9px，`display:flex` | 0px |

窄卡根因：`@container card (max-width:166px) .dshc-wtl-top .dshc-wtl-bar { display:none; }`，同时 `.dshc-wtl-pct { margin-left:auto }`，导致只剩图标 + 百分比 + 箭头。宽卡根因：`.dshc-wtl-top .dshc-wtl-bar { max-width:100px }` 截断了弹性进度条，`flex` 无法铺满。

## 2. 修复内容

改动集中在 `packages/dsh-commander/src/client/styles.ts`（Client CSS；无 Host/契约改动）：

- 进度条：`.dshc-wtl-bar { flex: 1 1 0; width: auto; min-width: 24px; }`，移除 top 行 `max-width:100px`；`@container card (max-width:166px)` 不再 `display:none` 进度条。
- top 行：`.dshc-wtl-top { width:100%; gap:6px; }`，直接子项（品牌 / bar / 百分比 / 箭头）统一 gap；bar 去掉左右 margin。窄卡统一为 5px（≤200） / 4px（≤166）。
- 百分比：`.dshc-wtl-pct { justify-content:flex-end; min-width:32px; font-variant-numeric:tabular-nums; }`；`.dshc-wtl-pct strong { width:3ch; text-align:right; display:inline-block; }`，0/20/75/100% 数值和 `%` 右缘位置固定；窄卡字号 12px、min-width 30px。
- 优先级：`@container card (max-width:200px)` 隐藏 `.dshc-wtl-focus-prefix`（「当前」）和 `.dshc-wtl-brand-word`（Timeline 品牌字）；`@container card (max-width:166px)` 仅收紧间距/字号/内边距。图标、进度条、百分比、当前阶段、展开箭头始终保留；当前阶段标题继续 ellipsis。
- 浮层：`.dshc-wtl-bar[data-size='lg'] { flex:none; }` 在 block 上下文仍 `width:auto` 填满 334px 内容宽；DOM、浮层内容、交互、状态白名单、紧凑密度逻辑全部不变。

**设计取舍**：窄卡优先保进度条与百分比，196/164/162 卡会收起 Timeline 品牌字（保留图标）；252 卡及以上仍显示 Timeline 字。这是为了在 162px 最窄卡上给进度条保留约 51.7px，而不是回到只有 24px 的最小值。

## 3. 测试与断言

- `pnpm --filter dsh-commander typecheck`：PASS（Host + Client）。
- `pnpm --filter dsh-commander test`：**1213/1213 PASS**。
- `pnpm --filter dsh-commander build`：PASS；`build:native`：PASS。
- `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander`：`ok: true`，无 bundled React，size `1101690`。
- `board-work-timeline.mjs`（真实 `lib/client.js` + jsdom）：**33/33 PASS**（白名单、浮层、交互、状态切换、紧凑密度、语义令牌等回归；新增 CSS 断言确认无 100px 上限、无 `display:none` 进度条、3ch 右对齐）。
- 新增 `board-work-timeline-responsive.mjs`（无头 Chrome CDP 真实布局）：**82/82 PASS**。场景：列宽 180 / 182 / 214 / 270 / 2000 视口（卡 162 / 164 / 196 / 252 / 368px），暗/亮各一套。关键断言：
  - 每张卡进度条 `display:flex`、height=3、width≥24；最窄卡 162px 实测 51.7px（≥40）；164px 卡 53.7px；196px 卡 79.3px；252px 卡 80.9px；368px 卡 193.3px（fixture）。
  - 徽章宽度 == 卡片内容宽（满行）；top 行最后一项贴右，slack 0.00；品牌→bar、bar→pct、pct→箭头 gap 统一为 6/5/4px。
  - 同一列 0 / 20 / 75 / 100% 四张卡：`pct.right` spread 0.000，`strong.right` spread 0.000，strong 宽度固定 25.3px（窄 24.3px），`text-align:right`，不折行。
  - 宽卡 bar 193.3px > 252 卡 80.9px + 50px，证明随可用宽度增长，不是固定上限。
  - 浮层大进度条仍为 334px（等于浮层内容宽 334px，popover 364px）。
  - 窄卡 Timeline 品牌字隐藏但图标保留；252/wide 品牌字可见。
- 全量 client harness（含新脚本，共 33 个）：32 个通过；唯一失败仍是 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274），上一轮已确认在 v0.4.7 旧 client 上原样复现的既有失败，与本轮无关。
- 截图证据（`evidence/`）：
  - 修复前 live：`before-live-narrow-1100.png`（bar 消失）、`before-live-wide-2000.png`（bar 100px + 右侧空白）。
  - 修复后 live 71%：`after-live-narrow-1100.png`、`after-live-mid-1440.png`、`after-live-wide-2000.png`、`after-live-popover-1100.png`。
  - 生产 CSS 响应式 fixture 暗/亮：`responsive-min180-{dark,light}.png`、`responsive-w164-dark.png`、`responsive-w196-{dark,light}.png`、`responsive-w252-{dark,light}.png`、`responsive-wide-{dark,light}.png`、`responsive-open-dark.png`；原始断言数据 `responsive-result.json`。

## 4. 发布与安装

- GitHub Release `v0.4.9` 三资产：`dsh-commander-0.4.9-release.tgz`（3,114,682 bytes，110 files，`scripts.prepare` 已移除）、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`。
- tarball SHA256：`d25f17576399016188a3c6c7f2a499204281e0bedb7613f4fade342295dc2867`；回下载与上传前一致。
- 三产物 SHA256（仓库=安装副本=tarball）：
  - `lib/client.js` `0750185401039b6345548d273571f6efa1af00dadc10f18c8c8dcb960b881c5c`
  - `lib/window.js` `8f48cec0e4435b6db43de3773ff28972802ca80b53a622080c24cf5176b74811`
  - `native/dist/darwin-arm64/dsh-commander-shell` `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`
- 安装：先备份旧 v0.4.8 包到 `/tmp/dsh-commander-before-0.4.9-20261221-1743/dsh-commander`，再 `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.9/dsh-commander-0.4.9-release.tgz`；安装版本 `0.4.9`，三产物 SHA 全部 MATCH。
- 安装返回 `restart-required`（`unmanaged-plugin`），但当前 Host **同一进程已热重载**：health `timeline.applyStartedAt=17:43:24`，`processStartedAt=17:19:36`（见 `evidence/live-health-after-install.json`）；live state 出现新 Client 布局（见下）。**未自动重启 DSH、未创建定时任务、未杀 DSH 进程。**

### HMR 对当前会话的影响（重要）

- v0.4.8 安装时 HMR 重载曾使当前指挥官会话的工具域暂时关闭，用户手动重启 DSH 后恢复。
- 本轮仍通过仓库规定的插件安装（remove + install）触发了同一 Host 进程的热重载（`applyStartedAt=17:43:24`，进程启动时间仍是 17:19:36）；未做自动重启。本次重载后我们的 live 验证/工具调用正常，但**若你当前桌面会话仍出现工具域暂时关闭，手动重启一次 DSH 即可恢复**；若桌面窗口仍显示旧样式，硬刷新一次页面即可。两者都不影响安装包已落盘与 live 版本号。

## 5. live 验证

- 17:43 安装完成后 live state 含本任务 `task_mxwrbd8s364535` running，`workTimeline` 为 0% active（4 stages）；`task_mxx36rqj90969e` 当时为 draft（无 workTimeline），`task_mxwr49a975de9e` 为 draft（无 workTimeline）。随后（17:44 截图前）`task_mxx36rqj90969e` 转为 running 0%（5 stages）；17:47 看板显示待派发 1 / 运行中 2 / 待验收 0 / 已验收 0。
- 17:44/17:47 live 真实看板截图：
  - 1100 视口（卡 188px）：running 卡 0% 和 71% 均显示 `display:flex` 进度条 77.7px；修复前同一视口本任务卡 bar `display:none`。
  - 1440 视口（卡 256px）：进度条 84.9px；2000 视口（卡 368px）：进度条 196.9px、top 行右侧空白 0px；修复前同一 2000 视口 bar 100px、右侧空白 109.2px。
  - 本任务 `task_mxwrbd8s364535` 的 Timeline 在 17:47 为 71% active（4 stages：3 done + 1 active），真实 live 徽章显示 71% + 进度条 + 当前阶段；点击后浮层仍显示计划标题、71%、3/4、图例、4 阶段与 note，`data-ready=true`、`placement=top`、`active=dshc-wtl-pop-close`、`inColumn=false`。浮层截图 `after-live-popover-1100.png`。
  - 完整 live 指标与脱敏状态见 `evidence/live-layout-metrics.json`、`evidence/live-state-after-install.json`、`evidence/live-health-after-install.json`。
- 鉴权回归：`/tmp/dshc-r2-live-check.mjs` 9/9 PASS（`evidence/live-auth-regression.json`）。
- **关于用户提到的 blocked 示例卡 `task_mxx2gquk6a3149`**：本轮只读查询（17:27 起）发现它已被用户取消：SQLite 审计显示 17:25:57 用户暂停为 blocked，17:26:37 `actor=user` 取消为 `cancelled`；本轮未修改/恢复其状态，也未动任何任务状态。当前 live 看板没有 blocked 卡（受阻列 0）；因此 live 截图使用真实 running 卡，blocked 20% 的宽度表现由生产 fixture `responsive-w*-*.png` 中的 `layout-blocked-20`（blocked 列、20%、2/4 阶段、暗亮两套）与既有 Host/Client 集成测试覆盖。审计摘要见 `evidence/blocked-example-status.json`。
- live 当前 17:47 state：`task_mxx36rqj90969e` running 0%（5 stages）、`task_mxwrbd8s364535` running 71%（4 stages）、`task_mxwr49a975de9e` draft 无 workTimeline。

## 6. 验收要点

1. 刷新/硬刷新桌面看板后，窄列（约 188/196px）的 Timeline 徽章仍有可见进度条，不再只剩图标+百分比+箭头；当前阶段标题允许 ellipsis。
2. 宽列（约 368px+）徽章占满卡片内容宽；进度条从 Timeline 品牌后一直铺到百分比前，0/20/75/100% 的百分比数值右缘对齐，右侧没有大片空白。
3. 252px 卡仍显示「Timeline」品牌字；196/164/162px 卡只保留图标 + 进度条 + 百分比 + 箭头（品牌字收起）。暗/亮主题一致。
4. 浮层内容/交互不变；仅 running/blocked 的 detailed 卡显示；review/draft/queued 等不显示且不占位；紧凑密度不显示。
5. 若工具域受 HMR 影响，手动重启 DSH 一次；若当前窗口仍为旧 CSS，硬刷新一次页面。

## 7. 已知限制

- 本轮只改 Client CSS 与测试/harness；Host 投影/契约/白名单未改。
- 196px 及以下卡会隐藏 Timeline 品牌字（保留图标）以保进度条；若产品后续要求品牌字在所有宽度可见，需要重新平衡最小进度条宽度。
- 最窄验证以看板列最小宽度 180px（卡片 162px）为准；更窄的非看板容器不在当前约束内。
- blocked 示例卡在用户消息到达前已由用户取消，live 没有真实 blocked 卡可截；按用户要求未恢复它，blocked 行为用生产 CSS fixture 与集成测试覆盖。
