# dsh-commander v0.3.3：关系轨遮挡卡片操作按钮修复 + 发布安装记录（2026-12-07）

> 任务：修复悬停整组高亮时，右缘 4px 关系轨压在卡片右下角操作按钮上的问题；发版 0.3.3 并安装到 Desktop profile。
> 施工环境：从 `release/0.3.2`（`b1565a6`）创建的隔离 worktree `/private/tmp/dshc-release-0.3.3`，分支 `release/0.3.3`。
> 主工作区：`/Users/lzx/Documents/GitHub/dsh-commander` 只读；其需求字段在途改动全程未被 stash / reset / checkout。
> 边界：只改关系轨定位与必要测试/证据工具；未改关系语义、高亮逻辑、分段数与颜色；未重启 DSH。

## 1. 根因与修复

旧样式（v0.3.2）：

```css
.dshc-rel-rail {
  position: absolute; right: 4px; top: 9px; bottom: 9px; width: 4px;
}
```

卡片绝对定位的包含块是 padding box。`right:4px; width:4px` 让轨落在卡片右缘内 4–8px；操作行是 `right:7px`，22px 按钮的右沿在卡片右缘内 8px。于是轨与最右按钮有 1px 横向重叠，且轨的纵向 `top:9px; bottom:9px` 覆盖整个操作行高度，再叠加 `drop-shadow` 辉光，视觉上就是轨压在「打开会话 / 暂停 / 取消 / 更多」的最右按钮上。实测旧代码：轨 `x=1119.59..1123.59`，操作行右沿 `1120.59`，净空 `-1px`。

修复（v0.3.3）：

```css
.dshc-rel-rail {
  /* 右缘轨整体移到卡片右边框外，占用列 body 的 8px padding 做留白 */
  position: absolute; right: -5px; top: 9px; bottom: 9px; width: 4px;
}
```

`right:-5px` 让 4px 轨恰好从卡片边框外沿起算（`x=1128.59..1132.59`），完全在卡片 padding box 之外；操作行保持 `right:7px` 不动，轨左沿与最右按钮右沿净空 **8px**。列 body 的 `padding:8px` 提供留白，轨没有改成占流布局，所以卡片尺寸、按钮位置、静止态/悬停态布局都不变。分段数、段色、显隐与辉光规则未改。

