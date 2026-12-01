/**
 * 方案 B 的原生壳待处理卡（P0）。
 *
 * 这个文件只负责“一张卡”的渲染：审批 / 提问 / 派发确认；队列、SSE、
 * 动作请求与展开态由 BubbleApp 负责。它不持有跨卡草稿——草稿通过 props
 * 由 BubbleApp 的队列层传入，避免 QuestionCard 切换时被 useState 重置。
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import type { AttentionItem } from './attention'
import {
  buildAnswerPayload,
  effectiveDraftsForSubmit,
  emptyDraft,
  questionViews,
  toggleOption,
  type PendingQuestionLike,
  type QuestionAnswerPayload,
  type QuestionDraft,
  type QuestionView,
} from './questions'
import { candidateProbability, formatPercent, pendingPMax, recommendationCandidate, type DispatchTarget } from './dispatch'
import type { SessionListResult, SessionOptionView, WorkspaceView, WriteResult } from './types'

export interface AttentionCopy {
  approval: string
  question: string
  dispatch: string
  pending: string
  collapse: string
  expand: string
  newQueued: string
  switch: string
  know: string
  stale: string
  expired: string
  readOnly: string
  allow: string
  reject: string
  openSession: string
  openSessionFailed: string
  openMain: string
  openMainTimeout: string
  openMainUnavailable: string
  openMainFailed: string
  sessionGone: string
  pendingGone: string
  openPanel: string
  adopt: string
  adoptConfirm: string
  cancel: string
  skip: string
  prev: string
  next: string
  prevCard: string
  nextCard: string
  submit: string
  sending: string
  failed: string
  alreadySettled: string
  missing: (count: number) => string
  answered: string
  skipped: string
  unanswered: string
  running: string
  completed: string
  newLabel: string
  unreadLabel: string
  tool: string
  command: string
  owner: string
  answerable: string
  task: string
  target: string
  expires: string
  multiHint: string
  customPlaceholder: string
  skippedHint: string
  dispatchHint: string
  modeNew: string
  modeAttach: string
  approvalTitle: string
  dispatchTitle: string
  card: string
  questionProgress: string
  unknownWorkspace: string
  expiredRequest: string
  dispatchTimedOut: string
  candidates: string
  chooseTarget: string
  customTarget: string
  workspace: string
  session: string
  confidence: string
  reason: string
  applyTarget: string
  workspacePlaceholder: string
  sessionPlaceholder: string
  unnamedSession: string
  sessionLoadFailed: string
  noWorkspaces: string
  retry: string
  loadingSessions: string
  sessionTimeout: string
  sessionError: string
  sessionEmpty: string
}

export const ATTENTION_COPY: { zh: AttentionCopy; en: AttentionCopy } = {
  zh: {
    approval: '审批',
    question: '提问',
    dispatch: '派发',
    pending: '待处理',
    collapse: '收起',
    expand: '展开',
    newQueued: '新待处理已排队 · 当前卡不切换',
    switch: '切换',
    know: '知道了',
    stale: '等待超时，已转只读；仍可在对话中处理',
    expired: '已过期，需重新发起；不会自动消失',
    readOnly: '只读',
    allow: '允许本次',
    reject: '拒绝',
    openSession: '打开会话',
    openSessionFailed: '无法打开会话，请确认会话仍存在后重试',
    openMain: '去主窗口',
    openMainTimeout: '主窗口未响应，已在壳内打开',
    openMainUnavailable: '主窗口通道不可用，已在壳内打开',
    openMainFailed: '无法切到主窗口，请稍后再试',
    sessionGone: '会话已不存在或已结束，无法打开',
    pendingGone: '该待处理已结束或已处理，无法打开',
    openPanel: '在面板中处理',
    adopt: '采用建议',
    adoptConfirm: '确认派发',
    cancel: '取消',
    skip: '跳过',
    prev: '上一题',
    next: '下一题',
    prevCard: '上一张',
    nextCard: '下一张',
    submit: '提交',
    sending: '提交中…',
    failed: '提交失败',
    alreadySettled: '已在其他界面处理',
    missing: count => `还有 ${count} 题未回答/未跳过`,
    answered: '已答',
    skipped: '跳过',
    unanswered: '未答',
    running: '运行中',
    completed: '本轮已完成',
    newLabel: '新',
    unreadLabel: '未读',
    tool: '工具',
    command: '命令',
    owner: '归属',
    answerable: '可回答',
    task: '任务',
    target: '目标',
    expires: '过期',
    multiHint: '可多选；自定义补充。',
    customPlaceholder: '自定义回答（可选）…',
    skippedHint: '本题已跳过（合法回答）；重新选择可取消跳过。',
    dispatchHint: '自定义候选与完整评分请到面板处理；本卡只做采用建议/取消。',
    modeNew: '新会话',
    modeAttach: '附加会话',
    approvalTitle: '需要审批',
    dispatchTitle: '派发确认',
    card: '卡',
    questionProgress: '题目进度',
    unknownWorkspace: '未识别工作区',
    expiredRequest: '请求已过期或已处理，无法再从这里回答；请查看对话',
    dispatchTimedOut: '等待确认超时，已提醒 commander；已置为只读。',
    candidates: '候选目标',
    chooseTarget: '选其他目标',
    customTarget: '自定义目标',
    workspace: '工作区',
    session: '会话',
    confidence: '置信度',
    reason: '原因',
    applyTarget: '按此目标确认',
    workspacePlaceholder: '工作区名 / ID / 路径',
    sessionPlaceholder: '会话 ID / 标题（attach 时必填）',
    unnamedSession: '未命名会话',
    sessionLoadFailed: '会话列表加载失败，可改用新会话',
    noWorkspaces: '无可用工作区',
    retry: '重试',
    loadingSessions: '加载中…',
    sessionTimeout: '会话列表加载超时，可重试或改用新会话',
    sessionError: '会话列表加载失败，可重试或改用新会话',
    sessionEmpty: '该工作区没有可附加的会话',
  },
  en: {
    approval: 'Approval',
    question: 'Question',
    dispatch: 'Dispatch',
    pending: 'Pending',
    collapse: 'Collapse',
    expand: 'Expand',
    newQueued: 'New pending item queued · current card stays',
    switch: 'Switch',
    know: 'Got it',
    stale: 'Timed out; read-only here, answer in the conversation',
    expired: 'Expired; start a new request. The card stays until acknowledged.',
    readOnly: 'Read only',
    allow: 'Allow once',
    reject: 'Reject',
    openSession: 'Open session',
    openSessionFailed: 'Could not open the session; check that it still exists',
    openMain: 'Open in main window',
    openMainTimeout: 'Main window did not respond; opened in the shell',
    openMainUnavailable: 'Main window channel unavailable; opened in the shell',
    openMainFailed: 'Could not switch to the main window; try again',
    sessionGone: 'The session no longer exists or has ended',
    pendingGone: 'This item is no longer pending',
    openPanel: 'Handle in panel',
    adopt: 'Use suggestion',
    adoptConfirm: 'Confirm dispatch',
    cancel: 'Cancel',
    skip: 'Skip',
    prev: 'Previous',
    next: 'Next',
    prevCard: 'Previous card',
    nextCard: 'Next card',
    submit: 'Submit',
    sending: 'Submitting…',
    failed: 'Submit failed',
    alreadySettled: 'Handled in another view',
    missing: count => `${count} question${count === 1 ? '' : 's'} still unanswered/not skipped`,
    answered: 'answered',
    skipped: 'skipped',
    unanswered: 'unanswered',
    running: 'Running',
    completed: 'Turn completed',
    newLabel: 'new',
    unreadLabel: 'unread',
    tool: 'Tool',
    command: 'Command',
    owner: 'Context',
    answerable: 'Answerable',
    task: 'Task',
    target: 'Target',
    expires: 'Expires',
    multiHint: 'Multi-select; custom text is additive.',
    customPlaceholder: 'Custom answer (optional)…',
    skippedHint: 'This question is skipped; selecting again un-skips it.',
    dispatchHint: 'Custom candidates and scores are in the panel; this card only adopts or cancels.',
    modeNew: 'New',
    modeAttach: 'Attach',
    approvalTitle: 'Approval required',
    dispatchTitle: 'Confirm dispatch',
    card: 'Card',
    questionProgress: 'Question progress',
    unknownWorkspace: 'Unknown workspace',
    expiredRequest: 'Request expired or already handled; check the conversation',
    dispatchTimedOut: 'Confirmation timed out; commander was reminded. This card is now read-only.',
    candidates: 'Candidates',
    chooseTarget: 'Choose another target',
    customTarget: 'Custom target',
    workspace: 'Workspace',
    session: 'Session',
    confidence: 'Confidence',
    reason: 'Reason',
    applyTarget: 'Confirm this target',
    workspacePlaceholder: 'Workspace name / ID / path',
    sessionPlaceholder: 'Session ID / title (required for attach)',
    unnamedSession: 'Unnamed session',
    sessionLoadFailed: 'Could not load sessions; use a new session',
    noWorkspaces: 'No available workspace',
    retry: 'Retry',
    loadingSessions: 'Loading…',
    sessionTimeout: 'Session list timed out; retry or use a new session',
    sessionError: 'Session list failed; retry or use a new session',
    sessionEmpty: 'No attachable sessions in this workspace',
  },
}

function elapsed(now: number, at: number): string {
  const total = Math.max(0, Math.floor((now - at) / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  if (minutes >= 60) return `${String(Math.floor(minutes / 60))}:${String(minutes % 60).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function workspaceLabel(item: AttentionItem, copy: AttentionCopy): string {
  return item.workspaceName?.trim() || copy.unknownWorkspace
}

/** 只显示标题；没有标题时用降级文案，绝不把 session id 放到主信息。 */
function sessionLabel(item: AttentionItem, copy: AttentionCopy): string {
  const title = item.sessionTitle?.trim()
  if (title !== undefined && title !== '') return title
  if (item.kind === 'dispatch' && item.dispatch?.recommendation?.mode === 'new') return copy.modeNew
  return copy.unnamedSession
}

