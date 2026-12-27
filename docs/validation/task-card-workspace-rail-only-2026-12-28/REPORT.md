# 任务卡：去掉 header 工作区淡底，只留 3px 工作区色轨（v0.5.24 · 2026-12-28）

> 范围：仅 `packages/dsh-commander` Client 卡片样式/色调函数与测试；未改 Host、native、DSH 宿主核心。
> 版本：`0.5.23 → 0.5.24`。
> 证据目录：`docs/validation/task-card-workspace-rail-only-2026-12-28/`（`shots/`、`evidence/`）。
> 上一轮（v0.5.23 加 header 淡底）的报告保留在 `docs/validation/task-card-workspace-tone-2026-12-27/`，未改写。

## 0. 结论

用户看完实装截图后的唯一要求：「保留轨道色条，但是吧 header 的背景色去掉」。本轮据此：

1. **保留** 左侧 3px 工作区色轨道：`styles.ts:891` `.dshc-board-card::before`、`styles.ts:887-890` 的 `--dshc-ws-rail` 默认值、`board-colors.ts:101-105` 的 12 条 `--dshc-ws-rail` 注入、`BoardPage.tsx:1890` 的 `data-workspace-tone` 全部不动（只把注释从"两处"改回"只留色轨"）。
2. **删除** header 工作区淡底：`styles.ts` 的 `.dshc-board-card-top::before` / `.dshc-board-card-head::before`（详细卡）、`.dshc-board-card[data-density='compact'] .dshc-board-card-head::before` / `.dshc-board-card-compact-workspace::before`（紧凑卡）、以及只为淡底服务的 `--dshc-ws-band` 变量与 `workspaceCardToneCss` 的 color-mix 输出；连带撤销 v0.5.23 为淡底加的 `position: relative`（顶行 / 标题行 / 紧凑工作区行）与 `> * { position:relative; z-index:1 }`。header 回到 v0.5.22 的中性底色（卡片底 `--dsw-alias-card-fill`），无替代色。
3. **不动** header 里的工作区 chip（`dshc-ws-chip`：文件夹 icon + 工作区名 + 原 chip 配色）。
4. 其余一律未动：布局、内容、排序、字号、行高、内边距、圆角、边框、间距、DOM 顺序、交互、五状态与紧凑密度；`assignWorkspaceTones` 与 `WORKSPACE_TONES` 色值未改。

## 1. 改了哪些文件（文件:行号）

- `packages/dsh-commander/src/client/styles.ts`
  - `:881-899` — 注释改为「只保留左缘 3px 工作区色轨」；`.dshc-board-card { --dshc-ws-rail: transparent; }`（去掉 `--dshc-ws-band`）；保留 `.dshc-board-card::before` 色轨与 `[data-motion-target='true']::before { display:none }`。
  - `:902-907`（原顶行块）— 去掉 v0.5.23 加的 `position: relative;`，恢复 v0.5.22 的 display/flex-wrap/gap/min-height。
  - 删除原 `.dshc-board-card-top::before`、`.dshc-board-card-head::before`、`> * { position:relative; z-index:1 }`；`.dshc-board-card-head` 恢复 `display:flex; align-items:flex-start; gap:8px; min-width:0`（无 position）。
  - `:1742` 起紧凑卡 — 删除 `head::before`、`compact-workspace::before`、`> *` 与 `.compact-workspace { position: relative; }`；恢复 `.dshc-board-card-compact-workspace { display:flex; align-items:center; min-width:0; height:16px; }`。
- `packages/dsh-commander/src/client/board-colors.ts:91-108` — `workspaceCardToneCss` 只输出 `--dshc-ws-rail: <tone.fg>;`（不再输出 `--dshc-ws-band` 的 color-mix）。
- `packages/dsh-commander/tests/client/board-styles.test.ts` — 移除 v0.5.23 加在顶行块上的 `position: relative` 断言（其余原有断言不动）。
- `packages/dsh-commander/tests/client/board-workspace-tone.test.ts` — 更新：`only the rail remains...`（断言 `dshc-ws-band` 不再存在于 STYLES、四种 header `::before` 均不存在、顶行/标题行/紧凑工作区行无 `position:relative`、`var(--dshc-ws-rail)` 全表只 1 处引用）；`dark and light theme rails stay readable...`（只测色轨对比度）；`workspaceCardToneCss emits the rail variable only (no band, no colour-mix)`。
- **未改**：`BoardPage.tsx`（`data-workspace-tone` 仍在 `:1890`）、`assignWorkspaceTones`、`WORKSPACE_TONES` 12 色值、`dshc-ws-chip` 样式。

