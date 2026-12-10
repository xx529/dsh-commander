# 看板依赖档位切换 · 交互与接口设计

> 日期：2026-12-09
> 状态：**设计稿（等用户确认后才实现；本轮不改功能代码、不发版、不装插件）**
> 上游决策：`docs/architecture/dependency-gate-acceptance-review-v2-2026-12-09.md`（边级档位已采纳）
> 基线：`dsh-commander` v0.3.12（`BoardPage.tsx` / `TaskModal.tsx` / `styles.ts` 现实现）
> 目标：在任务板上**增加 / 修改**每条依赖边的放行档位（两档：`done` 验收后 / `report` 报告后），不改三行身份栅格与工作区 chip 的自适应规则。
>
> **2026-12-09 批注（待确认）**：用户提出档位收敛为 `done` / `report`，删除 `none`，并让 `report` 成为自动续跑的解锁点。冲突核查见 **§12**（结论未改）。
> **2026-12-09 交互定稿**：用户选定 **点依赖 chip 直接弹浮层改档（方案 B）**，不再强制先进抽屉；主案两档，三档仅作回溯对照。交互细节、浮层/底部面板、键盘与图片索引见 **§13**；§2.3 / §3.2 / §3.4 的旧交互由 §13 取代；§4/§5/§8/§9 中与 `none` 相关的条目以 §12.7 的两档 delta 为准（§12 正文未改）。

---

## 0. 结论先行

| 问题 | 设计决定 |
|---|---|
| 档位在哪露出 | **卡片：只读依赖条**（第 4 行）；**chip 浮层：快捷改档**（§13，主编辑面）；**抽屉：完整关系/审计**；**连线：只读视觉区分** |
| 为什么不在卡上直接改 | 570 档卡片内容宽实测只有 **136px**，两档分段也放不下；卡片是 `role=button`，所以用锚定浮层/底部面板而非卡内控件 |
| 缺省 done 与显式 done 是否区分 | **卡片不区分**；抽屉依赖行用中性「默认」小标区分，历史里能看到谁改过 |
| 谁可改 | **只有人**（人专用路由，不注册为模型工具）；指挥官建边只能写 `done`，带 `unlock` 直接拒绝 |
| 改完是否二次确认 | **放宽才确认**（done→report，可能让下游提前开工）；收紧（→done）立即生效 + 5 秒撤销 |
| 数据形态 | `TaskRecord.unlock?: Record<depId, 'done' \| 'report'>`；缺省=done；键必须是 `dependsOn` 子集；无迁移（§12.7） |
| 主要新增接口 | `POST /commander/tasks/:id/dependencies/:depId/unlock`（人专用）+ TaskView 增 `dependencyEdges[]` |

---

## 1. 现状基线（设计必须避开的既有约束）

### 1.1 卡片结构（`BoardPage.tsx` 约 900–1040 行、`styles.ts` 604–900 行）

```
.dshc-board-card                     ← container-type: inline-size; container-name: card
├─ .dshc-board-card-head             ← 标题（2 行 clamp） + 右上徽标（待确认/未读/待报/排队中/继续派发）
├─ .dshc-board-card-identity         ← 三行身份：工作区 / 需求 / 会话，每行 16px + 2px gap
│   ├─ workspace 行：.dshc-ws-chip（width:max-content；max-width:min(196px, 100% - 30px)）
│   ├─ requirement 行：字段按钮 + 右侧固定宽度状态列（52/46/42px）
│   └─ session 行：字段按钮 + 右侧轮次
├─ .dshc-board-card-block            ← 可选：受阻原因
├─ .dshc-board-card-foot             ← 时长 · 步数 · 时间 | 能力；hover 时右侧被操作图标接管
└─ .dshc-board-card-actions          ← 绝对定位在右下，hover/focus 才出现
```

关键不变量（`docs/validation/workspace-chip-autowidth-2026-12-09/REPORT.md` 实测）：

- 三行 icon 左缘对齐到卡片内 **+13px**，文本起点 **x=64**（570 档 x=56）；状态列右缘 = 行右缘。
- 工作区 chip 宽随文本走，超过 `min(196px, 行宽 - 30px)` 才省略；30px 是未读徽标预留位。
- 容器查询只在 `max-width: 208px` / `185px` 收紧字号与状态列宽，**不折叠三行**。

### 1.2 依赖现状

- 卡片**不显示**依赖（`DependencyGate` 组件存在但未被 `BoardPage` 引用，是 dead code；只有 hover 时 `DependencyOverlay` 画连线）。
- 抽屉 `TaskModal` 的依赖区是只读：`DependencyRows` 显示 dot + 标题 + 状态（`TaskModal.tsx:282-325`）。
- 依赖边颜色只按上游是否 `done` 分 waiting/ready（`BoardDependencies.tsx:126`）。
- 人**没有任何**改依赖关系或放行条件的入口；`dependsOn` 只能指挥官通过 `set_dependencies` 改。

### 1.3 三档实测宽度（本设计的硬约束）

来自 `docs/validation/workspace-chip-autowidth-2026-12-09/metrics-{1440,1100,570}.json`：

| 视口 | 单卡外宽 | 内容宽（减 24 padding + 2 border） | 工作区 chip 上限 |
|---:|---:|---:|---:|
| 1440 | 252.39 | **226.39** | 196 |
| 1100 | 184.39 | **158.39** | 128.39 |
| 570 | 162.00 | **136.00** | 106 |

> 此前文档写的 228 / 160 / 138 是**未扣 2px 边框**的近似；本轮按真实 `getBoundingClientRect` 改为 226.4 / 158.4 / 136，mock 与截图统一用这组值。

**结论**：依赖条的可用宽度就是 226.4 / 158.4 / 136；任何设计都不能在这三档里把行撑出横向滚动（现有 harness 断言 `row.scrollWidth <= row.clientWidth + 1`）。

---

## 2. A）呈现设计

### 2.1 三个露出面（组合，不是三选一）

| 面 | 作用 | 可编辑 | 出现条件 |
|---|---|---|---|
| **卡片依赖条**（第 4 行） | 一眼看到这张卡被谁挡着、档位是什么 | 点 chip 弹**快捷浮层**（§13） | `dependsOn.length > 0`（只看入边；出边用标题徽标「阻塞 N」） |
| **chip 快捷浮层**（新增，主编辑面） | 改这一条边的档位：当前值、两档选择、恢复默认、去抽屉 | 是 | 点有依赖的 chip |
| **抽屉依赖区**（次级） | 看整条依赖关系、审计、将来的删边/手动放行；也可逐边改档 | 是 | 浮层「打开完整依赖抽屉」或卡片详情 |
| **连线覆盖层**（只读） | 看整条链时区分验收/报告 | 否 | hover / focus 一张卡时 |

被否掉的两种方案：

- **上游 chip 旁标注**：卡片身份区三行里没有"上游 chip"，只有工作区/需求/会话；要加上游只能挂到标题右侧，会和动作徽标抢位置，且改变三行栅格的宽度计算。**不做**。
- **卡内联选择器**：570 档内容宽 136px，三档文字选择器最小约 150px，必溢出；卡又是 `role=button`，内嵌可编辑控件会引入焦点/误触问题。**不做**。

### 2.2 卡片依赖条（新增，只读）

#### 视觉规格

```
[icon 16px][gap 6px]  [DepChip A · 报告][4px][DepChip B · 验收]  ...  [+2]        [阻塞 2 →]
```

- 位置：`.dshc-board-card-identity` **之后**、`.dshc-board-card-block` 之前；**不放进 identity 容器**，避免把它「三行、每行 16px」的语义扩成四行。
- 高度 16px + 与上一行 2px gap（沿用三行身份的行高/间距变量）；**只给有依赖的卡加 18px**（截图实测 123 → 141），无依赖卡高度不变。
- 570 实测：依赖条与底行各自 `scrollWidth == clientWidth`（136/136），能力计数完整，不挤底行；代价是卡片高度 +18px，列容量少 0–1 张。
- 左列复用 16px icon 栅格（icon = 链条），文本起点仍是 22px —— 与三行身份形成同一条扫描线，视觉上不是"新增一段"，而是"身份区第 4 行"。
- **不复用** `.dshc-ws-chip`（避免动 196/30 规则），新建 `.dshc-dep-chip`。
- 依赖条**只展示入边**（本任务等谁）。
- 出边（谁等本任务）不再塞进依赖条，而是标题行徽标 `阻塞 N`：`N` = 未终结下游中、档位为 done/report 且当前未满足的边数（`none`、已终结下游、已满足边都不计）；本任务已 `done` 时 `N=0`，不显示。放标题徽标区的原因：这是"你去验收/推进就能解锁别人"的动作提示，和「待报 / 未读 / 待确认」同类；同时把 20px 宽度还给依赖 chip（1100 放不下第二枚的直接原因）。
- 排序：先 `blocking=true` 的未满足门控边（按 `updatedAt` 旧→新），再已放行的门控边。两档下没有 `none`/顺序态。
- 每枚 chip：`[状态点] 上游短标题 · 档位词`；状态点颜色沿用依赖 dot 语义（review=评审色，done=绿，blocked=红，cancelled=灰）。

#### 三档宽度排布

| 档 | 内容宽 | 依赖条规则 |
|---|---:|---|
| **1440** | 226.4px | 最多 **2 枚** chip，档位词完整（`验收后` / `报告后` / `顺序`）；超出显示 `+N` |
| **1100** | 158.4px | **1 枚** chip + `+N`，档位词缩为 2 字（`验收` / `报告` / `顺序`）；实测 2 枚 + `+N` 会把第二枚裁掉，故只留 1 枚 |
| **570** | 136px | **1 枚** chip（blocking 最优先）+ `+N`，档位用**单字形**（`✓`=验收后 / `◐`=报告后 / `顺`=顺序），名称进 tooltip |

用容器查询实现，回落到现有 208/185 之外的新阈值（不修改旧阈值）：

```css
@container card (min-width: 210px) { .dshc-dep-strip [data-mode-label='long'] { display: inline; } }
@container card (max-width: 209px) { .dshc-dep-strip [data-mode-label='long'] { display: none; } }
@container card (max-width: 174px) { .dshc-dep-strip [data-mode-label='short'] { display: none; } }
@container card (max-width: 149px) { .dshc-dep-strip .dshc-dep-chip:nth-child(n+2) { display: none; } }
```

