# 全状态任务卡显示当前会话上下文占比（v0.5.27 · 2026-12-28）

> 范围：`packages/dsh-commander` Host（新增 `query/session-context.ts`，接入 snapshot / SSE / 契约）+ Client（详细卡会话标题后的 `NN%` chip 扩展到全部状态）与对应测试、几何脚本、契约文档；未改状态机、存储、路由与原生壳。
> 基线：`master` / `a84e5e2`（v0.5.26），无并行改动。
> 证据目录：`docs/validation/session-context-all-statuses-2026-12-28/`（`evidence/`、`shots/`）。

## 0. 结论

按用户反馈：「待派发（如果已经有会话信息），运行中，受阻，待验收，已验收也都显示当前会话的上下文占比」。

1. **Host 新增 `TaskView.sessionContext`**（可选）：`{ pct, usedTokens, windowTokens }`，任意活跃状态只要任务有 `primarySessionId` 就携带（无主会话的任务不带；`runtime` 仍只属于 running）。数据源是 DSH `sessionProjections` 的 `contextPressure` 视图（`pressureTokens` / `contextWindow`），口径与 `runtime.contextPct` 一致（`min(100, round(pressureTokens / contextWindow * 100))`，不使用 `projectedTokens`）。
2. **Client 全状态渲染**：详细卡当前显示的是主会话且有上下文数据时，在会话标题字段后显示 `NN%` chip —— 待派发（有会话才显示）、运行中（含 queued）、受阻、待验收、已验收。运行中优先 `runtime.context*`（同事件更新），其它状态用 `sessionContext`；旧 Host 无 `sessionContext` 时非运行中卡不显示。待验收看历史轮（`roundView.sessionId !== primarySessionId`）时不把当前会话占比冒充历史轮；紧凑卡不渲染。
3. **实时刷新**：`session/event` 的 `assistant/message` / `assistant/attempt` / `request/context` 后微任务刷新投影，值有变化才重推该会话绑定任务的整行 `task.updated`；`emitTaskChange` 同步附上 tracker 最近缓存值。snapshot 对全部带主会话的活跃任务批量 refresh 一次。

## 1. 改动文件（文件:行号）

- `packages/dsh-commander/src/host/query/session-context.ts`（新）
  - `:14-23` `TaskSessionContext` / `SessionContextTracker` 接口；
  - `:38-58` `contextFromPressureView` / `contextFromProjectionRead`：`pressureTokens` / `contextWindow` → `pct`（缺字段/非法 → undefined；封顶 100）；
  - `:61-198` `createSessionContextTracker`：live 用 `sessionProjections.getProjections(session, ['contextPressure'])`（旧 API 回退 `snapshot`），无 live 时 `sessionQuery.listSessions()` 的 header → `getProjectionsFromCache(header, ['contextPressure'])`；`refresh()` 批量、`get()` 同步；`subscribe()` 监听 `assistant/message` / `assistant/attempt` / `request/context`，微任务后读投影，值变化才回调 `onContextChange`。
- `packages/dsh-commander/src/host/api/state.ts`
  - `:120` TaskView `sessionContext?` 字段；`:192-195` SnapshotDeps 读取器；
  - `:342` `buildTaskView` 透传；`:507-516` 快照对全部带 `primarySessionId` 的活跃任务 `refresh` 一次（失败 → 字段缺省）；
  - `:617-618` 任务行挂 `sessionContext`。
- `packages/dsh-commander/src/host/index.ts`
  - `:228,244` `emitTaskChange` 同步附 `sessionContextTracker.get(sessionId)`；
  - `:461-471` 创建 tracker：`onContextChange` → `taskIndex.idsByPrimarySession(sessionId)` → `broadcastTaskChange`；订阅/释放；
  - `:923` 传给 `createCommanderApi`。
