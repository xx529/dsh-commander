# 3 卡 + 输入条完整可见；上限提到屏幕可用高度（第 20 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`5877f72`
> 不推远端、不做 P1。

## 1. 版本核对

- 核对时安装副本 / 仓库产物一致：
  - `window.js`：`13b63138…`（第 19 轮）
  - native shell：`5223985b…`（第 18 轮构建，**不是** 57aa70e8）
- 运行进程启动时间 17:33，晚于安装副本 16:43；版本没有被旧壳覆盖。
- 但 native 522 的 `BUBBLE_STACK_MAX_HEIGHT` 仍是 **1000**；第 16 轮只提到 1000，三卡 + dock 实测 **1064**，所以仍会滚 64px。

## 2. 根因

B 卡实际高度（含提问 textarea）：

```text
254 + 306 + 161 + 6px×2 + 2px + 54px dock = 1064px
```

旧上限 1000，客户端/原生都夹到 1000，卡片区只能滚。

## 3. 修复

- 客户端视口上限：`max(900, screen.availHeight - 16)`，不再 1000；最高 1200。
- 原生 `BUBBLE_STACK_MAX_HEIGHT` 1000 → **1200**，已 `build:native` 并重装。
- 1–3 卡 + dock 在 1080 屏幕内完整显示；只有总高超过屏幕可用高度才滚动。
- 保留同宽/6px、悬停输入条、B、自由输入、↗、TTL/404、1 SSE。

## 4. 验证

```text
typecheck / test 564 PASS
build window 643.78 kB PASS
harness 全 PASS；attention 43/43
cargo check 通过；build:native 通过
```

336×1064 当前 bundle 渲染测量：

```json
cards: 253.94 / 306.38 / 160.69
stack: client 1010, scroll 1010, overflow auto -> 无滚动
dock: 54
```

- [三卡 + 输入条完整显示（336×1064）](three-cards-dock-336x1064.png)

## 5. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round20-20261201-174120`
- `window.js`：`f829184850e8017ae1f5e39deed79ba856d4929618d722a94407b9c4818fad40`
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 安装副本与仓库一致；原生已 `build:native` 后重装。
- 重启作业：`com.dsh.commander.height1200.restart.20261201`，90s 后执行。

## 6. 回滚

```bash
git revert 5877f72
# 或从 /tmp/dsh-commander-before-round20-20261201-174120/dsh-commander 重装并重启
```
