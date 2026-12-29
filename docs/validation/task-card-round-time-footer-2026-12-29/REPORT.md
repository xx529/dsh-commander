# 任务卡运行态轮次开始时间 + 底部操作条对齐（v0.5.36 · 2026-12-29）

> 新会话重开：上一会话（task_my8esjsg8a5885 的旧会话）留下 5 个未提交源码文件（`round-timing.ts` / `state.ts` / `BoardPage.tsx` / `board.ts` / `types.ts`）；
> 本轮先 `git status` / `git diff` 实读后**沿用**其 Host 投影、Client 时间显示与 actions 移入 footer 的改动，并补齐样式、测试、契约、验证、发布与安装。
> 基线 `master 038acaa`（v0.5.35）。本轮实现提交与 release 提交见 §5。
> 证据：`evidence/geometry.json`、`evidence/pixel.json`、`evidence/continue-open.json`、`evidence/*.log`、`shots/`。

## 0. 结论

1. **问题一（运行态卡左下时间）根因**：`buildTaskView` 只对 `review` 卡投影 `roundStartedAt` / `roundEndedAt`；`queued` / `running` / `blocked` 卡没有该字段，`BoardPage` 的 `cardTime` 于是回退到 `createdAt`（旧时间）。修复：抽出 review 已有的 `roundStartOf(task)` 口径（当前轮 timeline 里 `dispatch|continue` 的最新 `at`，旧记录回退 `createdAt`），运行态只投影 `roundStartedAt`；Client 用 `activeRoundStartOfCard(task)` 优先取它，review 的起止+时长与其它状态的旧语义不变。`runtime.startedAt` 是「本轮首个 turn/start」，没有拿来混淆。
2. **问题二（右下悬停/覆盖操作条偏移）根因**：v0.5.28 把卡片 `padding` 改为 `12px`、footer 行高改为 `16px`（review `14px`），但 `.dshc-board-card-actions` 仍用旧布局的 `right:7px; bottom:4px`，并以**卡片 padding-box**（不是 footer 内容盒）为锚点 → 右缘比 footer 内容右缘多 5px、垂直中线偏下 6px（footer 换行时最多 16px）；且 hover 只淡出能力计数，没接管轮次标签、窄卡还会压住左时间。修复：actions 移入 footer 末尾，footer `position:relative`，操作条 `right:0; top:calc(50% + 4px); translateY(-50%)` 精确贴 footer 内容右缘/行中线；hover/focus/continue-open 时淡出轮次标签+能力计数（占位保留），按容器宽度淡出时间，≤165px 内容宽时 18px 按钮以容纳 7 个按钮。**布局零跳动**。
3. **验证**：typecheck PASS；全量单测 **1378/1378**；全量 build / verify-bundle PASS（client 1,318,289 B）；全量 client harness **41 脚本 / 38 份汇总 / 1454 checks / 0 FAIL**（`board-round-time` 49/49）；Chrome 生产构建 before/after 矩阵 **5412/5412 checks**（48 场景：detailed+compact × before+after × 明/暗 × 1440 自然+强制252/220/196/164 + 1024 自然）；像素断言 **72/72**（24 对 with/noaction + 洋红探针，after 最大右缘误差 0.41px、中线 0.0px）；continue-open 状态 **120/120**。
4. **发布与安装**：version `0.5.35 → 0.5.36`，tag `v0.5.36`，GitHub Release 与 desktop profile 安装详情见 §5。**未自动重启 DSH**；Host + Client 都改了，安装后需用户手动完全退出并重开 DSH。

## 1. 上一会话遗留改动（沿用 / 清理）

- **沿用**（上一会话已改、未提交；本轮在此基础上继续）：
  - `src/host/query/round-timing.ts`：新增 `roundStartOf` / `activeRoundStartOf` / `isActiveRoundStatus`；`roundTimingOf` 复用 `roundStartOf`。
  - `src/host/api/state.ts`：`buildTaskView` 对运行态投影 `roundStartedAt`。
  - `src/client/board.ts`：`activeRoundStartOfCard`。
  - `src/client/BoardPage.tsx`：`cardTime` 的 active 分支；actions 移入 footer、composer 移到 footer 之后。
  - `src/client/types.ts`：`TaskView.roundStartedAt` 注释更新。
- **上一会话没做完的**：样式、测试、契约、验证、发布；本轮全部补齐。**没有需要回滚的脏文件/半成品**。
- 未跟踪但**不是本任务**的既有文件（`docs/prototypes/…`、`prototype/…`、`docs/research/…`、`docs/analysis/…`）一律未动、未提交。

