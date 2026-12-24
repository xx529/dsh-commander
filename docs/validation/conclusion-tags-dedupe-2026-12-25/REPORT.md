# 待验收卡「待整理 / 待报」角标去重（v0.5.1 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 4 轮。用户原话：「待整理和待报重复了，保留「待报」即可」。
> 现象：已重启的 v0.5.0 看板「待验收」列，「核实dsh-commander重启后新版本已生效」等 `reportPending` 卡同时出现右上角虚线「待整理」结论角标与既有「待报」徽标。
> 范围：只修重复角标；不改其它 UI 样式/角标逻辑，不改 Host 契约，不改验收状态机与审批逻辑，无 Host 代码改动。

## 0. 根因

- v0.5.0 的 `conclusionVerdictOf(task)`（`packages/dsh-commander/src/client/conclusion-tags.ts`）把 `reportPending` 作为最高优先分支，返回 `key:'pending', shortKey:'board.conclusion.verdict.pendingShort'` → 文案「待整理」。
- `BoardPage.tsx` 同时保留了原有徽标逻辑：`if (reportPending) cardBadges.push(<span className="dshc-board-badge" data-tone="report">待报</span>)`（现约 1541 行）。
- 两者在同一张 review 卡的 `.dshc-board-card-flags` 内并列 → 同一语义出现「待整理」+「待报」两个角标。用户要求保留既有「待报」，去掉「待整理」。

## 1. 修复（仅 Client，2 个源文件 + 测试/原型）

