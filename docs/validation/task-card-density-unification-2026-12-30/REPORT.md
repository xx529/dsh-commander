# 第 3 轮实现：任务卡「详细 / 紧凑」统一（v0.5.45 · 2026-12-30）

- 任务：`task_my8r3vhle989d0`（「产出任务卡详细与紧凑统一设计效果图」第 3 轮 · 代码实现）。
- 基线：`master` `4c2752a`（v0.5.44 发布 + desktop 安装核对之后）；实现前「before」＝已安装 desktop `dsh-commander@0.5.44` 的 `lib/client.js`（SHA `25e1ca084e03aece5b81…`），保存在 `/tmp/dshc-v0544-client.js`；v0.5.44 源码快照在 `/tmp/dshc-design-baseline-v0.5.44`。
- 已确认设计：[`docs/design/task-card-density-unification/round2/README.md`](../../design/task-card-density-unification/round2/README.md)（round2 设计稿 + 07 对齐图；不重做设计）。
- 范围：仅 Client UI/样式（`BoardPage.tsx` / `styles.ts` / `locales.ts`）与测试、harness、文档；**未改 Host、任务状态机、数据语义**。
- 并行任务：工作树有「计时胶囊预设固定宽」（task_my8qx4p7d4b96d）在同区改动。本报告与本轮提交**只纳入我们自己的改动**，并保留其已合入/未合入内容（详见 §4 合并说明）。

## 0. 结论

1. **紧凑 = 同一张详细卡收起正文，不是另一套列表**：紧凑态现在渲染且只渲染 **顶行（workspace chip + 状态徽标）→ 标题（15/600/20，2 行 clamp，右侧密度按钮）→ 指标胶囊行（`.dshc-card-metrics`：时间 / 步数 / tokens / 上下文 / 优先级 / 待验收结论徽章）**；需求、会话（含未绑定会话）、待验收轮次与结论词面板、依赖条、Timeline、受阻原因、运行活动、footer、hover 任务操作条、继续派发 pending/composer 全部**不渲染**。
2. **旧紧凑专属样式全部删除**：不再有 `[data-density='compact']` 的 12.5/16 标题、9.5px chip、7px 内边距、5px 列间距、compact-workspace / BoardActivityCompact；紧凑与详细共享 12px 内边距、6px gap、10px 圆角、1px 边框、card-fill 底、3px 工作区色轨、22px chip、15/600/20 标题与容器查询（≤208 → 14/19）。
3. **密度按钮统一挂标题行右端**：`.dshc-board-card-head { position:relative; padding-right:30px }` 内绝对定位 `top:-3px; right:0; 26×26; radius 6` → 相对卡片外框 **right 13.0 / top 38.0 @1440**（8 卡 × 2 密度全一致）；1024 时 right 仍 13，top = 38 或 64（带徽标 4 张卡顶行换行 48px），**逐卡详细⇄紧凑完全相同（Δ=0）**。按钮是同一个 DOM 节点，`aria-expanded` 随状态翻转，焦点保留。
4. **状态徽标恢复基线对齐**：顶行 `padding-right` 归零（v1 的 24/16px 槽位删除）；带徽标 4 样例（未读 / 待报 / 待确认 / 排队中）右缘 **13.0px**，与无按钮基线完全一致。
5. **实测高度**（同一 8 卡 / 5 列夹具，Chrome 生产构建，1440/1024 暗色）：1440 详细 198–325 / **紧凑 101–121**（均值 118.5）；1024 详细 215–351 / **紧凑 118–144**。1440 紧凑 101px 为单行标题的 blocked 卡、其余 2 行为 121。与 v0.5.44 旧紧凑 51px 相比为 ×2.0–2.4；相对详细为 **37–61%**（均值 51%）。
6. **验收**：typecheck PASS；全量单测 **1442/1442 PASS**；build/verify-bundle PASS；全量 client harness PASS（含新增 `board-density-unified.mjs` **30/30** Chrome 几何）；before/after 生产构建截图 + `geometry.json`（`shots/`、`evidence/`）。发布安装见 §4。

## 1. 改动文件:行

> 行号以发布提交后的文件为准（`git diff` 可核）。

### 1.1 生产代码

