/**
 * 任务卡 C「进度徽章」的纯逻辑：白名单、整数百分比、叶阶段计数、当前焦点。
 * 不依赖 React/DOM；Host 端已把 Timeline 投影派生为 WorkTimelineView，Client 只做展示判定。
 */
import type { TaskView, WorkTimelineStage, WorkTimelineView } from './types'

/** 用户拍板：只有任务状态 running / blocked 显示（queued 即使在运行中列也不显示）。 */
export function isWorkTimelineCardStatus(status: unknown): boolean {
  return status === 'running' || status === 'blocked'
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** 旧 Host / 脏快照不信任：结构不对就当没有 Timeline，不崩溃也不显示半截。 */
export function isWorkTimelineView(value: unknown): value is WorkTimelineView {
  if (!isRecord(value)) return false
  if (typeof value.planTitle !== 'string' || !isFiniteNumber(value.updatedAt)) return false
  if (!isFiniteNumber(value.progress) || value.progress < 0 || value.progress > 1) return false
  if (!['pending', 'active', 'paused', 'blocked', 'done'].includes(String(value.status))) return false
  if (!isRecord(value.parts)) return false
  for (const key of ['done', 'active', 'pending', 'blocked']) {
    const fraction = value.parts[key]
    if (!isFiniteNumber(fraction) || fraction < 0 || fraction > 1) return false
  }
  if (!Array.isArray(value.stages)) return false
  const visit = (stages: unknown, depth: number): boolean => {
    if (depth > 64 || !Array.isArray(stages)) return false
    for (const stage of stages) {
      if (!isRecord(stage)) return false
      if (typeof stage.id !== 'string' || typeof stage.title !== 'string') return false
      if (!['pending', 'active', 'paused', 'blocked', 'done'].includes(String(stage.status))) return false
      if (!isFiniteNumber(stage.progress) || stage.progress < 0 || stage.progress > 1) return false
      if (stage.children !== undefined && !visit(stage.children, depth + 1)) return false
    }
    return true
  }
  return visit(value.stages, 0)
}

/**
 * 整块是否应显示：有阶段、且不是「所有阶段 pending 且 0%」。
 * active 但 0% 必须保留（已开工）。没有数据/空树/仅 retired 在 Host 已过滤。
 */
export function workTimelineShouldRender(view: WorkTimelineView | null | undefined): view is WorkTimelineView {
  if (view === null || view === undefined) return false
  if (view.stages.length === 0) return false
  if (view.progress <= 0 && view.stages.every(stage => stage.status === 'pending')) return false
  return true
}

/** 取任务卡可用的 Timeline：只有 detailed 卡 + 白名单状态 + 有效且可渲染数据。 */
export function workTimelineForCard(
  task: Pick<TaskView, 'status' | 'workTimeline'>,
  options: { compact?: boolean } = {},
): WorkTimelineView | undefined {
  if (options.compact === true) return undefined
  if (!isWorkTimelineCardStatus(task.status)) return undefined
  if (!isWorkTimelineView(task.workTimeline)) return undefined
  if (!workTimelineShouldRender(task.workTimeline)) return undefined
  return task.workTimeline
}

/**
 * 卡片/浮层统一整数百分比：按 DSH `formatProgress(value, 0)` 的四舍五入并封顶；
 * 未完成（progress < 1）最高 99%，只有整树 done（progress=1）才显示 100%。
 */
export function workTimelinePercent(progress: number): number {
  const value = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0
  const percent = value * 100
  const capped = Math.min(percent, value < 1 ? 100 - 1 : 100)
  return Number(capped.toFixed(0))
}

/** 分段图例的整数百分比（权重 0..1 → 0..100）。 */
export function workTimelinePartPercent(fraction: number): number {
  const value = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0
  return Math.round(value * 100)
}

export interface FlatWorkTimelineStage {
  stage: WorkTimelineStage
  depth: number
  parentId?: string
}

/** 深度优先展开阶段（父子树）用于浮层列表与叶统计。 */
export function flattenWorkTimelineStages(stages: readonly WorkTimelineStage[], depth = 0, parentId?: string, out: FlatWorkTimelineStage[] = []): FlatWorkTimelineStage[] {
  for (const stage of stages) {
    out.push({ stage, depth, ...(parentId !== undefined ? { parentId } : {}) })
    if (stage.children !== undefined && stage.children.length > 0) {
      flattenWorkTimelineStages(stage.children, depth + 1, stage.id, out)
    }
  }
  return out
}

export interface WorkTimelineStats {
  total: number
  done: number
}

/** 已完成阶段数：按叶任务计（无子任务的非 retired 节点），与 dsh-timeline 的叶口径一致。 */
export function workTimelineStats(view: Pick<WorkTimelineView, 'stages'>): WorkTimelineStats {
  const flat = flattenWorkTimelineStages(view.stages)
  const leaves = flat.filter(item => item.stage.children === undefined || item.stage.children.length === 0)
  return { total: leaves.length, done: leaves.filter(item => item.stage.status === 'done').length }
}

export type WorkTimelineFocusKind = 'done' | 'active' | 'blocked' | 'paused' | 'pending'

export interface WorkTimelineFocus {
  kind: WorkTimelineFocusKind
  /** active/blocked/paused/pending 时为首个焦点叶阶段；done 时为 undefined。 */
  stage?: WorkTimelineStage
  title?: string
  note?: string
  /** 同优先级还有几个（并行 active 等），用于「+N」。 */
  more: number
}

/**
 * 当前焦点（闭徽章第二行 / 浮层说明）：优先 active 叶，其次 blocked、paused、pending。
 * 全 done 返回 kind=done（由 UI 显示「全部 n 个阶段已完成」）。
 */
export function workTimelineFocus(view: Pick<WorkTimelineView, 'stages' | 'status' | 'progress'>): WorkTimelineFocus {
  const flat = flattenWorkTimelineStages(view.stages)
  const leaves = flat.filter(item => item.stage.children === undefined || item.stage.children.length === 0).map(item => item.stage)
  if (view.status === 'done' || view.progress >= 1) return { kind: 'done', more: 0 }
  for (const kind of ['active', 'blocked', 'paused', 'pending'] as const) {
    const candidates = leaves.filter(stage => stage.status === kind)
    if (candidates.length > 0) {
      const first = candidates[0] as WorkTimelineStage
      return {
        kind,
        stage: first,
        title: first.title,
        ...(first.note !== undefined && first.note !== '' ? { note: first.note } : {}),
        more: candidates.length - 1,
      }
    }
  }
  return { kind: 'pending', more: 0 }
}

/** 图标/状态语义 key：pending 在卡面文案里叫「下一步」而非「待处理」。 */
export function workTimelineFocusKey(focus: WorkTimelineFocus): string {
  if (focus.kind === 'active') return 'board.workTimeline.current'
  if (focus.kind === 'blocked') return 'board.workTimeline.blocked'
  if (focus.kind === 'paused') return 'board.workTimeline.paused'
  return 'board.workTimeline.next'
}

/** 浮层底注的更新时间：MM-DD HH:mm（本地时区；无效时间返回空串，UI 隐藏）。 */
export function formatWorkTimelineUpdatedAt(updatedAt: number): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return ''
  const date = new Date(updatedAt)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