> 阈值按内容宽取整：`210`（长词 ↔ 短词）、`150`（短词 ↔ 单字）分别落在 226.4 / 158.4 / 136 三档之间；`-n+2` 的隐藏规则由「可见枚数」在渲染时计算（1440=2、其余=1）。实现时用 `resize` 截图实测微调，不改动 `.dshc-board-card-identity` 的任何变量。

#### 空态

- 无入边且无阻塞下游：不渲染依赖条（高度不变）。
- 入边全部已放行：压成一枚绿色汇总 chip（见下）。
- 入边全部已满足：压缩成**一枚绿色汇总 chip** `依赖已放行 · N`（不逐边占位），保留"有依赖且都满足"的可见反馈；抽屉仍逐边可看。

#### 线框（1440）

```
┌──────────────────────────────────────────────┐
│ 修复安装脚本的路径拼接                           [待确认] │
│ [ws] dsh-commander                           │
│ [req] 发布流程                          · 高  │
│ [ses] 任务看板                          · 第2轮│
│ [dep] ● 修复A · 验收后   ○ 修复B · 报告后  +1 阻塞2 │
│ ─────────────────────────────────────────────│
│ 5:15 · 24步 · 12/04 10:39        能力 12/212 │
└──────────────────────────────────────────────┘
```

#### 线框（1100）

```
┌────────────────────────────────────┐
│ 修复安装脚本的路径拼接          [待确认] │
│ [ws] dsh-commander                │
│ [req] 发布流程               · 高  │
│ [ses] 看板                  · 第2轮 │
│ [dep] ● 修复A·验收  ○ 修复B·报告 +1 ⛓2│
│ ───────────────────────────────────│
│ 5:15 · 24步 · 12/04     能力 12/212│
└────────────────────────────────────┘
```

#### 线框（570）

```
┌──────────────────────┐
│ 修复安装脚本的路径拼接   │
│ [ws] dsh-commander    │
│ [req] 发布流程   · 高 │
│ [ses] 看板    · 第2轮 │
│ [dep] ● 修复A·✓  +2  ⛓2│
│ ─────────────────────│
│ 5:15 · 24步  能力 12│
└──────────────────────┘
```

### 2.3 抽屉依赖区（次级：完整关系 + 审计）

> 交互定稿后，**快捷改档在 chip 浮层（§13）**；抽屉保留完整关系、审计、将来的删边/手动放行，也保留逐边两档控件。

在现有 `board.modal.deps` 区块内，把只读行升级为可编辑行；保持左列宽度与现有抽屉一致（抽屉两列布局 390px / 自适应，`styles.ts:1479`）。

```
依赖与等待                 2 前置 · 1 未满足 · 阻塞下游 1
┌──────────────────────────────────────────────────────┐
│ ● 修复A                              默认  ↺          │
│   等待验收（A 在 review，报告已整理）   [验收后][报告后]   │
│ ● 修复B                              人设  ↺          │
│   报告已整理，已放行                   [验收后][报告后]   │
│ ● 数据库迁移                          人设  ↺          │
│   等待报告（上游仍在运行）             [验收后][报告后]   │
│                                                      │
│ 阻塞下游：推送代码（等待验收）；写发版说明（等待报告）    │
│ ──────────────────────────────────────────────────── │
│ 提示：改档位只影响之后能否派发；已在运行的下游不会被停止。  │
└──────────────────────────────────────────────────────┘
```

- **两行排布**：390px 左栏（内容约 356px）放不下「标题 + 两档控件 + 标签 + 恢复」一行；第一行标题/来源/恢复，第二行状态说明 + 两档。570 全宽抽屉同样成立。
- 两档控件：分段按钮（`role="radiogroup"`），每项带 tooltip；禁用条件见 §3.3。
- 行尾 `↺` = 「恢复默认（验收后）」；只有 `explicit=true` 时出现。
- 「默认」/「人设」标签：中性色小字，不抢状态色；只在这里区分，卡片上不区分。
- 行下方一行状态说明（当前实际等待原因），直接复用新的 `dependencyEdges[].state`，不再用 `waitingFor` 猜。
- 下游区块：从**这张卡作为上游**的角度列它的出边；同一个 API（写在下游任务的 `unlock[本任务]`），但文案是"我对它的放行条件"。

### 2.4 连线覆盖层（只读）

扩展 `DependencyOverlay` 的边样式：

| 档位 | 线型 | 箭头 | 标签（仅 hover 链 ≤3 条边且宽度 ≥1100 时） |
|---|---|---|---|
| `done` | 实线（现有） | 实心 | `验收后` |
| `report` | 实线 + 50% 虚线间隔（dash 6 4） | 空心 | `报告后` |

- 颜色不变：waiting 用 warn、ready 用 success。
- 570 / 触屏没有 hover，覆盖层不出现；抽屉是唯一入口，符合预期。
- 不改连线测量逻辑（仍按 `[data-task-id]` 实时量），依赖条加高后坐标自动跟随。

### 2.5 组件树

```
BoardPage
├─ BoardColumn ×5
│  └─ BoardCard (article.dshc-board-card)
│     ├─ head（标题 + 动作徽标；有下游等待时含 Badge「阻塞 N」）
│     ├─ identity（三行，原样不动）
│     ├─ DependencyStrip (NEW)          ← 仅 dependsOn 非空（只看入边）
│     │  ├─ DepChip ×≤2（只读，点击 → 打开抽屉并聚焦依赖区）
│     │  └─ DepOverflowPopover（+N，列出全部边与档位）
│     ├─ block（可选）
│     ├─ foot
│     └─ card-actions
├─ DependencyOverlay（扩展：边型/标签）
└─ TaskModal
   └─ DependencySection（改造）
      ├─ UpstreamEdgeRow ×N
      │  ├─ 状态点 + 标题（点击 → 上游任务抽屉）
      │  ├─ UnlockSegmented (NEW)
      │  ├─ DefaultTag (NEW)
      │  └─ ResetToDefault (NEW)
      ├─ DownstreamEdgeRow ×N（同一边，视角反转）
      ├─ WidenConfirmPopover (NEW)
      └─ UndoToast (NEW)
```

### 2.6 `DependencyGate` 组件怎么处理

现有 `DependencyGate`（进度条 + 展开列表）未被引用。本设计**不复用**它：卡片上改为一行 chip 条，更矮、可扫。实现阶段二选一：

- 删除 dead code；或
- 保留 `dshc-dep-*` 的 dot/颜色 token 给新 chip 复用，删掉进度条与展开列表。

建议删除，避免未来误接线。

---

## 3. B）交互与权限

### 3.1 只人可改的边界

| 路径 | 谁能用 | 说明 |
|---|---|---|
| `POST /commander/tasks/:id/dependencies/:depId/unlock` | 人（只有 Client 调） | **不注册为模型工具**，不出现在 `COMMANDER_TOOL_NAMES` |
| `commander_task_create.dependsOn` | 指挥官 | 只能建边，档位固定 `done`（不写 `unlock` 即默认） |
| `commander_task_update(action=set_dependencies)` | 指挥官 | 同样只能建/删边；保留未删边的既有档位，新增边默认 done |
| `commander_task_accept` | — | 本轮继续移除（v2 已定） |

### 3.2 具体点哪儿

1. **看卡**：点依赖 chip → 弹**快捷浮层**（锚定该 chip，见 §13）；整个卡片仍打开详情。
2. **改档位**：浮层里两档分段（验收后 / 报告后）。点未选中项即触发；放宽弹行内二次确认，收紧立即生效 + 5 秒撤销。
3. **恢复默认**：浮层行尾 `↺`，等价于选 `done` 且删除显式记录；只有「人设」时可用。
4. **看完整关系/审计**：浮层「打开完整依赖抽屉」→ 抽屉依赖区（逐边状态、时间线、将来删边/手动放行）。
5. **看上游**：抽屉依赖行标题可点，打开上游任务抽屉。

### 3.3 两档控件状态（浮层与抽屉共用）

| 情况 | 控件表现 |
|---|---|
| 上游已 `done` / done→archived | 两档可选，但提示"上游已验收，档位不再影响放行" |
| 上游 `cancelled` / 非 done 归档 | 两档可选；`done`/`report` 都永久不满足，需手动放行/删边（§12.7） |
| 上游 `running/queued/review` | 正常可选 |
| 有未决派发确认（本任务） | 可改；提示"确认卡在提交时会按最新档位重校验" |
| 任务在 `archived`/`cancelled` | 控件禁用（只读历史） |
| 旧 Host 不支持（路由 404） | 控件禁用 + "需升级 Host 后可用" |

### 3.4 二次确认与撤销

| 改动方向 | 是否确认 | 理由 | 确认文案 |
|---|---|---|---|
| `done → report`（**放宽**） | **是**，浮层内联确认 | 报告整理完即可解锁，可能让下游立刻可派发 | 「放宽为『报告后』？报告整理完即解锁，不等人验收。当前有 N 个下游可被解锁；已开始的任务不会被撤回。」 |
| `report → done`（**收紧**） | 否，立即生效 | 收紧只会让下游更晚开始，风险低 | toast「已改为验收后放行；已开始的下游不会停止」+ 撤销 |
| 恢复默认（等价收紧到 done） | 否 | 同上 | toast「已恢复默认（验收后）」 |

- 确认 popover 的两个按钮：`取消` / `放宽`；Esc 关闭；确认后禁用控件直到请求返回。
- 成功后：行内状态立即更新；toast 5 秒内提供「撤销」（撤销用新的 `expectedRevision` 再写回原档位；若冲突则提示"任务已变化，请刷新"）。
- 失败：409 → 重新拉详情并 toast「任务已被其他操作修改，已刷新」；404 → "依赖边已不存在"；网络错误 → 回滚 UI。
- **不做**全局 modal：一次只改一条边，浮层内联确认足够；570 用底部面板承载同一内容（§13.3）。

### 3.5 指挥官建边传非 done 如何被拒

- `commander_task_create` 参数表不新增 `unlock`；若模型仍传：
  - Host 在 create 里检查 `args.unlock !== undefined` → `rejected(code='invalid_request', message='依赖放行档位只能由人在任务板设置；创建任务时一律按 done（验收后放行）')`，不建卡。
- `commander_task_update` 的 `edit`/`set_dependencies` 同样检查 `args.unlock`，拒绝文案同上（action 名替换）。
- `dependsOn` 项仍是字符串；若模型传 `{taskId, unlock}` 对象 → 现有 `validateDependsOn` 已返回 `invalid_request`，文案沿用。
- 指挥官的 system prompt 增加一句：**"依赖档位只能人改；你只能建 done 边。收到 [task-unblocked] 只按提示派发，不要要求用户放宽，除非用户主动提出。"**

