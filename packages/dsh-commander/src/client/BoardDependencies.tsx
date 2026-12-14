/**
 * Board dependency affordances (2026-12-11 inline design):
 * - card row 4 (`.dshc-deps`): one row per dependency when there is a single
 *   prerequisite, collapsed summary when there are several; every row carries a
 *   two-position gate switch (验收后 / 报告后), no popover;
 * - hovering a row asks the overlay to highlight exactly that incoming edge;
 * - the SVG overlay draws the chain while a card is hovered or its drawer is open.
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import {
  DEPENDENCY_LABEL_FULL_MIN_WIDTH, DEPENDENCY_LABEL_GLYPH_WIDTH, DEPENDENCY_LABEL_HEIGHT,
  dependencyEdgeCurve, dependencyEdgeLabelWidth, dependencyEdgePath, dependencyEdgesOf,
  dependenciesAllReleased, dependencyStateKey, edgeWaitsNextRound, isBoardCardVisibleInClips, placeDependencyLabel,
  sortDependencyEdges, visibleDependencyEdges,
} from './board'
import type { BoardCardBox, DependencyLabelBox } from './board'
import type { TaskDependencyEdgeView, TaskView } from './types'

type Translate = (key: string, vars?: Record<string, string | number>) => string

/** 行内改档位是否成功；失败时由看板 toast 展示 message（不弹确认框）。 */
export interface DependencyModeChangeResult {
  ok: boolean
  message?: string
}

/** 锁链 icon：与卡片身份行同一 16px 栅格，不再使用彩色圆点。 */
function ChainIcon(): ReactNode {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M6.2 9.8 9.8 6.2M6.6 4.4 7.8 3.2a2.7 2.7 0 0 1 3.8 3.8l-1.2 1.2M9.4 11.6l-1.2 1.2a2.7 2.7 0 0 1-3.8-3.8l1.2-1.2"
        fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"
      />
    </svg>
  )
}

function edgeTitleOf(edge: TaskDependencyEdgeView, taskById?: ReadonlyMap<string, TaskView>): string {
  const raw = (edge.title ?? taskById?.get(edge.taskId)?.title ?? '').trim()
  if (raw !== '') return raw
  return `#${edge.taskId.slice(-4)}`
}

function isUnmet(edge: TaskDependencyEdgeView): boolean {
  return edge.state === 'waiting-accept' || edge.state === 'waiting-report'
}

/** 档位 → 未满足的语义：done 未满足=阻塞，report 未满足=等待（与缩略计数同源）。 */
function unmetKind(edge: TaskDependencyEdgeView): 'blocking' | 'waiting' | null {
  if (edge.state === 'waiting-accept') return 'blocking'
  if (edge.state === 'waiting-report') return 'waiting'
  return null
}

/**
 * 两档开关：显示当前档位短词 + 轨道；点击直接切到另一档（不弹确认框）。
 * 卡内与明细抽屉共用，保证「一处说阻塞、一处说等待」的语义源相同。
 */
export function DependencyModeSwitch({
  taskId, edge, t, onChange,
}: {
  taskId: string
  edge: TaskDependencyEdgeView
  t: Translate
  onChange: (taskId: string, dependencyId: string, mode: 'done' | 'report') => Promise<DependencyModeChangeResult>
}): ReactNode {
  const [busy, setBusy] = React.useState(false)
  const mode = edge.mode
  const next: 'done' | 'report' = mode === 'report' ? 'done' : 'report'
  const modeLong = t(mode === 'report' ? 'board.card.depModeReport' : 'board.card.depModeDone')
  const nextLong = t(next === 'report' ? 'board.card.depModeReport' : 'board.card.depModeDone')
  const modeShort = t(mode === 'report' ? 'board.card.depModeReportShort' : 'board.card.depModeDoneShort')
  const edgeState = t(dependencyStateKey(edge))
  const title = t('board.card.depSwitchHint', { title: edgeTitleOf(edge), mode: modeLong, next: nextLong, state: edgeState })
  const toggle = (): void => {
    if (busy) return
    setBusy(true)
    void onChange(taskId, edge.taskId, next).finally(() => { setBusy(false) })
  }
  return (
    <button
      type="button"
      className="dshc-dep-switch"
      role="switch"
      aria-checked={mode === 'report'}
      aria-label={t('board.card.depSwitchAria', { title: edgeTitleOf(edge), mode: modeLong, next: nextLong })}
      title={title}
      data-mode={mode}
      data-busy={busy ? 'true' : 'false'}
      aria-disabled={busy ? 'true' : undefined}
      onClick={(event) => { event.stopPropagation(); toggle() }}
    >
      <span className="dshc-dep-switch-label">{modeShort}</span>
      <span className="dshc-dep-switch-track" aria-hidden="true"><i /></span>
    </button>
  )
}

