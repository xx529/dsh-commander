# 运行中任务卡：token 只留数值 + 上下文百分比移到会话标题后（v0.5.26 · 2026-12-28）

> 范围：仅 `packages/dsh-commander` 的 Client 展示（`BoardPage.tsx` / `locales.ts` / `styles.ts`）与对应测试、几何脚本、契约 §5.3 文案；**未改 Host、状态机、存储、路由与原生壳**。
> 基线：`master` / `703d626`（含 v0.5.25 发布证据回填；远端 `origin/master` = `6448f80`，无并行改动）。
> 证据目录：`docs/validation/running-card-compact-labels-2026-12-28/`（`evidence/`、`shots/`）。

## 0. 结论

按用户反馈只做两处展示调整，口径与数据源不变：

1. **本轮 token 只留数值**：顶行 runtime 角标由 `⏱ 1:50 · 38 步 · 本轮 12.3k tokens` 改为 `⏱ 1:50 · 38 步 · 12.3k`；无数据只显示 `—`（不再有「本轮 — tokens」）。完整说明保留在 badge 的 `title` tooltip（`已运行 1 分 50 秒 · 38 步 · 本轮 12,345 tokens`）。
2. **上下文百分比移到会话标题后**：`47%` 从卡片主标题行移到身份网格的会话行，紧跟会话标题字段之后；只显示 `47%`（无数据 `—`），完整口径保留在 `title` 与 `aria-label`（`会话上下文已用 47% · 最近一次请求 60k / 128k tokens`）。

其余未动：非运行中卡不渲染这两项、紧凑卡保持原样；token/上下文的 Host 累计口径、SSE 实时刷新、缺失降级不变。

## 1. 用户反馈与落点

> 「1. 「本轮 12.3k tokens」只需要留 「12.3k」 这个数值就行；2. 47% 这个放到会话标题后面」

| 项 | 之前（v0.5.25） | 现在（v0.5.26） |
|---|---|---|
| 顶行角标 | `⏱ 时长 · N 步 · 本轮 12.3k tokens` | `⏱ 时长 · N 步 · 12.3k` |
| 角标无数据 | `本轮 — tokens` | `—` |
| 上下文位置 | 卡片主标题后（`dshc-board-card-head`） | 身份网格会话行内、会话标题字段后（`data-kind="session"`） |
| 上下文文案 | `上下文 47%` / `上下文 —` | `47%` / `—` |
| 完整说明 | badge `title` / chip `title` | 不变（chip 新增 `aria-label`，只显示数值后仍可读） |

## 2. 改动文件（文件:行号）

- `packages/dsh-commander/src/client/BoardPage.tsx`
  - `:397` 无 token 时改用 `board.card.roundTokensEmpty`；
  - `:422` 角标 token 文案渲染（`board.card.roundTokens` 现为 `{tokens}`）；
  - `:430-445` `BoardContextUsage`：只显示百分比 / `—`，`title` 与 `aria-label` 保留完整口径；缺窗口时用新增 `contextUsageHintNoWindow`（不再复用显示 key）；
  - `:2059` 从 `dshc-board-card-head` 移除，改为会话行 `button.dshc-board-card-field` 之后、round 状态之前渲染（`showsRun` 才渲染）。
- `packages/dsh-commander/src/client/locales.ts:520-526, 1747-1753` — zh/en 同步：`roundTokens`=`{tokens}`、`roundTokensEmpty`=`—`、`contextUsage`=`{percent}%`、`contextUsageEmpty`=`—`，新增 `contextUsageHintNoWindow`（zh/en 各 1 条）。旧 `runStatTokens` tooltip key 保留。
- `packages/dsh-commander/src/client/styles.ts:3832-3841, 3859` — `.dshc-board-card-context` 适配 16px 会话行（去掉 `align-self:flex-start` / 18px 高度，改 16px / 4px 圆角 / 9px 字；≤208 容器 15px / 8.5px）；runtime 角标内部分组规则不变。
- `docs/architecture/board-card-runtime-contract-patch.md` §5.2 / §5.3 — 同步 Client 展示文案与缺失占位说明。
- `packages/dsh-commander/tests/client/card-layout.test.ts:223-245` — 结构断言：上下文不再在 head、位于会话标题字段后、`showsRun` 才渲染、`aria-label`。
- `packages/dsh-commander/tests/client/harness/board-unified-card.mjs` — 展示断言：`12.3k` / `47%`、会话行位置、tooltip/aria-label、实时 13.1k / 48%、缺失 `—`、非运行中/compact 不渲染。
- `tools/dev/board-unified-shot.mjs` — 几何采集改为会话行内 chip，并断言 `contextInSessionRow` / `contextAfterSessionTitle` / `contextInRow` / `contextInHead === false`；164 宽 token 恢复单行。
- `packages/dsh-commander/package.json:3` — `0.5.25 → 0.5.26`；`CHANGELOG.md` 顶部新增 0.5.26 条目。

