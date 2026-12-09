# 看板：整列隐藏泳道（含列头）+ 一键恢复（2026-12-09 第 2 轮）

任务：`task_mxfhg8epc00397` 返工。0.3.13 的「折叠」只隐藏卡片区、保留列头，与用户批注
「我要的是整一列泳道隐藏而不是只隐藏任务卡」不符；本轮改为**整列（列头 + 卡片）从看板消失**，
剩余列重新分配宽度，并在筛选条提供唯一恢复入口。只改 Client；未改 Host、状态机、派发、存储、boot。

## 1. 语义修正

| 项 | 0.3.13（偏差） | 0.3.14（本轮） |
|---|---|---|
| 点列头按钮 | 隐藏列内正文，列头与计数保留 | **整列不渲染**：列头、计数、卡片一起消失 |
| 布局 | 五条 grid 轨道保留，收起列留空白 | grid 轨道随可见列减少：5 → 3（或 2），剩余列按原 fr 比例吃掉空出的宽度 |
| 恢复 | 再点列头展开 | 筛选条右侧「已隐藏 N 列（列名）· 恢复」按钮，一次恢复全部 |
| 持久化 | `dshc:board-collapsed:v1` | `dshc:board-hidden:v2`（旧 v1 键不复用，升级不会突然把列藏掉） |

### 1.1 为什么选「筛选条右侧恢复按钮」而不是「列头窄竖条」

- 隐藏列后列头已经不存在，窄竖条只能挤在剩余列之间，会**永久占用列宽**并继续制造视觉空洞；
- 按钮能直接显示「已隐藏 2 列（待派发、已验收）」，**列数与列名一眼可见**，还带完整的恢复提示；
- 只做一个入口，不做两套：筛选条在 1440/1100/570 都常驻，570 下随筛选条换行也不遮挡看板。

### 1.2 交互与布局细节

- 列头按钮改为「×」（`board.columns.hide`：隐藏待派发列），点击即整列移除并写入 localStorage；
- `boardVisibleColumns` 过滤列，`gridTemplateColumns` 只输出可见列的 `minmax(180px, Nfr)`；
- 列宽拖拽按**可见列下标**工作：`visibleBoardColumnFr` → `resizeBoardColumnFr` → `applyVisibleBoardColumnFr`，
  隐藏列保留原 fr，恢复时回到原比例；分隔条只在相邻可见列之间渲染；
- 恢复按钮放在「清空筛选」之后、「显示 X/Y」之前，`data-hidden-count` 便于核对；
- 浮球计数点击指向已隐藏列时，先自动恢复该列再滚动定位，避免点了没反应；
- 依赖覆盖层 `layoutKey` 含隐藏集合：每次隐藏/恢复/重排都重画；被隐藏列的卡不在 DOM，
  覆盖层跳过缺失锚点，连线不会悬空指向空白。

## 2. 三档实测（无头 Chrome + 真实 `lib/client.js`）

夹具 6 张卡（五列 1/1/1/2/1）；隐藏「待派发 + 已验收」后剩「运行中 / 受阻 / 待验收」三列。
原始数据 `metrics-{1440,1100,570}-{rest,hidden}.json`、`metrics-570-hidden-three.json`、
`metrics-1440-hidden-keyword.json`、`metrics-1440-refresh-hidden.json`。

### 2.1 列数、列宽与剩余列变宽

| 宽度 | 状态 | 轨道数 | 列宽 | 看板横向 scrollWidth | 页面溢出 |
|---:|---|---:|---|---:|---|
| 1440 | 隐藏前 | 5 | 270.39 / 270.41 / 270.39 / 270.41 / 270.39 | 1440 | 无 |
| 1440 | 隐藏两列 | **3** | **458.66 / 458.67 / 458.66** | 1440 | 无 |
| 1100 | 隐藏前 | 5 | 202.39 / 202.41 / 202.39 / 202.41 / 202.39 | 1100 | 无 |
| 1100 | 隐藏两列 | **3** | **345.33 / 345.33 / 345.34** | 1100 | 无 |
| 570 | 隐藏前 | 5 | 180 × 5 | 972 | 无 |
| 570 | 隐藏两列 | **3** | **180 / 180 / 180** | **588** | 无 |
| 570 | 隐藏三列（补充） | **2** | **267 / 267** | **570** | 无 |

570 说明：看板列有既有 `BOARD_COLUMN_MIN_PX = 180` 下限，且看板本身横向滚动。570 下 3 列仍需要
`3×180 + 2×12 gap + 40 padding ≈ 604px`，所以**隐藏两列后列宽停在 180 的既有下限**，变化体现在
「轨道 5→3、横向滚动 972→588、能同时看到全部三列的大部分」；再隐藏一列（剩 2 列，267px）就超过 180 下限，
剩余列实际变宽且 570 内不再横向滚动。这是既有 180px 下限的几何结果，不是布局空洞。

