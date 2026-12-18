# v0.4.4 发版与 Desktop 安装校验 · 2026-12-18

- 任务：`task_mxsw4d0ib34ca6`（修复有受阻任务时浮球仍显示黄色 1 标识）
- 范围：提交浮球角标修复 → 全量验证 → 升版本/CHANGELOG → 构建 Release tarball → push master / tag `v0.4.4` / GitHub Release → 安装到 desktop profile → 版本、产物与 profile 校验
- 结论：**发布与安装完成**；desktop profile 安装版本 `0.4.4`，四份产物 SHA 与仓库构建逐项一致；`plugin_manager` 返回 `application=restart-required`（`restartReason=unmanaged-plugin`），未自动重启 DSH；`prototype/project-dimension/` 未提交、未打包。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.4.3` → **`0.4.4`**（patch：浮球角标修复） |
| 功能提交 | `42e751a` fix(client): 浮球角标不再计入受阻任务（task_mxsw4d0ib34ca6） |
| 发版提交 | `25bddde` chore: release v0.4.4（`packages/dsh-commander/package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.4`（annotated，对象 `14b55a5ee93d7e6909c67a76a0cf1b5d7efb5b2c`，指向 `25bddde`） |
| 分支 | 仓库实际默认分支为 `master`（无 `main` 分支）；push 时 `master` = `25bddde`，已推送 |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.4 （非 draft / 非 prerelease） |

## 2. 修复内容

- `packages/dsh-commander/src/client/approval.ts`：`deriveBallBadge()` 只返回派发确认与审批两类可操作待处理角标，`review`/`blocked` 不再计入浮球角标；仅受阻任务时原生球 `.dshcn-badge` 与页内球 `.dshc-ball-badge` 均不渲染。
- `packages/dsh-commander/tests/client/approval.test.ts`：覆盖 blocked-only、review+blocked、缺 counts 按 tasks 兜底，以及 approval/dispatch 优先级不受影响。
- `packages/dsh-commander/tests/client/harness/window-ball.mjs`：新增 blocked-only 快照断言 `.dshcn-badge === null`。
- 未改动 `deriveCommanderBadge()` / `deriveBadgeHints()`、看板计数与悬停胶囊。

## 3. 工作区核对

- 提交前工作区仅包含三份修复改动与未跟踪的 `prototype/project-dimension/`；后者保持原样未提交、未打包。
- 未触碰其它插件或无关文件。

## 4. 质量门禁

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1177/1177 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `pnpm --filter dsh-commander build:native` | PASS |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，sizeBytes 1059435 |

## 5. 构建产物 SHA（安装校验基准）

```text
de6e00597ed821913d05f4560431253974b82b908bd84fa42ad9db8e65c8c388  lib/host/index.js
cf6b8c8b013dcc37f11d94bab00c34df7c50459b6495f556f133b7083f52d0c8  lib/client.js
04d9bb97a994c9840a3629524ba69b1c326098abd5fa435f4939a23a25e7a8f4  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- 与 v0.4.3 相比：`lib/client.js`、`lib/window.js` 更新；Host 与原生壳 SHA 不变。

## 6. Release 资产

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.4.4-release.tgz` | 3,092,655 | `5403d49ea9d368aca5a7641e561a2e48d3c6691b9e0617688e2e844a42ed1adb` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | — |

- tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；共 **108 个文件**，`package.json` 版本 `0.4.4`、无 `scripts.prepare`。
- 首次上传误用了 `dsh-commander-0.4.4.tgz` 文件名（插件管理器按约定 URL 下载 404）；已重传为 `dsh-commander-0.4.4-release.tgz` 并删除错误资产，随后安装成功。

## 7. 安装到当前 desktop profile

- 备份：`/tmp/dsh-commander-before-release-044-20261218-211236/`（旧 `dsh-commander/` 0.4.3、`profile-package.json`、`profile-pnpm-lock.yaml`）
- 卸载：`plugin_manager remove_bundle dsh-commander` → `changed=true`、`application=applied`
- 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.4/dsh-commander-0.4.4-release.tgz`
  - 结果：`enabled=true`、`changed=true`、`version=0.4.4`、`application=restart-required`
  - `restartReason=unmanaged-plugin`；`nextStep` 提示用户重启 DSH 以应用变更
  - pnpm：`+ dsh-commander 0.4.4`（41.6s）
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`

校验 1｜profile 依赖与锁文件：

- `~/.dsh/profiles/desktop/package.json`：`"dsh-commander": "https://github.com/xx529/dsh-commander/releases/download/v0.4.4/dsh-commander-0.4.4-release.tgz"`
- `~/.dsh/profiles/desktop/pnpm-lock.yaml`：specifier/tarball 指向 v0.4.4 release URL，version `0.4.4`
- `plugin_manager list_bundles`：`dsh-commander` `version=0.4.4`、`enabled=true`、`installed=true`，source 为 v0.4.4 release URL

校验 2｜版本与产物：

```text
dsh-commander 0.4.4  (no scripts.prepare)

MATCH  lib/host/index.js                             de6e0059…
MATCH  lib/client.js                                 cf6b8c8b…
MATCH  lib/window.js                                 04d9bb97…
MATCH  native/dist/darwin-arm64/dsh-commander-shell  07ac6104…
```

校验 3｜live 只读检查：

- `GET http://127.0.0.1:50611/commander/health` → 200，`ok=true`、`panel=present`、`binding=bound`、`nativeShell=running`
- 观察到插件重新 apply 信号（`timeline.applyStartedAt` 更新为 `1797599739528`），但 `plugin_manager` 仍返回 `application=restart-required`；按仓库规则**不自动重启 DSH**，由用户选择时机手动重启。本轮为 Client 半修复（`lib/client.js` / `lib/window.js` 已安装）：重启 DSH 后对页面硬刷新（`Cmd+Shift+R`）以确保新产物生效。

## 8. SQLite 数据保留

- `~/.dsh/storages/commander/commander.sqlite3` 原地保留（安装前后路径不变，大小 23,650,304）。

## 9. 回滚

- 重新安装 v0.4.3 Release（`https://github.com/xx529/dsh-commander/releases/download/v0.4.3/dsh-commander-0.4.3-release.tgz`）或恢复本地备份 `/tmp/dsh-commander-before-release-044-20261218-211236/dsh-commander`。