---

## 4. C）状态与提示联动

### 4.1 每条边的派生状态（Host 算，Client 只渲染）



`TaskView.dependencyEdges[]` 每项：

```ts
{
  taskId: string                  // 上游任务
  title?: string
  mode: 'done' | 'report'
  explicit: boolean               // 人是否显式设过（unlock 里有键）
  met: boolean                    // 该边当前是否已满足
  blocking: boolean               // 是否正在挡本任务派发
  state: 'satisfied' | 'waiting_accept' | 'waiting_report' | 'waiting_upstream_running'
       | 'upstream_rework' | 'upstream_blocked' | 'upstream_cancelled'
  upstreamStatus?: TaskStatus
  reportPending: boolean
  titleMissing: boolean
}
```

判定表：

| `mode` | 上游状态 | `state` | 卡片 chip | 抽屉说明 |
|---|---|---|---|---|
| `done` | `done` / done→archived | `satisfied` | 绿点 · ✓ | 已验收，已放行 |
| `done` | `review` 且 `reportPending` | `waiting_accept` | 评审色 · 验收后 | 等待验收（报告未整理） |
| `done` | `review` 无 `reportPending` | `waiting_accept` | 评审色 · 验收后 | 等待验收 |
| `done` | `queued/running/proposed/draft` | `waiting_upstream_running` | 灰点 · 验收后 | 上游未结束 |
| `report` | `review` 无 `reportPending` | `satisfied`（按门控满足） | 绿点 · 报告后 | 报告已整理，已放行；人验收仍在后头 |
| `report` | `review` 且 `reportPending` | `waiting_report` | 评审色 · 报告后 | 上游已结束回合，报告整理后自动放行 |
| `report` | `queued/running/…` | `waiting_upstream_running` | 灰点 · 报告后 | 上游未结束 |
| 任意（门控档） | 上游 `blocked` | `upstream_blocked` | 红色 · 上游受阻 | 上游受阻，本任务不会被门控自动满足；`none` 不受影响 |
| 任意（门控档） | 上游 `cancelled` 或非 done 归档 | `upstream_cancelled` | 红色 · 上游已取消 | 永久不满足；改 `none` 或改依赖 |
| 任意（门控档） | 本任务 `running` 且上游从 review 回 `queued/blocked` | `upstream_rework` | 琥珀 · 上游返工 | 上游返工中，本任务结论可能过期（不自动停止） |

### 4.2 与现有字段的关系

| 字段 | 用途 | 与档位的关系 |
|---|---|---|
| `dependsOn` | 关系/图/环检测 | 不变 |
| `waitingFor` | **物理未满足**（画图、关系展示、旧接口兼容） | 仍列全部未 done 的边，不受档位影响 |
| `gatingWaitingFor`（新增） | **真正挡派发**的边 | 只含 `blocking=true` 的边 |
| `ready` / `dispatchable` | 可派发判定 | 改用门控判定（`gatingWaitingFor` 为空） |
| `reportPending` | 待报子态 | `report` 档只在 `reportPending` 清掉后才算满足 |

### 4.3 栏位文案与 tooltip（中英两份字典同改）

| key | zh | en |
|---|---|---|
| `board.deps.strip` | 依赖 | Prerequisites |
| `board.deps.mode.done` | 验收后 | After acceptance |
| `board.deps.mode.report` | 报告后 | After report |
| `board.deps.mode.none` | 顺序 | Sequence only |
| `board.deps.mode.done.short` | 验收 | Accept |
| `board.deps.mode.report.short` | 报告 | Report |
| `board.deps.mode.none.short` | 顺序 | Seq |
| `board.deps.waitingAccept` | 等待 {name} 验收 | Waiting for {name} to be accepted |
| `board.deps.waitingReport` | 等待 {name} 整理报告 | Waiting for {name}'s report |
| `board.deps.waitingRunning` | 等待 {name} 结束 | Waiting for {name} to finish |
| `board.deps.satisfied` | {name} 已放行 | {name} released |
| `board.deps.sequenceOnly` | 仅顺序，不挡派发 | Sequence only; does not block |
| `board.deps.upstreamBlocked` | {name} 受阻 | {name} is blocked |
| `board.deps.upstreamCancelled` | {name} 已取消，永久不满足 | {name} is cancelled; never satisfied |
| `board.deps.upstreamRework` | {name} 返工中，结论可能过期 | {name} is reworking; downstream may be stale |
| `board.deps.blocking` | 阻塞 {n} 个下游 | Blocking {n} downstream |
| `board.deps.overflow` | 还有 {n} 条依赖 | {n} more prerequisites |
| `board.deps.default` | 默认 | Default |
| `board.deps.explicit` | 人设 | Custom |
| `board.deps.reset` | 恢复默认（验收后） | Reset to default (after acceptance) |
| `board.deps.confirmWiden` | 放宽后，下游可在上游未验收时开始；已开始的任务不会被撤回。当前有 {n} 个下游可被解锁。 | Widening lets downstream start before acceptance; running tasks are not stopped. {n} downstream can be unlocked now. |
| `board.deps.widened` | 已改为{ mode }放行 | Changed to release {mode} |
| `board.deps.narrowed` | 已改为验收后放行；已开始的下游不会停止 | Changed back to after acceptance; running downstream continues |
| `board.deps.undo` | 撤销 | Undo |
| `board.deps.stale` | 任务已被其他操作修改，已刷新 | Task changed elsewhere; refreshed |
| `board.deps.hostOld` | 需升级 Host 后才能改档位 | Upgrade Host to change the mode |

tooltip 规则：

- chip 主 tooltip：`上游完整标题` + 换行 + `当前：<state 文案>` + 换行 + `档位：<mode>（可点开抽屉修改）`。
- 「阻塞 N」tooltip：列出下游标题与各自等待原因（最多 5 条）。
- 两档控件每项 tooltip：一句话解释"什么时候放行"，不做长文。

### 4.4 事件联动

| 事件 | 卡片/抽屉表现 | 通知 |
|---|---|---|
| 上游 `turn/end → review + reportPending` | `report` 边变 `waiting_report`；`done` 边仍 `waiting_accept` | 不投解锁提醒（还没到放行点） |
| `commander_task_report` 清掉 `reportPending` | `report` 边变 `satisfied`；卡片绿点 | 投 `[task-unblocked]`（文案"报告已整理"） |
| 人 accept 上游 | `done` 边变 `satisfied` | 投 `[task-unblocked]`（文案"已验收"） |
| 人改档位为更宽 | 立即重算 `blocking` | 若因此解锁，走同一条 `[task-unblocked]` |
| 人改档位为更窄 | 立即重算 | 不投提醒；已有确认卡在提交时按新档位拒绝 |
| 上游返工（review→queued） | `upstream_rework`（仅下游已 running/queued 时；否则回到 waiting） | 投 `[task-upstream-reopened]`（新增，仅对已放行且未终结的下游） |
| 上游取消/归档 | `upstream_cancelled` | 现有 `[task-dependency-blocked]`，按门控过滤（`none` 不投） |
| 本任务 `reportPending` | 与依赖无关；卡片同时有「待报」徽标 | 不变 |

---

### 4.5 边状态流转

```mermaid
stateDiagram-v2
  [*] --> waiting_upstream_running: 建边（缺省 done）
  waiting_upstream_running --> waiting_accept: 上游结束回合（done 档）
  waiting_upstream_running --> waiting_report: 上游整理报告（report 档）
  waiting_accept --> satisfied: 人验收（done）
  waiting_report --> satisfied: report 到达且 reportPending 清（report）
  satisfied --> upstream_rework: 上游 review→queued 且下游已开始
  upstream_rework --> waiting_upstream_running: 上游重新结束
  waiting_accept --> upstream_cancelled: 上游取消/归档
  waiting_report --> upstream_cancelled: 上游取消/归档
```

- 人改档位是唯一能跨档位跳转的动作；其余边状态全部由宿主事件驱动。
- `upstream_rework` 只在下游已 `queued/running` 时出现；未开始的下游直接回到 waiting。

---

## 5. D）数据结构与接口草案

### 5.1 存储

> 两档最终契约见 §12.7；本节保留三档历史（`none` 待删）。

```ts
// packages/dsh-commander/src/host/schema.ts · TaskRecord
/**
 * 逐边放行档位。键必须是 dependsOn 的子集；缺省（无键）= 'done'。
 * 只有人会写；指挥官建边不写该字段。
 */
unlock?: Record<string, 'done' | 'report'>
```

- 校验（`isTaskRecord` 内）：
  - 对象；键数 ≤ `dependsOn.length`；每个键 ∈ `dependsOn`；
  - 每个值 ∈ `{'done','report'}`。
- **显式 done 也存**（`{A:'done'}`）：与"缺省继承"区分，抽屉能显示「默认 vs 人设」；行为完全一致。
- 不新增表、不加版本迁移；旧记录无字段即全部 done。
- `commander_task_update(set_dependencies)` 写新依赖列表时：
  - 保留仍在列表里的键；
  - 删除已移除边的键（避免垃圾键被校验器拒绝）；
  - 新增边不写键（默认 done）。

### 5.2 派生视图

TaskView（`src/host/api/state.ts` 的 `buildTaskView`）新增：

```ts
dependencyEdges: Array<{
  taskId: string
  title?: string
  mode: 'done' | 'report'
  explicit: boolean
  met: boolean
  blocking: boolean
  state: 'satisfied' | 'waiting_accept' | 'waiting_report' | 'waiting_upstream_running'
       | 'upstream_rework' | 'upstream_blocked' | 'upstream_cancelled'
  upstreamStatus?: TaskStatus
  reportPending: boolean
  titleMissing: boolean
}>
/** 真正挡派发的边（dispatch 与提醒共用）。 */
gatingWaitingFor: string[]
```

- 同时保留 `dependsOn` / `waitingFor`（物理）以兼容旧 Client 与现有测试。
- 任务详情 `GET /commander/tasks/:id` 透出同名字段 + 每条边的最近一次档位变更（来自 timeline，可选）。
- SSE `task.updated` 继续携带完整 TaskView（含新字段），Client `normalizeTask` 白名单放行（不放行会被静默丢弃，历史上踩过）。

### 5.3 人专用 API

```
POST /commander/tasks/:id/dependencies/:depId/unlock
Body: { "unlock": "done" | "report", "expectedRevision": 42 }
```