| 位置 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/conclusion-tags.ts:50-60` | `conclusionVerdictOf` 返回类型改为 `ConclusionVerdictView \| undefined`；`reportPending` 非空时直接 `return undefined`（不再构造 pending verdict）。注释写明：待报卡已有既有「待报」徽标，再显示「待整理」语义重复（第 4 轮用户要求）。其它分支（无验收项 → 缺 N 项 → 部分交付 → 证据 N/N）**原样未动**。 |
| `packages/dsh-commander/src/client/BoardPage.tsx:1511-1513` | 只加注释说明；`const conclusion = column.id === 'review' ? conclusionVerdictOf(task) : undefined` 在 pending 时得到 `undefined`，`cardBadges` 不再 push `.dshc-concl-verdict`；既有 `reportPending` → `待报` 徽标行（约 1541 行）未改，照常渲染。其它 verdict 的 tone/文案/位置/样式未动。 |
| `packages/dsh-commander/tests/unit/conclusion-tags.test.ts:70` | 更新：`reportPending` → `undefined`；其余 无验收项 / 缺证据 / 部分交付 / 证据 N/N 断言保留。 |
| `packages/dsh-commander/tests/client/harness/board-conclusion-tags.mjs:183-186` | 6 张非待报 review 卡都有角标；新增/改写断言：待报卡 `.dshc-concl-verdict` 不存在、`.dshc-board-badge[data-tone="report"]` 存在、全文不含「待整理」、无 `.dshc-concl-kw`。 |
| `prototype/task-card-conclusion/app.js:147,198` | 结构化待报卡不画 `verdictCorner`；fallback 现状模式待报卡也不画 `待整理结论` 药丸，只保留「待报」徽标。drawer 未改（详情无待报徽标，不存在重复）。 |
| `prototype/task-card-conclusion/verify.mjs` | 待报边界样例断言改为「无角标、只保留待报徽标 + 说明」；verify 55/55。截图重拍（`shots/C-boundary-top.png` 等），`verification.json` 更新。 |
| `prototype/task-card-conclusion/README.md` | 同步第 4 轮说明与待报样例描述。 |
| `docs/architecture/conclusion-tags-contract-patch.md` | 新增 §7 第 4 轮补丁说明（客户端展示规则；Host 契约不变）。 |
| `CHANGELOG.md` / `packages/dsh-commander/package.json` | 0.5.1 patch 条目与版本号。 |

未改：`src/host/**`、`TaskView`/`reportSummary` 字段、`reportOutcome`、`conclusionTags` 存储/投影、`BoardPage` 的其它 verdict/关键词/详情高亮、`styles.ts`、locales（`board.conclusion.verdict.pending*` 文案 key 保留但已无调用方，未删以免扩大改动面）。

## 2. 测试与构建证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测 + 集成 + client 单测 | **1241/1241 pass**（0 fail；测试数不变，改断言） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0（native shell 未变） | `evidence/build-native.log` |
| verify-bundle | ok=true（0 failed） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（31 scripts，含 board-conclusion-tags） | `evidence/harness.log` |
| board-conclusion-tags（jsdom + 真实 bundle） | **38/38 checks**；含「待报卡：不再渲染「待整理」角标，只保留既有「待报」徽标（无关键词块）」 | `evidence/board-conclusion-tags.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有未覆盖项） | `evidence/m23-e2e.log` |
| 原型 verify（无头 Chrome） | **55/55** | `prototype/task-card-conclusion/verification.json` |

- 旧代码会失败的新断言：`conclusionVerdictOf(reportPending) === undefined`（旧版返回 pending）；harness 断言 pending 卡无 `.dshc-concl-verdict` 且仍有 `.dshc-board-badge[data-tone="report"]`（旧版有角标）。
- 回归覆盖：6 张非待报 review 卡仍有角标（5/5、4/4、缺 1 项、部分交付等）；非 review 不渲染；5 词直列/6→5/长词/旧记录无关键词/无 +N/tooltip/点词高亮/点角标详情/Esc 仍全 PASS。

## 3. 版本、提交、Release 与资产（v0.5.1 patch）

- 版本：**0.5.1**（patch：仅修复重复角标；不改契约、无数据/迁移）。`package.json` 0.5.0 → 0.5.1。
- 提交：
  - 修复 `ad4ba92f98e7a066b6f8bb04c0cb707cff9ca341`（`fix(board): 待报卡不再显示重复的「待整理」角标，只保留「待报」徽标（task_my1lwn15249860）`）
  - 发布 `271f7b03057532b5be567ee4cde09c6b800a6222`（`chore: release v0.5.1`）
  - annotated tag `v0.5.1` 对象 `287345d024797aadea42fce82a3269eb4a31362b` → `271f7b0…`
  - 发布时 `git ls-remote origin refs/heads/master refs/tags/v0.5.1*`：master = `271f7b0…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.1>（非 draft / 非 prerelease；published `2026-12-24T16:59:31Z` = 2026-12-25 00:59 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.1-release.tgz` | 3,135,898 | `bff6349547f8ddb9a8c0c4871cc69302da1774c31874d37e7ea48ead014e301d` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（同 0.5.0） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（同 0.5.0） |

- 回下载核对：`gh release download v0.5.1` 三个文件 SHA 与本地暂存逐一一致（`evidence/assets-download-sha256.txt` / `assets-sha256.txt`）。
- tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新 pack；110 files，`package.json` 0.5.1 无 prepare。raw tarball 3,135,923 bytes SHA `79f5f1cad77af5c6f45b7fc0f1cbfc30f3fe9ca06629429b08676c417b82cd05`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：
  - `lib/client.js` `95e88b39ab94f8bd01dfef8dcce993517ee4e970bdcffd94aa56f1cd52db5d2b`（0.5.0 为 f668713a…，本轮变化）
  - `lib/window.js` `600ac76279f75cce8112fb7adceb55cc8881cf53220535e5fc4e0c7da36f00ec`（0.5.0 为 1e265ba5…，本轮变化）
  - `lib/host/index.js` `365384ebb99b5b9e80763b18e3b802e6c590eb5ea90f3465e2007f65cece225b`（未变）
  - `lib/host/api/routes/handlers.js` `056c5eb0620be9460448c3c73793f0cca595a174b8a7c641f08ee4162d69fb23`（未变）
  - `lib/host/api/server.js` `131302ef5f514d8a7a1f05f3b1ded2ba46efab090088305c83027ad5d665c48d`（未变）
  - `native/dist/darwin-arm64/dsh-commander-shell` `ad975b38…`（未变）
  - **Host 源码无改动，只有 Client 两个已存在的 bundle 改变**。

## 4. 安装核对（desktop profile）

- 备份（0.5.0 安装）：`/tmp/dsh-commander-before-0.5.1-20261225-010007/`（`dsh-commander` 包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: applied`（`changed:true`，pnpm 移除 0.5.0）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.1/dsh-commander-0.5.1-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.1`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`, pnpm exit 0）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.1`，无 `scripts.prepare`。
  - desktop `package.json` 的 `dependencies["dsh-commander"]` = `https://github.com/xx529/dsh-commander/releases/download/v0.5.1/dsh-commander-0.5.1-release.tgz`。
  - `pnpm-lock.yaml`：specifier / version 指向 v0.5.1 tarball；`resolution.integrity = sha512-IKnLtdSIE953LCJooBi7E4uPQDRppviJRSzQbsh1NNhygmsGcBX3C8UaxAAW0OxaKcIA5BsOF4uI8YjUZHLnTw==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt` / `pnpm-lock-excerpt.txt`）。
  - 安装副本 SHA 与仓库构建一致：`lib/client.js` `95e88b39…`、`lib/window.js` `600ac762…`、`lib/host/index.js` `365384eb…`、native `ad975b38…`（Host/handlers/server/native 同 0.5.0）。
- **未重启**：DSH 主进程 pid **85273** 启动时间仍 `Fri Dec 25 00:38:43 2026`（子进程 85316 亦未变，`evidence/process-state.txt`），与用户提供的生效版本一致；本轮安装后未自动重启，未做 live 人工验收。
- 回退：可重新安装 `/tmp/dsh-commander-before-0.5.1-20261225-010007/` 的 0.5.0 包 / v0.5.0 release tarball；无数据迁移。

## 5. 是否需要重启

- 本轮只改 **Client**（现有 `lib/client.js` 与 `lib/window.js`，无 Host 改动、无新增 lib 文件）；按仓库 `AGENTS.md`「只动已有 client 文件 → 用户硬刷新即可」。
- 但 `plugin_manager install_bundle` 的通用返回是 **`application: restart-required`**（`unmanaged-plugin`）。因此建议：**先硬刷新页面（⌘R）**；若「待验收」列仍显示「待整理」角标或仍是旧样式，再**完全退出并重新打开 DSH**（⌘Q）。无论哪种方式都无需重装。
- 重启/刷新后验收：打开「待验收」列，`reportPending` 卡（如「核实dsh-commander重启后新版本已生效」）应**只显示既有「待报」徽标**，不再出现右上角「待整理」虚线角标；其它卡仍显示各自 verdict（5/5、缺 N 项、部分交付、无验收项）与底部关键词；旧记录无关键词；详情/高亮/tooltip 不变。

## 6. 未验证项 / 风险

- **未做安装后 live 人工验收**：没有重启/刷新用户的 DSH；上述验收由用户执行。
- 仅 Client 改动；Host 接口、数据与 0.5.0 完全一致，无需重装数据迁移。
- `board.conclusion.verdict.pending*` / `tip.pending` 的 i18n key 与 `.dshc-concl-verdict[data-tone='pending']` 样式仍在（已无调用方）；保留是为了缩小本轮改动面，不影响渲染。
- 原型仍为设计依据：其「报告整理中，暂无结论可展示」空态提示是原型演示，生产原本就不显示任何关键词占位（本轮未改）。
- 未新增对「待报 + 其它 verdict 同时出现」的其他组合（无此组合：`conclusionVerdictOf` 的 pending 分支已直接返回 undefined）。

## 7. 结论关键词（建议写入 conclusionTags）

```json
[
  {"text":"待报卡不再显示待整理","tone":"positive"},
  {"text":"只保留待报徽标","tone":"positive"},
  {"text":"其它角标逻辑未改","tone":"neutral"},
  {"text":"v0.5.1 已发布并安装","tone":"positive"},
  {"text":"待重启或硬刷新后生效","tone":"warn"}
]
```

## 8. 证据清单（`docs/validation/conclusion-tags-dedupe-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-conclusion-tags.log`、`m23-e2e.log`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-conclusion/verification.json`（55/55）、`prototype/task-card-conclusion/README.md`、`docs/architecture/conclusion-tags-contract-patch.md` §7。
