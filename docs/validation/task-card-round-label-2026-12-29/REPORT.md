# 任务卡第 1 轮轮次标签修复（v0.5.38 · 2026-12-29）

- 任务：「修复任务卡第1轮不显示轮次标签」第 1 轮（dsh-commander 工作区）。
- 用户反馈原话：「任务卡问题，先建任务，不派发  1. 为什么有些没有显示轮次」；只读截图 502x868：运行中列三张卡，round=3 的两张卡右下「第 3 轮」，中间「实现会话自动继续与重复派发冲突治理方案B」底部右侧为空。
- 基线：`master` HEAD `6c53849`（v0.5.37，desktop 已装 0.5.37）；本轮发布并安装 **0.5.38**。
- 范围：只改 Client 看板卡片 footer 轮次标签显示条件（+ 单测/harness/验证文档/版本发布）；不改 Host、存储、`round` 语义、其它默认隐藏规则；不触碰工作区既有无关未跟踪文件。

## 0. 结论

1. **根因确认**：`packages/dsh-commander/src/client/BoardPage.tsx` footer 的轮次标签条件是 `!hasRoundSwitch && currentRoundNumber > 1`（v0.5.28 降噪设计）：`round=1` 卡一律不显示轮次；同屏 `round=3` 卡显示「第 3 轮」。截图中间任务当时 `round=1, status=running`，所以「有些有、有些没有」。待验收有 `rounds` 的卡由 `.dshc-review-panel .dshc-round-well` 显示轮次，本来就不走 footer 条件。
2. **修复**：条件改为 `!hasRoundSwitch && hasRoundNumber`，其中 `hasRoundNumber = roundNumber(task.round) !== '—'`；有效轮次（含第 1 轮）在 footer 同一位置（左时间之后、能力计数之前，右对齐）显示「第 1 轮」；无有效轮次仍不显示（不出现「第 — 轮」）；待验收 round-switch 控件不变；复用既有 `.dshc-round-metric` 样式，无新增 CSS、无 Host/数据变更。
3. **验证**：typecheck PASS；全量单测 **1399/1399**；build / verify-bundle PASS（client 1,319,504 B / window 1,199,096 B）；全量 client harness **38 份汇总 / 1454 checks / 0 FAIL**；Chrome 生产构建 before/after 几何 **8676/8676**（48 场景：detailed+compact × before/after × 明/暗 × 1440 natural+252/220/196/164 + 1024 natural）；before `round=1` 标签 **0/96** → after **96/96**，`round>=2` **36/36 不变**；after 可见重叠 0、操作条右缘/中线误差 0、hover/focus 高度变化 0、越界子节点 0；compact 布局前后差 0。
4. **发布与安装**：version `0.5.37 → 0.5.38`，commit、tag、GitHub Release 与 desktop profile 安装详见 §5。**未自动重启 DSH**；仅 Client 改动，可先手动硬刷新（⌘R），仍加载旧 Client 时手动完全退出并重开 DSH。

## 1. 根因与代码位置

- 旧代码（`src/client/BoardPage.tsx`，v0.5.37）：footer 内 `{!hasRoundSwitch && currentRoundNumber > 1 ? <span className="dshc-board-card-identity-status dshc-round-metric" data-kind="round" title={roundText}>{roundText}</span> : null}`。
  `currentRoundNumber = currentRoundOfTask(task) = taskRoundOf(task)`：`round` 缺失/非法回退 1；所以 `round=1` 的 **所有** 非 round-switch 卡（draft/proposed/queued/running/blocked/done、无 rounds 的旧 review）都不显示轮次，`round>=2` 才显示。用户截图场景恰好同列混有 round=1 与 round=3 的运行中卡。
- 待验收有 `rounds` 的卡：`hasRoundSwitch=true`，走 `.dshc-review-panel` 的 `.dshc-round-well`（`‹ 第 N 轮 ›`，含第 1 轮、历史轮切换），不受旧条件影响 → 「有些有轮次」。
- 旧设计来源：v0.5.28「第 1 轮与普通优先级默认隐藏」降噪（见 `docs/architecture/board-card-runtime-contract-patch.md:110`）；本轮新增契约补丁 `docs/architecture/round-label-contract-patch.md` 覆盖该条。