- `:id` = 下游任务；`:depId` = 上游任务 id。
- 校验顺序：
  1. 任务存在 → 404 `unknown_task`；
  2. `depId ∈ dependsOn` → 404 `unknown_dependency`（提示"先由指挥官建立依赖，或刷新看板"）；
  3. `unlock` ∈ 三值 → 400 `invalid_unlock`；
  4. `expectedRevision` 为整数 → 400；
  5. 版本匹配 → 409 `task_stale_revision`；
  6. 目标状态可编辑（非 archived/cancelled）→ 409 `task_state`；
  7. 档位无变化 → 200 `duplicate:true`（不写盘）。
- 成功：`{ ok:true, task: taskSummary, edge:{ taskId: depId, mode, explicit, state }, duplicate:false, rev }`。
- 副作用：写 `unlock` + timeline（type `gate`）+ `updatedAt/version`；调 `dependencyNotifier.afterGateChanged(taskId, depId)`（放宽才可能投 `[task-unblocked]`；收紧只清 `dependencyNotifiedAt` 以便未来再提醒）。
- 路由注册：`src/host/api/server.ts` 新增一段正则；不进 `/commander/tasks/:id/(accept|...)` 的 action 枚举（这是子资源）。

### 5.4 审计

Timeline 新增类型 `gate`：

```ts
{
  type: 'gate',
  actor: 'user',
  at: 1765...,
  text: '把依赖「修复A」的放行档位从 验收后 改为 报告后',
  changes: [{ field: 'unlock:task_A', before: 'done', after: 'report' }],
  round: 2
}
```

- 谁改：`actor:'user'`（本路由只有人能触发；模型无工具）。
- 何时：`at`。
- 原值：`before`；同时记录 `explicit` 前后状态（`before:null` 表示此前是缺省）。
- 抽屉时间线可展开看到；详情接口 `timeline` 原样透出。
- 撤销 = 再写一次反向档位，同样留一条 `gate` 记录（不抹历史）。

### 5.5 指挥官侧

- `commander_task_create` / `commander_task_get` / `commander_task_list` 输出增加只读 `dependencyEdges`（可只给 `waitingFor` + `gatingWaitingFor`，避免 prompt 过长；`get` 给完整）。
- `commander_task_update(set_dependencies)` 参数不变；不新增 `unlock`。
- `commander_task_dispatch` 的 `dependency_unmet` 文案按档位区分：
  - `done`："依赖 A 尚未验收（档位：验收后）"
  - `report`："依赖 A 的报告尚未整理（档位：报告后）"
  - 不再出现"已验收通过"这种与实际档位不符的话。
- 解锁注入 `[task-unblocked]` 文案按档位分两种（验收后 / 报告后）。
- 新增 `[task-upstream-reopened]`（返工提醒，见 §4.4）。

---

## 6. E）边界与兜底

| # | 边界 | 设计处理 |
|---|---|---|
| E1 | 上游 `review` 但报告未整理 | `report` 档**不放行**，显示「等待报告」；只有 `reportPending` 清掉才 `satisfied`。裸 `review` 档不实现（v2 已否决） |
| E2 | 上游返工（review→queued） | 下游若已 `running/queued`：显示「上游返工」琥珀标 + 投 `[task-upstream-reopened]`；**不自动停止**下游，由人决定 pause/cancel/继续。若下游未开始：门控回到未满足，卡片回「等待」 |
| E3 | 扇出：一上游多下游不同档位 | 上游卡片「阻塞 N」按边统计；N 只计门控且会挡的边（`none` 不计）；tooltip 列出每条下游的档位。下游卡片各自只看自己的入边 |
| E4 | 链路全停在 review | 不自动验收；上游卡显示「阻塞 N 下游」提醒人；看板「待验收」列可见 `reportPending`/未读徽标。人验收或改档位后链路继续。**不新增自动 accept** |
| E5 | 误设放宽后想恢复 | 行内「恢复默认」/再选「验收后」；立即生效；已开始的下游不撤回（文案明说）；时间线可追。确认 popover 在放宽前已提示 |
| E6 | 误设收紧导致卡死 | 若上游已取消/归档且档位为 done/report，卡片红标 + 抽屉提供「改为顺序」一键解除；同时 `[task-dependency-blocked]` 提醒 |
| E7 | 依赖边被指挥官删除 | 档位键随 `set_dependencies` 剪掉；抽屉对应行消失；若人正打开该边，提交返回 `unknown_dependency` 并刷新 |
| E8 | 旧 Host / 旧 Client | 旧 Host 无 `dependencyEdges`/路由：新 Client 隐藏依赖条与控件（feature detect），显示"需升级 Host"；旧 Client 忽略新字段（加成性） |
| E9 | 并发改同一条边 | `expectedRevision` CAS；409 → 刷新 + toast。人改档位与指挥官 `set_dependencies` 并发时后者 CAS 优先，前者返回 stale/unknown_dependency |
| E10 | 9 个以上下游 | 抽屉下游区块折叠「还有 N 个」；卡片只显示计数 |
| E11 | 上游任务被归档（done 来源） | 视为满足（现有 `dependencyMet` 规则）；抽屉显示"已归档（验收后）" |
| E12 | 触屏/无 hover | 连线覆盖层不可见；依赖条与抽屉仍可用（点击 chip 打开抽屉） |
| E13 | 卡片高度增加导致列容量 | 有入边或有阻塞下游的卡 +18px；600px 列大约少放 0–1 张卡；若用户不接受，可切 §9 Q1 的 B 方案（底行汇总，不加高） |

---

## 7. 迁移与兼容

| 项 | 处理 |
|---|---|
| 存储迁移 | **无**。旧任务无 `unlock` → 全部 `done`，与今天一致 |
| `TaskRecord` 校验 | 新增可选字段；旧记录天然通过 |
| Host → Client | 加字段（`dependencyEdges`/`gatingWaitingFor`）；旧 Client 忽略 |
| Client → Host | 新路由；旧 Host 404 → 控件禁用 |
| 指挥官工具 | 调用参数不变；`create`/`update` 拒绝 `unlock`；`get`/`list` 只做加法输出（`dependencyEdges`/`gatingWaitingFor`） |
| 现有 pending decision | 确认路径已重读依赖（`dispatch/service.ts:1016-1018`），档位改窄后自动 `dependency_unmet` |
| `waitingFor` 语义 | 不改（物理未满足）；新增 `gatingWaitingFor`。旧 Client 继续用 `waitingFor`，只是不知道档位，不会误判为可派 |
| 解除指挥官验收 | 与本设计独立，可先行（v2 P1） |
| 版本 | Client + Host 均需更新；Host 改动需重装 + 重启（按 AGENTS.md） |

---

## 8. F）实现完成后的验收清单

> 每条都可执行、可断言；分层标注：U=单测、I=集成、C=Client/Client harness、H=Host 只读、E=e2e。

### 8.1 数据与判定

- [ ] U1 缺省 `unlock` 全部按 `done`：旧记录的派发判定与解锁提醒行为与改造前一致（不因新字段变化）。
- [ ] U2 `unlock` 键不是 `dependsOn` 子集 → 校验失败，不落盘。
- [ ] U3 值只允许 `done|report`。
- [ ] U4 `set_dependencies` 删除边时同步剪掉 `unlock` 键；保留边保留档位；新增边默认 done。
- [ ] U5 `report` 档：上游 `review` + `reportPending` → 未满足；`reportPending` 清掉 → 满足。
- [ ] U6 `report` 档：上游 `review` 且报告未整理 → 不挡；报告到达 → 放行。
- [ ] U7 `done` 档：done→archived 视为满足；cancelled / 非 done 归档永久不满足。
- [ ] U8 `gatingWaitingFor` 与 `waitingFor` 的差异符合判定表（扇入混合档位）。

### 8.2 派发与提醒

- [ ] I1 首派与确认两处守卫都按档位判定；`report` 档在上游报告未整理时返回 `dependency_unmet`，文案含"报告"。
- [ ] I2 上游报告到达 → 对 `report` 下游投一次 `[task-unblocked]`；重复 report 不重复投。
- [ ] I3 人放宽档位 → 若因此解锁，投一次；收紧不投，但清 `dependencyNotifiedAt`。
- [ ] I4 上游返工 → 对已放行的 running/queued 下游投 `[task-upstream-reopened]`，不暂停下游。
- [ ] I5 上游取消/归档 → 门控边投 `[task-dependency-blocked]`，文案列档位。
- [ ] I6 单确认卡限制不变：有未决卡时不投新解锁提醒。
- [ ] I7 `commander_task_create` 带 `unlock` → `invalid_request`，不建任务。
- [ ] I8 `commander_task_update(set_dependencies)` 带 `unlock` → `invalid_request`。
- [ ] I9 指挥官工具列表不含任何改档位工具（本设计不新增模型工具）；若 v2 P1 已落地，列表里也不应再有 `commander_task_accept`。

### 8.3 人专用 API 与审计

- [ ] I10 路由成功写 `unlock` + timeline `gate` + version+1，返回 `task` 摘要与 `edge`。
- [ ] I11 404（未知任务/未知依赖）、400（非法档位/缺 revision）、409（stale/状态不可编辑）逐条验证。
- [ ] I12 同档位重复提交 → `duplicate:true`，不写盘、不加 timeline。
- [ ] I13 timeline 记录 before/after/actor/at；抽屉能展示；详情接口透出。
- [ ] I14 撤销写反向档位并新增一条 `gate`，历史不删。
- [ ] I15 并发：人改档位与 `set_dependencies` 同时发生，只有一个成功，另一个返回明确错误。

### 8.4 卡片与响应式

- [ ] C1 1440（内容宽 226.4）显示最多 2 枚 chip + `+N`，无横向溢出；「阻塞 N」在标题徽标区。
- [ ] C2 1100（158.4）显示 1 枚短档位 + `+N`，无溢出（2 枚会溢出，已实测）。
- [ ] C3 570（136）显示 1 枚 + `+N`，档位单字形（✓ / ◐），无溢出。
- [ ] C4 依赖条不改变三行身份的 icon 左缘 / 文本起点 / 状态列右缘（用现有测量脚本断言）。
- [ ] C5 工作区 chip 的 196/30 规则与未读徽标位不受影响（回归 `workspace-chip-autowidth` 的 harness）。
- [ ] C6 无依赖卡高度不变；有入边的卡 +18px（实测 123→141），截图对比。
- [ ] C7 两档下不存在 `none`；全部已放行显示汇总 chip；无依赖卡无依赖条。
- [ ] C8 依赖 chip 点击打开本任务抽屉并聚焦依赖区；不打开上游。
- [ ] C9 键盘：依赖 chip 可 Tab 聚焦，Enter 打开抽屉；卡片 Enter 仍开详情。
- [ ] C10 窄宽下 tooltip 提供完整标题与状态。

