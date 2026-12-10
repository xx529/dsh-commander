# dsh-commander v0.3.25 发布、安装与三项改动验收（2026-12-10）

> 任务：`task_mxhlxq379514bc`（工作区 `dsh-commander`）。
> 范围：把三组已完成的看板改动统一发版、安装到 Desktop profile，并逐项验证：
> ① 每卡独立切换紧凑/详细（详细卡右下按钮、紧凑卡右上 hover、混合 pill、顶部重置、localStorage 持久化）；
> ② 活动块默认折叠一行、点击展开最近 5 条、完成态耗时固定、新 tool 220ms 滑入 + FLIP、reduced-motion 跳变、仅进行中行每秒重渲染；
> ③ 摘要优先 `params.description`（BFS 逐层、仅非空字符串），否则工具类型兜底；`detailSource` 控制点号；统一截断 119 字 + `…`，不出现 `undefined`/`{}`。
> 边界：只发 `dsh-commander`；未改无关代码、未动任务数据、未清其它未提交改动、未自动重启 DSH。

## 1. 发版前检查：三组改动都在，且没有互相覆盖

工作树在发版前同时包含三组未提交改动。逐文件核对后确认三组都在，且落在不同代码块（共用 `BoardPage.tsx` / `styles.ts` / `locales.ts` 但互不覆盖）：

| 改动 | 关键落点 | 回归 |
|---|---|---|
| ① 单卡密度（第 2 轮） | `board.ts`（`BoardDensityOverrides`、`boardCardDensity`、`toggleBoardCardDensity`、`storeBoardDensityPref`、独立 localStorage key）；`BoardPage.tsx`（覆盖 state、`mixedDensity`、顶部混合 pill、详细卡按钮在 `.dshc-board-card-actions`、紧凑卡 `floating` 按钮、`motionSignature` 含每卡有效密度）；`styles.ts`（`.dshc-board-density-mixed`、紧凑卡右上 `.dshc-board-card-density-toggle`、操作区分隔线）；zh/en 文案 | `board.test.ts` / `card-layout.test.ts` / `board-styles.test.ts` / `locales.test.ts` / `harness/board-density.mjs`（42/42） |
| ② 活动块（第 2 轮） | `BoardActivity.tsx`（默认 `expanded=false`、`ACTIVITY_EXPANDED_LIMIT=5`、`LiveTime` 只给进行中行、`data-fresh` + 220ms 入场、FLIP `translateY`、reduced-motion 直接跳变）；`activity.ts`（`finishedDurationOf`、`toolTimeOf`、`toolStatusText`「已完成」、`activityMotionOf`） | `activity.test.ts` / `harness/board-activity-shot.mjs` |
| ③ 摘要优先 description（第 3 轮） | `src/host/query/tool-activity.ts`（`findToolDescription` BFS 6 层/500 节点、`summarizeToolCall` 返回 `{text, source}`、`detailSource` 可选字段、合法对象缺字段不再回显 `{}`）；`BoardActivity.tsx`（`detailSource==='description'` 才显示 `·`）；`types.ts` 加法字段 | `tests/unit/task-activity.test.ts` / `tests/client/activity.test.ts` / `harness/board-activity-shot.mjs` |

交叉核对：

- `git diff --check` 无空白错误；
- 构建产物同时包含三组符号：`lib/client.js` 含 `board-density-overrides`（3）、`dshc-board-density-mixed`（3）、`dshc-activity-row-in`（2）、`detailSource`（2）、`activity-desc-dot`（2）；`lib/host/query/tool-activity.js` 含 `findToolDescription`（2）、`detailSource`（1）；
- 未提交、因此不在本次发布内的存量改动：`docs/architecture/dependency-*`、`docs/design/dependency-gate-*`、`docs/validation/gate-*`、`packages/dsh-commander/tests/artifacts/**`。塔包 `files` 清单不含这些路径，90 个文件已核对无命中。

