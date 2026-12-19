# dsh-commander 适配 DSH 0.3.0-rc3 · 2026-12-19

- 范围：仅本仓库 `dsh-commander` 的代码/元数据/文档与本地静态检查；不安装到当前 desktop profile、不修改当前 DSH 安装或 `~/.dsh`、不提交/推送/打 tag、不改其它插件仓库。
- 目标版本：`@deepseek-ai/dsh@0.3.0-rc.3`（npm 实际包名为 scoped 的 `@deepseek-ai/dsh`，`engines.node: ^24.22.3 || >=26.13.1`）。
- 依据：外部评估 `/Users/lzx/Documents/research/2026-12-18-dsh-0.3.0-rc4-插件兼容性/report.md` 第 1 轮（基于 rc4）对 `dsh-commander` 的 P1 结论；本轮按 rc3 实际包重新核对。

## 1. rc3 实际复核结论（对比 rc4 评估项）

从 npm 官方 registry 下载 `@deepseek-ai/dsh@0.3.0-rc.3` 及 `dsh-tools`、`dsh-app-boot`、`dsh-plan-mode`、`dsh-agent`、`dsh-client-ui-session-status`、`dsh-client-ui-session`、`dsh-web-app` 等 0.3.0-rc.3 包静态核对（解包在 `/tmp/dsh-rc3-compat`）：

| 评估项（rc4 报告） | rc3 实际 | 依据 |
|---|---|---|
| `ctx.tools.register(tool, { when })` 的 `when` 已删除 | **仍存在该问题**：rc3 `ToolsService.register(tool: ToolDefinition)` 单参数；`when`、`resolve/executable/definitions/schemas` 均无；改用 `AgentToolRegistry`（`@deepseek-ai/dsh-tools/pipeline`），`ctx.tools.include(registry)` + `set(agent, names)` | rc3 `dsh-tools/src/index.ts:168,224`；`src/agent-tools.ts`；`docs/upgrade-guide/v0.2.3-alpha.2/tool-registry-roots/guide.zh.md` |
| 客户端 `uiSession.sessionStatus` 未按新服务拆分注入 | **仍存在该问题**：rc3 中 `uiSession.sessionStatus` 是独立 Cordis 服务（`super(ctx, 'uiSession.sessionStatus')`）；读取 `ctx.uiSession.sessionStatus` 未注入 `'uiSession'`/`'uiSession.sessionStatus'` 会被 Cordis strict 代理拒绝；Web 组合 `dsh-web-app` 已加载 `@deepseek-ai/dsh-client-ui-session-status` 行 | rc3 `dsh-client-ui-session-status/src/client/status.ts:78`、`src/client/index.ts:13`；`dsh-client-ui-session/src/client/index.ts:185-189`；`dsh-web-app/cordis.patch.yml:330-331`；`docs/upgrade-guide/v0.2.2-rc.2/session-status-package/guide.zh.md` |
| 版本范围 `engines.dsh: >=0.2.0-rc.2 <0.3.0` 到 0.3.0 正式版会被拒 | 仍需放宽；rc3 兼容检查使用 `semver.satisfies(..., { includePrerelease: true })`，`<0.4.0` 覆盖 `0.3.0-rc.3` 与 `0.3.0`；也会覆盖 `0.4.0` 预发布（如 `0.4.0-rc.1`，因 `<0.4.0` 对预发布用 includePrerelease 语义），但会拒绝 `0.4.0` 正式版 | rc3 `dsh-app-boot/src/plugin-compatibility.ts:52,57-61`；用 rc3 实际 `evaluatePluginCompatibility(manifest, {}, version)` 复算 |

结论：rc3 与 rc4 在这两项 P1 上**无行为差异**；评估报告指出的两个问题在 rc3 上均存在，已按 rc3 实际 API 修复。

## 2. 改动文件与关键 diff 摘要

### Host（工具可见性）

- `packages/dsh-commander/src/host/tools/index.ts`
  - 新增 `loadAgentToolRegistry()`：按 `hostModuleAnchors()` 用 `createRequire().resolve('@deepseek-ai/dsh-tools/pipeline')` 动态加载 rc3 的 `AgentToolRegistry`，不引入静态 `@deepseek-ai/*` 依赖。
  - `install()` 双路径：`tools.include` 存在（rc3）时把 10 个工具注册进 `AgentToolRegistry` 并 `include` 进 `ctx.tools`（仍经 `ctx.inject(['tools'], scoped => scoped.tools)` 属性访问器，保住插件归属）；同时监听 `agent/created`，并在 `agents.list()`、绑定/换任时 `set(agent, names)` 只给当前指挥官会话全部 10 个工具。
  - rc3 找不到 `AgentToolRegistry` 时降级为不注册并输出诊断，**不**静默放开全局可见；DSH 0.2.x 旧宿主（无 `tools.include`）保留 `register(definition, { when: commanderOnly })`。
  - `execute` 内的 `ensureCommanderScope` 二次校验不变。
