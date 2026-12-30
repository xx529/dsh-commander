/**
 * 任务明细弹窗的 timeline 纯逻辑（无 React、无 Host 调用）。
 *
 * 这些规则直接来自 `prototype/task-detail/README.md` 第 2 轮定稿：
 * - 角色 icon 表达「谁」，动作只做文字 chip；
 * - 只按轮次筛选；
 * - 风险色只给真实危险（block/cancel/blocked report → danger，返工/证据不足 → warning）；
 * - `round` 有值的事件按轮次分组，无值归「任务级事件」；
 * - 左列工作区/会话/验收/材料只读当前轮。
 *
 * 放在独立模块里是为了让映射规则可以被单测锁定，而不是散在 JSX 里靠肉眼回归。
 */
import type { TaskDispatchDetailView, TaskSessionLinkView, TaskTimelineView, TaskView } from './types'

/** 事件角色：谁产生/执行了这条事件。 */
export type TimelineActor = 'commander' | 'session' | 'user' | 'host'

/** 风险等级：只有 danger / warning 两档，普通事件返回 null。 */
export type TimelineRisk = 'danger' | 'warning'

/** 任务级事件（无 round）在分组里的哨兵值；0 不会与真实轮次冲突。 */
export const TASK_LEVEL_ROUND = 0

/** 角色 label 的 i18n key。 */
export const TIMELINE_ACTOR_KEYS: Readonly<Record<TimelineActor, string>> = {
  commander: 'board.drawer.actor.commander',
  session: 'board.timeline.role.session',
  user: 'board.drawer.actor.user',
  host: 'board.drawer.actor.host',
}

/** 动作 chip 的 i18n key；未知 type 显示原文。 */
export const TIMELINE_KIND_KEYS: Readonly<Record<string, string>> = {
  created: 'board.timeline.kind.created',
  status: 'board.timeline.kind.status',
  edit: 'board.timeline.kind.edit',
  user_edit: 'board.timeline.kind.userEdit',
  dispatch: 'board.timeline.kind.dispatch',
  continue: 'board.timeline.kind.continue',
  session_stop: 'board.timeline.kind.sessionStop',
  report: 'board.timeline.kind.report',
  accept: 'board.timeline.kind.accept',
  rework: 'board.timeline.kind.rework',
  continue_request: 'board.timeline.kind.continueRequest',
  comment: 'board.timeline.kind.comment',
  comment_reply: 'board.timeline.kind.commentReply',
  set_dependencies: 'board.timeline.kind.dependencies',
  block: 'board.timeline.kind.block',
  recover: 'board.timeline.kind.recover',
  cancel: 'board.timeline.kind.cancel',
}

/** 解析 `commander_task_report` 的审计文案；字段不存在时返回 undefined，不造数据。 */
export interface ReportTextFacts {
  outcome?: string
  acceptanceCount?: number
  materialCount?: number
  evidenceGap: number
}

export function parseReportText(text: string | undefined): ReportTextFacts {
  const source = text ?? ''
  const outcome = /outcome=([a-z_]+)/u.exec(source)?.[1]
  const acceptance = /验收\s*(\d+)\s*条/u.exec(source)?.[1]
  const materials = /材料\s*(\d+)\s*项/u.exec(source)?.[1]
  const gap = /证据不足\s*(\d+)/u.exec(source)?.[1]
  return {
    ...(outcome !== undefined ? { outcome } : {}),
    ...(acceptance !== undefined ? { acceptanceCount: Number(acceptance) } : {}),
    ...(materials !== undefined ? { materialCount: Number(materials) } : {}),
    evidenceGap: gap === undefined ? 0 : Number(gap),
  }
}

/**
 * 角色优先：`session_stop` 永远显示为工作会话（它是会话回合的产物），
 * 其次才用 Host 写入的 actor；旧记录按文案前缀兜底，猜不出算系统。
 */
export function timelineActorOf(item: TaskTimelineView): TimelineActor {
  if (item.type === 'session_stop') return 'session'
  if (item.actor === 'user' || item.actor === 'commander' || item.actor === 'host') return item.actor
  const text = item.text ?? ''
  if (text.startsWith('用户') || text.startsWith('看板')) return 'user'
  if (text.startsWith('指挥官') || text.startsWith('整理报告')) return 'commander'
  if (item.type === 'created') return 'commander'
  if (item.type === 'dispatch' || item.type === 'continue') return 'host'
  return 'host'
}

/** 风险规则：block / cancel / blocked report 用 danger，返工与证据不足用 warning。 */
export function timelineRiskOf(item: TaskTimelineView): TimelineRisk | null {
  if (item.type === 'block' || item.type === 'cancel') return 'danger'
  if (item.type === 'rework') return 'warning'
  if (item.type === 'report') {
    const facts = parseReportText(item.text)
    if (facts.outcome === 'blocked') return 'danger'
    if (facts.evidenceGap > 0) return 'warning'
  }
  if (item.type === 'status' && /blocked|受阻/u.test(item.text ?? '')) return 'danger'
  return null
}