- `packages/dsh-commander/src/host/api/server.ts:139-143`、`handlers.ts:49` — ApiDeps / snapshotOf 透传。
- `packages/dsh-commander/src/client/types.ts:444-463` — `TaskView.sessionContext` + `TaskSessionContextView`。
- `packages/dsh-commander/src/client/BoardPage.tsx:430-452, 1870-1883, 2079-2081` — `BoardContextUsage` 改收 `{ pct, usedTokens, windowTokens }`；运行中优先 runtime（缺失回退 sessionContext），其余状态用 `sessionContext`；`showsContext` 只要求「当前是主会话 + 有会话 + 有数据」（不再限定 `showsRun`）；渲染位置仍在会话标题字段后。
- `docs/architecture/board-card-runtime-contract-patch.md` §5.3 更新 + 新增 §5.4（`sessionContext` 字段、范围、数据源、实时）。
- 测试：
  - `packages/dsh-commander/tests/unit/task-session-context.test.ts`（新，5 条）— 投影解析/取整/封顶/忽略 projectedTokens；live + 冷缓存读取；live 无数据不回退冷缓存；缺服务降级；订阅后按事件刷新、去重、退订。
  - `packages/dsh-commander/tests/integration/session-context-host.test.ts`（新，2 条）— 快照对 draft/queued/running/blocked/review/done 全部带 `sessionContext`、无主会话不带、runtime 仍只 running；SSE 冷会话投影变化 → review 卡整行重推 75%；无 `sessionProjections` 服务时降级不抛错。
  - `packages/dsh-commander/tests/client/card-layout.test.ts:223-250` — 结构断言更新为全状态 `showsContext` + `usage.*` props。
  - `packages/dsh-commander/tests/client/harness/board-unified-card.mjs` — fixture 为 9 张有会话卡加不同 `sessionContext`（t-proposed 无会话），断言各状态显示对应百分比、无会话待派发不显示、store 推送 `t-review` 61%→62%、`t-done` 去 `sessionContext` 不显示占位；running 的 token 仍只 running 有。
  - `tools/dev/board-unified-shot.mjs` — 几何采集改为全状态上下文断言（9 张卡各有预期百分比；t-proposed 不显示；chip 在会话行、会话标题后、行内且高度 14-16）。
- `packages/dsh-commander/package.json:3` — `0.5.26 → 0.5.27`；`CHANGELOG.md` 顶部新增 0.5.27 条目。

## 2. 数据口径与来源（与 v0.5.25/26 的关系）

- 口径不变：`pct = min(100, round(pressureTokens / contextWindow * 100))`；`usedTokens = pressureTokens`（最近一次 provider usage 的 prompt 侧 token：input + cacheRead + cacheWrite，不含 output）；`windowTokens = contextWindow`（最近一条 `request/context`）；**不使用** `contextPressure.projectedTokens`。
- 数据源从「事件流在 task-runtime 内自算」扩展到「DSH `contextPressure` 投影」：live Session 用 `getProjections(session, ['contextPressure'])`；冷会话（重启后/已结束）用 `sessionQuery.listSessions()` 的 SessionHeader + `getProjectionsFromCache(header, ['contextPressure'])`（零日志 I/O）。
- `runtime.contextPct/contextUsedTokens/contextWindowTokens` 仍保留（v0.5.25 契约，仅 running）；Client 运行中优先 runtime，避免同一事件里比投影刷新早一帧的抖动。
- 待验收看历史轮时（`sessionId` 是旧轮会话）不显示当前主会话的占比，避免口径错位；回到当前轮后显示。

## 3. 前后截图与几何（真实 `lib/client.js` + 无头 Chrome）

同一 fixture（10 卡五列；各卡 `sessionContext`：draft 35 / queued 12 / running 47 / timeline 47 / blocked 52 / review 61 / review-four 23 / legacy 44 / done 71；`t-proposed` 无 `primarySessionId` 且无 sessionContext）。暗 / 亮两主题 × 卡宽 252 / 220 / 196 / 164。

- 并排对比：`shots/before-after-dark-252.png`、`shots/before-after-dark-164.png`；`shots/before/` 为 v0.5.26 原图，`shots/after/` 为 v0.5.27。
- 完整几何：`evidence/after-chrome/unified-geometry.json`、摘要 `evidence/geometry-summary.json`。

