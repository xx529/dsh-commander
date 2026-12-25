# 待验收卡脚注：最后一轮起止 + 时长（v0.5.4 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 7 轮。用户：「@dsh-commander 待验收卡片的这里的时间应该是显示最后一轮的开始和结束的时间，并展示出时长」。
> 范围：只改待验收卡底部时间信息及其所需数据/测试/原型/发布；不改验收状态机/审批逻辑、不改其它看板行为与样式。

## 0. 查明（字段来源）与问题

- 旧实现：`BoardPage.tsx` 的 `cardTime = formatBoardTime(task.createdAt ?? task.lastActivityAt ?? task.updatedAt)`。
  待验收卡因此显示**任务创建时间**：截图里的第 3 轮卡（`task_my1ha3c78d00cf`）`createdAt = 2026-12-24 19:28:20`，与最后一轮（12/25）无关，也没有时长。
- 已有字段（只读 sqlite + 类型/投影核对）：`TaskView` 原先只有 `createdAt` / `statusEnteredAt` / `updatedAt` / `lastActivityAt` / `round` / `runtime`。
  - `runtime.startedAt/endedAt` **只在 status=running 时投影/水合**，review 卡没有；
  - `statusEnteredAt` 是「进入待验收时刻」（可作为结束），但没有当前轮开始时间；
  - `TaskRecord` 无「当前轮 startedAt/endedAt」持久化字段；`timeline` 有逐轮 `round` + `type='dispatch'|'continue'` 的派发时刻，`statusEnteredAt` 有新状态迁移写入值。
  → 采用**最小 Host 加法**（纯派生视图字段；无 DDL/迁移，不改 `TaskRecord`）。
- live 抽样（只读 sqlite，`evidence/live-round-time-sample.txt`）：`task_my1ha3c78d00cf` round 3
  - 开始：`task_timeline` 当前轮最新 `type='continue'` → 12/25 10:30:15（「第 3 轮派发到…」；10:30:15 也是「回合开始」）
  - 结束：`statusEnteredAt` → 12/25 10:36:20（「工作会话回合结束，自动进入待验收（待报告）」）；commander 报告 10:37:18 不改变结束
  - 结果：**`12/25 10:30 → 10:36 · 6m`**

## 1. 实现

### Host（加法、无 DDL）

| 位置 | 改动 |
|---|---|
| `src/host/query/round-timing.ts`（新） | `roundTimingOf(task): { startedAt, endedAt } \| undefined`：仅 `status === 'review'` 返回。**开始** = 当前轮 `timeline` 里 `type='dispatch' \| 'continue'` 的最新 `at`（不匹配当前轮忽略；无则回退 `createdAt`）；**结束** = `deriveStatusEnteredAt(task)`（新记录 `statusEnteredAt`；旧 review 记录 `reportPending.since` / `updatedAt`）。 |
| `src/host/api/state.ts:67` | `TaskView` 新增可选 `roundStartedAt?: number`、`roundEndedAt?: number`。`buildTaskView` 在 L284 调 `roundTimingOf`，仅 review 时投影两个字段（L295）。 |
| 快照 / SSE | 快照 `buildSnapshot` 和 SSE `emitTaskChange` 共用 `buildTaskView` → 两边自动带；无新增事件。旧 Host 缺字段 → Client 回退旧版单时间。 |
| 未改 | `TaskRecord` / SQLite schema / 所有写入口 / 状态机 / 审批 / 其它字段；无新 i18n key；无 tooltip。 |

### Client

| 位置 | 改动 |
|---|---|
| `src/client/board.ts:915` | `formatRoundDuration(ms)`：`<1m`（<60s）/`Nm`/整小时 `1h`/`1h Nm`；负值按 0。 |
| `src/client/board.ts:926` | `formatRoundWindow(startedAt, endedAt)`：本地时区 `MM/DD HH:mm` 手工补零。同日 `12/25 10:20 → 10:44 · 24m`；跨天 `12/24 23:50 → 12/25 00:10 · 20m`；结束缺失只显示开始 `12/25 10:30`；只有结束显示结束；两者皆无/无效 → `''`。 |
| `src/client/types.ts` | `TaskView` 加可选 `roundStartedAt?` / `roundEndedAt?`。 |
| `src/client/BoardPage.tsx:1481` | 仅 `column.id === 'review'` 用 `formatRoundWindow(task.roundStartedAt, task.roundEndedAt)`；非空才用它，否则回退旧 `formatBoardTime(createdAt ?? lastActivityAt ?? updatedAt)`。其它列无论数据如何都走旧单时间。 |
| `src/client/BoardPage.tsx:1708` | review 有轮次时间时 foot/when 加 `data-round-time='true'`；文案在 ` → ` 拆成两段 `.dshc-board-card-when-part`（开始→ / 结束·时长），优先在箭头后换行；缺结束/旧记录保持单节点。 |
| `src/client/styles.ts:1232` | **仅** `[data-round-time='true']` 的脚注：`flex-wrap:wrap; row-gap:3px`；run-group `flex:1 1 auto; white-space:normal; overflow:visible`；when `min-width:0; white-space:normal; overflow-wrap:anywhere; line-height:14px`；when-part `display:inline-block; white-space:nowrap`。其它脚注 CSS 未改。 |

