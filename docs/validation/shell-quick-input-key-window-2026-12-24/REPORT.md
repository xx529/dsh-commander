# 外壳快捷输入框无法输入文本 · 2026-12-24

- 任务：`task_my0c3ty4c28e5c`
- 现象：底部深色圆角外壳输入条（`>` / 输入框 / 向上箭头，下方「任务 …」计数）能够显示，但点击输入框后无法键入文本。
- 结论：**是 2026-12-23 v0.4.12（`8155fe5`）全屏置顶修复引入的原生窗口回归**，与输入框组件、React 状态、Host 鉴权均无关。

## 1. 根因

1. `8155fe5 fix: 修复外壳待处理提示在 DSH 前台不显示（NSPanel 全屏置顶）` 在 `keep_above_fullscreen()` 中用
   `object_setClass(..., NSPanel::class())` 把 bubble 窗从 tao 的 `TaoWindow`（`NSWindow` 子类）原地重分类成无边框 `NSPanel`。
2. 重分类之前，bubble 窗的 key 资格来自 tao 的覆写：`TaoWindow::canBecomeKeyWindow` 返回 `focusable`（bubble 窗默认 `focusable = true`）。
   被 `object_setClass` 换成 `NSPanel` 后，这个覆写丢失了。
3. 无边框 `NSPanel` 默认 `canBecomeKeyWindow == false`。实测（`evidence/nspanel-can-become-key.txt`）：
   - `NSPanel borderless`：`canBecomeKey=false`
   - `NSPanel borderless + nonactivating`：`canBecomeKey=false`
   - `NSPanel titled + nonactivating`：`canBecomeKey=true`
4. 于是 `show_quick_input()` 里的 `window.set_focus()`（tao 调用 `makeKeyAndOrderFront`）无法让 bubble 窗成为 key window：
   `document.hasFocus()` 恒为 `false`、输入框 `:focus` 为 `false`（`activeElement` 会被 JS `focus()` 设成 input，但窗口不是 key），
   真实键盘事件和 IME 事件都进不了 WKWebView，表现为「输入框点得着但打不了字」。
5. 回归对照（实测同一探针）：
   - v0.4.11 旧壳（`07ac6104…`，重分类之前）：聚焦、键入、删除、粘贴、Enter 全通过（`evidence/quick-key-probe-before-v0.4.11.txt`）。
   - v0.4.16 坏壳（`3d1a4aec…`，即 v0.4.12 起未再改过的原生壳）：`document.hasFocus()` 全 false（`evidence/quick-key-probe-before-v0.4.16.txt`、`evidence/quick-e2e-before-v0.4.16.txt`）。
   - v0.4.7（外壳未授权修复，`ad144df`）只改了 Host 路由鉴权，早于本次回归；`8155fe5` 才是引入点。

## 2. 修法（只动原生壳窗口类，最小范围）

`packages/dsh-commander/native/tauri/src/main.rs`：

- 新增 `DSHCommanderKeyPanel`（`NSPanel` 子类，objc2 `define_class!`），覆写
  `canBecomeKeyWindow -> true`、`canBecomeMainWindow -> false`，仅用于 `key_focus == true` 的 bubble 窗；
- `overlay_panel_class(key_focus)`：`key_focus=true` → `DSHCommanderKeyPanel`；`key_focus=false`（球窗）→ 原始 `NSPanel`（仍不能成为 key，不抢键盘焦点）；
- `keep_above_fullscreen()` 的 `object_setClass` 目标改为 `overlay_panel_class(key_focus)`。
  其余全屏置顶配置（`NonactivatingPanel`、collectionBehavior、`NSStatusWindowLevel(25)`、`setFloatingPanel`、
  `setBecomesKeyOnlyIfNeeded(!key_focus)`、每次 `show_bubble` 前重应用）**完全不变**，不修改 Host/Client/React。
- Rust 单测新增 `keyboard_panel_restores_can_become_key_window`：断言 bubble 用的是 `DSHCommanderKeyPanel`（父类 `NSPanel`）、
  自己定义了 `canBecomeKeyWindow` 覆写；球窗仍用原始 `NSPanel`。
- `docs/architecture/native-shell-contract.md`：同步「键盘焦点」「跨 Space/全屏」两处说明。
- 新增两条真实键盘回归探针（见 §3）；均能在旧壳上失败。

## 3. 验证

### 3.1 自动检查

| 检查 | 结果 |
|---|---|
| `cargo test --manifest-path packages/dsh-commander/native/tauri/Cargo.toml` | **6/6 pass**（含新增回归单测） |
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **1229/1229 pass, 0 fail** |
| `pnpm --filter dsh-commander build` | exit 0 |
| `pnpm --filter dsh-commander build:native` | exit 0 |

