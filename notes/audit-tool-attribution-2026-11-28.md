# 独立审核报告：dsh-commander 工具来源误归属修复方案 v0

- 审核日期：2026-11-28
- 审核对象：方案 v0（止血 + 根治 A / B + 缓存 + 验证）
- 审核方式：只读源码核对 + 真实宿主探针 + 两个独立 CLI 子代理（codex / claude code）
- 只读声明：本审核未修改任何仓库代码；未写 `~/.dsh`；临时脚本仅在 `/tmp/dsh-audit/` 与本报告 `notes/` 下。
- 工作树提示：审核期间工作树出现两处**与本审核无关**的未提交改动——`packages/dsh-commander/src/client/styles.ts` 与 `packages/dsh-commander/tests/client/board-styles.test.ts`（看板优先级徽章换行修复）。本审核未产生、未回滚这两处改动，避免覆盖并行会话/用户的工作；提交前请自行确认归属。
- 一句话结论：**v0 只能作为“止血 + 局部加固”放行，不能按“根治”验收。方案 B 应优先于 A；A 当前写法存在可复现的反例；缓存迁移与 dsh-context 兼容尚未闭环。**

---

## 0. 结论摘要（先看这里）

| 判断 | 结论 |
|---|---|
| 止血（TOOL_RULES + 清缓存） | **可有条件放行**，但只修 capability-settings；不修 dsh-context；缓存“删除”能力缺失 |
| 根治 A（面板侧栈校验） | **不放行当前写法**；“身份出现在栈上”不足以证明 owner；“每次 capture 清槽”会把后续注册降为 medium，并可能丢失 hostInjected；回退“最后一帧”在嵌套注册下会归错 |
| 根治 B（注入侧不读 tools） | **应作为第一优先**；用 `ctx.get('tools')` / `agent.ctx.get('tools')` 可同时避免污染且保留 agent 层（已实测），但 v0 的“缓存或延后”表述不足以指导实现 |
| 缓存 v4 | **必要但未定义完整**；当前 v3 错误条目在加载时不会被过滤；`save()` 只合并、不删除；仅改版本号会留下旧条目/复活窗口 |
| 第三方 dsh-context | **v0 未覆盖**；其 0.84.1 的粘性 `lastReader` 与 T0 同构，按代码推导同样会 1 对 9 错，需实测/协调 |
| 宿主 provenance | **唯一真正的根治方向**；应由宿主在注册元数据中记录 owner，面板只消费；当前需上游 DSH 改动 |

**建议的优先级：B（最小、可立即验证）→ 止血/缓存迁移 → dsh-context 实测对齐 → A 的修正版 → 宿主 provenance → 长期测试。**

---

## 1. 事实核验（本次审核亲自复跑/核对）

### 1.1 事故缓存

`~/.dsh/dsh-capability-settings/tool-attribution.json`（v3，约 2.7 MB）实测：

- `runtime` 共 112 条；`commander_task_create` → `dsh-commander`，其余 9 个 `commander_*` → `dsh-trace-inspect`，`confidence` 全为 `high`。
- `interceptors: ["dsh-context"]`。
- 另有 4 个旧工具名 `organize_report`、`board_query`、`dispatch_task`、`task_update` 也被归到 `dsh-trace-inspect`，时间戳为 2026-11-20；其中 `organize_report` 在 commander 的历史设计/验收文档中出现，疑似历史工具命名残留。这说明**污染不是本次 10 个工具独有**。

### 1.2 四模式复现（真实 `lib/tools/attribution/runtime.js` + cordis 4.1）

脚本：`/Users/lzx/Documents/GitHub/dsh-capability-settings/notes/verify/repro-commander-split.mjs`

| 模式 | 拦截器行为 | 结果 |
|---|---|---|
| `read` | `tools/change` 里 `ctx.tools.definitions()` | `commander_task_create` 正确，其余 **9 个错归 dsh-trace-inspect** |
| `reflect` | 用 `ctx.get("tools")` 反射读 | **10/10 正确** |
| `shadow` | 只注册 agent 影子，不读 tools | **10/10 正确** |
| `none` | 无拦截器 | **10/10 正确** |

结论：错归属来自“在 `tools/change` 监听里读 `ctx.tools`”，不是 commander 工具定义或注入本身；注入 description 是同一监听的伴随现象。

### 1.3 宿主机制

- `@deepseek-ai/dsh-tools` 的 `ToolDefinition extends ToolSchema`；`ToolSchema` 仅 `name/description/parameters`（另有可选 `deferLoading`，`projectToolSchema` 见 `/tmp/dsh-audit/src/dsh-tools/src/schema.ts:641`）。**没有 owner/source 字段**。
- `tools.register()` 在 `ScopedLayers.effect()` 中同步调用 `ctx.emit('tools/change')`（`/tmp/dsh-audit/src/dsh-scope/src/store.ts:226`；`emit` 同步，`/tmp/dsh-audit/src/cordis/src/events.ts:203`）。
- `internal/get` 的 `Error` 在服务属性访问点创建（`/tmp/dsh-audit/src/cordis/src/reflect.ts:152`），第一帧是**读取者**，不是注册者；这是 T0 的“身份”信号。
- `view()` / `layers` 是显式私有 API；`tools/change` 事件**没有 payload**（`/tmp/dsh-audit/src/dsh-tools/src/events.ts`）。
- `ctx.get('tools')` 是直接解析，不触发 `internal/get`；`agent.ctx.get('tools')` 仍保留 agent scope（见 1.5 实测）。

