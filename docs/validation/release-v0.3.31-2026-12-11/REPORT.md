# v0.3.31 发版与 Desktop 安装校验 · 2026-12-11

- 任务：`task_mxj338po1c345a`（会话停止注入）+ `task_mxj39ps67332e6`（任务回报标题）两项修复的发版轮
- 版本：`0.3.30` → **`0.3.31`**
- 范围：整理提交 → 质量门禁 → tag / Release → 塔包校验 → 安装到 Desktop profile → 安装校验
- 结论：**全部完成，安装成功，`restart-required`；未自动重启，等用户手动重启后验收**

## 1. 版本与 bump 理由

`patch`：`0.3.30` → **`0.3.31`**。

- 只改 Host 的通知面与预览标题：新增一种注入 kind、对账成功后补投一条通知、回报标题加轮次。
- 无破坏性接口变更（工具 schema / HTTP 路由 / 存储表 / 状态机 / 契约字段均未动），
  无数据迁移，旧任务记录与历史消息可直接沿用（旧消息标题不回填）。
- 属于向后兼容的问题修复 → 按语义化版本走 `patch`。

## 2. 提交列表（`v0.3.30..v0.3.31`）

| 提交 | 说明 |
|---|---|
| `ae7ade4` | feat(injection): 任务回报标题加轮次并精简为「任务回报」 |
| `74320aa` | feat(injection): 会话停止后向指挥官补一条「背景同步」注入 |
| `f8758b8` | docs(architecture): 登记会话停止注入契约与 0.3.31 标题调整 |
| `9d634b5` | docs(validation): 会话停止注入与任务回报标题的修复验收记录 |
| `ece6f8e` | docs(validation): v0.3.30 四项修复回归记录（此前遗留） |
| `84d6405` | chore: release v0.3.31 |

两项修复涉及的文件均已入库，无遗漏：

- 会话停止注入：`host/tasks/session-stopped-notice.ts`（新增）、`host/tasks/session-reconcile.ts`、
  `host/session/preview-title.ts`、`host/index.ts`、
  `docs/architecture/session-stopped-injection-contract-patch.md`（新增）、
  `docs/architecture/session-stop-reconcile-contract-patch.md`（修订）。
- 任务回报标题：`host/session/preview-title.ts`、`host/index.ts`（`turn/end` 投递用 `task.round`）、
  `docs/architecture/injection-preview-title-patch.md`。
- 测试：`tests/unit/session-stopped-notice.test.ts`（新增）、`tests/unit/session-reconcile.test.ts`、
  `tests/unit/preview-title.test.ts`、`tests/integration/m2-board.test.ts`、
  `tests/e2e/session-stopped-e2e.mjs`（新增）、`tests/e2e/probes/m1-e2e-probe.mjs`、
  `tests/client/injection-titles.test.ts`、`tests/client/harness/injection-titles.mjs`、
  `tools/dev/injection-titles-shot.mjs`、`tools/dev/task-reply-round-shot.mjs`（新增）。

> 注：`packages/dsh-commander/tests/artifacts/` 是脚本生成物（截图/HTML），按仓库口径不入库，继续保持未跟踪。

## 3. tag / Release

| 项 | 值 |
|---|---|
| tag | `v0.3.31`（annotated，`dad841b` → commit `84d6405`） |
| master | `84d6405`（已推送） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.31 （非 draft / 非 prerelease） |

Release 资产（上传后回查的 digest）：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.31-release.tgz` | 2,953,036 | `2c4ca732f88c248132c89efad6f29057017176f6ee7e677e94c92fad9cb31add` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `36404b578d2d9e7c3bba9b0c6333cda1cb6e5f439d3e5f070f343a625348da4f` |

塔包构建方式（按 HANDOFF 口径）：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare`
（`node scripts/prepare-install.mjs`）→ 重新打包，避免安装端重跑构建。

本地塔包：`/tmp/dsh-commander-0.3.31-release.tgz`
校验：`gh release download v0.3.31` 回下载后 SHA 与本地/tar 构建逐字节一致，
`shasum -a 256 -c dsh-commander-shell-darwin-arm64.sha256` → `OK`。

## 4. 质量门禁（发布提交 `84d6405` 上实跑）

| # | 项 | 结果 |
|---|---|---|
| 1 | `pnpm --filter dsh-commander typecheck` | PASS（host + client 两份 tsc 无输出） |
| 2 | `pnpm --filter dsh-commander test` | **1087/1087 PASS**，0 fail（约 9.0s） |
| 3 | `pnpm --filter dsh-commander build` | PASS（`build:host` + `build:client` + `build:window`） |
| 4 | `node packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` | **25/25 PASS**（隔离真实 Host + stub 模型，见 §4.1） |

引用（同一份代码在两项修复各自验收轮已跑，本轮未重跑）：`m23-e2e` 32/32、
`handoff-e2e` 48/48、Client harness `injection-titles` 9/9。

### 4.1 停止注入 e2e 本轮复跑要点

真实派发 → 真实工作会话回合 → `report(blocked)`（机器 block）→ `recover(running)` →
`workspaceRegistry.archiveSession(stopActivity=true)` 真实归档工作会话 → 重启 Host 触发 startup 对账：

- 停止前指挥官会话 `[task-session-stopped]` 计数 = 0；
- 停止后任务补成 `review + reportPending`，指挥官恰好收到 1 条，
  `source.kind=commander-task-session-stopped`，预览标题 `工作会话停止 · 第 1 轮 · M1 e2e 任务`，
  正文以 `[task-session-stopped] 背景同步…` 开头；
