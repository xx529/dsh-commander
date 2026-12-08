# dsh-commander v0.3.9 发布与 Desktop 安装记录（2026-12-08）

> 任务：`task_mxerf4yac1fa2a`（六条优化发版）。
> 边界：只发 `dsh-commander` 这一处改动；不动其它插件与工作区；未 force push、未改历史；未 kill 宿主、未自动重启。实机验收（装完 + 重启后 6 条）留给用户。

## 1. 范围与提交

| 项 | 值 |
|---|---|
| 功能提交 | `90769a5` `feat: 换任旧会话接续、看板会话/需求筛选与同会话轨道/悬停迟滞` |
| 发布提交 | `5b88ff2` `chore: release v0.3.9` |
| master | `5b88ff2`（已推送） |
| Tag | annotated `v0.3.9`，tag object `6b3d8457e4e63e6b39839537d6a33413310ee050`，指向 `5b88ff2` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.9 |
| 资产 | tgz / native shell / sha256 均 `uploaded` |

本次只包含三处已验收改动：

1. Host：新增 `packages/dsh-commander/src/host/rotation/redirect.ts`，挂 `agent/pre-step`；换任后旧会话提问按「新会话是否已有真实用户消息」转投开场或注入 notice；`commander_*` 的 `when` 未放宽。
2. Client：筛选新增会话/需求两维、卡片工作区/需求/会话字段点击即筛选与再点取消、`data-filter-active` + `aria-pressed`、与 `BoardFilter` 双向一致。
3. Client：同会话会话行首 2px 紫轨、删顶部「共享会话」条与卡片紫顶边、工作区名延长到未读徽标左缘、悬停并集加入依赖、120ms 迟滞。

`docs/architecture/{implementation-plan,rotation-contract-patch}.md` 为对应契约同步；`tests/artifacts/**`（7.9MB 生成物，含上一任务的 board-a2/board-requirement 页面）未提交，只提交 `docs/validation/**` 与测试源码。

## 2. 门禁

在发布提交 `5b88ff2` 上复跑：

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **890/890 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | exit 0（host + client + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release，增量 0.78s） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]`，865,904 B |
| `interact.mjs` | **257/257** |
| `board-panel.mjs` | **83/83** |
| `board-card.mjs` | **13/13** |
| `board-motion.mjs` | **28 checks ALL PASS** |
| `board-hover.mjs` | **7/7**，`flicker:0` |
| 全量 `run-harness.mjs`（19 个脚本） | **PASS** |
| `tests/e2e/r6-e2e.mjs`（隔离 profile + stub 模型） | **25/25 PASS** |

> 注：单独复跑 harness 时 `board-panel.mjs` 的 `argv[2]` 是导出 HTML 路径、不是 client 路径；本轮首次误传曾把 `lib/client.js` 覆盖成 HTML，已重新 `build` 并按各脚本正确参数复跑（`board-panel` 不传参）。上表数字均为重建产物上的结果。

## 3. 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 865,904 | `a095e0098f120549ef7101a98f61e3ab796fcf753a7f554cfee55643c96274e9` |
| `lib/window.js` | 917,855 | `7d87cac29296e715661a6e469b3ac3cc0d905ffa373ffdbda40f095d1d21c263` |
| `lib/host/index.js` | 30,302 | `e07e8dc1ed409d875f67d9ffcbccfe33d8050fa250941db7a7ab74d675f48e42` |
| native shell | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`（与 v0.3.8 相同，未改原生代码） |
| Release tgz | 2,952,771 | `7f3c10e96d3ab5e270f7cd8d0325ef4de8f72aa727251c000d16ca984442d3d7` |

塔包：88 files，`version=0.3.9`，`scripts.prepare` 已移除；包内四个产物 SHA 与仓库构建逐项一致。

## 4. 冒烟清单（逐条）

