# dsh-commander v0.3.23 发布与 Desktop 安装记录（2026-12-10）

> 任务：`task_mxgw5lu4885566`（high，工作区 `dsh-commander`）。
> 范围：把已合入 master 的两块改动发版并装到线上 Desktop profile——
> ① 关明细时同步收掉依赖档位浮层（附修「浮层内 Esc 连带关闭明细」）；
> ② 看板泳道内按进入状态时间降序排序（Host + Client + 契约补丁）。
> 边界：只发 `dsh-commander`；未改功能、未改历史、未 force push；未自动重启 DSH。

## 1. 范围与提交

发版前核对：`HEAD = origin/master = f182a73`，工作树除既定未跟踪文件外无改动。

本轮从 v0.3.22 报告提交 `d248898` 之后共 **2 个功能提交**，加 1 个发布提交：

| 提交 | 说明 | 改动面 |
|---|---|---|
| `8b6505b` | `fix(client): 关明细时同步收掉依赖档位浮层`；顺带修好「浮层内 Esc 会连带关闭明细」的旧 bug（Client + harness） | 4 文件 |
| `f182a73` | `feat(board): 泳道内按进入状态时间降序排序`——新增 `TaskRecord.statusEnteredAt`、唯一写入口 `transitionTask`、启动时一次性回填存量、API 投影带上新字段、客户端按它排序（Host + Client + 契约补丁） | 22 文件 |
| `176f336` | `chore: release v0.3.23`（只改 `packages/dsh-commander/package.json` 的 `version`） | 1 文件 |

| 项 | 值 |
|---|---|
| 发版前 master | `f182a73d547bf4434778987c38c367a4cbd0239e`（= origin/master） |
| 发布后 master | `176f336c8058688373e605506f2b4b61b78874ce`（fast-forward 推送，未 force） |
| Tag | annotated `v0.3.23`，tag object `7f4e69ac93d8e2a714a6b3a9852adf291de1092e`，指向 `176f336` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.23 |
| 资产 | tgz / native shell / sha256 均 `uploaded` |

**未提交、因此不在本次发布内的文件**（发版前已存在；未擅自提交）：

- `docs/architecture/dependency-backfill-entry-evaluation-2026-12-10.md`
- `docs/architecture/dependency-gate-acceptance-review-2026-12-09.md`、`…-v2-2026-12-09.md`
- `docs/design/dependency-gate-ui-2026-12-09.md`、`docs/design/dependency-gate-ui-2026-12-09/`
- `docs/validation/gate-dual-2026-12-10/`、`gate-mixed-2026-12-10/`、`gate-report2-2026-12-10/`、`gate-smoke-2026-12-09/`、`gate-tier-2026-12-10/`
- `packages/dsh-commander/tests/artifacts/`（harness 生成物，仓库约定不提交）

这些路径均不在 npm 包的 `files` 清单内；塔包 89 个文件，已核对不含它们（`grep` 无命中）。

## 2. 门禁（在 `176f336` 上执行）

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0（host + client tsc） |
| `pnpm --filter dsh-commander test` | **963/963 PASS**，0 fail（`duration_ms 4654.7`） |
| `pnpm --filter dsh-commander build` | exit 0（host tsc + client tsdown/wrap + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release，增量 0.57s，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]`，`sizeBytes:956482` |

说明：本轮发布轮只改 `version`，未重跑 client harness 与 m1r/m23 e2e——按任务给定的发版门禁清单
（typecheck / test / build / build:native / verify-bundle）执行，五项全绿。

## 3. 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/window.js` | 979,994 | `43d70f5aefcb5c0e7f4201ad671e2e25d933616c2ec91e326134d8d89637e42d` |
| `lib/client.js` | 956,482 | `b559fd10b63da67d7164469c2b39b445ceb1d2c1abe7cdf50279823328d2e6de` |
| `lib/host/index.js` | 34,349 | `3548c1bd6e64b4e9757be3c887dc259b42497b8e9e729ecd52e46552c3e6f5b8` |
| native shell（darwin-arm64） | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| Release tgz | 2,999,721 | `13fa1d008aaa840c5edc254fc8f75db7cd2bfeffc34893353964ed880ea33d21` |

> native shell 与 v0.3.22 同 SHA：本轮无 native 改动，`build:native` 为增量重编译，产物字节不变。

