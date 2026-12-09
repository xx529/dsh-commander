# 修复：外壳浮球悬停不弹输入框、审批/提问/派发确认卡不出现

- 任务：`task_mxfvs6h4177b8f`
- 日期：2026-12-09
- 版本：v0.3.18
- 范围：只改原生壳未打开态交互与卡片呈现；任务状态机、依赖档位、看板/抽屉/待报徽标未改。

## 1. 结论

用户前提（浮球没点开、对话框与看板都收起）下，两件事都已修好：

1. **悬停 120ms 即弹出输入框**，可直接输入、Enter 提交；有审批/提问/派发卡时同样可用。
2. **审批/提问/派发确认三类卡在未打开状态直接以浮层出现**，不依赖面板打开；处理完卡片消失、气泡窗收起，之后新卡仍能再次出现。

原生壳（`dsh-commander-shell` 浮窗进程）**参与**这两条链路。改完后必须**重启 DSH**（或至少重启壳进程）；只硬刷新 DSH 页面不够。

## 2. 根因（代码位置 + 复现路径）

### 2.1 悬停不出输入框

- 原生 watcher 的自动唤起阈值是 **800ms**：`packages/dsh-commander/native/tauri/src/main.rs:675`。鼠标从球上经过通常不到 800ms，页面还没收到 `commander:quick-input` 就离开了。
- `show_quick_input` 在 `bubble_mode == "card"` 时**直接 return**（旧实现），有卡时悬停永远不会弹输入框：原 `main.rs:677-682`。
- 球窗本身没有客户端侧兜底：`onBallHover` 只用来加 `is-hover` 样式，没有主动调用 `set_quick_input`；原生 watcher 一旦没触发/被挡住就没有第二条路。
- 还有一个竞态：状态气泡的 150ms 退场结束时才调用 `set_bubble(false)`；如果这期间 `show_quick_input` 已经显示输入框，旧退场仍可能把窗口隐藏（见 2.2 同一根因）。

修复：

- `main.rs:57` 新增 `QUICK_HOVER_MS = 120`，`main.rs:675` 使用它；120ms 只用于过滤快速划过。
- `main.rs:693` 的 `show_quick_input` 删除 `card` 态阻断；有卡时输入框作为同一气泡窗的 dock 共存。
- `main.rs:125,702` 新增 `quick_pending`：气泡页还没 ready 时收到悬停，ready 后补弹，不静默丢意图。
- `WindowApp.tsx:176-181,266-271` 增加客户端兜底：原生 `commander:ball-hover` 或 DOM `pointerover` 后 **140ms** 主动调 `set_quick_input(true)`；面板已展开/拖动中不触发。原生重复调用是幂等的。

### 2.2 三类卡不出现

**不是**“未打开时没渲染卡片”：`BubbleApp` 本来就会在 `attentionCount > 0` 时渲染三张卡（`attention.mjs` 66/66 可证），也不依赖看板打开。真正的问题是窗口被一条在途的“隐藏”指令盖掉：

- 状态气泡退场走 `hideShell()`：`BubbleApp.tsx:759`。它先播 150ms 退场，动画结束才 `set_bubble(false)`。
- 卡片到达时 `set_bubble_stack` 已经把同一气泡窗显示出来并调好高度；但之前那次 `hideShell` 的 `finish` 没有失效，150ms 后仍执行 `set_bubble(false)`，把卡片窗口隐藏。用户不点开面板就看不到，点开后看到的是面板窗口里的另一份卡片。
- `hideShell` 还依赖 WAAPI `finished` 结算；窗口失焦/被遮挡时可能永不结算（`closeQuick` 早就为同一个原因加了 350ms 兜底，`hideShell` 没加）。

修复：

- `BubbleApp.tsx:639`：卡片出现时 `hideToken.current += 1`，取消任何在途退场。
- `BubbleApp.tsx:740,748,978`：收到 quick 打开、面板收起、切换到输入框时同样取消在途退场。
- `BubbleApp.tsx:759-785`：`hideShell` 增加 350ms 超时兜底，保证 `set_bubble(false)` 一定会发。
- `BubbleApp.tsx:625-633`：卡片处理完/气泡退场后没有内容时主动 `set_bubble(false)`，不再留一个透明空窗。