- `packages/dsh-commander/src/host/index.ts`：`createBindingService({ onBound })` 接通 `commanderTools.sync()`（此时 `commanderTools` 晚绑定），绑定/换任后刷新按 Agent 可见性。
- `packages/dsh-commander/src/host/session/binding.ts`：`commitRotation` 提交后同样触发 `onBound`（换任后旧任收回、新任放行）。
- `packages/dsh-commander/src/client/lazy-services.ts`：`createLazySessionStatus` 优先经 `ctx.get('uiSession.sessionStatus', false)` 解析 rc3 独立服务；旧版 `uiSession.sessionStatus` 普通属性路径保留；读取旧属性被 Cordis 拒绝时降级为空源不抛错。
- `packages/dsh-commander/src/client/index.tsx`：在原有 `ctx.inject(['uiSession'])` 刷新之外，新增 `ctx.inject(['uiSession', 'uiSession.sessionStatus'], () => sessionStatus.refresh())`；0.2.x 无该服务名时动态 inject 不触发，旧路径不受影响。
- `packages/dsh-commander/src/client/{types.ts,board-card.ts}`：注释更新。
- `packages/dsh-commander/package.json`：`version` `0.4.4` → `0.4.5`；`engines.dsh` `>=0.2.0-rc.2 <0.3.0` → `>=0.2.0-rc.2 <0.4.0`（保留原下界）。
- `CHANGELOG.md`：新增 `0.4.5 — 2026-12-19` 兼容 DSH 0.3.0-rc3 条目。
- 契约/交接文档同步：`AGENTS.md`、`docs/ARCHITECTURE.md`、`docs/HANDOVER.md`、`docs/architecture/implementation-plan.md`、`docs/architecture/rotation-contract-patch.md`、`docs/architecture/task-query-design.md`（工具注册/可见性与 sessionStatus 注入口径）。
- 测试：
  - `packages/dsh-commander/tests/unit/tools.test.ts`：新增 rc3 `AgentToolRegistry` 注册/include/按 Agent set、`agent/created`、`sync()` 换任收回/授予、经 scoped tools 访问器 include、加载失败降级不注册 3 条用例。
  - `packages/dsh-commander/tests/integration/tools-agent-registry.test.ts`（新增）：`apply()` 经真实装配路径走 rc3 分支，验证绑定/换任 `onBound → sync()`、`agent/created` 与 `dispose`。
  - `packages/dsh-commander/tests/client/lazy-services.test.ts`：新增 rc3 独立服务优先解析、未注入旧属性抛错安全降级 2 条用例。
  - `packages/dsh-commander/tests/integration/m1-tools-scope.test.ts`：注释标注为 0.2.x 旧路径回归。

## 3. 验证命令与结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS |
| 全量单元/集成/客户端单测 | `pnpm --filter dsh-commander test` | **1183/1183 PASS**，0 fail |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host / client / window；prepare 顺带确认 native 已存在） |
| Client bundle 校验 | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，sizeBytes 1059851 |
| 客户端 smoke harness | `node packages/dsh-commander/tests/client/harness/smoke.mjs packages/dsh-commander/lib/client.js` | 58/58 PASS |
| 客户端全量 harness | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | 仅 `interact.mjs` 273/274（`current-round session row shows workspace and session title` 失败）；**已在 HEAD 副本复跑得到同一失败**，与本次改动无关；其余脚本 PASS。 |
| rc3 真实兼容检查 | 用 rc3 `dsh-app-boot/src/plugin-compatibility.ts` 的 `evaluatePluginCompatibility(manifest, {}, version)` | `0.2.2-rc.3`/`0.3.0-rc.3`/`0.3.0` PASS，`0.4.0-rc.1` PASS（预发布语义），`0.4.0` 正式版会被拒绝 |
| rc3 真实工具栈（临时项目 `/tmp/dsh-rc3-verify`，从 npm 安装 `@deepseek-ai/dsh-tools@0.3.0-rc.3`、`dsh-tool-registry-native@0.3.0-rc.3`、`@deepseek-ai/cordis@4.2.1` 等） | `node /tmp/dsh-rc3-verify/verify-tools.mjs` | PASS：`createCommanderTools.install` 在真实 rc3 `ToolsService` + `NativeToolRegistry` + `AgentToolRegistry` 上注册 10 个工具、只对指挥官 Agent 可见、dispose 后清空；`loadAgentToolRegistry` 解析到真实 rc3 `AgentToolRegistry` |
| rc3 真实 Cordis 注入（临时项目） | `node /tmp/dsh-rc3-verify/verify.mjs` | PASS：真实 rc3 `ToolsService.include` + `AgentToolRegistry.set` 可见性；真实 rc3 Cordis strict 代理拒绝未注入 `uiSession.sessionStatus` 读取，而 `createLazySessionStatus(ctx)` 经 `ctx.get('uiSession.sessionStatus', false)` 成功解析并转发订阅 |
| rc3 隔离 profile 实机验证（第 2 轮统一验证） | 见 `/Users/lzx/Documents/research/2026-12-19-DSH-0.3.0-rc3-8插件隔离验证/report.md` 第 2/7.3/7.4/7.5 节及 `assets/round2/` | **已在 DSH 0.3.0-rc3 隔离 profile 实机验证通过（2026-12-19）**：详见下方「3.1」 |

