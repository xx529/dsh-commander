# 派发卡去 ID 化 + 目标选择式 + 会话列表超时（第 3 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 当前代码提交见目录提交
> 不推远端、不做 P1。

## 1. 根因

1. 卡头 `sessionLabel` 在无标题时退回 `shortSessionId`；推荐目标名称又只读 `recommendation.workspaceName`，而真实名字在候选行里，导致「未识别工作区 / 未命名会话」。
2. `dispatchListSessions` 是内联函数，父组件每秒刷新时引用变化，effect 反复 abort/重新请求；请求也没有 UI 超时，慢接口表现为永久「加载中」。

## 2. 改动

- `attention.ts` 组装 dispatch item 时，推荐目标名称/标题缺失则按 sessionId/workspaceId+mode 从候选行补齐。
- `sessionLabel` 不再回退 session id；无标题统一「未命名会话」，new 显示「新会话」。
- 目标/候选只显示名称 + 标题；workspace 下拉显示名称，路径只放 option title。
- 自定义目标：启用工作区下拉 + new/attach + attach 会话下拉；不手填。
- 会话列表：
  - 仍由 Host 接口 `limit=20` 返回（`BINDING_SESSION_LIMIT=20`）；
  - `store.listSessions(workspaceId, signal)` 支持 AbortController；
  - 切换工作区/关闭 picker 会 abort 上一个请求；
  - **2.5s 超时**后显示失败态 + 「重试」按钮，不会一直加载；
  - 列表按 `lastActiveAt/createdAt` 倒序。
- 提交仍用真实 id 走 `buildDispatchActionMessage('custom')`，协议不变。
- 超时自动移除、派发卡无「打开会话」、B/同宽/6px/悬停输入/自由输入/TTL/404/1 SSE 保留。

## 3. 截图

- [改进前：手填 + 裸 id](before-manual-inputs.png)
- [改进后：名称 + 下拉选择](after-select-picker.png)

## 4. 验证

```text
typecheck / test 565 PASS
build window 657.93 kB PASS
harness 全 PASS；attention 52/52 + dispatch-timeout 1/1
cargo check PASS
```

- 主文案断言无 `session-9876543210`/`425e43bd`/`w2`。
- 推荐目标缺失名称时由候选补齐；目标含工作区名/附加会话/派发目标会话。
- attach 模式加载会话标题（未命名显示降级），下拉不含 session id 文本；new 模式不渲染会话下拉。
- 超时请求有失败态/重试；harness 会话路由覆盖加载。

## 5. 安装/重启

- 备份：`/tmp/dsh-commander-before-dispatch-select-20261201-220916`
- `window.js`：见 installed-sha.txt
- native：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 重启作业：`com.dsh.commander.dispatchselect.restart.20261201`，90s 后执行。

## 6. 回滚

```bash
git revert 本轮派发提交
# 或从备份目录重装并重启
```
