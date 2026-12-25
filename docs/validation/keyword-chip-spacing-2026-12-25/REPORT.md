# 结论关键词 chip 微调：icon 间距 +2px、positive 文字用 tone 绿（v0.5.10 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 11 轮（当前基线 v0.5.9）。
> 用户原话：「icon 和文本中间可以空多一点，打勾绿色的标签字也要标称对应的颜色」＋截图（risk 红叉浅红字、positive 绿勾灰字、warn 黄三角浅黄字）。
> 范围：仅 Client 样式（`styles.ts`）+ 测试/原型/契约/发布；不改 Host/字段/DDL/状态机/审批/角标；不碰无关 dirty 文件。

## 1. icon ↔ 文字间距 +2px（不靠牺牲换行）

### 1.1 实现：padding 与 icon 负 margin 再平衡

只改 `packages/dsh-commander/src/client/styles.ts` 的 `.dshc-concl-kw-chip` 与 `.dshc-concl-kw-icon`：

| 断点 | chip padding（旧 → 新） | icon margin（旧 → 新） | icon→text gap（旧 → 新） |
|---|---|---|---|
| 默认（>208px） | `2px 7px 2px 6px` → **`2px 5px 2px 8px`** | `2.5px 2px 0 -2px` → **`2.5px 4px 0 -4px`** | 2px → **4px** |
| ≤208px | `2px 6px 2px 5px` → **`2px 4px 2px 7px`** | `2.5px 1px 0 -1.5px` → **`2.5px 3px 0 -3.5px`** | 1px → **3px** |
| ≤185px | `2px 5px 2px 4px` → **`2px 3px 2px 6px`** | `2.5px 1px 0 -2px` → **`2.5px 3px 0 -4px`** | 1px → **3px** |

每一档总水平占位保持完全一致（默认：新 `8−4+10+4+5 = 23` = 旧 `6−2+10+2+7 = 23`）；icon 左边位置不变、文本起点右移 2px、文本可用宽度不变 → **chip 高度、换行行数、≤5 直列、发丝分割线位置均不变**。icon 尺寸/形状/颜色/`aria-hidden`、chip 的 `aria-label`/点击定位/tooltip 规则均不动；≤700px 与粗指针的 `align-items:center; margin-top:0; min-height:24px` 保留。

### 1.2 实测（原型 headless Chrome，v0.5.9 → v0.5.10 同机同数据）

- `iconGap = text.getBoundingClientRect().left − icon.getBoundingClientRect().right`：**旧 2px → 新 4px**（原型 verify 实测断言）。≤208px/≤185px 的 icon→text gap 由 CSS 同步从 1px → 3px（同 +2px）；四档全部通过「28 chips 在界内、无裁切、无横向滚动」断言。
- 四档 5 词高度/行数逐项相同：252 `210.3px · 3 行`、220 `201px · 3 行`、196 `201px · 3 行`、164 `245px · 5 行`；7 张卡四档 heights 数组与 v0.5.9 完全一致：
  - 252 `[187.3, 210.3, 187.3, 210.3, 187.3, 187.3, 187.3]`
  - 220 `[179, 201, 179, 207.3, 179, 179, 207.3]`
  - 196 `[201, 201, 201, 207.3, 179, 179, 207.3]`
  - 164 `[223, 245, 201, 251.3, 179, 223, 229.3]`
- 所有四档：28 个关键词全部直列、全部在界内、无 ellipsis 裁切、`scrollWidth <= clientWidth`、无横向滚动（verify 原断言全过）；长词仍在 chip 内折行；分割线/关键词位置不变。

## 2. positive 标签文字用对应绿色

- 新增（styles.ts:1053）：
  `.dshc-concl-kw-chip[data-tone='positive'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 34%, var(--dsw-alias-label-primary)); }`
- 与 risk 同一轻染机制/34% 强度（warn 24%、risk 34% **原样未改**）；neutral 没有文字色覆写，仍继承 chip `color: var(--dsw-alias-label-secondary)` 保持中性。颜色 token 仍是 `[data-tone]` 上的 `--dshc-concl-tone`（dark/light 各自 success primary），check ICON 颜色不变。
- 原型计算色（headless Chrome 实测）：
  - dark：positive `color(srgb 0.713882 0.89498 0.83851)` ≈ RGB(182,228,214)（G 明显占优；neutral RGB(198,204,215)，warn/risk 仍为各自轻染）；
  - light：positive `color(srgb 0.0858039 0.26251 0.248235)` ≈ RGB(22,67,63)（G>R，G 略>B 的绿色）；neutral 仍 RGB(53,64,82)、warn/risk 各自色。
  - 按令牌值估算文字/背景对比度约 **10.9:1（dark）/10.1:1（light）**（仅按 sRGB 公式估算，未做正式 WCAG 审计）；两张亮/暗对照图可目视确认清晰可读。
