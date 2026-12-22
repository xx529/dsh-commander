# DSH Commander · 开发交接文档（HANDOVER）

> 版本：v1.0　交接时点：**2026-11-18 01:35（Asia/Shanghai）**　编写：architect（只写本文件）
> 读者：后续开发者（人或 agent）。目标：**不回看历史会话**即可接手开发、复跑验证、安全操作 live。
> 约定：**Fact**=已核对命令/文件；**UNVERIFIED**=按现有证据无法确认，需实测；路径除特别说明均为仓库 `/Users/lzx/Documents/GitHub/dsh-commander` 内相对路径。

---

## 1. 一句话现状

**M0/M1/M1R/M2/M3 已实现并通过最终验收（tester 定稿：M1R PASS、M2 PASS、M3 PASS；live UI 物理点击等为环境性 UNVERIFIED，均有单测/集成/65 断言覆盖）；V5 FAIL 但按用户决策豁免——`autoDispatch=false`，每次派发需人工确认；剩余 V6–V8 正式验证、M4 P2、工程收尾（M4 P1 原生壳已实现）。插件已安装在 desktop profile，live 可用（当前 origin 见 `$DSH_WEB_URL`，重启后会变）。**

- 代码：`packages/dsh-commander`（Host + Client 双半），构建产物 `lib/host/**`、`lib/client.js`。
- 测试：`pnpm --filter dsh-commander test` → **229/229 pass**（2026-11-18 11:3x 复跑，node v22.22.2；含本轮 i18n/绑定选择器/性能修复回归）。**2026-11-22 状态机 v1.0 实施后：373/373 pass**（新增 state-machine/dependencies/task-update/task-dependencies 测试；见 §11）。
- 验收：`docs/validation/audit-m0.md` → **M0 整体 PASS（核心）**（M0-1 live 球/面板/点击 PASS；设置页四组/主题/console 为 UNVERIFIED 补验项）；`docs/validation/audit-m1.md` / `m1-accept.md` → **M1 PASS**（M1-1..4 live PASS，M1-5 豁免；确认卡「采用建议」物理点击 UNVERIFIED，以等效 `[dispatch-confirm]` 消息证据替代）。
- **本轮 hotfix（用户 live 反馈 3 项，2026-11-18 11:3x）**：① 看板/抽屉/审批卡/系统消息 **i18n key 直出** → `locales` 补齐 **81 key** + 防回归测试，client 最终 sha `07d9af06a984e583…`（246,540B）；② 设置页「**选择已有会话**」从 M0 占位到完整实现（`GET /commander/sessions?workspaceId=…&limit=20`，返回 title/createdAt/lastActiveAt，冷会话 `bindSelect` 支持、错误码映射）——**用户 live 实机确认「绑定和切换可以了」= live UI PASS**；③ **会话列表性能回归** 41–64s → 0.18–1.2s（registry ids + 标题快照按 limit 分块并行；旧冷首调 52.9s → 0.23–0.33s）。
- **R1 会话轮换（2026-11-19，已实现 + 自测）**：默认关闭；启用后按 **1–7 天**周期在指挥官 `turn/end`（投递前兜底）换任；新会话通过 `agent.inject()` 收到**确定性交接简报**（本周期任务 + 未完成 + 用户最近原话，≤4096 字），旧会话标 `retired` 保留、可绑回；手动「绑定到新会话」**不生成简报**（2026-11-20 hotfix：简报窗口改为「至少覆盖一个周期」，修掉首次换任空窗；页脚不再提示打开旧任会话；2026-11-24 hotfix：到期时间改为自然日本地 00:00 对齐；2026-11-26：换任后新会话标题写 `第 N 任 · YYYY-MM-DD`（本地日期，`sessionController.rename` 钉住，失败只 warn 不阻断交接）；同日新增 `rotation.toolAudit`（默认开）：若装了 dsh-trace-inspect，换代给新会话预置其「工具审计」，经其本机路由 `POST /trace-inspect/api/tool-audit`，404/失败静默或 warn、不阻断换代；同日第二轮：`rotation.enabled=true` 时手动「绑定到新会话」与换代对齐标题/工具审计（含首任 `第 1 任`，仍不生成简报），并修复绑定写回丢失 `toolAudit` 的问题）。契约 `docs/architecture/rotation-contract-patch.md`，证据 `docs/validation/rotation-implementation.md`（首轮单测 407/407；2026-11-26 第二轮全量 471/471、rotation 集成 21/21、r1 e2e 18/18、typecheck/build PASS）。**Host 改动 + 新增 `lib/host/rotation/*` → 必须重装 + 重启 DSH；client 改需硬刷新。**
- **侧栏入口（2026-11-19，用户要求）**：DSH 左侧栏新增「**任务看板**」行 → `sidebar.panellist` `id:'commander-board'`、`order:40`（插件 0 / 自动化任务 10 / 上下文洞察 20 / 能力面板 30 之后，「更多」之前）；图标为内联 SVG（零依赖），label 走新 key `board.nav`。实现 `src/client/board-nav.ts` + `BoardNavIcon.tsx`，回归 `tests/client/nav.test.ts` + harness `smoke.mjs`（49/49）。本次只重建已有文件；live 安装是 `link:`（`~/.dsh/profiles/desktop/node_modules/dsh-commander` 符号链接到仓库包），`lib/client.js` sha `95819e32c42a72f…`（349,125B）已即时可读 → **用户硬刷新即可，无需重装/重启**。
- 新增：**M1R（自定义 attach）= PASS**（e2e 33/33、live 确认卡渲染 + attach 等效消息派发 PASS；物理点击 UNVERIFIED）；**M2（看板）= PASS**（e2e 25/25、devops 65 ASSERT、live Host 只读 PASS；live 看板 UI 点击/拖拽/回收站 UNVERIFIED）；**M3（闭环）= PASS**（e2e 25/25、单测 201/201、harness 43/43+92/92、live Host 只读 PASS；live 审批卡/accept-rework/角标 UI UNVERIFIED）；契约复核 `docs/architecture/m2m3-review.md` → **PASS，HIGH=0（HIGH-1 已修复）**；3 个 MEDIUM 按 Lead 裁决记为 known limitations（见 §5 第 11 条）。验收文档 sha 见 §5 第 12 条。
- 门禁：V0 = **FAIL**（V5 v2 不达 85%/70%/95%/40%）；用户 2026-11-17 决策：**忽略 V5、降级全确认、继续 M0→M1**；`docs/validation/V0-GATE.md` 保留裁定与重开门条件。
- 仓库：分支 `master`，HEAD `d8d1543`（2026-11-17 14:40），**工作树有 38 项未提交改动（含本文件 docs/HANDOVER.md，未跟踪）**（见 §6 收尾）。

---

## 2. 交付物索引

### 2.1 代码（`packages/dsh-commander/`）

| 路径 | 内容 |
|---|---|
| `package.json` | 双半 manifest：`dsh.bundle.patch` + `dsh.client`（platform web、immediately、inject 三项：ui-layout / ui-settings / **dsh-client-locale**） |
| `cordis.patch.yml` | 插入 Host 行 `id: commander, name: dsh-commander` |
| `src/host/index.ts` | 组合根：`inject=['storageDomain','webServer']`（其余 `ctx.get` 软解析）；domain open → store → binding → messages/SSE → deliver → 订阅 → API |
| `src/host/domain.ts` / `schema.ts` / `store/*` | commander 域 7 表（per-record）：`config/workspaces/commands/tasks/dispatches/board_edits/sessions`；key 归一化、单写者、version 自增 |
| `src/host/api/*` | `/commander/*` 前缀路由、SSE hub、快照、校验、错误 envelope、requestId 幂等 LRU |
| `src/host/session/*` | 绑定/重绑/懒 resume、消息环（≤500/快照 200）、`session/event` 订阅（assistant 文本→SSE；turn/start|end→busy）、投递（`prompt` 保留 receiver + AbortSignal） |
| `src/host/dispatch/*`、`jev/*` | M1：候选构造/Jev 客户端/全确认决策/spawn/能力 auto |
| `src/host/tools/*` | 六工具（仅指挥官会话作用域）：`commander_task_create/get/update/dispatch/list/report`；状态写入统一经 `src/host/tasks/state-machine.ts` |
| `src/client/index.tsx` | Client apply：`inject=['slots','locale']`；**先注册槽位**，再启 transport/locale；apply try/catch + `[dsh-commander] client apply …` 诊断日志 |
| `src/client/{Overlay,SettingsSection,store,state,styles,locales,types}.tsx/ts` | `shell.overlay` 球+面板（56px/420×660、pointer-events:auto）、`settings.section` 设置骨架、SSE store、设计令牌样式 |
| `lib/host/**`、`lib/client.js` | 构建产物（client 为官方 ModuleLoader 包裹：`window.__ModuleLoader__.load({id:"dsh-commander",factory})`） |
| `tests/{unit,integration,client,fakes,e2e}` | 142 条测试（含真实 Host e2e `tests/e2e/m0-e2e.mjs`、`m1-e2e.mjs`） |

### 2.2 构建/开发工具（`tools/`）

| 路径 | 用途 |
|---|---|
| `tools/dev/wrap-client.mjs` | 把 tsdown CJS 产物包成 DSH Client 官方 wrapper（`pnpm build:client` 自动调用） |
| `tools/dev/verify-bundle.mjs <client.js> <pkg>` | 校验 wrapper id/export/react external |
| `tools/dev/client-repro.sh` | **隔离 web + 无头 Chrome/CDP** 复现 client 加载与 console（M0-1/无 UI 问题首选） |
| `tools/dev/check-m1-tools.sh` / `check-m1-increment.sh` / `check-m0-api.sh` | 隔离 Host API 形状/工具注册/增量回归检查 |
| `tools/dev/install-live-m0.sh` | live 安装**预检**（产物/lib 文件集一致性/profile 快照/基线）；不写 live |
| `tools/dev/verify-live-m0.mjs` | live 健康检查（health/state/config/boot graph/bundle）；用法见 §3.4 |
| `tools/dev/cdp-probe.mjs` | 通用无头 Chrome CDP console/截图探针（`client-repro.sh` 使用） |
| `tools/dev/native-*.mjs` | 原生壳真机探针：`native-shell-smoke`（握手/页面/退出）、`native-ipc-probe`（`set_mode` + 球窗恒定 76×76）、`native-window-probe`（真实窗口 bundle 打数据面）、`native-shell-shot`（截图）、`native-focus-probe`（**球窗不得有键盘焦点/焦点环**，v0.7 回归护栏） |
| `tools/dev/spike-build.sh` / `smoke-m0.sh` | 构建 spike / M0 快速冒烟 |
| `tools/validation/scripts/{setup-probe-env,run-v1..v4,live-state}.sh` | V1–V4 隔离探针环境与复跑（`DSH_HOME` 隔离，不碰 live） |
| `tools/eval/**`、`tools/jev-eval.mjs` | V5 评测（build/audit/validate cases、live/mock 评估） |

### 2.3 验证与审计（`docs/validation/`，关键 12 份）

| 文件 | 内容 |
|---|---|
| `V0-GATE.md` | V0 门禁最终记录（FAIL、裁定、限制、**重开门条件**、复跑入口） |
| `v1-capability-panel.md` … `v5-jev-dispatch.md` | V1–V5 验证记录（V1–V4 PASS；V5 FAIL） |
| `audit-m0.md` / `m0-accept.md` / `m0-live-install.md` | M0 独立复核 / 验收清单 / live 安装与升级回滚、hardlink 注意 |
| `audit-m1.md` / `m1-accept.md` / `m1-boot.md` | M1 独立复核（H1–H5 修复闭环）/ 验收实测 / 真实 Host boot 与 live 更新步骤 |
| `m1-artifacts/client-load-repro.md` + `m1-artifacts/client-repro/` | client 无球根因（locale 未注入）无头复现与修复验证（console 原文/截图） |
| `docs/architecture/client-load-audit.md` | 该问题的静态审计 + 注入最小集 + 修复记录 |
| `audit-V5-v2*.md`、`audit-V5-rootcause.md`、`audit-V1-V4.md` | V5 v2 审计/根因盲评/V1–V4 复跑审计 |

### 2.4 架构与契约（`docs/architecture/`）

| 文件 | 作用 |
|---|---|
| `implementation-plan.md` | **主蓝图**（M0/M1/M2/M3 模块、契约、验收、构建/测试/安装；§8 HTTP+SSE、§9 全确认派发、§11 验收映射、§15 裁定记录） |
| `m0-contract-patch.md` | M0 实现期补丁（消息通道/设置接口 schema/M0 验收执行口径；§7 实现对齐补记） |
| `m1-contract-patch.md` | M1 补丁（全确认语义/确认卡消息协议/pendingDispatch/任务详情/能力结果口径） |
| `m2m3-contract-patch.md` / `m2m3-review.md` | M1R/M2/M3 实现契约（sha 28a1c1d7…，已合入 plan）/ 契约复核（PASS，HIGH=1） |
| `m0-review.md` / `client-load-audit.md` / `v5-review.md` / `v5-reopen-plan.md` / `validation-protocol.md` | M0 两轮契约复核 / client 加载审计 / V5 方法学复核 / V5 重开方案 / V0 验证协议 |

### 2.5 产品/研究/原型/评测

- `docs/PRODUCT-DESIGN.md`（v1.8）、`docs/ARCHITECTURE.md`（v2.4，含 `board_edits` 平台修正）、`docs/NEXT-PHASE.md`（冻结决策 §2、M2/M3 范围、停止条件）。
- `prototype/`：`app/index.html` 可交互原型 + `screens/` + `shots/`（视觉参照；无 Figma）。
- `research/notes/dsh-capabilities.md`（DSH 扩展点实证）、`docs/research/{validation-env,capability-panel-api}.md`（隔离环境/能力面板契约）。
- `docs/eval/`：`frozen/`（V5 冻结案例 + manifest，**只读**）、`report-v2.md`（V5 权威结论）、`diagnostics-v3.md`（FAIL 诊断实验）。
- `docs/tasks/htdot-order-export-switch/`：M1 live 测试任务的过程产物（测试数据，可清理）。

---

## 3. 快速上手（复制即用；命令均已核对存在）

### 3.1 依赖 / 构建 / 类型检查 / 测试

```bash
cd /Users/lzx/Documents/GitHub/dsh-commander
pnpm install
pnpm --filter dsh-commander build       # = build:host(tsc→lib/host) + build:client(tsdown→CJS + wrap→lib/client.js)
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test        # 2026-11-19 复跑 277/277 pass
pnpm --filter dsh-commander build:native # 可选：macOS 原生壳（Rust + Xcode CLT；产物 native/dist/<platform>-<arch>/）
bash tools/dev/install-native-shell.sh  # 只读预检：产物/签名/profile 现状 + 打印安装命令
node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander   # wrapper 校验
```

> 环境：本机 PATH `node v22.22.2` + `pnpm 11.x`（以上命令在此环境通过）；DSH 自身运行在其安装目录的 Node 上。构建产物：`lib/host/**/*.js`、`lib/client.js`（约 131KB）。

### 3.2 隔离开发/复跑（**不碰 live**，全部用一次性 `DSH_HOME`）

```bash
# client 半加载/console/截图（无头 Chrome/CDP；M0-1 无 UI 问题首选）
bash tools/dev/client-repro.sh                 # PROBE_ROOT=/tmp/client-repro 可覆盖；OUTDIR 可覆盖
# M1 API/工具/增量回归（隔离 web profile + 本地包）
bash tools/dev/check-m1-tools.sh
bash tools/dev/check-m1-increment.sh
# V1–V4 探针环境与复跑
bash tools/validation/scripts/setup-probe-env.sh
bash tools/validation/scripts/run-v1.sh        # 同理 run-v2.sh/run-v3.sh/run-v4.sh
# 真实 Host e2e（隔离 profile）
node packages/dsh-commander/tests/e2e/m0-e2e.mjs
node packages/dsh-commander/tests/e2e/m1-e2e.mjs
node packages/dsh-commander/tests/e2e/m2-e2e.mjs   # M2 看板（如存在；实现任务产出）
node packages/dsh-commander/tests/e2e/m3-e2e.mjs   # M3 闭环（如存在；实现任务产出）
# V1–V4 证据审计/断言（只读 docs 证据）
node tests/validation/run-all.mjs              # 加 --run 独立复跑；--base rerun 断言复跑输出
```

### 3.3 live 安装 / 升级 / 回滚（**live 操作属用户/Lead**；重启会中断当前会话/agent）

```bash
# 预检（只读；不写 live）：产物 + lib 文件集一致性 + profile 快照
bash tools/dev/install-live-m0.sh

# 首次安装（用户终端；绝对路径）
dsh plugin --profile desktop add /Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander
dsh --profile desktop --dump-config | grep -n -A3 "dsh-commander"   # 应出现 commander host 行

# 发布安装约定（2026-12-01 起，以根目录 AGENTS.md「发布与安装」为准）：
#  dsh-commander 一律通过 GitHub Release 预构建 tarball 安装：
#  https://github.com/xx529/dsh-commander/releases/download/v<版本>/dsh-commander-<版本>-release.tgz
#  不再使用 github:<repo>#<tag>（git spec/prepare 易 600s 超时，且需放行构建脚本）。
#  下面的本地路径安装只用于开发/紧急回滚，不是正式发布路径。

# 升级规则（重要，见 §5 坑 1）：
#  - 仅"已存在文件"的改动（重建同名文件）会经 hardlink 更新 → 用户硬刷新页面即可（client）
#  - 新增 lib 文件 / Host 代码变更 / dsh.client.inject 变更 → 必须重装 + 重启 DSH：
#      plugin_manager: remove_bundle + install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander
#      等价 CLI：dsh plugin --profile desktop remove dsh-commander && dsh plugin --profile desktop add <绝对包路径>
#  - 只重启 DSH（不重装）只加载"安装时已存在的 JS"；新文件不会进入副本（M1 事故根因 ERR_MODULE_NOT_FOUND）

# 回滚
dsh plugin --profile desktop remove dsh-commander    # 或 plugin_manager remove_bundle；随后重启 DSH
# commander 存储域数据保留在 ~/.dsh/storages（域 commander），重装可读回
```

### 3.4 live 健康检查

```bash
# 轻量（loopback 可直接访问；当前 origin 以 $DSH_WEB_URL 为准）
curl -s "$DSH_WEB_URL/commander/health"     # {"ok":true,"version":"0.1.0","panel":"present","binding":"bound"}
curl -s "$DSH_WEB_URL/commander/state" | head -c 400
curl -s "$DSH_WEB_URL/commander/config"     # 只读视图（不含 Jev Key）

# 完整检查（含页面 boot graph / client bundle wrapper；需要带 token 的页面地址）
node tools/dev/verify-live-m0.mjs --url 'http://127.0.0.1:<PORT>/?token=…'
node tools/dev/verify-live-m0.mjs --origin http://127.0.0.1:<PORT> --token '…'
DSH_WEB_URL=http://127.0.0.1:<PORT> DSH_WEB_TOKEN=… node tools/dev/verify-live-m0.mjs
# ⚠ 已知：该脚本的 EXPECTED_INJECT 仍是 H3a 的两项（ui-layout/ui-settings），client 修 TOP1 后 boot graph 为三项
#    （+@deepseek-ai/dsh-client-locale）→ 该项断言会报 FAIL、脚本 exit 1（其余断言仍有效）。需 devops 更新常量。
```

---

## 4. 架构与契约（后续改动必须遵守；细节以 `docs/architecture/implementation-plan.md` 为准）

### 4.1 双半 bundle

