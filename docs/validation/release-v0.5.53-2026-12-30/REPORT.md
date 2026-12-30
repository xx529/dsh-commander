# v0.5.53 发布与 desktop 安装核对

- 功能：`docs/validation/task-card-density-toggle-after-chip-2026-12-30/REPORT.md`（任务卡详细↔紧凑切换按钮移到元信息行最后一个 chip 之后，样式保持一致）。
- 实现提交：`1382da9cd0540abef79e51da107050c6d1b38db2`（`feat(commander): 任务卡密度切换按钮移至元信息行末 chip 之后 — v0.5.53`），已 push `origin/master`。
- annotated tag：`v0.5.53`（tag object `d6af45c311caf2d857cda640c2a69daf42fef48e` → `1382da9…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.53>（`isDraft=false`、`isPrerelease=false`）。

## 资产与校验

- `dsh-commander-0.5.53-release.tgz` — `5060885c130f48ae293dd7834e4727893bbec9fb69fa0754ba54b82c5264c08d`（3,354,821 B；解包确认 `version=0.5.53` 且无 `scripts.prepare`；包内 `lib/client.js` SHA `716bd4d4…2f42`、`lib/window.js` SHA `5b67f735…5ed` 与仓库构建一致）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
- `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- 远端下载复算与 GitHub Release digest 一致：`evidence/download-sha256.txt`、`evidence/gh-release-view.json`、`evidence/assets-sha256.txt`。

## desktop profile 安装

- 旧版 0.5.52 备份到 `/tmp/dsh-commander-before-release-0.5.53/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：changed=true、warnings=[]、application=`restart-required`、restartReason=`unmanaged-plugin`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.53/dsh-commander-0.5.53-release.tgz`：enabled=true、changed=true、version=0.5.53、warnings=[]、application=`restart-required`、restartReason=`unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`、`evidence/install-sha256.txt`）：desktop `dsh-commander@0.5.53`、无 `scripts.prepare`、profile 依赖指向 v0.5.53 release tarball；安装目录与仓库构建逐项 `cmp` 一致：window `5b67f735…5ed` / client `716bd4d4…2f42` / host index `e26494b3…9288` / native `ad975b38…7e05`；安装的 `client.js` 含新按钮 class 9 处。
- 只读预检 `bash tools/dev/install-live-m0.sh`：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`），请用户手动完全退出并重开 DSH 生效。

## 版本关系与验证摘要

- v0.5.52 → v0.5.53：仅 Client UI（`BoardPage.tsx` / `styles.ts`）+ 单测 / harness / 验证文档；Host、native 未改（`lib/host/index.js`、native shell SHA 不变）。
- typecheck PASS；全量单测 / 集成 / client **1466/1466 PASS**；build / verify-bundle PASS（client 1,349,897 B；window 1,221,766 B）；全量 client harness **47 脚本 PASS**（含新 `board-density-toggle-chip.mjs` 32/32、`board-density-unified.mjs` 30/30、`board-title-wrap.mjs` 18/18、`board-duration-width.mjs` 408/408）。
- 真实 Chrome 几何：1440/1024/明暗/强制 164·208·252：按钮在 `.dshc-card-metrics` 末、紧跟末 chip（同排 gap 3px 居中；放不下随 `flex-wrap` 到下一行左缘），无重叠 / 溢出 / 裁剪；截图同款 review 卡（42% / 11 / P2 / 10/10）before/after 截图与几何见功能验证目录。
- 未在 live DSH 重启后做人工点击 / 截图走查；等用户手动重启后可实机确认（本流程不自动重启）。
