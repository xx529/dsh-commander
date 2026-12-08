# dsh-commander v0.3.10 发布与 Desktop 安装记录（2026-12-09）

> 任务：`task_mxew05crb83a92`（0.3.9 验收暴露的两处布局问题修完发版）。
> 边界：只发 `dsh-commander`；未 force push、未改历史；未回退 0.3.9 的筛选/轨道/悬停迟滞；未 kill 宿主、未自动重启。
> 本轮只改 Client 样式（`src/client/styles.ts`），Host 产物与 0.3.9 逐字节相同。

## 1. 范围与提交

| 项 | 值 |
|---|---|
| 功能提交 | `2445c17` `fix(board): 工作区 chip 等宽 + 三行 icon/文本栅格对齐` |
| 发布提交 | `a109963` `chore: release v0.3.10` |
| master | `a109963e302070666aa78a72df9966ad96fdfeb2`（已推送） |
| Tag | annotated `v0.3.10`，tag object `4833eccf9ba8f2011548e1f093c4394444e67823`，指向 `a109963` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.10 |
| 资产 | tgz / native shell / sha256 均 `uploaded` |

功能提交只含：`src/client/styles.ts`、两份单测（`board-styles.test.ts`、`card-layout.test.ts`）、
两个截图/测量工具（`tests/client/harness/board-chip-shot.mjs`、`tools/dev/board-align-shot.mjs`）、
`docs/validation/board-card-identity-grid-2026-12-08/**`（前序任务证据）。
`tests/artifacts/**`（生成物）未提交；无无关改动。