function DependencyRow({
  task, edge, taskById, t, onChange, onHoverEdge,
}: {
  task: TaskView
  edge: TaskDependencyEdgeView
  taskById?: ReadonlyMap<string, TaskView>
  t: Translate
  onChange: (taskId: string, dependencyId: string, mode: 'done' | 'report') => Promise<DependencyModeChangeResult>
  onHoverEdge: (key: string | null) => void
}): ReactNode {
  const title = edgeTitleOf(edge, taskById)
  const kind = unmetKind(edge)
  const stateText = kind === null ? '' : t(kind === 'blocking' ? 'board.card.depStateBlocking' : 'board.card.depStateWaiting')
  const modeLong = t(edge.mode === 'report' ? 'board.card.depModeReport' : 'board.card.depModeDone')
  const edgeKey = `${edge.taskId}->${task.id}`
  const stateTextLong = edgeWaitsNextRound(task, edge)
    ? t(edge.state === 'waiting-report' ? 'board.card.depStateNextRoundWaitingReport' : 'board.card.depStateNextRoundWaitingAccept')
    : t(dependencyStateKey(edge))
  return (
    <div
      className="dshc-dep-row"
      data-mode={edge.mode}
      data-state={edge.state}
      data-dep-id={edge.taskId}
      data-kind={kind ?? 'released'}
      title={`${title} · ${modeLong} · ${stateTextLong}`}
      onMouseEnter={() => { onHoverEdge(edgeKey) }}
      onMouseLeave={() => { onHoverEdge(null) }}
      onFocus={() => { onHoverEdge(edgeKey) }}
      onBlur={() => { onHoverEdge(null) }}
    >
      <span className="dshc-dep-row-icon" aria-hidden="true"><ChainIcon /></span>
      <span className="dshc-dep-row-title">{title}</span>
      {kind === null ? null : <span className="dshc-dep-state" data-kind={kind}>{stateText}</span>}
      <DependencyModeSwitch taskId={task.id} edge={edge} t={t} onChange={onChange} />
    </div>
  )
}

/**
 * 卡片第 4 行依赖区：
 * - 0 条：不渲染（高度不变）；
 * - 1 条：锁链 icon + 标题 + 开关（常显）；
 * - >1 条：默认折叠为「icon + 依赖 N · 阻塞 n · 等待 n」，点击展开逐条切换。
 */
