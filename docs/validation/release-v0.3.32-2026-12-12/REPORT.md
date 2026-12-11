# v0.3.32 发版与 Desktop 安装校验 · 2026-12-12

- 任务：`task_mxj61mtx0b6a71`（发版「暂停同步注入 + 注入标题首帧修复」）
- 内容：`task_mxj338po1c345a` 第 2 轮（人暂停同步注入）+ `task_mxj644q0adc188`（注入标题首帧补写）
- 版本：`0.3.31` → **`0.3.32`**（patch）
- 范围：整理提交 → 质量门禁 → tag / Release → 塔包校验 → 安装到 Desktop profile → 安装校验
- 结论：**全部完成，安装成功，`restart-required`；未自动重启，等用户手动重启后实测**

## 1. 版本与 bump 理由

`patch`：`0.3.31` → **`0.3.32`**。

- 只改通知面与 Client 标题补写时机：暂停多一条 `[task-status]` 静默同步、注入标题首帧补写。
- 无破坏性接口变更（工具 schema / HTTP 路由 / 存储表 / 状态机 / 契约字段均未动），
  无数据迁移，旧任务记录与历史消息直接沿用（历史消息标题不回填）。
- 属于向后兼容的问题修复 → 语义化版本走 `patch`。

## 2. 提交列表（`v0.3.31..v0.3.32`）

| 提交 | 说明 |
|---|---|
| `f5a177f` | fix(tasks): 人暂停任务同步给指挥官（下一轮 `[task-status]` 注入） |
| `8e99189` | fix(client): 注入标题首帧即最终标题（layout effect + 同步补写，去 rAF） |
| `19a1723` | chore: release v0.3.32 |

两项修复涉及的文件均已入库，无遗漏：

- 暂停同步：`src/host/board/service.ts`、`src/host/tasks/status-notices.ts`、
  `src/host/session/preview-title.ts`、`tests/unit/status-notices.test.ts`、
  `tests/unit/preview-title.test.ts`、`tests/integration/m2-board.test.ts`、
  `tests/e2e/session-stopped-e2e.mjs`、三份 `docs/architecture/*-patch.md`、
  `docs/validation/task-pause-sync-2026-12-11/REPORT.md`。
- 标题首帧：`src/client/injection-title-seat.tsx`、`src/client/injection-titles.ts`、
  `tests/client/harness/injection-titles.mjs`、`tests/client/harness/README.md`、
  `docs/architecture/injection-preview-title-patch.md`、
  `docs/validation/injection-title-first-frame-2026-12-12/`（REPORT + 逐帧探针 + 对照图）。

> 注：`packages/dsh-commander/tests/artifacts/` 是脚本生成物（截图/HTML/e2e 证据），
> 按仓库口径不入库，继续保持未跟踪。工作区核对后无其它未提交改动。

## 3. tag / Release

| 项 | 值 |
|---|---|
| tag | `v0.3.32`（annotated，`5191899e` → commit `19a1723`） |
| master | `19a1723`（已推送） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.32 （非 draft / 非 prerelease） |

Release 资产（上传后回查的 digest）：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.32-release.tgz` | 3,055,010 | `2c22c4a35c78a35f54bf15b2d0e333033b7e9b96c092a70abcf50085d7fca220` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `36404b578d2d9e7c3bba9b0c6333cda1cb6e5f439d3e5f070f343a625348da4f` |

塔包构建方式（按 HANDOVER 口径）：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare`
（`node scripts/prepare-install.mjs`）→ 重新打包，避免安装端重跑构建。

- 本地塔包：`/tmp/dsh-commander-0.3.32-release.tgz`
- 内容清单：95 个文件；含 `lib/client.js`、`lib/window.js`、`lib/host/**`、
  `native/dist/darwin-arm64/dsh-commander-shell`、`cordis.patch.yml`、`locale/*.json`、`docs/*`。
- 解包复核：`package.json` 版本 `0.3.32` 且 `scripts.prepare` 已移除；三份产物 SHA 与仓库构建一致。

## 4. 质量门禁（发布提交 `19a1723` 上实跑）

