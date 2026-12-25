# 任务卡恢复紧凑密度（v0.5.18 · 2026-12-26）

> 任务 `task_my39hpv46d9a59` 第 1 轮。
> 用户原话：「现在任务卡改了之后，行间距和边距比之前宽了，我还是希望像之前那样紧凑一点，这样我在一个界面能看到更多的任务卡」＋运行中列「修复定位回报时重复出现的顶部说明条」截图（顶行工作区 chip、标题、需求/会话两行 ICON 属性、Timeline 100% 全部 8 阶段完成、read_image 工具行、footer 今日 01:08 · 7:41 · 23 步）。
> 范围：**仅 dsh-commander Client 展示层** `packages/dsh-commander/src/client/styles.ts`（+ 测试 / 截图脚本 / 文档）；不改 Host、状态机、审批、权限、DDL、路由、DSH 宿主；不动 foreign-sessions 数据源与交互。
> 起点 / 并发：从 `origin/master` 88538ec（v0.5.17，含并行任务 task_my2ukgks62225e 的 rc.5 engines 声明）拉出独立 worktree `task-card-density-compact`；全程保留 `engines.dsh = >=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`，发布前再次 fetch 对齐；最后版本 v0.5.18 包含该 engines 改动。

## 1. 结论（先看数字）

- 典型详细卡（252px 宽，暗/亮同高）：**161.4 → 123px（−38.4px / −23.8%）**，与 **v0.5.11 的 123px 持平**；220 / 196 / 164 下降为 **121 / 119.9 / 119.9px**（v0.5.17 为 159.4 / 157.5 / 157.5）。
- 同屏可见（733px 列体 / 8px gap；沿用 v0.5.11 时期 1440×900 实测口径）：典型详细卡 **4 → 5 张（+25%）**，四档宽度均回到 **v0.5.11 的 5 张**。
- 重卡同样收紧（252）：待验收 276.4→**177**（−36.0%，同屏 2→**4**，与 v0.5.11 的 4 张持平）；四角标 review 309.7→**223.8**（−27.7%，2→3）；Timeline 100%+activity 运行中卡 276.8→**197**（−28.8%，2→3）；旧记录 189.4→**123**（−35.1%，3→5）。
- **无任何信息被隐藏**：仍是 v0.5.13/v0.5.14 全列统一结构；四档宽度下 `whenVisible`、`capVisible`、`runVisible`（running/timeline）、`stepsVisible` 全部为 true；高信息量 fixture 的 `Timeline100%`、`全部 8 个阶段已完成`、`read_image`、`200m` 文本仍在，timeline/activity 行数不少。
- **五列统一收紧**；foreign-sessions 会话卡与手动「紧凑」模式本来就是 `data-density=compact` 的 51px 规格（padding 7 10 / gap 3 / 单行 12.5px 标题），本轮未改，亦未被详细卡新尺寸覆盖（compact 覆盖）。已是最紧，不再额外压。
- 真实 Chrome 同 fixture：v0.5.17 before **72/104** checks → v0.5.18 after **104/104**；before 的 32 项不符全部是紧凑目标值（chip 26/24、flags 24/22、title 15px/650、gap 10 / padding 12、标准卡 157.5–161.4px、同屏 4 张等）。

## 2. 改了什么（数值前后）

