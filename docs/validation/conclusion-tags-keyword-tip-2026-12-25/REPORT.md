# 去除待验收卡结论关键词悬停提示（v0.5.2 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 5 轮。用户原话：「这个悬停提示没有意义，去除」。
> 现象：鼠标悬停在待验收卡底部结论关键词 chip（例如「其它角标逻辑未改」）上，会弹出 `其它角标逻辑未改 · 中性：事实、范围、限定条件（非褒非贬）（点击查看完整结论）`。
> 范围：只去除关键词 chip 的 hover/focus tooltip 并同步测试、原型、发布安装；不改关键词样式/位置/上限，不改 Host，不碰审批/验收逻辑。

## 0. 根因与修复

- **来源**：v0.5.0 起 `BoardPage.tsx` 给每个 `.dshc-concl-kw-chip` button 挂了 `onMouseEnter/onMouseLeave/onFocus/onBlur`，用 `t('board.conclusion.tagTip', {text, tone, desc: t('board.conclusion.toneDesc.<tone>')})` 组装共享 `.dshc-concl-tip`（fixed，role=tooltip）；`locales.ts` 的 `board.conclusion.tagTip` 内含 `（点击查看完整结论）`，`toneDesc.*` 是四档 tone 含义。原型 `tagChip()` 同样写 `data-tip`，由全局 pointerover/focusin 委托显示 `#tip`。
- **修复**：
  - `packages/dsh-commander/src/client/BoardPage.tsx:1711-1735`：关键词 map 中删除 `tagTip` 变量与 `onMouseEnter/onMouseLeave/onFocus/onBlur` 四个 handler（保留 `onClick` 的 `stopPropagation` + `hideConclusionTip()` + `openDrawer(task.id, tag.text)`）。`aria-label` 保留 `结论关键词：{text}（{tone}）`（无障碍名称，不含 tone 含义/点击提示）；仍是原生 `<button type="button">`；`onClick` 不变 → 点击仍进详情并定位高亮。共享 `.dshc-concl-tip` 与 `showConclusionTip/hideConclusionTip` 保留给 **角标 verdict**（其 `onMouseEnter/onMouseLeave/onFocus/onBlur` 未改，`verdictTip` 文案未改）。
  - `packages/dsh-commander/src/client/locales.ts`：zh/en 各删除不再使用的 5 个 key：`board.conclusion.tagTip` 与 `toneDesc.positive|neutral|warn|risk`；`tone.*`、`tagAria`、`groupAria`、`verdictTip`、`verdict.*` 保留。
  - `BoardPage.tsx:739` 注释改为「verdict 角标的 tooltip（关键词不再有 tooltip）」。
  - **未改**：`styles.ts`、`TaskModal.tsx`（详情里的静态关键词 chip 本来就无 tooltip）、Host `src/host/**`、`reportSummary`/`conclusionTags`/`reportOutcome`、状态机、审批逻辑。
  - 原型：`prototype/task-card-conclusion/app.js:121-131` `tagChip()` 去掉 `data-tip`（及 `toneDesc` 死函数）；`verify.mjs` 改为 hover/focus 关键词不出现 `#tip`、无 `data-tip/title`、aria 不含含义/点击提示，角标 verdict 的 hover 说明仍出现；并新增 Chrome CDP 实测 focus 后 Enter / Space 触发详情 + 高亮。
  - 原型截图：重拍 23 张；`shots/C-tooltip.png` 改为 hover 角标 verdict 的 tooltip（关键词已无提示）；README 更新第 5 轮说明与验证计数。
  - `docs/architecture/conclusion-tags-contract-patch.md` 新增 §8（客户端展示规则；Host 契约不变）；`CHANGELOG.md` 0.5.2 条目；`packages/dsh-commander/package.json` 0.5.1 → 0.5.2。