### 1.4 trace-inspect 的读服务位置

`/Users/lzx/Documents/GitHub/dsh-trace-inspect/src/desc-inject/index.ts`：

- 每次 `tools/change` 顶部 `registeredNames()` → `ctx.tools.layers`（318 行）——**即使所有会话都关闭审计，这个读也会发生**。
- `reconcile()` 调 `ctx.tools.definitions()`（344/346/450/452）、`ctx.tools.view?.(agent)`（401）。
- `registerShadow()` 用 `agent.ctx.tools.register`（415）。
- 自身 `internal/get` 监听（524 起）只用来记录 lastAccess；在监听顶部清空，并忽略自身 fiber。

因此 **B 不是可选的“顺手优化”**：只要 desc-inject 插件加载，它就在每个 `tools/change` 里污染一次全局 access 槽，与审计开关无关。

### 1.5 真实宿主探针（本次新增，用于判断 B 是否可行）

用真实 `ToolsService` + `dsh-scope`（App 0.2.2-rc.3 的 `/tmp/dsh-app/...`）验证：

- `agent.ctx.get('tools')` **不触发** `internal/get`（`gets` delta = 0）；`agent.ctx.tools` 触发 1 次。
- `agent.ctx.get('tools').register(...)` 注册的工具**只在 agent A 可见，agent B 与全局视图都不可见**，即仍落在 agent 层。
- 临时脚本：`/tmp/dsh-audit/scope-get-probe.mjs`、`/tmp/dsh-audit/get-signal-probe.mjs`。

结论：B 可以用“无信号、保留 scope”的方式实现，不需要“延后到注册完成”，也不需要用 `ctx.tools` 缓存引用（后者仍可能在下一次读时污染）。

### 1.6 方案 A 的隔离实验

把 capability-settings 的 `lib` 复制到 `/tmp/dsh-audit/cap-lib`，按 v0 的 A 修改 `resolveOwner()`：身份必须在注册栈上，否则回退最后一帧；每次 capture 后清槽。用 `/tmp/dsh-audit/probe2.mjs`（真实 cordis + 模拟包路径）对比原始/补丁：

| 场景 | 原始 | 方案 A 补丁 |
|---|---|---|
| `read`（监听读 tools） | 1 高 + 2 错 | 3/3 正确，但后 2 个为 `medium/register-stack` |
| `nested`（监听读 tools 后注册全局工具） | commander 正确，nested 正确 | commander 正确，nested 正确（后 2 个 medium） |
| `nested-cached`（嵌套注册用 `ctx.get`，不读服务） | `nested_shadow` **被归给 commander**（错） | 同样错归 commander（medium） |
| `wrapper-read`（`register` 包装器在调用时读 tools） | 3/3 归 dsh-context（错） | **3/3 仍归 dsh-context**（“在栈上”校验放行了包装器） |

结论：

1. A 能修 commander 这个具体案例；
2. A 不能修“包装器自己也读服务”的情况（身份在栈上不等于拥有本次注册）；
3. A 的“回退最后一帧”对嵌套注册/共享 helper 不可靠；
4. A 的“每次 capture 清槽”会把同一批后续注册降为 `medium`，并丢失只有 `access` 才能给出的 `hostInjected` 语义。

---

## 2. 两份子代理意见摘要

> 原始意见全文：`notes/subagent-codex-review.md`、`notes/subagent-claude-review.md`（均为只读审核，未改仓库）。

### 2.1 Codex 子代理（独立上下文，已复跑四模式）

结论原文：**“有条件放行，仅限止血；v0 不能作为‘根治方案’验收”**。

主要意见：

- **治根性**：A 能缓解当前案例，不能消除误归属；B 仅消除一个污染源。“身份‘在栈上’只能证明参与调用链，不能证明拥有本次注册。”
- **反例**：A 缓存后连续注册，B 在 `tools/change` 里首次看到 A 的工具后嵌套注册；面板先捕获 A 并清槽，B 随后注册且没有新属性读取，注册栈同时包含 B 和外层 A，“最后一帧”会把 B 的工具归给 A。
- **架构**：归属事实应由宿主注册层维护；global/scoped/agent 是可见性/生命周期维度，不能等同 owner；`when` 不是来源信号。
- **缓存**：`cache.ts` 的 `save()` 合并磁盘 runtime，**“从内存删条目再保存不是删除协议”**；v3 只对 `<3` 做人工表冲突过滤；仅改版本号没有定义 v3 如何迁移。
- **顺序**：`prepend` 是 `unshift`，后来 prepend 的监听器可以抢到前面；监听里嵌套注册会让一次差集包含两方工具，却只赋一个 owner。
- **私有 API**：`internal/get`、`view()`、`layers` 不是稳定 provenance 契约；trace-inspect 读不到 `when` 时会“always active”，影子可能丢失门控。
- **验证**：四模式脚本是简化服务，且 `repro:119` 永远 `exit 0`；不能替代真实宿主/scope/when 验证。
- **真正根治**：宿主注册元数据 + 变更事件（added/removed/owner）+ 快照；显式 owner 字段次之；人工表只作止血。