### 2.3 首屏漏拉后没有第二次机会

- 旧 `BubbleApp` / `WindowApp` 在挂载时只 `fetch` 一次 `/commander/native/approvals`、`/questions`；失败或早于 Host 就绪就再也不拉。SSE 只覆盖“之后发生”的事件，已存在但漏掉的卡不会回来。
- 修复：新增 `src/client/native-attention.ts`
  - `fetchNativeAttention`（`:46`）一次拉两个列表；
  - `startNativeAttentionSync`（`:94`）立即拉 + 失败按 0.5s/1.5s/3s 重试 + 成功后每 5s 对账；
  - 悬停浮球、面板收起、窗口重新可见时 `sync()` 立即重拉；
  - `reconcileAttention`（`:31`）只读合并：接口返回覆盖同 id，请求在途期间 SSE 新推的卡保留，不误删。
- `BubbleApp.tsx:461-497`、`WindowApp.tsx:241-262` 接入；球角标与面板待处理抽屉因此也能补回。

### 2.4 已排除的方向

- **不是只在展开尺寸才挂载输入框**：输入框和卡片都在 `role=bubble` 的独立气泡窗，尺寸由 Rust `set_bubble_stack`/`set_bubble_height` 调整。
- **不是审批/提问依赖看板打开才拉数据**：独立端点 + SSE；`attention.mjs` 在未打开面板的情况下完成 3 张卡处理。
- **不是 z 层级/点击穿透**：气泡窗 `always_on_top`；status 态 click-through，卡/输入态 `set_ignore_cursor_events(false)`。修复未改层级。
- **不是焦点抢占导致卡看不到**：`set_bubble_stack` 不调用 `set_focus`；只有输入框为了打字才聚焦。

## 3. 交互细节

| 场景 | 行为 |
|---|---|
| 悬停浮球（未打开） | 120ms（原生）/ 140ms（客户端兜底）后弹出输入框；取消在途退场；输入框自动聚焦 |
| 有卡时悬停 | 卡片保留，输入框以同一窗口底部 dock 出现；不再被 `card` 态阻断 |
| 输入提交 | Enter 提交；提交成功后输入框关闭；空输入不再重复发送 |
| Esc | 输入框：关闭；多卡：只收起展开态，不取消请求；面板：继续走原 ESC 收起 |
| 失焦/点外部 | 输入框为空：自动收起；**有内容：保留**，避免误点丢字；卡片不因失焦消失（仍待处理） |
| 卡片出现时抢焦点 | 不抢；`set_bubble_stack` 不 `set_focus`。输入框需要键盘输入，打开时会 `set_focus` |
| 多屏/缩放 | 悬停判定用 AppKit 屏幕 point 坐标（`point_in_ball`），支持负坐标副屏；新增 Rust 单测覆盖；气泡定位按当前显示器 clamp，scale 由 AppKit 处理 |
| 处理完卡 | 卡片移除，全部清空后 `set_bubble_mode('status')` 并隐藏空窗；之后新审批仍可在未打开态再次出现 |

## 4. 验证

### 4.1 真实原生壳 E2E（真实 shell + 真实 `lib/window.js` + 假 Host）

脚本：`tools/dev/native-hover-attention-e2e.mjs`（隔离 `DSH_COMMANDER_STATE_DIR`，不碰 live 数据；测试壳用 `Ctrl+Alt+Space`，球挪到左下角）。

```text
9/9 checks passed
PASS native ball window is up
PASS ball moved to the left-bottom corner via ready.entry_pos
PASS pending approval shows the card window without opening the ball — 336×237
PASS card window used set_bubble_stack
PASS resolving the approval removes the card and hides the bubble window
PASS hovering the closed ball opens the quick input — 336×76
PASS hover input accepts typing and Enter submits to the host — {"text":"hover-e2e",...}
PASS no page error was reported
PASS a new approval can still surface after the previous one was handled
```

