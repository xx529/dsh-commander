# dsh-commander v0.2.38 发布与 Desktop 安装记录（2026-12-04）

> 版本：**0.2.38**（patch；任务卡 hover/focus 恢复左侧状态色条）。
> 发布构建在独立 worktree `.agents/worktrees/fix-card-hover-status-bar`，基线 `0051603`（v0.2.37）。
> 安装结果：Desktop profile 已装 **0.2.38**；`plugin_manager` 返回 `restart-required`（`unmanaged-plugin`）；**未自动重启**。
> 并发说明：主检出在本轮开始时由另一会话发布 v0.2.37（`92aba03` 功能 + `0051603` 版本），本发布未改主检出、未与其版本号冲突。

## 1. 用户反馈与查证结论

用户反馈：「现在任务卡被鼠标移动过去聚焦时候好像少了东西，原来后面是有个色块」，截图红框标在卡片**左边缘**。

**结论：这块色是 v0.2.31 及更早的卡片左侧 3px 状态色条，不是 hover 背景块。**

证据：

1. `git show v0.2.31:packages/dsh-commander/src/client/styles.ts` 的卡片规则：

   ```css
   .dshc-board-card {
     background: var(--dsw-alias-card-fill); border: 1px solid var(--dsw-alias-border-l1);
     border-left: 3px solid var(--dsw-alias-border-l3); ...
   }
   .dshc-board-card[data-status='draft'], ... { border-left-color: var(--dshc-col-proposed); }
   .dshc-board-card[data-status='queued'] { border-left-color: var(--dshc-col-running); }
   .dshc-board-card[data-status='running'] { border-left-color: var(--dshc-col-running); }
   .dshc-board-card[data-status='blocked'] { border-left-color: var(--dshc-col-blocked); }
   .dshc-board-card[data-status='review'] { border-left-color: var(--dshc-col-review); }
   .dshc-board-card[data-status='done'] { border-left-color: var(--dshc-col-done); }
   ```

2. A v3（v0.2.32，提交 `5d544ac`）把 `border-left: 3px ...` 与 6 条 `data-status` 上色规则整段删除，注释改为「状态只由泳道列头承担：卡片不再有左侧状态色条/状态词」；设计文档同样记录「左色条已删除」（[`docs/design/board-card-layout/README.md`](../../design/board-card-layout/README.md) §0.1 第 233 行、对照表第 86 行）。

3. 排除「hover 背景块」：v0.2.30 及更早确实有 `.dshc-board-card:hover { background: var(--dsw-alias-card-fill-hover); }`，但那是**整卡背景**变化；2026-12-03 的 hover 返工明确移除它（「hover 只轻微抬升 + 三边提亮，不改底色色相」），现行代码也没有。依赖高亮同样只染上/右/下三边，不涉及左缘。因此用户截图里「左边缘一块色」只能对应状态色条。

4. 关于「hover 时才出现」：v0.2.31 里色条是常驻的；hover 时另外三边提亮 + 卡片抬升，左缘色条反而最显眼，容易被记成「hover 才有的色块」。本轮按用户要求改成**只在 hover/focus 出现**。

## 2. 恢复实现

`packages/dsh-commander/src/client/styles.ts`：

```css
.dshc-board-card::before {
  content: ''; position: absolute; inset: -1px auto -1px -1px; width: 3px;
  border-radius: 10px 0 0 10px;
  background: var(--dshc-card-status, transparent);
  opacity: 0; pointer-events: none; transition: opacity .14s ease;
}
.dshc-board-card:hover::before,
.dshc-board-card:focus-visible::before,
.dshc-board-card:focus-within::before { opacity: 1; }
.dshc-board-card[data-status='draft'] { --dshc-card-status: var(--dshc-col-proposed); }
.dshc-board-card[data-status='proposed'] { --dshc-card-status: var(--dshc-col-proposed); }
.dshc-board-card[data-status='queued'] { --dshc-card-status: var(--dshc-col-running); }
.dshc-board-card[data-status='running'] { --dshc-card-status: var(--dshc-col-running); }
.dshc-board-card[data-status='blocked'] { --dshc-card-status: var(--dshc-col-blocked); }
.dshc-board-card[data-status='review'] { --dshc-card-status: var(--dshc-col-review); }
.dshc-board-card[data-status='done'] { --dshc-card-status: var(--dshc-col-done); }
```

