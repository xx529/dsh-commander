# v0.5.52 发布与 desktop 安装核对

- 功能：`docs/validation/task-card-title-wrap-2026-12-30/REPORT.md`（任务卡标题去掉 `text-wrap: balance`，自然换行）。
- 实现提交：`feda1d7144d819ad251455fd4299d8455e45cf75`（`fix(commander): 任务卡标题改回自然换行，去掉 text-wrap: balance — v0.5.52`），已 push `origin/master`。
- annotated tag：`v0.5.52`（tag object `4352256ccc4f3ba029fe7f9a969eae5db8f66627` → `feda1d7…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.52>（`isDraft=false`、`isPrerelease=false`）。

## 资产与校验

- `dsh-commander-0.5.52-release.tgz` — `3569bd3e07c1228a495cbec39d1f28ece456b41af2e95441eb6bdee565e362a4`（3,354,731 B；解包确认 `version=0.5.52` 且无 `scripts.prepare`；包内 `lib/client.js` SHA `901ef3d0…6e58` 与仓库构建一致）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
- `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- 远端下载复算与 GitHub Release digest 一致：`evidence/download-sha256.txt`、`evidence/gh-release-view.json`、`evidence/assets-sha256.txt`。

## desktop profile 安装

- 旧版 0.5.51 备份到 `/tmp/dsh-commander-before-release-0.5.52/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：changed=true、warnings=[]、application=`applied`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.52/dsh-commander-0.5.52-release.tgz`：enabled=true、changed=true、version=0.5.52、warnings=[]、application=`restart-required`、restartReason=`unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`、`evidence/install-sha256.txt`）：desktop `dsh-commander@0.5.52`、无 `scripts.prepare`、profile 依赖指向 v0.5.52 release tarball；安装目录与仓库构建逐项 `cmp` 一致：window `856c0c63…805a` / client `901ef3d0…6e58` / native `ad975b38…7e05` / host index `e26494b3…9288`；安装的 `client.js` 不再含 `text-wrap: balance`。
- 只读预检 `bash tools/dev/install-live-m0.sh`：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`），请用户手动完全退出并重开 DSH 生效。

## 版本关系与验证摘要

- v0.5.51 → v0.5.52：仅任务卡标题样式（去掉 `text-wrap: balance`）+ 单测 / harness / 验证文档；Host、native 未改（`lib/host/index.js`、native shell SHA 不变）。
- typecheck PASS；全量单测/集成/client **1466/1466 PASS**；build/build:native/verify-bundle PASS（client 1,349,783 B；window 1,221,766 B）；全量 client harness 46 脚本 **2382/2382 PASS**（含新 `board-title-wrap.mjs` 18/18）。
- 真实 Chrome 几何：目标标题 1440 首行 87% → 95%；1920 首行 59% → 96%；8 卡 × 5 组视口/密度 + 强制 164/208/252 窄卡的 card/title/head/toggle/flags/review/roundWell/conclKw/metrics/foot bbox 差异 **0 条**。
- 未在 live DSH 重启后做人工点击/截图走查；等用户手动重启后可实机确认（本流程不自动重启）。