**实测文案（fixture，252 宽）**：待派发 `会话 t-draft  35%`、`会话 t-proposed`（无会话，无 chip）；运行中 `47%`；排队中 `12%`；受阻 `52%`；待验收 `61%` / `23%` / `44%`；已验收 `71%`。

**Chrome 几何（暗 / 亮一致；144/144 断言通过）**：

| 项 | 252 | 220 | 196 | 164 |
|---|---:|---:|---:|---:|
| 横向溢出 / 越界 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 上下文 chip 在会话行内 / 标题后 / 行内 | true / true / true | true | true | true |
| chip 高度（px） | 16 | 15 | 15 | 15 |
| 待派发无会话卡 chip | 不显示 | 不显示 | 不显示 | 不显示 |
| 各卡高度（v0.5.26 → v0.5.27） | 完全一致 | 完全一致 | 完全一致 | 完全一致 |

- 说明：chip 放进既有 16px 会话行（≤208 容器 15px / 8.5px 字），不增加行高，因此 10 张卡的高度与 v0.5.26 逐张相同（252: 123,123,148,222,123,123,123,177,223.8,123）。窄卡下会话标题可显示宽度略减（既有单行省略行为），无横向溢出。

## 4. 测试 / 构建（实读结果）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量 `pnpm --filter dsh-commander test` | **1341/1341 PASS**（新增 7 条：单测 5 + 集成 2） | `evidence/test.log` |
| `build`（host + client + window） | PASS | `evidence/build.log` |
| `build:native` | PASS（native 源未改，SHA 同 v0.5.26） | `evidence/build-native.log` |
| `verify-bundle` | `ok=true, failed=[]`，client.js 1,295,707 B | `evidence/verify-bundle.json` |
| 全量 client harness | **37 脚本 / 1427 checks 全 PASS**（`board-unified-card` 32/32） | `evidence/harness.log`、`evidence/board-unified-card.log` |
| 真实 Chrome 几何 | **144/144**（暗/亮 × 4 宽度；10 卡，无 overflow） | `evidence/after-chrome.log`、`evidence/after-chrome/unified-geometry.json` |
| 隔离真实 Host e2e（DSH 0.3.0-rc.5，m1-e2e 临时鉴权适配） | **57/57 PASS**；`s1-session-context.json`：review 任务 `sessionContext={pct:0, usedTokens:12, windowTokens:128000}`（runtime 已按契约缺省） | `evidence/e2e-rc5.log`、`evidence/e2e-rc5-s1-session-context.json`、`evidence/e2e-rc5-state-with-context.json` |

产物 SHA256（`evidence/built-sha256.txt`）：

- `lib/client.js` — `843e8fd5cef2b499a8a482ecfbbd7edee2c84639b5304bcf265fd8bc57490e41`（1,295,707 B）
- `lib/window.js` — `e493de57c0a681f1c5197e9f8b572dbbca125a3ed3a662ad5cdf5b1194d0eb80`（1,178,511 B）
- `lib/host/query/session-context.js` — `862431ad1839535731a125df18aeeb4cb439139149f689d38aecc2146d3db9ce`（新）
- `lib/host/query/task-runtime.js` — `d1c1e65d7e4077d7ca1465197d3fb5650fcd608241f30fdcb2c0464fbbb097c2`（未改）
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）

**隔离真实 Host 验证说明**：本机 `dsh` CLI 为 0.2.2-rc.2，不含 `getProjectionsFromCache`；为验证用户实际运行的 0.3.0-rc.5，从 `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar` 只读解包 `dsh` 到 `/tmp/dsh-030-rc5`，用 Node v24.21.0 启动隔离 profile（临时 `DSH_HOME`，不碰 `~/.dsh`）；因 rc5 需要 launch-token 换 cookie，用**未入库的临时副本** `tests/e2e/m1-e2e-rc5-tmp.mjs`（`fetch(..., {redirect:'manual'})` 取 Set-Cookie 并带 cookie）补了一条 `sessionContext` 断言。e2e 结束后未保留该临时副本。

