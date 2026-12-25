# 任务卡时间：当天显示「今日」（v0.5.5 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 8 轮。用户：「任务卡中出现的时间，如果是当天就显示「今日」，非当天才显示日期」。
> 范围：只改时间显示（今日/日期）与其所需测试、原型、发布；不改验收状态机、审批逻辑、角标/关键词等其它行为，不碰无关 dirty 文件。

## 0. 实现

### 决策：跨天区间按「端点各自判断」

- 「今天」按**本地时区**本地日历日（00:00 边界）判断；`now` 可注入（默认 `Date.now()`），便于测试冻结「今天」。
- `formatRoundWindow` 的同一本地日区间只在开始侧写一次标签；**跨天区间对开始/结束两个端点分别判断**：
  - 昨天→今天：`12/24 23:50 → 今日 00:10 · 20m`
  - 今天→明天：`今日 23:50 → 12/26 00:10 · 20m`
  - 都非今天：`12/24 23:50 → 12/25 00:10 · 20m`（原样）
  - 同日今天：`今日 10:20 → 10:44 · 24m`；同日非今天：`12/25 10:20 → 10:44 · 24m`
- **时长计算不变**：`end - start` 实际差值 → `<1m` / `Nm` / `1h` / `1h Nm`（`formatRoundDuration` 未改）。
- 结束缺失只显示开始（今天 `今日 10:30` / 非今天 `12/25 10:30`）；旧记录回退 `formatBoardTime(createdAt ?? lastActivityAt ?? updatedAt)`，回退时间若是今天→`今日 10:15`，否则旧日期短格式。

### 代码位置

| 位置 | 改动 |
|---|---|
| `src/client/board.ts:889` | 新增 `TimeDisplayOptions { now?, todayLabel? }`、`localDayKeyOf`（本地日键，补零）。 |
| `src/client/board.ts:905` | `formatBoardTime(at, options = {})`：本地当天 → `${todayLabel ?? '今日'} HH:mm`；非当天保持原 `toLocaleString` 短格式（如 `12/24 19:28`）；无效值仍 `''`。 |
| `src/client/board.ts:953` | `formatRoundWindow(start, end, options = {})`：逐端点判断今天；同日只开始侧带标签；跨天两端各自 `今日`/`MM/DD`；时长不变。`formatRoundDuration` 未改。 |
| `src/client/BoardPage.tsx:1481` | review 区间调用 `formatRoundWindow(..., { todayLabel: t('board.time.today') })`；旧单时间回退 `formatBoardTime(..., { todayLabel: t('board.time.today') })`。 |
| `src/client/ArchivePane.tsx:300` | 共用 `formatBoardTime` 的归档时间也传 `todayLabel` → 当天同样显示「今日」。 |
| `src/client/locales.ts:624 / 1783` | 新增 `board.time.today`：zh `今日`、en `Today`。 |
| 未改 | Host（无新字段/无 DDL）、`formatRoundDuration`、脚注布局 CSS、`data-round-time` 两段拆分、状态机/审批/角标/关键词、`TaskModal` 的 `formatAbsTime`/`formatClockTime`（它们不是共用函数，分别显示 `MM-DD HH:mm` / `HH:mm`；本轮按「若共用才一并生效」不动）。 |

- 字体/宽度：`今日`（2 CJK 字）比 `MM/DD` 更短；原型实测换行行为不退化（252 全单行；164 跨天/1h40m 仍 2 行，footer 52px；其它尺寸同 v0.5.4）。