- `packages/dsh-commander/src/client/BoardPage.tsx`
  - `:366-381`：`BoardCardDensityToggle` —— 去掉 `floating` 分支与 `dshc-board-card-icon` class，统一 `dshc-board-card-density-toggle`；新增 `aria-expanded={target === 'compact'}`。
  - `:2215-2263`：卡片 JSX 重排 —— **顶行、标题、`BoardCardMetrics` 无条件渲染**（紧凑、详细都走同一组节点）；`BoardCardDensityToggle` 放进 `.dshc-board-card-head`（标题按钮之后）；删除紧凑专属 `dshc-board-card-compact-workspace` / `BoardActivityCompact` 分支与 `compact && ownerTag` 分支；**`{compact ? null : (<> … </>)}` 从指标胶囊行之后才开始包住身份/验收面板/依赖/Timeline/活动/footer/操作条/composer**。
  - `:2460-2488`：footer 的 `.dshc-board-card-actions` 删除密度按钮与 `dshc-board-card-action-sep` —— 操作条只剩任务动作（预览会话 / 继续派发 / 暂停 / 补投 / 取消 / 验收 / 归档）。
  - `:20-22`（合并说明）：保留并行任务已加的 `durationWidthPlaceholder` import / `valuePlaceholder` 计时占位逻辑（非本轮）。
- `packages/dsh-commander/src/client/styles.ts`
  - `:917-920`：`.dshc-board-card-head` 增加 `position: relative; padding-right: 30px`（26 按钮 + 4 间距）。
  - `:1417-1440`：`.dshc-board-card-density-toggle` 新锚点样式：`position:absolute; top:-3px; right:0; 26×26; border-radius:6px; box-sizing:border-box`；`display:inline-flex` 居中 14px 图标；常态 `opacity:0; pointer-events:none`；`:hover` / `:focus-visible` / `:focus-within` 显示；`@media (hover:none)` 常显；hover 底色、`:focus-visible` 2px 环。
  - `:1720-1721`：删除旧的 `[data-density='compact']` 全部规则与本文件前的 `compact-workspace` 规则（含 `.dshc-board[data-density='compact'] .dshc-board-column-body { gap:5px }`）；仅留说明注释。
- `packages/dsh-commander/src/client/locales.ts`
  - `:812` / `:2063`：`board.density.compactHint` zh/en 改为描述新紧凑（保留工作区 / 状态徽标 / 标题 / 指标行，收起正文）。
- 未改：Host、任务状态机、`board.ts`、`types.ts`、数据契约及本轮无关文件。

### 1.2 测试 / harness

- `tests/client/board-styles.test.ts`：把旧「compact 51px / 12.5 字体 / 7px 内边距 / 20×18 浮动按钮」断言替换为 v2 规则（无 compact-only 样式；按钮 26×26 / top -3 / right 0 / 6px 圆角；head 30px 右槽位；顶行无 padding；hover/focus/hover:none）。
- `tests/client/card-layout.test.ts`：顶行/标题结构断言更新为 v2（顶行和指标行无条件渲染；head 放标题 + 唯一 `BoardCardDensityToggle`；`{compact ? null :` 只在指标行之后；`aria-expanded`；footer 操作条不再有分隔线）。
- `tests/client/board-workspace-tone.test.ts`：head 现在成为锚点定位上下文（`position:relative` + `padding-right:30px`），旧 compact-workspace 移除；仍保持无 `::before` 着色。
- `tests/client/harness/board-density.mjs`：适配新结构（head 锚点、紧凑保留 top+metrics+badge、`aria-expanded`、节点同一、unread badge 保留）；45/45 PASS。
- `tests/client/harness/board-unified-card.mjs`：紧凑截图断言改为顶行+标题+指标行保留、身份/底行/活动收起。
- `tests/client/harness/board-activity-shot.mjs`：紧凑不再显示 legacy activity（v0.5.44 设计）；连同活动行收起。
- `tests/client/harness/board-duration-width.mjs`：紧凑现在也保留指标胶囊行 → 紧凑断言从「无 metrics」改为「5 项 metric 保留 + 无重叠/溢出」；合并并行任务的占位宽度逻辑后仍全过。
- `tests/client/harness/interact.mjs`：footer 操作条动作顺序去掉 toggle-density（为 open → repair → cancel / open → pause → cancel），并断言按钮在 head。
- `tests/client/harness/run-harness.mjs`：注册新 Chrome harness。
- **新增** `tests/client/harness/board-density-unified.mjs`：Chrome 真实布局（详见 §2）。
- `tests/client/harness/README.md`（并行任务更新）已记录密度统一 harness 的边界。

## 2. before / after 证据

### 2.1 结果（1440 / 1024，同一夹具）

