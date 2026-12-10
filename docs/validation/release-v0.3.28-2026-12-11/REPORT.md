# v0.3.28 发版、安装与四项改动验收（2026-12-11）

> 发布内容：工作区筛选多选、人操作状态静默注入、依赖门禁行内切换（含默认档位）、运行中工作会话 steering。
> 基线：`efefedf`（v0.3.27）。本轮只合并这四个任务的工作树改动，未改无关代码、未动任务数据。
> 结论：**构建/测试/安装全部完成；四项功能用「本次 Release 塔包安装出的 0.3.28」在隔离 DSH 实例中逐项验证通过。**live Desktop 的 Host 进程仍是旧代码，按仓库规则未自动重启，重启后的手工走查见 §6。

---

## 1. 发版

| 项 | 值 |
|---|---|
| 功能提交 | `8b7f7f6`（107 文件，+8468/−937；含四项代码、测试、契约/验收文档） |
| 发布提交 | `727aaf3` `chore: release v0.3.28`（只改 `packages/dsh-commander/package.json` 的 `version`） |
| Tag | annotated `v0.3.28`，tag object `c5db1d278a9ca59aa7f4ccac845a10475a347917` → commit `727aaf3aed649432abd8a714584e3c6acb8b559d` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.28 |
| 资产 | `dsh-commander-0.3.28-release.tgz`（3,035,119）/ `dsh-commander-shell-darwin-arm64`（5,799,664）/ `.sha256`（99），均 `uploaded` |
| 塔包 SHA-256 | `d386b1f62743111e09b2d05653e91e55fd6c0f9b656b0943d3cfe12fe0f7f0c3` |
| native shell SHA-256 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`（与 v0.3.27 相同，本轮未改 Rust） |
| 推送 | `efefedf..727aaf3 master -> master`、`v0.3.28 -> v0.3.28` |

塔包核对：`npm pack --ignore-scripts` → 解包删 `scripts.prepare` → 重打；**92 个文件**，`version=0.3.28`，无 `scripts.prepare`、无 `tests/artifacts`；包内 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、`lib/host/tasks/status-notices.js`、`lib/host/tasks/steering.js`、native shell 与仓库构建逐字节一致（6/6 OK）。从 Release 回下载的 tgz 与本地 `cmp` 一致。

### 1.1 构建产物

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `bd30c7d81041e8aed6c9cc2f36ace88251fa43bb6a2d121474f1e59b3015b6fd` |
| `lib/window.js` | `45d55a0e8fc96c1a6fa7d10663ab37c47bc08552b04c005936a67a17c7a439aa` |
| `lib/host/index.js` | `3b9891f01c19acdd584a8605beb0e6112e31eda75391b4a92d94f7f994a731c6` |

## 2. 构建前检查（四项共存）

| 检查 | 结果 |
|---|---|
| 四项改动均在 `packages/dsh-commander` 工作树 | PASS：新增 `status-notices.ts` / `steering.ts`、删除 `DependencyGatePopover.tsx`、Client/Host 共享文件（`index.ts`、`tools/index.ts`、`BoardPage.tsx` 等）为预期集成点 |
| `pnpm --filter dsh-commander typecheck` | PASS（Host + Client tsc） |
| `pnpm --filter dsh-commander test` | **1034/1034 PASS，0 FAIL** |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| 全量 client harness | PASS（`run-harness.mjs` 全部脚本，含 `board-dependency-gate` / `board-keyword-hide` / `settings-v4` / `board-panel`） |
| `node tests/e2e/m23-e2e.mjs` | **32/32 PASS，0 FAIL，2 INFO** |
| `node tests/e2e/r6-e2e.mjs` | **25/25 PASS，0 FAIL**（两个 `agent/pre-step` 监听共存） |

## 3. Desktop 安装

| 项 | 值 |
|---|---|
| 旧包备份 | `/tmp/dsh-commander-before-release-0328-20261211-033958/dsh-commander`（0.3.27；`sha256.txt` 含 4 个产物） |
| 安装 | `plugin_manager remove_bundle dsh-commander`（pnpm 1.2s）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.28/dsh-commander-0.3.28-release.tgz`（pnpm 4.7s） |
| 结果 | `version=0.3.28`，`application=restart-required`，`restartReason=unmanaged-plugin`（**未自动重启**） |
| 安装后核对 | `scripts.prepare` 不存在；`lib/client.js` / `lib/window.js` / `lib/host/index.js` / `lib/host/tasks/status-notices.js` / `lib/host/tasks/steering.js` / native shell 与仓库构建 SHA 逐项一致（6/6） |