## 1. 测试与构建证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测 + 集成 + client 单测 | **1255/1255 pass**（0 fail；新增 4 条今日单测） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0 | `evidence/build-native.log` |
| verify-bundle | ok=true（0 failed） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（32 scripts，含 board-round-time 27/27） | `evidence/harness.log` |
| board-round-time（真实 bundle + jsdom） | **27/27 checks**（0.5.4 为 26；今日断言） | `evidence/board-round-time.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有未覆盖项） | `evidence/m23-e2e.log` |
| 原型 verify（无头 Chrome，固定基准日 2026-12-25） | **125/125**（0.5.4 为 113；+12 今日场景/断言） | `prototype/task-card-round-time/verification.json` / `evidence/prototype-verification.json` |

新增/更新单测 `tests/client/round-time.test.ts`（9 条）覆盖：
- 非今日同日/跨天/跨年、小时分钟、整小时、`<1m`（冻结 `now = 12/26` 保持 v0.5.4 断言）；
- 今日同日 `今日 10:20 → 10:44 · 24m`、今日小时 / 整小时 / `<1m` 时长不变；
- 跨天端点各自判断：昨日→今日、今日→明日、都非今日；
- 缺结束 / 仅结束：今日和日期两种；无效值 → 空串；
- `todayLabel: 'Today'` 英文；`formatBoardTime` 今日 `今日 10:15`、本地日界 00:00/23:59、英文 `Today 10:15`；
- `formatRoundDuration` 边界（负值 → `<1m`，不变）。
- harness `board-round-time.mjs`：动态相对「今天」的 fixtures，覆盖今日区间、跨天（昨天→今天 `12/24 23:50 → 今日 00:10 · 20m`）、`<1m`、缺结束今日 `今日 10:30`、旧 review 记录回退（今日 `今日 10:15` / 昨日日期单时间）、running 今日 `今日 10:15`、done 昨日旧日期、非 review 不用 round 区间、两段 DOM、CSS 规则、能力计数仍在、无 tooltip。
- 全量客户端其它 harness 32 脚本 PASS；原 1251 条测试全过。

**原型**：`prototype/task-card-round-time/` 更新 9 个场景（新增 `legacy-today`，演示基准日固定 2026-12-25）；`verify.mjs` 125/125（四档卡宽 252/220/196/164，今日/非今日/跨天/缺结束/旧回退/今日单时间/无裁剪/无横向滚动）；`shots/w{252,220,196,164}.png` 重拍；README 记录规则与布局指标（252 今日 when 126px；164 跨天/1h40m 仍 2 行、footer 52px）。

## 2. 版本、提交、Release 与资产（v0.5.5）

- 版本：**0.5.5**（patch；仅 Client 时间格式化/文案，无 Host 变更）。`package.json` 0.5.4 → 0.5.5。
- 提交：
  - 功能 `e9d036746d0b4fedaca46d88f9e3c651afaf32cc`（`feat(board): 任务卡时间当天显示「今日」，跨天端点各自判断（task_my1lwn15249860）`）
  - 发布 `9b9e2b4b8047ebf7561c49dfd183fa0cd27fb547`（`chore: release v0.5.5`）
  - annotated tag `v0.5.5` 对象 `fb15aaa43a88e8056d33591c7126d23244c742de` → `9b9e2b4…`
  - 发布时 `git ls-remote origin refs/heads/master refs/tags/v0.5.5*`（一次 SSL 抖动后重试成功）：master = `9b9e2b4…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.5>（非 draft / 非 prerelease；published `2026-12-25T03:47:54Z` = 11:47 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.5-release.tgz` | 3,136,298 | `ec521a65b828c5b8f730fd17bb136823abbd295b77cdc460818892b237c9dd16` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：`gh release download v0.5.5` 三文件 SHA 与暂存一致；tarball 111 files、`package.json` 0.5.5 无 `prepare`；raw tarball 3,136,323 bytes SHA `12b9769fd96f9f1d30d4c5f4056039d8116d5c7f57a303efa14c03da66f62133`（未上传）。首次 `gh release view` 遇 EOF，重试成功。
- 构建产物 SHA（`evidence/built-sha256.txt`）：
  - `lib/client.js` `87ef2c5a32c1a6549fa4ea58d56f69409c87deee5ad99d26b3f41321229361f7`（0.5.4 为 bd03f50f…）
  - `lib/window.js` `81311f6f26b8082432c978b6a4f4825816aed8af3e09bcf4f05b1f5e2f1b08c6`（0.5.4 为 9ed0aba2…）
  - `lib/host/index.js` `365384eb…` / `handlers.js` `056c5eb0…` / `server.js` `131302ef…` 未变；native `ad975b38…` 未变。
  - **仅 Client 改动（现有 `lib/client.js`、`lib/window.js`）**。

## 3. 安装核对（desktop profile）

- 备份（0.5.4）：`/tmp/dsh-commander-before-0.5.5-20261225-114937/`（包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: restart-required`（changed true，移除 0.5.4）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.5/dsh-commander-0.5.5-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.5`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`；pnpm 有 ECONNRESET 自动重试，exit 0，39.7s）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.5`，无 `scripts.prepare`。
  - desktop specifier = `https://github.com/xx529/dsh-commander/releases/download/v0.5.5/dsh-commander-0.5.5-release.tgz`。
  - `pnpm-lock.yaml` specifier / version 指向 v0.5.5；`resolution.integrity = sha512-KmGJGbr57F8y5pgi0Vfv3K0jHH2408BG1MOSiSeDkBn5cDiYj7Sy78on6BDMf/mPKoUr3NunrGEqC5lqJ9FwLw==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt`）。
  - 安装副本 SHA 与仓库构建一致：client `87ef2c5a…`、window `81311f6f…`、host index `365384eb…`、native `ad975b38…`。