| 指标 | before v0.5.44 | after v0.5.45 | 说明 |
|---|---|---|---|
| 1440 详细高度（8 卡） | 198,198,198,278,199,325,245,198 | 198,198,198,278,199,325,**265**,198 | 仅 t-review-2 因标题区 30px 槽位多折一行（245→265）；其余 7 张不变 |
| 1440 紧凑高度（8 卡） | 51 × 8 | **121,121,121,121,101,121,121,121** | 详细 37–61%（均值 51%）；v1 74–94 下方 +27/卡（指标行 21 + gap 6） |
| 1024 详细高度 | 215–351 | 215–351 | 不变 |
| 1024 紧凑高度 | 51 × 8 | **118–144** | ≤208 标题 14/19；4/8 卡顶行换行 48px → top 64；其余 38 |
| 1440 详细/紧凑锚点（逐卡） | 详细：`left 73.4–188.4 · top 167–295 · 22×20`；紧凑：`left 228.4 · top 4 · 20×18`；Δ 示例 +85/−244 | **right 13 / top 38 / 26×26**（两密度逐卡 Δ=0，节点相同） | 8 卡 × 2 密度验证：25 组 bbox 全等（max Δ=0） |
| 1024 锚点 | 详细 left 81–117 etc / 紧凑 145.2 · top 4 | **right 13 / 26×26**；top 38（4 卡，单行顶行）/ 64（4 卡，顶行 48px）逐卡一致 | v0.5.44 同样有 4 卡顶行换行 48px；新锚点不改变该换行 |
| 状态徽标右缘（带徽标卡） | 详细 13px（无按钮基线）；紧凑无徽标 | **13.0px**（4 样例，两种密度） | 顶行 padding-right 归零；v1 的 37px 已消失 |
| 容器样式（1440，紧凑） | padding `7px 10px`、gap `3px`、标题 `12.5/16`、chip `16` | **padding 12、gap 6、标题 15/20、chip 22**（与详细相同） | 全部走现有 token / 容器查询 |
| 溢出/裁剪/重叠 | — | 0（8 卡×1440/1024×两密度：`scrollWidth−clientWidth`=0、descendant overflow 0、胶囊重叠 0、flag-anchor 重叠 0） | Chrome getBoundingClientRect |

- 几何原始数据：`evidence/geometry.json`（before/after × 1440/1024 × 两种密度）+ 汇总 `evidence/summary.json`。
- 截图：`shots/before-{detailed,compact}-{1440,1024}.png`、`shots/after-{detailed,compact}-{1440,1024}.png`、`shots/after-{detailed,compact}-1440-light.png`（真实生产 bundle，Chrome 1440×900 / 1024×768）。
- 对照：[`shots/before-compact-1440.png`](shots/before-compact-1440.png) → [`shots/after-compact-1440.png`](shots/after-compact-1440.png)（另：`before-detailed-1440.png` → `after-detailed-1440.png`）。
- 按钮 bbox 差：`evidence/summary.json → anchor_card_relative_equal_1440 = 0 / anchor_card_relative_equal_1024 = 0`；single-card override 快照实测锚点屏幕坐标差 0（`board-density-unified.mjs`）。
- 说明：chips 与锚点对齐图见 round2 `shots/07-chip-alignment.png`（草图）；本轮 after 截图取自生产 bundle。真 UI 上所有 4 个带徽标样例的 flags 右缘 = 13.0px（`alignment` 值写入 `board-density-unified.mjs` 断言）。
- 已知设计代价（用户已接受）：标题文本区让出 30px（1440 226→196；1024 143→113）。1440 仅 t-review-2 多折一行（245→265）；1024 下部分 2 行标题多截断几个字（如 running「…为会话及子代理合计」→「…为会话及…」）。这来自已确认 round2 的 `padding-right:30px` 槽位。

### 2.2 Chrome 几何 harness（`board-density-unified.mjs`）断言摘要

- 8 卡 / 6 状态（proposed×2 / queued / running / blocked / review×2（未读 + 待报）/ done）——1440 detailed 198–325、compact 101–121；1024 detailed 215–351、compact 118–144。
- 1440 详细 anchor 全部 `26×26 right13 top38`；compact 逐卡 bbox 与 detailed 相等（相对卡片坐标，最大差 0）。
- 单卡 override 快照（只有 `t-running`=compact，等同点击后的 React 输出）：卡片顶部与锚点屏幕 bbox 不变（Δ=0），高度 278→121，下方卡片不变；top/head/metrics 保留、正文/操作条隐藏。
- 1440 flags 右缘 13 / 顶行 **无 padding-right**；1024 一样（带徽标卡 flags 右缘 13，无重叠）。
- 容器样式 detailed⇄compact 完全一致：padding 12 / gap 6 / radius 10 / 同 bg / 同 border-top / 同 title font & line-height / chip 高 22；1024 title 14/19。
- 1440/1024、暗/亮、强制宽度 164/208/252（`forcedWidthCss`）：无横向溢出、无子元素越界、无胶囊相互重叠、无 flag-anchor 重叠（metricOverlap=0）。
- 总计 **30/30** PASS；结果 JSON：`packages/dsh-commander/tests/artifacts/board-density-unified/result.json`（默认 outDir），另有 `fixture-detailed.html` / `fixture-compact.html` / `fixture-override.html` 可复查。
- jsdom `board-density.mjs` 45/45：单卡点击 → 同一 DOM 节点、aria-expanded 翻转、焦点保留、不打开详情；全局切换/覆盖表持久化/侧栏同步保持。

