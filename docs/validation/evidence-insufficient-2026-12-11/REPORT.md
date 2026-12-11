# 「验收项证据总显示尚未提供证据」排查与修复（2026-12-11）

> 任务：查 验收项证据总显示尚未提供证据 · 第 1 轮（taskId `task_mxiuwuax069b2c`）
> 范围：`packages/dsh-commander`（Host + Client）与相关文档；未改任务数据、未放宽判定规则。
> 结论：**根因是指挥官侧填法（只填 `verify`，不填 `evidence`）+ 工具描述/返回文案没把这个口径说清**。
> `insufficient` 判定本身正确、未改；本次只补「把要求说清楚 + 拒绝静默丢字段 + 看板解释一句」。
> 验证：`typecheck` PASS；全量单测/集成 **1039/1039 PASS**；`build` PASS；client harness 全量 PASS。

## 1. 判定链路（字段 → 校验 → 展示）

### 1.1 写入侧（`commander_task_report`）

| 步骤 | 代码 | 行为 |
|---|---|---|
| 1. 入参解析 | `src/host/tools/index.ts:1557` 起 | 每条 acceptance 必须有非空 `text` 与整数 `derivedFromSeq`；`verify`、`evidence` 可选，经 `asString`（trim，空白串视为未提供）。 |
| 2. `evidence` 类型 | `src/host/tools/index.ts:1566`（本次新增） | `evidence` 存在但不是字符串 → `invalid_request`。改前会被 `asString` 静默丢弃，直接落入 `insufficient`。 |
| 3. seq 窗口校验 | `src/host/tools/index.ts:1582-1595` | 读该会话事件日志；`seqFrom < minSeq` 或 `seqTo > maxSeq` → `invalid_request`（整份报告拒绝，**不是** insufficient）。每条 `derivedFromSeq` 必须落在 `[seqFrom, seqTo]` 内，否则 `invalid_request`。**注意**：只有 `events` 非空时才做这两项校验（空事件 = 跳过；见 §6）。 |
| 4. **证据判定** | `src/host/tools/index.ts:1622-1631` | **唯一依据**：`acceptance[].evidence`。非空 → `state='evidence_present'`；缺省/空串 → `state='insufficient'`。`verify` 只原样存下做展示，`derivedFromSeq` 只做窗口定位，**都不计入证据**。 |
| 5. 材料归并 | `src/host/tools/index.ts:1636` → `src/host/report-materials.ts:285` | 在第 4 步**之后**运行，只产出 `materials[]`/`materialWarnings[]`，不读也不改 acceptance 的 `state`。材料挂不上与证据判定**无因果**。 |
| 6. 返回 | `src/host/tools/index.ts:1524-1526` | `evidenceState = insufficient.length === 0 ? 'complete' : 'insufficient'`；`insufficient[]` 是缺证据条目的 `text` 列表。本次在 render 里补了 `evidenceGap=…` 说明。 |

### 1.2 存储与读取

- 存储：`AcceptanceItem.state` 落库（`src/host/schema.ts:191-196`，校验器 `src/host/schema.ts:610-619`）。
- 快照：`evidenceInsufficientCount = acceptance.filter(state==='insufficient').length`（`src/host/api/state.ts:251`）。
- 详情：`GET /commander/tasks/:id` 原样返回 `acceptance`（含 `state/evidence/verify`，`src/host/api/routes/handlers.ts:152`）。

### 1.3 展示侧（看板抽屉）

| 展示 | 代码 | 依据 |
|---|---|---|
| 汇总 `{good}/{total} 有证据` | `src/client/TaskModal.tsx:1426-1438`，`src/client/board.ts:1108` | 只数 `state==='evidence_present'`；`insufficient = total - evidence`。 |
| 行内 `⚠️ 尚未提供证据` | `src/client/TaskModal.tsx:1449`；文案 `src/client/locales.ts:868` | `state` 决定图标/颜色；**行内 `evidence` 为空**时显示这句。 |
| 行内 `验证方法 …` | `src/client/TaskModal.tsx:1450` | `verify` 独立展示，不参与 state。 |
| 缺口解释（本次新增） | `src/client/TaskModal.tsx:1455`；文案 `src/client/locales.ts:869` | 当 `acceptance.insufficient > 0` 时补一句：证据缺口 = `acceptance[].evidence` 为空，`verify` 不算证据。 |
| 报告时间线小清单 `（证据不足）` | `src/client/TaskModal.tsx:1918-1920` | 直接读 `row.state`。 |

