# 派发确认卡：attach 目标行去掉「附加会话」（2026-12-03）

> 任务：`task_mx6v6iuqa1291c`（用户实机反馈：0.2.20 确认卡里 attach 候选行与目标行都带「附加会话」，要求不显示）。
> 边界：只改 client 展示层；不动确认流程、候选排序与 Host 逻辑。

## 1. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/attention.ts` | `dispatchTargetLabel` 的 attach 分支由 `工作区 · 附加会话 · 标题` 改为 `工作区 · 标题`；标题缺失/空白时仍回退 `未命名会话`。new 分支不变（`工作区 · 新会话`，只出现一次）。 |
| `packages/dsh-commander/src/client/BubbleAttention.tsx` | 展开卡 `dispatchBody` 的目标行同样改走 `dispatchTargetLabel`，避免另写一份「工作区 / 附加会话」；主标题仍为任务标题。 |
| `packages/dsh-commander/tests/client/attention.test.ts` | 更新 attach 期望值，并新增「attach 不含附加会话」「new 只出现一次新会话」两条断言。 |
| `packages/dsh-commander/tests/client/harness/attention.mjs` | 目标行断言改为 `dsh-commander · 派发目标会话`；新增 attach 候选行断言；卡片打开 picker 前断言不含「附加会话」。picker 的「附加会话」选项与 Host 语义保持不变。 |

- 目标行（`.dshcn-attn-b-target-line`）与候选行（`.dshcn-attn-b-candidate`）共用同一函数，统一生效。
- `copy.modeAttach` 仍保留在 i18n 词典与「自定义目标」下拉里（那是模式选择，不是目标描述），未删 key。
- 无 Host、存储、路由、派发决策改动；`git status` 只有上述 4 个文件。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **691/691 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window 均重建，`lib/client.js`、`lib/window.js` 已更新） |
| `node packages/dsh-commander/tests/client/harness/attention.mjs` | **64/64 PASS**（原 63 条 + 新增 attach 断言） |
| `node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（smoke/interact/bubble/quick/counts/board-panel/attention/approval-reject/peek-actions/expired-click/transcript-scroll/message-images/dispatch-timeout/open-session-main 全通过） |

harness 关键输出：

```text
PASS dispatch target line shows workspace + attach session title without 附加会话 — dsh-commander · 派发目标会话
PASS attach candidate label is workspace + session title without 附加会话 — dsh-commander · 派发目标会话82%
PASS dispatch card shows workspace/session title and no 附加会话 before the picker opens
PASS new-mode candidate label is workspace + a single 新会话 — 支付服务 · 新会话45%
```

## 3. 自测截图

![attach 目标行与候选行不再出现「附加会话」](dispatch-attach-label.png)

- 来源：用 `lib/window.js`（本次构建）在 jsdom 里挂载真实确认卡，把卡片 DOM 与注入样式序列化为静态页，再由无头 Chrome 渲染截图；**不是 live 截图**。
- 可见：卡头上下文、目标行均为 `dsh-commander · 派发目标会话`；attach 候选行同为 `dsh-commander · 派发目标会话`；new 候选行为 `支付服务 · 新会话`（仍只一次「新会话」）；「附加会话」只存在于展开后的「自定义目标」下拉（模式选择）。
- 画布尺寸加高以完整展示卡片；卡片本体宽度仍为 peek 的 336px。

## 4. 生效方式

- 本次只改了 client 半的已有文件并重建；live 安装副本
  `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` 仍是 0.2.20 快照，**需重新安装新版本并由用户手动重启**后才会生效（不在本任务边界内，未动 live、未重启）。
- 重启后走查：触发 attach 派发确认 → 目标行/候选行为 `工作区 · 会话标题`、看不到「附加会话」；new 模式仍只有一次「新会话」；展开确认卡的目标行一致。
