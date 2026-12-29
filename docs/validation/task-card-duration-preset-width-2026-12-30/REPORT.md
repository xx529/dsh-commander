# 第 3 轮返工：计时胶囊按当前文本占位长度预设固定宽 + 数字左靠（v0.5.44 · 2026-12-30）

- 任务：第 3 轮返工「修复任务卡计时胶囊宽度随数字变化抖动」（task_my8qx4p7d4b96d，dsh-commander 工作区）。
- 基线：`master` `f3cf930`（v0.5.43 gather follow-up；实现 `3826ded`；已安装 v0.5.43 `client.js 2df765e3…`）。实现前从已安装 desktop profile 复制 v0.5.43 client 至 `/tmp/dshc-before-v0.5.43-client.js` 作为 before。
- 并行任务：工作树中原有「产出任务卡详细与紧凑统一设计效果图」第 3 轮 WIP（改 BoardPage/styles/locales/若干测试与 harness，含 compact 复用指标行）。本轮只增量加计时胶囊改动，**未回退/覆盖并行 WIP**；发布提交仅包含本任务在 `f3cf930` 上的干净改动（不把并行 WIP 混入提交）。另在含并行 WIP 的工作树验证过一轮（compact 也渲染指标带，408/408），作为合并态前瞻回归。
- 范围：仅 Client 侧（`BoardPage.tsx` / `board.ts` / `styles.ts`）与计时单测、Chrome harness、文档；未改 Host / 任务数据 / 轮次 / `formatRunDurationCompact` 输出 / DSH 核心；保留 v0.5.42 筛选行视图切换及 v0.5.43 数字不压缩/左靠成果。

## 0. 结论

1. **本轮根因**：v0.5.43 的胶囊宽是 `min-width:max-content`，直接由**当前实际数字文本宽度**撑开；虽然默认字体下 `tabular-nums` 让同长数字近似等宽，但只要宿主/回退字体不生效 tnum，或数字实际 advance 有差，当前数字就会改变外宽，右缘随之抖动。用 Chrome 关闭 tnum 复现：v0.5.43 同长度档外宽/右缘极差最大 **11.19px**（如 8 字符档 58.58–69.77px）。
2. **修复**：新增 `durationWidthPlaceholder(text)`：把当前时间文本的数字统一替换为占位数字 **4**（本机字体实测最宽 7.003px；8 为 6.993、9 为 6.942），保留冒号位，占位与当前文本**严格等长**。SVG? 不是——用 CSS `inline-grid` 将 `::before { content: attr(data-duration-placeholder) }` 隐藏占位与 `.dshc-duration-value` 实际文本叠在同一格，**胶囊宽只由该等长占位决定**；真实数字保持 10.5px / 500 / 原字形 / 原间距、`transform:none`，从左起 17px 固定起点左对齐，宽度向右增长。没有 `scaleX`、固定 px 宽、字号缩放、省略号或裁剪。
3. **档位（默认字体，1440 自然宽）**：同一占位长度同一预设宽、right 恒定；跨档按下表切换（不是压缩，文字自然变宽）：

| 文本长度/档位 | 示例 | 隐藏占位 | after 预设外宽 | 1440 right | 首字 inset |
|---|---|---|---:|---:|---:|
| 4 字符 `m:ss` | 0:01/0:02/0:09/0:10/9:59 | `4:44` | 44.95px | 369.34 | 17px |
| 5 字符 `mm:ss` | 10:00/30:31/30:32/59:59 | `44:44` | 51.80px | 376.19 | 17px |
| 7 字符 `h:mm:ss` | 1:00:00/1:06:49/1:11:11/8:48:48/9:59:59 | `4:44:44` | 62.03px | 386.42 | 17px |
| 8 字符 `hh:mm:ss` | 10:00:00/11:11:11/88:48:48/99:59:59 | `44:44:44` | 68.89px | 393.28 | 17px |
| 9 字符 `hhh:mm:ss` | 100:00:00/999:59:59 | `444:44:44` | 75.73px | 400.13 | 17px |

   任意更长小时继续按「数字→4 的等长占位」自动生成下一档（`durationWidthPlaceholder('1000:00:00') = '4444:44:44'`，单测覆盖）。