## 1. 测试与构建证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测 + 集成 + client 单测 | **1241/1241 pass**（0 fail） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0（native 未变） | `evidence/build-native.log` |
| verify-bundle | ok=true（0 failed） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（31 scripts） | `evidence/harness.log` |
| board-conclusion-tags（jsdom + 真实 bundle） | **40/40 checks**（0.5.1 为 38；新增 hover/focus 无 tooltip + 角标 tooltip 保留断言） | `evidence/board-conclusion-tags.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有未覆盖项） | `evidence/m23-e2e.log` |
| 原型 verify（无头 Chrome） | **61/61**（0.5.1 为 55；新增 hover/focus 无 tip、角标 tip 保留、Enter/Space 触发） | `prototype/task-card-conclusion/verification.json` |

**新断言（旧代码会失败）**：
- `hover 关键词 → 不出现 tooltip（无 .dshc-concl-tip）`；
- `键盘 focus 关键词 → 不出现 tooltip，且焦点仍在该 chip 上`；
- `关键词 chip 无 title / data-tip，aria-label 不含 tone 含义或点击提示`；
- `hover 角标 → verdict tooltip 保留（说明验收结论，含证据口径）` / `移出角标 → tooltip 收起`；
- `关键词仍是原生 button 且保留 :focus-visible 可见样式（Enter/Space 原生触发 click）`；
- 原型 Chrome CDP：`键盘 Enter / Space 聚焦关键词可触发详情并高亮该词`（`drawer` + `data-highlight=true` + 定位）。
- 回归保留：点关键词 → 详情请求 + 5 个详情标签 + 高亮该词 + 只发一次请求；从角标进详情不高亮；无标签旧记录无结论区；待报卡只保留待报徽标；无 +N/收起；长词完整；关键词在分割线上方；6 张非待报 review 卡角标仍正常。

## 2. 版本、提交、Release 与资产（v0.5.2 patch）

- 版本：**0.5.2**（patch：只去除关键词 tooltip；无契约/数据变化）。`package.json` 0.5.1 → 0.5.2。
- 提交：
  - 修复 `55fd57201a3e2fb9167a377b9b944562801c735c`（`fix(board): 去除结论关键词的 hover/focus tooltip，保留点击定位与角标说明（task_my1lwn15249860）`）
  - 发布 `2c7ac04e3d3a170f7454d3309cd306e4eed84a0e`（`chore: release v0.5.2`）
  - annotated tag `v0.5.2` 对象 `e923daf6d15b47a6b77584e29316ea49f9050f1e` → `2c7ac04…`
  - 发布时 `git ls-remote origin refs/heads/master refs/tags/v0.5.2*`：master = `2c7ac04…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.2>（非 draft / 非 prerelease；published `2026-12-24T17:17:44Z` = 2026-12-25 01:17 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.2-release.tgz` | 3,135,261 | `e3878d60a4f61c69d1328c215b3b8b2da665d46bb49a205f38631fde784b4ab9` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（同 0.5.1） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（同 0.5.1） |

- 回下载核对：`gh release download v0.5.2` 三个文件 SHA 与本地暂存逐一一致（`evidence/assets-download-sha256.txt` / `assets-sha256.txt`）。
- tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新 pack；110 files，`package.json` 0.5.2 无 prepare。raw tarball 3,135,286 bytes SHA `8d036e9db041149889c19d6557f73c68fa1104051d7913ec3989db59fb5d65c2`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：
  - `lib/client.js` `d2bc4e4d15bb4bf0eb9327a784ffea3e872ae484cf9b9e629bc93ddd68591f01`（0.5.1 为 95e88b39…，本轮变化）
  - `lib/window.js` `6c55a92539d37202ce3a6897b8f1b29aaefabf3b2a6821a17d29d2667d7e994c`（0.5.1 为 600ac762…，本轮变化）
  - `lib/host/index.js` `365384ebb99b5b9e80763b18e3b802e6c590eb5ea90f3465e2007f65cece225b`（未变）
  - `lib/host/api/routes/handlers.js` `056c5eb0620be9460448c3c73793f0cca595a174b8a7c641f08ee4162d69fb23`（未变）
  - `lib/host/api/server.js` `131302ef5f514d8a7a1f05f3b1ded2ba46efab090088305c83027ad5d665c48d`（未变）
  - `native/dist/darwin-arm64/dsh-commander-shell` `ad975b38…`（未变）
  - **Host 源码无改动，只有 Client 两个已存在的 bundle 改变**。

## 3. 安装核对（desktop profile）

- 备份（0.5.1 安装）：`/tmp/dsh-commander-before-0.5.2-20261225-011801/`（`dsh-commander` 包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: applied`（`changed:true`，pnpm 移除 0.5.1）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.2/dsh-commander-0.5.2-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.2`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`, pnpm exit 0）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.2`，无 `scripts.prepare`。
  - desktop `package.json` 的 `dependencies["dsh-commander"]` = `https://github.com/xx529/dsh-commander/releases/download/v0.5.2/dsh-commander-0.5.2-release.tgz`。
  - `pnpm-lock.yaml`：specifier / version 指向 v0.5.2 tarball；`resolution.integrity = sha512-VWlq9anBQQoguS+o02ly5mz6+xe8VxuakxBYGo/iLqLALzGSVuAhxuAGeANcwC9QxoMYMjQ4y5o5vgfri5K3fw==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt` / `pnpm-lock-excerpt.txt`）。
  - 安装副本 SHA 与仓库构建一致：`lib/client.js` `d2bc4e4d…`、`lib/window.js` `6c55a925…`、`lib/host/index.js` `365384eb…`、native `ad975b38…`。
