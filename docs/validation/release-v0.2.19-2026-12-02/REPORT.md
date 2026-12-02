# dsh-commander v0.2.19 发布与安装核对（2026-12-02）

> 任务：`task_mx6a5t0d7f2a7c`（发布 0.2.19，把两张已验收的看板 UI 改动合入并安装）。
> 决策：**不自动重启 DSH**；安装返回 `restart-required` 后由用户自行决定重启时机。
> 前序（均已验收）：看板排序 `task_mx6a5t0d7f2a7c` 相关改动、共享会话标题 `task_mx695x6j59deba`。

## 1. 发布结果

| 项 | 值 |
|---|---|
| 版本 | `0.2.19` |
| 发布分支 | `release/0.2.19`（从 `release/0.2.18` 的 `75f0ba3` 切出） |
| 提交 | `75dc474` 看板：六列统一按 createdAt 升序排列，待派发不再置顶；`1d4d8b5` 看板：共享会话提示显示快照标题，悬停零请求；`2cb6288` chore: release v0.2.19 |
| Tag | `v0.2.19`（annotated，tag object `79178cd1c9cab13cfe265859d1d8d5488b87bd52`，指向 `2cb6288`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.19 |
| Release tarball | `dsh-commander-0.2.19-release.tgz`，SHA256 `a65bb55749d3a7337e267c97a501d65abb5416a0e8ec6584cc85573eb248cef5`（2805748 bytes） |
| 原生壳资产 | `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 安装方式 | `plugin_manager remove_bundle` + `install_bundle` GitHub Release tarball |
| 安装结果 | version **0.2.19**，enabled=true，**`application: restart-required`**（`restartReason: unmanaged-plugin`） |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未 spawn 重启脚本，未执行 `osascript quit/open -a` |

## 2. 运行环境与预检

- 工作区 `/Users/lzx/Documents/GitHub/dsh-commander`，起始分支 `release/0.2.18`（`75f0ba3`），clean（只有两张前序任务未提交的工作区改动 + 未跟踪验收文档）。
- `v0.2.19` 发布前本地/远端均无同名 tag，本地/远端分支均无 `release/0.2.19`；未复用 `v0.2.18`。
- 两张前序改动完整、未与 0.2.18 的 TTL 提交冲突：0.2.18 的 `73f0a52`/`28d00af` 是 HEAD 祖先，`git diff v0.2.18..HEAD -- packages/dsh-commander/src/host/session packages/dsh-commander/src/host/config.ts` **为空**。
- 无关 WIP 隔离：工作区无第三条任务的改动；未跟踪的 3 张标题截图随标题任务一并提交，缓存 TTL 的实测 JSON 属于 0.2.18 文档提交（`75f0ba3`）。
- 提交拆分：排序、标题各一个提交（跨两任务的 `host/api/state.ts`、`client/board.ts`、`BoardPage.tsx`、`types.ts`、`board.test.ts`、`m2-board.test.ts`、契约文档按 hunk 拆开；排序提交单独跑过 typecheck + **672/672** 单测）。

## 3. 与 0.2.18 的关系

- `v0.2.18`（`28d00af`）是 `v0.2.19`（`2cb6288`）的**祖先**；0.2.19 = 0.2.18 + tag 后的文档提交 `75f0ba3` + 两个 UI 提交 + 版本号提交。
- 0.2.18 内容（缓存 TTL 30 分钟、`prewarmScope=all` 对齐候选集、dispatch 期间刷新让路）**全部保留**：
  - `git diff v0.2.18..HEAD` 不含 `src/host/session/**`、`src/host/config.ts`、`src/host/dispatch/**` 的任何改动。
  - 构建产物/安装副本仍有 `SESSION_CACHE`（`lib/host/config.js`、`session-content.js`、`prewarm.js`）与 `prewarmScope`/`collectDispatchContext`。
  - `git diff v0.2.18..HEAD --stat`：仅看板 Client/Host 展示字段、i18n/样式、测试、契约文档、验收文档、版本号；无删除/重写缓存逻辑。
- `lib/client.js` / `lib/window.js` 因两张 UI 改动而变化（`46c953…`/`da2a07…` → `04ba7c…`/`17ef8c…`）；原生壳**未改**（Rust 无变动，构建结果与 0.2.17 发布的 `35d1ef9f…` 字节一致）。

## 4. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **677/677 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，2m48s，5 个既有 warning） |
| client harness 全量 | **PASS**：smoke 53/53、interact **219/219**、bubble 6/6、quick 10/10、counts 33/33、board-panel 20/20、attention 58/58、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout 10/10、open-session-main 10/10 |
| `m1-e2e.mjs` | **54/54 PASS**，0 FAIL，0 BLOCKED，3 INFO |
| `m1r-e2e.mjs` | **33/33 PASS**，0 FAIL，1 INFO（archived fixture 由集成测试覆盖） |
| `m23-e2e.mjs` | **26/26 PASS**，0 FAIL，2 INFO |
| `m4-e2e.mjs` | **10/10 PASS**，0 FAIL |

harness 抖动记录（如实）：与 4 个 e2e 并行时 `peek-actions.mjs` 有 2 条审批 peek 断言失败（CPU 争用下的时序抖动，与本轮改动无关的审批路径）；e2e 结束后单跑 `peek-actions` **连续 3 轮 12/12**，全量 harness 复跑 **PASS**（上表为复跑结果）。

## 5. 三产物 SHA 与安装副本

| 产物 | SHA-256（仓库构建 = Release 资产 = 安装副本） |
|---|---|
| `lib/client.js` | `04ba7ca04a3cea6058aae4b47876ed08f943fb03a3e6c2b5eaea59e00152a24f` |
| `lib/window.js` | `17ef8c56b3835d4fa5e40cacec22be999a1ba9334042edddb3320037348d4657` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88` |

- Release tarball 内 `package.json`：`version=0.2.19`、`scripts.prepare` **已移除**；下载回验 SHA 与本地一致。
- 安装前备份：`/tmp/dsh-commander-before-0.2.19-20261202-2345/dsh-commander`（0.2.18，三 SHA `46c953… / da2a07… / a66de3…`）。
- 安装副本逐项 `shasum` 与仓库构建一致（上表三项），`prepare` 不在 `scripts` 中。

## 6. 安装后 live 观察（只读）

- `GET /commander/health`（`http://127.0.0.1:55883`）：`{"ok":true,"version":"0.1.0","panel":"present","binding":"bound","nativeShell":"running","nativeShellPid":28239}`。
- 只读探测 `GET /commander/state`：46 个任务全部带 `createdAt`（46/46）、32 个带 `primarySessionTitle`，`workSessions` 124/124 带 `title` —— 说明 **Host 半已被 plugin-manager 的 profile/HMR 自动重载**（与 v0.2.17/v0.2.18 观察一致，非本流程发起的重启）。
- Client 半仍需页面刷新/重启后加载新 bundle（`restart-required` 针对 unmanaged-plugin 外壳/窗口）。
- 本流程只做了 `plugin_manager remove_bundle` / `install_bundle` 与只读 GET；`launchctl list` 无 `*restart*` 作业，未操作 DSH 进程。

## 7. 重启后验收清单

1. 插件版本显示 `0.2.19`；`lib/client.js` / `lib/window.js` / native shell 三 SHA 与 §5 一致。
2. 看板六列：最早创建的卡在最上（`createdAt` 升序），同一毫秒按 id；待派发列**不再**把待确认卡置顶（徽标/高亮仍在）。
3. 卡片底部时间显示创建时间；回收站同一归档日内最早创建在上，跨天仍按归档时间倒序。
4. 悬停/键盘聚焦共享会话卡：提示显示**完整会话标题**（`共享会话：<标题> N 张卡`），无标题显示「未命名会话」，tooltip 含完整 sessionId；harness 已证 hover 零请求。
5. 多会话场景最多 3 个标题 + `+M`；超长标题省略号截断、提示条高度不变；换主会话后旧标题不再残留。
6. 0.2.18 回归：会话读取缓存 TTL 30 分钟生效；启动预热 `scope=all`（候选全覆盖）；dispatch 期间后台刷新让路/不打断（`refreshDeferred/refreshSkippedDuringDispatch` 指标）。
7. 控制台无 slot/SSE 报错；看板高亮/筛选/列宽/抽屉行为不变。

## 8. 产物位置

- Release tarball 与验证下载：`/tmp/dshc-release-0219/`（未写入仓库；仓库只提交文档与截图）。
- Release 资产：`v0.2.19` 的 3 个资产（tarball、native shell、`.sha256`），见 §1。
