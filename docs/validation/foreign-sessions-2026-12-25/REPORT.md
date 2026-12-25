# 运行中列展示非 commander 对话（v0.5.12 · 2026-12-25）

> 任务：`task_my3263gn71113c` 可行性评估后的实现。「按你的建议只做纯 Client 端看看效果」——方案 A：DSH 主窗口内看板（主面板 + 侧栏页签）只改 dsh-commander Client 半，**不改 Host / DSH 宿主**。
> 范围：Client 展示 + 新数据源（`ctx.sessions.list` / `ctx.uiSession.sessionStatus` / `ctx.get('workspaces').list`），测试/文档/发布/安装。不改 Host、不加路由/字段/DDL、不改状态机/审批。
> 隔离说明：本轮开始时主工作区已有另一会话的未提交 UI 改动（卡片布局等，混在 BoardPage/styles/tests 中）。为不把其 WIP 带入 0.5.12，本轮实现、构建、提交均在基于 `d7156f5` 的独立 worktree 完成（仅本功能文件）；主工作区未被 reset/覆盖。

## 1. 实现

### 1.1 数据源（纯 Client）

新增 `packages/dsh-commander/src/client/foreign-sessions.ts`：

- `createForeignSessionsSource({ getSessions, getWorkspaces, statusSource, commander, isOwner })`：懒解析并订阅
  - `ctx.sessions.list`（`ObservableSnapshot<SessionListState>`：ids / byId / phase）；
  - `ctx.get('workspaces').list`（`archivedSessionIds`）；
  - `ctx.uiSession.sessionStatus`（running / completionUnread / completionFailed / mark）；
  - commander store（归属集合）。
- 纯函数：`commanderSessionIds`、`selectForeignSessions`、`filterForeignSessionCards`、`workspaceIdForCwd`、`isOwnerPeer`。
- 快照 `{ available, owner, cards }` 引用稳定（浅比较后发布）；服务缺席时 `available:false`，不渲染开关/卡片。

### 1.2 候选规则

- 排除：`blank`、`origin === 'subagent'`、`origin === 'side'`、`archivedSessionIds`、commander 归属集合。
- 保留：`sessionStatus.running === true`（进行中）或 `completionUnread === true`（完成未读）；含其它工作区。
- commander 归属：`binding.sessionId`、`formerCommanders[].sessionId`、`tasks[].primarySessionId`、`tasks[].rounds[].sessionId`、`workSessions[].sessionId`。被 attach 进 commander 任务的会话算 commander。
- 排序：进行中在前、完成未读在后，各自 `updatedAt` 降序，再按 id。
- 隐私：读取页面注入的 `__DSH_REMOTE_ACCESS__` 首帧；`{type:'baseline', owner:false}` → 不显示开关/会话卡（不展示任何标题/路径）。数据源本身也由 Host 按 `remoteAccess.allows` 过滤（`sessions.list` 与 `sessionStatus.follow`）。

### 1.3 筛选开关与标签

- `BoardFilter.showAllSessions: boolean`（`board.ts`），`EMPTY_BOARD_FILTER` 默认 `false`；**每次打开看板回到否、不持久化**；清空筛选也复位为否；不计入 `hasBoardFilter` / `boardFilterActiveCount`。
- 筛选展开面板新增复选框「显示全部对话」+ 否（仅 commander）/ 是（含用户直接对话）。
- 会话卡始终带「用户直接对话」；commander 任务卡**仅在开关开启时**带「指挥官派发」（默认外观不变；紧凑卡也显示 ownerTag）。
- 列头计数 = 任务卡数 + 可见会话卡数；空态按两者之和；隐藏运行中列时一并隐藏。
- i18n：`board.card.commanderTag` / `board.card.userTag` / `board.foreign.running` / `board.foreign.failed` / `board.foreign.openAria` / `board.filter.showAll*`（zh/en 两份）。

### 1.4 既有筛选兼容（`filterForeignSessionCards`）

| 维度 | 会话卡行为 |
|---|---|
| priority / sessionId / requirement | 任务维度不适用，有值 → 隐藏会话卡 |
| workspaceIds | cwd 匹配已注册工作区（精确或最长前缀，含子目录），未匹配 → 隐藏 |
| keyword | 匹配标题或 cwd（大小写不敏感） |
| time（updated） | 按 `updatedAt` |
| time（created）且范围非 all | 会话目录无 `createdAt` → 隐藏会话卡 |

### 1.5 点击、已读、dismissed

新增 `src/client/ForeignSessionCard.tsx`；`BoardPage.openForeignSession`：

