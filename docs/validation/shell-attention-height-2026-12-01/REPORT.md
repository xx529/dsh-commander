# 输入条出现时不再压缩卡片（第 16 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`66bc01d`
> 不推远端、不做 P1。

## 1. 根因

- 客户端 `stackEstimate`/实测高度和 `set_bubble_stack` 目标都硬 clamp 到 **560**；
- 输入 dock 出现后又额外要 66px，三卡时总高约 772px 仍被压到 560，stack 内部只能滚动；
- 原生 `set_bubble_stack` 也把高度 clamp 到 560，即使客户端发更大值也会被截断。

## 2. 修复

- 客户端新增 `viewportLimit`：屏幕可用高度 - 16，最低 900、最高 1000；不再 560。
- `stackEstimate`、ResizeObserver 实测高度、`set_bubble_stack` 目标全部使用 `viewportLimit`。
- 新增纯函数 `stackSurfaceHeight(contentHeight, quickOpen, limit)`：内容 + 66 dock，超 limit 才夹住；单测覆盖 1/2/3 卡和超上限。
- 原生 `BUBBLE_STACK_MAX_HEIGHT` 从 560 提到 1000；客户端与原生上限一致。
- 保留 2px inset 同宽、6px 间距、B 样式、悬停不灭卡。

## 3. 验证

```text
typecheck / test 564 PASS
build window 640.01 kB PASS
harness 全 PASS；attention 34/34
```

336×772 当前 bundle 渲染测量（3 卡 + quick dock）：

```json
cards: 3 × 332px 宽，卡高 253.94 / 252.94 / 160.69
stack: client 718, scroll 718  -> 无滚动
dock: 54
```

- [三卡 + 输入条完整显示（336×772）](three-cards-plus-dock-336x772.png)
- 真机当前卡片：[real-card-current.png](real-card-current.png)

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round16-20261201-162319`
- `window.js`：`769fd9a946f72bb7d54a2ff3bafa7ba52bec88db8a6bacf697b7d23c06ac195b`
- native shell：`089efcc35f3d1b55c71318665873b24736117723f33a31b6458626bd008efa1d`
- 原生已重建（上限 1000），不是第 13 轮那种壳没重编。
- 重启作业：`com.dsh.commander.height.restart.20261201`，90s 后执行。

## 5. 复测

1. 1–3 卡 hover：卡片全部可见、无滚动；
2. 超上限（多卡）才滚动，滚动条 overlay 不改变宽度；
3. 移开：卡位置/宽度不跳；
4. 同宽 2px inset、B 样式、6px、免展开不回归。

## 6. 回滚

```bash
git revert 66bc01d
# 或从 /tmp/dsh-commander-before-round16-20261201-162319/dsh-commander 重装并重启
```