## 2. 门禁（在发布提交 `a109963` 上复跑）

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **891/891 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | exit 0（host + client + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release，增量 0.60s） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]`，`sizeBytes:867049` |
| `interact.mjs` | **257/257** |
| `board-panel.mjs` | **83/83** |
| `board-card.mjs` | **13/13** |
| `board-motion.mjs` | **28 checks ALL PASS** |
| `board-hover.mjs` | **7/7**，`crossings:10, flicker:0` |

harness 原始输出：`harness/*.log`（五个脚本各自 exit 0）。

## 3. 冒烟：chip 等宽 + 三行栅格 + 未读右缘 + 窄宽 + 筛选 + 轨道

夹具：`board-chip-shot.mjs` 用**真实 `lib/client.js`**（与安装后的 client.js 同 SHA `c2b8c84f…`）
+ 真实 `STYLES` 渲染静态页面；`board-align-shot.mjs` 用无头 Chrome 在 1440/1100/570 三档测量并截图。
复跑脚本：`smoke.sh`；原始数据：`metrics-{1440,1100,570}.json`。

### 3.1 几何实测

| 宽度 | icon 左缘 | 文本起点 | 状态列右缘 | 行右缘 | chip 宽 | chip 右缘 | 未读 chip 右缘 / 徽标左缘 | 27 行溢出 |
|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1440 | 42 | 64 | 268.39 | 268.39 | 196 | 238 | 1085.19 / 1085.59（0.4px 取整差） | 无 |
| 1100 | 42 | 64 | 200.39 | 200.39 | 128.39（同板 128.39–128.41 小数尾差） | 170.39 | 813.59 / 813.59 | 无 |
| 570 | 34 | 56 | 170 | 170 | 106 | 140 | 716 / 716 | 无 |

- 三行 icon 左缘相对卡片内容左缘均为 `+13px`（padding 12 + border 1）；文本起点均为 `+35px`（13+16+6）；
- 状态列右缘 = 行右缘 = 卡片右缘 `-13px`，三档都成立；
- 1440 下 chip 宽度集合 `[196]`（长短名同板等长），1100 `[128.39,128.41]`，570 `[106]`。

### 3.2 截图

| # | 验收项 | 结果 | 证据 |
|---|---|---|---|
| 1 | 1440 长短名同屏 chip 等长 | PASS：`Research` / `Ubuntu-server-dsh-agent-workspace` / 超长名三卡 chip 同宽 196px，短名也铺满，长名胶囊内省略 | [01-rest-1440](shots/01-rest-1440.png)、[03-short-long-1440](shots/03-short-long-1440.png) |
| 2 | 三行对齐参考线 | PASS：蓝=icon 左缘 42、红=文本起点 64、紫=chip 右缘 238、绿=状态列右缘 268.39；工作区/需求/会话三行文本起点都落在红线 | [02-align-zoom-1440](shots/02-align-zoom-1440.png)、[06-align-zoom-1100](shots/06-align-zoom-1100.png)、[08-align-zoom-570](shots/08-align-zoom-570.png) |
| 3 | 未读卡 chip 停在徽标左缘 | PASS：chip 右缘 1085.19，未读徽标左缘 1085.59 | [04-unread-1440](shots/04-unread-1440.png) |
| 4 | 570 窄宽不折叠 | PASS：三行仍 16px 行高、icon 栅格 16px、文本起点 56，chip 106px 由 `100% - 30px` 生效，无溢出 | [07-rest-570](shots/07-rest-570.png)、[08-align-zoom-570](shots/08-align-zoom-570.png) |
| 5 | 点工作区筛选正常 | PASS：点中长名卡 chip → 看板筛到 4/9（ws_mid），下拉同步 `ws_mid`，胶囊激活描边可见 | [11-filter-workspace-1440](shots/11-filter-workspace-1440.png) |
| 6 | 悬停轨道与暗淡正常 | PASS：同需求组 6 亮 / 3 暗并带琥珀轨；同会话组紫轨；`board-hover` 横穿 8px 间隙 10 次 `flicker:0`，无序空档 120ms 收起 | [09-focus-requirement-1440](shots/09-focus-requirement-1440.png)、[10-focus-session-1440](shots/10-focus-session-1440.png)、[harness/board-hover.log](harness/board-hover.log) |

## 4. 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 867,049 | `c2b8c84fa0f88e94845038c18fae6b1507ecb6d800b71c25ba3845e7d60ce108` |
| `lib/window.js` | 919,000 | `de2c13c10081e498264f78efe74859118ab1cd7d3441ab3f34131247bff85340` |
| `lib/host/index.js` | 30,302 | `e07e8dc1ed409d875f67d9ffcbccfe33d8050fa250941db7a7ab74d675f48e42`（与 0.3.9 相同） |
| native shell | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`（与 0.3.9 相同） |
| Release tgz | 2,854,547 | `1f43667cfda9bc11ff3bbbfb00416be541a33c863c792378b23ce2faa9b91f5b` |

- `window.js` 也变大：`window.tsx` 复用 `STYLES`（浮动窗内可渲染看板），样式改动会同时进入窗口产物；
  这属于预期，不是额外改动。
- 塔包：88 files（与 v0.3.9 文件集完全一致）、`version=0.3.10`、`scripts.prepare` 已移除；
  包内四个产物 SHA 与仓库构建逐项一致（已用 tar 解出后 `shasum` 比对）。

## 5. Release 资产校验

```bash
gh release view v0.3.10 --json assets --jq '.assets[] | [.name,.state,.size] | @tsv'
# dsh-commander-0.3.10-release.tgz              uploaded 2854547
# dsh-commander-shell-darwin-arm64              uploaded 5799664
# dsh-commander-shell-darwin-arm64.sha256       uploaded 99

curl -sSL -o dl310.tgz .../v0.3.10/dsh-commander-0.3.10-release.tgz
shasum -a 256 dl310.tgz   # 1f43667c…（与本地 1:1，cmp 通过）
curl -sSL -o shell310 .../v0.3.10/dsh-commander-shell-darwin-arm64
shasum -a 256 shell310    # 1c5c6e67…（与仓库产物一致）

git ls-remote --tags origin 'refs/tags/v0.3.10*'
# 4833eccf… refs/tags/v0.3.10
# a109963e… refs/tags/v0.3.10^{}
git ls-remote origin refs/heads/master   # a109963e…
```

## 6. Desktop 安装

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0310-20261209-001950/dsh-commander`（旧 0.3.9） |
| 安装 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.10/dsh-commander-0.3.10-release.tgz` |
| 结果 | `version=0.3.10`，`application=restart-required`，`restartReason=unmanaged-plugin`，安装 14s |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → v0.3.10 Release URL |
| 安装后核对 | version `0.3.10`，`scripts.prepare` 不存在；client `c2b8c84f…`、window `de2c13c1…`、host `e07e8dc1…`、native `1c5c6e67…`，与仓库构建逐项一致 |
| 新符号抽查 | `lib/client.js` 含 `--dshc-board-ws-chip-width`（2 处）、`--dshc-board-identity-icon`（5 处）、`--dshc-board-identity-x-gap`（4 处）、`inset 0 0 0 1px var(--dshc-ws-bd`（2 处） |
| 新旧包差异 | 仅 `lib/client.js`、`lib/window.js`、`package.json` 三个文件（Host 目录逐字节未变） |

安装后未 kill 宿主、未自动重启。

## 7. 生效方式：**硬刷新即可**（实测，无需重启宿主）

本轮只改 Client，Host 产物与 0.3.9 完全相同，因此不存在「要等 Host 重启才加载」的部分。
安装完成后直接观察 live 的 `/plugins/events`（读本地 boot graph 的同一份主机内存表，无需页面登录）：

| 时点 | graph 里 `dsh-commander` 的 rev | live 提供的 bundle |
|---|---|---|
| 安装前 | `762ee95d37b1` | 865,974 B，**不含**任何新样式变量（只有 1 处无关的 `196px`） |
| 安装后（未重启宿主） | `c52ff69f7b02` | 867,119 B = 867,049 + 70 B `sourceMappingURL` 注释，含 `--dshc-board-ws-chip-width: 196px` 等全部新样式 |

```
curl -sN http://127.0.0.1:62177/plugins/events   # 抓 graph/rebuilt 帧
curl -s -o after.js 'http://127.0.0.1:62177/plugins/??dsh-commander/client.js&rev=c52ff69f7b02'
# after.js 867,119 B，含 --dshc-board-ws-chip-width / --dshc-board-identity-icon / inset box-shadow
```

- 帧序列（`sse-graph.json`）：`graph 7a13da3f… rev 762ee95d37b1` → 移除期间条目消失 → `graph f24c1e8d… rev c52ff69f7b02`，全程宿主未重启。
- DSH 的注入行「每次 index 渲染都带当前 graph」，新 rev 的 bundle 已可由 `/plugins/…&rev=c52ff69f7b02` 取到；
  页面重新加载即按新 rev 启动，因此**硬刷新（Cmd+Shift+R）即可生效**。
- `install_bundle` 返回的 `restart-required` 是 plugin-manager 对「非插件列表内条目」的保守口径；本轮 Host 字节未变，
  重启不会带来额外变化，**不需要重启 DSH**。
- 若硬刷新后仍未看到新样式（旧页面缓存了旧 rev 的 combo），再刷新一次或清站点缓存即可；仍不需要重启。

## 8. 边界确认

- 未改 `BoardPage.tsx` / `board.ts`：筛选判定、`toggleCardFilter`、再点取消、列计数原样；0.3.9 的会话/需求/工作区筛选未回退。
- 未改轨道/暗淡/悬停迟滞与依赖连线逻辑；harness 与截图均为绿。
- 未改 Host、状态机、派发、存储、`inject`/boot；未新增运行时依赖；`tests/artifacts/**` 未提交。
- 未 force push、未改历史；未 kill 宿主；重启时机留给用户（本轮判定无需重启）。
