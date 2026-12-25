# 待验收卡 UI 第 3 轮微调（v0.5.14 · 2026-12-26）

> 任务：`task_my30jy0e1c01fe`。用户硬刷新看到 v0.5.13 实装效果后给出 3 条意见，并在本轮追加两条：
> ① 工作区 chip 放大一点、左侧 icon 不要贴 chip 边；② 右上角 verdict/未读/待确认等角标样式统一；③ 去掉「结论关键词 / N 个」微标题行；④ 追加：角标不能单个掉到第二行、chip 不要在有空位时被截断；⑤ 追加：需求/会话两行文字标签改回 ICON。
> 只改 Client 展示层；保留 v0.5.13 全列统一结构/全部功能与 v0.5.12 foreign-sessions。起点 `93f7aff`，发布前 `origin/master` 未再推进（无并发冲突）。

## 1. 逐条落地

| 反馈 | 实现 |
|---|---|
| 工作区 chip 放大 + icon 留边 | 详细卡顶行 chip 高 **22→26px**（≤208 24px）、padding **0 8 0 0 → 0 10 0 8**（≤208 `0 9 0 8`、≤185 `0 8 0 7`）、gap 6/5、font **10.5→11.5px**（≤208 11、≤185 10.5）、icon slot 16→18（≤208 16）/svg 13→14（≤208 13、≤185 12）。保留颜色底（工作区 tone）+ 文件夹 icon + 文本；紧凑卡不变。 |
| 顶行角标样式统一 | 新增统一壳 `.dshc-board-card-top .dshc-board-card-flags > *`：24px 高（≤208 22）、6px 圆角、padding 0 8（≤208 7、≤185 6）、10.5px/650（≤208 10、≤185 9.5）、gap 4（≤208 3）、`1px currentColor 34%` 描边 + `13%` 同色浅底、svg 11（≤208 10、≤185 9.5）。verdict/未读/待确认/继续派发/待报/排队中/owner 共用；颜色 tone 语义不变。 |
| 角标不能孤立掉行 | `.dshc-board-card-top` 改 `flex-wrap: wrap`；workspace wrapper `flex:0 1 auto; max-width:100%`（先自然宽度）；flags 组 `margin-left:auto`，整组一起换行右对齐；`flagCount` / `data-flag-count`：4 个在 ≤185 用 2×2 网格，5 个用 3+2 网格。1–3 个在四档宽度都单行。 |
| chip 不意外截断 | 同上：chip 不再被 `flex:1` 压缩去给角标让位；只有 chip 自然宽度超过整行时才 ellipsis。`dsh-commander` / `Research` 四档实测 `textClipped=false`、`chipClipped=false`；after 8 组全 0 截断。 |
| 去掉关键词微标题 | BoardPage 删除 `dshc-concl-kw-head/title/count/list`，chips 直接位于 `.dshc-concl-kw.dshc-concl-kw--board`（仍 role=group/aria-label count）；padding 7 9 8 → **6 8**（≤185 6 7），保留 8px / 1px 10% / 3% 浅底；chip 4.5% 淡底 / tone ICON / 文字轻染 / 4px gap / ≤5 直列 / 无 tooltip / 旧记录无空框不变。`board.conclusion.countShort` 仅保留 locale 兼容旧 bundle。 |
| 需求/会话文字标签 → ICON | 删除 `dshc-board-card-identity-label` 与 `--dshc-board-identity-label-width`；改用既有 `BoardIdentityIcon`（requirement 书签形 / session 气泡形）在 16px icon slot（≤185 svg 12）；外层 `role="img"` + `aria-label`（zh 需求/会话，en Requirement/Session）保留可访问名称。五列统一；文本/priority/round 状态/筛选行为不变。 |

保留（未改）：轮次切换/点轮次定位（不改布局、不收起侧栏）/继续派发 composer（空确认、pending、取消留草稿）/历史提示/关键词点击定位/发丝线/footer 时间区间+时长+能力/旧记录降级/操作栏 hover-focus 26×26 规格；v0.5.12 foreign-sessions 完整未动。无 Host/状态机/审批/权限/DDL/路由变更。

## 2. 真实 Chrome 几何（同 fixture，before v0.5.13 vs after v0.5.14）

- `tools/dev/board-unified-shot.mjs` 用 9 卡 fixture（含 3 角标 review 与 4 角标 review；5 列 7 状态）导出真实 `lib/client.js` + 真实 CSS HTML，Chrome CDP 在暗/亮 × 252/220/196/164 共 8 组测量。
- **before（v0.5.13 已安装 bundle）**：同 fixture `checks` **38/72 失败**：10 个 orphan 情况（如 252 的 t-review `[1,2]`、t-review-four `[1,3]`；196/164 的 t-review-four `[3,1]`；t-legacy `[1,1]`），全部 9 卡 ×8 组 `iconLeftGap=0`，顶行角标壳高度/内边距/字号不一致，8 组卡片横向溢出。这正是用户截图里的问题。
- **after（v0.5.14）**：**72/72 checks passed**：
  - 3 角标 review：8/8 组 `rowCount=1` / `[3]`，无 orphan；
  - 4 角标 review：252/220 `[4]` 单行，196/164 `[2,2]` 网格，无 orphan；
  - 全部 9 卡 ×8 组：`overflowX=false`、`childOut=0`、`textClipped=false`、`chipClipped=false`、`iconLeftGap` = 8px（252/220）或 7px（196/164）、≥6；
  - chip 高度 26px（252）/24px（220/196/164）；角标高 24px（252）/22px（其余）；
  - verdict/未读/待确认 的 height/radius/padding/fontSize/fontWeight/gap/border 逐项一致。
