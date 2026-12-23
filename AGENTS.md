# AGENTS.md

`dsh-commander`：DSH（DeepSeek Harness）里的「指挥官」插件。用户在指挥官会话里下指令，插件把任务派发到目标工作区/会话、维护任务看板，并在工作会话停止时把最后一条回复注入回指挥官。仓库是 pnpm workspace，实现只有 `packages/dsh-commander` 一个包。

插件是**双半 bundle**：Host 跑在 DSH 进程（`src/host`，tsc → `lib/host`），Client 注入 Web 壳（`src/client`，tsdown + 包裹 → `lib/client.js`）。两半独立构建、独立生效；动手前先判断改动落在哪一半。

## 先读

| 文件 | 触发条件 |
|---|---|
| `docs/HANDOVER.md` | 接手、排障、要动安装/部署前必读；§3 是核对过的命令，§5 是已知限制与真实事故，§8 是 live 现状 |
| `docs/architecture/implementation-plan.md` | 改接口、存储、路由、工具、派发前：唯一的实现契约（§8 HTTP+SSE、§9 派发门控、§10 工具、§13 测试分层） |
| `docs/NEXT-PHASE.md` §2 | 判断需求是否触碰已冻结的产品边界 |
| `packages/dsh-commander/src/host/index.ts` | 看 Host 装配顺序与硬/软依赖（组合根只装配，业务在模块） |
| `packages/dsh-commander/tests/client/harness/README.md` | 跑 client harness（react/react-dom/jsdom 的临时依赖装法） |

`README.md` 里的「未开始编码」已过期：M0–M3 已实现并验收，以 HANDOVER 为准。任务状态机/工具/看板以 `docs/architecture/task-state-machine-final.md` v1.0 为唯一契约。

## 发布与安装（Release 预构建，强制）

`dsh-commander` 的安装**一律使用 GitHub Release 预构建 tarball**，不要再用 `github:<repo>#<tag>`（git spec / pnpm prepare）。

原因：原生壳必须预编译；用户机不一定有 Rust 工具链；git 依赖的 `prepare` 容易 600s 无输出超时、需要 `allowBuilds` 放行构建脚本，且产物不确定（v0.2.7 实测两次超时，并出现 `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED`）。

### 安装模板

```bash
# 1) 备份旧包（时间戳自取）
mkdir -p /tmp/dsh-commander-before-release-<时间>
cp -a ~/.dsh/profiles/desktop/node_modules/dsh-commander /tmp/dsh-commander-before-release-<时间>/dsh-commander

# 2) 只允许 Release 预构建 tarball
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v<版本>/dsh-commander-<版本>-release.tgz

# 3) 安装后核对（版本 + 三个产物 SHA）
python3 -c "import json;d=json.load(open('$HOME/.dsh/profiles/desktop/node_modules/dsh-commander/package.json'));print(d['name'],d['version'])"
shasum -a 256 \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/window.js \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell
# 与仓库构建（packages/dsh-commander/ 下同名文件）的 SHA 逐项比对

# 4) restart-required 时：不要自动重启。只提示用户「需要重启生效」，由用户自己选择时机手动重启 DSH
```

### 重启规则（强制，2026-12-02 用户决策）

- **dsh-commander 发布/安装后不要自动重启 DSH，由用户手动重启。**
- 安装返回 `restart-required` 时，只向用户提示「需要重启生效」；不创建 launchd / 定时任务、不 spawn 重启脚本、不调用 `osascript quit`/`open -a`、不杀 DSH 进程。
- Host/Client 改动需要重启时，由用户决定时机；Agent 不得替用户安排重启窗口。
- 验证不得依赖自动重启；重启后的验证等用户手动重启后再做，或使用隔离的临时 DSH 实例。
- 事故追溯：v0.2.12 曾排定 `com.dsh.commander.injection.restart.20261202`（10:42:51 自动重启），用户在触发前要求取消；已取消并清理。不要重新引入自动重启。

### 发布步骤

1. 只改 `packages/dsh-commander/package.json` 的 `version`，提交 `chore: release v<版本>`。
2. `typecheck` / `test` / `build` / `build:native` 全绿；记录三个产物 SHA。
3. 构建 Release tarball：`npm pack --ignore-scripts` → 解包后从 `package.json` 删除 `scripts.prepare` → 重新打包；否则安装端会再次执行 prepare。
4. `git tag -a v<版本> -m "..."`，`git push origin master`、`git push origin v<版本>`。
5. 创建 GitHub Release，上传：
   - `dsh-commander-shell-darwin-arm64`
   - `dsh-commander-shell-darwin-arm64.sha256`
   - `dsh-commander-<版本>-release.tgz`
