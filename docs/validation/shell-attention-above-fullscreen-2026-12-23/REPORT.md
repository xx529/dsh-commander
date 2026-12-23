# 外壳待处理提示气泡在 DSH 前台不显示 · 2026-12-23

- 任务：`task_mxzkcw952d19d5`

## 1. 现象与结论

- 现象：审批、提问、派发确认等待处理提醒，在用户处于非 DSH 应用时外壳球窗可显示；切到 DSH 应用（尤其全屏 Space）后外壳提示球窗/气泡窗不可见；用户期望无论前台是什么应用都显示。
- 判定：**触发与待处理队列本身是统一的**，不是某一种提醒的独立逻辑或 Host 侧按焦点丢弃。
  - Host `approval-bridge` 与 `question-bridge` 都无条件把 `native.approval` / `native.question` 及快照列表推给壳窗（`isShellFocused` 选项保留但未用于拦截）。
  - 客户端 `WindowApp` 用同一组 `approvals`/`questions`/`pendingDispatch` 计算球窗橙色角标；`BubbleApp` 用 `buildAttentionItems()` 统一排队 approval → question → dispatch，并统一走 `set_bubble_stack()` → Rust `show_bubble()`。
  - 因而没有“DSH 前台时隐藏气泡”的显式业务分支；问题出在原生壳窗口在 macOS 上的**置顶层级与全屏 Space 归属**。
- 直接根因：Tauri/tao 的 `.always_on_top(true)` 在 macOS 只把普通 `NSWindow` 设为 `NSFloatingWindowLevel(3)`；DSH 主窗口可能是独立的全屏 Space（本机 `AXFullScreen=true`），普通 `NSWindow` 即使带 `CanJoinAllSpaces/FullScreenAuxiliary` 也不能可靠跟随全屏 Space。切到 DSH 前台时浮窗落到该 Space 之外/被遮住，非 DSH 场景（普通窗口）则仍可见。另 `set_window_mode()` 在展开/收起面板时再次调用 `ball.set_always_on_top(true)`，会把任何一次性提升的层级重置回 3。

## 2. 修法

改动全部在原生壳 macOS 窗口层，不改 Host/Client 事件协议，因此审批/提问/派发共用同一修复：

- `keep_above_fullscreen(window, key_focus)`（`native/tauri/src/main.rs`）：
  1. 通过 `object_setClass` 把现有 Tauri/tao 窗口原地重分类为 `NSPanel`（保留原窗口与 Tao 委托）；
  2. 加 `NSWindowStyleMask::NonactivatingPanel`；
  3. `collectionBehavior = CanJoinAllSpaces | Transient | FullScreenAuxiliary | IgnoresCycle`（清掉 `FullScreenPrimary/FullScreenNone/MoveToActiveSpace/Stationary` 冲突位，跟随当前 Space）；
  4. `setFloatingPanel(true)`、`setHidesOnDeactivate(false)`、`setBecomesKeyOnlyIfNeeded(!key_focus)`、`setWorksWhenModal(true)`；
  5. **最后** `setLevel(NSStatusWindowLevel = 25)` 并 `orderFrontRegardless()`（`setFloatingPanel(true)` 会把层级重置回 3，顺序必须在其后）。
- 调用位置：
  - 球窗创建时 `keep_above_fullscreen(&window, false)`（**不拿键盘焦点**；`setBecomesKeyOnlyIfNeeded(true)`）；
  - 气泡窗创建时与每次 `show_bubble()` 前 `keep_above_fullscreen(&window, true)`（保持快捷输入可聚焦）；
  - `set_window_mode()` 调 `ball.set_always_on_top(true)` 之后重新 `keep_above_fullscreen(&ball, false)`；
  - 面板窗仍走原有 `enable_all_spaces()`，不改为常驻置顶。
- `native/tauri/Cargo.toml`：为 `objc2-app-kit` 启用 `NSPanel` feature。
- 回归测试：`main.rs` 新增 macOS Rust 单测 `floating_overlay_stays_above_fullscreen_spaces`，断言 status level 高于 Tauri floating level，并校验 collection behavior 包含 `CanJoinAllSpaces/Transient/FullScreenAuxiliary/IgnoresCycle`、清掉冲突位。

## 3. 验证

### 3.1 自动检查

证据：`docs/validation/shell-attention-above-fullscreen-2026-12-23/evidence/final-checks.txt`。

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **1221/1221 pass，0 fail** |
| `pnpm --filter dsh-commander build` | exit 0 |
| `cargo test --manifest-path packages/dsh-commander/native/tauri/Cargo.toml` | **5/5 pass**（含新增层级/collectionBehavior 单测） |
| `pnpm --filter dsh-commander build:native` | exit 0 |

### 3.2 原生运行时探针（工作区新壳，不改 live）

- 旧 live 壳是 `0.4.11` 的普通 NSWindow，`CGWindowList` 显示球窗/气泡窗 layer=5。基线证据：`evidence/live-window-layers-before.txt`（不同应用前台/普通 Space 下旧壳仍可见，用户反馈隐藏发生在 DSH 的全屏 Space）。
- 新构建壳 `CGWindowList`：球窗/气泡窗均 **layer=25** 且 on-screen；证据 `evidence/new-shell-window-layers-after.txt`（`PASS ball layer=25, visible=1; bubble layer=25, visible=1`）。
- 真实 `lib/window.js` + 假 Host 待处理 approval（前台为 DeepSeek Harness）下，审批气泡卡窗口正常出现：336×216、layer=25、on-screen；证据 `evidence/real-approval-bubble-probe-after.txt`。
- 焦点回归（无鼠标点击模式，避免合成系统输入）：球窗从未获得键盘焦点；面板窗 `set_mode(panel)` 后正常获得焦点；`evidence/native-focus-probe.txt` PASS。探针设置 `PATH` 排除 `cliclick` 以跳过真实鼠标点击。
- 说明：受 CUA Accessibility 权限限制，未用自动化切换用户全屏 Space 做 before/after 截图；已用 `AXFullScreen=true` 确认当前 DSH 主窗口处于全屏 Space，并用窗口层级/真实 bundle 探针验证修复。**最终全屏实机观感由安装新壳后的用户验收确认。**

## 4. 改动文件

- `packages/dsh-commander/native/tauri/src/main.rs`
- `packages/dsh-commander/native/tauri/Cargo.toml`
- `docs/architecture/native-shell-contract.md`
- `docs/validation/shell-attention-above-fullscreen-2026-12-23/REPORT.md` + `evidence/*`

## 5. 生效方式

本轮按要求**未打 tag、未发版、未安装到 desktop profile、未重启 DSH**。当前 live 仍是 v0.4.11 旧壳二进制，因此 live 的全屏提示问题尚未改变；需要发新版本并通过 Release 预构建 tarball 重装（或本地构建包安装）+ 用户手动重启 DSH 后才会生效。安装新版本后请在 DSH 全屏 Space 里触发一次审批/提问/派发确认，确认球窗橙色角标与提示气泡均出现，且非 DSH 应用场景与无待处理时不误弹。
