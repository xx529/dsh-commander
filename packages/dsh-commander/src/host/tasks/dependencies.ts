// 任务依赖（`task-state-machine-final.md` §6）：纯函数 + DAG 校验，不做自动派发。
// ready 只对 draft/proposed 有意义；done 或 done→archived 视为依赖已满足。
import { DEPENDS_ON_MAX } from '../config.ts'
import type { TaskDependencyFact, TaskRecord } from '../schema.ts'

export { DEPENDS_ON_MAX }

/**
 * 人用依赖编辑器允许的任务状态（2026-12-10 方案 A）：开工后也能补/删边。
 * 只影响下一次派发（首派/续派/返工），不打断当前会话；终态与 pending dispatch 另行拒绝。
 * 注意：这是「人用入口」的白名单，不改变指挥官 set_dependencies 的守卫。
 */
export const DEPENDENCY_EDITABLE_STATUSES: ReadonlySet<TaskRecord['status']> = new Set(['draft', 'proposed', 'queued', 'running', 'review', 'blocked'])

/** 任务当前状态是否允许人编辑依赖（不含 pending dispatch 判断）。 */
export function dependencyEditable(task: Pick<TaskRecord, 'status'>): boolean {
  return DEPENDENCY_EDITABLE_STATUSES.has(task.status)
}

export type TaskLookup = (taskId: string) => TaskRecord | undefined
/** 轻量事实查询（变更广播用：不读时间线、不扫全表）。 */
export type TaskDependencyLookup = (taskId: string) => TaskDependencyFact | undefined

/** 依赖边放行档位：done=人验收后（缺省）；report=上游报告整理完（delivered）即放行。 */
export type EdgeMode = 'done' | 'report'
export const EDGE_MODES: readonly EdgeMode[] = ['done', 'report']

/** 某条依赖边的档位；缺省键 = done（旧数据零迁移）。 */
export function edgeMode(task: Pick<TaskRecord, 'unlock'>, dependencyId: string): EdgeMode {
  return task.unlock?.[dependencyId] === 'report' ? 'report' : 'done'
}

/** 该边是否被人显式设过档位（用于「默认/人设」标签与 ↺）。 */
export function edgeExplicit(task: Pick<TaskRecord, 'unlock'>, dependencyId: string): boolean {
  return task.unlock?.[dependencyId] !== undefined
}

/**
 * 上游报告是否已整理完且可开闸：review + reportPending 已清 + 本轮 delivered。
 * 旧数据没有 reportOutcome 时，用「review + 有 reportSummary」兼容为 delivered。
 */
export function reportArrived(dependency: TaskDependencyFact | undefined): boolean {
  if (dependency === undefined) return false
  if (dependency.status !== 'review' || dependency.reportPending !== undefined) return false
  if (dependency.reportOutcome !== undefined) return dependency.reportOutcome === 'delivered'
  return dependency.reportSummary !== undefined && dependency.reportSummary.text.trim() !== ''
}

/** 单条依赖的物理满足：done，或归档前是 done（画图/兼容用，不参与门控）。 */
export function dependencyMet(dependency: TaskDependencyFact | undefined): boolean {
  if (dependency === undefined) return false
  return dependency.status === 'done' || (dependency.status === 'archived' && dependency.archivedFrom === 'done')
}

/** 上游取消/归档：该边视为已满足（user 决策 7；归档不看 archivedFrom）。 */
export function upstreamClosed(dependency: TaskDependencyFact | undefined): boolean {
  return dependency !== undefined && (dependency.status === 'cancelled' || dependency.status === 'archived')
}

/**
 * 边是否已放行（真正的门控）：
 * - 上游取消/归档 → 满足；
 * - 上游 done（含 done→archived）→ 满足（done 也满足 report 档）；
 * - report 档 → 上游报告整理完且 delivered；
 * - 其余未满足。
 */
export function edgeSatisfied(dependency: TaskDependencyFact | undefined, mode: EdgeMode): boolean {
  if (dependency === undefined) return false
  if (upstreamClosed(dependency)) return true
  if (dependencyMet(dependency)) return true
  if (mode === 'report') return reportArrived(dependency)
  return false
}

/** 上游边在当前档位下的展示状态（看板 chip / 抽屉）。 */
export type EdgeState = 'done' | 'report-ready' | 'waiting-report' | 'waiting-accept' | 'cancelled' | 'missing'
export function edgeState(dependency: TaskDependencyFact | undefined, mode: EdgeMode): EdgeState {
  if (dependency === undefined) return 'missing'
  if (upstreamClosed(dependency)) return 'cancelled'
  if (dependency.status === 'done') return 'done'
  if (mode === 'report') return reportArrived(dependency) ? 'report-ready' : 'waiting-report'
  return 'waiting-accept'
}