## 2. 问题一：运行态底部时间 = 当前轮开始时间

### 2.1 数据来源与改动（文件:行）

- `packages/dsh-commander/src/host/query/round-timing.ts:31-48` — `roundStartOf(task)`：遍历当前 `task.round` 的 timeline，`type` 为 `dispatch` 或 `continue` 的最新 `at`；没有/无效则 `createdAt`；`activeRoundStartOf(task)` 只对 `queued|running|blocked` 返回起点，`isActiveRoundStatus` 同集合。`roundTimingOf`（review）改用它，语义不变（`:51-57`）。
- `packages/dsh-commander/src/host/api/state.ts:313-328` — `buildTaskView`：`review` → `roundStartedAt + roundEndedAt`；`queued|running|blocked` → **只** `roundStartedAt`（不投影 `roundEndedAt`，避免把进入状态的时间误读成轮次结束）；`draft|proposed|done|cancelled|archived` 不投影。
- `packages/dsh-commander/src/client/board.ts:952-956` — `activeRoundStartOfCard(task)`：仅 queued/running/blocked 返回 `task.roundStartedAt`；旧 Host 缺省 → undefined → 旧回退。
- `packages/dsh-commander/src/client/BoardPage.tsx:2028-2032` — `activeRoundStart` / `activeRoundTime`；`cardTime` 优先级 = review 轮次窗口 → active 当前轮开始 → `createdAt ?? lastActivityAt ?? updatedAt`。review 的 `formatRoundWindow` + `data-round-time` 换行分支未改；运行态是单时间，不显示起止/时长；格式仍走 `formatBoardTime`（今日 HH:mm / 日期 / en `Today`）。
- 契约：`docs/architecture/round-time-contract-patch.md` 新增 §7；`docs/architecture/task-state-machine-final.md:220` 补运行态投影说明。无新 DDL / 无新持久化字段。
- **及时性**：`roundStartedAt` 由 `buildTaskView` 在 `GET /commander/state` 快照与 SSE `task.updated` 时从最新 `task.round`+timeline 派生，无缓存、无新写入口。续派（`round+1` 且 timeline 追加 `continue` @ 派发时刻）或同轮重派后下一帧即更新；`blocked→running` 仍读当前轮起点。`runtime.startedAt` 不使用（它只表示本轮首个 turn/start，可能晚于派发）。

### 2.2 修复前后对照（生产构建 fixture, 固定 now = 2026-12-29 16:45）

| 卡片 | 状态 / round | 修复前（v0.5.35）底部时间 | 修复后（v0.5.36）底部时间 |
|---|---|---|---|
| t-running | running / 2 | 今日 09:15（createdAt） | **今日 14:42**（当前轮起点） |
| t-queued | queued / 2 | 今日 11:20 | **今日 13:05** |
| t-blocked | blocked / 2 | 今日 11:20 | **今日 13:30** |
| t-legacy-running | running / 2，旧 Host 无字段 | 今日 11:37 | 今日 11:37（回退 createdAt，不变） |
| t-review | review / 2 | 今日 14:54 → 15:06 · 12m | 今日 14:54 → 15:06 · 12m（不变） |
| t-review-pending | review / 2 | 同上 | 同上（不变） |
| t-review-legacy | review / 1，旧 Host 无字段 | 12/28, 07:28 PM（createdAt） | 12/28, 07:28 PM（不变） |
| t-draft | draft | 今日 10:15 | 今日 10:15（不变） |
| t-proposed | proposed | 旧日期 createdAt | 不变 |
| t-done | done / 2（即使带 round 字段） | 旧日期 createdAt | 不变（不误用 round 字段） |

- 单元/集成断言：`tests/unit/round-timing.test.ts`（active 投影、对 review 不变的窗口、轮次切换/同轮重派、blocked→running、旧记录回退）；`tests/client/round-time.test.ts`（`activeRoundStartOfCard` 三态 + 回退 + 今日格式）；`tests/client/harness/board-round-time.mjs`（真实 bundle：running=今日 10:20 不是 createdAt 11:37、旧 Host=11:37、review 窗口不变、轮次切换后 12:05 即时刷新）。

## 3. 问题二：卡片底部悬停/覆盖快捷操作偏移

### 3.1 定位（根因)

