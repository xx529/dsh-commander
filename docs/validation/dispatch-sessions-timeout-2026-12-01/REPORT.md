# 派发会话列表加载修复（第 4 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`本轮会话加载提交`
> 不推远端、不做 P1。

## 1. 实测耗时（真实 Host）

`GET /commander/sessions?workspaceId=…&limit=20`：

| 工作区 | HTTP | 耗时 |
|---|---|---|
| dsh-commander | 200 | **2.263s** |
| dsh-task-gantt | 200 | 1.221s |
| commander | 200 | 1.647s |
| .dsh | 200 | 0.743s |

- `limit=20` 已生效（响应 `truncated:true`），但 Host 仍在几秒级。
- 前端 2.5s 超时与 dsh-commander 的 2.263s 几乎贴边，慢一点就误判失败；用户重试多次仍失败。

## 2. 改动

- 超时 2.5s → **10s**；加载中显示「加载中…」且 `aria-busy`。
- 失败分类：
  - 超时 →「会话列表加载超时，可重试或改用新会话」；
  - 接口错误 →「会话列表加载失败，可重试或改用新会话」；
  - 空列表 →「该工作区没有可附加的会话」。
- 保留重试按钮；重试会清掉缓存。
- 成功结果按 workspace 缓存 **30s**；切回同一工作区立即复用。
- `store.listSessions(workspaceId, signal)` 支持 AbortController；切工作区/关 picker 取消旧请求。
- 修复 inline listSessions 回调每次父刷新都重建导致反复 abort/重载（`useCallback`）。
- 仍 limit=20，按 `lastActiveAt/createdAt` 倒序。
- 卡头去 id、候选名回填、选择式目标、候选一键、提交协议、超时自动移除、B/同宽/6px/悬停输入/自由输入/TTL/404/1 SSE 保留。

![会话选择/目标](session-picker.png)

## 3. 验证

```text
typecheck / test 565 PASS
build window 658.66 kB PASS
harness 全 PASS；attention 52/52 + dispatch-timeout 1/1
cargo check PASS
```

- 主文案无 uuid/session id；推荐目标缺失名称由候选补齐。
- attach 会话下拉含标题/未命名，不含 session id 文本；new 不渲染会话下拉。
- 会话请求 signal 透传、切工作区 abort、超时/错误/重试状态已实现。
- limit=20 单测仍覆盖。

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-dispatch-select-20261201-220916`
- `window.js`：`68f1bfe57bc535dc7aef5a51c6d5b66c8084857cd6a6e2788e4c56c59b08cd06`
- native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 安装副本与仓库一致。
- 重启作业：`com.dsh.commander.sessions.restart.20261201`，90s 后执行。

## 5. 回滚

```bash
git revert 本轮会话加载提交
# 或从 /tmp/dsh-commander-before-dispatch-select-20261201-220916/dsh-commander 重装并重启
```
