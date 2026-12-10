# dsh-commander v0.3.24 发布、安装与三项改动验收（2026-12-10）

> 任务：`task_mxhf0a5029ac62`（工作区 `dsh-commander`）。
> 范围：把三处已完成的看板改动统一发版，安装到 Desktop profile，并逐项验证：
> ① 右侧栏任务面板顶部 48px 空带修复；② 卡片密度切换（详细 / 紧凑 51px）；
> ③ 运行中卡片显示会话 tool call 状态（hover 展开最近几条）。
> 边界：只发 `dsh-commander`；未改无关代码、未清其它未提交改动、未自动重启 DSH。

## 1. 发版前检查

### 1.1 三处改动都在，且没有互相覆盖

工作树在发版前同时包含三组未提交改动，逐文件核对后确认三组都在、没有覆盖：

| 改动 | 关键落点（发版提交 `92fa219`） |
|---|---|
| 侧栏顶部空带 | `src/client/styles.ts` 新增 `[data-commander-board-sidebar] .dshc-board { padding-top: 0; }`；标记来自既有 `BoardCardEntry.tsx:51`；回归 `tests/client/board-styles.test.ts`、`harness/board-card.mjs` |
| 卡片密度 | `src/client/board.ts`（存储/事件/归一化）、`BoardPage.tsx`（分段控件、紧凑卡条件渲染、跨实例同步）、`styles.ts`（51px 紧凑卡）、`useBoardMotion.ts`（`resetKey`）、zh/en 字典；回归 `board.test.ts`、`card-layout.test.ts`、`locales.test.ts`、`harness/board-density.mjs` |
| 运行中 tool call | `src/host/query/tool-activity.ts`（新增折叠）、`task-runtime.ts`（活动字段/150ms 合并推送/停止收口）、`src/client/activity.ts`、`BoardActivity.tsx`（新增视图）、`types.ts`/`styles.ts`/`locales.ts` 接入；回归 `tests/unit/task-activity.test.ts`、`tests/client/activity.test.ts`、`harness/board-activity-shot.mjs` |

三组改动共用 `BoardPage.tsx` / `styles.ts` / `locales.ts`，但落在不同代码块：密度用 `data-density` 与 `.dshc-board-density*`，活动用 `.dshc-activity*` 与 `runtime.activity`，侧栏只加一条属性选择器覆盖。发版前 `git diff --check` 无空白错误；构建后 `lib/client.js` 同时含三组符号（`data-commander-board-sidebar` 2 处、`dshc-board-density` 10 处、`dshc-activity` 99 处）。

**未提交、因此不在本次发布内**（发版前已存在，未擅自提交）：`docs/architecture/dependency-*`、`docs/design/dependency-gate-*`、`docs/validation/gate-*`、`packages/dsh-commander/tests/artifacts/`。npm 包 `files` 清单不含这些路径，塔包 90 个文件已核对无命中。

### 1.2 门禁

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0（host + client 两个 tsconfig） |
| `pnpm --filter dsh-commander test` | **985/985 PASS**，0 fail（最终提交上复跑；`duration_ms 7034.1`） |
| `pnpm --filter dsh-commander build` | exit 0（host tsc + client tsdown/wrap + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release 增量 0.76s，5 个既有 warning；无 native 改动） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]`，`sizeBytes:996171` |
| `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（27 个脚本；含 `board-density.mjs`、`board-activity`、`board-card` 等） |

## 2. 发布

| 项 | 值 |
|---|---|
| 功能提交 | `92fa219855f68ec7dd50a76b7dc904bf6458e67e`（37 文件，+3274/−48） |
| 发布提交 | `6e582d88742fc7cfeb058c91b92ff347d3bbc202`（只改 `packages/dsh-commander/package.json` 的 `version`） |
| Tag | annotated `v0.3.24`，tag object `fa5061082ab761b128383204bf219b90dacff37c`，指向 `6e582d8` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.24 |
| 资产 | tgz / native shell / sha256 均 `uploaded`（见 §2.2） |
| 推送 | `4b160cd..6e582d8 master -> master`、`v0.3.24 -> v0.3.24`（fast-forward，未 force） |

