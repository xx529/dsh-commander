# 待验收卡「结论标签」实现、发布与安装验证（v0.5.0 · 2026-12-25）

> 任务：`task_my1lwn15249860`（第 3 轮：按已拍板方案正式实现并发布安装）。
> 用户拍板：「A. 指挥官落库 tone（保留圆点与语义色，推荐）」+「历史数据没有就不显示关键词就行，就按这个方案实现，实现后推送打 tag 安装到当前 profile」。
> 第 3 轮补充批注：**关键词位于发丝分割线之上**（身份区 → 关键词 → 分割线 → 时间脚标），已同步生产与原型。
> 边界：未触碰审批/验收逻辑（无新验收工具、无状态机改动、无新写入口）；未重启用户 DSH；无密钥入库。

## 0. 结论

- **已实现、已发布、已安装**：版本 **0.5.0**（minor：新增用户可见功能 + 纯加法契约，向后兼容；无 DDL/无迁移）。
- 提交：功能 `e438bbf21c12d0b6ca2b0eccd7c7a277dd50fd38`；发布 `241706e38f95ab991e45d7e59cc191761e5e8c84`（`chore: release v0.5.0`）；annotated tag `v0.5.0` 对象 `97f977f72f2f9e220d8bd8ea914005ddb9125d5b` → `241706e…`。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.0>（非 draft / 非 prerelease；三个资产已上传并回下载核对 SHA 一致）。
- 安装：desktop profile 已从 0.4.18 升到 **0.5.0**（remove_bundle → install_bundle v0.5.0 release tarball）；`application: restart-required`。
  **尚未重启 DSH，所以 live 仍加载旧 Host/Client，功能尚未在用户界面生效。** 需要用户**完全退出并重新打开** DSH（⌘Q，不是只关窗口）后再验收；硬刷新不够。

## 1. 实现改动摘要

### Host（`packages/dsh-commander/src/host/`）

| 文件 | 改动 |
|---|---|
| `config.ts` | 新增 `CONCLUSION_TAGS_MAX=5`、`CONCLUSION_TAG_TEXT_MAX=16`。 |
| `schema.ts` | 新增 `ConclusionTone`（positive/neutral/warn/risk）、`ConclusionTag {text,tone}`；`ReportSummary.conclusionTags?`（可选，挂在 reportSummary 内）；`isConclusionTag` + `isReportSummary` 校验 0–5 条 / 1–16 字 / 合法 tone；旧 shape 仍通过。 |
| `tools/index.ts` | `commander_task_report` 入参新增可选 `conclusionTags`（`items: object additionalProperties:true`，与 acceptance 同口径）；`normalizeConclusionTags`：trim / 折叠空白 / 去空 / 去重 / 每条按码点截 16 字 / 取前 5 条 / 未知 tone → neutral；**超限截断、不拒绝报告**；`reportFields` 写入 `reportSummary.conclusionTags`（同轮再次 report 重写整个 summary → 旧标签被清）；`summaryView` 透传；`commander_task_get` 两处 `reportSummary` 输出 schema 加 `conclusionTags`；工具 description 说明 ≤5、tone 四档、仅从本轮报告提炼。 |
| `api/state.ts` | `TaskView` 新增 `conclusionTags?: ConclusionTag[]`、`reportOutcome?: ReportOutcome`；`buildTaskView` 条件投影（快照 `GET /commander/state` 与 SSE `task.updated` 共用，**未新增 SSE 事件**；`reportOutcome` 此前仅 Host 内部用）。 |
| `session/prompt.ts` / `tasks/session-stopped-notice.ts` | 4a 与 report 调用提示补充 conclusionTags 写法（可选、≤5、≤16 字、tone 由指挥官判断、不新增事实、不复述验收计数、没有就省略）。 |

不改：`dispatch/service.ts`（`reportSummary` 既有的「下一轮归档进 `acceptanceHistory[].reportSummary` 并清空当前」生命周期自动带上 conclusionTags）、`state-machine.ts`、审批/验收路由、`reportOutcome` 门控逻辑。