- **Host 半**：`tsc` → `lib/host/**`（ESM，零第三方运行时依赖；只 import `node:*` 与相对模块）。
- **Client 半**：`tsdown` → CJS → `tools/dev/wrap-client.mjs` 包裹为 `window.__ModuleLoader__.load({id:"dsh-commander",factory:require=>…})`；只 `require("react")`/`react/jsx-runtime`（浏览器模块表提供）；`exports.apply/inject`。
- `package.json dsh.client`：`platform:"web"`、`immediately:true`、`inject:[ui-layout, ui-settings, dsh-client-locale]`（**改动 boot 期字段需重启 DSH**）。
- 真实 Client apply 里**访问任何服务都必须在 `inject` 声明**（Cordis 严格代理：未注入直接 throw）；当前 `inject=['slots','locale']`，并先注册槽位、后启 transport/locale（详见 §5 坑 2）。

### 4.2 commander 存储域（v0.4 起：config JSON + 业务表 SQLite）

> **2026-12-12 v0.4 修订**：`tasks/dispatches/sessions/workspaces/board_edits` 已迁 SQLite（`<DSH_HOME>/storages/commander/commander.sqlite3`），`config` 仍为 per-record JSON；`commands` 死表已删除。本文下方 7 表表格只适用于 ≤ v0.3.33，新契约见 `docs/architecture/sqlite-storage.md`。

| 表 | key | 内容 |
|---|---|---|
| `config` | `singleton` | 绑定、Jev 配置、board、ui |
| `workspaces` | workspaceId | 白名单/摘要/能力策略 |
| `commands` | commandId | 用户原话、会话、seq |
| `tasks` | taskId | **权威任务记录**（状态 + 有界 timeline ≤100） |
| `dispatches` | decisionId | 候选/Jev 输出/最终选择（终态） |
| `board_edits` | editId | 人工看板改动 + 注入状态（**表名是 `board_edits`**，Lead 平台契约裁定） |
| `sessions` | `<workspaceId>__<sessionId>` | 会话↔任务↔角色、lastInjected |

规则：单写者（Host）；单记录 `update` + 应用层 `version`；key 归一化 `[a-zA-Z0-9_-]+`（非法字符替换 + `--sha1` 后缀）；**不新增表/事件类型**；域数据在 `~/.dsh/storages`（route `commander`）。

### 4.3 `/commander/*` 路由 + SSE

| 路由 | 说明 |
|---|---|
| `GET /commander/health` | `{ok,version,panel:'present'|'absent',binding:'bound'|'broken'|'unbound'}` |
| `GET /commander/state` | 快照；`Accept: text/event-stream` 升级 SSE（首帧 snapshot） |
| `GET /commander/config` | 只读可展示配置（无 Jev Key 明文；加法只读路由） |
| `PUT /commander/config` / `PUT /commander/workspaces` | 设置保存（严格拒绝未知字段；不含明文 key） |
| `POST /commander/binding` | `{mode:'new'|'select', workspaceId?|cwd?, sessionId?, agentPreset?}` |
| `POST /commander/message` | **面板消息唯一通道**：`{text≤8192, requestId, injection?}` → 绑定校验；普通消息 `sessionController.prompt({mode:'queue'})`，`injection:'dispatch-confirm'` 走上下文注入（自定义 `source.kind`，不进用户消息） |
| `GET /commander/tasks/:id` | M1 任务详情（dispatch/capabilities/timeline/acceptance/sessions） |
| `POST /commander/jev/test` | M1 Jev 连通性探针（不回传 key） |
| M1R | `GET /commander/sessions?workspaceId=&limit=` | 自定义确认 attach 的只读会话列表（顶层非归档/非子 agent） |
| M2 | `PATCH /commander/board/tasks/:id` | 人工改看板：`{field,value,editId,requestId}`；`done/archived` 拒绝；写 tasks+board_edits；30s 合并注入 `[board-edit]` |
| M2 | `POST /commander/tasks/:id/archive` / `restore` | 归档（review/done/cancelled→archived）/ 恢复（archived→draft） |
| M2 | `GET /commander/archive?limit=&cursor=` | 回收站列表（archived/cancelled） |
| M3 | `POST /commander/tasks/:id/accept` | 唯一验收入口（review→done，仅人） |
| M3 | `POST /commander/tasks/:id/rework` | 返工：先投递续做 brief，成功才 review→running；失败 502 不改状态 |

SSE 事件：`snapshot`、`heartbeat`(15s)、`commander.message`、`commander.status`、`dispatch.updated`、`task.updated`、`tasks.changed`、`binding.updated`、`capability.applied`、`native.approval`、`native.question`、`native-shell.status`、`bye`（插件卸载）。快照：`binding/commanderStatus/commanderBusy/panel/counts/tasks/messages(≤200)/workspaces/pendingDispatch/metrics/rev`；M2 增 `tasks[].sessionCount/acceptanceCount/evidenceInsufficientCount` + 顶层 `archiveSummary`（`tasks[].stale` 已于 2026-11-24 移除，见 §12）；M3 增 `workSessions`（≤200，审批卡用）。
错误码：`invalid_request/not_found/conflict/panel_unavailable/storage_error/internal/binding_required/binding_broken/prompt_failed/workspace_conflict/preset_unknown/create_failed/decision_expired/decision_required`。

> **DSH 0.3.x 路由鉴权（v0.4.7 起）**：`/commander` 前缀注册带 `auth` 选择器；仅持有有效 commander 壳窗 token（窗口页 query、`commander_window` cookie 或 `X-Commander-Window-Token` 头）的请求按 `anonymous` 放行，其余仍走 DSH `required` 鉴权。未声明 `auth` 会被 rc3 WebServer 默认 `required` 在 handler 前返回 401 `unauthorized`；详见 `docs/validation/commander-window-unauthorized-2026-12-21/REPORT.md`。

### 4.4 面板消息唯一通道（禁止改回 client 直连）

- 发送只能 `POST /commander/message`；回复/状态由 Host 订阅指挥官会话 `session/event` 后经 SSE 推回（`commander.message`：user echo `messageId=requestId`、assistant `asst_<turn>_<seq>`；`commander.status` busy/lastTurnId）。
- **禁止** client 直连 `ctx.remote.session.prompt`/自行轮询取消息（H3 裁定；bundle 内 `session.prompt/getRemote` 必须为 0）。client 唯一允许的轮询是 **SSE 不可用时的只读快照降级**（3s，`GET /commander/state`，不发消息）。
- 404/405 → client 显示「Host/插件版本不匹配，请升级 dsh-commander 后重启 DSH」，不做任何回退直连。

### 4.5 指挥官工具（M1，仅指挥官会话作用域）

`commander_task_create` / `commander_task_get` / `commander_task_update` / `commander_task_dispatch` / `commander_task_list` / `commander_task_report` / `commander_workspace_list` / `commander_workspace_update` / `commander_session_list`；`accept`/`archive`/`restore`/`cancel`/`pause` 是**人专用 HTTP 路由**，不是模型工具。`commander_task_update` 只接受 action enum（edit/set_dependencies/block/cancel/recover）且必带 `expectedRevision`，不再接受裸 `status`；`commander_workspace_update` 只写工作区摘要（与设置页同一字段，`summarySource='model'`），不动白名单/策略。工具：
- 插件 `apply` 里注册一次（归属=插件，工具面板才认；**不要**注册到 agent 作用域，见坑 18）：DSH 0.3.x 使用 `AgentToolRegistry` + `ctx.tools.include(registry)`，在加载、`agent/created`、绑定/换任时 `set(agent, names)` 只放行当前指挥官会话；DSH 0.2.x 旧宿主回退 `ctx.tools.register(definition, { when: commanderOnly })`（`when` 每次 step 读当前绑定，身份判定回退 `agent.id`/`session.id`，见坑 4）；每个 `execute` 仍做 `ensureCommanderScope` 二次校验；
- `commander_task_dispatch` 的 `output.schema` 必须用 `oneOf` 完整覆盖 `rejected/needs_confirmation/dispatched` 三 variant（DSH 运行时严格校验，见坑 3）；`output.render` 决定模型可见内容；
- 模型可见性判据用「真实模型调用 + state.tasks」验证，**不要用 `tools.schemas()`**（不反映动态注册）。
- M3 `commander_task_report` 的 seq 区间/derivedFromSeq 越界必须拒绝；`delivered/partial` 需 ≥1 条 acceptance（**HIGH-1 已修复**：`tools/index.ts` review 空 acceptance → invalid_request 且不写 task；单测 201/201 通过）。

### 4.6 全确认派发（用户决策；不得擅自开 auto）

- `DEFAULTS.autoDispatch=false`（运行期常量；**不改 `ConfigRecord` 冻结 schema**）；`ConfigRecord.jev.threshold/confidenceFloor` 只作提示/推荐，不用于放行。
- 首次 `commander_task_dispatch` **恒** `needs_confirmation`：`decisionId`（确定性 `dec_`+sha256(taskId+'\0'+requestId) 前24hex）、`candidates≤8`、`recommendation`、`scores{pWorkspace,pSession,pMax=min,concentration=min}`、`reason ∈ {user_confirm_required,jev_unavailable,low_confidence,decision_required}`、`expiresAt=+30min`。
- 二次 `commander_task_dispatch({taskId, decisionId, confirmTarget, requestId})`（或"唯一 pending 下原 candidate+requestId"）→ 校验未过期/未用/归属 → create/attach → `prompt(prompt 原文)` → `dispatched`、任务 `queued`；`turn/start` 后 `running`。工作会话消息全文由指挥官写（`prompt`），Host 零拼接、零截断（见 §13）。
- 决策仅内存 TTL 30m（重启/过期 → `decision_expired`，要求指挥官重新派发）；同一 decision 只提交一次（重复调用幂等回放首次结果）；`requestId` 5min 幂等（工具层 LRU）。
- 确认卡 UI 三动作（采用/自定义/取消）经 `POST /commander/message` 带 `injection:'dispatch-confirm'` 发送（`[dispatch-confirm] … decisionId/taskId/target`）；Host 以 `source.kind='commander-dispatch-confirm'` 上下文消息投递，不写用户消息，**不新增确认路由**（详见 `m1-contract-patch.md` §2）。

### 4.7 能力选择（面板软依赖）

- 只在 **新建会话 + `workspace.capabilityPolicy.mode='auto'`** 时调：解析 `ctx.get('capabilityPanel')`（兼容 thunk）→ 校验 `jev.rank/apply` 是 function → 取 `getConfig().decisionThreshold`（默认 0.5）→ rank → plan（`applicable && score≥threshold`，提交 `{id,kind,name,enabled:true}`）→ apply → prompt。
- 结果写 `TaskRecord.capabilities`：`enabled` 只写**提交给 apply 的 plan 项 name**（不写计数、不增字段），`disabled=[]`；冷会话 `pending:true` 记 `applied + reason=pending_replay_on_agent_created`；面板缺失/rank/apply 失败 → `status='fallback' + reason`，**继续派发**（不 blocked）。
- 面板不读/不写其配置文件；派发 Jev（工作区/会话）与能力面板 Jev 配置完全分离。

### 4.8 `turn/end` 最后回复注入（M3，已实现）

- M1/M2 只订阅 `turn/start` 做机械状态更新；**M3 已启用 turn/end 注入**（`src/host/trigger/injection.ts`：work 会话+允许 reason+无未配对 approval/asked+userQuestions.active 空；取最后 assistant；事件源 `readSessionEvents()`（`ctx.sessionQuery.readSession` → live `Session.snapshotEvents` → 旧 `events` 兜底）；格式 `[session-reply] …\n---\ntaskId/sessionId/turnId/seq/truncated`；整条 ≤8KB（头 6KB + 尾 + 元数据行；超了过不了投递上限 8192）；去重 `<sessionId>:<turnId>:<lastSeq>` 写 `lastInjected`；忙/在途按 session 合并；失败补一次；不写任务记录、不轮询）。
- 口径与细节以 `m2m3-contract-patch.md` §3.1 + `implementation-plan.md` §7 为准；**known limitation**：`sessionProjections` 缺失时 pending 判定 fail-open（Lead 裁决保留 + 计 metric，不静默丢最后回复）。

---

## 5. 已知限制与坑（务必读）

1. **安装副本是"快照式"，hardlink 只覆盖安装时已存在的文件**：`dsh plugin add file:` / `install_bundle` 安装时复制/硬链；之后 `tsc` 原子写会**断开 hardlink**。新增文件（如 M1 的 `lib/host/dispatch/*.js`）不会进入 live 副本 → 运行时报 `ERR_MODULE_NOT_FOUND`/无球。**新增文件 / Host 改动 / `dsh.client.inject` 改动必须重装 + 重启**；仅硬刷新只能更新"已存在且 hardlink 未断"的 client 文件。核对命令见 `docs/validation/m0-live-install.md` §7.6。
2. **Client `inject` 必须包含实际访问的服务**：曾因 `inject=['slots']` 却直接读 `ctx.locale`，Cordis 抛 `cannot get property "locale" without inject` → apply 在槽位注册前中断 → **无悬浮球**（`docs/architecture/client-load-audit.md`、`docs/validation/m1-artifacts/client-load-repro.md`）。当前修复：`inject=['slots','locale']`、先注册槽位再启 transport/locale、try/catch + `console.info('[dsh-commander] client apply begin/…')` 诊断。**jsdom/fake harness 不会复现该错误**（假 ctx 不执行 Cordis 严格代理），client 改动请用 `tools/dev/client-repro.sh`（无头 Chrome）验证。
3. **工具 output 契约**：`defineTool` 的 `output.schema` 必须与真实返回**完全一致**（DSH 运行时校验；M1 曾因 `commander_task_dispatch` 三 variant 字段不全被 DSH 运行时拒绝）；**同一类事故 2026-12-10 再现（v0.3.20）**：`commander_task_create` schema 新增必填字段但 execute 没返回、`commander_task_get` execute 新增字段但 schema 没声明（两边都是 `additionalProperties:false`）→ 两者都对任意卡报 `must match exactly one oneOf branch (matched 0)`，**写入已落库却把 taskId 丢掉**；现由 `tests/unit/tool-output-schema.test.ts` 用真实 `defineTool` + `validateJsonSchemaValue` 覆盖 9 个工具的返回（含 create/get/错误分支）。详见 `docs/validation/tool-output-schema-hotfix-2026-12-10/REPORT.md`。`output.render` 缺失会在真实 `defineTool` 抛 `Cannot read properties of undefined (reading 'render')`；`render` 决定模型可见内容（`commander_task_list` 曾因渲染遗漏 workspaces 导致模型不可见）。**必须补"经真实 tools 注册后校验返回值"的测试**（不能只单测 service 直调）。
4. **身份判定**：commander 会话判定/工具注册作用域需用 `agent.id` 回退（`session.id` 不总是可用）；M1 已修，改动工具/作用域时勿回归。
5. **`tools.schemas()` 不反映动态 `register()`**：不能作为"工具是否注册/可见"的判据（devops 曾据此误报）；用真实模型调用或 state 判。
6. **全确认模式的清尾/竞态**：确认成功后 `pendingDispatch` 必须清空（H3 已修）；`turn/start→running` 有竞态（H4 已修）；`dispatched.target` 只能含 `{workspaceId,mode,sessionId?}`（H5 已修，勿再把内部候选字段塞进去）。
7. **UNVERIFIED（live）**：M1「采用建议/自定义/取消」**物理点击**（AX 对 web 内容未触发；已有等效 `[dispatch-confirm]` 消息证据）；设置页四组/主题/发送按钮/console 截图；`verify-live-m0.mjs` 页面 boot graph 需带 token URL，且其 `EXPECTED_INJECT` 仍是两项（见 §3.4，会误报 exit 1）。
8. **V5 不能当 PASS**：V5 v2 指标（gate 工作区 14.3% / attach 5.6% / 模式 50% / 全对 7.1%，无 95%×40% 组合）FAIL 仍保留；按用户决策仅"豁免 auto 门禁"。**不要擅自开 autoDispatch**；重开门条件见 `docs/validation/V0-GATE.md` §6（按被测消息时间重冻结新 sha、不得复用 `872cb12d…`、标签复核、B 模式重跑 C2–C6；阈值不放宽）。
9. **Client 报错只进 DevTools console，不写 Host 日志/文件**：无球/白屏类问题必须看页面 console（关键字 `without inject`、`slot entry crashed`、`client-modules:`）与 `window.__DSH_BOOT__.entries`；`/commander/health` 200 不能证明 client apply 成功。
10. **live 操作属用户**：安装/重启/卸载会中断当前会话/agent；不要在 agent 内擅自重启 DSH 或写 `~/.dsh`。
11. **M2/M3 复核结论（`docs/architecture/m2m3-review.md`，2026-11-18）**：**HIGH-1 已关闭**（`commander_task_report` review 空 acceptance → invalid_request，单测 201/201；`blocked/no_progress` 允许空；architect 复跑 201/201 确认）。**3 个 MEDIUM 按 Lead 裁决全部记为 known limitations，不阻塞交付**：
    - **board PATCH 先写 task 后写 board_edits（非原子）**：接受；失败最多"任务已改但缺一次注入同步"，不产生孤儿 edit/错误注入；后续可事务化。
    - **注入 pending 判定在 `sessionProjections` 缺失时 fail-open**：**保留**（不静默丢最后回复）；已实施 metric `projectionUnavailable`（fail-open 仍注入、仅计数，快照 `metrics` 可见）。
    - **rework prompt 成功但版本冲突返回 conflict（brief 已发）**：**M5 已修**——续派不再直接 prompt 工作会话；`finishDispatch` 对 `turn/start` 顶掉 task.version 的竞态按最新 version 重试（≤3 次），避免第一次失败、brief 已发、重试又发一遍。
    LOW（不阻塞）：`dispatch/service.ts:615` 注释与实现不符、board-edit 投递成功但标记前崩溃可能重复一次、注入去重比较用 `>=`（更严）。
12. **M1R/M2/M3 最终验收状态（2026-11-18 tester 定稿）**：**M1R PASS / M2 PASS / M3 PASS**。live Host 只读均 PASS（health/state/archive/sessions 新字段、metrics 含 `projectionUnavailable`、pending=null）；**live UI 物理交互为环境性 UNVERIFIED**（agent-desktop AXPress 对 web 内容无效果、System Events 坐标点击不触发、DevTools DOM 点击被外部 JS 干扰），替代取证为隔离 harness（43/43+92/92）+ e2e + 单测/集成。
    - **UNVERIFIED 清单（均已有单测/集成覆盖与复跑命令）**：live UI 物理点击（确认卡采用/自定义/取消、看板点击/拖拽/回收站、设置页四组/主题/发送按钮/console 截图、审批卡/accept-rework/角标）；生产 30s 合并窗口（e2e 用加速窗口）；pending 跳过注入 e2e（隔离难造 PendingApproval，集成覆盖）；archived attach fixture（单测覆盖）。
    - **复跑命令**：`node packages/dsh-commander/tests/e2e/m1r-e2e.mjs`、`node packages/dsh-commander/tests/e2e/m23-e2e.mjs`（均已核对存在）、`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs`、`pnpm --filter dsh-commander test`（232/232）。
    - **关键文档 sha256（前 16）**：`m1r-accept.md a739cd9fddb25a76`、`m2-accept.md 168fcc777686b7bc`、`m3-accept.md 0d39c0012e7884a5`、`audit-m2.md 3b6fd4e125c69742`、`audit-m3.md d1527e39db426aab`、`m2m3-review.md fc90997d5807dc5b`、`m2-m3-build.md b6128653e94716c9`（§12.3 已含 Lead 决策）。
