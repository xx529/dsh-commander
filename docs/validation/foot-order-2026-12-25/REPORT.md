# 任务卡脚注字段顺序统一（v0.5.6 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 9 轮。用户：「这个运行中 时间放前面，执行时长和步数放后面，其他状态的任务卡也统一这个先后顺序」。
> 范围：只改任务卡脚注的时间显示/字段顺序及所需测试、原型、发布；不改验收状态机、审批、角标/关键词、Host 字段/DDL。不碰无关 dirty 文件。

## 0. 改动

### 统一顺序（所有状态、同一份 footer 渲染代码）

- [BoardPage.tsx](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/BoardPage.tsx#L1709) 的共享 `.dshc-board-card-foot` 只重排 JSX：
  **时间（`dshc-board-card-when`） → `data-when-sep` `·` → `<BoardRunStat>`（时长 → 步数） → 能力计数（最右，原有结构）**。
  之前是 `<BoardRunStat>`（时长 · 步数） → `·` → 时间；现在时间为第一项。没有为各列写不同的顺序分支；`BoardRunStat` 内部（`formatRunDurationCompact(elapsed) → · → steps`）未改。
- 运行中：`13:59 · 38 步 · 今日 11:37` → **`今日 11:37 · 13:59 · 38 步`**（+ 能力计数仍在最右）。
- 待验收：`今日 10:20 → 10:44 · 24m · 能力 (3/5)`（原本时间在前，保持；时间区间仍先于能力计数）。
- 待派发（draft/proposed）、queued、blocked、done：`今日 HH:mm` / 旧日期单时间在最前 → 能力计数（原本也是时间在前，确认统一）。queued/blocked 等没有 runtime 的卡不显示时长/步数（沿用 `showsRun` 条件）。
- 格式仍是 v0.5.5 的「本地时区今日 / 日期」规则；时长/步数文案、能力计数均未改；无新指标。

### 窄卡（不退化 + 一处 v0.5.4 收尾）

- 既有 `@container card (max-width:208px)`「隐藏绝对时间，保时长/步数」规则未改（非 review 旧卡 / 旧记录继续按原行为）。
- v0.5.4 的 review 区间时间在 ≤208px 会被旧 `.dshc-board-card-when` 隐藏规则吞掉（新规则没写 display）。本轮在 [styles.ts](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/styles.ts#L1234) 的 `.dshc-board-card-when[data-round-time='true']` 加 `display: inline;`（specificity 0,2,0 > 0,1,0），使 review 区间在窄卡仍显示，并继续沿用「`→` 后拆两段优先换行 / 能力计数换到下一行」的规则（原型实测不变）。
- 没改其它脚注字体/字号/间距/媒体查询。

## 1. 验证与证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测 + 集成 + client 单测 | **1256/1256 pass**（+1 `card-layout.test` 顺序断言） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0 | `evidence/build-native.log` |
| verify-bundle | ok=true（0 failed） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（32 scripts） | `evidence/harness.log` |
| board-round-time（真实 bundle + jsdom） | **42/42 checks**（0.5.5 为 27；+顺序断言） | `evidence/board-round-time.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有未覆盖项） | `evidence/m23-e2e.log` |
| 原型 verify（无头 Chrome） | **144/144**（0.5.5 为 125；+19 顺序断言/场景） | `prototype/task-card-round-time/verification.json` / `evidence/prototype-verification.json` |

新增测试：
- `tests/client/card-layout.test.ts:156`：源码顺序 `when < data-when-sep < <BoardRunStat> < cap`、只有一份 `<BoardRunStat>`。
- `tests/client/harness/board-round-time.mjs`：新增 states fixtures `draft/proposed/queued/running/blocked/review/done`；running 带固定 runtime（13:59 / 38 步）：
  - 文本 `今日 11:37 · 13:59 · 38 步` + 能力计数；DOM 顺序 `when < when-sep < run < steps < cap`。
  - review 区间在能力计数前；draft / queued / blocked 今日 `今日 10:15` 在能力前；proposed / done 非今日旧日期在能力前。
  - 非 running 无 `.dshc-board-card-run` / `.dshc-board-card-steps`；review 的 `display:inline` 与旧 narrow 隐藏规则均有断言；无 tooltip 残留。
- 原型 `prototype/task-card-round-time/`：新增 **`?view=order`**（7 张状态样例：draft/proposed/queued/running/blocked/review/done） + `shots/order-w252.png`；verify 144/144（原 review 四档 125 项仍全过）；README 已更新顺序/截图/指标。
- 全量 1256 tests、全量 harness 32 scripts PASS。

## 2. 版本、提交、Release 与资产（v0.5.6）

- 版本：**0.5.6**（patch；仅 Client footer 排布 + 一条样式 specific 修正）。`package.json` 0.5.5 → 0.5.6。
- 提交：
  - 功能 `8fece9e5ebf8f0c73e18ee6a9ec8fdc5fd89f5de`（`fix(board): 任务卡脚注统一为 时间 → 运行时长/步数 → 能力计数（task_my1lwn15249860）`）
  - 发布 `b8bd74f342136fb1f4dcc5a5d3f1ba62660bd4fa`（`chore: release v0.5.6`）
  - annotated tag `v0.5.6` 对象 `9b0285b3b4b965712fdf217e7ef941b6a9ea267d` → `b8bd74f…`
  - 发布时 `git ls-remote origin refs/heads/master refs/tags/v0.5.6*`：master = `b8bd74f…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.6>（非 draft / 非 prerelease；published `2026-12-25T04:08:13Z` = 12:08 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.6-release.tgz` | 3,136,300 | `1fe64107b9e67d7acac6be8bd86e7893f3d974fd4fb52bd1c179a5debfa17116` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：`gh release download v0.5.6` 三文件 SHA 与暂存一致；tarball 111 files、`package.json` 0.5.6 无 `prepare`；raw tarball 3,136,325 bytes SHA `5e63075534fc6199450bd20ae615e73e846750bde4c8e0e4c6d6b94414540bd8`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：
  - `lib/client.js` `b13b6b74120a79bef6eb2cfbc883b2159fa5edd02f444a71cc5f524f075fccb8`（0.5.5 为 87ef2c5a…）
  - `lib/window.js` `c850fba6118be3f8982767f0eb030be8e927fd824adb8170a3778f1df9b66568`（0.5.5 为 81311f6f…）
  - `lib/host/index.js` `365384eb…` / `handlers.js` `056c5eb0…` / `server.js` `131302ef…` 未变；native `ad975b38…` 未变。
  - **仅 Client 改动（现有 `lib/client.js`、`lib/window.js`）**；无 Host 字段/契约/DDL 变更。

## 3. 安装核对（desktop profile）

- 备份（0.5.5）：`/tmp/dsh-commander-before-0.5.6-20261225-120830/`（包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: restart-required`（changed true；移除 0.5.5）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.6/dsh-commander-0.5.6-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.6`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`; pnpm exit 0 7.2s）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.6`，无 `scripts.prepare`。
  - desktop specifier = `https://github.com/xx529/dsh-commander/releases/download/v0.5.6/dsh-commander-0.5.6-release.tgz`。
  - `pnpm-lock.yaml` specifier/version 指向 v0.5.6；`resolution.integrity = sha512-PRxGwsBXfyGQVdkGU8aR8voNdlYr0A9sFPiokOzBoqRZb0YX4wC8aBXFGivn2jileIV3XGPCqT6019S6kpl9Rw==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt`）。
  - 安装副本 SHA 与仓库构建一致：client `b13b6b74…`、window `c850fba6…`、host index `365384eb…`、native `ad975b38…`。
- **未重启**：DSH 主进程 pid **5668** 启动时间仍 `Fri Dec 25 01:21:46 2026`（子进程 5715 亦未变，`evidence/process-state.txt`）；本轮安装后未自动重启，未做 live 人工验收。

## 4. 是否需要硬刷新 / 重启

- 本轮**仅 Client 改动**（现有 `lib/client.js` / `lib/window.js`；无 Host 改动、无新增 lib 文件）→ 按仓库约定重装后**硬刷新页面（⌘R）**即可加载新 Client。
- `plugin_manager` 仍通用返回 `restart-required`；若硬刷新后脚注顺序仍旧，再**完全退出并重新打开 DSH**（⌘Q）。无需重装。未替你重启，未做刷新后 live 人工验收。
- 刷新后验收：
  - 运行中卡：`今日 11:37 · 13:59 · 38 步`（时间最前；后跟运行时长、步数；能力计数在最右）。
  - 待验收卡：`今日 10:20 → 10:44 · 24m` 后接能力计数（顺序未变）。
  - 待派发 / queued / blocked / done：`今日 HH:mm` 或旧日期单时间在最前，后接能力计数；非今日仍显示日期。
  - 窄卡（≤208px）非 review 仍按旧规则隐藏绝对时间（保时长/步数）；review 区间因 `display:inline` 覆盖不再被隐藏，仍按「→ 后换行 / 能力换行」。

## 5. 未验证项 / 风险

- **未做刷新后 live 人工验收**：未重启/刷新用户 DSH；需用户硬刷新后确认。
- 本轮只调整 DOM 顺序与一条 specificity 修正；无 Host/字段/DDL 变更。旧记录/旧 Host 的回退与 `今日` 规则沿用 v0.5.5。
- 旧的 `@container card (max-width:208px)` 隐藏绝对时间规则对非 review 卡不做改动（原有窄卡行为）；review 区间在窄卡显示已通过 `display:inline` 修正（由原型与 CSS 断言验证，未在 live 窄窗实测）。
- 原型 `?view=order` 只捕获 252px（`order-w252.png`），四档宽度的 review 时间布局由原 `w{252,220,196,164}.png` 覆盖；原型未包括真实 `@container` 隐藏规则的精确模拟（仅用于顺序/文案/换行原型）。
- 未改 `TaskModal`/Timeline 的 `formatAbsTime`/`formatClockTime` 独立格式（同 v0.5.5）。

## 6. 结论关键词（建议写入 conclusionTags）

```json
[
  {"text":"脚注时间统一放最前","tone":"positive"},
  {"text":"运行时长与步数后置","tone":"positive"},
  {"text":"各状态字段顺序一致","tone":"neutral"},
  {"text":"v0.5.6 已发布并安装","tone":"positive"},
  {"text":"待硬刷新后生效","tone":"warn"}
]
```

## 7. 证据清单（`docs/validation/foot-order-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-round-time.log`、`m23-e2e.log`、`prototype-verification.json`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-round-time/verification.json`（144/144）、`prototype/task-card-round-time/README.md`、`docs/architecture/board-foot-order-contract-patch.md`。
