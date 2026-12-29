# 任务卡计时胶囊宽度稳定修复（v0.5.41 · 2026-12-29）

- 任务：第 1 轮「修复任务卡计时胶囊宽度随数字变化抖动」（dsh-commander 工作区）。
- 基线：最新 `master` `cffa5b4`（v0.5.40 follow-up 及之后；实现提交 `0532c1c`、annotated tag `v0.5.40`）。
- 范围：仅 `packages/dsh-commander` Client（`BoardPage.tsx` / `board.ts` / `styles.ts`）及其测试、harness、验证文档；**未改 Host / 任务数据 / 轮次 / 计时逻辑 / DSH 宿主核心**。未触碰其它任务未提交文件（`docs/design/task-card-density-unification/`、`docs/prototypes/`、`prototype/*` 等）。
- 基线工作树：`master...origin/master`，仅有其它任务的未跟踪目录；本任务仅新增 `docs/validation/task-card-duration-capsule-width-2026-12-29/` 及本任务源码/测试改动。

## 0. 结论

1. **根因**：`.dshc-card-metrics` 已声明并在 Chrome 实测生效 `font-variant-numeric: tabular-nums`（0:01 与 0:02 的胶囊外宽均为 44.95px），**1↔2 单字符不是抖动源**。真正来源是 `formatRunDurationCompact(elapsed)` 返回的**字符数随进位增加**：`0:10 → 10:00` 多一位、`59:59 → 1:00:00` 多两位并多一个冒号；计时值是 `.dshc-card-metric` flex 子项中唯一的自适应尺寸来源，且 `.dshc-board-card-run span` 旧规则允许 shrink/ellipsis。生产构建实测 v0.5.40 在 1440 宽卡计时胶囊外宽 **44.95→75.73px（极差 30.78px）**，同行 steps 左缘 **60.95→91.74px（极差 30.79px）**；`1:00:00` 把 priority 挤到第二行。
2. **修复**：新增 `durationTextFitScale(text)`，给计时值套 `dshc-duration-slot > dshc-duration-text`：槽位由 `::before content:'00:00'` 视觉隐藏占位固定为 5 字符（4 数字 + 1 冒号，与 `30:31` 的 51.80px 胶囊同宽）；实际数字右对齐、`tabular-nums` + `tnum`，≤5 字符不缩放，小时格式按右端为原点 `scaleX` 压回固定槽位（7/8/9 字符的系数约 0.7468 / 0.6404 / 0.5605）。**任意位数的小时都压回同一槽位，不会撑宽、溢出或裁剪**。字号/颜色/图标/内边距/圆角/tooltip/aria/1s 刷新频率均未改。
3. **几何结果**：Chrome 生产构建 14 个时长值 × 24 场景（detailed/compact × light/dark × 1440/1024 自然宽 + 252/220/196/164 强制窄卡）**after 192/192 checks PASS**；1440 自然宽计时外宽全部 **51.80px（spread 0）**、steps 左缘全部 **67.80px（spread 0）**，所有 14 值的 layout signature 完全相同、**全部 1 行**（修复前 1:00:00 / 9:59:59 / 10:00:00 等为 2 行）；无重叠、无裁剪、无溢出。修复前同一 harness 只能过 80/192（fail 112）。
4. **验证与测试**：typecheck PASS；全量单测/集成/client **1437/1437 PASS**；`build` / `verify-bundle` PASS；全量 client harness **43 脚本 / 40 份汇总 / 1676 checks / 0 FAIL**（新增 `board-duration-width.mjs` 192/192）。
5. **发布与安装**：`0.5.40 → 0.5.41`；commit `e8db6a4` / annotated tag `v0.5.41` / GitHub Release <https://github.com/xx529/dsh-commander/releases/tag/v0.5.41> / desktop profile 安装核对见 §4；仅 Client 改动，**先硬刷新（⌘R），仍旧再手动完全退出重开 DSH**，未自动重启。

## 1. 根因（实读源码 + Chrome 生产构建实测）

**源码（基线 `cffa5b4`）**：

- `src/client/BoardPage.tsx:505`：`const durationText = formatRunDurationCompact(elapsed)`；`src/client/board.ts:875-881` 的 `formatRunDurationCompact` 按分钟/小时拼接，不补最高位：`0:10`（4 字符）、`10:00`（5 字符）、`59:59`（5 字符）、`1:00:00`（7 字符）、`10:00:00`（8 字符）。
- `src/client/styles.ts:3944-3960`：`.dshc-card-metrics` 已设 `font-variant-numeric: tabular-nums`；`.dshc-card-metric` 是 `display:inline-flex; padding:0 3px; gap:3px; height:20px;`，值 `white-space:nowrap` 但无固定尺寸。`styles.ts:1631-1636` `.dshc-board-card-run` 及 `.dshc-card-metric-value` 没有固定宽度；`.dshc-board-card-run span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }`。
- `src/client/BoardPage.tsx:492-499`：计时器 `setInterval(..., 1_000)`；本次未改频率，只改值的排版槽位。