## 4. 安装后逐项验证

验证对象是**从 Release 塔包安装出的 0.3.28**（不是仓库源码目录）：Host 侧用隔离 `DSH_HOME` + `dsh plugin add file:<已安装包>` 启动真实 Host；Client 侧直接加载 `~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js`。

### 4.1 静默注入

命令：`node /tmp/dshc-verify-0328/m23-installed.mjs`（m23 e2e 指向已安装包）

结果：**32/32 PASS，0 FAIL，2 INFO**。关键断言：

- `cancel（review→cancelled）` 后 `commanderBusy=false`，**没有立即开启回合**（不触发回复）；
- 下一条面板消息的 turn 首个 `user/message` 出现 `<system-reminder>[task-status] ... review → cancelled</system-reminder>`，`source.kind='commander-task-status'`，`count=1`；
- 同一变更下一轮不重复；accept/archive 与非 running cancel 共用同一 `record` 路径，由单测/集成测试覆盖（`task-status-notices.test.ts`、`status-notices.test.ts`）；
- running 取消的当轮 `followup` 由集成测试 `running cancel 立即触发` 覆盖。

真实 UI 证据：隔离实例中展开该回合「已注入上下文」→「commander-task-status · 看板任务状态变更」，可见 `[task-status] ... review → cancelled / count=1`。

### 4.2 工作区筛选多选

用已安装的 `lib/client.js` 跑关键 harness：

| 脚本 | 结果 | 覆盖 |
|---|---|---|
| `board-keyword-hide.mjs` | **58/58 PASS** | 多选取并集、与关键词 AND、摘要/名单、清空筛选 |
| `board-panel.mjs` | **110/110 PASS** | panel 形态多选、checkbox、键盘、卡片工作区「替换为单个」 |
| `board-density.mjs` | **43/43 PASS** | 多选后密度与顶部摘要不回归 |

另以已安装 bundle 生成 `workspace-multi-open` 夹具并截图：下拉打开、勾选 2 个工作区、触发按钮摘要「2 个工作区」。

### 4.3 依赖门禁

用已安装的 `lib/client.js`：`board-dependency-gate.mjs` **43/43 PASS**、`settings-v4.mjs` **47/47 PASS**。覆盖：

- 单条 = 锁链 icon + 标题 + 两档开关（无彩色圆点、无浮层）；多条「依赖 N · 阻塞 n · 等待 n」折叠/展开；
- 点开关直接 `setDependencyUnlock`（无二次确认，即时生效并持久化）；
- 悬停依赖行只高亮对应入边、其它边压暗；
- 标题行不再渲染右上角依赖胶囊（待报/未读角标保留）；
- 设置页「依赖默认档位」保存 `board.dependencyDefaultMode=report` 并回读；
- Host 侧建卡/`set_dependencies` 按默认档位写 `unlock` 由单测/集成覆盖。

真实 UI 截图：多依赖展开态（3 条、逐条开关、无右上角胶囊）；设置页「依赖默认档位 · 验收后」。

### 4.4 steering

命令：`node /tmp/dshc-verify-0328/steer-e2e.mjs`（真实 Host + stub 模型 + 已安装 0.3.28；worker 真实执行 `bash: sleep 15`）

结果：**18/18 PASS，0 FAIL**。

| 断言 | 证据 |
|---|---|
| 派发后任务 running，工作会话发起长工具 | `tool/call` bash `sleep 15`（seq 17） |
| steer 投递成功 | 工具返回 `Steered: ... requestId=steer-req-1` |
| **当前工具不打断** | `tool/result` 在 15,033ms 后正常完成，无错误；回合正常进 review |
| **下一请求前出现 `[commander-steer]`** | `tool/result` seq 21 → `user/message` seq 25（`source.kind='commander-steer'`）→ `assistant/message` seq 26（step 2） |
| 重复 requestId | 第二次返回 `Already steered: ...`（duplicate，不重复投递） |
| turn/end 后 | `Rejected: not_running — task.status=review, link.status=idle, agent.status=idle` |

