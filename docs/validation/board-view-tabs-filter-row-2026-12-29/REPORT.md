# 看板与回收站视图切换移入筛选行最右侧（v0.5.42 · 2026-12-29）

- 任务：第 2 轮续跑「把看板与回收站切换移到筛选行最右侧」（dsh-commander 工作区）。
- 基线：`master` `5a05c7a`（v0.5.41 follow-up；实现提交 `e8db6a4`「计时胶囊固定数字位宽」保留未动）。
- 范围：仅 `packages/dsh-commander` Client（`BoardPage.tsx` / `styles.ts` / `locales.ts`）与测试、harness、验证文档；**未改 Host / 任务数据 / 计时逻辑 / DSH 宿主核心**；未触碰其它排队任务（`docs/design/task-card-density-unification/` 等未跟踪目录原样未动）。
- 第 1 轮状态：本会话第 1 轮回合 error 异常结束，**没有留下任何源码 / 版本号 / CHANGELOG 改动**（自检：`git status` 仅其它任务未跟踪目录，HEAD=5a05c7a、无本轮 WIP）；本轮从该基线完成。

## 0. 结论

1. **最终布局**：删掉顶部独占的 `.dshc-board-header` 行。`.dshc-board-filters` 在两种视图下都渲染：看板视图 = 原来的筛选行（`筛选 ▾` + 搜索输入 + 右侧尾组），尾组 = `清空筛选(有筛选时) / 详细·紧凑 / 看板·回收站`，**视图切换是尾组最后一项（最右）**；回收站视图共用同一行壳、只在右侧保留视图切换（看板专用的筛选/搜索/密度控件不渲染），回收站自己的搜索 / 全部·已归档·已取消 / 工作区 / 月份筛选原样保留。
2. **取舍**：视图切换沿用既有分段控件外观（外框 border + 圆角 7px、内项 5px、active = label-primary + bg-layer-2 + border、计数徽标），高度从 36px 压到 24px 与同排筛选/密度/清空同高，因此筛选行仍是 41px —— 省下的就是整条顶部 header（53px）。视图切换保持在右侧、不挤到搜索框前，也不把密度挪走；两者相邻成「右侧控件组」，密度在左、视图切换在最右。焦点：视图切换带 key 跨视图复用同一 DOM 节点，点击切换后焦点留在原按钮。
3. **几何**（Chrome 生产构建；1440/1024/900/800/720/640/560/480/420/360/320 × 明暗 × detailed/compact × 筛选展开/激活 × 回收站，48 场景 before/after 对照；after 452/452 checks）：**1440/1024（及 900–640）：头部 53px → 0，内容起点 y 94 → 41（−53px，−56.4%），900 高视口下列区可视高度 806 → 859（+53px，+6.6%）**。560 也单行（旧版在 ≤560 折成 2 行，内容起点 126 → 41，−85px）；≤480 尾组整组换到第 2 行右对齐，内容起点 158 → 73（−85px）；回收站视图 53 → 41（−12px）。**48/48 场景：控件两两重叠 0、页面/筛选行横向溢出 0、裁剪/出视口/出筛选行 0**。
4. **验证**：typecheck PASS；全量单测/集成/client **1442/1442 PASS**（+5 条新单测）；`build` PASS；`verify-bundle` `ok=true` `failed=[]`；全量 client harness **44 脚本 / 41 份汇总 / 2128 checks / 0 FAIL**（含新 `board-view-tabs.mjs` **452/452**）。
5. **发布与安装**：`0.5.41 → 0.5.42`；commit `6873790` / annotated tag `v0.5.42` / GitHub Release <https://github.com/xx529/dsh-commander/releases/tag/v0.5.42> / desktop profile 安装与哈希核对见 §5；仅 Client 改动，**先硬刷新（⌘R），仍旧再手动完全退出重开 DSH**，未自动重启。

## 1. 现状（实读基线 5a05c7a）

