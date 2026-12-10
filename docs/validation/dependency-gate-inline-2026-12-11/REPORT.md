# 依赖门禁行内切换 + 默认档位 + 去掉右上角胶囊 · 验收（2026-12-11）

> 状态：**已实现并验证**（本轮完整实现）
> 交付任务：`task_mxhn1flvc88b4d`
> 设计/交互方案：`docs/design/dependency-gate-inline-2026-12-11/README.md`
> 契约补丁：`docs/architecture/dependency-default-gate-config-patch.md`
> 基线：仓库 `master` + 本轮未提交改动；插件版本仍为 `0.3.27`（本轮未发版、未安装到 live）

## 0. 结论

| 用户要求 | 结果 |
|---|---|
| 1) 默认档位可配置，新建依赖按默认 | ✅ 设置页「指挥官 → 依赖默认档位」；`board.dependencyDefaultMode` 保存/读回；指挥官建卡、`set_dependencies` 新增边、人用补边均按默认；已有边不变 |
| 2) 去掉弹窗，依赖区行内可操作 | ✅ 删除 `DependencyGatePopover.tsx`；卡片单条 = 锁链 icon + 标题 + 两档开关；多条展开逐条开关；点击即写盘 |
| 3) 视觉：无彩色圆点、与其它行对齐 | ✅ 16px 身份 icon 栅格、6px icon→文本、10px/16px 文本、开关右缘对齐状态列；无 dot |
| 4) 多依赖折叠 | ✅ 默认「依赖 N · 阻塞 n · 等待 n」，点击展开/收起 |
| 5) 悬停联动 | ✅ 悬停逐条依赖行只高亮 `depId->taskId` 入边，其它边压暗；移出恢复 |
| 6) 去掉右上角胶囊 | ✅ 标题行不再渲染依赖胶囊；未读/待报/待确认等角标保留；缩略语义合并到第 4 行 |

未改 `TaskRecord` 数据模型：复用 `dependsOn` / `unlock`，仅 `ConfigRecord.board` 增加可选字段。

## 1. 交互方案（先于实现）

静态交互方案图（实现前产出）：`docs/design/dependency-gate-inline-2026-12-11/shots/`

| 图 | 内容 |
|---|---|
| `01-cards-1440.png` | 无依赖 / 单条验收后未满足 / 单条报告后未满足 / 单条已放行 / 多条折叠 / 多条展开 |
| `02-cards-570.png` | 570 内容宽下的折叠与展开 |
| `03-settings-1440.png` | 设置页「依赖默认档位」 |
| `04-hover-1440.png` | 悬停依赖行 → 对应连线高亮 |

真实看板截图（实现后，由 `tests/client/harness/board-gate-live.mjs` + 真实 `lib/client.js` 生成）：

| 图 | 内容 |
|---|---|
| `packages/dsh-commander/tests/artifacts/dependency-gate-inline/collapsed-1440.png` | 单条 + 多条折叠 + 全部已放行 |
| `packages/dsh-commander/tests/artifacts/dependency-gate-inline/expanded-1440.png` | 多条展开逐条开关 |
| `packages/dsh-commander/tests/artifacts/dependency-gate-inline/hover-1440.png` | 悬停 `task_b` → 只高亮 `task_b->task_down`，其余边压暗 |
| `packages/dsh-commander/tests/artifacts/dependency-gate-inline/collapsed-570.png` / `expanded-570.png` | 570 视口 |

## 2. 改动文件

### Host

| 文件 | 改动 |
|---|---|
| `src/host/schema.ts` | `ConfigRecord.board.dependencyDefaultMode?`、默认记录、validator 可选校验 |
| `src/host/config.ts` | `resolveDependencyDefaultMode()`（缺省/非法 → done） |
| `src/host/api/validation.ts` | `PUT /commander/config` 新增 `board` 段校验 |
| `src/host/api/routes/handlers.ts` | 配置 PUT 合并 board；configView 回显；人用补边默认档位；reset 跟随配置默认 |
| `src/host/api/state.ts` | `CommanderSnapshot.dependencyDefaultMode` 加法字段 |
| `src/host/tools/index.ts` | 建卡 / `set_dependencies` 的新增边按默认档位写 `unlock`；指挥官显式 `unlock` 仍拒绝 |

### Client

