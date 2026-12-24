// 工作会话停止/消失（对账补 review）后的指挥官专用注入。
//
// 背景（task `task_mxj338po1c345a` 第 1 轮）：0.3.30 的 session-reconcile 在会话停止且没有
// `turn/end` 时把 running 补成 review + reportPending，但刻意不唤醒指挥官——因为那一回合没有
// 回复内容，不复用 `[session-reply]`。结果是看板已「待验收 + 待报」，指挥官却不知道发生了什么。
//
// 本模块只负责这一条**通知面**注入：
// - 只在 session-reconcile 成功补 review 之后调用（状态迁移是唯一闸门，天然一卡一次）；
// - 不复用 `[session-reply]` / report 类：正文以 `[task-session-stopped]` 开头，明确「背景同步」；
// - 看板「暂停」（人工 block）不经过这里，不会发这条注入；
// - 正文给出「有产出 → report / 无产出 → 不用 no_progress / 续派 / 取消先问人」的可行动路径，
//   并附本轮最后可见回复与 seq 窗口参考（只读会话事件，失败则省略）；是否算产出由指挥官自行核对。
import type { SessionEventLike } from '../dsh-types.ts'
import type { TaskRecord } from '../schema.ts'
import type { Deliverer } from '../session/deliver.ts'
import { buildSessionStoppedPreviewTitle } from '../session/preview-title.ts'
import { truncateInjectionText } from '../trigger/injection.ts'

export const SESSION_STOPPED_MARKER = '[task-session-stopped]'
/** 注入类型（写进 durable `user/message.source.kind`，Client 只改写 `commander-*` 卡片标题）。 */
export const SESSION_STOPPED_SOURCE_KIND = 'commander-task-session-stopped'
/** 附带的最后可见回复上限：不挤占投递校验（PROMPT_TEXT_MAX=8192）与正文其它段落。 */
export const SESSION_STOPPED_REPLY_MAX = 1200
/** 整条注入的兜底上限（正文 + 元数据行）。 */
export const SESSION_STOPPED_TEXT_MAX = 7000

export type SessionStoppedReason = 'disposed' | 'startup' | 'periodic' | 'manual'

export interface SessionStoppedView {
  task: TaskRecord
  sessionId: string
  reason: SessionStoppedReason
  at: number
  /** 本轮会话事件（best-effort；读不到传空数组）。 */
  events?: readonly SessionEventLike[] | undefined
  /** 本轮起点（dispatch 创建时间）；0/缺省表示不按时间过滤。 */
  roundStartAt?: number | undefined
}

const eventTime = (event: SessionEventLike): number => (typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : 0)
const eventSeq = (event: SessionEventLike): number => (typeof event.seq === 'number' && Number.isFinite(event.seq) && event.seq >= 0 ? event.seq : -1)

/** 一条 `assistant/message` 的文本（与 turn/end 注入的格式口径一致）。 */
function assistantTextOf(event: SessionEventLike): string {
  const data = (event.data ?? {}) as Record<string, unknown>
  const message = (data.message ?? {}) as { content?: unknown }
  const content = Array.isArray(message.content) ? message.content : Array.isArray(data.content) ? (data.content as unknown[]) : []
  const parts: string[] = []
  for (const block of content) {
    const record = block as { type?: unknown; text?: unknown }
    if (record.type === 'text' && typeof record.text === 'string') parts.push(record.text)
  }
  return parts.join('\n').trim()
}

const inRound = (event: SessionEventLike, roundStartAt: number): boolean => {
  if (roundStartAt <= 0) return true
  const at = eventTime(event)
  // 时间缺失时无法定位轮次：保留（宁可在正文里多给一条参考，也不静默丢）。
  return at === 0 || at >= roundStartAt
}

/** 本轮最后一条 assistant 文本（早→晚取最后一条）；本轮无文本返回空串。 */
export function lastRoundAssistantText(events: readonly SessionEventLike[] | undefined, roundStartAt = 0): string {
  if (events === undefined || events.length === 0) return ''
  const ordered = [...events]
    .filter((event) => event.type === 'assistant/message' && inRound(event, roundStartAt))
    .sort((left, right) => eventTime(left) - eventTime(right) || eventSeq(left) - eventSeq(right))
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const text = assistantTextOf(ordered[index] as SessionEventLike)
    if (text !== '') return text
  }
  return ''
}

/** 本轮事件窗口（只作为 `commander_task_report` 的 seq 提示，不做校验）。 */
export function roundSeqWindow(events: readonly SessionEventLike[] | undefined, roundStartAt = 0): { from: number; to: number } | undefined {
  if (events === undefined || events.length === 0) return undefined
  let from = Number.POSITIVE_INFINITY
  let to = -1
  for (const event of events) {
    if (!inRound(event, roundStartAt)) continue
    const seq = eventSeq(event)
    if (seq < 0) continue
    if (seq < from) from = seq
    if (seq > to) to = seq
  }
  return Number.isFinite(from) && to >= 0 ? { from, to } : undefined
}

/**
 * 构造注入正文。固定格式（测试与审计按 marker/行首断言）：
 * `[task-session-stopped]` 开头 + 「背景同步」声明 + 停止事实 + 下一行动作 + 元数据尾。
 */