## 3. 前后截图与几何（真实 `lib/client.js` + 无头 Chrome）

同一 fixture（10 卡五列；两个运行中卡 `roundTokens=12345`、`contextPct=47`、`contextUsedTokens=60000`、`contextWindowTokens=128000`），暗 / 亮两主题 × 卡宽 252 / 220 / 196 / 164。

- 并排对比：`shots/before-after-dark-252.png`、`shots/before-after-dark-164.png`；`shots/before/` 为 v0.5.25 原图（`docs/validation/running-card-token-context-2026-12-28/evidence/after-chrome/` 的 8 张），`shots/after/` 为 v0.5.26 的 8 张。
- 完整几何：`evidence/after-chrome/unified-geometry.json`、摘要 `evidence/geometry-summary.json`。

**实测文案（fixture）**：

- `本轮 12.3k tokens` → `12.3k`；`上下文 47%` → 会话标题字段后的 `47%`；tooltip / aria-label 仍为完整说明。
- store 推送（等价 SSE `task.updated` 整行替换）后：`steps 39` → `13.1k`、`48%`。
- 缺字段（旧 Host）：只显示 `—`；`run` / `steps` / Timeline / activity 仍完整。

**Chrome 几何（暗 / 亮一致；144/144 断言通过）**：

| 项 | 252 | 220 | 196 | 164 |
|---|---:|---:|---:|---:|
| 横向溢出 / 越界 / 新 chip 越界 | 0 / 0 / false | 0 / 0 / false | 0 / 0 / false | 0 / 0 / false |
| runtime 角标高（v0.5.25 → v0.5.26） | 22 → 22 | 20 → 20 | 20 → 20 | 24 → 20 |
| runtime 角标内 token 行数 | 1 → 1 | 1 → 1 | 1 → 1 | 2 → 1 |
| 运行中卡高 普通 / Timeline+activity（v0.5.25 → v0.5.26） | 148 / 240 → 148 / 222 | 144 / 240 → 144 / 240 | 143 / 237.8 → 142.9 / 237.8 | 163.8 / 239.8 → 142.9 / 235.8 |
| 上下文 chip 在会话行内 / 在 head | true / false | true / false | true / false | true / false |
| 上下文 chip 在会话标题后 | true | true | true | true |
| 其余 8 张非 running 卡高度 | 全等 | 全等 | 全等 | 全等 |

- 说明：token 文案变短后 164 宽角标回到单行（高 20），运行中卡高度随之回落；上下文 chip 放进 16px 会话行不增加行高（窄容器 15px）。164 宽会话标题因让出 chip 宽度会更早省略（截图可见 `会话 t-r…`），这是把百分比放到会话标题后的空间代价；无横向溢出。

## 4. 测试 / 构建（实读结果）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量 `pnpm --filter dsh-commander test` | **1334/1334 PASS**（0 fail） | `evidence/test.log` |
| `build`（host + client + window） | PASS | `evidence/build.log` |
| `build:native` | PASS（0.60s，cargo 5 warnings；native 源未改，产物 SHA 同 v0.5.25） | `evidence/build-native.log` |
| `verify-bundle` | `ok=true, failed=[]`，client.js 1,294,965 B | `evidence/verify-bundle.json` |
| 全量 client harness | **37 脚本 / 1424 checks 全 PASS**（`board-unified-card` 29/29） | `evidence/harness.log`、`evidence/board-unified-card.log` |
| 真实 Chrome 几何 | **144/144**（暗/亮 × 4 宽度；10 卡，无 overflow） | `evidence/after-chrome.log`、`evidence/after-chrome/unified-geometry.json` |

