# v0.3.30 发版与 Desktop 安装校验 · 2026-12-11

- 任务：`task_mxixb3gnacebe4`（第 1 轮，发版指挥官）
- 范围：`dsh-commander` 四项修复（证据口径 / 注入预览标题 / 会话预览 / 会话停止对账）整理提交、发版、安装；未改其它插件与 profile 配置，未碰 live 会话数据与任务记录
- 重启：**未重启 DSH/Desktop**，由用户自行重启后验收

## 1. 提交与版本

| 提交 | 内容 |
|---|---|
| `80d6b35` | fix(evidence)：验收项 state 只看 `acceptance[].evidence`，evidence 非字符串报 `invalid_request`，返回 `evidenceGap`，看板解释行 |
| `bdfabf4` | feat(injection)：Host 新增 `session/preview-title.ts` 固化 `source.previewTitle`；Client 新增 `injection-titles.ts` / `injection-title-seat.tsx` |
| `3dbb685` | feat(board)：任务卡「预览会话」→ 只读预览 → 弹层内「打开会话」 |
| `34076de` | fix(tasks)：`recoverTo=running` 守卫 + `host/tasks/session-reconcile.ts` 对账 |
| `d08e824` | chore: release v0.3.30（仅 `package.json`） |

- 版本：**0.3.30**（patch；四项均为向后兼容的行为补充/修复，工具 schema 无破坏性变更，无数据迁移）
- tag：`v0.3.30` → `d08e8241d14d46ba300c529199d8dd8ec6664b1c`
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.3.30

## 2. 门禁（全部在本机仓库跑）

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | 1070/1070 PASS（首跑 1 例偶发失败且无法复现，随后连跑 3 次全量 + 5 次新增用例全绿；未见稳定失败） |
| `pnpm --filter dsh-commander build`（host/client/window） | PASS |
| `pnpm --filter dsh-commander build:native` | PASS（cached 0.73s，5 个既有 warning） |
| client harness（`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules`） | PASS（interact 267/267、injection-titles 9/9、smoke 58/58，全套 28 脚本 PASS） |
| `m23-e2e.mjs` | 32/32 PASS，2 INFO（隔离环境无法稳定造 PendingApproval / 待重启走查） |

## 3. 产物与发布包

| 产物 | SHA256 |
|---|---|
| `lib/client.js` | `e5f65b8e84ac01f0a33de1ea4665bc5e43019fdf42f42d0eb8e1ada82b20297a` |
| `lib/window.js` | `d08b19119d6ca193046a72190b9091104563598c013c980e26c097df84968c12` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`（与 v0.3.29 相同，原生壳未改；`codesign -v` 通过） |

发布包：`dsh-commander-0.3.30-release.tgz`，3,050,479 B，94 files，`scripts.prepare` 已移除。

- SHA256：`4791801faf2b5c336ca5cb0d645e627b54a3bb7e6939092b87c45624bf164539`
- tarball 内 `lib/client.js` / `lib/window.js` / native shell 与仓库构建 SHA 逐项一致
- Release 三资产（tarball / shell / shell.sha256）已回下载并 `cmp` 比对，全部 OK

## 4. 安装与两条校验

- 备份：`/tmp/dsh-commander-before-release-20261211-205624/dsh-commander`（旧版 0.3.29）
- 安装：`plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.30/dsh-commander-0.3.30-release.tgz`
- 返回：`restart-required`（`unmanaged-plugin`），**未重启**

校验 1（版本）：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` → `dsh-commander 0.3.30`

校验 2（四项改动证据，安装副本内 grep）：

| 标识 | 位置 | 命中 |
|---|---|---|
| `evidenceGap` | `lib/host/tools/index.js` | 1 |
| `previewTitle` | `lib/host/session/deliver.js` | 3 |
| `preview-title` | `lib/host/session/preview-title.js` | 文件存在 |
| `injection-title` | `lib/client.js` | 4 |
| `commander.session-preview` | `lib/client.js` | 1 |
| `session-reconcile` | `lib/host/tasks/session-reconcile.js`（存在）+ `lib/host/index.js`（import） | 1 |
| recover 守卫文案 | `lib/host/tools/index.js` | 1 |

安装副本三产物 SHA 与仓库构建逐项一致（见 §3）。

## 5. 回滚

优先装回上一版 Release（Host/Client 都会回到 0.3.29）：

```bash
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.29/dsh-commander-0.3.29-release.tgz
```

离线备份恢复（安装端快照式，需 remove 后再从目录装）：

```bash
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle file:/tmp/dsh-commander-before-release-20261211-205624/dsh-commander
```

回滚后同样需要用户手动重启才生效。

## 6. 重启后验收清单

见本轮对话回复；四条路径与预期现象与本节同源。
