# 卡片与底部输入条同宽（第 15 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`850d3ef`
> 不推远端、不做 P1。

## 1. 根因

- `.dshcn-attn-stack` 没有固定 `width`；普通卡态 `.dshcn-attn-window` 是 `align-items:flex-start`，卡片按内容宽度；
- 打开 quick 后增加 `data-phase="stack-quick"`，窗口切成 `align-items:stretch`，stack 被拉满，卡片随之变宽；
- stack 无 padding，而 quick dock 有 `padding: 6px 1px 0`；`quick-bar` 自身仍带 312px，和 336 卡不同宽；
- 滚动条出现时 stack 内容宽度变化，进一步放大抖动。

## 2. 修复

- 在 `.dshcn-attn-window` 定义唯一内容内边距 `--dshcn-attn-inset: 2px`。
- `.dshcn-attn-stack` 固定 `width:100%; min-width:0; box-sizing:border-box; padding:0 var(--inset)`；无论是否出现 quick 都同宽，不再受 `align-items` 拉伸。
- quick dock 同样 `width:100%; padding:6px var(--inset) 0`；`.dshcn-quick-inline` 和 `quick-stack/quick-bar` 全部 `width:100%; max-width:100%`，去掉 312px 固有宽度。
- stack 使用 `overflow-y: overlay` + `scrollbar-gutter: auto`，滚动条浮在内容上，不占布局宽度；多卡滚动不抖。
- 卡片/输入条左右边缘都相对窗口内缩 2px，336 宽和 560 高 clamp 下一致。

## 3. 验证

```text
typecheck / test 563 PASS
build window 639.89 kB PASS
harness 全 PASS；attention 32/32
```

attention 新增 4 条：
- stack/dock 共用 `--dshcn-attn-inset: 2px`；
- stack 固定 `width:100%`、不受 quick 影响；
- quick inline 无固有宽度；
- overlay scrollbar 不占宽。

## 4. 视觉/真机验证

- 真机移开鼠标：卡片保留、宽度/位置不跳；`/native/questions` 仍返回同一张卡。
  - [真机：移开后卡片保留](leave-card-stays.png)
- 当前安装 bundle 的 336×560 真实渲染截图中，3 张卡与底部 quick bar 的 `getBoundingClientRect().width` 均为 **332px**（2px 内边距，左右对齐）：
  - [336 窗：卡片 + 输入条同宽](hover-same-width-render-336.png)
  - 测量结果：`[332,332,332]`（3 卡）+ `[332]`（输入条）。

## 5. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round15-20261201-160917`
- `window.js`：`a65a899ea647002bf413c2d280e0411b2698c7d2a61085f7d3af1a046e9e9ce4`
- 原生壳：`392dbe2e…`（本轮未改 Rust，沿用上一轮真机修复壳）
- WebKit SSE：3 条
- 重启作业：`com.dsh.commander.width.restart.20261201`，90s 后执行

## 6. 复测

1. 有卡 hover：输入条出现，卡片宽度不变，左右边缘对齐；
2. 移开：只收输入条，卡片不跳；
3. 多卡滚动：滚动条出现/消失不改变卡片宽度；
4. 336 宽与 560 高 clamp 下重复以上检查；无卡行为不变。

## 7. 回滚

```bash
git revert 850d3ef
# 或从 /tmp/dsh-commander-before-round15-20261201-160917/dsh-commander 重装并重启
```
