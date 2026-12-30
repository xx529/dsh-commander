# v0.5.54 发布与 desktop 安装核对

- 功能：`docs/validation/task-comment-history-2026-12-30/REPORT.md`（任务卡评论区历史评论展示，按已确认设计实现 + 用户两处调整：两行提示移除；评论日期当天 `HH:mm`、非当天 `MM-DD HH:mm`、跨年 `YYYY-MM-DD HH:mm`）。
- 实现提交：`20162b5dd805d753905b564660339c41cead413f`（`feat(commander): 任务卡评论区历史评论展示（含两处用户调整）— v0.5.54`），已 push `origin/master`。
- annotated tag：`v0.5.54`（tag object `91386e4be7a88c408ad8c5d082ebe7daf1262eba` → `20162b5…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.54>（`isDraft=false`、`isPrerelease=false`）。
- 基线：`85a84be`（v0.5.53 发布 + desktop 安装核对之后）；并行任务（密度按钮移位）的提交 `1382da9` / `85a84be` 已先落地，本任务未覆盖。

## 资产与校验

- `dsh-commander-0.5.54-release.tgz` — `713f00def7c6401ca2ea8956f5a8beee76bd684eb12a39212b807ad012fd5f9d`（3,267,359 B；148 entries；解包确认 `version=0.5.54` 且**无 `scripts.prepare`**；包内 `lib/client.js` / `lib/window.js` / `lib/host/index.js` / native shell 与仓库构建 `cmp` 一致；`version in release: 0.5.54`）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改，5,799,808 B）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B，内容即上述 shell SHA。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`）：release tgz `sha256:713f00de…5f9d`、shell `sha256:ad975b38…7e05`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端 tag：`evidence/remote-tag.txt`（`refs/tags/v0.5.54` object `91386e4b…` → commit `20162b5d…`；master = `20162b5d…`）。

## desktop profile 安装

- 旧版 0.5.53 备份到 `/tmp/dsh-commander-before-release-0.5.54/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：`changed=true`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.54/dsh-commander-0.5.54-release.tgz`：`enabled=true`、`changed=true`、`version=0.5.54`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.54`、无 `scripts.prepare`、profile 依赖指向 `.../download/v0.5.54/dsh-commander-0.5.54-release.tgz`；安装目录与仓库构建逐项 `cmp` 一致：client `7d9bfa2c…06f4` / window `9fa38320…6d63` / host index `e26494b3…9288`（未变）/ native `ad975b38…7e05`（未变）；安装的 `client.js` 含 `dshc-ct-scroll` 7 处、`formatCommentTime` 2 处。
- 只读预检 `bash tools/dev/install-live-m0.sh`：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`），请用户手动完全退出并重开 DSH 生效。

## 版本关系与验证摘要

- v0.5.53 → v0.5.54：Client UI（新增 `TaskComments.tsx` / `comment-history.ts`；改 `BoardPage.tsx` / `ArchivePane.tsx` / `styles.ts` / `locales.ts`）+ 测试 / harness + 文档；Host 逻辑、native 未改（`lib/host/index.js`、native shell SHA 不变）。
- typecheck PASS；全量单测 / 集成 / client **1477/1477 PASS**（新增 `comment-history.test.ts` 11 条）；build / build:native / verify-bundle PASS（client 1,388,018 B）；全量 client harness PASS（含新 `board-comment-history.mjs` **53/53**）。
- 实现后真实 Chrome 2× 截图（真实 `lib/client.js` 的 jsdom 真组件快照 → 1440×1000 暗色 DPR 2×）：`docs/validation/task-comment-history-2026-12-30/evidence/after-card-comment-history-2x.png`、`after-board-1440-dark.png`；图中可见当天 `10:05` / 非当天 `12-29 12:00`、多个讨论串与指挥官回复、无两行提示。
- 未在手动重启后的 live DSH 窗口做人工点击 / 截图走查；等用户重启后可实机确认（本流程不自动重启）。