### 2.1 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 996,171 | `25b797cb66923d37ba9b5a950dafac80a6ba5c4f9cddd265b198769befc56850` |
| `lib/window.js` | 1,009,211 | `2fedccebb0c7953cae7d7411cb8f7a04e653ee757794bd11207f62b2e2b092bc` |
| `lib/host/index.js` | 34,349 | `3548c1bd6e64b4e9757be3c887dc259b42497b8e9e729ecd52e46552c3e6f5b8` |
| `lib/host/query/task-runtime.js` | 14,168 | `93831c6262121f64be3adadf494f472661605c1db7993e8c018461ff9501d1b2` |
| `lib/host/query/tool-activity.js`（新增） | 12,375 | `509b9ee19dcf9917abc6f6bc8e104bd7cced09e56633c7da0a0e9f977e476264` |
| native shell（darwin-arm64） | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| Release tgz | 3,018,485 | `ce1a769eb183f5dec8841bbc506c8d6ae2f75d9a4150250ceacbe19be1b10d84` |

> native shell 与 v0.3.23 同 SHA：本轮无 native 改动，增量重编译字节不变。

### 2.2 塔包与 Release 资产核对

- `npm pack --ignore-scripts` → 解包删 `package.json` 的 `scripts.prepare` → 重新打包为 `dsh-commander-0.3.24-release.tgz`；
- **90 个文件**，`version=0.3.24`，`scripts.prepare` 不存在；
- 包内 `lib/window.js`、`lib/client.js`、`lib/host/index.js`、`lib/host/query/task-runtime.js`、`lib/host/query/tool-activity.js`、native shell 与仓库构建逐字节 `cmp` 一致；
- 包内 `lib/client.js` 含三组改动符号；`lib/host/query/tool-activity.js` 含 `ACTIVITY_RECENT_LIMIT`（3 处）；
- 从 Release 回下载三个资产并逐字节比对：tgz、native shell、`.sha256` 均一致；`shasum -a 256 -c` → `OK`；
- `git ls-remote origin 'refs/tags/v0.3.24*'` → tag object `fa50610…` / commit `6e582d8…`；`refs/heads/master` → `6e582d8…`。

## 3. Desktop 安装

| 项 | 值 |
|---|---|
| 旧包备份 | `/tmp/dsh-commander-before-release-0324-20261210-190205/dsh-commander`（0.3.23；client `b559fd10…`、window `43d70f5a…`、native `07ac6104…`） |
| 安装 | `plugin_manager remove_bundle dsh-commander`（908ms）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.24/dsh-commander-0.3.24-release.tgz`（10s） |
| 结果 | `version=0.3.24`，`application=restart-required`，`restartReason=unmanaged-plugin` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `.../download/v0.3.24/dsh-commander-0.3.24-release.tgz` |
| 安装后核对 | `version=0.3.24`、`scripts.prepare` 不存在；`lib/client.js`、`lib/window.js`、`lib/host/index.js`、`lib/host/query/tool-activity.js`、native shell 五个 SHA 与仓库构建逐项一致；`lib/host/query/task-runtime.js` 同为 `93831c62…` |

安装是快照式替换，**当前 DSH 进程仍跑旧代码**，需用户手动重启后生效（见 §5）。

## 4. 安装后逐项验证

### 4.1 验证环境（真实 Web + 夹具，明确标注）

- **真实 Web**：隔离 `DSH_HOME=/tmp/dshc-verify-0324/home`、profile `cver`，用 Release 塔包安装，`dsh --profile cver --port 0 --no-open` 启动；地址 `http://127.0.0.1:55485/`（验证完成后已关闭）。隔离 profile 无账号/工作区/任务，因此通过 CDP `Fetch.fulfillRequest` 把 `/commander/state` 换成一组成熟形态的看板快照（5 张卡，含执行中/思考中/会话停止/无活动/排队），**页面、宿主 shell、插件 bundle 都是真实的**，只有任务数据是注入的。
- **渲染夹具**：`tests/client/harness/board-density-shot.mjs`、`board-activity-shot.mjs`、侧栏 fixed 夹具均加载真实 `lib/client.js` + 真实 CSS；用于覆盖真实 Web 里无法触发的「右侧栏页签卡片」（隔离 profile 没有 better-sidebar，也没有指挥官绑定会话）。
- 两种来源的截图在下文分别标注；真实 Web 的结论只引用 §4.2–4.4 中标 `[真实 Web]` 的数值。