### 1.1 门禁

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0（host + client 两个 tsconfig） |
| `pnpm --filter dsh-commander test` | **995/995 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | exit 0（host tsc + client tsdown/wrap + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release 增量 0.77s，5 个既有 warning；无 native 改动） |
| `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（26 个脚本，含 `board-density.mjs`、`board-activity-shot.mjs`、`interact.mjs` 等） |
| `board-density.mjs` 单独复跑 | **42/42** |
| `board-activity-shot.mjs` 单独复跑 | 退出 0，生成折叠/展开/过渡帧夹具（内部断言 34 项） |

## 2. 发布

| 项 | 值 |
|---|---|
| 功能提交 | `ddd72b43a64ed42681e2eb377abce2db724a08f5`（40 文件，+2032/−583） |
| 发布提交 | `b3b740a2f4adff744e3158899146f554afde5002`（只改 `packages/dsh-commander/package.json` 的 `version`） |
| Tag | annotated `v0.3.25`，tag object `e4696100805b900f0cebb4bbfbc5ab77203c3ff9`，指向 `b3b740a` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.25 |
| 资产 | tgz / native shell / sha256 均 `uploaded` |
| 推送 | `46c9bc4..b3b740a master -> master`、`v0.3.25 -> v0.3.25` |

### 2.1 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 1,006,877 | `0303213bf7b5429cea3be7d92f81b331504df76607ac9303e235dc464fc8aaf1` |
| `lib/window.js` | 1,013,755 | `72067e621ec219a43121557a82afe0115c45b75894fa397dfdbaf77dc017bbca` |
| `lib/host/index.js` | 34,349 | `3548c1bd6e64b4e9757be3c887dc259b42497b8e9e729ecd52e46552c3e6f5b8` |
| `lib/host/query/tool-activity.js` | 15,253 | `791d9cdd0beee7a1f87afbf0e19986badc457744542cacf361d0a7485fd71e04` |
| native shell（darwin-arm64） | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| Release tgz | 3,023,499 | `6752ad2a25ae556691a07e40c7276d6d5da3d9694cd6b49b0b69dfc46acd5c70` |

> native shell 与 v0.3.24 同 SHA：本轮无 native 改动，增量重编译字节不变。

### 2.2 塔包与 Release 资产核对

- `npm pack --ignore-scripts` → 解包删 `package.json` 的 `scripts.prepare` → 重新打包为 `dsh-commander-0.3.25-release.tgz`；
- **90 个文件**，`version=0.3.25`，`scripts.prepare` 不存在；
- 包内 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、`lib/host/query/tool-activity.js`、native shell 与仓库构建逐字节一致；
- 从 Release 回下载 tgz / native shell，与本地构建逐字节 `cmp` 一致；`.sha256` 校验 `OK`；
- `git ls-remote --tags origin 'refs/tags/v0.3.25*'` → tag object `e469610…` / commit `b3b740a…`；`refs/heads/master` → `b3b740a…`。

## 3. Desktop 安装

| 项 | 值 |
|---|---|
| 旧包备份 | `/tmp/dsh-commander-before-release-0325-20261210-225351/dsh-commander`（0.3.24；client `25b797cb…`、window `2fedcceb…`、native `07ac6104…`，另存 `sha256.txt`） |
| 安装 | `plugin_manager remove_bundle dsh-commander`（1.1s）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.25/dsh-commander-0.3.25-release.tgz`（58.6s） |
| 结果 | `version=0.3.25`，`application=restart-required`，`restartReason=unmanaged-plugin` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `.../download/v0.3.25/dsh-commander-0.3.25-release.tgz` |
| 安装后核对 | `version=0.3.25`、`scripts.prepare` 不存在；`lib/client.js`、`lib/window.js`、`lib/host/index.js`、`lib/host/query/tool-activity.js`、native shell 五个 SHA 与仓库构建逐项一致 |

安装是快照式替换，**当前 DSH 进程仍跑旧代码**，需用户手动重启后生效（见 §5.1）。

## 4. 安装后逐项验证

### 4.1 验证环境（真实 Web + 夹具，明确标注）

