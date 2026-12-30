# 修复：任务卡评论区空态 —— `normalizeTaskDetail` 丢了 detail.comments（v0.5.55 · 2026-12-30）

- 用户实测：任务 `task_mya7ajja77b6a9`（「调研 MiniCPM-o 5.5 架构、实时推理与智能体设计」，Research，running 第 2 轮，version 12）在**任务详情时间线**有第 1 轮的两条评论 / 回复，**任务卡评论区**（CommentTray）却显示「还没有评论，写下第一条吧。」。
- 基线：`74163ca`（v0.5.54 发布 + desktop 安装核对之后，工作树无未提交源码改动）。
- 结论：**根因是客户端 `normalizeTaskDetail` 的字段白名单漏了 `comments`**，不是评论数据丢失、不是按轮次 / parentId 过滤、不是 taskId / 缓存 / SSE。
- 生产代码只改 1 处：`packages/dsh-commander/src/client/state.ts:741`。
- 版本：**0.5.55**；发布 / desktop 安装 / 生效方式见 `docs/validation/release-v0.5.55-2026-12-30/REPORT.md`。

## 0. 结论先行

1. **真实数据在**：`task_mya7ajja77b6a9.extra_json.comments` 有 2 条（用户 1 条 + 指挥官回复 1 条）；均为 `round=1`、`status='review'`，`parentId` / `notifiedAt` 正常；任务现在是 `running`、`round=2`。`round=1 / running round 2` 只是"历史轮评论"的展示场景，**不是**空态的原因。
2. **TaskModal 时间线能看到**，因为 detail 的 `timeline` 由 Host `mergeTaskTimeline(task)` 把 comments 投影成 `comment` / `comment_reply` 事件（`task_timeline` 物理表里没有这两条，它们是读时投影）；`TaskModal` 读 `detail.timeline`。
3. **CommentTray 读 `detail.comments`**；真实 Host `GET /commander/tasks/:id` 的响应确实在**顶层**带 `comments`（`handleTaskGet`：`comments: task.comments ?? []`）。但客户端 `normalizeTaskDetail` 是白名单拷贝，只拷了 `timeline` 等字段，**没有拷 `comments`** → `fetchTaskDetail` 返回的 `TaskDetailView.comments === undefined` → CommentTray 的 `detail.comments ?? []` 得 `[]` → 空态。
4. **为什么测试没抓到**：v0.5.54 的 `board-comment-history.mjs` 把 mock 的 `getTaskDetail` 直接写成 `{ ok: true, data: { comments } }`，**绕过了真实的 `normalizeTaskDetail`**；单测测的是 `commentThreadsOf` / 时间格式化，没有覆盖 detail 解包。
5. **修复**：`normalizeTaskDetail` 增加 `comments: arrayOfRecords(record.comments)`（非法/缺省 → `[]`，与同一函数对 timeline / sessions 的约定一致）。同时把 harness 的 mock 改成走真实 `normalizeTaskDetail`，并加真实夹具回归场景。
6. **真实数据 + 真实 client 取数路径复现**：用真实 record + 真实 handler 形状（`comments` 顶层、`timeline` 投影）→ `fetchTaskDetail`：修复前 `data.comments = undefined`、`(data.comments ?? []).length = 0`，同时 `timeline` 的 2 条评论投影仍在（完整复现「详情有、卡上无」）；修复后 `data.comments = Array(2)`。
7. **验证**：typecheck PASS；全量 1478/1478 PASS；build / build:native / verify-bundle PASS；全量 client harness PASS（`board-comment-history.mjs` **57/57**，含真实回归场景）。
8. **仍需用户确认**：0.5.55 安装返回 `restart-required`，未自动重启；请在手动重启后打开 `task_mya7ajja77b6a9` 的卡并点评论，确认显示 2 条（1 用户 + 1 指挥官回复）。若重启后仍空，请先核对已安装 `lib/client.js` SHA = `6a3174b0…8dfb`（0.5.55）。

## 1. 真实数据证据（只读 sqlite 快照，`~/.dsh/storages/commander/commander.sqlite3`，mode=ro）

任务行（`tasks`）：

