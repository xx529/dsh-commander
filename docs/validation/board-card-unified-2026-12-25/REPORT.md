# 全状态列统一任务卡（v0.5.13 · 2026-12-25）

> 任务：`task_my30jy0e1c01fe`。用户确认原型后追加：「可以按照这个设计，工作区chip放顶部这个设计可以统一待派发，运行中，受阻，已验收，工作区的样式还是参考现在的 颜色底，文件夹icon+文本 的样式」。
> 另按用户 23:4x 新指令：「等 优化待验收任务卡的UI统一性 task_my30jy0e1c01fe 这个任务完成后统一发版和安装」。
> 范围：纯 Client 展示层（`BoardPage.tsx` / `styles.ts` / `locales.ts`）+ 测试 / 文档 / 原型 / 发布安装；**不改 Host / 状态机 / 审批 / 权限 / DDL / 路由**。

## 1. 并发整合（v0.5.12 foreign-sessions 完整保留）

- 开工时主工作区在 `d7156f5`（v0.5.11）并带未提交 UI WIP；并行会话已在独立 worktree 完成并推送 v0.5.12：`5389db2` → `4832b55` → `b68e7f5`（annotated tag `v0.5.12`，Release 已发、desktop 已装 0.5.12）。
- 本轮先保存 WIP 备份（`/tmp/dshc-unified-wip-backup-20261225-232156`），把工作区与 `origin/master`（`b68e7f5`）对齐后，用 `git reset --mixed origin/master` 使分支快进到 v0.5.12，再把「仅 UI 统一」的 10 个文件改动应用其上（`git diff origin/master` 仅显示本轮 414 insertions / 240 deletions）。
- **未发现冲突**：v0.5.12 只新增 `foreign-sessions.ts` / `ForeignSessionCard.tsx` / 显示全部对话开关 / owner 标记 / dismiss·markRead / 非 owner 门；本轮改的是卡片结构与样式。交集是 BoardPage 顶行 flags：`ownerTag` 与 `cardBadges` 同放 `.dshc-board-card-top`；紧凑卡仍保留 `ownerTag`。`foreign-sessions.mjs` **35/35** 原样通过、`foreign-sessions.test.ts` **9/9** 通过。
- 提交链（在 b68e7f5 之上）：`0d1f3a2` 实现 → `1b3623a` 原型/契约 → `1b3826b` release 0.5.13 → `13b7bb1` 验证证据 → annotated tag **`v0.5.13`**（tag object `4ffa2f10898948364ed777eb60c2c9495844acac`，指向 `13b7bb193a531a1d23a1ce134c05165a9c55e44c`）→ push origin master/tag → GitHub Release。

## 2. 实现（详见 `docs/architecture/board-card-unified-contract-patch.md`）

- 所有状态列（draft / proposed / queued / running / blocked / review / done）详细卡共用：
  1. `.dshc-board-card-top`：左侧 `workspaceChip`（**保留原颜色底 + 文件夹 icon + 文本**：`background: var(--dshc-ws-bg)`、`color: var(--dshc-ws-fg)`、inset `--dshc-ws-bd`，data-tone 工作区色）+ 右侧 `.dshc-board-card-flags`（verdict / queued / pending / continue / unread / report / owner 等既有角标，语义与显示条件未改）。
  2. `.dshc-board-card-head`：独立标题（15px / 650 / line-height 20.4px / 两行 clamp；≤208 14.5、≤185 14）。
  3. `.dshc-board-card-identity`：两行属性网格（需求 / 会话，固定 24px 标签列 + 11px 值 + priority 浅底小胶囊 / 非 review round 状态）。工作区从身份行移到顶行。
  4. review `.dshc-round-well`（label + 原 round-switch 三按钮 + 当前/历史胶囊）与 `.dshc-concl-kw--board`（8px 圆角 / 1px 10% 描边 / 3% 浅底 / padding 7 9 8；新增「结论关键词 + N 个」微标题与 `.dshc-concl-kw-list`；chip 去内描边、4.5% 淡底；tone ICON、文字轻染、4px gap、≤5 直列、无 tooltip、旧记录/待报无空框不变）。
  5. footer：padding-top 8、发丝线、所有列 flex-wrap；**窄卡不再隐藏时间**，time → run duration/steps → capability 全保留。操作按钮统一 26×26（≤185 20×24）/6px 圆角/14px icon；仍 hover/focus 才出现（不新增常驻高度，按取舍建议）。
- 紧凑卡维持：7px 10px padding / gap 3 / 单行 12.5px 标题 / 仅标题 + 工作区 + 活动；不渲染 top/属性网格/foot/actions。
- 行为全部保留：轮次切换 / 点轮次文本定位（不改布局、不收起侧栏）/继续派发 composer（空确认、pending、取消留草稿）/历史提示/关键词点击定位高亮/verdict 详情/优先级/能力计数/脚注顺序/筛选按钮 aria/所有 data-*。
- 新 locale（zh/en 同加）：`board.card.session`、`board.round.label`、`board.round.stateCurrent`、`board.round.stateHistory`、`board.conclusion.countShort`。