| 项 | v0.5.17（before） | v0.5.18（after） | v0.5.11 参考 |
|---|---:|---:|---:|
| `.dshc-board-card` gap / padding | 10px / 12px | **3px / 8px 10px** | 5px / 10px 12px |
| 标题 font-weight / font-size / line-height | 650 / 15px / 20.4px | **600 / 13.5px / 18px** | 600 / 13.5px / 18px |
| `--dshc-board-identity-gap` | 4px | **2px**（行高 16 / icon 16 / x-gap 6 不变） | 2px |
| 顶行 min-height / gap | 26px / 4px 8px | **24px / 3px 6px** | —（旧卡有 3 行身份） |
| 工作区 chip（252）高 / padding / font / icon | 26px / `0 10 0 8` / 11.5px / 18px | **24px / `0 9 0 7` / 10.5px / 16px** | 16px / `0 6 0 0` / 10px / —（旧在身份行） |
| 工作区 chip（220） | 24px / `0 9 0 8` / 11px | **22px / `0 8 0 7` / 10px** | — |
| 工作区 chip（196/164，≤185） | 24px / `0 8 0 7` / 10.5px | **22px / `0 7 0 6` / 10px** | — |
| 顶行角标统一壳（252）高 / padding / gap / font / icon | 24 / `0 8` / 4 / 10.5 / 11 | **22 / `0 7` / 3 / 10 / 10** | —（旧角标非统一壳） |
| 角标统一壳（220/196/164） | 22 / `0 7` / 3 / 10 / 10 | **20 / `0 6` / 3 / 9.5 / 9.5** | — |
| verdict 高 / padding / font / icon | 24 / `0 8` / 10.5 / 11 | **22 / `0 7` / 10 / 10** | — |
| round-well min-height / padding / gap | 34 / `4 4 4 10` / 6 | **24 / `1 4 1 8` / 4** | 无（轮次切换 v0.5.13 新增） |
| round 切换 / 步进 / 标签 高；label font | 24 / 24 / 24；11.5 | **20 / 20 / 20；10.5** | — |
| 关键词 well padding | 6 8（220/196 6 8，164 6 7） | **3 6（164 3 5）** | 4 7 |
| 关键词 chip padding / font / line-height | `2 5 2 8` / 10.5 / 15 | **`1 4 1 7` / 10 / 14** | —（v0.5.10 旧 chip） |
| tone icon / icon 右间距 | 10px / 4px | **9px / 3px**（窄 8.5px） | — |
| footer gap / padding-top；`data-round-time` row-gap | 4 8 / 8；3 | **3 6 / 5；2** | 8 / 6；— |
| 操作栏 right / bottom；按钮；分隔线 | 8 / 6；26×26；1×14 margin 0 3 | **7 / 4；22×20；1×12 margin 0 2**（≤185 20×20） | —（v0.5.13 新增） |
| activity 行高 / margin-top | 24px / 1px | **22px / 0** | — |
| Timeline badge padding | 6 8 | **4 7** | — |
| deps gap/margin；round-hint padding/line-height；continue-pending padding/gap | 2/2；6 8/15；4 6/5 | **1/0；4 7/14；2 6/4** | — |

响应式覆盖（≤208 / ≤185）同步更新为更紧的字阶（见 `styles.ts`）；**没有隐藏任何字段**、没有改 aria/role/data-* 或交互绑定；JSX 未改。块顺序仍是 top → 标题 → 需求/会话 ICON 两行 →（review）round-well → 关键词 well →（可选）history/pending/composer/Timeline/activity/deps → footer。`round-well` 的步进/标签从 24 收到 20px（≤185 仍为 20px），`round-step` 仍可键盘聚焦并有 `:focus-visible`。

## 3. 卡高与同屏可见卡数

**口径**：真实 `lib/client.js` + 真实 CSS 的 10 卡 fixture（draft / proposed / queued / running / **t-timeline：running + workTimeline 100% 8 阶段全 done + runtime.activity read_image** / blocked / review 3 角标 / review 4 角标 + pendingContinue / legacy 无关键词 / done）→ jsdom 渲染 HTML → 真实 Chrome（CDP）在暗/亮 × 252/220/196/164 下测 `getBoundingClientRect`。同屏卡数沿用早先 1440×900 实测的列体可视高度 **733px**（`docs/validation/task-card-density-2026-12-10/REPORT.md`：列内容 794–805 > 可视 733，需滚动），详细模式列体卡间距 **8px**，`capacity = floor((733+8)/(h+8))`。

### 3.1 典型详细卡（t-draft；各列常规卡同高）

| 卡宽 | v0.5.11 高 / 同屏 | v0.5.17 高 / 同屏 | v0.5.18 高 / 同屏 | 高变化 |
|---|---:|---:|---:|---:|
| 252 | 123 / 5 | 161.4 / 4 | **123 / 5** | −38.4px / −23.8% |
| 220 | 123 / 5 | 159.4 / 4 | **121 / 5** | −38.4px / −24.1% |
| 196 | 123 / 5 | 157.5 / 4 | **119.9 / 5** | −37.6px / −23.9% |
| 164 | 123 / 5 | 157.5 / 4 | **119.9 / 5** | −37.6px / −23.9% |

> v0.5.11 在 ≤220 会用旧规则隐藏 footer 的绝对时间，所以其 123px 含信息损失；v0.5.18 **不隐藏**（`whenVisible=true`、`capVisible=true`）仍做到 121/119.9px。暗/亮高度逐项相同。细节：196/164 的 `t-running` 因为 footer 时间 + 时长 + 步数 + 能力换行而为 136.9px（before 175.5/193.5），不是隐藏信息换来的。

### 3.2 按卡型（252px 宽，暗 = 亮）

