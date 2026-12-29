# 任务卡计时胶囊回退压缩：自然宽度 + 数字左靠（v0.5.43 · 2026-12-29）

- 任务：第 2 轮返工（同会话续跑，dsh-commander 工作区）。
- 基线：最新 `master` `9b89edb`（v0.5.42 实现提交 `6873790` + docs follow-up；桌面已装 0.5.42）。实现前保存 v0.5.42 生产 `client.js`（SHA256 `daf7dbe0…`）作 before。
- 范围：仅 `packages/dsh-commander` Client（`BoardPage.tsx` / `board.ts` / `styles.ts`）与本任务测试、harness、验证文档；**未改 Host / 任务数据 / 轮次 / `formatRunDurationCompact` 输出 / DSH 核心**，保留 v0.5.42 筛选行视图切换；未触碰 `docs/design/` 与其它 dirty 文件。

## 0. 结论

1. **按用户否决撤掉压缩**：v0.5.41 的 `durationTextFitScale`、`scaleX`、固定 5 字符槽、隐藏 `00:00` 占位与内层 `dshc-duration-*` span 全部移除；计时值回归直接文本。数字保持正常字形、字号 10.5px、字重 500、字距 normal、font-stretch 100%，`transform: none`；1:06:49 / 10:00:00 / 999:59:59 完整显示、无省略/裁剪。
2. **自然宽度**：胶囊由内容撑开（`flex:none; min-width:max-content`），1440 宽实测 44.95 / 51.80 / 62.03 / 68.89 / 75.73px（按 4/5/7/8/9 字符），恒等于文字自然宽 + 21px 固定图标/内边距/边框；不再固定 51.80px。
3. **数字左靠**：文本 `text-align:left`，首字左缘固定在图标右侧 17px（全部 15 个时间值 spread **0px**；before 为 17–23.84px，spread 6.84px）。宽度向右增长；`tabular-nums` + `tnum` 保持 1/2 单字 6.88px 等宽，同字符数时相邻胶囊不位移。
4. **布局**：相邻胶囊宽度各自稳定、不挤压不变形、无重叠；按既有 `flex-wrap` 做最小必要换行。1440 自然宽：0:01–59:59 保持 1 行；1:00:00 及以上总宽超过卡内容 226.41px，priority 按最小必要固定落到第二行（height 178→201），未缩字/改 padding 硬塞。1024 与 164/196/220/252 窄卡符合既有响应式行数（after 252 强制宽短值 1 行、小时 2 行；1024/164 全 2 行）。全部卡片实际行分组 = 由实测胶囊宽度/容器宽模拟的最小必要 flex-wrap 行分组。
5. **验证**：typecheck PASS；全量单测/集成/client **1441/1441 PASS**；build / verify-bundle PASS；全量 client harness **44 脚本 / 41 份汇总 / 2140 checks / 0 FAIL**（更新 `board-duration-width.mjs` **204/204**；v0.5.42 before 同 harness **132/204**，72 条预期旧方案失败）。
6. **发布与安装**：`0.5.42 → 0.5.43`；commit `3826ded` / annotated tag `v0.5.43` / GitHub Release <https://github.com/xx529/dsh-commander/releases/tag/v0.5.43> / desktop 安装核对见 §4；仅 Client 改动，**先硬刷新（⌘R），仍旧再手动完全退出重开 DSH**，未自动重启。

## 1. 新根因 / 方案变化

**为何撤掉 v0.5.41**：v0.5.42 的真实生产 bundle 在 Chrome 下对 15 个时间值：
- 计时胶囊外宽全部 51.80px，`--` 与自然宽度脱钩；实际值宽全部 30.80px；
- `<span class="dshc-duration-text">` 在 1:00:00 / 1:06:49 / 9:59:59 上 `transform: matrix(0.746761,0,0,1,0,0)`，10:00:00 / 99:59:59 为 `matrix(0.640385,…)`，999:59:59 为 `matrix(0.560536,…)`——正是用户截图红框里的压扁数字；
- `text-align:right`；首字 inset（首字符左缘−胶囊左缘）随字符数变化：0:01/0:02/0:09/0:10/9:59 为 23.84px，1:00:00/1:06:49/9:59:59 为 17.16px，10:00:00 为 17.13px，999:59:59 为 17.12px → **spread 6.84px**，产生胶囊内部左右跳。v0.5.41 的「固定槽 + 右对齐 + 压缩」是上轮修复引入的新问题，不是用户想要的方向。

