# Hotfix：`commander_task_create` / `commander_task_get` 返回体不符合 output.schema（2026-12-10）

> 卡片：`task_mxgbc36m1ad29d`（high，工作区 `dsh-commander`）。现象由指挥官会话实测：两次「报错」的调用各自已写入，
> 看板凭空多出 3 张重复「测：放行档位-上游样本」（`task_mxgbiqknc748a8` / `task_mxgbiv1kc95c4e` / `task_mxgbj22r04891f`，均 `version=1`）。

## 0. 一页结论

- **根因**：不是写入，也不是状态机——是 `src/host/tools/index.ts` 里两个工具的 `output.schema` 与真实返回体字段错配。
  DSH 运行时在 `execute` **之后**校验返回值，校验失败就把整次调用判成
  `tool "…" returned invalid output: "value" must match exactly one oneOf branch (matched 0)`，
  **写入已落库，调用方却拿不到 taskId**（这正是「报错但已写入」的机制）。
- **错配点 2 处**（都由依赖档位提交 `e1b40e5` 引入）：
  1. `commander_task_create`：schema 在 `e1b40e5` 里新增了必填 `gatingWaitingFor` / `dependencyEdges`，
     但 execute 只把 `waitingFor` 换成门控口径，**没有返回这两个字段** → 缺必填 → 0 分支命中。
  2. `commander_task_get`：execute 在 `e1b40e5` 里新增返回 `gatingWaitingFor` / `dependencyEdges`，
     **schema 没同步声明**，而该分支是 `additionalProperties: false` → 未声明属性 → 0 分支命中。
     所以它对**任意**存在的卡（含已验收卡）都报同一句错。
- **修复**：抽出 `dependencyView()` 让 create/get 返回同一依赖视图；create 补齐这两个字段；get schema 补声明。
  同时把 create 的 `waitingFor` 恢复为物理口径（与 get、与 `dependency-gate-contract-patch.md` §2「waitingFor 保持物理口径」一致）。
- **没改**：看板 UI、状态机语义、派发门控、依赖档位人专用接口；没有新增功能。
- **是否需要发版**：**需要**。改动落在 Host（`lib/host/tools/*`），安装是快照式的，**必须 build + 重装 + 用户手动重启**；
  只重启不重装不生效。步骤见 §6。

## 1. 运行时校验语义（为什么「多一个/少一个字段」就整体失败）

`@deepseek-ai/dsh-tools`（本机 0.2.2-rc.2）的 `defineTool` 会把插件写的 schema spec 编译成受控 JSON Schema：

- 属性级 `required: true` 被收进对象级 `required: [...]`；对象分支必须显式 `additionalProperties: true|false`；
- `oneOf` 要求**恰好命中 1 个分支**，0 个或 2 个都报错；
- 工具返回值在 execute 返回后由注册表用 `validateJsonSchemaValue` 校验，失败抛 `ToolOutputError`，
  错误文本即实测的 `"value" must match exactly one oneOf branch (matched 0)`。

因此 schema 是**模型侧契约**，必须与返回体逐字段一致；两边任意一侧改动都必须同步。

## 2. 根因定位（证据）

用真实 `defineTool` 编译 schema 后跑一遍，得到：

```
[commander_task_create] violations=1
  - "value" must match exactly one oneOf branch (matched 0)
  value: {"taskId":"task_rs0674a2","status":"draft","version":1,"dependsOn":["task_rsb84b77"],
          "waitingFor":["task_rsb84b77"],"ready":false}          ← 缺 gatingWaitingFor / dependencyEdges
[commander_task_get] violations=1
  - "value" must match exactly one oneOf branch (matched 0)
  value: {…,"gatingWaitingFor":[],"dependencyEdges":[],…}          ← schema 未声明这两个字段
```

`git show e1b40e5 -- src/host/tools/index.ts` 可核对：该提交同时给 create **schema** 加了两个字段、给 get **execute** 加了两个字段，
但 create 的 execute 与 get 的 schema 都没跟上——典型的「契约一半更新」。

