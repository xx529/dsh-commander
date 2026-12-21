/**
 * 任务卡 C「进度徽章」：闭合态是一个可点的小徽章（Timeline / 微进度条 / 整数百分比 /
 * 当前阶段），点击后在 BoardPage 根层弹出 364px 的浮层（不受列容器 overflow 裁剪）。
 * 只有 running / blocked + Host 已下发的 workTimeline 才会被 BoardPage 渲染。
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import type { WorkTimelineStage, WorkTimelineView } from './types'
import {
  flattenWorkTimelineStages,
  formatWorkTimelineUpdatedAt,
  workTimelineFocus,
  workTimelineFocusKey,
  workTimelinePartPercent,
  workTimelinePercent,
  workTimelineStats,
} from './work-timeline'

type Translate = (key: string, vars?: Record<string, string | number>) => string

const PART_ORDER = ['done', 'active', 'pending', 'blocked'] as const

const ICON_TIMELINE = (
  <svg className="dshc-wtl-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    <path d="M3.5 4.75v2M3.5 9.25v2" />
    <circle cx="3.5" cy="3.5" r="1.25" />
    <circle cx="3.5" cy="8" r="1.25" />
    <circle cx="3.5" cy="12.5" r="1.25" />
    <path d="M7 3.5h6M7 8h4M7 12.5h6" />
  </svg>
)
const ICON_CHECK = (
  <svg className="dshc-wtl-check" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    <path d="m2.6 6.2 2.1 2.1 4.7-4.8" />
  </svg>
)
const ICON_CHEVRON = (
  <svg className="dshc-wtl-chevron" viewBox="0 0 14 14" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    <path d="m3.5 5.2 3.5 3.5 3.5-3.5" />
  </svg>
)
const ICON_CLOSE = (
  <svg viewBox="0 0 14 14" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden focusable="false">
    <path d="M3.2 3.2l7.6 7.6M10.8 3.2l-7.6 7.6" />
  </svg>
)

function markerFor(status: WorkTimelineStage['status']): ReactNode {
  if (status === 'done') return ICON_CHECK
  if (status === 'blocked') return <span className="dshc-wtl-warn" aria-hidden="true" />
  if (status === 'paused') return <span className="dshc-wtl-pause" aria-hidden="true" />
  return <span className="dshc-wtl-dot" aria-hidden="true" />
}

function partWidth(fraction: number): string {
  const value = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0
  return `${String(value * 100)}%`
}

/** 只读分段条：四色语义与 DSH Timeline 原生一致（pending 用轨道色，blocked 斜纹）。 */
function WorkTimelineBar({ timeline, size, t }: { timeline: WorkTimelineView; size: 'mini' | 'lg'; t: Translate }): ReactNode {
  const pct = workTimelinePercent(timeline.progress)
  return (
    <span
      className="dshc-wtl-bar"
      data-size={size}
      role={size === 'mini' ? undefined : 'progressbar'}
      aria-hidden={size === 'mini' ? true : undefined}
      aria-label={size === 'mini' ? undefined : t('board.workTimeline.triggerAria', {
        percent: String(pct), done: String(workTimelineStats(timeline).done), total: String(workTimelineStats(timeline).total),
      })}
      aria-valuemin={size === 'mini' ? undefined : 0}
      aria-valuemax={size === 'mini' ? undefined : 100}
      aria-valuenow={size === 'mini' ? undefined : pct}
    >
      {PART_ORDER.map((part) => {
        const fraction = timeline.parts[part]
        if (!(fraction > 0)) return null
        return <span key={part} className="dshc-wtl-seg" data-part={part} style={{ width: partWidth(fraction) }} />
      })}
    </span>
  )
}

