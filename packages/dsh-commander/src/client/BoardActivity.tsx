/**
 * 看板运行中卡片的实时活动块（Host `runtime.activity` 的展示层）。
 *
 * 折叠态（默认）：一行 `工具名 参数摘要 · 状态 · 时间`，不占额外高度。
 * 点击该行展开最近 5 条工具轨迹；再次点击 / 点外部 / Esc 收起。展开/收起用高度过渡，
 * 新工具进入时新行滑入、旧行由 FLIP transform 下推；prefers-reduced-motion 下直接跳变。
 * 工具时间：进行中每秒自增（只有该行组件起 interval），已结束固定为实际耗时；
 * 缺 endTime 时只显示「已完成」，不显示递增时间。
 * 紧凑卡仍只有「脉冲点 + 工具名」，不撑高卡片。
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import {
  ACTIVITY_ROW_HEIGHT,
  activityMotionOf,
  deriveActivityView,
  finishedDurationOf,
  formatToolDuration,
  toolErrorDetail,
  toolStatusText,
} from './activity'
import type { ConnectionPhase, TaskRoundActivityView, TaskRuntimeView, TaskToolActivityView } from './types'

type Translate = (key: string, vars?: Record<string, string | number>) => string

export interface BoardActivityProps {
  runtime: TaskRuntimeView
  activity: TaskRoundActivityView
  connection: ConnectionPhase
  t: Translate
}

/** prefers-reduced-motion：初始读一次，并跟随系统设置变化。 */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = (): void => { setReduced(media.matches) }
    media.addEventListener?.('change', update)
    return () => { media.removeEventListener?.('change', update) }
  }, [])
  return reduced
}

/** 只为「回合在跑且没有进行中工具」的情况起 stall 检测 interval（工具时间另有 LiveTime）。 */
function useStallNow(active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!active) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1_000)
    return () => { window.clearInterval(timer) }
  }, [active])
  return now
}

/** 进行中工具的实时耗时：只有这个小组件每秒重渲染，已完成行不参与。 */
function LiveTime({ startedAt, className }: { startedAt: number; className?: string | undefined }): ReactNode {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!(startedAt > 0)) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1_000)
    return () => { window.clearInterval(timer) }
  }, [startedAt])
  if (!(startedAt > 0)) return null
  return <span className={className}>{formatToolDuration(Math.max(0, now - startedAt))}</span>
}

