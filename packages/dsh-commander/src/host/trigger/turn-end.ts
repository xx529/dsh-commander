// turn/end 分类：区分「本轮真的结束」与「可恢复异常、等 auto-continue 同轮续跑」。
// 2026-12-29 方案 B 契约：docs/architecture/auto-continue-recovery-contract-patch.md。
//
// 口径与 dsh-client-auto-continue 0.24.1 对齐（只在我们能看到的 session 事件上）：
// - error / max-tokens / no-visible-output 是可恢复原因；
// - completed 只有在「观察到 assistant 活动、但没有可见 text」时才视为 silent（model 只推理/只调工具）；
//   没有任何 assistant 活动的 completed（以及带可见文本的 completed）仍是正常结束。
// 不改变注入文本；注入器只据此决定是否跳过 [session-reply]。
import type { SessionEventLike } from '../dsh-types.ts'

export type TurnEndRecoveryReason = 'error' | 'max-tokens' | 'no-visible-output' | 'silent'

export interface TurnEndClassification {
  /** DSH turn/end 的 reason kind（缺失/畸形时 undefined）。 */
  kind?: string
  /** 非 undefined = 交给 auto-continue 同轮续跑，不 running→review、不注入。 */
  recovery?: TurnEndRecoveryReason
}

const recordOf = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined

/** DSH turn/end 的 reason 可能是字符串，也可能是 `{kind, ...}`（aborted 还带嵌套 reason）。 */
export function turnEndReasonKind(event: SessionEventLike): string | undefined {
  const data = recordOf(event.data)
  const reason = data?.reason
  if (typeof reason === 'string' && reason !== '') return reason
  const record = recordOf(reason)
  if (record !== undefined) {
    if (typeof record.kind === 'string' && record.kind !== '') return record.kind
    if (typeof record.type === 'string' && record.type !== '') return record.type
  }
  if (typeof data?.stopReason === 'string' && data.stopReason !== '') return data.stopReason
  if (typeof data?.reasonKind === 'string' && data.reasonKind !== '') return data.reasonKind
  return undefined
}

function textsOfContent(content: unknown): string[] {
  if (!Array.isArray(content)) return []
  const texts: string[] = []
  for (const block of content) {
    const record = recordOf(block)
    if (record?.type === 'text' && typeof record.text === 'string') texts.push(record.text)
  }
  return texts
}

/**
 * 本 turn 的 assistant 活动/可见输出。`turnId` 缺省时看全部 assistant/message。
 * 「可见」= 至少一个非空 text block（与 turn/end 注入的 last-assistant text 口径一致：reasoning 不算）。
 */
export function assistantActivityForTurn(
  events: readonly SessionEventLike[],
  turnId?: number | string,
): { active: boolean; visible: boolean } {
  const wanted = turnId === undefined ? undefined : String(turnId)
  let active = false
  let visible = false
  for (const event of events) {
    if (event.type !== 'assistant/message') continue
    const data = recordOf(event.data)
    if (data === undefined) continue
    const eventTurn = data.turn
    if (wanted !== undefined && eventTurn !== undefined && String(eventTurn) !== wanted) continue
    active = true
    const message = recordOf(data.message)
    const texts = textsOfContent(message?.content).concat(textsOfContent(data.content))
    if (texts.some((text) => text.trim() !== '')) {
      visible = true
      break
    }
  }
  return { active, visible }
}

/**
 * 对一个 turn/end 做分类。分类只看 reason + 该 turn 的 assistant/message 文本，
 * 不读任务/磁盘状态（纯函数，便于回放）。
 */
export function classifyTurnEnd(
  event: SessionEventLike,
  events: readonly SessionEventLike[],
): TurnEndClassification {
  const kind = turnEndReasonKind(event)
  if (kind === 'error' || kind === 'max-tokens' || kind === 'no-visible-output') return { kind, recovery: kind }
  if (kind === 'completed') {
    const turnId = (event.data as Record<string, unknown> | undefined)?.turn as number | string | undefined
    const activity = assistantActivityForTurn(events, turnId)
    if (activity.active && !activity.visible) return { kind, recovery: 'silent' }
  }
  return kind === undefined ? {} : { kind }
}

/** 仅按 reason kind 判断（用于近期 turn/end 的派发门禁，不读 assistant 活动）。 */
export function recoveryReasonOfKind(kind: string | undefined): TurnEndRecoveryReason | undefined {
  if (kind === 'error' || kind === 'max-tokens' || kind === 'no-visible-output') return kind
  return undefined
}