**Chrome 实测（1440 宽自然卡 252.41px；v0.5.40 生产 `lib/client.js` sha `9a8ed207…`）**：

| 计时值 | 基线胶囊外宽 | 基线 steps relX | 基线行数 |
|---|---:|---:|---:|
| `0:01` / `0:02` | 44.95px / 44.95px | 60.95px | 1 |
| `0:09` / `0:10` | 44.95px / 44.95px | 60.95px | 1 |
| `9:59` | 44.95px | 60.95px | 1 |
| `10:00` / `30:31` / `30:32` / `59:59` | 51.80px | 67.80px | 1（自然宽）；强制 252px 时 2 |
| `1:00:00` / `9:59:59` | 62.03px | 78.03px | 2 |
| `10:00:00` / `99:59:59` | 68.89px | 84.89px | 2 |
| `999:59:59` | 75.73px | 91.74px | 2 |

→ 同一计时生命周期内胶囊外宽极差 **30.78px**、steps 左缘极差 **30.79px**、layout signature 5 种；1↔2 单字同宽（tabular-nums 生效），问题是**字符数进位**把 chip 撑宽并推挤/折行。强制 252px 时基线 30:31 已因只剩 0.34px 余量而换行；1440 自然宽 30:31 则为 1 行。

## 2. 修复（文件:行）

- `packages/dsh-commander/src/client/board.ts:884-904`：新增导出 `durationTextFitScale(text)` —— 统计数字/冒号数；≤5 字符返回 1；更长时按 `digits + colons*0.51`（略保守的冒号宽）算自然宽度，返回 `min(1, 4.5 / naturalUnits * 0.999)`，右端为缩放原点。不改 `formatRunDurationCompact` 的输出、取整、小时/分钟格式化。
- `packages/dsh-commander/src/client/BoardPage.tsx:21, 507-519`：import 新 helper；计时值渲染为 `<span className="dshc-duration-slot"><span className="dshc-duration-text" style={{ transform: \`scaleX(${String(durationTextFitScale(durationText))})\` }}>{durationText}</span></span>`；`title` 仍用 `formatRunDuration(elapsed, t)`，`dataRunning`/`valueClassName` 不变，`BoardMetric` 的 `value` 类型从 string 放宽为 ReactNode。
- `packages/dsh-commander/src/client/styles.ts:4205-4261`：v0.5.41 覆盖规则 —— 计时 `.dshc-card-metric`、`.dshc-board-card-run` 不 shrink；槽位 `position:relative; display:inline-block; flex:none; line-height:16px; white-space:nowrap;`；`::before { content:'00:00'; display:block; visibility:hidden; pointer-events:none; white-space:nowrap; }` 固定槽宽；文字 `position:absolute; top:0; right:0; display:inline-block; width:max-content; text-align:right; overflow:visible; text-overflow:clip; transform-origin:right center; font-variant-numeric:tabular-nums; font-feature-settings:'tnum' 1;`；最后以更高特异性覆盖旧 `.dshc-board-card-run span` 的 `overflow:hidden/text-overflow:ellipsis`，确保长时数字缩放后不被裁剪。
- **未改**：`styles.ts` 原 v0.5.28 的 `height:20px`、`padding:0 3px`、`border-radius:6px`、`font-size:10.5px`、`line-height:16px`、图标 10px、颜色 token、hover/tooltip；`BoardPage.tsx` 的 `setInterval(...,1_000)`、`formatRunDuration` tooltip、其余指标顺序与 Host 数据。

**为什么这样能覆盖所有进位**：槽位宽度只来自隐藏的 `00:00`（4 数字 + 1 冒号）；实际文本无论多少位小时，都通过 `durationTextFitScale` 将总宽压回 4.5 数字位并右对齐。因此外宽、行换行与其它胶囊位置只依赖槽位宽度，不依赖时间字符数。≤5 字符时 `transform: scaleX(1)` 保持原字形；7/8/9 字符约 0.7468/0.6404/0.5605，仍保持 10.5px 字号与 16px 行高（横向缩放仅影响宽度）。

## 3. 验证

### 3.1 Chrome 生产构建 before/after 几何

- 运行方式：`tests/client/harness/board-duration-width.mjs`（jsdom 用真实 `lib/client.js` 渲染静态看板 → Chrome CDP 真实布局；详细矩阵由同一 harness 生成到 `evidence/before/` 与 `evidence/after/`）。
- Before：v0.5.40 生产 bundle `9a8ed207…`；After：v0.5.41 生产 bundle `abba85c2…`。
- 矩阵：14 个时间值（`0:01/0:02/0:09/0:10/9:59/10:00/30:31/30:32/59:59/1:00:00/9:59:59/10:00:00/99:59:59/999:59:59`）× detailed/compact × light/dark × (1440/1024 自然宽 + 1440 强制 252/220/196/164)。