**线上安装核对（只读，未改动 live）**：`~/.dsh/profiles/desktop/node_modules/dsh-commander` 是 `dsh-commander 0.3.20`，
其 `lib/host/tools/index.js` 里 create 的 return 仍是
`{taskId,status:'draft',version,dependsOn,waitingFor: gatingWaitingFor(task, lookup),ready}`（无 `gatingWaitingFor`/`dependencyEdges`），
get 的 schema 里 `waitingFor` 之后直接是 `ready`（未声明那两个字段）——与线上报错一一对应。

## 3. 改动点

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/tools/index.ts:206` | 新增 `dependencyView(task, lookup)`：统一产出 `{waitingFor(物理), gatingWaitingFor(门控), dependencyEdges[]}`，create/get 共用，避免再次单边漂移 |
| 同上 `:515` | `commander_task_create` 返回 `...dependencyView(...)`（补 `gatingWaitingFor` / `dependencyEdges`，`waitingFor` 回到物理口径） |
| 同上 `:545` | `commander_task_get` 的 `output.schema` 补声明 `gatingWaitingFor`（必填 string[]）与 `dependencyEdges`（必填 `{taskId,mode:'done'|'report',explicit,state}[]`） |
| 同上 `:724` | `commander_task_get` 返回改为 `...dependencyView(...)`（行为不变，去掉重复实现） |
| 同上 `:417` / `:522` | 两个工具的 description 里返回字段清单同步（模型可见文案） |
| `docs/architecture/task-state-machine-final.md` §5.2/§5.3 | 契约先行：补 create/get 的输出字段清单与「schema 必须与返回体逐字段一致」的约束 + 本事故入口 |
| `packages/dsh-commander/tests/unit/tool-output-schema.test.ts`（新增） | 用真实 `defineTool` + `validateJsonSchemaValue` 校验 9 个工具的真实返回；含 create 最小参数/建边、get draft(rich)/done/unknown、list、workspace list+update、session list、update、report（成功+错误）、dispatch 四 variant |

> 为什么 941 条既有单测没挡住：既有用例只断言「返回值里有什么字段」，**没有任何一条用真实运行时校验器校验 `output.schema`**。
> 本文件补上这一层（`tool-output-schema.test.ts` 在旧代码上 5 条失败，见 §5）。

## 4. 契约语义确认（本次没有改动的部分）

- `waitingFor` 保持物理口径（画图/兼容），`gatingWaitingFor` 是按边档位门控后真正拦派发的依赖
  （`docs/architecture/dependency-gate-contract-patch.md` §2 原文）。
- create 建边只允许默认 `done` 档；`unlock` 仍由人专用接口改，工具传 `unlock` 依旧拒绝。
- 门控、看板 chip、通知触发条件一行未改。

## 5. 验证命令与结果

环境：`/Users/lzx/Documents/GitHub/dsh-commander`，Node v22.22.2，pnpm 11.22.0。

### 5.1 旧代码上先失败（回归测试的有效性）

```bash
# 用 HEAD 版本的 tools/index.ts 跑新测试（本次改动前）
node --test --test-name-pattern="最小参数" packages/dsh-commander/tests/unit/tool-output-schema.test.ts
# 结果：fail 1 —— 断言里就是线上那句：
#   '"value" must match exactly one oneOf branch (matched 0)'
# 全量跑新测试文件：pass 1 / fail 5（create、create+dependsOn、get draft、get done、其余工具）
```

### 5.2 修复后

```bash
node --test packages/dsh-commander/tests/unit/tool-output-schema.test.ts
# pass 6 / fail 0

pnpm --filter dsh-commander typecheck
# tsc host + client 均通过

pnpm --filter dsh-commander test
# tests 947 / pass 947 / fail 0（修复前 941 + 本文件 6 条）

