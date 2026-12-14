// 派发确认超时提醒：只向 commander 注入上下文，不自动派发、不改任务状态。
// 30m TTL 是提醒阈值而非硬失效；卡片保留，由 commander 决定继续等待或重新发起。
import type { Deliverer } from '../session/deliver.ts'
import { buildInjectionPreviewTitle } from '../session/preview-title.ts'
import type { PendingDispatchView } from './service.ts'

export interface DispatchTimeoutNotifierDeps {
  currentPending: () => PendingDispatchView | null
  deliverer: Pick<Deliverer, 'deliverContextMessage'>
  now?: () => number
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (handle: unknown) => void
  logger?: { warn?: (message: string) => void }
}

export interface DispatchTimeoutNotifier {
  /** 关注当前 pending；新决策替换时自动取消旧提醒。 */
  onPending(pending: PendingDispatchView | null): void
  dispose(): void
}

export function buildDispatchTimeoutText(pending: PendingDispatchView, at: number): string {
  const target = pending.recommendation
  const targetText = `${target.workspaceId} ${target.mode === 'attach' ? 'attach' : 'new'}${target.sessionId === undefined ? '' : ` sessionId=${target.sessionId}`}`
  const candidates = pending.candidates.length === 0
    ? '（无候选明细）'
    : pending.candidates.map((candidate, index) => {
      const name = candidate.workspaceName || candidate.workspaceId
      const session = candidate.sessionTitle === undefined ? '' : ` / ${candidate.sessionTitle}`
      return `${index + 1}. ${name}${session} [${candidate.mode}]`
    }).join('\n')
  return [
    '[dispatch-timeout] 派发确认等待超时',
    `taskId=${pending.taskId}`,
    `taskTitle=${pending.taskTitle}`,
    `decisionId=${pending.decisionId}`,
    `推荐目标=${targetText}`,
    `候选目标=${candidates}`,
    `createdAt=${new Date(pending.createdAt).toISOString()}`,
    `expiresAt=${new Date(pending.expiresAt).toISOString()}（已超时，注入时刻=${new Date(at).toISOString()}）`,
    '当前状态=仍等待人工确认；确认卡保留，Host 未自动派发，也未改动任务状态。',
    '请自行判断：继续等待人工确认，或重新调用 commander_task_dispatch（重新生成 decisionId / 候选）。',
    '重要：本次只是提醒，不得无确认直接派发；是否需要派发由你判断。',
  ].join('\n')
}

export function createDispatchTimeoutNotifier(deps: DispatchTimeoutNotifierDeps): DispatchTimeoutNotifier {
  const now = deps.now ?? Date.now
  const setTimeoutFn = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimeoutFn = deps.clearTimeout ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  let timer: unknown
  let timerDecisionId = ''
  const reminded = new Set<string>()
  let disposed = false

  const clear = (): void => {
    if (timer !== undefined) clearTimeoutFn(timer)
    timer = undefined
    timerDecisionId = ''
  }

  return {
    onPending(pending): void {
      if (disposed) return
      if (pending === null) { clear(); return }
      if (timerDecisionId === pending.decisionId && timer !== undefined) return
      if (reminded.has(pending.decisionId)) return
      clear()
      timerDecisionId = pending.decisionId
      const decisionId = pending.decisionId
      const delay = Math.max(0, pending.expiresAt - now())
      const handle = setTimeoutFn(() => {
        timer = undefined
        timerDecisionId = ''
        if (disposed || reminded.has(decisionId)) return
        const current = deps.currentPending()
        if (current === null || current.decisionId !== decisionId) return
        reminded.add(decisionId)
        const at = now()
        void deps.deliverer.deliverContextMessage(
          buildDispatchTimeoutText(current, at),
          `dispatch-timeout-${decisionId}-${String(at)}`,
          {
            kind: 'commander-dispatch-timeout',
            summary: '派发确认等待超时',
            previewTitle: buildInjectionPreviewTitle(
              'dispatch-timeout',
              { title: current.taskTitle, id: current.taskId },
              '',
              current.round ?? 1,
            ),
          },
        ).catch((error: unknown) => {
          deps.logger?.warn?.(`[commander] dispatch-timeout injection failed: ${String((error as Error)?.message ?? error)}`)
        })
      }, delay)
      timer = handle
      ;(handle as { unref?: () => void })?.unref?.()
    },
    dispose(): void {
      disposed = true
      clear()
    },
  }
}
