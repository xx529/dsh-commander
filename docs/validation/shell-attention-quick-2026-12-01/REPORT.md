# 有卡时悬停输入与卡片共存（第 13 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`0e1a93f`
> 不推远端、不做 P1。

## 1. 根因与修复

第 11 轮为避免悬停灭卡，做了两层拦截：

- Rust `show_quick_input` 在 `bubble_mode == "stack"` 时直接返回；
- Client `onQuickInput` 有卡时立即关闭 quick，且 `isQuick` 只在 `attentionCount === 0` 时成立。

结果有卡时悬停不再出现输入框。本轮改为“共存”：

- Rust 只保留 `card` 拦截，`stack` 允许 hover quick；不改变窗口尺寸/焦点/click-through。
- Client 有卡时不再关闭 quick；`stack` surface 渲染为：
  - 上方 `dshcn-attn-stack`（卡片列表，超出滚动）；
  - 下方 `dshcn-attn-quick-dock`（固定输入条）。
- `QuickInput` 在 dock 内不再调用 `set_bubble_height`，由 `set_bubble_stack` 统一管理高度：卡高 + 6px 间距 + 66px dock，clamp 124..560；超 560 时卡片区滚动、输入条固定。
- 输入/回车提交沿用第 5 轮：`POST /commander/message`、15s 超时、错误提示；提交后输入框收起，卡不动。
- 鼠标离开浮球时只收 quick，卡保留。
- 无卡时仍走原 quick 分支（输入条 + 六列计数胶囊），高度管理不变。

![三卡 + 底部输入](cards-plus-quick-336x560.png)

## 2. 行为不回归

- B Layered Focus 卡头/色带/图标/命令标签/pill 按钮；
- 工作区、session、任务标题完整换行；
- 悬停不灭卡、6px 间距、平铺多卡、免展开直接操作、审批完整命令、提问完整题干、三色点；
- TTL 可点/404 提示/派发超时注入；每窗 1 条 SSE；空态 76。

## 3. 验证

```text
typecheck                              PASS
test                                   563/563 PASS
build                                  window 639.63 kB PASS
build:native                           PASS
cargo check / cargo build              PASS（仅既有 5 个 warning）
harness                                smoke/interact/bubble/quick/counts/board-panel/
                                       attention/approval-reject/peek-actions/expired-click 全 PASS
```

attention harness 28/28：有卡 hover 出输入、卡片仍 3 张；输入回车提交且只收输入；离开只收输入；B 卡头、完整标题、颜色、按钮层级、6px/高度。

## 4. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round13-20261201-154658`
- `plugin_manager remove_bundle` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 安装副本 `window.js` SHA：`1115aeb7c50661866c548c634549f1c8abce29ff49cdfce19b346e69ffb3f162`，与仓库一致
- 原生 release 壳 SHA：`57aa70e8dd0bb5b6703e3426c766a45343e5ab208ba64d4475d74c0d9e23b13a`
- 安装后 WebKit SSE：**3 条**
- 重启作业：`com.dsh.commander.quick.restart.20261201`，90s 后执行；日志 `restart-smoke.log`

## 5. 用户复测

1. 有卡时悬停浮球出现输入框，卡片不消失；
2. 输入框可发送；回车后输入条收起、卡仍在；
3. 鼠标离开只收输入，卡保留；
4. 多卡时卡片区滚动、输入条固定；
5. 无卡时输入 + 六列计数不变；B/6px/免展开/TTL/404/派发超时注入不回归。

## 6. 回滚

```bash
git revert 0e1a93f
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round13-20261201-154658/dsh-commander
# 重启 DSH
```
