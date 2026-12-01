# 打开会话窗默认滚到最新（第 19 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`daa1d85`
> 不推远端、不做 P1。

## 1. 根因

`SessionTranscriptApp` 只渲染消息，从未设置 `.dshcn-transcript-body.scrollTop`；窗口因此停在顶部，异步加载完成后也不会再定位。

## 2. 改动

- 新增 `transcriptSticksToBottom(scrollHeight, scrollTop, clientHeight, 24px)` 贴底判定。
- 打开后：
  - 数据 ready 的 `useLayoutEffect` 在 0/60/240ms 三次滚到底，覆盖异步 markdown/图片渲染；
  - `ResizeObserver` 观察到内容变高时，只要仍贴底就继续滚；
  - 首次加载重置 `stick=true`。
- 用户主动上滚后 `stick=false`，不再被强制拉回；回到底部附近重新贴底。
- 保留窗口 `set_focus`、B 样式、同宽/6px、悬停不灭卡、输入条共存、自由输入、TTL/404、每窗 1 条 SSE。

## 3. 验证

```text
typecheck                         PASS
test                              564/564 PASS
build                             window 643.46 kB PASS
harness                           全 PASS；transcript-scroll 6/6
cargo check                       PASS（本轮未改 Rust，native 5223985b… 沿用）
```

transcript-scroll harness：
- 加载中状态；
- 异步 transcript 数据渲染；
- 异步完成后 `scrollTop === scrollHeight`（1000）；
- 底部 `data-stick=true`；
- 手动上滚到 120 后保持 120，`data-stick=false`。

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round19-20261201-171547`
- `window.js`：`c1d2356efdb5e0a0cb561bc4c4e23cc087e5d9f2f7d92e324cb6a96afb0fbe0b`
- native shell：`5223985b1be07b95220f33893bf35ad5698c62435da3683fedef417284b8b865`（未改 Rust）
- 重启作业：`com.dsh.commander.transcriptscroll.restart.20261201`，90s 后执行

## 5. 回滚

```bash
git revert daa1d85
# 或从 /tmp/dsh-commander-before-round19-20261201-171547/dsh-commander 重装并重启
```