## 2. 改动前 / 后对照与像素差分

基线 = v0.5.23 成品（`lib/client.js` SHA `eb87ced5…`，git `e71b77d`；HTML 用 `git archive e71b77d` 的 v0.5.23 源码 STYLES + v0.5.23 release tarball 内的 client.js 重新生成）。改动后 = v0.5.24（`lib/client.js` SHA `de340311…`）。同一夹具、固定时间锚点 + 冻结 `Date.now`，同数据 5 状态（1440×1534）。

| 对照 | 路径 |
|---|---|
| 改动前 5 状态（v0.5.23，有淡底） | `shots/before-five-states.png` |
| 改动后 5 状态（v0.5.24，只留轨道） | `shots/after-five-states.png` |
| 上下拼接对照 | `shots/before-after-five-states.png` |
| 改动前 / 后 紧凑密度 | `shots/before-compact.png` / `shots/after-compact.png` |

**像素差分（PIL，`evidence/pixel-diff.json`）**

| 对比 | 差分像素 | 分布 |
|---|---:|---|
| **v0.5.23 → v0.5.24**（本轮要求） | **59,820** | 全部在卡片 header 行内（y ≤ 标题底部）：淡底主体 **59,092** + 紧邻轨道的淡底/抗锯齿列 **728**（x ∈ [x0, x0+3] 的 header 部分）；**body/底行/操作行 0**；卡外 0 |
| v0.5.22 → v0.5.24（回看） | 2,202 | **全部在 3px 轨道列**：色轨仍在；header 0、body 0 |
| v0.5.22 → v0.5.23（上轮） | 61,465 | 轨道 2,373 + header 59,092 + body 0 |
| 紧凑密度 v0.5.23 → v0.5.24 | 52,008 | bbox (30,157)-(1410,206)，全部在紧凑卡 header 带内（卡高 51） |

- 采样：v0.5.24 在 (30,170)/(31,200) 等轨道像素仍是工作区色 `(140,201,239)` 等（与 v0.5.23 相差 ≤1，抗锯齿）；header 背景回到中性 `(27,30,35)`（同 v0.5.22）。
- 逐卡结构对比（detailed + compact 共 10 张，`evidence/cards-before.json` vs `cards-after.json`）：`text`、`order`、`classes` 全部相等；`tone` 属性不变（6/10/4/10/10）。
- 卡片高度两侧完全一致：`123 / 123 / 141 / 208 / 139`；紧凑 `51`。

## 3. 测试与回归（实读）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量测试 | **1326/1326 PASS**，0 fail | `evidence/test.log` |
| build（host + client + window） | PASS | 本次构建 |
| verify-bundle | `ok=true, failed=[]`，client.js 1,289,233 B | `evidence/verify-bundle.json` |
| 全量 client harness（37 脚本） | 全 PASS | `evidence/harness.log` |

产物 SHA（`evidence/built-sha256.txt`）：

- `lib/client.js` — `de340311791dcc65d75c0a1c58c0626d8e7bd3adb9c81d8e89b7aea59b72cc21`（1,289,233 B；v0.5.23 为 1,291,165 B）
- `lib/window.js` — `ca12b929112507cbe98ada5fcef9dc42a1d8c7dea242704830459dc2b1c4588a`（1,173,702 B；v0.5.23 为 1,175,532 B —— window 也打包 board-colors 模块，v0.5.23 的 6 处 `dshc-ws-band` 字符串随本轮一并消失）
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改，同 v0.5.22/v0.5.23）

**更新/新增断言为什么能失败**：旧 v0.5.23 有 `--dshc-ws-band`、4 个 header `::before`、顶行/标题行 `position:relative`、`workspaceCardToneCss` 的 color-mix 输出；新测试断言这些都不存在、`var(--dshc-ws-rail)` 只出现 1 处、`workspaceCardToneCss` 不含 `color-mix`，在旧实现上必然失败。原有色轨断言（3px、绝对定位、圆角、背景 var）未改仍过。