| 场景 | 指标 | before | after |
|---|---|---:|---:|
| detailed-light-1440-natural（卡 252.41px） | 计时胶囊外宽 min–max / spread | 44.95–75.73 / **30.78px** | **51.80–51.80 / 0px** |
| 同上 | steps 左缘（相对卡）min–max / spread | 60.95–91.74 / **30.79px** | **67.80–67.80 / 0px** |
| 同上 | tokens / context 左缘 spread | 30.78 / 30.79px | **0 / 0px** |
| 同上 | 行数（14 值） | 1 或 2（5 种 layout signature） | **全部 1 行（1 种 signature）** |
| detailed-dark-1024-natural（卡 169.2px） | 计时外宽 spread / steps 左缘 spread | 30.78 / 30.78px | **0 / 0px** |
| 同上 | 行数（14 值） | 全部 2 行（5 种 signature） | **全部 2 行（1 种 signature）** |
| detailed-light-1440-252（强制卡 252px） | 计时外宽 spread / 行数 | 30.78px / 1 或 2 | **0 / 全部 2 行（与旧 30:31 的 2 行一致；稳定）** |
| detailed-light-1440-164（强制卡 164px） | 计时外宽 spread / 行数 | 30.78px / 全部 2 | **0 / 全部 2** |
| 全部 24 场景 detailed | 重叠 / 横向溢出 / 胶囊内文字裁剪 | — | **0 / 0 / 0** |
| 全部 24 场景 detailed | 末位数字右缘 spread / 1 vs 2 字宽 | — | **0px / 6.88 vs 6.88px** |
| 全部 24 场景 | 指标顺序 / tooltip-aria / 卡高随计时变化 | — | **保持 / 相等 / spread 0** |
| 全部 24 场景 | 页面/卡片横向溢出 | — | **0** |

- **逐值外宽（修复后）**：`0:01`..`999:59:59` 全部 51.80px；修复前为 44.95（m:ss 个位分钟）/51.80（2 位分钟）/62.03（1 位小时）/68.89（2 位小时）/75.73（3 位小时）。`30:31→30:32` 修复前已同宽（51.80px），所以「1 和 2」单字差异不是根因；本修复对两个维度（字符数增加、tabular-nums 单字等宽）都做了防回归断言。
- **行数**：1440 自然宽 after 14 个时长值全部 1 行（含旧版会折行的 `1:00:00` / `9:59:59` / `10:00:00` / `99:59:59`）；1024 自然宽 / 164 / 220 / 196 / 252 强制宽全部值行签名一致，**不会在计时更新时发生换行/位移**。
- **原始 after 断言**：192/192；before 同 harness 80/192（112 条失败为预期旧实现失败）。
- 截图（每张为 1440/1024 / 252/220/196/164 × 明暗的真实 Chrome 图；before/after 各 14 张）：
  - `evidence/after/shots/…`、`evidence/before/shots/…`
  - 并排裁剪对照：`shots/compare-detailed-light-1440-natural.png`（含 0:01 / 10:00 / 30:31 / 59:59 / 1:00:00 / 999:59:59）、`shots/compare-detailed-dark-1024-natural.png`、`shots/compare-detailed-light-1440-164.png`。
- 复跑：`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules DSH_COMMANDER_DURATION_OUT=<out> node packages/dsh-commander/tests/client/harness/board-duration-width.mjs [client]`；汇总对比 `node scripts/compare.mjs`；对照图 `python3 scripts/compose.py`；原始数据 `evidence/comparison.json`、`evidence/{before,after}/result.json`。

### 3.2 单测 / harness / 构建

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1437/1437 PASS** | `evidence/test.log` |
| `pnpm --filter dsh-commander build` | PASS（host+client+window） | `evidence/build.log` |
| `verify-bundle.mjs` | `ok=true`, `failed=[]`, client 1,331,890B | `evidence/verify-bundle.json` |
| 全量 client harness | **43 脚本 / 40 份汇总 / 1676 checks / 0 FAIL** | `evidence/harness.log` |
| 新 `board-duration-width.mjs` | **192/192** (14 值 × 24 场景) | `evidence/after-harness.log` / `evidence/after/result.json` |
| Chrome 生产构建 before/after | after 192/192；before 80/192；外宽 spread 30.78→0，steps 位移 30.79→0 | `evidence/comparison.json` |

