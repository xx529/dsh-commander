/**
 * 任务卡「工作会话 Timeline」只读派生（DSH 可选插件 @deepseek-ai/dsh-timeline）。
 *
 * 链路：task.primarySessionId → 工作会话的 sessionProjections `timeline` 视图 →
 * activeTreeId 指向的树 → 按 dsh-timeline 的 measureAll 同口径算进度与顶层阶段。
 *
 * 边界：
 * - 只有任务状态 running / blocked 显示；其余状态不读取、不输出字段。
 * - 只从 live Session 的投影读；插件未启用 / key 未注册 / 树缺失 / 错误 → undefined（整块省略）。
 * - `primarySessionId` 是会话级归属，不回退旧轮 assignments；同一会话共用的任务读同一棵树。
 * - 不 import dsh-timeline 运行时（可选插件）；算法在本文件复算并有契约测试。
 */
import type { SessionProjectionsService, SessionsQueryService, SessionLike } from './dsh-types.ts'
import type { TaskRecord } from './schema.ts'

/** 任务卡只在这两个状态显示 Timeline 进度徽章（用户 2026-12-21 拍板）。 */
export const WORK_TIMELINE_STATUSES: readonly TaskRecord['status'][] = ['running', 'blocked']

/** 是否属于允许显示的任务状态（不判断数据是否存在）。 */
export function showsWorkTimeline(status: string): boolean {
  return WORK_TIMELINE_STATUSES.includes(status as TaskRecord['status'])
}

type StageStatus = 'pending' | 'active' | 'paused' | 'blocked' | 'done' | 'retired'

interface TimelineTaskLike {
  id: string
  parent: string | null
  title: string
  status: StageStatus
  done: readonly [number, number]
  timeShare: number
  note?: string
  updatedAt?: number
}

export interface WorkTimelineStage {
  id: string
  title: string
  /** 顶层阶段：done/active/paused/blocked/pending。 */
  status: Exclude<StageStatus, 'retired'>
  /** 权重份额直出的阶段完成度 0..1。 */
  progress: number
  weight: number
  note?: string
  /** 父子树时递归列出非 retired 的直接子任务；扁平树不出现。 */
  children?: WorkTimelineStage[]
}

export interface WorkTimelineMeasurement {
  /** 1.0 只会在整树 done 时出现；否则封顶 0.9999（与 dsh-timeline measureAll 一致）。 */
  progress: number
  status: 'pending' | 'active' | 'paused' | 'blocked' | 'done'
  /** 四个语义分段，和为 1（active/pending/blocked 为剩余量中按权重分配）。 */
  parts: { done: number; active: number; pending: number; blocked: number }
  /** 非 retired 顶层阶段（按树顺序；父子树时 `children` 递归带出子任务）。 */
  stages: WorkTimelineStage[]
}

export interface WorkTimelineView extends WorkTimelineMeasurement {
  /** 活动计划树的标题（tree.title）。 */
  planTitle: string
  /** 树内最新任务 updatedAt / lastTaskUpdate / createdAt 的最大值。 */
  updatedAt: number
}

