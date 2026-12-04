# dsh-commander 增加「可指定权限策略」的可行性调研

> 日期：2026-12-04
> 范围：只读调研 + 方案设计，**未改任何代码、未安装、未重启 DSH**。
> 运行环境：DSH Desktop，CLI 包 `@deepseek-ai/dsh@0.2.2-rc.3`，profile `desktop`。
> 事实来源：安装包内 `src/`（不是记忆），路径前缀统一记为
> `DSH_NM = /Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai`
> 与仓库 `/Users/lzx/Documents/GitHub/dsh-commander`。
> 标注：**[验证]** = 读源码/配置/文档确认；**[推断]** = 由代码结构推出、未在真实插件中接线验证；**[假设]** = 需要产品决策。

---

## 0. 结论先行

1. **可行**，而且不需要改 DSH 宿主，只改 dsh-commander Host + Client。
2. 关键事实：**DSH 的会话创建入口没有权限参数**。`sessionController.create()` 只接受
   `workspaceId` / `cwd` / `sessionId` / `agentPreset`；权限是**会话日志里的运行时状态**。
   **[验证]**
3. 因此「派发 new 时用指定策略开启会话」的唯一现成做法是：
   **创建成功后、第一条 prompt 之前**，对该 live Session 调用
   `ctx.permissionPresets.set(session, presetName)`。DSH 自己的 headless 入口就是这么做的
   （`dsh-headless/src/index.ts:403`）；subagent 也有在子会话日志里播种权限事件的先例。**[验证]**
4. `attach` **天然不改**：`spawnDispatch` 的 attach 分支只投递 prompt，不碰会话设置；新逻辑只要放进
   `mode === 'new'` 分支即可（和现有 `sessionTitle` 的处理方式完全同构）。**[验证]**
5. 人手在 DSH UI 里改权限**不需要回写 commander**，但看板**不能显示"当前权限"**：
   只能显示「派发时快照」（`DispatchRecord.permissionPreset`），或干脆不显示。否则会与服务端真实状态
   不一致（DSH 没有面向 commander 的"权限已变更"推送，commander 只知道派发时写了什么）。**[推断，风险明确]**
6. 有一个必须先对齐的语义前提：**用户截图里的三种是「权限预设」= 文件沙箱模式 + 审批策略的捆绑**，
   不只是 file policy。`完全权限` = `danger-full-access` + `approval: never`（不再弹审批）；
   `只读` = `read-only` + `ask`（仍允许人工批准单次升权）。**[验证]**
7. **需求里的"这个策略"有三种可能来源**，实现方式不同（详见 §4.1）：
   - 指「指挥官会话当前选中的预设」→ 方案 A（零 UI，读 `current(commanderSession)`）；
   - 指「每次派发时人选一个」→ 方案 B（推荐主线，确认卡选择）；
   - 指「某个工作区固定用什么」→ 方案 C（设置页）。
   如果只是「新会话沿用宿主默认」——**今天已经成立，零改动**（见 §1.4 末尾）。

---

## 1. DSH 宿主策略模式：名字、语义、存储、设置入口

### 1.1 三种模式的确切名字

| 用户看到的标签（zh） | preset key | sandbox mode | approval policy | 含义 |
|---|---|---|---|---|
| 仅可查看 | `read-only` | `read-only` | `ask` | 拒绝一切文件写入（`/dev/null` 等必需 sink 除外）；更宽的尝试会走审批请求 |
| 工作区内修改 | `workspace-write` | `workspace-write` | `ask` | 只允许写会话工作区、额外白名单根目录、后端临时区；越界写需审批 |
| 完全权限 | `danger-full-access` | `danger-full-access` | `never` | 文件沙箱不限制；审批请求**确定性拒绝**（不弹窗） |

证据：

- 预设表在 `DSH_NM/dsh-base/cordis.patch.yml:264-276`，部署默认组合就是这三项；`read-only` 是
  `dsh-base` 加的（`dsh-permission-presets` 包自身默认表只有 workspace-write / danger-full-access，
  见 `README.md:49`）。
- `SandboxMode` 的封闭枚举：`DSH_NM/dsh-sandbox-policy/src/session-mode.ts:42`
  （`['read-only','workspace-write','danger-full-access']`）。
- 模式能力表：`DSH_NM/dsh-sandbox/README.md:58-60`。
- 审批策略 `ask` / `never`：`DSH_NM/dsh-user-approval/src/index.ts:64,68-71`；
  `never` 在进入交互式 waterfall 之前就拒绝（`src/index.ts:296-301`）。
- 中文标签：`DSH_NM/dsh-client-ui-permission-presets/src/client/locales.ts:12-14`；
  英文标签与设置行/选择器的分工：同包 `README.md:12,34,40`。

### 1.2 容易误解的两点（会影响产品口径）

1. **「只读」不是硬墙**。沙箱有封闭的升权阶梯：`read-only` 可升到 `workspace-write` /
   `danger-full-access`，`workspace-write` 只能升到 `danger-full-access`；执行时检查，升权需要人类批准
   （`dsh-sandbox/README.md:99`）。在 `read-only + ask` 下，模型可以请求单次升权，人批准后该次调用
   就能越界写。要「绝对不允许写」，得用 `read-only + never`，但那是 `custom` 组合，不是预设。