| # | 项 | 结果 |
|---|---|---|
| 1 | `pnpm --filter dsh-commander typecheck` | PASS（host + client 两份 tsc 无输出） |
| 2 | `pnpm --filter dsh-commander test` | **1093/1093 PASS**，0 fail（约 7.8s） |
| 3 | `pnpm --filter dsh-commander build` | PASS（`build:host` + `build:client` + `build:window`） |
| 4 | `pnpm --filter dsh-commander build:native` | PASS（Rust release，0.81s，未改动源码） |
| 5 | Client harness `injection-titles.mjs` | **11/11 PASS**（含「晚出现卡片不排 rAF」两条） |
| 6 | `node packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` | **32/32 PASS**（隔离真实 Host + stub 模型） |

e2e 关键证据（`tests/artifacts/session-stopped/e2e/`，生成物不入库）：

- 停止路径：停止后任务补成「待验收 + 待报」，指挥官恰好 1 条
  `[task-session-stopped]`，标题 `工作会话停止 · 第 1 轮 · M1 e2e 任务`；再次重启 Host 仍 1 条。
- 暂停路径：看板 pause → `blocked`；暂停当下 `commanderBusy=false`、立即注入 0 条；
  下一轮消息后恰好 1 条 `[task-status]`，标题 `任务暂停 · 第 1 轮 · M1 e2e 任务`，
  正文含「背景同步，不是新指令 / 用户从看板暂停 / 当前状态=受阻，可恢复运行 / 第 1 轮」；
  再发一轮仍 1 条（去重）；`[task-session-stopped]` 计数不变（1 → 1）。

## 5. 构建产物 SHA（安装校验用基准）

```text
c7feb4bacb0da417d80142287acb5b841fca2d7cde468eb13b680002ca8fd607  lib/host/index.js
afd099a3908cd7438f0ee43c7ee4601ec4f2ca1fd13cff4a9ae9a277f881200d  lib/client.js
d08b19119d6ca193046a72190b9091104563598c013c980e26c097df84968c12  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- `host/index.js` 与 0.3.31 相同：它是组合根，暂停逻辑落在 `board/service.js`、
  `tasks/status-notices.js`、`session/preview-title.js`，入口文件未变。
- 实际变化的 Host 模块（与 0.3.31 备份逐文件比对）：

| 文件 | 0.3.31 | 0.3.32 |
|---|---|---|
| `lib/host/board/service.js` | `0b7f4e22…` | `803faa98…` |
| `lib/host/tasks/status-notices.js` | `a951ae3c…` | `f41481aa…` |
| `lib/host/session/preview-title.js` | `35108886…` | `752e2eca…` |
| `lib/client.js` | `e5f65b8e…` | `afd099a3…` |

- `window.js` / 原生壳未改（复用 0.3.31 产物）。

## 6. 安装与两条校验

- 备份：`/tmp/dsh-commander-before-release-0332-20261212-003057/dsh-commander`（含 `sha256.txt`，0.3.31）
- 安装：`plugin_manager remove_bundle dsh-commander` →
  `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.32/dsh-commander-0.3.32-release.tgz`
  → `+ dsh-commander 0.3.32`，`application=restart-required`（`restartReason=unmanaged-plugin`）
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`
- profile 依赖：`dsh-commander: https://github.com/xx529/dsh-commander/releases/download/v0.3.32/dsh-commander-0.3.32-release.tgz`；
  `dsh.profile.bundles` 中仍是单个 `dsh-commander`（未新增/改动其它插件条目）

校验 1｜安装后版本号：

```text
dsh-commander 0.3.32
```

校验 2｜产物含本轮改动标识（grep + 与仓库构建 hash 逐项比对，4/4 MATCH）：

```text
MATCH  lib/host/index.js                         c7feb4ba…
MATCH  lib/client.js                             afd099a3…
MATCH  lib/window.js                             d08b1911…
MATCH  native/dist/darwin-arm64/dsh-commander-shell  07ac6104…
```