### 2.2 Claude Code 子代理（父目录 cwd，独立上下文，只读）

结论原文：**“条件放行，且只能按‘止血 + 局部加固’验收，不能按‘根治’放行。”**

主要意见：

- **B 是本次事故的正确解法，应列为第一优先**；但 v0 对 B 的表述不足：不止监听里的“读”会污染，`registerShadow` 的 `agent.ctx.tools.register`（`dsh-trace-inspect/src/desc-inject/index.ts:415`）本身也是一次属性访问、同样发 `internal/get`，B 必须一并改成 `agent.ctx.get('tools')`，否则污染不闭环。
- **A 的“清槽”会主动制造回归**：commander 全程只读一次 `ctx.tools`（`packages/dsh-commander/src/host/tools/index.ts:1597-1604`），靠这次 access 覆盖 10 次注册；每次 capture 后清槽会把第 2–10 个降为 `medium`，并丢失 `hostInjected`（`runtime.ts:368` 固定 `false`；下游 `manager.ts:1303/1531` 靠它锁定宿主单元）。
- **“身份在注册栈上”不是所有权证明**：反例 1，`dsh-context` 重写 `tools.register`，包装体里先读 `ctx.tools` 再调原 register，access=包装器且包装器帧就在栈上，校验放行 → 全部归给包装器；反例 2，嵌套注册用缓存服务，无新 access，栈仍含外层 `P.register`，access 残留=P 且在栈上 → shadow 误归 P；反例 3，任意未入表插件连续注册 + 任一其他插件读服务，仍是 1 对 N-1 错。
- **架构**：`register()` 已在 `ScopedLayers.effect(this.ctx, …)` 拿到调用方 ctx，宿主可在 `ToolRegistration` 上加 `owner/registrationId/scope/derivedFrom`，无需插件猜栈；global/scoped/agent 是可见性/生命周期维度，不等于 owner；`when` 也不是来源信号。
- **缓存**：v3 的 9 条错条目 + 4 条旧名不会被现有逻辑清除：`cache.ts:125` 只对 `<3` 过滤，`save()` 只合并、无删除协议；只改版本号不定义迁移 = 旧条目残留/复活。
- **B 的 `when` 风险**：`view()` 读不到 `when` 时 trace-inspect 会“always active”；B 必须 fail-closed，不注册影子。
- **事实补正**：行号有 1–2 行偏移（`layers` 实为 316、监听起于 551）；dsh-context 的 `lastReader` 在 `~/.dsh` profile 内，Claude 本次无权限直读，其结论沿用既有实测，标注“待仓库内复测”。
- **最小修正顺序**：B（先做）→ 止血 + 缓存 v4 → A 仅作可选加固（不清槽；校验改为“access 身份 == 最近的非 host/self/interceptor 注册帧”，不一致 → unknown 而非回退；拒绝用被拒 access 学习 interceptor）→ 长期宿主 provenance。

### 2.3 独立性与方法限制

- **Codex**：独立上下文；实际读了三个仓库与解包宿主源码，并自行复跑四模式（得到与本报告 1.2 相同的 1 对 9 / 10 对 10）。
- **Claude Code**：第一次以 `dsh-commander` 为 cwd 启动时，Claude Code 自身权限层拒绝读取 cwd 之外的两个插件仓库与 `/tmp/dsh-audit`，只产出“需要授权”的说明；第二次改为父目录 `~/Documents/GitHub` 作为 cwd，并把宿主源码临时复制到 `notes/host-src/` 供其读取（审核后已删除），成功读取三个仓库并形成意见。其唯一未直读的是 `~/.dsh/profiles/.../dsh-context/lib/index.js`（不在授权范围），因此 dsh-context 的结论沿用既有实测/代码推导，报告中已标注“待仓库内复测”。
- **Lead（本报告）**：在两边之外另做了三项真实探针（`read` 四模式复跑、方案 A 隔离补丁、`agent.ctx.get` scope/信号），用于裁决两份意见中的分歧。
- **未做**：真实 live GUI 端到端、dsh-context 实际 UI 标签抓取、在用户 live profile 上重启验证。所有结论均来自只读源码/隔离探针/缓存文件，实施前仍需按仓库流程跑真实宿主 e2e。

---

## 3. 交叉对比