`commander_task_get` 带 `conclusionTags` 的返回经真实 `@deepseek-ai/dsh-tools` 的 `defineTool` + `validateJsonSchemaValue` 校验通过（`tests/unit/tool-output-schema.test.ts`）。

### Client（`packages/dsh-commander/src/client/`）

| 文件 | 改动 |
|---|---|
| `conclusion-tags.ts`（新） | 纯函数：`conclusionTagsOf(task)`（缺字段→[]、slice 5、非法项跳过、非法 tone→neutral）；`conclusionVerdictOf(task)`（verdict 优先级：待报 → 无验收项 → 缺证据 → reportOutcome=partial → 证据 N/N；四档 tone + icon；i18n key/vars）。 |
| `BoardPage.tsx` | 仅 `column.id==='review'` 的详细卡片：① 标题右上角 `button.dshc-concl-verdict[data-tone]`（图标 + 短文案：5/5、缺 N 项、待整理、部分交付、无验收项）；② 底部 `.dshc-concl-kw` + `.dshc-concl-kw-chip`（**全部 ≤5 个直列，无 +N/无收起/无浮层**；旧记录无字段 → 不渲染、无占位）；③ DOM 顺序：身份区 → 依赖条/时间线/block/activity（如有）→ **关键词块** → `.dshc-board-card-foot`（保留 border-top 发丝分隔线）→ 时间/能力/操作区；④ hover/focus 共享 tooltip（`.dshc-concl-tip` role=tooltip，fixed）；⑤ 点词 → `openDrawer(task.id, tag)` 高亮并 `scrollIntoView`；点角标/整卡 → 详情；Esc；`conclusionFocusTag` 传入 TaskModal；滚动/resize 收起 tooltip。 |
| `TaskModal.tsx` | 新增 optional `conclusionFocusTag`；左侧 meta 列新增「结论关键词」区（`detail.reportSummary.conclusionTags`，高亮命中词并在进入时滚动到该区）；timeline report 详情的当前/历史轮次也渲染该轮 `conclusionTags`（经 `buildTaskRounds`）。 |
| `board.ts` | `TaskRoundView.conclusionTags?`，`buildTaskRounds` 从当前 `detail.reportSummary` / `acceptanceHistory[].reportSummary` 取值。 |
| `types.ts` | `ConclusionTone`/`ConclusionTagView`/`ReportSummaryView`；`TaskView.conclusionTags?`/`reportOutcome?`；`TaskAcceptanceRoundView.reportSummary`/`TaskDetailView.reportSummary` 改用 `ReportSummaryView`。 |
| `locales.ts` | 中/英各新增 34 个 `board.conclusion.*` key（verdict 全称/短称、tip、色调名/含义、tagAria/tagTip/groupAria、详情标题/计数）。 |
| `styles.ts` | `.dshc-concl-verdict`（角标，16px 填色徽章 + 9px 字 + 四档色 token）；`.dshc-concl-kw`（flex-wrap，无 border-top/padding-top）；`.dshc-concl-kw-chip`（中性浅底 color-mix 4.8%（亮 4.2% 由 token 自动）、8.5% 内描边、5px 圆角、10.5px/500/15px、padding 2px 7px 2px 6px、`white-space:normal; overflow-wrap:anywhere; max-width:100%` 长词折行）；`.dshc-concl-kw-dot` 5px tone 圆点；risk/warn 文字轻染 34%/24%；`--dshc-concl-tone` 四档映射成功/警示/错误/label-tertiary；详情 `data-highlight=true` 高亮 + pulse keyframes；tooltip；`@container card (max-width:208/185px)` 字号/间距/圆点降档；`@media (max-width:700px)` 与 `(any-pointer:coarse)` 关键词点击高度 ≥24px。**未改动 `.dshc-board-card-foot` 既有 border-top**（即关键词下方那条发丝线）。 |

### 文档 / 原型

