# v0.4.10 发版与 desktop profile 安装（2026-12-22）

- 任务：为 Timeline 进度条进行中配色/流光改动（commit `e944f99`，task `task_mxyvc8gpd5f129`）发版并安装到当前 desktop profile。
- 版本：`0.4.10`
- 发布提交：`3346e4513845d540904e642b6942ca186fbff489`（`chore: release v0.4.10`，仅 `packages/dsh-commander/package.json` + `CHANGELOG.md`）
- Tag：`v0.4.10`（annotated tag object `d4483f8dabce99bba8cc5e21e43a917649317d83` → `3346e4513845d540904e642b6942ca186fbff489`）
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.4.10
- 确认 `e944f99` 是 `v0.4.10` 的祖先；`git show v0.4.10:packages/dsh-commander/src/client/styles.ts` 含 `--dshc-wtl-active: var(--dsw-alias-brand-primary)`、`dshc-wtl-active-flow` 与 reduced-motion 规则。

## 1. 发版前校验与构建

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | 1214/1214 PASS |
| `pnpm --filter dsh-commander build` | PASS |
| `pnpm --filter dsh-commander build:native` | PASS |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，无 bundled React，1,102,559 bytes |

三产物 SHA256（仓库构建 = Release tarball 内 = desktop profile 安装副本）：

- `lib/client.js`：`892efbd575c9dac8e8b339fb4efec866f4130b73e80cfd730f06d499144b699f`
- `lib/window.js`：`523a1288532b312502832ced3db21f5e8234bbae8818390fe10fc70513ad2ec7`
- `native/dist/darwin-arm64/dsh-commander-shell`：`07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`

## 2. Release 三资产

- `dsh-commander-0.4.10-release.tgz`：3,012,069 bytes，110 files，`scripts.prepare` 已移除，SHA256 `8b42ef1ae4d46e0666ab07640dad03d6652086e7bfefbd01ddbf8d58065ab11c`。
- `dsh-commander-shell-darwin-arm64`：5,799,664 bytes，SHA256 `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`。
- `dsh-commander-shell-darwin-arm64.sha256`：内容为上述 shell 的 SHA256 + 文件名。

`gh release create v0.4.10 ...` 成功；`gh release download v0.4.10` 回下载后 tarball 与 shell 的 SHA256 均与上传前一致；`gh release view` 显示三个资产齐全且非 draft。

## 3. desktop profile 安装

- 安装前：`~/.dsh/profiles/desktop/node_modules/dsh-commander` 版本 `0.4.9`；profile `package.json` 与 `pnpm-lock.yaml` 指向 `v0.4.9` 的 Release URL。旧包已备份到 `/tmp/dsh-commander-before-0.4.10-20261222-235847/dsh-commander`。
- 按仓库发布约定执行：`plugin_manager remove_bundle dsh-commander` → `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.10/dsh-commander-0.4.10-release.tgz`。
- 安装结果：成功，版本 `0.4.10`；`application: "restart-required"`、`restartReason: "unmanaged-plugin"`、`nextStep: "Tell the user to restart DSH to apply this change..."`。未自动重启 DSH、未创建定时任务、未杀 DSH 进程。
- 安装后：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`name: dsh-commander`，`version: 0.4.10`，无 `scripts.prepare`。
  - profile `package.json`：`dsh-commander` 依赖 URL 已变为 `.../v0.4.10/dsh-commander-0.4.10-release.tgz`。
  - profile `pnpm-lock.yaml`：specifier、version 与包 resolution 均为 `v0.4.10` tarball（integrity `sha512-bMa/F20t9wlk6mDsz4Cg1XXLEmNH+kkplq0nlxMFrC2EOIdKLG0QprQsLrB6h0wEMuDakB9lQLIjKlJyrfatNQ==`）。
  - 三产物 SHA256 与仓库构建逐项一致（见上表）。
  - 安装副本 `lib/client.js` 同时包含新版 `--dsw-alias-brand-primary` 与 `dshc-wtl-active-flow` 样式。

## 4. 生效方式

安装流程返回 `restart-required`，因此按仓库约定不自动重启，由用户决定重启 DSH 的时机；重启后硬刷新页面即可加载新 Client 样式。本次改动只涉及既有 Client 文件，未改 Host / `inject` / `lib/` 文件集合，若当前窗口仍显示旧样式可先硬刷新页面。完整变更见 `docs/validation/timeline-active-motion-2026-12-22/REPORT.md` 与 `CHANGELOG.md` §0.4.10。