| # | 项 | 结果 | 证据 |
|---|---|---|---|
| 1 | 换任后旧会话提问：新会话空 → 转投开场 | PASS：`commander-rotation-redirect`，新会话收到原话作为开场，旧会话保留原话并回复「已转到新会话」 | `r6-e2e-summary.json` 场景 2 共 8 条 |
| 2 | 换任后旧会话提问：新会话非空 → notice 提醒 | PASS：`commander-rotation-notice`，新会话未收到该问题，旧会话回复换任提醒 | `r6-e2e-summary.json` 场景 3 共 6 条 |
| 3 | 筛选按需求名 | PASS：点需求名 → 3/5，需求下拉同步「登录改造」，需求行琥珀激活 | [01-filter-requirement.png](shots/01-filter-requirement.png) |
| 4 | 筛选按会话名 | PASS：点会话名 → 2/5，会话下拉同步「登录问题排查」，会话行紫色激活 | [02-filter-session.png](shots/02-filter-session.png) |
| 5 | 点工作区/需求/会话 → 全板筛选；再点取消 | PASS：工作区 2/5、需求 3/5、会话 2/5；再点同一字段恢复 5/5、筛选器归零、清空按钮 disabled | [04-filter-workspace.png](shots/04-filter-workspace.png)、[03-filter-cleared.png](shots/03-filter-cleared.png) |
| 6 | 同会话卡前 2px 紫轨 | PASS：会话行首 2px 紫轨，与需求琥珀轨相同几何（`left:-7px; top:2px; bottom:2px; width:2px`） | [07-focus-session.png](shots/07-focus-session.png) |
| 7 | 看板顶部无「共享会话」条 | PASS：header 只剩看板/回收站 tab；`dshc-board-hover-hint` 样式与节点均已删除 | [05-rest.png](shots/05-rest.png) |
| 8 | 卡片无紫顶边 | PASS：会话匹配不再有 `::after` 顶边，样式测试断言 `STYLES.includes("data-session-match='true']::after") === false` | [05-rest.png](shots/05-rest.png)、[06-focus-requirement.png](shots/06-focus-requirement.png) |
| 9 | 工作区名延长到未读标识左侧 | PASS：未读卡胶囊右界停在「未读」徽标左缘，非未读卡可用到行尾 | [10-unread-longname.png](shots/10-unread-longname.png) |
| 10 | 悬停无关联卡只亮自己 | PASS：锚点保持、其余全部暗淡（`dim=5`） | [09-focus-isolated.png](shots/09-focus-isolated.png) |
| 11 | 鼠标正常速度横穿卡片间隙 10 次不闪 | PASS：`crossings:10, flicker:0`，每次 `leave-gap` 锚点仍为旧卡、`enter-next` 立即切换 | [board-hover.log](board-hover.log) |

R6 的两条为 Host 行为，证据是隔离 profile 的真实 `user/message` 事件与 `source.kind`（stub 模型，不联网、不碰 live）。**没有做旧会话聊天界面的截图**：当前 desktop profile 仍跑 0.3.8，新 Host 需重启才加载；隔离 profile 的 Web 端被登录门拦住，无法渲染这两个会话。真实界面按交付约定由用户重启后一次性验收。

## 5. Release 资产校验

```bash
curl -sSL -o dl.tgz https://github.com/xx529/dsh-commander/releases/download/v0.3.9/dsh-commander-0.3.9-release.tgz
shasum -a 256 dl.tgz
# 7f3c10e96d3ab5e270f7cd8d0325ef4de8f72aa727251c000d16ca984442d3d7  2,952,771 B
gh release view v0.3.9 --json assets --jq '.assets[] | [.name,.state,.size]'
# dsh-commander-0.3.9-release.tgz uploaded 2952771
# dsh-commander-shell-darwin-arm64 uploaded 5799664
# dsh-commander-shell-darwin-arm64.sha256 uploaded 99
git ls-remote --tags origin 'refs/tags/v0.3.9*'
# 6b3d8457e4e63e6b39839537d6a33413310ee050 refs/tags/v0.3.9
# 5b88ff263f217bd4d34728a36768b1fd2569fd4e refs/tags/v0.3.9^{}
```

## 6. Desktop 安装

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-039-20261208-231634/dsh-commander`（旧 0.3.8） |
| 安装方式 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.9/dsh-commander-0.3.9-release.tgz` |
| 结果 | 版本 **0.3.9**，`application=restart-required`，`restartReason=unmanaged-plugin` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → v0.3.9 Release URL |
| 安装 SHA | client `a095e009…`、window `7d87cac2…`、host `e07e8dc1…`、native `1c5c6e67…`，与 Release 包逐项一致；`scripts.prepare` 不存在 |
| 新符号抽查 | `lib/host/rotation/redirect.js` → `commander-rotation-redirect`；`lib/client.js` → `data-filter-active`、`BOARD_HOVER_CLEAR_MS`、`board.filter.requirement` |

安装后未 kill 宿主、未自动重启。

## 7. 生效方式（用户手动）

1. 菜单栏 DeepSeek Harness → 退出（`Cmd+Q`），再重新打开；
2. 或执行 `osascript -e 'quit app "DeepSeek Harness"'` 后手动重开。

**重启后才生效**：安装是快照式的，Host 的 `redirect.ts` 与 Client 新看板都要重启后才会加载；仅刷新页面只能拿到旧 Host 对应的旧 bundle。

重启后请一次性验收 6 条：换任旧会话空/非空两种接续、按会话/需求筛选、点字段筛选与再点取消、同会话紫轨、无共享会话条与无紫顶边、工作区长名到未读徽标、无关联只亮自己、横穿间隙 10 次不闪。