- 整卡点击/Enter/Space → `uiWorkspace.openSession(sessionId)`（复用 `openSession` 注入；不打开任务详情）。
- 完成未读：`sessionStatus.mark(id, false)`（Host 置读；官方自动 acknowledge 兜底，同一 Host 多前端共享 Host 阅读记录）→ `completionUnread` 变 false → 卡片消失。
- 进行中：`foreignSessions.dismiss(sessionId, updatedAt)` 写入本地 Map（`sessionId → updatedAt` 版本）→ 立即隐藏；仅隐藏 `running && updatedAt <= dismissedAt && !completionUnread`；`updatedAt` 前进（新用户提示词/新活动）或 `completionUnread` → 再出现；离开 `sessions.list` 清理。**不写 Host、不落 localStorage、不跨窗口**。
- 同一页面主面板 + 侧栏页签共用同一 source（dismissed 同步）；侧栏自己的开关仍默认否。

### 1.6 注入与兼容

- `index.tsx`：创建 source（`isOwner: () => isOwnerPeer()`），`ctx.effect` dispose；`ctx.inject(['sessions'], refresh)` / `['workspaces']`；给 `main` slot 与 `createBoardCard` 注入 `foreignSessions`。
- `BoardCardEntry.tsx`：`foreignSessions?` 透传；`WindowApp` 未传 → 原生壳窗不显示（预期）。
- `approval.ts`：`SessionStatusLike` 加 `completionUnread` / `completionFailed`；`SessionStatusSource` 加 `mark?`。
- `lazy-services.ts`：`createLazySessionStatus` 透出 `mark`。
- **未改** `export const inject` / `dsh.client` 字段（boot 图不变）。

## 2. 已知限制（写入 `docs/design/foreign-sessions-2026-12-25.md`）

1. **Host 重启后未读清空**：DSH `sessionStatus` 阅读记录只在 Host 内存（重启 / 插件重载按已读）。
2. **原生壳窗看板不显示会话卡**：壳窗是独立 React 页面，没有 DSH Client 服务；`WindowApp` 不传 `foreignSessions`。
3. **dismissed 不跨窗口、不持久化**：仅当前页面内存；刷新/重开 DSH 后运行中的会话会重新出现。
4. **board 面板盖住对话时 sessionStatus 是否隐藏该会话未读未实测**（DSH README 已注明辅助面板可能被视为正在看而抑制自然未读；手动未读不受影响）。
5. **归属集合来自 ≤200 条快照**（tasks / workSessions）：超出上限的旧 commander 关联会话可能被误判为用户对话。
6. 浮动球计数 / Host counts 仍是任务口径；仅列头计数含会话卡。

## 3. 测试与验证（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测/集成/client 单测 | **1281/1281 pass**（0.5.11 为 1272；+9 `foreign-sessions.test.ts`） | `evidence/test.log` |
| build（host+client+window） | exit 0 | `evidence/build.log` |
| build:native | exit 0 | `evidence/build-native.log` |
| verify-bundle | ok=true（size 1216060） | `evidence/verify-bundle.json` |
| 新 harness `foreign-sessions.mjs` | **35/35** | `evidence/harness.log` |
| 全量 client harness | **PASS**（37 scripts，含 foreign-sessions） | `evidence/harness.log` |

### harness 覆盖（jsdom + 真实 `lib/client.js` + 真实 store 由 fake Host 驱动）

1. 默认「显示全部对话」否：无会话卡、无分类标签、运行中列计数 = 2 个任务。
2. 开启后：仅 `s_both`（running+unread）/ `s_run`（running）/ `s_unread`（unread）三张卡；排除 `s_cmd_self` / `s_cmd_task` / `s_cmd_round` / `s_cmd_link` / `s_cmd_former` / `s_attached`（attach）/ `s_sub` / `s_side` / `s_blank` / `s_archived` / `s_idle`；列头计数 2+3=5。
3. 标签：2 张运行中任务卡（全部 4 张任务卡）带「指挥官派发」；3 张会话卡带「用户直接对话」；running / unread / both 徽标正确。
4. 标题 + cwd→工作区名（精确 / 子目录前缀）。
5. 点击会话卡 → `openSession('s_run')`，不弹任务详情；dismissed 立即隐藏（计数 4）；`updatedAt` 前进 → 再出现。
6. 点击未读卡 → `mark('s_unread', false)`；卡片消失。
7. 工作区筛选按 cwd 生效；清空筛选复位开关为否。
8. 隐藏运行中列 → 会话卡消失；恢复列 → 回来。
9. `__DSH_REMOTE_ACCESS__` owner:false → 无卡片、无复选框；恢复 owner → 回来。
10. 侧栏页签默认否；开启显示同源卡片；主面板 dismiss 共享到侧栏。