**本轮方案**（`board.ts` 原 884–904 行已删除 helper；见 §2）：
- 数字自然排版，胶囊宽度 `auto` 由文本内容决定；设置 `flex:none; min-width:max-content; overflow:visible; text-overflow:clip; white-space:nowrap; text-align:left`，不固定宽度、不缩字、不省略、不截断。
- `tabular-nums` + `font-feature-settings:'tnum' 1` 保持数字 0–9 等宽；文字从 `icon 10px + gap 3px + padding 3px + border 1px = 17px` 的同一左起点开始，宽度增长只向右扩。
- 不改 `formatRunDurationCompact` 输出、不改 1 秒刷新频率；不改 DOM/ARIA/tooltip、指标顺序与 v0.5.42 及以前其它行为。

## 2. 改动（文件:行）

- `packages/dsh-commander/src/client/BoardPage.tsx:21`：移除 `durationTextFitScale` import；`:452–454` `BoardMetric.value` 从 ReactNode 恢复 string；`:507–515` 计时值恢复 `value={durationText}`（移除 `dshc-duration-slot`/`dshc-duration-text` 和 `style transform`）。`formatRunDurationCompact(elapsed)`、tooltip、`dataRunning`、`setInterval(...,1_000)` 保持。
- `packages/dsh-commander/src/client/board.ts`（v0.5.42 原 884–904 行已删除）：删除 `durationTextFitScale` 及 v0.5.41 注释；`formatRunDurationCompact` 的 `m:ss` / `h:mm:ss` 输出完全未改。
- `packages/dsh-commander/src/client/styles.ts:4203–4222`：删除 v0.5.41 的固定槽/隐藏占位/绝对定位/`transform-origin` 等全部规则，替换为 v0.5.43：`.dshc-card-metric[data-metric='duration'] { flex: 0 0 auto; }`，`.dshc-card-metric[data-metric='duration'] .dshc-board-card-run { flex:none; min-width:max-content; overflow:visible; font-variant-numeric:tabular-nums; font-feature-settings:'tnum' 1; text-align:left; text-overflow:clip; white-space:nowrap; }`。v0.5.42 筛选行规则从 `:4224` 起原样保留。原 v0.5.28 圆角/内边距/字号/高度/图标/颜色/边框未改。
- 测试：`packages/dsh-commander/tests/client/duration-capsule.test.ts` 重写为 4 条（格式序列含 1:06:49；源码确认无 `durationTextFitScale`/slot/`scaleX`；直接文本契约；CSS 无固定 `width`/`transform`/`::before`、自然撑开/左对齐/tnum 契约）；`tests/client/harness/board-duration-width.mjs` 更新为自然宽度+左起点+无缩放+邻位无挤压+最小必要换行断言；README 更新说明。

## 3. Chrome 生产构建几何验证

- before：v0.5.42 `client.js` `daf7dbe0…`；after：v0.5.43 `client.js` `2df765e3…`。
- 方法：真实 `lib/client.js` + jsdom 生成静态看板 → 无头 Chrome CDP 真实布局；15 个时间值（0:01/0:02/0:09/0:10/9:59/10:00/30:31/30:32/59:59/1:00:00/1:06:49/9:59:59/10:00:00/99:59:59/999:59:59）× detailed/compact × light/dark × (1440/1024 自然宽 + 1440 强制 252/220/196/164)。全部卡片在每场景做相同断言；compact 按设计无指标带仅查 15 卡/无溢出。
- 数据（`evidence/comparison.json` / `evidence/{before,after}/result.json`）：

