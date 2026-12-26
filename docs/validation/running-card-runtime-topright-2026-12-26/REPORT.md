# 运行中卡：计时 + 步数移至右上角（v0.5.19 · 2026-12-26）

> 任务 `task_my4jz1lj77ecc8` 第 1 轮。
> 用户原话：「dsh-commander 运行中的时间计时和步数，我想换到右上角的地方展示」＋截图（运行中卡「梳理companion-life-ui当前分支ASR与外部模型依赖」：顶行左侧工作区 chip，右上角空白；footer「今日 23:01 · ⏱ 3:36 · 20 步」）。
> 范围：**仅 dsh-commander Client 展示层** `BoardPage.tsx` / `styles.ts`（+ 测试 / 截图脚本 / 文档）。不改 Host、状态机、审批、权限、DDL、路由、DSH 宿主；不改 foreign-sessions；不动紧凑卡。
> 起点：`origin/master` 21111f8（v0.5.18 之上仅 plugin-market 文档提交）；实现提交基于此，`engines.dsh` 与 v0.5.18 的其它声明保持不变。

## 1. 结论

- **只移动「计时 + 步数」**：运行中卡（`status='running'` 且 `runtime.round === 当前轮`，即原 `showsRun` 条件）的 `⏱ 3:36` 与 `20 步` 从 footer 移到**顶行右侧 `.dshc-board-card-flags` 角标组**，合并成一个紧凑角标：`⏱ 1:50 · 38 步`（时钟 ICON + 紧凑时长 + `·` + 步数）。
- **footer 保留起始时间与能力计数**：运行中卡 footer 现在与其它列一致：左「今日 23:01」、右「能力 (2/5)」，**不再有 run/steps 与连接用的 `·` 分隔符**；其它列的 footer（含 review 的「开始 → 结束 · 时长」）完全没动。
- **复用顶行统一角标壳**：runtime 角标是 `.dshc-board-card-flags` 的**直接子项**，自动吃 `.dshc-board-card-flags > *` 的统一壳（高 22px / ≤208 20px、圆角 6、padding 0 7 / 0 6、gap 3、10px/650、1px currentColor 34% 描边 + 13% 浅底、icon 10px）。它是 `data-flag-count` 的一员：普通运行中卡 `flagCount=1`；与 owner 同时出现时为 `2`；和 review 的 verdict/未读/待确认/继续派发同一套整组换行与网格规则。仅把 runtime 在 ≤208 的内部 padding/gap/icon 再收小（见 §2），以让 220 宽还能与 `dsh-commander` chip 同行。
- **不挤坏 chip、不 orphan**：252/220 的 `dsh-commander` 运行中卡 chip 与 runtime 角标同一行；196/164 放不下时**整个 runtime 角标（单个 badge）换到下一行右对齐**（`top` 22→45，group 仍 1 行），chip 全文完整、不截断。长工作区 `companion-life-ui` 在 252 同行；220/196/164 整组换行，chip 也不截断。
- **不隐藏信息**：`whenVisible`、`capVisible` 全部 10 卡 × 8 组为 true；`runVisible`、`stepsVisible`（2 张 running 卡 × 8 组）true；`cardText` 含时长与步数；`Timeline100%` / `全部 8 个阶段已完成` / `read_image` / `200m` 仍完整。`title`（已运行 … · … 步）与 `data-running`、1 秒 tick 语义保留。
- **卡高**：252/220 不变（123 / 121px）；196/164 的 running / timeline 卡 **+6px**（136.9→142.9；timeline 231.8→237.8 / 229.8→235.8）。这是 footer 从 2 行变 1 行（−17）而顶行从 1 行变 2 行（+23）的结果，不是丢信息。典型非 running 卡高全部不变，733px 列体同屏数全部不变（标准卡 5、review 4/3/3/3、timeline 3）。
- 真实 Chrome：after **136/136** checks；before v0.5.18 **112/136**（差的 24 项 = 8 组 × 3 条新 runtime 断言）。单测 **1286/1286**、harness 全 PASS（`board-unified-card` 19→**24/24**）。