- 契约：新增 `docs/architecture/conclusion-tags-contract-patch.md`；`docs/architecture/task-state-machine-final.md` §5.3 / §5.6 加加法说明。
- 原型：`prototype/task-card-conclusion/` 已入库（第 2 轮设计源 + 第 3 轮按批注修订：关键词在分割线上方；重拍 23 张截图 + 3 张对照；`verify.mjs` 55/55）。README 顶部标注「已落地 v0.5.0」，对齐生产实现细节。
- 检索/Changelog：`CHANGELOG.md` 0.5.0 条目；`packages/dsh-commander/package.json` 0.4.18 → 0.5.0。

## 2. 与原型对齐 + 第 3 轮批注

- 版式：C「角标 + 底部关键词」。角标是系统按计数/待报/outcome 派生的 verdict（不替人验收；tooltip 写明「只表示有据，不等于已验收」）；关键词来自指挥官在 report 时落库的 tone/tags。
- 关键词：≤5 全部直列；无 +N/收起/浮层；自然换行；长词 chip 内折行不省略；中性浅底 + 色点 + 轻染；旧记录无字段不显示。
- **分割线位置（第 3 轮补充批注）**：关键词块在卡片主体内、身份区之后、`.dshc-board-card-foot` 之前；footer 保留 `border-top`，关键词块不画 border-top。`tests/client/harness/board-conclusion-tags.mjs` 断言了 DOM 顺序（身份区 precedes 关键词 precedes footer），并用 CSS 断言 footer 仍有 border-top；原型 `verify.mjs` 在无头 Chrome 下用 `getComputedStyle` 断言 `foot border-top=1px` / `kw border-top=0px`。
- 生产 `BoardPage` 的卡片在紧凑密度（compact）与非 review 卡不渲染结论区；数据来源全部是快照（无额外请求）。
- 原型与生产差异（工程化）：生产用 DSH alias token/`color-mix`（暗/亮自动）；tooltip 用 BoardPage 状态 + fixed 节点（而非原型全局 pointerover）；点击关键词通过 `openDrawer(taskId, tag)` + TaskModal `scrollIntoView`（原型用 `scrollIntoView`/`data-highlight`）。

## 3. 测试与构建证据（`evidence/`）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | exit 0 | `evidence/typecheck.log` |
| 全量单测 + 集成 + client 单测 | **1241/1241 pass**（0 fail；新增 10 条：`conclusion-tags.test.ts` 6、report-tool 3、其他加断言） | `evidence/test.log` |
| build（host+client+window） | exit 0；`lib/client.js` 1,149,390 bytes | `evidence/build.log` |
| build:native | exit 0（rust 5 warnings；shell 未变） | `evidence/build-native.log` |
| verify-bundle | ok=true（0 failed；noBundledReact / exportsApply / exportsInject…） | `evidence/verify-bundle.json` |
| 全量 client harness | **PASS**（31 scripts；含新增 `board-conclusion-tags`） | `evidence/harness.log` |
| 新结论标签 harness（jsdom + 真实 `lib/client.js`） | **38/38 checks** | `evidence/board-conclusion-tags.log` |
| m23-e2e（隔离 DSH） | **32/32 PASS**，2 INFO（既有未覆盖/UNVERIFIED） | `evidence/m23-e2e.log` |
| 原型 verify（无头 Chrome） | **55/55** | `prototype/task-card-conclusion/verification.json` |

测试覆盖要点：

