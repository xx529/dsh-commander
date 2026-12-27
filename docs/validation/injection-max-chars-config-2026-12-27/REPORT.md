# 「截断最大字符数」做成指挥官配置项（v0.5.22 · 2026-12-27）

> 范围：仅 `packages/dsh-commander`（Host 配置/注入/投递 + Client 设置页 + 测试 + 文档）；未改 DSH 宿主核心。
> 版本：`0.5.21 → 0.5.22`。
> 证据目录：`docs/validation/injection-max-chars-config-2026-12-27/evidence/`。

## 0. 结论

指挥官设置页「指挥官」tab 新增「回复注入截断」卡，可填写「截断最大字符数」（默认 8192，范围 1024–32768 的整数，建议 2048–16384，单位 Unicode 码点），显示当前生效值/默认值/单位/范围以及「管什么 / 不管什么」。配置持久化在 `commander` 域 `config` 表 singleton 的 `injection.maxChars`，通过既有 `GET/PUT /commander/config` 读写；每次 `turn/end` 注入与上下文投递时读取当前值，**热更新、无需重启**。`PROMPT_TEXT_MAX=8192` 保持独立（只管聊天框手动消息）；上下文注入投递准入上限取 `max(8192, maxChars)`，调大同步放宽、调小不收紧其它注入。

## 1. 配置契约与语义

契约补丁：`docs/architecture/injection-max-chars-config-patch.md`。

| 项 | 值 |
|---|---|
| 字段 | `ConfigRecord.injection.maxChars`（可选；旧配置缺省按 8192） |
| 默认 | **8192** |
| 合法范围 | **1024–32768** 的整数；建议 **2048–16384** |
| 单位 | **Unicode 字符（码点）**（`Array.from(text).length`），不是字节 |
| 持久化 | `commander` 域 `config` 表 singleton 记录（key=`singleton`） |
| 写入 | `PUT /commander/config` 的 `injection: { maxChars }`；非法/越界/非整数 → `400 invalid_request`，`field='injection.maxChars'` |
| 读取 | `GET /commander/config` 的 `injection.maxChars` 始终回显解析后的值（旧配置 8192） |

**这个数管什么**：`[session-reply]` 注入整条文本的截断预算（正文 + 元数据行 + 截断标记）。
**不管什么**：指挥官聊天框手动消息（仍限 8192）；`[task-session-stopped]` 通知（1200/7000）、轮换简报（4096）、消息环截断（8192）、`steer`（4000）各有固定上限；调小不会收紧其它注入/用户消息的 8192 投递底限。

**头尾预算**（`truncateInjectionText`）：

- 元数据行占 L 码点，正文预算 `bodyMax = max(1, maxChars - L)`。
- `headLen = min(6144, max(0, bodyMax - 32))`；`tailLen = max(0, bodyMax - headLen - 32)`（32 为标记预留）。
- `N = bodyChars - headLen - tailLen`，标记仍为 `\n…[truncated N chars]…`，整条 ≤ `maxChars`。
- 默认 8192、L=119 时：`bodyMax=8073`、`head=6144`、`tail=1897`（与旧实现一致）。
- 修正：旧公式 `head = min(6144, max - 1)` 在 `max < 6176` 时不给标记留预算、输出超 `max`；新公式修复，`max >= 6176` 与旧行为一致。

**与 `PROMPT_TEXT_MAX` 的关系**：分开控制，不合并两个语义不同的上限。

- `PROMPT_TEXT_MAX = 8192` 不变，继续约束指挥官聊天框手动消息（`POST /commander/message` 校验 + `deliverUserMessage` 的 `admit()`）。
- 上下文注入 `deliverContextMessage` 的 `admit()` 上限 = `max(PROMPT_TEXT_MAX, maxChars)`：调大时让按新上限截断的 `[session-reply]` 可投递；调小时仍保留 8192 底限。其它上下文注入共享该准入上限，但它们的截断上限不受此配置影响。

## 2. 改了哪些文件（关键行号）

Host：

- `packages/dsh-commander/src/host/config.ts:298` — `INJECTION_TEXT_MAX=8192`（默认）、`:300-305` 范围/建议/头部上限、`:359-368` `InjectionConfig` 与 `resolveInjectionMaxChars`（缺省/非法回退 8192）；删除未引用的 `INJECTION_MAX_BYTES / INJECTION_HEAD_BYTES / INJECTION_TAIL_BYTES`。
- `packages/dsh-commander/src/host/schema.ts:154` — `ConfigRecord.injection?`；`:626-631` `isInjectionConfig`；`:649` `isConfigRecord` 放行；`:939` 默认记录写入 8192。
- `packages/dsh-commander/src/host/api/validation.ts:94` — `ConfigPatch.injection`；`:258-272` 整数/范围校验（`injection.maxChars`）；`:69` 手动消息校验改用 `PROMPT_TEXT_MAX`。
- `packages/dsh-commander/src/host/api/routes/handlers.ts:542` — `configView` 回显解析值；`:599-600` `handleConfigPut` 合并 `injection`。
- `packages/dsh-commander/src/host/trigger/injection.ts:85-86` — 头尾预算修正；`:93-100` `buildInjectionText` 接收 `maxChars`；`:51`/`:286`/`:413` 每次注入读 `getInjectionTextMax()`。
- `packages/dsh-commander/src/host/session/deliver.ts:120` — `getInjectionMaxChars` 依赖；`:197` `contextTextLimit = max(8192, maxChars)`；`:242` 上下文注入用该上限；`:204` 用户消息仍 `admit(text)`（8192）。
- `packages/dsh-commander/src/host/index.ts:479-480` — 组合根提供 `getInjectionMaxChars`；`:647` 注入器提供 `getInjectionTextMax`。

