// 会话段证据：读取候选会话的用户提问（过滤注入消息、按条/会话/总量限额截断）。
// 契约：ARCHITECTURE §5.2（会话选项带用户提问）。
// v0.2.14：已由合并读取层提供 userQuestions 的会话不再二次读；未提供的走兜底批量读。
import {
  JEV_SESSION_QUESTION_CHARS_PER_SESSION,
  JEV_SESSION_QUESTIONS_SESSIONS_MAX,
  JEV_SESSION_QUESTIONS_TOTAL_CHARS,
} from '../config.ts'
import type { CordisContext } from '../dsh-types.ts'
import { readSessionEvents } from '../session/session-records.ts'
import { extractUserQuestions, readSessionContent } from '../session/session-content.ts'
import type { DispatchSessionInput } from '../jev/request.ts'

/** 某个会话的用户提问（按时间序；无事件/读取失败返回空数组）。 */
export async function readSessionUserQuestions(ctx: CordisContext, sessionId: string): Promise<string[]> {
  // v0.2.14：优先走合并读取层（readSession 一次 + revision 缓存），兜底才直接读事件。
  const content = await readSessionContent(ctx, sessionId)
  if (content !== undefined) return content.questions
  const events = await readSessionEvents(ctx, sessionId)
  return extractUserQuestions(events)
}

/**
 * 给会话段候选附用户提问：按 lastActiveAt 倒序的候选最多处理 60 个，总量不超过 45k 字符；
 * 超出预算/上限的候选只保留标题，仍然是合法选项。
 * 已经带 `userQuestions` 的会话（合并读取层产出）跳过，不再读日志。
 */
export async function attachSessionQuestions(
  ctx: CordisContext,
  sessions: DispatchSessionInput[],
): Promise<DispatchSessionInput[]> {
  if (sessions.length === 0) return sessions
  const head = sessions.slice(0, JEV_SESSION_QUESTIONS_SESSIONS_MAX)
  const pending = head.filter((session) => session.userQuestions === undefined)
  const questionLists = await Promise.all(pending.map((session) => readSessionUserQuestions(ctx, session.id)))
  const questionsById = new Map(pending.map((session, index) => [session.id, questionLists[index] ?? []]))
  let remaining = JEV_SESSION_QUESTIONS_TOTAL_CHARS
  const enriched = head.map((session) => {
    if (session.userQuestions !== undefined) return session
    const questions = questionsById.get(session.id) ?? []
    if (questions.length === 0 || remaining <= 0) return session
    const first = questions[0] as string
    const last = questions.length > 1 ? (questions[questions.length - 1] as string) : undefined
    const limit = Math.min(JEV_SESSION_QUESTION_CHARS_PER_SESSION, remaining)
    const take = (text: string, room: number): string => (text.length > room ? `${text.slice(0, Math.max(0, room - 1))}…` : text)
    let used = 0
    // 首条与末条必留，剩余预算按时间序给中间条目
    const firstText = take(first, Math.min(first.length, limit))
    used += firstText.length
    let lastText: string | undefined
    if (last !== undefined) {
      const room = Math.min(last.length, limit - used)
      lastText = room > 0 ? take(last, room) : undefined
      used += lastText?.length ?? 0
    }
    const middle: string[] = []
    for (const question of questions.slice(1, lastText !== undefined ? -1 : undefined)) {
      const room = limit - used
      if (room <= 0) break
      const text = take(question, room)
      middle.push(text)
      used += text.length
    }
    const kept = [firstText, ...middle, ...(lastText !== undefined ? [lastText] : [])].filter((text) => text !== '')
    remaining -= used
    return { ...session, userQuestions: kept }
  })
  return [...enriched, ...sessions.slice(JEV_SESSION_QUESTIONS_SESSIONS_MAX)]
}