**映射结论**：`evidenceState=insufficient` ⇔ 至少一条 `acceptance[].state==='insufficient'` ⇔ 该条 `evidence` 为空。
「尚未提供证据」文案与判定一致，**没有显示错位**；误导来自「验证方法」在旁边，容易被读成已提供证据。本次补了一行解释，判定与文案都没有放宽。

## 2. 最小可复现样例

脚本：`evidence/evidence-repro.mts`（用 fake ctx + 真实工具实现，输入即现场形态；运行 `node docs/validation/evidence-insufficient-2026-12-11/evidence/evidence-repro.mts`）。

输入 A（现场形态，不带 `evidence`）：

```json
{
  "taskId": "task_mxiuwuax069b2c", "sessionId": "session-work-1",
  "seqFrom": 1, "seqTo": 10, "outcome": "delivered",
  "acceptance": [
    { "text": "导出 CSV 可用", "verify": "点击导出并检查文件", "derivedFromSeq": 10 },
    { "text": "空数据提示正确", "verify": "空数据导出观察提示", "derivedFromSeq": 10 }
  ],
  "summary": "工作会话已实现导出与提示，调用方给出验收项。",
  "materials": [{ "kind": "file", "title": "评估报告", "path": "/home/sunteng/Open Design/out/report.pdf" }]
}
```

改前输出（`evidence/before-fix.log`）：

```text
evidenceState=insufficient insufficient=2 materials=0
materialWarnings=["materials[0] 文件不存在、不是普通文件或不在允许范围：/home/sunteng/Open Design/out/report.pdf"]
stored: [{text:导出 CSV 可用, verify:点击导出并检查文件, state:insufficient},
         {text:空数据提示正确, verify:空数据导出观察提示, state:insufficient}]
```

改后输出（`evidence/after-fix.log`，判定不变，只多原因）：

```text
evidenceState=insufficient insufficient=2 materialWarnings=1
evidenceGap=item(s) without acceptance[].evidence; verify/derivedFromSeq do not count as evidence
```

输入 B：同样两条，仅把 `verify` 换成/补上 `evidence`（如 `seq 9 tool/result: export.csv 3 行，exit 0`）→ `evidenceState=complete`，两条 `state=evidence_present`。**材料依旧挂不上（`materialWarnings=1`）**，证明材料失败不会连带证据判定。

## 3. 根因结论

1. **主因：指挥官填法**。现场报告每条只给了 `text/verify/derivedFromSeq`，`evidence` 为空 → 按规则全部 `insufficient`。`derivedFromSeq` 在窗口内也救不了，因为它只做窗口定位；`verify` 是「怎么验」，不是「验到了什么」。
2. **放大器：契约没写清**。工具描述原本只列 `{text, verify?, evidence?, derivedFromSeq}`，没写「state 只看 evidence」；返回只有 `insufficient=N`，没有原因。于是同一种填法在每张卡上重复出现。
3. **次因：非字符串 evidence 静默丢弃**。`asString` 对非字符串返回 `undefined`，报告照收但证据丢失（本次改为 `invalid_request`）。
4. **排除项**：
   - `seqFrom=1` 不是原因：窗口不合法会整份 `invalid_request`，不会变成 `insufficient`；现场报告是成功的。
   - `materials` 挂不上不是原因：材料构建在 evidence 判定之后，且不修改 acceptance。
   - 没有「从会话事件自动摘证据」这回事：只有 materials 会从 `deliverables/presented` 自动归并，acceptance 的 evidence 必须显式给。

