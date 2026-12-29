# 自动继续冲突治理（方案 B）· 验证与发布记录 — 2026-12-29

- 任务：按用户批注实施「实现会话自动继续与重复派发冲突治理方案 B」（task_my8g… 的后续实现任务；来源诊断报告 `docs/analysis/2026-12-29-auto-continue-dispatch-conflict.md`）。
- 基线：`master` HEAD `8a81424`（v0.5.36）；desktop 已装 `dsh-commander 0.5.35` → 本轮发布并安装 **0.5.37**。
- 范围：仅 `packages/dsh-commander` 与文档/测试；**不改 DSH 宿主、不改第三方 auto-continue**（方案 C 暂不做）；九状态 / 五列 / 人验收权限不变。
- 契约：`docs/architecture/auto-continue-recovery-contract-patch.md`（已先于实现落盘）。

## 1. 实现对照（A 止血 + B 恢复态）

| 要求 | 落点 | 验证 |
|---|---|---|
| turn/end 按 reason 分类：error/max-tokens/no-visible-output/silent 不 running→review | `src/host/trigger/turn-end.ts:24,52,80`；`src/host/trigger/status.ts:367-375`（`handleTurnEnd` 的 classification 分支） | `tests/unit/auto-continue-recovery.test.ts` classify / recoverable 两条；原 `auto-review.test.ts` 仍绿 |
| 异常结束不注入「本轮无文本回复」触发续派 | `src/host/trigger/injection.ts:58,268-270`（skip reason `awaiting_auto_continue`） | 同测试「…NOT injected」；正常可见 completed 仍注入 |
| running 子态 `awaitingAutoContinue`（恢复中） | `src/host/schema.ts:347,418,809,888`；`src/host/trigger/status.ts:222`；schema 加字段并写入 SQLite extra_json（mapper 自动包含） | 同上；状态迁移清子态 `state-machine.ts:292` |
| 同轮认领：inbox/source 事件 | `status.ts:397-450`（`handleUserMessage` / `hasAutoContinueInsert` / `noteAutoContinueClaim`）；`453-492`（handleWorkSessionEvent 分派 `user/message`/`agent/inbox/spliced`） | 单测 claimedAt；`onAutoContinueTakeover` spy；replay seq81–121 |
| 成功后才 review，round 不变 | `status.ts:351-385`（非恢复分类走 `reviewAtTurnEnd`）；`state-machine.ts:292` | 单测：awaiting → splice → turn/start → completed → review 且 round 仍 3/1 |
| watchdog：未接管/连续失败 → review(待报)+通知、不自动重派 | `status.ts:52,516-...`（120_000ms；`runWatchdog` 556-…）；`tasks/recovery-exhausted-notice.ts`；`index.ts:307,313-320,533-534` | 单测 watchdog 重排 + 到点；`recovery-exhausted-notice` 文案（`不要自动续派`/`先问用户`） |
| `session-reconcile` 不得抢先补 review | `src/host/tasks/session-reconcile.ts:149` | 既有 session-stopped e2e 32/32 / 单测全绿 |
| 派发前权威门禁：agent.status + inbox.nextTurn/nextStep | `src/host/dispatch/session-gate.ts:27-...`；`dispatch/service.ts:348,880`（firstCall 推荐候选后 + finishDispatch 写盘前） | 集成门禁用例：running→session_busy；inbox 非空→session_queued；idle+空放行；确认时变忙也拒；单测 gate |
| queued→running 只认本轮 dispatch 的 prompt | `status.ts:156`（`turnOwnership`）、`186`（`openTurnIdOf`）、`291-349`（turn/start 分支）；`user/message` 处理在 397-…；`backfill`/`reconcile` 改按 prompt 归属（516-…） | 单测 queued→running：匹配 rpcId→running；auto-continue/别的 requestId→保持 queued；真实顺序（先 turn/start 后 user/message）→ deferred → running |
| 确认卡在自动继续接管时失效 | `status.ts` `onAutoContinueTakeover`（进入 awaiting / splice / plugin user message 时触发）；`index.ts:305,313,416` → `dispatchService.invalidateTask` | 集成用例：pending decision 在 splice 后 `currentPending()===null`（要求回调接线） |
| 单飞 owner / 同轮只一个 dispatch | `dispatch/service.ts:305-325`（`withDispatchOwner`，`taskId:round`）、`942,1158` 两处调用 | 集成：并发确认一个 dispatched、另一个 rejected `dispatch_in_flight`，controller 只 1 条 prompt，1 条 dispatch 记录 |
| 恢复中徽标 / UX / 旧 Host 兼容 | `src/client/board.ts:832`；`BoardPage.tsx:2057,2076,2099`；`locales.ts:466-467,1702-1703`；`styles.ts:1087`；`api/state.ts:112,355`；`handlers.ts:194,260` | client 单测 + harness；旧 Host 缺省不显示 |
| 指挥官提示词 | `src/host/session/prompt.ts:19`（4b-1：恢复中不重派；收到 `[task-auto-continue-exhausted]` 先问用户） | 单测/集成提示词不包含旧错误码；无 schema 变动 |