| 指标（1440 自然卡 252.41px） | before v0.5.42 | after v0.5.43 |
|---|---:|---:|
| 计时胶囊外宽（0:01 / 0:02） | 51.80 / 51.80px | **44.95 / 44.95px** |
| 10:00 / 30:31 / 59:59 | 51.80px | **51.80px** |
| 1:00:00 / 1:06:49 | 51.80px（压扁） | **62.03px** |
| 9:59:59 | 51.80px（压扁） | **62.03px** |
| 10:00:00 / 99:59:59 | 51.80px（压扁） | **68.89px** |
| 999:59:59 | 51.80px（压扁） | **75.73px** |
| `transform`（值/文本计算样式） | 1h/10h/999h 为 0.746761 / 0.640385 / 0.560536 缩放矩阵 | **全部 `none`** |
| font-size / font-weight / letter-spacing / font-stretch | 10.5px / 500 / normal / 100% | **10.5px / 500 / normal / 100%** |
| `text-align` | right | **left** |
| 首字 inset（首字左缘−胶囊左缘） | 17–23.84px，**spread 6.84px** | **全部 17px，spread 0** |
| 值与胶囊宽（0:01 / 1:06:49） | 值宽均 30.80 / 30.80，外宽均 51.80 | 值宽 23.95 / 41.03，外宽 44.95 / 62.03 |
| 行数（1440 自然） | 全部 1 行（靠压字） | 0:01–59:59 **1 行**；1:00:00+ **2 行**（仅 priority 自然换行；必要） |
| 行数（1024 自然 / 164 /196/220） | 全部 2 行 | **全部 2 行** |
| 行数（强制 252px） | 全部 2 行 | 0:01–0:10/9:59 **1 行**；10:00+ **2 行** |
| 相邻 steps 宽度 | 41.56px | **41.56px（不变形/不挤压）** |
| steps 左缘（0:01 / 10:00 / 1:06:49 / 999:59:59） | 67.80（全部，压字补偿） | **60.95 / 67.80 / 78.03 / 91.74**（随胶囊自然宽向右让位；同字符数值完全相同） |
| 胶囊重叠 / 裁剪 / 溢出 / 省略号 | 0（但压字） | **0 / 0 / 0 / 0** |
| 行布局符合最小必要 flex-wrap 模拟 | — | **全部场景/卡片一致** |
| 首字 1 vs 2 宽度 | 6.88 vs 6.88（压字后） | **6.88 vs 6.88（自然字形）** |

- 关键解释：after 的 1:06:49 与 1:00:00 同宽 62.03（同 7 字符），宽度随字符数自适应；同一字符数内 1/2 或 30:31/30:32 宽度/位置完全相同。1:00:00+ 在 1440 自然宽卡中 `duration+steps+tokens+context` 仍留第一行（合计 211.83–225.53px ≤ 226.41px），仅 priority 落到第 2 行（合计比内容宽多 10.17–23.87px），属于自然 `flex-wrap` 最小必要换行，不靠缩字换宽度。
- 修复前同 harness **132/204**（72 条旧方案失败）；修复后 **204/204 PASS**。
- 明暗/宽度/密度全部 24 场景的原始截图：`evidence/before/shots/*.png`、`evidence/after/shots/*.png`。并排裁剪对照图（before v0.5.42 → after v0.5.43）：
  - `shots/compare-detailed-light-1440-natural.png`（含 0:01、10:00、30:31、59:59、1:00:00、1:06:49、99:59:59、999:59:59）
  - `shots/compare-detailed-dark-1024-natural.png`
  - `shots/compare-detailed-light-1440-164.png`
- 复跑：`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules DSH_COMMANDER_DURATION_OUT=<out> node packages/dsh-commander/tests/client/harness/board-duration-width.mjs <client>`；对比 `node scripts/compare.mjs`；合成图 `python3 scripts/compose.py`。

### 3.1 单测 / harness / 构建

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1441/1441 PASS** | `evidence/test.log` |
| `pnpm --filter dsh-commander build` | PASS | `evidence/build.log` |
| `verify-bundle.mjs` | `ok=true`, `failed=[]`, client 1,332,182B | `evidence/verify-bundle.json` |
| 全量 client harness | **44 脚本 / 41 份汇总 / 2140 checks / 0 FAIL** | `evidence/harness.log` |
| 新 `board-duration-width.mjs` | **204/204**（15 时间值 × 24 场景） | `evidence/after-harness.log` / `evidence/after/result.json` |
| Chrome before/after | before 132/204 → after 204/204 | `evidence/comparison.json` |

