# 会话轮换 · 上下文用量阈值条件（v0.5.39 · 2026-12-29）

- 任务：「增加按上下文用量自动轮换会话功能」第 1 轮（dsh-commander 工作区）。
- 基线：`master` HEAD `81755d3`（v0.5.38；实现提交 `424b0c2`，annotated tag `v0.5.38`，desktop profile 已安装 0.5.38）。
- 范围：只做本卡——在现有轮换机制新增「上下文用量达到阈值」触发条件 + 设置页配置 + 测试/文档/发版；未触碰第 3 张排队任务「修正任务卡本轮 token 为会话及子代理合计」，未改任务卡既有 token/context 显示口径。

## 0. 结论

1. **新增配置**（`config.commander.rotation`，加法式）：`contextThresholdEnabled`（布尔，默认 **false**＝关闭）、`contextThresholdPct`（**上下文窗口百分比**，整数 **1–99**，默认 **80**）。设置页新增开关与阈值输入；`PUT /commander/config` 校验（非法值 400 + `field`）、`GET /commander/config` 与 `GET /commander/state` 回显；绑定/换任写回保留；旧配置读取归一化为「关闭 / 80」→ **旧行为完全不变**。
2. **口径（权威）**：复用 DSH `token-meter` 的 `contextPressure` 会话投影，与 DSH 会话 UI `contextOccupancy` 一致：`used = projectedTokens ?? pressureTokens`（优先 `projectedTokens`，压缩/替换后立即下降），分母 `contextWindow`，`pct = min(100, round(used / window * 100))`。任务卡既有 `sessionContext.pct`（只用 `pressureTokens`）口径**未改**；新增 `SessionContextTracker.getOccupancy()` 专供轮换读取。阈值单位写进界面文案与契约文档：**% 的上下文窗口，达到或超过（≥）触发**。
3. **触发规则与边界**：`periodDue || contextDue`（OR），仍在既有安全边界（指挥官 `turn/end`、投递前兜底、手动路由）执行，不新增定时器；`rotation.enabled=false` 时两条件均不生效；`force=true` 仍跳过判定。两个条件同时满足只换一次（同一 `rotate()` 调用 + `rotating` 单飞锁 + 提交 `generation+1`）；成功后 `config.commander.sessionId` 已指向新会话，下一轮读取新会话占用（通常为空）不会重复触发；失败沿用 10 分钟退避；投影缺失/无窗口/读取抛错 → `contextDue=false`（不触发、不阻断周期条件）。上下文触发跳过 `hasActivity`（上下文本身即活动证据，覆盖「绑定到已有高占用会话」），仅周期触发保留活动门槛。
4. **验证**：typecheck PASS；全量测试 **1415/1415 PASS**（+16 新用例）；build / verify-bundle PASS（client 1,324,637 B / window 1,202,853 B / Host 已改）；全量 client harness **38 份汇总 / 1462 checks / 0 FAIL**（settings-v4 71/71，含开关/阈值/校验/save payload/头部摘要交互）。
5. **发版与部署**：`0.5.38 → 0.5.39`，commit / annotated tag / GitHub Release 与 desktop profile 安装核对见 §5。Host + Client 均改，需用户**手动完全退出并重开 DSH** 生效；**未自动重启**。

## 1. 配置项与设置界面

