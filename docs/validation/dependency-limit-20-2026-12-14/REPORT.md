# 任务依赖数量上限放宽到 20 · 实现与验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxmpsn3sc467b0` 第 1 轮
- 范围：只改 `dsh-commander` 依赖数量上限及相关文案/文档/测试；不改无环、自依赖、重复、终态等校验语义，不顺手改其它任务。
- 结论：上限从 5 放宽到 20；Host 常量集中到 `config.ts`，Client 通过同名常量同步并由单测保证一致。

## 写死 5 的位置清单（改动前）

| 位置 | 原内容 | 处理 |
|---|---|---|
| `packages/dsh-commander/src/host/tasks/dependencies.ts:5` | `export const DEPENDS_ON_MAX = 5` | 移到 `src/host/config.ts` 集中为 `DEPENDS_ON_MAX = 20`，`dependencies.ts` 导入并 re-export |
| `packages/dsh-commander/src/host/schema.ts:711` | `if (!Array.isArray(value) \|\| value.length > 5) return false` | 改为 `> DEPENDS_ON_MAX`（同一常量）；更新注释/类型注释 |
| `packages/dsh-commander/src/client/TaskModal.tsx:425,469,473,481` | 4 处 `draft.length >= 5` | 导入 Client `DEPENDS_ON_MAX` 并统一判断；`depsEditMax/depsEditHint` 传 `{ max: DEPENDS_ON_MAX }` |
| `packages/dsh-commander/src/client/locales.ts:555,565,1648,1658` | 「最多 5 条」「最多 5 条依赖」「at most 5」「At most 5 dependencies」 | 改为 `{max}` 插值模板，中英同步；渲染为 20 |
| `packages/dsh-commander/src/host/tools/index.ts:445,453,805` | `up to 5`、`≤5`（create / set_dependencies 参数描述） | 改为 `20` / `≤20` |
| `packages/dsh-commander/src/host/session/prompt.ts:24` | system prompt 4g「set_dependencies（dependsOn，≤5、无环）」 | 改为模板插值 `≤${DEPENDS_ON_MAX}` |
| `packages/dsh-commander/src/host/api/routes/handlers.ts:819` | 路由注释「复用 validateDependsOn（≤5/...）」 | 改为 `≤20` |
| `packages/dsh-commander/tests/unit/dependencies.test.ts:91` | 断言用 5 条合法、6 条被拒 | 改为 20 条合法、21 条被拒并校验错误文案 `at most 20` |
| `packages/dsh-commander/tests/integration/task-dependencies-set.test.ts:191` | 校验用例用 6 条被拒 | 改为 20 条保存成功、21 条 400 且提示 `at most 20` |
| `docs/ARCHITECTURE.md`（318/465/822） | 依赖 ≤5 | 改为 ≤20 |
| `docs/architecture/task-state-machine-final.md`（197/327/556/633） | 依赖 ≤5 / 最多 5 个 | 改为 ≤20 / 最多 20 个 |
| `docs/architecture/task-state-machine-contract-patch.md`（519/538） | 最多 5 个 / ≤5 | 改为 20 |
| `docs/architecture/implementation-plan.md`（697） | dependsOn（≤5、无环） | 改为 ≤20 |
| `docs/architecture/dependency-backfill-contract-patch.md`（78） | 复用 validateDependsOn：≤5 | 改为 ≤20 |
| `docs/design/task-dependency-graph/README.md`（97/175/371/512/518/596/687/824/845/1010/1024） | 入度 ≤5 / 最多 5 个 / 5N 等 | 按新上限同步为 20 / 20N；「阻塞 N」tooltip 最多 5 条是下游显示条数，与依赖上限无关，未改 |

说明：

- `AGENTS.md` 中没有「依赖 ≤5 / dependsOn 最多 5」的表述（仅有通用「零运行时依赖」描述），无需改动。
- 历史审计/评估文档（如 `docs/architecture/dependency-backfill-entry-evaluation-2026-12-10.md`、`docs/architecture/dependency-gate-acceptance-review-v2-2026-12-09.md`、既有 `docs/validation/` 报告）按仓库约定不回溯改写当时结论；新上限以本报告与当前契约文档为准。
- 其它 5（如 `acceptanceHistory` 最多 5 轮、`handoffSeen` ≤50、气泡 5 行、5 秒撤销、阻塞 tooltip 最多 5 条）与依赖数量上限无关，未改。

## 改动文件

- `packages/dsh-commander/src/host/config.ts`：新增集中常量 `DEPENDS_ON_MAX = 20`。
- `packages/dsh-commander/src/host/tasks/dependencies.ts`：导入/重导出 `DEPENDS_ON_MAX`；注释更新（无环、自依赖、重复、终态限制保留）。
- `packages/dsh-commander/src/host/schema.ts`：`isDependsOn` 改用 `DEPENDS_ON_MAX`（避免 20 条记录被 schema 拒绝）；注释更新。
- `packages/dsh-commander/src/host/api/routes/handlers.ts`：注释更新。
- `packages/dsh-commander/src/host/tools/index.ts`：工具描述上限改为 20。
- `packages/dsh-commander/src/host/session/prompt.ts`：system prompt 上限使用常量插值。
- `packages/dsh-commander/src/client/board.ts`：新增与 Host 同步的 `DEPENDS_ON_MAX = 20`。
- `packages/dsh-commander/src/client/TaskModal.tsx`：编辑器前端上限判断与文案插值改用 `DEPENDS_ON_MAX`。
- `packages/dsh-commander/src/client/locales.ts`：中英 `depsEditHint` / `depsEditMax` 改为 `{max}` 插值模板。
- `packages/dsh-commander/tests/unit/dependencies.test.ts`：20/21 边界、错误文案、前后端常量一致性断言。
- `packages/dsh-commander/tests/unit/schema.test.ts`：任务记录 `dependsOn` 20 条通过校验、21 条被拒。
- `packages/dsh-commander/tests/integration/task-dependencies-set.test.ts`：人用依赖路由保存 20 条成功、21 条 400 且提示 20；CAS 冲突不覆盖已保存依赖。
- `packages/dsh-commander/tests/client/locales.test.ts`：锁定中英 `{max}` 文案。
- 文档：`docs/ARCHITECTURE.md`、`docs/architecture/task-state-machine-final.md`、`docs/architecture/task-state-machine-contract-patch.md`、`docs/architecture/implementation-plan.md`、`docs/architecture/dependency-backfill-contract-patch.md`、`docs/design/task-dependency-graph/README.md`。

## 验证结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过（Host + Client） |
| `node --test packages/dsh-commander/tests/unit/dependencies.test.ts packages/dsh-commander/tests/unit/schema.test.ts packages/dsh-commander/tests/integration/task-dependencies-set.test.ts packages/dsh-commander/tests/client/locales.test.ts` | **29/29 通过**（修正首跑的 CAS 断言后单独复跑确认） |
| `pnpm --filter dsh-commander test` | **1115/1115 通过** |

未安装、未重启、未 push。
