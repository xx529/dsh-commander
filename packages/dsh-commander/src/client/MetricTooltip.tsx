/**
 * 任务卡元信息 chip 悬停浮窗（7 类，只读）的交互与渲染。
 *
 * 设计依据：docs/design/task-card-metric-tooltips-2026-12-30.md §2/§4。
 * - hover 350ms 打开 / focus 0ms / 离开 120ms 关闭 / 已有浮窗时热切换 80ms
 * - 同一时刻仅一个浮窗；Esc 关闭并保留 chip 焦点；焦点不进入浮窗
 * - role="tooltip"、无按钮/链接/aria-live；打开时触发 chip 的 aria-describedby 指向浮窗 id
 * - placement 默认下方 gap 8px、视口 12px 边距、放不下翻转上方、水平夹取、箭头 x 跟随
 * - 列表可滚动（CSS max-height）；焦点在 chip 时 ↓/PageDown、↑/PageUp 滚动并 preventDefault
 * - 触屏不模拟 hover；滚动/resize 重新定位；chip 离开 DOM/视口则关闭
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import type { CapabilityTypeKey, MetricTooltipContent, MetricTooltipKind, MetricTooltipSource } from './metric-tooltip'
import {
  buildMetricTooltipContent, capabilityScopeLabel, capabilityTypeAriaLabel, metricTooltipTicking,
} from './metric-tooltip'

type Translate = (key: string, vars?: Record<string, string | number>) => string

const HOVER_OPEN_DELAY_MS = 350
const SWITCH_OPEN_DELAY_MS = 80
const CLOSE_DELAY_MS = 120
const VIEWPORT_MARGIN_PX = 12
const ANCHOR_GAP_PX = 8
const ARROW_MIN_PAD_PX = 18
const TOUCH_SUPPRESS_MS = 1_000
const SCROLL_STEP_PX = 44

export interface MetricTooltipChipContext {
  /** 浮窗 DOM id；只给当前打开的触发 chip 用作 aria-describedby。 */
  tooltipId: string
  /** 当前打开的 chip key（`${taskId}:${kind}`）；无浮窗时为 null。 */
  activeKey: string | null
  /** 每枚 chip 每次渲染登记最新数据源（浮窗按当前数据实时重建）。 */
  registerSource(key: string, source: MetricTooltipSource): void
  enterChip(key: string, anchor: HTMLElement): void
  leaveChip(key: string): void
  focusChip(key: string, anchor: HTMLElement): void
  blurChip(key: string): void
  keyDownChip(key: string, event: React.KeyboardEvent<HTMLElement>): void
}

export const MetricTooltipContext = React.createContext<MetricTooltipChipContext | null>(null)

export interface MetricTooltipControllerOptions {
  t: Translate
  /** 头部图标（与 chip 图标同源）；priority 没有图标，返回 null。 */
  icon?: (kind: MetricTooltipKind, source: MetricTooltipSource) => ReactNode
}

export interface MetricTooltipController {
  context: MetricTooltipChipContext
  /** 根节点内渲染的浮窗节点（无打开项时为 null）。 */
  tooltip: ReactNode
  /** 立即关闭（打开详情 / 外部状态变化时调用）。 */
  close(): void
}

interface ActiveTip {
  key: string
  anchor: HTMLElement
}

function viewportSize(): { width: number; height: number } {
  const width = window.innerWidth || document.documentElement.clientWidth || 1024
  const height = window.innerHeight || document.documentElement.clientHeight || 768
  return { width, height }
}

/**
 * 固定定位在视口内：默认 chip 下方（gap 8），放不下翻转上方；水平夹取在 12px 边距内；
 * 箭头 x 始终指向锚点中心（夹在左右各 18px 内）。可独立单测（jsdom 需 stub 尺寸）。
 */
