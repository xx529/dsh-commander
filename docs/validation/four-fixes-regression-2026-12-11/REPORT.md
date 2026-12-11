# v0.3.30 四项修复回归 · 第 1 轮（2026-12-11）

- 任务：`task_mxj2rmvhdc4bac`（上一轮被看板暂停后重新派发）
- 版本：`dsh-commander 0.3.30`（HEAD `6a493d0`）
- 范围：只读回归验证；未改代码、未写 live 会话/任务记录、未重启 DSH
- 结论：**四项修复全部 PASS，无失败项**；typecheck / 单测+集成 / build / Client harness 全量 / m23-e2e / 关键路径 handoff-e2e 全绿

## 0. 环境与产物一致性

| 项 | 值 |
|---|---|
| 日期 | 2026-12-11 |
| OS | macOS（darwin-arm64） |
| Node / pnpm | `v22.22.2` / `11.22.0` |
| dsh | `0.2.2-rc.2`（满足 `engines`） |
| live 安装版本 | `dsh-commander 0.3.30`（`~/.dsh/profiles/desktop`） |

live 已安装产物与本轮仓库重新 `build` 的产物 **SHA 完全一致**，即所有 harness/e2e 结果对应 live v0.3.30：

```text
e5f65b8e84ac01f0a33de1ea4665bc5e43019fdf42f42d0eb8e1ada82b20297a  lib/client.js
d08b19119d6ca193046a72190b9091104563598c013c980e26c097df84968c12  lib/window.js
d7d8756640b9fcb07a2f943f5fffa3989df612b42e5488706da68bc950b1c769  lib/host/index.js
```

> 说明：三个产物（host / client / window）与 live 安装包逐字节一致，可确认本轮验证的就是 live v0.3.30 的代码。

## 1. 命令与结果总表

| # | 验证 | 命令 | 结果 |
|---|---|---|---|
| 1 | 类型检查 | `pnpm --filter dsh-commander typecheck` | **PASS**（exit 0，无错误输出） |
| 2 | 单测 + 集成 | `pnpm --filter dsh-commander test` | **1070/1070 PASS**，0 fail（10.5s） |
| 3 | 构建 | `pnpm --filter dsh-commander build` | **PASS**（host + client + window，exit 0） |
| 4 | Client harness 全量 | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（28 个脚本 exit 0，`[harness] PASS`） |
| 5 | M2/M3 e2e | `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS**，0 FAIL，2 INFO（隔离真实 Host + stub 模型） |
| 6 | 关键路径 e2e | `node packages/dsh-commander/tests/e2e/handoff-e2e.mjs` | **48/48 PASS**，0 FAIL（隔离真实 Host） |

构建产物：

```text
lib/client.cjs  1.03 MB
[wrap-client] wrote lib/client.js (1029899 bytes)
lib/window.iife.js  1.02 MB
```

### 1.1 Client harness 全量（28 脚本）

关键脚本单独取计数（同一次构建产物）：

| 脚本 | 计数 | 覆盖 |
|---|---|---|
| `smoke.mjs` | **58/58 PASS** | loader/导出/四槽位/inject/SSR 球与设置页 |
| `interact.mjs` | **267/267 PASS** | 面板、看板、任务明细、**会话预览**、设置页、依赖轨等 |
| `injection-titles.mjs` | **9/9 PASS** | **注入预览标题桥**（指挥官来源改写、非指挥官不动、重渲染补写、卸载停止） |

全量运行结束行：

```text
[harness] PASS (smoke + board-card + board-density + board-motion + board-hover + board-drawer-input + board-dependency-gate + board-edge-label + board-keyword-hide + board-activity + interact + bubble + quick + counts + board-panel + attention + approval-reject + peek-actions + expired-click + transcript-scroll + message-images + dispatch-timeout + open-session-main + workspace-mention + injection-titles + window-ball + hover-trigger)
```

> 小注：汇总文案漏列 `settings-v4.mjs`（脚本清单共 28 个、实际都已执行且 exit 0）；仅汇总字符串问题，不影响结果。

### 1.2 m23-e2e（32/32）

```text
PASS M3 turn/end → 任务自动进待验收并带 reportPending（不等 report） —— status=review reportPending=true
PASS M3 commander_task_report → task review + acceptance≥1 + evidence_present —— status=review acceptance=1
PASS M3 report 成功后「待报」标记消失 —— reportPending=false
PASS M2 PATCH status 一律拒绝（400/409，走人专用路由） —— http=400 ...
PASS M2 archive（done→archived） / restore / cancel 全通过
汇总：32/32 PASS，0 FAIL，2 INFO
```

2 条 INFO 为隔离环境无法造的 `UNVERIFIED`（审批 pending、live 看板走查），由集成/人工走查覆盖，不是失败项。

## 2. 四项修复逐条对照证据

### 2.1 证据判定：只填 `{text, verify, derivedFromSeq}` → `evidenceGap` + `insufficient`；`evidence` 传数字 → `invalid_request`

复现脚本（/tmp，fake ctx + 内存 store，真实 `commander_task_report` 实现）：
`node /tmp/dshc-regression/evidence-repro.mts`

```text
=== A. 现场形态：只有 text/verify/derivedFromSeq（无 evidence） ===
tool result: {"taskId":"task_mxiuwuax069b2c","status":"review","evidenceState":"insufficient",
             "insufficient":["导出 CSV 可用","空数据提示正确"],...}
