# 任务卡「跳转对话」→ 先弹会话预览（2026-12-11）

任务：`task_mxifhnk94663dd`（`改：任务卡「跳转对话」先弹会话预览再跳转`）
范围：只改 `dsh-commander` 任务板卡片按钮与新增预览弹层；不改会话数据/状态，不改看板其它列与卡片排版。

## 1. 结论

| 验收项 | 结果 | 证据 |
|---|---|---|
| 点卡片外链按钮 → 先弹该任务**当前轮主会话**的预览，不再直接跳转 | PASS | 真实隔离 Host + 真实 DSH Web：`after-preview-dialog*.png`；`cardInfo.label=预览会话` |
| 预览内容与正常对话使用同一套渲染（气泡/工具卡/折叠/图片文件卡/滚动） | PASS | 复用官方 `conversation.content` Factory → `conversation.session` → Chat；见 §3 |
| 弹层内「打开会话」才真正跳转；原直接跳转变为二次点击 | PASS | `after-jump.png`（主区打开 `M1 e2e 派发标题` 会话）；`interact.mjs` 断言预览打开时 `openedSessions` 为空，点击弹层「打开会话」后才出现 |
| Esc / 点遮罩 / 右上角关闭均可用，关闭后不改任务卡状态、不改看板滚动位置 | PASS | `close-result.json` 11/11 PASS：三个关闭通路均关闭弹层，卡片仍为 `running`，看板 `scrollTop` 不变 |
| 多轮任务显示当前轮主会话，不打开旧轮 | PASS | 代码只读 `task.primarySessionId`；harness 给旧轮 `assignments:['sess_old_round']`，实际 retain 仅 `sess_1` |
| 卡片按钮 tooltip / aria 名称同步更新 | PASS | `before-after-card.png`；`before=打开会话` / `after=预览会话` |
| 弹层默认只读（无输入框） | PASS | 真实预览无 `textarea`，底部显示「只读预览 · 打开会话后可继续对话」 |
| 默认不记忆上次滚动位置，从最新消息开始 | PASS | 打开后 `scrollTop=1486 / scrollHeight=2186 / clientHeight=700`（贴底）；顶部截图是为对照而手动滚到 0 |
| 同排其它按钮未改（暂停/取消/验收等） | PASS | 仅 `open-session` 的 label 与 onClick 改动；`board.action.*` 其它 key 未动 |

## 2. 改前 / 改后

| 改前（HEAD 预构建 bundle + 同一夹具） | 改后（当前 bundle + 同一夹具） |
|---|---|
| ![改前卡片](before-card.png) | ![改后卡片](after-card.png) |
| tooltip / aria：`打开会话`，点击直接跳转 | tooltip / aria：`预览会话`，点击先弹预览 |

并排对照：[before-after-card.png](before-after-card.png)

真实隔离 Host（不是 live 用户数据）的完整流程：

1. 看板与卡片：[after-board.png](after-board.png)
2. 预览弹层（顶部，含用户气泡）：[after-preview-dialog-top.png](after-preview-dialog-top.png)
3. 预览弹层（贴底，含长回复、上下文注入卡、只读提示、footer）：[after-preview-dialog.png](after-preview-dialog.png)
4. 点弹层内「打开会话」后：主区切到实际会话，官方 composer 恢复：[after-jump.png](after-jump.png)

## 3. 渲染复用方式（不是另写简化版）

链路：

```
shell.overlay(commander.session-preview)
  └─ SessionProvider(session = sessions.retain(sessionId, {source:'commanderPreview'}))
      └─ commander.preview.body（session scope）
          └─ renderFactorySlot('conversation.content', {variant:'embedded', phase:'active', hero:false},
                               { slots: { views: PreviewChatView } })
              └─ conversation.session {view:'chat'}
                  └─ conversation.view → 官方 ChatView
                      └─ ChatFlow / ChatNodeSeat → 消息、工具卡、折叠、图片/文件卡、滚动
```