- 截图：`evidence/before-shots/unified-{dark,light}-{252,220,196,164}.png`（v0.5.13）与 `evidence/after-shots/...`（v0.5.14）；并排对照 8 张 `evidence/compare-shots/compare-{dark,light}-{252,220,196,164}.png`。几何 JSON 在两侧 `unified-geometry.json`；运行日志 `geometry-before.log` / `geometry-after.log`。
- 说明：before 截图用当前桌面已安装的 v0.5.13 bundle + 同一 fixture（含 3/4 角标）生成；after 用本轮 bundle。故 before 显示 v0.5.13 的微标题与单角标掉行，对照公平。

## 3. 测试 / 构建

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | PASS | `evidence/typecheck.log` |
| 全量单测 | **1283/1283** | `evidence/test.log` |
| build（host+client+window） | PASS | `evidence/build.log` |
| build:native | PASS（native 源码未改；shell `ad975b38…`） | `evidence/build-native.log` |
| verify-bundle | ok=true, failed=[] | `evidence/verify-bundle.json` |
| client harness | 全 PASS；`board-unified-card` **19/19**、`board-conclusion-tags` 84/84、`foreign-sessions` 35/35、`board-round-switch` 50/50 等 | `evidence/harness.log` |
| 真实 Chrome geometry | after **72/72**；before 38/72（同 fixture 的预期差异） | `evidence/after-shots/unified-geometry.json`、`geometry-after.log` |

新增/更新断言：`board-unified-card` 增 3 角标 `t-review` 与 4 角标 `t-review-four`、ICON aria-label、chip 26/左内边距、统一 24 壳、`data-flag-count`、无微标题；`board-styles`、`card-layout`、`conclusion-tone-icon`、`board-conclusion-tags`、`board-panel` 同步；`interact` 未受影响。

## 4. 发布与安装

- 版本 **0.5.14**（`packages/dsh-commander/package.json`）；CHANGELOG 0.5.14；契约补丁 §6。
- 实现提交 **`5234aeb`**（`feat(board): 第3轮统一卡UI微调…`）；annotated tag **`v0.5.14`**（tag object `6d9d75dee2a0f67275389b12a22b05d0441775aa`，target `5234aeb825a527d28dd1b50d254fe452c0224909`）；已 push `master` + tag。
- Release：`https://github.com/xx529/dsh-commander/releases/tag/v0.5.14`，三资产：
  - `dsh-commander-0.5.14-release.tgz` SHA256 `50300aa0be0a39ee5cee67900fefd8f9d1b6875f21fe1e450f5a1c7dc31f653c`；
  - `dsh-commander-shell-darwin-arm64` SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`；
  - `dsh-commander-shell-darwin-arm64.sha256` SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`。
- `gh release download v0.5.14` 回读与本地资产逐项一致（`assets-sha256.txt` / `assets-download-sha256.txt` / `gh-release-view.json`）；tarball 内 `lib/client.js` = `6f3692ad…`、`lib/window.js` = `1c4772ad…`、native = `ad975b38…`，与构建一致；`scripts.prepare` 已移除、version=0.5.14。
- 安装：`plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.14/dsh-commander-0.5.14-release.tgz` → 成功，返回 **`restart-required`**（未自动重启）。
- 安装后：desktop `dsh-commander@0.5.14`；三产物 SHA 与构建/Release 逐项一致；desktop 依赖指向 v0.5.14 tarball（`evidence/install-verify.txt`）。旧 0.5.13 包备份 `/tmp/dshc-unified-before-install-v0.5.14/dsh-commander`。
- **生效方式**：先 **硬刷新 ⌘R**；若仍未生效，**⌘Q** 完全退出并重开 DSH。本轮未调用 osascript / 未杀 DSH / 未自动重启。

## 5. 证据索引（`docs/validation/board-card-unified-2026-12-26/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`harness.log`、`verify-bundle.json`、`built-sha256.txt`、`assets-sha256.txt`、`assets-download-sha256.txt`、`gh-release-view.json`、`refs.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`geometry-before.log`、`geometry-after.log`、`before-shots/`、`after-shots/`、`compare-shots/`。

相关：`docs/architecture/board-card-unified-contract-patch.md` §6、`CHANGELOG.md` 0.5.14、`docs/validation/board-card-unified-2026-12-26/release-notes.md`。
