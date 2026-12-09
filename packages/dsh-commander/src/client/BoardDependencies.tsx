/**
 * Board dependency affordances (2026-11-24 design): the card gate answers
 * "how many prerequisites are left", and the SVG overlay draws the chain while
 * a card is hovered or its drawer is open. Read-only: no state writes.
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import {
  DEPENDENCY_LABEL_FULL_MIN_WIDTH, DEPENDENCY_LABEL_GLYPH_WIDTH, DEPENDENCY_LABEL_HEIGHT,
  dependencyClosure, dependencyEdgeCurve, dependencyEdgeLabelWidth, dependencyEdgePath, dependencyEdgesOf,
  placeDependencyLabel, statusLabelKey,
} from './board'
import type { BoardCardBox, DependencyLabelBox } from './board'
import type { TaskView } from './types'

type Translate = (key: string, vars?: Record<string, string | number>) => string

/** Collapsible prerequisite list shown on every card that has dependencies. */
export function DependencyGate({
  task, taskById, t, expanded, onToggle,
}: {
  task: TaskView
  taskById: ReadonlyMap<string, TaskView>
  t: Translate
  expanded: boolean
  onToggle: () => void
}): ReactNode {
  const deps = task.dependsOn ?? []
  const waiting = new Set(task.waitingFor ?? [])
  const waitingCount = deps.filter((id) => waiting.has(id)).length
  const doneCount = deps.length - waitingCount
  const ready = waitingCount === 0
  const pct = deps.length === 0 ? 0 : Math.round((doneCount / deps.length) * 100)
  const ordered = [...deps].sort((a, b) => Number(waiting.has(b)) - Number(waiting.has(a)))
  if (deps.length === 0) return null
  return (
    <div className="dshc-dep-gate" data-ready={ready} data-empty="false">
      <div className="dshc-dep-gate-head">
        <span className="dshc-dep-gate-label">{t('board.card.prereq', { done: doneCount, total: deps.length })}</span>
        <span className="dshc-dep-gate-bar" aria-hidden="true"><i style={{ width: `${String(pct)}%` }} /></span>
        <span className="dshc-dep-gate-state" data-ready={ready}>
          {ready ? t('board.card.depsReady') : t('board.card.remaining', { n: waitingCount })}
        </span>
        <button
          type="button"
          className="dshc-dep-gate-toggle"
          aria-expanded={expanded}
          onClick={(event) => { event.stopPropagation(); onToggle() }}
        >
          {expanded ? t('board.card.collapseDeps') : t('board.card.expandDeps')}
        </button>
      </div>
      {expanded ? (
        <ul className="dshc-dep-gate-list" data-expanded="true">
          {ordered.map((id) => {
            const dep = taskById.get(id)
            const ok = !waiting.has(id)
            return (
              <li key={id} data-ok={ok} data-status={dep?.status ?? 'archived'}>
                <i className="dshc-dep-dot" data-status={dep?.status ?? 'archived'} aria-hidden="true" />
                <span className="dshc-dep-title">{dep?.title ?? id}</span>
                <em>{dep === undefined ? t('task.status.archived') : t(statusLabelKey(dep.status))}</em>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

interface EdgeLabel {
  text: string
  tier: 'full' | 'short' | 'glyph'
  width: number
  height: number
  x: number
  y: number
}

interface Edge {
  key: string
  d: string
  state: 'waiting' | 'ready'
  mode: 'done' | 'report'
  label: EdgeLabel | null
}

/** 卡片内容框内缩：卡片 padding 10px 12px；标签允许压到 padding，不允许压到内容。 */
const CARD_CONTENT_INSET_X = 12
const CARD_CONTENT_INSET_Y = 10
const LABEL_COORD = (value: number): string => String(Math.round(value * 10) / 10)

/**
 * Transient dependency edges over the columns. Coordinates are measured from
 * the wrapper so column-internal scrolling and window resizes stay aligned.
 */
export function DependencyOverlay({
  tasks, activeTaskId, wrapRef, layoutKey, t,
}: {
  tasks: readonly TaskView[]
  activeTaskId: string | null
  wrapRef: React.RefObject<HTMLDivElement | null>
  layoutKey: string
  t: Translate
}): ReactNode {
  const svgRef = React.useRef<SVGSVGElement | null>(null)
  const [edges, setEdges] = React.useState<Edge[]>([])
  const [size, setSize] = React.useState<{ width: number; height: number }>({ width: 0, height: 0 })

  const draw = React.useCallback((): void => {
    const wrap = wrapRef.current
    if (wrap === null) return
    const width = wrap.clientWidth
    const height = wrap.clientHeight
    if (activeTaskId === null || width === 0 || height === 0) {
      setEdges([])
      setSize({ width, height })
      return
    }
    const chain = dependencyClosure(tasks, activeTaskId)
    const base = wrap.getBoundingClientRect()
    // 连线只量链上卡片；标签避让要量**全板**卡片内容，避免压到链外卡片。
    const boxes = new Map<string, BoardCardBox>()
    const contentBoxes: DependencyLabelBox[] = []
    wrap.querySelectorAll<HTMLElement>('[data-task-id]').forEach((element) => {
      const id = element.dataset.taskId
      if (id === undefined || id === '') return
      const rect = element.getBoundingClientRect()
      const box: BoardCardBox = {
        left: rect.left - base.left,
        right: rect.right - base.left,
        top: rect.top - base.top,
        bottom: rect.bottom - base.top,
      }
      contentBoxes.push({
        left: box.left + CARD_CONTENT_INSET_X,
        right: box.right - CARD_CONTENT_INSET_X,
        top: box.top + CARD_CONTENT_INSET_Y,
        bottom: box.bottom - CARD_CONTENT_INSET_Y,
      })
      if (chain.has(id)) boxes.set(id, box)
    })
    const byId = new Map(tasks.map((task) => [task.id, task]))
    const labelTiers: readonly EdgeLabel['tier'][] = width >= DEPENDENCY_LABEL_FULL_MIN_WIDTH
      ? ['full', 'short', 'glyph']
      : ['glyph']
    const placed: DependencyLabelBox[] = []
    const next: Edge[] = []
    const labelText = (mode: 'done' | 'report', tier: EdgeLabel['tier']): string => {
      if (tier === 'glyph') return mode === 'report' ? '◐' : '✓'
      const suffix = tier === 'full' ? '' : 'Short'
      return t(`board.card.depMode${mode === 'report' ? 'Report' : 'Done'}${suffix}`)
    }
    for (const task of tasks) {
      if (!chain.has(task.id)) continue
      for (const depId of task.dependsOn ?? []) {
        if (!chain.has(depId)) continue
        const from = boxes.get(depId)
        const to = boxes.get(task.id)
        if (from === undefined || to === undefined) continue
        // 新 Host 用 dependencyEdges 的档位状态；旧 Host/测试夹具缺该字段时按上游 status 判定。
        const hasEdgeViews = Array.isArray(task.dependencyEdges) && task.dependencyEdges.length > 0
        const edgeView = hasEdgeViews ? dependencyEdgesOf(task).find(edge => edge.taskId === depId) : undefined
        const waiting = edgeView !== undefined
          ? edgeView.state === 'waiting-accept' || edgeView.state === 'waiting-report'
          : byId.get(depId)?.status !== 'done'
        const mode: 'done' | 'report' = edgeView?.mode ?? 'done'
        const curve = dependencyEdgeCurve(from, to)
        let label: EdgeLabel | null = null
        for (const tier of labelTiers) {
          const text = labelText(mode, tier)
          const labelWidth = tier === 'glyph' ? DEPENDENCY_LABEL_GLYPH_WIDTH : dependencyEdgeLabelWidth(text)
          const spot = placeDependencyLabel(
            curve, labelWidth, DEPENDENCY_LABEL_HEIGHT, { width, height }, contentBoxes, placed,
          )
          if (spot === null) continue
          label = { text, tier, width: labelWidth, height: DEPENDENCY_LABEL_HEIGHT, x: spot.x, y: spot.y }
          placed.push({
            left: spot.x - labelWidth / 2,
            right: spot.x + labelWidth / 2,
            top: spot.y - DEPENDENCY_LABEL_HEIGHT / 2,
            bottom: spot.y + DEPENDENCY_LABEL_HEIGHT / 2,
          })
          break
        }
        next.push({
          key: `${depId}->${task.id}`,
          d: dependencyEdgePath(from, to),
          state: waiting ? 'waiting' : 'ready',
          mode,
          label,
        })
      }
    }
    setEdges(next)
    setSize({ width, height })
  }, [activeTaskId, tasks, wrapRef, t])

  React.useLayoutEffect(() => { draw() }, [draw, layoutKey])

  React.useEffect(() => {
    const wrap = wrapRef.current
    if (wrap === null) return undefined
    let frame = 0
    const schedule = (): void => {
      if (typeof requestAnimationFrame !== 'function') { draw(); return }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(draw)
    }
    const targets: Element[] = [wrap, ...Array.from(wrap.querySelectorAll('.dshc-board-columns, .dshc-board-column-body'))]
    targets.forEach((element) => element.addEventListener('scroll', schedule, { passive: true }))
    window.addEventListener('resize', schedule)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(wrap)
    return () => {
      targets.forEach((element) => element.removeEventListener('scroll', schedule))
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [draw, wrapRef])

  return (
    <svg
      ref={svgRef}
      className="dshc-deps-layer"
      aria-hidden="true"
      width={size.width === 0 ? undefined : size.width}
      height={size.height === 0 ? undefined : size.height}
      viewBox={`0 0 ${String(Math.max(size.width, 1))} ${String(Math.max(size.height, 1))}`}
    >
      <defs>
        <marker id="dshc-dep-arrow" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 8 4 0 8z" fill="var(--dsw-alias-state-warn-primary, #ebcb8b)" />
        </marker>
        <marker id="dshc-dep-arrow-ready" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 8 4 0 8z" fill="var(--dsw-alias-state-success-primary, #a3be8c)" />
        </marker>
        <marker id="dshc-dep-arrow-report" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 8 4 0 8z" fill="var(--dsw-alias-bg-base, #fff)" stroke="var(--dsw-alias-state-success-primary, #a3be8c)" strokeWidth="1" />
        </marker>
      </defs>
      {edges.map((edge) => (
        <g key={edge.key}>
          {edge.state === 'waiting' ? <path className="dshc-dep-edge-casing" d={edge.d} /> : null}
          <path
            className="dshc-dep-edge"
            data-state={edge.state}
            data-mode={edge.mode}
            d={edge.d}
            markerEnd={edge.mode === 'report'
              ? 'url(#dshc-dep-arrow-report)'
              : edge.state === 'waiting' ? 'url(#dshc-dep-arrow)' : 'url(#dshc-dep-arrow-ready)'}
          />
        </g>
      ))}
      {edges.map((edge) => edge.label === null ? null : (
        <g
          key={`${edge.key}:label`}
          className="dshc-dep-label"
          data-mode={edge.mode}
          data-state={edge.state}
          data-tier={edge.label.tier}
          data-dep-label={edge.label.text}
          data-label-width={String(edge.label.width)}
          data-label-height={String(edge.label.height)}
          transform={`translate(${LABEL_COORD(edge.label.x)} ${LABEL_COORD(edge.label.y)})`}
        >
          <rect
            className="dshc-dep-label-bg"
            x={String(-edge.label.width / 2)}
            y={String(-edge.label.height / 2)}
            width={String(edge.label.width)}
            height={String(edge.label.height)}
            rx={String(edge.label.height / 2)}
          />
          <text className="dshc-dep-label-text" textAnchor="middle" dominantBaseline="central" y="0.5">{edge.label.text}</text>
        </g>
      ))}
    </svg>
  )
}