`BoardPage.tsx`（基线）：顶部 `<header className="dshc-board-header">` 独占一行放 `.dshc-board-tabs`（`role=tablist`，两个 `role=tab` 按钮「看板 N / 回收站 N」）；下一行 `<div className="dshc-board-filters">` 只当 `tab === 'board'` 时渲染：`.dshc-board-filter-head` = `筛选` 折叠按钮（含「已启用 N 项」徽标）+ 搜索输入（label，宽 70–380px）+ `.dshc-board-filter-actions`（`清空筛选` + `.dshc-board-density`「详细 | 紧凑」，`margin-left:auto` 靠右）；下面是折叠的筛选网格。`tab === 'trash'` 时只有 header + `ArchivePane`（自带搜索/筛选）。`styles.ts` 里 `.dshc-board-tabs` 32–36px 高（padding 3px + 按钮 padding 4px 11px、12px 字），靠 `margin-right:auto` 贴左。

**Chrome 实测基线**（v0.5.41 生产 bundle `abba85c2…`，WINDOW_STYLES 主题，900 高视口）：header **53px**（padding 8+8 + tabs 36 + border 1）、filters **41px**、内容起点 **y=94**；tabs 36px 高、右缘 x=201.67。≤560 时旧筛选行开始零散折行（2 行，56→73px），≤480 折成 3 行（105px）。

## 2. 最终布局方案与取舍

- **DOM**：新增 `BoardViewTabs`（`role=tablist` + 两个 `role=tab`，`aria-selected`/`data-active`、计数徽标、`title` hover 提示）。`BoardFilterBar` 现在 **两种视图都渲染**，多出 `tab/onTabChange/boardCount/trashTotal` 入参；在 `.dshc-board-filter-head` 末尾新增 `.dshc-board-filter-tail`（`display:flex; margin-left:auto; gap:8px`），内含 `.dshc-board-filter-actions`（看板时）和尾项 `BoardViewTabs`（始终渲染）。看板时 `筛选/搜索/清空/密度` 包在 `key="filter-controls"` 的 fragment 里，回收站时只留尾组；`BoardViewTabs` 用 `key="view-tabs"`、actions 用 `key="filter-actions"`，React 跨视图复用同一 tab 节点 → **切换后焦点留在原 tab 按钮**。
- **视觉**：`.dshc-board-tabs` 改为 `height:24px; flex:none; padding:1px; gap:2px; border-radius:7px`（不再 `margin-right:auto`）；`.dshc-board-tab` 改 `height:20px; padding:0 8px; gap:6px; line-height:18px; border-radius:5px; white-space:nowrap`；`.dshc-board-tab-count` `min-width:16px; padding:0 4px; font-size:9.5px; line-height:14px`；新增 `.dshc-board-tab:focus-visible` 外轮廓（与 density option 同款 2px selected）；hover 仍用既有 `interactive-bg-hover`；active 仍 `bg-layer-2 + border-l1`。新增 zh/en hover 提示 `board.tab.boardHint` / `board.tab.trashHint`（与 density 的 hint 同一做法）。
- **响应式**（容器查询 `board-filters`）：宽屏 `flex-wrap: nowrap`，搜索输入 `flex: 1 1 70px`（70–380px 自动收缩，不再用固定 basis 380 触发零散折行）；尾组 `flex:none; margin-left:auto`。**容器 ≤500px**：`filter-head` 允许 wrap，尾组 `flex: 1 1 100%` → 第一行 `筛选 + 搜索`（搜索吃满），第二行整组右对齐（清空/密度/视图切换）。**≤330px** 尾组内部可再换行。旧的「筛选展开 + ≤600px 时 actions 整行撑满」规则保留（旧测试仍断言）但被 `filter-tail .filter-actions { width:auto; margin-left:0 }` 更高优先级中和。
- **不丢入口 / 不重复**：看板视图控件数量不变（1 折叠按钮、1 搜索、2 密度、2 tab）；回收站视图仍然只有 1 个 tablist / 2 个 tab（在筛选行里），不渲染看板专用筛选/搜索/密度；回收站搜索、3 个状态 chip、工作区/月份下拉都在。
- **aria**：沿用 WAI-ARIA tabs 模式 `role=tablist`+`role=tab`+`aria-selected`（基线即如此；不额外加 `aria-current`，它在 tabs 模式不是正确属性）；`aria-label` 仍在 tablist / 密度 group 上；按钮均为原生 `<button type="button">`。

## 3. 改动文件:行（基线 5a05c7a 之后）