2. **「完全权限」同时关掉审批**。选它不只是放宽文件写，而是 `approval: never`
   （`dsh-user-approval/src/index.ts:64`），意味着该工作会话不会再向人询问任何敏感操作。
   commander 派发卡如果提供这个选项，应当像 DSH 客户端一样加一次风险确认
   （`dsh-client-ui-permission-presets/README.md:34`：可见的 Full access/Auto 选择需要各自的风险确认）。

### 1.3 存储位置：三层，不是一个"每会话配置文件"

| 层 | 存什么 | 存在哪里 | 证据 |
|---|---|---|---|
| 预设表 | 名字 → `{sandbox, approval}` 的映射 | profile 组合（`dsh-base` 默认；用户 `cordis.patch.yml` 可覆盖） | `dsh-base/cordis.patch.yml:264-276` |
| 未来会话默认 | `permission.defaultPreset` | Settings 的 volatile 字段，经 `dsh-settings` 持久化到当前 profile 的 Cordis patch | `dsh-permission-presets/src/index.ts:146-150,224-228`；包 `README.md:62-64` |
| 每个会话 | `permission/preset` + `sandbox/mode` + `approval/policy` 事件 | **会话日志本身**（append-only），由 `permissions` 投影折叠；重启靠 replay，没有独立 per-session 配置 | `dsh-permission-presets/src/index.ts:107-144`；`dsh-sandbox-policy/src/session-mode.ts:1-19,47-54` |

补充：

- 部署默认还会被环境变量影响：`DSH_PERMISSION_MODE` 同时决定 sandbox 默认和 approval 默认
  （`dsh-base/cordis.patch.yml:246,262`）。当前 desktop profile 的 patch 没有覆盖
  `permission` 条目，所以默认 preset 由「sandbox=`workspace-write` + approval=`ask`」推导为
  **workspace-write**。**[验证；与当前会话运行时显示的 workspace-write 一致]**
- 临时授权（`registerWritableRoot`）只影响 live session、不写入历史，和本次需求无关，但说明
  "权限状态以会话日志为准"（`dsh-sandbox-policy/src/index.ts:232-261`）。

### 1.4 创建会话时到底有没有策略参数？

**没有。** 这是本调研最关键的一条。

`ctx.sessionController.create()` 的请求类型只有四个字段：

```ts
// DSH_NM/dsh-api-session-controller/src/types.ts:268-277
export interface SessionCreateRequest {
  readonly workspaceId?: WorkspaceId
  readonly cwd?: string
  readonly sessionId?: SessionId
  readonly agentPreset?: string
}
```

- 实现只把 `workspaceId/cwd` 解析成 cwd，把 `sessionId/agentPreset` 继续向下传；
  没有任何 permission/sandbox 参数（`src/commands.ts:120-159`）。
- 再下一层 `ApiSessionCreateRequest` 同样只有 `sessionId/cwd/agentPreset/reusable`
  （`src/agent.ts:56-69`）。
- `agentPreset` 是 **agent 预设**（工具/人格/模型组合），不是权限预设；在
  `dsh-agent-preset` 包里没有 sandbox/permission 字段（检索 `dsh-agent-preset` 的
  `sandbox`/`permission` 只命中其文档对宿主插件的引用）。**[验证]**
- 权限默认值是在 **Agent 创建事件**里钉进去的：`permissionPresets` 监听 `agent/created`，
  对"真正全新"的会话读取 `permission.defaultPreset`，然后 append
  `permission/preset` + `sandbox/mode` + `approval/policy`
  （`dsh-permission-presets/src/index.ts:231-235,429-457`）。也就是说：
  **创建动作本身不接收策略，创建过程只负责用默认值初始化。**

> 这意味着：如果 commander 只是"想用宿主默认策略开新会话"，**今天已经成立、零改动**。
> 只有"每次派发想用不同/指定的策略"才需要新增机制。

### 1.5 运行时设置某个会话策略的 API

官方写路径是 `PermissionPresetService.set(session, name)`：

- `set` 解析 preset（未知名字抛错），必要时先过 Auto 准入；然后 append
  `permission/preset`（仅当有效预设变化），再分别用 canonical setter 写
  `sandbox/mode` / `approval/policy`（`dsh-permission-presets/src/index.ts:398-418`）。
- 两个 canonical setter：
  - `setSandboxMode(session, mode)` → `session.append('sandbox/mode', { mode })`
    （`dsh-sandbox-policy/src/session-mode.ts:53-54`）
  - `setApprovalPolicy(session, policy)` → `session.append('approval/policy', { policy })`
    （`dsh-user-approval/src/index.ts:117-120`）
- 读到当前值：`permissionPresets.current(session)`（返回 key 或 `custom`），
  `permissionPresets.catalog()` 返回可选列表 + 默认项
  （`dsh-permission-presets/src/index.ts:291-298,343-345`）。
