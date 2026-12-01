# 悬停不灭卡 + 平铺贴合 + 视觉原型（第 11 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`f067ae0`
> 本轮只改 bug 实现；视觉原型只放 docs/design，未安装样式。未推远端、未做 P1。
> 工作区另有其他会话的 `docs/validation/dispatch-confirm-timeout-*` 未跟踪证据，未触碰。

## 1. 悬停不灭卡

根因：

- 有卡时 Rust 的 hover→quick 仍会打开 quick（原生只拦了 `card`，没拦 `stack`）；
- Client 的 `isQuick` 只看 `quickOpen`，一旦 quick 打开就优先渲染 quick，把整叠卡替换掉。

修复：

- Rust `show_quick_input`：`bubble_mode` 为 `stack` 时直接返回，不打开 quick。
- Client `onQuickInput(true)`：`attentionCount > 0` 时不进入 quick，并主动 `set_quick_input(false)`；若 quick 已开，卡一到也立即关闭。
- `isQuick` 增加 `attentionCount === 0` 条件；卡 surface 永远优先。
- 无卡时 hover quick + 六列计数保持原样。

## 2. 平铺贴合

根因：

- 旧 stack 高度按类型粗估（审批 300/提问 210/派发 160），不是实际卡高；
- `[data-stacked]` 保留 `min-height:124`，stack 有 1–2px padding，造成卡内/卡间空白。

修复：

- stack 卡 `min-height:0`，stack `padding:0`、统一 `gap:6px`。
- `ResizeObserver` 读取每张卡实际 `getBoundingClientRect().height`，窗口高度 = 实际卡高 + 6px×间隔 + 2px，clamp 124..560；超 560 内部滚动。
- 新增/减少卡时，client 以 140ms cubic ease-out 分帧调用 `set_bubble_stack`，避免整窗硬跳；quick 关闭后从 124 重新量到目标。
- 单卡→双卡不再按类型估算留空洞。

## 3. 视觉原型（未实现）

两套、深浅主题共 4 张截图，覆盖审批/提问/派发同列表：

- 原型说明与取舍：[README.md](../../design/shell-attention/visual-r11/README.md)
- Scheme A（Signal Cards）：[dark](../../design/shell-attention/visual-r11/scheme-a-dark.png) · [light](../../design/shell-attention/visual-r11/scheme-a-light.png)
- Scheme B（Layered Focus）：[dark](../../design/shell-attention/visual-r11/scheme-b-dark.png) · [light](../../design/shell-attention/visual-r11/scheme-b-light.png)
- 推荐：优先 A（实现成本低、密度高）；若更看重审批安全感与 DSH 一致性，选 B 的 header band/icon/command label 局部移植。

## 4. 验证

```text
typecheck                              PASS
test                                   554/554 PASS
build                                  window 624.93 kB PASS
build:native                           PASS
cargo check / cargo build              PASS（仅既有 5 个 warning）
harness                                smoke/interact/bubble/quick/counts/attention/
                                       approval-reject/peek-actions/expired-click 全 PASS
```

- attention harness 23/23：三卡平铺、完整审批信息、黄色、无展开、各卡独立、悬停不灭卡、6px 紧间距、高度请求。
- 其他 harness：approval-reject 5/5、peek-actions 12/12、expired-click 4/4、quick 10/10。
- 第 9 轮 TTL/404/派发超时、审批一次点击、连接池 1 条 SSE 均未回归。

## 5. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round11-20261201-142804`
- `plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`）
- 安装副本 `window.js` SHA：`11f7287f91c4cb7b7b5c86be2aaf55e9d4c2b58602f6302b34490e52e38d6c4b`
- 原生 release 壳 SHA：`682e1a6ad254809075b127e1c7481823f5f0dff9661c52211e299dbab22d3488`
- 安装后 WebKit SSE：**3 条**
- 重启作业：`com.dsh.commander.hover.restart.20261201`，90s 后执行
- 日志：`restart-smoke.log`；截屏：`after-restart.png`

## 6. 用户复测

1. 有卡时把鼠标移到浮球，卡不消失；无卡时 hover 计数气泡仍正常。
2. 单卡→双卡无大空洞，卡间 6px，窗口贴合；卡多超过 560 内部滚动。
3. 看 2 套原型，选 A 或 B（或 B 的局部元素）；选型后再实现样式。
4. 第 9/10 轮免展开、完整审批/命令、黄色、独立操作、TTL/404/派发超时注入不回归。

## 7. 回滚

```bash
git revert f067ae0
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round11-20261201-142804/dsh-commander
# 重启 DSH
```