export function positionMetricTooltip(tooltip: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect()
  const bubble = tooltip.getBoundingClientRect()
  const viewport = viewportSize()
  const width = tooltip.offsetWidth > 0 ? tooltip.offsetWidth : bubble.width
  const height = tooltip.offsetHeight > 0 ? tooltip.offsetHeight : bubble.height

  let placement: 'bottom' | 'top' = 'bottom'
  let top = rect.bottom + ANCHOR_GAP_PX
  if (top + height > viewport.height - VIEWPORT_MARGIN_PX) {
    const above = rect.top - height - ANCHOR_GAP_PX
    if (above >= VIEWPORT_MARGIN_PX) {
      top = above
      placement = 'top'
    } else {
      // 上下都放不下：夹取进视口，并按最终位置与 chip 的上下关系标注箭头方向。
      const maxTop = Math.max(VIEWPORT_MARGIN_PX, viewport.height - height - VIEWPORT_MARGIN_PX)
      top = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxTop, above))
      placement = top < rect.top ? 'top' : 'bottom'
    }
  }
  const maxTop = Math.max(VIEWPORT_MARGIN_PX, viewport.height - height - VIEWPORT_MARGIN_PX)
  top = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxTop, top))

  let left = rect.left + rect.width / 2 - width / 2
  const maxLeft = Math.max(VIEWPORT_MARGIN_PX, viewport.width - width - VIEWPORT_MARGIN_PX)
  left = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxLeft, left))

  const centerX = rect.left + rect.width / 2
  const arrowX = Math.max(ARROW_MIN_PAD_PX, Math.min(width - ARROW_MIN_PAD_PX, centerX - left))
  tooltip.dataset.placement = placement
  tooltip.style.left = `${String(Math.round(left))}px`
  tooltip.style.top = `${String(Math.round(top))}px`
  tooltip.style.setProperty('--arrow-x', `${String(Math.round(arrowX))}px`)
}

/* --------------------------------------------------------------------------
 * 能力类型图标（Simple Icons MCP / Lucide book-open / wrench / circle-help）
 * ------------------------------------------------------------------------ */
const TYPE_ICON_BODY: Record<CapabilityTypeKey, (size: number) => ReactNode> = {
  MCP: (size) => (
    <svg viewBox="-2 -2 28 28" width={size} height={size} fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M13.85 0a4.16 4.16 0 0 0-2.95 1.217L1.456 10.66a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l9.442-9.442a2.49 2.49 0 0 1 3.541 0 2.49 2.49 0 0 1 0 3.541L8.59 12.97l-.1.1a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l.1-.098 7.03-7.034a2.49 2.49 0 0 1 3.542 0l.049.05a2.49 2.49 0 0 1 0 3.54l-8.54 8.54a1.96 1.96 0 0 0 0 2.755l1.753 1.753a.835.835 0 0 0 1.18 0 .835.835 0 0 0 0-1.18l-1.753-1.753a.266.266 0 0 1 0-.394l8.54-8.54a4.185 4.185 0 0 0 0-5.9l-.05-.05a4.16 4.16 0 0 0-2.95-1.218c-.2 0-.401.02-.6.048a4.17 4.17 0 0 0-1.17-3.552A4.16 4.16 0 0 0 13.85 0m0 3.333a.84.84 0 0 0-.59.245L6.275 10.56a4.186 4.186 0 0 0 0 5.902 4.186 4.186 0 0 0 5.902 0L19.16 9.48a.835.835 0 0 0 0-1.18.835.835 0 0 0-1.18 0l-6.985 6.984a2.49 2.49 0 0 1-3.54 0 2.49 2.49 0 0 1 0-3.54l6.983-6.985a.835.835 0 0 0 0-1.18.84.84 0 0 0-.59-.245" />
    </svg>
  ),
  SKILL: (size) => (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
    </svg>
  ),
  Plugin: (size) => (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  ),
  unknown: (size) => (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </svg>
  ),
}

function CapabilityTypeIcon({ type, t, size }: { type: CapabilityTypeKey; t: Translate; size: number }): ReactNode {
  const label = capabilityTypeAriaLabel(type, t)
  return (
    <span
      className="dshc-metric-tip-type-icon"
      data-kind={type}
      role="img"
      aria-label={label}
      title={label}
      style={{ width: `${String(size)}px`, height: `${String(size)}px` }}
    >
      {TYPE_ICON_BODY[type](size)}
    </span>
  )
}

/* --------------------------------------------------------------------------
 * 只读浮窗视图
 * ------------------------------------------------------------------------ */