- `ctx.sandboxPolicy` 只有读取（`resolve` / `overrideOf`）和 `registerWritableRoot`，
  **没有** set mode 方法（`dsh-sandbox-policy/src/index.ts:208-220,244-270`）。
- `/permission <preset>` 命令走的是同一个 `apply` 写路径，但审批那一跳用的是
  `ctx.approval.setPolicy(agent, policy)`（会给下一步注入一条"策略已切换"的模型可见消息），
  而 `set()` 用的是 `setApprovalPolicy(session, policy)`（只写事件、不注入通知）
  （`dsh-permission-presets/src/index.ts:254-275,398-418`）。
  **派发路径应当用 `set()`**，否则新会话第一条 prompt 之前会多出一条切换通知。

**官方先例（强证据）**：`dsh-headless` 在 Agent 创建完成后、提交任务之前执行

```ts
// DSH_NM/dsh-headless/src/index.ts:403-406
if (permissionMode !== undefined && permissions !== undefined) permissions.set(agent.session, permissionMode)
if (approvalPolicy !== undefined && approval?.overrideOf(agent.session) !== approvalPolicy) {
  setApprovalPolicy(agent.session, approvalPolicy)
}
```

这正是 commander 需要的模式：**先创建、后 set、再 prompt**。另一条先例是 subagent：通过
`ctx.get('permissionPresets')?.current(parent.session)` 读取父会话预设，并直接在子会话日志
append 权限事件（`dsh-subagent/src/child-agent.ts:249-255,267-279`），证明 Host 插件可以软拿到
该服务，并且"往新会话日志里预置权限"是官方认可的机制。

### 1.6 现在 DSH UI 是怎么改的（决定了"人手改不改要通知 commander"）

- **General Settings 的默认权限行**：只写 `permission.defaultPreset`，只影响**之后创建**的会话，
  "changing it never switches or rewrites the current session"
  （`dsh-client-ui-permission-presets/README.md:40`）。
- **composer 权限控件 / `/permission` 选择器**：切换**当前会话**；一次选择就是提交
  `/permission <preset>` 命令行，Host 通过 `permissionPresets` 的 `apply` 写会话事件，
  客户端通过 `permissions` 投影确认（`README.md:12,34`）。
- 无论哪种，**都不会通知 commander**。DSH 没有"权限变更 → 外部插件"的推送；只有会话事件
  `session/event`（commander 已经全局订阅，`index.ts:282`）。所以"不回写、不同步"在机制上是
  默认行为，不需要额外做什么；代价是 commander 无法实时知道人手改动后的值。

---

## 2. dsh-commander 当前派发流程与参数

### 2.1 调用链

```
commander_task_dispatch (tools/index.ts:942-1017)
  └─ dispatchService.dispatchTask (dispatch/service.ts:972-1104)
       ├─ 首次调用：算候选 → decisions.create(...) → 恒返回 needs_confirmation
       │             （AUTO_DISPATCH=false，config.ts:90；全确认是产品决策）
       └─ 确认调用（带 decisionId + confirmTarget）
            └─ finishDispatch (service.ts:290-526)
                 ├─ attach 占用校验（同会话已有其它任务则拒绝）
                 └─ spawnDispatch (dispatch/spawn.ts:76-140)
                      ├─ mode=new:
                      │   1. sessionController.create({ workspaceId })        spawn.ts:87-89
                      │   2. sessionController.rename({ sessionId, title })  spawn.ts:99-110
                      │   3. runAutoCapability(..., policy:'auto')           spawn.ts:113-122  ← 能力筛选，不是权限
                      └─ mode=attach: 只校验 sessionId，下面直接 prompt
                      └─ sessionController.prompt({sessionId, content})      spawn.ts:127-137
```

### 2.2 现有参数传递（有没有可复用的权限字段？）

| 参数 | 从哪来 | 落到哪 | 和权限的关系 |
|---|---|---|---|
| `workspaceId` | 确认卡 / 候选 | `sessionController.create({workspaceId})` | 决定 cwd，从而决定 `workspace-write` 的边界；**不是**权限策略 |
| `mode` (`new`/`attach`) | 确认卡 / 候选 | 决定走 create 还是直接 prompt | 本次设计只用它区分是否套策略 |
| `sessionTitle` | 派发工具参数 | 仅 new 时 `rename` | 与权限同构的"仅 new 生效"先例 |
| `capabilityNeeds` | 派发工具参数 | `runAutoCapability` | **能力筛选**（工具/插件开关），不是文件权限 |
| `requestId` | 派发工具参数 | prompt 幂等键 | 无关 |
| `capabilityPolicy` | 工作区配置 | `runAutoCapability` 的 `policy` | **命名陷阱**：它是"能力策略"，见 `schema.ts:151-161`、`locales.ts:157`（"能力策略（new 派发统一筛选）"） |

**结论：没有现成的 policy/sandbox 字段可复用。** 尤其不要把 `capabilityPolicy` 当成权限策略；
两者是不同子系统（能力面板 vs 文件沙箱/审批）。

### 2.3 attach 分支现在会改会话设置吗？

