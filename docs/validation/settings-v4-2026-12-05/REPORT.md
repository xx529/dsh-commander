# 指挥官设置面板 v4 生产落地与验证（2026-12-05）

> 任务：把 `prototype/settings-redesign` 的 v4 定稿落成 `dsh-commander` 生产实现；**不改 DSH 宿主**。
> 边界：只改 `packages/dsh-commander` 的 Client 设置页、Host 快照加法字段、测试与契约文档；看板、材料预览、派发流程、现有路由/存储和原生壳均未改。
> 版本：`0.2.44`。安装后**不自动重启**。

## 1. v4 原型 → 生产模块对照

| 原型（B 布局） | 生产实现（`src/client/SettingsSection.tsx`） | 落地说明 |
|---|---|---|
| 页头（标题 / 副标题 / 已绑定第 N 任） | `.dshc-page-head` + `settings.page.*` | 嵌入宿主设置内容列，不渲染左侧 DSH 导航 |
| 顶部五个 tab | `.dshc-settings-tabs` + `MODULES` | 指挥官 / 会话轮换 / 工作区 / 派发设置 / 外观，未保存点跨 tab 保留 |
| 指挥官绑定 hero + 会话绑定 + 验收权限 | 三个 `section.dshc-card` | 无模型/Provider/推理力度/Agent 预设；只提交 `allowCommanderAccept` |
| 绑定摘要三列：工作区 / 会话 / 轮换 | `.dshc-bind-stats` | 页头 meta 显示「已绑定 · 第 N 任」 |
| 轮换 hero + 策略 + 历任列表 | 同左；`data-role="rotate-now"` / `data-role="rebind"` | 立即换任在 `.dshc-binding-side` 右侧，`data-variant="secondary"`；旧任行可打开/绑回 |
| 工作区紧凑行 + 摘要原地展开 | `.dshc-ws-row` / `.dshc-ws-summary-editor` | 行高约 48px（插件 present）；策略/权限始终在行内，展开区只有摘要 |
| 能力插件 absent | `capabilityPanel === 'absent'` | select + 两个 option disabled；保留已存 auto 只读；说明按继承处理且不写回 |
| 派发设置四卡 | `.dshc-field-stack` | 超时/确认超时各占整行，单列 |
| 外观三卡 + 常驻保存条 | 同左；`.dshc-savebar` | 每模块 dirty / 放弃 / 保存 / 上次保存时间 |

## 2. 代码与契约改动

| 文件 | 改动 |
|---|---|
| `src/client/SettingsSection.tsx` | B 布局、五模块、每模块脏状态/保存条、绑定/换任/绑回、能力禁用态、工作区行、超时单列、外观 |
| `src/client/styles.ts` | 追加 settings v4 样式；覆盖旧 `.dshc-ws-row` grid 为紧凑行；640px 以下折行 |
| `src/client/locales.ts` | v4 中文/英文文案同改；旧模型卡文案保留但不再被设置页引用 |
| `src/client/state.ts` / `types.ts` | Client 读取 `capabilityPanel`（`unknown` 兼容旧 Host） |
| `src/host/api/state.ts` | `GET /commander/state` 增加 `capabilityPanel: panelPresence(ctx)`；复用唯一软依赖入口 |
| `docs/architecture/implementation-plan.md` / `m0-contract-patch.md` | 记录快照加法字段 |
| `tests/client/settings-v4.test.ts`（新增） | 源码级结构/契约回归 |
| `tests/client/harness/settings-v4.mjs`（新增） | jsdom 真实挂载：单 tab 渲染、保存 payload、能力 present/absent、摘要展开、超时单列、换任/绑回 |
| `tests/client/harness/{interact,smoke,run-harness}.mjs` | 适配 v4 DOM；新增 harness 入口 |
| `tests/client/state.test.ts` / `tests/integration/host.test.ts` | `capabilityPanel` 状态与 Host 快照断言 |
| `tests/integration/session-prewarm.test.ts` | 仅稳定并行全量下既有的 40ms 定时等待（改为等待 `endedAt`），与 v4 逻辑无关 |

## 3. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **819/819 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| Client harness 全量 | **PASS**，17 个脚本合计 **594 项断言** |
| `settings-v4.mjs` | **43/43 PASS** |
| `interact.mjs` | **260/260 PASS** |