真实 Web 三次运行均无 `Runtime.exceptionThrown` / console error；页面加载 `dsh-commander/client.js` 成功。

### 4.2 右侧栏任务面板：顶部无空带，筛选栏紧贴顶部

**真实 Web / 最终构建 CSSOM**（在真实页面里给根元素设 `--dsh-frame-top-clearance: 48px`，同一份 `.dshc-board` 分别放在主面板与 `[data-commander-board-sidebar]` 包裹里）：

| 指标 | 主面板 | 右侧栏包裹 |
|---|---|---|
| `.dshc-board` 计算 `padding-top` | **48px** | **0px** |
| 看板头 top | 48px | — |
| 筛选栏 top | 101px | — |
| 命中规则 | — | `[data-commander-board-sidebar] .dshc-board { padding-top: 0px; }` |

**夹具几何**（视口 1103×844，右侧栏内容宽 1063px，根变量 48px，旧/新声明只差这一条）：

| 指标 | 修复前 | 修复后 |
|---|---|---|
| `.dshc-board` padding-top | 48px | **0px** |
| 页签栏底 → 看板头 | 48px | **0px** |
| 页签栏底 → 筛选栏 | 101px | **53px** |
| 看板头高度（页签栏底 → 筛选栏的 53px 即看板头本身） | 53px | 53px（不变） |

截图：

![侧栏顶部修复前后](./screenshots/1-sidebar-before-after.png)

左：修复前，红框为 48px 空带；右：修复后，看板头紧贴页签栏。原图见 `1-sidebar-before.png` / `1-sidebar-after.png`。

### 4.3 卡片密度切换：两种形态、刷新保持、主面板与侧栏都生效

`[真实 Web]` 同一页面，清洁截图场景为 3 张卡（2 运行中 + 1 排队）；另一次 5 卡运行得到同样的 51px 结论：

| 状态 | `.dshc-board[data-density]` | 卡片高度 | localStorage | 说明 |
|---|---|---|---|---|
| 默认详细 | `detailed` | 233 / 215 / 141 px（3 卡，含活动块） | — | 分段控件「详细」`aria-pressed=true` |
| 点「紧凑」 | `compact` | **51 / 51 / 51 px**（5 卡运行：51×5） | `dshc:board-density:v1=compact` | 全部 `data-density=compact`，身份行/底行不渲染 |
| 刷新页面后 | `compact` | **51 / 51 / 51 px** | `compact` | 偏好保持，无需重新切换 |
| 切回详细 | `detailed` | 233 / 215 / 141 px | — | 活动块恢复 |

`[夹具]` 30 张卡：详细 121–144px（均值 123.2）、紧凑全部 51px；主面板与右侧栏同时挂载时，任一侧切换，另一侧通过同文档自定义事件同步（`board-density.mjs` 23/23）。侧栏 560px 视口下紧凑卡仍为 51px，长工作区名完整、标题单行省略。

截图：

![详细卡](./screenshots/2-density-detailed.png)
![紧凑卡](./screenshots/2-density-compact.png)

左/上为改动前详细形态，右/下为紧凑形态（30 卡，1440×900）。侧栏紧凑形态：

![侧栏紧凑](./screenshots/2-density-compact-sidebar.png)

真实 Web 的清洁截图（1440×913，隔离实例 + 注入状态）：

![真实 Web 详细](./screenshots/4-real-web-detailed.png)
![真实 Web 紧凑](./screenshots/4-real-web-compact.png)

### 4.4 运行中卡片：当前 tool call、hover 最近几条、空态/停止态可辨

`[真实 Web]`：