## 2. 改动（文件:行）

| 文件 | 行 | 改动 |
|---|---|---|
| `packages/dsh-commander/src/client/BoardPage.tsx` | `38` | `import { formatRound, roundNumber } from './locales'` |
| `packages/dsh-commander/src/client/BoardPage.tsx` | `2023-2025` | 保留 `roundText = formatRound(t, task.round)`；新增注释 + `const hasRoundNumber = roundNumber(task.round) !== '—'` |
| `packages/dsh-commander/src/client/BoardPage.tsx` | `2388-2390` | footer 条件 `!hasRoundSwitch && hasRoundNumber`（去掉 `currentRoundNumber > 1`）；DOM 位置/类名/title/文案不变 |
| `packages/dsh-commander/tests/client/card-layout.test.ts` | `~89-105`、`~250` | 源码断言改新条件；新增 v0.5.38 测试（`round=1` 不再隐藏、`hasRoundNumber` 规则、review round-switch 仍排除、旧 `currentRoundNumber > 1` 不得回归） |
| `packages/dsh-commander/tests/client/round-format.test.ts` | `~29-33` | 明确 `formatRound(zh,1)==='第 1 轮'`、`roundNumber(1)==='1'` |
| `packages/dsh-commander/tests/client/harness/board-unified-card.mjs` | `313-322` | 8 个 round=1 状态卡 footer 均显示「第 1 轮」且 title 一致；轮次不在会话行；review round-switch 仍用 round-well 且 footer 不重复 |
| `packages/dsh-commander/tests/client/harness/board-panel.mjs` | `232` | 保留无轮次数据隐藏（不显示「第 — 轮」）断言，更新文案 |
| `docs/architecture/round-label-contract-patch.md` | 新增 | v0.5.38 轮次标签契约补丁 |
| `CHANGELOG.md` | 顶部 | 0.5.38 条目 |

- **明确未改**：Host/`TaskView`/`api/state.ts`、`round` 数值与 state machine、`rounds` 历史轮切换/定位控件、`.dshc-round-metric` 与 `.dshc-board-card-foot` CSS、i18n 字典；正常能力计数隐藏、P 级优先级、上下文/成员/运行指标等其它默认隐藏规则均未触碰。
- 为什么不用新样式/新字段：既有 `.dshc-round-metric` 已具备 footer 右对齐、窄卡字号（≤208px 容器 10.5px）、hover/focus 淡出（v0.5.36 已把轮次标签纳入操作条接管规则）；只改显示条件即可在所有状态/宽度/明暗/密度保持同一规则。

## 3. 修复前后对照

### 3.1 文本对照（生产构建 fixture，固定 now 2026-12-29 16:45）

| 卡片 | status / round | before（v0.5.37） | after（v0.5.38） |
|---|---|---|---|
| `t-run-conflict`「实现会话自动继续与重复派发冲突治理方案B」 | running / 1 | footer **无轮次**（截图情形） | **第 1 轮** |
| `t-run-research`「调研dsh-commander跨实例的Agent协议与架构」 | running / 3 | 第 3 轮 | 第 3 轮（不变） |
| `t-run-qwen`「迁移Qwen Realtime到C++并改接测试页面」 | running / 3 | 第 3 轮 | 第 3 轮（不变） |
| `t-run-r2` | running / 2 | 第 2 轮 | 第 2 轮（不变） |
| `t-recovering`「恢复中：同轮自动继续等待」 | running+awaitingAutoContinue / 1 | 无 | **第 1 轮**（「恢复中」徽标保留） |
| `t-draft` / `t-proposed` / `t-queued` | draft / proposed / queued，均 round=1 | 无 | **第 1 轮** |
| `t-blocked` | blocked / 1（有「未选中能力」计数） | 无 | **第 1 轮**（能力计数保留） |
| `t-done` | done / 1 | 无 | **第 1 轮** |
| `t-review-legacy` | review / 1，无 `rounds` | 无 | **第 1 轮** |
| `t-review`（rounds 含 2） | review / 2 round-switch | wheel「第 2 轮」 | wheel「第 2 轮」（不变，footer 无重复） |
| `t-review-switch-r1` | review / 1 round-switch | wheel「第 1 轮」 | wheel「第 1 轮」（不变，footer 无重复） |
| `t-no-round` | queued，无 round 字段 | 无 | 无（仍不显示「第 — 轮」） |