export function BoardDependencyStrip({
  task, taskById, t, onChange, onHoverEdge,
}: {
  task: TaskView
  taskById?: ReadonlyMap<string, TaskView>
  t: Translate
  onChange: (taskId: string, dependencyId: string, mode: 'done' | 'report') => Promise<DependencyModeChangeResult>
  onHoverEdge: (key: string | null) => void
}): ReactNode {
  const edges = dependencyEdgesOf(task)
  const [expanded, setExpanded] = React.useState(false)
  if (edges.length === 0) return null
  const sorted = sortDependencyEdges(edges)
  const multi = sorted.length > 1
  const open = multi && expanded
  const blockingCount = sorted.filter(edge => edge.mode === 'done' && edge.state === 'waiting-accept').length
  const waitingCount = sorted.filter(edge => edge.mode === 'report' && edge.state === 'waiting-report').length
  const allReleased = dependenciesAllReleased(sorted)
  const first = sorted[0]
  if (first === undefined) return null
  const summaryTitle = t('board.card.depSummaryHint', { n: sorted.length })
  const stateLabel = blockingCount > 0 ? 'blocking' : waitingCount > 0 ? 'waiting' : 'released'
  return (
    <div className="dshc-deps" data-kind="dependencies" data-multi={multi ? 'true' : 'false'} data-expanded={open ? 'true' : 'false'}>
      <div className="dshc-dep-strip" data-state={stateLabel}>
        {multi ? (
          <>
            <span className="dshc-dep-strip-icon" aria-hidden="true"><ChainIcon /></span>
            <button
              type="button"
              className="dshc-dep-summary"
              aria-expanded={open}
              aria-label={summaryTitle}
              title={summaryTitle}
              onClick={(event) => { event.stopPropagation(); setExpanded(value => !value) }}
            >
              <span className="dshc-dep-count">{t('board.card.depCount', { n: sorted.length })}</span>
              {blockingCount > 0 ? (
                <>
                  <span className="dshc-dep-sep" aria-hidden="true">·</span>
                  <span className="dshc-dep-sum" data-kind="blocking">{t('board.card.depBlockingCount', { n: blockingCount })}</span>
                </>
              ) : null}
              {waitingCount > 0 ? (
                <>
                  <span className="dshc-dep-sep" aria-hidden="true">·</span>
                  <span className="dshc-dep-sum" data-kind="waiting">{t('board.card.depWaitingCount', { n: waitingCount })}</span>
                </>
              ) : null}
              {allReleased ? (
                <>
                  <span className="dshc-dep-sep" aria-hidden="true">·</span>
                  <span className="dshc-dep-sum" data-kind="released">{t('board.card.depReleasedShort')}</span>
                </>
              ) : null}
              <span className="dshc-dep-chev" data-open={open ? 'true' : 'false'} aria-hidden="true" />
            </button>
          </>
        ) : (
          <DependencyRow
            task={task}
            edge={first}
            {...(taskById !== undefined ? { taskById } : {})}
            t={t}
            onChange={onChange}
            onHoverEdge={onHoverEdge}
          />
        )}
      </div>
      {open ? (
        <div className="dshc-dep-list" role="list" aria-label={t('board.card.depListAria', { n: sorted.length })}>
          {sorted.map(edge => (
            <DependencyRow
              key={edge.taskId}
              task={task}
              edge={edge}
              {...(taskById !== undefined ? { taskById } : {})}
              t={t}
              onChange={onChange}
              onHoverEdge={onHoverEdge}
            />
          ))}
        </div>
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
 * `highlightEdgeKey` comes from hovering one dependency row on a card.
 */
export function DependencyOverlay({
  tasks, activeTaskId, wrapRef, layoutKey, t, highlightEdgeKey = null,
}: {
  tasks: readonly TaskView[]
  activeTaskId: string | null
  wrapRef: React.RefObject<HTMLDivElement | null>
  layoutKey: string
  t: Translate
  highlightEdgeKey?: string | null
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
    const base = wrap.getBoundingClientRect()
    // 裁剪框：卡片可能仍在 DOM 但已滚出列内滚动区 / 被列横向滚动容器裁剪；
    // 这类卡片的 getBoundingClientRect 仍有坐标，只看 [data-task-id] 会画出悬空线。
    const clipBoxOf = (element: Element): BoardCardBox | null => {
      const rect = element.getBoundingClientRect()
      if (rect.left === 0 && rect.right === 0 && rect.top === 0 && rect.bottom === 0) return null
      return {
        left: rect.left - base.left,
        right: rect.right - base.left,
        top: rect.top - base.top,
        bottom: rect.bottom - base.top,
      }
    }
    const clipsOf = (element: Element): BoardCardBox[] => {
      const clips: BoardCardBox[] = []
      let ancestor = element.parentElement
      while (ancestor !== null && ancestor !== wrap) {
        if (ancestor.classList.contains('dshc-board-column-body') || ancestor.classList.contains('dshc-board-columns')) {
          const clip = clipBoxOf(ancestor)
          if (clip !== null) clips.push(clip)
        }
        ancestor = ancestor.parentElement
      }
      return clips
    }
    // DOM 里实际渲染且未被裁剪的卡片才是「当前可见卡片」：筛选/搜索/分页/隐藏列后的集合以它为准，
    // 不能用快照全量 tasks 推边（否则被隐藏的一端仍可能留下悬空线）。
    const boxes = new Map<string, BoardCardBox>()
    const visibleIds = new Set<string>()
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
      // 标签避让量全部已渲染卡片内容（含被部分裁剪的卡片），避免标签压到可见部分。
      contentBoxes.push({
        left: box.left + CARD_CONTENT_INSET_X,
        right: box.right - CARD_CONTENT_INSET_X,
        top: box.top + CARD_CONTENT_INSET_Y,
        bottom: box.bottom - CARD_CONTENT_INSET_Y,
      })
      if (!isBoardCardVisibleInClips(box, clipsOf(element))) return
      visibleIds.add(id)
      boxes.set(id, box)
    })
    if (!visibleIds.has(activeTaskId)) {
      setEdges([])
      setSize({ width, height })
      return
    }
    const renderEdges = visibleDependencyEdges(tasks, activeTaskId, visibleIds)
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
    for (const edge of renderEdges) {
      const from = boxes.get(edge.dependencyId)
      const to = boxes.get(edge.taskId)
      if (from === undefined || to === undefined) continue
      const curve = dependencyEdgeCurve(from, to)
      let label: EdgeLabel | null = null
      for (const tier of labelTiers) {
        const text = labelText(edge.mode, tier)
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
        key: edge.key,
        d: dependencyEdgePath(from, to),
        state: edge.waiting ? 'waiting' : 'ready',
        mode: edge.mode,
        label,
      })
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
    const isCardNode = (node: Node): boolean => {
      if (!(node instanceof Element)) return false
      return node.matches('[data-task-id]') || node.querySelector('[data-task-id]') !== null
    }
    const columns = wrap.querySelector('.dshc-board-columns')
    const boardRoot = wrap.closest('.dshc-board')
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(wrap)
    wrap.querySelectorAll('.dshc-board-columns, .dshc-board-column-body').forEach((element) => {
      observer?.observe(element)
    })
    const observedCards = new Set<Element>()
    const observeCards = (): void => {
      if (observer === null) return
      wrap.querySelectorAll<HTMLElement>('.dshc-board-card[data-task-id]').forEach((element) => {
        if (observedCards.has(element)) return
        observedCards.add(element)
        observer.observe(element)
      })
    }
    observeCards()
    // 卡片被筛选/搜索/分页/隐藏列移除或加回时，DOM 集合本身就是最准确的触发源；
    // 列滚动容器（含隐藏列恢复后新建的 body）统一在 wrap 捕获阶段监听，避免漏绑。
    const mutationObserver = typeof MutationObserver === 'function' && columns !== null
      ? new MutationObserver((records) => {
          let cardsChanged = false
          for (const record of records) {
            if (record.type !== 'childList') continue
            if ([...record.addedNodes, ...record.removedNodes].some(isCardNode)) {
              cardsChanged = true
              break
            }
          }
          if (!cardsChanged) return
          observeCards()
          schedule()
        })
      : null
    mutationObserver?.observe(columns as Node, { childList: true, subtree: true })
    // 卡片动效（WAAPI）期间覆盖层被 CSS 隐藏，动画结束不派发 animationend；
    // 观察根节点 data-motion-active 变化，在落位后按最终矩形重算一次。
    const motionObserver = typeof MutationObserver === 'function' && boardRoot !== null
      ? new MutationObserver((records) => {
          if (records.some(record => record.type === 'attributes' && record.attributeName === 'data-motion-active')) schedule()
        })
      : null
    motionObserver?.observe(boardRoot as Node, { attributes: true, attributeFilter: ['data-motion-active'] })
    // 直接绑定当前滚动容器（列隐藏恢复后 layoutKey 变化会重绑），同时保留 wrap 捕获兜底。
    const scrollTargets: Element[] = [wrap, ...Array.from(wrap.querySelectorAll('.dshc-board-columns, .dshc-board-column-body'))]
    scrollTargets.forEach((element) => element.addEventListener('scroll', schedule, { passive: true }))
    wrap.addEventListener('scroll', schedule, { passive: true, capture: true })
    wrap.addEventListener('animationend', schedule, true)
    wrap.addEventListener('transitionend', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      scrollTargets.forEach((element) => element.removeEventListener('scroll', schedule))
      wrap.removeEventListener('scroll', schedule, { capture: true } as AddEventListenerOptions)
      wrap.removeEventListener('animationend', schedule, true)
      wrap.removeEventListener('transitionend', schedule, true)
      window.removeEventListener('resize', schedule)
      mutationObserver?.disconnect()
      motionObserver?.disconnect()
      observer?.disconnect()
      observedCards.clear()
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [draw, layoutKey, wrapRef])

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
      {edges.map((edge) => {
        const active = highlightEdgeKey === edge.key
        const dimmed = highlightEdgeKey !== null && !active
        return (
        <g key={edge.key} data-highlight={active ? 'true' : 'false'}>
          {edge.state === 'waiting' ? <path className="dshc-dep-edge-casing" d={edge.d} data-highlight={active ? 'true' : 'false'} data-dimmed={dimmed ? 'true' : 'false'} /> : null}
          <path
            className="dshc-dep-edge"
            data-state={edge.state}
            data-mode={edge.mode}
            data-highlight={active ? 'true' : 'false'}
            data-dimmed={dimmed ? 'true' : 'false'}
            data-edge-key={edge.key}
            d={edge.d}
            markerEnd={edge.mode === 'report'
              ? 'url(#dshc-dep-arrow-report)'
              : edge.state === 'waiting' ? 'url(#dshc-dep-arrow)' : 'url(#dshc-dep-arrow-ready)'}
          />
        </g>
        )
      })}
      {edges.map((edge) => {
        const active = highlightEdgeKey === edge.key
        const dimmed = highlightEdgeKey !== null && !active
        return edge.label === null ? null : (
        <g
          key={`${edge.key}:label`}
          className="dshc-dep-label"
          data-mode={edge.mode}
          data-state={edge.state}
          data-tier={edge.label.tier}
          data-dep-label={edge.label.text}
          data-label-width={String(edge.label.width)}
          data-label-height={String(edge.label.height)}
          data-highlight={active ? 'true' : 'false'}
          data-dimmed={dimmed ? 'true' : 'false'}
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
        )
      })}
    </svg>
  )
}