/** 任务的全部依赖是否已满足（物理口径；不要用于门控）。 */
export function dependenciesMet(task: Pick<TaskRecord, 'dependsOn'>, lookup: TaskDependencyLookup): boolean {
  return (task.dependsOn ?? []).every((id) => dependencyMet(lookup(id)))
}

/** 按档位门控：全部入边是否已放行。 */
export function gatingMet(task: Pick<TaskRecord, 'dependsOn' | 'unlock'>, lookup: TaskDependencyLookup): boolean {
  return (task.dependsOn ?? []).every((id) => edgeSatisfied(lookup(id), edgeMode(task, id)))
}

/** 物理尚未满足的依赖 id（画图/兼容；保持原顺序）。 */
export function waitingFor(task: Pick<TaskRecord, 'dependsOn'>, lookup: TaskDependencyLookup): string[] {
  return (task.dependsOn ?? []).filter((id) => !dependencyMet(lookup(id)))
}

/** 真正拦着派发的依赖 id（按档位门控；保持原顺序）。 */
export function gatingWaitingFor(task: Pick<TaskRecord, 'dependsOn' | 'unlock'>, lookup: TaskDependencyLookup): string[] {
  return (task.dependsOn ?? []).filter((id) => !edgeSatisfied(lookup(id), edgeMode(task, id)))
}

/** ready 只对 draft/proposed 有意义：可派发且门控全部放行。 */
export function isReady(task: Pick<TaskRecord, 'status' | 'dependsOn' | 'unlock'>, lookup: TaskDependencyLookup): boolean {
  return (task.status === 'draft' || task.status === 'proposed') && gatingMet(task, lookup)
}

/**
 * 把一条边从 done 放宽为 report 后能立刻解锁的下游数：
 * 下游仍在 draft/proposed、除这条边外其余门控都已放行、且上游当前报告可开闸。
 */
export function unlockableDownstreamCount(tasks: readonly TaskDependencyFact[], upstreamId: string, lookup: TaskDependencyLookup): number {
  const upstream = lookup(upstreamId)
  if (upstream === undefined || !reportArrived(upstream)) return 0
  return tasks.filter((task) => {
    if (task.id === upstreamId) return false
    if (!(task.dependsOn ?? []).includes(upstreamId)) return false
    if (task.status !== 'draft' && task.status !== 'proposed') return false
    if (edgeMode(task, upstreamId) === 'report') return false
    return (task.dependsOn ?? []).every((id) => id === upstreamId || edgeSatisfied(lookup(id), edgeMode(task, id)))
  }).length
}

/** 出边阻塞数（标题徽标「阻塞 N」）：未终结下游里、当前档位下未放行的边数。 */
export function blockingDownstreamCount(dependents: readonly TaskDependencyFact[], upstream: Pick<TaskRecord, 'id' | 'status'>, lookup: TaskDependencyLookup): number {
  const upstreamTask = lookup(upstream.id)
  if (upstreamTask === undefined) return 0
  if (upstreamTask.status === 'done' || upstreamClosed(upstreamTask)) return 0
  return dependents.filter((task) => {
    if (task.status === 'done' || task.status === 'cancelled' || task.status === 'archived') return false
    if (!(task.dependsOn ?? []).includes(upstream.id)) return false
    return !edgeSatisfied(upstreamTask, edgeMode(task, upstream.id))
  }).length
}

/** 规整 unlock 映射：只保留 dependsOn 里的键与合法档位（set_dependencies 沿用）。 */
export function normalizeUnlock(dependsOn: readonly string[], unlock: Record<string, 'done' | 'report'> | undefined): Record<string, 'done' | 'report'> | undefined {
  if (unlock === undefined) return undefined
  const next: Record<string, 'done' | 'report'> = {}
  for (const id of dependsOn) {
    const mode = unlock[id]
    if (mode === 'done' || mode === 'report') next[id] = mode
  }
  return Object.keys(next).length > 0 ? next : undefined
}

/** 依赖该任务的后继任务（全表扫描；任务量小）。保留元素类型（轻量事实/完整记录均可）。 */
export function dependentsOf<T extends Pick<TaskRecord, 'id' | 'dependsOn'>>(tasks: readonly T[], taskId: string): T[] {
  return tasks.filter((task) => task.id !== taskId && (task.dependsOn ?? []).includes(taskId))
}

