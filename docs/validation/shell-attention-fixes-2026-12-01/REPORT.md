# 方案 B · 壳卡提交不关闭 + 壳内回车卡死（第 5 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`b88e927` · 不推远端、不做 P1

## 1. 初始状态

`git status --short` 仅 `docs/design/`、`notes/` 未跟踪；另有一处上一轮安装脚本 PATH 改动的未提交变更（本轮一并提交）。未覆盖他人改动。

## 2. 根因（实机证据）

### 2.1 连接池被打满，不是 Host resolve 失败

第 4 轮原生壳有 **ball / panel / bubble 三个 WebView**。每个窗口原来都开了 **两条 SSE**：

- `createCommanderStore()` 的 `/commander/state`
- 窗口页自己的 `/commander/state`（attention 用）

3 × 2 = **6 条长连接**。macOS WKWebView 的网络进程对同一 origin 只有 6 个连接槽；全部被 SSE 占满后，**POST 永远排队**，所以：

- 提问卡的答案经 DSH 官方/另一路送达 Host，Host 已收到；
- 壳端 `POST /commander/native/question/:id` 一直拿不到响应 → `sendingKey` 不复位，按钮永久灰；
- 壳内输入 `POST /commander/message` 同样排队 → `view.sending` 永久 true，输入框卡死。

实机 `lsof -nP -iTCP:63802` 证据：WebKit 网络进程（`com.apple 76138`）恰好 **6 条**到 Host 的 `ESTABLISHED`，没有空闲连接。作为对照，在 Host 本机用 curl 对同一个待答问题 POST：

```text
POST /commander/native/question/1d620c12-... -> 200 {"ok":true}，耗时 11ms
```

Host 侧链路正常，排除了 bridge/resolve/路由问题。

### 2.2 壳内 Enter 的路径

`QuickInput.submit()` → `store.send()` → `POST /commander/message`；`store.send` 没有超时，`QuickInput` 依赖 POST 成功后才 `onClose()`。连接池满时该 POST 永不返回，输入框/`sending` 永久保持。

## 3. 修复

| 文件 | 改动 |
|---|---|
| `src/client/store.ts` | 新增 `onEvent(listener)`；SSE `names` 增加 `native.approval/approval.resolved/question/question.resolved`；`/commander/message` 加 15s AbortController 超时；dispose 清理订阅 |
| `src/client/state.ts` | `postMessage` 接受 `signal` |
| `src/client/BubbleApp.tsx` | 删除独立 attention `EventSource`，复用 store 唯一 SSE；审批/提问 POST 加 8s 超时，失败后 GET 源列表对齐，源已消失就收卡；派发失败后按 snapshot 对齐；quick close 增加 350ms 动画兜底 |
| `src/client/WindowApp.tsx` | ball/panel 删除独立 `EventSource`，复用 store SSE |
| `tests/client/harness/attention.mjs` | 断言每页仅 1 条 SSE；断言 store 带 `native.question.resolved`；补“无 POST 仅 resolved 也收卡” |
| `tests/client/harness/quick.mjs` | 断言每页仅 1 条 SSE；补输入 -> Enter -> 关闭的完整回归 |

修复后每个原生窗口只有 **1 条 SSE**；3 个窗口共 3 条，留出 POST/GET 槽位。

## 4. 验证命令

```bash
pnpm --filter dsh-commander typecheck     # PASS
pnpm --filter dsh-commander test          # 530/530 PASS
pnpm --filter dsh-commander build         # window 620.79 kB PASS
pnpm --filter dsh-commander build:native  # release PASS（Rust 无改动，hash 不变）
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
# PASS：attention 14/14；quick 10/10；全套 smoke+interact+bubble+quick+attention
cargo check --manifest-path .../Cargo.toml   # PASS
cargo build --manifest-path .../Cargo.toml   # PASS（仅既有 5 个 warning）
```

- release 壳 SHA：`29e54dea5ad798ab92911213e6f3b1207b53413bc0646de4a8cdfe05d8e93d03`
- 安装副本 `lib/window.js` SHA：`6d1e70f0693700c0e2fd2257576c80d59c2f816fb6feab0b14f35a51a2dfc120`
- 安装副本 `grep -o 'new EventSource' lib/window.js | wc -l` = **1**

## 5. 重装

- 旧包备份：`/tmp/dsh-commander-before-round5-20261201-094652`
- 流程：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`）；安装副本已换成 `b88e927` 构建。
- 安装后实机 `lsof`：WebKit 网络进程只剩 **3 条**到 Host 的 ESTABLISHED：
  `com.apple 82995` × 3；证明连接池修复已进入运行中的新壳。

## 6. 重启与复测

- 独立 launchd 作业：`com.dsh.commander.fix.restart.20261201`
- 脚本：`docs/validation/shell-attention-fixes-2026-12-01/restart-and-smoke.sh`（最终消息后约 90s 退出/重开，自动记录 health、壳 PID、连接数、bubble-state、截屏）
- 日志：`docs/validation/shell-attention-fixes-2026-12-01/restart-smoke.log`
- **仍需用户复测（未确认不算通过）**：
  1. 真实点击提问卡「提交」：按钮短暂灰后卡关闭/切下一张，不再永久灰；
  2. 浮球/浮窗输入问题按 Enter：输入框关闭或明确报错，不再卡死；
  3. 审批允许二次确认、提问 batch、派发采用/取消三条路径一致；
  4. 336×124 ↔ 380×520、Esc 回 peek、失焦不收起仍正常。

## 7. 回滚

```bash
git revert b88e927
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round5-20261201-094652/dsh-commander
# 重启 DSH
```

旧包备份含第 4 轮安装副本与 profile package.json/pnpm-lock；`~/.dsh/storages` 的 commander 数据不动。