- 不改：icon/文字文案、字号/字重、chip 背景/描边、角标、其它位置/TaskModal/timeline（共用同一条 CSS，自动生效）；无新增 locale key。

## 3. 测试与证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测/集成/client 单测 | **1271/1271 pass**（0.5.9 为 1270；+1 样式锁定） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0 | `evidence/build-native.log` |
| verify-bundle | ok=true | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（32 scripts） | `evidence/harness.log` |
| board-conclusion-tags | **71/71**（v0.5.9 为 69；+2 间距/positive 断言） | `evidence/board-conclusion-tags.log` |
| board-round-switch | **50/50** | `evidence/board-round-switch.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有覆盖说明） | `evidence/m23-e2e.log` |
| 原型 task-card-conclusion | **70/70**（v0.5.9 为 65；+5） | `evidence/prototype-conclusion-verification.json` |
| 原型 task-card-round-time | **144/144**（同步新样式后仍全过） | `evidence/prototype-round-time-verification.json` |

- `tests/client/conclusion-tone-icon.test.ts`：新增第 4 条样式锁定（icon gap 4px、旧 2px 移除、三档 padding 再平衡、positive 34% 绿字、risk 34/warn 24 保持、neutral 无覆写 + chip base 仍 `label-secondary`）；原 3 条四 tone icon/共用组件/无 dot 通过。
- `board-conclusion-tags` harness：两条新断言（CSS 间距/padding 再平衡；positive 绿字与 neutral/warn/risk 规则）通过；原 69 条（四 tone 图标/形状/aria/旧记录/TaskModal 同源/无 dot/换行 CSS）全过。
- 原型 verify 新增 5 条：iconGap=4（旧 2 实测）、positive 文字 G 通道占优且 ≠ neutral、neutral 仍非绿色且 warn/risk 各自不同、icon 色与 positive 同 tone 家族、亮色主题 positive 亦为绿色且与暗色值不同；原有高度/行数/无溢出/对比度等 65 条全过。
- **原型截图**：`prototype/task-card-conclusion/shots/` 22 张 + `compare-{dark,light,five-dark}.png` 3 张全部重拍（新间距 + 绿字，暗/亮）；`prototype/task-card-round-time/shots/w{252,220,196,164}.png` 重新生成；`layout.json` 同步。对照图见 `shots/compare-five-dark.png` / `shots/compare-light.png`。
- 契约：`docs/architecture/conclusion-tags-contract-patch.md` §11（间距再平衡算法/positive 颜色/neutral-warn-risk 保持）；原型 README 同步第 11 轮与 70/70；`CHANGELOG.md` 0.5.10。

## 4. 版本、提交、Release 与资产（v0.5.10）

- 版本：**0.5.10**（patch；0.5.9 → 0.5.10）。`packages/dsh-commander/package.json` 已改。
- 提交：
  - 功能 `2c8e55e44078f817e3cdbcd889aca098087971a4`（`fix(board): 关键词 chip 图标间距 +2px，positive 文字用 tone 绿（task_my1lwn15249860）`）
  - 发布 `96a7eceab24d46b9d2016e3b42f01cb0a65fcd60`（`chore: release v0.5.10`）
  - annotated tag `v0.5.10` 对象 `20359bb0d16360b08201bad2c2b3e9f09b44ac40` → `96a7ece…`
  - `git ls-remote origin refs/heads/master refs/tags/v0.5.10*`：master = `96a7ece…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.10>（非 draft / 非 prerelease；published `2026-12-25T10:42:46Z` = 18:42 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.10-release.tgz` | 3,157,197 | `e29bfe22d710a9c9c2dce0117f3601994938c68f57469aabfdd0347cc3ac5291` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：`gh release download v0.5.10` 三文件 SHA 与暂存一致；tarball **113 files**、`package.json` 0.5.10 无 `prepare`；raw tarball 3,157,219 bytes SHA `cfb5aeafc191f26512bcabeb1358647cfb7730a68c1e50c35b5c4b2647b265eb`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：`lib/client.js` **5b30ce5007cd5eb0447fa16b2da9cd617df1093bd6895198a8261a3ae60a04ec**；`lib/window.js` **db05232ee17c8c85017bd301138eaab149f1258fd45716c6bc4eafecc73f17fe**；`lib/host/index.js` `56165126…` / `handlers.js` `ca960a6a…` / `server.js` `131302ef…` 未变（0.5.8 既有 Host 构建）；native `ad975b38…` 未变。
- **本轮只改 Client 样式**（`src/client/styles.ts` + 测试/原型/文档）；无 Host/TS 组件/字段/DDL/状态机/审批改动。

## 5. 安装核对（desktop profile）

- 备份（0.5.9）：`/tmp/dsh-commander-before-0.5.10-20261225-184304/`（包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: restart-required`（changed true；移除 0.5.9）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.10/dsh-commander-0.5.10-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.10`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`；pnpm exit 0 8.7s）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.10`、无 `scripts.prepare`。
  - desktop specifier = `https://github.com/xx529/dsh-commander/releases/download/v0.5.10/dsh-commander-0.5.10-release.tgz`。
  - `pnpm-lock.yaml` version/specifier 指向 v0.5.10；`resolution.integrity = sha512-2+C+XKuqzI/wQgyRRpnVSIgVf2H/N0VjxtFwIbcIzL4jL6FR38bCqxfsh7YCzo/opDGhL02urnvdQPBXXOL3RA==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt`）。
  - 安装副本 SHA 与仓库构建一致：client `5b30ce50…`、window `db05232e…`、host index `56165126…`、native `ad975b38…`。
