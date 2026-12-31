# 任务卡 chip 悬停浮窗「底色发灰、文字发虚」修复（v0.5.60，第 1 轮 task_mybc7kfh05baac）

- 日期：2026-12-31（Asia/Shanghai）
- 任务卡：`task_mybc7kfh05baac` · 第 1 轮
- 用户原话：「在 dsh 内的任务卡 chip 悬停浮窗，这个底色和文字看着模糊掉了，不好看」
- 用户截图：任务卡「调研 DSH 0.4.1-alpha.1 的 Agent、Chat 与 Traditional 模式核心区别」悬停模型 chip → 「会话模型」浮窗（用户附图已复制到 `evidence/user-before.png`）
- 基线：`b81f411`（v0.5.59 发布文档）／`b8b4532`（v0.5.59 实现）
- 性质：Client 样式修复 + 单测/harness 断言 + 发补丁版 v0.5.60 + desktop profile 安装（`restart-required`，**未自动重启**）

## 0. 结论先行

1. **根因不是模糊滤镜、也不是半透明叠加**：真实 Chrome 实测 `backdrop-filter:none`、`filter:none`、`text-shadow:none`、`opacity:1`、`mix-blend-mode:normal`。根因是浮窗底色用了 DSH 的 **`--dsw-alias-bg-overlay`**：在 DSH 深色主题里它是中灰 `#61666b`（浅色 `#e9ecf2`），而浮窗文字使用的 `label-primary/secondary/tertiary` 是按深色表面设计的。深色下 `label-tertiary` 对 `#61666b` 仅 **2.72:1**、`secondary` **3.85:1**（均低于 WCAG AA 4.5:1，且 11.5px 小字）——小字低对比抗锯齿看起来就像蒙了一层雾。
2. **修复**：`.dshc-metric-tip` 与箭头 `::before` 改用 DSH 弹出面板同源的**不透明实色表面 `--dsw-alias-bg-layer-2`**（深色 `#2c2c2e` / 浅色 `#fff`）；标签/说明提到 `label-secondary`、值提到 `label-primary`；同时把 140ms 入场动画里的 `scale(.992)` 去掉（只保留 opacity 淡入，避免动画期间亚像素缩放让文字临时发虚）。**宽度 288px、位置/翻转/12px 圆角/全部交互与内容结构不变。**
3. **影响面**：原 7 类（运行时长 / 步数 / 本轮 Token / 上下文 / 智能体 / 能力 / 优先级）+ 模型（v0.5.58 起的第 8 类）**共用同一 `.dshc-metric-tip` 类** → 全部 8 类都受影响，全部一并修复。Chrome 深色实测新的浮窗底色 `rgb(44,44,46)`、浅色 `rgb(255,255,255)`，均 alpha=1。
4. **对比度**（真实 DSH token）：深色 title/hero `5.55 → 13.34`、label `2.72 → 9.25`、value `3.85 → 13.34`；浅色 label `4.90 → 5.80`、value/title `15.97 → 18.90`。真实 Chrome 对全部 8 类文本探针（title/hero/label/value/kicker/note/能力来源胶囊/teammate/Token 行/智能体行）在深色+浅色下最小对比度 **5.80:1**。
5. **为什么以前测试没拦住**：harness 用的 `WINDOW_STYLES` 只带原生壳近似 token 集，**没有定义 `--dsw-alias-bg-overlay`**，旧写法 `var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2))` 在 harness 里会落到 fallback 的 `bg-layer-2`，所以一直是「正常」的。本轮新增 `tests/client/harness/host-theme.mjs`，给 Chrome 夹具注入 DSH 宿主真实 alias token（含 `bg-overlay=#61666b`），并新增 7 条 Chrome 断言（不透明度 / 底色 / 无滤镜阴影 / 对比度 / 动画 transform）；单测新增 1 条。
6. **验证**：typecheck PASS；全量单测/集成/client **1539/1539 PASS**；build（host/client/window）PASS；verify-bundle `ok:true`；`board-metric-tooltip.mjs` **109/109**（原 105 + 4 条）、`board-session-model.mjs` **52/52**（原 49 + 3 条）；全量 client harness **50 脚本 PASS**。
7. **发布/安装**：v0.5.60，Release 资产与 desktop profile 安装核对见 `docs/validation/release-v0.5.60-2026-12-31/REPORT.md`；安装返回 `restart-required` → **需用户手动完全退出并重开 DSH**（未自动重启）。

