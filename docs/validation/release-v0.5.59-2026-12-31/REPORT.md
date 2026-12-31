# v0.5.59 发布与 desktop 安装核对

- 日期：2026-12-31（Asia/Shanghai）
- 功能：`docs/validation/task-card-session-model-chip-effort-label-2026-12-31/REPORT.md`（第 2 轮：思考强度文案与 DSH 输入框模型选择器统一 —— `高` → `High`、全档位英文名、缺省 `Default`、未知原样）
- 实现提交：`b8b4532c878dfbd369ae32fac93cfe92d626a300`（`fix(commander): 思考强度文案与模型选择器统一（High 等英文口径）— v0.5.59`），已 push `origin/master`
- annotated tag：`v0.5.59`（tag object `16a0f0026221b73bc529a03f34dfcde95f1a213d` → `b8b4532…`）
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.59>（`isDraft=false`、`isPrerelease=false`）
- 基线：`5b2eff2`（v0.5.58 发布文档）／`cc4aafa`（v0.5.58 实现）

## 1. 资产与校验

- `dsh-commander-0.5.59-release.tgz` — `32f8af3f1326a5b513801647af57c00ad441f670fdb2bf15b36f6cf280670dba`（3,404,193 B；**124 entries**；解包确认 `version=0.5.59` 且无 `scripts.prepare`；包内 `lib/client.js` / `lib/window.js` / `lib/host/index.js` / `lib/host/query/session-model.js` / native shell 与仓库构建逐项 `cmp` 一致）。
- 仓库构建 SHA（也是安装后逐项一致的值）：
  - `lib/client.js` `5da475de885314d777fb5a10c6324e6fe09ac13e00f7b8620093cc158eefc35c`（1,460,290 B）
  - `lib/window.js` `b1f60d531e0db0a9610d41d89ffc09f1450c3e665e95b1f20c848cfb34289f32`
  - `lib/host/index.js` `814b93d72a41d81aa17d08c85582b6ec5609ab19c10a40a651d4d14d331d4d5d`（未变）
  - `lib/host/query/session-model.js` `e4953c90c0a3905ca55459ba2f8cbfe70c20cc40b7b822abc38490dd19900f8d`
  - native shell `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B；native 未改）
- `dsh-commander-shell-darwin-arm64` — `ad975b38…7e05`（5,799,808 B）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B（digest `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`）。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`）：tgz `sha256:32f8af3f…0dba`、shell `sha256:ad975b38…7e05`、sha256 文件 `sha256:4b5dd921…fdfe`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端：`evidence/remote-tag.txt`（master = `b8b4532…`；`refs/tags/v0.5.59` = `16a0f002…` → `b8b4532…`）。

## 2. desktop profile 安装

- 旧版 0.5.58 备份到 `/tmp/dsh-commander-before-release-0.5.59/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：`changed=true`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`、`packageResult.exitCode=0`（移除了 0.5.58）。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.59/dsh-commander-0.5.59-release.tgz`：`enabled=true`、`changed=true`、`version=0.5.59`、`warnings=[]`、**`application=restart-required`**、`restartReason=unmanaged-plugin`、`nextStep=Tell the user to restart DSH…`（摘要见 `evidence/plugin-manager-install.json`）。
- 安装后核对（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.59`、无 `scripts.prepare`、profile 依赖指向 `https://github.com/xx529/dsh-commander/releases/download/v0.5.59/dsh-commander-0.5.59-release.tgz`；安装目录与仓库构建逐项 `cmp` 一致（client `5da475de…` / window `b1f60d53…` / host index `814b93d7…` / host/query/session-model.js `e4953c90…` / native `ad975b38…`）。
- 安装副本包含新文案：`lib/client.js` 中旧本地化 key `board.metricTip.model.effortHigh` **0 处**（已删除）；`dshc-model-chip-model` 2 处；`lib/host/query/session-model.js` 含 `reasoningEffortLabel`。
- 只读预检 `bash tools/dev/install-live-m0.sh`：
  - 安装**前**：`RESULT: PASS（预检通过，未写 live profile）`（本轮未新增 lib 文件名，只是内容变化，预检的「缺文件」检查通过；仍需 remove+install 才能更新快照）。
  - 安装**后**：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck-after.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`）。Client 文案 + Host `reasoningEffortLabel` 都需 **重装 + 手动完全退出并重开 DSH** 后才在 live 生效；未杀进程、未调用 osascript、未安排重启。**请用户手动完全退出并重开 DSH。**

## 3. 版本关系与验证摘要

- v0.5.58 → v0.5.59：
  - **Host**：`session-model.ts` 新增 `reasoningEffortLabel`（`ctx.llm.resolveModelInfo` 的 `reasoning` 元数据按 DSH 选择器 `ModelSelect.tsx:155-163` 同口径解析；30s 缓存 / in-flight 去重 / 1s 超时；失败不产出字段）。
  - **Client**：`metric-tooltip.ts` 的 `reasoningEffortLabel()` 改为选择器口径（Host label 优先；否则 `Off/Minimal/Low/Medium/High/Xhigh/Max`；缺省 `Default`；未知原样）；`modelChipValue` 不再取 `t`；`locales.ts` 删除 16 个本地化档位 key；`types.ts` 增加 `reasoningEffortLabel?`。
  - **测试**：重写 client model 单测；新增 host unit 2 条 / integration 1 条；harness 39 → 49 checks（全档位/缺省/Host label 优先）。
- 验证（本机 Node 22.22.2 用于 typecheck/test/build；harness 用 Node 24.21.0，与上一轮一致）：
  - typecheck PASS
  - 全量单测 / 集成 / client **1538/1538 PASS**
  - build（host/client/window）PASS
  - verify-bundle `ok: true`（client.js 1,460,290 B）
  - `board-session-model.mjs` **49/49**（6 张截图，已更新为 High/Default）；`board-metric-tooltip.mjs` **105/105** 回归
  - 全量 client harness **50 脚本 PASS**（逐个按 `run-harness.mjs` 清单与参数执行；0 FAIL）
  - `install-live-m0.sh` 安装前 PASS → 安装后 PASS
- 关键证据：`docs/validation/task-card-session-model-chip-effort-label-2026-12-31/evidence/`（`dsh-selector-source.txt`、`harness-result.json`、更新后的 6 张截图）。

## 4. 待用户 / 待确认

- **live Desktop 实机复验待用户手动重启**：重启后悬停 model chip → 中文界面应显示 `deepseek-flash · High`（与输入框模型选择器一致），浮窗「思考强度」行显示 `High`；缺省时显示 `Default`（或 Host 按 defaultEffort 解析出的 name）。
- 本轮未做 CUA 实机 UI 截图（无法在重启前加载 0.5.59）；Chrome 截图来自真实 `lib/client.js` 渲染夹具，不是 live 窗口截图。
- 其它未覆盖项见功能报告 §6（元数据不可用时的 Default 回退、模型无 reasoning 元数据时选择器 retainedEffort 分支、archived 面板、历史轮）。