### 3.2 Chrome 生产构建几何（`scripts/geometry.mjs` → `evidence/geometry.json`）

- 矩阵 **48 场景**：detailed + compact × before(v0.5.37 保存的 `lib/client.js`，SHA `908025f5…`) / after(v0.5.38 构建 `282d8c9b…`) × 明/暗 × 1440 natural + 强制卡宽 252/220/196/164 + 1024 natural；14 张卡；每张 detailed 卡测 rest / hover / focus。
- **修复前复现**：detailed 全场景中 `round=1` 非 round-switch 卡 footer 标签 **0/96** 显示（96 = 8 张 round=1 卡 × 12 场景……按场景计）；`round>=2` 卡 **36/36** 显示；review round-switch 的 wheel 文本正常。即用户截图「同屏 round=3 有、round=1 没有」被复现。
- **修复后**：`round=1` 标签 **96/96** 显示（8 张 × 每次 12 个 detailed 场景）；`round>=2` **36/36** 不变；review round-switch 的 wheel **24/24** 保持、footer 无重复；无 round 卡 **12/12** 仍隐藏。`round=1` 的 running 三卡在 1440/1024/164–252 全部显示，`t-run-conflict` 显示「第 1 轮」且与 round=3 标签同高（同 CSS）。
- **布局/交互**（after detailed 全 24 场景 ×14 卡 rest/hover/focus）：
  - 标签在 footer 内、在时间之后，`round` 与时间/能力计数可见重叠 **0**；无 foot/card 横向溢出、无子节点越出卡片（0）；标签 `white-space:nowrap`、scrollWidth≤clientWidth（不裁剪）、字号 10.5/11px。
  - 右对齐：无能力计数时 `round.right - footer.right = 0px`；有「未选中能力」计数时贴其左侧（同行 `capGap≥0`）或按既有 footer `flex-wrap` 换到下一行（与 round≥2 一致；全矩阵无重叠）。**全矩阵 `roundLabelTimeOverlapCount=0`**。
  - hover/focus-within：操作条可见、右缘误差 0、footer 内容中线误差 0、轮次标签按既有规则淡出（opacity 0）、可见重叠 0、card/foot 高度变化 **0**、无溢出、按钮全在卡内且互不重叠。
  - `round>=2` 卡 rest 布局前后完全一致（宽/高差 **0**）；compact 前后宽/高差 **0**，无 footer/轮次标签/溢出，hover/focus 浮钮正常。
  - 明暗主题：所有断言在 light/dark 各跑一遍；标签颜色记录在 `geometry.json`（非透明）。
  - **已知且与 round≥2 一致的换行**：`t-blocked`（196/1024 自然）与 `t-done`/`t-review-legacy`（220）因「未选中能力」计数 + 新轮次标签超宽，footer 按既有 `flex-wrap` 换行，卡高 +20px（8 个 场景-卡例）；不是溢出/裁剪/重叠，round≥2 带同款计数卡此前行为相同。
- **关键证据截图**（`shots/`，26 张）：
  - `before-1440-natural-dark-running-column.png` / `after-1440-natural-dark-running-column.png`：截图同款 running 列；after 中「实现会话自动继续与重复派发冲突治理方案B」底部右侧出现「第 1 轮」，与 round=3 两张同位置。
  - `before-1440-natural-dark-rest.png` / `after-1440-natural-dark-rest.png`（及 light、1024、164）。
  - `after-1440-natural-dark-zoom-run-conflict-footer.png`（4x 标签）、`…-hover.png`（hover 操作条接管、标签淡出）。
  - `after-1440-164-dark-running-column.png`（最窄 164 卡、暗色：三张 running 卡标签均可见，不裁剪）。

## 4. 测试与构建