截图（窗口级，未打开状态）：

- [待审批卡直接出现](shots/01-pending-card.png)
- [悬停浮球出现输入框](shots/02-hover-quick-input.png)
- [处理完后再来新卡仍出现](shots/03-card-again.png)

说明：输入框的文本/Enter 由 E2E 在页面内用真实 DOM setter + input/keydown 注入完成，走的是和真人输入相同的 React `onChange`/`onKeyDown` 路径；真实全局键盘焦点在自动化脚本里会被宿主其他应用抢走，因此没有用全局模拟按键。键盘事件路径另由 `quick.mjs` 的 Enter 发送断言覆盖。

### 4.2 自动化断言

| 套件 | 结果 |
|---|---|
| `pnpm --filter dsh-commander test` | **928/928** |
| `cargo test --release`（native） | **4/4**（球心/透明边/副屏负坐标/120ms 阈值） |
| `attention.mjs`（三卡未打开平铺、逐张处理、清空回 status） | **66/66** |
| `quick.mjs`（悬停开输入、聚焦、Enter 发送、退场动画清理） | **10/10** |
| `hover-trigger.mjs`（原生 hover/pointerover 兜底、展开面板抑制） | **8/8** |
| 全量 `run-harness.mjs` | **PASS**（含窗口球、看板、抽屉、待报、标题等既有回归） |

新增回归：

- `packages/dsh-commander/tests/client/native-attention.test.ts`：对账保留在途新卡、同 id 覆盖、失败重试、`sync()` 强制重拉、`stop()` 停止。
- `packages/dsh-commander/tests/client/harness/hover-trigger.mjs`：未打开态两条悬停唤起路径 + 打开面板后不误弹。
- `attention.mjs` 末尾新增“全部处理完回 status”断言。

### 4.3 复现路径（修复前）

1. 关掉面板/看板，只留浮球。
2. 鼠标在球上停 <800ms → 无输入框；停 >800ms 且壳里有卡（旧 `card` 态）→ 仍无输入框。
3. 造一条待审批/待确认；气泡窗若正好在播状态气泡退场，卡片窗口会被 150ms 后的 `set_bubble(false)` 隐藏；只有点开面板才看到卡。

## 5. 生效方式

- 原生壳二进制、`lib/window.js` 都改了：**必须重启 DSH**，让 supervisor 重新 spawn 新壳并加载新窗口 bundle。
- 仅 Cmd+Shift+R 硬刷新 DSH 主页面**不够**：主页面 bundle 与壳内窗口页是两份；壳进程只在启动时加载窗口页。
- 按惯例发布 v0.3.18 并安装 desktop profile；安装返回 `restart-required` 时提示用户手动重启，不自动重启。

## 6. 发布与安装（v0.3.18）

- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.3.18
- 资产：`dsh-commander-shell-darwin-arm64`、`.sha256`、`dsh-commander-0.3.18-release.tgz`
- 三个产物 SHA：
  - `lib/client.js` `a3645d999953a6404637fb804be26ee23c036e08d39b82e918de7b1991b2043f`
  - `lib/window.js` `5a42f849c3d773471aef4c52a8286ee8b062884e5743e33cb4163a07dad4ac8a`
  - `native/dist/darwin-arm64/dsh-commander-shell` `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`
- Desktop profile 已安装 **0.3.18**，安装来源是上面的 Release URL；安装后三个产物 SHA 与仓库构建逐项一致。
- 安装过程遇到 GitHub 资产 `ECONNRESET`，pnpm 重试后成功；`lib/client.js` 与 0.3.17 相同（主页面无需为本次改动刷新），但 `lib/window.js` 与原生壳二进制变了。
- **生效方式：需要重启 DSH**（安装返回 `restart-required`）。重启后 supervisor 才会拉起新壳并加载新窗口 bundle；只硬刷新 DSH 页面不够。按约定不自动重启，由用户选择时机。