13. **本轮 hotfix 记录（2026-11-18 11:3x，用户 live 反馈）**：① **i18n key 直出**：看板/抽屉/审批卡/系统消息缺 key → `locales` 补齐 **81 key** + 防回归测试（`pnpm test` **229/229**），client 最终 sha `07d9af06a984e583…`（246,540B）；② **设置页「选择已有会话」**：原为 M0 占位（走不通）→ 已实现（`GET /commander/sessions?workspaceId=…&limit=20`，title/createdAt/lastActiveAt；冷会话 `bindSelect` 支持；错误码映射）；**用户 live 实机确认「绑定和切换可以了」= live UI PASS**（设置页绑定项从 UNVERIFIED 转为 PASS）；③ **会话列表性能回归**：41–64s → **0.18–1.2s**（registry ids + 标题快照按 limit 分块并行），旧冷首调 52.9s → **0.23–0.33s**。相关文档 sha：`t65-t66-audit.md f84fe648a0acbd85`（tester 对齐后最终值）、`m2-m3-build.md b6128653e94716c9`（devops 最终 sha；§12.3 已含 Lead 决策「pressure 优化本轮不做」，取代旧 01390720/c12dcd8e…）、`m2m3-review.md fc90997d…`（不变）。
14. **hotfix 记录（2026-11-18 12:x，用户 live 反馈：派发任务已完成，指挥官却收到「[session-reply] 本轮无文本回复」）**：两个根因 —— ① `readSessionEvents`/`report tool`/启动回填都读 `session.events`，而 DSH `sessions` 服务返回的是 live `Session`（只有 `snapshotEvents()`，没有 `events`）→ 事件恒空、注入永远拿不到最后回复（截图里 `seq=` 落回 turn/end 自身 seq 就是特征）；② 8KB 截断没把 `---` 元数据行算进去，整条 >8192 会被 `PROMPT_TEXT_MAX` 投递校验拒绝（长回复即使读到文本也永远注不进，e2e 首跑 `injectFailures=1` 复现）。修复：`src/host/session/session-records.ts#readSessionEvents`（`ctx.sessionQuery.readSession` → live `snapshotEvents` → 旧 `events` 兜底），`buildInjectionText` 按"整条 ≤8192"预算截断（头 6KB + 尾 + 标记 + 元数据行）。验证：`pnpm test` **232/232**、e2e **25/25**（注入含 `HEAD-…-TAIL` + `[truncated N chars]` + `truncated=true`，`injections=1/injectFailures=0`）。部署：`pnpm --filter dsh-commander build` 后**重启 DSH**；lib 与 profile 安装副本是硬链接，本次无新增 lib 文件，不用重装。
15. **hotfix 记录（2026-11-18 12:2x，用户 live 反馈：看板/详情要重启才更新，关联会话已停止仍显示 running）**：根因 —— ① `task.updated` 只在少数路径发、且发的是 `{taskId,status}` 轻量包（违反 implementation-plan §8.4 的 `{task,rev}`），指挥官工具/`turn/start|end` 的改动根本不广播；SSE 活着时 Client 已停轮询 → 看板只能等重启/重新打开；② 注入写 `lastInjected` 用整条 upsert，把同一次 turn/end 写的 `status:'idle'` 用旧快照冲回 `running`（读-改-写竞态，`lastInjected.at` 晚于 `lastActivityAt` 即特征）；③ 详情抽屉只在打开/人工操作时拉 `GET tasks/:id`，抽屉里的会话状态不会自己变。修复：`sessions.patch` 原子写（status/lastInjected 互不覆盖）；`buildTaskView` 统一整行 + tracker/tools/board/dispatch 全部推整行 `task.updated`；抽屉行 `updatedAt` 变新时重拉详情；详情里 `running` 但会话已不在内存 → 按 `idle` 显示（历史残留记录也不再骗人）。验证：`pnpm test` **234/234**、e2e **25/25**；新增集成回归（turn/end 推整行 + 链接 idle + lastInjected 同时保住；残留 running 派生 idle）。部署同样只需 `pnpm --filter dsh-commander build` + 重启 DSH（无新增 lib 文件）。
16. **Client bundle 只能用 Web 壳静态模块表的 seed**：浏览器侧 `require` 先查 seed（实测表：`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-dockkit`），其余 specifier 必须是有 factory 的图行。用 seed 时：tsdown `deps.neverBundle` 要列入（保持 `require("…")`，不能打进 bundle），SSR harness 的 fake factory 要加 stub；**不要**把 seed 写进 `dsh.client.external`（那是非 baseline 动态包请求）。指挥官对话的 Markdown 就是复用 seed 的 `MarkdownText`（与普通会话同一组件、同一套 `.markdown` 样式；`src/client/markdown.ts` + `src/client/primitives.d.ts` 只声明用到的面）。
17. **hotfix 记录（2026-11-18 12:4x，用户 live 反馈：派发给工作会话的文本泄露内部 id）**：`buildDispatchBrief` 原来输出 `[commander-dispatch]` 头 + `---` 下的 `taskId=… decisionId=… sessionId=…`，工作会话根本不需要这些关联关系（`tasks/dispatches/sessions` 三张表里都有）。现在 brief 只含 `任务/目标/验收提示/约束`；rework 续做 brief 同步去掉 `[commander-rework]` 与 `taskId`。测试/探针改为按内容特征识别工作会话（`你是工作会话`、`上一轮验收未通过`），不再依赖 marker。验证：全量测试 **234/234**、m23 e2e **25/25**（证据里工作会话收到 `任务：…目标：…约束：…`，无 marker/id）。部署：build + 重启 DSH。
18. **hotfix 记录（2026-11-18 12:5x，用户 live 反馈：commander 的 5 个工具在工具面板显示「来源未识别/预设」）**：根因是注册方式不规范——原实现把工具注册在**指挥官 agent 的 scope**（`agent.ctx.get('tools').register`），工具面板的归属捕获只看全局 `tools.schemas()` 的变化，agent-scope 注册天然不在其中，只能落到「Agent 预设注入 · 来源未识别」；`agent/created` + 短重试那套时序代码也只为绕这个方案存在。改为标准姿势：插件 `apply` 里 `ctx.tools.register(definition, { when: ({agent}) => 会话 id === 当前指挥官 })` **全局注册一次**，`when` 逐 step 放行（其它 agent 的 prompt 看不到、不可调用，`execute` 里的 `forbidden_scope` 继续兜底）；删掉 `installForAgent`/`agent/created` 重试/`restrict` 死代码。验证：单测/集成 235/235、m23 e2e 25/25（真实宿主下命令工具仍被模型成功调用）；工具面板预期显示「插件 · dsh-commander」。部署：build + 重启 DSH（无新增 lib 文件）。
19. **hotfix 记录（2026-11-18 14:2x，用户 live 反馈：待验收任务点「验收通过」被 409「review 任务需要至少 1 条 acceptance」）**：根因不在 accept 路由——指挥官用 `commander_task_update({status:'review'})` 把**没有验收项**的任务置成了 review（`commander_task_update` 是唯一漏掉 `review ⇒ acceptance≥1` 不变量的写入口；`commander_task_report`/看板 PATCH 都已有守卫），人点验收就被路由校验卡住。修复：① `commander_task_update` 目标 review 且 `acceptance=[]` → `invalid_status` 并提示改用 `commander_task_report`；② 人点 accept 不再因空验收 409（人已确认就允许收尾，timeline 标注「无验收项：历史数据」，避免历史脏数据永远卡死）；③ 指挥官 prompt 增加「交给用户验收用 commander_task_report、不要用 commander_task_update 置 review」。验证：全量测试 **236/236**；新增 commander_task_update 空验收拒绝单测 + 历史脏数据 accept 集成测试。部署：build + 重启 DSH。
20. **hotfix 记录（2026-11-18 14:4x，用户 live 反馈：`[session-reply]` 以用户输入气泡注入，期望像 DSH 的 context/agent-message 那样）**：原注入统一走 `sessionController.prompt(mode:'queue')`，DSH 侧 source 恒为 `{kind:'user'}` → 聊天渲染成用户消息、模型 prompt 里也没有上下文框架。改为 **DSH 上下文注入**：live 指挥官 Agent 上 `agent.followup(...)` 一条 `role:'user'` 但 `source.kind='commander-session-reply'`（`form:'relay'`, `senderSessionId=工作会话`）的消息，内容用 `<system-reminder>…</system-reminder>` 包裹；看板改动同理（`source.kind='commander-board-edit'`, `form:'notice'`）。DSH 聊天显示上下文卡（「收到执行请求 / 这条通知触发了本轮回复」，可展开原文），模型看到 `<system-reminder>` 提醒；用户会话尚未 live（宿主刚重启）时回退 `prompt` 保证仍触发一轮。验证：全量测试 **237/237**、m23 e2e **25/25**；真实宿主事件里可见 `agent/inbox/spliced` → `user/message` 的 `source:{kind:'commander-session-reply', form:'relay', senderSessionId:…}` + `<system-reminder>` 正文，且后续指挥官 turn 正常执行工具。部署：build + 重启 DSH。
21. **hotfix 记录（2026-11-18 14:3x，用户 live 反馈：指挥官面板的任务 chip 与列表状态不一致）**：面板头部 chip（进行中 2 / 待验收 1）读快照 `counts`，任务行读 `tasks[]`；`task.updated` 只更新任务行，`tasks.changed`（计数）此前**只有快照会带**，所以状态变化后 chip 停在旧值（看板按 tasks 分组所以正常）。修复：① 抽 `countTaskStatuses()`，所有任务写入广播时同时推 `tasks.changed {counts}`（tracker/tools/dispatch/看板 PATCH/archive/restore/accept/rework 全覆盖）；② accept/rework 路由补 `onTaskChanged` 广播。验证：全量测试 **237/237**、m23 e2e 25/25；新增「turn/end 同时推 tasks.changed + 计数正确」集成断言。部署：build + 重启 DSH。
22. **hotfix 记录（2026-11-18 14:5x，用户 live 反馈：看板卡片没有「打开会话」按钮）**：卡片按钮的渲染条件是 `task.primarySessionId && openSession`；快照里有 primarySessionId，但 `openSession` 在 client `apply` 时被一次性捕获——`uiWorkspace` 是**软依赖**（不在 `inject` 里），它的 provider 插件可能晚于本插件激活，apply 时 `ctx.get('uiWorkspace')` 还是 undefined，于是整个功能永久缺失（抽屉里的「打开会话」同样受影响）。修复：`src/client/lazy-services.ts` 新增惰性入口——`createOpenSession(ctx)` 点击时才解析服务（缺失只告警一次）；`createLazySessionStatus(ctx)` 首次读取/订阅时解析 `uiSession.sessionStatus`，并用 `ctx.inject(['uiSession'])` 在服务晚到时挂上观察源、唤醒审批卡。验证：全量测试 **240/240**、client harness **133/133**（新增「卡片有打开会话按钮且点击打开关联会话」断言）；host/client `tsc` 通过。部署：build + 硬刷新页面（client 改动）。
23. **hotfix 记录（2026-11-18 15:3x，用户 live 反馈：设置页「选择已有会话」列出了已归档会话）**：归档状态**不在** `SessionRecord`/`SessionHeader` 里（`normalizeSessionRecord` 恒为 false），真实来源是 `workspaceRegistry` 的**服务级全局 getter** `archivedSessionIds`（实测 `~/.dsh/storages/workspace.json` 的 `global.archivedSessionIds` 有 331 条），而 `workspace.sessionIds` 归档后**仍保留**该 id。`collectWorkspaceSessions` 只信 `session.archived` → 归档会话漏进 `GET /commander/sessions`（以及派发 attach 候选）。修复：`dispatch/candidates.ts` 统一用 `archivedSessionIdsOf(ctx, registry)`（服务级 getter + 兼容条目级 fake）标记/过滤；registry ids 路径**先剔归档再取 limit**（否则大量归档会占满名额）；`collectSessions` 同步排除。验证：全量测试 **240/240**、m23 e2e 25/25；集成夹具改成真实语义（SessionRecord 不带 archived，只给 registry 全局集合，且归档 id 排首位覆盖 limit）。部署：build + 重启 DSH。
24. **hotfix 记录（2026-11-18 16:0x，用户 live 规则：只监控进行中/待验收任务的会话）**：注入器原来只看「work 会话 + 允许 reason + 无 pending」，任务验收完成（done）、归档（archived）、取消（cancelled）甚至还没派发（draft/proposed/queued/blocked）时，工作会话再结束回合仍会 `[session-reply]` 打扰指挥官。改为**白名单**：只有 `task.status ∈ {running, review}` 才注入，其余状态（含任务记录缺失）返回 `skipped / task_inactive`。验证：全量测试 **241/241**；单测覆盖 7 个非监控状态 + 2 个监控状态（running/review）。部署：build + 重启 DSH。
25. **hotfix 记录（2026-11-18 16:3x，用户 live 反馈：自定义 attach 到已有会话后，工作会话已在跑，看板仍是「排队」）**：根因是 **re-attach 的回合事件落在旧 link 上**——`sessions` link 以 `(workspaceId, sessionId)` 为键只存一个 `taskId`，同一会话被新任务 attach 时会覆盖旧值；而 `prompt` 在 link 写入**之前**发出（H4 的既有顺序），新派发的 `turn/start` 可能先到、此时 link 仍指向**旧任务**。旧代码 `findWorkLink` 只按 sessionId 找 link、不看任务状态，于是回合事件被记到**已归档的旧任务**上（实据：`task_mwlrl1684fdba1` 归档后 `updatedAt` 被 16:25:06 的 turn/start 改写），孤儿补偿表没记录 → 新任务永远停在 `queued`。修复：① `findWorkLink` 跳过任务缺失或已终态（done/cancelled/archived）的历史 link，按「无 link」走孤儿补偿；② tracker 额外记录「会话最近一次 turn/start」，`reconcile` 时孤儿表或该标记任一命中都补 `queued→running`（覆盖旧任务仍活跃的多任务 attach 竞态）；③ 启动时 `backfill()`：对仍是 queued 的任务读会话事件，只有「turn/start 落在 link.createdAt ±5s 内、且之后再无 turn/end」才补 running（回合在 attach 之前就开始的、或已结束的都不算），修复重启前已错过的状态且不误判忙碌会话。验证：全量测试 **244/244**（新增 re-attach 竞态、忙碌会话不误报、启动回填 3 条集成断言）。部署：build + 重启 DSH。
26. **hotfix 记录（2026-11-18 16:5x，用户 live 反馈：看板任务详情「关联会话」只显示裸 sessionId）**：`GET /commander/tasks/:id` 的 `sessions[]` 只有 `sessionId/workspaceId/role/mode/status`（契约 m1 §3.3 也没给展示字段），抽屉直接渲染 id。修复：Host 侧批量 `readSessionsByIds`（标题快照，live/冷会话都覆盖）补 `sessionTitle`，从配置副本补 `workspaceName`；client `TaskSessionLinkView` 增两字段，抽屉渲染 `工作区 · 会话标题`（未命名会话降级为短 id，缺工作区名只显示标题，绝不只剩裸 id），`title` 属性保留完整 sessionId 便于排查。验证：全量测试 **245/245**（新增详情字段集成断言）、client harness **134/134**（新增「HtDot · 订单导出改造」抽屉行断言）、host/client `tsc`。部署：build + 重启 DSH + 刷新页面。
27. **功能（2026-11-18 17:1x，用户需求：浮窗可拖到页面任意位置、位置持久化、设置里可开关且默认开启）**：原浮窗只能选右下/左下两个角落预设。改动 —— ① `ui.entryEnabled`（boolean，缺省 true）控制浮窗显示，关闭时 overlay 整体不渲染；② `ui.entryPos`（视口归一化中心点 `{x,y}` 0..1，`null` = 回到 `entryPosition` 默认角落）持久化自由位置；③ Client Overlay 用 Pointer Events 实现拖动：位移 >4px 才算拖动，松手 `store.saveEntryPos` 先乐观更新再 `PUT /commander/config`，拖动后的那次 click 被吞掉（不会误开面板）；面板按浮窗位置就近展开（左右/上下自动避让 + 视口 clamp），窗口 resize 时用归一化坐标重新夹紧；④ 设置页外观组把「悬浮球位置」下拉换成「显示浮窗」开关 + 拖拽提示 + 「重置位置」（写 `entryPos:null`）；⑤ `store.start()` 启动即 `loadConfig()`，首屏就按配置决定是否显示/停在哪；⑥ 旧配置没有新字段 → `config store get()` 合并 `DEFAULT_UI`（读取即默认开启）。验证：全量测试 **248/248**（`validateConfigPatch` 的 entryEnabled/entryPos、旧配置默认值、PUT→GET 往返与越界 400）、client harness **146/146**（拖动归一化保存、拖动不开关面板、拖动后 click 被吞、`entryEnabled=false` 隐藏、设置开关保存 `entryEnabled:false`）、m23 e2e **25/25**。部署：build + 重启 DSH + 刷新页面。契约同步：m0-contract-patch §2.5 的 `ui.*` 字段表、ARCHITECTURE §4 ConfigRecord。
28. **hotfix 记录（2026-11-18 17:3x，用户 live 反馈：浮窗拖到侧边栏标题条附近后点不动、拖不动）**：DSH 桌面端把侧边栏 logo 行/会话标题行标成 `[data-window-drag]{-webkit-app-region:drag}`（app.asar 内可检索到该规则，且其中交互元素靠 `-webkit-app-region:no-drag` 才可点），Electron 的窗口拖拽区会吞掉指针事件；本插件浮窗是覆盖层（不在拖拽区 DOM 内、默认 app-region 为 none），拖进那片区域后既不能点也不能拖。修复：`.dshc-ball, .dshc-panel` 显式声明 `-webkit-app-region: no-drag`（覆盖层在拖拽区之上，no-drag 打洞生效）。验证：client harness **147/147**（新增注入样式含 no-drag 规则的断言）。纯 CSS/Client 改动：**刷新页面即可，不需要重启 Host**。侧边栏/标题条仍然可以照常拖窗口（只在浮窗/面板矩形内放行点击）。
29. **hotfix 记录（2026-11-18 18:2x，用户 live 反馈：派发确认卡点了「采用建议」后一直挂着「已发送确认，等待指挥官处理…」）**：两个问题叠加 —— ① 客户端要等 Host 的 `dispatch.updated` 清 `pendingDispatch` 才收卡，指挥官处理一轮期间整张卡一直在，体验像"没生效"；② 面板状态会因 SSE 半开连接（浏览器不报错也不重连）永久停在旧值，实测 Host `/commander/state` 已是 `pendingDispatch=null`、任务已 done，面板仍显示确认卡。修复：① 用户点击后消息投递成功即**立即收起确认卡**，只保留一行 `dispatch.waiting` 状态（pending 清掉后切到任务状态；新 decision 到达时卡片重新渲染）；② store 增加 **SSE 心跳看门狗**：Host 每 15s heartbeat，连续 45s 无任何帧 → `stopStream()` + 切轮询（轮询 snapshot 重新对齐 pending/messages）。验证：client harness **148/148**（新增「点击后卡片立即消失 + 状态行显示 waiting」「pending=null 后卡片保持收起」）；全量测试 248/248。部署：**刷新页面即可**（纯 Client）。
30. **说明 + hotfix（2026-11-18 18:3x，用户 live 反馈：自动选工作区/session 派发后新会话没有自动选择能力，看板显示「能力 0/0」）**：限制来自**工作区能力策略**——`spawn.ts` 只在 `mode='new' && workspace.capabilityPolicy.mode==='auto'` 时调 `runAutoCapability`（rank→阈值过滤→apply），`inherit`（默认）直接写 `status:'inherited'`、`enabled:[]`；attach 不跑 auto；panel 缺失/rank 失败/低于阈值会 fallback 到空 plan。实测：Research / agent-workspace 都是 `inherit`，任务 `task_mwlypbnr4ad71e` 的 `capabilities={policy:'inherit',status:'inherited',enabled:[]}`，auto 从未被触发；唯一 `auto` 的 Htdot-OrderCenter 未允许派发。看板「能力 0/0」是 status=inherited 且计数全 0 时的噪音。修复：新增 `capabilityTotal()`，看板卡片与任务列表在 **N+M=0** 时不渲染能力徽标（有数量才显示 `能力 N/M`）。验证：全量测试 248/248、client harness **150/150**（新增 0/0 不显示、applied 3/5 显示）。部署：刷新页面即可（纯 Client）；要让新会话自动选能力，需在设置里把对应工作区策略改为「自动」后重新派发。
31. **hotfix 记录（2026-11-18 19:0x，用户 live 反馈：设置页能力策略下拉里「自动选择（M1）」的 M1 标记）**：`settings.workspace.auto` 的文案是 M0 阶段写的占位（当时能力自动选择被排到 M1），M1 已交付但后缀没删，看起来像“未完成/实验功能”。改为「自动选择」/「Auto select」；顺带全量扫描 locales，没有其它可见的里程碑标记（`（M1）`/`(M2)` 之类）。验证：locales 测试 5/5、client harness PASS、全量 248/248。部署：刷新页面即可（纯文案）。
32. **功能（2026-11-19 09:2x，用户 live 反馈：指挥官在浮窗里提问时，面板没有可操作的问答框，只有主窗口合成器里有）**：`ask_user_question` 的官方卡只挂在 `conversation.composer` 座位，`shell.overlay` 面板读的是 `uiSession.sessionStatus`，但之前只筛 `kind='approval'`。新增：① `src/client/questions.ts`（`isQuestionLike`/`selectPendingQuestions`（指挥官会话优先 + 任务工作会话）/`questionViews`/`buildAnswerPayload`/`toggleOption` 纯函数）；② `src/client/QuestionCard.tsx` 精简问答卡（单选/多选/自定义/跳过/多题分页/提交/收起/去会话作答）；③ Overlay 把 `kind='question'|'plan-review'` 纳入 `actionableCount`/FAB 徽标/抽屉，**新提问自动打开面板+抽屉**；回答直接调用官方 `PendingQuestion.answer({answers})`（与主窗口同一实例、同一 waterfall/RPC 通道），成功后本地收起防重复提交，`already settled` 静默；收起只本地隐藏不调用 `dismiss()`。验证：单测 `tests/client/questions.test.ts` 5 条、client harness **166/166**（问答卡渲染/选项选中/提交答案/请求结束消失）、全量 **263/263**。部署：刷新页面即可（纯 Client）。

