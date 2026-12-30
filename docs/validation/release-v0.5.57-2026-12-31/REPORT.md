# v0.5.57 发布与 desktop 安装核对

- 功能 / 修复：`docs/validation/task-card-metric-tooltips-p3-priority-wrap-2026-12-31/REPORT.md`（第 8 轮：优先级浮窗「档位」折行 P3 修复 + Token 缺失态/12 行滚动/混合 teammate 等 harness 补测）。
- 实现提交：`e341c45eba8b156f634253614d5d7744ce496d3e`（`fix(commander): 优先级浮窗档位单行（P3）+ 补测 Token 缺失态/混合 teammate — v0.5.57`），已 push `origin/master`。
- annotated tag：`v0.5.57`（tag object `5232c40e92b170518b9435569a12efc2fc035ea3` → `e341c45…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.57>（`isDraft=false`、`isPrerelease=false`）。
- 基线：`e8262c6`（v0.5.56 发布文档）。

## 资产与校验

- `dsh-commander-0.5.57-release.tgz` — `a91025f9859d06f97553c1f00e4c490dd91ed051493eacfafa5c27ed3d2c3bf1`（3,398,536 B；123 entries；解包确认 `version=0.5.57` 且无 `scripts.prepare`；包内 `lib/client.js`（`6a7cbd7a…8784`）/ `lib/window.js`（`525141c9…0cb4`）/ `lib/host/index.js`（`b4d09555…ebc0` 未变）/ native shell（`ad975b38…7e05` 未变）与仓库构建逐项 `cmp` 一致）。
- `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B；native 未改）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B（digest `4b5dd921…fdfe`）。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`）：release tgz `sha256:a91025f9…3bf1`、shell `sha256:ad975b38…7e05`、sha256 文件 `sha256:4b5dd921…fdfe`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端：`evidence/remote-tag.txt`（master = `e341c45…`；`refs/tags/v0.5.57` = `5232c40…` → `e341c45…`）。

## desktop profile 安装

- 旧版 0.5.56 备份到 `/tmp/dsh-commander-before-release-0.5.57/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：`changed=true`、`warnings=[]`、`application=applied`、`packageResult.exitCode=0`（移除了 0.5.56）。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.57/dsh-commander-0.5.57-release.tgz`：`enabled=true`、`changed=true`、`version=0.5.57`、`warnings=[]`、`application=restart-required`、`restartReason=unmanaged-plugin`。
- 安装后核对（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.57`、无 `scripts.prepare`、profile 依赖指向 v0.5.57 release tarball；安装目录与仓库构建逐项 `cmp` 一致（client `6a7cbd7a…8784` / window `525141c9…0cb4` / host index `b4d09555…ebc0` / native `ad975b38…7e05`）；安装的 `client.js` 含 priority flex 修复选择器 1 处。
- 只读预检 `bash tools/dev/install-live-m0.sh`：`RESULT: PASS（预检通过，未写 live profile）`（`evidence/install-precheck.log`）。
- **未自动重启 DSH**：安装返回 `restart-required`（`unmanaged-plugin`）。仅 Client 样式改动，必须重装 + 手动重启 DSH 后才能看到 P3 修复（硬刷新不够：desktop 插件是快照式安装）。请用户手动完全退出并重开 DSH。

## 版本关系与验证摘要

- v0.5.56 → v0.5.57：只改 `src/client/styles.ts` 的 priority 浮窗行布局（flex-wrap）；测试更新 `tests/client/harness/board-metric-tooltip.mjs`、`tests/client/metric-tooltip.test.ts`；版本号 0.5.57；新增本轮验证文档与 live 验收报告/截图入库。Host 未改。
- typecheck PASS；全量单测 / 集成 / client **1523/1523 PASS**；build（host/client/window）PASS；verify-bundle `ok: true`（client.js 1,454,120 B）。
- `board-metric-tooltip.mjs` **105/105 checks**（23 张截图）；全量 client harness（Node 24.21.0，49 脚本）PASS。
- 修复后 Chrome 实测（288px）：中文档位全文 **lines=1**、lineWidth 182、valueW 229、rowH 17、scrollWidth=clientWidth、`textOverflow: clip`、`overflow: visible`；英文 **lines=1**（value 换到下一行，valueW 262）、无溢出/省略。
- **live 实机复验待手动重启后**：重启后在已激活的 DSH 窗口悬停任意 P2 优先级 chip → 浮窗宽 288px → 档位行 `P0 紧急 > P1 高 > P2 普通 > P3 低` 单行（不再孤字「低」）；切英文悬停同样单行。