| 字段 | 值 |
|---|---|
| id / title | `task_mya7ajja77b6a9` / 调研 MiniCPM-o 5.5 架构、实时推理与智能体设计 |
| status / round / version | `running` / `2` / `12` |
| workspace / primarySessionId | `c5980907-a6e6-4552-9f3f-10e336f9fbf2`（Research） / `session-4e3ebe33-4b72-42f9-9ec4-676495429cab` |
| updatedAt / statusEnteredAt | `1798643017447`（2026-12-30 23:03:37 +08） |

`extra_json.comments`（JSON 原样于 `evidence/task_mya7ajja77b6a9.json`；测试夹具 `packages/dsh-commander/tests/client/fixtures/task-mya7ajja77b6a9-comments.json`）：

| # | id | author | round | status | parentId | at | notifiedAt |
|---|---|---|---|---|---|---|---|
| 1 | `cmt_mya9iusx9b8f4a` | user | 1 | review | — | `1798642867569`（23:01:07） | `1798642868128` |
| 2 | `cmt_mya9jlx26c3961` | commander | 1 | review | `cmt_mya9iusx9b8f4a` | `1798642902710`（23:01:42） | （无，指挥官回复正常） |

两条正文（截断预览）：①「同时做两件事…去ubuntu 机器上面看看…GPU…视频，音频和文本…prefill 和 decode…html 的可视化解释」；②「收到，两件事同时安排：① 派人到 Ubuntu 机器实查…② 继续深挖模型层面的实时链路…」。与用户截图 12-30 23:01 的内容一致。

`task_timeline` 表 9 行只有 created / edit / dispatch / status / report / continue 等，**没有** comment 行；detail 的 `timeline` 是 `mergeTaskTimeline(task)` 读时追加 2 条投影（`comment/user/round1` + `comment_reply/commander/round1`）。这解释了为什么"详情时间线有、卡上没有"——**两处本来应该读同一套 comments，但 detail 的一个字段在客户端被丢掉**。

## 2. 复现（真实 record + 真实 handler 形状 + 真实 client 取数路径）

脚本：`repro.mjs`（本目录）；夹具：`packages/dsh-commander/tests/client/fixtures/task-mya7ajja77b6a9-comments.json`。
步骤：读取只读快照的 2 条评论 → 用真实 `mergeTaskTimeline` 构造 handler 会返回的 `timeline`（2 条投影）→ 按真实 `handleTaskGet` 形状把 `comments` 放在**顶层**（与 task 并列）→ 启一个 loopback HTTP 服务并调用**真实 `fetchTaskDetail`** → 比较 before（v0.5.54 的 `state.ts`，用 `git worktree` 在 `74163ca` 检出）与 after（当前修复）。

```
# evidence/repro-before-v0.5.54.txt（节选）
task: task_mya7ajja77b6a9 running round 2 version 12
comments.length = 2
timeline comment projections = comment/user/round1 ; comment_reply/commander/round1
== normalizeTaskDetail(raw) ==
has comments? false | norm.comments = undefined
normalized timeline comment projections = 2
CommentTray 读法 (norm.comments ?? []).length = 0 → 显示空态「还没有评论」
== fetchTaskDetail ... ==
ok = true
data.comments = undefined | (data.comments ?? []).length = 0 | timeline comment projections = 2

# evidence/repro-after-fix.txt（节选）
== normalizeTaskDetail(raw) ==
has comments? true | norm.comments = Array(2)
CommentTray 读法 (norm.comments ?? []).length = 2 → 显示已有评论
== fetchTaskDetail ... ==
ok = true
data.comments = Array(2) | (data.comments ?? []).length = 2 | timeline comment projections = 2
```

真实 live HTTP 尝试：`curl http://127.0.0.1:65408/commander/tasks/task_mya7ajja77b6a9` 返回 **401 Unauthorized**（DSH Web 需登录 token；运行时只给了 origin，没有 token），所以无法在 shell 里直接 replay live API。改用「只读真实 record + 真实 `handleTaskGet` 响应形状 + 真实 `fetchTaskDetail` 请求/解包路径」的 loopback 复现，证据见上；另外用真实 `lib/client.js` 渲染并截图（§5）。

## 3. 逐项排除（不是这些原因）

