# v0.4.7 发版记录（外壳浮窗 unauthorized 修复）· 2026-12-21

- 范围：功能提交 → `chore: release v0.4.7` → 全量验证 → 构建 Release tarball / 资产 → push master 与 tag → GitHub Release。
- 结论：**发版与推送完成**；版本 `0.4.7`，tag `v0.4.7`，GitHub Release 已创建（非 draft / 非 prerelease）；按硬边界**未安装到当前 desktop profile、未改当前 DSH 安装 / `~/.dsh`**。
- 关联任务：`task_mxw2r3wfe7da42`；修复详情、根因与隔离 rc3 证据见 `docs/validation/commander-window-unauthorized-2026-12-21/REPORT.md`。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.4.6` → **`0.4.7`**（patch） |
| 功能提交 | `ad144df18ca4b0b63dd1ad97a2fc4cc676fa819f` `fix: 适配 DSH 0.3 路由鉴权并修复壳窗 unauthorized（task_mxw2r3wfe7da42）` |
| 发版提交 | `8904b6a2f1489099c92183a06951a01f76237763` `chore: release v0.4.7`（`packages/dsh-commander/package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.7`（annotated，对象 `776d181632edd6b53284af551a6efaa2dc0223ef`，指向 `8904b6a2f1489099c92183a06951a01f76237763`） |
| 分支 | `master`（`fc02cef..8904b6a` 已推送） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.7 |
| 未提交 | 仓库原有未跟踪 `prototype/project-dimension/` 保持原样 |

## 2. 本轮改动摘要

- Host：`src/host/api/server.ts` 新增 `commanderWindowRouteAuth(windowToken)`；`/commander` 前缀注册传 `auth` 选择器，仅对有效 commander 壳窗凭据（窗口页 query、`commander_window` cookie、`X-Commander-Window-Token` 头）返回 `anonymous`，其余继续 `required`；`src/host/index.ts` 传入 `windowPage.token`。
- 类型/测试：`src/host/dsh-types.ts` 补 WebServer auth 本地类型；`tests/fakes/fakes.ts` 记录 `auth`；新增 `tests/unit/commander-route-auth.test.ts`（2 条）。
- 文档：契约 `docs/architecture/implementation-plan.md`、`docs/architecture/native-shell-contract.md`、`docs/HANDOVER.md`、`AGENTS.md`、`CHANGELOG.md` 与主验证报告。
- Client、window bundle 与原生壳二进制未改；保持未提交原有 `prototype/project-dimension/`。

## 3. 质量门禁（v0.4.7）

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1191/1191 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `pnpm --filter dsh-commander build:native` | PASS |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，`sizeBytes=1060261` |
| DSH 0.3.0-rc3 隔离 profile（v0.4.7 release tarball） | 10/10 路由鉴权/SSE 用例 PASS；真实原生壳球窗/面板截图正常，无 `unauthorized`（未触碰 desktop profile / DSH 安装 / `~/.dsh`） |

构建产物 SHA-256：

```text
38a76efc0b431790aba9b4474fcf8618be0a483fe6433516d0351fafc7fb6f5e  lib/host/index.js
d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e  lib/host/api/server.js
a947d4b62704e10b5c637506e0fe18cec0ec39d20d3af30ead362d07b139a0d5  lib/client.js
9cf931e2379aff06fde9d3e50bdee4acc3ad2b96762dbcb157e3e338d2b4c22d  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

## 4. Release 资产

| 资产 | 大小 | SHA-256 |
|---|---:|---|
| `dsh-commander-0.4.7-release.tgz` | 2,992,552 | `67c5ceec0b785044e42148c98932cf213e876c36ffb86178cdc8406cc9dd8c90` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | — |

- tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；`package.json` 版本 `0.4.7`、无 `scripts.prepare`，含修复后的 `lib/host/api/server.js` 与 `lib/host/index.js`。
- GitHub Release 三项资产已核对，`isDraft=false`、`isPrerelease=false`；回下载 tarball 的 SHA-256 与本地一致，回下载 shell `.sha256` 指向 `07ac…aed0`。
- 推送后远端 `master` 与 `v0.4.7^{}` 均指向 `8904b6a2f1489099c92183a06951a01f76237763`。

## 5. 边界与后续

- 未安装到当前 desktop profile；未修改当前 DSH 安装、`~/.dsh` 或其他插件仓库。
- 当前 live 仍是 0.4.6，需用户按主报告步骤安装 `v0.4.7` Release 预构建 tarball 并**手动重启 DSH** 后完成 live 验收；Host 改动仅刷新页面不够。