function MetricTooltipView({ activeKey, anchor, getSource, t, tooltipId, icon, tooltipRef, onMouseEnter, onMouseLeave, onClose }: {
  activeKey: string
  anchor: HTMLElement
  getSource: () => MetricTooltipSource | undefined
  t: Translate
  tooltipId: string
  icon?: ((kind: MetricTooltipKind, source: MetricTooltipSource) => ReactNode) | undefined
  tooltipRef: React.RefObject<HTMLDivElement | null>
  onMouseEnter: () => void
  onMouseLeave: () => void
  onClose: () => void
}): ReactNode {
  const source = getSource()
  const runtime = source?.runtime
  const ticking = source?.kind === 'duration' && runtime !== undefined && metricTooltipTicking(runtime)
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!ticking) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1_000)
    return () => { window.clearInterval(timer) }
  }, [ticking, activeKey, runtime?.round, runtime?.startedAt])

  const content = source === undefined
    ? null
    : buildMetricTooltipContent(source, t, ticking ? now : Date.now())

  React.useLayoutEffect(() => {
    const el = tooltipRef.current
    if (el === null) return
    if (!anchor.isConnected) { onClose(); return }
    positionMetricTooltip(el, anchor)
  })

  React.useEffect(() => {
    if (source === undefined || content === null) onClose()
  }, [source, content, onClose])

  if (source === undefined || content === null) return null

  const iconNode = icon === undefined ? undefined : icon(content.kind, source)
  const level = content.kind === 'context' && source.contextUsage?.pct !== undefined
    ? (source.contextUsage.pct < 50 ? 'low' : source.contextUsage.pct < 80 ? 'mid' : 'high')
    : undefined
  const hasTokenList = content.tokens !== undefined && content.tokens.length > 0
  const hasAgentList = content.agents !== undefined && content.agents.length > 0
  const hasCapabilityList = content.capabilities !== undefined && content.capabilities.length > 0

  return (
    <div
      ref={tooltipRef}
      id={tooltipId}
      className="dshc-metric-tip"
      role="tooltip"
      data-kind={content.kind}
      data-placement="bottom"
      {...(level === undefined ? {} : { 'data-level': level })}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="dshc-metric-tip-head">
        {iconNode === undefined || iconNode === null ? null : <span className="dshc-metric-tip-icon" aria-hidden>{iconNode}</span>}
        <span className="dshc-metric-tip-title">{content.title}</span>
        {content.typeCounts !== undefined && content.typeCounts.length > 0 ? (
          <span className="dshc-metric-tip-kicker dshc-metric-tip-type-counts">
            {content.typeCounts.map(item => (
              <span key={item.type} className="dshc-metric-tip-type-count">
                <CapabilityTypeIcon type={item.type} t={t} size={11} />
                <span className="dshc-metric-tip-type-count-num">{String(item.count)}</span>
              </span>
            ))}
          </span>
        ) : content.kicker !== undefined && content.kicker !== '' ? (
          <span className="dshc-metric-tip-kicker">{content.kicker}</span>
        ) : null}
      </div>
      <div className="dshc-metric-tip-hero">{content.hero}</div>
      <div className="dshc-metric-tip-rule" />
      {content.rows.map((row, index) => (
        <div
          key={`${row.label}-${String(index)}`}
          className="dshc-metric-tip-row"
          {...(row.ariaLabel === undefined ? {} : { 'aria-label': row.ariaLabel })}
        >
          <span className="dshc-metric-tip-label">{row.label}</span>
          <span className="dshc-metric-tip-value">{row.value}</span>
        </div>
      ))}
      {content.notes.map((note, index) => (
        <div key={`note-${String(index)}`} className="dshc-metric-tip-note">{note}</div>
      ))}
      {hasTokenList ? (
        <>
          <div className="dshc-metric-tip-rule dshc-metric-tip-rule--list" />
          <div className="dshc-metric-tip-token-list" data-metric-tip-scroll="true">
            {content.tokens!.map((item, index) => (
              <div key={`${item.name}-${String(index)}`} className="dshc-metric-tip-token-row" aria-label={item.ariaLabel}>
                <span className="dshc-metric-tip-token-name">{item.name}</span>
                <span className="dshc-metric-tip-token-value">{item.value}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      {hasAgentList ? (
        <>
          <div className="dshc-metric-tip-rule dshc-metric-tip-rule--list" />
          <div className="dshc-metric-tip-agent-list" data-metric-tip-scroll="true">
            {content.agents!.map(agent => (
              <div key={agent.id} className="dshc-metric-tip-agent" data-tone={agent.tone}>
                <div className="dshc-metric-tip-agent-line">
                  <span className="dshc-metric-tip-agent-dot" data-tone={agent.tone} aria-hidden="true" />
                  <span className="dshc-metric-tip-agent-name">{agent.name}</span>
                  {agent.teammateBadge === undefined ? null : <span className="dshc-metric-tip-teammate">{agent.teammateBadge}</span>}
                  <span className="dshc-metric-tip-agent-status">{agent.statusLabel}</span>
                </div>
                {agent.taskText === undefined ? null : (
                  <div
                    className="dshc-metric-tip-agent-task"
                    data-tone={agent.taskTone ?? 'none'}
                    aria-label={agent.taskAriaLabel}
                  >{agent.taskText}</div>
                )}
                {agent.subText === undefined ? null : <div className="dshc-metric-tip-agent-sub">{agent.subText}</div>}
              </div>
            ))}
          </div>
        </>
      ) : null}
      {hasCapabilityList ? (
        <>
          <div className="dshc-metric-tip-capability-list" role="list" data-metric-tip-scroll="true">
            {content.capabilities!.map((item, index) => (
              <div key={`${item.name}-${String(index)}`} className="dshc-metric-tip-capability-row" role="listitem">
                {item.scope === null ? null : (
                  <span className="dshc-metric-tip-cap-tag" data-scope={item.scope}>{capabilityScopeLabel(item.scope, t)}</span>
                )}
                {item.type === null ? null : <CapabilityTypeIcon type={item.type} t={t} size={12} />}
                <span className="dshc-metric-tip-capability-name" title={item.name}>{item.name}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}

/* --------------------------------------------------------------------------
 * 控制器：hover/focus 时序、单一浮窗、Esc、滚动键盘、reposition
 * ------------------------------------------------------------------------ */
export function useMetricTooltipController(options: MetricTooltipControllerOptions): MetricTooltipController {
  const { t, icon } = options
  const [active, setActive] = React.useState<ActiveTip | null>(null)
  const activeRef = React.useRef<ActiveTip | null>(null)
  const sourcesRef = React.useRef(new Map<string, MetricTooltipSource>())
  const tooltipRef = React.useRef<HTMLDivElement | null>(null)
  const openTimerRef = React.useRef<number | undefined>(undefined)
  const closeTimerRef = React.useRef<number | undefined>(undefined)
  const pendingRef = React.useRef<{ key: string; anchor: HTMLElement } | null>(null)
  const touchAtRef = React.useRef(0)
  const tooltipId = `dshc-metric-tip-${React.useId().replace(/[^a-zA-Z0-9_-]/gu, '')}`

  const clearOpenTimer = React.useCallback((): void => {
    if (openTimerRef.current !== undefined) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = undefined
    }
  }, [])
  const clearCloseTimer = React.useCallback((): void => {
    if (closeTimerRef.current !== undefined) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = undefined
    }
  }, [])
  const commitActive = React.useCallback((next: ActiveTip | null): void => {
    activeRef.current = next
    setActive(current => {
      if (current === null && next === null) return current
      if (current !== null && next !== null && current.key === next.key && current.anchor === next.anchor) return current
      return next
    })
  }, [])

  const openNow = React.useCallback((key: string, anchor: HTMLElement): void => {
    const source = sourcesRef.current.get(key)
    if (source === undefined || !anchor.isConnected) return
    clearOpenTimer()
    clearCloseTimer()
    pendingRef.current = null
    if (activeRef.current !== null && activeRef.current.key === key && activeRef.current.anchor === anchor) return
    commitActive({ key, anchor })
  }, [clearOpenTimer, clearCloseTimer, commitActive])

  const scheduleClose = React.useCallback((): void => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = undefined
      clearOpenTimer()
      pendingRef.current = null
      commitActive(null)
    }, CLOSE_DELAY_MS)
  }, [clearCloseTimer, clearOpenTimer, commitActive])

  const close = React.useCallback((): void => {
    clearOpenTimer()
    clearCloseTimer()
    pendingRef.current = null
    commitActive(null)
  }, [clearOpenTimer, clearCloseTimer, commitActive])

  const touchRecent = (): boolean => Date.now() - touchAtRef.current < TOUCH_SUPPRESS_MS

  const enterChip = React.useCallback((key: string, anchor: HTMLElement): void => {
    if (touchRecent()) return
    clearCloseTimer()
    clearOpenTimer()
    pendingRef.current = null
    if (activeRef.current !== null && activeRef.current.key === key && activeRef.current.anchor === anchor) return
    const delay = activeRef.current !== null ? SWITCH_OPEN_DELAY_MS : HOVER_OPEN_DELAY_MS
    pendingRef.current = { key, anchor }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = undefined
      const pending = pendingRef.current
      pendingRef.current = null
      if (pending === null || pending.key !== key || pending.anchor !== anchor) return
      openNow(key, anchor)
    }, delay)
  }, [clearCloseTimer, clearOpenTimer, openNow])

  const leaveChip = React.useCallback((key: string): void => {
    if (pendingRef.current !== null && pendingRef.current.key === key) {
      clearOpenTimer()
      pendingRef.current = null
    }
    if (activeRef.current !== null) scheduleClose()
  }, [clearOpenTimer, scheduleClose])

  const focusChip = React.useCallback((key: string, anchor: HTMLElement): void => {
    if (touchRecent()) return
    clearOpenTimer()
    clearCloseTimer()
    pendingRef.current = null
    openNow(key, anchor)
  }, [clearOpenTimer, clearCloseTimer, openNow])

  const blurChip = React.useCallback((key: string): void => {
    if (activeRef.current !== null && activeRef.current.key === key) scheduleClose()
  }, [scheduleClose])

  const keyDownChip = React.useCallback((key: string, event: React.KeyboardEvent<HTMLElement>): void => {
    if (activeRef.current === null || activeRef.current.key !== key) return
    const scroll = tooltipRef.current?.querySelector<HTMLElement>('[data-metric-tip-scroll="true"]') ?? null
    if (scroll === null) return
    const page = Math.max(SCROLL_STEP_PX, Math.round((scroll.clientHeight || 240) * 0.8))
    let delta: number
    if (event.key === 'ArrowDown') delta = SCROLL_STEP_PX
    else if (event.key === 'ArrowUp') delta = -SCROLL_STEP_PX
    else if (event.key === 'PageDown') delta = page
    else if (event.key === 'PageUp') delta = -page
    else return
    event.preventDefault()
    const max = Math.max(0, scroll.scrollHeight - scroll.clientHeight)
    scroll.scrollTop = Math.max(0, Math.min(max, scroll.scrollTop + delta))
  }, [])

  // 触屏抑制：近 1s 内的 touchstart / touch pointerdown 不触发 hover/focus 浮窗。
  React.useEffect(() => {
    const markTouch = (event: Event): void => {
      const pointerType = (event as { pointerType?: unknown }).pointerType
      if (event.type === 'touchstart' || pointerType === 'touch') touchAtRef.current = Date.now()
    }
    document.addEventListener('touchstart', markTouch, true)
    document.addEventListener('pointerdown', markTouch, true)
    return () => {
      document.removeEventListener('touchstart', markTouch, true)
      document.removeEventListener('pointerdown', markTouch, true)
    }
  }, [])

  // 组件卸载：清掉所有计时器。
  React.useEffect(() => () => {
    clearOpenTimer()
    clearCloseTimer()
    pendingRef.current = null
  }, [clearOpenTimer, clearCloseTimer])

  // 每次渲染后检查锚点是否仍在 DOM（SSE 更新/筛选卸载 chip → 关闭）。
  React.useEffect(() => {
    const current = activeRef.current
    if (current !== null && !current.anchor.isConnected) {
      clearOpenTimer()
      clearCloseTimer()
      pendingRef.current = null
      commitActive(null)
    }
  })

  // 打开时：Esc 关闭（保留 chip 焦点）、resize/scroll(capture) 重新定位、出视口关闭。
  React.useEffect(() => {
    if (active === null) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    const reposition = (): void => {
      const current = activeRef.current
      if (current === null) return
      if (!current.anchor.isConnected) {
        close()
        return
      }
      const rect = current.anchor.getBoundingClientRect()
      const viewport = viewportSize()
      if (rect.bottom < 0 || rect.top > viewport.height || rect.right < 0 || rect.left > viewport.width) {
        close()
        return
      }
      const el = tooltipRef.current
      if (el !== null) positionMetricTooltip(el, current.anchor)
    }
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [active, close])

  const tooltip = active === null ? null : (
    <MetricTooltipView
      key={active.key}
      activeKey={active.key}
      anchor={active.anchor}
      getSource={() => sourcesRef.current.get(active.key)}
      t={t}
      tooltipId={tooltipId}
      icon={icon}
      tooltipRef={tooltipRef}
      onMouseEnter={clearCloseTimer}
      onMouseLeave={scheduleClose}
      onClose={close}
    />
  )

  const context = React.useMemo<MetricTooltipChipContext>(() => ({
    tooltipId,
    activeKey: active === null ? null : active.key,
    registerSource: (key, source) => { sourcesRef.current.set(key, source) },
    enterChip,
    leaveChip,
    focusChip,
    blurChip,
    keyDownChip,
  }), [active, tooltipId, enterChip, leaveChip, focusChip, blurChip, keyDownChip])

  return { context, tooltip, close }
}