## 5. 未验证项与风险

- **未在重启后的 live desktop DSH 页面逐项点击验收**（按规则不自动重启）。证据来自真实构建 bundle 的 jsdom/harness、无头 Chrome、隔离 0.3.0-rc.5 Host e2e；安装后需用户手动 **⌘Q 完全退出并重开 DSH** 才加载新 Host/Client。
- **DSH 0.2.x 兼容**：0.2.2 的 `sessionProjections` 没有 `getProjectionsFromCache`，冷会话（非 live）拿不到 `sessionContext`；live 会话走 `snapshot(session, ['contextPressure'])` 若可用则可显示，否则字段缺省（Client 不显示）。生产桌面为 0.3.0-rc.5（已实机验证冷会话可读）。
- **全量测试的一次偶发失败**：某次全量运行中既有 `task-broadcast-index.test.ts`「窗口内合并」断言 2 !== 1（80ms 窗口的时序敏感测试）；单文件重跑与全量重跑均 1341/1341 PASS，非本次改动逻辑相关（未改广播调度器）。记此供后续排查。
- **窄卡**：上下文 chip 放进会话行后，164/196 宽下会话标题可显示宽度略减（既有单行省略），无横向溢出；未做高 DPI / 其他字体专项验收（已测暗/亮）。
- **无数据占位**：运行中卡无数据仍显示 `—`；非运行中卡在旧 Host / 无投影 / 无 usage 时不显示 chip（不伪造 0%）。

## 6. 发布与安装

见下节（发布后回填）。

- **版本**：`0.5.26 → 0.5.27`；发布前 `git fetch origin` 对齐 `origin/master` = `a84e5e2`（v0.5.26），无并行改动；push 覆盖 `a84e5e2..b8a96a7`。
- **实现提交**：`b8a96a7b2a977a92e1262f63f5e932ea73a2575e`；**annotated tag** `v0.5.27`（tag object `69be53e0275809b2816ac24bf310dc24fe950d9e` → `b8a96a7…`，`git cat-file -t` = `tag`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.27>（`evidence/gh-release-view.json`）。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets-sha256.txt`、`evidence/download-sha256.txt`）：
  - `dsh-commander-0.5.27-release.tgz` — SHA256 `eac3e5e0d311b61ab0e2bbe0a366c69ac8deb5fb35d61e8c46accb6aaad74299`（3,311,854 B；117 files；解包后无 `scripts.prepare`、version=0.5.27；`lib/client.js` `843e8fd5…` / `lib/window.js` `e493de57…` / `lib/host/query/session-context.js` `862431ad…` / `lib/host/query/task-runtime.js` `d1c1e65d…` / native `ad975b38…` 与仓库构建一致；`evidence/package-check.txt`）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38…`（5,799,808 B，native 未改）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **安装 desktop profile**：先备份旧包（0.5.26）到 `/tmp/dsh-commander-before-release-v0.5.27-20261228-204055/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（application `applied`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.27/dsh-commander-0.5.27-release.tgz` → **version 0.5.27，application `restart-required`**（`restartReason: unmanaged-plugin`，warnings []）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.27`、无 `prepare`、profile 依赖指向 v0.5.27 release tarball；安装后的 `lib/client.js` / `lib/window.js` / `lib/host/query/session-context.js` / `lib/host/query/task-runtime.js` / native shell SHA 与仓库构建逐项一致。
- **生效方式**：Host + Client 均改（新增 `lib/host/query/session-context.js`）→ 用户**手动 ⌘Q 完全退出并重开 DSH** 才加载新 Host/Client；未自动重启、未创建任何重启任务。

## 7. 结论关键词（≤16 字）

- `positive` 全状态显示会话上下文
- `positive` 待派发无会话不显示
- `positive` 投影口径与 runtime 一致
- `positive` rc5 隔离 e2e 57/57
- `warn` 164 宽标题更早省略