`foreign-sessions.test.ts` 9 条：归属集合、候选/排除、非 owner + 缺 statuses 回退、dismissed 版本语义、筛选兼容、workspace cwd 匹配、isOwnerPeer、source 订阅/dismiss/mark/refreshed 晚到服务、形状守卫。

## 4. 版本、提交、Release（v0.5.12）

- 版本：**0.5.12**（`packages/dsh-commander/package.json`；0.5.11 → 0.5.12）。
- 功能提交：`5389db25ddac17bd26506c5c8090ac2011e3a223` — `feat(board): 运行中列展示非 commander 对话（纯 Client 方案 A，task_my3263gn71113c）`
- Release 提交：`4832b55520889a4eaa1fd1fc92aecbfcf07c658b` — `chore: release v0.5.12`；annotated tag `v0.5.12` 对象 `89a9cff4e95712e4ec89dcfb494157bad02403d4` → `4832b55…`。
- Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.12>（非 draft / 非 prerelease；published `2026-12-25T15:03:31Z` = 23:03 CST）。
- `git ls-remote origin`: master = `4832b555…`，tag 一致（`evidence/refs.txt`）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.12-release.tgz` | 3,063,853 | `ab2b8f575f10146c502892ee6da36fb5c8089e7179923e1f6a12ad5947cd00f3` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `5bf17647a4f810ef38e922728ed5c846acdc452818c588e4950407200d0c8be7` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `773bb94fc9d9a337357b4424b8c8baa3aeb9c638ada74fa8b9afd72162e41d11` |

- 资产回下载核对：三文件 SHA 与暂存一致（`evidence/assets-sha256.txt` / `assets-download-sha256.txt`）；tarball 136 files、`package.json` 0.5.12 无 `prepare`；raw pack（未上传）`59e071ce…`。
- 构建产物 SHA（`evidence/built-sha256.txt`）：`lib/client.js` `8a730718b0a93177df45544a7cc5b6967332a9d741bee51162ff92c6abcc4f27`；`lib/window.js` `07529c0cfd9e0243db122e5634545d85dcde34dfe813cc2190cf178803c87f17`；native `5bf17647…`。`window.js` 因打包了 BoardPage 也变化；native 虽源码未变但重新 build（SHA 变）。

## 5. 安装核对（desktop profile）

- 备份 0.5.11：见 `evidence/pre-install-backup.txt`（`/tmp/dsh-commander-before-0.5.12-*`：包 + profile package.json + pnpm-lock.yaml）。
- 安装前（`evidence/pre-install.txt`）：0.5.11，client `fec2e6f6…`、window `224d8fc7…`、native `ad975b38…`（与 v0.5.11 记录一致）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `changed:true, application: applied`；`install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.12/dsh-commander-0.5.12-release.tgz` → `stage: enable, enabled: true, version: 0.5.12, application: restart-required`（`restartReason: unmanaged-plugin`, warnings []），pnpm exit 0。
- 安装后（`evidence/install-verify.txt`）：`~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` version 0.5.12（无 prepare）；desktop dep specifier → v0.5.12 release tgz；已安装 `lib/client.js` `8a730718…`、`lib/window.js` `07529c0c…`、native `5bf17647…` 与仓库构建一致。
- **未自动重启**：DSH 主进程 pid 12348 启动 19:09:46（本轮开始前的进程，安装前后未动；见 `evidence/process-state.txt`）。

## 6. 是否只需硬刷新

- 本轮**仅 Client 改动**（现有 `lib/client.js`、`lib/window.js`；无 Host 改动、无新入口、无 `inject`/`dsh.client` 变更）。
- 安装返回 `restart-required` 为通用结果；请**先硬刷新页面（⌘R）**加载新 `lib/client.js`；若仍看不到效果，再**⌘Q 完全退出并重新打开 DSH**。未替你重启。

## 7. 验收点（硬刷新后）

- 看板 → 筛选展开：新增「显示全部对话」，默认「否（仅 commander）」；关闭时与旧版一致（无会话卡、无分类标签）。
- 开启后「运行中」列出现用户直接发起的进行中 / 完成未读会话卡（标签「用户直接对话」），任务卡出现「指挥官派发」；列头计数含会话卡。
- 点会话卡：跳到对应 session 对话；完成未读卡返回后台消失（Host 置读）；进行中卡立即隐藏（本地 dismissed，刷新后重新出现）。
- 隐藏运行中列 → 会话卡一起消失；非 owner 场景不显示开关/卡片。
- 已知限制按 §2 接受。

## 8. 证据清单（`evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`process-state.txt`。
另：设计文档 `docs/design/foreign-sessions-2026-12-25.md`；`CHANGELOG.md` 0.5.12。