- 再次启动 Host 仍为 1 条（不重复注入）；
- 第二张卡走看板「暂停」→ `blocked`，计数不变（暂停不触发）。

证据：`tests/artifacts/session-stopped/e2e/`（生成物，不入库）。

## 5. 构建产物 SHA（安装校验用基准）

```text
c7feb4bacb0da417d80142287acb5b841fca2d7cde468eb13b680002ca8fd607  lib/host/index.js
e5f65b8e84ac01f0a33de1ea4665bc5e43019fdf42f42d0eb8e1ada82b20297a  lib/client.js
d08b19119d6ca193046a72190b9091104563598c013c980e26c097df84968c12  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- `host/index.js` 相对 0.3.30（`d7d87566…`）有变化，符合两项 Host 改动。
- `client.js` / `window.js` 与 0.3.30 逐字节相同：Client 半按 `commander-*` 前缀通用改写，
  新 kind 无需改客户端；原生壳未改（复用 v0.3.30 产物）。

## 6. 安装与两条校验

- 备份：`/tmp/dsh-commander-before-release-0331-20261211-231800/dsh-commander`（含 `sha256.txt`，0.3.30）
- 安装：`plugin_manager remove_bundle dsh-commander` →
  `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.31/dsh-commander-0.3.31-release.tgz`
  → `+ dsh-commander 0.3.31`，`application=restart-required`（`restartReason=unmanaged-plugin`）
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`
- profile 依赖：`dsh-commander: https://github.com/xx529/dsh-commander/releases/download/v0.3.31/dsh-commander-0.3.31-release.tgz`；
  `dsh.profile.bundles` 中仍是单个 `dsh-commander`（未新增/改动其它插件条目）

校验 1｜安装后版本号：

```text
dsh-commander 0.3.31
```

校验 2｜产物含两项改动标识（grep + 与仓库构建 hash 逐项比对，4/4 MATCH）：

```text
MATCH  lib/host/index.js                         c7feb4ba…
MATCH  lib/client.js                             e5f65b8e…
MATCH  lib/window.js                             d08b1911…
MATCH  native/dist/darwin-arm64/dsh-commander-shell  07ac6104…
```

```text
lib/host/tasks/session-stopped-notice.js            ← 新模块文件存在
commander-task-session-stopped                      ← session-stopped-notice.js
工作会话停止                                        ← index.js / preview-title.js / session-stopped-notice.js
previewRoundLabel                                   ← preview-title.js
'session-reply': '任务回报'                          ← preview-title.js
buildTaskReplyPreviewTitle                          ← index.js（turn/end 投递点）
```

（`lib/client.js` 里的「工作会话停止」是 0.3.30 已有的一条看板时间线文案
「任务被取消，关联工作会话停止。」，与本次注入无关。）

## 7. 重启后验收清单（交用户执行）

> Host 改动，安装是快照式的：**必须用户自己重启 DSH 才生效**。本 Agent 未重启、未排定重启。

### A. 会话停止注入

1. 派一张会真实跑起来的卡（例如让工作会话执行一条需要十几秒的命令）。
2. 工作会话在跑时，用会话面板「停止」或「归档」把工作会话停掉（**不要**在看板点「暂停」）。
3. 回到指挥官会话，应收到一条注入卡片，标题为
   `工作会话停止 · 第 1 轮 · <任务名>`；正文首行是
   `[task-session-stopped] 背景同步 · 工作会话已停止（不是新的用户指令…）`，
   并给出「有产出 → report / 无产出 → blocked + summary 或先报告 / 续派 / 取消先问人」。
4. 同时看板该卡应为「待验收 + 待报」，而不是仍停在「运行中」。
5. 反向验证：另一张 running 卡在看板点「暂停」→ 应为「受阻」，且**不**出现这条注入。

### B. 任务回报标题

1. 正常跑完一个工作会话（或让它 `turn/end` 结束，不停会话）。
2. 注入卡片标题应为 `任务回报 · 第 N 轮 · <任务名>`（不再是「工作会话回报 · 任务名」）。
3. 多轮任务续派后第 2 轮，标题应显示「第 2 轮」；历史旧消息仍显示「收到执行请求」（不回填）。

## 8. 回滚

优先用已验证的上一版 Release tarball（快照式，回滚后同样需要重启）：

```bash
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.30/dsh-commander-0.3.30-release.tgz
```

本地兜底（Release 不可达时）：把备份复制回安装位后再重启：

```bash
cp -a /tmp/dsh-commander-before-release-0331-20261211-231800/dsh-commander \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander
shasum -a 256 ~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/host/index.js
# 期望 d7d8756640b9fcb07a2f943f5fffa3989df612b42e5488706da68bc950b1c769（0.3.30）
```

> 注意：只复制目录时 `~/.dsh/profiles/desktop/package.json` 的依赖仍指向 v0.3.31，
> 下次插件管理操作会把它再拉回 0.3.31；彻底回退建议走上面的 `install_bundle`。

代码侧回退：`git checkout v0.3.30` 后重新构建，按发版流程发一个新 `patch`（不要复用 0.3.31 这个版本号）。

## 9. 边界与未做

- **未自动重启 DSH**：安装返回 `restart-required` 后只提示用户，由用户决定重启时机。
- 未创建任何 launchd / 定时任务，未杀 DSH 进程。
- 未动其它插件与无关 profile 配置；只替换 `dsh-commander` 安装包及其依赖条目。
- 未写 live 会话/任务数据；e2e 使用一次性 `DSH_HOME` + 隔离 profile，只写 `tests/artifacts/`。