不会。`spawnDispatch` 的 attach 分支只校验 `sessionId` 非空（`spawn.ts:124-126`），然后直接
`prompt`（`spawn.ts:127-137`）；没有 create、没有 rename、没有 capability apply。
**所以"attach 沿用会话现有设置"今天是天然成立的。**

### 2.4 其他会创建会话、但不是任务派发的地方（边界）

| 位置 | 用途 | 是否应套本次策略 |
|---|---|---|
| `session/binding.ts:213-233` | 指挥官会话"绑定到新会话" | 不应；这是指挥官自己的会话，不是工作会话 |
| `rotation/service.ts:301-315` | 指挥官会话换任（交接） | 不应；同上。若产品想让换任继承指挥官策略，是另一个需求 |
| `dispatch/spawn.ts` 的 `mode=new` | 工作会话派发 | **本次唯一目标** |

注意：换任/绑定新建的会话仍走 DSH 默认 preset。若将来要求"工作会话换任也保持派发策略"，
本方案不覆盖（当前工作会话也没有换任机制，只有指挥官会话有）。

---

## 3. 可行性判断

### 3.1 技术结论

| 问题 | 结论 | 依据 |
|---|---|---|
| 能否在创建会话时指定策略？ | **不能**（无参数）；只能创建后立即写会话事件 | §1.4；headless 先例 §1.5 |
| 创建后写是否来得及？ | **来得及**。新会话没有收到 prompt 就不会有 turn，也不会执行任何工具；`create` 返回后、`prompt` 之前写事件是安全的。写事件本身同步、无需等回合 | `spawn.ts:87-137` 的顺序；headless 在首个 turn 前 set（`src/index.ts:403-407`） |
| 需不需要改 DSH 宿主？ | **不需要**。`ctx.get('permissionPresets')` + `set()` 是公开 Host API；headless/subagent 已在用 | §1.5 |
| attach 不改是否天然成立？ | **是**。把调用放进 `mode==='new'` 分支即可 | §2.3 |
| 人手改动不回写会不会导致看板不一致？ | **会**，前提是看板显示"当前权限"。只能显示"派发时快照"或不显示 | §3.2-6 |
| 失败时怎么办？ | 建议 **fail closed**：请求了非 inherit 策略但应用失败 → 派发失败/任务 blocked，不静默用更宽的默认继续 | 见 §4.4 |

### 3.2 风险与边界（必须在方案里写死）

1. **语义是 preset 不是 file-only**：选择 `danger-full-access` 会连带 `approval: never`。
   如果产品只想改文件沙箱、保留审批，需要只写 `sandbox/mode`，但 DSH UI 会显示 `custom`
   （`permissionPresets.current` 无法匹配任何预设），并且需要单独决定审批策略。**建议沿用 preset 语义**
   （与宿主 UI 一致），并在文案里说清"完全权限 = 不再弹审批"。
2. **`read-only` 可被人工批准升权**：`ask` 下模型可以请求更宽的单次模式；"只读"不是不可逾越的墙。
   如果业务要求"绝对只读"，只能 `read-only + never`（custom），这不是预设，UI 也不提供。
3. **应用失败的窗口**：`create` 返回后到 `set` 完成之间，会话存在但还没有 prompt，不会执行工具；
   因此没有实际的越权执行窗口。但**不要在 create 与 set 之间投递任何 prompt**。
4. **失败处理要 fail closed**：如果 `permissionPresets` 缺失、preset 名字不认识、或 `set` 抛错，
   继续派发会让会话跑在宿主默认（通常更宽）策略下 —— 用户以为设置了 `read-only`，实际是
   `workspace-write`。建议 `spawnDispatch` 返回 `permission_apply_failed`，任务进 blocked。
   `inherit` 时不做任何事，因此不受影响。
5. **孤儿会话**：失败发生在 `create` 之后时会留下一个没有 turn 的空会话。现有 `delivery_failed`
   路径也有同样问题（`spawn.ts:127-137`），不是新风险；可在失败信息里带上 sessionId。
6. **看板一致性**：DSH 不会把 `/permission` 变更推给 commander。若看板要显示"当前权限"，
   只能靠 commander 已有的 `session/event` 订阅（`index.ts:282`）折叠最后一个
   `permission/preset`/`sandbox/mode`/`approval/policy`，但 `custom`/`auto` 的推导需要 catalog，
   冷会话也不一定有 live Agent；成本高、收益低，且用户明确说"不需要通知"。**建议只存派发快照，
   标注"派发时"，或不显示。**
7. **`auto` 预设不要开放给工作会话**：它是当前会话的 Auto review 实验集成，带准入检查
   （`dsh-permission-presets/src/index.ts:300-316`）。派发选项应使用 `catalog().defaultOptions`
   （配置预设，不含 auto）。
8. **平台差异**：Windows 下 `workspace-write` 的额外目录只对 harness 文件工具生效，沙箱子进程
   仍只看工作区（`dsh-sandbox-policy/README.md:49`）。跨平台产品文案不要把 `workspace-write`
   说成"任何写入都按白名单"。