- 新增单测 `tests/client/duration-capsule.test.ts`（5 条）：`formatRunDurationCompact` 的 0:01/0:02、0:09/0:10、9:59→10:00、30:31/30:32、59:59→1:00:00、小时位数进位/极端时长；`durationTextFitScale` 数值/单调性；JSX 契约（slots、scale、tooltip、interval 未改）；CSS 契约（隐藏 `00:00` 占位、右对齐、`tnum`、无 ellipsis 裁剪、原样式参数保留）。
- 新增 harness `board-duration-width.mjs` + `duration-width-chrome.mjs`；`run-harness.mjs` 注册（43 脚本）；README 已补使用说明。
- 说明：当前 `compact` 密度按既有设计**不渲染 body 指标带**（`BoardPage.tsx` compact 分支），因此 compact 场景断言 14 张卡、无溢出与 0 指标；detailed 的 192 条几何断言覆盖计时胶囊。全量回归中的既有 `board-density` / `interact` / `board-unified-card` 已覆盖密度切换交互与其它既有修复。

## 4. 发布与安装

- **版本**：`0.5.40 → 0.5.41`（`packages/dsh-commander/package.json:3`；接续当时最新已发布版本）。
- **提交与 tag**：实现提交 `e8db6a446d23623a3bfa9b71e28649899c654ae4`（`fix(board): 计时胶囊固定数字位宽，消除任务卡指标行抖动 — v0.5.41`）；annotated tag `v0.5.41`（tag object `e41c620f363328b03cd9070cf490ca3045af2335` → `e8db6a4`，`git cat-file -t` = tag）；`master` 与 tag 已 push（`evidence/assets-sha256.txt` 的 refs 行）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.41>（`evidence/gh-release-view.json`：`isDraft=false, isPrerelease=false`，三资产均为 uploaded）。
- **Release 资产与哈希**（回下载与本地逐字节 `cmp` 一致，`evidence/download-sha256.txt` / `evidence/assets-sha256.txt`）：
  - `dsh-commander-0.5.41-release.tgz` — SHA256 `f123d35621800c6d1bbd0a7fe07187eaae5899ab0a44d1e369a7d7541032c869`（3,344,907 B；122 files；解包 `version 0.5.41`、**无 `scripts.prepare`**；包内 `lib/client.js abba85c2…` / `lib/window.js 946d089a…` / `lib/host/index.js 84d99625…` / native `ad975b38…` 与仓库构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop profile 安装**：旧版 `0.5.40` 备份到 `/tmp/dsh-commander-before-release-0.5.41/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`changed=true, application=restart-required, warnings=[]`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.41/dsh-commander-0.5.41-release.tgz`（`enabled=true, changed=true, version=0.5.41, application=restart-required, restartReason=unmanaged-plugin, warnings=[]`）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.41`、无 `scripts.prepare`、profile dependency 指向 `v0.5.41` release tarball；安装目录 `lib/client.js abba85c2…` / `lib/window.js 946d089a…` / `lib/host/index.js 84d99625…` / native shell `ad975b38…` 四项 SHA 与仓库构建逐项一致。
- **生效方式**：仅 Client 侧改动（Host 未改）；安装后请用户**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（未创建任何重启任务/定时脚本/自动退出）。

## 5. 未验证 / 风险

- **未在手动重启后的 live desktop 上逐项点验**（规则：安装后不自动重启）：证据来自生产 bundle 的 Chrome 几何/截图、jsdom harness、全量单测与 bundle 校验。
- 横向缩放只改变数字字形宽度、不改变 10.5px 字号与 16px 行高。位数极长时（如 `999:59:59`）字宽约压到 56%（截图仍可读）；4 位以上小时会继续变窄但始终在槽位内、不裁剪。未做超大数字号的视觉走查。
- 修复依赖宿主字体提供 `tabular-nums`（已同时写 `font-feature-settings:'tnum' 1` 与数字右对齐；macOS 默认字体实测 1/2 同宽 6.88px）。若用户换用不支持 `tnum` 的自定义字体，胶囊外宽仍固定、不推动相邻胶囊，但单个比例数字的字内位置可能略变（本轮未覆盖该字体配置）。
- `compact` 不含计时胶囊是当前生产既有结构，不是本轮新增/回退；若后续密度统一设计让 compact 也渲染指标带，需沿用本槽位/缩放规则。
- 强制 252px 时 14 值均为 2 行（卡内容宽 226.0px，比自然宽 226.41px 少 0.41px，装不下 5 枚胶囊；与 v0.5.40 的 `30:31` 行为一致）；1440 自然 252.41px 时为 1 行。after 同一场景内所有时间值同一 layout signature，计时更新不会发生行数变化。
- 未改 `formatRunDurationCompact` / Host / `setInterval` 频率；最终输出以源码 diff 和上面验证为准。

## 6. 结论关键词

`positive` 外宽恒定
`positive` 行位置不抖
`positive` 长时数字不裁剪
`neutral` 仅 Client 修复
`warn` 需硬刷新/重开