### 3.1 第 2 轮统一隔离验证（2026-12-19）

- **结论**：8/8 自研插件全部通过，`dsh-commander 0.4.5` 回归通过（看板 UI + create→dispatch→confirm→report→accept 完整流程）。
- **环境**：临时 Node `v24.22.3` + 临时 `@deepseek-ai/dsh@0.3.0-rc.3`（Cordis 4.2.1）+ 临时 `DSH_HOME`/隔离 `web` profile + 临时 `HOME`/`DSH_AGENTS_HOME` + 无头 Chromium 1440×900 + 本地 mock LLM（`127.0.0.1:57322`）；未使用或修改当前 desktop profile、现有 DSH 安装、`~/.dsh` 或任何插件仓库。
- **验证范围与证据**：
  - 看板 UI：五列（待派发/运行中/受阻/待验收/已验收）、筛选、密度切换、回收站渲染正常，无浏览器 console error（`assets/round2/ui-regression.json`、`round2-commander-board.png`）。
  - Host 路由：带 owner cookie `GET /commander/health` 200；未认证 401。
  - 完整流程（真实安装的 0.4.5 bundle + rc3 Host + mock LLM 工具调用，`assets/round2/commander-flow.json` `ok:true`）：bind → `commander_task_create` 创建 `task_mxujj4bb93d02c`（draft）→ `commander_task_dispatch` 首调 `needs_confirmation`（`reason=jev_unavailable`，隔离环境无 Jev key 属预期）→ 确认消息二次调用派发并建工作会话 → 回合结束自动 review + `reportPending` → `commander_task_report` 写出 `acceptance[].state=evidence_present` / `reportSummary` → 人工 `POST /commander/tasks/:id/accept` → 任务 `done`，时间线 `created,status,dispatch,status,report,report,accept`。该流程证明 rc3 `AgentToolRegistry`/`include+set` 工具可见性路径生效。
  - 工具归属：第 2 轮统一验证的能力面板 Tools 页显示 `dsh-commander` 10 个工具（插件归属正确，`assets/round2/cap-rpc.json`、`round2-cap-tools.png`）。
- **观察项（非阻塞、非适配引入）**：测试用任务管理器强制终止整个 DSH 进程组时，`native/supervisor.js` 的 `stopProcess()` 向已终止子进程 stdin 写入 shutdown 帧出现一次 `EPIPE`（仅终止阶段，启动/运行/看板/派发/报告流程期间未出现；本轮不要求修复）。

## 4. 剩余风险 / 未验证项

**已在 DSH 0.3.0-rc3 隔离 profile 实机验证通过（2026-12-19）**：验证环境/范围见 3.1；当前 desktop profile 仍未安装/重启验证（按硬边界不动 desktop profile、DSH 安装和 `~/.dsh`）。剩余未单列验证项：

