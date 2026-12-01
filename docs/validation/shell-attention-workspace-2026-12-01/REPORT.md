# 方案 B · 非 commander 会话卡头工作区映射（第 7 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`2685df8`
> 只修工作区名映射与文案对齐；不推远端、不做 P1。

## 1. 版本核对结论：新版已生效，不是未安装

用户截图里出现的 `卡 1/1`、`00:16 收起`、两段式「工作区 · 会话标题」都是第 6 轮元素，说明运行的是新窗口，不是旧进程/旧缓存。核对数据：

| 项 | 值 |
|---|---|
| 安装副本 `lib/window.js` SHA | `c091baff22a525662d2c524efdcc73e369f213a9ae98e26478ed0f8ecd7882ee`（第 6 轮） |
| 安装副本 `new EventSource` | **1** |
| WebKit 到 Host 的 SSE 连接 | **3 条**（3 窗口 × 1） |
| 运行壳 | 安装目录 `~/.dsh/profiles/desktop/node_modules/dsh-commander/native/...`，health `nativeShell:"running"` |

因此「—」的根因是 **Host 归属映射缺 htDot 会话**，不是版本未生效。

## 2. 根因

旧 `resolveSessionContext` 只从以下来源取 workspace：

1. `stores.sessions` 的 `SessionLinkRecord`；
2. 该 link 的 task workspace；
3. 指挥官自身 workspace。

htDot 会话（`workspaceId 0f3919bd-c469-4d6e-b8e4-182bb9fdb010`，`htdot-project`）不是 commander 任务工作会话，不在 `SessionLinkRecord` 中，所以 `workspaceId` 为空、`workspaceName` 缺失，客户端旧兜底显示「—」。

## 3. 修复

新增纯函数 `resolveWorkspaceContext()`（`src/host/native/session-context.ts`），优先级：

1. commander task / commander 自身的 preferred workspace；
2. DSH `workspaceRegistry` 中 `sessionIds` 包含当前会话；
3. 会话 header 的 `cwd` 落在 registry 工作区 path 下（最长路径优先）；
4. commander `stores.workspaces` 按 id/path 兜底；
5. 仍无匹配 → 用 **cwd 目录名**（如 `htdot-project`）；
6. 连 cwd 都没有 → 客户端显示「未识别工作区」，**不再显示破折号**。

Host 同时通过 `readSessionsByIds()` 读取会话 header 的 `cwd` 和 title；读不到 header 时回退 `readSessionHeaders()` / `readSessionTitles()`。返回仍异步补 `sessionTitle`，因此首帧不会阻塞。

客户端 `workspaceLabel()` 最后兜底改为 `未识别工作区 / Unknown workspace`。

## 4. 卡内文案与单题行为

- **「下一步」**：不是残留，是 wire 里的 `question.header`；原生 `QuestionComposer` 也把它显示在题干上方的 eyebrow（`css.eyebrow`）。保留，样式为小号灰字。
- **「跳过本题」→「跳过」**：原生确实有 skip action，但 label 是「跳过」；本轮缩短对齐，不再显得像多余提示。
- **1/1 单题**：点选后**明确停在本题**，出现「提交」，不自动提交、不自动跳题；这与原生一致（原生仅 `multiSelect !== true && index < last` 才自动进下一题；最后一题 index 不变）。
- **多选**：不自动跳，保留「下一题」由用户确认；与原生多选一致。
- **去掉的重复项**：正文重复的上一题/下一题已在上轮删除；现在只有 footer 一处。

![htDot peek 336×124](peek-htdot-336x124.png)
![htDot card 380×520](card-htdot-380x520.png)

## 5. 验证

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           537/537 PASS
pnpm --filter dsh-commander build          window 621.85 kB PASS
pnpm --filter dsh-commander build:native   PASS（Rust 未改）
cargo check / cargo build                  PASS（仅既有 5 个 warning）
harness                                    attention 23/23, quick 10/10, 全套 PASS
```

新增单测：
- registry sessionIds → `htdot-project`；
- 无 sessionIds 时 cwd 子目录 → `htdot-project`；
- preferred commander workspace 优先；
- 映射失败 → cwd basename；
- 无 cwd/id → 空名（客户端显示「未识别工作区」）。

Harness 新增 1/1 单题：点选后停留本题、出现提交、无下一题；并验证 htDot 卡头 `htdot-project · 查看项目接口与钉钉联系人`。

## 6. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round7-20261201-103229`
- 流程：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`）
- 安装副本 `lib/window.js` SHA：`3143734fb57a1636c9fe812bdc505188e493e1b66ce97a27042d5fec3340fc2d`
- 安装后 WebKit SSE：**3 条**
- 重启作业：`com.dsh.commander.workspace.restart.20261201`，最终消息后 90s 退出/重开；日志 `restart-smoke.log`，截屏 `after-restart.png`。

> Host 侧的 workspace 映射必须重启后才生效；仅更新窗口 bundle 不够。

## 7. 用户复测

1. htDot 等非 commander 会话卡头显示真实工作区（如 `htdot-project`），不再是「—」；
2. 会话标题、任务标题仍按第 6 轮规则显示；
3. 「下一步」是问题 header，保留；「跳过」是原生 skip，保留；没有重复的上一题/下一题；
4. 1/1 单题点选后停在本题，点「提交」；多选不自动跳；
5. 336×124/380×520、Esc、提交/回车路径不回归。

## 8. 回滚

```bash
git revert 2685df8
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round7-20261201-103229/dsh-commander
# 重启 DSH
```

存储域数据保留在 `~/.dsh/storages`（域 commander），重装可读回。