render     : Report organized: ... evidenceState=insufficient ... insufficient=2
             evidenceGap=item(s) without acceptance[].evidence; verify/derivedFromSeq do not count as evidence ...
stored     : [{"text":"导出 CSV 可用","verify":"点击导出并检查文件","state":"insufficient"},
              {"text":"空数据提示正确","verify":"空数据导出观察提示","state":"insufficient"}]

=== B. 同样两条，但每条补上 evidence ===
tool result: {...,"evidenceState":"complete"}
stored     : [{...,"evidence":"seq 9 tool/result: export.csv 3 行，exit 0","state":"evidence_present"},
              {...,"evidence":"seq 10 assistant: 提示「没有可导出的数据」","state":"evidence_present"}]

=== C. evidence 传数字（类型错误，应拒绝而非静默丢弃） ===
tool result: {"ok":false,"code":"invalid_request",
              "message":"acceptance[].evidence must be a string (put the concrete observed result there; verify is only the method)"}
stored     : []   ← 任务未被写入
```

对应单测（全量 test 内已跑）：`tests/unit/report-tool.test.ts`
`只填 text+verify+derivedFromSeq → 全部 insufficient`、`render 点名 acceptance[].evidence`、`evidence 非字符串 → invalid_request` 均 PASS。

**结论：PASS。** A 只给 `verify` 时返回 `evidenceState=insufficient` 且 render 带 `evidenceGap`；B 补 `evidence` 即 `complete`；C 数字 `evidence` 被拒为 `invalid_request`，不再静默丢字段。

### 2.2 注入预览标题：commander-* 卡片带「类型 · 任务标题」，非指挥官来源不变，40 码点截断

`injection-titles.mjs`（9/9）关键行：

```text
PASS bundle registers module
PASS injection title seat registered — commander-injection-title
PASS commander task-continue card retitled — 任务续派 · 优化登录重试
PASS command apply live (session reply) retitled — 工作会话回报 · 登录重试
PASS non-commander card untouched — 收到执行请求
PASS retitled card marked
PASS bridge restores title after a chat re-render — 任务续派 · 优化登录重试
PASS unmounted seat stops publishing — 收到执行请求
9/9 checks passed
```

40 码点截断（直接调用真实 `preview-title.ts`）：

```text
MAX = 40
input title code points = 46
card title = 任务续派 · 优化登录失败重试提示与超时退避策略在前端后端的完整联调与回归验证并补充监控告警…
subject code points = 40 | endsWith… = true
pure truncate = 优化登录失败重试提示与超时退避策略在前端后端的完整联调与回归验证并补充监控告警… | len = 40
```

对应单测：`tests/unit/preview-title.test.ts` 5/5 PASS（含 emoji 代理对不切半、空白压缩、短 id 回退）。

**结论：PASS。** 指挥官来源卡片标题被改写为「类型 · 任务标题」，非指挥官卡片保持原文；对象超 40 码点时保留 39 码点 + `…`；标题在投递时固化进 `source.previewTitle`。

### 2.3 任务卡会话预览：先弹只读弹层（复用官方 ChatView），弹层内「打开会话」才跳；Esc/遮罩/× 不跳转

`interact.mjs`（267/267）预览相关断言：

```text
PASS board card offers a preview-session action with a matching Chinese tooltip/aria label — {"label":"board.action.previewSession",...}
PASS board card preview retains the current-round primary session and does not jump yet — {"retainedSessions":[{"target":"sess_1","source":"commanderPreview"}],"openedSessions":[]}
PASS preview never falls back to an old-round assignment session — ["sess_1"]
PASS preview dialog opens from the card action
PASS preview dialog shows title, task/session context and the second-click action
PASS 「打开会话」is the second click: it releases preview and jumps to the real session — {"openedSessions":["sess_1"],"releasedSessions":["sess_1"]}
PASS closing the preview does not change board scroll position — 42
PASS Escape closes the preview without a second jump — ["sess_1"]
PASS backdrop click closes the preview
PASS top-right close closes the preview
PASS every preview reference is released (no leaked retained session) — {"retained":4,"released":4}
PASS preview never opens a historical session id — ["sess_1","sess_1","sess_1","sess_1"]
267/267 checks passed
```

复用官方渲染（不是另写简化版），源码链路：

- `src/client/SessionPreview.tsx:75-78`：`renderFactorySlot('conversation.content', {variant:'embedded',...}, {slots:{views:PreviewChatView}})`
- `src/client/SessionPreview.tsx:32`：`PreviewChatView` 只做 `renderSlot('conversation.session', { view: 'chat' })` → 官方 ChatView
- 构建产物 `lib/client.js` 中含 `conversation.content`（4 处）与 zh 文案 `会话预览` / `只读预览 · 打开会话后可继续对话`

**结论：PASS。** 点「预览会话」只 retain 一条独立来源（`commanderPreview`）的只读会话，`openedSessions` 为空；弹层内「打开会话」后才 `openSession('sess_1')`；Esc / 遮罩 / 右上 × 三条关闭通路都不跳转，且引用全部 release、看板滚动位置不变。

### 2.4 停止对账与 recover 守卫：running+会话停止 → review + reportPending；人工受阻空闲 recover→running 返回 precondition

复现脚本（/tmp，fake ctx + 内存 store）：`node /tmp/dshc-regression/reconcile-repro.mts`

```text
=== A. running + 会话已停止（未收到 turn/end） ===
reconcile outcome : {"outcome":"reviewed"}
task.status       : review
task.reportPending: {"since":100000,"sessionId":"s-work"}
task.timeline.tail: {"at":100000,"type":"report",
  "text":"工作会话已停止（未收到回合结束事件），自动进入待验收（待报告）","round":1,"actor":"host",
  "changes":[{"field":"status","before":"running","after":"review"}]}
