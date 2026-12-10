/**
 * 看板运行中卡片的实时活动块（Host `runtime.activity` 的展示层）。
 *
 * 详细卡：第一行工具名 + 参数摘要，第二行状态 + 距今时长，固定 3 行迷你时间线；
 * hover/键盘聚焦在卡片内绝对定位展开「本轮工具轨迹」（≤5 条），不占文档流、不撑高卡片。
 * 紧凑卡：只在工作区行右侧放「脉冲点 + 工具名」，不新增行。
 *
 * 只对 running 卡挂载（由 BoardPage 控制），活动数据完全来自已下发的 runtime，
 * hover 不触发网络请求。
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import {
  ACTIVITY_TIMELINE_ROWS,
  deriveActivityView,
  formatActivityAge,
  formatToolDuration,
  toolElapsedMs,
  toolErrorDetail,
  toolStatusText,
  type ActivityView,
} from './activity'
import type { ConnectionPhase, TaskRoundActivityView, TaskRuntimeView, TaskToolActivityView } from './types'

type Translate = (key: string, vars?: Record<string, string | number>) => string

export interface BoardActivityProps {
  runtime: TaskRuntimeView
  activity: TaskRoundActivityView
  connection: ConnectionPhase
  t: Translate
}

const POPOVER_CLOSE_DELAY_MS = 160

/** 每秒自增的 now；只为已挂载的运行中卡片起 interval（其它卡不挂载本组件）。 */
function useActivityNow(active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!active) {
      setNow(Date.now())
      return undefined
    }
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1_000)
    return () => { window.clearInterval(timer) }
  }, [active])
  return now
}

