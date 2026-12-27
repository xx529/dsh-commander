# 任务卡「工作区色轨 + header 工作区淡底」（v0.5.23 · 2026-12-27）

> 范围：仅 `packages/dsh-commander` 的 Client 卡片（`BoardPage.tsx` / `board-colors.ts` / `styles.ts`）与测试；未改 Host、native、DSH 宿主核心。
> 版本：`0.5.22 → 0.5.23`。
> 证据目录：`docs/validation/task-card-workspace-tone-2026-12-27/`（`shots/`、`evidence/`）。

## 0. 结论

按用户在信号轨 v2 原型中选定的两点，只把两处视觉落进生产看板卡片：

1. **左侧 3px 色轨按工作区着色**（`::before`，绝对定位，几何复刻 v0.2.31 的 `border-left: 3px`）；
2. **header 区加工作区色淡底（14%）**，并沿用 header 里已有的工作区 chip（文件夹 icon + 工作区名，原位置原样式）——**没有新增第二处工作区名称**。

其余布局 / 内容 / 排版一字未动：未新增或删除任何文本、序号、标签、按钮；未动字号、行高、内边距、间距、层级顺序与交互。前后像素对比：**只有 2373 个色轨像素 + 59092 个 header 像素发生变化，卡内 body / 底部 / 操作行 0 像素变化**；卡片高度逐张一致（123/123/141/208/139）；五状态 × 详细/紧凑两种密度的卡片文本、子元素顺序、className 全等。

## 1. 两处改动是什么

| 处 | 位置 | 做法 |
|---|---|---|
| 左轨 | `styles.ts:891` `.dshc-board-card::before` | `position:absolute; inset:-1px auto -1px -1px; width:3px; border-radius:10px 0 0 10px; background:var(--dshc-ws-rail)`；绝对定位不参与盒模型 → 卡宽/内边距/换行不变 |
| header 淡底 | `styles.ts:911` `.dshc-board-card-top::before`（详细卡，覆盖顶行 + 标题行）＋ `styles.ts:1745` 紧凑卡两段伪元素（标题行 + 工作区行） | `background:var(--dshc-ws-band)`（同一色 14% `color-mix`）；`pointer-events:none; z-index:0`；`.dshc-board-card-top` / `.dshc-board-card-head` 只加 `position:relative`，内部元素 `position:relative;z-index:1` |

**工作区名称**：沿用 header 行里本来就有的 `dshc-ws-chip`（文件夹 icon + 工作区名 + chip 底），没有新增任何名字节点 / 文案 key。

## 2. 工作区色映射（复用现有 tone 机制）

- 既有机制：`assignWorkspaceTones(state.tasks.map(t => t.workspaceId))`（`board-colors.ts:107`，FNV-1a 首选槽位 + 冲突顺延，同一组工作区稳定）。卡片新增属性 `data-workspace-tone`（`BoardPage.tsx:1890`）与 chip 的 `data-tone` 取**同一个** `workspaceToneValue` → 同一个工作区在任何泳道 / 任何状态 / 刷新后都是同一色。
- 新增生成函数 `workspaceCardToneCss(theme)`（`board-colors.ts:102`）按 12 色槽位输出 `--dshc-ws-rail: <tone.fg>` 与 `--dshc-ws-band: color-mix(in srgb, <tone.fg> 14%, transparent)`；浅/深主题各一套，注入在 `styles.ts:1050` / `:1053`（与 chip 的 `--dshc-ws-*` 同源同索引）。
- 深色主题对比度（按实算）：12 个 `tone.fg` 对卡片底 `#1b1e23` 最低 **8.52:1**（brown），最高 12.20:1；淡底与卡片底最小可见差 1.32:1（棕），淡底上正文 `#e6e8eb` 最低 **9.02:1**；浅色主题 `tone.fg` 对白最低 **4.99:1**。
- 样例三工作区（本夹具）：`voice-gateway` → tone 6 `#8cc9ef`（cyan），`companion-life-ui` → tone 10 `#b3b9ff`（indigo），`dsh-commander` → tone 4 `#f7a6b8`（rose）。两两 ΔE76：**50.7 / 42.7 / 25.4**。
- **未知工作区**：不写 `data-workspace-tone` → 两个变量默认 `transparent`，外观与改动前一致。
- **说明**：调色板仍是既有 12 色，没有改任何 tone 色值（改色会影响既有工作区 chip 的颜色，属「别的不能动」）。既有 12 色中个别对（blue/indigo ΔE 6.4、orange/brown 9.9）本身较近；缓解是工作区名始终在 chip 里以文字给出（颜色不是唯一通道）。这是本轮遗留的已知风险，见 §7。

## 3. 改了哪些文件（关键行号）

