## v0.5.18 — 任务卡恢复紧凑密度（第 1 轮）

基于 v0.5.17（`88538ec`，含并行会话的 DSH 0.3.0-rc.5 `engines` 声明）发布，仅 Client `styles.ts`（+测试/截图）；保留 v0.5.13/v0.5.14 全列统一结构、全部信息与交互、v0.5.12 foreign-sessions 与 v0.5.17 engines 范围。

### 改动（数值）

- **卡容器**：gap `10→3px`、padding `12→8px 10px`；标题 `15px/650/20.4 → 13.5px/600/18`；身份行 gap `4→2`（行高/icon 仍 16）；脚注 `padding-top 8→5`、gap `4 8→3 6`。
- **顶行仍统一**：工作区 chip `26→24px`（≤208 22）、padding `0 10 0 8 → 0 9 0 7`（≤185 `0 7 0 6`）、font `11.5→10.5`、icon `18→16`；角标统一壳 `24→22px`（≤208 20）、padding `0 7`、gap `3`、font `10/650`、icon `10`；1–3 个单行 / 4 个 ≤185 2×2 / 5 个 3+2 规则不变。
- **待验收区**：round-well `34→24` 高、padding `1 4 1 8`、gap 4；round 步进/标签/切换 `24→20` 高，label 10.5；关键词 well padding `6 8→3 6`（≤185 3 5）；chip `2 5 2 8→1 4 1 7`、font `10.5→10`、line-height `15→14`；tone icon `10→9`（gap 3）。
- **其它**：activity 行 24→22、margin 0；Timeline badge padding `4 7`；deps gap 1 / margin 0；round-hint `4 7`/14；continue-pending padding `2 6`/gap 4。**没有任何信息被隐藏**（四宽 when/cap/run/steps visible 均 true；Timeline 100% / 全部 8 阶段 / read_image / 200ms 仍在）。
- **五列统一收紧**；紧凑模式与 foreign-sessions 会话卡沿用既有 7 10 / gap3 的 51px 规格未改（已是最紧）；foreign-sessions 全部行为不动。**无 Host/状态机/审批/权限/DSH 宿主改动**。

### 对照数据（真实 Chrome，暗/亮 × 252/220/196/164，10 卡 fixture 含 Timeline+activity）

- 典型详细卡 252：**161.4→123px（−23.8%）**；v0.5.11 也是 123px。220/196/164：159.4/157.5/157.5 → **121/119.9/119.9**。
- 733px 列体 / 8px gap 同屏标准卡：**4→5 张**（v0.5.11=5），四档宽度均如此。
- review 276.4→177（−36.0%，同屏 2→4）；review-four 309.7→223.8（−27.7%，2→3）；Timeline 276.8→197（−28.8%，2→3）；legacy 189.4→123（−35.1%，3→5）。
- before v0.5.17 72/104 checks → after **104/104**（96→新增 8 条可见性检查）；before 的 32 条不符均为紧凑目标值（chip 26/24、flags 24/22、title 15/650、gap10/padding12、标准卡 157.5–161.4px 等）。

### 验证

- typecheck PASS；全量单测 **1286/1286**；build / build:native / verify-bundle PASS。
- 全量 client harness PASS（`board-unified-card` **19/19** 扩到 10 卡并更新密度断言；`board-conclusion-tags` 84/84；`foreign-sessions` 35/35；`board-round-switch` 50/50；`board-round-time` 42/42 等）。
- 证据与 8 张 before/after 对照：`docs/validation/task-card-density-compact-2026-12-26/REPORT.md`、`evidence/compare-shots/compare-{dark,light}-{252,220,196,164}.png`。

### 安装 / 生效

- 仅 Client（`lib/client.js`）→ 安装后先硬刷新 **⌘R**；仍无效再 **⌘Q** 完全退出重开 DSH。安装返回 `restart-required` 属预期；未自动重启。
