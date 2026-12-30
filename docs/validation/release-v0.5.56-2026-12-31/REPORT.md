# v0.5.56 发布与 desktop 安装核对

- 功能：`docs/validation/task-card-metric-tooltips-2026-12-31/REPORT.md`（任务卡元信息 chip 悬停浮窗，第 6 轮按第 5 轮定稿设计实现；7 类 chip，verdict 不做悬停）。
- 实现提交：`2b551a669d6cbaf47bbc9266a3e871e86d901ab6`（`feat(commander): 任务卡元信息 chip 悬停浮窗（7 类）— v0.5.56`），已 push `origin/master`。
- annotated tag：`v0.5.56`（tag object `d2dd3dbffa4500bc1b234165ba231a312696c2a4` → `2b551a6…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.56>（`isDraft=false`、`isPrerelease=false`）。
- 基线：`10ffd95`（v0.5.55 发布 + desktop 安装核对之后）。

## 资产与校验

- `dsh-commander-0.5.56-release.tgz` — `e2b3e9b8eeb6523b24baff849c96569f34be1cbf7467fef5a1e6782ef7532bd7`（3,397,994 B；123 entries；解包确认 `version=0.5.56` 且无 `scripts.prepare`；包内 `lib/client.js`（`92e97987…2708c`）/ `lib/window.js`（`0240255c…a5cc`）/ `lib/host/index.js`（`b4d09555…ebc0`）/ native shell（`ad975b38…7e05`）与仓库构建逐项 `cmp` 一致）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B；native 未改，与 v0.5.55 相同）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B（digest `4b5dd921…fdfe`）。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`）：release tgz `sha256:e2b3e9b8…2bd7`、shell `sha256:ad975b38…7e05`、sha256 文件 `sha256:4b5dd921…fdfe`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端：`evidence/remote-tag.txt`（master = `2b551a6…`；`refs/tags/v0.5.56` = `d2dd3db…` → `2b551a6…`）。

## desktop profile 安装

- 旧版 0.5.55 备份到 `/tmp/dsh-commander-before-release-0.5.56/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：`changed=true`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.56/dsh-commander-0.5.56-release.tgz`：`enabled=true`、`changed=true`、`version=0.5.56`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.56`、无 `scripts.prepare`、profile 依赖指向 v0.5.56 release tarball；安装目录与仓库构建逐项 `cmp` 一致（client `92e97987…2708c` / window `0240255c…a5cc` / host index `b4d09555…ebc0` / native `ad975b38…7e05`）；安装的 `client.js` 含 `dshc-metric-tip` / `formatRoundTokens` / `roundTokensByAgent` 等相关标记 124 处。
- 只读预检 `bash tools/dev/install-live-m0.sh`：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`），请用户手动完全退出并重开 DSH 生效（Host + Client 均改动，必须重装 + 重启，不能只硬刷新）。

## 版本关系与验证摘要

- v0.5.55 → v0.5.56：Host 7 个文件（新增 `CapabilityPlan.enabledItems` 快照/摘要、`roundTokensByAgent`、`sessionAgents` 投影与接线）、Client 新增 `MetricTooltip.tsx` / `metric-tooltip.ts` 并接入 `BoardPage` / `board.ts` / `styles.ts` / `locales.ts`（zh+en 各 76 key）/ `types.ts`；设计文档与预览随本轮入库；新增单测、harness 与验证报告；版本号 0.5.56。
- typecheck PASS；全量单测 / 集成 / client **1522/1522 PASS**；build（host/client/window）PASS；verify-bundle `ok: true`（client.js 1,453,367 B）。
- 全量 client harness（Node 24，49 脚本）PASS；新 `board-metric-tooltip.mjs` **97/97**（真实 bundle + Chrome：hover/focus/Esc/翻转/滚动/浅色/英文/未知图标/SSE/触屏），20 张截图。
- 隔离 e2e：`m1-e2e` 67/67 PASS、`m23-e2e` 32/32 PASS。
- 真实旧任务 `task_my8fvmqvb03122`：新 Host 只读投影返回 `capability.enabled` 24 个名称、无 `enabledItems` → Client 只列名称 + 「类型与来源暂不可用」（`docs/validation/task-card-metric-tooltips-2026-12-31/evidence/real-old-task-capability.json`）。
- **未在手动重启后的 live DSH 窗口做人工点击走查**：安装仍为 `restart-required`；重启后请实机确认 hover/focus/Esc 与能力类型图标在真实窗口中的表现。
