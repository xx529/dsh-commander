# 审批/提问卡「打开会话」（第 18 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`本轮打开会话提交`
> 不推远端、不做 P1。

## 1. 根因

B 平铺卡（`BubbleAttentionPeek`）没有 open-session 入口；旧的非平铺卡和页内审批/提问卡已有 `openSession`，但壳气泡未接线。

## 2. 改动

- B 卡头新增 24px `↗` 按钮，仅审批/提问渲染；派发卡不渲染。
- 点击走现有**安全宿主能力** `open_session_window`，参数带 `sessionId` + `workspaceId`；原生签名增加可选 workspace 并拼到会话窗 URL，窗口 `set_focus` 带到前台。
- 不重新引入第 3 轮删除的 `focus_dsh`，不新增 ACL。
- 失败（invoke reject）在卡内显示「无法打开会话，请确认会话仍存在后重试」，不影响卡上其它操作。
- 保留免展开、B 样式、同宽/6px、悬停不灭卡、输入条共存、三色点、TTL/404、派发超时注入、每窗 1 条 SSE。

## 3. 验证

```text
typecheck                         PASS
test                              564/564 PASS
build                             window 642.74 kB PASS
build:native                      PASS（原生签名加 workspace）
harness                           全 PASS；attention 43/43
cargo check                       PASS（既有 5 warning）
```

attention 新增：
- 审批/提问有 `.dshcn-attn-b-open`，派发没有；
- 点击 `open_session_window` 参数 `{sessionId:'session-1234567890', workspaceId:'w1'}`；
- fake invoke reject 时卡内错误提示、卡不消失。

## 4. 真机截图

真机提问卡（顶部右侧 `↗`，下方自由输入框）：

- [real-question-open-session.png](real-question-open-session.png)

## 5. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round18-20261201-164340`
- `window.js`：`6975b54bfdc056f2b813ac3f1a8232d1e247c0a1a30bc8b8a320db64868c9720`
- native shell：`5223985b1be07b95220f33893bf35ad5698c62435da3683fedef417284b8b865`
- 原生已 `build:native` 后重装（避免只改 JS）。
- 重启作业：`com.dsh.commander.opensession.restart.20261201`，90s 后执行。

## 6. 回滚

```bash
git revert 本轮打开会话提交
# 或从 /tmp/dsh-commander-before-round18-20261201-164340/dsh-commander 重装并重启
```