33. **功能（2026-11-19，用户需求：脱离 DSH 界面的浮窗）**：M4 P1 原生壳。① 契约 `docs/architecture/native-shell-contract.md`；② Tauri 2 壳 `packages/dsh-commander/native/tauri/`（透明无边框置顶窗口、球 56×56 ↔ 面板 420×660 同窗两态、Option+Space 全局热键、跨 Space/全屏辅助、位置持久化、父 PID 看门狗、stdio NDJSON 帧）；③ Host `src/host/native/{supervisor,protocol,window-page,approval-bridge}.ts` + `GET /commander/window?token=`（内联窗口 bundle）+ `health.nativeShell` + `GET/POST /commander/native/approval*` + `ctx.effect` 生命周期；④ 窗口页面 `src/client/{window.tsx,WindowApp.tsx,shell-bridge.ts,window-styles.ts}`（复用 store/SSE，独立 IIFE bundle `lib/window.js`，React 打包进 bundle）；面板含「对话 / 看板」两视图、任务验收/返工/归档/详情、条件接管的审批卡。审批规则：壳 `running+visible+focused` 时 `prepend` 接管 `approval/request`，否则 `next()` 回落 DSH；壳退出/心跳失败/10 分钟超时 → `cancelled`（fail closed）。验证：typecheck；全量单测 **282/282**（新增 protocol/supervisor/window-page/approval 19 条）；`cargo build --release` + 显式 ad-hoc 重签（macOS 26 实测 linker-signed 会被判 `Code Signature Invalid` → SIGKILL）；`node tools/dev/native-shell-smoke.mjs` PASS；`node tools/dev/native-window-probe.mjs` PASS（真实 bundle 执行并请求 state/config/approvals）；live 首启问题已修（远程页 IPC 需 capability `remote.urls` + 自定义命令 ACL `allow-set-mode` 等，`tools/dev/native-ipc-probe.mjs` 回归 `invoke=ok`、56×56→420×660）；窗口页 Markdown 用独立 `window-markdown.tsx` 渲染（DSH 的 MarkdownText 拿不到）；看板复用 `BoardPage`（五列泳道，宽窗 980×700），球位置展开/收起恢复（`ball_pos`）；问答卡经 `question-bridge` 条件接管 `user-questions/request`；窗口页复用应用内组件：`DispatchConfirmCard` / `ApprovalFloatCard` / `QuestionCard` / `BoardPage` / `CommanderSettingsSection` / 系统消息卡 / 底部抽屉；差异仅 Markdown 渲染（模块表不可用）与悬浮球视觉；看板“打开会话”在壳内新开只读会话窗口（`GET /commander/session-transcript`）；窗口 Markdown 支持表格/列表/代码块/跨行链接（视觉证据 `docs/validation/m4-artifacts/session-window.png`）；视觉证据 `docs/validation/m4-artifacts/board-five-lanes.png`；`node packages/dsh-commander/tests/e2e/m4-e2e.mjs` **10/10 PASS**（隔离 Host 拉起壳、杀壳自动重启、Host 停止后壳退出）。另：`/commander/state` 新增 `nativeShell`，壳 running 时 DSH 页内球隐藏（双球互斥）；origin 优先 `webServer.getOrigin()`；设置页新增 `ui.nativeShell` 开关（默认开，重启 DSH 生效）；壳窗口关闭请求会退出壳由 supervisor 重启。视觉证据：`docs/validation/m4-artifacts/native-shell-ball.png`（独立蓝色球浮在 DSH 页面上、页内球已隐藏）；可用 `node tools/dev/native-shell-shot.mjs` 复现。**未验证**：热键真实按下/多屏跨 Space/壳内审批真机（需用户安装后走查）、Windows、问答卡。部署：`pnpm --filter dsh-commander build && pnpm --filter dsh-commander build:native` → **重装 + 重启**。测试进程默认禁用壳（`NODE_TEST_CONTEXT`），隔离 e2e 用 `DSH_COMMANDER_NATIVE_SHELL=1/0` 显式控制。

34. **功能（2026-11-19 17:x，用户 live 反馈：`commander_task_report` 的 `summary` 在看板面板里看不到）**：根因是 Host 全程没落库——工具只把 `summary` 读出来做 `≤800` 长度校验（`src/host/tools/index.ts`），随后丢弃；`TaskRecord` 没有该字段，`GET /commander/tasks/:id` 也不透出，抽屉只能渲染固定文案「指挥官整理验收内容」+ 验收清单。修复：① 契约先行——`ARCHITECTURE §4.2`、`implementation-plan §10.3`、`m2m3-contract-patch §3.2` 增补「写 `TaskRecord.reportSummary={text,at}`（空串不写）并经详情接口透出」；② Host：`schema.ts` 增 `ReportSummary` + `isReportSummary`（`isString(0..800)` + `at`）与 `TaskRecord.reportSummary?` 可选校验（老记录天然通过），`commander_task_report` 在 update 的同一事务视图里写入 `{text:summary,at}`，`handlers.ts` 详情响应透出；③ Client：`TaskDetailView.reportSummary`、`normalizeTaskDetail` 白名单放行（否则载荷会被静默丢弃）、`buildTaskFeed` 把摘要挂到最后一条 `report` 行（只有 summary 无验收时自建 report 行，空串忽略）、`BoardPage` 在验收清单上方渲染 `.dshc-d-ev-summary`（`pre-wrap` 保留换行）并让 report 行文案在仅有 summary 时也本地化。验证：`tsc` host+client 通过；全量 **302/302**（新增 report-tool 落库/空串保留旧摘要、board feed 挂载与 summary-only、normalizeTaskDetail 透出、isTaskRecord 形状与 800 上限、详情接口透出）；client harness **49/49 + 167/167**（新增抽屉 `.dshc-d-ev-summary` 摘要断言）；`node packages/dsh-commander/tests/e2e/m23-e2e.mjs` **25/25 PASS**。部署：**build + 重装 + 重启 DSH**（Host 行为 + 新增字段，快照式安装只重启不生效）；只展示老数据时无需迁移。

35. **UI 优化（2026-11-19 18:x，用户反馈：`reportSummary` 展示后像「一大段字」，看不出这是结论，且强调色与证据勾的绿色语义重复）**：把「整理报告」行从「固定文案 + 无容器长文」改成**「结论」卡**（Client-only）。① `BoardPage.tsx` 新增 `ConclusionCard`：「结论」胶囊 + 「来自工作会话最后回复」+ `white-space: pre-wrap` 正文，默认 4 行 `-webkit-line-clamp` 折叠，底部渐隐，超长出现「展开结论 / 收起结论」（`aria-expanded` + 本地 state，重开抽屉恢复折叠）；实测溢出不依赖字数，`shouldCollapseSummary`（140 字兜底）保证 jsdom/无布局环境也给出按钮。② 强调色**不复用**证据绿/琥珀：新增 `.dshc-board { --dshc-conclusion-accent: var(--dsw-static-deepseek-450, #5686fe) }`，色条/胶囊/渐变都用它（深蓝），改一行即可换色。③ 文案：去掉「指挥官整理验收内容」（该 i18n key 仅保留给无 summary 的老数据），新增 `board.drawer.conclusion/conclusionHint/conclusionMore/conclusionLess` 中英各 4 条。④ 设计对比与最终稿：`docs/validation/design/report-summary-options.html` + 同名 `.png`（现状 / A 结论卡 / B 轻量内联，用 DSH 真实暗色 token 渲染）。验证：`tsc` host+client 通过；全量 **306/306**（新增 `shouldCollapseSummary` 边界 6 断言）；client harness **49/49 + 172/172**（结论卡文本/胶囊 key/折叠按钮/展开 aria/中文字典 5 条）；`node packages/dsh-commander/tests/e2e/m23-e2e.mjs` **25/25 PASS**。部署：**纯 Client，硬刷新页面即可**（原生壳需重开窗口加载新 bundle）。

36. **hotfix（2026-11-19 18:5x，用户反馈：结论卡下面还重复了一整段原始摘要）**：上一轮把「固定文案行」换成「结论卡」时，只改了 `feedEventText` 那一行，round-1 留下的 `<p className="dshc-d-ev-summary">{event.summary}</p>` 裸段落没删；同轮又把 `.dshc-d-ev-summary` 的样式删了，于是它退化成无样式正文、在结论卡下方整段重复。修复：删掉该渲染点（summary 现在只经 `ConclusionCard` 渲染一次）；harness 新增回归断言（`.dshc-d-ev-summary` 不存在 + 抽屉内摘要短语恰好出现 1 次）。验证：`tsc` 通过、全量 **306/306**、client harness **49/49 + 173/173**、`build` 通过（live 与仓库 `lib/client.js` 仍同 inode）。部署：**硬刷新页面**即可。

37. **UI 微调（2026-11-19 19:x，用户反馈：「展开结论」在左侧不协调，放到右边）**：`ConclusionCard` 的折叠按钮包进 `.dshc-d-conclusion-foot`（`display:flex; justify-content:flex-end`），按钮自身去掉 `margin-top` 改为右对齐；设计稿 `docs/validation/design/report-summary-options.html/.png` 同步。验证：`tsc` 通过、全量 **306/306**、client harness **49/49 + 173/173**、`build` 通过。部署：**硬刷新页面**。

38. **UI 微调（2026-11-19 19:x，用户反馈：「结论」两个字要白色）**：胶囊由「浅蓝底 + 蓝字」改为**实心深蓝底 + 白字**（`background: var(--dshc-conclusion-accent, #5686fe); color: #fff`），暗色/亮色两套主题下对比度都够（浅色主题若保留半透明蓝底白字会几乎不可见）；设计稿同步。验证：`tsc` 通过、全量 **306/306**、client harness **49/49 + 173/173**、`build` 通过。部署：**硬刷新页面**。

39. **文案纠正（2026-11-19 19:x，用户质疑：结论卡写「来自工作会话最后回复」到底是原文还是指挥官自己总结）**：事实是**指挥官模型自己写的**——`commander_task_report` 的 `summary` 由指挥官在调用时传入，工具只做 `≤800` 长度校验并把字符串原文落 `TaskRecord.reportSummary`，**从不核对它是否真出自最后回复、也不做截取**；参数描述里那句「Summary from the last reply」只是给模型的写作要求。原 hint 属过度承诺。修复：① hint 改为「指挥官归纳 / Curated by the commander」；② 工具参数描述改为「Commander digest of the work session last reply (≤800 chars; Host stores it verbatim and does not verify the source text)」；③ 契约（`ARCHITECTURE §4.2`、`m2m3-contract-patch §3.2`、`implementation-plan §10.3`）统一注明「Host 不核对来源」。验证：`tsc` 通过、全量 **306/306**、client harness **49/49 + 173/173**、`build` 通过。部署：文案在 Client，硬刷新即可；工具描述属 Host，需重启 DSH 才对模型生效。

40. **UI 微调（2026-11-19 19:x，用户要求：去掉「指挥官归纳」这行说明）**：结论卡头部现在只有「结论」胶囊，不再带任何副标题——既去掉噪音，也避免对 summary 来源做无法核对的承诺。连带清理：`board.drawer.conclusionHint` 中英两份 key、`.dshc-d-conclusion-hint` 样式、设计稿里的 hint。验证：`tsc` 通过、全量 **306/306**、client harness **49/49 + 173/173**、`build` 通过（`lib/client.js` 与 live 同 inode）。部署：**硬刷新页面**。

41. **视觉修复（2026-11-26 00:5x，用户反馈：原生壳球态①球周围总有矩形背景阴影、②推理中光晕不是完整圆而是被矩形限制）**：同一根因——球态窗口固定 **56×56**（`native/tauri/src/main.rs` `BALL_SIZE`），球 `inset: 4px`（48px），球外只有 4px 余量；WebView 只能渲染窗口矩形，越界部分被硬裁。① 旧 `box-shadow: 0 6px 18px` 只露出 4px，形成球周围的方形色块；② busy 关键帧 `0 0 0 8px` 外扩光晕需要 8px，被切成带矩形边的半截圆环（DSH 页内球用 `::after inset:-5px` 的 DOM 圆环，不受窗口限制，所以页内正常）。修法（方案 A，纯 Client CSS）：球的立体感全部改 `inset`（hover 同样），外投影清零；busy 改为「球面 `inset 0 0 18px` 呼吸光 + 球内 `::after` 圆环（72%→100%，直径 38px，始终在 48px 球内）」；角标阴影收进 3px；面板投影由 `0 18px 48px`（被 6px 余量裁光）改为 `0 1px 4px`。回归护栏 `tests/client/window-styles.test.ts` 5 条：读 `main.rs` 的 `BALL_SIZE` 与 CSS `inset` 校验 4px 余量、球/hover/busy 的每一层 box-shadow 必须是 `inset`、busy 圆环 scale 不越出球、面板阴影 reach ≤ 6px（旧样式上 3 条失败已实测）。验证：`tsc` host+client 通过；全量 **428/428**；client harness **51/51 + 195/195**；`build` 通过（含 `lib/window.js`）；A/B 视觉对比（旧/新 × 空闲/推理中，56×56 窗口 + 深色桌面）`docs/validation/m4-artifacts/native-shell-ball-clip-ab.png` 确认：旧态有方框底与方形光晕边，新态无方框、圆环完整。部署：**只改 Client 窗口 bundle → `build` 后重开壳窗口（或重启 DSH）加载新 `lib/window.js`**，无需 `build:native`。
42. **功能（2026-11-26 09:1x，用户反馈：应用外的球点击后出现面板但球消失，期望球常驻）**：根因是原生壳「单窗口两态」——面板打开时同一个 56×56 窗口被 resize 成 420×660，球视觉上消失。修复（契约 `docs/architecture/native-shell-contract.md` v0.2）：① 壳改**双窗口**——`main` 球窗口常驻置顶，`panel` 面板窗口独立（默认隐藏；`set_mode('panel'|'board')` show+focus、`'ball'` hide；面板窗口关 = 收起、球窗口关 = 退壳；面板未加载完不 show，由 `on_page_load` 补）；② 窗口页按角色加载——球 URL `role=ball`、面板 URL `panel=1&role=panel`，`window-page.ts` 透传合法 role（缓存按角色区分），capability `windows` 加 `panel`；③ Client 新增 `window-role.ts`（`resolveWindowRole` / `showsPanel`），球窗口恒渲染球、面板窗口恒面板、无 role 保持旧同窗两态（浏览器调试不变）；球收起逻辑不变（点球/ESC/热键 hide 面板）。验证：`tsc` host+client；全量 **434/434**（新增 window-page role 3 条、window-role 3 条）；client harness **51/51 + 195/195**；`build`（含 `lib/window.js`）；`build:native` release 成功；`node tools/dev/native-ipc-probe.mjs` **PASS**（两个窗口 URL + 12 次 bounds 恒 56×56），`native-shell-smoke.mjs` / `native-window-probe.mjs` PASS；`node packages/dsh-commander/tests/e2e/m4-e2e.mjs` **10/10 PASS**；视觉截图（本地、含桌面内容不入库）确认面板打开时右下角球仍在。工具同步：`native-ipc-probe.mjs` 改为断言双窗口（旧断言期望 bounds 变大，已不适用），`native-shell-shot.mjs` 只让球窗口自动展开面板。部署：**`build` + `build:native` + 重装 + 重启 DSH**。

43. **UI 定稿（2026-11-26 18:xx，用户连续反馈：球太小/太大、太 2D/灰、气泡与卫星风格不统一、白边硬）**：原生壳 v0.4 定稿并落 live。① **尺寸**：球窗 56→92→68→**76×76**，球 **60px**，四周 **8px 透明边**（`BALL_SIZE=76`、hover radius `BALL_SIZE/2-8`、CSS inset 8）；hover 1.055=63.3px，仍留 6.35px。② **材质**：最终选**液态金属**（银蓝 chrome conic + 白色高光 + 近黑底 + 银色定向 rim；不透明、无 backdrop；边缘 `mask 86/94` + `blur 2px` rim 光带，去掉 1px 白边）；B 脉冲核心/虹彩/荧光玻璃为探索阶段。③ **动效互换**：working 由脉冲改为**银白卫星沿球缘环行**（4.6s），气泡只显示「正在思考」文字，**去掉 spinner**；完成 5s「已完成 · 点击球查看」后转**绿色脉冲核心 + 双层声呐**未读，点击浮球/打开面板（`commander:mode` true）ack 清除，新回合 busy 重置，连接抖动保留。④ **气泡/快捷输入统一金属**：烟熏铬玻璃 + 银色描边 + 顶部金属反光 + 镀铬 `>`/发送键；快捷输入仍 0.8s 悬停唤起、Enter 发送/Esc 收起、空输入离开球收起、无 placeholder/关闭按钮。⑤ **悬停**：原生 80ms 轮询 NSEvent + 球窗 frame，发 `commander:ball-hover` 到球页/气泡页。⑥ **命令/事件**：新增 `set_quick_input`、`set_ball_unread`、`commander:quick-input`、`commander:ball-hover`、`commander:ball-unread`；ACL `allow-set-quick-input`、`allow-set-ball-unread`。文档：契约 v0.4；新验证 `docs/validation/native-shell-metal.md`（历史 B/Lite 阶段 `native-pulse-bubble.md` 保留并标注）；原型 `prototype/shell-ball-redesign/{unread,depth}.html` + README 最终落地；截图 `docs/validation/assets/native-shell-metal-{ball,ui}.png`。验证：`typecheck` PASS；全量 **452/452**；`build` + `build:native` PASS；真机隔离探针 `size=[76,76]`（球 60）；client harness smoke **52/52**（interact 因缺 jsdom 未跑）；live 已重装，插件管理器 `restart-required`，用户重启后生效。已知：成功态干净截图、左半屏气泡/拖球/面板隐藏逐项截图、页内 DSH 浮球统一仍待做；未读只存 bubble 页内存。