## 1. 根因定位（实读 + 真实渲染）

### 1.1 代码与 DSH 主题 token

- `packages/dsh-commander/src/client/styles.ts`（修复前）：
  - `.dshc-metric-tip { … background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2)); … }`
  - `.dshc-metric-tip::before { … background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2)); … }`
  - 文字：title/hero `label-primary`；`.dshc-metric-tip-label`、`.dshc-metric-tip-kicker`、`.dshc-metric-tip-note` 等 `label-tertiary`；`.dshc-metric-tip-value` 等 `label-secondary`。
  - `@keyframes dshc-metric-tip-in { from { opacity: 0; transform: translateY(-2px) scale(.992); } to { opacity: 1; transform: none; } }`
- DSH 宿主 token（本机 `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar` 内 Web 壳样式 `body{…}` / `body[data-ds-dark-theme]{…}`）：

| token | 浅色 | 深色 |
|---|---|---|
| `--dsw-alias-bg-overlay` | `#e9ecf2` | **`#61666b`**（中灰） |
| `--dsw-alias-bg-layer-2` | `#fff` | **`#2c2c2e`** |
| `--dsw-alias-label-primary` | `#0f1115` | `#f9fafb` |
| `--dsw-alias-label-secondary` | `#61666b` | `#cfd3d6` |
| `--dsw-alias-label-tertiary` | `#81858c` | `#adb2b8` |

`--dsw-alias-bg-overlay` 在 DSH 里是「overlay」语义的浅灰层（浅色 `#e9ecf2` / 深色 `#61666b`），不是给深色浮窗用的表面色；旧代码的 fallback 只有在该变量**未定义**时才生效，而真实 DSH 定义了它，所以浮窗永远是中灰底（原 7 类与 model 共用）。

### 1.2 真实渲染复现（before）

用无头 Chrome CDP 加载真实 `lib/client.js` 渲染的 `zh-model` fixture，并注入 DSH 宿主真实 alias token（`--dsw-alias-bg-overlay:#61666b` 等），量 `getComputedStyle`：

| 项 | 修复前（深色） |
|---|---|
| 浮窗背景 | `rgb(97, 102, 107)`（= `#61666b`，alpha=1） |
| backdrop-filter / filter / text-shadow | `none` / `none` / `none` |
| opacity / mix-blend-mode | `1` / `normal` |
| title / hero | `rgb(249,250,251)` → 对底 `5.55:1` |
| label / kicker | `rgb(173,178,184)` → `2.72:1` |
| value | `rgb(207,211,214)` → `3.85:1` |

复现出的截图（`evidence/before-model-dark.png`）与用户附图的底色 `#61666b`、整体雾感一致；用户截图副本为 `evidence/user-before.png`。

### 1.3 为什么旧 harness 没发现

`packages/dsh-commander/src/client/window-styles.ts` 的 native-shell 近似 token 表**没有** `--dsw-alias-bg-overlay`；client harness 的 Chrome 夹具之前只加载 `WINDOW_STYLES + STYLES`，旧写法在夹具里回退成了 `--dsw-alias-bg-layer-2`（旧的既有断言只检查「深色与浅色 bg 不同且浅色够亮」），所以 105 条断言全绿却在 live 翻车。本轮把真实宿主 token 补齐到 `tests/client/harness/host-theme.mjs` 并在两个相关 harness 注入，直接让旧代码在新断言下失败（底色断言期望 `rgb(44,44,46)`，旧代码是 `rgb(97,102,107)`；对比度断言也会低于 4.5）。

## 2. 修复内容

