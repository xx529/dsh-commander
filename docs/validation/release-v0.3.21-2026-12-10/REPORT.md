# dsh-commander v0.3.21 发布与 Desktop 安装记录（2026-12-10）

> 任务：把修复提交 `a8a2bca`（`commander_task_create` / `commander_task_get` 返回体不符合 `output.schema`，表现为「报错但已写入」）
> 发版并装到线上 Desktop profile。
> 边界：只发 `dsh-commander`；未 force push、未改历史；未改看板 UI / 状态机语义；未动 3 张历史重复卡（`task_mxgbiqknc748a8` /
> `task_mxgbiv1kc95c4e` / `task_mxgbj22r04891f`）；未 kill 宿主、未自动重启。

## 1. 范围与提交

发版前 `git log --oneline origin/master..HEAD` 只有 **1 个功能提交**，即 v0.3.20 之后的全部改动：

| 项 | 值 |
|---|---|
| 功能提交 | `a8a2bca` `fix(tools): create/get 返回体对齐 output.schema（修复报错但已写入）` |
| 发布提交 | `050def0` `chore: release v0.3.21`（只改 `packages/dsh-commander/package.json` 的 `version`） |
| master | `050def0ac74288514bbb54ca85e9974345427bd3`（已推送） |
| Tag | annotated `v0.3.21`，tag object `eca190f5bcc0592330d42cfea660fbb68626b79f`，指向 `050def0` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.21 |
| 资产 | tgz / native shell / sha256 均 `uploaded` |

功能提交内容：`src/host/tools/index.ts`（`dependencyView()` 统一 create/get 依赖视图、create 补齐两字段、get schema 补声明、
两处 description 同步）、新增 `tests/unit/tool-output-schema.test.ts`、契约 `docs/architecture/task-state-machine-final.md` §5.2/§5.3、
`docs/HANDOVER.md` §5、`docs/validation/tool-output-schema-hotfix-2026-12-10/REPORT.md`。

**未提交、因此不在本次发布内的文件**（发版前已存在，均来自 2026-12-09 依赖档位轮次，未擅自提交/发布）：

- `docs/architecture/dependency-gate-acceptance-review-2026-12-09.md`、`…-v2-2026-12-09.md`（评估稿）
- `docs/design/dependency-gate-ui-2026-12-09.md`、`docs/design/dependency-gate-ui-2026-12-09/`（设计稿 + mock 截图）
- `docs/validation/gate-smoke-2026-12-09/`（三份冒烟报告）
- `packages/dsh-commander/tests/artifacts/`（harness 生成物，仓库约定不提交）

这些路径都不在 npm 包的 `files` 清单内（包内 `docs` 指 `packages/dsh-commander/docs`），核对过塔包 88 个文件，均不含它们。

## 2. 门禁（在 `050def0` 上复跑）

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0（host + client tsc） |
| `pnpm --filter dsh-commander test` | **947/947 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | exit 0（host tsc + client tsdown/wrap + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release，增量 0.71s） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]`，`sizeBytes:930299` |

上一轮已跑过三套真实 Host e2e（同一份代码，本轮未改源码）：`m1-e2e` 56/56、`m23-e2e` 29/29、`handoff-e2e` 48/48。

## 3. 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/host/index.js` | 33,764 | `d642ed5c4da92dae97a54f2ecb1e800fe6c818fffdea7b693772b8e6466a760a` |
| `lib/host/tools/index.js` | — | `66cea2995733f00a26826b46993888d709f97d30382c022232e1a9e5801969d2`（本次唯一的 Host 行为改动） |
| `lib/client.js` | 930,299 | `b34fe0ed7d338a1823c9749b100f93251e95adce3f1fc6e8eba421d8636a1114`（与 0.3.20 相同） |
| `lib/window.js` | 963,277 | `6294f09afac9f3748366b5a6d7cb8f9e89a06845d721b41e2439a43b57239b35`（与 0.3.20 相同） |
| native shell | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`（与 0.3.20 相同） |
| Release tgz | 2,986,898 | `977e90bd110e64f72fad2f2f23a900589f033d72ed57b42e8dbfefa79e33dfea` |

## 4. 塔包核对

- `npm pack --ignore-scripts` → 解包删 `package.json` 的 `scripts.prepare` → 重新打包为 `dsh-commander-0.3.21-release.tgz`；
- 88 个文件（与 v0.3.20 一致）、`version=0.3.21`、`scripts.prepare` 不存在；
- 解包后包内 `lib/host/index.js`、`lib/host/tools/index.js`、`lib/client.js`、`lib/window.js`、native shell 五个 SHA 与仓库构建**逐项一致**。

## 5. Release 资产校验

```bash
gh release view v0.3.21 -R xx529/dsh-commander --json assets --jq '.assets[] | [.name,.state,.size] | @tsv'
# dsh-commander-0.3.21-release.tgz          uploaded 2986898
# dsh-commander-shell-darwin-arm64          uploaded 5799664
# dsh-commander-shell-darwin-arm64.sha256   uploaded 99

