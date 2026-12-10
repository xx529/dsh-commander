# 依赖默认档位配置 · 契约补丁（2026-12-11）

> 状态：已实现（本轮完整落库）
> 范围：`config` 记录加法字段 + `commander_task_create` / `set_dependencies` / 人用补边的默认档位；**不改** `TaskRecord` 数据模型。
> 关联设计：`docs/design/dependency-gate-inline-2026-12-11/README.md`

## 1. 背景

2026-12-09 的边级档位（`TaskRecord.unlock: Record<depId, 'done' | 'report'>`，缺省 done）已落地。
当时指挥官建卡固定使用 done（验收后）；本轮把「新建依赖的默认档位」做成设置页可配置项。

## 2. 配置契约

`ConfigRecord.board` 增加可选字段：

```ts
export type DependencyDefaultMode = 'done' | 'report'

export interface ConfigRecord {
  // ...
  board: {
    archiveAfterDays: number
    syncUserEdits: boolean
    /** 新建依赖的默认档位；缺省/非法值按 done 兼容旧配置。 */
    dependencyDefaultMode?: DependencyDefaultMode
  }
}
```

- 旧配置没有该字段：读取时按 `done` 解释，不需要迁移。
- `defaultConfigRecord()` 新记录写入 `'done'`，保持旧行为。
- 读取统一走 `resolveDependencyDefaultMode(config.board)`（`src/host/config.ts`），非法值回退 done。

### 2.1 写入

`PUT /commander/config` 新增 `board` 段：

```json
{ "board": { "dependencyDefaultMode": "report" }, "requestId": "req_xxx" }
```

- 只接受 `done | report`；未知字段/非法值 400 `invalid_request`。
- `GET /commander/config` 的 `board.dependencyDefaultMode` 始终回显解析后的值（旧配置为 done）。
- `GET /commander/state` 快照增加加法字段 `dependencyDefaultMode`（旧 Client 忽略），Client 用它判定「默认/人设」与设置读回。

## 3. 新建依赖语义

默认档位只作用于**新建边**，不回溯已有边：

| 入口 | 行为 |
|---|---|
| `commander_task_create` 的 `dependsOn` | 默认 done：不写 `unlock`；默认 report：为每条新边写 `unlock[depId]='report'` |
| `commander_task_update(action=set_dependencies)` | 保留已有边的 `unlock`；只给新增边按默认档位写 report（done 不写） |
| `POST /commander/tasks/:id/dependencies`（人用补边） | 同上：新增边按默认档位，已有边保留 |
| 人用单边改档 `POST .../dependencies/:depId/unlock` | 显式写目标档位；`reset=true` 回到**当前配置默认**（默认 done 删除键，默认 report 写 report） |

约束不变：指挥官仍不能显式传 `unlock`（逐边档位只由人改）；不自动派发、不自动改依赖任务状态。

## 4. 前端契约

- 卡片第 4 行行内切换，不调用浮层；`BoardDependencyStrip` 只读 `dependencyEdges`。
- 缩略计数与逐行状态同源：
  - `阻塞 n` = `mode==='done' && state==='waiting-accept'`
  - `等待 n` = `mode==='report' && state==='waiting-report'`
- 悬停依赖行 → `DependencyOverlay` 的 `highlightEdgeKey`（`depId->taskId`）。
- 默认/人设展示：`mode === state.dependencyDefaultMode` → 默认，否则人设（仅明细抽屉展示）。
- 右上角依赖胶囊删除；其它角标不动。

## 5. 兼容与回滚

- Host 旧、Client 新：没有 `board` 配置 → 默认 done；没有 `dependencyDefaultMode` 快照字段 → done；无浮层可降级，改档位旧 Host 会返回 404/405，Client toast「依赖档位接口不可用」。
- Host 新、Client 旧：新字段是加法；旧 Client 继续显示旧 chip/浮层（Host 仍支持 unlock 路由），行为不破坏。
- 回滚：删除 `board.dependencyDefaultMode` 即回到 done；已写入 `unlock` 的边保持原样（不存在自动迁移）。
