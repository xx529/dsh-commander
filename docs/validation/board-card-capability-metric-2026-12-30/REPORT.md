# 任务卡元信息行补回能力数量（v0.5.46 · 2026-12-30）

- 任务：修复任务卡元信息行漏展示能力数量（`task_my9g668of9630d`，工作区 `dsh-commander`）。
- 基线：`master` `68b4747`（v0.5.45 发布 + desktop 安装核对之后）。
- 范围：仅 Client 展示（`BoardPage.tsx` / `board.ts` / `styles.ts`）与测试、harness、契约/验证文档；**未改 Host、存储、`TaskView` 字段、能力策略、状态机、派发**。
- 并行任务：工作区里另一张 running 卡（task_my9g17gqbdc4d8）的只读调研与 `docs/prototypes/`、`docs/research/...`、`prototype/*` 等他人未提交文件保持原样、未纳入本任务提交。

## 0. 结论

1. **根因**：body 元信息行 `BoardCardMetrics`（`packages/dsh-commander/src/client/BoardPage.tsx`，修复前 `486-648`）从头到尾没有 capability 这一项；唯一的能力展示在 footer，且 v0.5.28 起被 `capability === null || !capability.noSelection` 收窄为只在「未选中能力」时显示。`applied` 状态的卡（两张示例卡都是）`noSelection=false`，于是整张卡既没有行内能力项、footer 也不渲染。**不是字段取错、不是数据被当空、也不是宽度不足被省略**：Host 已经把 `capabilities` 投影为 `task.capability`（`enabledCount` / `disabledCount`），且 `.dshc-card-metrics` 为 `flex-wrap: wrap`，没有 `display:none` / `overflow:hidden` / `text-overflow:ellipsis`。
2. **修复**：元信息行新增 `data-metric="capability"` 胶囊（网格图标 + `enabled/total`，位于 agents 之后、priority 之前）；所有带 `task.capability` 数据的状态卡（draft / proposed / queued / running / blocked / review / done）都显示。无能力数据 / `capability` 缺失或 null / `status === 'none'` / 0/0 且非未选中非降级 → 隐藏；`no_capability_selected` → `0/N`；`degraded` 且 0/0 → `—`（不显示降级原因/错误码）；`degraded` 且数量非 0 → 显示实际 `enabled/total`。`capabilityNeeds` 是派发草稿阶段的自然语言提示（`TaskRecord.capabilityNeeds`），不是已应用能力计数，不计入、不替代能力数量。
3. **两张示例卡应显示**：
   - 卡 A（running，`#task_my9g17gqbdc4d8`）：`capabilities.enabled` 13 项、`disabledCount` 177 → 元信息行显示 **`13/190`**（title：`能力 13/190 · 启用 13 项 / 未启用 177 项`）。
   - 卡 B（review，`#task_my8fvmqvb03122`）：`enabled` 23 项、`disabledCount` 161 → **`23/184`**（title：`能力 23/184 · 启用 23 项 / 未启用 161 项`）。
   - 数据链路：Host `capabilitySummary(task)`（`src/host/dispatch/capability.ts:332-362`）`enabledCount = plan.enabled.length`、`disabledCount = plan.disabledCount ?? plan.disabled.length`；`src/host/api/state.ts:342` 把它挂到 `TaskView.capability`，经快照与 SSE 下发；Client 只读 `task.capability`。`capabilityNeeds` 的 2 条不展示。
4. **同一元信息行顺带检查**：duration / steps / tokens 仍按既有条件只在 running 当前轮（`showsRun && runtime`）出现、缺字段不显示假 0；context 只在该卡为当前主会话且有 `sessionContext`（或 running runtime 上下文）时显示；agents 只在 `sessionMembers.subagents > 0` 时显示；priority 所有卡常驻；verdict 只在 review 有可判定证据时显示。没有发现另一项被同条件误隐藏；行容器 `flex-wrap: wrap`（`styles.ts:3928`），胶囊 `white-space: nowrap`、无 overflow/ellipsis，窄卡只会按既有规则换行不裁剪。Chrome 几何 30/30 + 计时 408/408 无溢出/重叠。
5. **footer** 旧 `.dshc-board-card-cap` 能力 span 已移除（能力数量只在元信息行出现，避免常态/未选中重复）；footer 的时间、轮次标签、hover 操作条不变。

## 1. 旧行为 / 根因证据

- 修复前 `BoardPage.tsx:486-648` 的 `BoardCardMetrics` 只 push duration / steps / tokens / context / agents / priority / verdict，**没有 capability**。
- 修复前 `BoardPage.tsx:2452-2466` 的 footer 能力 IIFE：`if (capability === null || !capability.noSelection) return null`（该条件来自 v0.5.28 `9585b52`，原意是降噪「正常能力计数不再常驻底栏」）。两张示例卡 `reason` 不是 `no_capability_selected`，所以 footer 也返回 null。
- 数据存在：`capabilitySummary()` 的 `enabledCount/disabledCount`，以及 `TaskView.capability?: TaskCapabilitySummary`（`src/client/types.ts:265-277,421`）。
- 复现用旧 `lib/client.js`（v0.5.45）跑本轮新增 harness 断言：**32/36**，失败项正是「元信息行能力数量 13/190、23/184」「所有有数据状态显示」等（`evidence/before-old-client-harness.log`）；用修复后的 `lib/client.js` 跑为 **36/36**。