要点：

- **几何复刻旧 border-left：3px**：`inset: -1px auto -1px -1px` 让色条外沿与卡片边框外沿重合、宽 3px，正好盖住原 1px 左边框并落在旧色条的位置；左侧圆角 10px、右侧直角，与旧边框圆角一致。
- **静态隐藏**：默认 `opacity: 0`，只有 `:hover` / `:focus-visible`（卡片 `tabIndex=0` 的键盘焦点）/ `:focus-within`（焦点在卡内操作图标）才浮出；不违反 A v3「卡内不重复展示状态」——静态态仍由泳道列头表达状态。
- **颜色复用泳道 token**：`--dshc-col-proposed/running/blocked/review/done`（由 `.dshc-board` 注入，深浅主题各一套）；`queued` 并入 `running`，与列归属一致。卡片渲染本来就有 `data-status`（`BoardPage.tsx:641`），无 JSX 改动。
- 未改 hover 的抬升/三边提亮逻辑，未改依赖高亮。

## 3. 测试

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（exit 0；本轮 pnpm 顺带执行了包 `prepare`，重建 lib/native，耗时 3m23s） |
| `pnpm --filter dsh-commander test` | **797 / 797 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `verify-bundle` | PASS（`ok: true`，`sizeBytes: 601371`） |
| 全量 client harness | **PASS**（16 个脚本；首轮在并发发布期间出现 1 个脚本失败，复跑全绿） |

新增样式用例 `packages/dsh-commander/tests/client/board-styles.test.ts`：

- `card reveals the 3px status bar only on hover or keyboard focus`：锁 `::before` 的 `inset / width / radius / background / opacity:0 / pointer-events:none`、三条 reveal 选择器、7 个状态 → 泳道 token 映射，并要求静态卡片本体无 `border-left`；
- `card hover ...`：补 `assert.doesNotMatch(hover, /border-left/u)`，防止以后又把色条写回 hover 的 border；
- 原「卡内无状态色条/状态词」用例改为 `card renders no static status text or left status bar`，语义从「完全没有色条」收敛为「静态没有」。

视觉验证（生产 `styles.ts` + 深色 token 记录值，独立 HTML，不在 live 上跑）：

| 状态 | 证据 |
|---|---|
| 静态 | `shots/static.jpg`：两张卡左缘均无状态色 |
| hover | `shots/hover.jpg`：运行中卡左缘浮出青色 3px 色条，同列受阻卡未悬停、无色条 |
| 键盘 focus | `shots/focus.jpg`：Tab 聚焦第一张卡，蓝色 2px 焦点环 + 左缘状态色条同时出现 |

CDP 计算样式断言（真实浏览器）：

```json
{ "status": "running", "hovered": false, "barOpacity": "0" }
{ "status": "running", "hovered": true,  "barOpacity": "1", "barWidth": "3px", "barLeft": "-1px", "radius": "10px", "barBackground": "rgb(79, 209, 224)" }
{ "status": "running", "focused": true, "focusVisible": true, "barOpacity": "1" }
```

> 截图用浅色/深色 token 取自 [`docs/design/board-card-layout/proto.css`](../../design/board-card-layout/proto.css) 记录的 DSH 暗色值（无法在未重启的 live 上截到新 bundle），色相为近似值；色条几何、显隐时机与计算样式来自生产 CSS。

## 4. 提交与发布物