4. **右缘不抖证据**：同一档内扫 20 个时间值（含 0:01/0:02/0:09/0:10、1:11:11/8:48:48、11:11:11/88:48:48、100:00:00/999:59:59），after 正常字体每档 width/right spread **0**，首字 inset 全部 17px spread0；关闭 tnum 模拟比例字体后 after 每档仍 **width/right spread 0**（4/5/7/8/9 字符档分别 45.41/52.41/62.80/69.81/76.81px），v0.5.43 before 同档为 43.27–45.14 / 49.98–51.88 / 53.45–62.77 / 58.58–69.77 / 74.19–76.20px（右缘同步晃）。
5. **相邻/布局**：after 正常字体 20 个值、24 场景（detailed/compact × 明暗 × 1440/1024 自然宽 + 252/220/196/164 强制窄卡）**216/216 checks PASS**（发布干净基线中 compact 按既有设计无指标带，detailed 全部几何 + compact 20 卡/无溢出）；同一档内胶囊 width/right 不变，steps 等相邻胶囊不位移；跨档才按既有 `flex-wrap` 最小必要让位/换行（steps 宽 41.56px 不变，无重叠/挤压/裁剪/溢出/省略号）。before 旧 bundle 同 harness 180/192（12 条失败均为缺少本轮「等长占位」结构，旧档在默认字体下因 tnum 恰好未抖）。含并行 WIP（compact 也渲染指标带）的工作树前瞻回归为 408/408（同一套计时几何断言在 compact 上同样通过）。
6. **测试/发布**：typecheck PASS；全量单测/集成/client **1441/1441 PASS**；build / verify-bundle PASS；全量 client harness **44 脚本 / 41 份汇总 / 2152 checks / 0 FAIL**；`0.5.43 → 0.5.44` 发布安装见 §4。仅 Client 改动：**先硬刷新（⌘R），仍旧再完全退出重开 DSH**。

## 1. 本轮根因与证据

- v0.5.43 源码（`styles.ts` v0.5.43 块）为 `.dshc-board-card-run { flex:none; min-width:max-content; text-align:left; }`，宽度由实际字符串的排版宽决定；`BoardPage.tsx` 直接渲染 `{durationText}`。在 macOS 默认 `-apple-system` + `tnum` 下，同长数字宽度相同（所以上一轮 Chrome 默认字体没抖），但这不是字体无关的预设。
- 在 Chrome 注入 `font-variant-numeric:normal !important; font-feature-settings:normal !important`（模拟宿主/用户字体无 tnum）后，v0.5.43 同占位长度档内宽度立即随数字变化：8 字符档 `10:00:00` 46.29px→`88:48:48` 69.77px（外宽）等；4/5/7/8/9 字符档外宽极差分别为 1.87/1.90/9.32/11.19/2.01px，**right 同步变化**。用户「右侧在抖动」即此。
- 解决方案不是恢复 v0.5.41 的 scaleX（已删除、不可回退）；本轮以「等长占位决定宽度」解耦实际数字宽度，同时保留正常字形。

## 2. 改动（文件:行）

- `packages/dsh-commander/src/client/board.ts:884-897`：新增 `durationWidthPlaceholder(text)` —— `text.replace(/[0-9]/gu,'4')`；保持冒号与文本长度，当前字体最宽数字 4 让隐藏占位覆盖实际数字宽；只用于 `data-duration-placeholder`。
- `packages/dsh-commander/src/client/BoardPage.tsx:21,452-462,473-479,512-520`：`import` 加入 `durationWidthPlaceholder`；`BoardMetric` 的 `value` 改为 `ReactNode` 并新增 `valuePlaceholder?: string`，给值 span 写 `data-duration-placeholder={valuePlaceholder}`（`:473-479`）；计时值渲染为 `<span className="dshc-duration-value">{durationText}</span>`，并传 `valuePlaceholder={durationWidthPlaceholder(durationText)}`（`:512-520`）。`formatRunDurationCompact(elapsed)`、tooltip、`dataRunning`、`setInterval(...,1_000)` 不变。
- `packages/dsh-commander/src/client/styles.ts:4203-4250`（v0.5.44 块）：删 v0.5.43 自然宽规则，改为 `.dshc-card-metric[data-metric='duration'] .dshc-board-card-run { display:inline-grid; align-items:center; justify-items:start; flex:none; gap:0; min-width:max-content; overflow:visible; font-variant-numeric:tabular-nums; font-feature-settings:'tnum' 1; text-align:left; white-space:nowrap; }`；`::before { content:attr(data-duration-placeholder); grid-area:1/1; visibility:hidden; pointer-events:none; white-space:nowrap; }`；`.dshc-duration-value { grid-area:1/1; justify-self:start; min-width:0; overflow:visible; text-align:left; text-overflow:clip; white-space:nowrap; font-variant-numeric:inherit; }`；旧 `.dshc-board-card-run span` 的 ellipsis 规则被更高特异性覆盖为 `overflow:visible/text-overflow:clip`，不裁剪。无 `transform`、无固定 px `width`。
- 测试/harness：`tests/client/duration-capsule.test.ts` 更新 4 条（格式序列含 1:11:11/8:48:48/11:11:11/88:48:48/100:00:00/1000:00:00；占位 helper 等长/冒号保持；源码 data attr/内层 span 契约；CSS inline-grid/attr 占位/左靠/无 transform/无固定 px 宽/原视觉不变）；`tests/client/harness/board-duration-width.mjs` 增 20 个时间值（新增 1:11:11、8:48:48、11:11:11、88:48:48、100:00:00）、同档 width/right 断言、等长占位断言、`noTnum` 比例字体回退 pass（自动注入关闭 tnum 的 style 并二次测量）；README 更新。

