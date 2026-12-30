# v0.5.55 发布与 desktop 安装核对

- 功能：`docs/validation/task-comment-history-detail-fix-2026-12-30/REPORT.md`（修复任务卡评论区空态：`normalizeTaskDetail` 漏拷 detail 顶层 `comments`；真实任务 `task_mya7ajja77b6a9` 的 round 1 评论 / 指挥官回复现在会显示）。
- 实现提交：`97dbe17190144595a4710f88bd2a4ba457b8832d`（`fix(commander): 任务卡评论区空态 —— normalizeTaskDetail 保留 detail.comments — v0.5.55`），已 push `origin/master`。
- annotated tag：`v0.5.55`（tag object `6d9e0f70c2bad1f14da29b57677c14adcd556e1c` → `97dbe17…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.55>（`isDraft=false`、`isPrerelease=false`）。
- 基线：`74163ca`（v0.5.54 发布 + desktop 安装核对之后）。

## 资产与校验

- `dsh-commander-0.5.55-release.tgz` — `364c8d438a470b35d05f32e5f7a7761ddd5bfd3d2c7db05bb5819570d3a5b3a0`（3,267,390 B；148 entries；解包确认 `version=0.5.55` 且无 `scripts.prepare`；包内 `lib/client.js`（`6a3174b0…8dfb`） / `lib/window.js`（`234ea2b7…1e75c`） / `lib/host/index.js`（`e26494b3…9288`） / native shell（`ad975b38…7e05`）与仓库构建 `cmp` 一致）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B；native 未改）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`）：release tgz `sha256:364c8d43…b3a0`、shell `sha256:ad975b38…7e05`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端：`evidence/remote-tag.txt`（master = `97dbe17…`；`refs/tags/v0.5.55` = `6d9e0f70…` → `97dbe17…`）。

## desktop profile 安装

- 旧版 0.5.54 备份到 `/tmp/dsh-commander-before-release-0.5.55/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：`changed=true`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.55/dsh-commander-0.5.55-release.tgz`：`enabled=true`、`changed=true`、`version=0.5.55`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.55`、无 `scripts.prepare`、profile 依赖指向 v0.5.55 release tarball；安装目录与仓库构建逐项 `cmp` 一致（client `6a3174b0…8dfb` / window `234ea2b7…1e75c` / host index `e26494b3…9288` 未变 / native `ad975b38…7e05` 未变）；安装的 `client.js` 含 normalizer / CommentTray 标记 9 处。
- 只读预检 `bash tools/dev/install-live-m0.sh`：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`），请用户手动完全退出并重开 DSH 生效。

## 版本关系与验证摘要

- v0.5.54 → v0.5.55：Client 逻辑仅 `src/client/state.ts` 的 `normalizeTaskDetail` 增加 `comments` 字段（`state.ts:741`）；无 Host / native / 样式 / i18n / CommentTray 行为改动；新增真实夹具、回归单测、harness 真实回归场景。
- typecheck PASS；全量单测 / 集成 / client **1478/1478 PASS**；build / build:native / verify-bundle PASS（client 1,388,063 B）；全量 client harness PASS（`board-comment-history.mjs` **57/57**，含 4 条真实回归）。
- 真实数据复现：修复前 `data.comments = undefined` / `(comments ?? []).length = 0` / `timeline` 评论投影 2；修复后 `data.comments = Array(2)`（`evidence/repro-*.txt`）。
- 真实 `task_mya7ajja77b6a9` 修复后截图：`docs/validation/task-comment-history-detail-fix-2026-12-30/evidence/after-fix-real-task-card-2x.png`（2 条真实评论 + 1 条指挥官回复；`评论 2`）。
- **未在手动重启后的 live DSH 窗口做人工点击走查**：安装仍为 `restart-required`；shell 直连 live API `GET /commander/tasks/task_mya7ajja77b6a9` 因 DSH Web 登录 token 返回 401，所以改用真实数据 + 真实 client 取数路径复现与真组件截图；重启后请实机确认。