| 文件 | 改动 |
|---|---|
| `src/client/BoardDependencies.tsx` | 新 `BoardDependencyStrip` / `DependencyModeSwitch`；无 chip/浮层；覆盖层 `highlightEdgeKey` + 压暗 |
| `src/client/BoardPage.tsx` | 移除右上角阻塞胶囊、浮层状态与渲染；行内改档位 + 悬停边状态；toast |
| `src/client/TaskModal.tsx` | 明细依赖行改为同一行内开关；移除 `onEditGate`；默认/人设按配置默认判定 |
| `src/client/SettingsSection.tsx` | 指挥官模块新增「依赖默认档位」卡片、保存、读回、脏状态、底部保存栏接入 |
| `src/client/DependencyGatePopover.tsx` | **删除** |
| `src/client/styles.ts` | 第 4 行栅格、两档开关、折叠摘要、连线高亮/压暗、明细依赖行；删除浮层 CSS |
| `src/client/board.ts` | （沿用上一轮未提交的工作区多选改动） |
| `src/client/locales.ts` | 中英文案（依赖计数/状态/开关/设置项） |
| `src/client/state.ts` / `types.ts` / `store.ts` | 快照/配置类型接收 `dependencyDefaultMode` |

### 测试与文档

- `tests/unit/validation.test.ts`：board 配置校验。
- `tests/unit/tools.test.ts`：默认 done/report 下的建卡与 `set_dependencies`。
- `tests/integration/task-dependencies.test.ts`：PUT/GET 读回、人用补边默认、reset 回到配置默认。
- `tests/client/harness/board-dependency-gate.mjs`：重写为行内切换/折叠/悬停高亮/明细开关/编辑器回归（43 项）。
- `tests/client/harness/settings-v4.mjs`：新增默认档位保存断言（47 项）。
- `tests/client/harness/smoke.mjs` / `interact.mjs`：设置页卡片数量更新。
- `tests/client/harness/board-gate-live.mjs`：新夹具 + 截图开关（`?shot=1&expand=1&hover=task_b`）。
- `tests/client/harness/README.md`：更新说明与实测记录。
- `docs/design/dependency-gate-inline-2026-12-11/`、`docs/architecture/dependency-default-gate-config-patch.md`、本报告。

## 3. 验证结果

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | **PASS**（exit 0） |
| `pnpm --filter dsh-commander test` | **1027/1027 PASS** |
| `pnpm --filter dsh-commander build` | **PASS**（`lib/client.js`、`lib/window.js`、`lib/host`） |
| 全量 client harness（27 脚本） | **PASS**；重点：`board-dependency-gate 43/43`、`settings-v4 47/47`、`board-edge-label 18/18`、`smoke 51/51`、`interact 257/257`、`board-panel 110/110` |
| `tests/e2e/handoff-e2e.mjs`（隔离真实 Host + stub 模型） | **48/48 PASS**（含 GATE：新边缺省 done、人改 report、report-ready 解锁、收紧/reset/非法边） |

构建产物（本轮）：
- `lib/client.js` 约 1.0 MB（wrap-client 输出）
- `lib/window.js` 约 1.0 MB
- `lib/host` tsc 产物

## 4. 人工验证步骤

> 本轮未安装到 live、未重启 DSH。Host 有改动 → 需要用户自行重装 + 重启；Client 改动也需要重装后的新快照（只硬刷新可能仍用旧 core）。

1. 按 `AGENTS.md` 的 Release 预构建流程安装本轮构建（或临时把仓库 `lib/` 产物放进测试 profile），重启 DSH。
2. 打开看板，找一张单条依赖的卡：
   - 第 4 行应为「锁链 icon + 上游标题 + 阻塞/等待 + 两档开关」；
   - 标题行右上角不再有依赖胶囊；未读/待报仍存在。
3. 点开关：立即切换，出现「已改为…」toast；刷新/重开看板后档位保持（Host 持久化）。
4. 找一张多条依赖的卡：
   - 默认只显示「依赖 N · 阻塞 n · 等待 n」；
   - 点击展开逐条；再点收起；
   - 鼠标悬停某条，只对应入边加粗高亮、其它边压暗；移出恢复。
5. 设置 → 指挥官 → 依赖默认档位：改为「报告后」并保存；关闭再打开设置，应为「报告后」。
6. 让指挥官新建一个带依赖的任务（`dependsOn`）：新边应为「报告后」；已有任务/已有边不变。
7. 明细抽屉依赖行：同样是行内开关；与设置默认一致显示「默认」，偏离显示「人设」；不再弹浮层。

## 5. 已知限制 / 注意

- 多依赖折叠状态是卡片本地 UI 状态：卡片跨列移动/过滤后重新挂载会回到默认折叠（不持久化，也不写 Host）。
- 默认档位只影响新建边；修改设置不会回溯历史边（符合“新建依赖按该默认走”）。
- 旧 Host + 新 Client：改档位路由 404/405 时 toast「依赖档位接口不可用（请升级 Host）」；其它只读展示降级。
- 旧 Client + 新 Host：仍然使用旧 chip/浮层（Host 兼容保留 unlock 路由与默认 done）。