## 2. 改动文件:行

> 行号以最终提交后的源码为准。

### 2.1 生产代码

- `packages/dsh-commander/src/client/BoardPage.tsx`
  - `:394`：`BoardMetricKind` 新增 `'capability'`。
  - `:450-459`：`BoardMetricIcon` 新增 capability 网格图标（四枚圆角方块，10px；包进 `.dshc-card-metric-icon` 居中 wrapper）。
  - `:496-504`：`BoardCardMetrics` 新增 `capability?: BoardCapabilityBadge | null` 入参。
  - `:626-648`：新增 capability 分支：`boardCapabilityCountText(capability)` 得 `enabled/total`（degraded 且 0 → `—`）；`disabled = total - enabled`；`noSelection` 时 tooltip 用 `task.capabilityNoSelectionHint` + 标签「未选中能力」，否则 `task.capabilityCount`（启用 N 项 / 未启用 M 项）+ 标签「能力」；`unclosableCount` 写进 tooltip/aria；用 `BoardMetric kind="capability"` 渲染。
  - `:2184`：卡片循环只算一次 `const capabilityBadge = boardCapabilityBadge(task)`；`:2288` 传给 `BoardCardMetrics capability={capabilityBadge}`。
  - `:2473-2487`：footer 只剩时间/轮次（旧能力 IIFE 已删除）。
- `packages/dsh-commander/src/client/board.ts`
  - `:673-676`：新增 `boardCapabilityCountText(badge)`：`badge.degraded && badge.total === 0 ? '—' : `${enabled}/${total}``。
- `packages/dsh-commander/src/client/styles.ts`
  - `:3962`：`.dshc-card-metric[data-metric='capability'] { --dshc-metric-accent: var(--dsw-alias-label-secondary); }`（复用既有指标胶囊样式；无布局/宽度新规则）。
- 契约：新增 `docs/architecture/board-card-capability-metric-patch.md`；`docs/architecture/board-card-runtime-contract-patch.md` §5.3 补 v0.5.46 修订指向。
- 未改：Host、`TaskView`、状态机、派发、能力策略、i18n 字典（复用现有 `task.capability*` key）、`capabilityNeeds`。

### 2.2 测试 / harness

- `packages/dsh-commander/tests/client/board.test.ts:1654-1678`：新增「capability metric count comes from capabilities summary across statuses; missing data hides it」——示例 A 13/190、B 23/184；draft/proposed/queued/blocked/done 通用；无数据 / null / none / 0-0 隐藏；noSelection 0/8；degraded 0 → `—`；仅 capabilityNeeds 不显示。
- `packages/dsh-commander/tests/unit/capability.test.ts:162-177`：`capabilitySummary` 对 `enabled: 13 项 + disabled: [] + disabledCount: 177` → `enabledCount=13/disabledCount=177`（保证值来自 `capabilities.enabled.length`）。
- `packages/dsh-commander/tests/client/card-layout.test.ts:206-239,241-252,283-297,376-397`：元信息行 capability 分支 / 顺序 agents → capability → priority → verdict / footer 旧 span 移除 / 图标与 tooltip 断言。
- `packages/dsh-commander/tests/client/board-styles.test.ts:48`：capability accent 断言。
- harness：
  - `tests/client/harness/board-unified-card.mjs:121,123,126,253-262,272-284,392`：夹具直接放入示例值（running 13/177 → 13/190、review 23/161 → 23/184；t-proposed capability null 隐藏检查）；所有带数据状态 `2/5`；compact 仍渲染 capability。
  - `tests/client/harness/board-panel.mjs:250-261`：窗口 bundle 下 t_r 3/5、t_v 1/2、t_b 降级 2/3、t_q 降级 0 → `—`、t_p/t_d 无数据隐藏、footer 旧 span 移除。
  - `tests/client/harness/board-round-time.mjs:212-226`、`board-session-members.mjs:177-178`：顺序/旧 footer 断言更新。
  - `tests/client/harness/board-density-unified.mjs`：capability 胶囊导致 running 卡 1440 详细 278→301、紧凑 121→144；1024 详细 351→373、紧凑 144→166；指标数 running 6、review-1 4；几何范围按实测更新（无溢出/重叠仍全 PASS）。
  - `tests/client/harness/board-duration-width.mjs`：6 项指标（含 capability）、`hasMetricRow` 同步；紧凑沿用 v0.5.45 指标行；408/408 PASS。