证据：`evidence/cargo-test.txt`、`evidence/final-checks.txt`。

### 3.2 新探针 1：`tools/dev/native-quick-input-key-probe.mjs`（最小页 + 真实原生壳 + 系统键盘）

用系统级键盘（`osascript` + `System Events`，辅助功能权限）注入真实按键：
聚焦（`document.hasFocus()===true` 且 input `:focus`）→ 键入 `abc` → 退格 `ab` → Cmd+A/退格清空 →
粘贴中文 `中文粘贴` → 退格 → Enter keydown 送达。期间曾临时切到 ABC 输入源保证确定性，测完恢复用户原输入源与剪贴板；
再切回原百度拼音发 `ni`，观察到 `compositionstart`（IME 组字事件进入了输入框）。

- 修复后壳（SHA `ad975b38…`）：**PASS**（`evidence/quick-key-probe-after.txt`）
- v0.4.16 坏壳：**FAIL**（`evidence/quick-key-probe-before-v0.4.16.txt`）
- v0.4.11 旧壳：**PASS**（`evidence/quick-key-probe-before-v0.4.11.txt`）

### 3.3 新探针 2：`tools/dev/native-quick-input-e2e.mjs`（真实 `lib/window.js` + 假 Host 全链路）

真实原生壳 + 真实 window bundle（React `QuickInput`）→ 自动聚焦真实 `.dshcn-quick-input` → 真键盘键入 `hello` →
退格 `hell` → 粘贴中文 → Enter → 真实 `store.send` → `POST /commander/message` 收到 `text="hell中文粘贴"` → 输入框收起。

- 修复后壳：**PASS**（`evidence/quick-e2e-after.txt`）
- v0.4.16 坏壳：**FAIL**（`hasInput=true doc=false`，`evidence/quick-e2e-before-v0.4.16.txt`）

> 该 e2e 先用 `cliclick m:400,400` 把系统指针挪离浮球：否则 hover watcher 可能在 React 订阅事件前自动唤起 quick input，
> 早于监听注册的 `commander:quick-input` 事件会丢（属测试时序，不是产品缺陷）。

### 3.4 既有焦点回归

- `PATH=/usr/bin:/bin node tools/dev/native-focus-probe.mjs`（PATH 排除 `cliclick` 跳过真实点击，与 2026-12-23 报告同一跑法）：
  **PASS** —— 球窗从未获得键盘焦点，面板窗正常获得焦点（`evidence/native-focus-probe.txt`）。
- Rust `floating_overlay_stays_above_fullscreen_spaces` 仍 pass：status level / collectionBehavior 未变。
- `tools/dev/native-hover-attention-e2e.mjs` 在本次改动前就与当前壳协议不一致（ready 帧仍发送 snake_case `entry_pos`，
  实际字段为 `entryPos`，球不会挪位；同时与 live 浮球位置重叠导致 hover 不触发）。本次未改它，也未把它当作本次门禁；
  快捷输入的真实键盘路径由上面两条新探针覆盖。

### 3.5 未能实测的部分

- 真实中文输入法的**候选词上屏**：在本机只断言了 `compositionstart` 与输入框值变化，未固定候选词（取决于用户词库）；
  确定性中文通过剪贴板 `Cmd+V` 覆盖。
- 未在 live DSH 全屏 Space 下做带 UI 的人工复核（不触碰用户 live 会话、不自动重启 DSH）；全屏置顶配置本次未改，
  相关层级/collectionBehavior 由既有 Rust 单测守护。

## 4. 产物与生效方式

- 构建产物 SHA-256：
  - 原生壳：`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（旧 v0.4.16 为 `3d1a4aec…`）
  - `lib/window.js`：`386fb2b6…`（与 v0.4.16 相同，未改 Client）
  - `lib/client.js`：`daf77c3e…`（与 v0.4.16 相同，未改 Client）
  - `lib/host/*` 未改。
- 改动文件：
  - `packages/dsh-commander/native/tauri/src/main.rs`
  - `docs/architecture/native-shell-contract.md`
  - `tools/dev/native-quick-input-key-probe.mjs`（新增）
  - `tools/dev/native-quick-input-e2e.mjs`（新增）
  - `docs/validation/shell-quick-input-key-window-2026-12-24/REPORT.md` 及 `evidence/`
- **本轮未发版、未推送、未安装到 desktop profile、未重启 DSH**（遵守 live 属用户 / 不自动重启规则）。
  仅改了原生壳二进制 → 要生效需走 Release 预构建 tarball 重新安装（例如 v0.4.17）并由用户**手动重启 DSH**；
  安装是快照式的，只重启不重装不会生效；只硬刷新页面也不会更新原生壳二进制。
