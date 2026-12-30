# v0.5.50 发布与 desktop 安装核对

- 功能与修复：`docs/validation/task-comment-title-fix-2026-12-30/REPORT.md`（标题桥漏 `task-comment`）。
- 同轮前置改动：`docs/validation/task-comment-reply-slim-2026-12-30/REPORT.md`（`reply_to_commentId` 参数、移除 review 独立续派 UI）。
- 实现提交：`963717204908c21a618ba1936dd7f364bf228579`（`fix(commander): 任务评论通知标题走 task-comment 预览桥 — v0.5.50`），已 push `origin/master`。
- annotated tag：`v0.5.50`（tag object `0598245d6081bed94ee415aa18186fb2e9f63446` → `9637172…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.50>（`isDraft=false`、`isPrerelease=false`）。

## 资产与校验

- `dsh-commander-0.5.50-release.tgz` — `c89a485a61a43c9ab0834e66ab36c9f75fcd083f6e1b09c47f7920efbffcd606`（3,251,679 B；解包确认 `version=0.5.50` 且无 `scripts.prepare`）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
- `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- 远端下载复算与 GitHub Release digest 一致：`evidence/download-sha256.txt`、`evidence/gh-release-view.json`、`evidence/assets-sha256.txt`。

## desktop profile 安装

- 旧版 0.5.48 备份到 `/tmp/dsh-commander-before-release-0.5.50/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：changed=true、warnings=[]、application=`applied`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.50/dsh-commander-0.5.50-release.tgz`：enabled=true、changed=true、version=0.5.50、warnings=[]、application=`restart-required`、restartReason=`unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`、`evidence/install-sha256.txt`）：desktop `dsh-commander@0.5.50`、无 `scripts.prepare`、profile 依赖指向 v0.5.50 release tarball；安装目录与仓库构建逐项 SHA 一致：host `e26494b3…f9288` / client `d27490c6…9647` / window `f454cbec…6f12` / native `ad975b38…7e05`。
- **未自动重启 DSH**：安装返回 `restart-required`，请用户手动完全退出并重开 DSH 生效。

## 版本关系与验证摘要

- v0.5.49：参数收口 + review 独立续派 UI 移除；已发布但未安装 desktop。
- v0.5.50：在 v0.5.49 基础上加入评论通知标题修复；最终发布并安装 desktop。
- typecheck PASS；全量单测/集成/client **1456/1456 PASS**；build/build:native/verify-bundle PASS；全量客户端 harness **35 脚本 / 2392 checks PASS**。
- 未在 live DSH 重启后做人工点击走查；标题修复通过单测 + 真实 bundle harness 验证。