function contextLine(item: AttentionItem, copy: AttentionCopy): string {
  return `${workspaceLabel(item, copy)} · ${sessionLabel(item, copy)}`
}

function taskTitle(item: AttentionItem): string | undefined {
  return item.taskTitle?.trim() || undefined
}

/** peek 的主标题：有任务标题时优先显示，同时保留卡片自身的一句话摘要。 */
function peekTitle(item: AttentionItem, copy: AttentionCopy): string {
  const task = taskTitle(item)
  if (item.kind === 'approval') {
    const base = item.approval?.reason || (item.approval?.toolName === undefined ? copy.approvalTitle : `${copy.approvalTitle} · ${item.approval.toolName}`)
    return task === undefined || task === base ? base : `${task} · ${base}`
  }
  if (item.kind === 'question') {
    const first = item.question?.questions?.[0]
    const question = first !== undefined && typeof first.question === 'string' ? first.question : ''
    const base = question === '' ? copy.question : question
    return task === undefined || task === base ? base : `${task} · ${base}`
  }
  return task ?? item.dispatch?.taskTitle ?? copy.dispatchTitle
}

/** 三色点：蓝=当前题，绿=已答，灰=跳过；不输出重复计数文本。 */
function questionProgressDots(
  views: readonly QuestionView[],
  drafts: Record<string, QuestionDraft>,
  page: number,
  label: string,
): ReactNode {
  return (
    <span className="dshcn-attn-progress" role="group" aria-label={label}>
      {views.map((entry, i) => {
        const draft = drafts[entry.id] ?? emptyDraft()
        const done = draft.selected.length > 0 || draft.custom.trim() !== ''
        const state = i === page ? 'current' : draft.skipped ? 'skip' : done ? 'done' : 'idle'
        return <i key={entry.id} data-state={state} data-skipped={draft.skipped ? 'true' : undefined} />
      })}
    </span>
  )
}

function kindLabel(item: AttentionItem, copy: AttentionCopy): string {
  return item.kind === 'approval' ? copy.approval : item.kind === 'question' ? copy.question : copy.dispatch
}

/**
 * 336×124 的常驻 peek：不再是“只负责展开”。审批/派发直接给动作，提问直接给
 * 当前题与选项（空间不够内部滚动）；右侧仍保留展开入口看完整信息。
 */
function kindGlyph(kind: AttentionItem['kind']): string {
  return kind === 'approval' ? '!' : kind === 'question' ? '?' : '→'
}