`packages/dsh-commander/src/client/styles.ts`（只改 `dshc-metric-tip*` 这一块）：

| 项 | 修复前 | 修复后 |
|---|---|---|
| 浮窗 + 箭头底色 | `var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2))` | `var(--dsw-alias-bg-layer-2)`（不透明实色表面） |
| `.dshc-metric-tip-label` / `-kicker` / `-note` / `-agent-status` / `-teammate` / `-cap-tag` / `-type-count` / `-agent-sub` | `label-tertiary`（agent-sub 原 `label-quaternary` 在 DSH 中未定义） | `label-secondary` |
| `.dshc-metric-tip-value` | `label-secondary` | `label-primary`（tokens/agents 的值原本就是 primary，保持一致） |
| 入场动画 | `translateY(-2px) scale(.992)` → `none`（140ms） | 仅 `opacity: 0 → 1`（140ms，`prefers-reduced-motion` 仍为 none） |

`--dsw-alias-bg-layer-2` 与 DSH 自己的 surface/弹出面板一致（asar 中 `surface` 类用的就是 `background:var(--dsw-alias-bg-layer-2)`）。深色下 `#2c2c2e` 比卡片 `--dsw-alias-card-fill`（`#212123`）略亮、配 `border-l2` + shadow 保持浮起层次；浅色下为白色，配边框/阴影仍与页面区分。

**未改**：288px 宽度（列表类型沿用 336px）、12px 圆角、placement/翻转/箭头 `--arrow-x`、`position:fixed; z-index:35`、所有 hover/focus/Esc/热切换/滚动/ARIA/只读结构、`.dshc-wtl-pop`（另见 §6）。

## 3. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/styles.ts` | 浮窗/箭头底色换 `layer-2`；正文/标签对比度 token 提升；动画去掉 scale；注释记录根因 |
| `packages/dsh-commander/tests/client/metric-tooltip.test.ts` | 新增 `v0.5.60:` 样式回归单测（底色/箭头 token、无 `bg-overlay`、无滤镜/阴影、动画无 transform、label/value/kicker/note token） |
| `packages/dsh-commander/tests/client/harness/host-theme.mjs`（新增） | DSH 宿主真实 alias token CSS + `parseCssRgb/relativeLuminance/contrastRatio` |
| `packages/dsh-commander/tests/client/harness/board-metric-tooltip.mjs` | 注入宿主 token（含 `bg-overlay`）；新增 4 条 Chrome 断言：7 类深色底色、浅色底色、无滤镜/阴影/transform、全部文本探针 ≥4.5:1 |
| `packages/dsh-commander/tests/client/harness/board-session-model.mjs` | 注入宿主 token；新增 3 条 Chrome 断言：model 浮窗不透明 layer-2 底色、无滤镜/阴影/transform、文本对比度 ≥4.5:1 |
| `packages/dsh-commander/package.json` | 版本 `0.5.59` → `0.5.60` |
| `CHANGELOG.md` | 新增 `0.5.60` 条目 |
| `docs/validation/task-card-metric-tooltip-contrast-2026-12-31/REPORT.md` + `evidence/` | 本报告与证据 |

## 4. 截图（before/after）

- `evidence/before-after-model-dark.png` — 深色模型浮窗并排对比（left before / right after）：

![before/after model dark](evidence/before-after-model-dark.png)

- `evidence/user-before.png` — 用户原始附图（红框圈出浮窗）；`evidence/before-model-dark.png` — 修复前用真实 DSH token 在无头 Chrome 复现（底色 `#61666b`）。
- `evidence/after-model-dark.png` — 修复后同夹具深色；`evidence/after-model-light.png` — 浅色；`evidence/after-session-model/en-model.png` — 英文。
- `evidence/after-metric-tooltip/` — 原 7 类浮窗在深色/浅色/英文下的 23 张 Chrome 截图（zh-duration / steps / tokens / context / agents / capability / priority、en-*、light-* 等）；均来自真实 `lib/client.js` + Chrome。
- 几何/文本探针结果在 `evidence/board-metric-tooltip-result.json`、`evidence/board-session-model-result.json`；实测数值在 `evidence/computed-style-before-after.json`、`evidence/host-theme-tokens.txt`。

