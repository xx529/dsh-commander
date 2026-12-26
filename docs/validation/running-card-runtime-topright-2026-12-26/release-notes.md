## v0.5.19 — 运行中卡计时 + 步数移至右上角（第 1 轮）

基于 v0.5.18 / master 21111f8（v0.5.18 之上仅 plugin-market 文档），仅 Client `BoardPage.tsx` + `styles.ts`（+ 测试 / 截图 / 文档）；保留 v0.5.18 紧凑密度、v0.5.13/14 统一结构、v0.5.12 foreign-sessions、engines rc.5 声明。

### 改动

- **只移动计时 + 步数**：running（当前轮）详细卡在顶行 `.dshc-board-card-flags` 末尾新增 runtime 角标 `⏱ 1:50 · 38 步`（时钟 ICON + 紧凑时长 + `·` + `N 步`）；内层 `.dshc-board-card-run` 仍为纯时长，`data-running` / 1s tick / `title`「已运行 … · … 步」保留。
- **统一壳**：runtime 是 flags 直接子项，复用 v0.5.14 顶行统一壳（22/≤208 20px 高、圆角6、padding 0 7/6、10/9.5px 650、currentColor 34% 描边 + 13% 浅底、icon 10/9.5px），中性 label-secondary 色。`flagCount` 计入 runtime（running `data-flag-count=1`，owner+running=2）；整组换行/4→2×2/5→3+2 规则沿用。**仅 ≤208 runtime 内部 padding 0 3 / gap 2 / icon 9**（75.2px）→ 220 宽仍与 `dsh-commander` chip 同行（197.4≤198）。
- **排布**：252/220 同行；196/164 整组换行到下一行右对齐（top 22→45），单行 badge 不 orphan；chip 不截断。长工作区 `companion-life-ui`：252 同行，220/196/164 整组换行，chip 全文保留。owner+runtime 四宽无 orphan。≤185 新增 3 角标 3 列 grid（gap2）以防 owner+2 角标在 164 宽 2+1 orphan（v0.5.18 既有）。
- **footer**：运行中卡只留左「今日 23:01」+ 右「能力 (2/5)」；去掉时长/步数及前置 `·`（`data-when-sep`）。其它列 footer 不动。删除 `.dshc-board-card-sep`。
- **未隐藏信息**：四宽 `whenVisible` / `capVisible` / `runVisible` / `stepsVisible` 全 true；`Timeline100%` / `全部 8 个阶段已完成` / `read_image` / `200m` 仍完整；10 卡 fixture 其它 8 卡高全不变。

### 卡高 / 验证

- 真实 Chrome 暗/亮 × 252/220/196/164，10 卡 fixture：**after 136/136**；before v0.5.18 112/136（差 8 组×3 条 runtime 断言）。
- 高度：252/220 不变（running 123/121；timeline 197/217）；196/164 running 136.9→**142.9**、timeline 231.8→**237.8** / 229.8→**235.8**（+6：footer 2→1 行、top 1→2 行；非隐藏换矮）。典型详细卡 123/121/119.9/119.9；review 177/197/211.9/211.9；review-four 223.8/233.8/284.5/284.5。733px 列体同屏数全部不变（标准5、timeline3、review 4/3/3/3、review-four 3/3/2/2）。
- typecheck PASS；全量单测 **1286/1286**；build PASS；build:native PASS（首次在线下载 crates 遇 rsproxy 504，复用 v0.5.18 worktree 的 CARGO_HOME/target 缓存后通过，native 源未改）；verify-bundle ok；全量 client harness PASS（`board-unified-card` **24/24**、`board-round-time` 42/42、`board-conclusion-tags` 84/84、`foreign-sessions` 35/35、`interact` 139/139）。证据 `docs/validation/running-card-runtime-topright-2026-12-26/REPORT.md` + 8 张 before/after 对照。

### 安装 / 生效

- 仅 Client（`lib/client.js`）→ 先硬刷新 **⌘R**；仍无效再 **⌘Q** 完全退出重开 DSH。安装返回 `restart-required` 属预期；未自动重启。
