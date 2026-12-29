// 原生壳问答桥（`user-questions/request` waterfall，P1 条件接管）。
// 与审批桥同规则：壳 running+visible+focused 时 prepend 接管，否则 next() 回落 DSH Web 回答者；
// 壳退出/超时 → 返回"全部跳过"的合法答案，让工具继续而不是卡死。
import { randomUUID } from 'node:crypto'
import type { ShellStatus } from './supervisor.ts'
import type { ResolveSessionContext, SessionContextView } from './session-context.ts'
import { attachDownstreamSignal } from './downstream-signal.ts'

export interface QuestionOptionView {
  label: string
  description?: string
}

export interface QuestionItemView {
  id: string
  question: string
  header?: string
  detail?: string
  options: QuestionOptionView[]
  multiSelect: boolean
}

export interface QuestionBatchView {
  id: string
  questions: QuestionItemView[]
  at: number
  /** false = 已交给 DSH 页内回答者（当前实现保持 true，TTL 不再置灰）。 */
  canAnswer: boolean
  /** 保留字段兼容旧视图；TTL 不再把它置 true。 */
  stale: boolean
  /** at + timeout；客户端可据此本地计时。 */
  staleAt: number
  sessionId?: string
  taskId?: string
  workspaceId?: string
  workspaceName?: string
  taskTitle?: string
  sessionTitle?: string
  callId?: string
}

export interface QuestionAnswerItem {
  id: string
  selected: string[]
  custom?: string
}

export interface QuestionAnswer {
  answers: QuestionAnswerItem[]
}

export interface QuestionRequestLike {
  questions?: unknown
  agent?: { id?: unknown }
  wait?: { callId?: unknown; timed?: unknown }
  signal?: AbortSignal
}

export type QuestionNextAnswerer = () => Promise<QuestionAnswer> | QuestionAnswer

export interface QuestionBridge {
  onShellStatus(status: Pick<ShellStatus, 'phase'>): void
  list(): QuestionBatchView[]
  /** 窗口页回答；非法批次/答案/已 stale 返回 null。 */
  resolve(id: string, answers: unknown): QuestionAnswer | null
  /** 窗口页确认一条 stale 灰卡；只撤视图，不结算 DSH 请求。 */
  dismiss(id: string): boolean
  dispose(): void
}

export interface QuestionBridgeOptions {
  onRequest: (listener: (request: QuestionRequestLike, next: QuestionNextAnswerer) => unknown) => () => void
  emit: (event: string, payload: unknown) => void
  isShellFocused: () => boolean
  /** 可选：sessionId → task/workspace/title 归属（Host 注入）。 */
  resolveContext?: ResolveSessionContext
  log?: (level: 'info' | 'warn' | 'error', message: string) => void
  now?: () => number
  timeoutMs?: number
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (handle: unknown) => void
}

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function normalizeQuestions(value: unknown): QuestionItemView[] {
  if (!Array.isArray(value)) return []
  const items: QuestionItemView[] = []
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue
    const record = raw as Record<string, unknown>
    if (typeof record.id !== 'string' || typeof record.question !== 'string') continue
    const options: QuestionOptionView[] = []
    if (Array.isArray(record.options)) {
      for (const option of record.options) {
        if (typeof option !== 'object' || option === null) continue
        const entry = option as Record<string, unknown>
        if (typeof entry.label !== 'string') continue
        options.push({
          label: entry.label,
          ...(typeof entry.description === 'string' ? { description: entry.description } : {}),
        })
      }
    }
    items.push({
      id: record.id,
      question: record.question,
      ...(typeof record.header === 'string' ? { header: record.header } : {}),
      ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
      options,
      multiSelect: record.multiSelect === true,
    })
  }
  return items
}

function skipAnswer(view: QuestionBatchView): QuestionAnswer {
  return { answers: view.questions.map((question) => ({ id: question.id, selected: [] })) }
}

function validateAnswers(view: QuestionBatchView, raw: unknown): QuestionAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null
  const list = (raw as { answers?: unknown }).answers
  if (!Array.isArray(list) || list.length !== view.questions.length) return null
  const byId = new Map(view.questions.map((question) => [question.id, question]))
  const answers: QuestionAnswerItem[] = []
  const seen = new Set<string>()
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) return null
    const record = entry as Record<string, unknown>
    if (typeof record.id !== 'string' || seen.has(record.id)) return null
    const question = byId.get(record.id)
    if (question === undefined) return null
    if (!Array.isArray(record.selected) || !record.selected.every((label) => typeof label === 'string')) return null
    const selected = record.selected as string[]
    const allowed = new Set(question.options.map((option) => option.label))
    if (!selected.every((label) => allowed.has(label))) return null
    if (!question.multiSelect && selected.length > 1) return null
    if (record.custom !== undefined && typeof record.custom !== 'string') return null
    seen.add(record.id)
    answers.push({
      id: record.id,
      selected,
      ...(typeof record.custom === 'string' && record.custom.length > 0 ? { custom: record.custom } : {}),
    })
  }
  return answers.length === view.questions.length ? { answers } : null
}

/**
 * 创建问答桥。
 * @param options - waterfall 注册器、广播出口、接管判定与可注入时钟（测试）。
 */
