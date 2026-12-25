# 去除待验收卡角标 verdict 悬停提示（v0.5.3 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 6 轮。用户原话：「@dsh-commander 这个悬停提示也不需要了」。
> 现象：鼠标悬停在待验收卡右上角 verdict 角标（如「证据 5/5」）上，弹出 `验收结论 · 证据 5/5：5 条验收项都写了 evidence (state=evidence_present)；这只表示有据，不等于已验收。`（v0.5.2 保留的最后一项结论 tooltip）。
> 范围：只去掉角标 verdict 的 hover/focus tooltip 并同步测试、原型、发布安装；不改角标视觉/语义/显示条件，不改其它 UI 行为与 Host。

## 0. 根因与修复

- **来源**：v0.5.2 中 `BoardPage.tsx` 仍有 `conclusionTip` state、`showConclusionTip/hideConclusionTip`、滚动/缩放收起 `useEffect`、verdict `<button>` 的 `onMouseEnter/onMouseLeave/onFocus/onBlur`，以及 BoardPage 根部的 `.dshc-concl-tip[role=tooltip]`；`conclusionVerdictOf` 返回的 `tipKey` + `board.conclusion.tip.*` + `verdictTip` 组装提示文案。
- **修复**：
  - `packages/dsh-commander/src/client/BoardPage.tsx`：删除 `conclusionTip` state、`showConclusionTip` / `hideConclusionTip`、滚动/缩放 effect、verdict 的 4 个 handler、`.dshc-concl-tip` JSX；`openDrawer` / `closeDrawer` / 关键词 onClick 里的 `setConclusionTip(null)` / `hideConclusionTip()` 一并删除。verdict 仍为原生 `<button type="button">`，`onClick` 仍 `stopPropagation` + `openDrawer(task.id)`；`aria-label` 由长提示改为简洁 `t('board.conclusion.verdictAria', { label })` → `验收结论：{label}`（无旧解释文案）。
  - `packages/dsh-commander/src/client/conclusion-tags.ts`：`ConclusionVerdictView` 删除 `tipKey` 字段，4 个 verdict 分支的 `tipKey` 赋值删除（verdict 分支/优先级不变）。
  - `packages/dsh-commander/src/client/locales.ts`：zh/en 各删除 `board.conclusion.tip.ok|gap|partial|pending|empty` 与 `board.conclusion.verdictTip`；各新增 `board.conclusion.verdictAria`（`验收结论：{label}` / `Review verdict: {label}`）。
  - `packages/dsh-commander/src/client/styles.ts`：删除 `.dshc-concl-tip`（含注释）——不再有任何结论提示节点/样式。
  - **未改**：角标视觉（尺寸/颜色/tone）、verdict 语义与显示条件（含待报卡不显示角标）、关键词已无 tooltip 的现状、点击关键词→详情定位高亮、TaskModal 静态标签、旧记录无关键词、待报卡只留「待报」徽标；Host `src/host/**`、`reportSummary`/`conclusionTags`/`reportOutcome`、状态机、审批逻辑未动。
  - 原型：`prototype/task-card-conclusion/app.js` 删除 `verdictOf` 的 `tip` 字段、verdictCorner/verdictPill 的 `data-tip` 与旧 aria 解释、整个 tooltip module 与 pointerover/pointerout/focusin/focusout 监听、`hideTip` 调用与 resize 监听；`index.html` 删除 `#tip`；`styles.css` 删除 `.tip`；`verify.mjs` 改为断言无 `#tip`/`[role=tooltip]` 元素、角标 hover/focus 不显示提示、无 data-tip/title/aria-describedby、aria 为 `验收结论：{label}`、点击角标仍开详情不高亮、Enter/Space 与点击关键词仍高亮；删除 `shots/C-tooltip.png`（连同 capture 条目 / layout.json 条目）并重拍 **22 张**；README 第 6 轮说明与计数更新。
  - 文档：`docs/architecture/conclusion-tags-contract-patch.md` 新增 §9；`CHANGELOG.md` 0.5.3；`package.json` 0.5.2 → 0.5.3。

