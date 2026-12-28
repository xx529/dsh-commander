# 运行中任务卡：本轮 token 用量 + 会话上下文占用百分比（v0.5.25 · 2026-12-28）

> 范围：只改 `packages/dsh-commander`（Host 事件累计 + Client 展示）与对应测试/契约/截图工具；未改 DSH 宿主核心、状态机、存储 schema、路由与原生壳。
> 基线：`master` / `3abe8e1`（v0.5.24），发布前 `git fetch origin` 对齐；未提交的 `docs/prototypes/`、`docs/research/2026-12-21-im-to-commander-session.md`、`prototype/*` 均未触碰。

## 0. 结论

- **右上角新增「本轮 N tokens」**：运行中详细卡既有 `⏱ 时长 · N 步` 角标后追加 `· 本轮 12.3k tokens`（无数据 `本轮 — tokens`）。累计当前任务轮 provider usage 的 `input + cacheRead + cacheWrite + output`；同 `turn+step` 样本替换、`llm/retry-started` 后新 attempt 累加（与 DSH `token-meter` 的 `tokenUsage` 投影同语义）。
- **会话标题后新增「上下文 N%」**：运行中详细卡主标题后追加 `上下文 47%`（无数据 `上下文 —`）。口径为**最近一次有效 provider usage 的 prompt 侧 token（`inputTokens + cacheReadTokens + cacheWriteTokens`，不含 output）/ 最近一条 `request/context.contextWindow`**，四舍五入并封顶 100%，与 DSH `contextOccupancy()` 的算法一致；**没有使用** `contextPressure.projectedTokens` 的下一请求预估值。
- **实时**：沿用 Host `session/event` 订阅和既有 SSE `task.updated` 整行推送；`step/start` 步数即时 +1，模型调用结算（`assistant/message` / `assistant/attempt`）即时更新 token 与上下文；不新增接口、事件名、存储字段或 DDL。
- **降级**：`roundTokens` 或 `contextPct` 缺失（旧 Host、无 usage、无窗口、读取失败）→ 显示 `—`；不改动运行中卡的其余内容、状态、按钮。紧凑卡完全保持原样（此前就没有时间/步数角标）。

## 1. 实读数据源与口径（DSH 0.3.0-rc.5，桌面 app.asar）

实读源码（只读，未修改 DSH）：

| 事实 | DSH 源位置 |
|---|---|
| `assistant/message.data.usage` 为 `TokenUsage`；`stream` 是 compact 记录（usage 是 `{type:'chunk', chunk:{type:'usage'}}`） | `dsh-session/src/types.ts:331-349`、`dsh-agent-loop/src/agent.ts:548-564` |
| `TokenUsage`: `inputTokens`、`outputTokens`、可选 `cacheReadTokens`/`cacheWriteTokens`；`inputTokens` 是不含 cache 的 uncached input | `dsh-llm/src/types.ts:174-196` |
| `request/context` 是 `{provider, model, contextWindow?}`，按变更写入 | `dsh-session/src/types.ts:254-264`、`dsh-agent-loop/src/agent.ts:691-705` |
| DSH 自带 `tokenUsage` projection 折叠全文 usage（同 turn+step 替换；retry reset） | `dsh-token-meter/src/usage-projection.ts:111-144` |
| DSH 自带 `contextPressure`: `pressureTokens` 是最近 provider 上报的 prompt（input+cache read/write）；`contextWindow` 来自最近 `request/context` | `dsh-token-meter/src/usage-projection.ts:167-213`、`README.md` |
| DSH 自己的上下文百分比 = `min(100, round(used/projected||pressure/window*100))` | `dsh-client-ui-conversation/src/client/context-occupancy.ts:15-24` |

**为什么在 commander 内对事件累计**：DSH `tokenUsage` projection 只给**整个会话**的累计值，没有「当前任务轮」增量字段，也不能给出轮次起点前基线；本插件运行中卡已有按 `roundStartAt`（本轮 `dispatch.createdAt`，缺省 `task.createdAt`）过滤当前轮事件的 `task-runtime` tracker。因此直接在同一事件流上按 DSH `tokenUsage` 的相同替换/retry 语义折当前轮：

