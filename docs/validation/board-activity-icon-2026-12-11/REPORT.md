# 运行中卡片：已完成 tool 仍转圈（2026-12-11）

## 1. 现象

运行中卡片展开「本轮工具轨迹」后，多行已完成的工具仍显示转圈（running），没有切换成打勾，耗时看起来也不冻结。用户实测截图里 5 行 read/bash 全部转圈。

## 2. 根因（不是 icon 映射写错）

- **Client 映射是对的**：折叠行与展开列表都用 Host 的 `activity.current` / `activity.recent[*].status`
  （`src/client/BoardActivity.tsx` 的 `ToolStatusIcon`），状态为 `done` 即渲染勾。harness 里把同一份数据
  标成 `done` 时能打出勾；用 `store.notify` 模拟 `task.updated` 把一行从 running 改成 done，icon 会立即切换。
- **真正的问题在 Host 的结果配对**：`src/host/query/tool-activity.ts` 的 `applyToolResult` 只读
  `tool/result.data.callId`。但 DSH 真实事件把 id 放在
  `tool/result.data.message.toolCallId`（兜底 `data.message.source.callId`），顶层没有 `data.callId`。
  - 抽检本机 25 个会话、2684 条 `tool/result`：**0 条**带顶层 `data.callId`，**2684 条**都带
    `message.toolCallId` / `message.source.callId`。
  - 解析不到 id 时，代码只在「恰好一条工具仍在 running」时兜底配对；并行批次 ≥2 条时直接丢弃结果。
    一旦出现一次并行批次，后续每个结果都会看到 ≥2 条 running，于是**整轮所有工具永远停在 running**，
    直到 `turn/end` 才被标成 error。
- 该缺陷从 `92fa219` 引入活动块时就存在；`6ff9f02` 把状态文字换成 icon 后，转子变得更显眼，用户因此
  把它当成 icon 化那轮的回归。**icon 组件、展开列表、状态派生都没有走旧分支/重置。**

## 3. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/query/tool-activity.ts` | 新增 `toolResultCallId()`：按 `data.callId` → `data.toolCallId` → `data.message.toolCallId` → `data.message.source.callId` 取 id；`applyToolResult` 改用它。兜底逻辑（无 id 时仅唯一 running 才配对）保持不变。 |
| `packages/dsh-commander/tests/unit/task-activity.test.ts` | 新增真实事件形状的折叠单测（并行两条按嵌套 id 配对、仅 `source.callId`、旧顶层 `data.callId` 兼容）与 tracker 增量单测。 |
| `packages/dsh-commander/tests/client/harness/board-activity-shot.mjs` | 新增展开列表断言：已完成行 icon 必须是 `done`、必须渲染勾、不得渲染转圈 glyph；进行中行必须是转圈；running→done 的 `task.updated` 到达后 icon 立即切换、耗时冻结。 |
| `packages/dsh-commander/tests/client/harness/README.md` | 同步 harness 覆盖说明。 |
| `docs/architecture/board-card-activity-contract-patch.md` | 订正 `tool/result` 的 callId 真实位置与配对失败口径。 |

未改：状态机/任务数据/派发/路由/SSE 事件名；未改折叠行与展开列表的 icon 映射、间距 6px、新 tool 滑入、
会话停止文字 + error icon、完成态耗时冻结等既有行为。

## 4. 验证

```bash
pnpm --filter dsh-commander typecheck          # 通过
pnpm --filter dsh-commander test               # 998 tests, 998 pass
pnpm --filter dsh-commander build              # host + client + window 通过
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs   # 27 脚本全 PASS
```

真实会话回放（用修复后的 `applyToolResult` 重放本机会话日志）：

| 会话 | tool/call | tool/result | 配对失败 | 最大并发 |
|---|---|---|---|---|
| `session-32b30235…` | 335 | 335 | 修复前 270 → **修复后 0** | 2 |
| `session-efa9f797…` | 122 | 122 | **0** | 2 |
| `session-27e8f229…` | 99 | 99 | **0** | 2 |
| `session-7be8d48d…` | 324 | 324 | **0** | 1 |

截图（harness 真实 `lib/client.js` + 真实 CSS，无头 Chrome）：`running-expanded.png`——
write 为进行中转圈，bash/edit/read/grep 已完成均为勾。

## 5. 人工验证步骤（重装/重启后）

1. 在指挥官里派发一个任务（或使用已在运行的任务），让工作会话连续调用 ≥2 次工具（并行或连续都行）。
2. 在运行中卡片点击活动块那一行，展开「本轮工具轨迹」。
3. 等某一行工具完成：该行左侧应从转圈变为勾，右侧耗时固定不再增长；下一行仍在执行时保持转圈。
4. 若会话被停止：折叠行保留文字 + error icon，展开行失败工具为叉。

## 6. 发版与安装

本报告记录发版前的根因与验证。随后已按发布流程发版 v0.3.27、安装到 Desktop profile，并做了安装后真机验证；完整记录见
[`docs/validation/release-v0.3.27-2026-12-11/REPORT.md`](../release-v0.3.27-2026-12-11/REPORT.md)。

按既定规则未自动重启 live；Host 改动需要用户重装 + 重启后才能生效。
