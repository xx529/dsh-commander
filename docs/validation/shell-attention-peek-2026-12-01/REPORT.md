# 壳卡 peek 直接操作 / 取消 TTL 禁点 / 派发超时提醒（第 9 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`df584d3`
> 不推远端、不做 P1。

## 1. 第 8 轮审批单点改动核对

已存在且已安装：

- git：`02967ff fix: 审批卡改为一次点击批准`；
- 安装副本 `window.js` SHA `53e81cd…`，其中「确认允许」字符串 **0**；
- 本轮安装前运行副本同样是 `53e81cd…`，不存在“只改工作区未安装”的情况。

## 2. 取消 TTL 禁点

- 审批/提问 Host bridge 的 10m 定时器现在**只写日志**，不再把 `stale=true` / `canAnswer=false`。
- 客户端不再用 `staleAt` 推导 stale；卡片超过 10 分钟仍可点。
- 点击后 Host 若已无此请求（404）：显示「请求已过期或已处理，无法再从这里回答；请查看对话」，**不提前置灰、不静默收卡**。
- `dismiss/收起` 逻辑保留；不再有 TTL 触发的只读灰卡。

## 3. 派发超时注入

- 30m TTL 从“硬失效”改为**提醒阈值**：待确认决策保留，卡片不自动隐藏；旧决策仍可按用户/commander 流程处理。
- 新增 `src/host/dispatch/timeout.ts`：到点向 commander 注入一条上下文，含：
  - `taskId/taskTitle/decisionId`
  - 推荐目标与全部候选（workspace / mode / sessionTitle）
  - `createdAt/expiresAt/注入时刻`
  - “卡片保留、Host 未自动派发、未改任务状态”
  - “请自行决定继续等待或重新 dispatch；不得无确认直接派发”
- 注入只调用 `deliverContextMessage`，**不调用 dispatch、不改任务状态**。
- 壳卡超时后仍可点「采用建议/取消」；card 显示“等待确认超时，已提醒 commander”的提示，不再 readOnly。
- 面板里的旧 `DispatchCard` 倒计时样式未在本轮改动；本轮验收目标是壳卡链路。

## 4. peek 直接操作

| 类型 | peek 336 宽度下的操作 |
|---|---|
| 审批 | 直接「允许本次 / 拒绝」，一次点击；无「确认允许」 |
| 派发 | 直接「采用建议 / 取消」；采用建议在 peek 一次点击发送（card 仍保留两步确认，供完整查看时使用） |
| 提问 | 当前题干 + 选项直接点击；单选自动进下一题、多选停留；`跳过/上一题/下一题/提交`；仅末题提交 |

- 提问 peek 使用新的 native `question` 模式：**336×190**，避免 124 高度挤压选项；选项区域仍可内部滚动。
- 审批/派发 peek 保持 **336×124**。
- card 仍保留为完整信息/复杂项处理；但不再是操作前置。
- 第 6 轮卡头/三色进度点、第 7 轮工作区映射、单选/多选/自动跳题均保留。

![审批 peek](peek-approval-336x124.png)
![提问 peek](peek-question-336x190.png)
![派发 peek](peek-dispatch-336x124.png)

## 5. 验证

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           540/540 PASS
pnpm --filter dsh-commander build          window 627.78 kB PASS
pnpm --filter dsh-commander build:native   PASS
cargo check / cargo build                  PASS（仅既有 5 个 warning）
harness                                    attention 23/23
                                           approval-reject 5/5
                                           peek-actions 12/12
                                           expired-click 4/4
                                           quick 10/10，全套 PASS
```

新增测试：
- `dispatch-timeout.test.ts`：超时注入文本/一次注入/不自动派发/新决策取消旧提醒。
- `peek-actions.mjs`：审批允许、提问选项+提交、派发采用全部在 peek 完成，全程不出现 card；提问使用 `question` 模式。
- `expired-click.mjs`：staleAt 过期仍可点，Host 404 显示明确过期提示且不静默收卡。
- TTL 单测改为“过期仍可 resolve”。

## 6. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round9-20261201-114434`
- 流程：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 安装结果：`application: restart-required`（`unmanaged-plugin`）
- 安装副本 `window.js` SHA：`00b145e20ea2ebbc5507eb60f3c2d1bf1f183b2c70099be72984804fe1b9ee54`
- 原生 release 壳 SHA：`b9ef5aca188125afee0895298a94af2f99f378ef8a184ad332fa2610ece54a7a`（新增 `question` 模式/190 高）
- 安装后 WebKit SSE：**3 条**
- 重启作业：`com.dsh.commander.peek.restart.20261201`，最终消息后 90s 执行
- 日志：`restart-smoke.log`；截屏：`after-restart.png`

## 7. 用户复测

1. 审批/提问卡放置 >10 分钟仍显示按钮；点底层已失效的卡时出现明确“请求已过期”提示；
2. 派发确认超时后 commander 收到带 task/候选/时间的 context，任务没有被自动派发；
3. 审批允许/拒绝、派发采用/取消、提问选项+提交都能直接在 peek 完成，不展开 card；
4. 提问 peek 变高到 336×190，选项可见/可滚动；审批/派发仍 124；
5. 第 6/7 轮卡头、三色点、单选/多选/自动跳题不回归。

## 8. 回滚

```bash
git revert df584d3
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round9-20261201-114434/dsh-commander
# 重启 DSH
```

存储域数据保留在 `~/.dsh/storages`（域 commander），重装可读回。