| 主题 | Codex | Claude | 本次核验 | 判定 |
|---|---|---|---|---|
| 当前事故能否被 A 修好 | 能缓解，不能根治 | 能缓解，不能根治；清槽会主动制造回归 | 补丁实验：commander 3/3 正确（后 2 个 medium） | A 可作局部修复，不可称根治 |
| 身份“在栈上”是否足够 | 不足，反例嵌套/包装 | 不足；包装器自读时校验会放行 | wrapper-read 实验：3/3 被归给包装器 | 不足；需“最近的注册帧”或更严格校验 |
| 清槽 | 未重点展开 | 明确反对；2–10 降 medium、丢 hostInjected | 补丁实验：后续注册降 medium | 不建议“每次 capture 清槽” |
| B 是否有效 | 仅消除一个污染源 | 正确解法，应第一优先；必须含 `registerShadow` 的 `agent.ctx.tools.register` | `agent.ctx.get` 无信号且保留 agent 层 | B 应作为第一优先；实现要覆盖所有属性访问 |
| 缓存删除 | `save()` 无删除语义 | v3 不过滤冲突；只改版本号会残留/复活 | 代码确认；v3 当前版本不过滤冲突 | v4 迁移必须补 tombstone/替换 API |
| dsh-context | 指出现装包装器独立保存身份，仅修 P 不够 | 同样指出未覆盖；其直读受权限限制，结论待复测 | 0.84.1 粘性 `lastReader`，按代码推导 1 对 9 错 | v0 未覆盖，需实测并协调 |
| 真实宿主验证 | 四模式不足，需真实 scope/when | 四模式是 fake、恒 exit 0，不可作验收 | 已用真实 ToolsService 验证 `ctx.get` | 四模式不能作为验收 |
| 真正根治 | 宿主 provenance + 事件 | 宿主 `ToolRegistration` 元数据 + 事件 payload | 宿主 `register` 已有调用 ctx/scope 可用 | 同意；需上游改动 |

**主要一致点**：A 是启发式增强而非根治；B 只解决一个污染源但应优先；缓存迁移/删除语义是硬缺口；四模式脚本不足以验收；最终应由宿主提供 provenance；dsh-context 未被 v0 覆盖。

**主要分歧/差异**：

- Codex 更强调“最后一帧”和嵌套注册的反例；Claude 更强调“清槽会主动制造回归”以及 B 必须覆盖 `registerShadow` 的属性访问（`agent.ctx.tools.register`）。两者互补，不矛盾。
- Claude 明确把 B 列为第一优先，并把 A 降为“可选加固、收益低”；Codex 的表述是“B 仅消除一个污染源”，未直接给优先级。本次实测支持 Claude 的优先级判断。
- Codex 对 `hostInjected`/medium 降级只是点到；Claude 直接给出下游锁定语义（`manager.ts:1303/1531`）；本次补丁实验给出直接证据。

**各自漏判（相对本次完整证据）**：

- Codex 未覆盖：`agent.ctx.get('tools')` 的可行性（B 的具体实现）；`hostInjected`/medium 降级；dsh-context 0.84.1 的具体代码路径；缓存中 4 条历史残留。
- Claude 未覆盖：`agent.ctx.get` 的真实宿主探针（其结论来自逻辑/既有实测）；缓存中 4 条历史残留的细节；A 的 `wrapper-read` 最小实验（其反例 1 是代码推导，本次 lead 做了 3/3 实测）。
- 本次审核（lead）未覆盖：真实 live GUI 端到端（只做了真实 ToolsService 的最小探针）；dsh-context 的实际 UI 标签（按代码推导，未抓 live 面板）。

---

## 4. 审核要求 a–d 的逐项回答

### a) 治根性：没有真正消除“归属靠启发式信号”

**结论：没有。** v0 只在“污染者不在注册栈上、且污染发生在 capture 之后”的情况下有效；它把“身份”从“最近一次读服务”改成“最近一次读服务 + 在注册栈上”，仍然是启发式。

仍会误判的场景（至少四类）：

1. **包装器自己读服务**：`register` 包装器在调用原 register 前读 `ctx.tools`；access 身份=包装器，且包装器就在注册栈上，A 的“在栈上”校验会放行。实测 3/3 归给包装器。
2. **嵌套注册 + 缓存服务**：监听器在 `tools/change` 里用缓存的 raw service 注册新全局工具；没有新的 access，回退“最后一帧”会归给外层注册方（实测 nested-cached 把 `nested_shadow` 归给 commander）。
3. **其他插件连续注册 + 其他监听器读 tools**：TOOL_RULES 只覆盖已登记的名字；未登记插件仍走原 1/N 错误路径。
4. **dsh-context 的独立消费者**：它不读 TOOL_RULES；其 0.84.1 的 `lastReader` 是粘性的，按代码推导同样 1 对 9 错；修 P 不会修它。

因此：A 是“降低误判率”，不是“消除误判”。真正的判定事实应由宿主在 `register` 时记录。