- 执行中卡：活动块显示 `bash · npm run build --watch · 执行中 · 19s 前`，下方 3 行迷你时间线（running / edit / read），卡片高度 233px；
- 鼠标移到活动块：展开「本轮工具轨迹 · 24 次工具调用」浮层，列出 5 条（bash 执行中、edit/read/grep/write 完成 + 耗时 + 距今时间 + 更新时间），**浮层展开前后卡片高度均为 233px**；
- 思考中卡：只显示「思考中 · 17s 前」，不显示工具行；
- 会话停止卡：活动块变红，显示「会话已停止 · 2m 前」，失败工具带红色 × 与 `session-stopped`；
- 排队卡：`data-task-id=task_queued` 上活动块数量 **0**；
- 运行期 console / exception 错误 **0**。

`[夹具]` `board-activity-shot.mjs` 额外覆盖：刚派发无工具的 `starting` 空态、`turn/end` 降级、紧凑卡单行脉冲点 + 工具名、hover 不改变卡片高度、只对 running 卡挂载。

截图：

![活动块与 hover](./screenshots/4-real-web-activity-hover.png)

夹具中的运行中列特写（执行中 / 思考中 / 会话停止）与 hover 浮层：

![夹具运行中](./screenshots/3-activity-running-detailed.png)
![夹具 hover](./screenshots/3-activity-hover.png)
![紧凑活动指示](./screenshots/3-activity-compact.png)

> 对照说明：改动前的详细卡（`2-density-detailed.png`）没有活动区；`4-real-web-detailed.png` 中每张 running 卡多出活动块/时间线，即为第③项生效图。侧栏卡片因隔离 profile 无 better-sidebar/绑定会话，使用固定夹具（`REPORT` 与截图均标注），几何结论与最终构建 CSSOM 一致。

## 5. 生效方式与回滚

### 5.1 生效方式（需要用户手动重启，未自动重启）

本轮 **Host + Client 都改了**（Host 新增 `lib/host/query/tool-activity.js`、`task-runtime.js` 活动投影；Client 改 bundle），安装返回 `restart-required`：

1. **重启 DSH**（由用户选择时机手动重启；Agent 未 kill 宿主、未创建 launchd/定时任务、未调用 `osascript quit`/`open -a`）；
2. 重启后**硬刷新页面**（macOS `Cmd+Shift+R`）拉取新 `lib/client.js`；
3. 只硬刷新、不重启：浏览器可能拿到旧 Host 的快照（无 `runtime.activity`），活动块不出现；只重启、不重装：本轮已重装，重启即可。

### 5.2 回滚

- **旧包备份**：`/tmp/dsh-commander-before-release-0324-20261210-190205/dsh-commander`（0.3.23，完整包）。
- **推荐回滚（走 Release）**：

```bash
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.23/dsh-commander-0.3.23-release.tgz
```

然后手动重启 DSH + 硬刷新。该塔包 SHA 见 `docs/validation/release-v0.3.23-2026-12-10/REPORT.md`。

- **离线兜底**：把备份目录复制回 `~/.dsh/profiles/desktop/node_modules/dsh-commander`，再重启；注意 profile 的 `package.json` 依赖仍指向 v0.3.24，下一次插件操作可能把它换回，优先用上面的 Release 回滚。
- commander 存储域数据保留在 `~/.dsh/storages`（域 `commander`），回滚不丢任务数据。

## 6. 边界与未验证项

- 只改/只发 `dsh-commander`；未改与三项无关的代码，未提交/未打包 §1.1 列出的未跟踪文档与 `tests/artifacts/**`。
- live 只做备份、安装与只读核对；**未写 live 数据、未重启宿主**。
- 真实 Web 验证是隔离 `DSH_HOME` + 注入的 `/commander/state`（无账号/无真实任务），不是用户 live Desktop 的端到端会话；真实 Host 的 tool/call → SSE → 看板刷新链路由 `task-activity` 单测与 fake session/event 覆盖，需用户重启后在实际任务上走查。
- 右侧栏页签卡片未在真实 Web 中打开（隔离 profile 无 better-sidebar、无绑定会话）；其顶部修复用同构建夹具 + 最终构建真实 Chrome CSSOM 双重验证。
- 未在 live Desktop 上做鼠标点击走查；重启后的最终 UI 走查由用户执行。