- **Host**：`isReportSummary` 旧 shape 仍通过 / 0–5 条 / 每条 1–16 字 / 四档 tone / 拒绝 6 条、17 字、非法 tone；`isTaskRecord` 带与不带新字段都通过；`buildTaskView` 投影 `conclusionTags` + `reportOutcome`，旧记录不带；report tool：trim/折空白/去重/截 16 字/取前 5/非法 tone→neutral；坏标签不拒绝报告；同轮重报无标签 → `reportSummary` 重写并清旧标签；下一轮 dispatch 归档 `acceptanceHistory[].reportSummary.conclusionTags` 且当前清空；`commander_task_get`（当前 + 历史 reportSummary）真实 schema 校验通过；报告后 SSE `task.updated`、GET `/commander/state`、`GET /commander/tasks/:id` 带 `conclusionTags`/`reportOutcome`，未 report 的旧任务不带字段。
- **Client（jsdom + 真实 bundle）**：7 张 review 卡都有角标；非 review 不渲染结论区；5 词全直列（顺序/tone 一致）；6 个输入只渲染前 5；长词完整保留；旧记录无关键词块/无占位，仍有「4/4」角标；无任何 +N/收起/展开更多；角标 tone/text 符合优先级（待报/缺证据/partial/证据齐）；**关键词在身份区之后、`.dshc-board-card-foot` 之前且不是其子节点**，`nextElementSibling` 是 footer；CSS footer border-top 为 1px、kw 无 border-top；hover/focus tooltip 出现/收起；点词 → 详情请求 + 高亮该词 + 5 个详情标签；点角标 → 详情（不高亮）；旧记录详情不出现结论关键词区；stopPropagation 生效。
- **原型**：同样验证 4 档卡宽下 ≤5 全直列/无溢出/长词折行；DOM 顺序与边框；`detail-mode`/`snapshot-mode` 仍只能取证计数/摘要首句（证明需 Host 落库）。

**新增测试文件**：`tests/unit/conclusion-tags.test.ts`、`tests/client/harness/board-conclusion-tags.mjs`。**改动测试**：`tests/unit/report-tool.test.ts`、`tests/unit/tool-output-schema.test.ts`、`tests/integration/shared-session.test.ts`、`tests/integration/m5-continue.test.ts`、`tests/client/board.test.ts`、`tests/client/harness/run-harness.mjs`。

## 4. 版本、提交、Release 与资产

- 版本选择：**0.5.0**（minor）。理由：新增用户可见的结论标签功能 + 快照/工具输出加法字段；旧 Host/旧 Client/旧记录兼容（可选字段）；不是纯修复（0.4.18 已是上一 patch）。`packages/dsh-commander/package.json` 0.4.18 → 0.5.0；`CHANGELOG.md` 加 0.5.0 条目。
- 提交与 tag（已 push origin）：
  - 功能：`e438bbf21c12d0b6ca2b0eccd7c7a277dd50fd38`
  - 发布：`241706e38f95ab991e45d7e59cc191761e5e8c84`（`chore: release v0.5.0`）
  - annotated tag：`v0.5.0`（`97f977f72f2f9e220d8bd8ea914005ddb9125d5b` → `241706e…`）
  - `git ls-remote origin refs/heads/master refs/tags/v0.5.0`（发布时）：master=`241706e…`，tag 一致；验证文档提交后当前 master=`7ad0325`（`evidence/refs.txt`，tag 仍指 `241706e…`）。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.0>（published `2026-12-24T16:27:16Z` = 2026-12-25 00:27 CST；非 draft / 非 prerelease）。
- 资产（`evidence/gh-release-view.json` / `assets-sha256.txt` / `assets-download-sha256.txt`）：