/** 当前指针投影视图的宽松形状（可选依赖；一切字段运行时校验）。 */
interface TimelineProjectionView {
  trees?: unknown
  activeTreeId?: unknown
  error?: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const STATUSES: readonly StageStatus[] = ['pending', 'active', 'paused', 'blocked', 'done', 'retired']

/** 解析一棵树的原始任务数组；格式不符合即返回 undefined（降级不猜）。 */
function readTemplateTasks(value: unknown): TimelineTaskLike[] | undefined {
  if (!Array.isArray(value)) return undefined
  const tasks: TimelineTaskLike[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!isRecord(raw)) return undefined
    const { id, parent, title, status, done, timeShare } = raw
    if (typeof id !== 'string' || id === '' || seen.has(id) || !(typeof parent === 'string' || parent === null)) return undefined
    if (typeof title !== 'string' || typeof status !== 'string' || !STATUSES.includes(status as StageStatus)) return undefined
    if (!Array.isArray(done) || done.length !== 2 || !finite(done[0]) || !finite(done[1]) || done[1] <= 0 || done[0] < 0 || done[0] > done[1]) return undefined
    if (!finite(timeShare) || timeShare <= 0) return undefined
    const note = typeof raw.note === 'string' && raw.note !== '' ? raw.note : undefined
    const updatedAt = finite(raw.updatedAt) ? raw.updatedAt : undefined
    seen.add(id)
    tasks.push({
      id, parent, title, status: status as StageStatus,
      done: [done[0], done[1]], timeShare,
      ...(note !== undefined ? { note } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    })
  }
  return tasks
}

interface Measured {
  progress: number
  status: Exclude<StageStatus, 'retired'>
  parts: { done: number; active: number; pending: number; blocked: number }
}

/**
 * 与 dsh-timeline `measureAll(tasks, withParts)` 同口径：
 * - 同父任务的权重除以该父下 max(timeShare) 归一；组任务进度按加权平均。
 * - 叶：done→1，其他→done[0]/done[1]；非全 done 的 progress 封顶 0.9999。
 * - 状态聚合顺序：全 done → done；有 active → active；有 blocked → blocked；有 paused → paused；否则 pending。
 * - paused 在剩余分段中归 pending；blocked 单独成段并带斜纹。
 * @param rawTasks 任务树原始 tasks。
 * @returns 顶层（virtual root）合计；空树/全 retired 或形状无效返回 undefined。
 */
export function measureWorkTimeline(rawTasks: unknown): WorkTimelineMeasurement | undefined {
  const tasks = readTemplateTasks(rawTasks)
  if (tasks === undefined) return undefined
  const children = new Map<string | null, TimelineTaskLike[]>()
  for (const task of tasks) {
    if (task.status === 'retired') continue
    const group = children.get(task.parent)
    if (group === undefined) children.set(task.parent, [task])
    else group.push(task)
  }
  const measure = (id: string | null): { measured: Measured; children: readonly TimelineTaskLike[] } | undefined => {
    const rows = children.get(id)
    if (rows === undefined || rows.length === 0) return undefined
    const values = rows.map((task) => {
      const nested = measure(task.id)
      const rest = (status: Exclude<StageStatus, 'retired'>): Exclude<StageStatus, 'retired'> =>
        status === 'active' || status === 'blocked' ? status : 'pending'
      let value: Measured
      if (nested !== undefined) {
        value = nested.measured
      } else {
        const progress = task.status === 'done' ? 1 : task.done[0] / task.done[1]
        const status = task.status === 'retired' ? 'pending' : task.status
        value = {
          progress,
          status,
          parts: {
            done: progress,
            active: status === 'active' ? 1 - progress : 0,
            pending: rest(status) === 'pending' ? 1 - progress : 0,
            blocked: status === 'blocked' ? 1 - progress : 0,
          },
        }
      }
      return { task, value }
    })
    const largest = Math.max(...rows.map(task => task.timeShare))
    const total = values.reduce((sum, { task }) => sum + task.timeShare / largest, 0)
    const statuses = values.map(({ value }) => value.status)
    const status: Exclude<StageStatus, 'retired'> = statuses.every(state => state === 'done')
      ? 'done'
      : statuses.includes('active')
        ? 'active'
        : statuses.includes('blocked')
          ? 'blocked'
          : statuses.includes('paused')
            ? 'paused'
            : 'pending'
    const progress = status === 'done'
      ? 1
      : Math.min(0.9999, values.reduce((sum, { task, value }) => sum + (task.timeShare / largest) * value.progress, 0) / total)
    const parts = { done: 0, active: 0, pending: 0, blocked: 0 }
    for (const { task, value } of values) {
      const share = task.timeShare / largest / total
      for (const state of ['done', 'active', 'pending', 'blocked'] as const) parts[state] += share * value.parts[state]
    }
    parts.done = progress
    const rest = parts.active + parts.pending + parts.blocked
    for (const state of ['active', 'pending', 'blocked'] as const) {
      parts[state] = rest === 0 ? 0 : (parts[state] / rest) * (1 - progress)
    }
    if (rest === 0) parts[status === 'active' || status === 'blocked' ? status : 'pending'] = 1 - progress
    return { measured: { progress, status, parts }, children: rows }
  }
  const top = measure(null)
  if (top === undefined) return undefined
  const stageOf = (task: TimelineTaskLike): WorkTimelineStage => {
    const nested = measure(task.id)?.measured
    const status = task.status === 'retired' ? 'pending' : task.status
    const progress = nested?.progress ?? (status === 'done' ? 1 : Math.min(0.9999, task.done[0] / task.done[1]))
    const note = typeof task.note === 'string' && task.note !== '' ? task.note : undefined
    const children = childrenOfStage(task.id)
    return {
      id: task.id,
      title: task.title,
      status: nested?.status ?? status,
      progress,
      weight: task.timeShare,
      ...(note !== undefined ? { note } : {}),
      ...(children.length > 0 ? { children } : {}),
    }
  }
  const childrenOfStage = (parentId: string): WorkTimelineStage[] => (children.get(parentId) ?? []).map(stageOf)
  return {
    progress: top.measured.progress,
    status: top.measured.status,
    parts: top.measured.parts,
    stages: top.children.map(stageOf),
  }
}

/**
 * 从会话的 timeline 投影视图中取 active tree 并派生卡片摘要。
 * - error 非空、trees 非数组、activeTreeId 缺失/失效、树无有效任务 → undefined。
 * - 树已建立但全 pending 且 0% → 返回派生态；是否显示的「未开始省略」留给 UI 判定（保持纯函数：展示与它无关）。
 * @param view `sessionProjections` 的 `timeline` wire view。
 */
export function workTimelineFromView(view: unknown): WorkTimelineView | undefined {
  if (!isRecord(view)) return undefined
  const typed = view as TimelineProjectionView
  if (typed.error !== null && typed.error !== undefined) return undefined
  if (!Array.isArray(typed.trees) || typeof typed.activeTreeId !== 'string' || typed.activeTreeId === '') return undefined
  const tree = typed.trees.find((item): item is Record<string, unknown> => isRecord(item) && item.id === typed.activeTreeId)
  if (tree === undefined) return undefined
  const measured = measureWorkTimeline(tree.tasks)
  if (measured === undefined) return undefined
  let updatedAt = 0
  for (const key of ['createdAt', 'lastTaskUpdate'] as const) {
    const value = tree[key]
    if (finite(value) && value > updatedAt) updatedAt = value
  }
  if (Array.isArray(tree.tasks)) {
    for (const task of tree.tasks) {
      if (isRecord(task) && finite(task.updatedAt) && task.updatedAt > updatedAt) updatedAt = task.updatedAt
    }
  }
  return {
    ...measured,
    planTitle: typeof tree.title === 'string' ? tree.title : '',
    updatedAt,
  }
}

/** 投影查询结果快照（只读面，兼容无 keys 的旧矩阵）。 */
interface ProjectionRead {
  values?: { timeline?: unknown }
  error?: unknown
}

function workTimelineFromProjectionRead(read: unknown): WorkTimelineView | undefined {
  if (!isRecord(read)) return undefined
  const snapshot = read as ProjectionRead
  if (snapshot.error !== undefined) return undefined
  // 未注册 timeline key：values 不含 timeline（或 undefined）→ 整块省略。
  return workTimelineFromView(snapshot.values?.timeline)
}

/**
 * 读取一个 live Session 的 timeline 投影。任何服务缺失/抛错都静默返回 undefined。
 * @param ctx Cordis 上下文（只 get 软依赖）。
 * @param session 宿主 sessions.get 得到的 live Session。
 */
export function readWorkTimelineOfSession(ctx: { get(name: string, strict?: boolean): unknown }, session: SessionLike | undefined): WorkTimelineView | undefined {
  if (session === undefined || session === null) return undefined
  try {
    const registry = ctx.get('sessionProjections') as SessionProjectionsService | undefined
    const read: unknown = registry?.getProjections !== undefined
      ? registry.getProjections(session as unknown, ['timeline'])
      : registry?.snapshot?.(session as unknown, ['timeline'])
    return workTimelineFromProjectionRead(read)
  } catch {
    return undefined
  }
}

/**
 * 构造 task → timeline 的派生读取器；只针对 running/blocked 且带 primarySessionId 的任务。
 * 对 live Session 用 sessions.get（同步或 Promise 均可）；非 live（例如重启后的 blocked）用
 * sessionQuery.listSessions 的 SessionHeader 走 getProjectionsFromCache（零 I/O 的持久投影缓存）。
 * 不直接解析会话日志，也不读旧轮 assignments。
 * @param deps.ctx Cordis 上下文。 @param deps.now 时钟（测试用）。
 */
export function createWorkTimelineReader(deps: { ctx: { get(name: string, strict?: boolean): unknown } }): {
  read(task: TaskRecord): Promise<WorkTimelineView | undefined>
  readSync(task: TaskRecord): WorkTimelineView | undefined
} {
  const sessionsOf = (): SessionsQueryService | undefined => {
    try { return deps.ctx.get('sessions') as SessionsQueryService | undefined } catch { return undefined }
  }
  const eligible = (task: TaskRecord): boolean => showsWorkTimeline(task.status) && (task.primarySessionId ?? '') !== ''
  const readLive = async (task: TaskRecord): Promise<WorkTimelineView | undefined> => {
    if (!eligible(task)) return undefined
    try {
      const live = await sessionsOf()?.get?.(task.primarySessionId as string)
      const liveView = readWorkTimelineOfSession(deps.ctx, live)
      if (liveView !== undefined) return liveView
      if (live !== undefined && live !== null) return undefined
      const registry = deps.ctx.get('sessionProjections') as SessionProjectionsService | undefined
      if (registry?.getProjectionsFromCache === undefined) return undefined
      const query = deps.ctx.get('sessionQuery') as SessionsQueryService | undefined
      if (query?.listSessions === undefined) return undefined
      const listed = await query.listSessions()
      const record = Array.isArray(listed)
        ? listed.find((item): item is { header: unknown } => isRecord(item) && isRecord(item.header) && item.header.id === task.primarySessionId)
        : undefined
      if (record === undefined) return undefined
      return workTimelineFromProjectionRead(registry.getProjectionsFromCache(record.header, ['timeline']))
    } catch {
      return undefined
    }
  }
  const readSync = (task: TaskRecord): WorkTimelineView | undefined => {
    if (!eligible(task)) return undefined
    try {
      const live = sessionsOf()?.get?.(task.primarySessionId as string)
      // 真 Host 的 sessions.get 是同步 live 查找。返回 Promise 的旧 fake 不阻塞同步路径。
      if (live === undefined || live === null || typeof (live as unknown as PromiseLike<unknown>).then === 'function') return undefined
      return readWorkTimelineOfSession(deps.ctx, live as SessionLike)
    } catch {
      return undefined
    }
  }
  return {
    read: readLive,
    readSync,
  }
}

/** Client 端「未开始」判定：全 pending 且 0%（含空 stages 无效已在读取端过滤）。 */
export function workTimelineShouldRender(view: WorkTimelineView | undefined | null): view is WorkTimelineView {
  if (view === undefined || view === null) return false
  if (view.stages.length === 0) return false
  if (view.progress <= 0 && view.stages.every(stage => stage.status === 'pending')) return false
  return true
}

export type { TimelineProjectionView }
