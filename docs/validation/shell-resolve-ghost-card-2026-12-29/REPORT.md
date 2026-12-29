# 外壳作答 / 审批后应用内残留待操作卡 · 2026-12-29

## 结论

- **根因在 dsh-commander 的 native 桥**：为「双处操作」，`question-bridge` / `approval-bridge` 用 `{prepend:true}` 抢到 waterfall 后调用 `next()` 让 `api-remotes` 把**同一个请求**转发给页内 Client，再用 `Promise.race([dshSettled, floatAnswer])` 取先答者。壳先答时，整体 waterfall 已经返回，但 `next()` 交给 gateway 的那份转发事件**没有任何人结算或撤回**：`typertGateway.pendingRemoteEvents` 里的条目一直挂着，页内 `PendingQuestion` / `PendingApproval` 的 promise 永远 pending，卡片就留在应用内。
- DSH 的 Cordis `waterfall` 只有「返回答案 / `next()`」两种动作，**没有「另一个应答者已结算」的广播 API**；gateway 只监听一个取消入口：`request.signal` 的 `abort`。桥没有把自己的结算转成这个 abort，是本次缺陷的直接原因。
- **修法**（全部在 dsh-commander 内，不改 DSH 官方包）：调用 `next()` 前把 `request.signal` 原地换成桥可控的 signal（原 signal 的 abort 照常透传，race 结束后恢复原值）；壳结算时 `withdraw()` 它 → gateway 立即 `cancelRemoteEvent` → 向页内 Client 发 `cancel` 帧 → 页内卡片被 abort 关闭。问答、审批共用同一机制，壳自己的队列同步清除；重复提交仍被拒绝。
- 版本 **0.5.32**（Host 半改动）。typecheck PASS；全量 **1362/1362**；build / verify-bundle PASS；全量 client harness PASS（37 份汇总 1430/1430 checks）；新增 gateway 契约仿真与修复前后对照。**未自动重启 DSH**。

## 1. 现象与复现链路

用户截图（只读，未改）：`/Users/lzx/.dsh/attachments/v1/objects/a8/a8daf7386347d7e06ade5576c415f70882077fa201e0b9d1f7817304dc210098`。
外壳里已提交「紧急 P0 / 高 P1 / 普通 P2 / 低 P3（推荐）」，模型已继续「深度求索中，用时 52秒…」，但应用内仍显示同一张「P 级映射」问题卡（选项 + 跳过 / 提交）。

代码链（安装版 DSH 0.3.0-rc.5，路径前缀 `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/`）：

1. **壳桥网关是 `prepend` listener**：`packages/dsh-commander/src/host/index.ts:865-900` 创建 approval/question 桥并 `ctx.on('approval/request' | 'user-questions/request', listener, {prepend:true})`。
2. **桥双显**：`question-bridge.ts:189,228-232`（改后行号，见 §2）/ 原实现 `resolve()` 后 `Promise.race([dshSettled, floatAnswer])`；`next()` 就是 waterfall 的下游。
3. **下游是 api-remotes 的转发 listener**：`dsh-api-remotes/src/index.ts:60-79` 收到 waterfall → `forwardWaterfall(...)`（:138-161）把 dispatch 推入队列并等待 gateway 的 `resolve/reject`。这里**只有 client 作答（resolve）或 client delegate（→ next）才会返回**。
4. **gateway 建 pendingRemoteEvent**：`dsh-api-gateway/src/index.ts:616-677` `startRemoteEvent`；只有以下情况会 cancel：`projected.signal` abort（:643-668）、请求 Agent Context 释放（:629-638）、Client 返回 result/rejected（:685-704）、事件源关闭。**没有「另一 waterfall listener 已返回」的入口**。
5. **gateway 向 Client 发 cancel 帧**：`finishRemoteEvent`（:728-739）→ `client.queue.push({type:'cancel'})`。Client 侧 `dsh-api-gateway/src/client/remote-events.ts:149-151` 收到 cancel 后 abort `active.get(eventId)`；该 signal 即 `dispatchWaterfall` 塞进请求的 `request.signal`（:157-160, 231-254）。
6. **页内 UI 只在本地作答或 request.signal abort 时结束卡片**：
   - 审批：`dsh-client-ui-approval/src/client/index.ts:38-72` `answerApproval` 等 `pending.result`，`finally remove()`；`contract/slots.ts:128-133,173-176` 构造时监听 `request.signal` → `abort()` → `#reject`。
   - 问答：`dsh-client-ui-user-questions/src/client/index.ts:262-340` `answerQuestion`；`contract/slots.ts:180-200` `createWaterfallRequest` 监听 signal → `ASK_ABORTED`；`answerQuestion` 的 `finally` 仅当 `callId === undefined` 才 `card.remove()`（:336）。默认 `ask_user_question` 是 **legacy 阻塞式**（`dsh-tool-ask-user/src/index.ts:24` mode 默认 `legacy`，:101-110 调 `userQuestions.ask` 不带 `wait`/timeout），所以 `callId === undefined`，卡片本应随撤销 `remove()`。
