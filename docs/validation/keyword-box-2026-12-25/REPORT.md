# 待验收卡结论关键词区外围框（v0.5.11 · 2026-12-25）

> 任务：`task_my2uho8p926605`（`task_my1lwn15249860` 同会话第 13 轮）。用户：「先记录一个任务板的优化 1. 关键词这部分也根旁边那种一张外围有个框包起来的效果，这样任务卡的结构就比较统一了」；后「task_my2uho8p926605 这个任务可以开始了」。
> 范围：仅 Client 展示层（BoardPage 的类名 + styles.ts 的框样式）及测试/原型/契约/发布；不改 Host/数据/状态机/审批；不碰无关 dirty 文件。

## 1. 实现

### 1.1 外框（仅看板 review 关键词组，同一容器，不新增内层）

- [BoardPage.tsx:2028](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/BoardPage.tsx#L2028)：`div.dshc-concl-kw`（`role="group"`、`aria-label=board.conclusion.groupAria`）的 className 改成 `dshc-concl-kw dshc-concl-kw--board`。**没有新增 wrapper/节点**；关键词仍在该容器内，容器仍是 `.dshc-board-card-foot` 的前一个兄弟（紧随其后是脚注/发丝分割线）。
- [styles.ts:1032](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/styles.ts#L1032) 新增 `.dshc-concl-kw--board`（样式向 `.dshc-activity` 的运行中工具框看齐，同样 7px 圆角、1px 描边、浅底）：
  - `padding: 4px 7px; border-radius: 7px;`
  - `border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 10%, var(--dsw-alias-border-l1));`
  - `background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-layer-1));`
  - 无额外 margin（沿用卡片的 flex column `gap:5px`）；不新增颜色 token、不新增 locale key。
- 作用域：仅 `--board`（看板 review 卡）。基础 `.dshc-concl-kw` 仍是原来的 `display:flex; flex-wrap:wrap; gap:4px 5px; min-width:0`（无 border/background）；`TaskModal` 的 `ConclusionChips`（当前轮 + timeline reportSummary）仍是 `dshc-concl-kw--detail`，**不加框**（加框只在 BoardPage，模态/详情代码未动）。
- 位置不变：关键词块仍在身份区之后、`.dshc-board-card-foot` 的 1px `border-top` 发丝分割线之前；外框是独立四边 1px，footer 自己的 `border-top` 仍保留。
- 旧记录/无字段：BoardPage 仍是 `conclusionTags.length === 0 ? null : ...` → 不渲染关键词块，**无空框/无占位**；原型 `.rc-kw--empty` 不套 `--board`。
- 不变：≤5 全部直列、flex-wrap 自然换行、长词 chip 内 `overflow-wrap:anywhere`、tone ICON（check/info/alert/cross）、positive/risk 34% & warn 24% 文字轻染、neutral 中性、icon→text 4px（窄卡 3px）、chip padding/负 margin、`role=group`/`aria-label`、点击定位、无 tooltip、脚注字段顺序。

### 1.2 加框后的自然换行（高度变化，已重测）

外框 `padding 7px` + 两侧 `border 1px` 占宽 16px，部分卡因此多 1 行（属正常自然换行，仍全部在界内、无裁切、无横向滚动）：

| 卡（关键词数） | 252 宽 | 220 宽 | 196 宽 | 164 宽 |
|---|---|---|---|---|
| us-east 核实（4 词） | 197.3px · 2 行（旧 187.3） | 211px · 3 行（旧 179） | 211px · 3 行（旧 201） | 233px · 4 行（旧 223） |
| v0.4.18 发布安装（5 词） | 220.3px · 3 行（旧 210.3） | 211px · 3 行（旧 201） | 233px · 4 行（旧 201 · 3 行） | 255px · 5 行（旧 245） |
| Qwen Demo（3 词） | 197.3px · 2 行 | 211px · 3 行 | 211px · 3 行 | 211px · 3 行 |
| 边界·长词 5 词（`synthetic-long`） | 266.3px · 5 行（旧 256） | — | — | 311px · 5 行（旧 301；4 个 chip 内部折 2 行） |

- 原型 verify：四档 7 张卡 `heights` 与 `rowCounts` 实测一致（254? 见 `verification.json`）；28 chips 全在界内、无 `scrollWidth>clientWidth`、无横向滚动、长词仍折行。`kwH` 252 4 词 = **52px**（旧 42，+10）；164 长词 311px 卡、块 172px。
- 这是新增外框的预期代价：**不改变 chip 的 ICON/文字/间距/字号**；仅外框占宽导致自然换行与卡高增加。README 的高度预算表/旧 "无边框" 断言已按第 12 轮更新（脚注分割线与外框是两个不同的边）。

## 2. 测试与证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测/集成/client 单测 | **1272/1272 pass**（0.5.10 为 1271；+1 外框） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0 | `evidence/build-native.log` |
| verify-bundle | ok=true | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（32 scripts） | `evidence/harness.log` |
| board-conclusion-tags | **77/77**（0.5.10 为 71；+6 外框断言） | `evidence/board-conclusion-tags.log` |
| board-round-switch | **50/50** | `evidence/board-round-switch.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有覆盖说明） | `evidence/m23-e2e.log` |
| 原型 task-card-conclusion | **73/73**（0.5.10 为 70；+3 外框/无空框/边框断言） | `evidence/prototype-conclusion-verification.json` |
| 原型 task-card-round-time | **144/144**（本轮未改，沿用通过的验证文件） | `evidence/prototype-round-time-verification.json` |

- `tests/client/conclusion-tone-icon.test.ts` 第 5 条：BoardPage 使用 `dshc-concl-kw dshc-concl-kw--board`；TaskModal 不出现 `--board`；精确锁定 --board CSS（padding/radius/border/background）、基础规则无边框/背景、空 conclusionTags 不渲染条件。
- `board-conclusion-tags` harness 新增外框断言：5 个非空关键词容器都带 `--board` 且就是原 `role=group` 容器（未新增内层）；外框 CSS token（radius 7、四边 1px、3%/10% 混色、padding 4px 7px、无 margin）；基础 `.dshc-concl-kw` 仍 flex-wrap 无 border/background；外框紧邻 footer 前、能力计数（若存在）不在框内；`t-legacy`/`t-pending`/非 review 无框、无 `.dshc-concl-kw--empty` 占位；TaskModal 详情无 `--board`。原 71 条（icons/positive 绿字/间距/换行/无 tooltip/点击）全过。
- 原型 `verify`：真实 Chrome 检查 `kwBoxed=true`、四边 border 1px solid、radius 7px、padding `4px 7px`、`backgroundColor` 非透明、`marginTop=0px`、7 张有词卡都有 `.rc-kw--board`、仍 `role=group` 且 aria 含结论关键词、仍紧邻 footer、`kwBeforeFoot`/`kwInFoot=false`；边界页 `pendBox=false`/`legacyBox=false`（待报、旧记录无空框）；仍无溢出/裁切。原 70 条全过。
- 截图：`prototype/task-card-conclusion/shots/` **22 张 + 3 张对比图（compare-dark/light/five-dark）重拍**（含外框）；`layout.json` 同步。暗/亮 theme 均出现同样外框。
- 文档：`docs/architecture/conclusion-tags-contract-patch.md` §12；原型 README 第 12 轮（新高度表/框规格/边框断言）；`CHANGELOG.md` 0.5.11。

## 3. 版本、提交、Release 与资产（v0.5.11）

- 版本：**0.5.11**（patch；0.5.10 → 0.5.11）。`packages/dsh-commander/package.json` 0.5.11。
- 提交：
  - 功能 `21227aa0b0adb3efa2f58f6c94c5321a240b84de`（`feat(board): 待验收卡结论关键词区加外围框（task_my2uho8p926605）`）
  - 发布 `91882d9c948508e005183158a2eba7ef611f22c9`（`chore: release v0.5.11`）
  - annotated tag `v0.5.11` 对象 `9c6a9c91c88b927d0c386d8c5500ab56afa4807e` → `91882d9…`
  - `git ls-remote origin refs/heads/master refs/tags/v0.5.11*`：master = `91882d9…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.11>（非 draft / 非 prerelease；published `2026-12-25T11:05:19Z` = 19:05 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.11-release.tgz` | 3,157,509 | `3a2203238f5a8f812b9fac0244c1843fe831c5dad66b03483b926e1147425c62` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：`gh release download v0.5.11` 三文件 SHA 与暂存一致；tarball **113 files**、`package.json` 0.5.11 无 `prepare`；raw tarball 3,157,531 bytes SHA `8b90e6a13ac49cf6c777531409c4643da014d51ac9f1e5a179363137c41adc91`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：`lib/client.js` **fec2e6f6dd271a0d0fc4480a2940ad996eb3df5456c0a0363102be88eb32fb7e**；`lib/window.js` **224d8fc75fe56158f374d84a11cb591243f160356f4887d153f2085b51b3f306**；`lib/host/index.js` `56165126…` / `handlers.js` `ca960a6a…` / `server.js` `131302ef…` 未变；native `ad975b38…` 未变。
- **本轮改 Client（`BoardPage.tsx` 类名 + `styles.ts` 外框）**，无 Host/字段/DDL/状态机/审批改动。

## 4. 安装核对（desktop profile）

- 备份（0.5.10）：`/tmp/dsh-commander-before-0.5.11-20261225-190539/`（包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → **application `applied`**（changed true；移除 0.5.10；当时 DSH 已在 18:50 由用户重启，pid 1265/1316）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.11/dsh-commander-0.5.11-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.11`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`；pnpm exit 0 11.8s）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.11`、无 `scripts.prepare`。
  - desktop specifier = `https://github.com/xx529/dsh-commander/releases/download/v0.5.11/dsh-commander-0.5.11-release.tgz`。
  - `pnpm-lock.yaml` version/specifier 指向 v0.5.11；`resolution.integrity = sha512-7c1kEtvTsfgvoexDC9Ta6cRy19EzimSFtFDf4uE+1u63JGxPW9vkJ9yJfEmxWmosF86G4DbJrOeMA9ukhzNIxg==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt`）。
  - 安装副本 SHA 与仓库构建一致：client `fec2e6f6…`、window `224d8fc7…`、host index `56165126…`、native `ad975b38…`。
- **本轮安装后未自动重启**：DSH 主进程 pid **1265**（启动 `Fri Dec 25 18:50:33 2026`，子进程 1316 启动 18:50:37；这是本轮开始前用户自己的重启，不是我们触发）安装前后未变化（`evidence/process-state.txt`）；未做 live 人工验收。

## 5. 是否只需硬刷新 / 需要 ⌘Q

- 本轮**仅 Client 改动**（现有 `lib/client.js` / `lib/window.js` 输入；`BoardPage.tsx` 类名 + `styles.ts` 规则；无 Host 改动、无新增入口）→ 重装后**先硬刷新页面（⌘R）**加载新 Client。
- `install_bundle` 仍通用返回 `restart-required`；若硬刷新后还看不到外围框，再**完全退出并重新打开 DSH**（⌘Q）。无需重装；未替你重启，未做刷新后 live 人工验收。

## 6. 刷新后验收点 / 未验证项

- 验收：待验收卡（review）有结论关键词时，关键词组外出现一个圆角 7px、四边 1px 浅描边、浅底的外围框（与运行中卡的工具框同一规格/风格），内 `padding 4px 7px`；关键词仍在框内全部直列、自然换行、≤5；chip 的 ICON/文字色/间距和点击行为不变；外框仍在发丝分割线上方；脚注照常。旧记录/待报卡无关键词时没有空框；TaskModal 详情不出现此框。
- **未验证**：刷新/重启后 live 人工验收（未重启 DSH，安装后 pid 未变）；真实 DSH 主题 token 下的最终观感只由原型（token 取自生产）和 CSS 断言验证；未跑正式视觉对比度审计。外框占宽导致部分卡多 1 行（已记录 196 5 词 3→4 行、164 若干卡 +1 行）；没有溢出/裁切。
- 未改：Host 契约/字段/DDL、状态机、审批、结论角标、ICON/文字轻染/间距、tooltip 规则、详情/timeline；未触碰无关 dirty 文件。

## 7. 结论关键词建议（供 conclusionTags）

```json
[
  {"text":"关键词区有了外围框","tone":"positive"},
  {"text":"与运行中工具框同规格","tone":"positive"},
  {"text":"仅看板卡加框详情不变","tone":"neutral"},
  {"text":"v0.5.11 已发布并安装","tone":"positive"},
  {"text":"待硬刷新后生效","tone":"warn"}
]
```

## 8. 证据清单（`docs/validation/keyword-box-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-conclusion-tags.log`、`board-round-switch.log`、`m23-e2e.log`、`prototype-conclusion-verification.json`、`prototype-round-time-verification.json`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-conclusion/verification.json`（73/73）、22+3 张截图重拍、`prototype/task-card-conclusion/shots/layout.json`、`docs/architecture/conclusion-tags-contract-patch.md` §12。
