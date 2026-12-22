# v0.4.11 发版与 desktop profile 安装（2026-12-23）

> 任务：`task_mxyvzodk4b1a34`（P0-1/P0-2 attach 读取优化）；版本：`0.4.11`
> 发布提交：`a2940953d05ea9817fb222cdd7a8f6c4350d718a`（`chore: release v0.4.11`，仅 `packages/dsh-commander/package.json` + `CHANGELOG.md`）
> Tag：`v0.4.11`（annotated tag object `f00620b6fd16b102a38ca4e3cdf11b966a7793b2` → `a2940953d05ea9817fb222cdd7a8f6c4350d718a`）
> Release：https://github.com/xx529/dsh-commander/releases/tag/v0.4.11

## 1. 发布前校验与构建

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **1221/1221 PASS**（duration 13839ms） |
| `pnpm --filter dsh-commander build` | PASS（host + client.js + window.js） |
| `pnpm --filter dsh-commander build:native` | PASS（release，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，无 bundled React，1,102,559 bytes |

三产物 SHA256（仓库构建 = Release tarball 内 = desktop profile 安装副本）：

- `lib/client.js`：`892efbd575c9dac8e8b339fb4efec866f4130b73e80cfd730f06d499144b699f`
- `lib/window.js`：`523a1288532b312502832ced3db21f5e8234bbae8818390fe10fc70513ad2ec7`
- `native/dist/darwin-arm64/dsh-commander-shell`：`07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`

（三产物与 v0.4.10 相同：本次优化只改 Host 代码，未改 Client/Window/原生壳。）

## 2. Release 三资产

- `dsh-commander-0.4.11-release.tgz`：3,013,244 bytes，110 files，`scripts.prepare` 已移除，SHA256 `c20185c771b95422ca2d10f88d24a564e88a4c3617830f7551220929c88c0eb5`。
- `dsh-commander-shell-darwin-arm64`：5,799,664 bytes，SHA256 `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`。
- `dsh-commander-shell-darwin-arm64.sha256`：99 bytes，内容为 shell SHA256 + 文件名。

- `gh release create v0.4.11 ...` 成功；`gh release view`：`isDraft=false`、`isPrerelease=false`、三资产齐全。
- 从 Release 回下载：tarball 与 shell 的本地 `cmp` 一致，SHA256 与上传前一致。
- tag 树内包版本 `0.4.11`、无 `scripts.prepare`；tarball 内 110 文件；解包后 `lib/host/session/session-records.js` 含 `getProjectionsFromCache`、`session-content.js` 含 `preferPersistenceHandle`。
- 远端核对：`master` 与 `v0.4.11^{}` 均指向 `a2940953d05ea9817fb222cdd7a8f6c4350d718a`；tag 对象 `f00620b6fd16b102a38ca4e3cdf11b966a7793b2`。

## 3. desktop profile 安装

- 安装前：`~/.dsh/profiles/desktop/node_modules/dsh-commander` 版本 `0.4.10`；profile `package.json` 与 `pnpm-lock.yaml` 指向 v0.4.10 Release URL。
- 旧包备份：`/tmp/dsh-commander-before-0.4.11-20261223-001206/dsh-commander`。
- 安装动作：`plugin_manager remove_bundle dsh-commander` → `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.11/dsh-commander-0.4.11-release.tgz`。
- 安装结果：`changed: true`、`enabled: true`、安装版本 `0.4.11`；`application: "restart-required"`、`restartReason: "unmanaged-plugin"`、`nextStep: "Tell the user to restart DSH to apply this change..."`。
- 安装后核验：
  - 安装包 `package.json`：`name: dsh-commander`、`version: 0.4.11`、无 `scripts.prepare`。
  - profile `package.json`：`dsh-commander` 依赖 URL 指向 `.../v0.4.11/dsh-commander-0.4.11-release.tgz`。
  - profile `pnpm-lock.yaml`：specifier、version、tarball 与 resolution 均为 v0.4.11；integrity `sha512-5iLmtLtOOju5JmifX+gWGFgNNSKB1h5/MNWIP6IsL9zZA7NJitsXj+0/rKfoy0SXR283THtPeF20gYxQX5JIMQ==`。
  - 安装副本三产物 SHA256 与上表逐项一致。
  - 安装副本 `lib/host/session/session-records.js` 含 `getProjectionsFromCache` / `lastPromptAt`，`lib/host/session/session-content.js` 含 `preferPersistenceHandle`，确认 P0-1/P0-2 Host 代码已落盘到安装副本。

## 4. 生效方式与验证方法

安装流程返回 `restart-required`，本轮未自动重启 DSH、未排定时任务、未杀 DSH 进程。需用户手动重启 DSH 使新 Host 代码生效；当前桌面会话不受中断。

重启后验证：

1. `node -p "require(process.env.HOME + '/.dsh/profiles/desktop/node_modules/dsh-commander/package.json').version"` 应为 `0.4.11`。
2. 在 DSH 中做一次显式 attach 派发，观察 `[commander] session-read scoped ...` 日志应新出现 `titleCached=<非零>` 且 `titleMissing` 仅为少数空标题；派发耗时应明显低于旧 attach 长尾。
3. 或在重启后的 DSH 会话中确认 Host 已加载新代码；若发现工具域未加载或行为异常，先重启 DSH 再测。

## 5. 边界

- 只改 `dsh-commander` 仓并安装到本机 `desktop` profile；未动其他插件、未改 DSH 安装。
- 未修改 `~/.dsh` 中除 desktop profile 插件安装/锁文件之外的内容；未启动、重启或终止任何 DSH 进程。
- 完整 P0-1/P0-2 实现、测试与隔离基准见 `docs/validation/dispatch-projection-cache-2026-12-22/REPORT.md`。
