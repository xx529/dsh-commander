// 待验收卡「每轮摘要」的只读派生（无 DDL、无新表）。
//
// 口径对齐 prototype/task-card-round-switch/README.md：
// - 历史轮关键词：acceptanceHistory[i].reportSummary.conclusionTags（旧记录缺省 → 不下发）；
// - 每轮 session：dispatches[].round + finalTarget.sessionId（sessions 表同一会话多轮只留最新 round，
//   不能只按 sessions.round 过滤）；sessionTitle 来自 dispatch.sessionTitle 或快照标题解析；
// - 每轮时间窗：该轮 timeline 最新 dispatch/continue at → 历史轮验收归档时间（当前轮 = 进入待验收）；
// - 每轮 verdict 计数：当前轮 task.acceptance；历史轮 acceptanceHistory[i].items；
// - 每轮回报锚点：TaskRecord.roundAnchors 里 kind='report' 的锚点，无回报时 fallbackAnchor 取同轮
//   kind='continue' 的续派记录锚点（不伪造回报）。
//
// 只对 status='review' 的卡投影；其它列不返回 rounds，行为不变。
import type { AcceptanceItem, ConclusionTag, DispatchRecord, ReportOutcome, TaskRecord, TaskRoundAnchor } from '../schema.ts'
import { deriveStatusEnteredAt } from '../tasks/status-entered.ts'

export interface TaskRoundSummaryView {
  round: number
  isCurrent: boolean
  /** 该轮工作会话（dispatch.finalTarget.sessionId；当前轮缺省回退 primarySessionId）。 */
  sessionId?: string
  /** dispatch.sessionTitle（仅 mode=new）或快照解析到的会话标题；Client 仍可用 sessionIndex 兜底。 */
  sessionTitle?: string
  sessionMode?: 'new' | 'attach'
  /** 该轮报告的结论关键词（≤5；旧记录/无报告缺省 → 不渲染占位关键词）。 */
  conclusionTags?: ConclusionTag[]
  /** 该轮开始：timeline 最新 dispatch/continue at（缺则 dispatch.createdAt / createdAt / history.at）。 */
  startedAt?: number
  /** 该轮结束：当前轮=进入待验收时间；历史轮=归档时间（旧记录缺省 → 只显示开始）。 */
  endedAt?: number
  acceptanceTotal: number
  acceptanceEvidence: number
  /** 该轮是否有报告（reportSummary 存在且不在待报态）。 */
  hasReport: boolean
  /** 当前轮待报（仅当前轮可能为 true）。 */
  reportPending?: boolean
  /** 仅当前轮：报告 outcome（历史轮未归档 outcome，不伪造 partial）。 */
  reportOutcome?: ReportOutcome
  /** 该轮回报注入在指挥官会话里的消息锚点（旧记录缺省）。 */
  anchor?: TaskRoundAnchor
  /** 无回报轮的同轮续派记录锚点（降级定位用；不伪造回报）。 */
  fallbackAnchor?: TaskRoundAnchor
}

function evidenceOf(items: readonly AcceptanceItem[]): { total: number; evidence: number } {
  const total = items.length
  const insufficient = items.filter((item) => item.state === 'insufficient').length
  return { total, evidence: total - insufficient }
}

function roundStartOf(task: TaskRecord, round: number, dispatch: DispatchRecord | undefined, historyAt: number | undefined): number | undefined {
  let startedAt: number | undefined
  for (const item of task.timeline ?? []) {
    if ((item.round ?? 1) !== round) continue
    if (item.type !== 'dispatch' && item.type !== 'continue') continue
    if (typeof item.at === 'number' && Number.isFinite(item.at) && item.at > (startedAt ?? 0)) startedAt = item.at
  }
  if (startedAt === undefined && dispatch !== undefined && typeof dispatch.createdAt === 'number' && dispatch.createdAt > 0) {
    startedAt = dispatch.createdAt
  }
  if (startedAt === undefined && round === (task.round ?? 1) && task.createdAt > 0) startedAt = task.createdAt
  if (startedAt === undefined && historyAt !== undefined && historyAt > 0) startedAt = historyAt
  return startedAt
}

function lastAnchor(anchors: readonly TaskRoundAnchor[] | undefined, round: number, kind: TaskRoundAnchor['kind']): TaskRoundAnchor | undefined {
  let found: TaskRoundAnchor | undefined
  for (const anchor of anchors ?? []) {
    if (anchor.round !== round || anchor.kind !== kind) continue
    if (found === undefined || anchor.at >= found.at) found = anchor
  }
  return found
}