### 8.5 抽屉编辑

- [ ] C11 两档控件渲染、默认/人设标签正确（`explicit` 驱动）。
- [ ] C12 放宽弹确认（含可解锁下游数量）；取消不写盘。
- [ ] C13 收紧立即生效 + toast；5 秒内撤销可用。
- [ ] C14 「恢复默认」删除显式键并回到默认标签。
- [ ] C15 409/404/网络失败的回滚与提示。
- [ ] C16 上游任务行点击打开上游抽屉；返回后状态保持。
- [ ] C17 中英字典两份 key 齐全，`locales.test.ts` 通过。

### 8.6 连线覆盖层

- [ ] C18 `done` 实线、`report` 虚线；箭头对应。
- [ ] C19 hover 链 ≤3 条边时显示档位标签；1100 以下隐藏标签但保留线型。
- [ ] C20 依赖条加高后连线端点仍对齐（现有 `board-motion`/`dependency` harness 回归）。

### 8.7 端到端

- [ ] E1 A→B→C 全 `done`：行为与今天一致。
- [ ] E2 把 A→B 改 `report`：A 报告后 B 解锁，B 的 prompt 能读到 A 的 `reportSummary`。
- [ ] E3 把 A→B 改 `report`：A 报告整理完 B 解锁；A 取消仍报警。
- [ ] E4 放宽后下游开工，人再验收上游：收不到交接说明时，按设计能看到 `[task-upstream-reopened]`/抽屉提示（与本轮 A+E 方案对齐）。
- [ ] E5 全链停在 review：无自动 accept；看板显示阻塞计数；人验收后链路继续。
- [ ] E6 旧数据升级：不迁移、不提醒风暴、派发行为不变。

---

## 9. 需要用户拍板

| # | 问题 | 选项 | 推荐 |
|---|---|---|---|
| Q1 | 卡片依赖条是否接受 +18px 行高 | A 独立依赖条（本稿）/ B 底行汇总不加高 / C 只做抽屉 | **A**；B 在 570 档会挤掉能力计数 |
| Q2 | 缺省 done 与显式 done 是否在卡上区分 | 不区分 / 加小点 / 加文字 | **不区分**；只在抽屉用「默认/人设」 |
| Q3 | 放宽是否二次确认 | 是 / 否（直接改+撤销） | **是**；收紧才直接生效 |
| Q4 | ~~卡上是否显示 `none`~~ | — | 已定：两档，`none` 删除（§12/§13） |
| Q5 | 依赖 chip 点击行为 | 开本任务抽屉依赖区 / 开上游任务 / 筛选依赖链 | **开本任务抽屉依赖区** |
| Q6 | 撤销窗口 | 5 秒 toast / 只保留「恢复默认」 | **两者都要**（toast 5s + 恢复默认） |
| Q7 | 是否本轮一并支持人删依赖 | 是 / 否 | 否；逃生口改由「手动放行」承担（§12.7） |
| Q8 | 上游返工提醒文案与频率 | 每次返工都投 / 仅当有运行中下游 | **仅当有运行中/排队下游**，避免噪音 |
| Q9 | 档位术语 | 验收后/报告后/顺序 / 验收后/交付后/仅顺序 | **验收后/报告后/顺序**（与 v2 的 `report` 定义一致） |
| Q10 | 卡片「阻塞 N」放哪 | 标题徽标 / 依赖条尾部（v1 稿） | **标题徽标**（动作提示，且给 chip 让出 20px） |

---

## 10. 实施拆分（确认后）

本设计是 v2 契约（`dependency-gate-acceptance-review-v2-2026-12-09.md` §6–§7）里 P3–P7 的细化；下表是**本设计新增/细化部分**的独立估算，不与 v2 全量重复计算。

| 阶段 | 内容 | 预估 |
|---|---|---|
| P1 | schema + 校验 + `gatingWaitingFor`/`dependencyEdges` + 派发守卫 + 单测 | 1–1.5 人日 |
| P2 | 通知（report/gate/rework）+ 文案 + 去重 + 集成测试 | 1–1.5 人日 |
| P3 | 人专用 API + 审计 timeline + 错误矩阵 | 0.75–1 人日 |
| P4 | 卡片依赖条（三档宽度响应式）+ 浮层 + 连线扩展 + client harness | 1–1.5 人日 |
| P5 | 浮层/抽屉两档控件 + 确认/撤销 + i18n + 测试 | 1.5–2 人日 |
| P6 | e2e、截图证据、文档、构建 | 0.75–1 人日 |
| **合计** | | **6.5–8.5 人日** |

> 只做「抽屉编辑 + 卡片只读 chip」不做连线扩展，可减约 0.5–1 人日；与 v2 的 P1–P2（移除验收工具、交接说明解耦）独立，可并行。

---

## 11. 效果图（两档 · chip 浮层）

> 目录：`docs/design/dependency-gate-ui-2026-12-09/`；静态 mock 用真实外宽与暗色 token，页面脚本把每张卡的
> `H / 内容宽 / dep 行与 foot 行是否溢出` 写进图注。重出：`bash docs/design/dependency-gate-ui-2026-12-09/shots.sh`。
> 旧三档 14 张已全部替换；§12.6 的「11 张作废」已由本组图落实（§12 结论未改）。

| 图 | 内容 | 图注实测 |
|---|---|---|
| `shots/01-cards-1440.png` | 六种卡片状态（两档）+ 图例；三列并排 | 外宽 252.4；无依赖 H=123；有依赖 H=141（+18）；dep/foot 无溢出 |
| `shots/02-cards-1100.png` | 1100 档：1 枚短档位 + `+N` | 外宽 184.4；H=141/159 |
| `shots/03-cards-570.png` | 570 档：1 枚单字形 `✓/◐` + `+N` | 外宽 162；H=141；foot 行无溢出 |
| `shots/04-popover-before-1440.png` | ① 点 chip 前：目标 chip 有焦点描边 | 卡片/列内对齐不变 |
| `shots/05-popover-open-1440.png` | ② 浮层展开：当前档位、两档、恢复默认、抽屉入口 | 浮层 260px，chip 下方 |
| `shots/06-popover-confirm-1440.png` | ③ 验收后 → 报告后：二次确认 | 提示可解锁 2 个下游 |
| `shots/07-popover-after-1440.png` | ④ 确认后 chip 回显：修复A 变绿 | 卡片 H=141 |
| `shots/08-popover-undo-1440.png` | ⑤ 收紧回验收后：5 秒撤销 toast | 浮层仍开，撤销可用 |
| `shots/09-popover-reset-1440.png` | ⑥ 恢复默认：标签回到「默认」 | 行尾 `↺` 置灰 |
| `shots/10-compare-1440.png` | 缺省 done vs 人设 done：卡面完全一致 | H 均为 141 |
| `shots/11-drawer-1440.png` | 完整依赖抽屉：整条关系、审计、将来删边/放行 | 两档、三行 |
| `shots/12-popover-before-1100.png` | 1100 点 chip 前 | 外宽 184.4 |
| `shots/13-popover-open-1100.png` | 1100 浮层展开：**自动翻到 chip 上方** | 浮层 218px，列内不越界 |
| `shots/14-popover-confirm-1100.png` | 1100 二次确认 | 弹层在 chip 上方 |
| `shots/15-popover-after-1100.png` | 1100 确认后 chip 回显 | H=141 |
| `shots/16-popover-undo-1100.png` | 1100 收紧 + 撤销 toast | 浮层/卡片可见 |
| `shots/17-sheet-open-570.png` | 570 底部面板：全宽、遮罩、点遮罩关闭 | `Esc` 提示 |
| `shots/18-sheet-confirm-570.png` | 570 二次确认 | 文案含「不等人验收」 |
| `shots/19-sheet-after-570.png` | 570 确认后：面板关闭、chip 变绿 | toast 提示已放行 |
| `shots/20-three-tier-compare-1440.png` | 三档对照（仅回溯，§12 已确认 none 待删） | 左两档主案 / 右三档对照 |
| `shots/21-drawer-1100.png` | 1100 完整依赖抽屉（两档） | 左栏 348 |
| `shots/22-drawer-570.png` | 570 完整依赖抽屉（两档） | 全屏、单列 |

![1440 卡片两档](shots/01-cards-1440.png)

![570 卡片：单字形档位](shots/03-cards-570.png)

![chip 浮层展开](shots/05-popover-open-1440.png)

![570 底部面板](shots/17-sheet-open-570.png)

### 11.1 画图过程中对正文的修正

| # | 原稿 | 实测/修正 |
|---|---|---|
| 1 | 内容宽 228 / 160 / 138 | 未扣 2px 边框；真实为 **226.4 / 158.4 / 136**（外宽 252.4 / 184.4 / 162） |
| 2 | 1100 显示 2 枚 chip | **放不下**，改为 1 枚 + `+N` |
| 3 | `none` 上卡 | 本轮两档后**删除**；三档只在 §20 对照图回溯 |
| 4 | 全部已满足隐藏依赖条 | 改为**一枚绿色汇总 chip** `依赖已放行 · N` |
| 5 | 「阻塞 N」在依赖条尾部 | 移到**标题徽标区** |
| 6 | 卡上加高 +18px 是估算 | 实测 **123 → 141** |
| 7 | 抽屉依赖行一行排布 | 356px 放不下，改为**两行** |
| 8 | 570 `none` 用 `—` | 删除；`✓/◐` 两档单字形 |
| 9 | 恢复默认图标 `⟳` | 改为 **`↺`** |
| 10 | 主编辑面在抽屉 | **改为 chip 浮层（方案 B）**；抽屉降为完整关系/审计/删边/放行 |

---

## 12. 档位收敛为 `done` / `report`（2026-12-09 批注）· 冲突核查

> 批注原文：「下游不靠上游产物，只留先后关系，没有意义啊，不需要人验收就能自动派发继续执行的，也必须在 report 后才能解锁，这个原则看是否跟其他设计有冲突」
>
> 四条判断：① `none`（只声明顺序、不挡）应删；② 无需人验收的自动续跑，统一以「上游 report 到了」为解锁点；③ 核查与既有设计冲突；④ 若不可行给替代。

### 12.1 结论表