## 1. 测试与构建证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测 + 集成 + client 单测 | **1241/1241 pass**（0 fail） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0（native 未变） | `evidence/build-native.log` |
| verify-bundle | ok=true（0 failed） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（31 scripts） | `evidence/harness.log` |
| board-conclusion-tags（jsdom + 真实 bundle） | **46/46 checks**（0.5.2 为 40） | `evidence/board-conclusion-tags.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有未覆盖项） | `evidence/m23-e2e.log` |
| 原型 verify（无头 Chrome） | **63/63**（0.5.2 为 61） | `prototype/task-card-conclusion/verification.json` |

**新断言（旧代码会失败）**：
- `hover 角标 → 也不出现 tooltip（无 .dshc-concl-tip）`；
- `角标 verdict 无 title / data-tip / aria-describedby（无悬停提示残留）`；
- `键盘 focus 角标 → 不出现 tooltip，且焦点仍在角标上`；
- `角标 aria-label 简洁：验收结论：证据 5/5；不含旧 tip 文案`；`其它 verdict aria-label 简洁：缺 1 项 / 部分交付`；
- `CSS 不再包含 .dshc-concl-tip 共享提示样式`；`页面无旧 tip 文案残留（不等于已验收 / state=evidence_present）`；
- 原型：`第 6 轮：提示元素已删除（无 #tip / [role=tooltip]）`、`角标 aria-label 仅简洁「验收结论：证据 5/5」`、`点击角标仍打开详情（不高亮关键词）且 Esc 可关闭`。
- 回归保留：6 张非待报 review 卡角标（5/5、4/4、缺 1 项、部分交付）仍显示；待报卡只保留「待报」徽标；非 review 不渲染；关键词 5 词全直列/6→5/长词/旧记录无关键词/无 +N；hover/focus 关键词仍无 tooltip；点关键词 → 详情 + 高亮 + 只发一次请求；Enter/Space 键盘触发（Chrome CDP 实测）；Esc 关闭；角标点击 → 详情不高亮。

## 2. 版本、提交、Release 与资产（v0.5.3 patch）

- 版本：**0.5.3**（patch：只去除角标 verdict tooltip 及死代码清理；无契约/数据变化）。`package.json` 0.5.2 → 0.5.3。
- 提交：
  - 修复 `a2f1e688738553d557af98374ebe5cb33e912957`（`fix(board): 去除待验收卡结论角标的悬停提示，清理共享 tooltip 与旧文案（task_my1lwn15249860）`）
  - 发布 `290258976d03a4dd9d4fdab6d57a186d79edd922`（`chore: release v0.5.3`）
  - annotated tag `v0.5.3` 对象 `6a87a4cbeb379fddb8b22fc74a1d5a26ed811fad` → `29025897…`
  - 发布时 `git ls-remote origin refs/heads/master refs/tags/v0.5.3*`：master = `2902589…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.3>（非 draft / 非 prerelease；published `2026-12-25T02:08:16Z` = 2026-12-25 10:08 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.3-release.tgz` | 3,133,588 | `0af441c3367b4eb960069a6e0bcbf297ed241b51196070813eb42d7ff28d7420` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（同 0.5.2） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（同 0.5.2） |

- 回下载核对：`gh release download v0.5.3` 三个文件 SHA 与本地暂存逐一一致（`evidence/assets-download-sha256.txt` / `assets-sha256.txt`）。
- tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新 pack；110 files，`package.json` 0.5.3 无 prepare。raw tarball 3,133,614 bytes SHA `0eeea0c8aa66df89a3509aee5ebd2f17f23701abace030504a2f9ba677a1e1eb`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：
  - `lib/client.js` `7eaf23fe136a5391904314bbc711fd62e41ce7537b97e55cea0d5206fb08d9d0`（0.5.2 为 d2bc4e4d…，本轮变化）
  - `lib/window.js` `e80328116cc8af27878dfd7ea0c073457bb880f58b98f59770dd7472823a69bd`（0.5.2 为 6c55a925…，本轮变化）
  - `lib/host/index.js` `365384ebb99b5b9e80763b18e3b802e6c590eb5ea90f3465e2007f65cece225b`（未变）
  - `lib/host/api/routes/handlers.js` `056c5eb0620be9460448c3c73793f0cca595a174b8a7c641f08ee4162d69fb23`（未变）
  - `lib/host/api/server.js` `131302ef5f514d8a7a1f05f3b1ded2ba46efab090088305c83027ad5d665c48d`（未变）
  - `native/dist/darwin-arm64/dsh-commander-shell` `ad975b38…`（未变）
  - **Host 源码无改动，只有 Client 两个已存在的 bundle 改变**。