- **未重启**：DSH 主进程 pid **97207** 启动时间仍 `Fri Dec 25 01:05:21 2026`（子进程 97256 亦未变，`evidence/process-state.txt`）；本轮安装后未自动重启，未做 live 人工验收。

## 4. 是否需要硬刷新 / 重启

- 本轮只改 **Client**（现有 `lib/client.js` 与 `lib/window.js`，无 Host 改动、无新增 lib 文件）；按仓库 `AGENTS.md`「只动已有 client 文件 → 用户硬刷新即可」。
- 但 `plugin_manager install_bundle` 的通用返回是 **`application: restart-required`**（`unmanaged-plugin`）。建议：**先硬刷新页面（⌘R）**；若关键词 hover 仍弹出旧 tooltip，再**完全退出并重新打开 DSH**（⌘Q）。无需重装。
- 刷新/重启后验收：待验收卡底部关键词 chip hover/focus 不再出现任何提示框（无 tone 含义 / 无「点击查看完整结论」）；点击关键词仍打开详情并滚动高亮该词；Tab 聚焦有 outline，Enter/Space 仍可触发详情定位；hover 角标仍显示 verdict 说明 tooltip；其它角标/关键词/旧记录行为不变。

## 5. 未验证项 / 风险

- **未做安装后 live 人工验收**：没有重启/刷新用户的 DSH；上述验收由用户执行。
- 仅 Client 改动；Host 接口、数据与 0.5.1 完全一致，无需数据迁移。
- 详情 TaskModal 的静态关键词 chip 原本就没有 tooltip（本轮未改）；其 `aria-label` 仍含 tone 名称（无障碍名称，不是可见提示）。
- `board.conclusion.tone.*` / `tagAria` 仍被 aria-label 使用；已删除仅被旧 tooltip 使用的 `tagTip` / `toneDesc.*`。原型 `toneDesc` 死函数同步删除。
- 浏览器原生 button 的 Enter/Space 行为已在原型 Chrome 实测（CDP）；生产 harness 在 jsdom 中验证原生 button + `:focus-visible` 样式 + 点击路径（jsdom 不实现键盘默认激活）。

## 6. 结论关键词（建议写入 conclusionTags）

```json
[
  {"text":"关键词悬停提示已去除","tone":"positive"},
  {"text":"点击仍定位并高亮","tone":"positive"},
  {"text":"角标悬停说明保留","tone":"neutral"},
  {"text":"v0.5.2 已发布并安装","tone":"positive"},
  {"text":"待硬刷新后生效","tone":"warn"}
]
```

## 7. 证据清单（`docs/validation/conclusion-tags-keyword-tip-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-conclusion-tags.log`、`m23-e2e.log`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-conclusion/verification.json`（61/61）、`prototype/task-card-conclusion/README.md`、`prototype/task-card-conclusion/shots/C-tooltip.png`（角标 verdict 提示保留）、`docs/architecture/conclusion-tags-contract-patch.md` §8。