| 假设 | 核对结果 |
|---|---|
| comments 挂在 `task.comments` / 其它嵌套路径 | 不是。`handleTaskGet` 顶层 `comments`（`src/host/api/routes/handlers.ts:253`）；`TaskDetailView.comments` 也在顶层（`src/client/types.ts:893`）。`CommentTray` 读 `result.data.comments` 的路径正确；问题是 normalizer 没拷。 |
| 只读当前轮 / 按 round 过滤 | `commentThreadsOf` 不看 round / status；`commentWindow` 只按线程窗口；`round` / `status` 只用于显示 chip。评论 round=1 时任务 round=2 仍会渲染（修复后真实夹具 2 条消息 == 2，含 `第 1 轮` / `评论时 · 待验收`）。 |
| 按 status / parentId 丢弃 | 没有过滤。顶层 user 评论 `parentId` 为空；指挥官回复 `parentId` 指向它 → `commentThreadsOf` 挂在同一串；不丢。 |
| taskId / 缓存 key 错 | `getTaskDetail(taskId)` 用当前 task.id；detail 的 task.id 与快照相同；测试断言 `detailCalls === 1` 且数据属于该任务。 |
| React state 初始化 / 空数组先到手 / 被 SSE 重置 | 打开时 phase idle → `load('initial')` → 得 `comments = []`（normalizer 的结果）→ ready 空态；没有后续覆盖问题。修复后同一流程得 Array(2)。 |
| `getTaskDetail` 报错 / 接口缺字段 | 不是。响应 `ok:true`，`timeline` 也有 2 条评论投影；只有 `comments` 字段被 normalizer 丢掉。 |
| 只影响某个任务 / 某个轮次 | 在修复前，**所有**经 `fetchTaskDetail` / `store.getTaskDetail` 的 detail.comments 都是 undefined → 看板卡（任意状态 / 任意轮）与归档卡（复用同一个 getTaskDetail）都会空态；TaskModal 因走 timeline 不受影响。修复后所有 detail 路径一起恢复。 |

## 4. 改动