### 3.3 结论

**可行（无需改 DSH）**，但必须先做两个产品决策：

- **策略来源**：跟随指挥官当前会话？每次派发显式选择？按工作区固定？
- **语义**：用 DSH 的权限预设（sandbox+approval 捆绑），还是只改文件沙箱（会变成 `custom`）？

---

## 4. 建议实现方案

### 4.1 策略来源与字段放置：四种方案对比

| 方案 | 字段放哪 | 优点 | 缺点 | 建议 |
|---|---|---|---|---|
| **A. 跟随指挥官当前预设** | 不落新字段；spawn 时读 `permissionPresets.current(commanderAgent.session)` | 零 UI、零契约改动；人手在 DSH UI 改完，下一次派发自然生效（符合"不回写"） | 隐式、易误伤：指挥官会话若设为完全权限，所有新工作会话都变完全权限；无法按任务区分 | **只适合做 0.5 天技术验证**，不建议作为最终产品语义 |
| **B. 派发确认卡显式选择**（推荐） | `commander_task_dispatch.permissionPreset`（可选）→ `PendingDecision.permissionPreset` → `DispatchRecord.permissionPreset` | 语义最准（"这次派发用什么权限"）；人类在环；可审计；attach 天然跳过 | 需要改确认卡协议、决策存储、spawn；工作量最大 | **推荐主线** |
| **C. 工作区配置** | `WorkspaceRecord.permissionPreset`（`inherit` 或预设名），设置页编辑 | 与现有 `capabilityPolicy` 同构；人手专用；可作为 B 的默认值兜底 | 粒度粗（整个工作区一个策略）；每个任务不能不同 | **推荐作为 B 的默认值**；单独做也可行 |
| **D. 任务卡字段 / goal 文本** | `TaskRecord` 或 prompt | 看起来"跟着任务走" | 任务跨多轮，策略属于"某一轮"而非任务；board PATCH 契约只允许 priority/title（`AGENTS.md` 明确）；goal 文本由模型写、不可校验、会泄漏进工作 prompt | **不推荐；goal 文本禁止** |

**推荐：B + C 组合**：工作区配置提供默认值（`inherit` = 不覆盖宿主默认），派发确认卡允许本次覆盖；
字段名统一用 **`permissionPreset`**（不要叫 `policy`，避免和 `capabilityPolicy` 混淆）。
**优先级（从高到低）**：确认卡本次选择 → 工具参数（若开放）→ 工作区配置 → `inherit`（不调用 `set`，
完全跟随宿主默认）。

### 4.2 UI 入口

**推荐：派发确认卡（`client/DispatchCard.tsx:49-120`）加一个"新会话权限"选择器。**

- 只在最终目标 `mode === 'new'` 时显示；切到 attach 时隐藏/禁用（文档写明"attach 不改"）。
- 选项来自 Host 快照里的 `permissionPresets.catalog().defaultOptions`（不含 auto）；
  显示 DSH 的 label（`仅可查看 / 工作区内修改 / 完全权限`）。
- 默认值 = 工作区配置（C）；工作区没配则显示"跟随宿主默认"。
- 选择 `danger-full-access` 时，沿用 DSH 的风险确认语义（至少一句"该会话不再弹审批"）。
- 结果用现有 `[dispatch-confirm]` 文本携带，例如：
  `target=workspaceId:ws_1;mode:new` + `policy=read-only`
  —— **不新增确认路由**，仍走 `POST /commander/message`（`client/dispatch.ts:209-257`）。

**次选：设置页（Settings > Workspaces）**加"默认权限"下拉（方案 C）。如果不想动确认卡，这是
最小可见入口；但它只能按工作区固定，满足不了"这次派发只读、下次完全权限"。

**不建议把权限选择交给模型**（工具参数由 commander 自己填）。如果要支持"用户口头说'这单只读'，
指挥官自动带策略"，可以**额外**开放工具参数，但必须：
- 只允许 `catalog().defaultOptions` 里的名字；
- 在确认卡上显著显示将使用的策略；
- `danger-full-access` 仍需人工在卡上确认。
否则模型可以自行给工作会话提权。

### 4.3 Host 改动点（方案 B 的最小实现）

1. **新增 `src/host/session/permission.ts`**（纯软依赖，保持 Host 零运行时依赖）：
   ```ts
   // 形状来自 DSH 0.2.2-rc.3，不 import @deepseek-ai/*
   interface PermissionPresetsLike {
     resolve(name: string): unknown
     set(session: unknown, name: string): void
     catalog?(): { defaultOptions: Array<{ value: string; name: string; description?: string }>; defaultPreset: string }
   }
   export async function applyPermissionPreset(input: {
     ctx: CordisContext
     sessionId: string
     preset: string
   }): Promise<{ ok: true } | { ok: false; code: 'permission_service_missing' | 'permission_preset_unknown' | 'permission_apply_failed'; message: string }>
   ```
   - `ctx.get('permissionPresets')` 取服务；`undefined` → 失败（除非调用方决定 inherit 不调用）。
   - `preset` 先用 `resolve()` 校验，未知直接失败，不要先建会话。
   - 取 Session：`ctx.get('agents')?.get?.(sessionId)?.session`（参考 `deliver.ts:151-165` 的
     live registry 优先 / `sessionController.resolveAgent` 兜底）。
   - `service.set(session, preset)`；同步调用，无需 await。
   - **不要**用 `ctx.approval.setPolicy(agent, ...)` 或 `sessionController` 的 prompt 去"通知"权限变化：
     前者会注入一条模型可见的切换消息，后者会变成用户消息；`set()` 才是静默写会话事件。