/**
 * 生成 review 卡的每轮摘要；非 review 返回 undefined（不投影，其它列行为不变）。
 * @param task - 权威任务记录。
 * @param dispatches - 该任务的 dispatch 记录（调用方按 taskId 过滤；可含未排序旧记录）。
 * @param sessionTitles - 可选 sessionId→标题（快照解析结果 / Host 标题 memo）。
 */
export function buildTaskRoundsSummary(
  task: TaskRecord,
  dispatches: readonly DispatchRecord[],
  sessionTitles?: ReadonlyMap<string, string>,
): TaskRoundSummaryView[] | undefined {
  if (task.status !== 'review') return undefined
  const current = Math.max(1, task.round ?? 1)
  const history = task.acceptanceHistory ?? []
  const ownDispatches = dispatches.filter((dispatch) => dispatch.taskId === task.id)

  let maxRound = current
  for (const dispatch of ownDispatches) maxRound = Math.max(maxRound, dispatch.round ?? 1)
  for (const row of history) maxRound = Math.max(maxRound, row.round ?? 1)
  for (const item of task.timeline ?? []) {
    // 待处理的继续派发请求（round=N+1）还不是已存在的轮次；与 buildTaskRounds 一致排除，
    // 避免待验收卡在派发确认前出现「第 N+1 轮（历史）」的幻影轮。
    if (item.type === 'continue_request') continue
    maxRound = Math.max(maxRound, item.round ?? 1)
  }

  const rounds: TaskRoundSummaryView[] = []
  for (let round = 1; round <= maxRound; round += 1) {
    const isCurrent = round === current
    const roundDispatches = ownDispatches
      .filter((dispatch) => (dispatch.round ?? 1) === round)
      .sort((left, right) => (left.createdAt ?? 0) - (right.createdAt ?? 0))
    const dispatch = roundDispatches.length > 0 ? roundDispatches[roundDispatches.length - 1] : undefined
    const historyRow = history.find((row) => (row.round ?? 1) === round)
    const items = isCurrent ? task.acceptance : (historyRow?.items ?? [])
    const { total, evidence } = evidenceOf(items)
    const tags = isCurrent ? task.reportSummary?.conclusionTags : historyRow?.reportSummary?.conclusionTags
    const reportPending = isCurrent && task.reportPending !== undefined
    const hasReport = isCurrent
      ? !reportPending && task.reportSummary !== undefined
      : historyRow?.reportSummary !== undefined
    const sessionId = dispatch?.finalTarget?.sessionId ?? (isCurrent ? task.primarySessionId : undefined)
    const dispatchTitle = typeof dispatch?.sessionTitle === 'string' ? dispatch.sessionTitle.trim() : ''
    const resolvedTitle = sessionId === undefined ? '' : (sessionTitles?.get(sessionId) ?? '').trim()
    const sessionTitle = dispatchTitle !== '' ? dispatchTitle : resolvedTitle !== '' ? resolvedTitle : undefined
    const startedAt = roundStartOf(task, round, dispatch, historyRow?.at)
    const endedAt = isCurrent
      ? deriveStatusEnteredAt(task)
      : (historyRow === undefined ? undefined : (historyRow.reportSummary?.at ?? historyRow.at))
    const anchor = lastAnchor(task.roundAnchors, round, 'report')
    const fallbackAnchor = lastAnchor(task.roundAnchors, round, 'continue')
    rounds.push({
      round,
      isCurrent,
      ...(sessionId !== undefined && sessionId !== '' ? { sessionId } : {}),
      ...(sessionTitle !== undefined ? { sessionTitle } : {}),
      ...(dispatch?.finalTarget?.mode !== undefined ? { sessionMode: dispatch.finalTarget.mode } : {}),
      ...(tags !== undefined && tags.length > 0 ? { conclusionTags: tags } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
      ...(endedAt !== undefined ? { endedAt } : {}),
      acceptanceTotal: total,
      acceptanceEvidence: evidence,
      hasReport,
      ...(reportPending ? { reportPending: true } : {}),
      ...(isCurrent && task.reportOutcome !== undefined ? { reportOutcome: task.reportOutcome } : {}),
      ...(anchor !== undefined ? { anchor } : {}),
      ...(fallbackAnchor !== undefined ? { fallbackAnchor } : {}),
    })
  }
  return rounds
}

/** 任务是否已有可投影的每轮摘要（review 且至少 1 轮）。 */
export function hasRoundSummary(task: TaskRecord): boolean {
  return task.status === 'review'
}
