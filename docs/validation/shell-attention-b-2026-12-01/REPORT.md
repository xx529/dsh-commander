# 落地 B Layered Focus + 工作区/会话标题完整（第 12 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`d6d15f6`
> 只改壳卡视觉与标题布局；不推远端、不做 P1。
> 工作区另有其他会话的未跟踪证据/设计文件，未触碰/未提交。

## 1. B Layered Focus 实现

- 平铺卡新增：
  - 顶部 3px 渐变类型色带；
  - 24px 类型图标（审批 `!`、提问 `?`、派发 `→`）；
  - 淡色 header band，类型 kicker + 工作区/会话 + 任务 + 计时；
  - 审批命令区带 `工具 · bash` / `命令` 标签；
  - 按钮统一 pill，主按钮实心类型色，次按钮描边/ghost；
  - 16px 圆角、分层阴影。
- 颜色：
  - 审批 = `--dshc-col-review`（board-colors 六色）；
  - 提问 = `--dshc-col-queued`；
  - 派发 = 既有注意力紫 `#C3A6FF`（board 六列没有紫色，未新增第二套 board 色板）。
  - `window-styles` 把 board 六色变量注入 `.dshcn-attn-window`，深/浅主题跟随。
- 去掉了 B 卡底部重复计时；计时只在 header 右侧。

## 2. 标题完整

- B header 的 workspace/session 使用 `white-space: normal; overflow-wrap: anywhere`，不省略。
- 任务标题同样换行完整。
- 提问题干完整换行；选项文本完整换行。
- 336 宽下卡头按内容加高；按钮始终在正文下方，不被标题挤走。

![B 实现 336×560](B-implementation-336x560.png)

## 3. 行为不回归

- 悬停有卡不灭卡（Rust `stack` 拦 quick + client 卡优先）；
- 单卡→多卡 6px 间距、ResizeObserver 实际高度、140ms 高度缓动；
- 免展开直接操作、审批完整 reason/工具/bash 命令、提问完整题干、三色点；
- TTL 仍可点、404 明确提示、派发超时注入；每窗 1 条 SSE；空态 76。

## 4. 验证

```text
typecheck                              PASS
test                                   563/563 PASS
build                                  window 638.08 kB PASS
build:native                           PASS
cargo check / cargo build              PASS（仅既有 5 个 warning）
harness                                smoke/interact/bubble/quick/counts/board-panel/
                                       attention/approval-reject/peek-actions/expired-click 全 PASS
```

attention harness：B 卡头/图标/命令标签、标题换行不省略、黄色 token、pill 按钮、三卡平铺、悬停不灭卡、6px 间距、各卡独立操作，26/26。

## 5. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round12-20261201-152316`
- `plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`）
- 安装副本 `window.js` SHA：`14b110cba0557f556be8deb74c5f5407db62a71800596973943dc49aa353f9d2`，与仓库一致
- 原生 release 壳 SHA：`57aa70e8dd0bb5b6703e3426c766a45343e5ab208ba64d4475d74c0d9e23b13a`
- 安装后 WebKit SSE：**3 条**
- 重启作业：`com.dsh.commander.b.restart.20261201`，90s 后执行；日志 `restart-smoke.log`

## 6. 用户复测

1. 审批/提问/派发卡呈现 B 的色带/图标/header band/命令标签/pill 按钮；
2. 工作区、session 标题、任务标题完整换行，不省略；336 宽下按钮不被挤走；
3. 审批黄色、提问蓝色、派发紫色；深浅主题一致；
4. 悬停/6px 间距/免展开/完整审批命令/TTL/404/派发超时注入不回归。

## 7. 回滚

```bash
git revert d6d15f6
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round12-20261201-152316/dsh-commander
# 重启 DSH
```
