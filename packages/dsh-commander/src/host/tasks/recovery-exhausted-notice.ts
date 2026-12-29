// 2026-12-29 方案 B：watchdog 判定「自动继续未接管」后，把 running(恢复中) 补成 review(待报) 后的通知面。
// 对齐 session-stopped-notice：独立 source kind、背景同步、不是 [session-reply]、不自动重派。
import type { TaskRecord } from '../schema.ts'
import type { Deliverer } from '../session/deliver.ts'
import { buildRecoveryExhaustedPreviewTitle } from '../session/preview-title.ts'
import { truncateInjectionText } from '../trigger/injection.ts'

export const RECOVERY_EXHAUSTED_MARKER = '[task-auto-continue-exhausted]'
export const RECOVERY_EXHAUSTED_SOURCE_KIND = 'commander-task-auto-continue-exhausted'
export const RECOVERY_EXHAUSTED_TEXT_MAX = 6000

export interface RecoveryExhaustedView {
  task: TaskRecord
  sessionId: string
  reason: string
  at: number
}

export function buildRecoveryExhaustedText(view: RecoveryExhaustedView): string {
  const task = view.task
  const round = typeof task.round === 'number' && Number.isFinite(task.round) ? Math.max(1, Math.trunc(task.round)) : 1
  const sessionId = view.sessionId
  const lines = [
    `${RECOVERY_EXHAUSTED_MARKER} 背景同步 · 自动继续未接管（不是新的用户指令，不要自动续派）`,
    `任务「${task.title}」（taskId=${task.id}）第 ${round} 轮的工作会话 ${sessionId} 在回合异常结束（${view.reason}）后，Host 的 watchdog 没有等到 auto-continue 接管。`,
    'Host 已把本轮补成「待验收 + 待报」（review + reportPending）；这是恢复看护结果，不需要你改任务状态，round 未变。',
    '下一步（只做其中一件；先问用户）：',
    `- 有产出：调用 commander_task_report(taskId=${task.id}, sessionId=${sessionId}, seqFrom=…, seqTo=…, outcome=delivered|partial, summary=…, acceptance=[{text, evidence}], conclusionTags=[{text, tone}]) 整理本轮结果。`,
    '- 无产出：用 outcome=blocked + 非空 summary 说明原因，或先向用户报告「本轮无产出」。',
    '- 用户明确要求再跑：调用 commander_task_dispatch(taskId=…, requestId=<新ID>, prompt=…)，Host 会校验会话空闲且 inbox 无排队，并仍走确认流程。',
    '- 不要自动续派（不要因为 watchdog 超时而自行 dispatch），也不要自行取消。',
    '请主动告诉用户：「自动继续未接管，要不要重派 / 记无产出 / 取消？」',
    '---',
    `taskId=${task.id} sessionId=${sessionId} round=${round} reason=auto-continue-not-taken-over`,
  ]
  return truncateInjectionText(lines.join('\n'), RECOVERY_EXHAUSTED_TEXT_MAX).text
}

export interface RecoveryExhaustedNotifierDeps {
  deliverer: Pick<Deliverer, 'deliverContextMessage'>
  logger?: { warn?: (message: string) => void }
  maxDelivered?: number
}

export interface RecoveryExhaustedNotifier {
  notify(view: RecoveryExhaustedView): Promise<boolean>
  delivered(): number
  dispose(): void
}

export function recoveryExhaustedPreviewTitle(task: Pick<TaskRecord, 'title' | 'id' | 'round'>): string {
  return buildRecoveryExhaustedPreviewTitle({ title: task.title, id: task.id }, task.round ?? 1)
}

export function createRecoveryExhaustedNotifier(deps: RecoveryExhaustedNotifierDeps): RecoveryExhaustedNotifier {
  const maxDelivered = deps.maxDelivered ?? 256
  const delivered = new Set<string>()
  let disposed = false
  const roundOf = (task: TaskRecord): number => (typeof task.round === 'number' && Number.isFinite(task.round) ? Math.max(1, Math.trunc(task.round)) : 1)
  return {
    async notify(view: RecoveryExhaustedView): Promise<boolean> {
      if (disposed) return false
      const key = `${view.task.id}\u0000${view.sessionId}\u0000${roundOf(view.task)}`
      if (delivered.has(key)) return true
      const text = buildRecoveryExhaustedText(view)
      const requestId = `task-auto-continue-exhausted-${view.task.id}-${view.sessionId}-${roundOf(view.task)}`
      try {
        const result = await deps.deliverer.deliverContextMessage(text, requestId, {
          kind: RECOVERY_EXHAUSTED_SOURCE_KIND,
          summary: '自动继续未接管（背景同步）',
          previewTitle: recoveryExhaustedPreviewTitle(view.task),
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
        deps.logger?.warn?.(`[commander] task-auto-continue-exhausted delivery failed: ${String((error as Error)?.message ?? error)}`)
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