- 直接证据（before, 1440 自然列 running hover）：footer 内容右缘 550.8，操作条右缘 555.8 → **+5px**；footer 内容区中线 823.5，操作条中线 829.5 → **+6px**（换行 footer 实测最大 +16px）。
- DOM：`.dshc-board-card-actions` 原为 article 的直接子项（footer 之后），`position:absolute; right:7px; bottom:4px`，其包含块是 `position:relative` 的**卡片 padding-box**；v0.5.28 把 `padding:12px`（旧 8/10）、footer 行高 `16px`/review `14px` 之后偏移没有跟着改。
- 覆盖/重叠：hover 只对 `.dshc-board-card-cap` 做 opacity:0，未接管 `.dshc-round-metric`，也没有处理时间宽度。几何扫描 12 个 detailed 场景 ×10 卡 ×hover/focus = 240 状态，before 有 **104 个卡-状态存在可见重叠**（合计 50,510.88 px²）：`t-review` 在 252/220/196/164 全部重叠（例 252 内容宽 226、操作条 149 + 时间 147 无法同行），`t-running`/`t-queued` 在 196/164 重叠（95/103 宽操作条压到 89 宽时间）。`t-review-pending` 有 7 个按钮（空 172px），最窄 164 的 138 内容宽根本放不下。

### 3.2 修复（文件:行）

- `BoardPage.tsx:2400-2477` — 操作条 DOM 移入 `.dshc-board-card-foot` 末尾；`2478` 闭合 footer；`2479-2491` continue composer 在 footer 之后。footer 是 flex 容器，`actions` 仍绝对定位不占布局。
- `styles.ts:1352-1359` — `.dshc-board-card-actions` 静态态：`position:absolute; right:0; top:calc(50% + 4px); transform:translateY(-50%); z-index:2;`；`styles.ts:4163` 新增 `.dshc-board-card-foot { position: relative; }`（锚点 = footer padding-box）。`right:0` 即内容右缘；`top:50%+4px` + `translateY(-50%)`：footer 有 1px border-top + 8px padding-top，公式把 20px 高操作条的中线对到 footer 文字行中线（任意行高/换行）。
- `styles.ts:4164-4176` — `:hover` / `:focus-visible` / `:focus-within` / `[data-continue-open='true']` 显示操作条（opacity 1, pointer-events auto）并淡出右侧元数据 `.dshc-round-metric` 与 `.dshc-board-card-cap`（`opacity:0`，保留占位 → footer 高度不变）。原 cap hover 规则保留。
- `styles.ts:4178-4202` — 响应式：
  - `@container card (max-width:340px)`：review 的长轮次窗口（可达 ~147px）与最多 7 个按钮不能同行 → 淡出 `.dshc-board-card-run-group`（`opacity:0`，保持占位），仅显示右对齐操作条；
  - `@container card (max-width:200px)`：其它状态内容宽 194/170/143/138 放不下「时间+操作条」→ 同样淡出时间；210 以上（如 226）保留时间，实测间隙 ≥29px、无重叠；
  - `@container card (max-width:165px)`：18×18 按钮 / 11px svg / gap 0 / sep margin 1px / padding-left 0 → 7 个按钮 = 7×18+3=129 ≤ 138（164 卡）与 143（1024 自然列）也放得下；**全部按钮仍在 footer 内容盒内**。
  - 全部隐藏用 opacity（不是 display:none）→ 保留原占位，**hover/focus/continue-open 不改变 footer/卡片高度**（heightShiftMax 0）。
- `styles.ts:1674-1675` — dim 规则随 DOM 迁移：`[data-card-dim]` 的逐子项 opacity 排除 footer 里的 actions，保持「操作条不被 dim」。`styles.ts:3802` 旧的 continue-open static 规则改为由上面的统一 reveal 规则接管（composer 在 footer 下方，actions 继续锚在 footer，不再压 composer）。
- compact 密度：无 footer/actions（只有居右上角 floating density toggle，`styles.ts:1425-1435`）：本轮未改；after 的 10 卡 compact 全矩阵断言 no overflow、hover/focus toggle 可见、高度稳定。

### 3.3 几何量化（before vs after，detailed 矩阵 240 状态）