| 项 | 值 |
|---|---|
| 配置路径 | `config.commander.rotation.contextThresholdEnabled` / `config.commander.rotation.contextThresholdPct` |
| 默认值 | `false`（关闭） / `80` |
| 阈值单位 | **占上下文窗口的百分比**（0–100 的整数百分比；pct 先四舍五入、封顶 100） |
| 合法范围 | 布尔 / **1–99 的整数**；`PUT /commander/config` 非法 → 400 `invalid_request`，`field='commander.rotation.contextThresholdPct'`（或 `…contextThresholdEnabled`） |
| 读取归一化 | 旧配置缺字段 → `false` / `80`；非法读值夹到 1–99（`clampContextThresholdPct`） |
| 比较规则 | `pct >= contextThresholdPct`（**达到或超过**即触发） |
| 设置界面位置 | DSH 设置 →「会话轮换」→「轮换策略」卡片：`启用轮换` 下方新增 `上下文用量达到阈值时轮换` 开关 + `上下文用量阈值（%）` 数字输入（`data-role="rotation-context-threshold"`），未启用总开关/未开条件时为禁用态；提示里显示当前占用 `当前占用：NN%`（未知显示「未知」）；头部摘要显示 `每 N 天或上下文 ≥ M% 轮换 · 下次 …` |
| 保存 | 保存轮换模块时随既有 `PUT /commander/config` 发送两个新字段；客户端先校验 1–99 整数并显示错误文案（`settings.rotation.contextThresholdError`），Host 校验为最终权威 |

- 与既有 `rotation.enabled` 的关系：`enabled` 是轮换**总开关**，关闭时周期与上下文条件都不生效（旧契约不变）。上下文条件需 `enabled=true` 且 `contextThresholdEnabled=true`。
- 中英文案同改（`settings.rotation.contextEnabled/contextEnabledHint/contextThreshold/contextThresholdHint/contextUnknown/contextThresholdError/subOnContext`），`locales.test.ts` 通过。

## 2. 口径与触发规则（实现为准）

- **数据来源**：DSH `sessionProjections.getProjections(live, ['contextPressure'])`（live 优先；冷会话 `getProjectionsFromCache` 兜底），字段来自 `@deepseek-ai/dsh-token-meter` 的 `contextPressure` 投影（`pressureTokens` = 最近一次 provider usage 的 prompt 侧 token：input + cache read + cache write，不含 output；`projectedTokens` = 采样后表面增删/压缩的启发式重估值；`contextWindow` 来自最近 `request/context`）。
- **为何不用累计 token / 字符数**：累计 `tokenUsage` 随历史只增不减、与当前窗口占用无关；字符数无权威换算。`projectedTokens` 是 DSH 自身会话 UI 的 occupancy 口径（`contextOccupancy`），压缩后立刻反映，避免「刚压缩完仍按旧 pressure 触发」的误轮换。
- **判定（`rotation/service.ts`）**：

```text
periodDue  = enabled && now >= dueAt
contextDue = enabled && contextThresholdEnabled && contextPct !== undefined && contextPct >= contextThresholdPct
rotate     = periodDue || contextDue
trigger    = forced（force=true）| both | context | period
```

- 触发点不变：`turn/end`（一级，异步 setTimeout 0）→ `check()`；`POST /commander/message` 投递前 → `beforeDeliver()`；`POST /commander/rotation`（`force` 可选）。`check`/`beforeDeliver` 在 `enabled` 且（周期到期 OR 启用上下文条件）时才进入；具体条件判定统一在 `rotate()` 内经单飞锁执行一次（`not_due` 不广播、不记失败）。
- **幂等/防抖**：`rotating` 在这个 `rotate()` 入口同步置 true（含上下文投影读取 await 期间），并发触发者得到 409 `rotation_busy`（自动路径静默跳过）；提交点后 `config.commander.sessionId` 指向新会话，旧会话 `turn/end` 不再通过 attach 的「当前指挥官会话」过滤，新会话占用为空/低不触发；失败记 `lastFailureAt` 10 分钟退避（`force=true` 不受限）；门控（busy / pendingDispatch / 看板注入未 flush / `whenIdle` 超时）沿用原逻辑，不通过则跳过等下一安全边界。
- **不可评估/失败**：`getContextPct` 缺失、投影无数据、无 `contextWindow`、窗口非法、读取抛错 → `contextDue=false`；周期条件照常评估。`RotationView` 会暴露 `contextPct`（最近已知，未知缺省）/`contextDue`/`periodDue`/`contextThreshold*`；`due` 语义扩展为「任一条件满足」（旧 Host 无新字段时 Client 用 `due` 回退 `periodDue`）。
- **API 加法字段**：`POST /commander/rotation` 成功响应 `trigger: 'period' | 'context' | 'both' | 'forced'`；`GET /commander/state` 的 `rotation` 与 `GET /commander/config` 的 `commander.rotation` 回显新配置字段。
- **写回保留**：`patchRotation` 钳制并保留新字段；`binding.ts` 的 `rotationForBinding` 改走 `patchRotation`（原手写对象会丢新字段），绑定/换任/手动绑定都会保留阈值配置（含显式 `false`）。