| # | 判断 | 结论 | 备注 |
|---|---|---|---|
| 1 | `none` 是否有存在意义 | **基本同意删除** | `none` 不提供任何强制力；"同批并行"已有 `requirement` 分组/关系轨覆盖。唯一真实损失是"临时豁免/卡死逃生口"，需补人手动放行或删边 |
| 2 | `report` 作为解锁点 | **可行，但不能是唯一条件** | 门控应为 `done` **或**「report 已到」：`done` 是人验收兜底；只认 report 会让人验收无法解锁 |
| 3 | 是否等于「无人值守自动续跑」 | **不等于** | Host 不会自动调 `report`；每跳派发仍要确认（`autoDispatch=false`，V5 FAIL 后冻结）；报告失败/延迟/指挥官离线无超时 |
| 4 | 与现有设计的冲突 | **有 12 类**（§12.5） | 通知触发、待报徽标、单确认卡、逃生口、交接说明、文档/效果图 |
| 5 | 两档 UI 改动 | 停用第三档、抽屉三段变两段、二次确认只保留 `done→report`；**11 张效果图作废**（§12.6） | 确认后重出，约 0.5 人日设计工作，不涉及功能代码 |

**一句话**：把 `report` 当"不依赖人验收的闸门"成立；把它当"无人值守自动续跑的唯一开关"不成立。当前产品是"全确认 + commander 驱动"，`report` 只是把"人等验收"换成"commander 整理报告"。

- 若"自动派发"只指**不需要人验收、派发确认卡仍保留**：可行，属于"半自动"（人确认一次/跳，commander 调 report + dispatch）。
- 若指**零人工**：不可行。`autoDispatch=false`（V5 FAIL 后冻结）、Host 不自动 report、报告失败无重试，三者任一都会停链。

### 12.2 删掉 `none`：`dependsOn` 还能表达什么

#### 12.2.1 现有"同批"机制

- **`requirement`**：单值"需求/主题"归属，同需求任务在看板上两两成关系轨（`docs/architecture/task-requirement-contract-patch.md:10-17,46-47`）；它**不参与派发门控**，正是"同批并行"的既有表达。
- **关系轨/筛选**：同需求、同会话、同工作区都可分组/高亮（`task-requirement-contract-patch.md:46-47`；看板需求/会话轨），不依赖 `dependsOn`。
- **Task Group / 子任务 / 同批对象**：明确不做（`task-state-machine-final.md:26,42,585`）。因此"同批"从来不是一个可门控的实体。
- **派发顺序**：指挥官按 `commander_task_dispatch` 的调用顺序推进；没有持久化的"批内顺序"。

#### 12.2.2 场景矩阵

| 需求 | 删 `none` 前 | 删 `none` 后 | 判定 |
|---|---|---|---|
| 同批并行，只是同一个主题 | `requirement` 分组（本来就不需要边） | 不变 | 已覆盖 |
| 严格先后：B 必须等 A 交付 | `dependsOn` + `report`/`done` | 不变 | 可表达 |
| "声明先后，但不挡" | `none` 边 | **不能**（要么有边且挡，要么无边） | 删掉是对的：这种"顺序"本来不产生约束 |
| 资源锁：B 必须在 A **开始后**、A 结束前开始 | 无机制（`none` 也不提供 start→start） | 无 | 无回归；真要做得新增 `started` 档 |
| 临时豁免一条边，保留关系 | `none` 或改档位 | **丢失** | 需补"手动放行"或"人删边" |
| 上游取消后解除永久卡死 | `none` | **丢失** | 同上；现有 `[task-dependency-blocked]` 让人"改依赖"，但人没有改依赖 UI |
| 看板"图上留个箭头" | `none` | 不能 | 用 `requirement`/标题/备注，或不要画 |

#### 12.2.3 直接回答「同批并行但要留顺序」

删掉 `none` 后，`dependsOn` **不能**表达"有边但不挡"；但这句话本身自相矛盾：如果"留顺序"只是记录，不产生任何约束，那它是文档而不是依赖；如果要产生约束，就必须是 `done` 或 `report` 闸门。现有 `requirement` 已经承担"同批"的归组与可视化，**不需要依赖边**。真正丢掉的不是"并行+顺序"，而是"临时豁免/逃生"，这应该用一次性的人工放行（审计事件）解决，而不是第三档。

### 12.3 `report` 闸门的链路与卡点

#### 12.3.1 一跳的完整链路（A→B）

| 步 | 谁做 | 现状代码 | 失败/离线会怎样 |
|---|---|---|---|
| 1 | Host：`turn/end` → `running→review` + `reportPending` | `trigger/status.ts:82-99` | 会话崩溃、`turn/end` 未发出 → 任务停在 `running`，闸门永不打开 |
| 2 | Host：注入 `[session-reply]` 给指挥官 | `trigger/injection.ts:385-394` | 指挥官忙/有待答审批 → `pending_interaction` 跳过；指挥官离线 → 投递失败/排队；无人重试报告 |
| 3 | 指挥官：调 `commander_task_report` | `tools/index.ts:1502-1512` | 会话/seq/验收项不匹配 → 失败，`reportPending` 保留，闸门保持关闭；只能靠指挥官重试 |
| 4 | Host：清 `reportPending` → 应投 `[task-unblocked]` | 现状**没有**该触发（只在 accept 后投，`notifications.ts:163-166`） | 需新增；投递失败只留在内存队列，等下一次 pump/重启 |
| 5 | 指挥官：调 `commander_task_dispatch(B)` | 首派恒 `needs_confirmation`（`dispatch/service.ts:957`） | 需人工确认；`autoDispatch=false`（`config.ts:58`、`HANDOVER.md:350`） |
| 6 | 人：确认卡 / 或 autoDispatch 门控通过 | `dispatch/service.ts:823` | 不确认 → 链停在 B 的确认卡；全局只有一张未决卡（`notifications.ts:112` 会阻塞新提醒） |
| 7 | Host：`queued→running`（B 开始） | `trigger/status.ts:124` | 完成 |

#### 12.3.2 算不算「无人值守自动续跑」

**不算。** 三个硬约束：

1. **Host 不会自动调 `report`**：报告是指挥官的组织/判断工具（`tools/index.ts:1386` 描述），Host 没有自动 report 的路径；`report` 失败也不会重试。
2. **每跳派发仍需确认**：V5 FAIL 后产品决策是全确认模式，`autoDispatch=false`（`HANDOVER.md:350`；运行期常量 `AUTO_DISPATCH=false`，`config.ts:90`）。即使打开 `autoDispatch`，也要 Jev 门控通过（`dispatch/service.ts:823`），不是默认可用。
3. **没有超时/重发机制**：`[task-unblocked]` 只投一次并写 `dependencyNotifiedAt`（`notifications.ts:96-108`）；如果指挥官收到提醒但没派发，之后不会再提醒（除非重启 backfill，而 backfill 又会跳过已通知）。`NEXT-PHASE.md:20` 明确"没有 scheduler、没有结果轮询"，所以不能靠定时器兜底。

**结论**：`report` 闸门能把"人验收"从每跳拿掉，但拿不掉"指挥官在线并调用 report"和"人确认派发"这两个人/模型环节。它最多是"commander-in-the-loop 的半自动"，不是无人值守。

#### 12.3.3 失败/延迟矩阵

| 情况 | 卡在哪 | 现有兜底 | 建议兜底 |
|---|---|---|---|
| 指挥官离线 | A 停在 `review+reportPending`，B 永不解锁 | 无；下次启动 backfill 只补已 ready 的任务 | 人验收 A（`done` 满足闸门）；或人手动放行 |
| `[session-reply]` 被 pending 审批跳过 | 同上 | 审批结束后可补投？靠 injection retry/backfill | 看板「待报」+ 阻塞 N 提醒人 |
| `report` 校验失败（seq/验收项） | 同上 | 指挥官重试 | 同上；错误要给看板/人可见 |
| `report(blocked)` | A 进 `blocked`，B 永不解锁 | 无下游通知 | 新增 `[task-dependency-blocked]`（report blocked 触发） |
| `no_progress` | A 仍 `running`，B 等 | 无 | 明确告知"闸门不会开"；人 pause/cancel 或指挥官改报告 |
| 提醒投递失败 | 队列内，等下次 pump/重启 | 内存队列 | 启动补提醒 + 看板可见 |
| 提醒已投但指挥官没派 | B 停在 `draft/proposed` | 无重复提醒 | 人手动派发/放行；或接受"提醒一次" |
| 全局已有未决确认卡 | 新解锁提醒被 `pump` 跳过 | 等卡结算 | 保持单卡；提醒排队 |

### 12.4 `report` 语义矩阵（哪些走法开闸）

| report / 动作 | 结果状态 | `reportPending` | 闸门 | 下游通知 | 说明 |
|---|---|---|---|---|---|
| `delivered` | `review` | 清 | **开**（若采纳 report 档） | `[task-unblocked]`（报告已整理） | 正常交付 |
| `partial` | `review` | 清 | **开？**（需拍板） | 同上 | 部分交付是否算交接；建议开但注明 partial |
| `blocked` | `blocked` | 清 | **关** | 新增 blocked 通知 | 需人 recover/accept 或取消 |
| `no_progress`（running） | `running` | 不变 | **关** | 不投 | 只是"还在做"，不是交付 |
| `no_progress`（自动进 review 后） | 拒绝 | 保留 | **关** | 不投 | 代码明确拒绝（`tools/index.ts:1506-1508`） |
| report 校验失败 | 不变 | 保留 | **关** | 不投 | 必须重试 |
| `reportPending` 未清 | `review` | 在 | **关** | 不投 | 「待报」就是闸门关闭 |
| 人 `accept`（含 reportPending） | `done` | 清 | **开**（`done` 兜底） | `[task-unblocked]`（已验收） | `performAccept` 允许空验收/待报（`actions.ts:68-82`） |
| 人 `accept` 后上游返工 | `review→queued` | — | **关** | 新增 `[task-upstream-reopened]` | 下游可能已 running |
| 上游 `cancel/archive` | 终态 | — | **永久关** | `[task-dependency-blocked]` | 无 `none` 后需手动放行/删边 |

**关键定义**：`reportArrived(task) = status==='review' && reportPending===undefined && reportSummary!==undefined`。不要用裸 `review`：legacy/restore 可能没有报告；也不要用 `reportPending===undefined` 单独判断（旧 review 也会满足）。

- **`no_progress` 不是终态**：它只表示"还在做"；后续 `turn/end` 仍会进 `review` + `reportPending`，闸门等下一次 report。若会话再也不结束，闸门永远不开——需要人 pause/cancel 或指挥官改报告。
- **人直接验收可以解锁**：`accept` 允许在 `reportPending` 时执行（`actions.ts:68-82`），`done` 满足闸门；这是"人握最后一关"的兜底。代价是解锁时没有 `reportSummary`，注入文案必须说明"人验收，无报告"，下游 prompt 只能拿 `acceptNote`/目标。