### 文档 / 原型

- 契约：新增 `docs/architecture/round-time-contract-patch.md`；`task-state-machine-final.md` §5.3 注记。
- 原型：新增 `prototype/task-card-round-time/`（独立只读；8 场景；四档卡宽 252/220/196/164；`node verify.mjs` 无头 Chrome **113/113**；写 4 张截图 `shots/w{252,220,196,164}.png` + `verification.json`；README 记录字段来源/格式/布局指标）。
- `CHANGELOG.md` 0.5.4；`packages/dsh-commander/package.json` 0.5.3 → 0.5.4。

## 2. 测试与构建证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测 + 集成 + client 单测 | **1251/1251 pass**（1241 + 新 10 条） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0 | `evidence/build-native.log` |
| verify-bundle | ok=true（0 failed） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（32 scripts，含新增 `board-round-time`） | `evidence/harness.log` |
| board-round-time（真实 bundle + jsdom） | **26/26 checks** | `evidence/board-round-time.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有未覆盖项） | `evidence/m23-e2e.log` |
| 原型 verify（无头 Chrome） | **113/113** | `prototype/task-card-round-time/verification.json`（副本 `evidence/prototype-verification.json`） |

新增测试：
- `tests/unit/round-timing.test.ts`（5 条）：当前轮最新 dispatch/continue 取值、忽略旧轮、回退 createdAt、结束回退 reportPending.since/updatedAt、只 review、buildTaskView 投影。
- `tests/client/round-time.test.ts`（5 条）：同日/跨天/跨年、`1h 40m` / `1h` / `<1m`、结束缺失/仅结束/无效值、负时长。
- `tests/client/harness/board-round-time.mjs`：6 种有效格式逐字比对 + 缺失结束 + 旧记录回退旧 `formatBoardTime` + running/done 不变 + 两段 DOM（parts=2）+ `data-round-time=true` + 能力计数仍在 + CSS 新规则存在；注册进 `run-harness.mjs`。
- 回归：入参旧测试 1241 全部通过；`board-conclusion-tags`/其它 harness 全部 PASS。

**原型排版度量（113 项）**：252 全部单行（footer 21px）；220 的跨天/1h40m 文字仍单行、能力计数换行（38px）；196 全部能力计数换行；164 跨天/1h40m 在箭头后 2 行（`→` 行尾，`12/25 00:10 · 20m` 下一行；when 28px / footer 52px），其余单行。文本 right ≤ foot right、无 overflow hidden 裁剪/ellipsis、无横向滚动；缺结束只开始；旧记录回退合法。live 期望值：截图卡 → `12/25 10:30 → 10:36 · 6m`。

## 3. 版本、提交、Release 与资产（v0.5.4）

- 版本：**0.5.4**（patch + 加法视图字段；无 DDL/迁移）。`package.json` 0.5.3 → 0.5.4。
- 提交：
  - 功能 `c437f173830204db3a38f495d5459488019855e5`（`feat(board): 待验收卡脚注显示最后一轮起止与时长（task_my1lwn15249860）`）
  - 发布 `1d463a41fe5ca15145795f4a13de55cf2754842f`（`chore: release v0.5.4`）
  - annotated tag `v0.5.4` 对象 `dd57802100f9302e4798473eb9a04b0eba818306` → `1d463a4…`
  - 发布时 `git ls-remote origin refs/heads/master refs/tags/v0.5.4*`：master = `1d463a4…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.4>（非 draft / 非 prerelease；published `2026-12-25T03:06:51Z` = 11:06 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.4-release.tgz` | 3,135,597 | `f758ff812ee04c024656b31f7091a8f4f850869cc8c6f75f98723bf94fb88b32` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：`gh release download v0.5.4` 三个文件 SHA 与暂存一致；tarball 111 files、`package.json` 0.5.4 无 `prepare`；raw tarball 3,135,621 bytes SHA `6865abb788ccbe5ced218c1f60a1abc08f54d7f77648c330d83e53ba162a7196`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：
  - `lib/client.js` `bd03f50f5e5b345cc561ef2b9eda73f9843e4a0c2b761026236b73bb2b5cea7d`（0.5.3 为 7eaf23fe…）
  - `lib/window.js` `9ed0aba2c6e2588a51219c70ead7d3699308abe1f7ab48bc59663f7a1b4139f1`（0.5.3 为 e8032811…）
  - `lib/host/api/state.js` `19252b5735fb059045fbc82bfe855c7bd8a1e159c56f40753de14f311934e60f`（新字段投影）
  - `lib/host/query/round-timing.js` `076ee6d9fa73d388d6bf2dff9e3be85349cabc4edb8ca0bfa4ca8dad6abbba93`（新）
  - `lib/host/index.js` `365384eb…` / `handlers.js` `056c5eb0…` / `server.js` `131302ef…` 未变；native `ad975b38…` 未变。
  - **Host + Client 都改**（新增 host 派生文件；需重装 + 重启）。

## 4. 安装核对（desktop profile）

- 备份（0.5.3 安装）：`/tmp/dsh-commander-before-0.5.4-20261225-110733/`（包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: restart-required`（changed true；移除 0.5.3）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.4/dsh-commander-0.5.4-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.4`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`；pnpm 有一次 ECONNRESET 自动重试成功，exit 0，19.9s）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.4`，无 `scripts.prepare`。
  - desktop `package.json` specifier = `https://github.com/xx529/dsh-commander/releases/download/v0.5.4/dsh-commander-0.5.4-release.tgz`。
  - `pnpm-lock.yaml` specifier / version 指向 v0.5.4；`resolution.integrity = sha512-hsp2tUb13my0mR3eKp/kPLU/gQmQ0JC2MC07bQ3v55RncGT3kY8eUy+n+DBysXg8Mta7/zYquQXJ/Gq0reQ0Wg==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt` / `pnpm-lock-excerpt.txt`）。
  - 安装副本 SHA 与仓库构建逐项一致：client `bd03f50f…`、window `9ed0aba2…`、host index `365384eb…`、state.js `19252b57…`、round-timing.js `076ee6d9…`、native `ad975b38…`。