- token total = `inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`（cache 缺省 0；`reasoningTokens` 已包含在 output，不另加；`totalTokens` 不另行信任）。与只读真实会话抽查一致：`177 + 1866 + 696192 + 0 = 698235`，恰好等于该事件 `totalTokens=698235`。
- 上下文分子（session 级、跨轮）取**最近一条有效 usage** 的 `inputTokens + cacheReadTokens + cacheWriteTokens`（=DSH `pressureTokens`）；分母取**最近一条 `request/context`** 的 `contextWindow`（missing/非正数则清除，last-wins 同 DSH）。`Math.min(100, Math.round(used/window*100))`。
- token 结算更新时点：`assistant/message`（顶层 `usage` 优先，缺失回退 stream 最后 usage chunk）与 `assistant/attempt`（stream 最后 usage chunk）；`llm/retry-started` 清空替换槽。`step/start` 先让步数 +1，同一步的 token 在该步 `assistant/message`/`assistant/attempt` 落盘时更新（不会伪造流式未结算的 token）。

**真实数字验证（只读/隔离，不打印消息正文）**：

- 本机最近结束的已读会话（只读统计）：296 条 `assistant/message` 均有 usage；最后一条 `inputTokens=177, outputTokens=1866, cacheReadTokens=696192, cacheWriteTokens=0, totalTokens=698235`；`request/context` 窗口序列 `1000000,1000000,1048576,1000000,1048576`；prompt `696369 / 1048576 → 66%`。详见 `evidence/real-data-readout.txt`。
- 隔离真实 Host `m1-e2e`（stub 模型）生成 `request/context contextWindow=128000`、`assistant/message usage={inputTokens:12, outputTokens:9010, totalTokens:9022}`；用 `computeRoundRuntime` 回放该真实事件日志得 `steps=1, roundTokens=9022, contextUsedTokens=12, contextWindowTokens=128000, contextPct=0`，且 `m1-e2e` 56/56 PASS。

## 2. 改动文件（文件:行号）

- `docs/architecture/board-card-runtime-contract-patch.md:78-113` — 新增 §5 契约：`runtime.roundTokens/contextPct/contextUsedTokens/contextWindowTokens` 可选字段、口径、实时与降级。
- `packages/dsh-commander/src/host/query/task-runtime.ts`
  - `:31-59` `TaskRoundRuntime` 加法字段；
  - `:100-221` 事件集合、usage/context 解析与 fold（`assistant/message`、`assistant/attempt`、`llm/retry-started`、`request/context`）；
  - `:254-326` `computeRoundRuntime` 水合计算；`:328-345` `viewOf` 输出；`:385-403` state 填充；
  - `:490-551` `handleEventNow` 增量更新并沿既有 `onRuntime` 广播；`:408-446` 保留 live 校验/结束冻结。
- `packages/dsh-commander/src/client/types.ts:310-325` — `TaskRuntimeView` 4 个可选字段。
- `packages/dsh-commander/src/client/board.ts:876-898` — `formatTokenCount`（12,345→`12.3k`、128,000→`128k`、1,234,567→`1.2M`、非法→`—`）。
- `packages/dsh-commander/src/client/BoardPage.tsx:385-449` — `BoardRunStat` 增加 `run-main`（时钟/时长/步数）+ `run-tokens`（本轮 token）；新增 `BoardContextUsage`；`:1993-1997` 详细运行中卡标题后渲染上下文；`:1912` 既有 runtime 角标挂载。
- `packages/dsh-commander/src/client/styles.ts:3833-3859` — 上下文 chip 样式；runtime badge 内部分组与宽度适配（252/220/196 单行、164 badge 内两行、无横向溢出）。
- `packages/dsh-commander/src/client/locales.ts:519-524, 1744-1749` — zh/en 6 个新文案，旧 key `board.card.runStat` 保留。
- 测试：
  - `packages/dsh-commander/tests/unit/task-runtime.test.ts:197-345` — 当前轮四桶累计/跨轮过滤、上下文 last-wins/封顶/窗口清除、attempt stream 与 retry 替换、tracker 增量刷新与去重、缺失分支（6 条）。
  - `packages/dsh-commander/tests/client/runtime-usage.test.ts` — token 格式与占位（新增 1 条）。
  - `packages/dsh-commander/tests/client/card-layout.test.ts:201-235` — `BoardRunStat`/`BoardContextUsage` 结构断言（新增 1 条并更新旧 title 断言）。
  - `packages/dsh-commander/tests/client/harness/board-unified-card.mjs:260-331` — DOM 展示、store 推送后 13.1k/48%、缺字段占位、非 running/compact 不渲染（29/29）。
  - `tools/dev/board-unified-shot.mjs:106-145, 204-220` — 真实 Chrome 暗/亮×4 宽度新增信息、换行、统一壳与无溢出断言（144/144）。
- `packages/dsh-commander/package.json:3` — 版本 `0.5.25`；`CHANGELOG.md` 顶部新增 0.5.25 条目。
- `docs/validation/running-card-token-context-2026-12-28/**` — 本报告、复现证据与前后截图。