## 3. 改动（文件:行）

| 文件 | 行 | 改动 |
|---|---|---|
| `docs/architecture/rotation-contract-patch.md` | `1-5`、`25`、`152-190`、`298-330`、`384-420` | 版本 v1.5；摘要 R7 行；新增 §3.6 上下文阈值条件（口径/规则/边界/trigger）；§6.1 配置字段与校验；§7.1/7.2 视图字段与 `due` 语义 |
| `packages/dsh-commander/src/host/config.ts` | `398-404` | `ROTATION_CONTEXT_THRESHOLD_DEFAULT_PCT=80` / `MIN_PCT=1` / `MAX_PCT=99` |
| `packages/dsh-commander/src/host/schema.ts` | `89-96`、`604-611`、`975` | `RotationConfig` 新字段；`isRotationConfig` 校验；`defaultConfigRecord` 默认值 |
| `packages/dsh-commander/src/host/rotation/config.ts` | `20-22`、`36-42`、`51-52`、`104-114`、`121-132` | `ResolvedRotation` 新字段、`clampContextThresholdPct`、`resolveRotation`、`contextThresholdReached`、`patchRotation` 保留/夹紧 |
| `packages/dsh-commander/src/host/rotation/service.ts` | `49-65`、`71-78`、`130-140`、`189-236`、`405-445`、`470-505`、`537-566` | `RotationView`/`RotationResult.trigger`/deps 新读取；`view()` 的 `periodDue/contextDue/contextPct`；`rotate()` 单飞内 OR 判定 + `hasActivity` 条件放宽 + `trigger` 日志；`check`/`beforeDeliver` 触发候选；未进入判定不广播 |
| `packages/dsh-commander/src/host/query/session-context.ts` | `28-32`、`51-77`、`125-166`、`175-207`、`233-240` | `occupancyFromPressureView`（`projectedTokens ?? pressureTokens`，DSH contextOccupancy 口径）、`occupancyFromProjectionRead`、`occupancyCache` + `getOccupancy()`（既有 `get()`/`refresh()` 返回的 `pressureTokens` 口径不变） |
| `packages/dsh-commander/src/host/index.ts` | `632-636` | 轮换 deps 接 `getContextPct`（refresh → `getOccupancy`）与 `peekContextPct` |
| `packages/dsh-commander/src/host/api/validation.ts` | `96-98`、`157`、`177-196` | `ConfigPatch.commander.rotation` 新字段 + 未知字段放行清单 + 布尔/1..99 整数校验 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts` | `526-527`、`1142` | `configView` 回显新字段；手动轮换响应转发 `trigger` |
| `packages/dsh-commander/src/host/session/binding.ts` | `5`、`161-167` | `rotationForBinding` 改走 `patchRotation`，绑定/换任写回保留上下文阈值 |
| `packages/dsh-commander/src/client/types.ts` | `596-631`、`1068-1085` | `RotationView` 新字段、`RotationResult.trigger`、`RotationPatch`/`RotationConfigView` 新字段 |
| `packages/dsh-commander/src/client/state.ts` | `1211-1247` | `normalizeRotation` 新字段默认/夹紧、旧 Host `due` 回退 `periodDue` |
| `packages/dsh-commander/src/client/SettingsSection.tsx` | `111-118`、`159-168`、`240-250`、`364-390`、`1062-1068`、`1121-1146`、`1781-1785` | `RotationForm` 新字段、默认值、配置加载、保存校验与 payload、开关+阈值输入 UI、头部摘要、`clampContextThresholdPct` |
| `packages/dsh-commander/src/client/locales.ts` | `105-115`、`150-156`、`1341-1350`、`1393-1399` | 新文案 zh/en 同改；轮换说明更新 |
| `packages/dsh-commander/tests/unit/rotation-config.test.ts` | 追加 | +5：夹紧、默认归一化、阈值比较边界、patch 保留、`isRotationConfig` 校验 |
| `packages/dsh-commander/tests/unit/task-session-context.test.ts` | 追加 | +3：occupancy 投影口径、projection read、tracker `getOccupancy` 与任务卡 pct 并存 |
| `packages/dsh-commander/tests/client/rotation.test.ts` | 追加 | +1：新字段归一化、旧 Host 回退、`contextDue`→`due` |
| `packages/dsh-commander/tests/client/settings-v4.test.ts` | 追加 | +1：设置页源码断言（开关/输入/校验文案） |
| `packages/dsh-commander/tests/client/harness/settings-v4.mjs` | `364-410` | +8 checks：开关存在/默认关闭+80/启用后可用/越界拦截/保存 payload/头部摘要（71/71） |
| `packages/dsh-commander/tests/integration/rotation.test.ts` | setup + 追加 | setup 加 `pressures`/`throwOnPressure`/`sessionProjections`；`seedBound` 支持新字段；+6 集成用例（超阈值触发、未超阈值/压缩/无窗口/抛错/关闭、共存只一次/period、无法评估周期兜底、并发单飞/失败退避、配置校验/回显） |

- **未改**：任务卡 token/context 显示与聚合（第 3 张排队任务范围）、`rotation/brief.ts`、简报生成窗口、标题/工具审计默认、schedule 迁移、状态机、看板、派发、其它无关 dirty 文件（`docs/prototypes/` 等未跟踪项未触碰）。

## 4. 测试与构建

| 项目 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| `pnpm --filter dsh-commander test` | **1415/1415 PASS**（baseline 1399 + 16 新用例，0 fail） | `evidence/test.log` |
| `pnpm --filter dsh-commander build` | PASS（host + client 1,324,637 B + window 1,202,853 B） | `evidence/build.log` |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok=true, failed=[]` | `evidence/verify-bundle.json` |
| 全量 client harness（`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules`） | **38 份汇总 / 1462 checks / 0 FAIL**（settings-v4 **71/71**，含 8 个新上下文阈值 check） | `evidence/harness.log` |
| 产物 SHA256 | client `38fb8bf3…` / window `396f30cc…` / native `ad975b38…`（native 未改） | `evidence/built-sha256.txt` |