- `packages/dsh-commander/src/client/BoardPage.tsx:797-838` 新增 `BoardViewTabs`（从 `.dshc-board-header` 中平移出来，补 title）。
- `packages/dsh-commander/src/client/BoardPage.tsx:840-867` `BoardFilterBar` 入参扩为 `tab/onTabChange/boardCount/trashTotal`。
- `packages/dsh-commander/src/client/BoardPage.tsx:880-999` 返回结构：外层 `data-tab` / `data-open` / `role` / `aria-label` 按视图条件化；`filter-controls` fragment + `filter-tail`（actions + `BoardViewTabs key="view-tabs"`）；grid 只在看板视图渲染。
- `packages/dsh-commander/src/client/BoardPage.tsx:1946-1970` 删掉 `<header className="dshc-board-header">` 整块；`BoardFilterBar` 由 `tab === 'board' ? … : null` 改为始终渲染并传 `tab/onTabChange/boardCount/trashTotal`。
- `packages/dsh-commander/src/client/styles.ts:689-719` 基础 `.dshc-board-tabs/.dshc-board-tab/.dshc-board-tab-count` 改为 24px 紧凑分段（+ focus-visible）；同文件删掉死规则 `.dshc-board-header`。
- `packages/dsh-commander/src/client/styles.ts:4261-4300` 追加 v0.5.42 段：`filter-head nowrap`、keyword 弹性 70–380、`filter-tail`、≤600 neutralise、≤500 整组换行、≤330 尾组内部 wrap。
- `packages/dsh-commander/src/client/locales.ts:443-444`（zh）`1694-1695`（en）新增 `board.tab.boardHint` / `board.tab.trashHint`。
- `packages/dsh-commander/tests/client/board-view-tabs.test.ts` 新增 5 条单测（源码结构 / 样式契约 / 文案两份字典）。
- `packages/dsh-commander/tests/client/harness/board-view-tabs.mjs` 新增（jsdom 行为 + Chrome 几何）并在 `run-harness.mjs` 注册；`tests/client/harness/README.md` 追加说明。
- `packages/dsh-commander/package.json:3` `0.5.41 → 0.5.42`；`CHANGELOG.md` 顶部 0.5.42 条目。

**保留未动**：`.dshc-duration-slot` 固定槽宽（v0.5.41）、`formatRunDurationCompact` / 计时逻辑 / 轮次 / token / 上下文 / hover 操作；Host 全部文件；其它任务设计稿与未跟踪目录。

## 4. 验证

### 4.1 Chrome 生产构建 before/after 几何（`evidence/comparison.json`）

- 运行：`tests/client/harness/board-view-tabs.mjs`；before = v0.5.41 bundle `abba85c2…`（`DSH_COMMANDER_VIEW_TABS_BEFORE=1` 只记几何），after = v0.5.42 bundle `daf7dbe04b79…`。同一份 fixture（6 张看板卡/6 列 + 2 条归档），Chrome headless 900 高视口，`WINDOW_STYLES` 主题 token。
- 矩阵：48 个场景，同 id 逐项对照（1440/1024/900/800/720/640/560/480/420/360/320 浅色 detailed；640/480/360 暗色；compact、筛选展开、筛选激活、回收站另抽宽）。

| 场景 | 指标 | before (v0.5.41) | after (v0.5.42) |
|---|---|---:|---:|
| board-light-1440（detailed） | 顶部 header 高 | 53px | **0** |
| 同上 | 筛选行高 / 头部行高 | 41 / 24 | **41 / 24** |
| 同上 | 内容起点 y | 94px | **41px（−53，−56.4%）** |
| 同上 | 列区可视高（视口 900） | 806px | **859px（+53，+6.6%）** |
| 同上 | 视图切换高 / 右缘 | 36px / x=201.67（header 内） | **24px / right=1420（筛选行内，距右 20px）** |
| board-dark-1440 / board-light-1024 / board-dark-1024 | 内容起点 | 94 | **41（−53）** |
| board-light-900 / 800 / 720 / 640 | 内容起点 | 94 | **41（−53）** |
| board-light-560 | 头部行数 / 内容起点 | 2 行 / 126 | **1 行 / 41（−85）** |
| board-light-480 / 420 / 360 / 320 | 头部行数 / 内容起点 | 3 行 / 158 | **2 行 / 73（−85）** |
| board-dark-480 | 内容起点 | 158 | **73（−85）** |
| board-open-light-1440（筛选展开） | 内容起点 | 198 | **145（−53）** |
| board-active-light-1024（筛选激活 + 清空出现） | 内容起点 | 94 | **41（−53）**；尾组 346.53px 仍单行 |
| board-compact-light-1440 / dark-1024 | 内容起点 | 94 | **41（−53）** |
| trash-light-1440 / dark-1024 | 内容起点 | 53 | **41（−12）** |
| trash-light-480 / dark-360 | 内容起点 | 53 | **41（−12）**；只有视图切换，1 行 |