## 3. 验证

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1443/1443 PASS** | `evidence/test.log` |
| `pnpm --filter dsh-commander build`（host + client + window） | PASS；client 1,332,698 B | `evidence/build.log` |
| `pnpm --filter dsh-commander build:native` | PASS | `evidence/build-native.log` |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | PASS | `evidence/verify-bundle.json` |
| 全量 client harness | **45 脚本 / 42 份汇总 / 2380 checks / 0 FAIL** | `evidence/harness.log` |
| `board-density-unified.mjs`（Chrome 真实几何） | **30/30**；1440/1024 详细/紧凑、164/208/252 强制宽：无横向溢出/子元素越界/胶囊重叠 | `evidence/density-unified-result.json` |
| `board-duration-width.mjs`（Chrome，20 时长 × 24 场景） | **408/408**（含 no-tnum 回退），6 项指标、顺序含 capability、无溢出/重叠/裁剪 | 全量 harness log |
| 旧 v0.5.45 client 跑新 harness（对照） | 32/36；失败 4 项均为新增能力数量断言 | `evidence/before-old-client-harness.log` |
| 截图（同一 unified-card 夹具，旧→新，1440 dark） | `shots/before-detailed-1440-dark.png` → `shots/after-detailed-1440-dark.png`；running 显示 `13/190`、review 显示 `23/184` | `shots/` |

- 构建产物 SHA256（`evidence/built-sha256.txt`）：client `4a761015e26629ad777d43466621a0cd0e110a976226ff3901b9880b7e66b0a7`；window `619fb371321b8d5b6100611875c8b499f830953ea4a9b350c3c94dbe923494da`；host `84d996251228a037abcb22169309df79e279afa5e622a4b1c32a968f0271b0ed`（未改）；native `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）。
- 同一行其它字段核对：无新增异常。显式规则：`showsRun = task.status === 'running' && task.runtime !== undefined && task.runtime.round === taskRoundOf(task)`；context 需 `isPrimarySession && sessionId !== '' && contextUsage !== undefined`；agents 需 `subagents > 0`；verdict 由 `conclusionVerdictOf` / 历史轮给出；priority 常驻。无 `display:none` 按宽度隐藏任何新指标。

## 4. 发布 / 安装 / 生效

- **实现 / 发布提交**：`bceef01fd26f3edfe39dccf1fe6e3e39c6788fe0`（`bceef01`，`fix(board): 任务卡元信息行展示能力数量 — v0.5.46`），已 push `origin/master`；本报告与发布后证据另走 `docs(validation)` 提交。
- **tag**：annotated `v0.5.46`（tag object `8ac1e61d4e12b540b2264110ff065d1885771a16` → `bceef01…`），`git ls-remote --tags origin 'refs/tags/v0.5.46*'` 已确认；未 force push。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.46>（`isDraft=false`、`isPrerelease=false`），三资产：
  - `dsh-commander-0.5.46-release.tgz` — `ae03ab16e1d6d11552ce774d190425049997d37fee7f9a13a036896e8480a45d`（3,345,920 B；解包确认 `version=0.5.46` 且无 `scripts.prepare`，三产物哈希与仓库构建一致）；
  - `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）；
  - `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
  - 下载远端资产复算 SHA 与上表一致（`evidence/assets-sha256.txt`、`evidence/download-sha256.txt`、`evidence/gh-release-view.json`）。
- **desktop profile 安装**：旧版 `0.5.45` 备份到 `/tmp/dsh-commander-before-release-0.5.46/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（changed=true、warnings=[]、application=applied）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.46/dsh-commander-0.5.46-release.tgz`（enabled=true、changed=true、version=0.5.46、warnings=[]、**application=restart-required、restartReason=unmanaged-plugin**）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.46`、无 `scripts.prepare`、profile dependency 指向 v0.5.46 release tarball；安装目录与仓库构建逐项 SHA 一致：`lib/client.js 4a761015…b0a7` / `lib/window.js 619fb371…94da` / `lib/host/index.js 84d99625…b0ed`（Host 未改）/ native `ad975b38…7e05`。
- **生效方式**：仅 Client 改动；安装已返回 **restart-required**。请用户**手动完全退出并重新打开 DSH** 生效（可先试硬刷新 ⌘R；若仍加载旧 Client 再手动退出重开）。本流程不自动重启 DSH。

## 5. 未验证 / 风险

- 安装后未自动重启 DSH：未做手动完全退出重开后的 live 逐项点验；证据为生产 bundle 的 jsdom harness + Chrome 几何 + 全量单测（按仓库「不自动重启」约定）。
- Chrome 真实几何只覆盖既有夹具宽度 1440/1024 与强制 164/208/252/≤208 容器查询；未在真实 Desktop 明暗主题之外的浏览器/宿主字体逐项校色。
- 高度代价：capability 胶囊在部分卡（如 1440 running）按 `flex-wrap` 多占一行（278→301 详细；紧凑 121→144）；这是可见能力数量的直接结果，未靠缩字/隐藏换取不变高。其它卡高度不变或按既有换行规则变化。
- 未改 Host/数据，回滚只需回滚 Client 改动即可。