### 2.2 筛选、计数与恢复

| 场景 | 可见列 | 卡片 DOM | 显示计数 | 恢复入口 |
|---|---|---:|---:|---|
| 隐藏两列 | 3 | 4 | 6/6（含隐藏列命中） | 已隐藏 2 列（待派发、已验收）· 恢复 |
| 隐藏 + 关键词 `登录` | 3 | 1 | **2/6**（待派发的命中仍计入） | 同上 |
| 点恢复 | 5 | 6 | 6/6 | 消失，localStorage `[]` |
| 刷新（预置 v2） | 3 | 4 | 6/6 | 从存储恢复同一组列名 |

- 列计数在隐藏后保持过滤后的值（运行中 1 / 受阻 1 / 待验收 2）；「显示 X/Y」口径不变。
- 关键词命中标题（`api`）、需求（`登录 改`）、会话标题（`支付`，索引兜底）与工作区 AND 在隐藏前后都正常。
- 依赖覆盖层：悬停「验收卡」（依赖「导出联调」）先画出 1 条边；隐藏待派发后重新悬停，边数 0（锚点缺失不画悬空线）；
  恢复后重新悬停，边数回到 1。harness 里固定几何后实测。

## 3. 截图

1440：

| 证据 | 内容 |
|---|---|
| [01-rest-1440](shots/01-rest-1440.png) | 隐藏前：五列 |
| [02-hidden-1440](shots/02-hidden-1440.png) | 隐藏两列：列头一起消失，三列变宽 |
| [03-hidden-keyword-1440](shots/03-hidden-keyword-1440.png) | 隐藏 + 关键词同时生效（2/6） |
| [04-refresh-hidden-1440](shots/04-refresh-hidden-1440.png) | 刷新后仍隐藏（localStorage v2） |
| [05-restored-1440](shots/05-restored-1440.png) | 点恢复：五列复原 |
| [06-keyword-title-1440](shots/06-keyword-title-1440.png) / [07-keyword-session-1440](shots/07-keyword-session-1440.png) | 关键词匹配标题/会话标题未回退 |
| [08-hidden-restore-zoom-1440](shots/08-hidden-restore-zoom-1440.png) | 恢复入口放大：列数与列名 |

1100：[09-rest-1100](shots/09-rest-1100.png) / [10-hidden-1100](shots/10-hidden-1100.png) /
[11-hidden-keyword-1100](shots/11-hidden-keyword-1100.png) / [12-refresh-hidden-1100](shots/12-refresh-hidden-1100.png) /
[13-restored-1100](shots/13-restored-1100.png)

570：[14-rest-570](shots/14-rest-570.png) / [15-hidden-570](shots/15-hidden-570.png) /
[16-hidden-keyword-570](shots/16-hidden-keyword-570.png) / [17-refresh-hidden-570](shots/17-refresh-hidden-570.png) /
[18-restored-570](shots/18-restored-570.png) / [19-hidden-three-570](shots/19-hidden-three-570.png)（隐藏三列后 2 列 267px） /
[20-hidden-restore-zoom-570](shots/20-hidden-restore-zoom-570.png) / [21-hidden-columns-zoom-570](shots/21-hidden-columns-zoom-570.png)

复跑：`bash docs/validation/board-keyword-hide-2026-12-09/smoke.sh`（先 `pnpm --filter dsh-commander build`）。

## 4. 检查结果（2026-12-09）

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 单测/集成 | `pnpm --filter dsh-commander test` | **915/915 PASS** |
| build | `pnpm --filter dsh-commander build` | exit 0 |
| build:native | `pnpm --filter dsh-commander build:native` | exit 0 |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，881,444 B |
| 关键词/隐藏 harness | `node .../harness/board-keyword-hide.mjs` | **54/54**（含依赖覆盖层 3 条断言） |
| 全量 client harness | `node .../harness/run-harness.mjs` | **PASS**（20 个脚本，728 checks；含 interact 257 / board-panel 83 / attention 64） |

## 5. 兼容项复核

| 约束 | 本轮 |
|---|---|
| 关键词模糊匹配（标题/需求/会话标题） | 逻辑未改；harness 与截图 06/07/16 覆盖 |
| 「待报」徽标 | 未改卡片徽标渲染与 `isReportPendingTask` |
| chip 宽度随文本自适应 + 全板统一上限 | 未改 chip CSS；隐藏重排后宽度更大，`max-content` 与上限仍生效 |
| 同需求/同会话轨道 | 未改 `boardHighlightGroups` / 轨道 CSS |
| 570 三行不折叠 | 隐藏前后卡片均 3 行 × 16px（116/136/123px 高） |
| 幂等筛选清空 | `EMPTY_BOARD_FILTER` 不变；清空不动隐藏集合（视图偏好独立） |
| 九状态与验收语义 | 未改状态机/人专用路由；隐藏与恢复都是纯视图状态 |

## 6. 改动文件

