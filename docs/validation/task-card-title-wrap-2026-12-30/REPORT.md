# 任务卡标题自然换行修复（v0.5.52 · 2026-12-30）

> 范围：仅任务卡标题排版（Client `styles.ts` 一处强制平衡规则 + 单测 / harness）。
> 未改 Host、native、DSH 宿主核心；未改卡片布局、chip 行、轮次面板、结论标签、密度按钮。
> 修复前基线：HEAD `f4e5d42`（v0.5.51；`lib/client.js` SHA `d27490c610bcd2a51105e70f30b03c74a603c52c1aa3b4ce3489665a522c9647`）。
> 证据目录：`docs/validation/task-card-title-wrap-2026-12-30/`（`shots/`、`evidence/`）。

## 0. 结论

用户反馈「任务卡标题换行很奇怪，后面有这么多地方，为什么要强制两行长度差不多」的根因是
**v0.5.28 给标题加了 `text-wrap: balance`**，它与既有的两行 `-webkit-line-clamp: 2` 叠加后，
浏览器会把两行强行配平成近似等长——即使第一行后面还有可用宽度。

修复：删除 `.dshc-board-card-title` 的 `text-wrap: balance`（恢复默认 `text-wrap: wrap`），
让标题先用满卡片可用宽度（已扣除右侧 30px 密度按钮槽）再自然折行；既有的
`-webkit-line-clamp: 2` / `overflow: hidden` / `overflow-wrap: anywhere` 两行截断规则原样保留。
真实 Chrome 实测：截图同款标题在 1440 下由「调研 dsh-commander 跨 / 实例的 Agent 协议与架构」
（171.52 / 170.08px，可用 196.41px）变为「调研 dsh-commander 跨实 / 例的 Agent 协议与架构」
（186.52 / 155.08px，首行填充率 87% → 95%）；1920 宽屏下首行填充率 59% → 96%
（「调研 dsh-commander 跨实例的 Agent 协 / 议与架构」）。

## 1. 根因（文件:行 + 计算样式证据）

### 1.1 强制平衡规则

修复前（`git show f4e5d42:packages/dsh-commander/src/client/styles.ts`）：

- `packages/dsh-commander/src/client/styles.ts:3891-3896`（v0.5.28 看板视觉优化段）
  ```css
  .dshc-board-card-title {
    font-size: 15px;
    line-height: 20px;
    font-weight: 600;
    text-wrap: balance;   /* ← 第 3895 行，根因 */
  }
  ```
- 与基础规则 `packages/dsh-commander/src/client/styles.ts:920-925` 叠加：
  ```css
  .dshc-board-card-title {
    flex: 1; min-width: 0; ...
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    overflow: hidden; overflow-wrap: anywhere;
  }
  ```
- 全仓 `src/` 搜索 `text-wrap|balance|pretty` 只有这一处 `text-wrap: balance`；无
  `text-wrap: pretty`、无硬编码换行、无标题 `max-width`/过窄宽度。

### 1.2 真实计算样式 / 行盒证据（旧构建，Chrome CDP）

`board-title-wrap.mjs` 用真实 `lib/client.js` + jsdom 生成看板静态页，再由无头 Chrome 量：

| 事实 | 修改前（旧 bundle） |
|---|---|
| `getComputedStyle(title).textWrap` | **`balance`**（全部 8 卡 × detailed/compact/明暗/各宽度一致） |
| 目标卡「调研 dsh-commander 跨实例的 Agent 协议与架构」@1440 | 2 行：`调研 dsh-commander 跨` 171.52px / `实例的 Agent 协议与架构` 170.08px；可用宽 196.41px（首行填充 87%） |
| 同一张卡 @1920（卡更宽，可用 292.41px） | 仍 2 行 **171.52 / 170.08px**（首行填充仅 **59%**，右侧大片空白） |
| `-webkit-line-clamp` / `overflow` | `2` / `hidden`（标题 2 行截断本来就有） |

目标卡 @1440 的行文本与用户截图逐字一致，确认根因是 `text-wrap: balance` 而非宽度/`max-width`/
硬编码换行。证据：`evidence/before/result-before.json`、`shots/before-card-research*.png`。

### 1.3 影响范围（所有任务卡形态/状态逐项核对）

