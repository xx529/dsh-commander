# 三卡 + 输入条：屏幕高度自适应紧凑模式（第 21 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`$(git log -1 --format=%h)`
> 不推远端、不做 P1。

## 1. 实测数据

本机 336px 宽渲染（三卡 + 自由输入 + quick dock）：

| 视口 | 模式 | 卡高 | stack client | stack scroll | dock |
|---|---|---|---|---|---|
| 900 | compact | 207.06 / 248.28 / 127.41 | 846 | 846 | 54 |
| 1080 | compact | 207.06 / 248.28 / 127.41 | 1026 | 1026 | 54 |

- `screen.availHeight` 在某些 WebView 只有 600/768；仅靠 1200 原生上限不能保证 3 卡装下。
- 第 20 轮 1000/1200 上限解决“窗口能长多高”，本轮解决“屏幕高度不够时内容要变紧凑”。

## 2. 方案与取舍

**采用：屏幕高度不足时紧凑模式**，不把输入条改成覆盖层。

- 触发：有 quick dock 且 `stackHeight + 66 > viewportLimit`；一旦进入，本次 quick 打开期间锁定，避免测量抖动来回切换。
- 紧凑只压缩留白/预览高度：
  - header padding / 图标 24→22；
  - 标题 margin/字号；
  - 审批命令预览 max-height 94→54（内容仍可内部滚动，不丢完整命令）；
  - 选项/自定义框 max-height；
  - 按钮 padding/字号。
- 不截断标题、任务名、上下文；审批 reason 和命令仍完整可滚动。
- 屏幕确实装不下（例如可用高度 < 三卡紧凑高度）时，仍使用 stack 内部滚动，这是最后兜底。
- 保留 B 头、同宽 2px、6px、悬停不灭卡、输入条、↗、自由输入、TTL/404、1 SSE。

## 3. 验证

```text
typecheck / test 564 PASS
build window 646.03 kB PASS
harness 全 PASS；attention 44/44
cargo check PASS（本轮未改 Rust；native 35d1ef9f 已是第 20 轮 1200 上限）
```

- [三卡 + dock 紧凑模式 336×900](three-cards-dock-compact-336x900.png)
- 900/1080 视口均 `clientHeight === scrollHeight`，无滚动。

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round21-20261201-175718`
- `window.js`：`a43571bb8ee88b779e84af2cd6f6118d4a41208f79f86b9e8a165e1f9dbfb89d`
- 安装副本：见 installed-sha.txt
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 重启作业：`com.dsh.commander.compact.restart.20261201`，90s 后执行。

## 5. 回滚

```bash
git revert $(git log -1 --format=%h)
# 或从备份目录重装并重启
```
