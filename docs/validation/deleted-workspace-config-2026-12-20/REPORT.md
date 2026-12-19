# 已删除工作区在指挥官配置页残留与保存报 unknown_workspace · 2026-12-20

- 任务：`task_mxumas9y293a3c`（dsh-commander 0.4.5 → 0.4.6，patch）
- 范围：仅本仓库 `dsh-commander`；未安装到当前 desktop profile、未修改当前 DSH 安装或 `~/.dsh`、未执行本机升级。
- 结论：**已修复并验证通过**；已删除工作区不再出现在指挥官配置列表/目录中，含已删除工作区的旧草案保存不再报 `unknown_workspace`（残留记录随整体替换清理），正常注册工作区的开关/摘要/策略/权限照常保存；真正从未注册的 id 仍按契约返回 `unknown_workspace`。

## 1. 根因

- 工作区注册表（`ctx.workspaceRegistry`）是当前有效工作区的权威来源，DSH `workspace/delete` 只从注册表删除；指挥官 `WorkspaceRecord`（allowed/summary/policy/permissionPreset）存在 commander 域 `workspaces` 表，删除工作区不会同步清理这份 commander 侧配置。
- `buildWorkspaceViews()`（`GET /commander/state`、`PUT /commander/workspaces` 响应）和 `collectWorkspaceDirectory()`（`commander_workspace_list` / 派发 / 会话查询）把**注册表列表与 commander 存储记录直接合并**，存储里已删除工作区的旧记录仍被当成一条工作区渲染到设置页 → 配置页残留（截图中的 Research）。
- `PUT /commander/workspaces` 校验每个提交项必须在注册表中存在，否则 `unknown_workspace`；设置页保存会提交完整列表（含已删除工作区行），因此任何开关/摘要修改都保存失败。
- Client 侧 `SettingsSection` 在本地 `workspacesDirty` 时完全忽略最新 `state.workspaces`，已删除工作区会留在本地草稿中并被提交。

## 2. 修复内容

### Host（权威过滤 + 兼容清理）

- 新增 `packages/dsh-commander/src/host/workspace-registry.ts`：`listRegisteredWorkspaces(ctx)` 统一读取 `workspaceRegistry.list()`，返回 `undefined` 仅表示 registry 服务缺失或 `list()` 失败（供旧宿主/瞬时故障回退），返回数组（可空）即权威列表。
- `src/host/api/state.ts` `buildWorkspaceViews()`：注册表可用时**只列出注册表中的工作区**（× 已存配置），不再合并已删除的存储记录；仅 registry 不可用时回退存储记录。
- `src/host/dispatch/candidates.ts`：`collectWorkspaceDirectory()` 与 `collectWorkspaces()` 同样以注册表为准，已删除工作区不再进入目录/派发候选/`commander_workspace_list`；仅 registry 不可用时回退存储。
- `src/host/api/routes/handlers.ts` `handleWorkspacesPut()`：
  - 注册表可用且提交的 id 不在注册表、但 commander 存储中留有旧记录（=已删除工作区）→ 忽略该项（不报错），随 `replaceAll` 整体替换**一并清掉残留记录**；设置页旧草案不会再失败。
  - 从未注册也从未存储的 id → 仍按契约 `unknown_workspace`（400）。
  - 正常注册工作区按提交值保存 allowed/summary/policy/permissionPreset。

### Client（不再提交已删除工作区）

- `src/client/SettingsSection.tsx`：
  - `state.workspaces` 更新时，即使本地有未保存草稿，也剔除已不在最新列表中的行（仅保留仍存在的工作区草稿）。
  - `saveWorkspaces()` 提交前再按当前 `state.workspaces` 过滤一次；保存成功后同步本地/基线列表。
- 未新增 i18n key、未改 `inject`/`dsh.client` boot 字段。

## 3. 回归测试

- `packages/dsh-commander/tests/integration/deleted-workspace.test.ts`（新增 5 条）：
  1. 已删除工作区不再出现在 `GET /commander/state` 的 workspaces 与 `collectWorkspaceDirectory()`；
  2. 旧草案包含已删除工作区（改开关/摘要）+ 正常 ws-a 的保存返回 200，残留记录被清掉，ws-a 的 allowed/summary/policy/permissionPreset 正常生效；
  3. 仅提交已删除工作区也保存成功且不残留；
  4. 真正未知 id 仍返回 `unknown_workspace`；
  5. registry 不可用时回退存储记录（兼容旧宿主）。