### b) 架构合理性：应由宿主负责 provenance

**结论：宿主应负责，面板/trace-inspect 只应消费。**

理由：

- `ToolsService.register()` 已经拿到调用方的 traceable ctx（`ScopedLayers.effect(this.ctx, ...)` 决定 scope）；宿主完全可以在 registration 上记录 `ownerFiber`/`source`/`scope`/`registrationId`，而不需要插件自推断。
- `global/scoped/agent` 是**可见性与生命周期**维度，不等于 owner；`when` 是 step 级门控，也不是来源信号。T0 把“最近一次读 tools 的 fiber”当 owner，是把“访问者”误当“注册者”。
- 面板的职责是枚举、分组、展示、开关；trace-inspect 的职责是决定注入范围；两者都不应解析 `Error.stack` 或依赖 `internal/get` 的私有语义。
- 与宿主 `register()` 的同步 emit 一致：栈在监听里确实可读；但这只说明“可诊断”，不说明“可作为稳定契约”。`tools/change` 还会因卸载/`restrict` 触发，不是注册专属事件。
- scope 分层：T0 只看全局 `schemas()`，无法表示 agent 层/预设层的同名工具；A 不改变这一点。
- `when`：A 不读取/不校验 `when`；B 若复制影子时必须保留 `when`，否则会把指挥官专用工具暴露给其他 agent。

**职责边界建议**：

| 角色 | 应负责 | 不应负责 |
|---|---|---|
| 宿主 ToolsService | 记录 owner/scope/registrationId/derivedFrom；事件携带 added/removed | 业务分组/展示 |
| capability-settings | 消费 provenance、分组、开关、缓存 | 解析调用栈推断 owner |
| trace-inspect | 按 provenance 政策决定是否注入；保留 when/scope | 通过读 tools 来“顺便”推断来源 |
| dsh-context | 消费同一 provenance | 自维护粘性 lastReader |

### c) 升级扩展隐患

1. **私有 API**：`internal/get` 是 internal waterfall；`view()`/`layers` 是 TS private。宿主升级（当前 0.2.2-rc.3）可能改签名/移除；trace-inspect 读不到 `when` 时会“always active”，是现成的 P0 风险。A 加深了对 `internal/get` 的依赖。
2. **缓存格式**：v3 加载只对 `<3` 做冲突过滤；当前 v3 的错条目不会被清；`save()` 合并磁盘、没有删除/替换 runtime 的 API；`replacePackages` 会顺带清 runtime，不能用于定向删除；`hostVersion` 当前是 `"unknown"`，宿主升级不会失效；`runtime` 最多 500 条，旧条目不会因工具消失而清理。
3. **异步/并发**：`setTimeout(0)` 清槽只在宏任务末；`await` 后的注册、timer 注册、跨宏任务注册都可能无 access；栈可能缺少插件帧；多个进程/实例写缓存会合并。
4. **多 agent**：T0 只取全局 `schemas()`，agent 层/预设层同名工具无法表达；runtime map 只有 tool name → package，没有 scope/registrationId；`when` 不参与归属。
5. **dsh-context 兼容**：0.84.1 的 `lastReader` 粘性，与 T0 同构；两套统计会不一致；v0 没有测试/协调项。
6. **性能与顺序**：每次 `tools/change` 的 `schemasOf()` 会 `definitions()→projectToolSchema` 深拷贝全部工具；10 次注册就是 10 次全量投影，MCP 多时是 O(N²)；trace-inspect 还会对每个 live agent reconcile；`prepend` 是 unshift，多个 prepend 的相对顺序由加载顺序决定，不保证“第一”；监听里嵌套注册会让一次差集包含两方工具。
7. **拦截器学习**：当前 `noteDisagreement` 用“access 身份 vs 栈第一个第三方帧”学习拦截器；如果 access 被污染而栈第一个帧是真实插件，可能把真实插件误标为拦截器；A 改校验后必须禁止用被拒绝的 access 去学习。

### d) 替代方案比较

| 方案 | 稳定性 | 改动成本 | 需要宿主改动 | 迁移/风险 | 评价 |
|---|---|---|---|---|---|
| v0 止血：TOOL_RULES + 清缓存 | 已知名单高，未知名单无 | 低 | 否 | 名称漂移、只修一个消费者、缓存删除 API 缺失 | 可先做，必须标注临时 |
| A：access+栈校验/清槽 | 中低 | 中 | 否 | 包装器/嵌套/异步仍误判；降级 medium；丢 hostInjected | 只作加固，不作根治 |
| B：trace-inspect 改用 `ctx.get`/`agent.ctx.get` | 中高（对当前事故高） | 低-中 | 否 | 必须验证 agent scope 与 when；只消除一个污染源 | **建议第一优先** |
| 面板在注册瞬间取栈（monkey-patch register） | 中 | 中高 | 否 | 包装顺序、双包装、侵入宿主服务；与 dsh-context 包装叠加 | 不推荐 |
| 注册时显式 `source` | 中高 | 中 | 是（宿主接收/暴露） | 老插件不传；影子/装饰器继承语义要定义 | 可作为过渡 |
| 宿主 registration 元数据（owner/registrationId/scope/derivedFrom）+ `tools/change` payload | 高 | 高 | 是 | 旧宿主兼容、旧消费者迁移、快照补全 | **真正根治** |
| 插件 manifest/前缀登记表 | 对静态名字高 | 低-中 | 否 | 需要生态采用；动态名字不覆盖 | 可辅助止血 |