## 3. Chrome 生产构建 before/after

- before：v0.5.43 client `2df765e3…`；after：v0.5.44 clean 提交构建 client `25e1ca08…`（`f3cf930` + 本轮；不含并行 WIP）。
- 矩阵：20 个时间值 × detailed/compact × light/dark × (1440/1024 自然宽 + 1440 强制 252/220/196/164)。
- **默认字体（tnum 生效）**：before/after 同长档外宽相同（因 tnum 令数字等宽），宽度按档 44.95/51.80/62.03/68.89/75.73px，right 每档 spread0，首字 inset 17px。差异是 after 有等长的 `data-duration-placeholder` 与隐藏占位，宽度不再由当前数字文字决定，而是由占位预设（before 无占位结构，12 条 harness 失败）。
- **比例字体回退（tnum 关闭）**：

| 字符档 | before v0.5.43 外宽 / right | after v0.5.44 外宽 / right |
|---|---|---|
| 4 | 43.27–45.14 / 367.66–369.53（差 1.87） | **45.41 / 369.80（差 0）** |
| 5 | 49.98–51.88 / 374.38–376.27（差 1.90） | **52.41 / 376.80（差 0）** |
| 7 | 53.45–62.77 / 377.84–387.16（差 9.32） | **62.80 / 387.19（差 0）** |
| 8 | 58.58–69.77 / 382.97–394.16（差 11.19） | **69.81 / 394.20（差 0）** |
| 9 | 74.19–76.20 / 398.58–400.59（差 2.01） | **76.81 / 401.20（差 0）** |

  after 每档内 20 值 width/right spread 均为 0，首字 inset 仍全部 17px；before 的首字 inset 也是 17px（上一轮左靠已修复），但宽/右缘随数字变——正好对应用户「右侧在抖动」。
- 全程 `transform:none`（值/文本），font-size 10.5px、font-weight 500、letter-spacing normal、font-stretch 100%；1/2 单字 6.88px 等宽；无裁剪/溢出/省略号；after 24 场景（detailed + compact）216/216 checks PASS；含并行 WIP 的工作树验证 408/408 PASS。
- 布局：after 同档内 duration 宽度/right 不变 → steps 等相邻胶囊的 relX/relY 在同档内**不动**；跨档时按既有 `flex-wrap` 自然让位（如 1:00:00 档 62.03px、1440 自然宽时仅 priority 落第二行），不重叠/不挤压（steps 宽 41.56px 恒定）。所有场景实际行分组与按实测宽模拟的最小必要 flex-wrap 分组一致。
- 对照图：`shots/compare-detailed-light-1440-natural.png`、`compare-detailed-dark-1024-natural.png`、`compare-detailed-light-1440-164.png`（默认字体）；`shots/compare-no-tnum-*.png`（比例字体回退，直接显示 before 右缘抖动 → after 同档右边线齐）。

## 4. 测试 / 发布 / 安装