- **真实 Web**：隔离 `DSH_HOME=/tmp/dshc-verify-0325/home`、profile `cver`，用 Release 塔包安装 `0.3.25`，`dsh --profile cver --port 0 --no-open` 启动；地址 `http://127.0.0.1:63649/?token=…`（验证完成后已关闭）。隔离 profile 无账号/工作区/任务，因此通过 CDP `Fetch.fulfillRequest` 把 `/commander/state` 换成一组看板快照（7 张卡：2 运行中含 description/兜底两种活动、1 排队、1 受阻、1 待验收、1 待派发、1 已验收），**页面、宿主 shell、插件 bundle、样式都是真实的**，只有任务数据是注入的；同时用脚本禁用 SSE（隔离实例无真实会话），由 HTTP 快照 + 轮询渲染。
- 真实 Web 上执行 **38 项断言，38/38 通过，console / exception 错误 0**；卡片尺寸、按钮位置、混合态、覆盖表、刷新保持、展开高度、耗时冻结均取自真实 DOM 计算值。
- **渲染夹具**：`board-density-shot.mjs`、`board-activity-shot.mjs` 加载真实 `lib/client.js` + 真实 CSS 生成自包含 HTML，用于真实 Web 无法触发的「新 tool 到达过渡帧」（注入快照不含新事件流）。
- 隔离 shell 首次启动的「预览版说明 / 开始使用」浮层（非本插件）在截图前隐藏，否则整页被遮罩；真实 Web 结论只引用页面自身 DOM 计算值。

### 4.2 ① 单卡密度：详细卡右下、紧凑卡右上、混合态、顶部重置、刷新保持

`[真实 Web]`（7 卡，1440×900）：

| 检查 | 结果 |
|---|---|
| 默认全局详细 | `data-density=detailed`，7/7 卡 detailed，无混合 pill |
| 详细卡按钮位置 | 按钮在 `.dshc-board-card-actions` 内（`inActions=true`），操作行右端距卡片右边缘 7px、位于卡片底部 40px 内；卡片不 hover 时操作行 `opacity=0` |
| 详细卡 hover | 真实鼠标移入后操作行 `opacity=1`；第一枚是双向上箭头（`折叠为紧凑卡`），后接 1px 分隔线 |
| 顶部「紧凑」全局重置 | 7/7 卡 `compact`，高度全部 **51px**；混合 pill 消失 |
| 紧凑卡按钮位置 | `floating=true`，按钮在卡片右上（top+4、right-3）；未 hover 不可见，hover 后 `opacity=1` |
| 单卡切换两张（运行中 + 待验收） | 2 张 compact、5 张 detailed；顶部出现「混合」pill；两个全局选项 `data-active=false` / `aria-pressed=false` |
| 覆盖表 | `dshc:board-density-overrides:v1 = {"task_run_desc":"compact","task_review":"compact"}`，仅存与全局不同的 2 张 |
| 硬刷新后 | 仍 detailed + 混合 pill；同样 2 张 compact；覆盖表原样保留 |
| 顶部「详细」重置 | 7/7 detailed，混合 pill 消失，覆盖表变为 `{}` |

截图：

![详细卡（真实 Web）](./screenshots/01-realweb-detailed.png)
![详细卡右下按钮（hover）](./screenshots/02-realweb-detailed-hover-density-button.png)
![紧凑卡（真实 Web）](./screenshots/03-realweb-compact.png)
![紧凑卡右上按钮（hover）](./screenshots/04-realweb-compact-hover-density-button.png)
![混合态](./screenshots/05-realweb-mixed.png)
![刷新后保持](./screenshots/06-realweb-mixed-after-reload.png)
![顶部重置](./screenshots/07-realweb-reset-detailed.png)

### 4.3 ② 活动块：默认一行、点击展开 5 条、完成态时间固定、新 tool 无硬切

`[真实 Web]`：

| 检查 | 结果 |
|---|---|
| 默认折叠 | `data-expanded=false`、展开容器 `height=0px`、活动块仅 26px 高，一行显示 `bash · 监听构建并增量重新打包 · 执行中 · N s` + chevron |
| 点击展开 | 5 行，`height=120px`（5×24px）；行序 bash/edit/read/grep/write，最新在前 |
| 混排点号 | 第 1 行（description）显示 `·`，其余路径兜底行无点号 |
| 完成态耗时 | `edit 340ms`、`read 1.2s`、`grep 80ms`、`write 700ms` 固定；等待 1.1s 后进行中行 `17.3s→18.3s`，完成行仍 `340ms` |
| Esc / 点外部 | 收起（`data-expanded=false`） |
| 新 tool 入场 | `[夹具]` `transition-before`（4 行）→ 60ms 帧：新行淡入/滑入、旧行由 FLIP 下推、容器高度处于中间态；CSS `dshc-activity-row-in 220ms`，reduced-motion 下 `animation:none`、FLIP 直接落位（`data-motion=instant`） |

截图：

