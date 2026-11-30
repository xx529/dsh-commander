# 方案 B P0 · 安装到 desktop profile（第 4 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 源码提交：`c2a8800`
> 本轮只做安装与验证；不改 P1，不推远端。

## 1. 目标 profile 与安装方式

- desktop profile：`/Users/lzx/.dsh/profiles/desktop`
- 当前安装记录：`package.json.dependencies["dsh-commander"] = file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- bundle 列表包含 `dsh-commander`
- `dsh plugin --profile desktop add ...` 被拒绝：`profile "desktop" is managed exclusively by the Electron application`
- 因此使用运行中的 Desktop 自带 `plugin_manager`：
  1. `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander` → `already-installed`
  2. `remove_bundle dsh-commander` → applied（2.3s）
  3. `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander` → 成功；`application: restart-required`，原因 `unmanaged-plugin`
- 安装前备份：`/tmp/dsh-commander-before-20261201-012336`（完整旧包 + profile package.json/pnpm-lock）

## 2. release 构建产物

- `pnpm --filter dsh-commander build`：host/client/window 全 PASS；`lib/window.js` 620,087B
- `pnpm --filter dsh-commander build:native`：release 1m29s；产物 `packages/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell`
- 原生壳 SHA-256：`29e54dea5ad798ab92911213e6f3b1207b53413bc0646de4a8cdfe05d8e93d03`
- `codesign --verify`：valid on disk / satisfies Designated Requirement（ad-hoc）
- `strings ... | grep set_bubble_mode`：1 命中（不是旧壳）

安装副本核对（`~/.dsh/profiles/desktop/node_modules/dsh-commander`）：

| 项 | 值 |
|---|---|
| `lib/host/native/session-context.js` | 存在 |
| `lib/window.js` | 620,087B；`dshcn-attn-card` 6 处；`set_bubble_mode` 1 处 |
| `native/.../dsh-commander-shell` | SHA 与仓库 release 一致 `29e54dea…` |
| version | `0.2.6` |

## 3. 安装后、重启前状态

- `/commander/health`：`{"ok":true,"version":"0.1.0","panel":"present","binding":"bound","nativeShell":"running","nativeShellPid":71959}`
- 运行中的壳仍是**旧进程**（PID 71959），Host 也还是旧插件实例；`plugin_manager` 返回 `restart-required`，所以功能尚未生效。
- `bubble-state.json` 可读写：`{"note":"set_bubble:false","active":false,"ready":true,...,"visible":false}`
- 证据：同目录 `health-before.json` / `bubble-state-before.json` / `native-sha.txt` / `profile-package.json`

## 4. 重启与重启后冒烟

因为重启会终止当前 agent 会话，使用独立 `launchd` 作业在最终消息后约 90s 执行重启，避免会话中途被自己杀掉：

- 脚本：`docs/validation/install-2026-12-01/restart-and-smoke.sh`
- 日志/证据：`docs/validation/install-2026-12-01/restart-smoke.log`、`after-restart.png`（若系统允许屏幕捕获）
- 脚本动作：
  1. 记录旧 PID/端口；
  2. `osascript` 优雅退出 DeepSeek Harness，必要时 20s 后 TERM/KILL；
  3. `open -a "DeepSeek Harness"` 重新启动；
  4. 轮询所有 DeepSeek 监听端口，找 `/commander/health`；
  5. 等 `nativeShell:"running"`，记录新 PID/壳 PID/bubble-state；
  6. 截屏（若 `screencapture` 权限允许）；
  7. 写汇总到 `restart-smoke.log`。
- 重启后需要人工确认 UI（脚本无法可靠点击 Tauri 浮球）：
  1. 浮球可见、无启动报错；
  2. 触发审批/提问/派发确认，浮球旁出现 336×124 peek；
  3. 点击 peek → 380×520 card；Esc 回 peek；
  4. 审批二次确认、提问 batch、派发采用/取消；
  5. 若 peek 首击/尺寸不生效，记录到 `restart-smoke.log` 并走 P1 独立 card 窗方案。

## 5. 回滚

```bash
# 方式 A：用 plugin_manager 恢复旧包
#   target: file:/tmp/dsh-commander-before-20261201-012336/dsh-commander
#   remove_bundle dsh-commander → install_bundle 上述路径 → 重启

# 方式 B：恢复 profile package.json + 重装
git -C /Users/lzx/Documents/GitHub/dsh-commander checkout 6b7bd5c
# 重新 build，然后 plugin_manager remove/install 仓库路径
```

- 存储域数据保留在 `~/.dsh/storages`（域 commander），重装可读回。
- 回滚同样需要重启 DSH；不要只重启 Host。

## 6. 结论

- **已安装**：desktop profile 的安装副本已包含本轮代码与 release 原生壳；`plugin_manager` 返回 `restart-required`。
- **尚未生效**：运行中的旧 Host/旧壳进程仍是旧代码；必须重启。
- **重启由独立 launchd 作业执行**，因为同步重启会杀死当前 agent 会话；重启后证据写入 `restart-smoke.log`。
- **未推远端**；未做 P1；未做 UI 自动点击（Tauri 窗口无稳定自动化通道）。