44. **功能（2026-11-26 19:xx，用户需求：原生壳气泡在 commander 工作时展示具体动作）**：气泡 working 态从固定「正在思考」改为展示当前活动。① **规则**：`tool/call` 的 `arguments`（JSON 字符串）含非空顶层 `description` → 展示该值；没有就跳过（保留上一条，不猜工具名）。工具调用之间的 `assistant/message` 文本也展示（折叠换行/连续空白）。`turn/start` / `turn/end` 清空；没有活动时回退「正在思考」。② **数据面（加法）**：Host `commander.status` 增 `activity:{text,at}|null`，快照增 `commanderActivity`；`commander.message` 通道、消息环、存储表未动。③ **截断**：Host 截 200 字符（补 `...`）；Client 展示前截 40 字符（补 `...`），CSS `text-overflow: ellipsis` 兜住像素宽度。④ **实现**：`src/host/session/commander-events.ts`、`src/host/api/{state.ts,routes/handlers.ts}`、`src/host/index.ts`、`src/client/{state.ts,types.ts,bubble.ts,BubbleApp.tsx,window-styles.ts}`。⑤ **契约**：`native-shell-contract.md` v0.5、`m0-contract-patch.md` v1.1 加法字段；验证 `docs/validation/native-bubble-activity.md`。验证：`typecheck` PASS；全量 **459/459**；`build`（host+client+window）PASS；client harness smoke **52/52** + interact **195/195** + 新增 `bubble.mjs` **6/6**（jsdom 加载真实 `lib/window.js`；`/tmp/dshc-harness-modules` 提供 jsdom）。**部署**：Host 与 `lib/window.js` 都有改动 → `build` 后**重装 + 重启 DSH**；不重装仅硬刷新不会让 Host 发送新字段。

---

## 6. 未完成清单与建议路线

| 阶段 | 范围（源自 `NEXT-PHASE.md` §4） | 状态/建议 |
|---|---|---|
| **M2 看板** | 五列（2026-12-03 起 queued 并入运行中）/卡片/详情抽屉/人工改动 `board_edits` + 30s 合并注入/归档回收站（停滞徽标 2026-11-24 移除，见 §12）；无状态拖拽 | **已完成 + 2026-11-22 重构通过**（入口=主面板整页 `main` keyed `commander-board`；e2e 25/25 + devops 65 ASSERT + live Host 只读 PASS；live UI 物理点击 UNVERIFIED，见 §5 第 12 条） |
| **M3 闭环** | `turn/end` 注入、`commander_task_report`、审批悬浮卡、accept/continue、播报 | **已完成 + PASS**（e2e 25/25、单测 201/201、harness 43/43+92/92、live Host 只读 PASS；live 审批卡/accept-rework/角标 UI UNVERIFIED，见 §5 第 12 条；3 个 known limitations 见 §5 第 11 条） |
| **V6–V8** | V6 审批双处渲染；V7 Host→Client 推送；V8 插件重载 | **未做正式验证轮**（既有事实：M3 已实现审批双处渲染、SSE 实时可用、插件重载流程已验证；仍需按 NEXT-PHASE §3 出一轮正式 V6/V7/V8 记录） |
45. **功能（2026-11-27 10:xx，用户确认原型后落地：气泡多行 + 锚定 + 输入框优先）**：气泡从「单行 + 40 字符截断」改成「最多 5 行」。① **窗口**：`BUBBLE_HEIGHT 76 → 124`（pill 最高 99 + 上下 12 内边距），`BUBBLE_BALL_INSET=6` 让球心对齐 1 行 pill 中心；`position_bubble` 默认顶边对齐（`y = ball.y - 6`，向下长），`ball.y + 124 + 8 > 屏幕底` 时翻成底边对齐（`y = ball.y + 56 - 124 + 6`，向上长），并新增 `commander:bubble-anchor` 事件。② **文案**：`bubble.ts` 上限 40 → 120 字符，`line-clamp: 5` + 行高 16.2 兜住行数；新增 `bubblePillWidth/ContentWidth/RowsFromHeight/PillHeight/TextMotion` 纯函数（单行交叉 160ms / 多行先出后进）。③ **组件**：`BubbleApp` 去 `key={phase}` 让 pill 常驻，双层文本 + ghost 离场，宽度/高度按测量值缓动 210ms；显隐统一 180ms 弹入 / 150ms 淡出（演完再 `set_bubble(false)`）；输入框优先——打开时气泡先退 100ms、输入框再入，收起反过来（`closeQuick` 延迟 100ms 再发 `set_quick_input(false)`）；订阅锚定事件改 `data-anchor`；jsdom（harness）无 WAAPI 时降级到终态。④ **样式**：窗口顶/底锚定、pill 尺寸由脚本设、尾巴固定 16.5px（底锚 `bottom: 16.5px`）、输入条贴 8；移除 pill/quick-bar 的整块入场 `animation`（改 WAAPI）。⑤ **契约**：`native-shell-contract.md` v0.6；验证 `docs/validation/native-bubble-multiline.md`；原型 `prototype/bubble-transitions/`（含逐帧图与录屏脚本）。验证：`typecheck` PASS；全量 **492/492**；`build` PASS；client harness smoke **52/52** + interact **197/197** + bubble **6/6**；`cargo check` PASS。**部署**：Rust 常量与 `lib/window.js` 都变 → 重装 + 重启 DSH；真机待验项见 validation §4。
46. **修复（2026-11-27 22:4x，用户反馈：启动时浮球有一圈蓝色边框，鼠标移过去后就不再出现）**：蓝边是球按钮的**键盘焦点环**（`:focus-visible` 的 2px `#4f8bff` + `outline-offset: 1px`，`src/client/window-styles.ts`），不是状态/忙碌动画（截图逐像素量测：宽 2px、色 rgb(79,139,255)、离球 1px）。根因：壳 `show()` 球窗时 AppKit 把球窗设为 key，WKWebView 的初始焦点落到球按钮上，此时页面还没收到过指针输入 → 浏览器按「键盘焦点」处理，画出环；焦点被别处拿走（鼠标进窗口/点面板）后环消失且不再回来。修复走**方案 B（原生层，契约 v0.7）**：球窗 builder 加 `.focusable(false)`（tao 的 `canBecomeKeyWindow` 直接读这个标志）→ 球窗永不成为 key，拿不到键盘焦点、也就不会画环；球是纯指针控件（点击/拖动/悬停），键盘交互全部走面板窗与气泡窗。回归护栏新增 `tools/dev/native-focus-probe.mjs`：球窗任何采样不得有 document 焦点 / `:focus` / `:focus-visible` / `solid` outline；面板经 `set_mode(panel)` 仍须拿到键盘焦点；PATH 有 `cliclick` 时真实点击球心必须命中（旧产物在第一条断言即失败）。验证：`typecheck` PASS；全量 **516/516**；`build:native` PASS（release，3m32s）；`native-focus-probe` **PASS**（球窗 doc=false/fv=false，面板 doc=true，click=click-ok）；`native-shell-smoke` / `native-ipc-probe` / `native-window-probe` PASS；`m4-e2e` **10/10 PASS**。**副作用**：`window/visibility.focused` 现在等价于「面板窗已打开且聚焦」，审批/问答的接管条件随之只在面板打开时生效（面板没打开时回落 DSH 页内，避免接管后卡片没人看得见）。验证文档 `docs/validation/native-ball-focus-ring.md`。部署：**`build` + `build:native`（已跑）+ 重装 + 重启 DSH**（live 是快照式拷贝，只重启不重装不生效）；真机视觉待用户重启后确认。发布：包版本 **0.2.2**，tag `v0.2.2`；live 改为 GitHub 方式安装（`github:xx529/dsh-commander#v0.2.2&path:packages/dsh-commander`，`prepare` 钩子在安装机构建 `lib/` 与原生壳）。**0.2.3 补充**：GitHub 安装时 `prepare` 的原生壳改为「本地缓存 → GitHub Release 预编译产物（带 `.sha256` 校验 + ad-hoc 重签）→ cargo 冷编译兜底」三级；v0.2.2 的 GitHub 安装实测撞上 DSH 安装器「10 分钟无输出即终止」——codeload 只有 ~70 KB/s、仓库 tar.gz 28.9 MB，加上冷编译必然超时，故补发布产物（`dsh-commander-shell-darwin-arm64`）。
47. **修复（2026-11-28 00:2x，用户截图反馈：看板卡片优先级徽章「普通」被拆成两行）**：纯 Client CSS。根因是 `.dshc-board-card-meta` 为 `flex-wrap: nowrap`，四项（工作区名/轮次/优先级/下游）都参与收缩，而优先级徽章缺 `white-space: nowrap`——中文最小内容宽度只有一个字宽，flex 把它压到 ~11px 后中文逐字换行（同行的轮次徽章有 nowrap，所以只有优先级暴露；英文 `Normal` 也不会断，只在中文+窄列出现）。修复：`.dshc-board-priority` 增加 `flex: none; white-space: nowrap;`，宽度不够时由左侧工作区名（已有 `text-overflow: ellipsis`）让位。护栏：`tests/client/board-styles.test.ts` 新增「三个徽章 nowrap + meta/工作区可收缩」用例（旧 CSS 上失败，已验证）。实测（Chromium 真实布局，卡片宽 214/162/132px）：修复前 162px 处徽章 25×32px（两行），修复后 35×17px（单行）；162px 即看板最小列宽 180px 对应的卡片内容宽度。验证：`typecheck` PASS；全量 **517/517**；`build` PASS；client harness smoke+interact+bubble+quick 全 PASS。验证文档 `docs/validation/board-badge-nowrap.md`。部署：**Client-only，重装后硬刷新页面生效**（live 是快照式安装，不重装只刷新仍是旧 client）。发布：包版本 **0.2.4**，tag `v0.2.4`，GitHub Release 附同版本预编译原生壳（保持 `prepare` 的下载路径可用）。
48. **修复（2026-11-30 09:4x，用户反馈 `commander_task_dispatch` 单次 40+ 秒）**：I2 —— 显式 `candidate.mode=new` 的上下文收集改走 `sessionQuery.listSessions()` header（`readSessionHeaders`），不再为取标题解码 245+ 个会话日志；I3 —— 同一路径只跑 Jev 工作区段，跳过 `attachSessionQuestions` 与会话段，合成 `pSession=1` 并记录 `jev.workspaceOnly=true`。**边界**：真实 `SessionHeader` 无 title/lastActiveAt，header-only 路径 `title=''`/`lastActiveAt=createdAt`/`recentSessionTitles=[]`；仅显式 new（target 已由 candidate 固定）使用；显式 attach、未显式 candidate、confirm 仍走旧全量路径（未做 I1）。验证：`typecheck` PASS；全量 **524/524**；`m1-e2e` **54/54**；`m1r-e2e` **33/33**；`build` PASS；隔离受控 context 旧 23.3～36.2s → header 0.32～0.49s，显式 new 受控 43.4/52.2s → 0.28～0.51s（live 换算约 7.4～8.6s）；行为一致性脚本 `context/attachQuestions/sessionJevBody` 全 true。验证文档 `docs/validation/dispatch-fast-path.md`。**发布**：包版本 **0.2.5**，tag `v0.2.5`；desktop profile 改为 `github:xx529/dsh-commander#v0.2.5&path:packages/dsh-commander`（Host 改动，快照式安装 → 重装 + 重启 DSH 生效）。**风险**：risk-1 评测（32 条显式 new，BM25 fake，无真实 Jev）显示实际 target 100% 不变，但建议一致率 84.4%、pW 均值 0.849→0.750、auto 组成有翻转；`autoDispatch` 开启时需低置信回退/轻量标题/强制确认，当前未实施。
49. **修复（2026-11-30 15:0x，用户截图反馈：任务详情第 9 轮时「第 1…9 轮」被压成三行、最后一个 tab 顶出面板）**：纯 Client 展示层。根因是轮次导航用 `flex: 1` 平分宽度：抽屉内容 484px、9 轮减去间距后每个 tab 只有 **47px**，`第 N 轮`（最小 25px）+「当前」+ 目标副标题放不下 → 中文逐字折行、副标题只剩 `ds…`；20 轮时 tab 仅 **22px** 且整行溢出，最后一个 tab 超出导航 **108px** 被裁。修复：导航改成**编号轨道**——`轮次` 标签 + 只带编号的胶囊（`flex: none; nowrap`）+ `共 N 轮`；轮数再多只在轨道内横向滚动，`data-overflow` 两侧渐隐提示还有更早轮次，打开详情默认滚到最右（当前轮）。目标信息从胶囊副标题移出（本来在轮次 section 头），仍写进胶囊 `title`/`aria-label`。护栏：`board-styles.test.ts` 新增「胶囊不再平分/轨道可滚动/渐隐存在」用例（旧 CSS 失败）；harness 新增九轮 fixture + 5 条断言（每轮一枚、仅当前轮带「当前」与 `aria-current`、`title` 带工作区、显示总轮数）。实测（Chromium）：9 轮 tab 47×82→胶囊 27×26（当前 53×26），导航高 30px；20 轮轨道视口 408/内容 765、初始 `scrollLeft=357`、当前轮完整可见；360px 窄窗轨道 254/内容 331 同样可用。验证：`typecheck` PASS；全量 **525/525**；`build` PASS；harness 52+203+6+8 全 PASS。验证文档 `docs/validation/round-nav-overflow.md`（含前后截图 `notes/round-nav-*.png`）。部署：**Client-only，重装后硬刷新页面生效**。**发布**：包版本 **0.2.6**，tag `v0.2.6`；desktop profile 以本地路径重装（未发 GitHub Release 预编译壳，GitHub 安装会走 prepare 的缓存/冷编译兜底）。

| **M4** | 原生壳、系统级悬浮、全局热键、Windows、语音、周报 | **P1 已实现（macOS，当前 v0.7）**：Tauri 2 壳 + Host supervisor + 窗口页；液态金属球（76/60/8、**球窗不参与键盘焦点**）+ 金属气泡/快捷输入 + 银白 working 卫星 + 绿色未读脉冲 + **气泡当前活动（工具 description / assistant 文本，最多 5 行、336×124、贴屏幕下方向上长）**；单测/构建/smoke/真机探针通过（§5 第 43/44/46 条、`docs/validation/native-shell-metal.md`、`docs/validation/native-bubble-activity.md`、`docs/validation/native-ball-focus-ring.md`）。P2（跨 Space/全屏、审批接管、Windows）未做 |
| 工程收尾 | ① known limitations 后续项（board PATCH 事务化、fail-open metric 落点、rework 幂等键）；② git 工作树未提交（`master` @ `d8d1543`，含本文件）；③ `README.md` 仍写"未开始编码"（已过期）；④ live 测试数据清理（见 §8）；⑤ 缺 `docs/retro` 复盘；⑥ 未接 CI（201 条测试与 e2e 建议纳入）；⑦ devops `check-m0-api.sh` 有 MEDIUM（语法/覆盖缺口，独立 Live API 证据已由 tester 补）；⑧ `verify-live-m0.mjs` 的 inject 断言需更新为三项 locale | 交接后按优先级处理；清理 live 测试数据前先确认用户是否还要保留 |

> **已知性能边界（2026-11-18 hotfix 后）**：会话列表在 **fresh 大工作区 `limit=50`** 时仍 >2s（实测 `capability-settings` 工作区 3.85–5.30s）；当前 **UI 已固定 `limit=20`**（设置页/自定义 attach 选择器），该范围实测 0.18–1.2s。**后端分页/缓存列为后续优化项**（不做无谓缓存；若未来 UI 需要更大列表，先加 cursor 分页再放开 limit）。

---

## 7. 开发约定（硬约束）

1. **不改冻结决策**：`docs/NEXT-PHASE.md` §2 十条（尤其：指挥官是普通会话、不拆工作/不评估、只注入最后回复、无 scheduler、任务记录唯一真相、Jev 只判工作区/会话、能力交给面板、审批只在界面、一期只在 DSH）。
2. **不做什么**：原生壳、能力目录/Resolver、scheduler、投影/事件表、`brief_user`、一期不做 FTS、不新增确认路由、不新增表/事件类型。
3. **Host 是唯一写者**：Client 只发命令/发消息；存储只经 store 层；HTTP 写入走 requestId 幂等。
4. **任何代码改动必须补测试**并跑 `pnpm --filter dsh-commander test`（当前 **232/232**）；涉及工具 schema/渲染、client 加载、派发状态机、去重/幂等的改动必须有针对性回归（历史 HIGH 均源于这些点）。
5. **改契约先改 `docs/architecture/**`**（implementation-plan + 对应 patch），保持单一权威；冻结文档（NEXT-PHASE/ARCHITECTURE/PRODUCT-DESIGN）只允许 Lead 批准的**事实修正**。
6. **live 操作前先隔离验证**（`tools/dev/*` / 隔离 `DSH_HOME`），安装/重启/卸载由用户执行；不要在 live 上游脚本或反复重载。
7. **全确认模式是当前产品决策**：默认每次人工确认、`autoDispatch=false`；重开 auto 需重跑 V5 并满足 `V0-GATE.md` §6，不得通过调参/放宽阈值。

---

## 8. 当前 live 状态与残留测试数据（2026-11-18 11:4x，以 `/commander/state` 实测为准）

| 项 | 值 |
|---|---|
| origin | `$DSH_WEB_URL`（**不要写死**；重启/重载后端口会变，本次会话实测 `http://127.0.0.1:54132`） |
| 插件 | desktop profile 已装 `file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`（bundles 含 `dsh-commander`）；`/commander/health` 200 `{ok:true,version:"0.1.0",panel:"present",binding:"bound"}`；**client `lib/client.js` = 246,540B（sha 前 16 `07d9af06…`，含看板/审批卡/自定义卡/i18n 81 key 修复）**；**最后 reload ≈ 2026-11-18 11:36** |
| 绑定 | workspaceId `c83dde64-4bf2-43c3-91ec-6f455401475b`，路径 `/Users/lzx/Documents/deepseek-harness/commander`，commander 会话 **`session-5e70318d-7148-4b58-9ce7-80905d5f4e53`**（本轮重绑；旧 `session-59d99d5b…` 已弃用，勿用于 handover 之后的验证），model 未设置（空） |
| 配置 | Jev `typesafe` / `https://api.typesafe.ai/v1/systemone` / `jev-latest` / keyEnv `JEV_API_KEY` / threshold 0.8 / confidenceFloor 0.5 / timeout 1500ms；board archiveAfterDays 30 / syncUserEdits true；ui theme `follow` |
| 任务计数 | 快照 **rev=3、tasks=6、workSessions=4、pendingDispatch=null**（平台重启后 rev 归零；tasks/workSessions 随测试数据增长）；`metrics={injections:0,deduped:0,pendingSkipped:0,injectFailures:0,projectionUnavailable:0}`；快照含 `archiveSummary`/`workSessions`（M2/M3 最终 build 已部署） |
| 残留测试任务 | `task_mwky02js3cad7e`（running，调研 LlamaIndex 最近更新，Research 工作区）、`task_mwkvrhkie0ad1a`（running，HtDot 导出按钮灰度开关·auto 能力验证）、`task_mwkv0q9d7230c9`（running，HtDot 订单导出加开关）、`task_mwkux1fs73b059`（draft，HtDot 订单导出加开关）——均为 M1 live 测试数据；对应测试工作会话仍在 `sessions` 表/DSH 侧栏，清理/保留由后续开发者与用户决定 |
| white名单 | 仅 `agent-workspace`、`Research` 为 allowed=true（commander/dsh-commander 工作区 allowed=false） |
| 注意 | 历史文档（m0-live-install 等）记录的是更早绑定（repo 路径/`session-55f9f4dc…`）；以本表实测为准（用户可能已重绑）。live 测试数据目录：`docs/tasks/htdot-order-export-switch/`、`tests/artifacts/m0/live/**`、`tests/artifacts/m1/live/**` |

