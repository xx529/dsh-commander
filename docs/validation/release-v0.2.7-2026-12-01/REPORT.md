# dsh-commander v0.2.7 发布/远端/安装（2026-12-01）

## 1. 发布前核对

- 分支：`master`，发布前领先 `origin/master` 74 个提交；所有代码/验证提交均已在提交中。
- 未提交只有各轮未跟踪设计/验证材料与 `notes/`，未纳入发布。
- 包版本：`0.2.6` → `0.2.7`（仅改 `packages/dsh-commander/package.json`）。
- 远端：`origin https://github.com/xx529/dsh-commander.git`。

## 2. 推送与 tag

- 发布 commit：`0b51ed8fcbbedc354c1775f98c1fafbcb81e126a`（`chore: release v0.2.7`）
- `git push origin master`：`6b7bd5c..0b51ed8 master -> master`
- annotated tag：`v0.2.7`（tag object `45c5a952…`，解引用 `0b51ed8…`）
- `git ls-remote` 校验：
  - `refs/heads/master` → `0b51ed8fcbbedc354c1775f98c1fafbcb81e126a`
  - `refs/tags/v0.2.7^{}` → `0b51ed8fcbbedc354c1775f98c1fafbcb81e126a`
- GitHub Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.7
  - `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）
  - `.sha256`
  - `dsh-commander-0.2.7-release.tgz`（安装包，移除 prepare）

## 3. GitHub 安装过程与回退

1. `github:xx529/dsh-commander#v0.2.7&path:packages/dsh-commander` 首次 pnpm 600s 无输出超时。
2. 批准 prepare 后同样 600s 超时；随后一次明确报 `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED`。
3. 确认 codeload tarball 23s、Release 原生资产 13.5s 可下载/校验后，改用**同一 GitHub Release 的预构建 tarball**：
   `https://github.com/xx529/dsh-commander/releases/download/v0.2.7/dsh-commander-0.2.7-release.tgz`
   安装 25.8s 成功；这是 GitHub Release 安装，不是本地路径。
4. 安装包 tarball SHA：`c616e0b74131f868b04e4ae4d54ba8e44b1d8beff200c192c4de1b9d737dc8c2`

## 4. 安装核对

- 安装版本：`dsh-commander@0.2.7`
- 安装副本与仓库构建一致：
  - `lib/window.js`：`68f1bfe57bc535dc7aef5a51c6d5b66c8084857cd6a6e2788e4c56c59b08cd06`
  - `lib/client.js`：`4535927f60435a30c1843a44b6d297c26d833a13989eb3522b0e1e3ef5b9cf45`
  - native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- `plugin_manager` 结果：`restart-required`（`unmanaged-plugin`）。

## 5. 重启

- 重启作业：`com.dsh.commander.release.restart.20261201`，90s 后执行。
- 日志：`restart-smoke.log`；重启后健康检查/SSE/截图由脚本落盘。
- 影响：会短暂关闭当前 DSH 窗口；重启后使用 0.2.7。

## 6. 回滚

- 旧安装包：`/tmp/dsh-commander-before-release-20261201-231646/dsh-commander`
- 重装旧包：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/tmp/dsh-commander-before-release-20261201-231646/dsh-commander` → 重启。
- 或安装旧 tag `v0.2.6`（若需 GitHub 路径）。
- 不推回滚 tag；本发布未做 P1。