## 2. 实现（改了什么）

### 2.1 新结构（BoardPage.tsx）

- `BoardRunStat` 改为：外层 `<span className="dshc-board-badge dshc-board-card-run-badge" title={t('board.card.runStat', …)}>`，内层仍是 `<span className="dshc-board-card-run" data-running={ticking}>`（**纯时长**，保留 interact harness 的时长正则）+ `<span className="dshc-board-card-run-sep">·</span>` + `<span className="dshc-board-card-steps">20 步</span>`。
  - 原 `useState(now)` / `useEffect` 1 秒 tick 完全保留；`data-running` 仍在 `.dshc-board-card-run` 上，interact 的 live/frozen 断言原样通过。
  - `title` 用原 `board.card.runStat`（「已运行 {duration} · {steps} 步」）；视觉文本为紧凑 `1:50 · 38 步`。
- 新增 `const runStat = showsRun ? <BoardRunStat …/> : null`；`flagCount = cardBadges.length + (ownerTag===null?0:1) + (runStat===null?0:1)`；top 的 flags 组渲染 `{ownerTag}{cardBadges}{runStat}`；空组判断也加入 `runStat === null`。**showsRun 未改**（仅 running + runtime + 当前轮），queued/draft/proposed/blocked/review/done 都不会出现 runtime 角标。
- footer：删除 `showsRun && cardTime !== ''` 的 `data-when-sep` 分隔线与 `{showsRun ? <BoardRunStat/> : null}`；保留 `<span className="dshc-board-card-run-group">` 里的 `when`（review 的 `data-round-time` 分支也仍在）与右侧 capability。运行中 footer 不再有 `.dshc-board-card-run/.dshc-board-card-steps`。
- 删除已无引用的 `.dshc-board-card-sep` CSS；新增 `.dshc-board-card-run-badge`（color = label-secondary；内部 sep=tertiary；steps 继承），`dshc-board-card-run` 的 tabular-nums 保留（color 改为 inherit）。

### 2.2 视觉规格 / 取舍

| 项 | 252（base） | 220 / 196 / 164（≤208 容器） |
|---|---:|---:|
| runtime 外角标高 / 圆角 | 22px / 6px（= 顶行统一壳） | 20px / 6px（= 统一壳） |
| runtime 角标 padding / 内部 gap | 0 7 / 3px（与 verdict 等完全一致） | **0 3 / 2px**（仅 runtime 专门收紧；其它角标 0 6 / 3px） |
| 字体 / 字重 | 10px / 650（= 统一壳） | 9.5px / 650（= 统一壳） |
| 时钟 icon | 10px | **9px**（其它角标 9.5px） |
| 外框 / 浅底 | 1px currentColor 34% / 13%（= 统一壳） | 同左 |
| 角标宽度 | 88.6px | 75.2px |
| 排布（`dsh-commander` chip） | 与 chip 同行（top 24px） | 220 同行（top 22px）；196/164 整组换行（top 45px，仍单行 badge，右对齐） |