---

## 9. 文档索引

| 类别 | 文档 |
|---|---|
| 产品/交接 | `docs/PRODUCT-DESIGN.md`、`docs/NEXT-PHASE.md`、`docs/ARCHITECTURE.md`、**本文件** |
| 实现蓝图/契约 | `docs/architecture/implementation-plan.md`、`m0-contract-patch.md`、`m1-contract-patch.md`、`validation-protocol.md` |
| 复核/审计 | `docs/architecture/{m0-review,client-load-audit,v5-review,v5-reopen-plan}.md`；`docs/validation/{V0-GATE,audit-m0,audit-m1,audit-V1-V4,audit-V5-*}.md` |
| 验收/运行记录 | `docs/validation/{m0-accept,m0-live-install,m1-accept,m1-boot,m2-accept,m3-accept,m1-artifacts/client-load-repro}.md`、`v1–v5-*.md` |
| 研究/评测 | `docs/research/{validation-env,capability-panel-api,v5-failure-analysis}.md`、`research/notes/dsh-capabilities.md`、`docs/eval/**` |
| 原型 | `prototype/README.md`、`prototype/app/`、`prototype/shots/` |


---

## 10. M5 追加派发（2026-11-20，已实现，待 live 走查）

> 契约：`docs/architecture/m5-continue-dispatch.md`（含实现落点 §19、验证证据、已知限制）。本次只实现代码与测试，**未动 live**。

### 10.1 行为变化

- `commander_task_dispatch` 允许 `draft/proposed/review`；`queued/running/blocked/done/cancelled/archived` 仍拒绝。`review` 续派 = 第 N+1 轮：`round+1`、上一轮 `acceptance`/`reportSummary` 进 `acceptanceHistory`、当前验收清空、`review→queued`。
- review 首次调用 `needs_confirmation` **保持 review**（不再写成 proposed）；默认推荐原会话 attach；续派复用 `autoDispatch` 门控（100% 且开关打开可直接开新一轮，不再强制确认）。同一会话续派 brief 只发增量，不重复目标/上一轮验收。
- `commander_task_dispatch` 新增 `instruction`（写进 brief 的「本轮要求」）与 `userRequest`（用户原话，展示/审计）；`DispatchRecord` 落 `brief/round/kind/userRequest`，详情返回 `dispatches[]` 全部轮次。**（2026-11-26 起 `instruction` 已删除、brief 模板已退役，见 §13）**
- 看板「返工」改为「继续派发」：`POST /continue`（`/rework` 兼容别名）只写 `pendingInstruction` + timeline，任务保持 review，向指挥官注入 `[task-continue]`；由指挥官再走 `commander_task_dispatch`。不再直接 prompt 工作会话。
- Client 详情：标题第一；状态/工作区/轮次在标题下；轮次导航（无轮次级状态）；每轮「用户原话 → 派发 brief 原文 → 工作会话 → 报告/验收」；历史轮折叠；继续派发 composer；看板卡显示「第 N 轮」而非「验收 N/N」。
- 旧轮次 `sessions` link 不参与状态跟踪/注入；`commander_task_report` 在 round>1 时只接受当前轮主会话。
- **2026-12-02 block 修复**：`commander_task_update(action=block)` 默认先停 running/queued 工作会话（`stopTaskSessions`，失败返回 `delivery_failed` 且不落 blocked）；`keepSession:true` 只标注；手动 block 写 `block.code='manual'`，只能 `recover`，机器写入（`report_blocked`/spawn 失败）保留 `turn/start` 自动恢复。`recover→running` 只改状态，不唤醒/不投递会话。看板新增 `POST /pause` 与「暂停会话」按钮；`report(blocked)` 同样先停会话，spawn 失败写 blocked 不停会话（失败早于 link/primary 提交，避免误伤 attach 目标）。stop 成功后 work link 收敛 `idle`（cancel 一并受益）。
- **2026-11-20 live 反馈修复**：同一会话续派 brief 只发增量（不再重复目标/上一轮验收）；续派复用 `autoDispatch` 门控（100% 且开关打开自动开新一轮）；`finishDispatch` 对 `turn/start` 顶掉 task.version 的竞态做重试，避免「第一次报 version changed、brief 已发出、重试又发一遍」的重复派发；取消任务（工具/看板）先 `sessionController.cancel` 关联 running/queued 会话，停止失败则不取消任务。

### 10.2 验证（2026-11-20）

