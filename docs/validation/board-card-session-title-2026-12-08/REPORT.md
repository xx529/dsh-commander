# 会话行标题回退修复 · 实现验证

> 日期：2026-12-08 · 任务 task_mxe3fe5z926dcf
> 范围：只改标题快照派生与卡片会话行显示；不改任务状态机 / 派发 / 存储结构 / 高亮 / 依赖连线 / 布局。

![三态截图](shots/session-title-states-contact-sheet.png)

## 1. 三态语义

| 状态 | 条件 | 卡片显示 | tooltip |
|---|---|---|---|
| `ready` | 有 `primarySessionId` 且 title 非空 | 会话标题 | `board.card.sessionNameHint` / 同会话 `sessionGroupHint` |
| `pending` | 有 sid，但快照没读到标题，且会话存在/暂不能证明缺失 | **标题加载中**（`data-session-title-state='pending'`） | `sessionTitlePendingHint`，带完整 session ID |
| `missing` | 有 sid，标题读不到，且会话确认不存在/已删除 | `#` + session ID 末四位 | `sessionMissingHint`，带 `#短ID` + 完整 session ID |
| 无 sid | `primarySessionId` 为空 | 未绑定会话 | `noSession` |

## 2. Host 改动

- `TaskView` 新增 `primarySessionTitleState: 'ready' | 'pending' | 'missing'`（无 sid 时不带该字段）。
- `buildTaskView` 在同一 sid 有 title 时强制 `ready`；否则使用 snapshot 传入的 state。
- `resolveSessionTitles` 现在返回 `{ titles, states, retryIds }`：
  - 收集 `seen`（快照中出现的会话，哪怕 title 为空）和 `skipped`（coldLimit 跳过的 ID）；
  - cacheOnly 快照中，未读到的 sid 一律 `pending`，不误报 `missing`；
  - board 冷读后，对「尝试过但没读到」的 ID 做一次 `listSessions()` 存在性判断：存在→pending，不存在→missing；
  - coldLimit 跳过的 ID 也加入 `retryIds`；所有 pending ID 交给 60s 后台补读；
  - 后台补读完成后调用 `onTitlesWarmed`，主动广播一次新 snapshot；`suppressTitleWarm` 防止广播回调递归安排补读。
- `snapshotOf` 在 `surface=board` 时挂 `onTitlesWarmed`；补读完成后 `sse.broadcast('snapshot', …)`，无需用户重新打开看板。
- 真实文件：
  - `src/host/api/state.ts:29,42-46,176-190,220-350`
  - `src/host/api/routes/handlers.ts:27-55,409`

## 3. Client 改动

- `BoardPage.tsx`：
  - `pending` 显示 `board.card.sessionTitlePending`（「标题加载中」），不再显示短 ID 当最终名；
  - `missing` 保持 `#last4`；
  - `ready` 显示 title；
  - 三态 tooltip 分别走 pending hint / missing hint / 原有 name/group hint；
  - 文本节点带 `data-session-title-state`，样式对 pending 降权（`.78`）。
- `applySnapshot`：
  - 同一 `primarySessionId` 的快照若暂时没有 title/state，保留已有 title/ready；
  - 换 sid 才丢弃旧标题；
  - 这满足「cacheOnly 快照不把已有标题覆盖成无」，避免普通 refresh 打断 board 冷读后标题回退。
- 新增 locale：`sessionTitlePending`、`sessionTitlePendingHint`、`sessionMissingHint`（zh/en）。
- 真实文件：
  - `src/client/BoardPage.tsx:325-327,647-659,753-759`
  - `src/client/state.ts:136-161`
  - `src/client/types.ts:257-283`
  - `src/client/locales.ts:449-451,1394-1396`
  - `src/client/styles.ts:723`

## 4. 截图

| 文件 | 内容 |
|---|---|
| `shots/board-session-title-states.png` | 三张卡同屏（missing / pending / ready） |
| `shots/session-ready.png` | ready：直接显示标题 |
| `shots/session-pending.png` | pending：显示「标题加载中」 |
| `shots/session-missing.png` | missing：显示 `#9d3a` |
| `shots/session-title-states-contact-sheet.png` | 三态带标签接触表 |

> 截图由真实 `lib/client.js` + 生产 `STYLES` 渲染；卡片高度 121px，三态不改变布局。

## 5. 单测 / 检查

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **869/869 PASS** |
| `pnpm --filter dsh-commander build` | PASS |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`, `failed:[]`, 856,438 B |
| `harness/interact.mjs` | **256/256** |
| `harness/board-panel.mjs` | **56/56** |
| `harness/board-card.mjs` | **13/13** |
| `harness/board-motion.mjs` | **28/28** |

新增测试覆盖：

- `tests/integration/m2-board.test.ts`：ready / pending / missing；coldLimit 25 个会话时第 25 个 pending + `titleSkipped`；
- `tests/client/state.test.ts`：cacheOnly snapshot 不降级同 sid 的 ready 标题，换 sid 丢弃旧标题；
- `tests/unit/session-title-warm.test.ts`：coldLimit/失败补读重试 + `onWarmed` 回调；
- `tests/client/harness/interact.mjs`：三态 DOM 文本/tooltip/data 属性；
- `tests/client/harness/board-a2-shot.mjs`：三态截图夹具。

## 6. 已知边界

- `missing` 的存在性判断依赖 `sessionQuery.listSessions()`；拿不到全量列表时保守按 `pending`，不会误报 missing。
- 已有会话但永远没有 title 的情况会保持 `pending` 并继续补读；不会退回短 ID，避免再次误导。
- pending 的文案是「标题加载中」，不是最终名；后台补读成功后通过 snapshot 推送自动变为标题。
- 未改任务状态机、派发、存储、布局、高亮或依赖线。