- 新增/更新单测覆盖：`0:01/0:02`、`0:09/0:10`、`9:59→10:00`、`30:31/30:32`、`59:59→1:00:00`、`1:06:49`、`9:59:59→10:00:00`、`99:59:59`、`999:59:59`；`durationTextFitScale`/slot/`scaleX` 已不存在；直接文本值；无固定 `width`/`transform`/`::before`、`text-align:left`、`flex:none`、`min-width:max-content`、`overflow:visible`/`text-overflow:clip`、原圆角/内边距/字号/颜色保留。

## 4. 发布与安装

- **版本**：`0.5.42 → 0.5.43`（`packages/dsh-commander/package.json:3`）。
- **提交与 tag**：实现提交 `3826ded605697188f7d4086f741af52f83a3960b`（`fix(board): 计时胶囊撤销压字，改自然宽度与数字左靠 — v0.5.43`）；annotated tag `v0.5.43`（tag object `115b73dc2bfc565a76a843e05a2eb4ac27438abd` → `3826ded`）；master 与 tag 已 push。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.43>（`evidence/gh-release-view.json`：`isDraft=false, isPrerelease=false`，三资产 uploaded）。
- **Release 资产与哈希**（回下载 `cmp` 一致；`evidence/download-sha256.txt` / `evidence/assets-sha256.txt`）：
  - `dsh-commander-0.5.43-release.tgz` — SHA256 `793471c37ff87f1cec7b274d5d9cb3c216008596520613b4a7afa8bb999225d5`（3,345,335 B；122 files；`version 0.5.43`、**无 `scripts.prepare`**；包内 `lib/client.js 2df765e3…` / `lib/window.js f6d94da2…` / `lib/host/index.js 84d99625…` / native `ad975b38…` 与仓库构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop profile 安装**：旧版 `0.5.42` 备份到 `/tmp/dsh-commander-before-release-0.5.43/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`changed=true, application=restart-required, warnings=[]`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.43/dsh-commander-0.5.43-release.tgz`（`enabled=true, changed=true, version=0.5.43, application=restart-required, restartReason=unmanaged-plugin, warnings=[]`）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.43`、无 `scripts.prepare`、profile dependency 指向 `v0.5.43` release tarball；安装目录 `lib/client.js 2df765e3…` / `lib/window.js f6d94da2…` / `lib/host/index.js 84d99625…` / native shell `ad975b38…` 四项 SHA 与仓库构建逐项一致。
- **生效方式**：仅 Client 侧改动（Host 未改；v0.5.42 筛选行视图切换保留）；先**硬刷新（⌘R）**，仍加载旧 Client 时再**手动完全退出并重开 DSH**；未创建任何重启任务/定时脚本/自动退出。

## 5. 未验证 / 风险

- **未在手动重启后的 live desktop 逐项点验**（按规则安装后不自动重启）：证据来自生产 bundle 的 Chrome 几何、jsdom harness、全量单测。
- **自然宽度的必要代价**：1440 自然宽卡的小时格式（1:00:00+）比 v0.5.42 多 10.17–23.87px，priority 落到第二行（此前靠压字硬塞一行）；这是用户要求「不压缩数字、宽度自适应」的必然结果，已用最小必要 flex-wrap 规则断言。若要求小时代仍单行，必须改字号/内边距/间距或卡片宽度，本轮未做（以保留视觉风格为先）。
- 1:06:49 等小时格式修复后水平字形正常（transform none），但「宽度增长推邻位」只发生在字符数跨组（4→5→7→8→9）时；同字符数内 1↔2 等每秒变化不移动任何相邻胶囊（tabular-nums 6.88px 等宽）。
- 自定义字体若不支持 `tnum`，capsule 外宽仍按内容自适应、字体大小/无压缩不变，但单字比例可能不同（未覆盖非默认字体）；默认 macOS 字体已实测。
- compact 按既有设计不渲染指标带；仅断言 15 卡/无溢出，不改设计。未改 Host 数据/轮次/`formatRunDurationCompact` 输出。
- 未做 1000h 以上 Chrome 几何，仅验证到 999:59:59；自然宽 4+ 位小时仍由 CSS `min-width:max-content` 撑开（不再固定/压缩）。

## 6. 结论关键词

`positive` 数字不压缩
`positive` 胶囊自然变宽
`positive` 左起点恒定
`neutral` 小时格式必要换行
`warn` 需硬刷新/重开
