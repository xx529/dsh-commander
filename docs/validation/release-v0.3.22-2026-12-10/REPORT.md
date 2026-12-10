# dsh-commander v0.3.22 发布与 Desktop 安装记录（2026-12-10）

> 任务：`task_mxgef39p9cd40e`（high，工作区 `dsh-commander`）。
> 范围：把已合入 master 的两块改动发版并装到线上 Desktop profile——
> ① 依赖连线 hover 档位文字标签；② 已开工任务的依赖补录入口（方案 A）。
> 边界：只发 `dsh-commander`；未改功能、未改历史、未 force push；未自动重启 DSH。

## 1. 范围与提交

发版前核对：`HEAD = origin/master = 0bb4cce`，工作树除既定未跟踪文件外无改动。

本轮从 v0.3.21 报告提交 `6388bdd` 之后共 **7 个功能/文档提交**，加 1 个发布提交：

| 提交 | 说明 |
|---|---|
| `cb9c310` | `feat(client): 依赖连线 hover 显示档位文字标签（验收后/报告后）` |
| `ada4612` | `docs(validation): 记录依赖连线档位标签验收（三档截图 + harness）` |
| `4c68190` | `docs(validation): 补充标签验收报告的推送记录` |
| `72911b4` | `feat(deps): 已开工任务的人用依赖编辑器（补/删边 + 补投 + 审计）` |
| `8f4f0ad` | `docs(validation): 记录已开工任务依赖补录（方案 A）实现与验证` |
| `3b1d2e8` | `fix(client): 已开工任务的依赖浮层也显示「下一轮等待」` |
| `0bb4cce` | `docs(validation): 补记依赖浮层文案收尾提交与最终复核` |
| `18bdfd8` | `chore: release v0.3.22`（只改 `packages/dsh-commander/package.json` 的 `version`） |

| 项 | 值 |
|---|---|
| master | `18bdfd859a452226fcb89da287f04fc26e849289`（已推送） |
| Tag | annotated `v0.3.22`，tag object `3c4a78bbf2efdb315ea05abd089b2c0fa92fa774`，指向 `18bdfd8` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.22 |
| 资产 | tgz / native shell / sha256 均 `uploaded` |

**未提交、因此不在本次发布内的文件**（发版前已存在；未擅自提交）：

- `docs/architecture/dependency-backfill-entry-evaluation-2026-12-10.md`
- `docs/architecture/dependency-gate-acceptance-review-2026-12-09.md`、`…-v2-2026-12-09.md`
- `docs/design/dependency-gate-ui-2026-12-09.md`、`docs/design/dependency-gate-ui-2026-12-09/`
- `docs/validation/gate-dual-2026-12-10/`、`gate-mixed-2026-12-10/`、`gate-report2-2026-12-10/`、`gate-smoke-2026-12-09/`、`gate-tier-2026-12-10/`
- `packages/dsh-commander/tests/artifacts/`（harness 生成物，仓库约定不提交）

这些路径均不在 npm 包的 `files` 清单内；塔包 88 个文件，核对过不含它们。

## 2. 门禁（在 `18bdfd8` 上执行）

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0（host + client tsc） |
| `pnpm --filter dsh-commander test` | **958/958 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | exit 0（host tsc + client tsdown/wrap + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release，增量 0.54s） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]`，`sizeBytes:955109` |

补充：按 harness README 用临时依赖目录提供 `react/react-dom/jsdom` 后跑了全量 client harness，
**24 脚本、784 checks、0 FAIL**（`board-edge-label 18/18`、`board-dependency-gate 43/43`）。

功能轮次在同一份源码上已跑过真实 Host e2e：`m23-e2e` **29/29**、`handoff-e2e` **48/48**；
本轮只改 `version`，未重跑，结论沿用。

## 3. 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/host/index.js` | 33,764 | `d642ed5c4da92dae97a54f2ecb1e800fe6c818fffdea7b693772b8e6466a760a` |
| `lib/client.js` | 955,109 | `e432ab4388fc40d16783c6f3ecde3410b859cf0ea98cdd4d8650955b88e3ac28` |
| `lib/window.js` | 979,671 | `c0825a61f86141d5cf9a9fa54703d974e693752932f223f0eb05670e8b2d7edc` |
| native shell（darwin-arm64） | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| Release tgz | 2,998,332 | `16c81aa360d8ea56649fb762f089ea1f90e855c32e3d0501a27b9171793485d7` |

本轮实际变更的 Host 文件（安装核对用）：

