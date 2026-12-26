// 原生壳窗口页：球 ↔ 面板两态，面板内含「对话 / 看板」两个视图与条件接管的审批卡。
// 看板直接复用 DSH 页内的 BoardPage（五列泳道/拖拽/抽屉），对话复用 commander store。
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { BubbleApp } from './BubbleApp'
import { createCommanderStore, connectionLabel } from './store'
import { deriveBallBadge } from './approval'
import { getShellBridge, shellBoot } from './shell-bridge'
import { reconcileAttention, startNativeAttentionSync } from './native-attention'
import type { NativeAttentionSyncHandle } from './native-attention'
import { showsPanel } from './window-role'
import { BoardPage } from './BoardPage'
import { OrbActivity } from './OrbActivity'
import { resolveOrbActivity } from './orb-activity'
import { requestBoardColumnFocus } from './board-nav'
import { CommanderSettingsSection } from './SettingsSection'
import { createTranslate } from './locales'
import { WindowMarkdown } from './window-markdown'
import { WindowImageGallery } from './window-image'
import { DispatchConfirmCard } from './DispatchCard'
import { ApprovalFloatCard } from './ApprovalFloat'
import { QuestionCard } from './QuestionCard'
import { interpretCommanderMessage, parseMetadata } from './system-message'
import type { ApprovalPendingLike, PendingApprovalItem } from './approval'
import type { PendingQuestionItem, PendingQuestionLike, QuestionAnswerPayload } from './questions'
import { buildDispatchActionMessage, decisionIdOf } from './dispatch'
import { openSessionWithFallback } from './open-session'
import type { DispatchActionKind, DispatchTarget } from './dispatch'

const COPY = {
  zh: {
    title: '指挥官',
    bound: '已绑定',
    unbound: '未绑定指挥官会话',
    unboundHint: '先在 DSH 设置里绑定指挥官会话；绑定后这里就能直接下命令。',
    placeholder: '给指挥官下命令…',
    send: '发送',
    sending: '发送中…',
    empty: '还没有消息。说一句话，指挥官会判断派发到哪个工作区。',
    collapse: '收起',
    busy: '回合进行中',
    idle: '空闲',
    pending: '待处理',
    chat: '对话',
    board: '看板',
    back: '返回',
    allowOnce: '允许一次',
    reject: '拒绝',
    approval: '需要审批',
    thinking: '指挥官正在思考…',
    readonlyHint: '请在 DSH 中处理（两边同时可见，操作以 DSH 为准）',
    openTimeout: '主窗口未响应，已在壳内打开',
    openUnavailable: '主窗口通道不可用，已在壳内打开',
    openFailed: '无法打开会话，请稍后再试',
    sessionGone: '会话已不存在或已结束，无法打开',
    pendingGone: '该待处理已结束或已处理，无法打开',
    openShellFailed: '无法打开会话，请确认会话仍存在后重试',
  },
  en: {
    title: 'Commander',
    bound: 'Bound',
    unbound: 'No commander session',
    unboundHint: 'Bind a commander session in DSH settings first; then you can command it from here.',
    placeholder: 'Command the commander…',
    send: 'Send',
    sending: 'Sending…',
    empty: 'No messages yet. Say something and the commander will pick a workspace.',
    collapse: 'Collapse',
    busy: 'Turn running',
    idle: 'Idle',
    pending: 'pending',
    chat: 'Chat',
    board: 'Board',
    back: 'Back',
    allowOnce: 'Allow once',
    reject: 'Reject',
    approval: 'Approval needed',
    thinking: 'Commander is thinking…',
    readonlyHint: 'Handle this in DSH (visible in both places; answer in DSH)',
    openTimeout: 'Main window did not respond; opened in the shell',
    openUnavailable: 'Main window channel unavailable; opened in the shell',
    openFailed: 'Could not open the session; try again',
    sessionGone: 'The session no longer exists or has ended',
    pendingGone: 'This item is no longer pending',
    openShellFailed: 'Could not open the session; check that it still exists',
  },
} as const

type Copy = (typeof COPY)['zh'] | (typeof COPY)['en']