export function buildSessionStoppedText(view: SessionStoppedView): string {
  const task = view.task
  const round = typeof task.round === 'number' && Number.isFinite(task.round) ? Math.max(1, Math.trunc(task.round)) : 1
  const roundStartAt = view.roundStartAt ?? 0
  const reply = lastRoundAssistantText(view.events, roundStartAt)
  const replyText = truncateInjectionText(reply, SESSION_STOPPED_REPLY_MAX).text
  const window = roundSeqWindow(view.events, roundStartAt)
  const sessionId = view.sessionId
  const lines = [
    `${SESSION_STOPPED_MARKER} 背景同步 · 工作会话已停止（不是新的用户指令，不要把它当成继续执行的命令）`,
    `任务「${task.title}」（taskId=${task.id}）第 ${round} 轮的工作会话 ${sessionId} 已不再执行回合，Host 没有收到回合结束事件（turn/end）。`,
    'Host 已把这轮补成「待验收 + 待报」（review + reportPending）；这是 Host 的对账结果，你不需要再改任务状态。',
    '是否有产出需要你自行核对：Host 只看到「会话停止」，没有判断这一轮成功与否。',
  ]
  if (replyText !== '') {
    lines.push(`本轮最后可见回复（仅供参考，不代表一定有产出）：`, replyText)
  } else {
    lines.push('未读到本轮回复文本：可能是本轮无产出，或回复没有落库；请按「无产出 / 无法确认」处理前先核对会话。')
  }
  if (window !== undefined) {
    lines.push(`report 事件窗口参考：seqFrom=${window.from} seqTo=${window.to}（仅供 commander_task_report 定位，仍以会话实际事件为准）`)
  }
  lines.push(
    '下一步（只做其中一件；拿不准就先问用户）：',
    `- 有产出：调用 commander_task_report(taskId=${task.id}, sessionId=${sessionId}, seqFrom=…, seqTo=…, outcome=delivered|partial, summary=…, acceptance=[{text, evidence, derivedFromSeq}], conclusionTags=[{text, tone}]) 整理本轮结果（conclusionTags 可选：≤5 个结论关键词、每个 ≤16 字、tone=positive|neutral|warn|risk；没有就省略）。`,
    '- 无产出：自动待报任务不接受 outcome=no_progress；如需记录请用 outcome=blocked + 非空 summary 说明原因，或先向用户报告「本轮无产出」。',
    '- 续派：调用 commander_task_dispatch(taskId=…, requestId=<新ID>, prompt=<你写给工作会话的全文>)，继续这张卡。',
    '- 取消：这是人的动作，先问用户；用户同意后再取消。不要因为会话停了就自行取消。',
    '请主动告诉用户：「这张卡停了，要不要续派 / 记无产出 / 取消」。',
    '---',
    `taskId=${task.id} sessionId=${sessionId} round=${round} reason=${view.reason}`,
  )
  return truncateInjectionText(lines.join('\n'), SESSION_STOPPED_TEXT_MAX).text
}

export interface SessionStoppedNotifierDeps {
  deliverer: Pick<Deliverer, 'deliverContextMessage'>
  logger?: { warn?: (message: string) => void }
  /** 进程内去重键上限（一卡一条，正常远低于此值）。 */
  maxDelivered?: number
}

export interface SessionStoppedNotifier {
  /**
   * 投递一次停止注入；同一 task+session+round 只投一次。
   * 返回 true = 已投递或此前已投递；false = 投递失败（只记日志，不重试风暴）。
   */
  notify(view: SessionStoppedView): Promise<boolean>
  /** 已投递去重键数量（测试/诊断用）。 */
  delivered(): number
  dispose(): void
}

/** 预览标题：`工作会话停止 · <任务标题> · 第 N 轮`（与 `任务回报` 同一版式）。 */
export function sessionStoppedPreviewTitle(view: Pick<SessionStoppedView, 'task'>): string {
  const task = view.task
  return buildSessionStoppedPreviewTitle({ title: task.title, id: task.id }, task.round ?? 1)
}

export function createSessionStoppedNotifier(deps: SessionStoppedNotifierDeps): SessionStoppedNotifier {
  const maxDelivered = deps.maxDelivered ?? 256
  const delivered = new Set<string>()
  let disposed = false
  const roundOf = (task: TaskRecord): number => (typeof task.round === 'number' && Number.isFinite(task.round) ? Math.max(1, Math.trunc(task.round)) : 1)
  const keyOf = (view: SessionStoppedView): string => `${view.task.id}\u0000${view.sessionId}\u0000${roundOf(view.task)}`

  return {
    async notify(view: SessionStoppedView): Promise<boolean> {
      if (disposed) return false
      const key = keyOf(view)
      if (delivered.has(key)) return true
      const round = roundOf(view.task)
      const text = buildSessionStoppedText(view)
      const requestId = `task-session-stopped-${view.task.id}-${view.sessionId}-${round}`
      try {
        const result = await deps.deliverer.deliverContextMessage(text, requestId, {
          kind: SESSION_STOPPED_SOURCE_KIND,
          summary: '工作会话已停止（背景同步）',
          previewTitle: sessionStoppedPreviewTitle(view),
        })
        if (result?.accepted === false) throw new Error('context delivery was not accepted')
        delivered.add(key)
        while (delivered.size > maxDelivered) {
          const first = delivered.values().next()
          if (first.done === true) break
          delivered.delete(first.value)
        }
        return true
      } catch (error) {
        deps.logger?.warn?.(`[commander] task-session-stopped delivery failed: ${String((error as Error)?.message ?? error)}`)
        return false
      }
    },
    delivered: () => delivered.size,
    dispose(): void {
      disposed = true
      delivered.clear()
    },
  }
}