改动文件：

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/styles.ts` | `.dshc-rel-rail` 由 `right:4px` 改为 `right:-5px`，补注释锁定“不许回到卡内”的原因 |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 轨的代码注释同步为“卡片边框外侧 / 列 padding 留白” |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 轨右侧必须为负、操作行仍在卡内、净空 ≥1px、列 padding 足够容纳轨、轨必须 absolute 不占流 |
| `tools/dev/board-rail-shot.mjs` | 新增可复跑的无头 Chrome 悬停截图/几何探针；输出 `probe.json` 与截图 |

## 2. 截图与 DOM 位置证据

静止态（无轨、无操作行）：`docs/validation/release-v0.3.3-2026-12-07/rail/rest/rest.png`

悬停运行中卡（只有「取消任务」一个按钮，最容易复现）：`docs/validation/release-v0.3.3-2026-12-07/rail/hover-running/hover.png`

悬停待验收卡（4 个操作按钮）：`docs/validation/release-v0.3.3-2026-12-07/rail/hover-review/hover.png`

局部 3× 放大：

- `docs/validation/release-v0.3.3-2026-12-07/rail/hover-running/hover-zoom.png`（× 与轨之间 8px 净空）
- `docs/validation/release-v0.3.3-2026-12-07/rail/hover-review/hover-zoom.png`
- `docs/validation/release-v0.3.3-2026-12-07/rail/rest/rest-zoom.png`

DOM 几何（Chrome 1440×900，真实 `lib/client.js` + 真实 token/CSS，`probe.json` 原值）：

| 量 | v0.3.2（修复前） | v0.3.3（修复后） |
|---|---|---|
| 卡片右边框 x | 1128.59 | 1128.59 |
| 关系轨 x 区间 | 1119.59–1123.59（卡内） | **1128.59–1132.59（卡外）** |
| 操作行右沿 | 1120.59 | 1120.59（未动） |
| 轨左沿 − 最右按钮右沿 | **−1.00px（重叠）** | **+8.00px（净空）** |
| 悬停时操作行 opacity / pointer-events | 1 / auto | 1 / auto |
| 悬停时轨 opacity | 1 | 1 |
| 静止态轨 / 操作行 opacity | 0 / 0 | 0 / 0 |

按钮命中：每个按钮中心 `document.elementFromPoint` 返回其 `path` / `svg`，未返回轨；轨本身 `pointer-events:none`。悬停运行中卡时唯一按钮 `cancel` 的 rect 为 `x=533.8..555.8`，轨 `x=563.8..567.8`，净空 8px；悬停待验收卡 4 个按钮（`open-session / cancel / accept / archive`）右沿均为 `1120.59`，轨从 `1128.59` 起，`overlapsAnyButton=false`。

分段与高亮未变：高亮夹具 `group=4`、`dim=7`，分段为 `task_rel_q:2 / task_rel_r:1 / task_rel_s:1 / task_rel_p:2`；与 v0.3.2 验收记录一致。

## 3. 门禁数字

在 `/private/tmp/dshc-release-0.3.3` 内执行：

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **848/848 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，1m59s，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`sizeBytes=840145` |
| client harness（17 个脚本） | **PASS，614/614 checks**；`interact.mjs` 252/252 |
| `node tools/dev/board-rail-shot.mjs ...` | 三个状态均 `overlapsAnyButton=false`、`clearancePx=8` |

构建产物 SHA-256（发布源）：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `aa6d9d005127a847def17ee596a3dac9f2177333cf273f76de5818ef3e052d49` |
| `lib/window.js` | `cc52f3bfe985abc7cfbe90b28a3a82c0b92b03f0940e0a0c9c8d2c5a72bdf6b1` |
| `lib/host/index.js` | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 v0.3.2 相同，Host 零改动） |
| `native/.../dsh-commander-shell` | `d37a325452554fe0f9d646043a24870675b83dd0a01d11607986cc3e174f3dee` |

## 4. 提交、分支、tag 与 Release

| 项 | 值 |
|---|---|
| 基线 | `b1565a6`（`release/0.3.2` HEAD） |
| 修复提交 | `6cabb02`（`fix(board): 关系轨外移到卡片边框外，避免遮挡右下角操作按钮`） |
| 发布提交 | `fcc1f22`（`chore: release v0.3.3`） |
| 分支 | `release/0.3.3` → `origin/release/0.3.3`（`fcc1f22`） |
| Tag | annotated `v0.3.3`，tag object `986ce1f0d63957c0999e5c2a59611f7d59661798`，指向 `fcc1f22` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.3 |

`git ls-remote` 核对：`refs/heads/release/0.3.3` 与 `refs/tags/v0.3.3^{}` 均为 `fcc1f22`。

## 5. 发布资产

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.3-release.tgz` | 2,938,540 | `65f8a678fc4a9dc653196fc947167cdbbbe5dc59b6daba62eec1b33568e187b2` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `d37a325452554fe0f9d646043a24870675b83dd0a01d11607986cc3e174f3dee` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容即上一行；文件 SHA-256 `a0ed504d5b1b733ccb33b6b6fd1389f85f71ce27a88713d24cc836a425d2ac1f` |

Release 资产状态均为 `uploaded`；从 Release URL 重新下载后，tgz 与 native shell 的 SHA-256 和本地构建件逐字节一致。

塔包核验（`/tmp/dshc-unpack-033/package`）：86 files；`version=0.3.3`；`scripts.prepare` 已移除；`lib/client.js` / `lib/window.js` / `native shell` SHA 与发布源一致；`lib/host/index.js` 与 v0.3.2 相同。需求字段标识（`boardRequirementKey` / `REQUIREMENT_MAX_CHARS` / `REQUIREMENT_RELATION` / `dshc-requirement-accent` / `dshc-board-card-req` / `dshc-dm-req` / `board.card.requirement` / `board.modal.requirement`）在 client / window / host / locale 中均为 0。

塔包内轨声明（解包后）：

```text
.dshc-rel-rail {
  position: absolute; right: -5px; top: 9px; bottom: 9px; width: 4px;
  ...
}
```

## 6. Desktop profile 安装

备份：`/tmp/dsh-commander-before-release-20261207-1756/`（0.3.2 包 + profile `package.json` + `pnpm-lock.yaml`）。