2. **`dispatch/spawn.ts`**：
   - `SpawnInput` 增加 `permissionPreset?: string`；`SpawnErrorCode` 增加
     `permission_service_missing` / `permission_preset_unknown` / `permission_apply_failed`。
   - 在 `mode === 'new'` 分支，`create` 成功之后、`rename`/`runAutoCapability`/`prompt` 之前调用
     `applyPermissionPreset`；失败直接返回（不要继续 prompt）。
   - `mode === 'attach'` 分支**不加任何调用**。
   - `SpawnResult` 可选返回 `permissionPreset`（便于工具回显/审计）。
3. **`dispatch/decisions.ts`**：`PendingDecision` 增加 `permissionPreset?: string`（内存，TTL 同现有决策）。
4. **`dispatch/service.ts`**：
   - `DispatchTaskArgs` 增加 `permissionPreset?: unknown`；首调用解析、校验、存进 `decision.create(...)`。
   - `finishDispatch` 把它传给 `spawnDispatch`。
   - 新增 `pinPendingPreset(taskId, preset)`（供确认卡协议用，见 4.3-6）。
5. **工具定义 `tools/index.ts:942-1017`**：`parameters` 增加可选
   `permissionPreset: { type: 'string', description: ... }`；`dispatched` 输出 schema/render
   增加该字段（可选，但建议）；描述里写清"仅 mode=new 生效，attach 不改"。
6. **确认卡协议（不新增路由）**：
   - 客户端 `buildAdoptMessage/buildCustomMessage` 增加 `policy=<preset>` token。
   - `api/routes/handlers.ts:571-607` 的 `parseDispatchConfirmEnvelope` 增加 `policy?: string`。
   - `handleMessagePost` 在注入 commander 前，用 `deps.pinPendingPreset?.(taskId, policy)` 把选择
     **钉到当前 pending decision**（Host 侧），这样 commander 模型不需要把 policy 再转述进工具参数；
     模型仍只解析 decisionId/taskId/target（建议在 system prompt 加一句「policy 由 Host 处理，不要自己传」）。
   - `ApiDeps`（`api/server.ts:53-...`）增加 `pinPendingPreset?: (taskId: string, preset: string) => boolean`，
     在 `index.ts:511-522` 装配。
   - 校验放在 Host：只在有 pending decision、preset 在 catalog 内、target 是 new 时接受；否则 400。
     这保证"客户端只能从 Host 允许的预设里选"。
7. **快照暴露选项**（用于卡片渲染）：
   - `api/state.ts` 的 `buildWorkspaceViews` 旁边增加 `permission` 字段（`options`/`defaultPreset`），
     由 `ctx.get('permissionPresets')?.catalog()` 读取；服务缺失时返回 `null`，客户端隐藏选择器。
   - 客户端 `types.ts`/`state.ts` 增加对应类型与默认值；i18n 两份字典同改。
8. **审计/显示**：
   - `schema.ts:346-390` 的 `DispatchRecord` 增加 `permissionPreset?: string`，`isDispatchRecord`
     （`schema.ts:727-740`）加可选校验；`handlers.ts:83-84,143-144` 已经把整个 record 返回，
     客户端 `TaskDispatchDetailView`（`types.ts:483-507`）加字段即可在抽屉显示"派发时权限"。
   - 若要显示人类可读 label，客户端用 catalog 的 `name` 映射；不要显示"当前"。

> 方案 C 的最小实现（如果先不做卡片）：只做 1/2 + `WorkspaceRecord.permissionPreset` +
> `WorkspacePatchItem`（`api/validation.ts:291-313`）+ `buildWorkspaceViews`（`api/state.ts:124-157`）
> + Settings UI 下拉。spawn 读工作区记录；没有配置或 `inherit` 就不调用。

### 4.4 attach 如何跳过

- 代码位置只有一个：`spawnDispatch` 的 `if (input.target.mode === 'new') { ... }`（`spawn.ts:85-126`）。
- attach 分支保持现状（只 prompt）。不要在 `finishDispatch`、`prompt` 之后、或状态机里写权限。
- 同会话的 review 续派（`mode=attach`）因此永远沿用会话现有策略；这正是需求要的。

### 4.5 如何避免覆盖人手改动

- **只在"新建会话"这一刻写一次**；之后任何 dispatch/attach/report/status 都不再写。
- 不在后台做"策略同步/纠正"；不读回人类改动再写回。
- 如果同一任务下一轮又 `new` 了一个新会话，给**新会话**写策略是预期行为；旧会话不动。
- `mode=new` 的判定必须在 `spawn` 内完成（而不是在客户端/工具参数里相信模型），
  防止模型误把 attach 当 new 或反之。