| 形态 | 是否受影响 | 依据 |
|---|---|---|
| 五列看板卡（proposed/queued/running/blocked/review/done，五列） | **是**（共用 `.dshc-board-card-title`） | `BoardPage.tsx:2403`；detailed 与 compact 共用同一 DOM/样式（v0.5.45 密度统一） |
| 详细 / 紧凑视图 | **是**（同一节点、同一 CSS） | `BoardPage.tsx:2400-2417`；harness detailed+compact 双侧测 |
| 运行中列的外来会话卡 `ForeignSessionCard` | **是**（共用 `.dshc-board-card-title`） | `ForeignSessionCard.tsx:47`（`dshc-board-card-title dshc-foreign-card-title`），无独立标题规则 |
| TaskModal 明细标题 `.dshc-dm-title` | 否 | `styles.ts:2217-2221` 桌面 `white-space: nowrap` + ellipsis；`styles.ts:2680` ≤640 `white-space: normal`；从未用 balance |
| ArchivePane 归档/取消卡 `h4` | 否 | `styles.ts:1799-1802` 两行 clamp，无 balance |
| 对话框/审批卡/系统消息/时间线等其它标题 | 否 | 全仓唯一 `text-wrap: balance` 就是 `.dshc-board-card-title` |

结论：**统一改共用标题规则一处**即可覆盖五列看板的全部状态、detailed/compact 两种密度与外来会话卡；
TaskModal / ArchivePane 本就未受影响，未改。

## 2. 修复方式

### 2.1 代码

- `packages/dsh-commander/src/client/styles.ts:3891-3898`：删除 `text-wrap: balance;`，保留
  `font-size: 15px / line-height: 20px / font-weight: 600`，补注释说明「自然换行，不再强制两行等长」。
- 基础规则 `styles.ts:920-925` 完全未动：`-webkit-line-clamp: 2` + `-webkit-box-orient: vertical`
  + `overflow: hidden` + `overflow-wrap: anywhere`（**保留两行截断**）；窄卡容器查询 `styles.ts:1372 / 1394 / 4154`
  字号/行高未动；`flex: 1; min-width: 0` 与 `head { padding-right: 30px }`（密度按钮槽）未动。
- 未改 JSX / DOM 结构 / 排序 / 动画 / hover / title tooltip / 复制交互；未新增 `max-width`、`word-break`、
  `white-space`、JS 测宽或行数规则。

### 2.2 回归测试 / harness

- `packages/dsh-commander/tests/client/board-metrics.test.ts:26-36`：v0.5.28 标题断言由「必须 balance」
  改为不得出现 `text-wrap: balance|pretty`（去注释后整张样式表正则），保留 15/20/600 与卡片 12/6 断言。
- `packages/dsh-commander/tests/client/board-styles.test.ts:72-93`：新增标题自然换行断言——全样式表
  无 balance/pretty；`.dshc-board-card-title` 仍含 `-webkit-line-clamp: 2` 与 `overflow-wrap: anywhere`；
  `BoardPage.tsx` 与 `ForeignSessionCard.tsx` 共用 `.dshc-board-card-title`；`.dshc-dm-title` 与
  `.dshc-archive-card h4` 无 `text-wrap`（不受影响）。
- `packages/dsh-commander/tests/client/harness/board-unified-card.mjs:235`：原断言要求
  `STYLES.includes('text-wrap: balance;')` 已改为 `!STYLES.includes('text-wrap: balance;')`。
- 新增 `packages/dsh-commander/tests/client/harness/board-title-wrap.mjs`（已加入
  `run-harness.mjs:50` 与 harness README）：真实 `lib/client.js` + jsdom 静态页 + Chrome CDP 真布局。
  夹具 8 卡覆盖五列/六种状态：
  - 截图同款 Research review 卡（轮次面板 + 结论关键词 + 4/4 验收）
  - 超长标题（>60 字，验证 2 行 clamp + 省略号仍在）
  - 短标题「短标题」（单行不折）
  - 中等标题（验证首行填满）
  - 矩阵：detailed / compact × 明暗 × 1440 / 1920 / 1024 / 强制 164·208·252 窄卡
  - before 模式（`DSH_COMMANDER_TITLE_WRAP_BEFORE=1`，旧 bundle）3/3；after 模式 18/18
- 为什么测试能在旧代码上失败：新断言要求无 `text-wrap: balance`、首行填充 ≥85%、行 1 文本包含被
  balance 推走的「实」；旧 bundle 计算样式为 `balance`、首行 87%（1920 仅 59%），必然失败。

### 2.3 既有规则保留说明