> 说明：为满足 `m1-e2e` 等既有契约，「读不到 session 事件」的测试夹具仍保留旧 `turn/start` 兜底；只要读得到事件（真实 DSH）就必须匹配本轮 dispatch prompt。`turnOwnership` 返回 owned/foreign/unknown 三态见 `status.ts:156`。

## 2. 根因回顾

同一个 `turn/end` 同时被两方当作"该继续"：

1. commander：`trigger/status.ts:82-97,129-137` 对任意 `turn/end` 无条件 `running→review(+reportPending)`；`config.ts:309` 允许 `error/max-tokens/blocked` 注入，`injection.ts:93-102` 的注入文本不含 reason，空文本变 `[session-reply] 本轮无文本回复`；`session/prompt.ts:16,18` 的 LLM 规则让 review 任务可续派 → 2026-12-29 16:34 实际由 commander LLM 调 `commander_task_dispatch` 续派 round2（不是 Host 自动重派）。
2. dsh-client-auto-continue 0.24.1：`src/host/engine.ts:1555-1699` 按 reason 分类，`error`→`schedule`；`1874-1924` grace 3000ms/冷却/退避；`2300-2309` `agent.followup`；`792-822` 在 `agent/inbox/inserted` 把续跑消息 `inbox.prepend('next-turn')` 到队首，抢占已排队的 commander 续派 brief。
3. 派发只看任务态（`session-occupancy.ts:9,13-40`、`dispatch/service.ts:677-679,1042-1044`），不看 `agent.status` / inbox；`queued→running` 原来认任意 `turn/start`（`status.ts:120-128` 旧版），导致 auto-continue 的 turn3 被记成 round2 running。
4. 插件无「已排程」公开状态（`src/index.ts:215-230` 的 SSE state 无 pending），commander 读不到其私有 `pendingTimer`；插件也不读 commander 状态。

**现场证据**：`task_my8g7bow5aa4b1` 的 session（`session-bffacdfe-…`）seq 81/82/83/114/115/117/118/121 与 task timeline / commander session turn 58 一致；`docs/analysis/2026-12-29-auto-continue-dispatch-conflict.md` §1。

## 3. 本补丁后的行为（预期，均已用单测/回放覆盖）

- 正常可见完成：`running→review(+reportPending)`，`[session-reply]` → report → 人验收。
- error/max-tokens/no-visible-output/silent：`running` + `awaitingAutoContinue`（恢复中）；3s 后 auto-continue 的「继续」入队（`claimedAt`）→ turn/start 清子态（同 round）→ 成功 `completed`+可见输出才 review。
- 连续失败/未接管：watchdog 到点（默认 120s；agent running / inbox 非空会重排）→ `review(reportPending)` + `[task-auto-continue-exhausted]` 通知（背景同步、不自动重派、先问用户）。
- 确需重派：仅 `review` 可调；门禁要求 agent 空闲 + nextTurn/nextStep 为空；`session_busy` / `session_queued` 拒绝并说明；新增确认只走原确认流。
- 人工停止：`aborted` 非恢复原因 → 原 review 语义；auto-continue 不续跑。
- 九状态/五列/`done` 仅人 accept 不变；新增只有 `running` 子态与「恢复中」徽标。

