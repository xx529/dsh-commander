# v0.5.60 发布与 desktop 安装核对

- 日期：2026-12-31（Asia/Shanghai）
- 功能：`docs/validation/task-card-metric-tooltip-contrast-2026-12-31/REPORT.md`（任务卡 chip 悬停浮窗底色发灰、文字发虚修复；`task_mybc7kfh05baac` 第 1 轮）
- 实现提交：`a32a7cb353c8399def5df1ae78761780b25caac3`（`fix(commander): 任务卡 chip 悬停浮窗底色与文字对比度修复 — v0.5.60`），已 push `origin/master`
- 发布文档提交：`797f6a7738ab7de3242be19629a367467a7109eb`（`docs(validation): v0.5.60 发布、desktop 安装核对与浮窗对比度修复说明`），最终 `origin/master`
- annotated tag：`v0.5.60`（tag object `fc98b96466733c68c465099aafd5b2fccbbec23a` → `a32a7cb…`）
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.60>（`isDraft=false`、`isPrerelease=false`）
- 基线：`b81f411`（v0.5.59 发布文档）／`b8b4532`（v0.5.59 实现）

## 1. 资产与校验

- `dsh-commander-0.5.60-release.tgz` — `b2465352604df9d6878ec4e337280c1ce87626e4e73ecaa60e98494e7c395516`（3,405,114 B；**124 entries**；解包确认 `version=0.5.60` 且无 `scripts.prepare`；包内 `lib/client.js` / `lib/window.js` / `lib/host/index.js` / native shell 与仓库构建逐项 `cmp` 一致）。
- 仓库构建 SHA（也是安装后逐项一致的值）：
  - `lib/client.js` `5297ab3209d2e32f49dd7f022af0a554d45b1ba2ffc9923fe8afc19ab4cb7286`（1,461,052 B）
  - `lib/window.js` `1b299479596485c9d5aa6cbdb31b56bbe0ba612c8341a6a12c43dbde7775fc8f`（1,297,487 B）
  - `lib/host/index.js` `814b93d72a41d81aa17d08c85582b6ec5609ab19c10a40a651d4d14d331d4d5d`（54,673 B；未变）
  - native shell `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B；未变）
- `dsh-commander-shell-darwin-arm64` — `ad975b38…7e05`（5,799,808 B）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B（digest `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`）。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`，与 `gh release view v0.5.60 --json …` 返回一致）：tgz `sha256:b2465352…5516`、shell `sha256:ad975b38…7e05`、sha256 文件 `sha256:4b5dd921…fdfe`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端 tag：`evidence/remote-tag.txt`（`refs/tags/v0.5.60` = `fc98b964…` → `a32a7cb…`；该文件为发布验证时快照，master 当时为 `797f6a7…`，随后 docs 落盘提交 `a81bb24…` 亦已 push）。

## 2. desktop profile 安装

- 旧版 0.5.59 备份到 `/tmp/dsh-commander-before-release-0.5.60/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：`changed=true`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`、`packageResult.exitCode=0`（移除了 0.5.59）。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.60/dsh-commander-0.5.60-release.tgz`：`enabled=true`、`changed=true`、`version=0.5.60`、`warnings=[]`、**`application=restart-required`**、`restartReason=unmanaged-plugin`、`nextStep=Tell the user to restart DSH…`（摘要见 `evidence/plugin-manager-install.json`）。
- 安装后核对（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.60`、无 `scripts.prepare`、profile 依赖指向 `https://github.com/xx529/dsh-commander/releases/download/v0.5.60/dsh-commander-0.5.60-release.tgz`、`bundleListed true`；安装目录与仓库构建逐项 `cmp` 一致（client `5297ab32…` / window `1b299479…` / host index `814b93d7…` / native `ad975b38…`）；安装副本 `.dshc-metric-tip` 规则为 `background: var(--dsw-alias-bg-layer-2);`（无 `bg-overlay`）、含 v0.5.60 修复注释。
- 只读预检 `bash tools/dev/install-live-m0.sh`：
  - 安装**前**：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck-before.log`）
  - 安装**后**：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck-after.log`）
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`）。Client 样式改动需 **重装 + 手动完全退出并重开 DSH** 后才在 live 生效；未杀进程、未调用 osascript、未安排重启。**请用户手动完全退出并重开 DSH。**

## 3. 版本关系与验证摘要

- v0.5.59 → v0.5.60：**只改 Client 样式 + 测试/harness/文档**（无 Host 逻辑变更；`lib/host` SHA 与 v0.5.59 相同；native 未改）。
  - `styles.ts`：`.dshc-metric-tip` 与箭头 `::before` 底色 `--dsw-alias-bg-overlay` → `--dsw-alias-bg-layer-2`（实色表面，深 `#2c2c2e` / 浅 `#fff`）；标签/说明 token 提升为 `label-secondary`、值提升为 `label-primary`；入场动画去掉 `scale(.992)`，仅保留 140ms opacity 淡入。宽度/位置/交互/内容结构不变；原 7 类 + 模型共用同 class 统一修复。
  - 测试/harness：新增样式回归单测 1 条；新增 `tests/client/harness/host-theme.mjs` 注入 DSH 宿主真实 alias token（含 `bg-overlay=#61666b`），`board-metric-tooltip.mjs` 105 → **109/109**、`board-session-model.mjs` 49 → **52/52**（不透明 layer-2 底色、无 backdrop-filter/filter/text-shadow、稳定态 transform:none、全部文本探针 ≥4.5:1）。
- 验证（本机 Node 22.22.2 用于 typecheck/test/build；harness 用 Node 24.21.0，与上一轮一致）：
  - typecheck PASS
  - 全量单测 / 集成 / client **1539/1539 PASS**
  - build（host/client/window）PASS
  - verify-bundle `ok: true`（client.js 1,461,052 B）
  - `board-metric-tooltip.mjs` **109/109 PASS**（23 张截图）；`board-session-model.mjs` **52/52 PASS**（6 张截图）
  - 全量 client harness **50 脚本 PASS**（`evidence/full-harness.log` 在功能验证目录）
  - `install-live-m0.sh` 安装前 PASS → 安装后 PASS
- 关键证据：`docs/validation/task-card-metric-tooltip-contrast-2026-12-31/evidence/`（before/after 截图与并排对照、真实 token 实测、两个 harness 结果与全量 harness 日志）与本目录 `evidence/`（发布资产 digest、安装核对、预检日志）。

## 4. 待用户 / 待确认

- **live 生效待用户手动重启**：重启后悬停任意任务卡的各枚 chip（尤其模型 chip →「会话模型」浮窗）应看到不透明深色底（`#2c2c2e` 附近）、清晰的白色正文与约 9:1 的标签对比度；不再有中灰蒙雾感。浅色主题下应为白底深字。
- 本轮未做 live CUA 实机复验（重启前 live 仍是 0.5.59 旧样式）；before/after 截图来自真实 `lib/client.js` 的无头 Chrome 渲染（before 另用用户附图 + 注入真实 DSH 宿主 token 复现）。待用户手动重启后可按需另行 live 复验。
- 其它未覆盖项见功能报告 §6（范围外的 `.dshc-wtl-pop` 同 token 观察、tone 色未纳入对比度探针、动画微调说明）。