- **为何 ≤208 单独收 runtime 的 padding/gap/icon**：220 宽内容区 198px，chip 117.2 + gap 5；若沿用统一壳的 0 6/gap3/9.5 icon，runtime 角标 83.7px 会把 chip+角标总和推到 205.9px，角标整组掉到第二行（卡高 +23）。收到 0 3 / gap2 / 9 icon 后为 75.2px，总和 197.4px，**220 宽仍同行**（0.6px 余量；字体/主题不变，壳高/圆角/字重/字号仍与统一壳一致）。这是按信息密度做的唯一例外，**不隐藏任何字符**（时钟、时长、点、步数都在）。
- **长工作区名 `companion-life-ui`**（实测探针 `evidence/long-workspace-probe.json`，把 t-running 的 chip 文本替换为该名）：252 同行（chip 128.7 + 6 + 88.6 ≤ 230）；220/196/164 整组换行（top 45），`flagsRows=[1]`、`orphan=false`、`chipTextClipped=false`、`chipClipped=false`、`overflowX=false`。chip 不因角标而被 ellipsis。
- **owner + runtime 组合**（`showAllSessions=true`，fake foreign owner 快照）：运行中卡 flags = [指挥官派发, runtime]（`data-flag-count=2`），四宽都无 orphan；252 top 49（2 行：chip 行 + 整组角标行）、220/196/164 top 45；四宽 `overflowX=false`、`chipTextClipped=false`。review 卡变 4 / 5 角标，仍按 4→2×2（≤185）/ 5→3+2 网格。
- **补了 3 角标窄卡网格**：owner 打开时 t-legacy（verdict+未读+owner = 3 角标）在 164 宽旧 flex 会 2+1 orphan（v0.5.18 已有行为，非 runtime 引起）。v0.5.19 在 ≤185 加 `.dshc-board-card-flags[data-flag-count='3'] { display:grid; grid-template-columns: repeat(3,auto); gap:2px; justify-content:end }`，让 3 个角标 142px 内单排（140.7px），owner 模式 4 宽全部无 orphan。无 owner 时 3 角标的 review 卡也仍单排。
- **仅 Client**：Host/状态机/审批/权限/DDL/路由/DSH 宿主零改动；v0.5.18 的紧凑尺寸、foreign-sessions、手动紧凑卡（51px）不动；无 locale 新增/修改（复用 `board.card.runStat` / `board.card.steps`）。

## 3. 卡高 / 信息可见性（真实 Chrome，10 卡 fixture）