**建议**：短期 B + 止血；中期 A 修正版 + 缓存 v4；长期宿主 provenance（owner + 事件 payload），并让 dsh-context 迁移到同一事实源。

---

## 5. 发现清单（按严重度）

### P0（阻断“根治”验收）

1. **A 的“身份在栈上”校验会放行包装器**：包装器在 register 前读 tools，身份=包装器且在栈上；实测 3/3 归给包装器。必须改成“身份 == 最近的注册帧（跳过已知包装器）”或“无法确定则不归属”。
2. **“每次 capture 清槽”降级 high→medium**：同一批缓存引用的后续注册全部走回退；对宿主/批量插件会丢失 `hostInjected`（`runtime.ts:368` 固定 false），影响 `manager.ts:1303` 的 humanOnly 与 `1531` 的 host lock。A 与 B 同时做时，B 已能让 access 保持有效，清槽反而制造回归。
3. **缓存没有删除协议**：`cache.ts:219` 从磁盘合并 runtime，`CacheUpdate` 没有删除/替换字段；`replacePackages` 会清 runtime 但不能定向；v3 当前版本不过滤冲突（`cache.ts:125`）。只改版本号/只清内存无法保证不复活。
4. **dsh-context 未覆盖**：0.84.1 `lib/index.js` 的 `fo()` 用粘性 `a` + register 包装；按代码推导同样 1 对 9 错，修 capability-settings 不会修它；两处来源标签会不一致。
5. **B 的“缓存或延后”表述不足**：若缓存 `ctx.tools` 引用，下一次读仍可能污染；若延后 reconcile，首个模型步骤/同步可见性/`when` 都可能丢失；必须用无信号的 `ctx.get`/`agent.ctx.get`（已实测）。**B 还必须覆盖 `registerShadow` 的 `agent.ctx.tools.register`（`desc-inject/index.ts:415`）——它本身也是一次属性访问、同样发 internal/get，只改 `definitions()`/`layers` 的读不闭环。**

### P1

6. **回退“最后一帧”对嵌套/共享 helper 不成立**：真实栈里“最后”是按包去重后的最后一个，不一定是真实注册方；nested-cached 实测把内层工具归给外层 commander。
7. **拦截器学习可能被带偏**：`noteDisagreement` 用被污染 access 对比栈首帧，可能把真实插件标记为 interceptor；A 改校验后不得用被拒绝的 access 学习。
8. **`when` 门控风险**：trace-inspect 的 `activationOf` 读不到 `view()` 时返回 undefined，影子会“always active”；B 若改动读取路径必须 fail-closed（无法确认 when 不注册影子）。
9. **多 agent 同名/作用域**：T0 只取全局 schemas，runtime 只有 name→package；agent 层/预设层无法表达；B 必须保证影子仍在 agent 层（已实测 `agent.ctx.get` 可行）。
10. **四模式脚本不能作验收**：fakes、无断言、`process.exit(0)`；需要真实 ToolsService + 断言 + 真实 scope/when。
11. **旧错条目残留**：缓存里 4 条 2026-11-20 的旧工具名仍归 trace-inspect；v0 只按 `commander_*` 清洗不会清掉；runtime 不随工具消失而清理。

### P2

12. **私有 API/版本漂移**：`internal/get`/`view()`/`layers` 无稳定契约；`hostVersion` 为 unknown；app.asar 路径分类依赖实现细节。
13. **TOOL_RULES 维护成本/名称漂移**：新增插件、改名、同名冲突；只覆盖 capability-settings。
14. **性能**：每事件全量 schema 深拷贝 + 多 agent reconcile + 栈抓取；大批量注册启动抖动。
15. **顺序副作用**：`prepend` 是 unshift；多个 prepend、热重载、监听抛错、嵌套 emit 都会改变“第一棒”。
16. **UX/持久化**：冲突条目标记、medium“推测”、旧 session 的冻结默认/restriction 需刷新/重启；缓存 2.7MB 原子写。

---

## 6. 风险清单（触发条件 → 影响）