function ToolStatusIcon({ status }: { status: TaskToolActivityView['status'] }): ReactNode {
  if (status === 'running') {
    return (
      <svg className="dshc-activity-glyph" viewBox="0 0 12 12" width="10" height="10" aria-hidden focusable="false">
        <circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.4 1.8" />
      </svg>
    )
  }
  if (status === 'done') {
    return (
      <svg className="dshc-activity-glyph" viewBox="0 0 12 12" width="10" height="10" aria-hidden focusable="false">
        <path d="M2.6 6.2 4.9 8.5 9.4 3.9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  return (
    <svg className="dshc-activity-glyph" viewBox="0 0 12 12" width="10" height="10" aria-hidden focusable="false">
      <path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function TimelineRow({ entry, now, t }: { entry: TaskToolActivityView; now: number; t: Translate }): ReactNode {
  const duration = formatToolDuration(toolElapsedMs(entry, now))
  return (
    <li className="dshc-activity-row" data-status={entry.status} title={`${entry.name} · ${entry.detail}`}>
      <span className="dshc-activity-row-icon" aria-hidden><ToolStatusIcon status={entry.status} /></span>
      <span className="dshc-activity-row-name">{entry.name}</span>
      <span className="dshc-activity-row-detail">{entry.detail}</span>
      <span className="dshc-activity-row-time">{duration}</span>
    </li>
  )
}

function TimelineSlot({ entry, now, t }: { entry: TaskToolActivityView | undefined; now: number; t: Translate }): ReactNode {
  if (entry !== undefined) return <TimelineRow entry={entry} now={now} t={t} />
  return (
    <li className="dshc-activity-row" data-empty="true" aria-hidden>
      <span className="dshc-activity-empty-line" />
    </li>
  )
}

function PopoverRow({ entry, now, t }: { entry: TaskToolActivityView; now: number; t: Translate }): ReactNode {
  const duration = formatToolDuration(toolElapsedMs(entry, now))
  const at = entry.endedAt ?? entry.startedAt
  const age = formatActivityAge(Math.max(0, now - at))
  const error = toolErrorDetail(entry)
  return (
    <li className="dshc-activity-pop-row" data-status={entry.status}>
      <span className="dshc-activity-pop-icon" aria-hidden><ToolStatusIcon status={entry.status} /></span>
      <span className="dshc-activity-pop-body">
        <span className="dshc-activity-pop-title">
          <span className="dshc-activity-pop-name">{entry.name}</span>
          {entry.detail === '' ? null : <span className="dshc-activity-pop-detail">{entry.detail}</span>}
        </span>
        <span className="dshc-activity-pop-meta">
          <span>{toolStatusText(entry, t)}</span>
          {duration === '' || entry.status === 'running' ? null : <span>{duration}</span>}
          <span>{t('board.activity.ago', { time: age })}</span>
          {error === '' ? null : <span className="dshc-activity-pop-error" title={error}>{error}</span>}
        </span>
      </span>
    </li>
  )
}

function ActivityPopover({ view, entries, now, t }: {
  view: ActivityView
  entries: readonly TaskToolActivityView[]
  now: number
  t: Translate
}): ReactNode {
  const foot = view.updatedText === ''
    ? view.status
    : `${view.updatedText} · ${view.status}`
  return (
    <div className="dshc-activity-popover" data-tone={view.tone} role="tooltip">
      <div className="dshc-activity-popover-head">
        <span className="dshc-activity-popover-title">{t('board.activity.popoverTitle')}</span>
        <span className="dshc-activity-popover-count">{t('board.activity.count', { n: view.toolCalls })}</span>
      </div>
      {entries.length === 0
        ? <div className="dshc-activity-popover-empty">{t('board.activity.noEvents')}</div>
        : (
          <ul className="dshc-activity-pop-list">
            {entries.map((entry) => <PopoverRow key={entry.callId} entry={entry} now={now} t={t} />)}
          </ul>
        )}
      <div className="dshc-activity-popover-foot">{foot}</div>
    </div>
  )
}

/** 详细卡活动块：固定 3 行时间线 + hover 浮层。 */
export function BoardActivity({ runtime, activity, connection, t }: BoardActivityProps): ReactNode {
  // 只挂在 running 卡上；时长/年龄持续自增，回合结束后也保留「多久以前」。
  const now = useActivityNow(true)
  const view = deriveActivityView({ activity, runtime, connection, now, t })
  const [open, setOpen] = React.useState(false)
  const [placement, setPlacement] = React.useState<'below' | 'above'>('below')
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const closeTimer = React.useRef<number | undefined>(undefined)

  const cancelClose = (): void => {
    if (closeTimer.current === undefined) return
    window.clearTimeout(closeTimer.current)
    closeTimer.current = undefined
  }
  const openPopover = (): void => {
    cancelClose()
    const root = rootRef.current
    if (root !== null && typeof root.getBoundingClientRect === 'function') {
      const body = root.closest('.dshc-board-column-body') as HTMLElement | null
      const rect = root.getBoundingClientRect()
      const bodyRect = body?.getBoundingClientRect()
      const spaceBelow = (bodyRect?.bottom ?? window.innerHeight) - rect.bottom
      const spaceAbove = rect.top - (bodyRect?.top ?? 0)
      setPlacement(spaceBelow < 230 && spaceAbove > spaceBelow ? 'above' : 'below')
    }
    setOpen(true)
  }
  const scheduleClose = (): void => {
    cancelClose()
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = undefined
      setOpen(false)
    }, POPOVER_CLOSE_DELAY_MS)
  }
  React.useEffect(() => () => { cancelClose() }, [])

  const timeline: Array<TaskToolActivityView | undefined> = [...view.timeline]
  while (timeline.length < ACTIVITY_TIMELINE_ROWS) timeline.push(undefined)

  return (
    <div
      ref={rootRef}
      className="dshc-activity"
      data-tone={view.tone}
      data-phase={view.phase}
      data-state={view.stopped ? 'stopped' : view.connectionLost ? 'disconnected' : view.stalled ? 'stalled' : 'live'}
      data-open={open ? 'true' : 'false'}
      tabIndex={0}
      role="group"
      aria-label={view.title}
      onMouseEnter={openPopover}
      onMouseLeave={scheduleClose}
      onFocus={openPopover}
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && rootRef.current?.contains(next)) return
        scheduleClose()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        setOpen(false)
      }}
      onClick={(event) => { event.stopPropagation() }}
    >
      <div className="dshc-activity-head">
        <span className="dshc-activity-pulse" data-tone={view.tone} aria-hidden />
        <span className="dshc-activity-name" data-kind={view.tool === undefined ? 'phase' : 'tool'}>{view.headline}</span>
        {view.detail === '' ? null : <span className="dshc-activity-detail">{view.detail}</span>}
      </div>
      <div className="dshc-activity-meta">
        {view.status === '' ? null : <span className="dshc-activity-status" data-tone={view.tone}>{view.status}</span>}
        {view.status === '' || view.ageText === '' ? null : <span className="dshc-board-card-sep" aria-hidden>·</span>}
        {view.ageText === '' ? null : <span className="dshc-activity-age">{view.ageText}</span>}
      </div>
      <ul className="dshc-activity-timeline" aria-label={t('board.activity.timelineLabel')}>
        {timeline.map((entry, index) => (
          <TimelineSlot key={entry?.callId ?? `empty_${String(index)}`} entry={entry} now={now} t={t} />
        ))}
      </ul>
      {open
        ? (
          <div
            className="dshc-activity-popover-anchor"
            data-placement={placement}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
          >
            <ActivityPopover view={view} entries={view.all} now={now} t={t} />
          </div>
        )
        : null}
    </div>
  )
}

/** 紧凑卡活动指示：单行脉冲点 + 工具名，不新增行。 */
export function BoardActivityCompact({ runtime, activity, connection, t }: BoardActivityProps): ReactNode {
  const now = useActivityNow(runtime.sessionRunning === true && runtime.sessionLive !== false)
  const view = deriveActivityView({ activity, runtime, connection, now, t })
  return (
    <span
      className="dshc-activity-compact"
      data-tone={view.tone}
      data-state={view.stopped ? 'stopped' : view.connectionLost ? 'disconnected' : view.stalled ? 'stalled' : 'live'}
      title={view.title}
      aria-label={view.title}
    >
      <span className="dshc-activity-pulse" data-tone={view.tone} aria-hidden />
      <span className="dshc-activity-compact-text">{view.compactText}</span>
    </span>
  )
}