- **after 452/452 checks PASS**（`evidence/after/result.json`）：48 场景全量 `maxPairOverlap=0`、`scrollClipped=[]`、`outsideViewport=[]`、`outsideFilters=[]`、`bodyHasHorizontalOverflow=false`、`filterHorizontalOverflow=false`；看板视图 ≥560 `headRows=1 && head.h=24 && content.y=41`，≤480 `headRows=2 && head.h=56 && content.y=73`；视图切换右缘 gap=20（=筛选行 20px 内边距）且是 head 控件中最右；`toggleHeight=24 = densityHeight=24 = tabsHeight=24`；关键词输入宽 380→154.47（560 宽）连续收缩、≥70；回收站视图 toggle/input/density 均为 null 且 `content.y=41`。
- **before 0/0 checks（只记几何，不跑 after 断言）**；48 场景都有 before 数据。
- 截图：`evidence/{before,after}/shots/*.png`（各 16 张：1440/1024/640/480/360 × 明暗、展开、激活、compact、回收站）；并排对照长图 `shots/compare-board-light-1440.png`、`compare-board-dark-1440.png`、`compare-board-light-1024.png`、`compare-board-dark-1024.png`、`compare-board-light-480.png`、`compare-trash-dark-1024.png`（标注 before/after 内容起点与省下 px）。
- 复跑：`DSH_COMMANDER_HARNESS_MODULES=… node packages/dsh-commander/tests/client/harness/board-view-tabs.mjs [lib/client.js]`；before：同命令 + `DSH_COMMANDER_VIEW_TABS_BEFORE=1` + `/tmp/client-v0.5.41.js`；汇总 `node scripts/compare.mjs`；对照图 `python3 scripts/compose.py`。

### 4.2 单测 / harness / 构建

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1442/1442 PASS**（+5 `board-view-tabs.test.ts`） | `evidence/test.log` |
| `pnpm --filter dsh-commander build` | PASS（host+client+window） | `evidence/build.log` |
| `verify-bundle.mjs` | `ok=true`, `failed=[]`, client 1,335,023B | `evidence/verify-bundle.json` |
| 全量 client harness | **44 脚本 / 41 份汇总 / 2128 checks / 0 FAIL** | `evidence/harness.log` |
| 新 `board-view-tabs.mjs` | **452/452**（jsdom 行为 + Chrome 几何） | `evidence/after-harness.log` / `evidence/after/result.json` |
| Chrome before/after 对照 | 48 场景；before 94→after 41（−53px）；重叠/溢出/裁剪 0 | `evidence/comparison.json` |

- 新 harness jsdom 断言覆盖：无 `.dshc-board-header`；tabs 在 `.dshc-board-filter-tail` 内且是 lastElementChild；`筛选→搜索→尾组(清空+密度+视图切换)` DOM 顺序；两个 tab 计数「看板 6 / 回收站 752」；`aria-selected`/`data-active`；`role=tablist` + aria-label + title hover 提示；点回收站切换归档列表（2 条）且看板列隐藏；**焦点留在同一 tab 节点**；回收站视图无看板专用控件、自身搜索/状态筛选仍发送 archived 查询；切回看板恢复；密度 detailed↔compact 仍可用并保持焦点；切回收站往返后全局密度、关键词筛选/输入值保持；筛选展开/收起；清空恢复 6 张卡与计数 6；无重复控件；`focus-visible` 样式存在。
- 既有回归：全量 1437 条既有单测全部通过；既有 client harness 全部通过（含 `interact` 回收站/恢复、`board-density`、`board-keyword-hide`、`board-filter-*`、`board-duration-width` 等）。