| 级别 | 触发条件 | 影响 |
|---|---|---|
| P0 | A 的“在栈上”校验 + 包装器读 tools | 包装器成为 owner，错归属继续持久化 |
| P0 | A 清槽 + 插件缓存 tools 连续注册 | 后续工具降 medium；hostInjected 丢失；宿主/预设单元可能被当作可全局关闭的插件单元 |
| P0 | v4 只改版本号/只清内存 | 旧错条目复活或残留；UI 继续冲突告警 |
| P0 | dsh-context 未同步 | 两个面板来源不一致；用户无法判断哪个是真的 |
| P0 | B 延后/缓存放错 scope；`when` 读不到仍注册影子 | 指挥官专用工具暴露给其他 agent（安全/产品边界） |
| P1 | 嵌套注册/共享 helper | 内层工具归给外层插件 |
| P1 | 拦截器学习被污染 | 真实插件被永久标记为 interceptor，后续归属被跳过 |
| P1 | 多 agent 同名 | 来源无法区分，开关误伤 |
| P1 | 异步/timer 注册 | 无 access / 栈缺帧，归 unknown 或错主 |
| P2 | 宿主升级/私有 API 变化 | T0 失效/漏捕；trace-inspect 影子丢 when |
| P2 | 大批量注册 | 启动变慢、事件风暴、缓存频繁写 |
| P2 | 监听顺序/热重载 | 一次性差集跨多插件，统一赋一个 owner |

---

## 7. 建议的最小修正版方案

### 7.1 先做 B（第一优先，直接消除已知污染源）

目标：trace-inspect 的 `tools/change` 路径**完全不读** `ctx.tools` 属性。

实现要点：

- 读服务：`const tools = ctx.get('tools')`（无 `internal/get`）；`definitions()`、`layers`、`view()` 都从这个 raw service 取。
- 影子注册：`agent.ctx.get('tools').register(def, { when })`；已用真实 ToolsService 验证：不触发 internal/get，且仍注册在 agent 层。**`registerShadow` 原实现（415 行）必须一起改；只改 `definitions()`/`layers` 的读不闭环。**
- 不要“延后 reconcile”作为主方案；延后会丢失首个模型步骤的同步可见性，也仍然需要在后面读服务。
- 保留 `activationOf` 的 `when`；如果 `view()` 不可用/读不到 `when`，**不要创建影子**（fail-closed），而不是“always active”。
- 回归：用真实 ToolsService + dsh-scope + 一个模拟 commander 的 10 工具批量，断言 capability-settings 归属 10/10、dsh-context 归属 10/10、trace-inspect 影子仍带 when 且非指挥官 agent 看不到。

### 7.2 止血 + 缓存迁移

- 给 `TOOL_RULES` 加 `{ match: "prefix", pattern: "commander_", display: "dsh-commander", packageName: "dsh-commander" }`；确认 unit id 归一化后是 `dsh-commander`。
- **v4 迁移**：`sanitizeCache` 对 `<4` 的 runtime 逐条与人工表冲突过滤（沿用现有 v2 逻辑），`interceptors` 清空重学；更新 `ToolAttributionCacheFile.version`/常量/单测。
- **补删除协议**：给 `CacheUpdate` 增加 `removeRuntime?: string[]` 或 `replaceRuntime?: Record<...>`（不要用 `replacePackages` 顺带清 runtime）；保存时先删再合并；增加“旧内存写者不会回填”的版本/算法字段（例如 `algorithm: 2`）。
- 清理当前 9 条 + 4 条历史残留；清理后写回 v4，断言无 `conflictsWithTable` 告警。
- 说明：`resolveTool` 的冲突保护（`resolver.ts:672-678`）能让 UI 在加表后立刻显示正确，但缓存仍是错的；不要只依赖冲突保护。

### 7.3 A 的修正版（若仍要做）

- **不要**“每次 capture 清槽”。保留 access 到宏任务末；用一个小的 access 历史（例如最近 8 条），选择“最近一条、其身份等于本次注册栈最近非拦截器帧”的记录。
- 校验规则从“身份出现在栈上”改为“身份 == 最近的注册帧（跳过 host/self/已知 interceptor）”；不一致时回退到最近帧（不是最后一帧），仍不一致则 **unknown**，不写 high。
- 只有 `access` 身份有效且匹配时才写 `high`/`hostInjected`；回退写 `medium` 且不伪造 host；`unknown` 不落缓存或标低置信。
- 不要用被拒绝的 access 去 `noteDisagreement`/学习 interceptor。
- 增加 access 过期/宏任务边界/嵌套深度保护；监听异常全吞。
- 单测覆盖：包装器读服务、嵌套 cached、host 批量、异步/timer、同名替换、空基线、卸载。

### 7.4 长期：宿主 provenance

- `ToolRegistration` 增加 `owner`（fiber/包）、`scope`、`registrationId`、`derivedFrom`（影子/装饰器关系）；`definitions()` 或新的 `registrations()` 暴露；`schemas()` 仍不投影给模型。
- `tools/change` 携带 `added/removed/replaced`（含 owner/scope/registrationId），并保留全量快照 API 供晚加载消费者。
- 插件可显式传 `source` 覆盖；不传时宿主从调用 ctx 推导；agent 层 `this.ctx.fiber.name` 是 `scope`，需要沿 fiber/scope 找到 owner，或要求显式 source。
- 面板/dsh-context 迁移到该字段；TOOL_RULES/T0 降级为旧宿主 fallback，最终删除。