- `packages/dsh-commander/src/client/board.ts`：`BOARD_HIDDEN_STORAGE_KEY`（v2）、`normalizeBoardHidden` /
  `toggleBoardHidden` / `boardVisibleColumns` / `visibleBoardColumnFr` / `applyVisibleBoardColumnFr`；
  移除 0.3.13 的 collapse 语义。
- `packages/dsh-commander/src/client/BoardPage.tsx`：整列不渲染、grid 轨道按可见列输出、恢复按钮、
  可见列下标拖拽、浮球定位自动恢复、依赖覆盖层 layoutKey。
- `packages/dsh-commander/src/client/styles.ts`：隐藏按钮、恢复按钮；删除 data-collapsed 规则。
- `packages/dsh-commander/src/client/locales.ts`：`board.columns.hide`、`board.filter.hidden/restoreHint/listSeparator`（zh/en）。
- `packages/dsh-commander/tests/client/board.test.ts`、`board-styles.test.ts`：隐藏/可见列 fr/恢复按钮断言。
- `packages/dsh-commander/tests/client/harness/board-keyword-hide.mjs`（54 checks，原 collapse 脚本改名）、
  `board-keyword-hide-shot.mjs`（截图夹具）、`run-harness.mjs`、`README.md`。
- `tools/dev/board-align-shot.mjs`：测量输出增加恢复按钮与看板网格滚动宽度。
- `docs/validation/board-keyword-hide-2026-12-09/**`：本报告、三档 metrics、21 张截图、smoke.sh。

## 7. 发布与 Desktop 安装（v0.3.14）

| 项 | 值 |
|---|---|
| 版本 | **0.3.14** |
| 功能提交 | `39b0557` `fix(board): 泳道隐藏改为整列（含列头）消失，并加一键恢复入口` |
| 发布提交 | `f5b6af6` `chore: release v0.3.14`（master 已推送） |
| Tag | annotated `v0.3.14`，tag object `1defe1d10f2f…`，指向 `f5b6af6adf39…`，远端已核对 |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.14 |
| 资产 | tgz 2,863,130 B `6492bd43…`（下载后 `cmp` 一致）/ shell 5,799,664 B `1c5c6e67…` / sha256 均 `uploaded` |
| 塔包 | 88 files，`version=0.3.14`，`scripts.prepare` 已移除；包内 client `5cd59dc7…` / window `2f4707b9…` / host `e07e8dc1…` / native `1c5c6e67…` 与仓库构建逐项一致 |

安装：

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0314-20261209-110804/dsh-commander`（旧 0.3.13） |
| 安装方式 | `plugin_manager remove_bundle` → `install_bundle .../v0.3.14/dsh-commander-0.3.14-release.tgz` |
| 结果 | `version=0.3.14`，`application=restart-required`，`restartReason=unmanaged-plugin`，27.3s |
| 安装后核对 | client `5cd59dc7…`、window `2f4707b9…`、host `e07e8dc1…`（与 0.3.13 相同）、native `1c5c6e67…`（相同）；`scripts.prepare` 不存在 |

### 生效方式：**硬刷新即可**（实测，无需重启宿主）

本轮只改 Client；Host 产物 `lib/host/index.js` 与 0.3.13 逐字节相同。安装后直接读取 live 宿主
（PID 34046，启动于 09:16:09，早于 11:08 的安装）的插件图与 bundle：

| 项 | 值 |
|---|---|
| live graph rev | `ba27a97a68f1`（`/plugins/events`，见 `sse-graph.json`） |
| `dsh-commander` rev / url | `282a15a7f978` / `plugins/??dsh-commander/client.js&rev=282a15a7f978` |
| live bundle | 881,514 B（仓库 881,444 B + 70 B sourceMappingURL） |
| 新符号抽查 | `dshc:board-hidden:v2` 1 处、`dshc-board-column-hide` 5 处、`dshc-board-filter-restore` 4 处、`board.filter.restoreHint` 4 处、`dshc-board-filter-input` 6 处 |
| 宿主进程 | PID 34046 自 09:16:09 持续运行，安装期间未重启 |

- 页面重新加载即按新 graph rev 取新 bundle；用户 **Cmd+Shift+R 硬刷新**即可，**不需要重启 DSH**。
- `install_bundle` 的 `restart-required` 是 plugin-manager 对「插件列表外条目」的保守口径；本轮无 Host 变更，可忽略。
- `remove_bundle`/`install_bundle` 期间浮动窗原生壳进程可能被重建（二进制 SHA 未变），DSH 宿主进程未重启。
- 若硬刷新后仍是旧界面，再刷一次或清站点缓存即可，仍不需要重启。

## 8. 边界确认

- 未改 Host、状态机、派发、存储、`inject`/boot；未新增运行时依赖；`lib/` 未手改。
- 未 force push、未改历史、未 kill 宿主；`tests/artifacts/**` 未提交。
