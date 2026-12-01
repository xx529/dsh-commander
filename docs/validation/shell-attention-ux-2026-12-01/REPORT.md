# 方案 B · 壳卡体验优化（第 6 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`04771c1`
> 只做卡头归属、进度点、提问交互对齐；不推远端、不做 P1。

## 1. 初始状态

`git status --short` 仅 `docs/design/`、`notes/` 未跟踪；未覆盖他人改动。

## 2. 行为对照

| 用户反馈 | 本轮实现 |
|---|---|
| 卡头只有工作区/空任务/短 id | 统一 `工作区 · 会话标题`；有任务时再加 `任务 · 标题`。`sessionTitle` 由 Host 异步从 `readSessionTitles()` 补齐；仅标题缺失时才退回短 id；无会话的派发显示「新会话/附加会话」 |
| 长标题 | context/task/title 全部 `nowrap + ellipsis`，`title` 属性保留全文 |
| 三色点重复文字 | 题号只用圆点：蓝=当前、绿=已答、灰=跳过；删除「已答 N · 跳过 N · 未答 N」「提问 1/3」等文本 |
| 三处 1/1、1/3 语义 | 题目进度只由圆点表达；底部队列位置明确写「卡 1/N」；顶部不再放卡位置/待处理总数 |
| 单选/多选无区分 | 单选 `role=radio` + 圆点；多选 `role=checkbox` + 方点；多选保留「可多选」提示 |
| 上下重复上一题/下一题 | 删除正文 `.dshcn-attn-qnav`，只保留 footer 一处 |
| 选项后不跳题 | 单选选项点击后 80ms 自动进下一题；多选**不自动跳**（与原生多选一致，等用户点「下一题」）；自定义回答失焦后自动进下一题（点到选项时不抢跳） |
| 任何题都显示提交 | 只有最后一题出现「提交」；非末题只出现「下一题」；跳过仍保留 |

### 1/1 与 1/3 的最终口径

- **卡队列**：底部 `卡 1/2`（当前卡 / 队列总卡数）。
- **题目**：题号只用蓝/绿/灰圆点；当前题蓝、已答绿、跳过灰；不再出现「提问 1/3」文字。
- **待处理总数**：peek 顶部 `待处理 N`；card 顶部不再重复。

## 3. 改动文件

- `src/host/index.ts`：`resolveSessionContext` 异步读 `readSessionTitles`，补 `sessionTitle`。
- `src/host/native/session-context.ts`：resolver 支持 Promise。
- `src/host/native/approval-bridge.ts` / `question-bridge.ts`：首帧先发卡，异步上下文返回后按同 id 重发 `native.*` 事件补标题；不阻塞首次展示。
- `src/client/BubbleAttention.tsx`：卡头 context/task、三色点、radio/checkbox、自动跳题、末题提交、去重复切题。
- `src/client/BubbleApp.tsx`：peek 传入队列草稿/页码，三色点与 card 一致。
- `src/client/window-styles.ts`：卡头省略、灰=跳过、单选/多选指示器、选项行布局。
- 单测/harness：`native-approval`/`native-question` 异步标题；`attention.test.ts` sessionTitle；`attention.mjs` 卡头三字段、无短 id、三色点、radio/checkbox、单选自动跳、多选不跳、末题提交、无重复按钮。

## 4. 验证结果

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           532/532 PASS
pnpm --filter dsh-commander build          window 621.76 kB PASS
pnpm --filter dsh-commander build:native   release PASS（Rust 未改）
cargo check / cargo build                  PASS（仅既有 5 个 warning）
harness                                    attention 21/21, quick 10/10, 全套 PASS
```

- release 壳 SHA：`29e54dea5ad798ab92911213e6f3b1207b53413bc0646de4a8cdfe05d8e93d03`
- 安装副本 `lib/window.js` SHA：`c091baff22a525662d2c524efdcc73e369f213a9ae98e26478ed0f8ecd7882ee`
- 安装副本 `new EventSource` 计数：**1**
- 安装后实机 WebKit 连接：**3 条**（3 窗口 × 1 条 SSE）

### 静态截图（380×520 / 336×124，jsdom 外的真实 Chrome 布局）

![peek 336×124](peek-336x124.png)
![card 380×520](card-380x520.png)

## 5. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round6-20261201-102025`
- 安装方式：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`）；安装副本已更新。
- 重启作业：`com.dsh.commander.ux.restart.20261201`，独立 launchd，最终消息后 90s 退出/重开；日志 `restart-smoke.log`，截屏 `after-restart.png`。
- 重启会中断当前会话；这是为了让 Host 的异步 sessionTitle 与新窗口代码一起生效。

## 6. 用户复测项（未确认不算通过）

1. 提问/审批/派发 peek 与 card 卡头能直接看到 **工作区名 + 会话标题**；有任务时看到任务标题；不再只显示短 id。
2. 题目只有三色点，无重复计数；底部只显示「卡 1/N」。
3. 单选圆点、多选方点；单选点选后自动下一题；多选留在本页；自定义填写失焦后自动下一题。
4. 非末题只有「下一题」，末题才出现「提交」；上下没有重复的上一题/下一题。
5. 长标题以省略号截断，悬停可看全文；336×124 与 380×520 都清晰。
6. 提交/回车路径仍正常（第 5 轮修复不回归）。

## 7. 回滚

```bash
git revert 04771c1
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round6-20261201-102025/dsh-commander
# 重启 DSH
```

存储域数据保留在 `~/.dsh/storages`（域 commander），重装可读回。