7. **projection 也救不了这类 legacy 问题**：`dsh-user-questions/src/projection.ts:239-259` 只在 `request/header` 声明了带 `timeout` 的 timed schema 时才跟踪；legacy 调用不进 projection，`publishContinuedQuestions` 的 reconcile（`dsh-client-ui-user-questions/src/client/index.ts:358-409`）拿不到它，且 `card.hasRequest()` / `card.pending.hasWaterfall()` 为真还会让它跳过删除（:406-407）。
8. 壳先答时：壳桥的 `settle()` 只删自己的 pending、发 `native.*.resolved`、resolve `floatAnswer` → race 返回给调用方（模型继续）。gateway 的 pending 条目与 Client 的 `answerQuestion` / `answerApproval` promise 都还在 → 卡片残留。

**判定**：不是「底层请求未结算」也不是 UI 未消费结算事件（DSH 根本没有为这种情况发过事件），而是 **dsh-commander 桥在双处 race 中抢答后没有撤回 `next()` 下游（gateway 转发未 cancel）**；`request.signal` abort 是 gateway 唯一现成的撤回入口。

## 2. 修复（全部在 dsh-commander）

- 新增 `packages/dsh-commander/src/host/native/downstream-signal.ts`：
  - `attachDownstreamSignal(request)`（:30-80）：`request.signal` 原地换成一个 `AbortController` 的 signal；原 signal 的 abort 通过监听透传（保持调用方取消语义）；`finally` 时 `dispose()` 恢复原 `request.signal`（有就恢复、没有就 delete）。
  - `withdraw(reason)`（:66-69）：幂等 abort，壳结算时调用。
  - 若 request 只读无法赋值：`attached=false` 并回调 `onAttachError`（桥里记 warn），行为退回旧版，不影响壳结算。
- `packages/dsh-commander/src/host/native/question-bridge.ts`：
  - `pending` 条目增加 `withdraw`（:164）；`settle()` 在 `entry.resolve(answer)` + 发 `native.question.resolved` 前 `entry.withdraw()`（:167-176）。
  - listener:189 在 `next()` 之前 `attachDownstreamSignal(request, …)`；:221 把 `withdraw` 接到壳答案路径。
  - abort 监听改挂 `downstream.signal`（既收到原 signal abort，也会在壳撤回时触发）；`finally`（:249-256）补上 `clearTimeoutFn(entry.timer)`，并 `downstream.dispose()`。
- `packages/dsh-commander/src/host/native/approval-bridge.ts`：同构 —— :125 `attachDownstreamSignal`、:158 `withdraw`、:106-114 `settle()` 撤回、:213 `dispose()`；同样补上 finally/abort 的 timer 清理（:200-214）。
- `docs/architecture/native-shell-contract.md` 新增 §5.2.1「双处展示与下游撤回（v0.5.32）」记录契约与降级。
- **没有**改成「不调用 `next()`」：那会让外壳接管时应用内无法直接作答/审批，破坏既有行为。**也没有**改 DSH 官方包、重载页面或重开会话。

行为边界：

| 场景 | 结果 |
|---|---|
| 壳先答（问答 / 审批） | 壳 `native.*.resolved` + pending 清除；下游 signal abort → gateway cancel → 页内卡片关闭 |
| 页内先答 | 不 abort 下游 signal；壳侧 `finally` 发 `native.*.resolved` 清卡；答案取页内的 |
| 两侧都答 | `Promise.race` 取先答者；后到答案被忽略；`resolved` 只发一次；重复 `resolve` 返回 `null` / `false` |
| 调用方 abort（停 turn 等） | 原 signal → 桥 signal 透传 → 壳视图清除（既有行为），并正确清理 timer |
| request 只读（挂接失败） | 记 warn，退回旧行为（壳可结算，页内卡片可能残留） |
| 壳退出 / 壳阶段非 running | 仅清壳视图（既有），不 abort 下游（DSH 页内继续可以答） |

## 3. 验证

| 检查 | 结果 | 证据 |
|---|---|---|
| 新增/改单测 | `native-question` +5、`native-approval` +4、新 `native-bridge-gateway-sim` 3 条；全绿 | `evidence/test.log` |
| 全量 `pnpm --filter dsh-commander test` | **1362/1362**，0 fail（baseline 1350 + 12） | `evidence/test.log` |
| `typecheck` | PASS | `evidence/typecheck.log` |
| `build`（host+client+window） | PASS | `evidence/build.log` |
| `verify-bundle` | PASS（`sizeBytes 1310239`） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**，35 脚本、37 份汇总、**1430/1430** checks | `evidence/harness.log` |
| 修复前后 gateway 契约对照 | **BEFORE/AFTER PASS**：before question/approval `gatewayPending=1, cardClosed=false`；after `0 / true` | `evidence/before-after-gateway-sim.log` |

