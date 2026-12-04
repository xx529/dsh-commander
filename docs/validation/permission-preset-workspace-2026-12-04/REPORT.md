# C 方案：工作区固定权限模式（permissionPreset）实现验证报告

> 日期：2026-12-04
> 范围：`dsh-commander` 单仓库；只实现 C（工作区固定），不做 B（每次派发选择）。
> 约束遵守：未改 DSH 宿主、未改其它插件、未安装到 live profile、未重启 DSH。
> 交付形态：源码 + 单测/集成/e2e/harness 证据；live 效果需用户手动重装/重启后走查。

---

## 1. 行为契约（已实现）

| 场景 | 行为 |
|---|---|
| 工作区 `permissionPreset` 缺省 / `""` | **不调用** `ctx.permissionPresets.set`，完全沿用宿主默认（与改动前一致） |
| 工作区配置了 `read-only` / `workspace-write` / `danger-full-access`，且目标 `mode=new` | `sessionController.create` 成功后、首条 prompt 前调用 `permissionPresets.set(session, preset)` 一次 |
| 目标 `mode=attach` | **零调用**；沿用该会话现有策略，不改标题/不建会话/不写权限 |
| `set` 失败 / 预设未知 / `permissionPresets` 服务缺失 | fail-closed：不投递 prompt，返回 `permission_apply_failed` / `permission_preset_unknown` / `permission_service_missing`，按既有派发失败路径把任务写 blocked |
| 人手在宿主 UI 改权限 | commander 不回写、不同步；设置页只显示工作区配置值（派发默认值），不声称是会话当前策略 |

字段命名：`permissionPreset`（未复用 `capabilityPolicy`）。存储位置：`WorkspaceRecord` 与 `summary` / `capabilityPolicy` 同处，经 `PUT /commander/workspaces` 整体替换。

---

## 2. 改动文件清单

### Host（`packages/dsh-commander/src/host`）

| 文件 | 改动 |
|---|---|
| `schema.ts` | 新增 `WORKSPACE_PERMISSION_PRESETS` / `WorkspacePermissionPreset`；`WorkspaceRecord.permissionPreset?`；`isWorkspaceRecord` 校验 |
| `session/permission.ts`（新增） | `applyPermissionPreset({ctx, sessionId, preset})`：软依赖 `permissionPresets` + `agents`；未知预设先 `resolve` 校验；失败返回稳定 code |
| `dispatch/spawn.ts` | `SpawnInput.permissionPreset?`（预留 B 覆盖）；new 分支 create 后、rename/capability/prompt 前读取工作区配置并 `set`；attach 分支零调用；新增三个失败 code |
| `dsh-types.ts` | 新增 `PermissionPresetsService` 最小面（`resolve?` / `set?`） |
| `api/validation.ts` | `PUT /commander/workspaces` 接受 `permissionPreset`（空串=不设置；非法值 400）；严格未知字段 |
| `api/routes/handlers.ts` | 保存时写入 `permissionPreset`（空串不写字段） |
| `api/state.ts` | `WorkspaceView.permissionPreset: '' \| preset`；两条构建路径都输出 |

### Client（`packages/dsh-commander/src/client`）

| 文件 | 改动 |
|---|---|
| `types.ts` | `WorkspacePermissionPreset`；`WorkspaceView.permissionPreset?`；`WorkspacePatch.permissionPreset?` |
| `state.ts` | `normalizeWorkspacePermissionPreset`；快照归一（非法值→`""`） |
| `SettingsSection.tsx` | 工作区模块新增「权限模式（仅 new 派发）」下拉；草稿/保存/回填字段 |
| `locales.ts` | zh/en 各 6 个 key（标签、默认项、三段文案、提示） |

### 测试

| 文件 | 覆盖 |
|---|---|
| `tests/unit/spawn-permission.test.ts`（新增） | new 有配置→set 且顺序在 prompt 前；未配置→0 调用；attach→create/set 均 0；set 抛错→fail-closed；未知预设/服务缺失→fail-closed；预留 override |
| `tests/integration/dispatch.test.ts` | 走完整 dispatch 服务：工作区配置→confirm→new 会话 set 一次；未配置→0 调用（setup 增加 fake `permissionPresets` + `agents`） |
| `tests/integration/workspace-summary.test.ts` | `PUT /commander/workspaces` 持久化 `permissionPreset`；不设置清空；`GET /commander/state` 回显 |
| `tests/unit/schema.test.ts` / `validation.test.ts` | 记录校验只接受三个预设；空串=不设置；非法值 400 |
| `tests/client/state.test.ts` | 快照 `permissionPreset` 归一 |