- **没有复制 Chat/ChatFlow/工具卡/图片卡**。弹层正文由 DSH 官方 `conversation.content` Factory 渲染；`PreviewChatView` 只有 2 行，作用是固定 `view:'chat'`（与 DSH 自带 subagent 右侧栏会话的实现同构：`renderSlot('conversation.session', { view: 'chat' })`）。
- `SessionProvider` 使用一条**独立来源**的 `SessionReference`（`source:'commanderPreview'`，不是 `mainView`），预览关闭立即 `release()`；不进入主会话选中态，也不写入任何数据。
- 只读输入：在官方 `conversation.composer` 链上注册一个 `priority:-100` 的选举项，`select` 只在「当前预览目标」命中时返回非 null；链的 `overlay:true` 语义会隐藏官方 composer fallback，渲染一行只读提示。其它会话 `select` 返回 null，不参与；若同一会话同时还开在右侧栏，预览期间该会话的 composer 也会被只读选举覆盖，关闭后随下一次渲染恢复（见 §6 边界）。
- 滚动：预览正文由官方 ChatView 自己的 `[data-conversation-scroll]` 承担；预览挂载后首帧 + 400ms 各滚到最新一条，避免复用 ChatView 按 session 共享的旧滚动位置。

代码位置：

| 文件 | 作用 |
|---|---|
| `packages/dsh-commander/src/client/session-preview.ts` | 只读 SessionReference 生命周期、当前目标、二次跳转、composer 选举 |
| `packages/dsh-commander/src/client/SessionPreview.tsx` | Modal 外壳、SessionProvider、官方 Factory 宿主、只读 composer |
| `packages/dsh-commander/src/client/index.tsx` | overlay/body/composer 槽位注册；把 `preview.open` 注入看板与侧栏卡片 |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 卡片按钮改为「预览会话」，当前轮 `primarySessionId`，预览不可用时退回直接跳转 |
| `packages/dsh-commander/src/client/BoardCardEntry.tsx` | 侧栏页签内的 BoardPage 同样获得预览入口 |
| `packages/dsh-commander/src/client/locales.ts` | `board.action.previewSession`、`board.preview.*` zh/en |
| `packages/dsh-commander/src/client/styles.ts` | 弹层尺寸、正文高度、只读提示 |
| `packages/dsh-commander/src/client/primitives.d.ts` / `types.ts` | 官方 `Modal`/`Button` 面与 sessions/SessionReference 最小类型 |

## 4. 关键回归证据

`close-result.json`（真实隔离 Host + 真实 DSH Web + 无头 Chrome）：

- 打开预览后，按 Esc → 弹层关闭，卡片仍 `data-status="running"`，看板 `scrollTop` 不变；再次打开成功。
- 点遮罩（坐标 8,8）→ 弹层关闭，卡片/滚动不变。
- 右上角关闭（aria-label「关闭」）→ 弹层关闭，卡片/滚动不变。
- 点卡片其它区域 → 仍打开任务详情（`.dshc-dm`），且不出现预览弹层。
- `retainedSessions` 全部为 `sess_1`（当前轮主会话），没有 `sess_old_round`（fixture 中故意写入的旧轮 `assignments`）。

## 5. 复跑

```bash
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build

DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
```

本轮结果：

- `typecheck`：exit 0。
- `test`：**1070/1070 pass**（其中新增 `tests/client/session-preview.test.ts` 7 条；其余为工作区现有测试）。
- `build`：PASS（`lib/client.js` 1,029,899 B / sha256 `e5f65b8e…`；`lib/window.js` 1,018,404 B / sha256 `d08b1911…`）。
- 全量 client harness：**PASS**（`smoke.mjs` 58/58、`interact.mjs` 267/267，27 个脚本全 PASS）。
- 真实隔离 Host：预览打开、「打开会话」跳转、Esc/遮罩/右上角关闭、卡片详情回归，`close-result.json` 11/11 PASS（截图见上）。

## 6. 边界与说明

- 本轮按任务卡的**默认口径**实现：只读预览、不记忆滚动、只改这一个按钮；未改同排暂停/取消等按钮。
- 同会话并发挂载：`conversation.composer` 链按 sessionId 选举，若同一工作会话同时在右侧栏打开，预览期间它的输入区也会显示只读提示；关闭预览后随下一次渲染恢复。任务卡主流程（看板主区）不受影响。
- 预览依赖 DSH 的 `conversation.content` Factory 与 `SessionProvider`。若某个更旧的 DSH 运行时缺少该 Factory/SessionProvider，弹层会显示「当前 DSH 版本不支持会话预览」；卡片按钮在 `sessions` 服务缺席时退回原来的直接跳转，不会把入口做死。
- 预览使用独立 `commanderPreview` source retain 会话，不冒充 mainView；不写任务/会话数据，仅可能更新 DSH 自身的会话加载缓存（与在侧栏打开会话相同）。
- 截图来自**隔离 `DSH_HOME`**（stub 模型 + 一个 M1 e2e 任务），不是用户 live 数据；live 安装与重启由用户执行。
- 工作区当前有其它任务的未提交改动；本报告只描述本任务的改动文件，验证使用当时工作区的完整构建。