本轮实际变更的 Host 文件（安装核对用）：

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `lib/host/tasks/status-entered.js`（新增） | 1,332 | `d00143e1f19d483b819908c1c1c930ef21e4c0a0aeb7b5660e41f62ae50a9d87` |
| `lib/host/tasks/state-machine.js` | 10,751 | `9f67bdfba8a82f9d649768726e2a01746b932090e1814954e445535db6367967` |
| `lib/host/api/state.js` | 15,357 | `6f018ab20f264d4f5a67a55d2365a7a190784485c806b703540100a2ab2aa75e` |
| `lib/host/api/routes/handlers.js` | 53,514 | `27a728c2c679fa904e3c0923cfa9590432c53c4660883aee4637452af4f81c54` |
| `lib/host/schema.js` | 19,398 | `77903d67f5bc32f7195c92d67c50a5c9f124210aa1c0c289a32fe0e2ea476fa7` |
| `lib/host/tools/index.js` | 112,021 | `76fe80a4926b141274683ec2dcdf812e9c132560ae0be8a215f6d28b50abb82d` |

## 4. 塔包核对

- `npm pack --ignore-scripts` → 解包删 `package.json` 的 `scripts.prepare` → 重新打包为 `dsh-commander-0.3.23-release.tgz`；
- **89 个文件**（v0.3.22 为 88；多出 `lib/host/tasks/status-entered.js`）、`version=0.3.23`、`scripts.prepare` 不存在；
- 解包后包内 `lib/window.js`、`lib/client.js`、`lib/host/index.js`、native shell 四个产物与仓库构建 **逐字节 `cmp` 一致**；
- 包内 `lib/host/tasks/status-entered.js` 含 `statusEnteredAt`（6 处）、`state-machine.js`（1 处）、`index.js`（3 处）、`client.js`（2 处），新排序链路已打进产物；
- 包内文件清单不含 §1 所列未跟踪文档与 `tests/artifacts/**`。

## 5. Release 资产校验

```bash
gh release view v0.3.23 -R xx529/dsh-commander --json assets --jq '.assets[] | [.name,.state,.size] | @tsv'
# dsh-commander-0.3.23-release.tgz         uploaded 2999721
# dsh-commander-shell-darwin-arm64         uploaded 5799664
# dsh-commander-shell-darwin-arm64.sha256  uploaded 99

git ls-remote origin 'refs/tags/v0.3.23*'
# 7f4e69ac… refs/tags/v0.3.23
# 176f336c… refs/tags/v0.3.23^{}
git ls-remote origin refs/heads/master   # 176f336c…
```

从 Release 回下载三个资产并逐字节 `cmp`：tgz、native shell、`.sha256` 均与本地**完全一致**；
`shasum -a 256 -c dsh-commander-shell-darwin-arm64.sha256` → `OK`。

## 6. Desktop 安装

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0323-20261210-100401/dsh-commander`（旧 0.3.22） |
| 安装 | `plugin_manager remove_bundle dsh-commander`（747ms）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.23/dsh-commander-0.3.23-release.tgz`（9.6s） |
| 结果 | `version=0.3.23`，`application=restart-required`，`restartReason=unmanaged-plugin` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `https://github.com/xx529/dsh-commander/releases/download/v0.3.23/dsh-commander-0.3.23-release.tgz` |
| 安装后核对 | version `0.3.23`，`scripts.prepare` 不存在；live `lib/window.js`、`lib/client.js`、native shell 三个 SHA 与仓库构建**逐项一致**；`lib/host/index.js` SHA `3548c1bd…` 与仓库/塔包一致 |
| 新旧包差异 | `lib/client.js`、`lib/window.js`、`lib/host/{index,schema}.js`、`lib/host/api/{state.js,routes/handlers.js}`、`lib/host/tasks/state-machine.js`、`lib/host/tools/index.js`、`package.json` 共 10 个文件有变，另新增 `lib/host/tasks/status-entered.js`（与两块改动相符） |
| 新符号抽查 | live `lib/host/tasks/status-entered.js` 存在且含 `statusEnteredAt`（6 处）；`lib/host/index.js` 含 3 处；`lib/client.js` 含 2 处 |

