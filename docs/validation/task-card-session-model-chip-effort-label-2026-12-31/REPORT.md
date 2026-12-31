# 任务卡「会话模型 + 思考强度」chip 第 2 轮：思考强度文案与输入框模型选择器统一（v0.5.59）

- 日期：2026-12-31（Asia/Shanghai）
- 任务卡：`task_myb1xh8o432ea8` · 第 2 轮
- 用户反馈：「思考强度要跟图2 统一」；图 1 任务卡 chip 显示 `deepseek-flash · 高`，图 2 DSH 输入框模型选择器显示 `deepseek-flash High`。要求 chip 与浮窗「思考强度」统一为模型选择器的口径。
- 基线：`5b2eff2`（v0.5.58 发布文档）／`cc4aafa`（v0.5.58 实现）；本机 DSH desktop runtime 0.3.0-rc.5
- 性质：文案口径修复 + 单测/harness 更新 + 发版（v0.5.59）+ desktop profile 安装（`restart-required`，**未自动重启**）

## 0. 结论先行

1. **按 DSH 0.3.0-rc.5 输入框模型选择器真实实现统一**（`/tmp/dsh-asar` 来自本机 app.asar 只读解包，原文摘录见 `evidence/dsh-selector-source.txt`）：
   - `ModelSelect.tsx:155-163`：`effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort`；`effortLabel = reasoning.efforts.find(level => level.id === effectiveEffort)?.name ?? effectiveEffort`；仅当 `effectiveEffort === undefined` 时用 `t('effort.providerDefault')`。
   - **effort 名称由 provider 在自己模型目录里给出，不随界面语言本地化**：DeepSeek adapter `dsh-llm-deepseek/src/model-info.ts:13-41` 是 `Off / Low / High / Max`；pi-ai adapter `dsh-llm-pi-ai/src/adapter.ts:251` 用 `` `${level.charAt(0).toUpperCase()}${level.slice(1)}` `` 把 level 首字母大写，level 全集是 `off / minimal / low / medium / high / xhigh / max`（`@earendil-works/pi-ai/dist/models.js:716`），即 `Off / Minimal / Low / Medium / High / Xhigh / Max`。
   - **中文界面同样显示英文 `High`**：`locales.ts` 的 zh / en 两份字典只有一个 `effort.providerDefault` key，值都为字面量 `Default`（zh `:27`、en `:57`）；其余 effort 名称直接来自 catalog，不经过 `t()`。
   - **缺省**：选择器 `effectiveEffort = selection.reasoningEffort ?? reasoning.defaultEffort`，若模型目录声明了 `defaultEffort` 就显示该档位的 `name`（如 `High`）；若 `effectiveEffort` 仍为空则显示字面量 **`Default`**（zh/en 都一样）。**未知 id**：`efforts.find(id)?.name ?? effectiveEffort` → 原样显示 id（不猜、不大写改写）。
2. **实现同口径**：
   - Host `TaskSessionModel` 新增 additive `reasoningEffortLabel?: string`。通过 `ctx.llm.resolveModelInfo(provider, model)`（与模型选择器 catalog 同一份 adapter 元数据）取得 `reasoning.efforts[].name` 与 `defaultEffort`，按 `ModelSelect.tsx:155-163` 的同一公式解析：显式 effort → `efforts.find(id)?.name ?? id`；未带 effort → `defaultEffort` 的 name；无 defaultEffort → `'Default'`。带内存缓存（30s）/同 route in-flight 去重 / 1s 超时；失败或缺失静默回退。
   - Client `reasoningEffortLabel()` 优先用 Host 的 `reasoningEffortLabel`；没有（旧 Host 或元数据不可用）时按同一命名规则兜底：`off/minimal/low/medium/high/xhigh/max → Off/Minimal/Low/Medium/High/Xhigh/Max`；缺省 → 字面量 `Default`；未知 id → 原样。**中文界面不再本地化**，删除了 8×2 个中文档位文案 key。
   - chip、浮窗「思考强度」值、aria-label 中强度文案全部走同一个 `reasoningEffortLabel()`，三处同步。