- **未重启**：DSH 主进程 pid **5668** 启动时间仍 `Fri Dec 25 01:21:46 2026`（子进程 5715 亦未变，`evidence/process-state.txt`）；本轮安装后未自动重启，未做 live 人工验收。

## 6. 是否只需硬刷新 / 需要 ⌘Q

- 本轮**仅 Client 样式改动**（现有 `lib/client.js` / `lib/window.js` 输入，无 Host 改动、无新增入口）→ 重装后**先硬刷新页面（⌘R）**加载新 Client。
- `plugin_manager` 仍通用返回 `restart-required`；若硬刷新后仍看到旧间距/旧灰字，再**完全退出并重新打开 DSH**（⌘Q）。无需重装；未替你重启，未做刷新后 live 人工验收。

## 7. 刷新后验收点 / 未验证项

- 验收：待验收卡每个结论关键词 chip：
  - 圆点已是 tone ICON（v0.5.9）；本轮 icon 与文字空隙更宽（默认 2→4px，窄卡 1→3px）。
  - positive（绿勾）文字应为绿色轻染（dark 浅绿、light 深绿），与勾图标同 `--dshc-concl-tone` 家族；neutral 仍灰字；warn 仍黄、24% 轻染；risk 仍红、34% 轻染。
  - chip 高度/换行/≤5 直列/分割线位置不变；点击关键词仍定位详情高亮；TaskModal/timeline 同款。
- **未验证**：刷新/重启后 live 人工验收（未重启 DSH）；对比度为按原型 token 的估算，未做正式 WCAG 审计；真实 DSH 主题 token 下颜色由 CSS `color-mix` 计算（与原型同公式），但仅原型 Chrome 实测，未在 live 界面截图。其它布局/文案/状态行为未改。
- 未改 Host 契约、状态机、审批、角标、`ConclusionToneIcon.tsx`、BoardPage/TaskModal 的 JSX、locale 或工具提示；未触碰无关 dirty 文件（`docs/research/...`、`prototype/project-dimension/`、`prototype/task-card-round-switch/`、`prototype/task-card-timeline/` 均未纳入提交）。

## 8. 结论关键词建议（供 conclusionTags）

```json
[
  {"text":"图标与文字间距加大","tone":"positive"},
  {"text":"positive 文字变绿","tone":"positive"},
  {"text":"换行与布局保持不变","tone":"neutral"},
  {"text":"v0.5.10 已发布并安装","tone":"positive"},
  {"text":"待硬刷新后生效","tone":"warn"}
]
```

## 9. 证据清单（`docs/validation/keyword-chip-spacing-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-conclusion-tags.log`、`board-round-switch.log`、`m23-e2e.log`、`prototype-conclusion-verification.json`、`prototype-round-time-verification.json`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-conclusion/verification.json`（70/70）、`prototype/task-card-round-time/verification.json`（144/144）、22+3 张和 4 张截图重拍、`docs/architecture/conclusion-tags-contract-patch.md` §11。