/** 闭合态徽章。点击回调把真实 button 元素交给 BoardPage 作为浮层锚点。 */
export function WorkTimelineBadge({ taskId, timeline, t, open, onToggle }: {
  taskId: string
  timeline: WorkTimelineView
  t: Translate
  open: boolean
  onToggle: (anchor: HTMLButtonElement) => void
}): ReactNode {
  const stats = workTimelineStats(timeline)
  const pct = workTimelinePercent(timeline.progress)
  const focus = workTimelineFocus(timeline)
  const triggerText = t('board.workTimeline.triggerAria', { percent: String(pct), done: String(stats.done), total: String(stats.total) })
  const focusText = focus.kind === 'done'
    ? t('board.workTimeline.allDone', { total: String(stats.total) })
    : `${t(workTimelineFocusKey(focus))} ${focus.title ?? ''}`.trim()
  return (
    <button
      type="button"
      className="dshc-wtl-badge"
      data-task-id={taskId}
      data-status={focus.kind}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`${triggerText} · ${focusText}`}
      title={t('board.workTimeline.open')}
      onClick={(event) => { event.stopPropagation(); onToggle(event.currentTarget) }}
    >
      <span className="dshc-wtl-top">
        <span className="dshc-wtl-brand">{ICON_TIMELINE}<span className="dshc-wtl-brand-word">{t('board.workTimeline.title')}</span></span>
        <WorkTimelineBar timeline={timeline} size="mini" t={t} />
        <span className="dshc-wtl-pct"><strong>{pct}</strong><span>%</span></span>
        {ICON_CHEVRON}
      </span>
      <span className="dshc-wtl-focus" data-status={focus.kind}>
        {focus.kind === 'done'
          ? <><span className="dshc-wtl-focus-mark">{ICON_CHECK}</span><span className="dshc-wtl-focus-title">{t('board.workTimeline.allDone', { total: String(stats.total) })}</span></>
          : <>
              <span className="dshc-wtl-focus-mark">{markerFor(focus.kind === 'pending' ? 'pending' : focus.kind)}</span>
              <span className="dshc-wtl-focus-prefix">{t(workTimelineFocusKey(focus))}</span>
              <span className="dshc-wtl-focus-title">{focus.title}</span>
              {focus.more > 0 ? <span className="dshc-wtl-focus-more">+{focus.more}</span> : null}
            </>}
      </span>
    </button>
  )
}

function positionPopover(popover: HTMLDivElement, anchor: HTMLButtonElement): void {
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 1024
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 768
  const margin = 12
  const rect = anchor.getBoundingClientRect()
  // 列内滚动/筛选后锚点已不可见：不把浮层钉在屏幕边角，直接关掉（调用方监听不到时由外层再验）。
  if (rect.bottom < 0 || rect.top > viewportHeight || rect.right < 0 || rect.left > viewportWidth) return
  const width = popover.offsetWidth
  const height = popover.offsetHeight
  let left = Math.max(margin, Math.min(rect.left, viewportWidth - width - margin))
  let top = rect.bottom + 8
  let placement: 'bottom' | 'top' = 'bottom'
  if (top + height > viewportHeight - margin) {
    const above = rect.top - height - 8
    if (above >= margin) {
      top = above
      placement = 'top'
    } else {
      top = Math.max(margin, viewportHeight - height - margin)
      placement = top < rect.top ? 'top' : 'bottom'
    }
  }
  popover.dataset.placement = placement
  popover.style.left = `${String(Math.round(left))}px`
  popover.style.top = `${String(Math.round(top))}px`
  const arrow = Math.max(18, Math.min(width - 18, rect.left + Math.min(42, rect.width / 2) - left))
  popover.style.setProperty('--dshc-wtl-arrow-x', `${String(Math.round(arrow))}px`)
  popover.dataset.ready = 'true'
}

/**
 * 锚定在徽章上的只读详情浮层。放在 BoardPage 根节点下（列滚动容器之外），
 * `position: fixed` + 视口夹取；Esc / 关闭按钮把焦点还给徽章，点外只关闭。
 */