- 两行截断：`-webkit-line-clamp: 2` 保留；超长标题仍只显示 2 行 + 省略号（harness 实测 `clamped=true`，
  `scrollHeight=160 > clientHeight=40`），无溢出/不遮密度按钮。
- 标题输入长度上限：`BoardPage.tsx:1899` `value.slice(0, 200)`、Host 工具 schema
  `src/host/tools/index.ts:1604`「≤200 chars」——保留未动。
- **未发现 60 字截断规则**（全仓 `src/` 无 60 字标题截断/`slice(0,60)`），故无 60 字规则需要保留。
- 长英文 token 折行：`overflow-wrap: anywhere` 保留；1024/窄卡下 `dsh-commander` 的 `-` 处断行是
  浏览器正常单词/连字符换行机会，不是 balance。

## 3. 修改前后视觉证据

并排图（左 BEFORE 旧 bundle，右 AFTER 新 bundle；同一夹具/视口/主题）：

| 对照 | 路径 |
|---|---|
| 截图同款 Research review 卡 @1440（暗色） | `shots/compare-research-1440.png`（单图 `shots/before-card-research.png` / `shots/after-card-research.png`） |
| 同卡 @1920 宽屏（最直观：改前首行仅占 59%） | `shots/compare-research-1920.png`（单图 `shots/before-card-research-1920.png` / `shots/after-card-research-1920.png`） |
| 超长标题（2 行 clamp + 省略号保留） | `shots/compare-long.png`（`shots/before-card-long.png` / `shots/after-card-long.png`） |
| 短标题（单行不变） | `shots/compare-short.png`（`shots/before-card-short.png` / `shots/after-card-short.png`） |
| 全板 detailed 1440 暗色 | `shots/compare-board-1440-dark.png`（`shots/before-detailed-1440-dark.png` / `after-detailed-1440-dark.png`） |
| 全板 detailed 1920 暗色 | `shots/compare-board-1920-dark.png` |
| 其它截图（light/compact/1024） | `shots/{before,after}-detailed-1440-light.png`、`shots/{before,after}-compact-1440-dark.png`、`shots/{before,after}-compact-card-research.png`、`shots/{before,after}-detailed-1024-dark.png` |

实测行盒（Chrome `Range.getClientRects`，可用宽 = 标题内容盒）：

| 视口 / 形态 | 修改前 | 修改后 |
|---|---|---|
| 1440 detailed 暗色 | 行1 `调研 dsh-commander 跨` 171.52 / 行2 `实例的 Agent 协议与架构` 170.08；可用 196.41；首行 87% | 行1 `调研 dsh-commander 跨实` 186.52 / 行2 `例的 Agent 协议与架构` 155.08；首行 **95%** |
| 1440 compact 暗色 | 同上（balance） | 同上（186.52 / 155.08，首行 95%） |
| 1920 detailed 暗色 | 171.52 / 170.08；可用 292.41；首行 **59%** | 行1 `调研 dsh-commander 跨实例的 Agent 协` 281.59 / 行2 `议与架构` 60；首行 **96%** |
| 1024 detailed 暗色 | `调研 dsh-` 63.02 / `commander 跨实` 112.09（已 clamp，无 balance 配平空间） | 同左；仍 2 行 clamp、无溢出 |
| 长标题（>60 字） | 2 行 + 省略号 | 2 行 + 省略号（`clamped=true`，文本不变） |
| 短标题「短标题」 | 单行 45px | 单行 45px（不变） |

几何稳定性（`evidence/layout-diff.json`）：比较 8 卡 × 5 组测量（1440 暗/亮、compact 1440、1024、1920）
+ 强制 164/208/252 窄卡下的 `card/title/head/toggle/flags/review/roundWell/conclKw/metrics/foot`
共 10 类 bbox，**差异 0 条**——卡片高度、chip 行、轮次面板、结论标签、指标带、页脚、密度按钮位置
全部不变；只有标题的折行位置变化。无横向溢出、无子元素越界、无标题与密度按钮/面板重叠
（after 18/18 断言已覆盖）。