/** 窗口入口：带 `session` 参数时是只读会话窗口，否则是悬浮球/面板。 */
export function WindowApp() {
  const boot = useMemo(() => shellBoot(), [])
  if (boot.role === 'bubble') return <BubbleApp />
  if (boot.session !== '') return <SessionTranscriptApp sessionId={boot.session} />
  return <FloatingApp boot={boot} />
}

interface ApprovalView {
  id: string
  toolName: string
  reason: string
  at: number
  canAnswer?: boolean
  sessionId?: string
  workspaceId?: string
}

interface QuestionOptionView {
  label: string
  description?: string
}

interface QuestionItemView {
  id: string
  question: string
  header?: string
  detail?: string
  options: QuestionOptionView[]
  multiSelect: boolean
}

interface QuestionBatchView {
  id: string
  questions: QuestionItemView[]
  at: number
  canAnswer?: boolean
  sessionId?: string
  workspaceId?: string
}

/** 原生壳窗口根组件；`role` 决定本窗口是常驻球还是面板。 */
function FloatingApp({ boot }: { boot: ReturnType<typeof shellBoot> }) {
  const bridge = useMemo(() => getShellBridge(), [])
  const copy: Copy = COPY[bridge.locale]
  // 壳内无 DSH locale 服务：本地字典 + zh 回退 + 自插值（否则「第 {round} 轮」会漏进壳）。
  const t = useMemo(() => createTranslate(bridge.locale), [bridge.locale])
  const [store] = useState(() => createCommanderStore({ baseUrl: '', clientRole: 'window' }))
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const role = boot.role
  const [expanded, setExpanded] = useState(() => boot.panel === true)
  const [mode, setMode] = useState<'chat' | 'board'>('chat')
  const [text, setText] = useState('')
  const [approvals, setApprovals] = useState<ApprovalView[]>([])
  const [questions, setQuestions] = useState<QuestionBatchView[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [openSessionError, setOpenSessionError] = useState<{ key: string; message: string } | null>(null)
  const openSessionFrom = async (sessionId: string | undefined, workspaceId: string | undefined, key: string): Promise<void> => {
    if (sessionId === undefined || sessionId === '') {
      setOpenSessionError({ key, message: copy.openFailed })
      return
    }
    setOpenSessionError(null)
    const result = await openSessionWithFallback(
      bridge,
      { sessionId, ...(workspaceId === undefined ? {} : { workspaceId }) },
      {
        timeout: copy.openTimeout,
        unavailable: copy.openUnavailable,
        failed: copy.openFailed,
        sessionGone: copy.sessionGone,
        pendingGone: copy.pendingGone,
        shellFailed: copy.openShellFailed,
      },
    )
    if (result.message !== null) setOpenSessionError({ key, message: result.message })
  }

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [dispatchSending, setDispatchSending] = useState(false)
  const [dispatchError, setDispatchError] = useState<string | null>(null)
  const [dispatchSent, setDispatchSent] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const pending = view.pendingDispatch
  const pendingKey = pending === null ? '' : decisionIdOf(pending)
  const todoCount = (pending !== null && !dispatchSent ? 1 : 0) + approvals.length + questions.length
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState(false)
  // DOM 指针悬停兜底：原生 hover watcher 失效时，pointerenter 仍能唤起输入框。
  const [pointerHover, setPointerHover] = useState(false)
  const hoverActive = hovered || pointerHover
  const [unread, setUnread] = useState(false)
  const drag = useRef<{ x: number; y: number; moved: boolean; toggle: boolean } | null>(null)
  const messagesEnd = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const attentionSync = useRef<NativeAttentionSyncHandle | null>(null)

  useEffect(() => {
    store.start()
    return () => store.dispose()
  }, [store])

  useEffect(() => bridge.onModeChange(setExpanded), [bridge])
  // 气泡计数 → 壳面板：Rust 已切到 board 并 show/focus，这里把窗口页 React 模式切过去并定位列。
  useEffect(() => bridge.onBoardOpen((column) => {
    setMode('board')
    setExpanded(true)
    requestBoardColumnFocus(column)
  }), [bridge])
  useEffect(() => bridge.onBallHover((value) => {
    setHovered(value)
    // 悬停时先对账一次原生审批/提问，避免首屏那次拉取失败后必须点开面板才看得到。
    if (value) attentionSync.current?.sync()
  }), [bridge])
  useEffect(() => bridge.onBallUnread(setUnread), [bridge])

  // ESC 全局收起：先关设置/抽屉，再收起面板（不依赖焦点在输入框）。
  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      if (settingsOpen) {
        event.preventDefault()
        setSettingsOpen(false)
        return
      }
      if (sheetOpen) {
        event.preventDefault()
        setSheetOpen(false)
        return
      }
      if (expanded) {
        event.preventDefault()
        collapse()
      }
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [expanded, settingsOpen, sheetOpen, bridge])

  // 失焦（点其他应用）时丢弃未完成的拖动，避免残留监听在下一次点击时误触发收起。
  useEffect(() => {
    const cancelDrag = (): void => {
      drag.current = null
      setDragging(false)
      window.removeEventListener('pointermove', onDragMove)
    }
    window.addEventListener('blur', cancelDrag)
    return () => window.removeEventListener('blur', cancelDrag)
  }, [])

  // 审批/提问：SSE 负责即时事件，startNativeAttentionSync 负责首屏漏拉与丢失事件的对账。
  useEffect(() => {
    if (!bridge.available) return undefined
    const handle = startNativeAttentionSync({
      apply: (data, startedAt) => {
        setApprovals(previous => reconcileAttention(
          previous,
          data.approvals as ApprovalView[],
          startedAt,
        ))
        setQuestions(previous => reconcileAttention(
          previous,
          data.questions as QuestionBatchView[],
          startedAt,
        ))
      },
    })
    attentionSync.current = handle
    return () => {
      handle.stop()
      attentionSync.current = null
    }
  }, [bridge.available])

  // 未打开时悬停浮球 = 想看/要输入：客户端也直接唤起快捷输入（原生 watcher 的主路径之外
  // 的兜底）。原生重复调用 show_quick_input 是幂等的。拖动中/已展开面板不触发。
  useEffect(() => {
    if (!hoverActive || expanded || dragging || !bridge.available) return undefined
    const timer = window.setTimeout(() => {
      void Promise.resolve(bridge.setQuickInput(true)).catch(() => {})
    }, 140)
    return () => window.clearTimeout(timer)
  }, [hoverActive, expanded, dragging, bridge])
  // 复用 store 的唯一 SSE：ball/panel 不再各开一条，避免 3 个窗口 ×2 条 SSE
  // 打满 WKWebView per-origin 连接池，导致提交 POST 永久排队。
  useEffect(() => {
    return store.onEvent((event, payload) => {
      if (event === 'commander.config') {
        void store.loadConfig()
        return
      }
      if (event === 'native.approval') {
        const next = payload as unknown as ApprovalView
        if (typeof next?.id !== 'string') return
        setApprovals(previous => [...previous.filter(item => item.id !== next.id), next])
        return
      }
      if (event === 'native.approval.resolved') {
        const id = typeof payload.id === 'string' ? payload.id : ''
        if (id !== '') setApprovals(previous => previous.filter(item => item.id !== id))
        return
      }
      if (event === 'native.question') {
        const next = payload as unknown as QuestionBatchView
        if (typeof next?.id !== 'string' || !Array.isArray(next.questions)) return
        setQuestions(previous => [...previous.filter(item => item.id !== next.id), next])
        return
      }
      if (event === 'native.question.resolved') {
        const id = typeof payload.id === 'string' ? payload.id : ''
        if (id !== '') setQuestions(previous => previous.filter(item => item.id !== id))
      }
    })
  }, [store])


  useEffect(() => {
    if (expanded && mode === 'chat') messagesEnd.current?.scrollIntoView({ block: 'end' })
  }, [expanded, mode, view.messages.length, view.busy])

  useEffect(() => {
    if (pendingKey === '') return
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [pendingKey])

  useEffect(() => {
    setDispatchSent(false)
    setDispatchError(null)
  }, [pendingKey])

  useEffect(() => {
    if (todoCount > 0) setSheetOpen(true)
    else setSheetOpen(false)
  }, [todoCount])

  // 球上不再展示「待验收」数字（仍保留 review 状态与看板/胶囊计数）。
  const badge = deriveBallBadge({
    hasPendingDispatch: view.pendingDispatch !== null,
    approvalCount: approvals.length,
    counts: view.counts,
    tasks: view.tasks,
  })
  const badgeCount = (badge?.count ?? 0) + questions.length
  const orbActivity = resolveOrbActivity({ config: view.config, counts: view.counts, tasks: view.tasks })
  const bound = view.binding !== null
  const sessionId = view.binding?.sessionId ?? ''
  const shortSession = sessionId.length > 14 ? `${sessionId.slice(0, 10)}…${sessionId.slice(-4)}` : sessionId

  const expand = (): void => {
    if (expanded) return
    setExpanded(true)
    void bridge.setMode('panel')
    // 球窗口只负责打开面板窗口，键盘焦点交给面板窗口自己。
    if (role === 'ball') return
    // 展开后把键盘焦点交给输入框，ESC/输入无需先点一下。
    setTimeout(() => inputRef.current?.focus(), 220)
  }
  const collapse = (): void => {
    if (!expanded) return
    setExpanded(false)
    setMode('chat')
    void bridge.setMode('ball')
  }

  const beginDrag = (event: ReactPointerEvent, toggleOnClick: boolean): void => {
    if (!bridge.available || event.button !== 0) return
    // 标了 data-no-drag 的头部按钮不参与拖动；球自身没有标记，所以球仍然可以拖。
    const target = event.target as Element | null
    if (target?.closest('[data-no-drag]') !== null && target?.closest('[data-no-drag]') !== undefined) return
    drag.current = { x: event.clientX, y: event.clientY, moved: false, toggle: toggleOnClick }
    setDragging(true)
    window.addEventListener('pointermove', onDragMove)
    window.addEventListener('pointerup', endDrag, { once: true })
  }
  const onDragMove = (event: PointerEvent): void => {
    const current = drag.current
    if (current === null || current.moved) return
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > 4) {
      current.moved = true
      void bridge.startDragging()
    }
  }
  const endDrag = (): void => {
    window.removeEventListener('pointermove', onDragMove)
    setDragging(false)
    const current = drag.current
    drag.current = null
    // 只有球点击才切换面板；面板头部点击/拖动只移动窗口，不收起。
    if (current !== null && !current.moved && current.toggle) {
      if (expanded) collapse()
      else expand()
    }
  }

  const submit = (): void => {
    const value = text.trim()
    if (value.length === 0 || view.sending) return
    setText('')
    void store.send(value)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  const runDispatchAction = (kind: DispatchActionKind, target?: DispatchTarget): void => {
    if (pending === null || dispatchSending) return
    const text = buildDispatchActionMessage(kind, pending, target)
    setDispatchSending(true)
    setDispatchError(null)
    void store.sendInjection('dispatch-confirm', text).then((result) => {
      setDispatchSending(false)
      if (!result.ok) {
        setDispatchError(result.failure.message)
        return
      }
      setDispatchSent(true)
    })
  }

  const submitQuestion = (id: string, payload: QuestionAnswerPayload): void => {
    setQuestions((previous) => previous.filter((item) => item.id !== id))
    void fetch(`/commander/native/question/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {})
  }

  const answer = (id: string, outcome: 'allowed-once' | 'rejected'): void => {
    setApprovals((previous) => previous.filter((item) => item.id !== id))
    void fetch(`/commander/native/approval/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome }),
    }).catch(() => {})
  }

  // 球窗口恒渲染球：面板打开时球仍然常驻，可再次点击收起（契约 §4）。
  const panelVisible = showsPanel(role, expanded)

  if (!panelVisible) {
    return (
      <button
        type="button"
        className={`dshcn-ball${dragging ? ' is-dragging' : ''}${hoverActive ? ' is-hover' : ''}${unread ? ' is-unread' : ''}`}
        data-bound={bound}
        data-busy={view.busy}
        data-conn={view.connection}
        title={badgeCount > 0 ? `${badgeCount} ${copy.pending}` : copy.title}
        onPointerDown={(event) => beginDrag(event, true)}
        onPointerEnter={() => setPointerHover(true)}
        onPointerLeave={() => setPointerHover(false)}
        onPointerCancel={() => setPointerHover(false)}
      >
        <span className="dshcn-orb-surface" aria-hidden="true">
          <span className="dshcn-core" />
          <span className="dshcn-rim" />
          <span className="dshcn-sonar dshcn-sonar-1" />
          <span className="dshcn-sonar dshcn-sonar-2" />
        </span>
        {orbActivity.enabled ? <OrbActivity taskIds={orbActivity.taskIds} /> : null}
        {badgeCount > 0 ? <span className="dshcn-badge">{badgeCount > 99 ? '99+' : badgeCount}</span> : null}
      </button>
    )
  }

  return (
    <section className="dshcn-panel" aria-label={copy.title}>
      <header className="dshcn-head" onPointerDown={(event) => beginDrag(event, false)}>
        <span className="dshcn-dot" data-phase={view.connection} />
        <div className="dshcn-title">
          {copy.title}
          <span className="dshcn-sub">
            {bound ? `${copy.bound} · ${shortSession}` : copy.unbound}
            {bridge.available ? '' : ' · IPC off'}
          </span>
        </div>
        <button
          type="button"
          className="dshcn-icon dshcn-mode"
          data-no-drag="true"
          onClick={() => setSettingsOpen(true)}
          title="设置"
        >
          设置
        </button>
        <button
          type="button"
          className="dshcn-icon dshcn-mode"
          data-no-drag="true"
          onClick={() => {
            const next = mode === 'chat' ? 'board' : 'chat'
            setMode(next)
            void bridge.setMode(next === 'board' ? 'board' : 'panel')
          }}
          title={mode === 'chat' ? copy.board : copy.chat}
        >
          {mode === 'chat' ? copy.board : copy.back}
        </button>
        <button type="button" className="dshcn-icon" data-no-drag="true" onClick={collapse} title={copy.collapse}>
          –
        </button>
      </header>

      {!bound ? <div className="dshcn-hint">{copy.unboundHint}</div> : null}

      {mode === 'board' ? (
        <div className="dshcn-board-wrap">
          <BoardPage
            store={store}
            t={t}
            closeBoard={() => { setMode('chat'); void bridge.setMode('panel') }}
            openSession={(sessionId) => { void bridge.openSessionWindow(sessionId) }}
          />
        </div>
      ) : (
        <>
          <div className="dshcn-messages">
            {view.messages.length === 0 ? <div className="dshcn-empty">{copy.empty}</div> : null}
            {view.messages.slice(-80).map((message) => {
              const interpreted = interpretCommanderMessage(message.role, message.text)
              if (interpreted.kind !== 'plain') {
                const meta = parseMetadata(interpreted.meta)
                return (
                  <article key={message.id} className="dshc-system-card" data-kind={interpreted.kind}>
                    <div className="dshc-system-card-head">
                      <span className="dshc-system-card-title">
                        {interpreted.kind === 'session-reply' ? t('system.sessionReply') : t('system.boardEdit')}
                      </span>
                      {meta.taskId === undefined ? null : <span className="dshc-system-card-meta">{`${t('system.task')} ${meta.taskId}`}</span>}
                      {meta.sessionId === undefined ? null : <span className="dshc-system-card-meta">{`${t('system.session')} ${meta.sessionId}`}</span>}
                    </div>
                    <div className="dshc-system-card-body">
                      {interpreted.kind === 'session-reply'
                        ? <WindowMarkdown text={interpreted.body} sessionId={sessionId} locale={bridge.locale} />
                        : interpreted.body}
                    </div>
                  </article>
                )
              }
              return (
                <article key={message.id} className={`dshcn-msg dshcn-msg-${message.role}`} data-pending={message.pending === true}>
                  {message.role === 'assistant'
                    ? <WindowMarkdown text={message.text} sessionId={sessionId} locale={bridge.locale} />
                    : <div className="dshcn-msg-text">{message.text}</div>}
                </article>
              )
            })}
            {view.busy ? (
              <div className="dshcn-typing" role="status" aria-label={copy.thinking}>
                <span className="dshcn-typing-dot" />
                <span className="dshcn-typing-dot" />
                <span className="dshcn-typing-dot" />
                <span>{copy.thinking}</span>
              </div>
            ) : null}
            <div ref={messagesEnd} />
          </div>

          {view.notice !== null ? <div className="dshcn-notice" data-kind={view.notice.kind}>{view.notice.text}</div> : null}

          <footer className="dshcn-compose">
            <textarea
              ref={inputRef}
              className="dshcn-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={copy.placeholder}
              rows={2}
              maxLength={8192}
            />
            <button type="button" className="dshcn-send" disabled={view.sending || text.trim().length === 0} onClick={submit}>
              {view.sending ? copy.sending : copy.send}
            </button>
          </footer>
          <div className="dshcn-foot">
            <span>{connectionLabel(view.connection)}</span>
            <span data-busy={view.busy}>{view.busy ? copy.busy : copy.idle}</span>
          </div>
        </>
      )}

      {todoCount > 0 && sheetOpen ? (
        <div className="dshc-sheet-layer">
          <div className="dshc-sheet-scrim" onClick={() => setSheetOpen(false)} />
          <section className="dshc-sheet" role="dialog" aria-modal="true" aria-label="待处理">
            <div className="dshc-sheet-grab" />
            <div className="dshc-sheet-head">
              <span className="dshc-sheet-title">
                待处理
                <span className="dshc-sheet-count">{todoCount}</span>
              </span>
              <span className="dshc-sheet-sub">派发确认 / 审批 / 提问</span>
            </div>
            <div className="dshc-sheet-body">
              {pending !== null && !dispatchSent ? (
                <DispatchConfirmCard
                  pending={pending}
                  state={view}
                  t={t}
                  now={now}
                  sending={dispatchSending}
                  actionSent={false}
                  error={dispatchError}
                  listSessions={store.listSessions}
                  compact
                  onAction={(kind, target) => runDispatchAction(kind, target)}
                />
              ) : null}
              {dispatchSent ? <div className="dshcn-notice">已发送确认，等待指挥官处理…</div> : null}
              {approvals.map((approval, index) => {
                const item: PendingApprovalItem = {
                  sessionId: approval.sessionId ?? '',
                  taskId: '',
                  approvalKey: approval.id,
                  approval: {
                    kind: 'approval',
                    toolName: approval.toolName,
                    reason: approval.reason,
                    answerable: approval.canAnswer !== false,
                    answer: async () => {},
                  } satisfies ApprovalPendingLike,
                }
                return (
                  <ApprovalFloatCard
                    key={approval.id}
                    item={item}
                    index={index}
                    total={approvals.length}
                    t={t}
                    taskTitle={approval.toolName}
                    sessionTitle=""
                    answering={false}
                    error={openSessionError?.key === approval.id ? openSessionError.message : null}
                    onAnswer={(outcome) => answer(approval.id, outcome)}
                    onOpenSession={() => { void openSessionFrom(approval.sessionId, approval.workspaceId, approval.id) }}
                    onPrev={() => {}}
                    onNext={() => {}}
                    showQueue={false}
                  />
                )
              })}
              {questions.map((batch, index) => {
                const item: PendingQuestionItem = {
                  sessionId: batch.sessionId ?? '',
                  commander: false,
                  questionKey: batch.id,
                  question: { questions: batch.questions } as unknown as PendingQuestionLike,
                }
                return (
                  <QuestionCard
                    key={batch.id}
                    item={item}
                    index={index}
                    total={questions.length}
                    t={t}
                    busy={false}
                    error={openSessionError?.key === batch.id ? openSessionError.message : null}
                    onAnswer={(payload) => submitQuestion(batch.id, payload)}
                    onDismiss={() => {}}
                    onOpenSession={() => { void openSessionFrom(batch.sessionId, batch.workspaceId, batch.id) }}
                    onPrev={() => {}}
                    onNext={() => {}}
                    showQueue={false}
                  />
                )
              })}
            </div>
          </section>
        </div>
      ) : null}
      {todoCount > 0 && !sheetOpen ? (
        <button type="button" className="dshcn-todo-fab" onClick={() => setSheetOpen(true)}>
          待处理 {todoCount}
        </button>
      ) : null}

      {settingsOpen ? (
        <div className="dshcn-settings-layer">
          <div className="dshcn-settings-head">
            <button type="button" className="dshcn-icon dshcn-settings-back" onClick={() => setSettingsOpen(false)}>
              返回
            </button>
            <span>设置</span>
          </div>
          <div className="dshcn-settings-body">
            <CommanderSettingsSection store={store} t={t} />
          </div>
        </div>
      ) : null}
    </section>
  )
}



