# v0.5.58 发布与 desktop 安装核对

- 日期：2026-12-31（Asia/Shanghai）
- 功能：`docs/validation/task-card-session-model-chip-2026-12-31/REPORT.md`（任务卡元信息行新增「会话模型 + 思考强度」chip + 供应商浮窗；Host additive `sessionModel` 投影）
- 实现提交：`cc4aafaee3fd6f2bfcda144501b5aed228e629bb`（`feat(commander): 任务卡元信息新增会话模型 + 思考强度 chip（含供应商浮窗）— v0.5.58`），已 push `origin/master`
- annotated tag：`v0.5.58`（tag object `ddf89370d653d131803091e18effd4fb97f50ccc` → `cc4aafa…`）
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.58>（`isDraft=false`、`isPrerelease=false`）
- 基线：`89a1ef4`（v0.5.57 文档）

## 1. 资产与校验

- `dsh-commander-0.5.58-release.tgz` — `cefdec4465c4dadd79337c9cfadce54bab07d71b681da020effe4a4d344dc670`（3,402,978 B；**124 entries**；解包确认 `version=0.5.58` 且无 `scripts.prepare`；包内 `lib/client.js` / `lib/window.js` / `lib/host/index.js` / `lib/host/query/session-model.js` / native shell 与仓库构建逐项 `cmp` 一致）。
- 仓库构建 SHA（也是安装后逐项一致的值）：
  - `lib/client.js` `74e9dea83639b051bdcfafcccbbbd4a4487725ee616cd6005141318ffbe59ad5`（1,460,642 B）
  - `lib/window.js` `83966b2f1b874adb49f571560dcd3cdf16df53f075b5468e9b0cc230e4fb7b94`
  - `lib/host/index.js` `814b93d72a41d81aa17d08c85582b6ec5609ab19c10a40a651d4d14d331d4d5d`
  - `lib/host/query/session-model.js` `3b01da9c5498e966c79125ea2a667a1620f4181930986b56f9963a42d346fb52`（新增 Host 文件）
  - native shell `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B；native 未改）
- `dsh-commander-shell-darwin-arm64` — `ad975b38…7e05`（5,799,808 B）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B（digest `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`）。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`）：tgz `sha256:cefdec44…c670`、shell `sha256:ad975b38…7e05`、sha256 文件 `sha256:4b5dd921…fdfe`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端：`evidence/remote-tag.txt`（master = `cc4aafa…`；`refs/tags/v0.5.58` = `ddf89370…` → `cc4aafa…`）。

## 2. desktop profile 安装

- 旧版 0.5.57 备份到 `/tmp/dsh-commander-before-release-0.5.58/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：`changed=true`、`warnings=[]`、`application=applied`、`packageResult.exitCode=0`（移除了 0.5.57）。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.58/dsh-commander-0.5.58-release.tgz`：`enabled=true`、`changed=true`、`version=0.5.58`、`warnings=[]`、**`application=restart-required`**、`restartReason=unmanaged-plugin`、`nextStep=Tell the user to restart DSH…`（摘要见 `evidence/plugin-manager-install.json`）。
- 安装后核对（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.58`、无 `scripts.prepare`、profile 依赖指向 `https://github.com/xx529/dsh-commander/releases/download/v0.5.58/dsh-commander-0.5.58-release.tgz`；安装目录与仓库构建逐项 `cmp` 一致（client `74e9dea8…` / window `83966b2f…` / host index `814b93d7…` / host/query/session-model.js `3b01da9c…` / native `ad975b38…`）。
- 安装副本包含新功能：`lib/client.js` 含 `dshc-model-chip-model`（2 处）与 `board.metricTip.model.title`（3 处）；`lib/host/query/session-model.js` 含 `modelSelection`（6 处）。
- 只读预检 `bash tools/dev/install-live-m0.sh`：
  - 安装**前**：`RESULT: FAIL` — `live 安装副本缺少 1 个新 lib 文件（如 ./host/query/session-model.js）→ 必须 remove_bundle+install_bundle …`。这是本次新增 Host 文件的预期结果（0.5.57 快照不含新文件），正说明必须重装而不是只重启/刷新。
  - 安装**后**：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck-after.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`）。Host 新增文件 + Client 新 chip 都需 **重装 + 手动完全退出并重开 DSH** 后才在 live 生效；未杀进程、未调用 osascript、未安排重启。**请用户手动完全退出并重开 DSH。**

## 3. 版本关系与验证摘要

- v0.5.57 → v0.5.58：
  - **Host**：新增 `src/host/query/session-model.ts`（`modelSelection` 投影读取 + `model/selection`·`request/header` 事件刷新 + `ctx.llm.listProviders()` 展示名）；`TaskView.sessionModel` additive；`state.ts`/`server.ts`/`handlers.ts`/`index.ts` 接线。
  - **Client**：`metric-tooltip.ts` 新增 `model` kind 与 3 个 helper；`BoardPage.tsx` 新增第 8 枚 chip 与 CPU icon；`styles.ts` 模型 chip 截断/配色；`locales.ts` zh/en 各 14 个新 key；`types.ts` 加 `TaskSessionModelView`。
  - **测试**：新增 unit 4 + integration 3 + client 3 + `board-session-model.mjs` 39 checks；`run-harness.mjs` 清单 49 → 50 脚本。
- 验证（本机 Node 22.22.2 用于 typecheck/test/build；harness 用 Node 24.21.0，与上一轮发布一致）：
  - typecheck PASS
  - 全量单测 / 集成 / client **1533/1533 PASS**（无失败）
  - build（host/client/window）PASS
  - verify-bundle `ok: true`（client.js 1,460,642 B）
  - `board-session-model.mjs` **39/39**（6 张截图）；`board-metric-tooltip.mjs` **105/105**（23 张截图）回归
  - 全量 client harness **50 脚本 PASS**（逐个按 `run-harness.mjs` 清单与参数执行；0 FAIL）
  - `install-live-m0.sh` 安装前 FAIL（缺新文件，预期）→ 安装后 PASS
- 关键证据：`docs/validation/task-card-session-model-chip-2026-12-31/evidence/`（真实投影探针 `live-projcache-probe.json`、DSH 源码摘录 `dsh-source-refs.txt`、harness 结果与 6 张截图、`install-verify.txt`）。

## 4. 待用户 / 待确认

- **live Desktop 实机复验待用户手动重启**：重启后在看板悬停 model chip → 应看到 `会话模型 / 当前会话 / 供应商 tokfans-deepseek / 模型 deepseek-flash / 思考强度 高`（或本机真实值），并与既有 7 类浮窗交互一致。
- 本轮未做 CUA 实机 UI 截图（无法在重启前加载 0.5.58）；Chrome 截图来自真实 `lib/client.js` 渲染夹具，不是 live 窗口截图。
- 其它未覆盖项见功能报告 §7（archived 面板无元信息行、历史轮不显示、未知 effort 原样显示、待重启后验证真实模型切换）。
