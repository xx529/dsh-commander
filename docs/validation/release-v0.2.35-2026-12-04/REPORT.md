# dsh-commander v0.2.35 发布与 Desktop 安装记录（2026-12-04）

> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`（发布构建在干净 worktree `/tmp/dshc-release-v0.2.35`，从 tag `v0.2.34` 切出）。
> 版本：**0.2.35**（patch；修复 v0.2.34 侧栏任务看板切走主区域的严重回归）。
> 安装结果：Desktop profile 已装 **0.2.35**，plugin_manager 返回 `restart-required`；**未自动重启**。
> 约束遵守：未 force push、未改宿主、未动其它插件、未自动重启。

## 1. 修复内容（摘要）

v0.2.34 的卡片代理页在点击后调用 `layout.selectPanel('commander-board')`，把主区域从会话切到看板，并关闭右侧栏临时页签；`BoardPage` 没有返回入口，用户无法回到对话。

v0.2.35：

- 卡片页签内容**直接渲染 `BoardPage`**（右侧栏内），带 `data-commander-board-sidebar="true"`；
- **不调用 `layout.selectPanel`**，主区域保持当前会话/面板；
- **不自动关闭页签**，用户可用页签 × 关闭；
- 删除 `openBoardFromCard`（切主面板 + 关页签）。

详细根因与恢复方式见 [`../board-card-sidebar-fix-2026-12-04/REPORT.md`](../board-card-sidebar-fix-2026-12-04/REPORT.md)。

## 2. 提交与发布物

| 项 | 值 |
|---|---|
| 发布分支 | `release/0.2.35`（从 `v0.2.34` / `d487dbe` 切出） |
| 修复提交 | `5bb29e261a9baa65dcc871df85eab826a4ccb387`（`fix(client): 侧栏任务看板改为右侧栏内渲染，不再切走主区域`） |
| 版本提交 | `a65a074f376eb106563085236609f2401bbdf8da`（`chore: release v0.2.35`） |
| Tag | annotated `v0.2.35`（tag object `604262c37afe4ce6c56b543428bdaf43111deb59`，指向 `a65a074`） |
| 代码 head（master / release） | `963297074d565dcab2ba36463afd1207b2e246d3`（合并 v0.2.34 发布文档后快进；未 force push；本报告作为其上的 docs 提交推送） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.35 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.35-release.tgz` | 2,747,972 | `649002ab26a846eb33b97c971790f135577756dfdc24237dec5f011ca81c49e6` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `bd06dff21398b9f78af090f4f7946774b6ccebd1f7cd0753481e29d487f06196` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验：

- `package.json` version=`0.2.35`，无 `scripts.prepare`；
- `lib/client.js` SHA-256 = `e5bf52cc2a4725914e6e403b1e7b7fd7b10584f7846f37f83813f149757600b0`；
- `lib/window.js` SHA-256 = `931f13c652e946ff6f82b70bc2c8508785600d340561d48931cbff59bbc7b09f`；
- native shell = `bd06dff2…f06196`。

## 3. 门禁（干净 worktree，提交后复跑）

| 项 | 结果 |
|---|---|
| typecheck | PASS |
| 全量单测 | **789 / 789 PASS** |
| build / build:client | PASS |
| verify-bundle | PASS（`ok:true`，无失败项） |
| 新增 `board-card.mjs` | **13 / 13 PASS**：看板在右侧栏页签内渲染、任务行可见、`selectPanel` 调用 0 次、页签 `close` 调用 0 次 |
| 全量 client harness | **PASS**：16 个脚本（smoke 53/53、board-card 13/13、interact 245/245、bubble 6/6、counts 34/34、board-panel 48/48、attention 64/64 等） |

## 4. Desktop profile 安装前后对照

| 项 | 安装前（0.2.34） | 安装后（0.2.35） |
|---|---|---|
| profile 依赖 URL | v0.2.34 release tgz | **v0.2.35 release tgz** |
| `node_modules/dsh-commander` version | 0.2.34 | **0.2.35** |
| `lib/client.js` SHA | `0a848e5e…4e7ac7` | **`e5bf52cc…7600b0`** |
| `lib/window.js` SHA | `931f13c6…b09f` | `931f13c6…b09f`（未变） |
| native shell SHA | `d2e575d8…ef290` | **`bd06dff2…f06196`** |
| `pnpm-lock.yaml` | v0.2.34 specifier | **v0.2.35 specifier + integrity** |
| `dsh.profile.bundles` | 含 dsh-commander ×1 | 含 dsh-commander ×1 |

`plugin_manager install_bundle` 返回 `version=0.2.35`、`application=restart-required`。**未执行重启**。

备份：`/tmp/dsh-commander-before-v0.2.35-20261204-165132/`（0.2.34 包 + profile `package.json` + `pnpm-lock.yaml`）。

## 5. 当前卡住的临时恢复（给用户）

如果仍停在 v0.2.34 的看板主面板：

- DSH 的 layout 主面板选择是**瞬态状态**：`@deepseek-ai/dsh-client-ui-layout/src/client/stores.ts:13`（Transient layout preferences）、`:81`（`panelInfo: { activePanelId: null }`）。
- **刷新 Web GUI（Cmd/Ctrl+R）或重启 DSH** 即把主面板重置为会话；不需要清 localStorage。
- 升级 v0.2.35 后重启，卡片点击不再改变主区域。

## 6. 重启后验证路径

1. 手动重启 DSH。
2. 打开**指挥官会话** → 右侧 better sidebar 开始页：出现「任务看板」卡片。
3. 点击卡片：
   - 看板出现在**右侧栏页签内**（`.dshc-board`），主区域当前会话**不变**；
   - 右侧栏页签保留；点击页签 × 即可关闭并回到会话。
4. 切到普通工作会话 → 卡片不出现；切回指挥官会话 → 重新出现。
5. 右侧栏较窄时看板列横向滚动；可拖宽右侧栏或全屏。

## 7. 回退方法

1. 用 plugin_manager 重装 v0.2.34 release tarball（`https://github.com/xx529/dsh-commander/releases/download/v0.2.34/dsh-commander-0.2.34-release.tgz`），手动重启；注意 0.2.34 有“点击卡片切走主区”的回归。
2. 或停 DSH 后用备份 `/tmp/dsh-commander-before-v0.2.35-20261204-165132/` 覆盖 `node_modules/dsh-commander`、`package.json`、`pnpm-lock.yaml`，再启动。
3. 若只想禁用卡片：better-sidebar 设置里禁用 `commander-board`。