Client：

- `packages/dsh-commander/src/client/SettingsSection.tsx:293-300` — `injectionDirty` 与 commander 模块 dirty；`:391-446` 客户端校验 + 单卡保存 + 底部合并保存；`:977-1030` 新卡「回复注入截断」（`data-role="injection-max-chars"`、当前生效徽标、说明、范围、错误、保存）。
- `packages/dsh-commander/src/client/state.ts:1188-1192` — 客户端默认/范围常量（与 Host 同值，有单测锁定）。
- `packages/dsh-commander/src/client/types.ts:988-1015` — `InjectionConfig` + `ConfigPatch/ConfigView.injection`。
- `packages/dsh-commander/src/client/locales.ts:249-259`（zh）/ `:1468-1478`（en）— 新增 11 个 key，中英同步。

测试/文档：

- 新增 `packages/dsh-commander/tests/unit/injection-config.test.ts`（9 条：默认/范围、头尾预算、省略数、build 整条、注入器热更新、投递准入、客户端常量一致性）。
- `packages/dsh-commander/tests/unit/schema.test.ts:38` — schema 范围与旧配置兼容。
- `packages/dsh-commander/tests/integration/host.test.ts:205` — PUT 持久化/GET 回显/非法值拒绝/边界值。
- `packages/dsh-commander/tests/client/harness/settings-v4.mjs` — 新增 16 条 UI 断言（卡片、生效/默认/单位/范围/管什么不管什么、非法拦截、保存 2000、生效回显）。
- `smoke.mjs` / `interact.mjs` — 指挥官 tab 卡片计数更新（新增第 3/4 张卡）并断言新字段。
- 契约补丁 `docs/architecture/injection-max-chars-config-patch.md`；本报告；`CHANGELOG.md` 0.5.22 条目；`packages/dsh-commander/package.json` 版本 0.5.22。

## 3. 配置读写通路与生效时机

1. 设置页表单 → `store.saveConfig({ injection: { maxChars } })` → `PUT /commander/config`。
2. `validateConfigPatch` 校验整数/范围 → `handleConfigPut` 写入 `stores.config`（`config` 表 singleton）→ 既有 `commander.config` SSE 广播 + 快照刷新。
3. Client 读回 `config.injection.maxChars` 更新输入与「当前生效」。
4. 每次 `turn/end` 注入：`createTurnReplyInjector` 调 `deps.getInjectionTextMax()` → `stores.config.get().injection` → `resolveInjectionMaxChars` → `buildInjectionText(maxChars)`。
5. 每次上下文投递：`deliverContextMessage` 调 `admit(text, max(8192, getInjectionMaxChars()))`。

**生效**：热更新，无需重载/重启；进行中的会话下一次 `turn/end` 注入即用新值，已注入消息不回溯。**安装**：本轮改了 Host 与 Client，安装 v0.5.22 后仍需用户手动重启 DSH 加载新 Host 代码（未自动重启）。

## 4. 实测截断证据

`evidence/probe-truncation.jsonl`（真实调用 `buildInjectionText`，回复 20000 码点：头 6000「头」+ 中 8000「中」+ 尾 6000「尾」；`taskId=task_my4rizote99e50`、`sessionId=session-work-0001`、`turnId=7`、`seq=10`，元数据行 90 码点）：

| 配置 maxChars | 整条长度 | 头 | 尾 | 省略 N | truncated |
|---|---:|---:|---:|---:|---|
| 2000 | 1994 | 1878 | 0 | 18138 | true |
| 8192 | 8187 | 6144 | 1926 | 11946 | true |
| 16384 | 16378 | 6144 | 10118 | 3754 | true |

（2000 时 `bodyMax=1910`、`head=min(6144,1910-32)=1878`、`tail=0`、`omitted=20016-1878=18138`；16384 时 `bodyMax=16294`、`tail=16294-6144-32=10118`。整条均 ≤ 配置值，省略数与实际保留头尾一致。）