- `packages/dsh-commander/src/client/board-colors.ts:91-109` — 新增 `workspaceCardToneCss()` + `WORKSPACE_CARD_TONE_CSS_LIGHT / _DARK`（不改 `WORKSPACE_TONES` 色值）。
- `packages/dsh-commander/src/client/styles.ts:13-17` — import 新常量；`:881-899` 卡片级工作区色变量 + 3px 色轨 `::before`；`:902-923` 顶行 `position:relative` + 顶行/标题行淡底伪元素；`:1049-1054` 注入浅/深主题卡片色调规则；`:1742-1757` 紧凑卡 header 区（标题行 + 工作区行）淡底。
- `packages/dsh-commander/src/client/BoardPage.tsx:1888-1890` — `<article>` 加 `data-workspace-tone`（与 `workspaceToneValue` 同源）。
- `packages/dsh-commander/tests/client/board-styles.test.ts` — 更新 2 条旧断言（左缘色条从「hover 状态色」改为「常驻工作区色」；顶行块加 `position: relative` 断言）。
- `packages/dsh-commander/tests/client/board-workspace-tone.test.ts`（新增）— 6 条：tone 只来自工作区、跨状态恒定、伪元素不参与盒模型、深/浅对比度、14% 同源、信息结构未变。
- `packages/dsh-commander/tests/client/harness/board-workspace-tone-shot.mjs`（新增夹具）— 用真实 `lib/client.js` + jsdom 渲染 5 状态（详细）+ 紧凑密度，产出 `five-states.html` / `compact.html` / `cards.json` 供前后对照与截图。
- `packages/dsh-commander/package.json` — `0.5.22 → 0.5.23`；`CHANGELOG.md` 0.5.23 条目。

## 4. 改动前 / 后对照

基线：`/tmp/v0522-baseline-client.js`（= 已安装 v0.5.22 的 `lib/client.js`，SHA `8d4e6086…`）。改动后：`lib/client.js` SHA `eb87ced5…`。夹具固定同一时间锚点与 `Date.now`，两次渲染逐字可比。

| 对照 | 路径 |
|---|---|
| 改动前 5 状态（1440×1534） | `shots/before-five-states.png` |
| 改动后 5 状态（同一组数据） | `shots/after-five-states.png` |
| 上下拼接对照（含说明条） | `shots/before-after-five-states.png` |
| 改动前 / 后 紧凑密度 | `shots/before-compact.png` / `shots/after-compact.png` |

- 像素差分（1440×1534，PIL）：变化像素 **62,153 = 色轨 2,373 + header 59,092 + 其余 0**（`evidence/pixel-and-structure-compare.json`）。
- 逐卡结构对比（`evidence/cards-before.json` vs `cards-after.json`，detailed + compact 共 10 张）：`text`、`order`（子元素 className 顺序）、`classes` 全部相等；只有 `tone` 由 `null` → 数字。
- 卡片高度：两侧完全相同 `123 / 123 / 141 / 208 / 139`；列内容 scrollHeight 相同（731）。
- 只有 `data-workspace-tone` 一个新属性；无新文本、无新 class、无新节点、无新 i18n key。

## 5. 测试与回归（实读）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量测试 | **1326/1326 PASS**（0 fail；新增 6 条，改动 2 条） | `evidence/test.log` |
| build（host + client + window） | PASS | 本报告 §5 |
| verify-bundle | `ok=true, failed=[]`，client.js 1,291,165 B | `evidence/verify-bundle.json` |
| 全量 client harness（37 脚本，含 smoke/interact/board-*） | 全 PASS | 终端输出 `[harness] PASS (...)` |
| 新增前后夹具对比 | text/order/classes 100% 相同；diff 只在轨道+header | `evidence/pixel-and-structure-compare.json` |

产物 SHA（`evidence/built-sha256.txt`）：

- `lib/client.js` — `eb87ced5e2afe725ee7a6d8a7307a99c3786dd486e48b907b9a234f6a90c5ccc`（1,291,165 B）
- `lib/window.js` — `07597eafe8a487c1ad8ee1408475b0df3879eff9b23860cde680425a70a63f49`
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改，同 v0.5.22）

**新增测试为什么在旧实现上会失败**：旧实现没有 `.dshc-board-card::before` 工作区色轨 / `[data-workspace-tone]` 规则 / `workspaceCardToneCss` 导出；生产卡片的 `<article>` 也没有 `data-workspace-tone` 属性。旧断言（左缘无 `::before`、顶层无色轨规则）会被新规则击穿，已按新契约改写。

## 6. 「刻意没改」清单