- **未重启**：DSH 主进程 pid **5668** 启动时间仍 `Fri Dec 25 01:21:46 2026`（子进程 5715 亦未变，`evidence/process-state.txt`）；本轮安装后未自动重启，未做 live 人工验收。

## 5. 是否需要重启

- **Host + Client 都改**（新增 `lib/host/query/round-timing.js` 并改 `buildTaskView` 投影；Client 改 board/BoardPage/styles）→ 按仓库约定**必须重装 + 重启**；安装已完成，`plugin_manager` 返回 `restart-required`。
- 请**完全退出并重新打开 DSH**（⌘Q，再打开；只硬刷新不够），然后看「待验收」列脚注：
  - 截图卡（round 3）应显示 `12/25 10:30 → 10:36 · 6m`；其它 review 卡按同一格式（如 `09:45 → 10:30 · 45m`、`09:26 → 09:41 · 14m`、`12/23 23:11 → 23:38 · 26m`）。
  - 旧 Host 尚未重启时仍显示旧单时间（`12/24 19:28`）— 重启后再验。
  - 其它列卡片脚注保持旧单时间不变；待验收卡的结论标签/角标、点击详情等行为不变。

## 6. 未验证项 / 风险

- **未做重启后 live 人工验收**：未自动重启；上述 live 文案是按只读 SQLite 数据推导的预期，需用户重启后确认界面。
- 开始时间取当前轮「派发/续派」timeline 的最新时刻（「第 N 轮派发到…」）；与 `runtime.startedAt`（首 turn/start）可能在秒级不同，分钟显示一致；没有派发 timeline 的旧记录回退 createdAt。
- 结束时间取 `statusEnteredAt`（进入待验收）：自动进 review = 回合结束；commander 直接 report 进 review = report 时刻；不是「最后一次工作事件」的绝对精确值。
- 同一年内跨天日期不显示年份（`12/31 23:59 → 01/01 00:01`）；跨年只显示月日（与旧 `formatBoardTime` 一致）。
- 164 窄列：跨天/1h40m 文案在 `→` 后折两行，能力计数换行；footer 高 52px（原型度量）。252/220/196 见上表。
- `roundTimingOf` 仅 review 投影；`TaskView` 旧字段未动；无 DDL、无迁移、回退旧 Host 安全。

## 7. 结论关键词（建议写入 conclusionTags）

```json
[
  {"text":"脚注显示最后一轮起止","tone":"positive"},
  {"text":"已展示轮次时长","tone":"positive"},
  {"text":"截图卡显示 6 分钟","tone":"neutral"},
  {"text":"v0.5.4 已发布并安装","tone":"positive"},
  {"text":"需完全退出重开 DSH","tone":"warn"}
]
```

## 8. 证据清单（`docs/validation/round-time-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-round-time.log`、`m23-e2e.log`、`prototype-verification.json`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`、`live-round-time-sample.txt`。
另：`prototype/task-card-round-time/verification.json`（113/113）、`prototype/task-card-round-time/README.md`、`docs/architecture/round-time-contract-patch.md`。