## 5. 发布与安装

- **版本**：`0.5.41 → 0.5.42`（`packages/dsh-commander/package.json:3`，接续当时最新已发布版本）。
- **提交与 tag**：实现提交 `6873790803a6bdc9c0faefe0f30e3ba2dc6d1ae0`（`feat(board): 「看板/回收站」视图切换移入筛选行最右侧 — v0.5.42`）；annotated tag `v0.5.42`（tag object `4c840f98a047d75f2db196b23acce305fbb1f591` → `6873790`，`git cat-file -t v0.5.42` = `tag`）；实现提交与 tag 已 push（`evidence/assets-sha256.txt` 的 refs 行记录发布时 master 与 `v0.5.42^{}` 均 `6873790`；其后另有 docs 核对提交更新 master）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.42>（`evidence/gh-release-view.json`：`isDraft=false, isPrerelease=false`，三资产 `state=uploaded`）。
- **Release 资产与哈希**（回下载与本地逐字节 `cmp` 一致，`evidence/download-sha256.txt` / `evidence/assets-sha256.txt`）：
  - `dsh-commander-0.5.42-release.tgz` — SHA256 `1e55eb8c892253dda2b58f6ea26353fd24cfc2e38b042fed14165b6a7f293b56`（3,347,015 B；122 files；解包 `version 0.5.42`、**无 `scripts.prepare`**；包内 `lib/client.js daf7dbe0…` / `lib/window.js 7923c817…` / `lib/host/index.js 84d99625…` / native `ad975b38…` 与仓库构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop profile 安装**：旧版 `0.5.41` 备份到 `/tmp/dsh-commander-before-release-0.5.42/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`changed=true, application=restart-required, warnings=[]`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.42/dsh-commander-0.5.42-release.tgz`（`enabled=true, changed=true, version=0.5.42, application=restart-required, restartReason=unmanaged-plugin, warnings=[]`）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.42`、无 `scripts.prepare`、profile dependency 指向 `v0.5.42` release tarball；安装目录 `lib/client.js daf7dbe0…` / `lib/window.js 7923c817…` / `lib/host/index.js 84d99625…` / native shell `ad975b38…` 四项 SHA 与仓库构建逐项一致。
- **生效方式**：仅 Client 侧改动（Host 未改）；安装后请用户**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（未创建任何重启任务/定时脚本/自动退出）。


## 6. 未验证 / 风险

- **未在手动重启后的 live desktop 上逐项点验**（规则：安装后不自动重启、不写 live）：证据来自生产 bundle 的 Chrome 几何/截图、jsdom harness、全量单测与 bundle 校验。若用户想立即看效果：先硬刷新（⌘R），仍旧再完全退出重开 DSH。
- Chrome 几何用 `WINDOW_STYLES` 的主题 token + 系统字体（与既有 harness 同口径）；真实 DSH 主题下 `--dsw-alias-*` 的颜色值可能略异，但尺寸由固定 px 与容器查询决定，不依赖颜色；未在 live 页面逐像素比对。
- 极窄（容器 ≤500 即视口约 ≤540）时按设计折成两行（这是修正后的刻意响应式，仍比旧版三行矮 85px）；≤330 尾组内部可再折，320 宽实测仍 2 行。更窄（<~300）未单列场景。
- 视图切换由 36px 压到 24px 行高属于有意的尺寸对齐（与筛选/密度/清空同高）；如需更大的 tab 需重新权衡行高。active/hover/focus 视觉沿用 tokens，未改配色语义。
- 未改键盘 tablist 的左右方向键漫游（基线即无，仍是两个可 Tab 聚焦的原生 button）；未新增 `aria-controls`（基线无）。
- 未改 Host 与任务数据；回收站视图行现在由筛选行壳提供（原先 header），若后续按 DOM 结构做脚本需注意 `.dshc-board-header` 已不存在。

## 7. 结论关键词

`positive` 顶部空行已省掉
`positive` 省出 53px 内容高
`positive` 窄宽整组右对齐
`neutral` 视图切换压到 24px
`warn` 需硬刷新或重开