## 4. 「刻意没改」清单

- 左侧 3px 工作区色轨：`::before`、`--dshc-ws-rail`、`data-workspace-tone`、12 条 tone 注入、`assignWorkspaceTones`、`WORKSPACE_TONES` 色值全部未动。
- header 工作区 chip（`dshc-ws-chip` 文件夹 icon + 工作区名 + 其原有配色）原位原样，未新增第二处名称。
- 标题、需求名、会话、轮次（含待验收轮次切换 well）、结论词 chip、底部时间与时长、能力徽标、优先级、未读/待报/待确认/继续派发/排队中/运行中计时·步数徽标。
- 字号、行高、内边距（详细 8/10、紧凑 7/10）、gap 3、min-height 24、圆角 10、1px 边框、DOM 顺序、className、事件/按钮/aria-label/title。
- 五列状态色 / 列头状态点 / 状态角标；卡内仍不写状态词。
- 未改 Host、未改 native、未改 DSH 宿主核心；未动无关 dirty 文件（docs/prototypes/、prototype/*、docs/research/… 保持未跟踪原样）。

## 5. 未验证项与风险

- 未在重启后的 live desktop 页面逐项点击验收（规则：不自动重启）；证据来自真实构建产物单测/harness 与无头 Chrome 截图（真实 `lib/client.js` + 真实 STYLES）。
- 未截浅色主题 / 高 DPI / 其它字体；浅色主题色轨对比度按色值计算 ≥4.99:1。
- 既有 12 色工作区调色板中个别对在深色主题较近（blue/indigo ΔE76 6.4、orange/brown 9.9、violet/indigo 11.1；色盲模拟最差 0.4）；按「只保留轨道、其它不动」未改色板/色值，缓解是工作区 chip 名称文本始终可见。
- 未做可访问性与性能测量；hover/focus/动效层叠由既有 harness（board-motion / board-work-timeline / board-dependency-gate 等）回归覆盖。
- `lib/window.js` 也随构建更新（共享 board-colors 模块），安装后同样需要用户手动重启/硬刷新加载新 bundle（不自动重启）。

## 6. 发布与安装

见下节（发布后回填）。

- **版本**：`0.5.23 → 0.5.24`；发布前 `git fetch origin` 对齐 `origin/master` = `e71b77d`（v0.5.23），无并行改动。
- **实现提交**：`de0a6abe99c39900887800182d1f164785b06c0c`；**annotated tag** `v0.5.24`（tag object `a181a120…` → `de0a6ab…`，`git cat-file -t` = `tag`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.24>（`evidence/gh-release-view.json`）。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets.sha256`）：
  - `dsh-commander-0.5.24-release.tgz` — SHA256 `d8c1eebf801af66d410432e5d1370b900226f8f9868cbfe8d7087f447526bb82`（3,200,701 B；117 files；解包后无 `scripts.prepare`、version=0.5.24；`lib/client.js` `de340311…` / `lib/window.js` `ca12b929…` / native `ad975b38…` 与仓库构建一致）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38…`（5,799,808 B，native 未改）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **安装 desktop profile**：先备份旧包（0.5.23）到 `/tmp/dsh-commander-before-release-v0.5.24-20261228-015126/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`application: applied`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.24/dsh-commander-0.5.24-release.tgz` → **version 0.5.24，application `restart-required`**（`restartReason: unmanaged-plugin`，warnings []）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.24`、无 `prepare`、profile 依赖指向 v0.5.24 release tarball；安装后的 `lib/client.js` / `lib/window.js` / native shell SHA 与仓库构建逐项一致；已装 `client.js` 内 `dshc-ws-band` 出现 0 次、`dshc-ws-rail` 仍在。
- **生效方式**：仅 Client 改动 → 用户**手动重启 DSH**（或页面硬刷新 / ⌘R）加载新 client；未自动重启、未创建任何重启任务。

## 7. 结论关键词（≤16 字）

- `positive` 淡底已删，轨道仍在
- `neutral` header 回到中性底色
- `positive` 其余像素零变化
- `positive` 1326 测试全绿
- `risk` 已装未重启，待手动生效