sessionLink.status: idle

=== B. 人工受阻 + Agent idle：recoverTo=running ===
tool result       : {"ok":false,"code":"precondition",
  "message":"工作会话 's-work' 当前没有在跑的回合（Agent 状态 idle）；running 只表示工作会话已开始回合。请改用 recoverTo=review（需要验收项）或 recoverTo=proposed（仅第 1 轮），或取消后重新派发"}
task.status       : blocked /* 未被修改 */
task.version      : 1 /* 版本未变 */
```

对应单测文件单跑：

```text
ok 6 - recoverTo=running 在 Agent 空闲时拒绝，任务保持 blocked
ok 7 - recoverTo=running 在 Agent 正在跑时允许
ok 8 - recoverTo=running 在会话已不存在时拒绝
ok 11 - 会话不 live：running → review + reportPending，link idle，时间线注明未收到 turn/end
ok 12 - 会话 live 且 Agent 正在跑 / turn 未结束：不误推进
ok 13 - 会话 live 但 Agent 已 idle 且本轮 turn 已结束：补 review（recover 到 running 的死角）
ok 14 - live 但事件读不到：保守跳过
ok 15 - 宽限窗口内不推进（避免与 turn/start|turn/end 竞态）
ok 16 - queued 不在本兜底范围（没有 turn 可补 review）
ok 17 - 批量对账只推进已停止的卡，健康的卡保持 running
ok 18 - session/disposed 事件触发对账（延迟一拍）
# tests 18
# pass 18
# fail 0
```

m23-e2e 同时回归了正常 `turn/end → review + reportPending`；handoff-e2e 48/48 回归了机器 block 的 `recoverTo=running` 只改状态语义与依赖/交接路径。

**结论：PASS。** running 任务工作会话停止（且无 turn/end）会自动 `review` + `reportPending`、link 收敛 `idle`、时间线注明原因；人工受阻在 Agent idle 时 `recoverTo=running` 返回 `precondition` 且任务版本不变。

## 3. 失败项

无。

## 4. 边界与备注

- 未改任何实现代码（`git status` 仅有本轮生成的 `packages/dsh-commander/tests/artifacts/`，未跟踪）。
- 未写 live：e2e 使用一次性 `DSH_HOME` + 隔离 profile，只写 `tests/artifacts/`；harness 为 jsdom，无网络、无 live 会话。
- 未重启 DSH；live v0.3.30 保持运行，客户端产物 SHA 与仓库构建一致。
- 本轮用户手动停止工作会话的现场验证不在本报告命令范围内（属于 live 行为观察），不影响上述四项的隔离证据。