| 指标 | before v0.5.35 | after v0.5.36 |
|---|---|---|
| 悬停/聚焦操作条 right 相对 footer 右缘 | 最大 **+5px**（全 240 状态错位） | **0px**（最大 0） |
| 操作条中线相对 footer 内容中线 | 最大 **+16px**（普通单行 +6） | **0px** |
| 可见文字重叠（when/round/cap） | **104** 卡状态，合计 **50,510.88 px²** | **0** |
| hover/focus 相对 rest 的 footer/card 高度变化 | 0（旧绝对定位） | **0**（opacity 占位） |
| 操作条/可见子节点超出卡片 | 记录 0 | **0** |
| 重排后 rest 卡片宽高差 | — | **0**（before/after 同场景逐卡比对） |
| 4x 像素探针（洋红背景取 action box）：右缘误差 | +4.61 ~ +5.41px（中位 +5） | 最大 **0.41px**（采样边界取整） |
| 像素探针：中线误差 | +6px / +14px（换行 footer） | **0.0px** |
| 像素断言 | — | **72/72** |

- **before 例（截图为证）**：1440 dark natural `t-running` hover：footer 右缘 550.8 / 操作条右缘 555.8；时间行中线 823.5 / 操作条中线 829.5；before 时间 `今日 09:15`。after：操作条右缘 550.8、中线 823.5；时间 `今日 14:42`。
- **窄卡 164（review-pending 7 按钮）**：before 操作条盒 172px 宽、时间仍可见（互相叠字）；after 18px×7+3=129px，时间淡出，按钮全部在 138px 内容盒内，右缘=footer 右缘。
- **continue-open**：`data-continue-open='true'` 5 种宽度 ×3 个 review 卡 =15 例，120/120 断言（actions 可见、右/中线对齐、时间/轮次/能力淡出、高度不变、无溢出、在 footer 内）。
- 关键截图（`shots/`，共 123 张）：
  - `compare-time-1440-natural-dark-t-running.png`（before 今日 09:15 → after 今日 14:42）
  - `compare-overlay-1440-natural-dark-running.png`（4x zoom + 右缘/中线绿色参考线 + 红/绿 action box；before 偏右下 5/6px → after 对齐）
  - `compare-overlay-1440-164-dark-review-pending.png`（7 按钮最窄卡对照）
  - `compare-overlay-1024-natural-dark-running.png`、`compare-time-1024-natural-dark-t-running.png`（1024 自然列内容宽 143 → 操作条 18px/时间淡出）
  - 其余 light/dark、1440/1024、164/natural 的 `compare-overlay-*`、`compare-time-*` 与 before/after rest/hover 全页图在 `shots/`。
  - 每张 zoom 还保留了 `-noaction.png`（隐藏操作条对照）与 `-paint.png`（洋红探测 action box，供 `pixel.py` 自动断言）。