- 标题 / 需求名 / 会话 / 轮次（含待验收的轮次切换 well）/ 结论词 chip / 底部时间与时长 / 能力徽标 / 优先级 / 未读、待报、待确认、继续派发、排队中、运行中计时·步数徽标 —— 全部原位原样，无增删改字。
- 字号、行高、内边距（卡片 `padding: 8px 10px`、紧凑 `7px 10px`）、`gap: 3px`、`min-height: 24px`、`border-radius: 10px`、`border: 1px solid` —— 均未改。
- 卡片 DOM 结构、层级顺序、子元素 className 顺序、全部事件 / 按钮 / 交互、aria-label、title 提示 —— 未改。
- 没有新增/移动优先级到 header（原型里有，但生产优先级本来在需求行右侧，用户要求排版不动 → 不搬）。
- 没有新增第二处工作区名称（原型 header 名称由既有 `dshc-ws-chip` 承担）。
- 没有删除或修改既有 `--dshc-col-*` 五列状态色 / 列头状态点 / 状态角标；卡内仍不写状态词（状态仍只在泳道列头）。
- 没有改 `WORKSPACE_TONES` 的 12 组色值；没有改 tone 分配算法（`assignWorkspaceTones` 原样）。
- 未改 Host、native 源码、DSH 宿主核心；未动无关 dirty 文件（`docs/prototypes/`、`prototype/*`、`docs/research/…` 保持未跟踪原样）。

## 7. 未验证项与风险

- **未在用户 desktop profile 重启后的 live 页面做点击验收**（规则：不自动重启 DSH）。证据来自真实构建产物的单测 / harness / 无头 Chrome 截图（jsdom 序列化真实渲染 + 真实 STYLES）。
- 未在真实 DSH 宿主（浅色主题、高 DPI、Windows/Linux 字体）下逐档目检；浅色主题对比度按色值计算已 ≥4.99:1，未截图。
- 既有 12 色工作区调色板中个别对在深色主题较近（blue `#9db8ff` vs indigo `#b3b9ff` ΔE76 6.4，orange/brown 9.9，violet/indigo 11.1；色盲模拟最差 0.4）。按「只加两处、其余不动」未改色板；缓解：工作区名始终在 chip 文本里。三个样例工作区两两 ΔE ≥25.4。若需更硬的可辨性，需要用户批准改调色板（会改变既有 chip 颜色）。
- 未做真实截图以外的可访问性与性能测量（新增规则只有 `::before/::after` 与两层伪元素，无 JS 运行开销）。
- 未验证 hover / focus 时 `data-motion-target` 之外的特殊浮层（如 Timeline 徽章 / 依赖连线）与新伪元素的层叠；已通过全量 harness（含 board-motion / dependency-gate / work-timeline）回归。

## 8. 发布与安装

见下节（发布后回填）。

- **版本**：`0.5.22 → 0.5.23`；发布前 `git fetch origin` 对齐 `origin/master` = `73c1298`（v0.5.22），无并行改动。
- **实现提交**：`ecdae85e3063c56e91cbccdc7f7c756b44485e10`；**annotated tag** `v0.5.23`（`git cat-file -t` = `tag`，tag object `84eedfc4…` → `ecdae85…`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.23>（`evidence/gh-release-view.json`）。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets.sha256`）：
  - `dsh-commander-0.5.23-release.tgz` — SHA256 `f4cb33276f707bbba37f2cabb2c7b3c59193ad5654050207655a5455d5cd2ff6`（3,201,579 B；117 files；解包后无 `scripts.prepare`、version=0.5.23；`lib/client.js` `eb87ced5…` / `lib/window.js` `07597eaf…` / native `ad975b38…` 与仓库构建一致）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B，native 未改，同 v0.5.22）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **安装 desktop profile**：先备份旧包（0.5.22）到 `/tmp/dsh-commander-before-release-v0.5.23-20261228-013015/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`application: applied`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.23/dsh-commander-0.5.23-release.tgz` → **version 0.5.23，application `restart-required`**，`restartReason: unmanaged-plugin`，warnings []；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.23`、无 `prepare`、profile 依赖指向 v0.5.23 release tarball；安装后的 `lib/client.js` / `lib/window.js` / native shell SHA 与仓库构建逐项一致（`eb87ced5…` / `07597eaf…` / `ad975b38…`）。
- **生效方式**：仅 Client 改动 → 用户**手动重启 DSH**（或硬刷新页面 / ⌘R）加载新 client；本轮未自动重启、未创建任何重启任务。

## 9. 结论关键词（≤16 字）

- `positive` 只加两处，布局像素零变
- `neutral` 色轨复用既有工作区 tone
- `positive` 五状态详细与紧凑均通过
- `warn` 既有 12 色有个别近色对
- `risk` 已装未重启，生效待用户