fixture 同 v0.5.18：10 卡（draft/proposed/queued/running/**t-timeline = running + workTimeline 100% 8 阶段全 done + runtime.activity read_image** / blocked / review 3 角标 / review 4 角标 + pendingContinue / legacy / done）；jsdom 真实 `lib/client.js` 导出 HTML → Chrome CDP 暗/亮 × 252/220/196/164。before 用 v0.5.18 旧 worktree 的 bundle + 旧 harness 生成同一 10 卡 HTML。

| 卡型（px） | 252 before→after | 220 | 196 | 164 |
|---|---:|---:|---:|---:|
| 典型详细（draft/proposed/queued/blocked/done） | 123→123 | 121→121 | 119.9→119.9 | 119.9→119.9 |
| running（t-running） | 123→123 | 121→121 | 136.9→**142.9** | 136.9→**142.9** |
| running + Timeline 100% + activity（t-timeline） | 197→197 | 217→217 | 231.8→**237.8** | 229.8→**235.8** |
| review 3 角标 | 177→177 | 197→197 | 211.9→211.9 | 211.9→211.9 |
| review 4 角标 + pendingContinue | 223.8→223.8 | 233.8→233.8 | 284.5→284.5 | 284.5→284.5 |
| legacy（旧记录） | 123→123 | 144→144 | 142.9→142.9 | 142.9→142.9 |

- **只 running 两张卡在 196/164 +6px**；解释：before footer 在 196/164 已折 2 行（`when` 行 + `cap` 行，37px）且 top 22；after footer 变 1 行（20px），但 runtime 角标整组折到 top 第二行（22+3+20=45），净 +6。252/220 因为 runtime 与 chip 同行，top 不变，footer 仍 1 行 → 高度不变。
- **同屏可见卡数**（733px 列体 / 8px gap 口径）：before 与 after 完全一致——标准 5 张（123/121/119.9/119.9），timeline 3 张（197/217/237.8/235.8），review 4/3/3/3，review-four 3/3/2/2。`evidence/density-summary.json`。
- **信息可见性**：after 136/136 断言通过，包括：所有卡 `whenVisible && capVisible`；running/timeline 的 `runVisible && stepsVisible` 且 `runInTop=true, stepsInTop=true, runInFoot=false, stepsInFoot=false`；`flags.dataCount='1'`、`flags.count=1`、`rowCount=1`、`orphan=false`；chip 不截断（`textClipped=false`, `chipClipped=false`）、无横向溢出；Timeline/activity 文本仍在（`Timeline100%`, `全部 8 个阶段已完成`, `read_image`, `200m`）。
- **before** 112/136：差的 24 = 8 组 × 3 条（运行中计时/步数在顶行、252/220 同行 196/164 整组换行、runtime 复用统一壳）；其它旧断言（无溢出、chip 不截断、review 统一壳、density 等）before 也通过。**owner 模式** 另测：四宽 all cards `orphan=false`、`overflowX=false`、`childOut=0`、chip 不截断（`evidence/owner-v0.5.19/`、`owner-combo-summary.json`）；owner 下 running flags `[2]` 四宽无 orphan。

## 4. 测试 / 构建验证

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | PASS | `evidence/typecheck.log` |
| 全量单测 | **1286/1286** | `evidence/test.log` |
| build（host+client+window） | PASS | `evidence/build.log` |
| build:native | PASS（首两次在线 crates 下载遇 rsproxy 504；复用 v0.5.18 worktree 的 `CARGO_HOME`/`CARGO_TARGET_DIR` 缓存后通过；native 源未改，新产物 SHA 见 `built-sha256.txt`） | `evidence/build-native.log` |
| verify-bundle | ok=true, failed=[] | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**：`board-unified-card` **24/24**（新增 runtime/owner 组合断言）、`board-round-time` 42/42、`board-conclusion-tags` 84/84、`foreign-sessions` 35/35、`board-round-switch` 50/50、`interact` 139/139 等 | `evidence/harness.log` |
| 真实 Chrome geometry | after **136/136**；before v0.5.18 112/136 | `evidence/geometry-after.log` / `geometry-before.log`、`after-v0.5.19/`、`before-v0.5.18/` |

**更新的测试/断言**：
- `tests/client/board-styles.test.ts`：footer 只留时间+能力；runtime badge 用顶行统一壳（无独立 height/padding/font）；≤208 的 runtime padding/gap/icon 收紧；≤185 的 3 角标 3 列网格。
- `tests/client/card-layout.test.ts`：BoardRunStat 新结构（外层 `dshc-board-badge dshc-board-card-run-badge`、内层纯时长 `dshc-board-card-run`、dot、steps）；top flags 渲染 `{runStat}`；flagCount 加入 runStat；footer 无 BoardRunStat/data-when-sep/run/steps。
- `tests/client/harness/board-unified-card.mjs`：19→**24** checks：run/steps 在顶行统一壳 badge、`data-flag-count=1`、footer 无 run/steps 仍 when+cap、非 running 卡无 runtime、t-timeline 的 Timeline+activity 保留、owner+runtime 组合（count=2，review 3→4/4→5）；fixture 提供 fake foreignSessions（默认 showAllSessions=false，最后才切 owner）。
- `tests/client/harness/board-round-time.mjs`：running 卡的 when 仍在 footer、run+steps 在顶行同一 runtime badge；footer 只 when<cap；其它列旧断言不变。
- `tools/dev/board-unified-shot.mjs`：104→**136** checks；metrics 增加 `runInTop/stepsInTop/runInFoot/stepsInFoot/runBadge`；每组新增 3 条 runtime 断言（顶行统一壳、排布/不 orphan/不截断、非 running 无 runtime）。
- `interact.mjs` 的 `.dshc-board-card-run` 正则/`data-running` 断言无需改（内层纯时长保留）并通过。

## 5. 改动文件

- `packages/dsh-commander/src/client/BoardPage.tsx`
- `packages/dsh-commander/src/client/styles.ts`
- `packages/dsh-commander/tests/client/board-styles.test.ts`
- `packages/dsh-commander/tests/client/card-layout.test.ts`
- `packages/dsh-commander/tests/client/harness/board-unified-card.mjs`
- `packages/dsh-commander/tests/client/harness/board-round-time.mjs`
- `tools/dev/board-unified-shot.mjs`
- `docs/architecture/board-card-unified-contract-patch.md` §8
- `CHANGELOG.md`、`docs/validation/running-card-runtime-topright-2026-12-26/{REPORT.md,release-notes.md}`
- `packages/dsh-commander/package.json` 版本 0.5.18→**0.5.19**（engines 不变）

## 6. 证据索引（`docs/validation/running-card-runtime-topright-2026-12-26/evidence/`）

- `before-v0.5.18/unified-{dark,light}-{252,220,196,164}.png` + `unified-geometry.json`
- `after-v0.5.19/unified-{dark,light}-{252,220,196,164}.png` + `unified-geometry.json`（136/136）
- `owner-v0.5.19/`（showAllSessions=true 的 8 组截图 + 几何；`owner-combo-summary.json`：四宽 bad=[]）
- `compare-shots/compare-{dark,light}-{252,220,196,164}.png`（左 Before v0.5.18，右 After v0.5.19，8 张）
- `long-workspace-probe.json`（`companion-life-ui` chip 四宽实测）
- `density-summary.json`（before/after 四宽十卡高度、同屏数、runTop 状态）
- `geometry-before.log`、`geometry-after.log`、`geometry-owner.log`
- `typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`
- `built-sha256.txt`（client `5ef5628e…`、window `b5d556b6…`、native `1b06760a…`）

## 7. 发布与安装

- 版本 **0.5.19**；实现提交 **`1a10e45`**（`1a10e4560392c244ba7f4b70f608f6db7bf46c80`）；annotated tag **`v0.5.19`**（tag object `85fb1a7f53fac1cfd249ef0f30fb1e543d598032` → commit `1a10e45`）；已 `git push origin HEAD:master`，远端 master = 本提交；GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.19>。
- 资产（`gh release view --json assets` digest / 下载后本地 shasum 一致）：
  | 资产 | 大小 | sha256 |
  |---|---:|---|
  | `dsh-commander-0.5.19-release.tgz` | 3,171,990 | `49e5a10b9ce1cc4aee7b131107bb829451cd8a462444b05f765794c5fc747ebd` |
  | `dsh-commander-shell-darwin-arm64` | 5,816,224 | `1b06760a72c971d39d893bdb8752daf13abfcd4f11d17a111f2882a84649aab4` |
  | `dsh-commander-shell-darwin-arm64.sha256` | 99 | `b7de29ea01d57548015f9412be4dc568611efb2b2f89a24ae9fda88050f7512a` |
- 包内 `package.json` = 0.5.19，`scripts.prepare` 已删（解包后验证 `prepare? False`），`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`；tgz 解包后 `lib/client.js` = `5ef5628e…`、`lib/window.js` = `b5d556b6…`、native = `1b06760a…`，与仓库构建一致。
- **desktop profile 已安装**：`plugin_manager remove_bundle`（applied）+ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.19/dsh-commander-0.5.19-release.tgz`（stage enable、enabled true、version 0.5.19、warnings []、**application `restart-required`**、`nextStep` 要求告知用户重启）。读回 `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：**0.5.19**、engines 同前、`prepare? False`；三个产物 SHA 与仓库/Release 完全一致（`evidence/install-verify.txt`、`pre-install-verify.txt`、`assets-download-sha.txt`、`assets-local-sha.txt`、`assets-gh-digest.txt`、`built-sha256.txt`）。安装前 v0.5.18 旧包已备份到 `/tmp/dshc-topright-before-install-v0.5.19/dsh-commander`；`~/.dsh/profiles/desktop/package.json` 依赖指向 v0.5.19 Release URL。
- **生效方式（仅 Client）**：不自动重启。先 **⌘R** 硬刷新当前 DSH Web GUI；仍无效再 **⌘Q** 完全退出并重开 DSH。未自动重启 DSH、未创建定时任务。
- 证据：`evidence/gh-release-view.json`、`refs.txt`、`install-verify.txt`、`pre-install-verify.txt`、`assets*.txt`、`git status`/`git ls-remote` 输出。