## 3. 前后截图与验证数字

同一 fixture（10 卡五列，两个 running 卡：`runtime={steps:38, roundTokens:12345, contextPct:47, contextUsedTokens:60000, contextWindowTokens:128000}`）用真实 `lib/client.js` 分别以 v0.5.24（`/tmp/dshc-token-before-v0.5.24/client.js`）与 v0.5.25 渲染，再以无头 Chrome 实测。

**前后对照**：推荐看 `shots/before-after-dark-252-running.png`（左 v0.5.24，右 v0.5.25，运行中列）；`shots/before/` 与 `shots/after/` 各有 dark/light × 252/220/196/164 共 8 张原图。完整 8 组几何：`evidence/before-chrome/unified-geometry.json`、`evidence/after-chrome/unified-geometry.json`；摘要 `evidence/geometry-summary.json`。

**实测文案（fixture，真实 bundle）**：

- 数据完整：`本轮 12.3k tokens`（`title=已运行 1 分 50 秒 · 38 步 · 本轮 12,345 tokens`）；`上下文 47%`（`title=会话上下文已用 47% · 最近一次请求 60k / 128k tokens`）。
- store 推送更新（等价 SSE `task.updated` 整行替换）：`steps 39` → `本轮 13.1k tokens`、`上下文 48%`；无需刷新。
- 缺字段（旧 Host runtime 无四字段）：`本轮 — tokens`、`上下文 —`；run/steps/Timeline/activity 仍完整，不报错、不消失。
- 非 running 卡、compact 卡：不渲染新节点（compact 仍只有标题 + 工作区）。

**Chrome 几何（暗/亮一致；卡宽 252/220/196/164，144/144 断言通过）**：

| 项 | 252 | 220 | 196 | 164 |
|---|---:|---:|---:|---:|
| 横向溢出 / 越界 / chip 截断 | 0 / 0 / false | 0 / 0 / false | 0 / 0 / false | 0 / 0 / false |
| runtime 角标高度（旧→新） | 22→22 | 20→20 | 20→20 | 20→24（内部分两行） |
| runtime badge 与 chip 同行 | 旧 true → 新 false | 旧 true → 新 false | 旧 false → 新 false | 旧 false → 新 false |
| 运行中卡高度 旧→新（普通 / Timeline+activity） | 123→148 / 197→240 | 121→144 / 217→240 | 142.9→143 / 237.8→237.8 | 142.9→163.8 / 235.8→239.8 |
| 其余 8 张非 running 卡高度 | 全等 | 全等 | 全等 | 全等 |
| 文字/类名/五状态结构 | 未删旧字段 | 未删旧字段 | 未删旧字段 | 未删旧字段 |

- 解释：token 追加后角标变宽，252/220 不再能与 117px 工作区 chip 同行，整组换到下一行（右对齐）；164 在角标内部第二行放 token。标题行因新增 `上下文 N%` chip 可用宽度变窄，长标题按既有两行 clamp 仍可见；非 running 卡零高度/样式变化。
- 缺数据占位由同一 harness 的 DOM 断言验证（`board-unified-card` 29/29；`本轮 — tokens` / `上下文 —`，run/steps/Timeline/activity 仍在），未单列截图。

## 4. 测试 / 构建（实读结果）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量 `pnpm --filter dsh-commander test` | **1334/1334 PASS**（0 fail；基线 v0.5.24 为 1326，新增 8 条） | `evidence/test.log` |
| `build`（host + client + window） | PASS | `evidence/build.log` |
| `build:native` | PASS（0.69s，cargo 5 warnings；native 源未改，产物 SHA 同 v0.5.24） | `evidence/build-native.log` |
| `verify-bundle` | `ok=true, failed=[]`，client.js 1,294,775 B | `evidence/verify-bundle.json` |
| 全量 client harness | **37 脚本 / 1424 checks 全 PASS**（`board-unified-card` 29/29；`interact` 277/277；`board-panel` 139/139；`board-round-switch` 50/50 等） | `evidence/harness.log` |
| 真实 Chrome 几何 | **144/144**（暗/亮 × 4 宽度；10 卡，无 overflow） | `evidence/after-chrome.log`、`evidence/after-chrome/unified-geometry.json` |
| 隔离真实 Host `m1-e2e` | **56/56 PASS**（0 FAIL/0 BLOCKED） | `evidence/m1-e2e.log`；`tests/artifacts/m1/e2e`（生成物，未入库） |

产物 SHA256（`evidence/built-sha256.txt`）：

