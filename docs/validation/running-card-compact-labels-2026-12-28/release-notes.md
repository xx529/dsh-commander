# v0.5.26 — 运行中任务卡：token 只留数值，上下文移到会话标题后

## 调整

- 顶行 runtime 角标：`⏱ 时长 · N 步 · 本轮 12.3k tokens` → `⏱ 时长 · N 步 · 12.3k`（只留数值；无数据 `—`；完整说明保留在 badge tooltip）。
- 上下文占用百分比：从卡片主标题后移到身份网格的会话行、紧跟会话标题后，只显示 `47%`（无数据 `—`）；tooltip 与 aria-label 保留完整口径。
- 非运行中卡 / 紧凑卡不变；token 与上下文的口径、SSE 实时刷新、缺失降级不变。

## 验证

- typecheck PASS；全量测试 **1334/1334**；build / build:native / verify-bundle PASS。
- 全量 Client harness 37 脚本 **1424/1424**（`board-unified-card` 29/29）。
- 真实 Chrome 暗/亮 × 252/220/196/164 几何断言 **144/144**，无横向溢出/截断。

## 生效

仅 Client 半更新（`lib/client.js`、`lib/window.js`；Host / native 未改）；安装后请手动 **⌘Q 完全退出并重开 DSH** 生效，未自动重启。`engines.dsh` 不变。

完整证据：`docs/validation/running-card-compact-labels-2026-12-28/REPORT.md`。