### 12.5 冲突清单

| # | 冲突 | 影响 | 解法/取舍 |
|---|---|---|---|
| C1 | 解锁提醒只在 `accept` 后触发（`actions.ts:102`、`notifications.ts:163-166`），report 不触发 | report 闸门永远收不到 `[task-unblocked]` | 新增 `afterReportReady`，在 report 的**同状态分支**（`tools/index.ts:1555-1588`）和**迁移分支**（`:1590+`）都调用 |
| C2 | `[task-unblocked]` 文案写死"已验收通过"（`notifications.ts:47`） | report 解锁时文案错误 | 按 `done` / `report` 两种原因分别生成；report 版带 `reportSummary` 摘要 |
| C3 | 解锁只挑 `draft/proposed` 后继（`notifications.ts:88-94`） | 下游在 `review/blocked` 时收不到 | 保持现状（已开始的不需要"可派发"提醒）；返工走 `[task-upstream-reopened]` |
| C4 | `dependencyNotifiedAt` 单字段、只投一次（`schema.ts:345`、`notifications.ts:96-108`） | 上游返工后二次 report 不再提醒；提醒一次后指挥官漏派就沉默 | 上游 `review→queued` 时清下游 `dependencyNotifiedAt`；是否加"nag"另拍板 |
| C5 | 「待报」徽标只是"提醒整理"（`auto-review-contract-patch.md:70-75`） | 现在它意味着"下游被卡住" | 待报徽标加「阻塞 N」/tooltip「报告整理后解锁 N 个下游」；不新增状态 |
| C6 | 没有 scheduler/轮询（`NEXT-PHASE.md:20`） | report 延迟/离线无超时，链无限等 | 用 `done` 人验收兜底 + 手动放行；若加超时，是新增定时器，需产品决策（与冻结面冲突） |
| C7 | 全确认模式 + V5 FAIL（`HANDOVER.md:350`） | "自动续跑"根本不成立 | 要么重开 V5/autoDispatch（产品决策），要么承认是"半自动"；report 闸门不能单独解决 |
| C8 | report 是指挥官工具，闸门仍由指挥官控制 | "验收移出 commander"只是换了个 commander 动作；人不再是默认关卡 | `done` 必须满足闸门（人可随时 accept 解锁）；若要求人握最后一关，需人显式 accept 或手动放行 |
| C9 | `no_progress` / `blocked` 不开闸且无下游通知 | 下游静默等待；`no_progress` 可能永远等 | `blocked` 增加 blocked 通知；`no_progress` 明确告知不开闸；看板红/黄标记 |
| C10 | 删 `none` 后失去"临时豁免/卡死逃生" | 上游取消/无法 report 时下游永久卡死 | 补人专用"手动放行"（一次性、带原因、审计、不新增档位）或"人删依赖边"；否则不能删 `none` |
| C11 | `validateDependsOn` 禁止指向 cancelled/非 done 归档（`dependencies.ts:106-113`） | 无 `none` 后该边永久不满足，而人不能改依赖 | 与 C10 同一逃生口；错误文案明确"请手动放行或取消下游" |
| C12 | report 要求 ≥1 条 acceptance（`tools/index.ts:1512`），Host 不校验真伪；且允许从 `queued` 报告 | 闸门压力可能诱导凑验收项；未真正开工也可能开闸 | 保持不校验，但要求 evidence/审计；report 档下游存在时，空 `summary` 或 `queued` 来源的 report 应拒绝或至少标注 |
| C13 | `task-state-machine-final.md` §5.6 明确"report 到 review 不解锁下游" | 与 report 闸门直接冲突 | 必须改契约：§5.6/§6.3 标注由本批注取代；`[task-unblocked]` 触发源增加 report |
| C14 | 交接说明 `acceptNote` 只在人 accept 时写（`actions.ts:94-97`），下游可能在 report 时已开工 | 下游 prompt 拿不到 acceptNote | 解锁时带 `reportSummary`；acceptNote 仍走 accept 后补投（或改为 report 时可选 note，需拍板） |
| C15 | 旧数据零迁移 | `none` 从未实现/发版（v0.3.12 没有 `unlock` 字段） | 仍成立；若 interim 分支写过 `none`，迁移映射 `none→done`（最严，不静默放行） |
| C16 | `waitingFor`/`ready`/`dispatchable`/`dependency_unmet` 文案按 done 写 | report 档会显示/报错错误 | 改为门控谓词 + 分档文案（"等待 A 报告" / "等待 A 验收"） |
| C17 | 看板恢复/归档：`restore` 清 `dependencyNotifiedAt` 并走 `afterTasksChanged`；archived 上游仍永久不满足 | 恢复下游仍可被提醒；归档上游无 `none` 后卡死 | 恢复路径不变；归档/取消上游走 C10/C11 的手动放行；`[task-dependency-blocked]` 文案补"可手动放行" |
| C18 | 二次确认/撤销/审计按三档写（`done→report`、`done→none`、`report→none`） | 删 `none` 后确认条件与审计值变化 | 确认只剩 `done→report`；撤销不变；审计值收窄为 `done/report`；历史 `none` 按 `done` 展示 |

### 12.6 两档后的 UI 差异清单

| 面 | 三档现状 | 两档后 |
|---|---|---|
| 卡片 chip | `验收后` / `报告后` / `顺序` | 仅 `验收后` / `报告后`；`none` 全删 |
| 570 单字形 | `✓` / `◐` / `顺` | 仅 `✓` / `◐` |
| 全 `none` 卡 | 中性 `顺序` chip | **不存在**该状态；无依赖卡直接无依赖条 |
| 「已放行」汇总 | `依赖已放行 · N` | 不变 |
| 抽屉控件 | 三段（验收后/报告后/顺序） | 两段；宽度更松，仍两行排布 |
| 二次确认 | `done→report` / `done→none` / `report→none` | 仅 `done→report`；`report→done` 仍即时 + 撤销 |
| 审计 | 值 `done/report/none` | 值 `done/report`；旧 `none` 历史若存在按 `done` 展示 |
| 文案 | 三档 tooltip | `报告后` = "报告整理完即解锁，不等人验收"；`验收后` = "人验收才解锁" |
| 卡片徽标 | 阻塞 N | 不变（与档位无关） |

**作废的效果图（11/14）**：`01-cards-1440`、`02-cards-1100`、`03-cards-570`（含 `none` 卡/chip）、`05-seq2-drawer-1440`、`06-seq3-confirm-1440`、`07-seq4-echo-1440`、`09-seq6-reset-1440`、`11-drawer-1100`、`12-confirm-1100`、`13-drawer-570`、`14-confirm-570`（抽屉第三行 `顺序`）。
**仍有效（3/14）**：`04-seq1-click-1440`、`08-seq5-undo-1440`、`10-compare-1440`（不含 `none` 数据）。

要不要重出：**建议在 Q1–Q3 拍板后重出**；只需改 `mock.html` 的 2 处数据/控件与 `mock.css` 的第三段样式，然后 `bash shots.sh`，约 0.5 人日设计工作，不涉及功能代码。

### 12.7 修订契约 delta（若采纳两档）

```ts
// TaskRecord
unlock?: Record<string, 'done' | 'report'>   // 缺省 done；键必须是 dependsOn 子集

// 门控
reportArrived(dep) = dep.status === 'review'
                  && dep.reportPending === undefined
                  && dep.reportSummary !== undefined
edgeMet(dep, mode) = isDoneOrArchivedDone(dep)
                  || (mode === 'report' && reportArrived(dep))
// 即：report 档 = done 或 report；done 档 = 仅 done（人验收兜底）
```

- 触发：`report` 成功后（同状态/迁移两条路径）→ `afterReportReady`；`accept` 成功 → `afterAccepted`（done 档）。
- 拒绝：`report(blocked)` 不触发解锁，触发 blocked 通知；`no_progress` 不开闸。
- **空 summary 不开闸**：`reportSummary` 是解锁的必要证据。若存在 `report` 档下游，Host 应直接拒绝 `summary` 为空的 report（`invalid_request`），否则会出现"待报已清、闸门仍关"的哑状态。
- **report 来源**：`queued` 的 report 是竞态兜底；若存在 `report` 档下游，要求 acceptance 至少一条带 evidence，或拒绝。
- 人来兜底：`accept` 允许在 `reportPending` 时执行（现有），写 `done` + `acceptNote`；`done` 满足所有档位。
- 逃生：新增人专用"手动放行"（一次性、带原因、审计、不是第三档）或允许人删依赖边；否则删 `none` 会留下永久卡死。
- 无迁移：`none` 未发版；若 interim 有数据，`none→done`。
- 通知：`[task-unblocked]` 分 `report`/`done` 两种文案；report 版带 `reportSummary`；`[task-dependency-blocked]` 增加 report(blocked) 触发。

### 12.8 需要拍板

| # | 问题 | 推荐 | 代价 |
|---|---|---|---|
| Q1 | 是否删 `none` | 删，但**必须**同时补"人手动放行/删边"逃生口 | 没有逃生口则不能删 |
| Q2 | `partial` 是否解锁 | 解锁，但注入里注明 partial；或只认 delivered | 部分交付可能带病下游 |
| Q3 | `done` 是否满足 report 档 | **是**（人验收兜底；否则人无法解锁） | 与"report 才算"字面略有出入 |
| Q4 | 是否真要无人值守 | 若真要：重开 V5/autoDispatch + Host 自动 report 是另一个产品；否则接受"半自动" | 与冻结的全确认决策冲突 |
| Q5 | report 延迟/失败的处理 | 人验收兜底 + 看板阻塞提示；**不加**定时器（与 no scheduler 冲突）或明确批准加 | 不加则可能长期停 |
| Q6 | 交接说明来源 | `reportSummary`（解锁时） + `acceptNote`（人验收后补投） | 需要改注入文案 |
| Q7 | 作废效果图何时重出 | Q1–Q3 确认后重出 11 张 | 0.5 人日设计工作 |

---

## 13. chip 浮层快捷改档（方案 B，2026-12-09 定稿）

> 用户选定：**点依赖 chip 直接弹浮层改档**，不再要求先进抽屉。
> 主案两档：`done`（验收后，缺省）/ `report`（报告后）；`none` 删除（§12 结论不变）。
> 本节是交互定稿；§2.3 / §3.2 / §3.4 的旧「抽屉唯一编辑面」由本节取代。§12 的结论、冲突清单、契约 delta 未改。