产物 SHA256（`evidence/built-sha256.txt`）：

- `lib/client.js` — `2a74ac695921aab8bb51daf1752568a960ae39be3b012a74231516cc73d4727f`（1,294,965 B，v0.5.25 为 1,294,775 B）
- `lib/window.js` — `db8eb4b93222f83e51223dab4514abf0f728999bbb8100e058c282c2cd09de8b`（1,178,170 B，v0.5.25 为 1,177,946 B）
- `lib/host/query/task-runtime.js` — `d1c1e65d7e4077d7ca1465197d3fb5650fcd608241f30fdcb2c0464fbbb097c2`（未改，同 v0.5.25）
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）

## 5. 未验证项与风险

- **未在重启后的 live desktop DSH 页面逐项点击验收**（按规则不自动重启）。证据来自真实构建 bundle 的 jsdom/harness、无头 Chrome 真实布局；安装后需要用户手动 **⌘Q 完全退出并重开 DSH** 才加载新 Client。
- **仅文案/位置变化**：Host 累计、SSE 推送、缺失降级口径与 v0.5.25 相同，本轮未改 Host 代码，未重跑 Host e2e（v0.5.25 已跑 56/56）。
- **164 宽会话标题更早省略**（见 §3），无横向溢出；未做高 DPI / 其他字体专项验收（已测暗/亮）。
- 本轮按 pnpm 提示用 `CI=true` 运行（版本号变更触发依赖校验重建 `node_modules`，无 TTY 时默认中止），测试/构建结果与 `CI=true` 之前逐项一致。

## 6. 发布与安装

见下节（发布后回填）。

- **版本**：`0.5.25 → 0.5.26`；发布前 `git fetch origin` 对齐 `origin/master` = `6448f80`（v0.5.25），本地先提交了 v0.5.25 发布证据回填 `703d626`；push 覆盖 `6448f80..15d38a7`，无并行改动。
- **实现提交**：`15d38a7dccff0e6419fcc64e5f1ddca29c3d28ca`；**annotated tag** `v0.5.26`（tag object `7349aa750020be7daf28d03af2796682a7fed9d4` → `15d38a7…`，`git cat-file -t` = `tag`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.26>（`evidence/gh-release-view.json`）。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets-sha256.txt`、`evidence/download-sha256.txt`）：
  - `dsh-commander-0.5.26-release.tgz` — SHA256 `4f01f45bd874f7e48149f30c395b9b155eb9dcd9518a807cccd38fc4c8cd061b`（3,309,067 B；117 files；解包后无 `scripts.prepare`、version=0.5.26；`lib/client.js` `2a74ac69…` / `lib/window.js` `db8eb4b9…` / `lib/host/query/task-runtime.js` `d1c1e65d…` / native `ad975b38…` 与仓库构建一致；`evidence/package-check.txt`）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38…`（5,799,808 B，native 未改）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **安装 desktop profile**：先备份旧包（0.5.25）到 `/tmp/dsh-commander-before-release-v0.5.26-20261228-180428/dsh-commander` → `plugin_manager remove_bundle dsh-commander` → `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.26/dsh-commander-0.5.26-release.tgz` → **version 0.5.26，application `restart-required`**（`restartReason: unmanaged-plugin`，warnings []）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.26`、无 `prepare`、profile 依赖指向 v0.5.26 release tarball；安装后的 `lib/client.js` / `lib/window.js` / `lib/host/query/task-runtime.js` / native shell SHA 与仓库构建逐项一致；已装 `lib/client.js` 含新显示文案（`{tokens}`、`{percent}%`、`contextUsageHintNoWindow`），旧的「本轮 … tokens」「上下文 …%」显示文案已消失（`runStatTokens` tooltip 保留）。
- **生效方式**：仅 Client 半改动（Host / native 未改）→ 用户**手动 ⌘Q 完全退出并重开 DSH**（或页面硬刷新）加载新 Client；未自动重启、未创建任何重启任务。

## 7. 结论关键词（≤16 字）

- `positive` token 只留数值 12.3k
- `positive` 47% 移到会话标题后
- `positive` 完整口径留在 tooltip
- `positive` 1334 测试 + 144 几何全绿
- `warn` 164 宽会话标题更早省略
