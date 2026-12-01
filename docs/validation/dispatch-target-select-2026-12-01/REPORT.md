# 派发卡去 ID 化 + 目标选择式（第 2 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`b15e3e0`
> 不推远端、不做 P1。

## 1. 根因

上一轮的目标 line 仍用 `workspaceName ?? workspaceId`、`sessionTitle ?? sessionId` 兜底；自定义目标是三个文本框。用户看到裸 UUID/session id，且必须手填。

## 2. 改动

- 主目标只显示名称：
  - 工作区：`name`，缺名显示「未识别工作区」，不显示 id；
  - 会话：`sessionTitle`，缺标题显示「未命名会话」，不显示 session id；
  - 任务：标题，不显示 task id；id 只保留在数据/选择 value 中，不进入主文案。
- 目标行收敛为：`工作区名 · 模式 · 会话标题/新会话`，另显示置信度、原因。
- 自定义目标改为选择式：
  - 工作区下拉：来自已启用工作区，显示名称，路径只放 option title；
  - 模式 new/attach；
  - attach 时异步加载该工作区根会话，按最近活跃排序，下拉只显示标题（无标题=未命名会话）；new 时隐藏会话；
  - 不提供手填 id/路径。
- 候选列表只显示名称/标题/模式/概率，点击仍一键确认。
- 提交仍用选中真实 `workspaceId/sessionId` → `buildDispatchActionMessage('custom', pending, target)`，确认协议不变。
- 超时自动移除、派发卡无「打开会话」、B/同宽/6px/悬停输入/自由输入/TTL/404/1 SSE 保留。

## 3. 截图

- 改进前（手填 + 裸 id）：[before-manual-inputs.png](before-manual-inputs.png)
- 改进后（目标 + 下拉选择）：[after-select-picker.png](after-select-picker.png)

## 4. 验证

```text
typecheck / test 565 PASS
build window 657.01 kB PASS
harness 全 PASS；attention 52/52 + dispatch-timeout 1/1
cargo check PASS
```

- 断言主文案不含 `session-9876543210`/`425e43bd`/`w2`；
- attach 模式会话下拉含「派发目标会话」/「未命名会话」，不含 session id 文本；
- 工作区下拉来源为已启用工作区，new 模式不渲染会话下拉；
- 选中值仍是真实 id（value），提交协议由既有 `buildDispatchActionMessage('custom')` 单测覆盖。

## 5. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-dispatch-select-20261201-220916`
- `window.js`：`a7df3f81e9b642c169bff5f5232275d5b31fc32980642e8339e567fac7c456c4`
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 重启作业：`com.dsh.commander.dispatchselect.restart.20261201`，90s 后执行。

## 6. 回滚

```bash
git revert b15e3e0
# 或从 /tmp/dsh-commander-before-dispatch-select-20261201-220916/dsh-commander 重装并重启
```
