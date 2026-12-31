# v0.5.61 发布、desktop 安装核对与子 agent 状态归类修复

- 日期：2027-01-01（Asia/Shanghai）
- 功能报告：`docs/validation/subagent-unknown-status-2027-01-01/REPORT.md`（`task_mybr2b69dc439b` 第 1 轮）
- 实现提交：`86089239b350cd3cfe751df696c2d41c279c681a`（`fix(commander): 已结算子 agent 归空闲而非状态未知 — v0.5.61`），已 push `origin/master`
- 发布文档提交：`5dd3038c3069e53c21e4a1c89c65ddf3b96e09ab`（`docs(validation): v0.5.61 发布、desktop 安装核对与子 agent 状态修复说明`）
- annotated tag：`v0.5.61`（tag object `3686a53c1fddcdff8685c7ec3bf377b9a46cea7c` → `8608923…`）
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.61>（`isDraft=false`、`isPrerelease=false`）
- 基线：`b1f54d1`（v0.5.60 发布文档）／`a32a7cb`（v0.5.60 实现）

## 1. 资产与校验

- `dsh-commander-0.5.61-release.tgz` — `f55020aebb9279d9bba1af5a1081f751312cad42f85cb129907c2baf5a61e2ce`（3,405,497 B；**124 entries**；解包确认 `version=0.5.61`、`package.json` 无 `scripts.prepare`；包内 `lib/host/query/session-members.js`、`lib/host/index.js`、`lib/client.js`、`lib/window.js`、native shell 与仓库构建逐项 `cmp` 一致）。
- 仓库构建 SHA（也是安装后逐项一致的值）：
  - `lib/host/query/session-members.js` **`d5d0702f55496572cfc188a51272c4d9d5bb3f050ec35ea4101da6e4505bc7e3`**（20,933 B；**唯一变更的构建产物**）
  - `lib/host/index.js` `814b93d72a41d81aa17d08c85582b6ec5609ab19c10a40a651d4d14d331d4d5d`（54,673 B；未变）
  - `lib/client.js` `5297ab3209d2e32f49dd7f022af0a554d45b1ba2ffc9923fe8afc19ab4cb7286`（1,461,052 B；未变）
  - `lib/window.js` `1b299479596485c9d5aa6cbdb31b56bbe0ba612c8341a6a12c43dbde7775fc8f`（1,297,487 B；未变）
  - native shell `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B；未变）
- `dsh-commander-shell-darwin-arm64` — `ad975b38…7e05`（5,799,808 B）。
- `dsh-commander-shell-darwin-arm64.sha256` — 99 B（digest `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`）。
- GitHub Release 资产 digest（`evidence/gh-release-view.json`）：tgz `sha256:f55020ae…e2ce`、shell `sha256:ad975b38…7e05`、sha256 文件 `sha256:4b5dd921…fdfe`；从 Release 重新下载复算 `evidence/download-sha256.txt` 与本地一致。
- 远端 tag：`evidence/remote-tag.txt`（`refs/tags/v0.5.61` = `3686a53c…` → `8608923…`；当时 `origin/master`=`8608923…`）。

## 2. desktop profile 安装

- 旧版 0.5.60 备份到 `/tmp/dsh-commander-before-release-0.5.61/dsh-commander`。
- `plugin_manager remove_bundle dsh-commander`：changed=true、application=`applied`、warnings=[]、`packageResult.exitCode=0`（移除 0.5.60）。
- `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.61/dsh-commander-0.5.61-release.tgz`:
  **失败于网络**（`application=failed`, `failedAt=spec-host`, `kind=network`）：宿主进程内 pnpm 走 `127.0.0.1:7897` 代理访问
  GitHub 时 `ECONNRESET` / `fetch failed`；同时段 `curl -x` 到 github.com:443 在 CONNECT 200 后 TLS 握手 `SSL_ERROR_SYSCALL`，而**直连**可通。
  这是本机代理节点问题，不是发布资产/插件问题。
- `dsh plugin --profile desktop add <URL>`（CLI 路径）被拒：
  `error: profile "desktop" is managed exclusively by the Electron application` —— Electron profile 只能由插件管理器管理。
- 采用**同一正式 Release tarball（已从 Release 重新下载并复算 SHA）**，在 desktop profile 目录用
  **DSH 自带 pnpm 11.28.5 + Node 22.22.2、清掉代理环境变量直连**执行：
  `pnpm add <release tgz URL> --save-exact` → exit 0，`dependencies: + dsh-commander 0.5.61`。
  - `package.json` 的 dependency 与 `pnpm-lock.yaml` 的 specifier/version 均为 GitHub Release URL（不是 `file:` / 旧 spec）。
  - 此前失败的 `plugin_manager install_bundle` 已恢复 package.json/lockfile（无半成品在本次成功前）；详见 `evidence/plugin-manager-events.md`、`evidence/install-pnpm-direct.log`。
- `plugin_manager set_bundle dsh-commander enabled=true`：**changed=true、application=`restart-required`、`restartReason=unmanaged-plugin`**（`nextStep` 要求告知用户重启）。
- 安装后核对（`evidence/install-verify.txt`）：
  - desktop `dsh-commander@0.5.61`、无 `scripts.prepare`、declared dependencies 缺失 0；
  - `dsh.profile.bundles` 含 `dsh-commander`（`bundleListed=yes`）；
  - 安装目录 5 个关键产物 SHA 与仓库构建逐项一致（见 §1）；
  - 与旧 0.5.60 备份 `diff -rq`：**只有 `lib/host/query/session-members.js` 与 `package.json` 两个文件不同**
    （旧 session-members.js = `2930667d6f98aba2164146f3899b55ad98a75be64b5199521866d75b3986bb54`）。
  - 只读预检 `bash tools/dev/install-live-m0.sh` 安装前 PASS → 安装后 PASS
    （`evidence/install-precheck-before.log` / `install-precheck-after.log`；注意该脚本的 lib 检查只比文件集合/数量，内容一致性以上面的 shasum 为准）。
- **未自动重启 DSH**：没有 kill / osascript / 重启脚本。安装流程中 `remove_bundle` 返回过 `applied`（热卸载），
  `set_bundle` 返回 `restart-required`。**请在方便时手动完全退出并重开 DSH**，重启后 v0.5.61 生效。

## 3. 版本关系与验证摘要

- v0.5.60 → v0.5.61：**只改 Host 的 `src/host/query/session-members.ts`**（`workingOf` 对 `agents.get` 返回空的归类：
  由「未知」改为「空闲」，与 DSH 官方 `list_agents` 的 `inactive` 同口径）+ 单测/集成测试 + 设计文档修正 + 验证报告。
  Client / window / host index / native 均未改（SHA 同 v0.5.60）。
- 验证（本机 Node 22.22.2 for typecheck/test/build；harness 用 Node 24.21.0）：
  - typecheck PASS
  - 全量单测 / 集成 / client **1541/1541 PASS**（原 1539 + 2；`evidence` 在功能报告目录）
  - build（host/client/window）PASS
  - verify-bundle `ok: true`（client.js 1,461,052 B）
  - `board-metric-tooltip.mjs` **109/109 PASS**（`TZ=UTC`；见功能报告 §4.1 的跨零点夹具说明，默认时区 00:09 首跑 108/109 为既有时区边界问题）
  - 全量 client harness **PASS，exit 0**
  - `install-live-m0.sh` 安装前 PASS → 安装后 PASS
- 关键证据：功能报告目录 `docs/validation/subagent-unknown-status-2027-01-01/evidence/` 与本目录 `evidence/`。

## 4. 待用户 / 待确认

- **live 生效待用户手动重启**：重启后打开看板，悬停刚完成的 Research 卡「智能体」chip：
  6 个已结算子 agent 应显示「**空闲**」（`0 工作中 · 6 空闲`），不再「6 状态未知」；
  正在跑的子 agent 仍显示「工作中」。
- 本轮未做重启后的 live 桌面复验（按约定不重启、不触碰 Research 会话/任务）。
- 本轮只读核对期间（00:06）用户对 Research 会话发起了第 2 轮；本报告只采用第 1 轮 / 截图时点的证据。
- 其它未覆盖项见功能报告 §6。