- `packages/dsh-commander/tests/client/settings-v4.test.ts`：新增源码约束测试——草稿按最新列表剔除已删除行、保存前过滤且只提交当前列表。
- 既有测试全部保持通过（`tests/integration/host.test.ts` 的 `PUT /commander/workspaces` 未知工作区拒绝、`workspace-summary.test.ts`、`workspace-name-fallback.test.ts` 等）。

## 4. 验证结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| 全量单测/集成/客户端单测 | `pnpm --filter dsh-commander test` | **1189/1189 PASS**，0 fail |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| Client bundle 校验 | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，sizeBytes 1060261 |
| Client smoke harness | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules node packages/dsh-commander/tests/client/harness/smoke.mjs packages/dsh-commander/lib/client.js` | 58/58 PASS |
| Client 设置页 harness | `... settings-v4.mjs` | 47/47 PASS |
| Client 全量 harness | `run-harness.mjs` | 仅既有 `interact.mjs` 273/274（`current-round session row shows workspace and session title`，HEAD 副本同样失败，非本次改动引入）；其余脚本 PASS |

构建产物 SHA-256（0.4.6 最终构建）：

```text
01158c65f5256e29e0b03f19b41ddd7bfb49c16ee6e683d742521d267e994871  packages/dsh-commander/lib/host/index.js
862e558a49e1fc385988fb57d034101f1927ac679831cda3a2dfafc222cc16f1  packages/dsh-commander/lib/host/workspace-registry.js
a947d4b62704e10b5c637506e0fe18cec0ec39d20d3af30ead362d07b139a0d5  packages/dsh-commander/lib/client.js
9cf931e2379aff06fde9d3e50bdee4acc3ad2b96762dbcb157e3e338d2b4c22d  packages/dsh-commander/lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  packages/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell
```

### 4.1 DSH 0.3.0-rc3 隔离 profile 实机回归（2026-12-20）

- 环境：临时目录 `/tmp/dshc-rc3-regression-v046`；临时 Node `v24.21.0`（`~/.nvm/versions/node/v24.21.0`）；从离线 npm 缓存安装 `@deepseek-ai/dsh@0.3.0-rc.3`（临时 `HOME`/`DSH_HOME`/`DSH_AGENTS_HOME`）；`dsh plugin --profile web add` 安装本仓库构建的 0.4.6 release tarball；`dsh web --no-open --host 127.0.0.1 --port 0`。**未触碰 desktop profile、现有 DSH 安装或 `~/.dsh`**；结束后已停掉该临时实例，临时目录保留证据。
- 步骤与结果（`rc3-isolated-regression.json`，`ok: true`）：
  1. 通过 rc3 `workspace/create` RPC 注册 ws-a / ws-b / ws-old；
  2. `PUT /commander/workspaces` 配置三个工作区（ws-old allowed=true + 摘要）→ 200；
  3. 通过 rc3 `workspace/delete` RPC 删除 ws-old → `deleted: true`；
  4. `GET /commander/state`：仅剩 ws-a / ws-b，**ws-old 不再出现**；
  5. 用设置页风格旧草案（含 ws-old、修改 ws-a 摘要/权限 + 打开 ws-b）保存 → **200 ok**（不再 `unknown_workspace`）；返回与 `GET /commander/state` 均无 ws-old，ws-a/ws-b 的更新全部生效；
  6. 只含剩余工作区的正常保存（关闭 ws-a、打开 ws-b、写摘要/权限）→ 200，最终列表与持久化值正确。
- 安装产物与仓库构建一致：隔离 profile 内 `lib/host/index.js`、`lib/host/workspace-registry.js`、`lib/client.js` SHA-256 与仓库构建一致。

## 5. 与宿主边界

- 根因在 dsh-commander 自身的列表合并与保存校验：宿主 `workspaceRegistry` 删除行为正确（只删注册表，保留目录/会话日志），无需改 DSH 或调用宿主新 API；修复通过现有 `ctx.get('workspaceRegistry')` 软依赖完成，旧宿主 registry 缺失时保留存储回退。