## 4. 三产物 SHA-256

| 产物 | SHA-256 |
|---|---|
| `lib/window.js` | `0cd9065d23f8037dd7dab5f9b64dd8eb9c91ae0a7f0564348bbd91cf426f98e2` |
| `lib/client.js` | `fa3cfaec756003a19764719ddd80e228e403a1a0b2dd8808002ae9977b8955b3` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |

## 5. 生产约束与取舍（原型未覆盖）

1. **内容列实际宽度**：宿主设置面板 800px，左侧 188px 导航，内容区再扣 24px padding，约 **564px**；原型 B 是 760px。v4 按宿主宽度收紧工作区控件（策略 104 / 权限 116 / 摘要按钮 44），不新增横向滚动。
2. **能力状态来源**：Client 不按包名检测、不读 `node_modules`；只读 Host 快照 `capabilityPanel`。旧 Host 缺省时按未知处理，避免误禁用。
3. **绑回旧任**：现有 `FormerCommander` 没有 `workspaceId`；生产绑回走 `POST /commander/binding {mode:'select', sessionId}`，由 Host 按会话 cwd/注册表推断工作区（未新增接口/字段）。
4. **立即换任确认**：沿用现有 Host 路由的即时行为，没有新增确认弹窗；换任后的旧当前会话由 Host 刷新后的 `formerCommanders` 进入列表（harness 已覆盖刷新后的列表行）。
5. **保存粒度**：底部保存条只保存当前 tab；跨 tab 草稿保留，不提供“一键保存全部”。
6. **未验证 live**：按用户约束安装后不自动重启；真实宿主中的主题、宿主 chrome 与安装副本需用户重启后按第 6 节走查。
7. **静态预览**：用宿主 token 与 564px 内容列在本地静态页走查了指挥官/轮换/工作区/派发/外观与 430px 移动端；这不是 live DSH 证据。

## 6. 重启后验证步骤（用户手动）

1. 重启 DSH，重新打开「设置 → 指挥官」。
2. 确认顶部只有五个 tab，页面内没有第二套左侧导航；页头显示「已绑定 · 第 N 任」。
3. 指挥官 tab 只看到绑定 hero、会话绑定、验收权限；全页搜索 Provider / 推理力度 / Agent 预设均无结果。
4. 改动验收权限 → 底部保存条变「未保存」→ 保存；`PUT /commander/config` body 仅含 `commander.allowCommanderAccept`。
5. 工作区 tab：未安装 `dsh-capability-settings` 时能力下拉与两个 option 均 disabled，原 `auto` 仍显示；点摘要原地展开且展开区没有策略/权限控件；权限下拉仍可改。
6. 轮换 tab：立即换任在 hero 右侧且为 secondary；换任后旧会话出现在历任列表，可「打开 / 绑回」。
7. 派发设置：Jev 超时与派发确认超时各占一整行。
8. 强刷页面后确认深色主题、中英文文案与 430px 移动端折行。

## 7. 发布与 Desktop 安装

| 项 | 值 |
|---|---|
| 特性提交 | `9d69eed`（`feat(settings): 按 v4 原型重做指挥官设置面板`） |
| 发布提交 | `6a82f58`（`chore: release v0.2.44`，仅 `package.json` 版本号） |
| Tag | `v0.2.44`（annotated，tag object `aab36de4…`，指向 `6a82f58`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.44 |
| Release tarball | `dsh-commander-0.2.44-release.tgz`，SHA-256 `fc0cdcf8a8ea715336ba301361b5aaa7d5339e16b00f7e66cf0d26c81f57728b` |
| tarball 内 `package.json` | `0.2.44`，`scripts.prepare` 已移除 |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball 一致 |
| 安装 | `plugin_manager remove_bundle` + `install_bundle` Release URL；`restart-required` |
| 安装版本 | `0.2.44`（`~/.dsh/profiles/desktop/node_modules/dsh-commander`） |
| 安装副本 SHA | `client.js` / `window.js` / native shell 三项与仓库构建、tarball 内文件逐项一致 |
| 旧包备份 | `/tmp/dsh-commander-before-release-20261205-151618/dsh-commander`（0.2.43） |

**未自动重启 DSH**；按用户约束由用户手动重启后执行第 6 节走查。
