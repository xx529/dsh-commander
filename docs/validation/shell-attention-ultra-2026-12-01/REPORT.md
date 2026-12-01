# 三卡 + 输入条：rawHeight 与超紧凑档（第 22 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`本轮超紧凑提交`
> 不推远端、不做 P1。

## 1. 诊断

第 21 轮 compact 触发条件用的是 `stackHeight`，而 `stackHeight` 已被 `viewportLimit` 夹紧；真实内容比视口高时，`stackHeight + 66 > viewportLimit` 只在夹紧后成立，进入 compact 后若实际卡仍比屏幕高，继续滚。

本轮改为保留 **rawHeight**（未夹紧的实际卡高）：
- compact 触发：`rawHeight + 66 > viewportLimit`；
- ultra 触发：compact 后仍 `rawHeight + 66 > viewportLimit`；
- `stackHeight` 仍夹紧用于窗口目标。

336px 渲染：

| 视口 | 模式 | 卡高 | stack client | stack scroll | dock |
|---|---|---|---|---|---|
| 600 | ultra | 185.38 / 219.31 / 112.19 | 546 | 546 | 54 |
| 900 | ultra* | 185.38 / 219.31 / 112.19 | 846 | 846 | 54 |
| 1080 | ultra* | 185.38 / 219.31 / 112.19 | 1026 | 1026 | 54 |

*Chrome 无头 `screen.availHeight` 固定 600，故 900/1080 也进 ultra；真实 900+ 屏只进 compact，空间更大。

## 2. 方案

- 两档压缩：
  - compact：header/命令预览 94→54/选项/自定义框/按钮留白；
  - ultra：再压 header/命令 38/选项 54/自定义 54/按钮，字体小一档。
- 只压留白和预览高度；标题/任务名/上下文不截断，命令/选项/自定义框内部可滚动。
- 仍装不下时 stack 内部滚动兜底。
- 保留 B、同宽 2px、6px、悬停输入条、↗、自由输入、TTL/404、1 SSE。

## 3. 验证

```text
typecheck / test 564 PASS
build window 648.08 kB PASS
harness 全 PASS；attention 44/44
cargo check PASS（本轮未改 Rust；native 35d1ef9f）
```

- [三卡 + 输入条 336×900](three-cards-ultra-336x900.png)
- [三卡 + 输入条 336×600](three-cards-ultra-336x600.png)

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round22-20261201-181212`
- `window.js`：`4748f2692cccb97b3c86695dc2404e14919dee5826b51ba4d9c661072f885968`
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 重启作业：`com.dsh.commander.ultra.restart.20261201`，90s 后执行。

## 5. 回滚

```bash
git revert 本轮超紧凑提交
# 或从 /tmp/dsh-commander-before-round22-20261201-181212/dsh-commander 重装并重启
```
