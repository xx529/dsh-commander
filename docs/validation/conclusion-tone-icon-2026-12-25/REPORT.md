# 结论关键词 tone ICON + 无锚点定位单 toast（v0.5.9 · 2026-12-25）

> 任务：`task_my1lwn15249860` 第 10 轮（含用户补充）。原话：「这里每个标签前面的 「点」换成符合当前 tone 的以个 ICON 图标吧」；
> 补充：「这里的提示重复了，保留下面那个吧」（点第 1 轮同屏出现上方说明条 + 下方 toast）。
> 范围：只改 Client 展示（关键词 chip 图标 + 无锚点提示），以及测试、原型、契约、发布；不改 Host/字段/DDL/状态机/审批；不碰无关 dirty 文件。

## 1. 结论关键词 chip：5px 圆点 → 按 tone 的语义 ICON

### 1.1 图标与共用组件

- 新增 [ConclusionToneIcon.tsx](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/ConclusionToneIcon.tsx#L50)（`ConclusionTone` → ReactNode，内联 SVG、10px、`viewBox 0 0 12 12`、`fill=none`、`stroke=currentColor`、描边 1.4、圆角、`aria-hidden` + `focusable=false`、`data-tone`/`data-icon`）：
  - `positive` → **check**：✓ 勾选（已达成/有依据的肯定结论）；
  - `neutral` → **info**：ⓘ 信息 i（事实/范围/限定）；
  - `warn` → **alert**：⚠ 三角 + !（待确认/有前提）；
  - `risk` → **cross**：⊗ 圆 + ×（风险/否定结论）。
- [BoardPage.tsx:2048](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/BoardPage.tsx#L2048) review 卡关键词 chip：`.dshc-concl-kw-dot` span → `<ConclusionToneIcon tone={tag.tone} />`。
- [TaskModal.tsx:595](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/TaskModal.tsx#L595) 的 `ConclusionChips`（当前轮 + timeline 轮次 reportSummary，两处调用同一组件）同样替换，保证详情/timeline 与看板一致。全部关键词显示点只有这两个文件。
- 旧圆点无残留：`src/**` 无 `.dshc-concl-kw-dot`（旧 CSS 规则一并删除）。

### 1.2 尺寸/基线/颜色/换行保持（实测）

- [styles.ts:1049](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/styles.ts#L1049)：`.dshc-concl-kw-icon { flex:none; width:10px; height:10px; margin:2.5px 2px 0 -2px; color: var(--dshc-concl-tone); }`；10.5px/15px 文字行中以 2.5px top 居中。
- tone 颜色沿用既有 `--dshc-concl-tone`（positive 绿 / neutral 灰 / warn 琥珀 / risk 红）由 `data-tone` 决定；无新颜色 token。
- **换行保护**：负左 margin 抵消 10px icon 比 5px 圆点大的增量（外部占位 = 旧 `5px + margin-right 5px`）；窄卡按 `@container`：≤208px 9px（margin 2.5px 1px 0 -1.5px）、≤185px 8.5px（margin 2.5px 1px 0 -2px）；≤700px/粗指针仍 `margin-top:0` + align center + 24px 点击高度。
- 实测（原型 `task-card-conclusion` verify 65/65，旧 63 项全过 + 新 2 项）：252/220/196/164 四档**卡片高度、chip 行数、5 词行数（3/3/3/5）、5 词高度（210.3/201/201/245）、delta（88/67/67/111）逐项与圆点版相同**；全部 28 chips 在界内、无溢出/裁切/横向滚动。文本起点与换行宽度未变。
- chip 结构/位置不变：仍在身份区之后、`.dshc-board-card-foot` 的 border-top 发丝分割线之前；≤5 全部直列（无 +N/收起）；无新增文案（不新增 locale key）。

### 1.3 可访问性 / 旧记录

- 图标 `aria-hidden="true" focusable="false"`（装饰性，不重复朗读）；chip 仍是原生 `<button type="button">`（看板）/静态 `<span>`（详情），`aria-label` 仍为 `board.conclusion.tagAria` = `结论关键词：{text}（{tone}）`，组 aria-label、focus-visible 2px 描边、点击进详情定位高亮、无 hover/focus tooltip（第 5/6 轮）均不变。
- 旧记录无 `conclusionTags`：不渲染关键词块、无 icon、不占位；非 review 卡仍不渲染。详情/timeline 同样无占位。

## 2. 补充修复：无锚点定位只保留下方 toast

- 根因：`round-locate.ts` 的 `target === undefined` 分支同时 `showLocateNote`（上方说明条）与 `showLocateToast`（下方 toast），文案重复。
- 修复（[round-locate.ts:279](/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/round-locate.ts#L279)）：该分支**只**调用 `showLocateToast(doc, '第 N 轮没有可定位的回报锚点（不会伪造回报）')`，不再调用 `showLocateNote`。一次操作只出现 1 条提示，且是下方 toast（`data-role="round-locate-toast"`，底部 22px，role=status aria-live=polite）；不滚动、不伪造回报；返回 `status:'no-anchor'` 不变。
- 其它降级不变、无新堆叠：有回报 → 滚动高亮 + toast「已定位第 N 轮回报」；无回报降级同轮续派 → 滚动高亮 + 说明条 + toast；布局保护/未加载 → 原说明条 + toast；`clearRoundLocateOverlays()` 仍清旧。仅删除 `no-anchor` 一处 note。
- 契约：`docs/architecture/task-card-rounds-contract-patch.md` §5 与 `docs/architecture/conclusion-tags-contract-patch.md` §10。

## 3. 测试与证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | exit 0 | `evidence/typecheck.log` |
| 全量单测/集成/client 单测 | **1270/1270 pass**（0.5.8 为 1267；+3 `conclusion-tone-icon.test.ts`） | `evidence/test.log` |
| build | exit 0 | `evidence/build.log` |
| build:native | exit 0 | `evidence/build-native.log` |
| verify-bundle | ok=true | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（32 scripts） | `evidence/harness.log` |
| board-conclusion-tags | **69/69** | `evidence/board-conclusion-tags.log` |
| board-round-switch | **50/50** | `evidence/board-round-switch.log` |
| m23-e2e | **32/32 PASS**，2 INFO（既有覆盖说明） | `evidence/m23-e2e.log` |
| 原型 task-card-conclusion | **65/65**（+2） | `evidence/prototype-conclusion-verification.json` |
| 原型 task-card-round-time | **144/144** | `evidence/prototype-round-time-verification.json` |

- `tests/client/conclusion-tone-icon.test.ts`（新，3 条）：四 tone → 四个 `data-icon`/不同路径、共用组件 import/使用、两处无 dot 源；CSS 无旧 `.dshc-concl-kw-dot`、icon tone 色/窄卡尺寸规则。
- `tests/client/harness/board-conclusion-tags.mjs`（真实 bundle + jsdom，69/69）：每个 tone 的 svg/data-icon/路径（check/info/alert/cross）、`aria-hidden`/`focusable=false`、`stroke=currentColor`、chip aria-label 含文字+tone；全部 chips 恰 1 icon 且无 `.dshc-concl-kw-dot`、旧 dot CSS 已移除；旧记录无 icon/不占位；TaskModal 详情 5 个图标同源、无 dot、可访问；CSS `flex-wrap` / `overflow-wrap:anywhere` 与窄卡尺寸仍存在；原有 5 词全直列/6→5/长词/无 tooltip/点击/详情测试全保留。
- `tests/client/harness/board-round-switch.mjs`（50/50）：无锚点断言改为 **`notes=0、toasts=1`**，且 toast 文案精确等于「第 4 轮没有可定位的回报锚点（不会伪造回报）」、未增加 scroll；`[data-role="round-locate-note"]` 数量 0。其余降级、布局保护、继续派发/cases 保持通过。
- 原型：
  - `prototype/task-card-conclusion/`：`app.js` 新增 `TONE_ICON`/`toneIcon`，`styles.css` `.rc-kw-dot → .rc-kw-icon`（负 margin 同生产），`verify.mjs` 65/65；**22 张截图 + 3 张对比图全部重拍**（`shots/layout.json` 同步）；README 第 10 轮说明/新组件表/65/65。
  - `prototype/task-card-round-time/`：卡片中的同名 chips 同源更新（positive check / warn alert），verify 144/144，四张 w*.png + order-w252.png 重拍；README 一句补充。
- 截图产物：`prototype/task-card-conclusion/shots/compare-five-dark.png`（四档 5 词对照）、`C-five-w252.png` 等；`docs/validation/conclusion-tone-icon-2026-12-25/` 下本报告 + evidence。

## 4. 版本、提交、Release 与资产（v0.5.9）

- 版本：**0.5.9**（patch；当前基线 0.5.8）。`packages/dsh-commander/package.json` 0.5.8 → 0.5.9。
- 提交：
  - 功能 `31983c16806b52757642798af2e2df1653e4dbe1`（`feat(board): 结论关键词圆点改为按 tone 的 ICON；无锚点定位只保留 toast（task_my1lwn15249860）`）
  - 发布 `47ee3ffdf9c1f30d22c0402b71210289e7195981`（`chore: release v0.5.9`）
  - annotated tag `v0.5.9` 对象 `9231b66b387ecc4f8be1c9fdffda4e84d5dd0a3c` → `47ee3ff…`
  - `git ls-remote origin refs/heads/master refs/tags/v0.5.9*`：master = `47ee3ff…`，tag 一致（`evidence/refs.txt`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.9>（非 draft / 非 prerelease；published `2026-12-25T10:25:52Z` = 18:25 CST）。

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.9-release.tgz` | 3,156,937 | `54737622e63d4c3f981bfbbaf012d58791ed28b5d810eb10130c24a01405f49b` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变） |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（未变） |

- 回下载核对：`gh release download v0.5.9` 三文件 SHA 与暂存一致；tarball **113 files**、`package.json` 0.5.9 无 `prepare`；raw tarball 3,156,964 bytes SHA `4c23ccebaf94ed954c639eb4e5d53784ad1329815617c1e28e35cc1d02f2db14`（未上传）。
- 构建产物 SHA（`evidence/built-sha256.txt`）：`lib/client.js` **eb73b2298d2330902d067a96a31d2ca2f5463d7e862e8fb4fe53b7f8e63375a6**；`lib/window.js` **284eb783c4eb35b9c3efa46c1541bed2249de6f5aee4829de4227ba1b8503702**；`lib/host/index.js` `56165126…` / `handlers.js` `ca960a6a…`（这两项是 0.5.7/0.5.8 既有 Host 改动，本轮未改 Host 源码）/ `server.js` `131302ef…` 未变；native `ad975b38…` 未变。
- **本轮只改 Client**（`BoardPage.tsx`、`TaskModal.tsx`、`round-locate.ts`、`styles.ts`、新增 `ConclusionToneIcon.tsx`）+ 测试/原型/文档；无 Host/字段/DDL/状态机改动。

## 5. 安装核对（desktop profile）

- 备份（0.5.8）：`/tmp/dsh-commander-before-0.5.9-20261225-182607/`（包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `application: restart-required`（changed true；移除 0.5.8）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.9/dsh-commander-0.5.9-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.9`, **`application: restart-required`**（`restartReason: unmanaged-plugin`, warnings `[]`；pnpm exit 0 11.2s）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - desktop `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.9`、无 `scripts.prepare`。
  - desktop specifier = `https://github.com/xx529/dsh-commander/releases/download/v0.5.9/dsh-commander-0.5.9-release.tgz`。
  - `pnpm-lock.yaml` version/specifier 指向 v0.5.9；`resolution.integrity = sha512-+hAYiqowDMyLk7pIEVUvT1cbUq/WHopHB7ptj+mAy9uOsYXBvd99I6VO9x/Pe/WXM+pdvP9tNZja2GmSTMRFpA==`，与本地 tarball 实算 sha512 一致（`evidence/integrity-check.txt`）。
  - 安装副本 SHA 与仓库构建一致：client `eb73b229…`、window `284eb783…`、host index `56165126…`、native `ad975b38…`。
- **未重启**：DSH 主进程 pid **5668** 启动时间仍 `Fri Dec 25 01:21:46 2026`（子进程 5715 亦未变，`evidence/process-state.txt`）；本轮安装后未自动重启，未做 live 人工验收。

## 6. 是否只需硬刷新 / 需要 ⌘Q

- 本轮**仅 Client 改动**（全部在现有 `lib/client.js` / `lib/window.js` 的输入内，无 Host 改动、无新增 lib 入口文件）→ 按仓库约定重装后**先硬刷新页面（⌘R）**加载新 Client。
- `plugin_manager` 仍通用返回 `restart-required`；若硬刷新后图标/提示仍是旧版，再**完全退出并重新打开 DSH**（⌘Q）。无需重装；未替你重启，未做刷新后 live 人工验收。

## 7. 刷新后验收点 / 未验证项

- 验收：待验收卡每个结论关键词 chip 左侧小圆点应变为语义图标：positive ✓、neutral ⓘ、warn ⚠、risk ⊗，颜色随 tone；图标大小与词高/基线对齐，换行/≤5 直列/分割线不变；点击关键词仍进详情定位高亮；详情/timeline 同款；旧记录不显示。
- 点击没有回报且无同轮续派记录的第 N 轮文本：只出现下方 toast「第 N 轮没有可定位的回报锚点（不会伪造回报）」，不再出现上方重复说明条；不滚动不伪造回报。
- **未验证**：刷新/重启后 live 人工验收（本轮未重启 DSH）；界面真实（非原型）的图标像素对齐/主题对比度只由原型无头 Chrome 与源码/harness 验证；`chat` 内其它提示气泡若来自 Host/DSH 而非 round-locate 未涉及（`round-locate.ts` 仅本地 note overlay）。其它降级路径保留说明条+toast（按原逻辑；无新增重复）。
- 未改：Host 契约（`conclusionTags` 结构/上限/存储/SSE 快照）、状态机、审批、角标/verdict、tooltip 规则、其它列；不新增 locale key/DDL。

## 8. 结论关键词建议（供 conclusionTags）

```json
[
  {"text":"圆点换成 tone 语义图标","tone":"positive"},
  {"text":"四档图标对应四种语气","tone":"positive"},
  {"text":"chip 换行与布局不变","tone":"neutral"},
  {"text":"无锚点只保留下方提示","tone":"positive"},
  {"text":"待硬刷新后生效","tone":"warn"}
]
```

## 9. 证据清单（`docs/validation/conclusion-tone-icon-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-conclusion-tags.log`、`board-round-switch.log`、`m23-e2e.log`、`prototype-conclusion-verification.json`、`prototype-round-time-verification.json`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`、`process-state.txt`。
另：`prototype/task-card-conclusion/verification.json`（65/65）、`prototype/task-card-round-time/verification.json`（144/144）、`prototype/task-card-conclusion/shots/` 22+3 张重拍、`prototype/task-card-round-time/shots/` 5 张重拍；`docs/architecture/conclusion-tags-contract-patch.md` §10、`docs/architecture/task-card-rounds-contract-patch.md` §5。