| 卡型 | v0.5.11 高 / 同屏 | v0.5.17 高 / 同屏 | v0.5.18 高 / 同屏 | 高变化 |
|---|---:|---:|---:|---:|
| 典型详细（draft/proposed/queued/blocked/done） | 123 / 5 | 161.4 / 4 | **123 / 5** | −23.8% |
| running 常规 | 123 / 5 | 161.4 / 4 | **123 / 5** | −23.8% |
| running + Timeline 100%（8 阶段）+ read_image | 226 / 3 | 276.8 / 2 | **197 / 3** | −28.8% |
| review（3 角标 + 关键词 + round） | 157 / 4 | 276.4 / 2 | **177 / 4** | −36.0% |
| review 四角标 + 待确认继续派发 | 203.3 / 3 | 309.7 / 2 | **223.8 / 3** | −27.7% |
| legacy（旧记录，2 角标） | 123 / 5 | 189.4 / 3 | **123 / 5** | −35.1% |

`t-timeline` 卡的文字保留验证：`Timeline100%`、`全部 8 个阶段已完成`、`read_image`、`200m` 均出现在 `card.textContent`；`runVisible=true`、`stepsVisible=true`、`whenVisible=true`、`capVisible=true`、`wsHasFolder=true`。review 的四档 `hasRoundWell=true`、3 个关键词 chip 和 tone icon 不变。

### 3.3 其它宽度 / 重卡（after；before 括号）

| 卡型 | 252 | 220 | 196 | 164 |
|---|---:|---:|---:|---:|
| 典型详细卡 | **123**（161.4） | **121**（159.4） | **119.9**（157.5） | **119.9**（157.5） |
| review | **177**（276.4） | **197**（271.4） | **211.9**（286.5） | **211.9**（286.5） |
| review-four | **223.8**（309.7） | **233.8**（320.7） | **284.5**（374.1） | **284.5**（374.1） |
| Timeline+activity | **197**（276.8） | **217**（292.8） | **231.8**（288.9） | **229.8**（304.9） |
| legacy | **123**（189.4） | **144**（185.4） | **142.9**（183.5） | **142.9**（183.5） |

（单位 px；暗/亮相同。全部十卡的逐高度/逐宽度在 `evidence/density-summary.json` 与 `evidence/{before-v0.5.17,after-v0.5.18}/unified-geometry.json`。）

**为什么 review 仍略高于 v0.5.11 的 157**：v0.5.11 没有 v0.5.13 的 `round-well`（轮次切换/定位 = 24px 新块），且旧角标不统一、旧布局字号/字阶被重新统一；保留该功能与 v0.5.14 的统一顶行是用户要求的「不丢信息」。本轮把 review 自身的 34→24 round-well、33→24 关键词 well 等一起收紧，已回到同屏 4 张。`review-four` 额外有 pendingContinue 行，回到 3 张。

## 4. 验证

| 项 | 结果 | 证据文件（`evidence/`） |
|---|---|---|
| typecheck | PASS | `typecheck.log` |
| 全量单测 | **1286/1286** | `test.log` |
| build（host+client+window） | PASS | `build.log` |
| build:native | PASS（源码未改；产物见 built-sha256） | `build-native.log` |
| verify-bundle | ok=true, failed=[] | `verify-bundle.json` |
| client harness | **全部 PASS**（`board-unified-card` 19/19、10 卡；`board-conclusion-tags` 84/84；`foreign-sessions` 35/35；`board-round-switch` 50/50；`board-round-time` 42/42 等） | `harness.log` |
| 真实 Chrome geometry | after **104/104**（8 组×10 卡）；before v0.5.17 72/104 | `geometry-after.log`、`before-v0.5.17/unified-geometry.json` |
| v0.5.11 高度对照 | 50/104 checks（旧版没有统一角标/ICON 等新特性，仅用于高度对照） | `baseline-v0.5.11/`、`geometry-v0511.log` |

**更新/新增的断言**：
- `tests/client/board-styles.test.ts`：标题 13.5/600/18、卡 gap3/padding 8 10、identity-gap 2、顶行 24/22、芯片 24/22、角标 22/20、round 20、kw well 3 6、footer padding 5、操作 22×20 / sep 12 等。
- `tests/client/conclusion-tone-icon.test.ts` + harness `board-conclusion-tags.mjs`：紧凑 chip padding/font/line-height、icon 9px/margin 3、well 3 6；语义/颜色/微标题删除断言保留。
- `tests/client/harness/board-unified-card.mjs`：fixture **9→10 卡**（新增 `t-timeline`），断言更新为紧凑数值并保留 chip 不截断/不孤立角标/统一壳等全部旧断言（仍 19/19）。
- `tests/client/harness/board-round-time.mjs`：footer gap 3 6 / padding 5 / row-gap 2（42/42）。
- `tools/dev/board-unified-shot.mjs`：期望 chip 24/22、flags 22/20；新增 `density`（每 case 的标准卡高、`floor((733+8)/(h+8))` 同屏数）、`cardText`；新增「典型卡 ≤124px」「733px 列体同屏 ≥5」「时间与能力计数全宽可见」「Timeline 100% / 全部 8 个阶段已完成 / read_image / 200m 仍在」断言（104 条）。