## 4. 测试与构建

| 项目 | 结果 | 证据 |
|---|---|---|
| typecheck (`pnpm --filter dsh-commander typecheck`) | PASS | `evidence/typecheck.log` |
| 全量单测/集成/客户端 (`pnpm --filter dsh-commander test`) | **1398/1398 pass**（基线 1378 + 20 新用例） | `evidence/test.log`（末行 pass 1398 / fail 0） |
| build (`pnpm --filter dsh-commander build`) | PASS（host + client 1,319,443 B + window 1,199,080 B） | `evidence/build.log` |
| verify-bundle (`node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander`) | PASS，checks.ok=true / failed=[] | `evidence/verify-bundle.json` |
| 全量 client harness（`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules`） | **38 脚本 / 1454 checks / 0 FAIL** | `evidence/harness.log` |
| e2e m1 | **56/56 PASS**，0 FAIL，3 INFO | `evidence/e2e-m1.log` |
| e2e m23 | **32/32 PASS**，0 FAIL，2 INFO | `evidence/e2e-m23.log` |
| e2e session-stopped | **32/32 PASS** | `evidence/e2e-session-stopped.log` |
| 事件形状回放 | 单测 replay(seq81–121 trimmed)：error→splice→turn/start→error→splice→turn/start→completed→review（round 1 不变） | `tests/unit/auto-continue-recovery.test.ts`（在 test.log 内） |

构建产物 SHA（`evidence/built-sha256.txt`，仓库）：

- `lib/client.js` `908025f5e19aaf49cc473bcfae42fb749084b315dff1ca3dd832a3ceeb4ea312`（1,319,443 B）
- `lib/window.js` `0fe6eeff10a472a8e9c3a41361d543739ba99bd89809799741b35d0697bba125`（1,199,080 B）
- `lib/host/trigger/status.js` `cd33ee4e4a15a96cc9bea9750d6a34f57a2ec606f4da4d1bd655b8aa64729aba`
- `lib/host/trigger/turn-end.js` `cd9081fdb52187cb8eeb03b71973032e93571af9358d7e7fad7752ede21bb8d7`
- `lib/host/dispatch/service.js` `5413e523aa03bd935f0423d145c31e50a5b4b793ccada72e9e7a716e85993dda`
- `lib/host/dispatch/session-gate.js` `1c4745652b5e00d44f82873c72fafb42440fbe6edf5cf0bf5aa89c824db39002`
- `lib/host/tasks/recovery-exhausted-notice.js` `0d362ec22086fed0b267ac9c7811cda2c81d59ce5fd9553aef087e36dd93d88b`
- native shell 未改：`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`

## 5. 风险 / 未覆盖 / 缺口

