# 派发卡超时清理、目标信息与自定义目标（第 1 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`e576cbb`
> 不推远端、不做 P1。

## 1. 根因

- Host 的 timeout notifier 只注入提醒，注释明确「卡片保留，仍等待人工确认」；Bubble 卡没有到期清理，所以一直像等确认。
- B 平铺卡的派发 body 只显示 `workspaceName / mode`，没有 session 标题、候选、置信度/原因或选择入口。

## 2. 改动

### 超时
- `AttentionItem.expired` 对 dispatch 也生效；卡片先进入只读/超时提示。
- BubbleApp 在 `expiresAt` 到期后把该 dispatch 加入本地 `dismissed`，自动移除，不再像待确认。
- 不自动派发、不改任务状态；Host 的提醒注入逻辑不变。

### 目标信息
- 主目标显示：`工作区名 · 模式 · 会话标题/新会话`。
- 增加：置信度、原因。
- 列出全部 `pendingDispatch.candidates`（工作区名、模式、会话标题/新会话、概率），长名称 tooltip。
- 增加「选其他目标」：候选一键确认；也可手工填工作区名/ID/路径、new/attach、session。
- 自定义目标仍走 `buildDispatchActionMessage('custom', pending, target)` → 普通 `[dispatch-confirm]` 消息，协议不变。
- 派发卡仍不显示「打开会话」；B/同宽/6px/悬停输入/自由输入/TTL/404/1 SSE 保留。

![派发卡目标与候选](dispatch-target-candidates.png)

## 3. 验证

```text
typecheck / test 565 PASS
build window 655.45 kB PASS
harness 全 PASS；attention 51/51 + dispatch-timeout 1/1
cargo check PASS
```

- attention 新增：目标含工作区/附加会话/session 标题；候选含名称与概率；选其他目标打开 picker。
- dispatch-timeout：`expiresAt` 已过时卡片自动移除。
- 单测已有 `buildDispatchActionMessage('custom')` 协议覆盖。

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-dispatch-fix-20261201-184151`
- `window.js`：`0c5338dee1b3a26b2c17e379661a042dd6b3c8b518b39d09c95d562988465f76`
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 重启作业：`com.dsh.commander.dispatchfix.restart.20261201`，90s 后执行。

## 5. 回滚

```bash
git revert e576cbb
# 或从 /tmp/dsh-commander-before-dispatch-fix-20261201-184151/dsh-commander 重装并重启
```
