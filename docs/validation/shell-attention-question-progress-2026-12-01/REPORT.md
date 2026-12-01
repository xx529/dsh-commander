# 提问卡 m/n + 三色进度点恢复（第 23 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`08b07cc`
> 不推远端、不做 P1。

## 1. 根因

B 平铺卡头重写后，`m/n` 和三色点只保留在旧的非平铺路径和展开卡里；`BubbleAttentionPeek` 的 B head 没有渲染进度，compact/ultra 压缩也从未触及它。

## 2. 改动

- B 卡头 kicker 行恢复：
  - `m/n` 当前题/总题数（如 `1/2`）；
  - `questionProgressDots(...)` 三色点：蓝=当前、绿=已答、灰=跳过。
- 位于 header 内，普通/compact/ultra 都渲染；紧凑档只缩字号和点尺寸，不隐藏。
- 状态直接由父级 `drafts` + `safePage` 计算，切题/作答/跳过实时更新。
- 保留一题一屏、自动跳题、自由输入、多选合并、末题提交、B/同宽/6px、悬停输入、↗、TTL/404、1 SSE。

## 3. 验证

```text
typecheck / test 564 PASS
build window 649.07 kB PASS
harness 全 PASS；attention 46/46
cargo check PASS（未改 Rust；native 35d1ef9f）
```

harness 新增：
- 初始 `1/2`，2 个点，第一点 current；
- 自动跳题后 `2/2`，第二点 current、第一点 done。

三种布局渲染：

- [normal 336×1080](normal-336x1080.png)
- [compact 336×800](compact-336x800.png)
- [ultra 336×600](ultra-336x600.png)

测量均显示 `step=1/2`、`dots=2`、`states=[current, idle]`。

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round23-20261201-182851`
- `window.js`：`c68723fa38b869d1e568f3a37e10af52f007584b17ffa3a47012eb94fa91f36d`
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 重启作业：`com.dsh.commander.progress.restart.20261201`，90s 后执行。

## 5. 回滚

```bash
git revert 08b07cc
# 或从 /tmp/dsh-commander-before-round23-20261201-182851/dsh-commander 重装并重启
```