interface TranscriptImage {
  attachmentId: string
  mediaType: string
  bytes: number
  width: number
  height: number
  name?: string
  url?: string
}

interface TranscriptMessage {
  role: 'user' | 'assistant'
  text: string
  at?: number
  images?: TranscriptImage[]
}

/** 会话窗是否仍应贴底：底部 24px 内算贴底；用户上滚后保持 false。 */
export function transcriptSticksToBottom(scrollHeight: number, scrollTop: number, clientHeight: number, threshold = 24): boolean {
  return scrollHeight - scrollTop - clientHeight <= threshold
}

/** 壳内只读会话窗口：显示该 session 的真实 user/assistant 文本。
 * 打开默认贴底；数据/渲染异步完成后再贴一次；用户主动上滚后不再强制拉回。 */
function SessionTranscriptApp({ sessionId }: { sessionId: string }) {
  const locale = useMemo(() => getShellBridge().locale, [])
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [messages, setMessages] = useState<TranscriptMessage[]>([])
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const stickRef = useRef(true)
  const [stick, setStick] = useState(true)

  const scrollToBottom = (): void => {
    const node = bodyRef.current
    if (node === null) return
    node.scrollTop = node.scrollHeight
  }

  useEffect(() => {
    stickRef.current = true
    setStick(true)
    let closed = false
    void fetch(`/commander/session-transcript?sessionId=${encodeURIComponent(sessionId)}&limit=200`)
      .then((response) => response.json())
      .then((data: unknown) => {
        if (closed) return
        const list = (data as { messages?: TranscriptMessage[] } | null)?.messages
        setMessages(Array.isArray(list) ? list : [])
        setPhase('ready')
      })
      .catch(() => { if (!closed) setPhase('error') })
    return () => { closed = true }
  }, [sessionId])

  // 首屏：渲染后再滚，异步 markdown/图片再补两次；只在仍贴底时执行。
  useLayoutEffect(() => {
    if (phase !== 'ready') return
    const timers = [0, 60, 240].map(delay => window.setTimeout(() => {
      if (stickRef.current) scrollToBottom()
    }, delay))
    return () => { for (const timer of timers) window.clearTimeout(timer) }
  }, [phase, messages.length, sessionId])

  useEffect(() => {
    const node = bodyRef.current
    if (node === null) return
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (stickRef.current) scrollToBottom()
    })
    observer?.observe(node)
    return () => { observer?.disconnect() }
  }, [])

  const onScroll = (): void => {
    const node = bodyRef.current
    if (node === null) return
    const next = transcriptSticksToBottom(node.scrollHeight, node.scrollTop, node.clientHeight)
    stickRef.current = next
    setStick(previous => previous === next ? previous : next)
  }

  return (
    <div className="dshcn-transcript">
      <header className="dshcn-transcript-head">
        <span>会话</span>
        <span className="dshcn-transcript-id">{sessionId}</span>
      </header>
      <div className="dshcn-transcript-body" ref={bodyRef} onScroll={onScroll} data-stick={stick ? 'true' : 'false'}>
        {phase === 'loading' ? <div className="dshcn-empty">加载中…</div> : null}
        {phase === 'error' ? <div className="dshcn-empty">读取会话失败</div> : null}
        {phase === 'ready' && messages.length === 0 ? <div className="dshcn-empty">这个会话还没有消息。</div> : null}
        {messages.map((message, index) => (
          <article key={index} className={`dshcn-msg dshcn-msg-${message.role}`}>
            {message.images !== undefined && message.images.length > 0
              ? (
                <WindowImageGallery
                  images={message.images.flatMap(image => image.url === undefined
                    ? []
                    : [{ url: image.url, ...(image.name === undefined ? {} : { name: image.name }) }])}
                />
              )
              : null}
            {message.text === ''
              ? null
              : message.role === 'assistant'
                ? <WindowMarkdown text={message.text} sessionId={sessionId} locale={locale} />
                : <div className="dshcn-msg-text">{message.text}</div>}
          </article>
        ))}
      </div>
    </div>
  )
}
