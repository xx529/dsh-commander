# 依赖门禁行内切换 · 交互方案（2026-12-11）

> 状态：已实现（本轮为完整实现，不再需要二次确认）
> 上游：`docs/design/dependency-gate-ui-2026-12-09.md`（旧 chip + 浮层方案）
> 契约：`docs/architecture/dependency-default-gate-config-patch.md`
> 验收：`docs/validation/dependency-gate-inline-2026-12-11/REPORT.md`

## 1. 一句话

依赖门禁从「点 chip 弹浮层」改为**卡片第 4 行行内切换**：单条 = 锁链 icon + 标题 + 两档开关；多条 = 默认折叠成「icon + 依赖 N · 阻塞 n · 等待 n」，点开逐条切换；右上角依赖胶囊删除；悬停某条依赖行只高亮对应入边。

## 2. 效果图

| 图 | 说明 |
|---|---|
| ![卡片态](shots/01-cards-1440.png) | 1440：无依赖 / 单条验收后未满足 / 单条报告后未满足 / 单条已放行 / 多条折叠 / 多条展开 |
| ![570](shots/02-cards-570.png) | 570 内容宽：折叠摘要与单条开关不溢出 |
| ![悬停](shots/04-hover-1440.png) | 悬停「补回滚步骤」行：对应入边加粗高亮，其余边压暗 |
| ![设置](shots/03-settings-1440.png) | 设置页「指挥官」模块新增「依赖默认档位」 |

真实看板截图（由 `tests/client/harness/board-gate-live.mjs` 生成）见
`packages/dsh-commander/tests/artifacts/dependency-gate-inline/`。

## 3. 交互细则

### 3.1 卡片第 4 行

| 依赖数 | 默认形态 | 点击 | 档位切换 |
|---|---|---|---|
| 0 | 不渲染（卡片高度不变） | — | — |
| 1 | `[锁链] 标题 [阻塞/等待] [验收◉/报告◉]` | 点标题 = 打开明细 | 点开关立即切换 |
| >1 | `[锁链] 依赖 N [· 阻塞 a] [· 等待 b] [▸]` | 点摘要展开逐条；再点收起 | 展开后每行一个开关 |

- **阻塞** = 验收后档位（`done`）未满足；**等待** = 报告后档位（`report`）未满足；两者由同一个 `dependencyEdges[]` 派生，缩略计数与逐行状态不会互相矛盾。
- 没有彩色圆点；链 icon 用 16px 身份行栅格，icon→文本 6px，文案 10px/16px 行高；开关右缘与其它行的状态列右缘对齐。
- 已放行的行不再显示「阻塞/等待」小字，标题降为三级色；已放行的多依赖摘要显示「依赖 N · 已放行」。
- 全部放行的单条依赖仍保留一行（标题 + 开关），不再压缩成汇总 chip。

### 3.2 开关

- 两档开关：左侧显示当前档位短词（验收/报告），右侧轨道表示报告档；点击切到另一档。
- **即时生效**：`POST /commander/tasks/:id/dependencies/:depId/unlock`，不弹确认框；成功 toast「已改为验收后/报告后放行」，失败 toast 错误。
- 已开工（queued/running/review/blocked）任务：门控只拦下一次派发，行 tooltip 仍显示「下一轮等待验收/报告」；缩略词保持「阻塞/等待」不另造第三套话术。

### 3.3 悬停联动

- 鼠标进入某条依赖行 → 覆盖层只把 `depId -> taskId` 这条入边加粗、发光，其余边压暗到 20%；移出恢复。
- 只对展开后的逐条依赖生效；折叠摘要没有单一对应边，不触发高亮。

### 3.4 去掉右上角胶囊

- 删除标题行「阻塞 N」依赖胶囊；「未读 / 待报 / 待确认 / 继续派发 / 排队中」保持不变。
- 出边（谁在等本任务）仍保留在明细抽屉的「阻塞下游」只读区，不占卡片角标。

### 3.5 设置项

- 位置：设置页 → 指挥官 → 「依赖默认档位」。
- 选项：`验收后`（默认，旧行为）/ `报告后`。
- 保存到 `board.dependencyDefaultMode`；只影响之后**新建**的依赖，已有边不回溯。
- 新建来源：指挥官建卡 `dependsOn`、指挥官 `set_dependencies` 新增边、人用依赖编辑器新增边。
- 「默认/人设」判定：边档位与当前默认一致 → 默认；偏离默认的显式改档 → 人设。

## 4. 不做什么

- 不改 `TaskRecord` 数据模型：复用现有 `dependsOn` / `unlock`；只在配置记录增加一个 `board.dependencyDefaultMode`（可选，旧配置缺省 done）。
- 不自动派发、不自动改依赖任务状态、不引入第三档。
- 不恢复 chip 浮层/底部面板。

## 5. 实现落点

| 文件 | 改动 |
|---|---|
| `src/client/BoardDependencies.tsx` | 新 `BoardDependencyStrip` / `DependencyModeSwitch`；覆盖层 `highlightEdgeKey` |
| `src/client/BoardPage.tsx` | 移除胶囊与浮层状态；行内改档位 + 悬停边状态；设置 toast |
| `src/client/TaskModal.tsx` | 明细依赖行同一开关；移除 `onEditGate` |
| `src/client/SettingsSection.tsx` | 新增依赖默认档位卡片与保存/读回 |
| `src/client/styles.ts` | 第 4 行栅格、开关、折叠摘要、连线高亮/压暗 |
| `src/host/config.ts` / `schema.ts` / `api/*` | 配置字段、校验、configView、snapshot 加法字段 |
| `src/host/tools/index.ts` / `tasks/dependencies.ts` | 新建依赖按默认档位写 `unlock` |
| `src/client/locales.ts` | 中英文案 |
