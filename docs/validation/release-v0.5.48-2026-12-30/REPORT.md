# v0.5.48 发布与 desktop 安装核对

- 功能实现与验证：`docs/validation/task-comments-2026-12-30/REPORT.md`。
- 实现提交：`63e268a51ba5be003f4a53b4a9999d51c2eb1e3f`（`feat(commander): 任务卡通用评论与 commander_comment_reply — v0.5.48`），已 push `origin/master`。
- annotated tag：`v0.5.48`（tag object `6807b5e6cf0e1f9256765097b7c3cfe282f049ae` → `63e268a…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.48>（`isDraft=false`、`isPrerelease=false`）。

## 资产与校验

- `dsh-commander-0.5.48-release.tgz` — `080903b7e5a513da94a523e5b3ac1ee5ad85171a3313cab9999ad9f49b668031`（3,252,066 B；解包确认 `version=0.5.48` 且无 `scripts.prepare`）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
- `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- 远端下载复算与 GitHub Release digest 一致：`evidence/download-sha256.txt`、`evidence/gh-release-view.json`、`evidence/assets-sha256.txt`。

## desktop profile 安装

- 旧版 0.5.47 备份到 `/tmp/dsh-commander-before-release-0.5.48/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：changed=true、warnings=[]、application=`restart-required`、restartReason=`unmanaged-plugin`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.48/dsh-commander-0.5.48-release.tgz`：enabled=true、changed=true、version=0.5.48、warnings=[]、application=`restart-required`、restartReason=`unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`、`evidence/install-sha256.txt`）：desktop `dsh-commander@0.5.48`、无 `scripts.prepare`、profile 依赖指向 v0.5.48 release tarball；安装目录与仓库构建逐项 SHA 一致：host `e26494b3…f9288` / client `7c1f2826…449f` / window `106c0f6b…36c` / native `ad975b38…7e05`。
- **未自动重启 DSH**：安装返回 `restart-required`，请用户手动完全退出并重开 DSH 生效。

## 验证摘要

- typecheck PASS；全量单测/集成/client **1454/1454 PASS**；build PASS；verify-bundle PASS；build:native PASS。
- 全量客户端 harness **35 脚本 PASS**（2408 checks）。
- 未在 live DSH 做重启后人工点击走查；证据来自单测、集成、客户端 harness 与生产构建。
- 未覆盖项：未实现 comment-turn Host 硬门禁；模型被评论唤醒后自行调用其他工具仍是软约束，dispatch 仍须人工确认。