## 5. 验证记录

环境：本机 Node 22.22.2（typecheck/test/build）、Node 24.21.0 + `/tmp/dshc-harness-modules`（client harness，含 Chrome CDP）。

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **1539/1539 PASS**（新增 1 条） |
| `pnpm --filter dsh-commander build`（host + client + window） | PASS；`lib/client.js` 1,461,052 B |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`（sizeBytes 1461052） |
| `board-metric-tooltip.mjs`（Node 24.21） | **109/109 PASS**（+4 条；23 张截图） |
| `board-session-model.mjs`（Node 24.21） | **52/52 PASS**（+3 条；6 张截图） |
| 全量 client harness（`run-harness.mjs`，50 脚本） | **50 脚本 PASS**（见 `evidence/full-harness.log`） |
| Chrome 实测：深色 8 类底色 | `rgb(44, 44, 46)`，alpha=1（8 类） |
| Chrome 实测：浅色底色 | `rgb(255, 255, 255)`，alpha=1 |
| Chrome 实测：backdrop-filter / filter / text-shadow / 混合模式 | 全部 `none`/`normal`；稳定态 `opacity:1; transform:none` |
| Chrome 实测：全部文本探针最小对比度（深色+浅色，8 类） | **5.80:1**（≥4.5:1） |
| 既有几何回归 | 紧凑浮窗 288px、列表 336px、下方 gap 8px、优先级中英各单行等 105 条旧断言全部保留通过 |
| 交互回归 | hover 350/focus 0/离开 120/热切换 80、Esc 保留焦点、↑↓/PageUp/PageDown、aria-describedby、滚动、触屏抑制、SSE 原地刷新（原 harness 断言全过） |

补充：`pnpm --filter dsh-commander test` 的 1539 包含新单测；`board-metric-tooltip` 由 105 → 109、`board-session-model` 由 49 → 52，均在各自 `evidence/*.log` 中留有完整输出。

## 6. 未覆盖 / 待确认

- **live 生效待用户手动重启**：v0.5.60 已发布并安装到 desktop profile，但插件安装返回 `restart-required`（`unmanaged-plugin`）；按仓库规则**未自动重启、未杀进程、未调用 osascript**。请手动完全退出并重开 DSH 后再看 live 浮窗。
- 本轮**未做 live CUA 复验**（重启前 live 仍是 v0.5.59 的旧样式；重启后的复验待用户操作后另行进行）。before 使用用户附图 + 注入真实宿主 token 的无头 Chrome 复现；after 为同一真实 `lib/client.js` 的 Chrome 渲染，不是 live 窗口截图。
- **范围外观察**：`.dshc-wtl-pop`（进度徽章点击浮层）在 `styles.ts:1523/1531` 也用了 `var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2))`，同样可能发灰；它不属于任务卡 chip 悬停浮窗，且 `tests/client/work-timeline-styles.test.ts` 有对旧 token 的断言，本轮按「只改本任务相关文件、其它功能不变」未动它，留待单独跟进。
- 智能体任务行的 tone 色（working/pending/done，如 `--dshc-col-running` 等）属于语义状态色，未纳入统一 4.5:1 探针；其余中性正文/标签/说明均已覆盖。
- 浅色 `label-tertiary` 仍只有 3.71:1（#81858c on #fff）；浮窗内所有文本已改走 secondary/primary，不再用 tertiary，故不影响本浮窗；其它组件沿用宿主原样。
- 动画由「opacity + translateY + scale」改为仅 opacity 淡入，是本次唯一超出纯颜色/对比度的微调（目的：消除 140ms 缩放期间文字发虚）；时长 140ms、缓动、`prefers-reduced-motion` 行为不变。

## 7. 结论关键词（3–5）

**bg-overlay 中灰根因** · **实色 layer-2 底色** · **文字对比度 2.7→9.25** · **8 类浮窗统一** · **需手动重启生效**