- **提交与 tag**：实现提交 `2d0eac05ff7cb6c967f6ade1a698b8fef14d925e`（在 `f3cf930` 基线仅含本轮 7 个文件 + 本验证目录；并行设计 WIP 未纳入）；annotated tag `v0.5.44`（tag object `2eeb6116503cf56f35b83eadd9c667d61d5561ed` → `2d0eac0`）；master 与 tag 已 push。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.44>（`evidence/gh-release-view.json`：`isDraft=false, isPrerelease=false`，三资产 uploaded）。
- **资产**（回下载 `cmp` 一致；`evidence/download-sha256.txt` / `evidence/assets-sha256.txt`）：
  - `dsh-commander-0.5.44-release.tgz` — SHA256 `c497d9c90784bbb3841560410b48c7f26fa42b25765aa00b2d85806071b50595`（3,346,430 B；122 files；`version 0.5.44`、**无 `scripts.prepare`**；包内 `lib/client.js 25e1ca08…` / `lib/window.js 14540f44…` / `lib/host/index.js 84d99625…` / native `ad975b38…` 与干净提交构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop profile 安装**：旧版 `0.5.43` 备份到 `/tmp/dsh-commander-before-release-0.5.44/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`changed=true, application=restart-required, warnings=[]`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.44/dsh-commander-0.5.44-release.tgz`（`enabled=true, changed=true, version=0.5.44, application=restart-required, restartReason=unmanaged-plugin, warnings=[]`）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.44`、无 `scripts.prepare`、profile dependency 指向 `v0.5.44` release tarball；安装目录 `lib/client.js 25e1ca08…` / `lib/window.js 14540f44…` / `lib/host/index.js 84d99625…` / native shell `ad975b38…` 与干净提交构建逐项一致。
- **生效方式**：仅 Client 侧改动（Host 未改）；先**硬刷新（⌘R）**，仍旧再**手动完全退出并重开 DSH**；未创建任何重启任务/定时脚本/自动退出。

### 3.1 单测 / harness

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1441/1441 PASS** | `evidence/test.log` |
| `build`（host + client + window） | PASS | `evidence/build.log` |
| `verify-bundle.mjs` | PASS（client 1,334,053B，window 1,210,809B） | `evidence/verify-bundle.json` |
| 全量 client harness | **44 脚本 / 41 份汇总 / 2152 checks / 0 FAIL** | `evidence/harness.log` |
| `board-duration-width.mjs` | after **216/216**；before 180/192；并行 WIP 树 after 408/408 | `evidence/{before,after}/result.json` |

- `noTnum` 回退数据在 `evidence/{before,after}/result.json → noTnum["detailed-light-1440-natural"]`，对比汇总在 `evidence/comparison.json`。
- 复跑：`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules DSH_COMMANDER_DURATION_OUT=<out> node packages/dsh-commander/tests/client/harness/board-duration-width.mjs <client>`；对比 `node scripts/compare.mjs`；合成图 `python3 scripts/compose.py`。

## 5. 未验证 / 风险

- **未在手动重启后的 live desktop 逐项点验**（按规则安装后不自动重启）：证据来自生产 bundle 的 Chrome 几何、jsdom harness、全量单测。
- **比例字体回退下 after 的预设宽略大于默认（45.41/52.41/62.80/69.81/76.81 vs 44.95/51.80/62.03/68.89/75.73）**：这是用该字体最宽数字 4 占位所致；同档仍完全恒定、无压缩。若宿主字体中其他数字比 4 更宽，占位宽可能略窄于实际文本（本轮默认 -apple-system 实测 4 最宽；未对所有自定义字体逐一验证）。
- 隐藏占位依赖 CSS `attr(data-duration-placeholder)` 的 `::before` 内容；没有加入可读文本/无障碍树（visibility:hidden、pointer-events:none），但旧浏览器不支持 grid/attr 占位时宽度行为会退化（DSH 所需 Chromium 已实测）。
- 跨档位时宽度仍会按档增长（如 59:59→1:00:00 51.80→62.03px），会让同行后续胶囊最少让位/换行；这是「不压缩数字、按档位预设宽」的必要结果。after 不增加额外非必要换行（模拟校验通过）；默认字体下 1440 窄卡小时档的 priority 仍会按现有 flex-wrap 落第二行（与 v0.5.43 一致）。
- compact 场景在发布干净基线（v0.5.43）按既有设计无指标行，本轮 after 仅对 compact 断言 20 卡/无溢出；在并行设计 WIP（compact 复用指标行）工作树上额外跑同一套计时几何断言，408/408 全过。若合并后精简版 compact 仍无指标行，harness 自动退化到 legacy 分支。
- 未改 Host / 任务数据 / 轮次 / `formatRunDurationCompact`；未触碰 `docs/design` 与无关 dirty 文件。

## 6. 结论关键词

`positive` 同档右缘恒定
`positive` 数字不压缩左靠
`positive` 占位长决定宽
`neutral` 跨档才增减宽
`warn` 需硬刷新/重开