- **watchdog 是启发式窗口**：auto-continue 的 `pendingTimer`/cooldown 是插件私有内存，Host 读不到。默认 120s 对齐默认配置（grace 3s、cooldown 20s×2、maxConsecutive 3 的最坏 ~83s 间隔）；若用户把 auto-continue 退避调到 >120s，watchdog 可能在插件还在等待时提前 review。**当前 desktop profile 全是默认值**；如用户改大退避需相应调 `watchdogMs`/后续接方案 C。
- **未覆盖自动继续的自主循环模式**（`resumeCompletedTurns=true`）以及 goal / schedule 等其它自动生产者：本方案只治理故障恢复（当前 profile 无 loop/off；loops 若启用仍可能在正常 completed 后另起 turn）。方案 C（宿主统一调度）才是完全闭合。
- **门禁不读会话事件做 recent-turn 检查**：为保持派发热路径读次数（旧测试断言 readSession 次数）与避免形状差异，只查 `agent.status` + inbox；「已排程但尚未入队」的 timer 窗口靠 `running+awaitingAutoContinue` 状态（不可派发）与 watchdog 兜底，不额外读事件。
- **历史数据兜底**：`turnOwnership` 在完全读不到 session 事件、或任务无 dispatchId（旧数据/单测夹具）时保留旧 turn/start 兜底；真实新派发（有 dispatch record）严格按 `requestId` 归属。
- **没有真实 DSH 桌面进程重启后的操作验证**：按规则未自动重启；安装后需用户手动完全退出并重开 DSH 才生效（Host+Client 都改）。live UI 的「恢复中」徽标未在重启后的桌面窗口逐项点击验收；client harness 已覆盖 DOM/字符串；未做 Chrome 像素截图。
- **未改** `session-stopped-notice` 的既有文案（仍有一句可「续派」的指引）；本次只在自动继续 watchdog 的通知与提示词要求「先问用户」。既有 session-stopped 路径的「续派」仍受新门禁约束（agent 空闲/inbox 空）。
- 工作树在实施前有无关的未跟踪 docs/prototypes 等，**未触碰、未纳入提交**。

## 6. 发布与安装

- **版本**：`0.5.36 → 0.5.37`（`packages/dsh-commander/package.json`）。
- **实现提交 / tag**：`05cdc15a48192d51ca26cea2d572bffa60367bca`（`fix(trigger): 自动继续冲突治理（恢复中子态 + 派发单飞）— v0.5.37`）；annotated tag `v0.5.37`（tag object `3deb461e2c14e61600fefea3606cdefee2ce9502` → commit `05cdc15…`；`git cat-file -t`=`tag`，`evidence/refs.txt`）；master 与 tag 已 push。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.37>（`evidence/gh-release-view.json`）。
- **Release 资产**（下载到 `/tmp/gh-release-0.5.37-download/` 的 SHA256 与本地一致：`evidence/download-sha256.txt` / `evidence/assets-sha256.txt`）：
  - `dsh-commander-0.5.37-release.tgz` — SHA256 `25dbd1effd6c8af5d6d45c377a908c55920ce89e3882a76b53abd0a611339417`（3,334,221 B；122 files；解包 `version 0.5.37`、无 `scripts.prepare`；包内 client/window + 5 个 host 产物 + native 哈希与仓库构建逐项一致，`evidence/package-check.txt`）。
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）。
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- **desktop 安装**：旧包（0.5.36）备份到 `/tmp/dsh-commander-before-release-0.5.37/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（changed=true，application=`restart-required`，restartReason=`unmanaged-plugin`，warnings=[]）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.37/dsh-commander-0.5.37-release.tgz` → enabled=true、version=`0.5.37`、application=`restart-required`、restartReason=`unmanaged-plugin`、warnings=[]。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.37`、无 `prepare`、profile spec 指向 v0.5.37 release tarball、bundle 含 dsh-commander；`lib/client.js` `908025f5…`、`lib/window.js` `0fe6eeff…`、`lib/host/trigger/status.js` `cd33ee4e…`、`lib/host/trigger/turn-end.js` `cd9081fd…`、`lib/host/dispatch/service.js` `5413e523…`、`lib/host/dispatch/session-gate.js` `1c474565…`、`lib/host/tasks/recovery-exhausted-notice.js` `0d362ec2…`、native shell `ad975b38…` 全部与仓库构建一致。
- **生效方式**：Host + Client 都改且新增 host 文件 → 安装后请用户**手动完全退出并重开 DSH**（仅硬刷新无法加载新 Host）；未自动重启、未创建任何重启/定时任务。
- 实现提交之后另有 docs(validation) 提交，仅补本节与 `release-notes.md`/证据文件，不改代码/版本。

## 7. 结论关键词

- `positive` 恢复中子态落地（同轮）
- `positive` 派发门禁+单飞+确认失效
- `positive` 1398 测试 / 1454 harness 全绿
- `warn` watchdog 120s 是启发式窗口
- `risk` 未覆盖 loop/goal/schedule/C