## 4. 验证结果

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | **PASS** | `evidence/typecheck.log` |
| 全量单测 / 集成 / client 单测 | **1466/1466 PASS**（原 1465，新增标题自然换行测试 1 条） | `evidence/test.log` |
| build（host + client + window） | PASS | `evidence/build.log` / `build` 输出；`lib/client.js` 1,349,783 B |
| build:native | PASS（产物未变：`ad975b38…7e05`） | 见 SHA 表 |
| verify-bundle | `ok=true, failed=[]` | `evidence/verify-bundle.json` |
| 新 harness `board-title-wrap.mjs` | before **3/3**、after **18/18** PASS | `evidence/before-harness.log`、`evidence/after-harness.log`、`evidence/{before,after}/result-*.json` |
| 全量 client harness（46 脚本） | **2382/2382 PASS**（`[harness] PASS`，含新 `board-title-wrap` 18/18） | `evidence/harness.log` |
| Node 单测里的新断言能在旧代码失败 | 是（旧 `STYLES` 含 `text-wrap: balance`；旧 bundle 计算样式为 balance） | 见 §2.2 |

产物 SHA-256（`evidence/built-sha256.txt`）：

| 产物 | SHA-256 | 对比 v0.5.51 |
|---|---|---|
| `lib/client.js` | `901ef3d0cd06ee8a5a5869c6110602a277cdd305dcddfe4a27539e65abef6e58` | `d27490c6…9647` → 变化（含 `styles.ts`） |
| `lib/window.js` | `856c0c63ea6cb850f06753f777bd0ce1975999a35c4e333eab276a4ea20b805a` | `f454cbec…6f12` → 变化（`window.tsx:5` 也 import `STYLES`） |
| `native/dist/darwin-arm64/dsh-commander-shell` | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05` | 未改 |
| `lib/host/index.js` | `e26494b31da422bdaa5bb2a335253d8c1cc9e2e16cf19ea71291fa3d56af9288` | 未改 |

## 5. 发布、安装与生效

- 实现提交：`feda1d7144d819ad251455fd4299d8455e45cf75`（`fix(commander): 任务卡标题改回自然换行，去掉 text-wrap: balance — v0.5.52`），已 push `origin/master`。
- annotated tag `v0.5.52`（tag object `4352256c…` → `feda1d7…`）已 push；GitHub Release <https://github.com/xx529/dsh-commander/releases/tag/v0.5.52>（非 draft / 非 prerelease，3 资产齐全）。
- 资产：`dsh-commander-0.5.52-release.tgz` `3569bd3e…62a4`（3,354,731 B，已移除 `scripts.prepare`）、`dsh-commander-shell-darwin-arm64` `ad975b38…7e05`、`.sha256` `4b5dd921…fdfe`；下载复算与 Release digest 一致。
- desktop profile 安装：旧 0.5.51 已备份到 `/tmp/dsh-commander-before-release-0.5.52/dsh-commander`；`remove_bundle` → `applied`；`install_bundle` 返回 `version=0.5.52`、`enabled=true`、`changed=true`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。安装目录 `cmp` 与仓库构建一致（client `901ef3d0…` / window `856c0c63…` / native `ad975b38…` / host index `e26494b3…`）；`install-live-m0.sh` 只读预检 **PASS**。
- **未自动重启 DSH**：需要用户手动完全退出并重新打开 DSH 后生效。完整记录见 `docs/validation/release-v0.5.52-2026-12-30/REPORT.md`。

## 6. 未验证点 / 边界

- **未在 live DSH 重启后做人工点击/截图走查**：按仓库规范安装到 desktop profile 后返回
  `restart-required`，未自动重启；本轮视觉证据来自真实 `lib/client.js` 在无头 Chrome 的静态渲染
  （同款 8 卡夹具），不是 desktop 应用内截图。待用户手动完全退出并重开 DSH 后可实机确认。
- `TaskModal` / `ArchivePane` 标题未做真实 Chrome 行盒测量（它们从未使用 `text-wrap: balance`，
  仅做静态样式断言 + 源码核对，未改其样式）。
- 超长标题仍按既有设计在 2 行截断（`-webkit-line-clamp: 2` + 省略号）；未改 tooltip / 复制交互 /
  长度上限（200 字符）；未发现 60 字截断规则。
- 未改 Host / native / 卡片其它布局与功能；未改 `docs/design` 等其它并发未提交改动。
- 1024 以下窄列里 `dsh-commander` 在 `-` 处断行是正常词内换行机会；若希望连字符词也按字符硬折
  需改 `word-break`（本轮未做，超出「去掉强制平衡」范围）。

## 7. 结论关键词

`text-wrap: balance` · 首行填满可用宽度 · 自然折行 · 两行 clamp 保留 · 布局零位移