1. 统一隔离验证使用 mock LLM、未配置 Jev key（派发走 `jev_unavailable` 人工确认分支）；审批卡/问答卡未单列专项 UI 断言（看板与主流程已覆盖且无 console error）。
2. `engines.dsh: >=0.2.0-rc.2 <0.4.0` 按 DSH 实际 `includePrerelease: true` 语义也会放行 `0.4.0` 预发布，正式 `0.4.0` 会被拒绝；若未来要严格拒绝 rc4 等预发布，需要另行调整范围（本轮按任务要求保留简单 `<0.4.0`）。
3. 全量 client harness 的 `interact.mjs` 有 1 条既有失败（HEAD 副本同样失败），非本次改动引入；本次只跑了 smoke（58/58）与全量 harness 其余脚本。
4. 未在当前 desktop profile 安装/重启/验证；本轮没有修改 `~/.dsh` 或 DSH 安装目录。
5. native shell 在测试强制终止进程组时出现一次终止阶段 EPIPE 观察项（见 3.1，非阻塞，后续可单任务加固 `stopProcess()` 给 stdin 挂 error handler）。

## 5. 发布计划与执行（第 2 轮）

- 版本：**`0.4.5`**（patch；仓库既有发布惯例为 patch 递增，如 `0.4.3 → 0.4.4`），`engines.dsh` 同步放宽到 `<0.4.0`。
- 拟用 tag：**`v0.4.5`**（annotated tag，消息沿用 `release: v0.4.5 — 适配 DSH 0.3.0-rc3` 风格；仓库默认分支 `master`）。
- 准备提交的文件（当前工作树改动）：
  - 代码：`packages/dsh-commander/src/host/tools/index.ts`、`src/host/index.ts`、`src/host/session/binding.ts`、`src/client/lazy-services.ts`、`src/client/index.tsx`、`src/client/types.ts`、`src/client/board-card.ts`
  - 元数据：`packages/dsh-commander/package.json`（version 0.4.5 + engines）、`CHANGELOG.md`
  - 测试：`packages/dsh-commander/tests/unit/tools.test.ts`、`tests/integration/tools-agent-registry.test.ts`（新增）、`tests/integration/m1-tools-scope.test.ts`、`tests/client/lazy-services.test.ts`
  - 文档：`AGENTS.md`、`docs/ARCHITECTURE.md`、`docs/HANDOVER.md`、`docs/architecture/implementation-plan.md`、`docs/architecture/rotation-contract-patch.md`、`docs/architecture/task-query-design.md`、本报告 `docs/validation/dsh-0.3.0-rc3-compat-2026-12-19/REPORT.md`
  - 明确不提交：未跟踪的 `prototype/project-dimension/`（保持原样）；`packages/dsh-commander/lib/**` 为构建产物（按仓库约定不入库）。
- 既有惯例的发布步骤：功能提交（代码+测试+文档）→ `chore: release v0.4.5`（`packages/dsh-commander/package.json` version 与 `CHANGELOG.md`；当前工作树已将这两处改好待拆分提交）→ 全量 `typecheck`/`test`/`build`/`build:native` 通过 → 构建 GitHub Release 预构建 tarball（解包删除 `scripts.prepare` 后重打包）→ 上传 shell 二进制/sha256/release tarball → `git push origin master`、`git tag -a v0.4.5 -m ...`、`git push origin v0.4.5`、创建 GitHub Release。
- 第 2 轮统一隔离验证已通过（2026-12-19，见 3.1），按上述计划执行功能提交 → `chore: release v0.4.5` → 全量验证 → Release tarball/资产 → push master 与 tag → GitHub Release；实际 hash/tag/资产结果见 `docs/validation/release-v0.4.5-2026-12-19/REPORT.md`。

### 5.1 第 2 轮发布执行结果（2026-12-19）

- 功能提交：`be6ced0` `fix: 适配 DSH 0.3.0-rc3（AgentToolRegistry / uiSession.sessionStatus / engines）`
- 发版提交：`154a381c8f65edf184d279397b3c437a4c8a5818` `chore: release v0.4.5`
- tag：`v0.4.5`（annotated，对象 `74cf72d8c905506276a366b3b08ead1c25ac0768`）
- 推送：`master` `42b5ee5..154a381` 已推送；tag `v0.4.5` 已推送
- GitHub Release：https://github.com/xx529/dsh-commander/releases/tag/v0.4.5 （`dsh-commander-0.4.5-release.tgz`、`dsh-commander-shell-darwin-arm64`、`.sha256` 三项资产，非 draft/非 prerelease）
- 全量验证（发版提交上）：`typecheck` PASS、`test` 1183/1183 PASS、`build` PASS、`build:native` PASS、`verify-bundle` ok；详见 `docs/validation/release-v0.4.5-2026-12-19/REPORT.md`
- 未安装到当前 desktop profile；未修改当前 DSH 安装与 `~/.dsh`。
