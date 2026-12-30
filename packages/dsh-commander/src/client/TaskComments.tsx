/**
 * 任务卡评论区（看板卡内 / 归档卡内共用）。
 *
 * - 详情按需拉取：GET /commander/tasks/:id 的 detail.comments（看板快照 / task.updated 的任务行不含 comments）。
 * - 打开时滚到最新；最近 8 个讨论串默认可见，更早的按次再载入 8 串（不拆散串）。
 * - 发送：本地 pending 行 → 成功后用 commentId 落一条本地评论并重拉 detail 校准；不关闭评论区。
 * - SSE：task.updatedAt 变化 → 150ms 防抖 → 重拉 detail；在底部且新消息属于最后一串 → 自动滚到可见并高亮，
 *   否则只浮「N 条新回复」pill，不抢滚动位置。
 * - 长评论：超过 5 行才给「展开全文」；是否折叠由渲染后的 scrollHeight 判断。
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import type { TaskCommentResult, TaskCommentView, TaskDetailView, WriteResult } from './types'
import { formatRound, roundNumber } from './locales'
import { statusLabelKey } from './board'
import {
  COMMENT_CLAMP_LINES, COMMENT_HIGHLIGHT_MS, COMMENT_NEAR_BOTTOM_PX, COMMENT_REFRESH_DEBOUNCE_MS,
  COMMENT_THREAD_STEP, COMMENT_THREAD_WINDOW, commentThreadsOf, commentWindow, formatCommentFullTime, formatCommentTime, sortComments,
} from './comment-history'

export type CommentTrayTranslate = (key: string, vars?: Record<string, string | number>) => string

export interface CommentTrayProps {
  taskId: string
  taskStatus?: string | undefined
  taskRound?: number | undefined
  /** 任务行 updatedAt（SSE task.updated / 快照 rev 更新时变化）→ 评论区打开时重拉 detail。 */
  taskUpdatedAt?: number | undefined
  open: boolean
  t: CommentTrayTranslate
  getDetail: (taskId: string) => Promise<WriteResult<TaskDetailView>>
  postComment: (taskId: string, text: string) => Promise<WriteResult<TaskCommentResult>>
  /** 关闭（收起 / 取消 / Esc）。父组件负责把 open 置 false；输入草稿/已加载 comments 留在本组件内。 */
  onClose: () => void
  /** 现有 gate toast / archive notice 回调。 */
  onToast?: (message: string) => void
  /** 发送成功后回调（看板用它 refreshDrawer）。 */
  onSaved?: (taskId: string) => void
}

type CommentPhase = 'idle' | 'loading' | 'ready' | 'error'
type LoadMode = 'initial' | 'retry' | 'open-refresh' | 'sse'
type ScrollIntent = { type: 'bottom' } | { type: 'new'; id: string }

interface PendingComment {
  text: string
  at: number
}

const PENDING_ID = '__pending_comment__'

const ICON_COMMON = {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
} as const

function UserGlyph(): ReactNode {
  return <svg {...ICON_COMMON}><circle cx="12" cy="8" r="3.2" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0" /></svg>
}
function CommanderGlyph(): ReactNode {
  return <svg {...ICON_COMMON}><circle cx="12" cy="12" r="4.4" /><ellipse cx="12" cy="12" rx="9" ry="3.3" transform="rotate(-28 12 12)" /><circle cx="20" cy="7" r="1.1" fill="currentColor" stroke="none" /></svg>
}
function ChevronUpGlyph(): ReactNode {
  return <svg {...ICON_COMMON} aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
}
function ArrowDownGlyph(): ReactNode {
  return <svg {...ICON_COMMON} aria-hidden="true"><path d="M12 4.5v15" /><path d="m6.5 14 5.5 5.5 5.5-5.5" /></svg>
}
function ArrowUpGlyph(): ReactNode {
  return <svg {...ICON_COMMON} aria-hidden="true"><path d="M12 19.5v-15" /><path d="m6.5 10 5.5-5.5 5.5 5.5" /></svg>
}
function AlertGlyph(): ReactNode {
  return <svg {...ICON_COMMON} aria-hidden="true"><path d="M12 3.8 21 20H3z" /><path d="M12 9v5" /><circle cx="12" cy="17" r=".6" fill="currentColor" stroke="none" /></svg>
}
function CheckGlyph(): ReactNode {
  return <svg {...ICON_COMMON} aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
}

