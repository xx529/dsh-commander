# 壳卡平铺 / 完整审批信息 / 黄色主题（第 10 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`2d3c638`
> 不推远端、不做 P1。另有 **未跟踪/未提交的 `src/host/config.ts`、`schema.ts` 改动（派发确认超时可配置）属于他人工作**，本轮未纳入 commit、未覆盖。

## 1. 去掉展开

- 删除 peek 右侧「展开」入口；`BubbleApp` 不再有 card 分支，`expanded` 不再能置 true。
- `BubbleAttentionCard` 代码保留作为死代码/后续复用，但**没有任何入口**；报告明确说明。
- 所有操作在平铺卡上完成；`在面板中处理` 入口保留。

## 2. 多卡平铺

- 同一浮窗内按优先级纵向平铺所有 pending 卡；每张独立 header/计时/动作。
- 无圆点、无 `1/N`、无切换/新卡 banner；新卡自然追加。
- 每张卡独立 `sendingKeys`，审批/提问/派发可分别操作。
- 原生新增 `set_bubble_stack(height)`：宽 336，高 124..560，按卡数与类型估算；超过 560 时浮窗内部滚动。
- 单卡：审批约 300 高、提问约 210、派发 160；多卡累计但封顶 560。
- 平铺后题号仍用三色点（蓝当前/绿已答/灰跳过），不再有题号文字或卡队列 `卡 1/N`。

## 3. 审批完整信息 + 黄色

- Host 从 `tool/call` 事件按 `sessionId + callId` 读取完整 `arguments`：
  - bash → 完整 `command`（保留多行）；
  - 其它工具 → 格式化后的完整参数。
- `displayReason` 支持本地化对象（zh/en/...），不再丢失成空串。
- 审批 peek 展示：工作区/会话标题、任务标题、完整 reason（换行、不省略）、工具名、命令全文；命令区块内部滚动。
- 审批主色从红改为 DSH warning 黄 `#f0c674`（对齐原生审批卡 `--dsw-alias-state-warn-*`）；提问蓝/派发紫保持区分。
- 提问完整题干/选项不再省略；长文本换行。

## 4. 验证

```text
typecheck                              PASS
test                                   541/541 PASS
build                                  window 618.49 kB PASS
build:native                           PASS
cargo check / cargo build              PASS（仅既有 5 个 warning）
harness                                attention 21/21
                                       approval-reject 5/5
                                       peek-actions 12/12
                                       expired-click 4/4
                                       quick 10/10，全套 PASS
```

新增/重写：
- `attention.mjs`：三卡同时平铺、顺序 approval→question→dispatch、完整 reason/工具/命令、黄色、无展开/card、无 `1/N`、单选自动跳/多选/末题提交、各卡独立操作、`set_bubble_stack` 高度。
- `peek-actions.mjs`：三类操作都在平铺卡完成，不出现 card；stack 高度 >124。
- `native-approval.test.ts`：本地化 reason + 异步 toolDetail。
- TTL/404/派发超时单测继续通过。

![三卡平铺 336×560](stack-3cards-336x560.png)

## 5. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round10-20261201-121855`
- `plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`）
- 安装副本 `window.js` SHA：`a51dd165ed57a8eca7f48d0ce2a73ba1036226aaf593470bcfba2353eaa7c2d4`
- 原生 release 壳 SHA：`6ad750be890920318ce9b3d38c3e405e960407fb450fae9899f1f493a303dc92`（含 `set_bubble_stack`）
- 安装后 WebKit SSE：**3 条**
- 重启作业：`com.dsh.commander.stack.restart.20261201`，90s 后执行
- 日志：`restart-smoke.log`；截屏：`after-restart.png`

## 6. 用户复测

1. peek 无「展开」，所有操作可直接完成；
2. 审批能看全 reason、bash 工具与完整命令，颜色为 DSH 黄；
3. 提问题干/选项完整；
4. 2+ 张卡同时平铺、可分别操作；多到超过 560 高时内部滚动；
5. 第 9 轮 TTL 可点/404 提示/派发超时注入，以及第 6/7 轮卡头/工作区/进度点不回归。

## 7. 回滚

```bash
git revert 2d3c638
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round10-20261201-121855/dsh-commander
# 重启 DSH
```