## 4. 修复内容

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/tools/index.ts` | ① 工具描述写明「state 只看 `acceptance[].evidence`，verify/derivedFromSeq 不算证据」；② `acceptance` 参数描述同步；③ `evidence` 非字符串 → `invalid_request`；④ 返回 render 在缺证据时输出 `evidenceGap=…`；⑤ 判定行加注释锁定口径。 |
| `packages/dsh-commander/src/client/TaskModal.tsx` | 验收区存在缺口时追加一行解释（`board.modal.evidenceGapNote`）。 |
| `packages/dsh-commander/src/client/locales.ts` | zh/en 同步新增 `board.modal.evidenceGapNote`。 |
| `packages/dsh-commander/src/client/styles.ts` | 新增 `.dshc-dm-acc-note`。 |
| `packages/dsh-commander/tests/unit/report-tool.test.ts` | 3 条回归：只填 verify → 全部 insufficient；render 点名 `acceptance[].evidence`；非字符串 evidence 拒绝。 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 1 条回归：缺口解释文案/样式存在。 |
| `docs/architecture/m2m3-contract-patch.md` | §3.2 增「证据口径补注（判定未改）」，明确不要把 verify 放宽成证据。 |

### 改前 / 改后对比

| 场景 | 改前 | 改后 |
|---|---|---|
| 现场形态（只剩 `text+verify+derivedFromSeq`） | `insufficient=2`，无原因 | `insufficient=2` + `evidenceGap=…`（**判定不变**） |
| 同输入 + 每条 `evidence` | `complete` | `complete`（不变） |
| `evidence` 传数组/对象 | 静默丢弃 → `insufficient` | `invalid_request`，报告不落库 |
| 材料挂不上（`materialWarnings>0`） | 只影响 materials | 同左，**不改变** `evidenceState` |
| 抽屉 | `⚠️ 尚未提供证据` + `验证方法`，无解释 | 同上 + 一行「verify 不算证据」 |

### 验证

- `pnpm --filter dsh-commander typecheck` PASS。
- `pnpm --filter dsh-commander test` **1039/1039 PASS**（`evidence/test-all-after.log`）。
- `pnpm --filter dsh-commander build` PASS。
- `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` **32/32 PASS**（`evidence/m23-e2e-after.log`）。
- client harness 全量 PASS（`evidence/client-harness-after.log`）。

## 5. 指挥官侧以后怎么填（一句话）

> **每条验收项必须把会话里实际看到的证据写进 `acceptance[].evidence`（命令输出 / 工具结果 / commit / 文件路径 / URL，或明确写「未见可验证证据」）；`verify` 只写怎么验，不算证据。**

推荐形态：

```json
{ "text": "导出 CSV 可用",
  "verify": "点击导出并检查文件",
  "evidence": "seq 9 tool/result: export.csv 3 行，exit 0",
  "derivedFromSeq": 9 }
```

`seqFrom` 取本轮工作真正开始的 seq（不要猜 1 之外的任意值），`seqTo` 取最后 seq；`derivedFromSeq` 必须落在窗口内——不合法会整份报告被拒，但不会变成「证据不足」。

## 6. 本次未做（需用户拍板或超出范围）

- **判定规则变更（未实施）**：若希望彻底避免看板出现「未提供证据」的待验收任务，需要二选一：
  - A1 收紧：`delivered/partial` 且任一条 `evidence` 为空 → `invalid_request`，强制指挥官补齐后再报告。风险：合理的「未覆盖项」也会被挡住，`blocked/partial` 语义要一起调整。
  - A2 放宽：把 `verify` 也算 `evidence_present`。**不推荐**：验证方法是方法不是证据，会让证据门禁和看板 `X/Y` 失真。
  - 本次采用「改填法 + 同步文档」（B），未改判定；如要 A1/A2 请明确选择。
- **事件日志不可读时跳过 seq 窗口校验**（`src/host/tools/index.ts:1582` 的 `if (seqs.length > 0)`）：属于既有设计（冷会话/回放失败时降级），本次不改；若要收紧需另立契约。
- 未改任务数据；未发版、未安装、未重启。
