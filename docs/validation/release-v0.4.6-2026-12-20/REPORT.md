# v0.4.6 发版记录（已删除工作区残留修复）· 2026-12-20

- 范围：功能提交 → `chore: release v0.4.6` → 全量验证 → 构建 Release tarball / 资产 → push master 与 tag → GitHub Release。
- 结论：**发版与推送完成**；版本 `0.4.6`，tag `v0.4.6`，GitHub Release 已创建（非 draft / 非 prerelease）；按硬边界**未安装到当前 desktop profile、未改当前 DSH 安装/`~/.dsh`**。
- 关联任务：`task_mxumas9y293a3c`；修复详情与隔离 rc3 回归见 `docs/validation/deleted-workspace-config-2026-12-20/REPORT.md`。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.4.5` → **`0.4.6`**（patch） |
| 功能提交 | `744994b` `fix: 删除工作区后指挥官配置不再残留并保存报 unknown_workspace（task_mxumas9y293a3c）` |
| 发版提交 | `6a8c6525f77f4ddb0ac6954a919fc3d444682882` `chore: release v0.4.6`（`packages/dsh-commander/package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.6`（annotated，对象 `64d96c165bfaf6928c223147ca57a49ead56d6b7`，指向 `6a8c6525f77f4ddb0ac6954a919fc3d444682882`） |
| 分支 | `master`（`f1371e7..6a8c652` 已推送） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.6 |
| 未提交 | 仓库原有未跟踪 `prototype/project-dimension/` 保持原样 |

## 2. 本轮改动摘要

- Host：新增 `src/host/workspace-registry.ts`（`listRegisteredWorkspaces`）；`buildWorkspaceViews` / `collectWorkspaceDirectory` / `collectWorkspaces` 以 DSH 工作区注册表为权威（仅 registry 不可用时回退存储）；`PUT /commander/workspaces` 忽略旧草案中已删除的残留工作区并随整体替换清掉残留，正常注册工作区照常保存，从未注册 id 仍 `unknown_workspace`。
- Client：`SettingsSection` 在 `state.workspaces` 更新与保存前剔除已不在当前列表的工作区草稿。
- 测试/文档：新增 `tests/integration/deleted-workspace.test.ts`（5 条）与 `tests/client/settings-v4.test.ts` 源码约束用例；更新契约 `docs/architecture/m0-contract-patch.md`、`CHANGELOG.md`、`README.md`、`AGENTS.md` 与验证报告。
- 保持未提交：仓库原有未跟踪 `prototype/project-dimension/`。

## 3. 质量门禁（发版提交上）

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1189/1189 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，sizeBytes 1060261 |
| client smoke harness | 58/58 PASS |
| client settings-v4 harness | 47/47 PASS |
| client 全量 harness | 仅既有 `interact.mjs` 273/274（`current-round session row shows workspace and session title`，HEAD 副本同样失败，非本次改动引入）；其余脚本 PASS |
| DSH 0.3.0-rc3 隔离 profile 回归 | PASS（`workspace/delete` RPC → 配置列表不再出现 → 含已删除工作区旧草案保存 200 → 正常 workspace 保存生效；见 `docs/validation/deleted-workspace-config-2026-12-20/rc3-isolated-regression.json`） |

构建产物 SHA-256：

```text
01158c65f5256e29e0b03f19b41ddd7bfb49c16ee6e683d742521d267e994871  lib/host/index.js
862e558a49e1fc385988fb57d034101f1927ac679831cda3a2dfafc222cc16f1  lib/host/workspace-registry.js
a947d4b62704e10b5c637506e0fe18cec0ec39d20d3af30ead362d07b139a0d5  lib/client.js
9cf931e2379aff06fde9d3e50bdee4acc3ad2b96762dbcb157e3e338d2b4c22d  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

## 4. Release 资产

| 资产 | 大小 | SHA-256 |
|---|---:|---|
| `dsh-commander-0.4.6-release.tgz`（GitHub 资产名 `dsh-commander-0.4.6.tgz`） | 3,094,630 | `846ae70d129e4762b131751f8d61cd0ef1a47afcd4a8bfc28b3b52906e3395d6` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | — |

- tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；109 个文件，`package.json` 版本 `0.4.6`、`engines.dsh: >=0.2.0-rc.2 <0.4.0`、无 `scripts.prepare`；含 `lib/host/workspace-registry.js` 与修复后 `lib/client.js`。
- GitHub Release 资产 3 项已核对，`isDraft=false`、`isPrerelease=false`；回下载校验 tarball SHA 一致。

## 5. 边界与后续

- 未安装到当前 desktop profile；未修改当前 DSH 安装、`~/.dsh` 或其他插件仓库。
- 后续：由 agent-workspace 在 macmini 真机复验（task_mxumk6jk3f489a），本插件安装模板见 `AGENTS.md`。
