# 待验收卡「定位回报」提示重复修复（2026-12-26 · v0.5.15）

> 依据：用户截图与反馈「这个提示之前不是修了不需要，只保留下面那个吗，为什么还会出现」。
> 范围：只改 Client `src/client/round-locate.ts`（不改 Host、状态机、审批、API/SSE/DDL/DSH 宿主）。

## 1. 现象

- v0.5.13 截图（590×1042）：点「第 1 轮」文本后，同一操作同时出现：
  - 主对话区顶部说明条（红框）：「第 1 轮回报当前不在已加载的会话消息中：请先在对话里加载更早消息（不会伪造回报）。」
  - 底部 toast：「未能定位第 1 轮会话消息（不会伪造回报）」。

## 2. 根因

- `round-locate.ts` 有 4 个会失败/降级的路径：
  1. `target === undefined`（无任何锚点）→ 已在 v0.5.9（commit `31983c1`）改成只 toast；
  2. **`node === null` 且曾切面板/加载更早消息（锚点存在但消息不在已加载窗口 / 有界加载后仍找不到）** → 仍 `showLocateNote(reason) + showLocateToast(...)`；
  3. `degraded`（无回报轮 → 同轮续派锚点找到）→ 仍 note + toast；
  4. `layout-preserved`（窄屏未显示会话面板）→ 仍 note + toast。
- 用户截图正是路径 2。**不是后来改动带回来，而是 v0.5.9 只删了 no-anchor 一条分支的 `showLocateNote`**，其它分支原样保留；顶层注释/契约 §5 也明确写着「这些分支的 showLocateNote/showLocateToast 未改」。
- v0.5.13 的卡片视觉统一（task_my30jy0e1c01fe）没有改 `round-locate.ts`（git log：该文件仅 `775b088` → `4c3abf2` → `31983c1` 三次提交）。

## 3. 修复

只改 [round-locate.ts](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/round-locate.ts)：

- 删除 `showLocateNote`、`noteEl`、`noteTimer`、`NOTE_MS`；不再创建 `data-role="round-locate-note"` / `.dshc-round-locate-note`。`clearRoundLocateOverlays` 只清 toast。
- 所有分支只调用一次 `showLocateToast`（底部 `data-role="round-locate-toast"`，role=status aria-live=polite），**全次操作最多 1 条提示**：

| 分支 | 修复后唯一 toast 文案 |
|---|---|
| 锚点存在但消息不在已加载窗口（截图路径） | `未能定位第 N 轮会话消息：请先在对话里加载更早消息（不会伪造回报）` |
| 同上但目标是同轮续派降级锚点 | `未能定位第 N 轮续派记录：请先在对话里加载更早消息（不会伪造回报）` |
| 无回报轮 → 已定位同轮续派记录 | `第 N 轮没有回报：已定位到同轮续派记录（标题）；不会伪造回报` |
| 窄屏（<768）未显示会话面板（布局保护） | `当前未显示会话面板；为保持当前布局未自动切换，请先打开会话面板（第 N 轮未定位）` |
| 无任何锚点（v0.5.9） | `第 N 轮没有可定位的回报锚点（不会伪造回报）` |
| 成功定位回报 | `已定位第 N 轮回报（标题）` |

- **必要指引未丢**：原顶部说明条里的「请先在对话里加载更早消息」已并入截图路径的 toast；窄屏布局保护分支的「请先打开会话面板」也保留在 toast 中。仍不调用 selectPanel、不收起左右栏、不滚动、不伪造回报。
- 需要用户确认的点：窄屏未显示会话面板分支需要用户先打开会话面板；按「统一只留 toast」本轮也删除了该路径的顶部说明条，把指引保留在 toast。如希望此路径例外保留顶部说明条，请告知（本轮未擅自保留双提示）。
- 未改高亮/滚动/锚点查找/布局保护逻辑，未改宿主。

## 4. 验证

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **1283/1283 PASS** |
| `pnpm --filter dsh-commander build` | PASS |
| `verify-bundle` | PASS |
| `board-round-switch.mjs` | **50/50 PASS** |
| 全量 client harness | PASS |
| `m23-e2e` | **32/32 PASS**，0 FAIL，2 INFO |

- harness 更新：
  - 无回报降级分支断言改为「仅 1 条 toast（含没有回报/续派记录/不会伪造回报），无 `.dshc-round-locate-note`」；
  - 窄屏布局保护分支断言改为「仅 1 条 toast（含请先打开会话面板），无顶部说明条，不调用 selectPanel，布局快照不变」；
  - **新增截图分支回归**：移除全部 `[data-chat-node-key]`、保留 `[data-chat-flow]`，点当前轮文本 → 有界等待/加载后仍找不到 → 断言仅 1 条 toast（`未能定位第 5 轮会话消息：请先在对话里加载更早消息（不会伪造回报）`）、`document.querySelectorAll('.dshc-round-locate-note').length === 0`、`document.querySelectorAll('.dshc-round-locate-toast').length === 1`、不滚动、不调用 showConversation；
  - 既有 no-anchor/成功定位/布局快照/继续派发 composer 断言全部保留通过。
- 修复后截图（jsdom 真实 bundle → Chrome 1440×900）：[after-not-found-toast.png](/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/round-locate-toast-only-2026-12-26/assets/after-not-found-toast.png)，画面只有底部 toast「未能定位第 5 轮会话消息：请先在对话里加载更早消息（不会伪造回报）」，无顶部说明条。

## 5. 发布与安装

（发布后补：commit / tag / Release 资产 SHA / desktop profile 安装状态 / 生效方式。）

## 6. 证据

`evidence/typecheck.log`、`test.log`、`build.log`、`verify-bundle.json`、`board-round-switch.log`、`harness.log`、`m23-e2e.log`。
