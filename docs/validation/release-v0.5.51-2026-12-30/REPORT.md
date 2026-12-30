# v0.5.51 发布与 desktop 安装核对

- 功能：`docs/validation/dispatch-confirm-next-step-2026-12-30/REPORT.md`（指挥官 running 时 `[dispatch-confirm]` 走 next-step inbox；契约 `docs/architecture/dispatch-confirm-next-step-contract-patch.md`）。
- 实现提交：`f28b21fed73b2ac1e5ead3980b6a8bce44c6b1e1`（`fix(commander): 运行中派发确认上下文改走 next-step inbox — v0.5.51`），已 push `origin/master`。
- annotated tag：`v0.5.51`（tag object `dd02fb5561079512b6520be7737db8f8f1fef9f7` → `f28b21f…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.51>（`isDraft=false`、`isPrerelease=false`）。

## 资产与校验

- `dsh-commander-0.5.51-release.tgz` — `a49d2c1b2bbf5ffb40a4626be204fec736d5a6102a39e658101309f4f358c6db`（3,354,313 B；解包确认 `version=0.5.51` 且无 `scripts.prepare`）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
- `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- 远端下载复算与 GitHub Release digest 一致：`evidence/download-sha256.txt`、`evidence/gh-release-view.json`、`evidence/assets-sha256.txt`。

## desktop profile 安装

- 旧版 0.5.50 备份到 `/tmp/dsh-commander-before-release-0.5.51/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：changed=true、warnings=[]、application=`applied`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.51/dsh-commander-0.5.51-release.tgz`：**首次因 GitHub 网络 `ECONNRESET` 失败**（`kind=network`、未改 profile 依赖）；重试成功：enabled=true、changed=true、version=0.5.51、warnings=[]、application=`restart-required`、restartReason=`unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`、`evidence/install-sha256.txt`）：desktop `dsh-commander@0.5.51`、无 `scripts.prepare`、profile 依赖指向 v0.5.51 release tarball；安装目录与仓库构建逐项 SHA/cmp 一致：host `deliver.js` `92505e2d…b5063` / `handlers.js` `0eb1ce37…c6a6` / client `d27490c6…9647` / window `f454cbec…6f12` / native `ad975b38…7e05`；安装的 `deliver.js` 含 `steerWhileRunning`。
- 只读预检 `bash tools/dev/install-live-m0.sh`：`RESULT: PASS（预检通过，未写 live profile）`；`live lib 文件与 repo 一致（113 个 .js）`。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`），请用户手动完全退出并重开 DSH 生效。

## 版本关系与验证摘要

- v0.5.50：任务评论通知标题修复；已发布并安装 desktop。
- v0.5.51：在 v0.5.50 基础上增加「运行中派发确认上下文 next-step 注入」；最终发布并安装 desktop。
- typecheck PASS；全量单测/集成/client **1465/1465 PASS**；build/build:native/verify-bundle PASS；`m1-e2e.mjs` **67/67 PASS**（含新增 S4：running 中注入，`slowTurn=16 doneTurn=16` 同一回合）。
- 未在 live DSH 重启后做人工点击走查；等用户手动重启后可按验收提示实际点一次确认卡验证。