- `lib/client.js` — `ebf9aec8f81eb9e407ed359c6a1e4169f38fa1e7c503cc26b846bd826e3b8f6c`（1,294,775 B）
- `lib/window.js` — `d4a59b0ab78d93ce6aa520292fa584807dade9d398b064ae2a8a7f9d0f7b9650`（1,177,946 B）
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B，未改）

新增测试在旧实现上的可失败性：旧代码没有 `runtime.roundTokens/contextPct`、没有 `formatTokenCount`/`BoardContextUsage`/token 分组，`task-runtime.test` 的 token/context 断言必失败；`board-unified-card` 的 12.3k/47% 与占位/compact 断言也必失败（旧 bundle 跑该 harness 为 26/29，失败 3 条即新能力项）。

## 5. 未验证项与风险

- **未在重启后的 live desktop DSH 页面逐项点击验收**（按规则不自动重启）。证据来自真实构建 bundle 的 jsdom/harness、无头 Chrome 真实布局、隔离真实 Host e2e；安装后需要用户手动 **⌘Q 完全退出并重开 DSH** 才加载新 Host/Client。重启后的 live 验收由用户择机进行。
- **真实 usage 结算时点**：只在 `assistant/message` / `assistant/attempt` 已落盘后更新；流式尚未结束的 token 不会预测显示，因此同一步中「步数 +1」会早于该步 token 增加（同一步结算后立即补齐）。这是真实数据可用性的边界，不是丢数。
- **口径差异**：上下文占用用最近 provider 上报的 prompt（不含 output，不使用 DSH Composer 的 `~ projectedTokens`），与 DSH 内置 ContextMeter 的「~ 下一请求预估」在两次 usage 之间可能相差一次表面的 heuristic 增量；本报告和卡片 tooltip 已写明「最近一次请求」。不提供窗口/usage 的模型（如某些自定义适配器）会显示 `—`。
- **旧 Host / 旧事件**：DSH 0.2.x 若没有顶层 `usage` 或 compact stream usage、或没有 `request/context.contextWindow`，字段缺省 → 客户端占位；不会抛错，但无法显示数字（不猜）。
- **布局高度**：新增信息在 252/220/164 使运行中卡变高（见 §3 表），252 多行标题会按既有 2 行 clamp 截断；这是容纳新信息的预期代价，非 running 卡与 compact 卡不变。未做浅色高对比度/高 DPI/其他字体专项验收；本次已测暗/亮两主题。
- **刻度/缓存 token 语义**：按 DSH `TokenUsage` 口径把 cache read/write 计入总用量和 prompt 侧；若需要「仅计 uncached」或成本核算，应另起口径，不应把本数字当账单。

## 6. 发布与安装

见下节（发布后回填）。

- **版本**：`0.5.24 → 0.5.25`；发布前 `git fetch origin` 对齐 `origin/master` = `3abe8e1`（v0.5.24），无并行改动。
- **实现提交**：`6448f804294d6363e49be0b421432c465deef2f7`；**annotated tag** `v0.5.25`（tag object `ec6627f4…` → `6448f80…`，`git cat-file -t` = `tag`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.25>（`evidence/gh-release-view.json`）。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets-sha256.txt`）：
  - `dsh-commander-0.5.25-release.tgz` — SHA256 `88a245f24816505a80890b358ea390f274f71d39b11a9829fd644c640ec111c3`（3,308,958 B；117 files；解包后无 `scripts.prepare`、version=0.5.25；`lib/client.js` `ebf9aec8…` / `lib/window.js` `d4a59b0a…` / native `ad975b38…` 与仓库构建一致）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38…`（5,799,808 B，native 未改）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **安装 desktop profile**：先备份旧包（0.5.24）到 `/tmp/dsh-commander-before-release-v0.5.25-20261228-173433/dsh-commander` → 安装 `https://github.com/xx529/dsh-commander/releases/download/v0.5.25/dsh-commander-0.5.25-release.tgz` → **version 0.5.25，待用户手动重启生效**；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.25`、无 `prepare`、profile 依赖指向 v0.5.25 release tarball；安装后的 `lib/client.js` / `lib/window.js` / `lib/host/query/task-runtime.js` / native shell SHA 与仓库构建逐项一致；已装 Host `task-runtime.js` 含 7 个本轮/上下文 fold 标记。
- **生效方式**：Host + Client 均改 → 用户**手动 ⌘Q 完全退出并重开 DSH** 才加载新 Host/Client；未自动重启、未创建任何重启任务。

## 7. 结论关键词（≤16 字）

- `positive` 本轮 token 实时累计
- `positive` 上下文百分比有口径
- `positive` 缺失优雅显示占位
- `positive` 全量测试与几何全绿
- `warn` 运行中卡变高，需手动重启生效