- 不要用"临时改 `permission.defaultPreset` 再恢复"的做法：`defaultPreset` 是进程级设置，
  并发创建会串味，还会污染用户的 General Settings（`dsh-permission-presets/README.md:62-64`）。

### 4.6 显示与一致性

| 方案 | 一致性 | 建议 |
|---|---|---|
| 不显示权限 | 无问题 | 最省事；如果用户只看任务卡，够用 |
| 显示 `DispatchRecord.permissionPreset`（标注"派发时"） | 历史事实，永不过期 | **推荐**；放在任务抽屉的派发明细里，不放在卡片"当前状态"上 |
| 显示实时 `current(session)` | 需要 live Agent + 投影/catalog；冷会话不可得；且需要监听 `session/event` | 不推荐 v1；与"不需要通知"冲突 |
| 把任务字段当"当前权限" | 人手一改就失真 | 禁止 |

补充：commander 已有全局 `session/event` 订阅（`index.ts:282`；事件形状参考
`session/commander-events.ts`），技术上可以折叠最后一个 `permission/preset` 做实时显示，
但 `custom`/`auto` 的推导需要 catalog，且冷会话读不到 live Agent。若以后要做，建议
**显示"最近一次已知值"并明确标注来源/时间**，而不是假装是权威当前值。

### 4.7 测试建议

- 单元（Host）：
  - `spawnDispatch` new：fake `permissionPresets.set` 被调用一次，参数是选定 preset，且发生在
    `prompt` 之前（用调用顺序断言）。
  - attach：`permissionPresets.set` **0 次**；`create` 0 次。
  - preset 未知 / 服务缺失 / `set` 抛错：返回失败，任务 blocked，prompt 不被调用。
  - `inherit` / 未配置：不调用 set，派发成功。
- 单元（Client）：卡片只在 new 显示选择器；生成的 `[dispatch-confirm]` 文本包含 `policy=`；
  attach 不包含；i18n 两份字典齐全（现有 `locales.test.ts` 会检查 key 对齐）。
- 协议：`parseDispatchConfirmEnvelope` 解析 `policy=`；无 pending / 非法 preset → 400 且不写会话。
- 集成/e2e：用假 `permissionPresets` 记录 set 调用即可；不要连真实宿主（本轮约束不装不重启）。

### 4.8 工作量估计（熟悉本仓库的开发者，人天）

| 方案 | Host | Client | 测试 | 合计 |
|---|---|---|---|---|
| A. 跟随指挥官当前预设（技术验证） | 0.3 | 0 | 0.2 | **0.5** |
| C. 工作区默认（设置页） | 0.5–0.8 | 0.3–0.5 | 0.3 | **1–1.5** |
| B. 派发确认卡（推荐主线） | 0.8–1.2 | 0.5–0.8 | 0.5 | **1.8–2.5** |
| B + C 合起来（推荐落地） | — | — | — | **2–3** |
| 上游给 `session.create` 加参数（不在本仓库） | DSH 源码 + 发布 | — | — | 另计，且需要 DSH 发版 |

> 估算不含发布/安装/重启（本轮明确不做）。B 的主要成本在"确认卡 → Host decision pin"这条协议，
> 不在 spawn 本身；spawn 的改动很小（headless 已验证过）。

---

## 5. 最小改动路径（建议按阶段）

### P0（0.5 天，先验证机制）
- 在 `spawnDispatch` 的 new 分支，读**指挥官会话当前预设**并 `set` 到新会话；
- 加单测证明 new 写、attach 不写；
- 不改 UI、不改 schema、不改协议。
- 目的：证明 `ctx.get('permissionPresets').set()` 在真实派发链路里生效（这条已被 headless 源码
  证明，但 commander 的 create 路径是 `sessionController.create`，值得用测试钉一次）。

### P1（2–3 天，产品化）
- 工作区配置 `permissionPreset`（设置页下拉）+ spawn 读取；
- 确认卡选择器 + `policy=` 协议 + Host pin + 审计字段；
- 失败 fail-closed；attach 永不写；抽屉显示"派发时权限"；
- 不显示实时权限。

### P2（可选，不建议本轮）
- 模型工具参数（在确认卡显示的前提下）；
- 实时权限显示（需 catalog + 冷会话读取）；
- 工作会话换任继承策略（当前无此机制）。

---

## 6. 证据索引

### DSH 宿主（安装包内）