### 13.1 三个面的分工

| 面 | 入口 | 职责 | 不做什么 |
|---|---|---|---|
| **chip 浮层**（主编辑） | 点某条依赖 chip | 改**这一条边**的档位；恢复默认；跳抽屉 | 不看整条链、不看审计、不删边 |
| **完整依赖抽屉**（次级） | 浮层「打开完整依赖抽屉」/ 卡片详情 | 看整条依赖关系、时间线、审计；将来删边/手动放行；也可逐边改档 | 不承担日常快捷改档 |
| **卡片依赖条 / 连线** | 看板 | 只读状态 | 不编辑 |

> `+N` 不是 chip：点它打开**完整依赖抽屉**，不是浮层；「依赖已放行 · N」汇总 chip 同样打开抽屉。只有逐边 chip 弹浮层。

### 13.2 浮层结构

```
┌──────────────────────────────┐   ← 260px @1440 / 218px @1100
│ 依赖档位                  ✕ │
│ ● 修复A  等待验收（报告已整理） 默认 │
│ 当前档位：验收后（默认）        │
│ [ 验收后 ][ 报告后 ]           │
│ 验收后：人在看板验收后解锁。    │
│ 报告后：报告整理完即解锁，不等人验收。│
│ ──────────────────────────── │
│ ↺ 恢复默认（验收后）  打开完整依赖抽屉 → │
│ Esc 关闭 · ←→ 切换 · ↵ 确认    │
└──────────────────────────────┘
```

- **当前档位**：单独一行 `当前档位：<档位>（默认/人设）`；分段控件的选中态与之一致。
- **两档选择**：`验收后` / `报告后`；选中项用品牌色描边 + 淡底；`报告后` 不是"更宽松"的默认，必须人显式选。
- **恢复默认**：行尾 `↺`；只有 `explicit=true` 时可用，点击等价于写回 `done` 并删除显式记录。
- **打开完整依赖抽屉**：文字链 + 箭头；不关闭浮层也可点（实现上先关浮层再开抽屉）。
- **键盘提示**：底部一行；`Esc` 关闭、`←/→` 切档、`↵` 选中/确认。

### 13.3 二次确认（只在放宽时）

```
┌──────────────────────────────┐
│ 依赖档位                  ✕ │
│ ● 修复A ...             默认 │
│ 当前档位：验收后（默认）        │
│ [ 验收后 ][ 报告后 ]  ← 报告后待确认 │
│ ──────────────────────────── │
│ 放宽为「报告后」？             │
│ 报告整理完即解锁，不等人验收。  │
│ 当前有 2 个下游可被解锁；       │
│ 已开始的任务不会被撤回。        │
│              [取消] [确认放宽] │
└──────────────────────────────┘
```

- 触发：`done → report`。
- 文案必须同时出现 **「报告整理完即解锁，不等人验收」** 与 **可解锁下游数量**（按 `draft/proposed` 下游计）。
- `取消` / `Esc` 回到 open 态，不写盘。
- 确认后：浮层关闭，chip 立即回显（`报告后` + 绿色点），toast「已改为报告后放行 · N 个下游可派发」。
- 收紧 `report → done`、恢复默认：**不确认**，立即生效，toast 带 5 秒「撤销」。

### 13.4 定位、翻转与列边界

- 浮层锚定被点的 chip，`position: fixed`（portal 到 board 根层），不改卡片高度、不参与列布局。
- 宽度：`min(260px, 列内容宽 - 8px)`；1440 取 260，1100 取 218；左缘对齐 chip，再 clamp 到 `[列左+4, 列右-4-浮层宽]`，**不越出列边界**。
- 垂直：chip 下方空间 ≥ 浮层高 + 8 → 向下；否则向上；上下都不够时贴视口内并保留 8px。箭头指向 chip 中心。
- 关闭：点外部、`Esc`、切换列/筛选、看板滚动或 resize（避免浮层与 chip 脱位）；SSE 更新时若该边仍在则刷新内容，边被删则关闭并 toast。
- 层级：高于卡片与连线、低于抽屉的 dim；抽屉打开时浮层先关闭。
- 触屏/粗指针：不弹锚定浮层，直接走底部面板（同 570 规则）。

### 13.5 570 窄宽：底部面板

- 浮层改为**全宽底部面板**：`position: fixed; left/right: 0; bottom: 0; max-height: 78vh`，圆角 16/16/0/0，顶部 grab。
- 全屏遮罩 `rgba(5,6,8,.58)`；点遮罩或 `Esc` 关闭；`role="dialog" aria-modal="true"`，焦点困在面板内，关闭后回到原 chip。
- 面板内容与浮层完全一致（当前档位、两段、说明、恢复默认、抽屉入口、键盘提示）；二次确认在面板内展开。
- 安全区：底部 `env(safe-area-inset-bottom)`；面板可滚动。
- 门槛：`max-width: 640px` 或 `(pointer: coarse)`。

### 13.6 键盘与可达性

| 操作 | 行为 |
|---|---|
| `Tab` 到 chip | chip 有可见焦点环；`aria-haspopup="dialog"`、`aria-expanded` |
| `Enter` / `Space` | 打开浮层；焦点落到当前档位按钮 |
| `←` / `→` 或 `Tab` | 在两档间移动；`roving tabindex` |
| `Enter` / `Space` | 选中；`done→report` 进入确认态，焦点到「确认放宽」 |
| 确认态 `Enter` | 确认；`Esc` 回到 open |
| `Esc` | 关闭浮层/面板，焦点回到 chip |
| 570 面板 | 打开时焦点困在面板；遮罩不可聚焦；`Esc`/遮罩关闭 |

- `role="dialog"`（非模态浮层）/ `role="dialog" aria-modal="true"`（570 面板）；分段用 `role="radiogroup"` + `aria-checked`。
- 不劫持看板全局快捷键；打开浮层时暂停卡片 hover 动作。

### 13.7 状态与边界

| 情况 | 浮层表现 |
|---|---|
| 当前是缺省 done | 「当前：验收后（默认）」；`↺` 置灰 |
| 当前是人设 done | 「当前：验收后（人设）」；`↺` 可用 |
| 当前 report | 「当前：报告后（人设）」；选「验收后」立即收紧 + toast |
| 上游 `review` 未整理报告 | chip 显示「等待报告」；选 `report` 后仍等 `reportPending` 清；确认文案不承诺"马上能派" |
| 上游已 `done` | 两档仍可选，但提示"档位不再影响放行" |
| 上游 `cancelled`/非 done 归档 | 两档都不能解锁；提示"需手动放行/删边"（§12.7） |
| 本任务 `archived/cancelled` | chip 不可点或浮层只读 |
| 有未决派发确认 | 可改；提示"确认卡提交时按最新档位重校验" |
| 版本冲突 409 | 关闭浮层、刷新任务、toast「任务已变化，请重试」 |
| 旧 Host 无路由 | chip 点击回落抽屉；浮层控件禁用 + "需升级 Host" |
| 上游返工（review→queued） | 浮层若开着，刷新为「等待验收」；下游已开始时 toast 提示"上游返工，结论可能过期" |

### 13.8 接口与权限（复用，不新增）

- 写：`POST /commander/tasks/:id/dependencies/:depId/unlock`，body `{unlock:'done'|'report', expectedRevision}`；两档枚举。
- 读：TaskView `dependencyEdges[]`（`mode/explicit/state/reportPending`）；浮层不再额外请求。
- 权限：只人可调；**不注册模型工具**；指挥官建边只能写 done（§3.1/§3.5 不变）。
- 审计：每次改动写 timeline `gate`（actor=user / at / before / after）；恢复默认也留一条。
- 抽屉入口：纯 Client 行为，无新接口。

### 13.9 验收清单（本轮交互）

- [ ] 点逐边 chip 弹浮层；`+N`/汇总 chip 打开抽屉，不弹浮层。
- [ ] 1440 浮层在 chip 下方；1100 空间不足时自动翻到上方；两者都不越出列边界。
- [ ] 浮层不撑高卡片（`offsetHeight` 与不打开时一致）。
- [ ] 放宽弹确认，文案含「报告整理完即解锁，不等人验收」与可解锁下游数；取消不写盘。
- [ ] 确认后浮层关闭、chip 回显 `报告后` + 绿色点、toast 正确。
- [ ] 收紧立即生效，5 秒撤销可用；撤销写回原档位。
- [ ] `↺` 仅人设可用；恢复后标签回到「默认」。
- [ ] `Esc` 关闭并回到 chip；`←/→` 切档；`↵` 选中/确认；`Tab` 不逃出浮层。
- [ ] 570 是底部面板，遮罩点击关闭，焦点困在面板，`Esc` 关闭。
- [ ] 点外部/滚动/筛选关闭浮层；SSE 边被删时关闭并提示。
- [ ] 旧 Host：chip 回落抽屉；浮层控件禁用提示。
- [ ] 中英字典两份齐全；`locales.test.ts` 通过。
- [ ] 三档对照图只作回溯，不出现在生产 UI。

### 13.10 效果图

见 §11：`04–09`（1440 序列）、`12–16`（1100 同套）、`17–19`（570 面板）、`20`（三档对照）；
`01–03` 卡片两档，`10` 比较，`11/21/22` 完整抽屉（1440/1100/570）。§12.6 的"11 张作废"已由这组图重出，§12 结论未改。

---

## 附录：本设计引用的现有代码

| 内容 | 位置 |
|---|---|
| 卡片结构/三行栅格 | `packages/dsh-commander/src/client/BoardPage.tsx:900-1040`、`styles.ts:604-900` |
| 容器查询 208/185 | `styles.ts:840-860` |
| 工作区 chip 196/30 | `styles.ts:616-620,733-746` |
| 依赖连线 | `client/BoardDependencies.tsx:78-188` |
| 抽屉依赖区 | `client/TaskModal.tsx:282-325,1094-1101` |
| TaskView 派生 | `host/api/state.ts:180,211-214` |
| 派发守卫 | `host/dispatch/service.ts:652-655,1016-1018` |
| 解锁通知 | `host/tasks/notifications.ts:88-94,163-166` |
| 人路由与注册 | `host/api/routes/handlers.ts:712-718`、`host/api/server.ts:688-701` |
| 客户端写操作封装 | `client/store.ts:654-700` |

> 本文只做设计，未改动功能代码、未改契约正文、未发版、未安装插件。