## 3. 测试 / 构建验证

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1442/1442 PASS** | `evidence/test.log` |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） | `evidence/build.log` |
| `verify-bundle.mjs` | PASS | `evidence/verify-bundle.json` |
| 全量 client harness | **45 脚本 / 42 份汇总 / 2376 checks / 0 FAIL**（含新 `board-density-unified.mjs` 30/30） | `evidence/harness.log` |
| `board-density-unified.mjs` | **30/30** | `evidence/density-unified-result.json` / `tests/artifacts/board-density-unified/result.json` |
| `board-duration-width.mjs`（合并并行任务后） | 408/408（由并行计时任务报告） | 见 v0.5.44 报告 |

## 4. 发布 / 安装 / 合并说明

- **发布提交**：`1e6ad19` `feat(board): 任务卡详细/紧凑统一 — 紧凑保留指标行，密度按钮挂标题行右端 — v0.5.45`；annotated tag `v0.5.45` 已推送；GitHub Release <https://github.com/xx529/dsh-commander/releases/tag/v0.5.45>（isDraft=false, isPrerelease=false）。
- **资产 SHA256**：
  - `dsh-commander-0.5.45-release.tgz` — `c73044ac23ce0ccc17b4487d451f2ef157ab1e3a62c5d05147a76a56f42b43fd`（3,243,327 B，已确认无 `scripts.prepare`）；
  - `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）；
  - `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
  - 下载远端资产复算 SHA 与上表一致（`evidence/download-sha256.txt`、`evidence/assets-sha256.txt`）。
- **desktop profile 安装**：旧版 `0.5.44` 备份到 `/tmp/dsh-commander-before-release-0.5.45/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（changed=true, application=restart-required, warnings=[]）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.45/dsh-commander-0.5.45-release.tgz`（enabled=true, changed=true, version=0.5.45, application=restart-required, restartReason=unmanaged-plugin, warnings=[]）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.45`、无 `scripts.prepare`、profile dependency 指向 v0.5.45 release tarball；安装目录与干净构建逐项 SHA 一致：`lib/client.js 9054a3ef…` / `lib/window.js 09dd9704…` / `lib/host/index.js 84d99625…`（Host 未改）/ native shell `ad975b38…`。
- **生效方式**：仅 Client 改动 → 安装 v0.5.45 后**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（不在本任务中自动重启）。
- **合并说明**：实现期间并行任务「计时胶囊预设固定宽」先合入并发布 v0.5.44（`2d0eac0` / docs `4c2752a`）；本任务的提交基于其之后（`4c2752a`），**未覆盖/回退**其 `durationWidthPlaceholder` / 计时 CSS / 测试，且合并后重新跑了全量验证（见 §3）。合并后 `board-duration-width.mjs` 在紧凑指标行下仍通过（并行任务报告 408/408），本轮全量 harness 以最终合并树重跑 PASS。版本 `0.5.44 → 0.5.45`。
- 其它 untracked 文件（`docs/prototypes/`、`docs/research/...`、`prototype/*`）保持未动、未纳入本提交。

## 5. 未验证 / 风险

- 安装后未自动重启：未做手动重启后的 live 逐项点验；证据来自生产 bundle 的 Chrome 几何 + jsdom harness + 全量单测（与既有发布口径一致）。
- 触屏 `hover:none` 的按钮常显、读屏软件、400% 缩放仅通过 CSS/静态；真机未验。
- 1024 2 行标题多截断几个字、t-review-2 1440 下 +20px 高度：已确认设计代价，非回归。
- 1440 之外（如超宽/窄侧栏 164）布局按容器查询验证无越界；极端 4/5 个徽标组合本轮未加入夹具（沿用现有换行规则）。
- 其余风险：无 Host/数据变化，回滚只涉及 Client 文件。