3. **最终文案**：中文/English 都显示 `deepseek-flash · High`；浮窗 `思考强度 High` / `Reasoning High`；缺省 `deepseek-flash · Default`；未知 `deepseek-flash · custom-tier`（原样）。`高/低/中/最大/关闭/默认` 等本地化档位名不再出现。
4. **验证**：typecheck PASS；全量单测/集成/client **1538/1538 PASS**；build PASS；verify-bundle `ok:true`；`board-session-model.mjs` **49/49**（新增全档位/缺省/Host 标签优先断言 + 新截图）；`board-metric-tooltip.mjs` 105/105 回归；全量 client harness 50 脚本 PASS。
5. **发布/安装**：v0.5.59，Release 资产与 desktop profile 安装核对见 `docs/validation/release-v0.5.59-2026-12-31/REPORT.md`；安装返回 `restart-required` → **需用户手动完全退出并重开 DSH**（未重启）。

## 1. 模型选择器文案口径（实读证据）

| 项 | 真实实现 | 位置 |
|---|---|---|
| 当前档位 | `effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort` | `@deepseek-ai/dsh-client-ui-model-selection/src/client/ModelSelect.tsx:155` |
| 展示名 | `reasoning.efforts.find(level => level.id === effectiveEffort)?.name ?? effectiveEffort` | 同文件 `:156-163` |
| 无有效档位 | `t('effort.providerDefault')`；zh / en 字典都是 `Default` | 同文件 `:160`；`src/client/locales.ts:27`（zh）、`:57`（en） |
| 触发按钮可见文案 | `<span className={css.triggerEffort}>{effortLabel}</span>`（与模型名同排，独立 span；截图即 `deepseek-flash High`） | 同文件 `:544`；`triggerLabel = modelLabel · effortLabel` 于 `:464` |
| 无障碍 aria | `trigger.ariaEffort`：zh `选择模型，当前 {model}，推理等级 {effort}` / en `Select model, current {model}, reasoning effort {effort}` | `locales.ts:20/50`；`ModelSelect.tsx:471` |
| 选择器当前模型 | `projected.next ?? defaultSelection` | `src/client/directory.ts:173,191` |
| DeepSeek 档位名 | `Off / Low / High / Max`（另 off-only 模型只给 `Off`） | `@deepseek-ai/dsh-llm-deepseek/src/model-info.ts:13-41` |
| pi-ai 档位名 | 取 level 首字母大写：`Off / Minimal / Low / Medium / High / Xhigh / Max` | `@deepseek-ai/dsh-llm-pi-ai/src/adapter.ts:243-255`；level 全集 `@earendil-works/pi-ai/dist/models.js:716` |
| 模型元数据接口 | `resolveModelInfo → LlmResolvedModelInfo.reasoning = { efforts: {id,name}[], defaultEffort? }` | `@deepseek-ai/dsh-llm/src/types.ts:416-434` |

**实读结论**：
- 是否随语言变化？**否**。`name` 由 provider catalog 提供（adapter 字面量），中英文选择器都显示 `High`；唯一走 i18n 的是「无档位」兜底 `Default`，而 zh/en 字典的值恰好相同 `Default`。
- 缺省怎么显示？`selection.reasoningEffort` 缺省时，选择器先回退 `reasoning.defaultEffort` 对应的 `name`（如 DeepSeek 默认 `High`）；若 `defaultEffort` 也没有（或模型不提供 reasoning 元数据），才显示 `Default`。
- 未知怎么显示？`find(id)` 找不到时回退原 id（**原样**），不会本地化/改写大小写。
- 实际存在的 id 全集：`off / minimal / low / medium / high / xhigh / max`（DeepSeek 只用其中 `off/low/high/max`；真实投影缓存中出现的都是 `high` / `low` / 缺省）。

## 2. 改动点

**Host（additive，旧 Host 无该字段自动降级）**
- `packages/dsh-commander/src/host/query/session-model.ts`
  - `TaskSessionModel.reasoningEffortLabel?: string`（新增）。
  - 新增 `LlmReasoningInfo`、`reasoningFromModelInfo()`、`effortLabelFromReasoning()`：按 `ModelSelect.tsx:155-163` 同公式解析展示名（显式 → `efforts.find(id)?.name ?? id`；缺省 → `defaultEffort` 的 name；无 defaultEffort → `'Default'`；无 reasoning 元数据 → `undefined`）。
  - `createSessionModelTracker` 的 `refresh`：读取模型选择后，对每个唯一 `provider/model` 调 `ctx.llm.resolveModelInfo()`（`Promise.race` 1s 超时 + 30s 内存缓存 + in-flight 去重），把解析出的 `reasoningEffortLabel` 附到 `TaskSessionModel`。解析失败/无方法/超时 → 不带该字段（Client 兜底）。
  - `sameModel` 比较加入 `reasoningEffortLabel`（label 变化也会触发 `onModelChange` → SSE 重推）。