| 项 | 值 |
|---|---|
| 功能提交 | `b927f31`（`fix(board): 任务卡 hover/focus 时浮出左侧状态色条`） |
| 版本提交 / 代码 head | `5644955`（`chore: release v0.2.38`） |
| 基线 | `0051603`（v0.2.37，含未读角标对齐修复） |
| Tag | annotated `v0.2.38`（tag object `0cae45ad4f3cb88a20e39f412a2879a181fe0af0`，指向 `5644955`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.38 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.38-release.tgz` | 2,849,643 | `d549a27986dc941a93fdef5656dd6668f0496b915fbc2c36097fbe03e6034cdf` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验：

- `package.json` version=`0.2.38`，**无 `scripts.prepare`**（解包后删除并重打）；
- `lib/client.js` = `0aa8059a6536bd18fc9318f9997fa1bf35514f020e73299ee0eee01feb5cf40b`；
- `lib/window.js` = `f4911e9e644b1d0f6548c34c70d4a9e59344d722940f4c493675f2d9915b7212`；
- `lib/host/index.js` = `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 v0.2.37 相同）；
- native shell = `ae37eb79…56d46`（native 源码本轮未改；由包 `prepare` 在本机构建并 ad-hoc 重签）。

`git ls-remote` 核对：`refs/tags/v0.2.38^{}` 与 `refs/heads/master` 均为 `5644955`；快进推送，未 force push。

## 5. Desktop profile 安装

备份：`/tmp/dsh-commander-before-v0.2.38-20261204-222334/`（0.2.37 包 + profile `package.json` + `pnpm-lock.yaml`）。

| 项 | 安装前（0.2.37） | 安装后（0.2.38） |
|---|---|---|
| profile 依赖 URL | v0.2.37 release tgz | **v0.2.38 release tgz** |
| `node_modules/dsh-commander` version | 0.2.37 | **0.2.38** |
| `lib/client.js` SHA | `d3412882…c811b` | **`0aa8059a…5cf40b`** |
| `lib/window.js` SHA | `fa0cd688…9a9f7` | **`f4911e9e…5b7212`** |
| `lib/host/index.js` SHA | `c6108825…37185` | `c6108825…37185`（未变） |
| native shell SHA | `1c5c6e67…2f4c2` | **`ae37eb79…056d46`** |
| `pnpm-lock.yaml` | v0.2.37 specifier | **v0.2.38 specifier + integrity** |

一致性核对：

- profile `pnpm-lock.yaml` 的 `integrity`（sha512）与本机 release tarball 的 sha512 完全一致：`X4/w8e7CMCzafXmScyaFuPaglYHz1G3UrgUXIoUPi6u6ORLmdzX4h1QTGUKF3qvh7iw38wbkLL/OrJS2PRrrnQ==`；
- 安装目录 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、native shell 的 SHA-256 均与发布构建及 tarball 内文件逐项一致；
- `plugin_manager install_bundle` 返回 `version=0.2.38`、`application=restart-required`、`restartReason=unmanaged-plugin`。

## 6. 生效方式

**需要手动重启 DSH 才能加载 0.2.38 的 client bundle**（运行中的 Host 仍持有旧 entry 与 revision，刷新页面无效）。未执行重启、未创建定时任务、未替用户安排重启窗口。

重启后可自查：

1. 打开指挥官会话 → 右侧栏任务看板；
2. 鼠标移到任意任务卡上：左缘出现与所在泳道同色的 3px 色条（运行中青、受阻红、待验收琥珀、已验收绿、待派发灰蓝），移开消失；
3. 用 Tab 把焦点移到卡片：左侧 2px 蓝色焦点环 + 同款状态色条同时出现；
4. 静态（不 hover、不 focus）时卡片左缘保持无状态色条，状态仍只由列头表达。

## 7. 回退方法

1. 用 `plugin_manager` 重装 v0.2.37 release tarball（`https://github.com/xx529/dsh-commander/releases/download/v0.2.37/dsh-commander-0.2.37-release.tgz`），手动重启；
2. 或停 DSH 后用备份 `/tmp/dsh-commander-before-v0.2.38-20261204-222334/` 覆盖 `node_modules/dsh-commander`、`package.json`、`pnpm-lock.yaml`，再启动。