真实 UI 截图：工作会话第 2 步展开「执行了命令」后，可见「运行命令：steering 验证：模拟长工具调用」+「上下文注入 · commander-steer · 指挥官补充指令」，且该工具节点显示「已完成，用时 15 秒」。

## 5. 截图

| 文件 | 内容 |
|---|---|
| `screenshots/01-workspace-multi.png` | 工作区多选下拉打开、勾选 2 个、摘要「2 个工作区」 |
| `screenshots/02-dependency-inline.png` | 多依赖展开：3 条逐条开关、缩略计数、无右上角胶囊 |
| `screenshots/03-status-notice.png` | 指挥官真实会话「已注入上下文 · commander-task-status」，正文 `[task-status] review → cancelled` |
| `screenshots/04-steering.png` | 工作会话真实 UI：15s 工具完成后，下一步出现 `commander-steer` 上下文注入 |
| `screenshots/05-settings-dependency-default.png` | 设置页「依赖默认档位 · 验收后」 |

## 6. 生效方式（必须重启 + 硬刷新）

本轮 **Host（`lib/host/index.js`、`lib/host/tasks/status-notices.js`、`lib/host/tasks/steering.js` 等）与 Client 都有改动**。安装是快照式的，当前 DSH 进程仍加载旧的 Host 模块：

1. **退出并重新打开 DeepSeek Harness**（时机由用户决定，Agent 未自动重启）；
2. 打开后按 `Cmd+Shift+R`（macOS）/ `Ctrl+Shift+R` 硬刷新一次，确保 Client bundle 取到 0.3.28；
3. 确认安装版本：`~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` 应为 `0.3.28`。

### 6.1 重启后人工走查步骤

1. **静默注入**：在看板取消一个非运行任务（例如待验收/待运行），**不要**期待立即出现新回复；回到指挥官发一句话，展开该回合「已注入上下文」，应看到 `commander-task-status` 与 `[task-status] taskId: from → to`。取消一个运行中任务，应在本轮立即触发一条 `[task-status]`。
2. **筛选多选**：看板「工作区」下拉勾选 ≥2 个，确认卡片是并集、与优先级/关键词 AND 叠加；触发按钮显示「2 个工作区」，hover 有完整名单；点「清空筛选」后回到「全部工作区」。
3. **依赖门禁**：找一张多依赖卡，点「依赖 N · 阻塞 n · 等待 n」展开，逐条切「验收/报告」应即时写盘且刷新后保持；卡片右上角不再有依赖胶囊；悬停依赖行只高亮对应入边；设置 → 指挥官 → 依赖默认档位改「报告后」保存，新建依赖应按新默认写 `unlock`。
4. **steering**：派发一个会跑一会儿的任务；在指挥官会话中调用 `commander_task_steer`（taskId + instruction + requestId）。确认工作会话当前工具继续跑完（不被取消），下一请求前出现 `[commander-steer]`；同一 requestId 再调一次应返回 duplicate；等回合结束后再调应返回 `not_running`。

### 6.2 回滚到 v0.3.27

```bash
# 推荐：从 v0.3.27 Release 回装
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.27/dsh-commander-0.3.27-release.tgz

# 或从本机备份还原
rm -rf ~/.dsh/profiles/desktop/node_modules/dsh-commander
cp -a /tmp/dsh-commander-before-release-0328-20261211-033958/dsh-commander \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander
```

回滚后同样需要**退出并重开 DSH**；Client 资源再硬刷新一次。

## 7. 边界与遗留

- 未自动重启 DSH；live 页面上的四项手工走查需用户重启后执行。
- 真机验证使用隔离 `DSH_HOME` + stub 模型（`/tmp/dshc-verify-0328/`），未碰用户 live 会话、未改任务数据。
- `tests/artifacts/**` 为脚本生成证据，按要求不入库；报告引用的路径为本地证据。
- 已知限制沿用契约：静默 pending 只存 Host 内存，进程重启会丢未注入项（不落任务数据）。