**测试覆盖（新增）**

- `tests/unit/native-question.test.ts`：壳先答后 `request.signal` 被撤回（且调用方原 signal 未 abort）、页内先答不撤回、两侧都答时壳答案胜且 resolved 只一次、调用方 abort 透传、只读 request 降级。
- `tests/unit/native-approval.test.ts`：同 4 条。
- `tests/unit/native-bridge-gateway-sim.test.ts`：按 DSH gateway 实际契约仿真「pendingRemoteEvent + 页内卡片」：壳作答后 pending 必须归零、卡片 closed；页内先答不误撤。

**修复前后对照**（`evidence/before-after-gateway-sim.mjs` 可复跑）

```json
{
  "beforeQuestion": { "gatewayPending": 1, "cardClosed": false },
  "afterQuestion":  { "gatewayPending": 0, "cardClosed": true },
  "beforeApproval": { "gatewayPending": 1, "cardClosed": false },
  "afterApproval":  { "gatewayPending": 0, "cardClosed": true }
}
```

**产物哈希**（`evidence/built-sha256.txt`）：client `da28270768f5ec4eb88ffdebc3d64633e09d6ba0849867536319f8421cc15fd0`（未改，与 v0.5.31 一致）、window `c2901497b20ed34c88af780ea4bfea810540bae4d1ce02b38d50fc776c5e4b88`（未改）、native shell `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）；Host 新增 `lib/host/native/downstream-signal.js`，改 `question-bridge.js` / `approval-bridge.js`。

## 4. 发布记录

- 版本：**0.5.32**（`packages/dsh-commander/package.json` 仅该文件 version 变更）。
- 实现提交：`da698f5df1978b17b00044f161fb6d0b07b453d5`（`fix(native): 外壳作答/审批后撤回页内待操作卡 — v0.5.32`）；annotated tag `v0.5.32`（tag object `50185a40a6d4074c58f32fbf805e029b8526cf62`）；master 已 push（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.32>，三资产已上传并核对 digest（`evidence/gh-release-view.json`、`assets-sha256.txt`）：
  - `dsh-commander-0.5.32-release.tgz` sha256 `0853a33be7ac29addc52b8b17323e8136e061dc8584694fcf0b54b2da12b200d`（下载核对 `evidence/download-sha256.txt`）；
  - `dsh-commander-shell-darwin-arm64` sha256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改，与 v0.5.31 一致）；
  - `dsh-commander-shell-darwin-arm64.sha256` sha256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- tarball 内容：119 files，version 0.5.32，`scripts.prepare` 已移除；`evidence/package-check.txt`。tarball 由提交后的工作区（Host build 产物）打包，client/window/native 哈希与仓库构建一致。
- desktop profile：先备份旧包 `/tmp/dsh-commander-before-release-0.5.32/dsh-commander`（0.5.31）→ `plugin_manager remove_bundle dsh-commander` → `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.32/dsh-commander-0.5.32-release.tgz`。安装返回 `version 0.5.32`、`application restart-required`、`restartReason unmanaged-plugin`；profile `package.json` 的 dependency 已指向 v0.5.32 release tarball；安装后实测版本 0.5.32、无 prepare，client/window/native + 三个 host bridge 文件 sha256 全部与仓库一致（`evidence/install-verify.txt`）。
- **未自动重启 DSH**；需要用户手动完全退出并重开 DSH 生效（Host 改动，⌘R 硬刷新不足以加载新 Host；安装器已报 restart-required）。

## 5. 未验证 / 风险

- 本机未在重启后的 live desktop 里逐项点击复验（不自动重启 DSH）；生效需用户手动完全退出重开 DSH。重启前后可用 `GET /commander/health` 与 `package.json` version 核对。
- 依赖 DSH 0.3.x `dsh-api-gateway` 的「`projected.signal` abort → cancel → client cancel」契约（已在 0.3.0-rc.5 源码确认）；未来 DSH 大版本升级若改这段逻辑，需要复核（`attachDownstreamSignal` 无法感知，会退回「卡片残留」的旧行为而不是崩溃）。
- `request.signal` 是原地替换（Cordis waterfall 的 `next()` 不能再传参），race 结束 `finally` 恢复原值。若将来 DSH 把 request 冻结，会记 warn 并降级旧行为。
- 同链路的其它下游 listener（例如 SDK jsonrpc 问答桥）也会在壳先答后收到 abort；语义上符合「已结算撤回」，但未在 SDK 场景实测。
- timed `ask_user_question`（`mode: timed`，带 `wait.callId` / projection）的卡片在 cancel 后由 projection 的 `tool/result` 结算触发 reconcile 移除，本次只用源码推导；实际安装默认 `legacy` 模式（已由截图/源码确认）。
- 未起完整 DSH Host + 浏览器真机 e2e（本轮验证为单测 + gateway 契约仿真 + 源码链路）；隔离 profile e2e 未覆盖本场景。