function safeTextLength(value: string): number {
  return Array.from(value).length
}

/**
 * 评论区。open=false 时返回 null，但组件保持挂载（同一 task 的同一个实例），
 * 所以收起再打开时草稿、已加载的评论还在；只有发送成功才清空草稿。
 */
export function CommentTray({
  taskId, taskStatus, taskRound, taskUpdatedAt, open, t, getDetail, postComment, onClose, onToast, onSaved,
}: CommentTrayProps): ReactNode {
  const [phase, setPhase] = React.useState<CommentPhase>('idle')
  const [comments, setComments] = React.useState<TaskCommentView[]>([])
  const [errorMessage, setErrorMessage] = React.useState('')
  const [draft, setDraft] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [pending, setPending] = React.useState<PendingComment | null>(null)
  const [freshIds, setFreshIds] = React.useState<string[]>([])
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({})
  const [overflowIds, setOverflowIds] = React.useState<Record<string, boolean>>({})
  const [threadLimit, setThreadLimit] = React.useState(COMMENT_THREAD_WINDOW)
  const [unseenIds, setUnseenIds] = React.useState<string[]>([])

  const trayRef = React.useRef<HTMLDivElement | null>(null)
  const scrollRef = React.useRef<HTMLDivElement | null>(null)
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null)
  const openerRef = React.useRef<HTMLElement | null>(null)

  const phaseRef = React.useRef(phase)
  phaseRef.current = phase
  const commentsRef = React.useRef(comments)
  commentsRef.current = comments
  const taskUpdatedAtRef = React.useRef(taskUpdatedAt)
  taskUpdatedAtRef.current = taskUpdatedAt
  const taskRoundRef = React.useRef(taskRound)
  taskRoundRef.current = taskRound
  const taskStatusRef = React.useRef(taskStatus)
  taskStatusRef.current = taskStatus

  const mountedRef = React.useRef(true)
  const seqRef = React.useRef(0)
  const loadedOnceRef = React.useRef(false)
  const lastLoadedUpdatedAtRef = React.useRef<number | undefined>(undefined)
  const nearBottomRef = React.useRef(true)
  const scrollIntentRef = React.useRef<ScrollIntent | null>(null)
  const anchorScrollRef = React.useRef<number | null>(null)
  const highlightTimerRef = React.useRef<number | undefined>(undefined)

  React.useEffect(() => () => {
    mountedRef.current = false
    seqRef.current += 1
    if (highlightTimerRef.current !== undefined) window.clearTimeout(highlightTimerRef.current)
  }, [])

  const flashHighlight = (ids: readonly string[]): void => {
    if (ids.length === 0) return
    setFreshIds([...new Set(ids)])
    if (highlightTimerRef.current !== undefined) window.clearTimeout(highlightTimerRef.current)
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = undefined
      setFreshIds([])
    }, COMMENT_HIGHLIGHT_MS)
  }

  /** 只把「从未标记过 overflow」的 id 加入；重复测量不会再触发渲染。 */
  const measureOverflow = (): void => {
    const root = trayRef.current
    if (root === null) return
    const found: Record<string, boolean> = {}
    for (const node of root.querySelectorAll('.dshc-ct-text[data-clamp="true"]')) {
      const holder = node.closest('[data-comment-id]')
      const id = holder?.getAttribute('data-comment-id')
      if (id === undefined || id === null || id === '' || id === PENDING_ID) continue
      if (node.scrollHeight > node.clientHeight + 1) found[id] = true
    }
    if (Object.keys(found).length === 0) return
    setOverflowIds(prev => {
      let changed = false
      const next = { ...prev }
      for (const id of Object.keys(found)) if (next[id] !== true) { next[id] = true; changed = true }
      return changed ? next : prev
    })
  }

  const load = async (mode: LoadMode): Promise<void> => {
    const seq = ++seqRef.current
    if (mode === 'initial' || mode === 'retry') { setPhase('loading'); setErrorMessage('') }
    let next: TaskCommentView[] | null = null
    let failure = ''
    try {
      const result = await getDetail(taskId)
      if (result.ok) next = sortComments(result.data.comments ?? [])
      else failure = result.failure.message
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error)
    }
    if (seq !== seqRef.current || !mountedRef.current) return
    if (next === null) {
      // 首次/重试失败 → error 态；已有列表时的后台刷新失败保持列表，不打断阅读。
      if (phaseRef.current !== 'ready' || commentsRef.current.length === 0) {
        phaseRef.current = 'error'
        setPhase('error')
        setErrorMessage(failure === '' ? t('board.comment.loadFailed') : failure)
      }
      return
    }
    const previous = commentsRef.current
    const previousIds = new Set(previous.map(comment => comment.id))
    const firstSuccess = !loadedOnceRef.current
    const freshOnes = (firstSuccess || mode === 'initial' || mode === 'retry')
      ? []
      : next.filter(comment => !previousIds.has(comment.id))
    loadedOnceRef.current = true
    lastLoadedUpdatedAtRef.current = taskUpdatedAtRef.current
    phaseRef.current = 'ready'
    commentsRef.current = next
    setPhase('ready')
    setErrorMessage('')
    setComments(next)

    if (mode === 'initial' || mode === 'retry' || firstSuccess) {
      nearBottomRef.current = true
      scrollIntentRef.current = { type: 'bottom' }
    } else if (mode === 'open-refresh') {
      nearBottomRef.current = true
      scrollIntentRef.current = { type: 'bottom' }
      if (freshOnes.length > 0) flashHighlight(freshOnes.map(comment => comment.id))
    } else if (freshOnes.length > 0) {
      const threads = commentThreadsOf(next)
      const last = threads[threads.length - 1]
      const inLastThread = last !== undefined && freshOnes.every(comment => comment.id === last.root.id || last.replies.some(reply => reply.id === comment.id))
      if (nearBottomRef.current && inLastThread) {
        nearBottomRef.current = true
        scrollIntentRef.current = { type: 'bottom' }
        flashHighlight(freshOnes.map(comment => comment.id))
      } else {
        // 不在底部，或新回复挂到了较早的讨论串：只浮 pill，保持 scrollTop。
        setUnseenIds(current => [...new Set([...current, ...freshOnes.map(comment => comment.id)])])
      }
    }
  }

  // ---- open：焦点 / 滚到可见 / 关闭后还焦点；重开时保留草稿与已加载评论 ----
  const wasOpenRef = React.useRef(false)
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = typeof document === 'undefined' ? null : document.activeElement
      if (active instanceof HTMLElement && trayRef.current !== null && !trayRef.current.contains(active)) openerRef.current = active
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
      if (!coarse) {
        const node = textareaRef.current
        if (node !== null) {
          node.focus({ preventScroll: true })
          try { node.setSelectionRange(node.value.length, node.value.length) } catch { /* 某些环境不支持 */ }
        }
      }
      const tray = trayRef.current
      if (tray !== null && typeof tray.scrollIntoView === 'function') tray.scrollIntoView({ block: 'nearest' })
    } else if (!open && wasOpenRef.current) {
      setExpanded({})
      setOverflowIds({})
      setThreadLimit(COMMENT_THREAD_WINDOW)
      setUnseenIds([])
      const opener = openerRef.current
      if (opener !== null && opener.isConnected) {
        window.setTimeout(() => { if (opener.isConnected) opener.focus() }, 0)
      }
    }
    wasOpenRef.current = open
  }, [open])

  // ---- 首次打开 / 重开时 updatedAt 有变 / 打开期间 updatedAt 变化（SSE）→ 拉 detail ----
  const sawOpenRef = React.useRef(false)
  React.useEffect(() => {
    if (!open) { sawOpenRef.current = false; return undefined }
    if (phaseRef.current === 'idle') {
      sawOpenRef.current = true
      void load('initial')
      return undefined
    }
    if (lastLoadedUpdatedAtRef.current === taskUpdatedAt) { sawOpenRef.current = true; return undefined }
    const mode: LoadMode = sawOpenRef.current ? 'sse' : 'open-refresh'
    sawOpenRef.current = true
    const timer = window.setTimeout(() => { void load(mode) }, mode === 'sse' ? COMMENT_REFRESH_DEBOUNCE_MS : 0)
    return () => { window.clearTimeout(timer) }
    // load 是渲染期函数：只需响应 open / updatedAt 的变化，其它依赖由 ref 读取最新值。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskUpdatedAt])

  // ---- 布局副作用：滚动意图 → 列表滚动 / 新回复定位 / 「更早」锚点 / 折叠溢出测量 ----
  const previousOpenRenderRef = React.useRef(open)
  const justOpened = open && !previousOpenRenderRef.current
  previousOpenRenderRef.current = open
  React.useLayoutEffect(() => {
    if (!open) return
    const node = scrollRef.current
    if (node !== null) {
      // 重新打开时已加载过评论（不需要等 detail）也要直接滚到最新。
      if (justOpened) { node.scrollTop = node.scrollHeight; nearBottomRef.current = true }
      const intent = scrollIntentRef.current
      scrollIntentRef.current = null
      if (intent !== null && intent.type === 'bottom') {
        node.scrollTop = node.scrollHeight
        nearBottomRef.current = true
      } else if (intent !== null && intent.type === 'new') {
        const target = node.querySelector(`[data-comment-id="${intent.id.replace(/["\\]/gu, '')}"]`)
        if (target instanceof HTMLElement) {
          if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest' })
          target.focus({ preventScroll: true })
        }
        nearBottomRef.current = node.scrollHeight - node.scrollTop - node.clientHeight <= COMMENT_NEAR_BOTTOM_PX
      }
      const anchor = anchorScrollRef.current
      anchorScrollRef.current = null
      if (anchor !== null) node.scrollTop += node.scrollHeight - anchor
    }
    measureOverflow()
  })

  const handleScroll = (event: React.UIEvent<HTMLDivElement>): void => {
    const node = event.currentTarget
    nearBottomRef.current = node.scrollHeight - node.scrollTop - node.clientHeight <= COMMENT_NEAR_BOTTOM_PX
  }

  const toggleExpand = (id: string): void => {
    setExpanded(prev => {
      const next = { ...prev }
      if (next[id] === true) delete next[id]
      else next[id] = true
      return next
    })
  }

  const loadOlder = (): void => {
    anchorScrollRef.current = scrollRef.current?.scrollHeight ?? null
    setThreadLimit(limit => limit + COMMENT_THREAD_STEP)
  }

  const jumpToNew = (): void => {
    if (unseenIds.length === 0) return
    const first = unseenIds[0] as string
    scrollIntentRef.current = { type: 'new', id: first }
    // 新回复可能挂在被「最近 8 串」窗口藏起来的旧讨论串下：先把窗口撑到全量，
    // 否则点击 pill 找不到 DOM 节点，用户会看到「什么都没发生」。
    setThreadLimit(limit => Math.max(limit, commentThreadsOf(commentsRef.current).length))
    flashHighlight(unseenIds)
    setUnseenIds([])
  }

  const closeAndToast = (): void => {
    onClose()
    onToast?.(t('board.comment.cancelledToast'))
  }

  const submit = async (): Promise<void> => {
    const text = draft.trim()
    if (submitting || text === '' || safeTextLength(draft) > 4000) return
    setSubmitting(true)
    setPending({ text, at: Date.now() })
    nearBottomRef.current = true
    scrollIntentRef.current = { type: 'bottom' }
    let result: WriteResult<TaskCommentResult> | null = null
    try {
      result = await postComment(taskId, text)
    } catch {
      result = null
    }
    if (!mountedRef.current) return
    if (result === null || !result.ok) {
      setSubmitting(false)
      setPending(null)
      onToast?.(result !== null && !result.ok ? (result.failure.message || t('board.comment.failed')) : t('board.comment.failed'))
      return
    }
    const data = result.data
    const now = Date.now()
    const local: TaskCommentView = {
      id: data.commentId,
      author: 'user',
      text,
      at: now,
      round: taskRoundRef.current ?? 1,
      requestId: '',
      ...(taskStatusRef.current === undefined ? {} : { status: taskStatusRef.current }),
      ...(data.notified ? { notifiedAt: now } : {}),
    }
    const previous = commentsRef.current
    const next = previous.some(comment => comment.id === local.id) ? previous : sortComments([...previous, local])
    // 让 in-flight 的旧 detail 响应失效（它们可能还没有这条评论）。
    seqRef.current += 1
    commentsRef.current = next
    setComments(next)
    setDraft('')
    setPending(null)
    setSubmitting(false)
    loadedOnceRef.current = true
    if (phaseRef.current !== 'ready') { phaseRef.current = 'ready'; setPhase('ready'); setErrorMessage('') }
    nearBottomRef.current = true
    scrollIntentRef.current = { type: 'bottom' }
    flashHighlight([local.id])
    onSaved?.(taskId)
    onToast?.(data.notified ? t('board.comment.saved') : t('board.comment.savedNotNotified'))
    window.setTimeout(() => { textareaRef.current?.focus({ preventScroll: true }) }, 0)
    // 用详情里的权威 comments 校准刚落的本地评论（at/notifiedAt 等）。
    void load('sse')
  }

  if (!open) return null

  const now = Date.now()
  const threads = commentThreadsOf(comments)
  const { visible, hidden } = commentWindow(threads, threadLimit)
  const count = comments.length
  const countLabel = t('board.comment.countAria', { n: count })
  const hasPending = pending !== null
  const length = draft.length
  const over = length > 4000
  const canSubmit = !submitting && !over && draft.trim() !== ''
  const showList = phase === 'ready' || hasPending
  const showLoading = phase === 'loading' && !hasPending
  const showError = phase === 'error' && !hasPending
  const showEmpty = phase === 'ready' && !hasPending && comments.length === 0

  const renderMessage = (comment: TaskCommentView, reply: boolean, isPending: boolean): ReactNode => {
    const author = comment.author === 'commander' ? 'commander' : 'user'
    const fresh = freshIds.includes(comment.id)
    const expandedThis = expanded[comment.id] === true
    const clamped = !expandedThis
    const canExpand = overflowIds[comment.id] === true
    const statusChanged = typeof comment.status === 'string' && comment.status !== '' && taskStatus !== undefined && comment.status !== taskStatus
    const statusText = statusChanged ? t(statusLabelKey(comment.status)) : ''
    const roundValid = roundNumber(comment.round) !== '—'
    const visibleTime = formatCommentTime(comment.at, now)
    const fullTime = formatCommentFullTime(comment.at)
    const timeIso = (() => {
      if (fullTime === '') return ''
      const date = new Date(comment.at)
      return Number.isFinite(date.getTime()) ? date.toISOString() : ''
    })()
    return (
      <div
        key={comment.id}
        className="dshc-ct-msg"
        data-author={author}
        data-comment-id={isPending ? PENDING_ID : comment.id}
        data-reply={reply ? 'true' : undefined}
        data-pending={isPending ? 'true' : undefined}
        data-fresh={fresh ? 'true' : undefined}
        tabIndex={-1}
      >
        <span className="dshc-ct-avatar" aria-hidden="true">{author === 'commander' ? <CommanderGlyph /> : <UserGlyph />}</span>
        <div className="dshc-ct-content">
          <div className="dshc-ct-meta">
            <span className="dshc-ct-who">{author === 'commander' ? t('board.drawer.actor.commander') : t('board.comment.authorYou')}</span>
            {!isPending && roundValid ? <span className="dshc-ct-ctx">{formatRound(t, comment.round)}</span> : null}
            {!isPending && statusChanged ? (
              <span className="dshc-ct-was" title={t('board.comment.atStatusTitle', { status: statusText })}>{t('board.comment.atStatus', { status: statusText })}</span>
            ) : null}
            {isPending ? (
              <span className="dshc-ct-pending-tag" role="status">{t('board.comment.pending')}</span>
            ) : visibleTime !== '' && fullTime !== '' ? (
              <time
                className="dshc-ct-time"
                dateTime={timeIso}
                title={fullTime}
                aria-label={t('board.comment.timeAria', { time: fullTime })}
              >{visibleTime}</time>
            ) : null}
          </div>
          <p className="dshc-ct-text" data-clamp={clamped ? 'true' : undefined}>{comment.text}</p>
          {!isPending && canExpand ? (
            <button
              type="button"
              className="dshc-ct-expand"
              data-action="comment-expand"
              data-comment-id={comment.id}
              aria-expanded={expandedThis}
              onClick={() => { toggleExpand(comment.id) }}
            >{expandedThis ? t('board.comment.showLess') : t('board.comment.expand')}</button>
          ) : null}
          {!isPending && author === 'user' && comment.notifiedAt === undefined ? (
            <div className="dshc-ct-delivery" data-tone="warn" title={t('board.comment.notNotifiedTitle')}>
              <AlertGlyph /><span>{t('board.comment.notNotified')}</span>
            </div>
          ) : null}
          {!isPending && author === 'user' && fresh && comment.notifiedAt !== undefined ? (
            <div className="dshc-ct-delivery" data-tone="ok"><CheckGlyph /><span>{t('board.comment.notified')}</span></div>
          ) : null}
        </div>
      </div>
    )
  }

  const pendingComment: TaskCommentView | null = pending === null ? null : {
    id: PENDING_ID, author: 'user', text: pending.text, at: pending.at, round: taskRound ?? 1,
    requestId: '', ...(taskStatus === undefined ? {} : { status: taskStatus }),
  }

  return (
    <div
      ref={trayRef}
      className="dshc-board-comment dshc-ct-tray"
      data-role="comment-composer"
      data-task-id={taskId}
      data-comment-phase={phase}
      data-comment-open="true"
      role="region"
      aria-label={phase === 'ready' ? t('board.comment.trayAria', { n: count }) : t('board.comment.title')}
      onClick={event => { event.stopPropagation() }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || submitting) return
        event.preventDefault()
        event.stopPropagation()
        closeAndToast()
      }}
    >
      <div className="dshc-ct-head">
        <span className="dshc-ct-title">
          <span>{t('board.comment.title')}</span>
          {phase === 'ready' && count > 0 ? (
            <span className="dshc-ct-count" title={countLabel} aria-label={countLabel}>{count}</span>
          ) : null}
        </span>
        <button
          type="button"
          className="dshc-ct-collapse"
          data-action="comment-collapse"
          aria-label={t('board.comment.collapse')}
          title={t('board.comment.collapse')}
          disabled={submitting}
          onClick={onClose}
        ><ChevronUpGlyph /></button>
      </div>

      {showLoading ? (
        <div className="dshc-ct-history dshc-ct-history--state">
          <div className="dshc-ct-state dshc-ct-loading" role="status">
            <span className="dshc-ct-spinner" aria-hidden="true" />
            <span>{t('board.comment.loading')}</span>
          </div>
        </div>
      ) : null}

      {showError ? (
        <div className="dshc-ct-history dshc-ct-history--state">
          <div className="dshc-ct-state dshc-ct-error" role="alert">
            <span className="dshc-ct-errtext"><AlertGlyph /><span>{t('board.comment.loadFailed')}</span></span>
            <button
              type="button"
              className="dshc-ct-retry"
              data-action="comment-retry"
              onClick={() => { void load('retry') }}
            >{t('board.comment.retry')}</button>
          </div>
        </div>
      ) : null}

      {showEmpty ? (
        <div className="dshc-ct-history dshc-ct-history--state">
          <div className="dshc-ct-state dshc-ct-empty">{t('board.comment.empty')}</div>
        </div>
      ) : null}

      {showList ? (
        <div className="dshc-ct-history" data-role="comment-history">
          {hidden > 0 ? (
            <div className="dshc-ct-more-row">
              <button
                type="button"
                className="dshc-ct-more"
                data-action="comment-older"
                aria-label={t('board.comment.olderAria', { n: hidden })}
                onClick={loadOlder}
              ><ArrowUpGlyph /><span>{t('board.comment.older', { n: hidden })}</span></button>
            </div>
          ) : null}
          <div
            ref={scrollRef}
            className="dshc-ct-scroll"
            data-role="comment-scroll"
            tabIndex={0}
            role="group"
            aria-label={t('board.comment.historyAria')}
            onScroll={handleScroll}
          >
            <ol className="dshc-ct-list" aria-label={t('board.comment.historyAria')}>
              {visible.map(thread => (
                <li className="dshc-ct-thread" key={thread.root.id} data-root-id={thread.root.id}>
                  {renderMessage(thread.root, false, false)}
                  {thread.replies.length === 0 ? null : (
                    <div className="dshc-ct-replies" role="group" aria-label={t('board.comment.repliesAria')}>
                      {thread.replies.map(reply => renderMessage(reply, true, false))}
                    </div>
                  )}
                </li>
              ))}
              {pendingComment === null ? null : (
                <li className="dshc-ct-thread dshc-ct-thread--pending" key={PENDING_ID}>
                  {renderMessage(pendingComment, false, true)}
                </li>
              )}
            </ol>
          </div>
          {unseenIds.length > 0 ? (
            <button
              type="button"
              className="dshc-ct-new"
              data-action="comment-new-replies"
              aria-label={t('board.comment.jumpNew', { n: unseenIds.length })}
              onClick={jumpToNew}
            ><ArrowDownGlyph /><span>{unseenIds.length === 1 ? t('board.comment.newReplyOne') : t('board.comment.newReplies', { n: unseenIds.length })}</span></button>
          ) : null}
          <span className="dshc-ct-sr" role="status" aria-live="polite" aria-atomic="true">
            {unseenIds.length === 0 ? '' : (unseenIds.length === 1 ? t('board.comment.newReplyOne') : t('board.comment.newReplies', { n: unseenIds.length }))}
          </span>
        </div>
      ) : null}

      <div className="dshc-ct-compose">
        <textarea
          ref={textareaRef}
          className="dshc-board-comment-input"
          data-role="comment-input"
          value={draft}
          maxLength={4000}
          disabled={submitting}
          placeholder={t('board.comment.placeholder')}
          aria-label={t('board.comment.inputAria')}
          onChange={event => { setDraft(event.target.value) }}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey) return
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
            event.preventDefault()
            if (draft.trim() !== '' && !submitting && !over) void submit()
          }}
        />
        <div className="dshc-board-comment-meta">
          <span className="dshc-board-comment-count" data-over={over ? 'true' : 'false'}>{length}/4000</span>
        </div>
        <div className="dshc-board-comment-actions">
          <button
            type="button"
            className="dshc-button"
            data-variant="primary"
            data-size="sm"
            data-action="comment-submit"
            disabled={!canSubmit}
            onClick={() => { void submit() }}
          >{submitting ? t('board.comment.submitting') : t('board.comment.submit')}</button>
          <button
            type="button"
            className="dshc-button"
            data-variant="ghost"
            data-size="sm"
            data-action="comment-cancel"
            disabled={submitting}
            onClick={closeAndToast}
          >{t('board.comment.cancel')}</button>
        </div>
      </div>
    </div>
  )
}