export function createQuestionBridge(options: QuestionBridgeOptions): QuestionBridge {
  const now = options.now ?? Date.now
  const setTimeoutFn = options.setTimeout ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimeoutFn = options.clearTimeout ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const log = options.log ?? (() => {})
  const pending = new Map<string, { view: QuestionBatchView; resolve: (answer: QuestionAnswer) => void; timer: unknown; withdraw: () => void }>()
  let disposed = false

  function settle(id: string, answer: QuestionAnswer): boolean {
    const entry = pending.get(id)
    if (entry === undefined || entry.view.canAnswer !== true) return false
    pending.delete(id)
    clearTimeoutFn(entry.timer)
    entry.resolve(answer)
    // 壳已结算：撤回下游 DSH 页内应答者，否则 gateway 的转发事件与页内提问卡会一直挂着。
    entry.withdraw()
    options.emit('native.question.resolved', { id })
    return true
  }

  const listener = (request: QuestionRequestLike, next: QuestionNextAnswerer): unknown => {
    if (disposed) return next()
    const questions = normalizeQuestions(request.questions)
    if (questions.length === 0) return next()
    const id = randomUUID()
    const at = now()
    const sessionId = text(request.agent?.id)
    const context = sessionId === '' ? undefined : options.resolveContext?.(sessionId)
    const isAsyncContext = context !== undefined && typeof (context as Promise<unknown>).then === 'function'
    const callId = text(request.wait?.callId)
    const downstream = attachDownstreamSignal(request, (error) => {
      log('warn', `question downstream signal is read-only; in-page card may stay pending: ${String(error)}`)
    })
    const view: QuestionBatchView = {
      id,
      questions,
      at,
      canAnswer: true,
      stale: false,
      staleAt: at + timeoutMs,
      ...(sessionId === '' ? {} : { sessionId }),
      ...(callId === '' ? {} : { callId }),
      ...(context === undefined || isAsyncContext ? {} : context),
    }
    const applyContext = (nextContext: SessionContextView | undefined): void => {
      if (nextContext === undefined) return
      const entry = pending.get(id)
      if (entry === undefined) return
      entry.view = { ...entry.view, ...nextContext }
      options.emit('native.question', entry.view)
    }
    // 双处操作：浮窗与 DSH 页内同时展示，先回答的结果生效。
    const floatAnswer = new Promise<QuestionAnswer>((resolve) => {
      // TTL 不再禁用卡片：到点只记日志，保持 canAnswer=true/stale=false。
      // 真正失效由源请求 resolve/abort 决定；用户点击后若源已失效，窗口页显示明确错误。
      const timer = setTimeoutFn(() => {
        if (pending.has(id)) log('info', `question batch ${id} exceeded its reminder TTL; card stays actionable`)
      }, timeoutMs)
      pending.set(id, {
        view,
        resolve,
        timer,
        withdraw: () => { downstream.withdraw(new Error('dsh-commander: question was answered in the native shell')) },
      })
      options.emit('native.question', view)
    })
    if (isAsyncContext) {
      void Promise.resolve(context).then(applyContext).catch((error: unknown) => {
        log('warn', `question context lookup failed: ${String(error)}`)
      })
    }
    let dshAnswer: Promise<QuestionAnswer>
    try {
      dshAnswer = Promise.resolve(next())
    } catch (error) {
      log('warn', `DSH question answerer failed: ${String(error)}`)
      dshAnswer = Promise.resolve({ answers: view.questions.map((question) => ({ id: question.id, selected: [] })) } as QuestionAnswer)
    }
    const dshSettled = dshAnswer.catch((error: unknown) => {
      log('warn', `DSH question answerer failed: ${String(error)}`)
      return { answers: view.questions.map((question) => ({ id: question.id, selected: [] })) } as QuestionAnswer
    })
    downstream.signal.addEventListener('abort', () => {
      const entry = pending.get(id)
      if (entry === undefined) return
      pending.delete(id)
      clearTimeoutFn(entry.timer)
      options.emit('native.question.resolved', { id })
    }, { once: true })
    return Promise.race([dshSettled, floatAnswer]).finally(() => {
      const entry = pending.get(id)
      if (entry !== undefined) {
        pending.delete(id)
        clearTimeoutFn(entry.timer)
        options.emit('native.question.resolved', { id })
      }
      downstream.dispose()
    })
  }

  const disposeListener = options.onRequest(listener)

  return {
    onShellStatus(status): void {
      if (status.phase === 'running') return
      // 壳退出只撤掉浮窗视图；请求仍由 DSH 页内回答者继续等待。
      for (const [id, entry] of [...pending]) {
        log('warn', `shell left running; hiding question batch ${id} (DSH may still answer)`)
        pending.delete(id)
        clearTimeoutFn(entry.timer)
        options.emit('native.question.resolved', { id })
      }
    },
    list(): QuestionBatchView[] {
      return [...pending.values()].map((entry) => entry.view)
    },
    resolve(id: string, answers: unknown): QuestionAnswer | null {
      const entry = pending.get(id)
      if (entry === undefined || entry.view.canAnswer !== true) return null
      const answer = validateAnswers(entry.view, answers)
      if (answer === null) return null
      settle(id, answer)
      return answer
    },
    dismiss(id: string): boolean {
      const entry = pending.get(id)
      if (entry === undefined || entry.view.stale !== true) return false
      pending.delete(id)
      clearTimeoutFn(entry.timer)
      options.emit('native.question.resolved', { id })
      return true
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      for (const [id, entry] of [...pending]) {
        pending.delete(id)
        clearTimeoutFn(entry.timer)
        options.emit('native.question.resolved', { id })
      }
      disposeListener()
    },
  }
}