/** 一条工具的显示时间：进行中用 LiveTime，已完成用固定耗时（缺失则什么都不显示）。 */
function ToolTime({ entry, className }: { entry: TaskToolActivityView; className?: string | undefined }): ReactNode {
  if (entry.status === 'running') return <LiveTime startedAt={entry.startedAt} className={className} />
  const duration = finishedDurationOf(entry)
  if (duration === undefined) return null
  return <span className={className}>{formatToolDuration(duration)}</span>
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

function Chevron({ expanded }: { expanded: boolean }): ReactNode {
  return (
    <svg className="dshc-activity-chevron" viewBox="0 0 12 12" width="10" height="10" aria-hidden focusable="false">
      <path
        d={expanded ? 'M3 7.2 6 4.2l3 3' : 'M3 4.8 6 7.8l3-3'}
        fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  )
}

interface RecentRowProps {
  entry: TaskToolActivityView
  fresh: boolean
  t: Translate
  register: (callId: string, element: HTMLLIElement | null) => void
}

/** 展开列表的一条：默认在同一条数据上不重渲染（父级 stall tick 不更新已完成行）。 */
const RecentRow = React.memo(function RecentRow({ entry, fresh, t, register }: RecentRowProps): ReactNode {
  const error = toolErrorDetail(entry)
  return (
    <li
      ref={(element) => { register(entry.callId, element) }}
      className="dshc-activity-row"
      data-status={entry.status}
      data-fresh={fresh ? 'true' : 'false'}
      title={error === '' ? `${entry.name} · ${entry.detail}` : `${entry.name} · ${entry.detail} · ${error}`}
    >
      <span
        className="dshc-activity-row-icon dshc-activity-status-icon"
        data-status={entry.status}
        role="img"
        aria-label={toolStatusText(entry, t)}
      ><ToolStatusIcon status={entry.status} /></span>
      <span className="dshc-activity-row-name">{entry.name}</span>
      <span className="dshc-activity-row-detail">
        {entry.detailSource === 'description' ? <span className="dshc-activity-desc-dot" aria-hidden>· </span> : null}
        {entry.detail}
      </span>
      <ToolTime entry={entry} className="dshc-activity-row-time" />
    </li>
  )
})

/** 详细卡活动块：默认一行，点击展开最近 5 条工具轨迹。 */
export function BoardActivity({ runtime, activity, connection, t }: BoardActivityProps): ReactNode {
  const reducedMotion = useReducedMotion()
  const motion = activityMotionOf(reducedMotion)
  const hasRunningTool = activity.recent.some((entry) => entry.status === 'running')
  const now = useStallNow(runtime.sessionRunning === true && runtime.sessionLive !== false && !hasRunningTool)
  const view = deriveActivityView({ activity, runtime, connection, now, t })
  const rows = view.all
  const expandable = rows.length > 1
  const [expanded, setExpanded] = React.useState(false)
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const rowElements = React.useRef<Map<string, HTMLLIElement>>(new Map())
  const previousTops = React.useRef<Map<string, number>>(new Map())
  const idsKey = JSON.stringify(rows.map((entry) => entry.callId))

  const registerRow = React.useCallback((callId: string, element: HTMLLIElement | null): void => {
    if (element === null) rowElements.current.delete(callId)
    else rowElements.current.set(callId, element)
  }, [])

  // 新工具：进入动画只做一次，且保留 ≥280ms，避免连续事件把动画中途撤掉。
  const seen = React.useRef<Set<string>>(new Set(rows.map((entry) => entry.callId)))
  const [fresh, setFresh] = React.useState<ReadonlySet<string>>(() => new Set())
  const freshTimer = React.useRef<number | undefined>(undefined)
  React.useEffect(() => {
    const currentIds = rows.map((entry) => entry.callId)
    const added = currentIds.filter((id) => !seen.current.has(id))
    seen.current = new Set(currentIds)
    if (added.length === 0) return undefined
    setFresh((previous) => {
      const next = new Set(previous)
      for (const id of added) next.add(id)
      return next
    })
    if (freshTimer.current !== undefined) window.clearTimeout(freshTimer.current)
    freshTimer.current = window.setTimeout(() => {
      freshTimer.current = undefined
      setFresh(new Set())
    }, 280)
    return undefined
  }, [idsKey])
  React.useEffect(() => () => {
    if (freshTimer.current !== undefined) window.clearTimeout(freshTimer.current)
  }, [])

  // 点外部 / Esc 收起（只在展开时挂监听）。
  React.useEffect(() => {
    if (!expanded) return undefined
    const onPointerDown = (event: Event): void => {
      const root = rootRef.current
      const target = event.target
      if (root !== null && target instanceof Node && root.contains(target)) return
      setExpanded(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setExpanded(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [expanded])

  // FLIP：新行插入导致旧行下移时，先反向 transform 再过渡回 0；reduced-motion 直接跳过。
  React.useLayoutEffect(() => {
    const nextTops = new Map<string, number>()
    for (const [callId, element] of rowElements.current) nextTops.set(callId, element.offsetTop)
    if (motion === 'animated') {
      for (const [callId, element] of rowElements.current) {
        const before = previousTops.current.get(callId)
        const after = nextTops.get(callId)
        if (before === undefined || after === undefined || before === after) continue
        element.style.transition = 'none'
        element.style.transform = `translateY(${String(before - after)}px)`
        // 强制一次排版，让浏览器把反向位移记为动画起点。
        void element.offsetHeight
        element.style.transition = 'transform 200ms cubic-bezier(.4, 0, .2, 1)'
        element.style.transform = ''
      }
    } else {
      // 运行中切换 reduced-motion：清掉可能残留的 FLIP 内联样式。
      for (const element of rowElements.current.values()) {
        element.style.transition = 'none'
        element.style.transform = ''
      }
    }
    previousTops.current = nextTops
  }, [idsKey, expanded, motion])

  const toggle = (): void => {
    if (!expandable) return
    setExpanded((value) => !value)
  }

  return (
    <div
      ref={rootRef}
      className="dshc-activity"
      data-tone={view.tone}
      data-phase={view.phase}
      data-state={view.stopped ? 'stopped' : view.connectionLost ? 'disconnected' : view.stalled ? 'stalled' : 'live'}
      data-expanded={expanded ? 'true' : 'false'}
      data-motion={motion}
      data-expandable={expandable ? 'true' : 'false'}
      role="group"
      aria-label={view.title}
      onClick={(event) => { event.stopPropagation() }}
    >
      <button
        type="button"
        className="dshc-activity-line"
        aria-expanded={expandable ? expanded : undefined}
        aria-label={expanded ? t('board.activity.collapse') : t('board.activity.expand')}
        tabIndex={expandable ? 0 : -1}
        onClick={(event) => {
          event.stopPropagation()
          toggle()
        }}
      >
        {view.tool === undefined ? (
          <span className="dshc-activity-pulse" data-tone={view.tone} aria-hidden />
        ) : (
          <span
            className="dshc-activity-status-icon"
            data-status={view.tool.status}
            role="img"
            aria-label={view.status}
          ><ToolStatusIcon status={view.tool.status} /></span>
        )}
        {expanded ? (
          <>
            <span className="dshc-activity-name" data-kind="phase">{t('board.activity.popoverTitle')}</span>
            <span className="dshc-activity-count">{t('board.activity.count', { n: view.toolCalls })}</span>
          </>
        ) : (
          <>
            <span className="dshc-activity-name" data-kind={view.tool === undefined ? 'phase' : 'tool'}>{view.headline}</span>
            {view.detail === '' ? null : (
              <span className="dshc-activity-detail">
                {view.tool?.detailSource === 'description' ? <span className="dshc-activity-desc-dot" aria-hidden>· </span> : null}
                {view.detail}
              </span>
            )}
            {(view.stopped || view.connectionLost || view.stalled) && view.status !== '' ? (
              <>
                <span className="dshc-activity-sep" aria-hidden>·</span>
                <span className="dshc-activity-status" data-tone={view.tone}>{view.status}</span>
              </>
            ) : null}
            {view.tool === undefined ? null : (
              <>
                <span className="dshc-activity-sep" aria-hidden>·</span>
                <ToolTime entry={view.tool} className="dshc-activity-time" />
              </>
            )}
          </>
        )}
        {expandable ? <Chevron expanded={expanded} /> : null}
      </button>
      <div
        className="dshc-activity-expand"
        data-open={expanded ? 'true' : 'false'}
        style={{ height: expanded ? rows.length * ACTIVITY_ROW_HEIGHT : 0 }}
        aria-hidden={!expanded}
      >
        <ul className="dshc-activity-list" aria-label={t('board.activity.timelineLabel')}>
          {rows.map((entry) => (
            <RecentRow
              key={entry.callId}
              entry={entry}
              fresh={expanded && motion === 'animated' && fresh.has(entry.callId)}
              t={t}
              register={registerRow}
            />
          ))}
        </ul>
      </div>
    </div>
  )
}

/** 紧凑卡活动指示：单行脉冲点 + 工具名，不新增行、不再起 interval。 */
export function BoardActivityCompact({ runtime, activity, connection, t }: BoardActivityProps): ReactNode {
  const view = deriveActivityView({ activity, runtime, connection, now: Date.now(), t })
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