| 文件 | SHA-256 |
|---|---|
| `lib/host/api/server.js` | `127cf1f00d0a384e542162c8140169041796aeaf72b83cd9eb2549d57cc2567d` |
| `lib/host/api/routes/handlers.js` | `4aad5c900bde90dfdcb1cf9051cd65cff4a91c0652f8cfcfea1bbfcea909c495` |
| `lib/host/tasks/notifications.js` | `54de8a99669dccdba02a2b212c089ebf7b93139f98d3a70838c22a4036e2ad50` |
| `lib/host/tasks/dependencies.js` | `24e53b15667380351bc24bb45ceafae68ac1638515bd2b041b7956a250368717` |
| `lib/host/tasks/audit.js` | `443befec26c491ce494e043b8647ef86e6ac3dcfd41c0bda906396e03d5e144f` |
| `lib/host/tools/index.js` | `66cea2995733f00a26826b46993888d709f97d30382c022232e1a9e5801969d2`（未变） |

## 4. 塔包核对

- `npm pack --ignore-scripts` → 解包删 `package.json` 的 `scripts.prepare` → 重新打包为 `dsh-commander-0.3.22-release.tgz`；
- **88 个文件**（与 v0.3.21 一致）、`version=0.3.22`、`scripts.prepare` 不存在；
- 解包后包内 `lib/host/index.js`、`lib/client.js`、`lib/window.js`、native shell 四个 SHA 与仓库构建**逐项一致**；
- 包内 `lib/host/api/server.js` 含新路由 `POST /commander/tasks/:id/dependencies` 与 `handleTaskDependenciesSet`（2 处），已打进产物。

## 5. Release 资产校验

```bash
gh release view v0.3.22 -R xx529/dsh-commander --json assets --jq '.assets[] | [.name,.state,.size] | @tsv'
# dsh-commander-0.3.22-release.tgz          uploaded 2998332
# dsh-commander-shell-darwin-arm64          uploaded 5799664
# dsh-commander-shell-darwin-arm64.sha256   uploaded 99

git ls-remote origin 'refs/tags/v0.3.22*'
# 3c4a78bb… refs/tags/v0.3.22
# 18bdfd85… refs/tags/v0.3.22^{}
git ls-remote origin refs/heads/master   # 18bdfd85…
```

从 Release 回下载三个资产并逐字节 `cmp`：tgz、native shell、`.sha256` 均与本地**完全一致**；
`shasum -a 256 -c dsh-commander-shell-darwin-arm64.sha256` → `OK`。

## 6. Desktop 安装

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0322-20261210-092157/dsh-commander`（旧 0.3.21） |
| 安装 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.22/dsh-commander-0.3.22-release.tgz` |
| 结果 | `version=0.3.22`，`application=restart-required`，`restartReason=unmanaged-plugin`，安装 2.4s |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `https://github.com/xx529/dsh-commander/releases/download/v0.3.22/dsh-commander-0.3.22-release.tgz` |
| 安装后核对 | version `0.3.22`，`scripts.prepare` 不存在；live `lib/host/index.js`、`lib/client.js`、`lib/window.js`、native shell 四个 SHA 与仓库构建**逐项一致**；tgz SHA 与本地/Release 回下载一致 |
| 新旧包差异 | 只有 `lib/client.js`、`lib/window.js`、`lib/host/api/server.js`、`lib/host/api/routes/handlers.js`、`lib/host/tasks/{audit,dependencies,notifications}.js`、`package.json` 共 8 个文件（与「连线标签 + 补录入口」相符） |
| 新符号抽查 | live `lib/host/api/server.js` 含 `POST /commander/tasks/:id/dependencies` 与新 handler；`lib/client.js` 含「下一轮等待」文案（4 处） |

安装前后的只读基线：`GET /commander/health` 仍为 `ok:true`（运行中的旧进程）；`GET /commander/state` 返回 81 条任务
（`draft 1 / running 1 / review 5 / done 9 / cancelled 65 / archived 287`）。未写 live 数据。

## 7. 生效方式：需要重装 + 重启（未自动重启）

本轮 **Host 新增了路由** `POST /commander/tasks/:id/dependencies`（只人用，全量替换 + CAS），
并改了 `handlers/server/notifications/dependencies/audit` 与 Client bundle。Host 代码在 DSH 进程启动时加载，
安装只是快照式替换 `node_modules`：