| 项目 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| `pnpm --filter dsh-commander test` | **1399/1399 PASS**（0 fail；baseline 1398 + 1 新单测） | `evidence/test.log` |
| `pnpm --filter dsh-commander build` | PASS（host + client 1,319,504 B + window 1,199,096 B） | `evidence/build.log` |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok=true, failed=[]`（client 1,319,504 B） | `evidence/verify-bundle.json` |
| 全量 client harness（`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules`） | **38 份汇总 / 1454 checks / 0 FAIL**；`board-unified-card` 34/34；`board-panel` 139/139 | `evidence/harness.log` |
| Chrome 生产构建 before/after 几何 | **8676/8676 PASS**，48 场景 | `evidence/geometry.json`、`evidence/geometry.log` |
| 产物 SHA256 | client `282d8c9b…` / window `c2ce7d0d…`（Host 未改） | `evidence/built-sha256.txt` |

- 新增/修改测试：`tests/client/card-layout.test.ts`（+1 新测试 + 2 处条件断言更新）、`tests/client/round-format.test.ts`（+2 辅助断言）、`tests/client/harness/board-unified-card.mjs`（更新 1 条为核心断言，覆盖 8 个 round=1 状态卡 + review round-well）、`tests/client/harness/board-panel.mjs`（保留无轮次隐藏断言）。
- harness 运行说明：`run-harness.mjs` 汇总行里的脚本名单文案未包含后来加入的 `board-unified-card` / `board-session-members`，但日志中已实际运行并计入 38 份汇总（沿用 v0.5.36 起的既有日志口径）；总 checks 与 v0.5.36/0.5.37 一致为 1454。
- 未跑的验证：未做 Host e2e（本轮无 Host 改动）；未在重启后的真实桌面窗口点击验收（不自动重启）；未测 Firefox/Safari/200% 缩放。

## 5. 发布与安装

- **版本**：`0.5.37 → 0.5.38`（`packages/dsh-commander/package.json`）。
- **实现提交 / tag**：`424b0c204f39a89be4b0c5a5ff34c8c3bae236bb`（`fix(board): 任务卡第 1 轮也显示轮次标签 — v0.5.38`）；annotated tag `v0.5.38`（tag object `22137916986a1f1f31cf52ffbf62f663763ca579` → commit `424b0c2…`；`git cat-file -t`=`tag`，`evidence/refs.txt`）；`master` 与 tag 已 push。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.38>（`evidence/gh-release-view.json`）。
- **Release 资产**（下载到 `/tmp/gh-release-0.5.38-download/` 的 SHA256 与本地一致：`evidence/download-sha256.txt` / `evidence/assets-sha256.txt`）：
  - `dsh-commander-0.5.38-release.tgz` — SHA256 `73b3f49768ded57e574f0d0be7afe495b2a204e352101aa59b2e37720c4dbb19`（3,229,858 B；122 files；解包 `version 0.5.38`、无 `scripts.prepare`；包内 `lib/client.js` / `lib/window.js` / native shell 哈希与仓库构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop 安装**：旧包（0.5.37）备份到 `/tmp/dsh-commander-before-release-0.5.38/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`changed=true, application=applied, warnings=[]`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.38/dsh-commander-0.5.38-release.tgz` → `enabled=true, version=0.5.38, application=restart-required, restartReason=unmanaged-plugin, warnings=[], nextStep=Tell the user to restart DSH…`。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.38`、无 `scripts.prepare`、profile spec 指向 v0.5.38 release tarball；安装目录 `lib/client.js` (`282d8c9b…`) / `lib/window.js` (`c2ce7d0d…`) / native shell (`ad975b38…`) 与仓库构建逐项一致（Host 未改）。
- **生效方式**：**仅 Client 改动**（`BoardPage.tsx`；Host / native 未改）→ 安装完成后先**手动硬刷新（⌘R）**即可加载新 Client；若仍显示旧行为，再**手动完全退出并重开 DSH**。**未自动重启**、未创建任何重启/定时任务、未杀 DSH 进程。
- 实现提交之后另有 docs(validation) 提交，仅补本节与 `release-notes.md`/证据文件，不改代码/版本。

## 6. 结论关键词

- `positive` 第 1 轮默认显示「第 1 轮」（96/96）
- `positive` 同位置右对齐，hover 淡出且高度 0 变化
- `positive` round≥2 / switch / 无轮次规则保持不变
- `warn` 196–220 带未选能力计数时 footer 沿用换行（+20px）
- `risk` 仅 Client 改动；未自动重启，刷新/重启后验收