| 结论 | 文件:行 |
|---|---|
| 三种预设及默认组合 | `DSH_NM/dsh-base/cordis.patch.yml:240-276` |
| SandboxMode 枚举 | `DSH_NM/dsh-sandbox-policy/src/session-mode.ts:42` |
| setSandboxMode 写事件 | `DSH_NM/dsh-sandbox-policy/src/session-mode.ts:47-54` |
| sandbox resolve / overrideOf / 无 setter | `DSH_NM/dsh-sandbox-policy/src/index.ts:208-220,244-270` |
| approval ask/never 语义 | `DSH_NM/dsh-user-approval/src/index.ts:64,68-71,117-120,296-301` |
| permissionPresets.set 写路径 | `DSH_NM/dsh-permission-presets/src/index.ts:398-418` |
| agent/created 默认钉入 | `DSH_NM/dsh-permission-presets/src/index.ts:231-235,429-457` |
| catalog / current | `DSH_NM/dsh-permission-presets/src/index.ts:291-298,343-345` |
| 默认设置命名空间 | `DSH_NM/dsh-permission-presets/src/index.ts:146-150,224-228`；包 `README.md:62-64` |
| 创建会话无权限参数（API） | `DSH_NM/dsh-api-session-controller/src/types.ts:268-277` |
| 创建会话无权限参数（实现） | `DSH_NM/dsh-api-session-controller/src/commands.ts:120-159` |
| 创建会话无权限参数（下层） | `DSH_NM/dsh-api-session-controller/src/agent.ts:56-69` |
| 先创建后 set 的官方先例 | `DSH_NM/dsh-headless/src/index.ts:388-407` |
| 插件软取服务并播种子会话 | `DSH_NM/dsh-subagent/src/child-agent.ts:249-255,267-279` |
| UI 默认行只影响未来会话 | `DSH_NM/dsh-client-ui-permission-presets/README.md:40` |
| composer/`/permission` 切当前会话 | `DSH_NM/dsh-client-ui-permission-presets/README.md:12,34` |
| 中文标签 | `DSH_NM/dsh-client-ui-permission-presets/src/client/locales.ts:12-14` |
| 沙箱能力表 / 升权阶梯 | `DSH_NM/dsh-sandbox/README.md:58-60,99` |
| 子系统文档 | `DSH_NM/dsh/docs/subsystems/permission-presets.md`、`sandbox.md`、`approval.md` |

### dsh-commander 仓库

| 结论 | 文件:行 |
|---|---|
| 派发工具参数 | `packages/dsh-commander/src/host/tools/index.ts:942-1017` |
| 派发入口 / 确认路径 | `packages/dsh-commander/src/host/dispatch/service.ts:972-1104` |
| finishDispatch → spawn | `packages/dsh-commander/src/host/dispatch/service.ts:290-526` |
| create / rename / capability / prompt 顺序 | `packages/dsh-commander/src/host/dispatch/spawn.ts:76-140` |
| attach 只 prompt | `packages/dsh-commander/src/host/dispatch/spawn.ts:124-137` |
| 未决决策结构 | `packages/dsh-commander/src/host/dispatch/decisions.ts:39-67` |
| 全确认常量 | `packages/dsh-commander/src/host/config.ts:90` |
| 现有"能力策略"（命名陷阱） | `packages/dsh-commander/src/host/schema.ts:151-161,231-252`；`client/locales.ts:157` |
| 派发记录结构 | `packages/dsh-commander/src/host/schema.ts:346-390`；校验 `:727-740` |
| 工作区配置读写 | `packages/dsh-commander/src/host/api/validation.ts:291-313`；`api/state.ts:124-157` |
| 确认卡协议解析 | `packages/dsh-commander/src/host/api/routes/handlers.ts:571-607,625-660` |
| 任务详情返回 dispatches | `packages/dsh-commander/src/host/api/routes/handlers.ts:83-84,143-144` |
| 确认卡 UI | `packages/dsh-commander/src/client/DispatchCard.tsx:49-120` |
| 确认卡消息构造 | `packages/dsh-commander/src/client/dispatch.ts:209-257` |
| 派发明细视图 | `packages/dsh-commander/src/client/types.ts:483-507` |
| live Agent 获取先例 | `packages/dsh-commander/src/host/session/deliver.ts:151-165` |
| 全局 session/event 订阅 | `packages/dsh-commander/src/host/index.ts:282` |
| 指挥官绑定/换任创建会话（非工作会话） | `packages/dsh-commander/src/host/session/binding.ts:213-233`；`rotation/service.ts:301-315` |

---

## 7. 未验证项与限制

- 本轮没有在真实 DSH 进程里接线调用 `ctx.get('permissionPresets')`；结论基于同版本源码里的
  headless/subagent 用法，**未运行验证**（约束：不装、不重启、不改代码）。
- 未验证 `permissionPresets.catalog()` 从 commander Host 调用时的返回值在"未挂载该插件"的
  deployment 下的具体形态；方案里已按"服务缺失 → 隐藏选项 / inherit 不动作"处理。
- 未验证 `sessionController.create` 是否会在未来版本增加权限参数；建议在实现时把"读 catalog +
  resolve 校验"放在运行时，而不是硬编码三个名字，以适配自定义预设表。
- 未评估"人手在会话运行中切换权限"对 commander 注入/状态机的交互；按需求这不需要同步，
  但若将来要做实时显示，需要额外设计。
- 未评估 `danger-full-access` 在 Desktop/macOS 上的实际沙箱行为（那是 DSH 执行层的事）；
  本方案只负责把预设写进会话日志。
