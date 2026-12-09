/**
 * 原生壳的独立气泡窗（role=bubble）。
 *
 * 两种内容共用同一个 336×124 透明窗：
 *  - 状态气泡：working 展示 `commanderActivity`（工具 description / assistant 文本，缺省「正在思考」），
 *    文案最多 5 行；busy 结束显示「本轮完成」；
 *  - 快捷输入：球悬停 0.8s 后由 Rust 唤起，输入框可直接发消息。
 *
 * 规则（v0.6）：
 *  - 气泡内容常驻，文案切换靠两层文本（交叉淡化 / 先出后进），宽度与高度按测量值缓动；
 *  - 显隐统一 180ms 弹入 / 150ms 淡出，退场动画结束后才让 Rust 隐藏窗口；
 *  - 输入框优先：输入框打开时气泡先退场，两者不叠加；
 *  - 顶边锚定向下长；球贴屏幕下方时由 Rust 发 anchor=bottom，改底边锚定向上长。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createCommanderStore } from './store'
import { getShellBridge } from './shell-bridge'
import { openSessionWithFallback } from './open-session'
import {
  bubbleActivityText,
  bubbleContentWidth,
  bubblePhaseFor,
  bubblePillHeight,
  bubblePillWidth,
  bubbleRowsFromHeight,
  bubbleTextMotion,
  lastAssistantReply,
  quickBubbleHeight,
  stackSurfaceHeight,
  BUBBLE_LINE_HEIGHT,
} from './bubble'
import type { BubblePhase } from './bubble'
import type { CommanderStore } from './store'
import type { NativeShellBridge } from './shell-bridge'
import {
  ATTENTION_COPY, BubbleAttentionCard, BubbleAttentionPeek,
} from './BubbleAttention'
import {
  buildAttentionItems, type AttentionItem, type NativeApprovalView, type NativeQuestionView,
} from './attention'
import { buildDispatchActionMessage, type DispatchTarget } from './dispatch'
import {
  reconcileAttention,
  startNativeAttentionSync,
  type NativeAttentionSyncHandle,
} from './native-attention'
import { BoardCounts } from './BoardCounts'
import { boardColumnCounts } from './board'
import type { BoardColumnId } from './board'
import { createTranslate } from './locales'
import type { QuestionDraft } from './questions'

const ATTENTION_MS = 5_000

const ENTER_MS = 180
const EXIT_MS = 150
const HANDOFF_MS = 100
const SIZE_MS = 210
const EASE_SIZE = 'cubic-bezier(0.2, 0.9, 0.3, 1)'
const EASE_ENTER = 'cubic-bezier(0.2, 0.9, 0.3, 1.2)'
const EASE_EXIT = 'cubic-bezier(0.4, 0, 1, 1)'
const EXIT_KF = [
  { opacity: 1, transform: 'none' },
  { opacity: 0, transform: 'translateX(4px) scale(0.985)' },
]

const COPY = {
  zh: {
    working: '正在思考',
    success: '已完成 · 点击球查看',
    workingAria: '指挥官正在思考',
    successAria: '本轮已完成，点击浮球查看结果',
    quickUnbound: '先在面板绑定指挥官',
    quickSend: '发送',
    quickAria: '快捷输入',
    quickError: '发送失败',
    boardCountsAria: '任务看板状态计数',
    countTotal: '任务',
    openBoardError: '无法打开任务面板，请重试',
  },
  en: {
    working: 'Thinking',
    success: 'Done · click the ball',
    workingAria: 'Commander is thinking',
    successAria: 'Turn complete. Click the ball to view.',
    quickUnbound: 'Bind the commander in the panel first',
    quickSend: 'Send',
    quickAria: 'Quick input',
    quickError: 'Send failed',
    boardCountsAria: 'Task board status counts',
    countTotal: 'Tasks',
    openBoardError: "Couldn't open the task panel; try again",
  },
} as const

type Copy = (typeof COPY)['zh'] | (typeof COPY)['en']
type CommanderView = ReturnType<CommanderStore['getSnapshot']>
type Anchor = 'top' | 'bottom'

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** jsdom（harness）没有 Web Animations API：统一走这里，缺失时直接跳到终态。 */
function play(
  el: Element | null,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | null {
  const target = el as (Element & { animate?: (kf: Keyframe[], opts: KeyframeAnimationOptions) => Animation }) | null
  if (target === null || typeof target.animate !== 'function') return null
  return target.animate(keyframes, options)
}

/** 退场动画：演完立刻 cancel。fill:'forwards' 不清掉的话，节点会永久停在 opacity 0。 */
async function playExit(el: Element | null, durationMs: number): Promise<void> {
  const anim = play(el, EXIT_KF, { duration: durationMs, easing: EASE_EXIT, fill: 'forwards' })
  if (anim === null) return
  try {
    await anim.finished
  } catch {
    return
  }
  anim.cancel()
}

function enterKeyframes(side: 'left' | 'right'): Keyframe[] {
  return [
    { opacity: 0, transform: `translateX(${side === 'right' ? -6 : 6}px) scale(0.96)` },
    { opacity: 1, transform: 'none' },
  ]
}

function Check() {
  return (
    <svg className="dshcn-bubble-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.8 8.4l2.7 2.7 5.7-5.7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** 气泡内容：常驻 pill、双层文本、按测量值缓动尺寸。 */
function BubbleContent(props: { text: string; tone: 'working' | 'success'; side: 'left' | 'right' }) {
  const { text, tone, side } = props
  const pillRef = useRef<HTMLSpanElement | null>(null)
  const copyRef = useRef<HTMLSpanElement | null>(null)
  const textRef = useRef<HTMLSpanElement | null>(null)
  const iconRef = useRef<HTMLSpanElement | null>(null)
  const nowrapRef = useRef<HTMLSpanElement | null>(null)
  const wrapRef = useRef<HTMLSpanElement | null>(null)
  const prevText = useRef('')
  const prevRows = useRef<number | null>(null)

  // 挂载入场：窗口已由 Rust 显示，内容从球侧弹入。
  useLayoutEffect(() => {
    if (prefersReducedMotion()) return
    play(pillRef.current, enterKeyframes(side), { duration: ENTER_MS, easing: EASE_ENTER })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 文案 / 阶段变化：测宽 → 测行数 → 缓动尺寸 → 切换文本层。
  useLayoutEffect(() => {
    const pill = pillRef.current
    const copy = copyRef.current
    const node = textRef.current
    const nowrap = nowrapRef.current
    const wrap = wrapRef.current
    if (pill === null || copy === null || node === null || nowrap === null || wrap === null) return

    const hasIcon = tone === 'success'
    nowrap.textContent = text
    const width = bubblePillWidth(nowrap.getBoundingClientRect().width, hasIcon)
    const contentWidth = bubbleContentWidth(width, hasIcon)
    wrap.style.width = `${contentWidth}px`
    wrap.textContent = text
    const rows = bubbleRowsFromHeight(wrap.getBoundingClientRect().height)
    const height = bubblePillHeight(rows)
    const copyHeight = Number((rows * BUBBLE_LINE_HEIGHT).toFixed(2))

    const fromWidth = pill.offsetWidth
    const fromHeight = pill.offsetHeight
    const fromCopy = copy.offsetHeight
    pill.style.width = `${width}px`
    pill.style.height = `${height}px`
    copy.style.height = `${copyHeight}px`

    const reduced = prefersReducedMotion()
    if (!reduced) {
      if (fromWidth > 0 && fromWidth !== width) {
        play(pill, [{ width: `${fromWidth}px` }, { width: `${width}px` }], { duration: SIZE_MS, easing: EASE_SIZE })
      }
      if (fromHeight > 0 && fromHeight !== height) {
        play(pill, [{ height: `${fromHeight}px` }, { height: `${height}px` }], { duration: SIZE_MS, easing: EASE_SIZE })
      }
      if (fromCopy > 0 && fromCopy !== copyHeight) {
        play(copy, [{ height: `${fromCopy}px` }, { height: `${copyHeight}px` }], { duration: SIZE_MS, easing: EASE_SIZE })
      }
    }

    const motion = bubbleTextMotion(prevRows.current, rows)
    if (!reduced && motion !== 'none' && prevText.current !== '' && prevText.current !== text) {
      // 旧文案用 ghosts 留在下层播离场；React 不管理它，播完自行移除。
      copy.querySelectorAll('[data-leaving="true"]').forEach((ghost) => ghost.remove())
      const ghost = document.createElement('span')
      ghost.className = 'dshcn-bubble-text'
      ghost.dataset.leaving = 'true'
      ghost.textContent = prevText.current
      copy.insertBefore(ghost, node)
      const outMs = motion === 'sequential' ? 90 : 160
      const inMs = motion === 'sequential' ? 160 : 160
      const inDelay = motion === 'sequential' ? 90 : 0
      const outShift = motion === 'sequential' ? 'translateY(0)' : 'translateY(-3px)'
      const outAnim = play(
        ghost,
        [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: outShift }],
        { duration: outMs, easing: 'linear', fill: 'forwards' },
      )
      if (outAnim === null) ghost.remove()
      else outAnim.finished.then(() => ghost.remove()).catch(() => {})
      play(
        node,
        [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: inMs, delay: inDelay, easing: 'linear', fill: 'backwards' },
      )
    }

    if (hasIcon && prevRows.current !== null) {
      play(iconRef.current, [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)' }], {
        duration: 260,
        easing: 'cubic-bezier(0.34, 1.4, 0.64, 1)',
        fill: 'backwards',
      })
    }

    prevText.current = text
    prevRows.current = rows
  }, [text, tone])

  return (
    <>
      <span
        className="dshcn-bubble-pill"
        data-tone={tone}
        ref={pillRef}
      >
        {tone === 'success' ? (
          <span className="dshcn-bubble-icon" ref={iconRef} aria-hidden="true"><Check /></span>
        ) : null}
        <span className="dshcn-bubble-copy" ref={copyRef}>
          <span className="dshcn-bubble-text" ref={textRef}>{text}</span>
        </span>
        <span className="dshcn-bubble-tail" aria-hidden="true" />
      </span>
      <span className="dshcn-bubble-measure" ref={nowrapRef} aria-hidden="true" />
      <span className="dshcn-bubble-measure" data-mode="wrap" ref={wrapRef} aria-hidden="true" />
    </>
  )
}

/** 快捷输入条：与气泡共用同一个窗口和同一套显隐动效。 */
function QuickInput(props: {
  bridge: NativeShellBridge
  copy: Copy
  store: CommanderStore
  view: CommanderView
  ballHovered: boolean
  /** 当前是否有待处理卡（有卡时不把空计数气泡收到 76，避免和卡态抢高度）。 */
  hasAttention: boolean
  /** 有卡平铺时由 stack 统一管理窗口高度，输入条不再 set_bubble_height。 */
  manageHeight?: boolean
  /** 有卡平铺时只显示输入条，不重复五列计数。 */
  showCounts?: boolean
  /** 列名（`board.column.*`），五列计数徽标用。 */
  t: (key: string) => string
  onClose: () => void
}) {
  const { bridge, copy, store, view, ballHovered, hasAttention, manageHeight = true, showCounts = true, t, onClose } = props
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [boardError, setBoardError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const barRef = useRef<HTMLSpanElement | null>(null)
  const bound = view.binding !== null
  const sending = view.sending
  // 与看板同一口径：draft+proposed 合并，queued 并入 running，cancelled/archived 不计；SSE 改 tasks 即刷新。
  const counts = useMemo(() => boardColumnCounts(view.tasks), [view.tasks])
  const bubbleHeight = quickBubbleHeight(counts, hasAttention)

  // 空态 76 / 常规 124 / 五列 3 位数两行 150；原生窗随之 resize（不截断数字）。
  useEffect(() => {
    if (!bridge.available || !manageHeight) return
    void Promise.resolve(bridge.setBubbleHeight(bubbleHeight)).catch(() => {})
  }, [bridge, bubbleHeight, manageHeight])

  useEffect(() => {
    inputRef.current?.focus()
    if (!prefersReducedMotion()) {
      play(barRef.current, enterKeyframes('left'), { duration: ENTER_MS, easing: EASE_ENTER })
    }
  }, [])

  // 没输入内容时，光标离开浮球就自动收起；有内容则保留，方便移过去点发送。
  useEffect(() => {
    if (!ballHovered && text.trim() === '') onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ballHovered, text])

  // 点外部/切到别的应用：空输入直接收起；已输入内容保留，避免误点丢字。
  useEffect(() => {
    const onBlur = (): void => {
      if (text.trim() === '') onClose()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [text, onClose])

  const submit = async (): Promise<void> => {
    const value = text.trim()
    if (value === '' || sending || !bound) return
    setError(null)
    const result = await store.send(value)
    if (result.ok) {
      setText('')
      onClose()
      return
    }
    setError(result.failure.message || copy.quickError)
  }

  const hint = boardError ?? (!bound ? copy.quickUnbound : error ?? '')
  const hasError = error !== null || boardError !== null

  /** 点数字：打开壳自己的任务面板并定位列；失败留在气泡里提示，不回退 DSH。 */
  const openBoard = async (column: BoardColumnId): Promise<boolean> => {
    setBoardError(null)
    try {
      await bridge.openBoard(column)
      onClose()
      return true
    } catch {
      setBoardError(copy.openBoardError)
      return false
    }
  }

  return (
    <span className="dshcn-quick-stack">
      <span
        className="dshcn-quick-bar"
        ref={barRef}
        data-error={hasError ? 'true' : 'false'}
        role="dialog"
        aria-label={copy.quickAria}
      >
        <span className="dshcn-quick-mark" aria-hidden="true">&gt;</span>
        <span className="dshcn-quick-body">
          <input
            ref={inputRef}
            className="dshcn-quick-input"
            value={text}
            disabled={!bound || sending}
            aria-label={copy.quickAria}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setError(null)
              setBoardError(null)
              setText(event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void submit()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                onClose()
              }
            }}
          />
          {hint === '' ? null : (
            <span className="dshcn-quick-hint" data-error={hasError ? 'true' : 'false'}>{hint}</span>
          )}
        </span>
        <button
          type="button"
          className="dshcn-quick-send"
          onClick={() => void submit()}
          disabled={!bound || sending || text.trim() === ''}
          aria-label={copy.quickSend}
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 13V3M4 7l4-4 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </span>
      <BoardCounts
        counts={counts}
        label={(column) => t(`board.column.${column}`)}
        totalLabel={copy.countTotal}
        groupLabel={copy.boardCountsAria}
        onOpen={openBoard}
      />
    </span>
  )
}

export function BubbleApp() {
  const bridge = useMemo(() => getShellBridge(), [])
  const copy = COPY[bridge.locale]
  // 窗口页字典只读；缺失 key 回退 zh（与 WindowApp 同口径），插值由 createTranslate 负责。
  const t = useMemo(() => createTranslate(bridge.locale), [bridge.locale])
  const [store] = useState(() => createCommanderStore({ baseUrl: '', clientRole: 'window' }))
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [phase, setPhase] = useState<BubblePhase>('hidden')
  const [side, setSide] = useState<'left' | 'right'>('left')
  const [anchor, setAnchor] = useState<Anchor>('top')
  const [quickOpen, setQuickOpen] = useState(false)
  const [ballHovered, setBallHovered] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  // 窗口内实际渲染的内容：输入框优先，切换时先让旧内容退场。
  const [shown, setShown] = useState<'bubble' | 'quick'>('bubble')
  const [shellVisible, setShellVisible] = useState(false)
  // 方案 B：原生壳待处理队列。审批/提问来自 native SSE，派发确认来自既有 snapshot。
  const [approvals, setApprovals] = useState<NativeApprovalView[]>([])
  const [questions, setQuestions] = useState<NativeQuestionView[]>([])
  const [dismissed, setDismissed] = useState<string[]>([])
  const [activeId, setActiveId] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [seenIds, setSeenIds] = useState<string[]>([])
  const [drafts, setDrafts] = useState<Record<string, { page: number; values: Record<string, QuestionDraft> }>>({})
  const [newCount, setNewCount] = useState(0)
  const [sendingKeys, setSendingKeys] = useState<Record<string, true>>({})
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(null)
  const markSending = (id: string, active: boolean): void => {
    setSendingKeys(previous => {
      const next = { ...previous }
      if (active) next[id] = true
      else delete next[id]
      return next
    })
  }
  const [now, setNow] = useState(() => Date.now())
  const [hydrated, setHydrated] = useState(() => !bridge.available)
  const knownIds = useRef<Set<string> | null>(null)
  const hydrating = useRef(true)
  const deferredSuccess = useRef(false)
  const wasBusy = useRef(false)
  const phaseRef = useRef<BubblePhase>('hidden')
  const attentionTimer = useRef<number | null>(null)
  const hideToken = useRef(0)
  const quickCloseToken = useRef(0)
  // 完成气泡只展示 5s，随后浮球进入未读呼吸；点击浮球/打开面板后确认清除。
  const acknowledged = useRef(false)

  useEffect(() => {
    store.start()
    return () => store.dispose()
  }, [store])

  // 原生 attention 数据：SSE 负责新事件，startNativeAttentionSync 负责首屏漏拉与丢失事件的对账。
  // 对账是只读的：不改变 Host 的待决语义，也不替代 SSE。
  const attentionSync = useRef<NativeAttentionSyncHandle | null>(null)
  useEffect(() => {
    if (!bridge.available) {
      hydrating.current = false
      setHydrated(true)
      return undefined
    }
    const handle = startNativeAttentionSync({
      apply: (data, startedAt) => {
        setApprovals(previous => reconcileAttention(
          previous,
          data.approvals as NativeApprovalView[],
          startedAt,
        ))
        setQuestions(previous => reconcileAttention(
          previous,
          data.questions as NativeQuestionView[],
          startedAt,
        ))
        hydrating.current = false
        setHydrated(true)
      },
      onError: () => {
        // 拉取失败时先让 dispatch 卡按快照显示，避免一直等不到原生列表。
        hydrating.current = false
        setHydrated(true)
      },
    })
    attentionSync.current = handle
    return () => {
      handle.stop()
      attentionSync.current = null
    }
  }, [bridge.available])

  // 复用 store 的唯一 SSE；窗口页不再各开一条，避免打满 WKWebView 连接池让 POST 永久排队。
  useEffect(() => {
    if (!bridge.available) return undefined
    return store.onEvent((event, payload) => {
      if (event === 'native.approval') {
        const next = payload as unknown as NativeApprovalView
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
        const next = payload as unknown as NativeQuestionView
        if (typeof next?.id !== 'string' || !Array.isArray(next.questions)) return
        setQuestions(previous => [...previous.filter(item => item.id !== next.id), next])
        return
      }
      if (event === 'native.question.resolved') {
        const id = typeof payload.id === 'string' ? payload.id : ''
        if (id !== '') setQuestions(previous => previous.filter(item => item.id !== id))
      }
    })
  }, [store, bridge.available])

  const attentionCopy = ATTENTION_COPY[bridge.locale]
  const attentionItems = useMemo(() => buildAttentionItems({
    approvals,
    questions,
    dispatch: view.pendingDispatch,
    dismissed,
    now,
  }), [approvals, questions, view.pendingDispatch, dismissed, now])
  // 超时注入提醒后不再让派发卡挂着像仍在等待确认：客户端移除本地卡（Host pending 仍由 commander 决定）。
  useEffect(() => {
    const expired = attentionItems.filter(item => item.kind === 'dispatch' && item.expired).map(item => item.id)
    if (expired.length === 0) return
    setDismissed(previous => {
      const missing = expired.filter(id => !previous.includes(id))
      return missing.length === 0 ? previous : [...previous, ...missing]
    })
  }, [attentionItems])

  const active = attentionItems.find(item => item.id === activeId) ?? attentionItems[0]
  const activeIndex = active === undefined ? -1 : attentionItems.findIndex(item => item.id === active.id)
  const activePage = active === undefined ? 0 : drafts[active.id]?.page ?? 0
  const activeDrafts = active === undefined ? {} : drafts[active.id]?.values ?? {}
  const activeUnread = active !== undefined && !seenIds.includes(active.id)
  const attentionCount = attentionItems.length
  const stackRef = useRef<HTMLDivElement | null>(null)
  const [stackHeight, setStackHeight] = useState(124)
  const [rawHeight, setRawHeight] = useState(124)
  const [compact, setCompact] = useState(false)
  const [ultra, setUltra] = useState(false)
  const displayedStackHeight = useRef(124)
  // 输入 dock 出现时不再把卡片压进 560：窗口目标 = 卡高 + 66 dock，
  // 上限取屏幕可用高度（至少 900，最多 1000），只有超过上限才滚动。
  const viewportLimit = Math.max(560, Math.min(1200, (window.screen?.availHeight ?? 1080) - 16))
  const stackEstimate = Math.min(viewportLimit, Math.max(124,
    24 + attentionItems.reduce((sum, item) => sum + (item.kind === 'approval' ? 300 : item.kind === 'question' ? 260 : 160), 0)
      + Math.max(0, attentionItems.length - 1) * 6,
  ))

  // dock 出现且卡内容超过屏幕上限时进入紧凑；紧凑后仍超则再进一档超紧凑。
  // rawHeight 用未夹紧的实际内容高度，避免被 viewportLimit 截断后误判“刚好装下”。
  useEffect(() => {
    if (!quickOpen) { setCompact(false); setUltra(false); return }
    if (rawHeight + 66 > viewportLimit) setCompact(true)
  }, [quickOpen, rawHeight, viewportLimit])
  useEffect(() => {
    if (!quickOpen || !compact) { setUltra(false); return }
    // 等 compact 的 ResizeObserver 量完再判断；否则会拿 compact 前的高度误进 ultra。
    const timer = window.setTimeout(() => {
      if (rawHeight + 66 > viewportLimit) setUltra(true)
    }, 120)
    return () => window.clearTimeout(timer)
  }, [quickOpen, compact, rawHeight, viewportLimit])

  // active 卡钉住；只有源消失/用户切换才换。新卡不自动抢占。
  // 原生 approvals/questions 首次 GET 完成前不要用 snapshot 里的 dispatch 抢 active；
  // 否则 dispatch 会先占住 active，等审批/提问到达后仍被钉在队列后面。
  useEffect(() => {
    if (!hydrated) return
    if (attentionItems.length === 0) {
      if (activeId !== '') setActiveId('')
      if (expanded) setExpanded(false)
      return
    }
    if (!attentionItems.some(item => item.id === activeId)) setActiveId(attentionItems[0]?.id ?? '')
  }, [attentionItems, activeId, expanded, hydrated])

  // 新卡只增加计数 + banner，不改变 active；首次 hydrate 不算“新卡”。
  useEffect(() => {
    const ids = attentionItems.map(item => item.id)
    if (knownIds.current === null) {
      knownIds.current = new Set(ids)
      return
    }
    if (hydrating.current) {
      knownIds.current = new Set(ids)
      return
    }
    const fresh = ids.filter(id => !knownIds.current?.has(id))
    if (fresh.length > 0 && activeId !== '') setNewCount(count => count + fresh.length)
    knownIds.current = new Set(ids)
  }, [attentionItems, activeId])

  useEffect(() => {
    if (attentionCount === 0 && !view.busy) return
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1_000)
    return () => { window.clearInterval(timer) }
  }, [attentionCount, view.busy])

  // 展开/交互才清未读点；peek 只展示不算已读。
  useEffect(() => {
    if (!expanded || active === undefined) return
    setSeenIds(previous => previous.includes(active.id) ? previous : [...previous, active.id])
  }, [expanded, active?.id])

  // 同一窗口：pending 时按卡片数量请求平铺高度；清空后回 status，并收掉空窗。
  useEffect(() => {
    if (quickOpen) return
    if (attentionCount > 0) return
    void Promise.resolve(bridge.setBubbleMode?.('status')).catch(() => {})
  }, [attentionCount, quickOpen, bridge])

  // 卡处理完 / 气泡退场后没有内容：把同一个 bubble 窗真正隐藏，避免留下一个透明空窗。
  // 下一次有卡时 set_bubble_stack 会重新 show；状态气泡的显隐仍由 phase effect 负责。
  useEffect(() => {
    if (quickOpen || attentionCount > 0 || phase !== 'hidden' || shellVisible) return
    void Promise.resolve(bridge.setBubble?.(false)).catch(() => {})
  }, [quickOpen, attentionCount, phase, shellVisible, bridge])

  // 按真实卡高 + 统一 6px 间距请求窗口高度；ResizeObserver 跟随命令/题干变化。
  useLayoutEffect(() => {
    if (attentionCount === 0) return
    // 有待处理卡时取消任何仍在途的状态气泡退场：否则 150ms 后它会 set_bubble(false)，
    // 把刚由 set_bubble_stack 显示的卡片窗口一起隐藏（未打开时看起来就是“卡不出现”）。
    hideToken.current += 1
    const stack = stackRef.current
    if (stack === null) return
    let frame = 0
    const measure = (): void => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const cards = [...stack.children] as HTMLElement[]
        const heights = cards.map(card => card.getBoundingClientRect().height)
        const measured = heights.some(height => height > 0)
        const content = heights.reduce((sum, height) => sum + height, 0)
          + Math.max(0, cards.length - 1) * 6 + 2
        const raw = Math.max(124, Math.ceil(measured ? content : stackEstimate))
        setRawHeight(previous => Math.abs(previous - raw) > 1 ? raw : previous)
        const next = Math.min(viewportLimit, raw)
        setStackHeight(previous => Math.abs(previous - next) > 1 ? next : previous)
      })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return () => window.cancelAnimationFrame(frame)
    const observer = new ResizeObserver(measure)
    for (const card of stack.children) observer.observe(card)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [attentionCount, attentionItems, drafts, actionError, stackEstimate])

  // 窗口高度按帧缓动到实测目标；原生 set_size 没有动画，这里避免新增卡时硬跳。
  useEffect(() => {
    if (attentionCount === 0) return
    const from = displayedStackHeight.current
    const to = stackSurfaceHeight(stackHeight, quickOpen, viewportLimit)
    if (Math.abs(from - to) <= 1) {
      // 即使目标仍是 124，也必须进入 stack 模式（否则窗口还停在 status 的 click-through 态）。
      void Promise.resolve(bridge.setBubbleStack?.(to)).catch(() => {})
      return
    }
    let frame = 0
    const started = performance.now()
    const step = (at: number): void => {
      const progress = Math.min(1, (at - started) / 140)
      const eased = 1 - (1 - progress) ** 3
      const height = Math.round(from + (to - from) * eased)
      if (height !== displayedStackHeight.current) {
        displayedStackHeight.current = height
        void Promise.resolve(bridge.setBubbleStack?.(height)).catch(() => {})
      }
      if (progress < 1) frame = window.requestAnimationFrame(step)
    }
    frame = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(frame)
  }, [stackHeight, attentionCount, quickOpen, viewportLimit, bridge])

  // 卡态 Esc 回 peek；不取消请求、不关闭未处理。
  useEffect(() => {
    if (!expanded) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setExpanded(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => { window.removeEventListener('keydown', onKeyDown, true) }
  }, [expanded])

  // pending 期间把 busy→idle 的完成状态记下来，等卡清空后再补播 success。
  useEffect(() => {
    if (attentionCount === 0) return
    if (wasBusy.current && !view.busy && view.connection === 'live') deferredSuccess.current = true
    wasBusy.current = view.busy
  }, [attentionCount, view.busy, view.connection])

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  useEffect(() => {
    if (!panelOpen) return
    if (attentionTimer.current !== null) {
      window.clearTimeout(attentionTimer.current)
      attentionTimer.current = null
    }
    void bridge.setBallUnread(false)
  }, [panelOpen, bridge])

  useEffect(() => bridge.onBubbleSide(setSide), [bridge])
  useEffect(() => bridge.onBubbleAnchor(setAnchor), [bridge])
  useEffect(() => bridge.onModeChange((panel) => {
    setPanelOpen(panel)
    // 面板收起后用户又回到浮球；隐藏期间定时器可能被节流，立刻对账一次。
    if (!panel) attentionSync.current?.sync()
  }), [bridge])
  useEffect(() => bridge.onBallHover((hovered) => {
    setBallHovered(hovered)
    // 悬停是“用户已经回来”的强信号：先对账，再按需弹输入框。
    if (hovered) attentionSync.current?.sync()
  }), [bridge])
  useEffect(() => bridge.onQuickInput((open) => {
    if (open) {
      // 取消可能还在播的 150ms 状态气泡退场，避免它把刚唤起的输入框/卡片一起隐藏。
      hideToken.current += 1
      setBallHovered(true)
    }
    setQuickOpen(open)
  }), [bridge])

  // 窗口显隐：进场先让 Rust 显示窗口，退场演完 150ms 再隐藏。
  const showShell = (): void => {
    hideToken.current += 1
    // 保险：根节点上若有残留的已完成退场动画（fill:forwards），先清掉再显示
    document.querySelectorAll<HTMLElement>('.dshcn-bubble, .dshcn-quick').forEach((el) => {
      if (typeof el.getAnimations !== 'function') return
      for (const anim of el.getAnimations()) {
        if (anim.playState === 'finished') anim.cancel()
      }
    })
    setShellVisible(true)
    void bridge.setBubble(true)
  }
  const hideShell = (): void => {
    const token = ++hideToken.current
    let finished = false
    let fallback = 0
    const finish = (): void => {
      if (finished) return
      finished = true
      window.clearTimeout(fallback)
      if (hideToken.current !== token) return
      setShellVisible(false)
      void bridge.setBubble(false)
    }
    if (prefersReducedMotion()) {
      finish()
      return
    }
    const el = document.querySelector<HTMLElement>('.dshcn-bubble, .dshcn-quick')
    if (el === null) {
      finish()
      return
    }
    // 和 closeQuick 同一个理由：窗口失焦/被遮挡时 WAAPI 的 finished 可能永不结算，
    // 退场动画会把 set_bubble(false) 一起卡住，窗口留在屏幕上。
    fallback = window.setTimeout(finish, 350)
    void playExit(el, EXIT_MS).then(finish)
  }

  // 兜底：输入框已打开但页面迟迟没切过去（渲染/交接异常），光标又不在球上时主动收起，
  // 避免 quick_open 卡在壳里把状态气泡永久挡住。
  useEffect(() => {
    if (!quickOpen || ballHovered || shown === 'quick') return
    const timer = window.setTimeout(() => {
      void bridge.setQuickInput(false)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [quickOpen, ballHovered, shown, bridge])

  // 关输入框：先演 100ms 退场再让 Rust 隐藏窗口，和气泡共用一套。
  const closeQuick = (): void => {
    const token = ++quickCloseToken.current
    let finished = false
    const finish = (): void => {
      if (finished) return
      finished = true
      window.clearTimeout(fallback)
      if (quickCloseToken.current !== token) return
      void bridge.setQuickInput(false)
    }
    // 不把关闭依赖在 WAAPI finished 上：窗口失焦/节流时动画可能永不结算，
    // 输入框就会一直挂在壳上（2026-12-01 实机“回车卡死”）。
    const fallback = window.setTimeout(finish, 350)
    const el = document.querySelector<HTMLElement>('.dshcn-quick')
    if (el === null || prefersReducedMotion()) {
      finish()
      return
    }
    void playExit(el, HANDOFF_MS).then(finish)
  }

  const removeAttention = (item: AttentionItem): void => {
    setNewCount(0)
    setDismissed(previous => previous.includes(item.id) ? previous : [...previous, item.id])
    if (item.kind === 'approval' && item.approval !== undefined) {
      setApprovals(previous => previous.filter(row => row.id !== item.approval?.id))
    } else if (item.kind === 'question' && item.question !== undefined) {
      setQuestions(previous => previous.filter(row => row.id !== item.question?.id))
    }
  }

  const fetchWithTimeout = async (url: string, init: RequestInit = {}, timeoutMs = 8_000): Promise<Response> => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { controller.abort() }, timeoutMs)
    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } finally {
      window.clearTimeout(timer)
    }
  }

  const answerApproval = async (item: AttentionItem, outcome: 'allowed-once' | 'rejected'): Promise<void> => {
    const approval = item.approval
    if (approval === undefined || sendingKeys[item.id] === true) return
    markSending(item.id, true)
    setActionError(null)
    try {
      const response = await fetchWithTimeout(`/commander/native/approval/${encodeURIComponent(approval.id)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ outcome }),
      })
      if (response.ok) removeAttention(item)
      else if (response.status === 404) setActionError({ key: item.id, message: attentionCopy.expiredRequest })
      else setActionError({ key: item.id, message: `${attentionCopy.failed} (${String(response.status)})` })
    } catch {
      setActionError({ key: item.id, message: attentionCopy.expiredRequest })
    } finally {
      markSending(item.id, false)
    }
  }

  const answerQuestion = async (item: AttentionItem, answer: { answers: Array<{ id: string; selected: string[]; custom?: string }> }): Promise<void> => {
    const question = item.question
    if (question === undefined || sendingKeys[item.id] === true) return
    markSending(item.id, true)
    setActionError(null)
    try {
      const response = await fetchWithTimeout(`/commander/native/question/${encodeURIComponent(question.id)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(answer),
      })
      if (response.ok) removeAttention(item)
      else if (response.status === 404) setActionError({ key: item.id, message: attentionCopy.expiredRequest })
      else setActionError({ key: item.id, message: `${attentionCopy.failed} (${String(response.status)})` })
    } catch {
      setActionError({ key: item.id, message: attentionCopy.expiredRequest })
    } finally {
      markSending(item.id, false)
    }
  }

  const answerDispatch = (item: AttentionItem, kind: 'adopt' | 'cancel'): void => {
    const pending = item.dispatch
    if (pending === undefined || sendingKeys[item.id] === true) return
    markSending(item.id, true)
    setActionError(null)
    void store.sendInjection('dispatch-confirm', buildDispatchActionMessage(kind, pending)).then(result => {
      markSending(item.id, false)
      if (result.ok) { removeAttention(item); return }
      const current = store.getSnapshot().pendingDispatch
      if (current === null || (current.decisionId ?? current.taskId) !== (pending.decisionId ?? pending.taskId)) removeAttention(item)
      else setActionError({ key: item.id, message: result.failure.message || attentionCopy.failed })
    }).catch(() => {
      markSending(item.id, false)
      setActionError({ key: item.id, message: attentionCopy.failed })
    })
  }

  const answerDispatchCustom = (item: AttentionItem, target: DispatchTarget): void => {
    const pending = item.dispatch
    if (pending === undefined || sendingKeys[item.id] === true) return
    markSending(item.id, true)
    setActionError(null)
    void store.sendInjection('dispatch-confirm', buildDispatchActionMessage('custom', pending, target)).then(result => {
      markSending(item.id, false)
      if (result.ok) { removeAttention(item); return }
      setActionError({ key: item.id, message: result.failure.message || attentionCopy.failed })
    }).catch(() => {
      markSending(item.id, false)
      setActionError({ key: item.id, message: attentionCopy.failed })
    })
  }

  const dismissStale = async (item: AttentionItem): Promise<void> => {
    const kind = item.kind
    if (kind === 'dispatch') { removeAttention(item); return }
    const id = kind === 'approval' ? item.approval?.id : item.question?.id
    if (id !== undefined) {
      try {
        await fetchWithTimeout(`/commander/native/${kind === 'approval' ? 'approval' : 'question'}/${encodeURIComponent(id)}/dismiss`, { method: 'POST' }, 5_000)
      } catch { /* best-effort: remove locally even if offline */ }
    }
    removeAttention(item)
  }

  const switchTo = (index: number): void => {
    const item = attentionItems[index]
    if (item === undefined) return
    setActiveId(item.id)
    setNewCount(0)
    setActionError(null)
  }

  const switchToNew = (): void => {
    const next = attentionItems.find(item => !seenIds.includes(item.id)) ?? attentionItems[0]
    if (next === undefined) return
    setActiveId(next.id)
    setNewCount(0)
    setExpanded(true)
  }

  const openPanel = (): void => {
    setExpanded(false)
    void bridge.setMode('panel')
  }

  const listDispatchSessions = useCallback(
    (workspaceId: string, signal?: AbortSignal) => store.listSessions(workspaceId, signal),
    [store],
  )

  /** 所有「打开会话」入口共用：切 DSH 主窗口；通道失败回退壳内窗。 */
  const openSession = async (item: AttentionItem): Promise<void> => {
    if (item.sessionId === undefined || item.sessionId === '') {
      setActionError({ key: item.id, message: attentionCopy.openMainFailed })
      return
    }
    setActionError(null)
    const result = await openSessionWithFallback(
      bridge,
      {
        sessionId: item.sessionId,
        ...(item.workspaceId === undefined ? {} : { workspaceId: item.workspaceId }),
      },
      {
        timeout: attentionCopy.openMainTimeout,
        unavailable: attentionCopy.openMainUnavailable,
        failed: attentionCopy.openMainFailed,
        sessionGone: attentionCopy.sessionGone,
        pendingGone: attentionCopy.pendingGone,
        shellFailed: attentionCopy.openSessionFailed,
      },
    )
    if (result.message !== null) setActionError({ key: item.id, message: result.message })
  }

  // 输入框优先：打开时气泡先退 100ms，输入框再入场；收起反过来。
  useEffect(() => {
    const target: 'bubble' | 'quick' = quickOpen ? 'quick' : 'bubble'
    if (target === 'quick') hideToken.current += 1
    if (target === shown) return
    // 气泡本来就没显示（空闲时悬停唤起）：直接切输入框，不需要退场交接。
    if (target === 'quick' && (phase === 'hidden' || !shellVisible)) {
      setShown('quick')
      return
    }
    const el = document.querySelector<HTMLElement>('.dshcn-bubble, .dshcn-quick')
    if (el === null || prefersReducedMotion()) {
      setShown(target)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setShown(target)
    }, HANDOFF_MS)
    void playExit(el, HANDOFF_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickOpen])

  // 连接断开时不要留着过期的「正在思考」；面板头是连接状态的权威出口。
  // success 文案展示 5s 后收起，浮球转为未读呼吸，直到点击浮球/打开面板确认。
  useEffect(() => {
    if (quickOpen) return
    // pending 期间 status 让位给 peek/card；完成状态由上面的 deferredSuccess 记录。
    if (attentionCount > 0) {
      if (phaseRef.current === 'success') deferredSuccess.current = true
      if (attentionTimer.current !== null) {
        window.clearTimeout(attentionTimer.current)
        attentionTimer.current = null
      }
      return
    }
    const wasBusyForPhase = wasBusy.current || deferredSuccess.current
    deferredSuccess.current = false
    const next = bubblePhaseFor({ busy: view.busy, connection: view.connection, wasBusy: wasBusyForPhase })
    if (next === 'hidden') {
      if (phaseRef.current === 'success') {
        if (panelOpen) {
          acknowledged.current = true
          setPhase('hidden')
          hideShell()
        } else if (!acknowledged.current) {
          return
        }
        return
      }
      wasBusy.current = false
      setPhase('hidden')
      hideShell()
      return
    }
    if (next === 'working') {
      acknowledged.current = false
      wasBusy.current = true
      if (attentionTimer.current !== null) {
        window.clearTimeout(attentionTimer.current)
        attentionTimer.current = null
      }
      void bridge.setBallUnread(false)
      setPhase('working')
      showShell()
      return
    }
    // next === 'success'
    if (panelOpen || acknowledged.current) {
      acknowledged.current = true
      wasBusy.current = false
      setPhase('hidden')
      hideShell()
      void bridge.setBallUnread(false)
      return
    }
    if (phaseRef.current === 'success' && attentionTimer.current !== null) return
    wasBusy.current = false
    setPhase('success')
    showShell()
    if (attentionTimer.current !== null) window.clearTimeout(attentionTimer.current)
    attentionTimer.current = window.setTimeout(() => {
      attentionTimer.current = null
      setPhase('hidden')
      hideShell()
      void bridge.setBallUnread(true)
    }, ATTENTION_MS)
  }, [view.busy, view.connection, quickOpen, panelOpen, bridge, attentionCount])

  useEffect(() => () => {
    if (attentionTimer.current !== null) window.clearTimeout(attentionTimer.current)
  }, [])

  // 输入框打开/交接中必须渲染，哪怕气泡阶段已经 hidden（悬停唤起就是这种情况）。
  if (!quickOpen && shown !== 'quick' && phase === 'hidden' && !shellVisible && attentionCount === 0) return null

  const isQuick = attentionCount === 0 && (quickOpen || shown === 'quick')
  if (isQuick) {
    return (
      <div
        className="dshcn-quick"
        data-side={side}
        data-anchor={anchor}
        data-phase={phase}
        role="dialog"
        aria-label={copy.quickAria}
      >
        <QuickInput
          bridge={bridge}
          copy={copy}
          store={store}
          view={view}
          ballHovered={ballHovered}
          hasAttention={attentionCount > 0}
          t={t}
          onClose={closeQuick}
        />
      </div>
    )
  }

  const statusLine = view.busy
    ? <><span className="dshcn-attn-dot" />{attentionCopy.running} · {bubbleActivityText(view.activity?.text) || copy.working}</>
    : deferredSuccess.current
      ? <span className="dshcn-attn-chip">{attentionCopy.completed}</span>
      : undefined

  if (attentionCount > 0) {
    return (
      <div className="dshcn-attn-window" data-phase={quickOpen ? 'stack-quick' : 'stack'} data-compact={compact ? 'true' : undefined} data-ultra={ultra ? 'true' : undefined} data-side={side} data-anchor={anchor}>
        <div className="dshcn-attn-stack" ref={stackRef}>
          {attentionItems.map((item, index) => {
            const itemState = drafts[item.id]
            return (
              <BubbleAttentionPeek
                key={item.id}
                item={item}
                index={index}
                total={attentionItems.length}
                now={now}
                copy={attentionCopy}
                drafts={itemState?.values ?? {}}
                page={itemState?.page ?? 0}
                newCount={0}
                unread={false}
                stacked
                sending={sendingKeys[item.id] === true}
                error={actionError !== null && actionError.key === item.id ? actionError.message : null}
                onExpand={() => {}}
                onApproval={(outcome) => { void answerApproval(item, outcome) }}
                onQuestion={(answer) => { void answerQuestion(item, answer) }}
                onDispatch={(kind) => { answerDispatch(item, kind) }}
                onDispatchTarget={(target) => { answerDispatchCustom(item, target) }}
                dispatchWorkspaces={view.workspaces ?? []}
                dispatchListSessions={listDispatchSessions}
                onDraftsChange={(values) => {
                  setDrafts(previous => ({
                    ...previous,
                    [item.id]: { page: previous[item.id]?.page ?? 0, values },
                  }))
                }}
                onPageChange={(page) => {
                  setDrafts(previous => ({
                    ...previous,
                    [item.id]: { page, values: previous[item.id]?.values ?? {} },
                  }))
                }}
                onDismissStale={() => { void dismissStale(item) }}
                onOpenPanel={openPanel}
                onOpenSession={() => openSession(item)}
              />
            )
          })}
        </div>
        {quickOpen ? (
          <div className="dshcn-attn-quick-dock" data-side={side}>
            <div className="dshcn-quick dshcn-quick-inline">
              <QuickInput
              bridge={bridge}
              copy={copy}
              store={store}
              view={view}
              ballHovered={ballHovered}
              hasAttention
              manageHeight={false}
              showCounts={false}
              t={t}
                onClose={closeQuick}
              />
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  const working = phase === 'working'
  const activity = working ? bubbleActivityText(view.activity?.text) : ''
  const workingText = activity === '' ? copy.working : activity
  // 完成态显示最后一轮回复内容，外框仍是绿色打勾（表示“这是回复，不是过程”）
  const replyText = working ? '' : bubbleActivityText(lastAssistantReply(view.messages))
  const successText = replyText === '' ? copy.success : replyText
  return (
    <div
      className="dshcn-bubble"
      data-side={side}
      data-anchor={anchor}
      data-phase={phase}
      role="status"
      aria-live="polite"
      aria-label={working ? (activity === '' ? copy.workingAria : activity) : copy.successAria}
    >
      <BubbleContent text={working ? workingText : successText} tone={working ? 'working' : 'success'} side={side} />
    </div>
  )

}