---

## 8. 建议的修复顺序

1. **P0（立即）B 的 `ctx.get` 改造 + 回归**：先阻断 trace-inspect 的读污染（含 `registerShadow`）；这一步就能让当前 10 个工具归属正确，并同时救 capability-settings 与 dsh-context（后者需实测确认）。
2. **P0 止血 + 缓存 v4/删除协议**：TOOL_RULES + 冲突过滤 + 清理 9+4 条；确保不复活。
3. **P0 dsh-context 实测/对齐**：用同一真实 harness 验证 1 对 9；必要时修它的 `lastReader` 或迁移到宿主 provenance。
4. **P1 A 修正版**：按 7.3 做，作为对未来其他 reader 的防御；不与 B 同时引入清槽降级。
5. **P2 宿主 provenance 提案**：owner/registrationId/event payload；这是唯一能删除启发式的路径。
6. **P2 长期测试/性能**：真实宿主矩阵、多 agent、宿主升级、500 工具压测。

---

## 9. 验证清单（v0 当前缺的）

- **真实宿主**：用 `ToolsService` + `defineTool` + `dsh-scope` + commander 真实 10 工具，开/关 desc-inject，断言：
  - capability-settings：10/10 `dsh-commander`，无 `conflictsWithTable`；
  - dsh-context：`ownerOf` 10/10 `dsh-commander`；
  - trace-inspect：影子仍带 `when`，非指挥官 agent 不可见/不可调用；
  - 关闭 trace-inspect 单元不再 deny commander 工具；关闭 commander 单元只 deny 10 个。
- **反例矩阵**：wrapper-read、nested、nested-cached、async/timer、同名替换、空基线、注册失败、卸载/热重载、多 prepend、加载顺序（trace-inspect 先/后）。
- **缓存**：v3 实际文件加载→v4 迁移；9+4 条清理；旧内存写者不回填；多实例并发；`runtime` >500 截断；`hostVersion=unknown`；无冲突告警。
- **多 agent**：同名工具、预设祖先、agent 层 MCP、`when` 门控、继承/子 agent。
- **性能**：10/100/500 工具注册的 `schemas()` 投影次数、耗时、事件数；与无 T0 对比。
- **旧宿主兼容**：无 `internal/get`/`view`/`layers` 时的降级路径；`when` 不可确认时 fail-closed。
- **测试脚本**：给四模式加断言/非零退出；把 fakes 换成真实 ToolsService；结果写入 `docs/validation/**`（仓库流程）。

---

## 附录 A：关键源码位置

- `/Users/lzx/Documents/GitHub/dsh-capability-settings/src/tools/attribution/runtime.ts`（240、303-325、353-369、372-429、467-481）
- `/Users/lzx/Documents/GitHub/dsh-capability-settings/src/tools/attribution/types.ts`（118-150）
- `/Users/lzx/Documents/GitHub/dsh-capability-settings/src/tools/attribution/cache.ts`（125、149、219-220）
- `/Users/lzx/Documents/GitHub/dsh-capability-settings/src/tools/attribution/resolver.ts`（416-435、665-700）
- `/Users/lzx/Documents/GitHub/dsh-capability-settings/src/shared/plugin-attribution.ts`（44）
- `/Users/lzx/Documents/GitHub/dsh-capability-settings/src/tools/manager.ts`（1303、1531）
- `/Users/lzx/Documents/GitHub/dsh-trace-inspect/src/desc-inject/index.ts`（318、344-346、401、415、450-452、550 起）
- `/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/tools/index.ts`（1564-1602）
- `/tmp/dsh-audit/src/dsh-tools/src/index.ts`（128-151、199-317）
- `/tmp/dsh-audit/src/dsh-tools/src/schema.ts`（641）
- `/tmp/dsh-audit/src/dsh-scope/src/store.ts`（226）
- `/tmp/dsh-audit/src/cordis/src/reflect.ts`（152、163、247）
- `/tmp/dsh-audit/src/cordis/src/events.ts`（203）
- `~/.dsh/profiles/desktop/node_modules/dsh-context/lib/index.js`（`fo()`，0.84.1）

## 附录 B：本次临时实验

- `/tmp/dsh-audit/probe2.mjs`：方案 A 的隔离对比（read/nested/nested-cached/wrapper-read）
- `/tmp/dsh-audit/scope-get-probe.mjs`：`agent.ctx.get('tools')` 的 scope 验证
- `/tmp/dsh-audit/get-signal-probe.mjs`：`ctx.get` 不触发 internal/get
- `/tmp/dsh-audit/cap-lib/`：capability-settings `lib` 的实验副本（A 补丁）

---

> 注：本报告是审核意见，不是实施记录。任何仓库改动、缓存清理、live 重启都应由用户/实施者按仓库流程执行；本次未修改任何仓库代码。