6. 校验：

```bash
git ls-remote --tags origin 'refs/tags/v<版本>*'
git ls-remote origin refs/heads/master
shasum -a 256 /path/to/dsh-commander-<版本>-release.tgz
gh release view v<版本> --json assets --jq '.assets[].name'
```

### v0.2.7 实际示例

```bash
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.2.7/dsh-commander-0.2.7-release.tgz
shasum -a 256 /tmp/dsh-commander-0.2.7-release.tgz
# c616e0b74131f868b04e4ae4d54ba8e44b1d8beff200c192c4de1b9d737dc8c2
```

安装成功 25.8s；安装版本 `0.2.7`；`window.js` / `client.js` / native shell SHA 与仓库构建一致。完整记录见 `docs/validation/release-v0.2.7-2026-12-01/REPORT.md`。

**禁止**：用 `github:xx529/dsh-commander#v<版本>&path:packages/dsh-commander` 直接安装；用 `dsh plugin add file:` 替代正式发布；跳过 Release 资产校验。

## 工作循环

1. 定位改动属于 Host、Client 还是两者，读对应源码与契约章节。
2. 写代码与测试。每个修复/新行为都要有能在旧代码上失败的测试；需要假 ctx/服务时用 `packages/dsh-commander/tests/fakes/fakes.ts` 的契约型 fake（形状对齐真实 DSH，不 mock 语义）。
3. `pnpm --filter dsh-commander typecheck`，再 `pnpm --filter dsh-commander test`。
4. 按下表补验证（改动跨类时全跑）。
5. `pnpm --filter dsh-commander build`，然后向用户交代：改了什么、要不要重装/重启/硬刷新。安装与重启由用户执行。

完成标准：typecheck 与全量单测/集成测试全绿；按改动类型该跑的 harness 或 e2e 也全绿。

## 验证分层

| 改动 | 必跑 |
|---|---|
| Host 逻辑、存储、路由 | `pnpm --filter dsh-commander test` |
| Client UI、样式、i18n | 单测 + `pnpm --filter dsh-commander build:client` + `node packages/dsh-commander/tests/client/harness/run-harness.mjs` |
| 工具 schema/render、状态机/依赖/派发/attach、`turn/end` 注入 | 单测 + `build` + `node packages/dsh-commander/tests/e2e/m1-e2e.mjs`（按改动换成 `m1r-e2e.mjs` / `m23-e2e.mjs`；隔离 profile + stub 模型，只写 `tests/artifacts/`） |
| Client 加载失败、无球、白屏 | `bash tools/dev/client-repro.sh`（隔离 profile + 无头 Chrome；jsdom/harness 不复现 Cordis 严格代理错误） |
| 安装、升级后核对 | `bash tools/dev/install-live-m0.sh`（只读预检，不写 live） |

## 不可违反