export function WorkTimelinePopover({ timeline, taskTitle, anchor, t, onClose }: {
  timeline: WorkTimelineView
  taskTitle: string
  anchor: HTMLButtonElement
  t: Translate
  onClose: () => void
}): ReactNode {
  const popoverRef = React.useRef<HTMLDivElement>(null)
  const closeRef = React.useRef<HTMLButtonElement>(null)
  const titleId = React.useId()
  const stats = workTimelineStats(timeline)
  const pct = workTimelinePercent(timeline.progress)
  const flat = flattenWorkTimelineStages(timeline.stages)
  const updated = formatWorkTimelineUpdatedAt(timeline.updatedAt)

  const closeAndRestore = React.useCallback((): void => {
    if (anchor.isConnected) anchor.focus()
    onClose()
  }, [anchor, onClose])

  const reposition = React.useCallback((): void => {
    const popover = popoverRef.current
    if (popover === null) return
    if (!anchor.isConnected) { onClose(); return }
    positionPopover(popover, anchor)
  }, [anchor, onClose])

  React.useLayoutEffect(() => {
    reposition()
  }, [reposition, timeline])

  React.useEffect(() => {
    closeRef.current?.focus()
  }, [])

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeAndRestore()
    }
    const onPointerDown = (event: Event): void => {
      const target = event.target
      if (target instanceof Node && (popoverRef.current?.contains(target) === true || anchor.contains(target))) return
      onClose()
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [anchor, closeAndRestore, onClose, reposition])

  return (
    <div
      ref={popoverRef}
      className="dshc-wtl-pop"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
    >
      <div className="dshc-wtl-pop-head">
        <span className="dshc-wtl-brand" id={titleId}>{ICON_TIMELINE}<span>{t('board.workTimeline.title')}</span></span>
        <button ref={closeRef} type="button" className="dshc-wtl-pop-close" aria-label={t('board.workTimeline.close')} title={t('board.workTimeline.close')} onClick={(event) => { event.stopPropagation(); closeAndRestore() }}>
          {ICON_CLOSE}
        </button>
      </div>
      <div className="dshc-wtl-plan">
        <span className="dshc-wtl-plan-label">{t('board.workTimeline.plan')}</span>
        <span className="dshc-wtl-plan-title" title={timeline.planTitle}>{timeline.planTitle}</span>
      </div>
      <div className="dshc-wtl-overview">
        <span className="dshc-wtl-score">{pct}<span>%</span></span>
        <span className="dshc-wtl-overview-meta">
          <strong>{t('board.workTimeline.overview', { done: String(stats.done), total: String(stats.total) })}</strong>
          <span title={taskTitle}>{taskTitle}</span>
        </span>
      </div>
      <WorkTimelineBar timeline={timeline} size="lg" t={t} />
      <div className="dshc-wtl-legend" aria-label={t('board.workTimeline.detailsAria')}>
        {PART_ORDER.map((part) => {
          const fraction = timeline.parts[part]
          return (
            <span key={part} className="dshc-wtl-legend-item" data-part={part} data-zero={fraction <= 0 ? 'true' : 'false'}>
              <i aria-hidden="true" />
              <span>{t(`board.workTimeline.legend.${part}`)}</span>
              <b>{workTimelinePartPercent(fraction)}%</b>
            </span>
          )
        })}
      </div>
      <div className="dshc-wtl-rule" />
      <div className="dshc-wtl-section">
        <div className="dshc-wtl-section-title">
          <span>{t('board.workTimeline.stages')}</span>
          <strong>{t('board.workTimeline.stagesDone', { done: String(stats.done), total: String(stats.total) })}</strong>
        </div>
        <ol className="dshc-wtl-stages">
          {flat.map(({ stage, depth }) => {
            const showState = stage.status === 'active' || stage.status === 'blocked' || stage.status === 'paused'
            const showNote = showState && stage.note !== undefined && stage.note !== ''
            return (
              <li
                key={stage.id}
                className="dshc-wtl-stage"
                data-status={stage.status}
                data-depth={depth}
                style={{ '--dshc-wtl-depth': String(depth) } as React.CSSProperties}
              >
                <span className="dshc-wtl-marker" aria-hidden="true">{markerFor(stage.status)}</span>
                <div className="dshc-wtl-stage-body">
                  <div className="dshc-wtl-stage-title-row">
                    <span className="dshc-wtl-stage-title" title={stage.note ? `${stage.title}\n${stage.note}` : stage.title}>{stage.title}</span>
                    {showState ? <span className="dshc-wtl-state" data-status={stage.status}>{t(`board.workTimeline.state.${stage.status}`)}</span> : null}
                  </div>
                  {showNote ? <div className="dshc-wtl-note">{stage.note}</div> : null}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
      <div className="dshc-wtl-pop-foot">
        <span>{t('board.workTimeline.source')}</span>
        <span>{updated === '' ? '' : t('board.workTimeline.updated', { time: updated })}</span>
      </div>
    </div>
  )
}