**Client**
- `packages/dsh-commander/src/client/types.ts`：`TaskSessionModelView.reasoningEffortLabel?: string`。
- `packages/dsh-commander/src/client/metric-tooltip.ts`
  - `reasoningEffortLabel(model)` 重写：Host label 优先；否则 `EFFORT_FALLBACK_NAMES`（DSH adapter 字面量 `Off/Minimal/Low/Medium/High/Xhigh/Max`，大小写不敏输入）；缺省 `Default`；未知原样。
  - 删除本地化 `EFFORT_LABEL_KEYS` 与中文档位文案依赖；`modelChipValue(model, t)` → `modelChipValue(model)`；`buildModel` 的浮窗「思考强度」行使用同一函数（chip 与浮窗同源）。
- `packages/dsh-commander/src/client/BoardPage.tsx`：调用 `modelChipValue(sessionModel)`。
- `packages/dsh-commander/src/client/locales.ts`：删除 16 个本地化档位 key（zh/en 各 8：`effortDefault`、`effortOff`、`effortMinimal`、`effortLow`、`effortMedium`、`effortHigh`、`effortXHigh`、`effortMax`）；`board.metricTip.chip.model` 的 aria 模板与其它 model 文案不变。

**测试 / harness / 文档**
- `tests/client/metric-tooltip.test.ts`：重写 model 单测（zh/en 同显 `High`、全 7 个 effort id + 缺省 `Default` + 未知原样、Host label 优先、providerName 回退、空模型隐藏）。
- `tests/unit/task-session-model.test.ts`：新增 `effortLabelFromReasoning` / `reasoningFromModelInfo` 规则测试、tracker 调 `resolveModelInfo` 解析 & 缓存 & defaultEffort 回退 & 失败降级。
- `tests/integration/session-model-host.test.ts`：新增 snapshot 的 label 集成测试（显式 high → High；未带 effort → defaultEffort 的 High；low → Low）。
- `tests/client/harness/board-session-model.mjs`：更新期望为英文档位；新增「zh 界面 7 个 effort 值全为英文名」「缺省=Default」「Host label 优先（catalog name）」断言（39 → 49 checks）；截图更新。
- `CHANGELOG.md`（0.5.59）；`packages/dsh-commander/package.json` version 0.5.59。
- 新增本报告 + `evidence/`（`dsh-selector-source.txt`、`harness-result.json`、更新后的 `zh-model.png` / `en-model.png` / `light-model.png` / `zh-model-default.png` / `zh-model-custom.png` / `overview-dark-model.png`）。

## 3. 最终文案示例

| 场景 | chip（zh 界面） | chip（en 界面） | 浮窗「思考强度」行（zh） | 浮窗 Reasoning（en） | aria（zh） |
|---|---|---|---|---|---|
| `reasoningEffort: high` | `deepseek-flash · High` | `deepseek-flash · High` | `High` | `High` | `会话模型 deepseek-flash · 思考强度 High` |
| 各档位 | `Off / Minimal / Low / Medium / High / Xhigh / Max` | 同左 | 同左 | 同左 | `思考强度 {label}` |
| 缺省（无 defaultEffort / 无元数据） | `deepseek-flash · Default` | 同左 | `Default` | `Default` | `… 思考强度 Default` |
| 缺省但有 `defaultEffort`（Host 解析） | `deepseek-flash · High`（来自 catalog defaultEffort 的 name） | 同左 | `High` | `High` | `… 思考强度 High` |
| 未知 id `custom-tier` | `deepseek-flash · custom-tier` | 同左 | `custom-tier` | `custom-tier` | `… 思考强度 custom-tier` |
| 自定义 catalog 名（Host `reasoningEffortLabel`） | `deepseek-flash · Deep` | 同左 | `Deep` | `Deep` | `… 思考强度 Deep` |

其余：标题 `会话模型` / `Session model`、kicker `当前会话` / `Current session`、行标签 `供应商/模型/思考强度` / `Provider/Model/Reasoning`、供应商展示名与回退规则均未改；chip 位置（能力之后、优先级之前）、288px 浮窗、全部悬停交互与既有 7 类浮窗行为均未改。