## 4. 测试与验证命令

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| `pnpm --filter dsh-commander test` | **1378/1378 PASS**（baseline 1373 + 本轮 5 条） | `evidence/test.log` |
| `pnpm --filter dsh-commander build` | PASS | `evidence/build.log` |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok=true, failed=[]`，client **1,318,289 B** | `evidence/verify-bundle.json` |
| 全量 client harness（`run-harness.mjs`） | **41 脚本 / 38 份汇总 / 1454 checks / 0 FAIL**；`board-round-time` **49/49** | `evidence/harness.log` |
| Chrome before/after 几何（`scripts/geometry.mjs`） | **5412/5412**，48 场景（detailed+compact × before+after × 明暗 × 6 尺寸） | `evidence/geometry.json`、`evidence/geometry.log` |
| 像素探针（`scripts/pixel.py`） | **72/72**（24 个 zoom 对） | `evidence/pixel.json` |
| continue-open 状态（`scripts/continue-open-check.mjs`） | **120/120** | `evidence/continue-open.json` |
| 产物 SHA256 | client `257c403c…` / window `53bcc65a…` / host round-timing `cb12e71a…` / state `26c2c522…` / native shell `ad975b38…`（未改） | `evidence/built-sha256.txt` |

- 测试改动：`tests/unit/round-timing.test.ts`（+2 / 改 1）、`tests/client/round-time.test.ts`（+1）、`tests/client/card-layout.test.ts`（+1 源码断言）、`tests/client/board-styles.test.ts`（更新旧 `right:7/bottom:4` 断言 + 新增 v0.5.36 响应式/DOM/对齐断言 + dim 改断言）、`tests/client/harness/board-round-time.mjs`（更新 running 旧语义断言 + 新增轮次切换/旧 Host/actions DOM 49 checks）。
- 未做的浏览器组合：Firefox/Safari、200% 浏览器缩放、系统字体放大（除 10.5/11px 字号外未测）。矩阵覆盖 Chrome headless 生产 bundle 的 1440/1024、明暗、164–252 强制窄卡、detailed/compact、10 种卡片 data 状态。

## 5. 发布与安装

- **版本**：`0.5.35 → 0.5.36`（`packages/dsh-commander/package.json`）。
- **提交 / tag**：实现与版本提交 `50683bd13b7e6cab3d42517ec51caefc519e2b21`（`fix(board): 运行态卡显示当前轮开始时间 + 底部操作条对齐 — v0.5.36`）；annotated tag `v0.5.36`（tag object `9322dec8aa4ce26949d0f6d07ac08d8cd7186d41` → commit `50683bd…`，`git cat-file -t` = `tag`）。`master` 与 tag 已 push（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.36>（`evidence/gh-release-view.json`）。
- **Release 资产**（下载后的 SHA256 与本地一致，`evidence/assets-sha256.txt` / `evidence/download-sha256.txt` / `evidence/gh-release-view.json`）：
  - `dsh-commander-0.5.36-release.tgz` — SHA256 `185377a79b0a5e1a7a7338fa8a3534285a26848e965692efa077e1588d0aef40`（3,223,804 B，144 entries；解包后 `version 0.5.36`、**无 `scripts.prepare`**；包内 `lib/client.js` / `lib/window.js` / host round-timing / host state / native shell 五项 SHA 与仓库构建逐项一致；`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **安装 desktop profile**：旧包（0.5.35）备份到 `/tmp/dsh-commander-before-release-0.5.36/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（application `restart-required`，restartReason `unmanaged-plugin`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.36/dsh-commander-0.5.36-release.tgz` → **version `0.5.36`、application `restart-required`、restartReason `unmanaged-plugin`、warnings `[]`**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.36`、无 `prepare`、profile 依赖指向 v0.5.36 release tarball；安装目录的 `lib/client.js` / `lib/window.js` / `lib/host/query/round-timing.js` / `lib/host/api/state.js` / native shell 五项 SHA 与仓库构建逐项一致（client `257c403c…` / window `53bcc65a…` / round-timing `cb12e71a…` / state `26c2c522…` / native `ad975b38…`）。
- **生效方式**：**Host + Client 都改**（Host 新增 `roundStartedAt` 投影，Client 新样式/时间逻辑）→ 安装后请用户**手动完全退出并重开 DSH**（仅硬刷新无法加载新 Host）；**未自动重启**、未创建任何重启任务。

## 6. 未验证 / 风险

- 按规则**没有自动重启 DSH**：安装 v0.5.36 后需用户手动完全退出并重开 DSH（Host + Client 都变了）。未在重启后的 live desktop 页面逐项点击验收。
- Chrome 几何是静态 HTML（由真实 bundle 在 jsdom 渲染 → headless Chrome 测量/截图），不是重启后的桌面 Electron 窗口；hover 用真实鼠标事件、focus 用 article.focus()/focus-within，`:focus-visible-only` 的键盘路径未单独模拟（样式与既有 `.dshc-board-card:focus-within` 共用）。
- 为避免叠字，≤200px 内容宽（含 1024 自然列）与 review ≤340px 在 hover/focus/continue-open 时用 `opacity:0` 收起时间（仍占位、不是删除；鼠标移出/失焦恢复）。这是有意的响应式取舍；操作条仍精确对齐 footer 右缘。
- ≤165px 内容宽时按钮缩到 18×18（原 20×20）：更窄的点击目标，换来 7 个按钮在 138px 内容宽内不溢出。7 个按钮只出现在 review-reportPending 等极端状态。
- `roundStartedAt` 的口径沿用 review（当前轮 `dispatch|continue` 最新 at → createdAt 回退）。若未来新增会重开同一轮但不写这两类 timeline 的路径，需同步扩展口径；老记录没有 timeline 时只能回退 createdAt（已覆盖测试）。
- 未做真实 DSH Host 隔离 e2e（Host 只改了只读派生，无 DDL/迁移；单测+集成投影覆盖；build/verify-bundle 通过）。
- 上一会话遗留的 5 个源码改动已全部纳入本轮 commit；其余 unrelated 未跟踪 docs/prototypes 等未触碰。

## 7. 结论关键词

- `positive` 运行态底部显示当前轮开始时间（今日 14:42）
- `positive` 操作条右缘/中线与 footer 对齐（0 偏差，0 重叠）
- `positive` 164–252 / 1440 / 1024 / 明暗 / 双密度 5412 项几何通过
- `warn` Host+Client 已装但需手动完全退出重开 DSH
- `risk` hover 在窄卡淡出时间（占位保高），≤165 按钮 18px
