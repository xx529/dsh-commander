# 末题隐藏「跳过」，空答提交按跳过（第 24 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`06f7723`
> 不推远端、不做 P1。

## 1. 语义选择

- 非末题：显示「跳过」，点了立即标记 `skipped` 并自动跳下一题。
- 末题：**隐藏「跳过」**，只保留「上一题」和「提交」。
- 末题未答点「提交」：**按跳过该题处理**（`selected: []`），不弹未答错误、不卡住；前面题未答仍会报错并跳到该题。
- 这样末题不需要单独“跳过整题”入口；空提交就是合法跳过。

## 2. 改动

- `effectiveDraftsForSubmit(views, drafts)`：只补末题空答为 skipped；前面缺题保留 missing。
- `submitQuestion` 使用该 helper 构造 payload。
- 末题 actions 条件渲染：`{last ? null : 跳过}`；上一题/提交不变。
- 保留 m/n/三色点、一题一屏、自动跳题、自由输入、多选、B/同宽/6px、悬停输入、↗、TTL/404、1 SSE。

![末题：无跳过，有上一题/提交](last-question-no-skip.png)

## 3. 验证

```text
typecheck / test 565 PASS
build window 649.19 kB PASS
harness 全 PASS；attention 47/47
cargo check PASS（未改 Rust；native 35d1ef9f）
```

- 单测：末题空答 => missing -1，payload 末题 `selected:[]`；前面题空答 => missing 0。
- harness：非末题有跳过；末题无跳过且有上一题/提交；m/n/点回归。

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round24-20261201-183536`
- `window.js`：`68fabb127bb4f2713489e8dc85350986b7a4716985c732fcb7bd15826ad97314`
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 重启作业：`com.dsh.commander.lastskip.restart.20261201`，90s 后执行。

## 5. 回滚

```bash
git revert 06f7723
# 或从 /tmp/dsh-commander-before-round24-20261201-183536/dsh-commander 重装并重启
```
