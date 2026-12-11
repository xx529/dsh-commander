# 注入标题首帧补写（去闪烁）· 验证记录

- 日期：2026-12-12
- 任务：`task_mxj644q0adc188`「修 注入标题二次改写闪烁」第 1 轮
- 范围：`dsh-commander` Client 预览标题桥
- 结论：把标题补写从「被动 effect + rAF」改为「layout effect + 同步 DOM」；逐帧探针从
  **旧实现 1 帧默认文案** 变为 **新实现 0 帧默认文案**。没有改 DSH 宿主代码。
- 未安装、未重启 DSH。

## 1. dsh-diff-approval 到底怎么改标题

源码：`git clone https://github.com/9087/dsh-diff-approval`（v0.37.6，提交 `efb0455`），
已安装 bundle：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-diff-approval/lib/client.js`。

| 文件:行 | 事实 |
|---|---|
| `src/comment-ask.ts:398-409` | 评论以 `source.kind = 'diff-comment'` 投递。 |
| `src/comment-ask.ts:443-456` | 走 `sessionController.resolveAgent()` + `agent.followup()`，和指挥官注入同一条 wake 通道。 |
| `src/client/comment-card.ts:6-10` | 源码注释明确：DSH 的标题是封闭的 `source.kind` switch，未知 kind 回退「execution requested」，**没有正式标题字段/seam**；所以它在 DOM 里修正标题。 |
| `src/client/comment-card.ts:99-102` | `publishCommentCards(snapshot)` 发布 `nodeKey → comment` 映射。 |
| `src/client/comment-card.ts:132-133` | 卡片选择器 `[data-chat-flow-kind="turn-trigger"]`。 |
| `src/client/comment-card.ts:164-175` | 按 `data-chat-node-key` 找卡片，替换无 svg 的标题 span。 |
| `src/client/comment-card.ts:197-226` | `MutationObserver` + `requestAnimationFrame` 补写；`schedule()` 在 mutation/发布后调用。 |
| `src/client/comment-card-seat.tsx:35-46` | session-scoped 隐形座位，`useChat` 快照 + 被动 `useEffect` 发布。 |
| 已安装 `lib/client.js:42417-42620` | 上述逻辑的打包版本，结构一致。 |

**结论：dsh-diff-approval 没有使用 formal source 字段或宿主标题入口；它和我们 0.3.30 的
实现是同一套 DOM 桥。** 它“看起来不闪”的主因是评论卡片通常在标题映射已经发布之后才挂载
（历史回看/重新打开会话），而不是它接上了一条我们没接的宿主扩展点。它同样有“被动 effect +
rAF”的理论窗口。

这也意味着：在 DSH 0.2.2-rc.3 里，**不存在**“把标题放进 source 正式字段后宿主首帧直接读取”
的入口；`turn-trigger` 标题是 `turn-trigger.ts` 里对 `source.kind` 的封闭 switch。要彻底在
首帧拿到标题，只能改宿主或替换 `conversation.chat.node` 的 `turn-trigger` renderer；两者
都不在本次“只改插件、不改宿主”的边界内。

## 2. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/injection-title-seat.tsx` | 座位从被动 `useEffect` 改为浏览器 `useLayoutEffect`（SSR 无 DOM 时退回 `useEffect`），映射在 DOM 提交后、绘制前发布。 |
| `packages/dsh-commander/src/client/injection-titles.ts` | `attachInjectionTitleBridge()` 删除 `requestAnimationFrame` 调度；发布订阅和 MutationObserver 回调都同步执行 `titleInjectionCards()`。 |
| `packages/dsh-commander/tests/client/harness/injection-titles.mjs` | 新增首帧回归：标题映射已发布、卡片晚出现时，补写必须在 `setTimeout(0)` 内完成，且**不得调用 `requestAnimationFrame`**。 |
| `packages/dsh-commander/tests/client/harness/README.md` | 同步断言数（9 → 11）。 |
| `docs/architecture/injection-preview-title-patch.md` | 记录 dsh-diff-approval 的真实做法、本轮修复与剩余窗口。 |

保留：只处理 `commander-*` 来源、40 码点截断、历史不回填、其它来源不受影响。

## 3. 首帧对照

![注入标题首帧对照](frame-strip.png)