- **只硬刷新不够**：浏览器会拿到新的 `lib/client.js`，但运行中的 Host 仍没有新路由，补录入口保存会 404；
- `plugin_manager` 已返回 `restart-required`（`unmanaged-plugin`），必须由人**手动重启 DSH** 后才生效；
- 按 2026-12-02 用户决策：**不自动重启**——未 kill 宿主、未创建 launchd/定时任务、未调用 `osascript quit`/`open -a`。

## 8. 重启后 4 个 live 复验点（需人在 Desktop 执行）

> 前置：手动重启 DSH 后，先硬刷新一次页面（拿新 `lib/client.js`）。
> Commander API 仍在 `http://127.0.0.1:63944`。

### 复验点 1：hover 标签三档

在看板把窗口宽度分别调到 **1440 / 1100 / 570**，hover 有依赖的卡片（验收报告用的「推送代码」，跨列两条边）：

| 宽度 | 预期 |
|---|---|
| 1440 | 整词「验收后」「报告后」；药丸完整在列区可视范围内，不压任何卡片内容框，不压已放标签 |
| 1100 | 同上（整词）；若整词落位失败，按「验收/报告」→ `✓/◐` 阶梯降级 |
| 570 | 直接单字 `✓` / `◐`；位置仍在列间空隙，不压内容、不出界 |

同时 hover 同列边（「补充回滚步骤」，同列两卡之间）应显示「验收后」。
标签不接收指针事件，不应挡住 hover/点击。

### 复验点 2：review 或 blocked round≥2 可补依赖并显示「下一轮等待」

1. 找一张 `review`（待验收）或 `blocked` 且 round≥2 的任务，打开任务明细；
2. 依赖区应出现「编辑依赖」；添加一条上游依赖（可填原因）→ 保存；
3. 预期：任务状态**不变**（仍 review/blocked）、当前会话不被打断；
   卡片依赖 chip 带「下一轮」小标，chip 浮层与抽屉显示「下一轮等待 …；当前轮不受影响」；
4. 保存后 5 秒内出现「撤销」，点撤销写回旧依赖并产生第二条审计。

### 复验点 3：补边后补投 `[task-handoff]`

承接复验点 2，选一个**已有验收材料的上游**（`acceptNote`；只有 `reportSummary` 亦可）：

1. 对已开工（queued/running/review/blocked round≥2）的下游补上该上游并保存；
2. 预期：下游会话收到**恰好一条** `[task-handoff]` 补投消息；
   若上游只有 `reportSummary`，文案为「报告先到，尚未验收」；
3. 重复保存同一条边不应重复补投（`handoffSeen` 去重）。

### 复验点 4：指挥官侧 `set_dependencies` 对 running/review 仍拒绝

在**指挥官会话**里对一张 `running` 或 `review` 任务调用：

```text
commander_task_update action=set_dependencies, dependsOn=[...], expectedRevision=<从 get 取>
```

预期：返回 `invalid_status`，文案
`set_dependencies is only allowed in draft/proposed/blocked(round 1), current running|review`；
写入被拒绝、依赖不变。人用抽屉入口（复验点 2）仍可用——即「只人可补、指挥官守卫未动」。

## 9. 交接说明（原文）

> 【连线标签】「依赖连线档位标签完成并推送 master：cb9c310（功能）+ ada4612/4c68190（验收文档），快进推送未 force。规则：≥640 宽整词「验收后/报告后」→ 退「验收/报告」→ 退 ✓/◐；<640 直接单字。落位沿贝塞尔优先 t=0.5，药丸整体在列区内、不压卡片内容框、不压已放标签，找不到位置才降级。验证：typecheck 通过、951 单测、build:client、新 harness 18/18、全量 25 脚本通过，1440/1100/570 三档实测不压内容不出界。」

> 【补录入口】「补录入口（方案 A）完成：4 个提交已上 master，6 条要求逐条有文件:行证据：人用 API+抽屉编辑器、只人守卫未动、不打断会话+「下一轮等待」文案、补投 [task-handoff]、审计 actor/deps/changes/5 秒撤销、防环复用 validateDependsOn。门禁：typecheck、958/958 单测、build、build:native、client harness 24 脚本 784 checks、m23 29/29、handoff 48/48。」

## 10. 边界

- 只改 `packages/dsh-commander/package.json` 的 `version`；功能、契约、历史均未改，未 force push。
- 未提交/未打包 §1 列出的未跟踪文件与 `tests/artifacts/**`。
- live 只做只读健康/状态检查与安装；未写 live 数据、未 kill 宿主、未自动重启。
- 重启后的 4 个复验点需人在真实 Desktop 执行；本轮 Agent 不代为重启或安排重启窗口。
