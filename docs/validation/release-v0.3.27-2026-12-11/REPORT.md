# dsh-commander v0.3.27 构建、发布、安装与验收记录（2026-12-11）

> 任务：`task_mxhrpf839a21a8`（工作区 `dsh-commander`）。
> 范围：把已完成的 **tool/result callId 配对修复** 发版为 v0.3.27、安装到 Desktop profile，并逐项验证：
> ① 运行中卡片展开列表里已完成 tool 显示打勾、进行中显示转圈、失败显示叉；
> ② 折叠行状态 icon 同样正确；已停止会话保留「会话已停止」文字 + error icon；
> ③ 回归：完成态耗时冻结、6px 间距、新 tool 滑入、硬刷新后密度切换/覆盖。
> 边界：只发 `dsh-commander`；未改与本次修复无关的代码、未动任务数据；按既定规则**未自动重启** DSH。

## 1. 发版前检查

### 1.1 改动范围

工作树中与本次修复相关的改动共 5 个文件，均相对 `v0.3.26`（tag `9823753` / commit `75af878`）之后新增，未触碰 v0.3.26 的发版提交：

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/query/tool-activity.ts` | 新增 `toolResultCallId()`：顶层 `callId` → `toolCallId` → `message.toolCallId` → `message.source.callId`；`applyToolResult` 改用它；有 id 但对不上时不回落到「唯一 running」 |
| `packages/dsh-commander/tests/unit/task-activity.test.ts` | 并行批次（真实事件形状）、仅 `source.callId`、旧顶层 `callId` 兼容、未知 id 不回落；tracker 增量 |
| `packages/dsh-commander/tests/client/harness/board-activity-shot.mjs` | 展开列表已完成行必须为勾（不得转圈）、进行中必须转圈、`running→done` 后 icon 即时切换且耗时冻结 |
| `packages/dsh-commander/tests/client/harness/README.md` | 同步 harness 覆盖说明 |
| `docs/architecture/board-card-activity-contract-patch.md` | 订正 `tool/result` 的 callId 真实位置与配对失败口径 |

其余未跟踪目录（`docs/architecture/dependency-*`、`docs/design/dependency-gate-*`、`docs/validation/gate-*`、`tests/artifacts/**`）属其它任务，原样保留，未纳入本次提交。

`git diff --check` 无空白错误；与 v0.3.26 基线无冲突（v0.3.26 之后只有 `23ef326` 一份验收文档提交）。

### 1.2 门禁

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0（host + client 两个 tsconfig） |
| `pnpm --filter dsh-commander test` | **998/998 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | exit 0（host tsc + client tsdown/wrap + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（增量 0.80s，5 个既有 warning；native 无改动） |
| `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（27 个脚本全 PASS） |
| `board-activity-shot.mjs` 单独复跑 | exit 0；`expandedRows=5`、`lineGap=6px`、`finishedTime=340ms`、折叠行 `bash npm run build --watch · 5.2s` |

### 1.3 构建产物

`packages/dsh-commander/lib/`：

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 1,006,053 | `8325ec809c23b60c33ff8b2760a86246d5d2fe0d7f8a2319a4e5642ef4b1139f` |
| `lib/window.js` | 1,013,301 | `f80b16b8fc21c313505f8e6bb464355074ddb1f2c134d0b9bdc4a88a635febb6` |
| `lib/host/index.js` | 34,349 | `3548c1bd6e64b4e9757be3c887dc259b42497b8e9e729ecd52e46552c3e6f5b8` |
| `lib/host/query/tool-activity.js` | — | `d424e034a54cbe1b2cec30abc1005c02811148c4016f00adcd1e4cbb71c3bb29` |
| native shell（darwin-arm64） | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |

`client.js` / `window.js` / `lib/host/index.js` / native shell 与 v0.3.26 **同 SHA**（本轮只改 Host 的 `tool-activity.js`）；`lib/host/query/tool-activity.js` 由 `791d9cdd…` 变为 `d424e034…`。

## 2. 发布

| 项 | 值 |
|---|---|
| 修复提交 | `cccbe5e`（5 文件，+165/−8） |
| 发布提交 | `79f524f`（只改 `packages/dsh-commander/package.json` 的 `version`） |
| Tag | annotated `v0.3.27`，tag object `a7e0d8b07959d8f1c716791a2662595a44a9cff3` → commit `79f524f0f11c8db20f03edd4c6851f054a113362` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.27 |
| 资产 | `dsh-commander-0.3.27-release.tgz`（2,923,447）/ `dsh-commander-shell-darwin-arm64`（5,799,664）/ `.sha256`（99），均 `uploaded` |
| 推送 | `23ef326..79f524f master -> master`、`v0.3.27 -> v0.3.27` |
| 塔包 SHA-256 | `dc9699d0a2309cfe3c55838d90b5c631168f096a469d2192f328004b86284da1` |

### 2.1 塔包核对

- `npm pack --ignore-scripts` → 解包删 `package.json` 的 `scripts.prepare` → 重新打包为 `dsh-commander-0.3.27-release.tgz`；
- **90 个文件**，`version=0.3.27`，`scripts.prepare` 不存在；无 `tests/artifacts`、无 `gate-*` 等未提交目录；
- 包内 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、`lib/host/query/tool-activity.js`、native shell 与仓库构建逐字节一致（5/5 OK）；
- 从 Release 回下载 tgz / shell，与本地构建 `cmp` 一致；`.sha256` 校验 `OK`；
- `git ls-remote --tags origin 'refs/tags/v0.3.27*'` → tag object `a7e0d8b…` / commit `79f524f…`；`refs/heads/master` → `79f524f…`。

## 3. Desktop 安装

| 项 | 值 |
|---|---|
| 旧包备份 | `/tmp/dsh-commander-before-release-0327-20261211-005933/dsh-commander`（0.3.26；`sha256.txt` 已存，含 `tool-activity.js = 791d9cdd…`） |
| 安装 | `plugin_manager remove_bundle dsh-commander`（pnpm 1.9s）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.27/dsh-commander-0.3.27-release.tgz`（pnpm 9.6s） |
| 结果 | `version=0.3.27`，`application=restart-required`，`restartReason=unmanaged-plugin`（未自动重启） |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `.../download/v0.3.27/dsh-commander-0.3.27-release.tgz` |
| 安装后核对 | 版本 `0.3.27`、`scripts.prepare` 不存在；5 个产物 SHA 与仓库构建逐项一致；`lib/host/query/tool-activity.js` 含 `toolResultCallId` 与 `message.toolCallId` 分支 |

## 4. 安装后验证

### 4.1 Host 配对回放（使用**已安装的 0.3.27 产物**）

用 `~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/host/query/tool-activity.js` 重放本机 4 个真实会话语料（zstd 解压后逐事件喂 `toolActivityFromCall` / `applyToolResult`）：

| 会话 | tool/call | tool/result | 顶层无 callId、仅嵌套 id | v0.3.26 配对失败 | v0.3.27 配对失败 |
|---|---:|---:|---:|---:|---:|
| `session-32b30235…` | 335 | 335 | 335 | **270** | **0** |
| `session-efa9f797…` | 122 | 122 | 122 | **55** | **0** |
| `session-27e8f229…` | 99 | 99 | 99 | **30** | **0** |
| `session-7be8d48d…` | 324 | 324 | 324 | 0（全程单并发） | 0 |

旧实现下 `maxConcurrent` 虚高到 5（结果丢弃后 running 越积越多），新实现回落到真实并发 2；这正是「并行批次后整轮工具一直转圈、直到 `turn/end` 才标失败」的直接复现与修复证据。

### 4.2 真实 Web 验证

- **真实 Web**：隔离 `DSH_HOME=/tmp/dshc-verify-0327/home`、profile `cver27`，用**本次 Release 塔包**安装 `0.3.27`，`dsh --profile cver27 --port 0 --no-open` 启动（`http://127.0.0.1:61301/?token=…`，验证完已关闭）。
- 隔离 profile 无账号/工作区/任务，通过 CDP `Fetch.fulfillRequest` 把 `/commander/state` 换成 3 张运行中卡片（并行批次 4 完成 + 1 进行中、全部完成、会话已停止），并禁用 SSE。**页面、宿主 shell、插件 bundle、样式都是真实的**，只有任务数据是注入的。
- 结果：**26 项断言 26/26 通过，console / exception 错误 0**；原始结果 `screenshots/verify-result.json`。

| 检查 | 结果 |
|---|---|
| 并行卡折叠行 | `data-status=running`、`aria-label=执行中`、转圈 glyph（circle，无 path）；`column-gap=6px`；文字无「执行中/完成/失败」 |
| 全部完成卡折叠行 | `data-status=done`、`aria-label=完成`、勾 glyph（path，无 circle）；耗时固定 `340ms` |
| 会话停止卡折叠行 | 保留「会话已停止」文字，icon `data-status=error`、`aria-label=会话已停止`，叉 glyph |
| 展开并行卡 | 5 行（bash running + edit/read/grep/write done）；4 条完成行全部勾、无转圈；耗时分别 `340ms / 1.2s / 80ms / 700ms`；进行中行保持转圈 |
| 展开停止卡 | 2 行：error 行为叉、done 行为勾 |
| 耗时 | 已完成 `340ms` 1.3s 前后不变；进行中行时间持续增长 |
| 新 tool 滑入 | harness 断言 `data-fresh=true`（进入动画只做一次、reduced-motion 直接跳变）仍 PASS |
| 密度回归 | 单卡切 compact 只改该卡、覆盖表只存差异；硬刷新后覆盖保持、顶部仍高亮「详细」且无 pill；顶部重置清空覆盖 |
| 硬刷新后 icon | 折叠行仍为转圈（running 状态未丢） |

## 5. 截图

### 5.1 展开列表：已完成 tool 打勾、进行中转圈

![展开列表：bash 转圈，edit/read/grep/write 均为勾且耗时冻结](./screenshots/02-expanded-with-finished-icons.png)

### 5.2 折叠行：状态 icon 正确

![折叠行：转圈 icon + bash + 摘要 + 实时耗时](./screenshots/01-collapsed-running.png)

### 5.3 折叠行（全部完成）：勾 + 冻结耗时

![折叠行：勾 icon + 固定 340ms](./screenshots/03-collapsed-all-done.png)

## 6. 生效方式、硬刷新与回滚

### 6.1 生效方式（本轮必须重启）

本轮改的是 **Host**（`lib/host/query/tool-activity.js`），不是 Client：

- 安装是**快照式**的，DSH 进程仍加载旧 Host 模块，**只重启页面/硬刷新不够**；
- 需要**退出并重新打开 DSH**（由用户决定时机，Agent 不自动重启）；
- 重启后建议在页面按 `Cmd+Shift+R`（macOS）/ `Ctrl+Shift+R`（Windows）硬刷新一次，确保 Client 资源也取最新（虽然本轮 Client 未变）。

### 6.2 人工验证步骤（重启后）

1. 在指挥官里派发一个任务（或使用已在运行的任务），让工作会话连续调用 ≥2 次工具（并行或连续都行）。
2. 在运行中卡片点击活动块那一行，展开「本轮工具轨迹」。
3. 等某一行工具完成：该行左侧应从转圈变为勾，右侧耗时固定不再增长；下一行仍在执行时保持转圈。
4. 若会话被停止：折叠行保留「会话已停止」文字 + error icon，展开行失败工具为叉。

### 6.3 回滚到 v0.3.26

```bash
# 1) 从 Release 回装（推荐）
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.26/dsh-commander-0.3.26-release.tgz

# 2) 或从本机备份还原
rm -rf ~/.dsh/profiles/desktop/node_modules/dsh-commander
cp -a /tmp/dsh-commander-before-release-0327-20261211-005933/dsh-commander \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander
```

回滚后同样需要**重启 DSH** 才能让旧 Host 生效。

### 6.4 复跑本轮真机验证

```bash
bash /tmp/setup-0327.sh          # 隔离 home + profile cver27 + 装 0.3.27 塔包
bash /tmp/boot-0327.sh &         # 从 /tmp/dshc-verify-0327/03-boot.out 取 URL
node /tmp/dshc-verify-0327/verify.mjs "$(cat /tmp/dshc-verify-0327/url.txt)"
```

## 7. 边界

- 只发 `dsh-commander`；未改与本次修复无关的代码、未动任务数据、未清工作区其它未提交改动。
- 未自动重启 DSH：安装返回 `restart-required`，重启时机由用户决定。
- 真机验证使用**隔离 DSH 实例 + 注入任务数据**（与 v0.3.26 同一方法），未碰用户 live 会话。