## 3. 测试 / 构建 / 验证

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | PASS | `evidence/typecheck.log` |
| 全量单测 | **1283/1283**（含 foreign-sessions 9/9） | `evidence/test.log` |
| build（host+client+window） | PASS | `evidence/build.log` |
| build:native | PASS（native 源码未改；本轮重编后 shell SHA `ad975b…` 与 v0.5.12 安装件一致） | `evidence/build-native.log` |
| verify-bundle | ok=true, failed=[] | `evidence/verify-bundle.json` |
| client harness | **全部 PASS**；foreign-sessions 35/35；board-conclusion-tags 84/84；board-round-switch 50/50；新 board-unified-card **15/15** | `evidence/harness.log` |
| 真实 Chrome 几何 | 暗/亮 × 252/220/196/164，8 组 × 8 卡：**无横向溢出/无裁切**；页宽 1440 无滚动；footer 时间/能力可见；工作区 chip 背景非透明 + 含 folder icon | `evidence/unified-shots/unified-geometry.json` + `unified-{dark,light}-{252,220,196,164}.png` |
| 原型 | `prototype/review-card-unified` 83/83、27 张截图重拍（已同步生产口径：工作区颜色底 + folder icon + 文本） | `prototype/review-card-unified/verification.json` |

说明：`board-conclusion-tags` 84/84、`board-panel` 50/50、`interact` 139/139（与上表一致；新增微标题/无内描边/全列顶行断言）；整个 run-harness 退出码 0。

### 3.1 真实 Chrome 几何（`tools/dev/board-unified-shot.mjs`）

- 用 `board-unified-card.mjs --html=` 导出真实 `lib/client.js` + React + 真实 `STYLES`/`WINDOW_STYLES` 的 8 卡（五列：待派发 2 / 运行中 2 / 受阻 1 / 待验收 2 / 已验收 1）HTML；Chrome CDP 固定每列宽 = 卡宽 + 18px，四档 × 暗/亮。
- 结果：所有 8 组 `bad=0`（overflowX / 子元素越界 / 时间或能力不可见 / workspace folder icon 缺失 / ws 背景透明 全部为 0）。
- 卡片高度示例（暗 252）：draft 157.4、running 157.4、blocked 157.4、review(legacy) 157.4、review 265.4、done 157.4；164 下 review 305.5（round-well/关键词 well 换行但无溢出）。
- 证据：`evidence/unified-shots/unified-geometry.json`、`unified-dark-252.png`、`unified-light-252.png`、`unified-dark-164.png` 等 8 张。

## 4. 发布与安装

- **版本 0.5.13**；`CHANGELOG.md` 0.5.13 条目；release notes 随 Release 发布。
- Release：`https://github.com/xx529/dsh-commander/releases/tag/v0.5.13`
  - 资产：`dsh-commander-0.5.13-release.tgz`（sha256 `f294941d13af9a9429d0d31edf7bfc47ee4b7e0fed0d0fc1f2b842ab12133621`）、`dsh-commander-shell-darwin-arm64`（`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`）、`dsh-commander-shell-darwin-arm64.sha256`（`4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`）。
  - `gh release download v0.5.13` 回读与本地 `assets-sha256.txt` 逐项相同（`evidence/assets-sha256.txt` / `assets-download-sha256.txt` / `gh-release-view.json` / `refs.txt`）。
  - tarball 内 `lib/client.js` = `554d02ca…`、`lib/window.js` = `e56c9836…`、native shell = `ad975b38…`，与构建目录逐字节一致；`scripts.prepare` 已移除、`version=0.5.13`。
- 安装：`plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.13/dsh-commander-0.5.13-release.tgz` → 成功，返回 **`restart-required`**（未自动重启，符合规则）。
- 安装后核对：desktop `dsh-commander@0.5.13`；三产物 SHA 与构建/Release 逐项相同；desktop 依赖 spec 指向 v0.5.13 release tarball（`evidence/install-verify.txt`）。旧包备份在 `/tmp/dshc-unified-before-install-v0.5.13/dsh-commander`。
- **用户操作**：先 **硬刷新 ⌘R**；如界面未变，**⌘Q 完全退出并重开 DSH**。本轮未调用 osascript / 未杀 DSH 进程 / 未自动重启。

## 5. 待确认取舍（本轮采用）

- gap 10 与 round-well 保留（卡高较 v0.5.11 增加，原型阶段已确认方向）。
- 操作栏仍 hover/focus 才出现（不新增常驻高度；规格统一 26×26）。
- 工作区 chip 不改为中性色点，保持颜色底 + 文件夹 icon + 文本。
- 属性网格采用文字标签（需求 / 会话）而非 icon；`当前/历史` 胶囊与关键词微标题为新增视觉提示（数据来自既有状态/数量）。

## 6. 证据索引

`docs/validation/board-card-unified-2026-12-25/evidence/`：`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`harness.log`、`verify-bundle.json`、`built-sha256.txt`、`assets-sha256.txt`、`assets-download-sha256.txt`、`gh-release-view.json`、`refs.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`process-state.txt`、`unified-shots/`。

`docs/architecture/board-card-unified-contract-patch.md` · `prototype/review-card-unified/README.md` · `CHANGELOG.md`（0.5.13）。