### 文档

- `docs/ARCHITECTURE.md`：`WorkspaceRecord` 字段、workspaces 表说明、派发调用顺序（create → permission set → capability → prompt）、失败/attach 口径。
- `docs/architecture/m0-contract-patch.md` §2.3：请求字段、响应示例、整体替换语义。
- `docs/architecture/implementation-plan.md`：路由说明与 state 示例。

---

## 3. 测试与构建结果

全部在仓库工作区运行，未触碰 live profile。

| 项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS（host + client 两套 tsc） |
| 单测 + 集成 + client 单测 | `pnpm --filter dsh-commander test` | **768 / 768 PASS**（0 fail） |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host tsc + client + window） |
| Client harness | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（15 个脚本全通过，含 settings 页渲染/交互回归） |
| M1 e2e | `node packages/dsh-commander/tests/e2e/m1-e2e.mjs` | **56 / 56 PASS** |
| M1R attach e2e | `node packages/dsh-commander/tests/e2e/m1r-e2e.mjs` | **34 / 34 PASS**（attach 不新建会话/不调能力面板） |

说明：harness 的 `react`/`react-dom`/`jsdom` 来自 `/tmp/dshc-harness-modules`（仓库外临时目录），未写入本包 `devDependencies`；这是 harness README 的既有约定。

---

## 4. 手工验证方法（用户重装/重启后）

前置：Host 改动需要重新安装本插件并**由用户手动重启 DSH**；只硬刷新浏览器不够。Agent 未执行安装/重启。

1. **配置策略**
   - 打开 commander 设置页 →「工作区」→ 选一个已启用工作区 →「权限模式（仅 new 派发）」选「只读」→「保存工作区」。
   - 预期：保存成功；重新打开设置页仍显示「只读」；`GET /commander/state` 的该工作区 `permissionPreset` 为 `read-only`。
2. **new 派发生效**
   - 派发一个新任务到该工作区（mode=new）。任务运行后打开新工作会话，查看宿主权限选择器：应为「仅可查看」。
   - 也可以用会话日志确认存在 `permission/preset` = `read-only`、`sandbox/mode` = `read-only`、`approval/policy` = `ask`。
3. **attach 不改**
   - 对一个已有会话（其权限不是「只读」）执行 attach 派发；打开该会话，权限应保持原样。
4. **不设置 = 行为不变**
   - 把该工作区权限模式改回「不设置（跟随宿主默认）」并保存；再派发 new。新会话应使用宿主默认（当前 desktop 默认是「工作区内修改」），commander 不应有任何 `set` 行为。
5. **失败路径（可选）**
   - 在未挂载 `permissionPresets` 的隔离部署里配置工作区策略再派发：任务应 blocked，错误码 `permission_service_missing`，且工作会话不应收到 prompt。单测已覆盖该分支。

> 权限标签来源：DSH 客户端内置中文标签（仅可查看 / 工作区内修改 / 完全权限）。设置页展示的是工作区配置值，不是会话当前真实策略；人手之后在宿主里改权限不会回写 commander。

---

## 5. 已知边界

- 只实现 C；`SpawnInput.permissionPreset` 已预留，后续做 B 时只需在确认卡/工具参数处填值，spawn 的优先级已是「显式传入 > 工作区配置」。
- `permissionPreset` 是 preset 名字，不是单纯的 file sandbox：`danger-full-access` 同时带 `approval: never`（不再弹审批），与 DSH 自身语义一致。
- 工作区配置是「派发默认值」：同一工作区已有会话不会被改；只有之后 new 的会话套用。
- `read-only` 在 `ask` 审批策略下仍允许人工批准单次升权（DSH 的升权阶梯），不是不可逾越的硬墙。
- 安装/重启由用户执行；本轮未验证 live Desktop 的实际会话策略，需按 §4 走查。