- **未重启**：DSH 主进程 pid **5668** 启动时间仍 `Fri Dec 25 01:21:46 2026`（子进程 5715 亦未变，`evidence/process-state.txt`）；本轮安装后未自动重启，未做 live 人工验收。

## 4. 生效方式与验收

- 本轮**仅 Client 改动**（现有 `lib/client.js` / `lib/window.js`，无 Host 改动/无新增 lib 文件）→ 按仓库约定重装后**硬刷新页面（⌘R）**即可加载新 Client。
- `plugin_manager` 的通用返回仍是 `restart-required`；若硬刷新后看不到「今日」，再**完全退出并重新打开 DSH**（⌘Q）。无需再次重装。未替你重启，未做 live 人工验收。
- 刷新/重启后验收（本地时区「今天」）：待验收卡今日 → `今日 10:30 → 10:36 · 6m` 类；其它列今日单时间 → `今日 10:15`；非今日保持 `12/24 23:11 → 23:38 · 26m` / `12/24 19:28`；跨天昨天→今天 → `12/24 23:50 → 今日 00:10 · 20m`；归档（共用 `formatBoardTime`）今日也显示「今日 HH:mm」。时长与脚注换行/布局不变。

## 5. 未验证项 / 风险

- **未做刷新后 live 人工验收**：没有重启/刷新用户 DSH；需用户刷新后确认。仅 Client 改动，无数据/DDL/契约字段变更。
- 判定基于浏览器本地时区与 `Date.now()`；无时区设置项，跟随系统。
- 跨天按「端点各自判断」：可能出现 `12/24 23:50 → 今日 00:10` / `今日 23:50 → 12/26 00:10` 混合标签；这是刻意选择（用户字面「是当天就显示今日」逐端点生效），已在契约与 README 说明。
- 英文 `Today` 文案由 `todayLabel` 传入；原型未做英文切换截图（生产走 `t('board.time.today')`，单测验证 en 输出）。非今日 `formatBoardTime` 仍由 `toLocaleString` 输出本地化日期（与 v0.5.4 一致，不强行改成固定 `MM/DD`）。
- `TaskModal`/Timeline 的 `formatAbsTime`/`formatClockTime` 是独立格式函数，未共用本次的 `formatBoardTime`/`formatRoundWindow`，本轮未改；若后续希望详情也显示「今日」，需另开范围。
- 其它列（running/done）仍只显示旧单时间（今天则「今日 HH:mm」），不使用 `roundStartedAt`/`roundEndedAt` 区间（与 v0.5.4 相同）。

## 6. 结论关键词（建议写入 conclusionTags）

```json
[
  {"text":"当天时间显示今日","tone":"positive"},
  {"text":"跨天端点各自判断","tone":"neutral"},
  {"text":"时长计算保持不变","tone":"positive"},
  {"text":"v0.5.5 已发布并安装","tone":"positive"},
  {"text":"待硬刷新后生效","tone":"warn"}
]
```

## 7. 证据清单（`docs/validation/round-time-today-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-round-time.log`、`m23-e2e.log`、`prototype-verification.json`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-round-time/verification.json`（125/125）、`prototype/task-card-round-time/README.md`、`docs/architecture/round-time-contract-patch.md` §6。