- 新测试覆盖：配置解析/校验/持久化/视图回显；设置页（源码断言 + jsdom harness 交互：开关、默认 80、越界拦截、保存 payload、头部摘要）；上下文超阈值触发（`turn/end`）；未超阈值不触发；压缩后 `projectedTokens` 低于阈值不触发；无窗口/投影读取抛错不触发；与周期条件同时满足只换一次（`trigger=both`）；仅周期/仅上下文分别触发；并发单飞只换一次；失败后 10 分钟退避内不重试；换任写回保留阈值字段且旧会话退役。
- **未做/未验证**：未在重启后的真实桌面窗口点击验收（按规则不自动重启）；未用真实大上下文会话实测一次 live 跨阈值（口径以 DSH `contextPressure` 投影与单测/集成 fake 投影验证；DSH 自身投影实现已核对 app.asar 内 `dsh-token-meter/src/usage-projection.ts` 与 `dsh-client-ui-conversation/src/client/context-occupancy.ts`）；未做 Firefox/Safari。

## 5. 发布与安装

- **版本**：`0.5.38 → 0.5.39`（`packages/dsh-commander/package.json`）。
- **实现提交 / tag**：`acbeea2ce45df4227c38656b3496cb46ace61dfc`（`feat(rotation): 上下文用量超阈值自动换任 + 设置页阈值配置 — v0.5.39`）；annotated tag `v0.5.39`（tag object `c1ef96d08a3d22e8bc8dee6dc3b54ea557a8ad33` → commit `acbeea2…`；`git cat-file -t`=`tag`）；`master` 与 tag 已 push（`evidence/refs-lsremote.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.39>（`evidence/gh-release-view.json`）。
- **Release 资产**（下载到 `/tmp/gh-release-0.5.39-download-verify/` 的 SHA256 与本地一致：`evidence/assets-sha256.txt` / `evidence/download-sha256.txt`）：
  - `dsh-commander-0.5.39-release.tgz` — SHA256 `7bd7487b7ae6e2830035def97d043e615c2b2425ee4290efcf29a8fff6d26140`（3,234,208 B；122 files；解包 `version 0.5.39`、无 `scripts.prepare`；包内 `lib/client.js` / `lib/window.js` / native shell 哈希与仓库构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop 安装**：旧包（0.5.38）备份到 `/tmp/dsh-commander-before-release-0.5.39/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`changed=true, application=restart-required, warnings=[]`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.39/dsh-commander-0.5.39-release.tgz` → `enabled=true, version=0.5.39, application=restart-required, restartReason=unmanaged-plugin, warnings=[], nextStep=Tell the user to restart DSH…`。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.39`、无 `scripts.prepare`、profile spec 指向 v0.5.39 release tarball；安装目录 `lib/client.js`（`38fb8bf3…`）/ `lib/window.js`（`396f30cc…`）/ native shell（`ad975b38…`）与仓库构建逐项一致。