| 资产 | 大小 (bytes) | SHA-256 |
|---|---:|---|
| `dsh-commander-0.5.0-release.tgz` | 3,135,825 | `f29a003c8f46eab7485a57cb47fa2d3f9336bbf8d2b2d5902841161a900563b5` |
| `dsh-commander-shell-darwin-arm64` | 5,799,808 | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe` |

- tarball 构建：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新 `npm pack --ignore-scripts` → `dsh-commander-0.5.0-release.tgz`（110 files；package.json 0.5.0，无 prepare）。raw tarball：3,135,849 bytes，SHA `9f8e2b528f5859e1dfc68e16c9cbc38fbf2579c483a8e3a8dca99dea50bb95ee`（未上传）。
- 回下载：`gh release download v0.5.0`；三个文件 SHA 与本地暂存一致（`evidence/assets-download-sha256.txt`）。
- 构建产物 SHA（仓库构建 = tarball 内 = 安装副本，逐项一致，`evidence/built-sha256.txt` / `install-verify.txt`）：
  - `lib/client.js` `f668713a1fb2b80766746c565cdcd65d1a5048009fa3972e18dbe6665493f893`
  - `lib/window.js` `1e265ba5b1c5dd2008db171cec709ee305d34a972d24ed240e5314c859dc13d3`
  - `lib/host/index.js` `365384ebb99b5b9e80763b18e3b802e6c590eb5ea90f3465e2007f65cece225b`
  - `lib/host/api/routes/handlers.js` `056c5eb0620be9460448c3c73793f0cca595a174b8a7c641f08ee4162d69fb23`
  - `lib/host/api/server.js` `131302ef5f514d8a7a1f05f3b1ded2ba46efab090088305c83027ad5d665c48d`
  - `native/dist/darwin-arm64/dsh-commander-shell` `ad975b38…`（native 与 0.4.18 相同）
  - 注：`host/index.js`、`handlers.js`、`server.js` 未变（没有改它们）；改的是 `lib/host/tools/index.js`、`lib/host/api/state.js`、`config/schema/prompt/...` 等编译产物。

## 5. 安装核对（desktop profile）

- 备份：`/tmp/dsh-commander-before-0.5.0-20261225-002811/`（旧 `dsh-commander` 0.4.18 包 + `profile-package.json` + `profile-pnpm-lock.yaml`）。
- 流程：`plugin_manager remove_bundle target=dsh-commander` → applied（`changed:true`, restart-required）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.0/dsh-commander-0.5.0-release.tgz` → `stage: enable`, `enabled: true`, `version: 0.5.0`, `application: restart-required`（`restartReason: unmanaged-plugin`, warnings `[]`, pnpm exit 0）。（`evidence/plugin-manager-result.txt`）
- 安装后（`evidence/install-verify.txt`）：
  - `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version 0.5.0`，无 `scripts.prepare`。
  - desktop `package.json` 的 `dependencies["dsh-commander"]` = `https://github.com/xx529/dsh-commander/releases/download/v0.5.0/dsh-commander-0.5.0-release.tgz`。
  - `pnpm-lock.yaml` 的 specifier / version 指向 v0.5.0 tarball；`resolution.integrity = sha512-DPnd7f9q7tYsgHRxmCyKkpxCBbafEkDYYQTX1Kk7allxEk5ttuNKdD5TNq+q3A3cVzl6SckBXXIVTLQmWBD74w==`，与本地 tarball 实算的 sha512 一致；无 0.4.18 引用残留（`evidence/pnpm-lock-excerpt.txt`、`evidence/integrity-check.txt`）。
  - 安装副本六个文件 SHA 与仓库构建 / release tarball 内同名文件逐项一致（client/window/host index/handlers/server/native）。
- **未重启**：主进程 pid **59449** 启动时间仍为 `Thu Dec 24 09:26:01 2026`（与安装前一致，`evidence/integrity-check.txt`）；`plugin_manager` 返回 `restart-required`。**live UI 目前仍是旧代码，新版本尚未生效。**
- 回退：重新安装 `/tmp/dsh-commander-before-0.5.0-20261225-002811/` 的旧包 / v0.4.18 release tarball；数据无需迁移（无 DDL）。回退后需手动重启 DSH。

## 6. 重启后验收步骤（需用户手动做；Agent 不重启）