/** 稳定排序：at 升序；缺 at 的记录排在组内最后，保持输入顺序。 */
export function sortTimeline(events: readonly TaskTimelineView[]): TaskTimelineView[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((left, right) => {
      const leftAt = left.event.at
      const rightAt = right.event.at
      if (leftAt === undefined && rightAt === undefined) return left.index - right.index
      if (leftAt === undefined) return 1
      if (rightAt === undefined) return -1
      return leftAt - rightAt || left.index - right.index
    })
    .map(row => row.event)
}

/** 轮次分组：任务级事件在前，轮次从早到晚；组内按时间升序。 */
export interface TimelineGroup {
  key: string
  round: number | null
  events: TaskTimelineView[]
}

export function groupTimeline(events: readonly TaskTimelineView[]): TimelineGroup[] {
  const groups: TimelineGroup[] = []
  const byKey = new Map<string, TimelineGroup>()
  for (const event of sortTimeline(events)) {
    const round = typeof event.round === 'number' && event.round >= 1 ? event.round : null
    const key = round === null ? 'task' : `r${String(round)}`
    let group = byKey.get(key)
    if (group === undefined) {
      group = { key, round, events: [] }
      byKey.set(key, group)
      groups.push(group)
    }
    group.events.push(event)
  }
  return groups.sort((left, right) => {
    if (left.round === null && right.round === null) return 0
    if (left.round === null) return -1
    if (right.round === null) return 1
    return left.round - right.round
  })
}

/**
 * 「加载更早」的可见窗口：任务级组始终显示；轮次组只渲染最近 `visibleRounds` 组，
 * 早于窗口的组由调用方提供显式加载按钮，不做无限滚动。
 */
export function visibleTimelineGroups(
  groups: readonly TimelineGroup[],
  round: 'all' | number,
  visibleRounds: number,
): TimelineGroup[] {
  if (round !== 'all') return groups.filter(group => group.round === round)
  const taskLevel = groups.filter(group => group.round === null)
  const roundGroups = groups.filter(group => group.round !== null)
  const count = Math.max(1, Math.floor(visibleRounds))
  return [...taskLevel, ...roundGroups.slice(Math.max(0, roundGroups.length - count))]
}

/** 只按轮次筛选；`'all'` 返回全部（保持 sortTimeline 的顺序）。 */
export function filterTimeline(events: readonly TaskTimelineView[], round: 'all' | number): TaskTimelineView[] {
  const sorted = sortTimeline(events)
  if (round === 'all') return sorted
  return sorted.filter(event => event.round === round)
}

/** 轮次 chip 的数据：只统计真实轮次，任务级事件不计入任何轮次。 */
export interface TimelineRoundCount {
  round: number
  count: number
}

export function timelineRoundCounts(events: readonly TaskTimelineView[]): TimelineRoundCount[] {
  const counts = new Map<number, number>()
  for (const event of events) {
    if (typeof event.round !== 'number' || event.round < 1) continue
    counts.set(event.round, (counts.get(event.round) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([round, count]) => ({ round, count }))
}

/** 左列只显示当前轮会话；无当前轮时为空。 */
export function currentRoundSessions(
  sessions: readonly TaskSessionLinkView[] | undefined,
  round: number | undefined,
): TaskSessionLinkView[] {
  if (round === undefined) return []
  return (sessions ?? []).filter(session => (session.round ?? 1) === round)
}

/** 当前轮派发目标工作区；无派发时退回第一个当前轮会话，再退回任务建议工作区。 */
export function currentRoundWorkspaceId(
  task: Pick<TaskView, 'workspaceId'>,
  dispatch: TaskDispatchDetailView | undefined,
  sessions: readonly TaskSessionLinkView[],
  round: number | undefined,
): { workspaceId: string | undefined; suggested: boolean } {
  const target = dispatch?.finalTarget?.workspaceId
  if (target !== undefined && target !== '') return { workspaceId: target, suggested: false }
  const sessionWorkspace = currentRoundSessions(sessions, round)[0]?.workspaceId
  if (sessionWorkspace !== undefined && sessionWorkspace !== '') return { workspaceId: sessionWorkspace, suggested: false }
  return { workspaceId: task.workspaceId, suggested: true }
}

/** 时间线组头的时间范围（HH:mm–HH:mm）；跨天由调用方按需要补日期。 */
export function groupTimeBounds(group: TimelineGroup): { start?: number; end?: number } {
  const times = group.events
    .map(event => event.at)
    .filter((at): at is number => typeof at === 'number')
  if (times.length === 0) return {}
  return { start: Math.min(...times), end: Math.max(...times) }
}