- **生效方式**：**Host + Client 均改** → 安装完成后需用户**手动完全退出并重开 DSH** 生效（新配置字段与新触发逻辑同版本）。**未自动重启**、未创建任何重启/定时任务、未杀 DSH 进程。
- 实现提交之后另有 docs(validation) 提交，仅补本节与发布证据，不改代码/版本。

## 6. 风险与说明

- **阈值口径依赖 DSH 投影**：若宿主未注册 `contextPressure`（旧宿主/无 `contextWindow` 样本），`contextDue` 恒 false——不会误触发；每次用量由 provider usage 决定，provider 未报 usage 的模型不会触发（可在设置页看到「当前占用：未知」）。周期条件不受影响。
- **上下文触发只看当前任会话**（`config.commander.sessionId`），与现有轮换的提交点/门控一致；交接简报注入新会话后不会唤醒回合，因此不会造成立即二次触发。新会话若很快自身超阈值（例如极低阈值）会按规则再次轮换——这是阈值配置问题而非重复触发 bug。
- **`RotationView.due` 语义变化**：从「周期到期」扩展为「任一条件满足」；Client 以 `periodDue/contextDue` 细分，旧 Client 仅看 `due` 仍可显示警示。`rotation.updated` 在 `check()` 因周期到期但无活动时现在会推一帧（旧自动路径不推）；该分支在真实场景极少（`turn/end` 必有消息活动），无存储/状态影响；未发现测试依赖旧行为。
- **未碰无关 dirty**：工作区既有未跟踪 `docs/prototypes/`、`docs/research/2026-12-21-im-to-commander-session.md` 等未加入提交。

## 7. 结论关键词

- `positive` 新增上下文阈值条件（默认关闭，阈值 80%）
- `positive` 配置界面可配且保存即生效（开关+百分比）
- `positive` 与周期条件 OR，只换一次、失败退避
- `warn` 阈值按 DSH contextPressure 百分比口径（优先 projectedTokens）
- `risk` Host+Client 均改，需手动重启生效；未做重启后真实桌面验收