![折叠一行](./screenshots/08-realweb-activity-collapsed.png)
![点击展开 5 条](./screenshots/09-realweb-activity-expanded-5.png)
![新 tool 到达前](./screenshots/11-fixture-transition-before.png)
![新 tool 到达 60ms 帧（滑入 + 下推）](./screenshots/12-fixture-transition-mid.png)

### 4.4 ③ 摘要：带 description 显示 description，不带回退，无 undefined

`[真实 Web]`：

| 检查 | 结果 |
|---|---|
| 带 description | `detail = "· 监听构建并增量重新打包"`，`detailSource=description`，点号存在 |
| 不带 description | `detail = "npm run build"`（bash 命令首行），`detailSource=fallback`，无点号 |
| 展开列表混排 | 第 1 行带 description 显示点号，其余路径行无点号 |
| 文本洁净 | 整块看板文本无 `undefined`、`{}`、`[object Object]`、`null`、`NaN` |
| 截断 | 单测覆盖：119 字 + `…`；宿主侧合法对象缺字段返回空串，不再回显 JSON 字面量 |

截图（左：无 description → 回退 command；右：有 description → description，带 `·`）：

![description 对照](./screenshots/14-description-compare.png)

真实 Web 同屏两张卡（受卡片宽度限制，长文本按 CSS 省略号截断）：

![真实 Web 摘要卡](./screenshots/10-realweb-summary-cards.png)

> 说明：`14-description-compare.png` 与 `11/12` 为夹具截图（真实 `lib/client.js` + 真实 CSS + mock 数据）；其余为真实 Web 截图。夹具卡片更宽，便于看清 description 与兜底差异。

## 5. 生效方式、硬刷新与回滚

### 5.1 生效方式（需要用户手动重启，未自动重启）

本轮 **Host + Client 都改了**（Host `lib/host/query/tool-activity.js` 摘要逻辑；Client bundle），安装返回 `restart-required`：

1. **重启 DSH**（由用户选择时机手动重启；Agent 未 kill 宿主、未创建 launchd/定时任务、未调用 `osascript quit`/`open -a`）；
2. 重启后**硬刷新页面**：macOS `Cmd+Shift+R`（Windows/Linux `Ctrl+Shift+R`）；
3. 只硬刷新、不重启：浏览器可能拿到旧 Host 快照（摘要仍是旧逻辑），第二项活动块正常但第三项 description 不生效；只重启、不重装：安装已完成，重启即可。

### 5.2 回滚到 v0.3.24

- **旧包备份**：`/tmp/dsh-commander-before-release-0325-20261210-225351/dsh-commander`（0.3.24 完整包）。
- **推荐回滚（走 Release）**：

```bash
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.24/dsh-commander-0.3.24-release.tgz
```

然后手动重启 DSH + 硬刷新。v0.3.24 塔包 SHA 见 `docs/validation/release-v0.3.24-2026-12-10/REPORT.md`。

- **离线兜底**：把备份目录复制回 `~/.dsh/profiles/desktop/node_modules/dsh-commander`，再重启；注意 profile 的 `package.json` 依赖仍指向 v0.3.25，下一次插件操作可能把它换回，优先用上面的 Release 回滚。
- commander 存储域数据保留在 `~/.dsh/storages`（域 `commander`），回滚不丢任务数据。

## 6. 边界与未验证项

- 只改/只发 `dsh-commander`；未改与三组无关的代码，未提交/未打包 §1 列出的未跟踪文档与 `tests/artifacts/**`。
- live 只做备份、安装与只读核对；**未写 live 数据、未重启宿主**；live 的最终 UI 走查由用户重启 + 硬刷新后执行。
- 真实 Web 验证是隔离 `DSH_HOME` + 注入的 `/commander/state`（无账号/无真实任务），不是用户 live Desktop 的端到端会话；真实 Host 的 tool/call → SSE → 看板刷新链路由 `task-activity` 单测与 fake session/event 覆盖。
- 真实 Web 无法注入「新 tool 到达」事件流，过渡帧用真实 bundle + 真实 CSS 的夹具（`data-fresh` + keyframes 暂停在 60ms）验证；这一项在 live 会话中应表现为新行滑入、旧行平滑下推。
- 隔离 shell 的欢迎浮层在截图时隐藏；它属于 DSH shell（非本插件），不影响看板行为。
- 未在 live Desktop 上做鼠标点击走查；重启后的最终 UI 走查由用户执行。