## 5. 测试与回归（实读）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量测试（unit + integration + client） | **1320/1320 PASS** | `evidence/test.log` |
| build（host + client + window） | PASS | `evidence/build.log` |
| build:native | PASS | `evidence/build-native.log` |
| verify-bundle | `ok=true, failed=[]`，client.js 1,286,881 B | `evidence/verify-bundle.json` |
| 全量 client/window harness | 37 个脚本全 PASS | `evidence/harness.log` |
| 其中 `settings-v4.mjs` | **63/63**（新增 16 条） | `evidence/harness.log` |
| 其中 `smoke.mjs` / `interact.mjs` | **59/59** / **277/277** | `evidence/harness.log` |

产物 SHA（`evidence/built-sha256.txt`）：

- `lib/client.js` — `8d4e6086b3c2d3ffc9c8127a821cccee5cb4ace55653af945c681bcc5118a275`（1,286,881 B）
- `lib/window.js` — `03c5303cf1e3d2ae5213dcc0d6ab3c27a6b75577422a617e00bc3f1ca1a79767`
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 源码未改，与 v0.5.21 相同）

**新增测试为什么能在旧实现上失败**：

- 旧 Host 无 `injection` 配置段：schema/GET/PUT 测试失败；`truncateInjectionText` 在 max=2000 时输出超过 2000（旧 head=1999 + 标记）测试失败；`getInjectionTextMax` 不存在，注入器无法按 2000/16384 切换；`deliverContextMessage` 在 max=16384 时仍拒绝 10000 字文本。
- 旧 Client 设置页没有「回复注入截断」卡/输入/保存；settings-v4 的新断言全部失败；smoke/interact 的卡片数量断言按新卡更新。

## 6. 截图

- `docs/validation/injection-max-chars-config-2026-12-27/settings-injection-8192.png` — 真实 `lib/client.js` 设置页（jsdom 挂载后序列化 DOM + 实际 STYLES + 主题变量，无头 Chrome 1440×1200 截图）：可见「回复注入截断」卡、输入值 8192、当前生效 8192、默认值 8192、单位 Unicode 字符（码点）、范围/建议范围、管什么/不管什么、保存按钮。

## 7. 发布与安装

- **版本**：`0.5.21 → 0.5.22`；发布前 `git fetch origin` 对齐 `origin/master` = `a1f37a2`（v0.5.21），无并行改动。
- **实现提交**：`c833cb31188912b2d13a62dc411109ce7af4304a`；**annotated tag** `v0.5.22`（tag object `9636485a74480eb66ab108a720f95e7b0e8a95e7` → `c833cb3…`，`git cat-file -t` = `tag`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.22>（`evidence/gh-release-view.json`）。
- **Release 资产**（回下载 SHA 与本地一致，`evidence/assets-download-sha256.txt`）：
  - `dsh-commander-0.5.22-release.tgz` — SHA256 `42d289a5a7f10fe91ed7a494b5c25100aef34bfdc7f99513c53264e5f8879c2c`（3,199,335 B，117 files）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B，与 v0.5.21 相同）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **tarball 校验**：解包后 `package.json` version=0.5.22、**无 `scripts.prepare`**、`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`；tarball 内 `lib/client.js` `8d4e6086…` / `lib/window.js` `03c5303c…` / native shell `ad975b38…` 与仓库构建（`evidence/built-sha256.txt`）逐项一致。
- **安装 desktop profile**：先备份旧包（0.5.21）到 `/tmp/dsh-commander-before-release-v0.5.22-20261227-111131/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`application: restart-required`，warnings []）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.22/dsh-commander-0.5.22-release.tgz` → **version 0.5.22，application `restart-required`，warnings []**（`nextStep` 提示重启 DSH；未自动重启）。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.22`、`prepare` 缺失、profile 依赖指向 v0.5.22 release tarball；安装后的 `lib/client.js` / `lib/window.js` / native shell SHA 与仓库构建及 Release 逐项一致；安装后的 `lib/host/config.js` 含 `resolveInjectionMaxChars` / `INJECTION_TEXT_MAX_LIMIT`，`lib/host/index.js` 含 `getInjectionTextMax` / `getInjectionMaxChars`。

## 8. 未验证项

- 未在用户 desktop profile 重启后的 live 页面逐项点击验收（按规则不自动重启 DSH）；本报告证据来自真实构建产物的单测/集成/harness 与静态页面截图。
- 未在 live 会话里制造 >8192 字真实回复验证投递（隔离单测覆盖了 `deliverContextMessage`/注入器路径）。
- 未改 DSH 宿主核心；`PROMPT_TEXT_MAX` 与其它固定上限的行为按实读代码保持不变，未在宿主层做端到端 token 预算验证。

## 9. 结论关键词（≤16 字）

- 截断上限可配置（positive）
- 默认 8192 行为不变（positive）
- 投递上限分开控制（neutral）
- 保存即热生效（positive）
- 需手动重启加载（warn）