export function BubbleAttentionPeek({
  item, index, total, now, copy, drafts, page, newCount, unread, statusLine,
  sending, error, onExpand, onApproval, onQuestion, onDispatch, onDraftsChange, onPageChange,
  onDismissStale, onOpenPanel, onOpenSession, onOpenMain, onDispatchTarget, dispatchWorkspaces, dispatchListSessions, stacked,
}: {
  item: AttentionItem
  index: number
  total: number
  now: number
  copy: AttentionCopy
  drafts: Record<string, QuestionDraft>
  page: number
  newCount: number
  unread: boolean
  statusLine?: ReactNode
  sending: boolean
  error: string | null
  onExpand: () => void
  onApproval: (outcome: 'allowed-once' | 'rejected') => void
  onQuestion: (answer: QuestionAnswerPayload) => void
  onDispatch: (kind: 'adopt' | 'cancel') => void
  onDraftsChange: (drafts: Record<string, QuestionDraft>) => void
  onPageChange: (page: number) => void
  onDismissStale: () => void
  onOpenPanel: () => void
  onOpenSession?: () => Promise<void> | void
  onOpenMain?: () => void
  onDispatchTarget?: (target: DispatchTarget) => void
  dispatchWorkspaces?: readonly WorkspaceView[]
  dispatchListSessions?: (workspaceId: string, signal?: AbortSignal) => Promise<WriteResult<SessionListResult>>
  stacked?: boolean
}): ReactNode {
  const [localError, setLocalError] = React.useState<string | null>(null)
  const readOnly = item.stale || item.expired
    || (item.kind === 'approval' && item.approval?.canAnswer === false)
    || (item.kind === 'question' && item.question?.canAnswer === false)
  const views = React.useMemo(() => questionViews(questionLike(item)), [item])
  const safePage = Math.min(Math.max(page, 0), Math.max(0, views.length - 1))
  const view = views[safePage]
  const draft = view === undefined ? undefined : (drafts[view.id] ?? emptyDraft())
  const last = safePage >= views.length - 1
  const stop = (event: React.MouseEvent): void => { event.stopPropagation() }
  const [targetPicker, setTargetPicker] = React.useState(false)
  const [customWorkspaceId, setCustomWorkspaceId] = React.useState('')
  const [customMode, setCustomMode] = React.useState<'new' | 'attach'>('new')
  const [customSessionId, setCustomSessionId] = React.useState('')
  const [sessionOptions, setSessionOptions] = React.useState<SessionOptionView[]>([])
  const [sessionPhase, setSessionPhase] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [sessionErrorKind, setSessionErrorKind] = React.useState<'timeout' | 'error'>('error')
  const [sessionRetry, setSessionRetry] = React.useState(0)
  const sessionCache = React.useRef(new Map<string, { at: number; sessions: SessionOptionView[] }>())
  const pendingDispatch = item.kind === 'dispatch' ? item.dispatch : undefined
  const dispatchRecommendation = pendingDispatch?.recommendation
  const workspaceRows = (dispatchWorkspaces ?? []).filter(row => row.allowed !== false)
  const workspaceChoices = workspaceRows.length > 0 ? workspaceRows : (dispatchWorkspaces ?? [])
  const selectedWorkspaceId = customWorkspaceId !== ''
    ? customWorkspaceId
    : (dispatchRecommendation?.workspaceId ?? workspaceChoices[0]?.id ?? '')
  const recommendedCandidate = pendingDispatch === undefined ? undefined : recommendationCandidate(pendingDispatch)
  const dispatchWorkspaceName = dispatchRecommendation?.workspaceName?.trim()
    || recommendedCandidate?.workspaceName?.trim()
    || copy.unknownWorkspace
  const dispatchSessionLabel = dispatchRecommendation?.mode === 'attach'
    ? (dispatchRecommendation.sessionTitle?.trim() || recommendedCandidate?.sessionTitle?.trim() || copy.unnamedSession)
    : copy.modeNew
  const dispatchLabel = dispatchRecommendation === undefined
    ? '—'
    : `${dispatchWorkspaceName} · ${dispatchRecommendation.mode === 'attach' ? copy.modeAttach : copy.modeNew} · ${dispatchSessionLabel}`
  const dispatchCandidates = pendingDispatch?.candidates ?? []
  React.useEffect(() => {
    if (!targetPicker || customMode !== 'attach' || selectedWorkspaceId === '' || dispatchListSessions === undefined) {
      setSessionOptions([])
      setSessionPhase('idle')
      setCustomSessionId('')
      return
    }
    const cached = sessionCache.current.get(selectedWorkspaceId)
    if (cached !== undefined && Date.now() - cached.at < 30_000) {
      setSessionOptions(cached.sessions)
      setSessionPhase('ready')
      setCustomSessionId('')
      return
    }
    let cancelled = false
    let timedOut = false
    const controller = new AbortController()
    setSessionPhase('loading')
    setSessionOptions([])
    setCustomSessionId('')
    const timer = window.setTimeout(() => {
      if (cancelled) return
      timedOut = true
      controller.abort()
      setSessionErrorKind('timeout')
      setSessionPhase('error')
    }, 10_000)
    void dispatchListSessions(selectedWorkspaceId, controller.signal).then(result => {
      if (cancelled || timedOut) return
      window.clearTimeout(timer)
      if (!result.ok) { setSessionErrorKind('error'); setSessionPhase('error'); return }
      const ordered = [...result.data.sessions].sort((a, b) => (b.lastActiveAt ?? b.createdAt ?? 0) - (a.lastActiveAt ?? a.createdAt ?? 0))
      sessionCache.current.set(selectedWorkspaceId, { at: Date.now(), sessions: ordered })
      setSessionOptions(ordered)
      setSessionPhase('ready')
    }).catch(() => {
      if (cancelled || timedOut) return
      window.clearTimeout(timer)
      setSessionErrorKind('error')
      setSessionPhase('error')
    })
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [targetPicker, customMode, selectedWorkspaceId, dispatchListSessions, sessionRetry])

  const openCardSession = async (): Promise<void> => {
    if (item.sessionId === undefined || item.sessionId === '' || onOpenSession === undefined) {
      setLocalError(copy.openSessionFailed)
      return
    }
    setLocalError(null)
    try {
      await onOpenSession()
    } catch {
      setLocalError(copy.openSessionFailed)
    }
  }

  const updateQuestion = (next: QuestionDraft): void => {
    if (view === undefined) return
    onDraftsChange({ ...drafts, [view.id]: next })
    setLocalError(null)
  }
  const advance = (): void => {
    if (!last) onPageChange(safePage + 1)
  }
  const selectOption = (label: string): void => {
    if (view === undefined || draft === undefined || sending) return
    const toggled = toggleOption(view, draft, label)
    // 单选：点选项代表改选该选项，清掉已输入的自定义文本；多选保留并合并。
    const next = view.multiSelect ? toggled : { ...toggled, custom: '' }
    updateQuestion(next)
    if (!view.multiSelect && next.selected.length > 0 && !last) window.setTimeout(advance, 80)
  }
  const updateCustom = (value: string): void => {
    if (view === undefined || draft === undefined) return
    // 单选填自定义即覆盖选项；多选保留已选并由 buildAnswerPayload 合并。
    updateQuestion(view.multiSelect ? { ...draft, custom: value, skipped: false } : { ...draft, custom: value, selected: [], skipped: false })
  }
  const customAdvance = (): void => {
    if (last) return
    window.setTimeout(advance, 80)
  }
  const skipQuestion = (): void => {
    if (view === undefined || draft === undefined || sending) return
    updateQuestion({ ...draft, skipped: true, selected: [], custom: '' })
    if (!last) window.setTimeout(advance, 80)
  }
  const submitQuestion = (): void => {
    if (views.length === 0 || sending) return
    const submitted = effectiveDraftsForSubmit(views, drafts)
    if (submitted.missing >= 0) {
      const count = views.filter(entry => {
        const current = drafts[entry.id] ?? emptyDraft()
        return !(current.skipped || current.selected.length > 0 || current.custom.trim() !== '')
      }).length
      setLocalError(copy.missing(count))
      onPageChange(submitted.missing)
      return
    }
    setLocalError(null)
    onQuestion(buildAnswerPayload(views, submitted.drafts))
  }

  const shownError = error ?? localError
  const dispatchTarget = item.dispatch?.recommendation === undefined
    ? undefined
    : `${item.dispatch.recommendation.workspaceName ?? item.dispatch.recommendation.workspaceId ?? '—'} / ${item.dispatch.recommendation.mode === 'attach' ? copy.modeAttach : copy.modeNew}`
  const title = item.kind === 'question' && view !== undefined
    ? (stacked === true ? view.question : `${taskTitle(item) === undefined ? '' : `${taskTitle(item)} · `}${view.question}`)
    : item.kind === 'dispatch' && stacked === true && dispatchTarget !== undefined
      ? dispatchLabel
      : peekTitle(item, copy)

  return (
    <div
      className="dshcn-attn-peek"
      data-kind={item.kind}
      data-readonly={readOnly ? 'true' : undefined}
      data-unread={unread ? 'true' : undefined}
      data-stacked={stacked ? 'true' : undefined}
      data-style={stacked ? 'b' : undefined}
      role={stacked ? undefined : 'button'}
      tabIndex={stacked ? undefined : 0}
      onClick={stacked ? undefined : onExpand}
      onKeyDown={stacked ? undefined : (event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onExpand() }
      }}
      aria-label={`${kindLabel(item, copy)}，${copy.pending} ${total}，${contextLine(item, copy)}，${copy.expand}`}
    >
      <span className="dshcn-attn-stripe" aria-hidden />
      <span className="dshcn-attn-peek-main">
        {stacked === true ? (
          <div className="dshcn-attn-b-head">
            <span className="dshcn-attn-b-icon" aria-hidden>{kindGlyph(item.kind)}</span>
            <span className="dshcn-attn-b-headtext">
              <span className="dshcn-attn-b-kicker-row">
                <span className="dshcn-attn-b-kicker">{kindLabel(item, copy)}</span>
                {item.kind === 'question' && view !== undefined ? (
                  <span className="dshcn-attn-b-progress">
                    <span className="dshcn-attn-b-step">{safePage + 1}/{views.length}</span>
                    {questionProgressDots(views, drafts, safePage, copy.questionProgress)}
                  </span>
                ) : null}
              </span>
              <span className="dshcn-attn-b-context">{contextLine(item, copy)}</span>
              {taskTitle(item) === undefined ? null : <span className="dshcn-attn-b-task">{copy.task} · {taskTitle(item)}</span>}
            </span>
            {item.kind !== 'dispatch' && onOpenSession !== undefined ? (
              <button
                type="button"
                className="dshcn-attn-b-open"
                title={copy.openSession}
                aria-label={copy.openSession}
                onClick={(event) => { event.stopPropagation(); void openCardSession() }}
              >↗</button>
            ) : null}
            <span className="dshcn-attn-b-time">{elapsed(now, item.createdAt)}</span>
          </div>
        ) : (
          <>
            <span className="dshcn-attn-peek-top">
              <span className="dshcn-attn-kind">{kindLabel(item, copy)}</span>
              <span className="dshcn-attn-count">{copy.pending} {total}</span>
              {item.kind === 'question' && item.question !== undefined
                ? questionProgressDots(views, drafts, safePage, copy.questionProgress)
                : null}
              {newCount > 0 ? <span className="dshcn-attn-new">{newCount} {copy.newLabel}</span> : null}
            </span>
            <span className="dshcn-attn-peek-context" title={contextLine(item, copy)}>{contextLine(item, copy)}</span>
            <span className="dshcn-attn-peek-title" title={title}>{title}</span>
          </>
        )}
        {stacked === true && item.kind === 'approval' ? (
          <>
            <span className="dshcn-attn-peek-title dshcn-attn-peek-full">{item.approval?.reason || copy.approvalTitle}</span>
            {item.approval?.toolDetail === undefined || item.approval.toolDetail === ''
              ? <span className="dshcn-attn-peek-tool">{copy.tool} · {item.approval?.toolName || copy.approval}</span>
              : (
                <div className="dshcn-attn-b-command">
                  <div className="dshcn-attn-b-command-head"><span>{copy.tool} · {item.approval?.toolName || copy.approval}</span><span>{copy.command}</span></div>
                  <pre aria-label={copy.command}>{item.approval.toolDetail}</pre>
                </div>
              )}
          </>
        ) : null}
        {stacked === true && (item.kind === 'question' || item.kind === 'dispatch') ? (
          <span className="dshcn-attn-peek-title dshcn-attn-peek-full">{title}</span>
        ) : null}
        {stacked === true && item.kind === 'dispatch' ? (
          <div className="dshcn-attn-b-dispatch" onClick={stop}>
            <div className="dshcn-attn-b-target-line">
              <span>{copy.target}</span>
              <b title={dispatchLabel}>{dispatchLabel}</b>
            </div>
            <div className="dshcn-attn-b-meta">
              {copy.confidence} {formatPercent(pendingPMax(pendingDispatch ?? {}))} · {copy.reason} {pendingDispatch?.reason ?? '—'}
            </div>
            {dispatchCandidates.length === 0 ? null : (
              <div className="dshcn-attn-b-candidates">
                <span>{copy.candidates}</span>
                {dispatchCandidates.map((candidate, index) => {
                  const candidateWorkspace = candidate.workspaceName?.trim() || copy.unknownWorkspace
                  const candidateSession = candidate.mode === 'attach' ? (candidate.sessionTitle?.trim() || copy.unnamedSession) : copy.modeNew
                  const label = `${candidateWorkspace} · ${candidate.mode === 'attach' ? copy.modeAttach : copy.modeNew} · ${candidateSession}`
                  return (
                    <button
                      key={`${candidate.workspaceId ?? 'ws'}-${candidate.sessionId ?? 'new'}-${String(index)}`}
                      type="button"
                      className="dshcn-attn-b-candidate"
                      title={label}
                      disabled={readOnly || sending || onDispatchTarget === undefined}
                      onClick={(event) => {
                        event.stopPropagation()
                        const workspaceId = candidate.workspaceId
                        if (workspaceId === undefined || workspaceId === '') return
                        onDispatchTarget?.({
                          workspaceId,
                          mode: candidate.mode === 'attach' && candidate.sessionId !== undefined ? 'attach' : 'new',
                          ...(candidate.sessionId === undefined ? {} : { sessionId: candidate.sessionId }),
                        })
                      }}
                    >
                      <span>{label}</span>
                      <span>{formatPercent(candidateProbability(candidate))}</span>
                    </button>
                  )
                })}
              </div>
            )}
            {readOnly ? (
              <div className="dshcn-attn-b-timeout">{copy.dispatchTimedOut}</div>
            ) : (
              <>
                <button type="button" className="dshcn-attn-b-choose" onClick={() => setTargetPicker(value => !value)}>
                  {targetPicker ? copy.collapse : copy.chooseTarget}
                </button>
                {targetPicker ? (
                  <div className="dshcn-attn-b-picker">
                    <label>{copy.workspace}
                      <select value={selectedWorkspaceId} onChange={event => { setCustomWorkspaceId(event.target.value); setCustomSessionId('') }} disabled={workspaceChoices.length === 0}>
                        {workspaceChoices.length === 0 ? <option value="">{copy.noWorkspaces}</option> : null}
                        {workspaceChoices.map(row => <option key={row.id} value={row.id} title={row.path}>{row.name?.trim() || copy.unknownWorkspace}</option>)}
                      </select>
                    </label>
                    <label>{copy.customTarget}
                      <select value={customMode} onChange={event => { setCustomMode(event.target.value === 'attach' ? 'attach' : 'new'); setCustomSessionId('') }}>
                        <option value="new">{copy.modeNew}</option>
                        <option value="attach">{copy.modeAttach}</option>
                      </select>
                    </label>
                    {customMode === 'attach' ? (
                      <label>{copy.session}
                        <select aria-busy={sessionPhase === 'loading' ? 'true' : undefined} value={customSessionId} onChange={event => setCustomSessionId(event.target.value)} disabled={sessionPhase !== 'ready' || sessionOptions.length === 0}>
                          {sessionPhase === 'loading' ? <option value="">{copy.loadingSessions}</option> : null}
                          {sessionPhase === 'error' ? <option value="">{sessionErrorKind === 'timeout' ? copy.sessionTimeout : copy.sessionError}</option> : null}
                          {sessionPhase === 'ready' && sessionOptions.length === 0 ? <option value="">{copy.sessionEmpty}</option> : null}
                          {sessionOptions.map(row => <option key={row.sessionId} value={row.sessionId}>{row.title?.trim() || copy.unnamedSession}</option>)}
                        </select>
                        {sessionPhase === 'error' ? <button type="button" className="dshcn-attn-b-retry" onClick={() => { sessionCache.current.delete(selectedWorkspaceId); setSessionRetry(value => value + 1) }}>{copy.retry}</button> : null}
                      </label>
                    ) : null}
                    <button
                      type="button"
                      className="dshcn-attn-btn"
                      data-variant="primary"
                      disabled={sending || selectedWorkspaceId === '' || (customMode === 'attach' && customSessionId === '')}
                      onClick={() => {
                        onDispatchTarget?.({ workspaceId: selectedWorkspaceId, mode: customMode, ...(customMode === 'attach' ? { sessionId: customSessionId } : {}) })
                      }}
                    >{copy.applyTarget}</button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
        {item.kind === 'question' && view !== undefined ? (
          <>
            <span className="dshcn-attn-peek-options" onClick={stop}>
              {view.options.map(option => {
                const selected = draft?.selected.includes(option.label) === true
                return (
                  <button
                    key={option.label}
                    type="button"
                    className="dshcn-attn-peek-option"
                    data-selected={selected ? 'true' : undefined}
                    role={view.multiSelect ? 'checkbox' : 'radio'}
                    aria-checked={selected}
                    onClick={() => { selectOption(option.label) }}
                  >
                    <span className="dshcn-attn-choice" data-multi={view.multiSelect ? 'true' : undefined} data-checked={selected ? 'true' : undefined} aria-hidden />
                    <span>{option.label}</span>
                  </button>
                )
              })}
            </span>
            <textarea
              className="dshcn-attn-peek-custom"
              value={draft?.custom ?? ''}
              placeholder={copy.customPlaceholder}
              rows={2}
              disabled={sending}
              aria-label={copy.customPlaceholder}
              onFocus={(event) => { event.stopPropagation() }}
              onClick={stop}
              onChange={(event) => { updateCustom(event.currentTarget.value) }}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  customAdvance()
                }
              }}
              onBlur={(event) => {
                const value = event.currentTarget.value.trim()
                if (value === '' || last) return
                window.setTimeout(() => {
                  const active = document.activeElement
                  if (active !== null && active.closest('.dshcn-attn-peek') !== null) return
                  advance()
                }, 0)
              }}
            />
            <span className="dshcn-attn-peek-actions" data-b={stacked ? "true" : undefined} onClick={stop}>
              {last ? null : <button type="button" className="dshcn-attn-btn dshcn-attn-ghost" disabled={sending} onClick={skipQuestion}>{copy.skip}</button>}
              {item.sessionId === undefined || onOpenMain === undefined ? null : (
                <button type="button" className="dshcn-attn-btn dshcn-attn-ghost dshcn-attn-b-main" disabled={sending} onClick={onOpenMain}>{copy.openMain}</button>
              )}
              <span className="dshcn-attn-fill" />
              {safePage > 0 ? <button type="button" className="dshcn-attn-btn" disabled={sending} onClick={() => { onPageChange(safePage - 1) }}>{copy.prev}</button> : null}
              {last
                ? <button type="button" className="dshcn-attn-btn" data-variant="primary" disabled={sending} onClick={submitQuestion}>{sending ? copy.sending : copy.submit}</button>
                : <button type="button" className="dshcn-attn-btn" data-variant="primary" disabled={sending} onClick={advance}>{copy.next}</button>}
            </span>
          </>
        ) : item.kind === 'approval' ? (
          <span className="dshcn-attn-peek-actions" data-b={stacked ? "true" : undefined} onClick={stop}>
            {readOnly ? <button type="button" className="dshcn-attn-btn" onClick={onDismissStale}>{copy.know}</button> : (
              <>
                {item.sessionId === undefined || onOpenMain === undefined ? null : (
                  <button type="button" className="dshcn-attn-btn dshcn-attn-ghost dshcn-attn-b-main" disabled={sending} onClick={onOpenMain}>{copy.openMain}</button>
                )}
                <span className="dshcn-attn-fill" />
                <button type="button" className="dshcn-attn-btn" data-variant="danger" disabled={sending} onClick={() => { onApproval('rejected') }}>{copy.reject}</button>
                <button type="button" className="dshcn-attn-btn" data-variant="primary" disabled={sending} onClick={() => { onApproval('allowed-once') }}>{sending ? copy.sending : copy.allow}</button>
              </>
            )}
          </span>
        ) : (
          <span className="dshcn-attn-peek-actions" data-b={stacked ? "true" : undefined} onClick={stop}>
            {readOnly ? <button type="button" className="dshcn-attn-btn" onClick={onDismissStale}>{copy.know}</button> : (
              <>
                <button type="button" className="dshcn-attn-btn dshcn-attn-ghost" onClick={onOpenPanel}>{copy.openPanel}</button>
                <span className="dshcn-attn-fill" />
                <button type="button" className="dshcn-attn-btn" disabled={sending} onClick={() => { onDispatch('cancel') }}>{copy.cancel}</button>
                <button type="button" className="dshcn-attn-btn" data-variant="primary" disabled={sending} onClick={() => { onDispatch('adopt') }}>{sending ? copy.sending : copy.adopt}</button>
              </>
            )}
          </span>
        )}
        <span className="dshcn-attn-peek-status" title={shownError ?? undefined}>
          {shownError !== null ? <span className="dshcn-attn-peek-error">{shownError}</span>
            : statusLine ?? (stacked === true && !readOnly ? null : <><span className="dshcn-attn-dot" />{readOnly ? (item.expired ? copy.expired : copy.stale) : elapsed(now, item.createdAt)}</>)}
        </span>
      </span>
      {stacked === true ? null : (
        <span className="dshcn-attn-peek-side">
          <span className="dshcn-attn-chev" aria-hidden>⌃</span>
          <span>{copy.expand}</span>
        </span>
      )}
    </div>
  )
}

function questionLike(item: AttentionItem): PendingQuestionLike {
  return { questions: item.question?.questions ?? [] }
}

/** 380×520 的展开卡：一张卡 + 队列条；草稿由父层传入。 */
export function BubbleAttentionCard({
  item, index, total, now, copy, drafts, page, onDraftsChange, onPageChange,
  sending, error, newCount, unread, onSwitchNew, onApproval, onQuestion, onDispatch,
  onDismissStale, onOpenSession, onOpenMain, onOpenPanel, onCollapse, onPrev, onNext, onSelect,
}: {
  item: AttentionItem
  index: number
  total: number
  now: number
  copy: AttentionCopy
  drafts: Record<string, QuestionDraft>
  page: number
  onDraftsChange: (drafts: Record<string, QuestionDraft>) => void
  onPageChange: (page: number) => void
  sending: boolean
  error: string | null
  newCount: number
  unread: boolean
  onSwitchNew: () => void
  onApproval: (outcome: 'allowed-once' | 'rejected') => void
  onQuestion: (answer: QuestionAnswerPayload) => void
  onDispatch: (kind: 'adopt' | 'cancel') => void
  onDismissStale: () => void
  onOpenSession: () => void
  onOpenMain: () => void
  onOpenPanel: () => void
  onCollapse: () => void
  onPrev: () => void
  onNext: () => void
  onSelect: (index: number) => void
}): ReactNode {
  const [confirmAdopt, setConfirmAdopt] = React.useState(false)
  const [localError, setLocalError] = React.useState<string | null>(null)
  const views = React.useMemo(() => questionViews(questionLike(item)), [item])
  const safePage = Math.min(Math.max(page, 0), Math.max(0, views.length - 1))
  const readOnly = item.stale || item.expired
    || (item.kind === 'approval' && item.approval?.canAnswer === false)
    || (item.kind === 'question' && item.question?.canAnswer === false)
  const typeLabel = kindLabel(item, copy)

  React.useEffect(() => {
    setConfirmAdopt(false)
    setLocalError(null)
  }, [item.id])

  const body = item.kind === 'approval'
    ? approvalBody(item, copy)
    : item.kind === 'question'
      ? questionBody(item, views, safePage, drafts, copy, (next) => {
        const merged = { ...drafts, ...next }
        onDraftsChange(merged)
      }, onPageChange, setLocalError)
      : dispatchBody(item, copy)

  const footer = renderFooter({
    item, copy, readOnly, sending, views, drafts, safePage, confirmAdopt,
    setConfirmAdopt, onApproval, onQuestion, onDispatch, onDismissStale,
    onOpenSession, onOpenMain, onOpenPanel, onPageChange, setLocalError, localError,
    onSkip: () => {
      const view = views[safePage]
      if (view === undefined) return
      const draft = drafts[view.id] ?? emptyDraft()
      const next = { ...drafts, [view.id]: { ...draft, skipped: true, selected: [], custom: '' } }
      onDraftsChange(next)
      setLocalError(null)
      if (safePage < views.length - 1) onPageChange(safePage + 1)
    },
  })

  const dots = Array.from({ length: Math.min(total, 5) }, (_, i) => (
    <button
      key={i}
      type="button"
      className="dshcn-attn-dot"
      data-on={i === index ? 'true' : undefined}
      title={`${i + 1}/${total}`}
      aria-label={`${copy.pending} ${i + 1}/${total}`}
      onClick={() => { onSelect(i) }}
    />
  ))

  return (
    <section className="dshcn-attn-card" data-kind={item.kind} data-readonly={readOnly ? 'true' : undefined} role="dialog" aria-label={`${typeLabel} ${copy.pending} ${index + 1}/${total}`}>
      <header className="dshcn-attn-head">
        <span className="dshcn-attn-kind">{typeLabel}</span>
        {unread ? <span className="dshcn-attn-unread" title={copy.unreadLabel} /> : null}
        <span className="dshcn-attn-elapsed">{elapsed(now, item.createdAt)}</span>
        <button type="button" className="dshcn-attn-collapse" onClick={onCollapse}>{copy.collapse}</button>
      </header>
      <div className="dshcn-attn-context" title={contextLine(item, copy)}>{contextLine(item, copy)}</div>
      {taskTitle(item) === undefined ? null : (
        <div className="dshcn-attn-taskline" title={taskTitle(item)}>{copy.task} · {taskTitle(item)}</div>
      )}
      {newCount > 0 ? (
        <div className="dshcn-attn-banner" role="status">
          <span>{copy.newQueued}</span>
          <button type="button" onClick={onSwitchNew}>{copy.switch}</button>
        </div>
      ) : null}
      {readOnly ? (
        <div className="dshcn-attn-banner" data-tone="warn" role="status">
          {item.expired ? copy.expired : item.stale ? copy.stale : copy.readOnly}
        </div>
      ) : null}
      {item.kind === 'dispatch' && item.expired ? (
        <div className="dshcn-attn-banner" data-tone="warn" role="status">{copy.dispatchTimedOut}</div>
      ) : null}
      <div className="dshcn-attn-body">{body}</div>
      {localError ?? error ? <div className="dshcn-attn-error" role="alert">{localError ?? error}</div> : null}
      <footer className="dshcn-attn-foot">{footer}</footer>
      <div className="dshcn-attn-queuebar">
        <span className="dshcn-attn-dots">{dots}</span>
        <span className="dshcn-attn-queue-pos">{copy.card} {index + 1}/{total}</span>
        <span className="dshcn-attn-queue-fill" />
        <button type="button" onClick={onPrev} disabled={total <= 1 || index <= 0}>{`‹ ${copy.prevCard}`}</button>
        <button type="button" onClick={onNext} disabled={total <= 1 || index >= total - 1}>{`${copy.nextCard} ›`}</button>
        <button type="button" onClick={onOpenPanel}>{copy.openPanel}</button>
      </div>
    </section>
  )
}

function approvalBody(item: AttentionItem, copy: AttentionCopy): ReactNode {
  const approval = item.approval
  return (
    <>
      <div className="dshcn-attn-title">{approval?.reason || copy.approvalTitle}</div>
      <div className="dshcn-attn-sub">{approval?.toolName === undefined ? copy.approval : `${copy.approval} · ${approval.toolName}`}</div>
      <div className="dshcn-attn-kv">
        <span>{copy.tool}</span><b>{approval?.toolName ?? '—'}</b>
        <span>{copy.owner}</span><b>{contextLine(item, copy)}</b>
        <span>{copy.answerable}</span><b>{readOnlyLabel(item, copy)}</b>
      </div>
      <div className="dshcn-attn-hint">{copy.openPanel}</div>
    </>
  )
}

function readOnlyLabel(item: AttentionItem, copy: AttentionCopy): string {
  if (item.expired) return copy.expired
  if (item.stale) return copy.stale
  return item.approval?.canAnswer === false || item.question?.canAnswer === false ? copy.readOnly : '✓'
}

function questionBody(
  item: AttentionItem,
  views: readonly QuestionView[],
  page: number,
  drafts: Record<string, QuestionDraft>,
  copy: AttentionCopy,
  update: (next: Record<string, QuestionDraft>) => void,
  onPageChange: (page: number) => void,
  setLocalError: (message: string | null) => void,
): ReactNode {
  if (views.length === 0) return <div className="dshcn-attn-hint">{copy.question}</div>
  const view = views[page] as QuestionView
  const draft = drafts[view.id] ?? emptyDraft()
  const last = page >= views.length - 1
  const updateOne = (next: QuestionDraft): void => {
    update({ [view.id]: next })
    setLocalError(null)
  }
  const advance = (): void => {
    if (page < views.length - 1) onPageChange(page + 1)
  }
  const select = (label: string): void => {
    const next = toggleOption(view, draft, label)
    updateOne(next)
    // 单选立即进下一题；多选保持在本页，等用户确认（与原生多选一致）。
    if (!view.multiSelect && next.selected.length > 0 && !last) {
      window.setTimeout(advance, 80)
    }
  }
  return (
    <>
      {questionProgressDots(views, drafts, page, copy.questionProgress)}
      {view.header === undefined ? null : <div className="dshcn-attn-qhead">{view.header}</div>}
      <div className="dshcn-attn-title">{view.question}</div>
      {view.detail === undefined ? null : <div className="dshcn-attn-detail">{view.detail}</div>}
      <div
        className="dshcn-attn-options"
        role={view.multiSelect ? 'group' : 'radiogroup'}
        aria-label={view.question}
      >
        {view.options.map((option) => {
          const selected = draft.selected.includes(option.label)
          return (
            <button
              key={option.label}
              type="button"
              className="dshcn-attn-option"
              data-selected={selected ? 'true' : undefined}
              role={view.multiSelect ? 'checkbox' : 'radio'}
              aria-checked={selected}
              onClick={() => { select(option.label) }}
            >
              <span
                className="dshcn-attn-choice"
                data-multi={view.multiSelect ? 'true' : undefined}
                data-checked={selected ? 'true' : undefined}
                aria-hidden
              />
              <span className="dshcn-attn-option-text">
                <span>{option.label}</span>
                {option.description === undefined ? null : <small>{option.description}</small>}
              </span>
            </button>
          )
        })}
      </div>
      {view.multiSelect ? <div className="dshcn-attn-hint">{copy.multiHint}</div> : null}
      <textarea
        className="dshcn-attn-custom"
        value={draft.custom}
        placeholder={copy.customPlaceholder}
        aria-label={copy.customPlaceholder}
        onChange={(event) => {
          const custom = event.target.value
          updateOne({ ...draft, custom, skipped: false })
        }}
        onBlur={(event) => {
          // 自定义回答的“完成”按失焦处理；点到选项时不抢在选项点击前跳题。
          const related = event.relatedTarget
          if (related instanceof window.Element && related.closest('.dshcn-attn-options') !== null) return
          if (draft.custom.trim() !== '' && !last) advance()
        }}
      />
      {draft.skipped ? <div className="dshcn-attn-hint">{copy.skippedHint}</div> : null}
    </>
  )
}

function dispatchBody(item: AttentionItem, copy: AttentionCopy): ReactNode {
  const pending = item.dispatch
  const target = pending?.recommendation
  const targetLabel = target === undefined
    ? '—'
    : `${target.workspaceName ?? target.workspaceId ?? '—'} / ${target.mode === 'attach' ? copy.modeAttach : copy.modeNew}`
  return (
    <>
      <div className="dshcn-attn-title">{pending?.taskTitle ?? item.taskTitle ?? copy.dispatchTitle}</div>
      <div className="dshcn-attn-sub">{targetLabel}</div>
      {pending?.reason === undefined ? null : <div className="dshcn-attn-detail">{pending.reason}</div>}
      <div className="dshcn-attn-kv">
        <span>{copy.task}</span><b>{pending?.taskId ?? item.taskId ?? '—'}</b>
        <span>{copy.target}</span><b>{targetLabel}</b>
        <span>{copy.expires}</span><b>{pending?.expiresAt === undefined ? '—' : new Date(pending.expiresAt).toLocaleTimeString()}</b>
      </div>
      <div className="dshcn-attn-hint">{copy.dispatchHint}</div>
    </>
  )
}

function renderFooter(input: {
  item: AttentionItem
  copy: AttentionCopy
  readOnly: boolean
  sending: boolean
  views: readonly QuestionView[]
  drafts: Record<string, QuestionDraft>
  safePage: number
  confirmAdopt: boolean
  setConfirmAdopt: (value: boolean) => void
  onApproval: (outcome: 'allowed-once' | 'rejected') => void
  onQuestion: (answer: QuestionAnswerPayload) => void
  onDispatch: (kind: 'adopt' | 'cancel') => void
  onDismissStale: () => void
  onOpenSession: () => void
  onOpenMain: () => void
  onOpenPanel: () => void
  onPageChange: (page: number) => void
  setLocalError: (message: string | null) => void
  localError: string | null
  onSkip: () => void
}): ReactNode {
  const { item, copy, readOnly, sending } = input
  if (readOnly) {
    return (
      <>
        <button type="button" className="dshcn-attn-btn" onClick={input.onOpenPanel}>{copy.openPanel}</button>
        <span className="dshcn-attn-fill" />
        <button type="button" className="dshcn-attn-btn" data-variant="primary" onClick={input.onDismissStale}>{copy.know}</button>
      </>
    )
  }
  if (item.kind === 'approval') {
    return (
      <>
        {item.sessionId === undefined ? null : <button type="button" className="dshcn-attn-btn dshcn-attn-ghost" onClick={input.onOpenSession}>{copy.openSession}</button>}
        {item.sessionId === undefined ? null : <button type="button" className="dshcn-attn-btn dshcn-attn-ghost dshcn-attn-b-main" onClick={input.onOpenMain}>{copy.openMain}</button>}
        <span className="dshcn-attn-fill" />
        <button type="button" className="dshcn-attn-btn" data-variant="danger" disabled={sending} onClick={() => { input.onApproval('rejected') }}>{copy.reject}</button>
        <button
          type="button"
          className="dshcn-attn-btn"
          data-variant="primary"
          disabled={sending}
          onClick={() => { input.onApproval('allowed-once') }}
        >
          {sending ? copy.sending : copy.allow}
        </button>
      </>
    )
  }
  if (item.kind === 'dispatch') {
    return (
      <>
        <button type="button" className="dshcn-attn-btn dshcn-attn-ghost" onClick={input.onOpenPanel}>{copy.openPanel}</button>
        <span className="dshcn-attn-fill" />
        <button type="button" className="dshcn-attn-btn" disabled={sending} onClick={() => { input.setConfirmAdopt(false); input.onDispatch('cancel') }}>{copy.cancel}</button>
        <button
          type="button"
          className="dshcn-attn-btn"
          data-variant="primary"
          disabled={sending}
          onClick={() => {
            if (!input.confirmAdopt) { input.setConfirmAdopt(true); return }
            input.setConfirmAdopt(false)
            input.onDispatch('adopt')
          }}
        >
          {sending ? copy.sending : input.confirmAdopt ? copy.adoptConfirm : copy.adopt}
        </button>
      </>
    )
  }
  const views = input.views
  const last = input.safePage >= views.length - 1
  return (
    <>
      <button type="button" className="dshcn-attn-btn dshcn-attn-ghost" disabled={sending} onClick={input.onSkip}>{copy.skip}</button>
      {item.sessionId === undefined ? null : <button type="button" className="dshcn-attn-btn dshcn-attn-ghost dshcn-attn-b-main" disabled={sending} onClick={input.onOpenMain}>{copy.openMain}</button>}
      <span className="dshcn-attn-fill" />
      <button type="button" className="dshcn-attn-btn" disabled={sending || input.safePage <= 0} onClick={() => { input.onPageChange(Math.max(0, input.safePage - 1)) }}>{copy.prev}</button>
      {last ? (
        <button type="button" className="dshcn-attn-btn" data-variant="primary" disabled={sending} onClick={() => {
          const missing = views.findIndex(view => !(input.drafts[view.id]?.skipped || (input.drafts[view.id]?.selected.length ?? 0) > 0 || (input.drafts[view.id]?.custom.trim() ?? '') !== ''))
          if (missing >= 0) {
            input.setLocalError(copy.missing(views.filter(view => !(input.drafts[view.id]?.skipped || (input.drafts[view.id]?.selected.length ?? 0) > 0 || (input.drafts[view.id]?.custom.trim() ?? '') !== '')).length))
            input.onPageChange(missing)
            return
          }
          input.onQuestion(buildAnswerPayload(views, input.drafts))
        }}>{copy.submit}</button>
      ) : (
        <button type="button" className="dshcn-attn-btn" data-variant="primary" disabled={sending} onClick={() => { input.onPageChange(input.safePage + 1) }}>{copy.next}</button>
      )}
    </>
  )
}