/**
 * 是否仍有「未终结」的后继任务（宽松版，用户 2026-11-27 确认）：
 * done/cancelled/archived 视为已终结，其余（draft/proposed/queued/running/blocked/review）都算。
 * 用于 TaskView.hasPendingDependents：看板据此决定验收时是否让人填交接说明。
 */
export function hasPendingDependents(tasks: readonly TaskDependencyFact[], taskId: string): boolean {
  return dependentsOf(tasks, taskId).some((task) => task.status !== 'done' && task.status !== 'cancelled' && task.status !== 'archived')
}

/** 可提醒/可派发的后继：依赖它的任务里 ready 且仍在 draft/proposed 的。 */
export function readyDependentsOf(tasks: readonly TaskRecord[], taskId: string, lookup: TaskLookup): TaskRecord[] {
  return dependentsOf(tasks, taskId)
    .filter((task) => (task.status === 'draft' || task.status === 'proposed') && isReady(task, lookup))
    .sort((left, right) => left.updatedAt - right.updatedAt)
}

/** 启动补提醒用：所有 ready 且尚未提醒过的 draft/proposed 任务。 */
export function unnotifiedReadyTasks(tasks: readonly TaskRecord[], lookup: TaskLookup): TaskRecord[] {
  return tasks
    .filter((task) => (task.status === 'draft' || task.status === 'proposed') && (task.dependsOn?.length ?? 0) > 0 && task.dependencyNotifiedAt === undefined && isReady(task, lookup))
    .sort((left, right) => left.updatedAt - right.updatedAt)
}

export type DependsOnValidation =
  | { ok: true; dependsOn: string[] }
  | { ok: false; code: 'invalid_request' | 'unknown_task' | 'dependency_cycle'; message: string }

/** 图里加入 override 的依赖后是否仍有环（从 override 任务出发 DFS）。 */
function createsCycle(taskId: string, tasks: readonly TaskRecord[], override: readonly string[], lookup: TaskLookup): boolean {
  const edges = new Map<string, readonly string[]>()
  for (const task of tasks) edges.set(task.id, task.dependsOn ?? [])
  edges.set(taskId, override)
  const visiting = new Set<string>()
  const done = new Set<string>()
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true
    if (done.has(id)) return false
    visiting.add(id)
    const next = edges.get(id) ?? lookup(id)?.dependsOn ?? []
    for (const dependency of next) if (visit(dependency)) return true
    visiting.delete(id)
    done.add(id)
    return false
  }
  for (const id of [...edges.keys(), ...override]) if (visit(id)) return true
  return false
}

/**
 * 校验 dependsOn（`commander_task_create` / `commander_task_update(set_dependencies)` 共用）：
 * ≤20、非空、无重复、无自依赖、目标存在、无环；不得指向 cancelled 或「非 done 归档」。
 * 不要求依赖当前已完成（允许排期）。`tasks` 用于环检测（缺省只检查新依赖链）。
 */
export function validateDependsOn(
  taskId: string,
  raw: unknown,
  lookup: TaskLookup,
  tasks: readonly TaskRecord[] = [],
): DependsOnValidation {
  if (raw === undefined) return { ok: true, dependsOn: [] }
  if (!Array.isArray(raw)) return { ok: false, code: 'invalid_request', message: 'dependsOn must be an array of task ids' }
  if (raw.length > DEPENDS_ON_MAX) return { ok: false, code: 'invalid_request', message: `dependsOn supports at most ${DEPENDS_ON_MAX} tasks` }
  const ids: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim() === '') return { ok: false, code: 'invalid_request', message: 'dependsOn must contain non-empty task ids' }
    if (item === taskId) return { ok: false, code: 'invalid_request', message: 'a task cannot depend on itself' }
    if (seen.has(item)) return { ok: false, code: 'invalid_request', message: `duplicate dependency '${item}'` }
    seen.add(item)
    ids.push(item)
  }
  for (const id of ids) {
    const dependency = lookup(id)
    if (dependency === undefined) return { ok: false, code: 'unknown_task', message: `dependency task '${id}' not found` }
    if (dependency.status === 'cancelled') return { ok: false, code: 'invalid_request', message: `dependency task '${id}' is cancelled and can never satisfy the dependency` }
    if (dependency.status === 'archived' && dependency.archivedFrom !== 'done') {
      return { ok: false, code: 'invalid_request', message: `dependency task '${id}' is archived without being done` }
    }
  }
  if (createsCycle(taskId, tasks, ids, lookup)) {
    return { ok: false, code: 'dependency_cycle', message: `dependsOn would create a cycle through '${taskId}'` }
  }
  return { ok: true, dependsOn: ids }
}