**不是靠隐藏/折叠信息**：`whenVisible`、`capVisible`、`runVisible`、`stepsVisible` 断言全过；列头、筛选条仍显示；活动/Timeline/关键词/轮次/标题两行 clamp/composer 全部保留。history round hint 仍会按需显示（只收 padding/行高）。

## 5. 改动文件

- `packages/dsh-commander/src/client/styles.ts`（仅此一个源码文件）
- `packages/dsh-commander/tests/client/board-styles.test.ts`
- `packages/dsh-commander/tests/client/conclusion-tone-icon.test.ts`
- `packages/dsh-commander/tests/client/harness/board-unified-card.mjs`、`board-conclusion-tags.mjs`、`board-round-time.mjs`
- `tools/dev/board-unified-shot.mjs`
- `docs/architecture/board-card-unified-contract-patch.md` §7
- `CHANGELOG.md`、`docs/validation/task-card-density-compact-2026-12-26/{REPORT.md,release-notes.md}`
- `packages/dsh-commander/package.json` 版本 0.5.17→0.5.18（`engines` 保留 v0.5.17 范围，未回退）

## 6. 证据索引（`docs/validation/task-card-density-compact-2026-12-26/evidence/`）

- `after-v0.5.18/unified-{dark,light}-{252,220,196,164}.png` + `unified-geometry.json`（after 104/104）
- `before-v0.5.17/unified-{dark,light}-{252,220,196,164}.png` + `unified-geometry.json`（before 72/104，同一 10 卡 fixture / 同一脚本）
- `baseline-v0.5.11/unified-{dark,light}-{252,220,196,164}.png` + `unified-geometry.json`（旧版 10 卡 fixture 对照）
- `compare-shots/compare-{dark,light}-{252,220,196,164}.png`（左 Before·v0.5.17，右 After·v0.5.18，8 张）
- `density-summary.json`（三基线的四宽高度/同屏数/检查计数）
- `geometry-before.log`、`geometry-after.log`、`geometry-v0511.log`
- `typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`
- `built-sha256.txt`（client `a44c8a5c…`、window `7ae00a8f…`、native `34b104d1…`）

## 7. 发布与安装（见 `release-notes.md`）

- 版本 **0.5.18**；实现提交 `696f79237e8d7af2b390b96922ff47f4334bcd3b`（基于 v0.5.17 `88538ec`）；annotated tag `v0.5.18`（tag object `2aa993247d29a6be8f3d56f27b3cd91150e48405` → `696f792…`）；GitHub Release：`https://github.com/xx529/dsh-commander/releases/tag/v0.5.18`。
- Release 资产（`gh release view v0.5.18` 读回；下载回读与本地逐项一致）：
  - `dsh-commander-0.5.18-release.tgz` — SHA256 `8d1e33393f3927139495f478ae9ead1cd7bf637235fc7dfd7924367609f4879a`（3,066,877 B）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `34b104d134baf9edb27931ff067323c4c74c0fc7cf3df55abf86b9cd2530a16d`（5,816,224 B）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `c8c3f096656148d33448329f2906e2642b6400b747751acca050908fedf7d5f8`。
- 解包校验：`package.json` version=0.5.18、**无 `scripts.prepare`**、`engines.dsh` 仍为 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`；tarball 内 client/window/native = `a44c8a5c…` / `7ae00a8f…` / `34b104d1…`，与构建一致（`assets*.txt`、`built-sha256.txt`、`gh-release-view.json`）。
- 安装：先 `plugin_manager remove_bundle dsh-commander`（旧 0.5.17 备份 `/tmp/dshc-density-before-install-v0.5.18/dsh-commander`）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.18/dsh-commander-0.5.18-release.tgz` → 成功，返回 **`restart-required`**（未自动重启）。
- 安装后：desktop `dsh-commander@0.5.18`；三产物 SHA 与构建/Release 一致；profile dependency 指向 v0.5.18 tarball（`evidence/install-verify.txt`）。`engines.dsh` 保留 v0.5.17 的 rc.5 声明，**未覆盖并行任务的 engines 改动**。
- **生效方式**：仅 Client（`lib/client.js`）→ 先硬刷新 **⌘R**；若仍未生效，**⌘Q** 完全退出并重开 DSH。本轮未调用 osascript / 未杀 DSH / 未自动重启。

相关：`docs/architecture/board-card-unified-contract-patch.md` §7、`CHANGELOG.md` 0.5.18、`docs/validation/task-card-density-compact-2026-12-26/release-notes.md`、`evidence/refs.txt`。