## 3. 安装核对（desktop profile）

- 备份（0.5.2 安装）：`/tmp/dsh-commander-before-0.5.3-20261225-100829/`（`dsh-commander` 包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: applied`（`changed:true`，pnpm 移除 0.5.2）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.3/dsh-commander-0.5.3-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.3`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`, pnpm exit 0）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.3`，无 `scripts.prepare`。
  - desktop `package.json` 的 `dependencies["dsh-commander"]` = `https://github.com/xx529/dsh-commander/releases/download/v0.5.3/dsh-commander-0.5.3-release.tgz`。
  - `pnpm-lock.yaml`：specifier / version 指向 v0.5.3 tarball；`resolution.integrity = sha512-gBdlrpMOPIkEUove3tqTqN8NfLbUw/uBPxRomMo0Hk9+urttN1PTR+op6y15UhASLyL4nkitOPKzJunG7Wv5Pg==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt` / `pnpm-lock-excerpt.txt`）。
  - 安装副本 SHA 与仓库构建一致：`lib/client.js` `7eaf23fe…`、`lib/window.js` `e8032811…`、`lib/host/index.js` `365384eb…`、native `ad975b38…`。
- **未重启**：DSH 主进程 pid **5668** 启动时间仍 `Fri Dec 25 01:21:46 2026`（子进程 5715 亦未变，`evidence/process-state.txt`）；本轮安装后未自动重启，未做 live 人工验收。

## 4. 是否需要硬刷新 / 重启

- 本轮只改 **Client**（现有 `lib/client.js` 与 `lib/window.js`，无 Host 改动、无新增 lib 文件）；按仓库 `AGENTS.md`「只动已有 client 文件 → 用户硬刷新即可」。
- 但 `plugin_manager install_bundle` 的通用返回是 **`application: restart-required`**（`unmanaged-plugin`）。建议：**先硬刷新页面（⌘R）**；若角标 hover 仍弹出旧提示，再**完全退出并重新打开 DSH**（⌘Q）。无需重装。
- 刷新/重启后验收：待验收卡右上角 verdict 角标（证据 n/n、缺 N 项、部分交付、无验收项）hover/focus 不再出现任何提示框；`aria-label` 只读「验收结论：证据 5/5」等简洁文案；点击角标/整卡仍开详情；底部关键词（已无 tooltip）点击定位高亮、Enter/Space、Esc 均不变；旧记录无关键词、待报卡只留「待报」徽标。

## 5. 未验证项 / 风险

- **未做安装后 live 人工验收**：没有重启/刷新用户的 DSH；上述验收由用户执行。
- 仅 Client 改动；Host 接口、数据与 0.5.2 完全一致，无需数据迁移。
- `ConclusionVerdictKey/Tone/Icon` 中的 `'pending'` 相关类型/样式（自 0.5.1 起已无调用方）与 locale 的 `verdict.pending*` 键本轮未删除（不属 tooltip 代码，避免扩大改动面）；它们不会渲染。
- 屏幕阅读器仍可读 `aria-label` 的「验收结论：{label}」，但不再朗读已删除的 evidence 口径说明（原 tooltip 文案）。
- 原型 `C-tooltip.png` 已删除；当前截图 22 张 + 3 张对照。历史 0.5.2 的验证报告仍记录当时保留该图（不改写既有结论）。

## 6. 结论关键词（建议写入 conclusionTags）

```json
[
  {"text":"角标悬停提示已去除","tone":"positive"},
  {"text":"tooltip 文案样式已清理","tone":"neutral"},
  {"text":"点击与键盘交互不变","tone":"positive"},
  {"text":"v0.5.3 已发布并安装","tone":"positive"},
  {"text":"待硬刷新后生效","tone":"warn"}
]
```

## 7. 证据清单（`docs/validation/conclusion-tags-verdict-tip-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-conclusion-tags.log`、`m23-e2e.log`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-conclusion/verification.json`（63/63）、`prototype/task-card-conclusion/README.md`、`docs/architecture/conclusion-tags-contract-patch.md` §9。