pnpm --filter dsh-commander build
# Build complete（host tsc + client tsdown/wrap + window）
```

产物 SHA-256（本次 build）：

```
66cea2995733f00a26826b46993888d709f97d30382c022232e1a9e5801969d2  lib/host/tools/index.js
b34fe0ed7d338a1823c9749b100f93251e95adce3f1fc6e8eba421d8636a1114  lib/client.js
6294f09afac9f3748366b5a6d7cb8f9e89a06845d721b41e2439a43b57239b35  lib/window.js
```

### 5.3 e2e（隔离 profile，真实 Host）

```bash
node packages/dsh-commander/tests/e2e/m1-e2e.mjs    # 56/56 PASS，0 FAIL
node packages/dsh-commander/tests/e2e/m23-e2e.mjs   # 29/29 PASS，0 FAIL
node packages/dsh-commander/tests/e2e/handoff-e2e.mjs  # 48/48 PASS，0 FAIL（依赖档位门控 GATE 全绿）
```

### 5.4 验收提示逐条对照

| 验收项 | 证据 |
|---|---|
| ① create 最小参数返回合法结果且含 taskId，看板只多 1 张 | `tool-output-schema.test.ts` 用例 1：`call('commander_task_create',{title,goal})` 通过真实校验器；断言 `taskId/status=draft/version=1/dependsOn=[]/waitingFor=[]/gatingWaitingFor=[]/dependencyEdges=[]/ready=true`，且 `stores.tasks.list().length === before + 1`（精确 +1，杜绝「报错但已写入」） |
| ② get 分别取 draft 卡与 done 卡，能拿到 goal / acceptance / reportSummary | 用例 3（draft：requirement/block/pendingInstruction/acceptance/capabilities/acceptanceHistory 齐全）与用例 4（running→report(delivered)→review→人验收→done，断言 `status=done`、`goal`、`acceptance` 1 条、`reportSummary={text,at,round}`），两次都通过真实校验器 |
| ③ 不再出现「报错但已写入」 | 用例 1 的「写入条数精确 +1」+ 全部返回体通过校验器；旧代码复现证明这句话正是校验失败文案（§5.1） |

## 6. 是否需要发版 + 步骤

**需要发版。** 只改 Host 代码：live 安装是快照式的（`lib/**` 在安装时复制/硬链），
**build → 重装 → 用户手动重启** 三步缺一不可；只重启不重装会继续跑旧 `lib/host/tools/index.js`。

按 `AGENTS.md`「发布与安装（Release 预构建，强制）」执行（版本号示例 `v0.3.21`）：

1. 只改 `packages/dsh-commander/package.json` 的 `version` → `0.3.21`，提交 `chore: release v0.3.21`。
2. `pnpm --filter dsh-commander typecheck`、`test`、`build`、`build:native` 全绿，记录三个产物 SHA。
3. 构 Release tarball：`npm pack --ignore-scripts` → 解包后从 `package.json` 删除 `scripts.prepare` → 重新打包。
4. `git tag -a v0.3.21 -m "fix(tools): create/get 返回体对齐 output.schema"`，`git push origin master`、`git push origin v0.3.21`。
5. GitHub Release 上传：`dsh-commander-shell-darwin-arm64`、同名 `.sha256`、`dsh-commander-0.3.21-release.tgz`。
6. 安装（模板见 `AGENTS.md`）：先 `cp -a` 备份 live 包 → `plugin_manager remove_bundle dsh-commander` →
   `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.21/dsh-commander-0.3.21-release.tgz`。
7. 安装后核对版本 + 三个产物 SHA 与仓库构建逐项一致；安装返回 `restart-required` 时**只提示「需要重启生效」，不自动重启**
   （2026-12-02 用户决策：重启时机由用户决定）。
8. 重启后 live 复验：指挥官会话调 `commander_task_create`（最小参数）应直接返回含 `taskId` 的合法结果、看板只多 1 张；
   调 `commander_task_get` 取一张 draft 与一张 done 卡，应能读到 `goal/acceptance/reportSummary`。

## 7. 已知残留 / 不在本次范围

- 线上那 3 张重复卡（`task_mxgbiqknc748a8` / `task_mxgbiv1kc95c4e` / `task_mxgbj22r04891f`）是历史数据，需人在看板取消/归档；
  本修复只保证之后不再产生新的「报错但已写入」。
- 未做全局「所有工具返回值都在 CI 里用真实校验器校验」的自动门禁之外加固（如 Host 侧输出预校验）。
  当前方案是：`tool-output-schema.test.ts` 覆盖 9 个工具的返回，新增/修改返回字段时该文件会先失败。