1. **完全退出并重新打开** DeepSeek Harness（⌘Q / 菜单退出，不是只关窗口）；重启后硬刷新一次页面（⌘R）让新 Client bundle 生效。
2. 核对版本：`~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` 的 `version` 应为 `0.5.0`；页面加载的 `lib/client.js` 应含 `.dshc-concl-kw`（`grep -c dshc-concl-kw` > 0 或 DevTools 里看到新样式）。
3. 打开任务看板，**待验收列**：
   - 每张 review 卡标题右上角有结论角标（证据齐显示 `5/5`；缺证据显示 `缺 N 项`；`待报` 显示 `待整理`；outcome=partial 显示 `部分交付`；旧数据按 `无验收项`）。
   - 有 `reportSummary.conclusionTags` 的历史任务（**旧数据原本没有这个字段 → 不显示关键词、也不显示占位**）暂时不会出现关键词；只有**下一次 `commander_task_report` 带 `conclusionTags` 之后**的待验收卡才显示 ≤5 个关键词。
   - 新报告样例验收：让指挥官对某任务调用 `commander_task_report(..., conclusionTags:[{text:'…',tone:'positive'}, …])`（≤5 条、每条 ≤16 字）→ 该卡应立即出现角标 + 底部关键词（SSE `task.updated` 整行，无需刷新）；将窗口/列收窄到 252/220/196/164 px：关键词全部直列、自然换行、不出现 +N/收起/溢出；长词在 chip 内换行不省略；关键词块应在发丝分割线**上方**、时间脚标在分割线**下方**。
   - hover/focus 关键词 → tooltip（词 + 色调含义 + 点击提示）；hover 角标 → verdict 说明（含「不等于已验收」）；点关键词 → 详情打开并滚动/高亮对应「结论关键词」；点角标/整卡 → 详情；Esc 关闭。
   - 亮/暗主题都检查；≤700px 窄屏/触屏关键词点击高度 ≥24px；旧记录（没有 `conclusionTags` 的历史 review 卡）无关键词块、无占位。
4. 如果看板仍显示旧样式：确认是安装的 `0.5.0`、确认**完全退出重开**（不是仅刷新），并检查 DSH 主进程 PID 是否已变（不应仍是 59449）；如仍不对，把截图 + `~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` 版本发回。
5. （可选）对新一轮 `commander_task_report` 之后的 `GET /commander/state` 快照查看 `tasks[].conclusionTags` / `tasks[].reportOutcome`，验证 SSE `task.updated.task` 同字段。

## 7. 未验证项 / 风险

- **未做重启后 live 人工验收**：安装返回 `restart-required`，按约定 Agent 没有重启 DSH；上述 §6 是由用户手动执行的验收步骤，本轮**没有**声称新 UI 已在 live 生效。
- **真实报告是否稳定产出高质量 conclusionTags**未在 live 走查（模型行为）；已通过工具描述/prompt 说明 + 归一化 + 截断兜底；即便指挥官不产标签也只是不显示关键词，不影响状态机/验收。
- tone 由模型判断，可能误标；tone 只在颜色/圆点辅助层，文字与系统 verdict 仍是主体；verdict 不由模型产出（按计数派生）。
- 旧数据无 `conclusionTags`：按用户决定不显示关键词、不回填；只有之后的新报告才有。历史任务要显示需重新 report（会重写摘要）；这是既定行为。
- 长词/5 词在 164 最窄宽可能到 301px 卡高（原型实测）；未添加「收起」等替代交互（按拍板）。如将来要限制高度，另开需求。
- 未做正式 WCAG 对比度审计、未跑 Safari/Firefox、未在 live 物理走查 hover/tooltip/点击（jsdom + Chrome 原型的验证覆盖了逻辑与布局）。
- 本次没有新增审批/验收工具、没改验收状态机；`reportOutcome` 是新暴露给 Client 的既有字段（无新写入口）。
- 0.5.0 安装后需要用户手动重启，重启前 live Host 仍是 0.4.18 的代码；插件管理器 `remove_bundle` + `install_bundle` 已改变了 node_modules 快照，但运行中进程尚未重载。

## 8. 证据文件清单（`docs/validation/conclusion-tags-2026-12-25/evidence/`）

`typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`harness.log`、`board-conclusion-tags.log`、`m23-e2e.log`、`built-sha256.txt`、`refs.txt`、`gh-release-view.json`、`assets-sha256.txt`、`assets-download-sha256.txt`、`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`pnpm-lock-excerpt.txt`、`integrity-check.txt`、`plugin-manager-result.txt`。
另：`prototype/task-card-conclusion/verification.json`（原型 55/55）、`prototype/task-card-conclusion/README.md`（设计与第 3 轮对齐说明）、`docs/architecture/conclusion-tags-contract-patch.md`。