| 项 | 结果 |
|---|---|
| typecheck | PASS |
| `pnpm --filter dsh-commander test` | **344/344 PASS** |
| `pnpm --filter dsh-commander build` | PASS |
| client harness | **173/173 PASS** |
| `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **26/26 PASS，0 FAIL，3 INFO** |

### 10.3 部署

- Host 改动 → `pnpm --filter dsh-commander build` 后**重装插件 + 重启 DSH**。
- Client 改动 → 重装/重启后**硬刷新**；原生壳需 `build:native` + 重装（如启用）。
- 存储零迁移（新字段可选，旧记录按 round=1 / 空 history 读取）。

### 10.4 未走查

- live 真实多轮任务（review → 继续派发 → 确认 → 第二轮 → 验收）尚未由用户走查；隔离 e2e/harness 已覆盖 Host 语义与 DOM 装配。
- continue composer 只提交批注；最终目标仍在确认卡里选择。
- `blocked` 不允许续派；续派复用 `autoDispatch`，开关关闭或门控不通过时才确认。


**最近一次更新：2026-11-30 15:1x（Asia/Shanghai），发布 0.2.6（任务详情轮次导航改为编号轨道，修掉多轮挤压）：`typecheck` PASS、全量 525/525、`build` PASS、client harness 52+203+6+8 全 PASS；发布记录见 §5 第 49 条，验证文档 `docs/validation/round-nav-overflow.md`。**


---

## 11. 任务状态机定案 v1.0 实施（2026-11-22）

- **契约**：`docs/architecture/task-state-machine-final.md`（唯一口径）。实施范围：A 状态机/工具、B 依赖与提醒、C 看板/UI、D 文档/测试。
- **状态枚举不变**（9 个），看板五列：待派发 / 运行中（queued 并入，卡片标「排队中」）/ 受阻 / 待验收 / 已验收；取消/归档在回收站；**删除通用状态拖拽**，人只保留 accept/archive/restore/cancel 按钮。
- **唯一迁移入口**：`src/host/tasks/state-machine.ts`（迁移图 + actor 权限 + 守卫 + 副作用）。所有写任务状态的入口（dispatch/report/turn/update/accept/archive/restore/cancel）都经它；`src/host/tasks/dependencies.ts` 负责 `dependsOn/ready/waitingFor` 纯函数与 DAG 校验。
- **工具面**：新增只读 `commander_task_get`；`commander_task_update` 改为 action enum + 必填 `expectedRevision`（stale → `task_stale_revision`，不落盘）；`commander_task_dispatch` 增加 `dependency_unmet` / `pending_dispatch_exists` 守卫；`commander_task_report` 来源仅 queued/running/blocked。
- **依赖提醒**：`src/host/tasks/notifications.ts`。accept 首次成功 → `[task-unblocked]`（一次一条，dispatch 结算后 pump 下一条；成功写 `dependencyNotifiedAt`；2026-12-09 起触发来源扩展为「交接材料就绪」，并新增 `[task-handoff]` 补投，见 §11.1）；cancel 成功 / review 来源 archive → `[task-dependency-blocked]`；Host 不自动派发、不自动改后继状态。
- **看板/API**：`PATCH /commander/board/tasks/:id` 只允许 priority/title（status → 400）；新增 `POST /commander/tasks/:id/cancel`；archive 写 `archivedFrom`，restore 按 archivedFrom 回退。
- **验证（本地，2026-11-22）**：typecheck PASS；`test` **373/373**；`build` PASS；`build:client` + client harness **51/51 smoke + 182/182 interact**（合计 233/233）；m1/m1r/m23 e2e 见交付报告。
- **部署**：Host 改动 + 新增 `lib/host/tasks/*` → `pnpm --filter dsh-commander build` 后**重装插件 + 重启 DSH**；Client 改动 → 硬刷新。存储零迁移（只加可选字段 `dependsOn/dependencyNotifiedAt/archivedFrom`，不新增表）。
- **破坏性变更**：task_update 参数（status→action+expectedRevision）、看板 PATCH status（移除）、新增 task_get；旧任务记录可继续读写。

### 11.1 增量：验收只属于人 + 交接说明解耦（2026-12-09）

- **验收只属于人**：模型工具 10 → 9，删除 `commander_task_accept`；设置项 `commander.allowCommanderAccept` 删除（旧 profile 残键读取时忽略、不迁移）；`review>done` 只接受 `user_accept`。人专用 `POST /commander/tasks/:id/accept`（可选 `note`）行为不变；历史 `acceptedBy='commander'` 只作展示。
- **交接说明解耦**：`DependencyNotifier.afterHandoff(taskId, 'accept'|'report')`；可派发的 draft/proposed 后继收 `[task-unblocked]`（汇总全部上游 `acceptNote` 优先 / `reportSummary` 兜底，一次一条）；已开工的 queued/running/blocked/review 后继收 `[task-handoff]` 补投（不派发、不改状态、不写 `dependencyNotifiedAt`）。`dependsOn` 门控语义不变。
- **契约**：`docs/architecture/accept-handoff-decoupling-contract-patch.md`（取代 `accept-handoff-contract.md` §3/§4）。**验证**：`docs/validation/dependency-gate-p1p2-2026-12-09/REPORT.md`。

---

## 12. 看板「停滞」标记移除（2026-11-24）

**行为变化**：看板不再有任何「疑似停滞 / 停滞」判断与徽标。长静默任务（例如 `running` 超过 20 分钟无活动）不再显示标记，也不触发任何自动动作（与之前一致：从来没有自动改状态）。

- **Host**：删除 `STALE_AFTER_MS`（原 `src/host/config.ts`）、`taskIsStale`/`staleOf`（原 `src/host/board/service.ts`）、`TaskView.stale`/`TaskListRow.stale` 与全部下发点（`api/state.ts`、`api/routes/handlers.ts` 详情/列表/回收站、`query/tasks.ts`、`tools/index.ts` 的 `commander_task_list` schema+render）。`buildTaskView` 不再需要 `at` 参数（SSE 与快照调用同步简化）。
- **Client**：删除 `isStaleTask`（`src/client/board.ts`）、卡片徽标渲染（`src/client/BoardPage.tsx`）、`TaskView.stale`/`TaskDetailView.stale`、`normalizeTaskDetail` 的 `stale`、`.dshc-board-stale` 样式与 `board.card.stale`/`board.card.staleBadge` 两份字典。
- **契约**：`m2m3-contract-patch.md` §2.2/§2.3/§2.5/§2.7、`implementation-plan.md` §8.3/§10、`task-state-machine-final.md` §5.8/§5.7 表述同步；`task-query-design.md` 行字段去掉 `stale`。
- **测试**：`m2-board.test.ts` 新增「快照/详情/PATCH 返回均不含 `stale` 字段（种子任务 21min 无活动）」，`interact.mjs` 新增「长静默 running 卡不渲染停滞徽标」；删除 `isStaleTask` 单测与 e2e 的 stale INFO 项。
- **验证**：`typecheck` 通过；`test` 420/420；`build` 成功；client harness smoke 51/51 + interact 195/195；`m23-e2e.mjs` 26 PASS / 0 FAIL / 2 INFO。
- **部署**：Host 改动 → `build` 后**重装插件 + 重启 DSH**；Client 一并重装后**硬刷新**。

---

## 13. 派发消息原样透传（2026-11-26，已实现，待 live 重装+重启）

**用户口径**：派发时不允许程序拼接任何内容；指挥官给什么，派发时就是什么；标题/目标/验收提示/约束/上轮结论/上轮验收统统不由程序添加，也不自动截断。

- **契约**：`docs/architecture/dispatch-prompt-passthrough.md`（取代 `implementation-plan.md` §9.5 与 `m5-continue-dispatch.md` §6）。
- **工具面**：`commander_task_dispatch` 新增 `prompt`（工作会话首条消息全文）——首次调用必填，确认调用可省略（复用确认卡里那一份；传了以新传入覆盖）；删除 `instruction`；`userRequest` 语义不变（仅展示/审计）。
- **Host**：`src/host/dispatch/brief.ts` 整文件删除；`DISPATCH_BRIEF_MAX_CHARS` 删除；`spawnDispatch` 直接 `prompt({content:[{type:'text', text: prompt}]})`；`PendingDecision.prompt`（内存 TTL 30m）；`DispatchRecord.brief` = 原文；`instruction` 字段不再写。
- **指挥官输入面**：`commander_task_get` 新增 `goal / acceptance[] / reportSummary / acceptanceHistory[] / pendingInstruction`（列表接口不变），让指挥官自己写标题/目标/验收提示/上轮结论；system prompt 2c/2d/4c/4d 与 `[task-continue]`/`[task-unblocked]` 文案同步改为「自己写 prompt、批注原文必须写进去」。
- **不再兜底**：漏写任务定义或漏抄看板批注，工作会话就收不到（用户明确取舍）。
- **验证（本地，2026-11-26）**：`typecheck` PASS；`test` **463/463**；`build` PASS；`m1-e2e.mjs` 见 §13.1。
- **部署**：Host 改动（含删除 `lib/host/dispatch/brief.js`）→ `build` 后**重装插件 + 重启 DSH**；Client 只删了一个未使用字段，重装后硬刷新即可。

---

## 14. 能力筛选修复 v0.2.9（2026-12-02）

**用户原则**：new 会话派发一律走 dsh-capability-settings；0 项 = 没有合适能力，不能全开；timeout/失败退避重试总 3 次；仍失败才回退工作区默认能力（不增不减）并标 degraded；draft 只落 needs；attach 本轮不重筛。

- **根因**：rank 成功但 0 项过阈值 → commander 直接 `fallback/empty_plan`、未调 apply → 会话无覆盖 = 全开；auto 路径还丢弃了 `capabilityNeeds`。
- **Host**：`capability.ts` 重写（空 plan apply、3 次/500ms→1500ms 重试、错误码/耗时/摘要日志、degraded）；`spawn.ts` new 一律筛选、draft 用落库 needs；`service.ts` 首次调用落 `PendingDecision.capabilityNeeds` + `TaskRecord.capabilityNeeds`，auto/confirm 都传递；`commander_task_create/update/get` 支持并透出 needs 与 capabilities。
- **契约**：`implementation-plan.md` §6.2/§6.3、`m1-contract-patch.md` §4、`ARCHITECTURE.md` §4.3 已同步：0 项 apply 空 plan；失败 3 次后 degraded 回退；`capabilityPolicy.mode` 不再作为 new 会话开关；attach 不重筛。
- **UI**：看板卡片、任务列表、任务抽屉、`commander_task_dispatch` 文本显示 `degraded + reason + attempts/errorCode`；`capabilitySummary` 新增 `degraded/reason/failedStage/attempts/errorCode/errorSummary/unclosableCount/disabledCount`。
- **测试**：`capability.test.ts` 10 条；`dispatch.test.ts` 新增 5 条（0 项空 plan、timeout/5xx 3 次重试 degraded、auto needs、confirm 复用 needs、attach 不判定）；`tools.test.ts` 新增 draft needs 不触发 panel。
- **部署**：Host + Client 都改 → `build` + `build:native` 后**重装插件 + 重启 DSH**；重启会短暂关闭窗口。

---

## 15. 预热预算 5 分钟 + 手动触发（v0.2.17，2026-12-02）

**用户口径**：0.2.15 默认 `prewarmBudgetMs=45000`，实测 107 个候选只覆盖 73 个、46.5s 被截断（超 1.5s），attach 仍要读 218 个标题；预热上限改 5 分钟，并要能手动触发、截断可观测。

- **配置**：`sessionCache.prewarmBudgetMs` 默认 **300000**（5 分钟），范围 1s–15min；`prewarmDelayMs=5000`、`prewarmTopN=40`、`prewarmConcurrency=3` 不变。
- **手动触发**：`POST /commander/cache/prewarm`（无 body 或 `{}`），立即返回 `{ok,runId,status,joined,metrics}`；`status=running|joined|disabled|disposed`；与启动预热共用 `inFlight` 单飞锁，完成后写同一份 metrics；鉴权与 `GET /commander/state` 一致。
- **指标**：`GET /commander/state` → `metrics.sessionCache.prewarm` 新增 `status/runId/target/attempted/loaded/skippedNoStat/readFailures/budgetMs/truncated`；`truncated=true` 仅表示预算耗尽且仍有未处理会话，不是整轮失败；`sessions` 保留为 `target` 兼容别名。
- **IO 控制**：并发 3；每页后 `sleep(10)` + `setImmediate` 让路；读取前先做 stat/revision 探测，stat 不可用/失败/live/`memory:` 会话直接跳过，不读日志；读取路径与缓存语义未改。
- **验证**：`typecheck` PASS；全量 **665/665**；`build`/`build:native` PASS；client harness 全 PASS；`m1-e2e` 54/54、`m1r-e2e` 33/33、`m23-e2e` 26/26、`m4-e2e` 10/10。真实数据：live 45s 版 `target=107/loaded=73/46523ms`（截断）；live 300s 版（0.2.17 实际运行）`target=226/loaded=226/73329ms/truncated=false/cacheEntries=226`；离线 300s 交叉验证 `target=265/loaded=265/6553ms`。详见 `docs/validation/prewarm-5min-2026-12-02/REPORT.md`。
- **发布**：包版本 **0.2.17**，tag `v0.2.17`；Release https://github.com/xx529/dsh-commander/releases/tag/v0.2.17；tarball SHA `b2dec20a93174ba91996396b03aa751de603dabef07c1514f37f789796d1ba0a`；三产物 SHA（window `da2a…` / client `46c9…` / native `35d1…`）与安装副本一致。安装后返回 `restart-required`；本 agent **未主动重启**，但观察到安装后 live 运行时已加载新代码并自动跑启动预热（profile/HMR 重载，非本 agent 发起的重启），需后续排查 plugin-manager 重载行为。

---

## 16. 缓存 TTL 30 分钟 + 预热对齐候选集 + 刷新让路（v0.2.18，2026-12-02）

**用户口径**：5min TTL 在真实使用里动辄过期（静置 5min 后 attach 226 条全部 stale、触发 226 次后台刷新，attach 12.975s vs 热缓存 3.702s）；预热 topN=40 只覆盖 226/293，67 个候选要 attach 时整包读标题。要求 TTL→30min（1min–2h 可配）、评估 maxUses 20→40、prewarmTopN→60，并让 dispatch/attach 期间的后台刷新让路。

- **配置**：`sessionCache.ttlMs` 默认 **1800000**（30min，范围 60000–7200000）；`maxUses` **40**；`prewarmTopN` **60**；新增 `prewarmScope: 'all' | 'topN'`（默认 **all**，target 直接对齐非 live 候选集；topN 为有界模式）；`maxEntries` **1024**；`prewarmBudgetMs=300000`、`prewarmDelayMs=5000`、`prewarmConcurrency=3` 不变。
- **刷新让路**：`collectDispatchContext`（非 headersOnly）用 `beginForegroundRead()` 包住上下文构建；期间后台 stale 刷新不启动（`refreshDeferred/refreshSkippedDuringDispatch` 计数），已启动刷新在 IO 边界中断（`refreshesInterrupted`），结束后按并发 2 恢复。预热/普通读取不触发。
- **指标**：`metrics.sessionCache` 新增 `freshHits/refreshQueued/refreshDeferred/refreshSkippedDuringDispatch/refreshesInterrupted/refreshQueueDepth/refreshActive`；`prewarm` 新增 `candidates/scope`；`target` 与 `candidates` 的差即覆盖缺口。
- **验证**：干净 worktree（发布提交 `28d00af`）typecheck PASS；全量 **671/671**；`build`/`build:native` PASS；client harness 全 PASS；`m1-e2e` 54/54、`m1r-e2e` 33/33、`m23-e2e` 26/26、`m4-e2e` 10/10。
- **真实数据（离线，根会话 581）**：`topN40=302/581`、`topN60=394/581`、`all=581/581`（gap 0；all 耗时 22.1s，统计口径 stat 2ms）。静置 10/20/30min 的等价 attach：stale `0/0/512`，30min 时 512 次刷新全部延后、attach 期间启动 0 次（无让路对照 22 次）。
- **live（安装后宿主重载，未重启）**：`candidates=287 / target=287 / loaded=287 / duration=143141ms / truncated=false / cacheEntries=287`；改动前 0.2.17 `target=226`、候选 293（77.1% → 100%）。
- **发布**：包版本 **0.2.18**；分支 `release/0.2.18`；tag `v0.2.18` → `28d00af`；Release https://github.com/xx529/dsh-commander/releases/tag/v0.2.18；tarball SHA `af332b2d2c9d7307d58709b3f60805afdb791c8b9fabde9b710818c0e3a8adeb`；三产物（window `da2a…` / client `46c9…` / native `a66d…`）与安装副本一致。安装返回 `restart-required`；**未主动重启**。
- **注意**：安装后 plugin-manager 的 profile/HMR 路径仍会自动重载 Host（与 v0.2.17 相同），这不是本 agent 发起的重启；若用户要求严格「安装后不生效」，需要单独排查该重载行为。详见 `docs/validation/cache-ttl-30min-2026-12-02/REPORT.md`。

---

## 17. 看板按创建时间排序 + 共享会话标题（v0.2.19，2026-12-02）

**用户口径**：看板六列统一「最早创建在上」（原为 `updatedAt`/`lastActivityAt`/`block.since` 倒序，且待派发列把待确认卡置顶）；共享会话提示显示完整会话标题（原为 `…<id尾部>`），悬停不得再读会话。

- **排序**：六列统一 `createdAt` 升序，同毫秒按 `id.localeCompare` 升序；旧快照缺 `createdAt` 回退 `updatedAt`。Host 在 `buildTaskView`（快照与 SSE 共用）和 `/commander/archive` 行下发 `createdAt`；卡片底部时间改为 `createdAt ?? lastActivityAt ?? updatedAt`。待派发列不再置顶（`pendingDispatch` 徽标/高亮保留）；回收站仍按归档月/日分组、跨天 `updatedAt` 倒序，同一天内 `createdAt` 升序，分页游标不变。
- **标题**：`buildSnapshot()` 一次批量解析 `primarySessionId` ∪ `workSessions.sessionId` 的标题（`readSessionTitlesCached`，命中预热/内容缓存不读日志），任务行下发 `primarySessionTitle`、`workSessions[]` 补 `title`。Client `BoardSessionIndex` 增加 `titles/sessionsByTask/cardCountBySession` 与 `boardSessionHint`：提示显示完整标题，最多 3 个 + `+M`；无标题/已删除/未加载显示「未命名会话」，完整 id 留在 tooltip；超长标题省略号截断（提示条仍 23px）。
- **SSE 失效**：`task.updated` 换了 `primarySessionId` 且未带新标题时，Client 丢弃旧 `primarySessionTitle`，等下一次快照补。
- **验收**：排序验收 `docs/validation/board-created-order-2026-12-02.md`；标题验收 `docs/validation/board-session-title-2026-12-02/REPORT.md`。
- **验证**：typecheck PASS；全量 **677/677**；`build`/`build:native` PASS；client harness 全 PASS（`interact` 219/219）；`m1-e2e` 54/54、`m1r-e2e` 33/33、`m23-e2e` 26/26、`m4-e2e` 10/10。
- **发布**：包版本 **0.2.19**；分支 `release/0.2.19`（从 `75f0ba3` 切出）；tag `v0.2.19` → `2cb6288`；Release https://github.com/xx529/dsh-commander/releases/tag/v0.2.19；tarball SHA `a65bb55749d3a7337e267c97a501d65abb5416a0e8ec6584cc85573eb248cef5`；三产物（client `04ba7c…` / window `17ef8c…` / native `35d1ef…`）与安装副本一致。安装返回 `restart-required`；**未主动重启**。
- **0.2.18 保留**：`v0.2.18` 是 `v0.2.19` 祖先；`git diff v0.2.18..v0.2.19 -- packages/dsh-commander/src/host/session packages/dsh-commander/src/host/config.ts packages/dsh-commander/src/host/dispatch` 为空，TTL 30min/`prewarmScope=all`/dispatch 让路代码与产物均在。详见 `docs/validation/release-v0.2.19-2026-12-02/REPORT.md`。

---

## 18. 派发新会话带模型标题（sessionTitle，2026-12-03）

- **入参**：`commander_task_dispatch.sessionTitle?: string`（建议 10–15 字，最多 40 码点；trim + 折叠空白；空串=未传）。仅 `mode='new'` 生效。
- **链路**：`create()` 成功后调 `sessionController.rename({sessionId,title})`（`user` 来源钉住，自动标题不覆盖；3s 超时/失败只 warn，不阻断派发）；attach 永不改已有标题；不传保持默认。确认调用可省略（复用 pending decision）或补传/覆盖。
- **落库/可见**：`DispatchRecord.sessionTitle`（任务详情 `dispatches[]`）；会话标题本身是 DSH `session/title` 事件，看板 `primarySessionTitle` 与会话列表同源。
- **验证**：typecheck PASS；全量 **685/685**；`build` PASS；`m1-e2e` **56/56**（新增标题 2 断言）、`m1r` 33/33、`m23` 26/26。详见 `docs/validation/dispatch-session-title-2026-12-03/REPORT.md`。
- **状态**：分支 `feature/dispatch-session-title`（基于 `release/0.2.19`），**未 bump 版本/未发布/未重装/未重启**。

## 19. 启动预热阻塞修复：直读持久化 + 延迟 30s（2026-12-03）

**用户口径**：重启 Desktop 后很久才加载出内容，怀疑启动预热卡住首屏；预热本应在后台。

- **根因**：预热不在主流程 await（`schedule()` 只排定时器），但逐会话调用 `sessionQuery.readSession`；DSH 的 `readSession` 每次先 `persistence.list()` 全语料库（当前 45 个项目目录 / 1248 个会话文件，readdir + stat + 首帧 zstd）。297 个候选 = **298 次全库 listing**，O(候选 × 全库) 的启动 IO 与首屏读争抢。live 实测 `target=297/loaded=297/durationMs=231928`（23:56:51→00:00:43）。单次 listing warm 112–139ms；live 冷/争抢下折算 ~780ms/次。详细证据与复现见 `docs/validation/prewarm-startup-2026-12-03/REPORT.md`。
- **修复**：`session-content.ts` 新增 `preferPersistenceHandle`：预热用 `sessionPersistence.open(id,'read')` + `handle.read(0)` 直读单会话，`open` 不可用/失败/live 才回退 `readSession`；revision+size 稳定性校验不变。`prewarm.ts` 传该选项；`prewarmDelayMs` 默认 **5000 → 30000**，放到首屏之后。旧 DSH 无 `open` 自动回退。
- **对照（真实 `~/.dsh/sessions`，297 会话）**：旧路径预热 **47.5s** / 启动窗口列表探针 **593ms**；新路径 **13.3s** / **138ms**（4.3x）；无延迟同条件 **62.7s → 13.8s**。direct 基准用 `zstd -dc`，13.3s 为上界；live 预计回落到 ~10–15s。
- **验证**：`typecheck` PASS；全量 **684/684**；`build` PASS。新增直读/回退/live/批量透传与预热直读集成断言；新增 `tools/dev/bench-prewarm-startup.mjs` 可复现基准。
- **部署**：`pnpm --filter dsh-commander build` 已跑；**安装 + 重启由用户执行**（本 agent 未重启）。重启后约 40s 读 `GET /commander/state` 的 `prewarm.durationMs/lastAt` 复核；预期 `lastAt≈ready+30s`、`durationMs≈10–15s`、`loaded=target`。

---

## 19. 0.2.20 重启仍卡：预热窗口与内容窗口重叠（2026-12-03）

**用户口径**：0.2.20 已装（直读 + 30s 延迟），重启仍要卡一段时间才加载出内容。

- **0.2.20 live 时间线**：主进程 09:07:44.5 → Host ready 09:07:50.5 → Chromium 缓存 09:07:51–54 / 窗口几何 09:07:55 → **最后一次会话 applyRecord resume 09:08:35–40** → **内容图标 09:09:33**；预热 **09:08:20.5–09:09:13.8（53.3s / 301 会话）**。30s 延迟落在内容窗口内，预热与会话恢复/渲染争抢。
- **指标**：`target=301/loaded=301/durationMs=53322/lastAt=09:08:20.505`，`lastAt-30s≈ready`；直读是否生效无法从 0.2.20 指标区分（53.3s/301=177ms/会话，受控直读 13.3s/297）。
- **改动**：`prewarmDelayMs` 默认 **30_000 → 180_000**；`prewarm` metrics 加 `scheduledAt/delayMs/endedAt`；`SessionContentMetrics` 加 `handleReads/handleFallbacks/lastHandleError`；`/commander/health.timeline` 加 `processStartedAt/applyStartedAt/readyAt/firstRequestAt/firstSseAt`。**未再改直读实现**，先用计数器判定 0.2.20 直读是否生效。
- **验证**：typecheck PASS；全量 **691/691**；build PASS。
- **重启后判据**：`lastAt-scheduledAt≈180000`；`handleReads≈target && handleFallbacks=0` → 直读生效，53s 是解析成本，下一步做 startup topN/分页限速；`handleFallbacks>0` → 看 `lastHandleError` 修回退；若首屏仍卡 40–100s，用 `firstRequestAt/firstSseAt` 对齐 `applyRecord resume` 继续查客户端 boot/会话恢复。
- **交付**：`docs/validation/prewarm-restart-0.2.20-2026-12-03/REPORT.md`（含 evidence/ 时间线与 live 指标）。**未重启用户 Desktop**。

---

## 20. 0.2.21 重启 30s：预热已排除，锁定主客户端 connection/baseline（2026-12-03）

**用户口径**：0.2.21 重启后仍要等约 30s 才出工作区 session 列表和对话记录；预热已 180s。

- **live 时间线**：process 09:47:37.302 → apply 09:47:39.406 → ready 09:47:41.586（apply 2.18s）→ 首个 `/commander` 请求 09:47:42.220（+634ms）/ SSE 09:47:42.443（+857ms）→ **最后会话 resume 09:48:28（+46s）**；预热 09:50:41.6–09:51:14.7（+180s，duration 33143ms，handleReads 275/fallbacks 0）。**预热与卡顿窗口不重叠**。
- **排除项**：Host ready、commander bootstrap、预热、直读回退（handleFallbacks=0）。18MB 客户端 bundle 编译仅 124ms；空窗内无批量会话/投影文件读取，Host 基本空闲。
- **剩余候选**：① DSH 主 UI `connection` baseline（`session_projcache` 1350 JSON/121.9MB，列表若全量下发 projections 可解释 30–45s）；② application 批插件 boot（`dsh-better-sidebar` 3 WS/10 await fetch、`dsh-remote` relay/SSH、`@xmanrui/dsh-im`）。
- **本轮改动（诊断）**：`src/client/boot-timing.ts` 记录 apply/navigation/`connection` 状态迁移/longtask/慢资源，15s/60s POST `/commander/client-timing`；host 内存保存并在 `GET /commander/health.clientTiming` 回显。**未改 attach 卡片/预热直读**。
- **验证**：typecheck PASS；全量 **692/692**；build PASS。
- **最小采集**：装新构建后 **Cmd+R 刷新**（无需重启），等 60s 读 health.clientTiming：`connected`≈45s → baseline；connected<1s + longtask/慢资源 → 插件；`slowResources` 指 `/api` → DSH baseline/投影裁剪。
- **交付**：`docs/validation/restart-30s-0.2.21-2026-12-03/REPORT.md`。**未重启用户 Desktop**。

---

## 21. 0.2.22 发布与安装：首屏计时探针上线（2026-12-03）

**本轮目标**：把 `e5bea08` 的客户端首屏计时探针打成 `0.2.22` 并装到 Desktop profile（`task_mx6wxiqs4c1642`），不重启用户 Desktop。

- **纳入范围**：`v0.2.21..e5bea08` 仅探针提交；发布提交 `fb2d69a`（仅 `package.json` 0.2.22）；tag `v0.2.22`；Release 3 资产已上传并下载回验。
- **门禁**：typecheck PASS；全量 **692/692**；build（host/client/window）PASS；build:native PASS（0.68s，5 个既有 warning）；client harness PASS。
- **三产物**：client `78e172cf…`（探针新增；0.2.21 为 `93b91275…`）、window `98768dc9…`、shell `35d1ef9f…`。
- **发布包**：`dsh-commander-0.2.22-release.tgz` SHA256 `411550ba…`（2,809,525B，`scripts.prepare` 已移除）。
- **安装**：0.2.22，路径 `~/.dsh/profiles/desktop/node_modules/dsh-commander`；旧包备份 `/tmp/dsh-commander-before-0.2.22-20261203-1010/dsh-commander`；安装返回 `restart-required`（`unmanaged-plugin`），但 Host 已在同一进程重新 apply（`processStartedAt` 不变，新 apply 10:09:30.358），`POST /commander/client-timing` 已返回 200/413。
- **client 热重载**：安装后 DSH 在现有页面热重载了 client（`timeOrigin` 仍 09:47:37），10:10:31.503 已收到真实 60s 快照：apply 46ms、`connectionAtApply=connected`、longTasks 前 20 总 4948ms/最大 994ms、slowResources 仅两个外部图标。因没有整页重载，这个样本**不能**判首屏 `connection` 基线。
- **生效方式**：本轮 **只需 Cmd+R 刷新页面**（产生整页 boot 样本；不需要重启）。Client 刷新后 15s/60s 上报。刷新后等 60s 读 `GET /commander/health.clientTiming`：`connection` connected 时间、longtask 总时长/最大单任务、慢资源指向见 `docs/validation/release-v0.2.22-2026-12-03/REPORT.md` §7；缺失时的排查见 §8。
- **未重启**：未自动重启、未排定时任务、未杀 DSH 进程。

---

## 21. 重启 30–45s 根因：快照期冷读会话标题（2026-12-03，第 3 轮）

**用户线索**：大概率 dsh-commander；「预热/越热」之前没出现。

- **确认方向**：不是预热定时器（live prewarm idle，180s 未到），而是同一批改动里的 **0.2.19「共享会话标题」**。`buildSnapshot` 每次为 ≤200 任务 + ≤200 workSessions 解析标题；`readSessionTitlesCached` 冷未命中即 `readTitleSnapshots` 整包读日志。live `titleReads=1774 / titleBatches=13 / titleHits=612`，1162 个冷读 × 20–30ms ≈ 30–45s；Host 单线程被占住，主 UI session 列表/对话排队。
- **排除客户端**：clientTiming `applyStart=+7.99s / applyEnd=+8.30s / connected=+8.80s`，最大 longtask 513ms，无 30–45s 任务，`slowResources=[]`。
- **受控基准**（`tools/dev/bench-snapshot-titles.mjs`，真实 300 会话）：full 7600ms / coldLimit24 381ms / cacheOnly 2ms。
- **修复**：`readSessionTitlesCached` 新增 `cacheOnly/coldLimit/onColdSkipped`；`buildSnapshot` 首快照最多冷读 **24** 个标题（主会话优先），其余 id **60s 后**后台分批补读（8/批、200ms 间隔，单任务）；新增 `titleSkipped` 指标。主会话标题保留，工作会话缺失时 Client 已有「未命名会话」兜底；180s 预热仍兜底。
- **验证**：typecheck PASS；全量 **694/694**；build PASS。
- **复测（需重启一次）**：装新构建+重启后，`/commander/state` 预期 `titleReads≈24`（不再 1774）、`titleSkipped≈300+`，首屏 30–45s → 约 2–5s；预热 `lastAt-scheduledAt≈180s` 不变。
- **交付**：`docs/validation/restart-30s-title-reads-2026-12-03/REPORT.md`。**未重启 Desktop**。

---

## 22. 0.2.23 发布与安装：首屏标题冷读限额（2026-12-03）

**本轮目标**：把 `54d510e` 的首屏标题冷读限额修复打成 `0.2.23` 并装到 Desktop profile（`task_mx6xk0x23bf6d5`），不重启用户 Desktop。

- **纳入范围**：`v0.2.22..54d510e` 的代码差异仅 `state.ts` / `session-content.ts` / 单测；发布提交 `23d442e`（仅 `package.json` 0.2.23）；tag `v0.2.23`；Release 3 资产已上传并下载回验。
- **门禁**：typecheck PASS；全量 **694/694**；build（host/client/window）PASS；build:native PASS（0.60s，5 个既有 warning）；`verify-bundle` PASS。
- **三产物**：client `78e172cf…`、window `98768dc9…`、shell `35d1ef9f…`（均与 0.2.22 相同）；Host `state.js` `6ea1de50…`、`session-content.js` `6448e86c…`。
- **发布包**：`dsh-commander-0.2.23-release.tgz` SHA256 `c7ec84da…`（2,810,384B，81 files，`scripts.prepare` 已移除）。
- **安装**：0.2.23，路径 `~/.dsh/profiles/desktop/node_modules/dsh-commander`；旧包备份 `/tmp/dsh-commander-before-0.2.23-20261203-1025/dsh-commander`；安装返回 `restart-required`（`unmanaged-plugin`）。
- **生效方式**：修复在 Host 半，**需用户手动重启 Desktop**；刷新页面不重建 Host。安装后虽有一次进程内 apply（`applyStartedAt` 10:26:25.936，state 已出现 `titleSkipped`），但首个 state 请求 23.9s、随后 5–6.7s，属热重载交叠样本，不能替代干净重启验收。
- **复测**：手动重启约 30s 后 `GET /commander/state`，`titleReads` 首个快照 24（按 ≤24/快照累积）、`titleSkipped` 300+、首屏 2–5s、`prewarm.lastAt-scheduledAt≈180s`；仍慢看 `health.clientTiming`。
- **未重启**：未自动重启、未排定时任务、未杀 DSH 进程。完整记录见 `docs/validation/release-v0.2.23-2026-12-03/REPORT.md`。

---

## 22. 停用启动预热 + 会话缓存首次使用构建（2026-12-03）

**用户要求**：重启仍卡「连接中」/空白；干脆不做启动预热，不行恢复首次使用构建缓存。

- **停用前 live（0.2.23, 57724）**：client connected≈9.1s、无 30s longtask；prewarm idle（180s 未到）；但 `titleBatches=40/titleReads=890/titleSkipped=2375` —— 每快照 24 的限额被 40 次快照叠加，标题冷读仍占 Host。
- **改动**：
  - `SESSION_CACHE_PREWARM_ENABLED=false`；`schedule()` 关闭时直接 `status=disabled`，不排 timer/不扫描。显式 `sessionCache.prewarmEnabled=true` 可恢复启动预热。
  - **手动 `POST /commander/cache/prewarm` 不受开关影响**，默认关也能一次性预热（`run(manual=true)`）。
  - `GET /commander/state` 启动/SSE/轮询快照标题改为 **cacheOnly**；只有看板首次打开 `?surface=board` 才允许 ≤24 冷读 + 60s 后台分批补；`BoardPage` 挂载调用 `store.refresh('board')`。
- **验证**：typecheck PASS；全量 **694/694**；build PASS；测试覆盖默认关、schedule 不跑、手动仍成功、启动快照无标题、surface=board 才有标题。
- **复测（需重启）**：`prewarm.status=disabled`、`scheduledAt=0/lastAt=0`；启动 `titleReads=0`；打开看板后 `titleReads≈≤24`；首屏不再被 Host 冷读占住。
- **交付**：`docs/validation/prewarm-off-first-use-2026-12-03/REPORT.md`。**未重启 Desktop**。

---

## 23. 0.2.24 发布与安装：默认停用启动预热（2026-12-03）

**本轮目标**：把 `3af1499`（默认停用启动预热 + 标题缓存看板首次使用构建）打成 `0.2.24` 并装到当前 Desktop profile，不重启用户 Desktop。

- **纳入范围**：仅 `3af1499` + 版本提交 `1f1595f`（仅 package.json）；分支 `release/0.2.24`，tag `v0.2.24`，Release 3 资产已上传并下载回验。
- **门禁**：typecheck PASS；全量 **694/694**；build/build:native PASS；verify-bundle `ok: true`。
- **三产物 SHA**：client `3b613dbd…`、window `945cb81f…`、native `35d1ef9f…`；仓库=tarball=安装副本逐项一致。
- **发布包**：`dsh-commander-0.2.24-release.tgz` SHA256 `9d245f7d…`（~2.6MB，103 files，`scripts.prepare` 已移除，无 client.cjs）。
- **安装**：0.2.24，路径 `~/.dsh/profiles/desktop/node_modules/dsh-commander`；旧包备份 `/tmp/dsh-commander-before-0.2.24-20261203-104110/dsh-commander`；返回 `restart-required`（`unmanaged-plugin`）。
- **热重载样本**：安装后同一 Host 进程重新 apply（10:45:40.510，processStartedAt 不变）；live `prewarm.status=disabled`、`scheduledAt/lastAt=0`、`titleReads=0/titleSkipped=0`。干净首屏仍以手动重启为准。
- **未重启**：未自动重启、未排定时任务、未杀 DSH 进程。完整记录见 `docs/validation/release-v0.2.24-2026-12-03/REPORT.md`。
- **复测预期（手动重启后）**：`prewarm.status=disabled`、`scheduledAt=0/lastAt=0`；启动 `titleReads=0`；打开看板后 `titleReads≈≤24`；`clientTiming.connected<10s`；手动 `POST /commander/cache/prewarm` 仍可用。

---

## 24. 多任务共会话：完成回报按 prompt/turn 归属 + attach 防呆 + 补投回报（2026-12-03）

**事故（task_mx6duakj5a0e82）**：同一会话 `session-c9ff354b` 先派 `task_mx6blee6528f77`（turn 1），后派 `task_mx6bsk0p3f6021`（turn 2）。`sessions` link 键是 `workspaceId__sessionId`，后派 attach 覆盖了先派 link；turn 1 结束时 injector 只读 link（指向后派 queued）→ `task_inactive` 跳过，先派卡永远 running。会话事件实证：turn 1 start seq 5 / prompt seq 9（rpcId `dispatch-20261203-quick-accept-2`）/ end seq 471；turn 2 start 472 / prompt 475 / end 912。

- **归属**：新增 `src/host/trigger/attribution.ts`；injector 按 turn 的 prompt 归属：`user/message.source.rpcId` → `DispatchRecord.requestId`（新字段）→ 旧记录回退 `brief` 原文 → 唯一活跃任务 → link 兜底。任务状态门禁按归属后的任务判断。
- **去重/排队**：link 指向该任务时仍写 `lastInjected`；否则进程内 `lastInjectedByTask`。忙时同会话按 turn 排队（同 turn 去重），不再只留最后一条。
- **防呆**：新增 `src/host/tasks/session-occupancy.ts`；同会话已有其它 `queued/running` 任务时 attach 直接拒绝（`invalid_target`，带占用任务 id/状态）；`firstCall` 与 `finishDispatch` 双重校验，同任务续派/占用方 review/new 不受影响。
- **恢复**：`POST /commander/tasks/:id/repair-reply`（人专用）+ 看板 running 卡 hover「补投回报」；只把该任务最后一轮 `[session-reply]` 重投给指挥官，不写任务状态；回合未结束 409，重复点击 10 分钟内由 requestId 幂等。
- **验证**：typecheck PASS；全量 **711/711**；`build` PASS；m1r e2e **34/34**、m23 e2e **26/26**；client harness 全 PASS（interact **227/227**，含 running 卡「补投回报」）。新增归属单测（rpcId/brief/single/link、findTaskTurn）、共会话注入单测（两卡归属/去重/排队/补投）、apply 集成（两卡都 report 进 review + repair 路由 200/409/404）、m1r attach 防呆。
- **部署**：Host + 新文件（`trigger/attribution.ts`、`tasks/session-occupancy.ts`）→ `pnpm --filter dsh-commander build` 后**重装 + 重启 DSH**（快照式安装只重启不生效）；Client 按钮需硬刷新。

---

## 25. 0.2.25 发布与安装：多任务共会话修复（2026-12-03）

**本轮目标**：把多任务共会话修复（完成回报按 prompt/turn 归属 + attach 防呆 + 补投回报）打成 `0.2.25` 并装到当前 Desktop profile，不重启用户 Desktop。

- **纳入范围**：修复提交 `a5aec66`（28 files；Host/Client/测试/文档）+ 版本提交 `666eedc`（仅 package.json）；无关 WIP（`WindowApp.tsx`/`approval.ts`/`approval.test.ts`/`orb-activity`）未提交、未打包。
- **发布**：分支 `release/0.2.25`；tag `v0.2.25`（tag object `85a3775…` → `666eedc`）；Release https://github.com/xx529/dsh-commander/releases/tag/v0.2.25；tarball SHA `6213415a…`（2.7MB/83 files，`prepare` 已移除）。
- **门禁**：typecheck PASS；全量 **711/711**；build/build:native PASS；verify-bundle `ok: true`；m1r e2e 34/34、m23 e2e 26/26、harness interact 227/227。
- **三产物 SHA**：client `45b7e6c4…`、window `fd052f24…`、shell `35d1ef9f…`（未变）；安装副本与 tarball/仓库逐项一致。
- **安装**：0.2.25，路径 `~/.dsh/profiles/desktop/node_modules/dsh-commander`；旧包备份 `/tmp/dsh-commander-before-0.2.25-20261203-115042/dsh-commander`；返回 `restart-required`（`unmanaged-plugin`）。
- **未重启**：未自动重启、未排定时任务、未杀 DSH 进程。生效需**重装 + 手动重启**；Client 按钮需硬刷新。
- **复测**：见 `docs/validation/release-v0.2.25-2026-12-03/REPORT.md`（attach 拒绝带占用 id/状态、两卡分别进 review、补投回报可用）。

---

## 26. 0.4.8 发布与安装：任务卡 Timeline C 进度徽章（2026-12-21，task_mxwrbd8s364535）

**本轮目标**：按用户拍板的 C「进度徽章」把 DSH Timeline 接入任务卡；仅 `running` / `blocked` 的 detailed 卡显示，其他状态/紧凑密度不渲染不占位；发布并安装到 desktop live。

- **代码**：Host `src/host/work-timeline.ts` 从 `task.primarySessionId` 的 live Session 调 `sessionProjections.getProjections(session, ['timeline'])` 取 `activeTreeId` 的树，按 dsh-timeline `measureAll` 同口径派生 `progress/status/parts/stages`（`planTitle/updatedAt` 同带）；非 live blocked 用 `getProjectionsFromCache(header, ['timeline'])` 零 I/O 兜底。`buildTaskView` + Client 双 gate；`plugin:timeline/*` 后重推 running/blocked 行。Client `TaskWorkTimeline.tsx` 浮层渲染在 BoardPage 根层（列滚动容器外）。
- **默认取舍**：整数百分比（四舍五入，未完成封顶 99，整树 done 才 100）；插件未启用/无投影/空树/全 retired/全 pending 0% 省略；active 0% 保留；不回退旧轮 assignments；51px 紧凑密度隐藏。
- **发布**：feature `481a1dd`；release `b3395fc`；tag `v0.4.8`（tag object `5dea8a8f…`）；Release 三资产。tarball SHA256 `51116d1e52f891cbaac6a87a41605d0d184e3cc63ad8f4e40fee78e4949b2aab`（110 files，`scripts.prepare` 已移除）。三产物 SHA：client `775ff6af…`、window `8afe38b1…`、native `07ac6104…`（与 v0.4.7 native 相同）。
- **安装**：desktop profile `~/.dsh/profiles/desktop/node_modules/dsh-commander`，版本 0.4.8；旧包备份 `/tmp/dsh-commander-before-0.4.8-20261221-1705/dsh-commander`；安装返回 `restart-required`（`unmanaged-plugin`）。实际同一 Host 进程已热重载：health `timeline.applyStartedAt=17:07:24`、`processStartedAt=10:30:00`，未自动重启、未排定时任务、未杀 DSH。
- **live 验证**：17:08 快照（脱敏）中 `task_mxwzgi3h64d889` running 86%（7 stages）、`task_mxwrbd8s364535` running 77%（4 stages）带 workTimeline；review `task_mxx0l4kubd388e`、draft `task_mxwr49a975de9e` 不带。17:12 SSE 收到 Timeline 更新后的 `task.updated`（新 `updatedAt` 生效）；17:13 用 live 壳 token 打开 `?panel=1&role=panel` 的看板，真实 running 卡显示 77% 徽章，点开浮层显示计划标题/3-4 阶段/图例/当前备注。证据 `docs/validation/task-card-work-timeline-2026-12-21/REPORT.md` 与 `evidence/`。
- **测试**：typecheck、全量 1213/1213、build、build:native、verify-bundle 通过；新 harness 33/33。全量 client harness 32 脚本 31 过；唯一 `interact.mjs` 的 `current-round session row shows workspace and session title` 失败（273/274）在 v0.4.7 旧 client 上同样复现，为既有失败。
- **验收/限制**：live 当前无 blocked 任务，blocked 由集成测试与 harness 合成覆盖；仅活动树，不读日志、不回退旧轮；`updatedAt` 为树内最大更新时间；嵌套父子树由 `children` 递归 + 缩进列表支持。详细验收清单见验证报告 §7。

---

## 27. 0.4.9 发布与安装：Timeline 进度徽章响应式布局（2026-12-21，task_mxwrbd8s364535）

- **问题/根因**：v0.4.8 窄卡在内容宽 ≤166px 时 `display:none` 隐藏 `.dshc-wtl-bar`，且百分比 `margin-left:auto`；宽卡 `.dshc-wtl-bar` 有 `max-width:100px`，导致短条 + 右侧空白（live 1100 卡 188 时 bar 不可见；live 2000 卡 368 时 bar 100px、右侧 109px）。
- **修复**：`styles.ts` 中 bar `flex:1 1 0; min-width:24px;`、移除 100px 上限；top 行 `width:100%` 统一 gap；pct `justify-content:flex-end; min-width:32px`，strong `width:3ch; text-align:right`；≤200 隐藏「当前」前缀 + Timeline 品牌字，≤166 只收紧 gap/字号/内边距；**任何宽度都不隐藏进度条**。浮层大 bar 仍 334px 满宽，白名单/浮层逻辑不变。
- **验证**：typecheck、1213/1213 测试、build、build:native、verify-bundle 通过；主 harness 33/33；新增 Chrome CDP 响应式 harness **82/82**（卡 162/164/196/252/368，暗亮，0/20/75/100%，最窄 bar 51.7px，宽卡 193.3px，百分比右缘 spread 0）；全量 33 harness 脚本 32 过，`interact` 既有失败 273/274。报告 `docs/validation/task-card-work-timeline-responsive-2026-12-21/REPORT.md`。
- **发布**：feature `0e4b5bf`、release `982a04a`、tag `v0.4.9`（tag object `b6394b93…`）；tarball SHA256 `d25f17576399016188a3c6c7f2a499204281e0bedb7613f4fade342295dc2867`（110 files，`prepare` 已移除）；三产物 client `07501854…` / window `8f48cec0…` / native `07ac6104…`。
- **安装/live**：desktop profile 0.4.9；备份 `/tmp/dsh-commander-before-0.4.9-20261221-1743/dsh-commander`；安装返回 `restart-required` 但同一 Host 进程 17:43:24 已热重载（processStartedAt 17:19:36）；live 实测窄 1100 卡 188 bar 77.7px、中 1440 卡 256 bar 84.9px、宽 2000 卡 368 bar 196.9px，71% 本任务卡和浮层正常。未自动重启、未排定时、未杀进程。
- **HMR 提醒**：v0.4.8 安装曾导致当前会话工具域暂时关闭、用户重启恢复；本轮仍触发同一 Host 热重载。若桌面会话工具域暂时关闭，手动重启 DSH 一次；若窗口仍旧样式，硬刷新一次。
- **用户 blocked 示例卡**：`task_mxx2gquk6a3149` 在用户消息到达前（17:26:37，`actor=user`）已被取消；本轮只读审计、未改状态/未恢复。live 当前无 blocked 卡；blocked 20% 由生产 fixture（`layout-blocked-20`）与集成测试覆盖。

---

## 28. Timeline 进度条进行中配色与动效（2026-12-22，task_mxyvc8gpd5f129）

- **问题**：已完成段（success 绿）与进行中段（business 青）色相接近，且静态无法表达「正在进行」。
- **修复**：仅改 `packages/dsh-commander/src/client/styles.ts`（及样式测试）。`--dshc-wtl-active` 改为 `--dsw-alias-brand-primary`（主题品牌蓝），已完成仍用 `--dsw-alias-state-success-primary`；进行中段加 1px 轨道色分隔线与 `::after` 流光（`dshc-wtl-active-flow`，1.6s ease-in-out infinite）；`prefers-reduced-motion: reduce` 关闭动画并隐藏高光，保留静态蓝色。DOM 结构、Host、契约均未改。
- **验证**：typecheck、1214/1214 测试、build:client 通过；主 harness 33/33、响应式 Chrome harness 82/82；Chrome CDP 实测 `done=rgb(34,197,94)`、`active=rgb(79,139,255)`，流光 transform 随时间变化，减动效下 `animation-name: none`、`opacity: 0`。报告 `docs/validation/timeline-active-motion-2026-12-22/REPORT.md`。
- **生效**：仓库已构建 `lib/client.js`（SHA256 `892efbd5…`）；live 是安装快照，需重新安装含本 commit 的构建包后硬刷新页面。无需为纯 Client 样式改动单独重启 DSH；若安装提示 `restart-required`，由用户决定重启时机。本轮未安装、未重启。

---

## 29. 0.4.10 发版与安装：Timeline 进行中配色/流光（2026-12-22，task_mxyvc8gpd5f129）

- **发布**：版本 `0.4.10`；release commit `3346e45`（仅 package.json + CHANGELOG）；annotated tag `v0.4.10`（tag object `d4483f8d…`）→ `3346e45`；已 push master 与 tag。`e944f99` 是 tag 祖先，tag 树含 `--dshc-wtl-active: var(--dsw-alias-brand-primary)` 与 `dshc-wtl-active-flow`。GitHub Release v0.4.10 三资产：tarball 3,012,069B / 110 files / `scripts.prepare` 已移除、SHA256 `8b42ef1a…`；shell `07ac6104…`；sha256 文件。回下载 SHA 一致。
- **校验**：typecheck、1214/1214 测试、build、build:native、verify-bundle 全过；三产物 SHA：client `892efbd5…`、window `523a1288…`、native `07ac6104…`。
- **安装**：桌面 profile 0.4.9 → **0.4.10**。旧包备份 `/tmp/dsh-commander-before-0.4.10-20261222-235847/dsh-commander`；`remove_bundle dsh-commander` → `install_bundle .../v0.4.10/dsh-commander-0.4.10-release.tgz`。profile `package.json` 与 `pnpm-lock.yaml` 的 specifier/version/resolution 均改指 v0.4.10；安装包 `package.json` 0.4.10、无 prepare，三产物 SHA 与仓库一致，`lib/client.js` 含新配色与流光。
- **生效**：安装返回 `restart-required`（`unmanaged-plugin`）；未自动重启、未排定时、未杀进程。由用户决定重启时机，重启后硬刷新页面；纯既有 Client 文件改动，若窗口仍旧样式可先硬刷新。报告 `docs/validation/release-v0.4.10-2026-12-22/REPORT.md`。

---

## 30. 0.4.11 发版与安装：P0-1/P0-2 attach 读取优化（2026-12-23，task_mxyvzodk4b1a34）

- **发布**：版本 `0.4.11`；release commit `a294095`（仅 package.json + CHANGELOG）；annotated tag `v0.4.11`（tag object `f00620b6…`）→ `a294095`；已 push master 与 tag。GitHub Release v0.4.11 三资产：tarball 3,013,244B / 110 files / `scripts.prepare` 已移除、SHA256 `c20185c7…`；shell `07ac6104…`；sha256 文件。回下载 SHA 一致。
- **校验**：typecheck、1221/1221 测试、build、build:native、verify-bundle 全过；三产物 SHA：client `892efbd5…`、window `523a1288…`、native `07ac6104…`（与 v0.4.10 相同，仅 Host 代码变化）。
- **安装**：桌面 profile 0.4.10 → **0.4.11**。旧包备份 `/tmp/dsh-commander-before-0.4.11-20261223-001206/dsh-commander`；`remove_bundle dsh-commander` → `install_bundle .../v0.4.11/dsh-commander-0.4.11-release.tgz`。profile `package.json` 与 `pnpm-lock.yaml` 指向 v0.4.11；安装包 0.4.11、无 prepare，三产物 SHA 与仓库一致，Host 含 `getProjectionsFromCache`/`preferPersistenceHandle`。
- **生效**：安装返回 `restart-required`（`unmanaged-plugin`）；未自动重启、未排定时、未杀进程。需要用户手动重启 DSH 后生效；完整记录 `docs/validation/release-v0.4.11-2026-12-23/REPORT.md`。
- **重启后 live 核验（2026-12-23 00:49–00:56）**：用户重启后进程 00:47:43 启动；live `/commander/health` `binding=bound`、`applyStartedAt=00:47:47`、`readyAt=00:47:55`，无新 crash 日志。重启后 3 次 first-attach 真实记录：tool wall 11.938s / 10.845s / 8.151s，中位 10.845s（对比优化前 p50 31.49s；同任务 54.07s → 10.845s，call→decision 53.63s → 10.06s）。`/commander/state` 的 `sessionCache`：`handleReads=80`、`handleFallbacks=1`（live session）、`contentReads=81`、`contentHits=39`，证明 P0-2 直读路径生效。候选 604/604 v4 缓存、595 有标题、9 个无标题会话日志本身无 `session/title` 事件；titleCached 复算 555、titleMissing 9（宿主 stdout 未落盘，未直接取到 `session-read scoped` 日志原文）。详见 `docs/validation/dispatch-projection-cache-live-2026-12-23/REPORT.md`。