- 左（改前）：卡片出现的那一帧仍是默认「收到执行请求」，下一帧才补成最终标题。
- 右（改后）：卡片出现的那一帧已经是最终标题，下一帧保持。
- 数据来自真实 `lib/client.js` 在无头 Chrome 中的逐帧探针（React 19 + DSH turn-trigger 结构）：
  - 场景：标题映射已发布，卡片晚于座位出现（模拟聊天重渲染/turn 更新）。
  - 改前：`defaultFrames = 1`，`firstCard.title = 收到执行请求`，下一帧才变成
    `确认卡 · 补 会话停止后的指挥官注入 · 第 1 轮`。
  - 改后：`defaultFrames = 0`，`firstCard.title = 确认卡 · 补 会话停止后的指挥官注入 · 第 1 轮`。
- 说明：无头 Chrome 的合成器有时会在一帧内同时完成补写，因此录屏/截图不一定能截到那 1 帧
  默认文案；上面的对照图是**逐帧探针记录的 rAF 边界复现**，不是实机录屏。真实用户环境
  出现闪烁，是因为旧实现的 rAF 落在下一帧；新版已去掉 rAF。
- 原始探针数据：[frame-probe.json](frame-probe.json)。

## 4. 验收逐条

| # | 验收点 | 结果 | 证据 |
|---|---|---|---|
| 1 | 定位 dsh-diff-approval 的实现 | PASS | 源码 `src/comment-ask.ts` / `src/client/comment-card*.ts*`；结论：同一套 DOM 桥，无 formal seam。 |
| 2 | 首帧即最终标题（卡片晚出现/重渲染） | PASS | 浏览器逐帧探针 `defaultFrames: 1 → 0`；card 首帧标题为最终值。 |
| 3 | 不再依赖渲染后 rAF | PASS | harness `late card retitled without requestAnimationFrame`、`late card bridge did not schedule a frame`；旧实现会在 `schedule()` 调 rAF。 |
| 4 | 映射在绘制前发布 | PASS | 座位使用 `useLayoutEffect`；发布订阅同步执行 `titleInjectionCards()`。 |
| 5 | 只作用于 commander-* 来源 | PASS | `collectInjectionTitles()` 只收 `source.kind.startsWith('commander-')` + 非空 `previewTitle`；harness `non-commander card untouched`。 |
| 6 | 40 码点截断仍生效 | PASS | 标题在 Host 投递时截断，Client 只替换字符串；`preview-title` 单测与上一轮截图仍有效。 |
| 7 | 历史不回填 | PASS | 旧消息没有 `previewTitle` → 不进入映射；桥只改写有映射的卡片。 |
| 8 | 其它来源不受影响 | PASS | 只处理自己的映射；harness 的 `diff-comment` 卡片保持默认标题。 |
| 9 | 不改宿主代码 | PASS | 只改插件 Client 源码与测试；DSH 安装目录未写入。 |
| 10 | 不破坏聊天重渲染后的标题 | PASS | `bridge restores title after a chat re-render`。 |

## 5. 回归数字

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **1093/1093 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `node .../tests/client/harness/injection-titles.mjs` | **11/11**（新增“晚出现卡片 + 禁止 rAF”两条） |
| `node .../tests/client/harness/run-harness.mjs` | **PASS，28 个脚本；25 个带计数脚本合计 833/833 checks** |
| 浏览器逐帧探针（真实 `lib/client.js`、React 19、无头 Chrome） | 改前 `defaultFrames=1`；改后 `defaultFrames=0` |

## 6. 剩余窗口（如实说明）

- **正常路径**：标题映射和卡片在同一 chat-store 更新里进入同一个 React commit；座位在
  `useLayoutEffect` 发布，MutationObserver 同步补写，首帧即最终标题。已由探针验证。
- **剩余窗口**：如果宿主把 header 座位的 `useChat` 快照更新排到卡片首次绘制之后的另一个
  commit，那么卡片会先画一帧默认文案；插件无法在映射尚未到达时知道标题。要消除这一帧，
  只能：
  1. 宿主在 turn-trigger 渲染时直接读取 `source.previewTitle`；或
  2. 允许插件替换 `conversation.chat.node` 的 `turn-trigger` renderer。
  当前 DSH 0.2.2-rc.3 两者都没有；dsh-diff-approval 也受同一限制。
- 本次没有改 Host，也没有改 DSH；如果宿主未来提供上述入口，可再进一步做到无条件首帧。

## 7. 部署

- 只改 Client（`lib/client.js` 所在半）；已 `build`。
- 要 live 验证：把新包安装到 Desktop profile（或替换 live 的 `lib/client.js`）后**硬刷新**；
  这是 Client-only 改动，理论上不需要重启 DSH。本次未安装、未重启。
- 若安装器提示 `restart-required`，按仓库规则由用户手动决定，不自动重启。