curl -sSL -o dl-0.3.21.tgz .../v0.3.21/dsh-commander-0.3.21-release.tgz   # 977e90bd…（cmp 与本地 1:1）
curl -sSL -o dl-shell      .../v0.3.21/dsh-commander-shell-darwin-arm64    # 07ac6104…（cmp 与本地 1:1）

git ls-remote --tags origin 'refs/tags/v0.3.21*'
# eca190f5… refs/tags/v0.3.21
# 050def0a… refs/tags/v0.3.21^{}
git ls-remote origin refs/heads/master   # 050def0a…
```

## 6. Desktop 安装

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0321-20261210-002812/dsh-commander`（旧 0.3.20） |
| 安装 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.21/dsh-commander-0.3.21-release.tgz` |
| 结果 | `version=0.3.21`，`application=restart-required`，`restartReason=unmanaged-plugin`，安装 13.6s |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `https://github.com/xx529/dsh-commander/releases/download/v0.3.21/dsh-commander-0.3.21-release.tgz` |
| 安装后核对 | version `0.3.21`，`scripts.prepare` 不存在；live 五个产物 SHA 与仓库构建**逐项一致**（host `d642ed5c…`、host/tools `66cea299…`、client `b34fe0ed…`、window `6294f09a…`、native `07ac6104…`） |
| 新旧包差异 | 只有 `lib/host/tools/index.js` 与 `package.json` 两个文件（与「只改 Host 工具返回体」相符） |
| 新符号抽查 | live `lib/host/tools/index.js` 含 `dependencyView`（3 处）；`commander_task_get` schema 里 `waitingFor` 之后紧接 `gatingWaitingFor` / `dependencyEdges`（即修复后的声明） |

## 7. 生效方式：**需要重启 DSH**（未自动重启）

本轮改的是 Host 工具实现与 `output.schema`，`plugin_manager` 返回 `restart-required`（`unmanaged-plugin`），
必须由人重启 DSH 后新 `lib/host/tools/index.js` 才会被加载。已按 2026-12-02 用户决策：**只提示，不 kill 宿主、不排定时重启**。

安装前的 live 只读基线（未重启，仍是旧代码）：

```bash
curl -s http://127.0.0.1:56341/commander/health   # {"ok":true,...,"panel":"present","binding":"bound",...}
curl -s http://127.0.0.1:56341/commander/state | python3 -c "import json,sys;print(len(json.load(sys.stdin)['tasks']))"   # 75
```

## 8. 重启后 live 复验（需人在指挥官会话执行）

重启完成后在**指挥官会话**依次发：

1. `用 commander_task_create 建一张最小卡：title="复验：v0.3.21 最小建卡"，goal="验证 create 返回体合法且看板只多 1 张"，把工具返回原样贴回来`
   - 预期：返回合法 JSON（含 `taskId`、`status:"draft"`、`version:1`、`dependsOn:[]`、`waitingFor:[]`、`gatingWaitingFor:[]`、`dependencyEdges:[]`、`ready:true`），**不再**出现
     `returned invalid output: "value" must match exactly one oneOf branch (matched 0)`。
2. 同一条回复里再 `用 commander_task_get 读刚建的这张卡，把返回原样贴回来`
   - 预期：含 `goal`、`acceptance`、`reportSummary`（无则为缺省）、`gatingWaitingFor`、`dependencyEdges`。
3. `用 commander_task_get 读 task_mxfmhyl1714520（已验收卡），把返回原样贴回来`
   - 预期：含 `status:"done"`、`goal`、`acceptance`、`reportSummary`，不再报 schema 错误。

只读侧对账（看板是否只多 1 张）：

```bash
curl -s http://127.0.0.1:56341/commander/state | python3 -c "import json,sys;d=json.load(sys.stdin);print('tasks =', len(d['tasks']), '| counts =', d['counts'])"
# 与 §7 的 75 相比应恰好 +1（draft +1）；若调了多次 create，按调用次数对账。
```

## 9. 边界确认

- 未改看板 UI（`src/client/**` 零改动，client/window 产物 SHA 与 0.3.20 相同）；未改状态机/门控/派发语义。
- 未处理 3 张历史重复卡；它们仍是 `version=1` 的 `draft`，需要人在看板取消/归档。
- 未 force push、未改历史；未 kill 宿主；重启时机留给用户。