- **Host 是唯一写者**。Client 只发命令；持久化一律经 `src/host/store/*` 写 `commander` 域（7 张表，per-record）。新增表、事件类型或确认路由前先改契约文档。
- **任务状态只有一个写入口**：所有状态写入必须经 `src/host/tasks/state-machine.ts` 的 `transitionTask`（迁移图 + actor 权限 + 守卫 + 副作用）；`commander_task_update` 只接受 action enum + 必填 `expectedRevision`，不接受裸 `status`；`done` 仅人 accept、`archived` 仅人 archive。
- **看板只做显示与命令**：六列（待派发/待运行/运行中/受阻/待验收/已验收），无通用状态拖拽；`PATCH /commander/board/tasks/:id` 仅 priority/title；accept/archive/restore/cancel 是人专用路由。依赖只提醒 commander，**不自动派发、不自动改依赖任务状态**。
- **面板消息只有 `POST /commander/message` 一条通道**。回复与状态由 Host 订阅会话事件后经 SSE 推回；SSE 断开时只允许 3 秒只读快照降级，Client 不直连 session prompt。
- **派发先确认，确认后才落地**。`commander_task_dispatch` 首次恒返回 `needs_confirmation`，用户确认后才创建/attach 会话；这是 V5 门禁未达标时的产品决策，不是可调参数，不要加自动派发捷径。
- **工具注册一次、按会话放行**。DSH 0.3.x 在插件 `apply` 里经 `ctx.tools.include(AgentToolRegistry)` 注册 10 个工具（`@deepseek-ai/dsh-tools/pipeline` 运行时动态解析，零静态依赖），并在加载、`agent/created`、绑定/换任（`onBound` → `tools.sync()`）时 `set(agent, names)` 只放行当前指挥官会话；DSH 0.2.x 旧宿主回退 `ctx.tools.register(definition, { when: commanderOnly })`。两条路径都必须经属性访问器（`ctx.inject(['tools'], scoped => scoped.tools)`）保住插件归属；该适配已在 DSH 0.3.0-rc3 隔离 profile 实机验证通过（2026-12-19，临时 Node v24.22.3 + 临时 DSH 0.3.0-rc3 + 临时 DSH_HOME/profile + mock LLM，见 `docs/validation/dsh-0.3.0-rc3-compat-2026-12-19/REPORT.md`）；`output.schema` 必须与真实返回值逐字段一致（`commander_task_dispatch` 用 `oneOf` 覆盖全部 variant），`output.render` 必填——缺一项会被 DSH 运行时拒绝。
- **Client 访问的服务必须写进 `inject`**。Cordis 严格代理会直接抛 `without inject`；晚激活的软依赖（`uiWorkspace`、`uiSession`）走 `src/client/lazy-services.ts`，不在 apply 时捕获。DSH 0.3.x 的 `uiSession.sessionStatus` 是独立服务：通过 `ctx.get('uiSession.sessionStatus')` 解析，并由 `ctx.inject(['uiSession','uiSession.sessionStatus'])` 刷新；旧版普通属性路径保留。改 `inject` 或 `dsh.client` 字段属于 boot 变更，必须重装 + 重启。
- **两半都零运行时依赖**：Host 只 import `node:*` 与相对模块；Client 只用 Web 壳 seed（`react`、`react/jsx-runtime` 等，清单见 HANDOVER §5 的 seed 模块那条），其它依赖打进 bundle 会在浏览器缺模块。Client 产物必须由 `tsdown + tools/dev/wrap-client.mjs` 生成，`lib/` 不入库、不手改。
- **i18n 两份字典同改**：`src/client/locales.ts` 的 zh/en。新增 key 漏一份 `packages/dsh-commander/tests/client/locales.test.ts` 会挂，live 会直接显示 key。
- **live 属用户**：不重启 DSH、不写 `~/.dsh`、不在 live 上跑脚本；验证用一次性 `DSH_HOME`。改完先 `build`；只动已有 client 文件 → 用户硬刷新即可，Host 改动或新增 `lib/` 文件 → 必须重装 + 重启（安装是快照式的，只重启不生效）。

## 验证记录（近期）

| 项 | 结论 | 证据 |
|---|---|---|
| DSH 0.3.0-rc3 适配（v0.4.5，2026-12-19） | 隔离 profile 实机验证通过（工具可见性/看板/主流程） | `docs/validation/dsh-0.3.0-rc3-compat-2026-12-19/REPORT.md` |
| 已删除工作区残留与 `unknown_workspace` 修复（v0.4.6，2026-12-20，task_mxumas9y293a3c） | 单元/集成 1189/1189、typecheck/build/verify-bundle 通过；DSH 0.3.0-rc3 隔离 profile 用 `workspace/delete` RPC 实机回归通过（未触碰 desktop profile / DSH 安装 / `~/.dsh`） | `docs/validation/deleted-workspace-config-2026-12-20/REPORT.md` |
| 外壳浮窗 `unauthorized` 修复（v0.4.7，2026-12-21，task_mxw2r3wfe7da42） | typecheck/build/build:native/verify-bundle 通过，全量 1191/1191；DSH 0.3.0-rc3 隔离 profile 10/10 鉴权与 SSE 用例通过，真实原生壳球窗/面板截图正常（未触碰 desktop profile / DSH 安装 / `~/.dsh`） | `docs/validation/commander-window-unauthorized-2026-12-21/REPORT.md` |
| 外壳待处理提示在全屏 DSH Space 不显示修复（v0.4.12，2026-12-23，task_mxzkcw952d19d5） | typecheck / test 1221/1221 / build / build:native / cargo test 5/5 通过；新壳球窗与气泡窗 layer=25、真实审批气泡探针 PASS；已发版并安装 desktop profile，HMR 新壳 pid 98976；plugin_manager 返回 restart-required（未自动重启，待用户手动重启验收） | `docs/validation/shell-attention-above-fullscreen-2026-12-23/REPORT.md`、`docs/validation/release-v0.4.12-2026-12-23/REPORT.md` |

## 约定

- 提交信息与文档用中文（与现有提交一致）。
- 契约改动先改 `docs/architecture/**`，再改代码。
- 验收/审计结论写到 `docs/validation/**` 对应文档（带日期与证据），不改写既有结论；`docs/eval/frozen/**` 是冻结样本、`tests/artifacts/**` 由脚本生成，两者都不手改。