| 项 | 安装前（0.3.2） | 安装后（0.3.3） |
|---|---|---|
| profile 依赖 spec | v0.3.2 release tgz | **`https://github.com/xx529/dsh-commander/releases/download/v0.3.3/dsh-commander-0.3.3-release.tgz`** |
| `node_modules/dsh-commander` version | 0.3.2 | **0.3.3**（无 `prepare`） |
| `lib/client.js` SHA-256 | `6e86d56d…e78c0` | **`aa6d9d00…52d49`** |
| `lib/window.js` SHA-256 | `f2aaaded…38967` | **`cc52f3bf…f6b1`** |
| `lib/host/index.js` SHA-256 | `c6108825…37185` | `c6108825…37185`（未变） |
| native shell SHA-256 | `ad0f0da5…f9b3f` | **`d37a3254…f3dee`** |

安装目录四个产物 SHA-256 与仓库构建、Release 资产逐项一致。

安装器结果：`version=0.3.3`、`enabled=true`、`application=restart-required`（`restartReason=unmanaged-plugin`）。

## 7. 健康检查

| 端点 | 结果 |
|---|---|
| `GET http://127.0.0.1:50136/commander/health` | **200**，`ok=true`，`panel=present`，`binding=bound`，`nativeShell=running`，`nativeShellPid=9336` |
| `GET http://127.0.0.1:50136/commander/state` | **200**，`ok=true`，`rev=6`，`counts={draft:2, proposed:0, queued:0, running:1, blocked:0, review:2, done:2, cancelled:44, archived:216}` |

进程时间线：

- `processStartedAt=2026-12-07 15:46:09`：DSH 主进程未重启。
- `applyStartedAt=2026-12-07 17:56:09`：安装后插件在进程内重新 apply。
- 原生壳 supervisor 于 `2026-12-07 17:56:09` 以新安装路径重新拉起壳进程（pid 9336）。

## 8. 生效方式（未擅自重启 DSH）

- 主页面：`Cmd+Shift+R` 硬刷新，浏览器重新加载新的 `lib/client.js`（`aa6d9d00…`）。
- 原生浮窗：关闭后重新打开即可（supervisor 已拉起新壳进程，重开可确保加载新 `window.js`）。
- 安装器返回 `restart-required`；Host 本轮零改动（`lib/host/index.js` 与 v0.3.2 相同），因此是否需要重启 DSH 由用户决定。本轮未重启 DSH。
- Host / 路由 / 存储 / SSE 无改动，刷新不会影响任务数据。

## 9. 复现命令

```bash
# 1) 构建 client（截图夹具与 harness 都用它）
cd /private/tmp/dshc-release-0.3.3
pnpm --filter dsh-commander build

# 2) 生成高亮态 HTML（真实 lib/client.js 在 jsdom 中渲染）
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-relations-shot.mjs

# 3) 无头 Chrome 悬停 + 截图 + 几何
node tools/dev/board-rail-shot.mjs \
  --html packages/dsh-commander/tests/artifacts/board-relations/highlight.html \
  --out  docs/validation/release-v0.3.3-2026-12-07/rail/hover-running \
  --task task_rel_r
# 期望：railOutsideCard=true, overlapsAnyButton=false, clearancePx=8, actionsVisible=true

# 4) 门禁
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build
pnpm --filter dsh-commander build:native
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs

# 5) 安装（已执行）
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.3/dsh-commander-0.3.3-release.tgz
```

## 10. 主工作区隔离核对

| 项 | 结果 |
|---|---|
| 主工作区 HEAD | `086fd10` 未变 |
| 主工作区 `git status` | 需求字段在途改动仍在（未 stash / reset / checkout） |
| 发布源 | 仅在 `/private/tmp/dshc-release-0.3.3` worktree 构建与提交 |
| 主工作区写入 | 无；主工作区只读 |

## 11. 回退

1. 重装 v0.3.2 release tarball：
   `https://github.com/xx529/dsh-commander/releases/download/v0.3.2/dsh-commander-0.3.2-release.tgz`
2. 或停 DSH 后用备份 `/tmp/dsh-commander-before-release-20261207-1756/` 覆盖 `node_modules/dsh-commander`、`package.json`、`pnpm-lock.yaml`，再启动。