本轮 live **只做只读检查与安装**，未写 live 数据。运行中的旧进程 commander API 未在已知端口
`63944` 响应，未取得 `/commander/health` 基线——不影响安装结论，重启后以真实看板为准。

## 7. 生效方式：需要重装 + 重启（未自动重启）

本次**动了 Host**：`TaskRecord` 新增 `statusEnteredAt`、`transitionTask` 写入、启动时一次性回填、
`GET /commander/state` 投影新增字段；同时 Client bundle 改为按该字段排序。

- **只硬刷新不够**：浏览器能拿到新 `lib/client.js`，但运行中的 Host 仍不返回 `statusEnteredAt`，
  客户端会一直走 `updatedAt/createdAt` 兜底，排序不会变成「按进入该列时间」；
- `plugin_manager` 已返回 `restart-required`（`unmanaged-plugin`），必须由人**手动重启 DSH** 后才生效；
- 安装是快照式替换 `node_modules`，只重启、不重装同样不生效（本轮已重装 + 已就绪，差重启）；
- 按 2026-12-02 用户决策：**不自动重启**——未 kill 宿主、未创建 launchd/定时任务、未调用 `osascript quit`/`open -a`。

**回填说明（重启后首次启动发生一次）**：`backfillStatusEnteredAt` 会扫描全部任务，**只写缺失该字段的记录**，
已有值绝不覆盖，重复启动幂等；写入失败只计数、不阻塞启动。旧记录的近似取值规则：

| 状态 | 回填值 |
|---|---|
| `draft` / `proposed` | `createdAt`（待派发列本就按创建时间） |
| `review` 且 `reportPending` 存在 | `reportPending.since`（正是进入待验收的时刻） |
| 其余（running / blocked / done / review 已清待报 …） | `updatedAt`（最后写入时间） |

因此「升级前刚改过标题」或「刚清过待报」的卡，`updatedAt` 很新，回填后会被排到该列前部——
这是一次性近似，回填后冻结，等下一次真实状态迁移时被纠正。

## 8. 重启后建议的 live 复验点（需人在 Desktop 执行）

> 前置：手动重启 DSH 后，先硬刷新一次页面（拿新 `lib/client.js`）。

### a) 浮层残留（`8b6505b`）

1. 打开任一任务明细 → 点开依赖档位浮层（依赖 chip 的浮层）；
2. 关明细，分别用 **X / Esc / 点遮罩** 三种方式；每次预期：明细关闭，且**依赖档位浮层同时消失**，不残留在看板上；
3. 重新打开同一张卡：不应带出上一次的旧浮层（默认收起）；
4. 明细打开时点开浮层，只在浮层内按 Esc：预期**只关浮层，明细保留**（旧 bug 是 Esc 连带关明细）。

### b) 排序（`f182a73`）

1. 待派发列：按**创建时间**降序（最新创建的在上）；
2. 运行中 / 受阻 / 待验收 / 已验收：按**进入该列的时间**降序；
3. 扰动项不应改变顺序：在待验收列让「待报」标记出现或清除、把未读变已读，卡片顺序**保持不动**；
4. 反例检查：改标题不应让卡片跳到列首（`updatedAt` 已不再参与排序）。

### c) 存量卡回填（重启后首次启动）

1. 重启后看板顺序是否合理：各列顶部应是「最近真正进入该列」的卡；
2. **受影响最明显**的卡：`running` / `blocked` / `done` 中升级前 `updatedAt` 最新的几张，以及 `review` 里
   「已清过待报 + 刚改过标题」的卡——它们的回填值取自 `updatedAt`，会偏新、排在列前部；
3. 建议重点列出这类卡（升级前刚改过标题或刚清过待报的），核对是否符合一次性近似的预期；
4. 之后任意一次真实状态迁移应把该卡的 `statusEnteredAt` 纠正为迁移时刻。

## 9. 边界

- 只改 `packages/dsh-commander/package.json` 的 `version`；功能、契约、历史均未改，未 force push。
- 未提交/未打包 §1 列出的未跟踪文件与 `tests/artifacts/**`。
- live 只做只读检查与安装；未写 live 数据、未 kill 宿主、未自动重启。
- 重启后的复验点需人在真实 Desktop 执行；本轮 Agent 不代为重启或安排重启窗口。