| 文件:行 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/state.ts:739-741` | `normalizeTaskDetail` 在 `timeline` 后增加 `comments: arrayOfRecords(record.comments) as unknown as NonNullable<TaskDetailView['comments']>`，并加注释说明「漏这行会让 CommentTray 空态、而 TaskModal 的 timeline 仍能看到」。唯一生产改动。 |
| `packages/dsh-commander/tests/client/fixtures/task-mya7ajja77b6a9-comments.json` | 新增：从只读快照取的真实 2 条评论（完整正文、id、author、at、round、status、requestId、notifiedAt、parentId、commanderSessionId）+ 任务摘要（running / round 2 / version 12）。 |
| `packages/dsh-commander/tests/client/comment-history.test.ts:167-205` | 新增 1 条回归单测：真实夹具的顶层 `comments` 经 `normalizeTaskDetail` 后保留 2 条；task running/round2 时评论仍 round1/status review；`commentThreadsOf` 为 1 个讨论串 + 1 条回复；与 `mergeTaskTimeline` 投影一致；缺省 / null → `[]`。 |
| `packages/dsh-commander/tests/client/harness/board-comment-history.mjs:21,116-126,429-447` | getTaskDetail mock 改为经**真实 `normalizeTaskDetail`**（模拟真实响应：`comments` 顶层）；新增「7.5 真实 bug 回归」场景：`task_mya7ajja77b6a9` 夹具（running 第 2 轮 + round1 评论）→ CommentTray ready、2 个消息、非空态、第 1 轮 chip、`评论时 · 待验收`、1 个讨论串 + 指挥官回复。断言数 53 → **57**。 |
| `packages/dsh-commander/tests/client/harness/README.md:26` | 说明 57 checks + 真实回归。 |
| `CHANGELOG.md` 顶部 / `packages/dsh-commander/package.json` | 0.5.55 条目 + version bump。 |
| 本报告 + `evidence/` | 复现前后输出、真实 record / timeline 快照、修复后真实任务截图、构建验证日志。 |

未改 CommentTray 逻辑 / 样式 / i18n / TaskModal / Host / native / 其它布局。

## 5. 修复后真实任务效果（真实 `lib/client.js` 渲染 + Chrome 2× DPR）

- `evidence/after-fix-real-task-card-2x.png`（561×1173）与 `evidence/after-fix-real-task-board-1440-dark.png`（2880×2000）。方法：用**当前构建产物 `lib/client.js`** 在 jsdom 中渲染真实 `BoardPage`，把任务换成真实 `task_mya7ajja77b6a9`（title / status running / round 2 / updatedAt / session 等取自 record，其它指标 / 运行状态是示意填充），`getTaskDetail` 返回经**真实 `normalizeTaskDetail`** 处理过的真实 handler 形状（2 条真实 comments + `mergeTaskTimeline`）；点真实评论图标 → CommentTray `phase=ready`；再静态快照 + 无头 Chrome 1440×1000 暗色 DPR 2× 截屏。
- 截图里可见：`评论 2` 计数 pill；「你 第 1 轮 评论时 · 待验收 23:01」正文；「指挥官 第 1 轮 评论时 · 待验收 23:01」的缩进回复；没有「还没有评论，写下第一条吧。」；没有 v0.5.54 删除的两行小字；textarea / 0/4000 / 发送评论 / 取消 都在。
- 局限：这是真实 `lib/client.js` + 真实数据的 jsdom 真组件快照，**不是**重启后的 live DSH 窗口抓屏；长评论的「展开全文」由真实布局测量决定，静态快照可能不包含该按钮（本轮核心证据是 2 条评论出现了）。

## 6. 验证

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | PASS | `evidence/typecheck.log` |
| 全量单测 / 集成 / client | **1478 / 1478 PASS**（新增 1 条回归） | `evidence/test.log` |
| build | PASS | `evidence/build.log` |
| build:native | PASS | `evidence/build-native.log` |
| verify-bundle | `ok:true`，sizeBytes 1388063 | `evidence/verify-bundle.json` |
| 全量 client harness | PASS；`board-comment-history.mjs` **57/57**（含 4 条真实回归）；`board-view-tabs.mjs` 等其余脚本通过 | `evidence/harness.log` |
| 构建 SHA | client `6a3174b0…8dfb`、window `234ea2b7…1e75c`、host index `e26494b3…9288`（未变）、native `ad975b38…7e05`（未变） | `evidence/built-sha256.txt` |
| 真实数据复现 | before: `comments=undefined` / `(comments ?? []).length=0` / timeline 投影 2；after: `Array(2)` | `evidence/repro-*.txt` |

- **首次全量 harness 有一个偶发失败的无关项**：`board-view-tabs.mjs` 的 `board-open-light-560` 一条几何断言（`gap=1.42` vs 20±1）失败（该脚本不触达 comments / normalizer，本改动只加白名单字段）。紧接的第二次全量 harness **PASS（exit 0）**，未复现；没有改该测试。记录在案备查。
- 对 v0.5.52 / v0.5.53 的标题换行、密度按钮移位改动：文件未改；全量单测与相关 harness 均通过。

## 7. 生效 / 仍需用户验证

- 0.5.55 已发 Release 并安装到 desktop profile；安装返回 `restart-required`，**没有自动重启**。请手动完全退出并重开 DSH 后：
  1. 打开 Research 看板的 `task_mya7ajja77b6a9` 卡片 → 点评论图标 → 应看到「评论 2」+ 第 1 轮的两条（你 + 指挥官回复，带「评论时 · 待验收」）。
  2. 若仍是空态：核对已装 `~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js` SHA 应为 `6a3174b0981cbe2b0122178a8328f5ecf8644ff5004493f2b89aa07650ea8dfb`、version 0.5.55；并确认已真正重启（不是仅刷新）。也可以把卡片右侧 Network 中 `GET /commander/tasks/task_mya7ajja77b6a9` 的响应发我，看是否有顶层 `comments`。
- **未验证**：重启后的 live DSH 窗口真实点击 / 截图（环境限制 + 不自动重启）；live HTTP 需要 Web token（shell 直连 401）；归档卡的真实归档数据 live 核对（同一 `getTaskDetail` 路径已由 harness 假数据 + normalizer 覆盖）。

## 8. 附：复跑

```bash
node docs/validation/task-comment-history-detail-fix-2026-12-30/repro.mjs \
  [可选：旧版 state.ts 路径（before）]        # 默认当前源码 = after
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build && pnpm --filter dsh-commander build:native
node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-comment-history.mjs packages/dsh-commander/lib/client.js
```