```text
task-paused                                   ← lib/host/session/preview-title.js（×2）
buildTaskPausedPreviewTitle                  ← lib/host/tasks/status-notices.js（×2）
任务暂停                                      ← lib/host/session/preview-title.js（×2）
cause: 'pause'                               ← lib/host/board/service.js
用户从看板暂停 / 可恢复运行                     ← lib/host/tasks/status-notices.js
useLayoutEffect                              ← lib/client.js（座位 useCommitEffect）
attachInjectionTitleBridge 内 requestAnimationFrame 调用数 = 0，MutationObserver = 2
```

## 7. 重启后测试清单（交用户执行）

> Host + Client 都有改动，安装是快照式的：**必须用户自己重启 DSH 才生效**。
> 本 Agent 未重启、未排定重启、未创建任何定时任务。

### A. 任务卡暂停 → 下一轮同步注入

1. 找一张 `running`（运行中）卡，点「暂停会话」。
2. 预期：卡片变「受阻」；**暂停当下指挥官对话不会被唤起**（没有新回合、没有立即出现注入卡）。
3. 回到指挥官会话发一条消息（或等下一轮对话开始）：
   - 应收到一条 `[task-status]` 注入，标题为 `任务暂停 · 第 N 轮 · <任务标题>`；
   - 正文含「看板人工状态变更（背景同步，不是新指令…）」「用户从看板暂停（运行中→受阻）」
     「当前状态=受阻，可恢复运行」「Host 不会自动恢复或续派」；
   - 同一次暂停只出现一条，后续轮次不重复。
4. 反向验证：这次暂停**不应**出现「工作会话停止 · 第 N 轮」注入。

### B. 注入消息首帧即最终标题

1. 触发任一指挥官注入（任务回报 / 工作会话停止 / 任务暂停 / 确认卡等）。
2. 预期：注入卡片出现的**第一帧**就是最终标题（如 `任务回报 · 第 1 轮 · <任务名>`），
   不再先显示「收到执行请求」再闪成标题。
3. 若个别场景仍看到一帧默认文案：属于宿主把「标题映射更新」排到卡片首绘之后另一个 commit
   的调度窗口（DSH 没有把 previewTitle 直接交给 turn-trigger 渲染的入口），**不是本轮新 bug**；
   正常注入路径（映射与卡片同一次更新到达）已由逐帧探针验证为 0 帧。
4. 历史旧消息标题保持原样（不回填）。

### C. 两种注入文案可区分

- 暂停：`任务暂停 · 第 N 轮 · <标题>`，状态=受阻、可恢复，正文说明「Host 不会自动恢复或续派」。
- 工作会话停止：`工作会话停止 · 第 N 轮 · <标题>`，状态=待验收 + 待报，正文提示
  「有产出 → report / 无产出 → blocked + summary 或先报告」。
- 两者不会互相替代，也不会同时为同一事件各发一条。

## 8. 回滚

优先用已验证的上一版 Release tarball（快照式，回滚后同样需要重启）：

```bash
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.31/dsh-commander-0.3.31-release.tgz
```

本地兜底（Release 不可达时）：把备份复制回安装位后再重启：

```bash
cp -a /tmp/dsh-commander-before-release-0332-20261212-003057/dsh-commander \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander
shasum -a 256 ~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js
# 期望 e5f65b8e84ac01f0a33de1ea4665bc5e43019fdf42f42d0eb8e1ada82b20297a（0.3.31）
```

> 注意：只复制目录时 `~/.dsh/profiles/desktop/package.json` 的依赖仍指向 v0.3.32，
> 下次插件管理操作会把它再拉回 0.3.32；彻底回退建议走上面的 `install_bundle`。

代码侧回退：`git checkout v0.3.31` 后重新构建，按发版流程发一个新 `patch`（不要复用 0.3.32 这个版本号）。

## 9. 边界与未做

- **未自动重启 DSH**：安装返回 `restart-required` 后只提示用户，由用户决定重启时机。
- 未创建任何 launchd / 定时任务，未杀 DSH 进程。
- 未改宿主代码；未动任务板状态与审批（本卡状态由用户/看板流程处理）。
- 未动其它插件与无关 profile 配置；只替换 `dsh-commander` 安装包及其依赖条目。
- 未写 live 会话/任务数据；e2e 使用一次性 `DSH_HOME` + 隔离 profile，只写 `tests/artifacts/`。