## 4. 验证记录

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **1538/1538 PASS**（新增 unit 2 条 + integration 1 条 + 重写 client model 单测） |
| `pnpm --filter dsh-commander build`（host/client/window） | PASS |
| verify-bundle | `ok:true`（client.js 1,460,290 B） |
| `board-session-model.mjs`（Node 24.21.0） | **49/49 PASS**，6 张截图 |
| `board-metric-tooltip.mjs` 回归 | **105/105 PASS**（既有 7 类浮窗未变） |
| 全量 client harness（50 脚本） | **50/50 PASS**（0 FAIL） |
| Chrome 实测 | model 浮窗 288px；zh chip `deepseek-flash·High`；浮窗文本去空白 = `会话模型当前会话deepseek-flash供应商tokfans-deepseek模型deepseek-flash思考强度High`；chip 右缘 537.5 ≤ 卡片右缘 563.80；浅色/深色自适应；长模型名 ellipsis 不撑破卡 |

**构建 SHA（v0.5.59）**
- `lib/client.js` `5da475de885314d777fb5a10c6324e6fe09ac13e00f7b8620093cc158eefc35c`（1,460,290 B）
- `lib/window.js` `b1f60d531e0db0a9610d41d89ffc09f1450c3e665e95b1f20c848cfb34289f32`
- `lib/host/index.js` `814b93d72a41d81aa17d08c85582b6ec5609ab19c10a40a651d4d14d331d4d5d`（未变）
- `lib/host/query/session-model.js` `e4953c90c0a3905ca55459ba2f8cbfe70c20cc40b7b822abc38490dd19900f8d`
- native shell `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）

## 5. 截图（`evidence/`，已按新文案更新）

| 文件 | 内容 |
|---|---|
| `zh-model.png` | 中文深色：chip `deepseek-flash · High`；浮窗 供应商 tokfans-deepseek / 模型 deepseek-flash / 思考强度 **High** |
| `en-model.png` | English 深色：`deepseek-flash · High`；`Session model / Current session / Provider / Model / Reasoning High` |
| `light-model.png` | 浅色主题（同样 `High`） |
| `zh-model-default.png` | 缺省：`deepseek-v4.1-flash-1214 · Default`；浮窗 `供应商 deepseek-official / 模型 … / 思考强度 Default` |
| `zh-model-custom.png` | 未知 effort `custom-tier` 原样 + 长模型名 + `Custom Gateway` |
| `overview-dark-model.png` | 看板总览对照（旧 Host 卡无 chip） |
| `dsh-selector-source.txt` | DSH 0.3.0-rc.5 模型选择器 effort 文案实现原文摘录（文件路径 + 行号） |
| `harness-result.json` | 49 checks + Chrome geometry |

## 6. 未覆盖 / 待确认

- **live Desktop 实机走查**：安装返回 `restart-required`，未重启 DSH；需用户手动完全退出并重开后在 live 看板悬停确认。本轮截图来自真实 `lib/client.js` 的 Chrome 渲染夹具，不是 live 窗口截图。
- **Host 元数据不可用时的缺省文案**：若 `ctx.llm.resolveModelInfo` 不可用/超时（或旧 Host 无 `reasoningEffortLabel`），Client 无法知道模型的 `defaultEffort`，会显示 `Default`；此时 DSH 选择器若有 catalog 会显示 defaultEffort 的 name（如 `High`）。两者在「无强度 + 无元数据」的退化路径上可能不同——已在报告中说明，属于降级路径，非正常路径。正常路径（resolveModelInfo 可用）与选择器完全一致。
- **模型无 reasoning 元数据**（`reasoning === undefined`）的选择器行为：`ModelSelect.tsx:159` 走 `state.retainedEffort`（上次选择保留的文案）而非 `effortDefault`；我们的 Host 不持有时选择器 state，无法复现「保留的上一次档位」，该分支不显示 reasoning 行（`effortLabel` undefined）。这类模型本轮未覆盖，按降级处理：Host 不产出 label → Client 若 selection 有 id 则按命名表兜底，无 id 则 `Default`。
- **`reasoningEffort` 随 provider 自定义名字**：由 Host `resolveModelInfo` 的 `efforts[].name` 原样使用；仅当 Host 解析失败时回退到内置命名表（可能不如自定义名准确）。
- 其余未覆盖项与第 1 轮相同：archived 面板无元信息行、review 历史轮不显示 model chip。

## 7. 结论关键词

`选择器口径：efforts[].name 不本地化` · `High 取代 高（中英同文）` · `defaultEffort→name / Default / 未知原样` · `Host reasoningEffortLabel + Client 兜底` · `1538 单测 + 49 harness 全绿待手动重启`
