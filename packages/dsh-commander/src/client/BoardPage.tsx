/**
 * M2 board page registered into the `main` keyed slot as `commander-board`
 * (docs/architecture/m2m3-contract-patch.md §2).
 *
 * Five columns render the snapshot `tasks`; the trash tab lists
 * `GET /commander/archive`. Cards open the detail drawer; status writes come
 * from the existing human/tool routes. Cross-column moves are animated in the
 * client by `useBoardMotion` (FLIP + a fixed ghost layer); no Host code and no
 * direct Remote.
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import type { CommanderStore, CommanderView } from './store'
import type { ReportMaterialView, TaskAcceptanceView, TaskDetailView, TaskDispatchDetailView, TaskRuntimeView, TaskSessionLinkView, TaskTimelineChangeView, TaskTimelineView, TaskView } from './types'
import {
  BOARD_COLUMNS, BOARD_PRIORITIES, TASK_STAGES, acceptanceSummary, boardCapabilityBadge, buildBoardPatch, buildTaskRounds, canAcceptTask, canArchiveTask, canRepairReply,
  BOARD_COLUMN_FR_STORAGE_KEY, BOARD_COLUMN_MIN_PX, DEFAULT_BOARD_COLUMN_FR, canCancelTask, canPauseTask, blockDisplayText, dependencyHighlightChain,
  buildBoardSessionIndex, boardSessionHint, sessionHighlightChain, boardVisibleTasks, boardWorkspaceOptions, filterBoardTasks, hasBoardFilter, EMPTY_BOARD_FILTER,
  formatBoardTime, formatClockTime, formatRunDuration, formatRunDurationCompact, groupBoardTasks, hasPendingDispatch, normalizeBoardColumnFr, taskRoundOf,
  archiveCount, isReviewTaskUnread, markBoardTaskSeen, priorityLabelKey, readStoredBoardRead, reconcileReviewAnchors, resizeBoardColumnFr,
  shouldCollapseSummary, statusLabelKey, storeBoardRead, taskStage, taskStageBlocked, taskTerminal, waitingFor,
} from './board'
import type { BoardColumnId, BoardFilter, BoardReadMap, BoardTimeRange, TaskRoundView } from './board'
import { assignWorkspaceTones } from './board-colors'
import { subscribeBoardColumnFocus } from './board-nav'
import { candidateProbability, formatPercent, normalizeProbability } from './dispatch'
import { formatRound, roundNumber } from './locales'
import { STYLES } from './styles'
import { isUnnamedSession, sessionDisplayTitle, shortSessionId } from './session-display'
import { AcceptanceMaterialChips, MaterialLightbox, MaterialPreviewDialog, MaterialsSection, isPreviewableImage, openMaterialHtml, openMaterialLink } from './Materials'
import { previewRendererFor } from './material-preview'
import { ArchivePane } from './ArchivePane'
import { DependencyOverlay } from './BoardDependencies'
import { useBoardMotion } from './useBoardMotion'

/** 读取已保存的列宽；没有/损坏时回到五列等分。 */
function readStoredColumnFr(): number[] {
  try {
    if (typeof window === 'undefined' || window.localStorage === null) return [...DEFAULT_BOARD_COLUMN_FR]
    const raw = window.localStorage.getItem(BOARD_COLUMN_FR_STORAGE_KEY)
    if (raw === null) return [...DEFAULT_BOARD_COLUMN_FR]
    return normalizeBoardColumnFr(JSON.parse(raw)) ?? [...DEFAULT_BOARD_COLUMN_FR]
  } catch {
    return [...DEFAULT_BOARD_COLUMN_FR]
  }
}

/** 列宽只影响界面偏好，失败静默。 */
function storeColumnFr(fr: readonly number[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage !== null) {
      window.localStorage.setItem(BOARD_COLUMN_FR_STORAGE_KEY, JSON.stringify(fr))
    }
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
}

/** Locale translate function handed in through the slot inject face. */
export type Translate = (key: string, vars?: Record<string, string | number>) => string

/** Time range presets rendered in the board filter bar. */
const BOARD_TIME_RANGES: readonly { id: BoardTimeRange; labelKey: string }[] = [
  { id: 'all', labelKey: 'board.filter.range.all' },
  { id: 'today', labelKey: 'board.filter.range.today' },
  { id: '7d', labelKey: 'board.filter.range.7d' },
  { id: '30d', labelKey: 'board.filter.range.30d' },
  { id: 'custom', labelKey: 'board.filter.range.custom' },
]

/**
 * Colored workspace chip: same workspace id always gets the same tone
 * (`workspaceColorTone`), theme-aware colors live in styles.ts.
 */
function WorkspaceChip({ name, tone, className, title }: {
  name: string
  /** 由 assignWorkspaceTones 统一分配；卡片与抽屉必须传同一份结果。 */
  tone: number | undefined
  className?: string
  /** 悬停提示；缺省用工作区名，卡片传「工作区：{name}」。 */
  title?: string
}): ReactNode {
  return (
    <span
      className={className === undefined ? 'dshc-ws-chip' : `${className} dshc-ws-chip`}
      data-tone={tone === undefined ? 'unknown' : String(tone)}
      title={title ?? name}
    >
      <i className="dshc-ws-chip-dot" aria-hidden />
      <span className="dshc-ws-chip-name">{name}</span>
    </span>
  )
}

/** 卡片操作图标：只做装饰，语义由按钮的 aria-label/title 提供。 */
type BoardCardIconName = 'open' | 'pause' | 'repair' | 'cancel' | 'accept' | 'archive'

function BoardCardIcon({ name }: { name: BoardCardIconName }): ReactNode {
  const paths: Record<BoardCardIconName, ReactNode> = {
    open: <><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" /></>,
    pause: <><path d="M9 5v14" /><path d="M15 5v14" /></>,
    repair: <><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v6h-6" /></>,
    cancel: <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>,
    accept: <path d="M5 12l4 4L19 6" />,
    archive: <><path d="M4 7h16" /><path d="M6 7v12h12V7" /><path d="M9 11h6" /></>,
  }
  return (
    <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {paths[name]}
    </svg>
  )
}

/** 悬停操作按钮：图标 + 中文 title/aria-label；纯图标，不渲染可见文字。 */
function BoardCardAction({ action, icon, label, onClick }: {
  action: string
  icon: BoardCardIconName
  label: string
  onClick: () => void
}): ReactNode {
  return (
    <button
      type="button"
      className="dshc-board-card-icon"
      data-action={action}
      title={label}
      aria-label={label}
      onClick={event => { event.stopPropagation(); onClick() }}
    >
      <BoardCardIcon name={icon} />
    </button>
  )
}

/** 底行运行时组：紧凑时长 `5:15` + `24 步`；完整文案只做 tooltip，窄列先收绝对时间。 */
function BoardRunStat({ runtime, t }: { runtime: TaskRuntimeView; t: Translate }): ReactNode {
  const ticking = runtime.sessionRunning && runtime.endedAt === undefined
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!ticking) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1_000)
    return () => { window.clearInterval(timer) }
  }, [ticking, runtime.round, runtime.startedAt])
  const end = runtime.endedAt ?? (ticking ? now : undefined)
  const elapsed = end === undefined ? runtime.elapsedMs : Math.max(0, end - runtime.startedAt)
  return (
    <React.Fragment>
      <span
        className="dshc-board-card-run"
        data-running={ticking ? 'true' : 'false'}
        title={t('board.card.runStat', { duration: formatRunDuration(elapsed, t), steps: runtime.steps })}
      >
        <svg viewBox="0 0 24 24" width={11} height={11} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
        <span>{formatRunDurationCompact(elapsed)}</span>
      </span>
      <span className="dshc-board-card-sep" aria-hidden>·</span>
      <span className="dshc-board-card-steps">{t('board.card.steps', { steps: runtime.steps })}</span>
    </React.Fragment>
  )
}

/** Top filter bar: priority × workspace × time, AND-combined. */
function BoardFilterBar({ filter, onChange, onClear, workspaces, shown, total, t }: {
  filter: BoardFilter
  onChange: (patch: Partial<BoardFilter>) => void
  onClear: () => void
  workspaces: readonly { id: string; name: string }[]
  shown: number
  total: number
  t: Translate
}): ReactNode {
  const active = hasBoardFilter(filter)
  const selectedWorkspaceMissing = filter.workspaceId !== '' && !workspaces.some(workspace => workspace.id === filter.workspaceId)
  return (
    <div className="dshc-board-filters" role="group" aria-label={t('board.filter.label')}>
      <span className="dshc-board-filter-title" aria-hidden>
        <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 5h16l-6.2 7.3v5.2L10 19v-6.7z" />
        </svg>
        {t('board.filter.label')}
      </span>

      <label className="dshc-board-filter-item">
        <span>{t('board.filter.priority')}</span>
        <select
          className="dshc-board-filter-select"
          value={filter.priority}
          aria-label={t('board.filter.priority')}
          onChange={event => { onChange({ priority: event.target.value }) }}
        >
          <option value="">{t('board.filter.anyPriority')}</option>
          {BOARD_PRIORITIES.map(priority => (
            <option key={priority} value={priority}>{t(priorityLabelKey(priority))}</option>
          ))}
        </select>
      </label>

      <label className="dshc-board-filter-item">
        <span>{t('board.filter.workspace')}</span>
        <select
          className="dshc-board-filter-select"
          value={filter.workspaceId}
          aria-label={t('board.filter.workspace')}
          onChange={event => { onChange({ workspaceId: event.target.value }) }}
        >
          <option value="">{t('board.filter.anyWorkspace')}</option>
          {selectedWorkspaceMissing ? <option value={filter.workspaceId}>{filter.workspaceId}</option> : null}
          {workspaces.map(workspace => (
            <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
          ))}
        </select>
      </label>

      <label className="dshc-board-filter-item">
        <span>{t('board.filter.time')}</span>
        <select
          className="dshc-board-filter-select"
          value={filter.timeField}
          aria-label={t('board.filter.timeField')}
          onChange={event => { onChange({ timeField: event.target.value === 'updated' ? 'updated' : 'created' }) }}
        >
          <option value="created">{t('board.filter.field.created')}</option>
          <option value="updated">{t('board.filter.field.updated')}</option>
        </select>
      </label>

      <label className="dshc-board-filter-item">
        <select
          className="dshc-board-filter-select"
          value={filter.timeRange}
          aria-label={t('board.filter.range')}
          onChange={event => { onChange({ timeRange: (event.target.value as BoardTimeRange) }) }}
        >
          {BOARD_TIME_RANGES.map(range => (
            <option key={range.id} value={range.id}>{t(range.labelKey)}</option>
          ))}
        </select>
      </label>

      {filter.timeRange === 'custom' ? (
        <React.Fragment>
          <label className="dshc-board-filter-item">
            <span>{t('board.filter.from')}</span>
            <input
              type="date"
              className="dshc-board-filter-date"
              value={filter.from}
              max={filter.to === '' ? undefined : filter.to}
              aria-label={t('board.filter.from')}
              onChange={event => { onChange({ from: event.target.value }) }}
            />
          </label>
          <label className="dshc-board-filter-item">
            <span>{t('board.filter.to')}</span>
            <input
              type="date"
              className="dshc-board-filter-date"
              value={filter.to}
              min={filter.from === '' ? undefined : filter.from}
              aria-label={t('board.filter.to')}
              onChange={event => { onChange({ to: event.target.value }) }}
            />
          </label>
        </React.Fragment>
      ) : null}

      <button
        type="button"
        className="dshc-board-filter-clear"
        disabled={!active}
        onClick={onClear}
      >
        {t('board.filter.clear')}
      </button>
      <span className="dshc-board-filter-count" aria-live="polite">
        {t('board.filter.summary', { shown, total })}
      </span>
    </div>
  )
}

/** Drawer session row label: `工作区 · 会话标题`（缺工作区名/标题时优雅降级，绝不只剩裸 id）。 */
function sessionLabel(row: TaskSessionLinkView, t: Translate): string {
  const workspace = row.workspaceName !== undefined && row.workspaceName.trim() !== '' ? row.workspaceName.trim() : ''
  const title = isUnnamedSession(row.sessionTitle)
    ? (row.sessionId !== undefined && row.sessionId !== '' ? shortSessionId(row.sessionId) : sessionDisplayTitle(row.sessionTitle, t))
    : (row.sessionTitle as string).trim()
  return workspace === '' ? title : `${workspace} · ${title}`
}

/** Face the plugin injects into the board page entry. */
export interface BoardInjected {
  store: CommanderStore
  t: Translate
  /** Switch the main panel back to the conversation. */
  closeBoard: () => void
  /** Open a DSH session from a card/drawer; absent when the service is unavailable. */
  openSession?: (sessionId: string) => void
}

/** Props received by the slot entry. */
export type BoardPageProps = BoardInjected

/** Drawer load state for one task. */
type DrawerState =
  | { phase: 'loading'; taskId: string }
  | { phase: 'ready'; taskId: string; detail: TaskDetailView }
  | { phase: 'error'; taskId: string; message: string }

/** Render the full board page. */
export function BoardPage({ store, t, openSession }: BoardPageProps): ReactNode {
  const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [tab, setTab] = React.useState<'board' | 'trash'>('board')
  const [drawer, setDrawer] = React.useState<DrawerState | null>(null)
  // 待验收未读：本地已读表（lastSeenAt + 每次进入 review 的锚点）。只影响标识与列内排序。
  const [readState, setReadState] = React.useState<BoardReadMap>(() => readStoredBoardRead())
  // effect 与点击事件可能在同一帧交错；用 ref 保证两边都基于最新表写入，避免互相覆盖。
  const readStateRef = React.useRef<BoardReadMap>(readState)
  readStateRef.current = readState
  const [columnFr, setColumnFr] = React.useState<number[]>(() => readStoredColumnFr())
  const columnFrRef = React.useRef<number[]>(columnFr)
  columnFrRef.current = columnFr
  const [resizingColumns, setResizingColumns] = React.useState(false)
  const [hoveredTaskId, setHoveredTaskId] = React.useState<string | null>(null)
  const [focusedColumn, setFocusedColumn] = React.useState<BoardColumnId | null>(null)
  const [filter, setFilter] = React.useState<BoardFilter>(() => ({ ...EMPTY_BOARD_FILTER }))
  const boardWrapRef = React.useRef<HTMLDivElement | null>(null)
  const boardRef = React.useRef<HTMLDivElement | null>(null)
  const flightLayerRef = React.useRef<HTMLDivElement | null>(null)

  // 看板首次打开：让 Host 在 surface=board 的快照里冷读最多 24 个会话标题；
  // 启动/SSE 快照默认只读缓存，避免重启时批量冷读整包日志。
  React.useEffect(() => { void store.refresh('board') }, [store])

  // 为「本轮首次以 review 出现」的任务冻结进入待验收的锚点并落 localStorage。
  // 同一轮内 updatedAt 再变不会刷新锚点；续派 round+1 后首次回到 review 会得到新锚点。
  React.useEffect(() => {
    const next = reconcileReviewAnchors(state.tasks, readStateRef.current)
    if (next === readStateRef.current) return
    readStateRef.current = next
    storeBoardRead(next)
    setReadState(next)
  }, [state.tasks, readState])

  // 浮球计数徽标 → 打开/定位列：滚动到该列并短暂高亮，不动任务数据。
  React.useEffect(() => {
    let timer: number | undefined
    const focus = (column: BoardColumnId): void => {
      if (!BOARD_COLUMNS.some(item => item.id === column)) return
      setTab('board')
      setFocusedColumn(column)
      window.setTimeout(() => {
        boardWrapRef.current
          ?.querySelector<HTMLElement>(`.dshc-board-column[data-column="${column}"]`)
          ?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
      }, 0)
      if (timer !== undefined) window.clearTimeout(timer)
      timer = window.setTimeout(() => { setFocusedColumn(null) }, 2_600)
    }
    const dispose = subscribeBoardColumnFocus(focus)
    return () => {
      dispose()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [])

  const pendingTaskIds = state.pendingDispatch?.taskId === undefined ? [] : [state.pendingDispatch.taskId]
  // 筛选只作用于渲染视图：任务状态、计数口径与任何写操作都不受影响。
  const filterActive = hasBoardFilter(filter)
  const filteredTasks = React.useMemo(() => filterBoardTasks(state.tasks, filter), [state.tasks, filter])
  const grouped = groupBoardTasks(filteredTasks, readState)
  // 布局签名只含五列 id 与顺序：hover / 抽屉 / 输入等无关 render 不触发动效事务。
  const motionSignature = BOARD_COLUMNS
    .map(column => `${column.id}:${grouped[column.id].map(task => task.id).join(',')}`)
    .join('|')
  useBoardMotion({
    boardRef,
    flightLayerRef,
    signature: motionSignature,
    // 抽屉/回收站/列宽拖拽期间不做卡片飞行：避免 ghost 压住抽屉、和 resize 互相测量。
    enabled: tab === 'board' && drawer === null && !resizingColumns,
  })
  const workspaceName = (workspaceId: string | undefined): string => workspaceNameOf(state, workspaceId)
  const workspaceOptions = React.useMemo(
    () => boardWorkspaceOptions(state.tasks, state.workspaces),
    [state.tasks, state.workspaces],
  )
  // 配色按「全部任务工作区」一次性分配（不随筛选变化），卡片与抽屉共用这份结果。
  const workspaceTones = React.useMemo(
    () => assignWorkspaceTones(state.tasks.map(task => task.workspaceId)),
    [state.tasks],
  )
  const workspaceTone = (workspaceId: string | undefined): number | undefined => (
    workspaceTones.get(workspaceId ?? '')
  )
  // 悬停优先；打开详情抽屉时把该任务的链固定在高亮状态（看板始终开着，抽屉关闭即恢复）。
  // 筛选后只高亮仍然可见的卡，避免整板被不可见节点淡出。
  const activeTaskId = hoveredTaskId ?? drawer?.taskId ?? null
  const activeChain = React.useMemo(
    () => (activeTaskId === null ? null : dependencyHighlightChain(filteredTasks, activeTaskId)),
    [activeTaskId, filteredTasks],
  )
  // 共享会话索引只在快照 tasks/workSessions 变化时重建；悬停只做 O(1) 查组和标题，不按 hover 读会话。
  // 只索引五列里真正渲染的任务，避免「另一张卡在回收站」时误触发整板淡化。
  const sessionIndex = React.useMemo(
    () => buildBoardSessionIndex(boardVisibleTasks(filteredTasks), state.workSessions),
    [filteredTasks, state.workSessions],
  )
  const activeSessionChain = React.useMemo(
    () => (activeTaskId === null ? null : sessionHighlightChain(sessionIndex, activeTaskId)),
    [activeTaskId, sessionIndex],
  )
  // 标题直接取快照（TaskView.primarySessionTitle / workSessions[].title），不发起任何读取。
  const sessionHint = React.useMemo(
    () => (activeTaskId === null ? null : boardSessionHint(sessionIndex, activeTaskId)),
    [activeTaskId, sessionIndex],
  )
  // 切到回收站时清掉悬停态，避免回到看板时残留一条旧链。
  React.useEffect(() => { setHoveredTaskId(null) }, [tab])
  const changeFilter = React.useCallback((patch: Partial<BoardFilter>): void => {
    setFilter(current => ({ ...current, ...patch }))
  }, [])
  const clearFilter = React.useCallback((): void => {
    setFilter({ ...EMPTY_BOARD_FILTER })
  }, [])

  const beginColumnResize = (event: React.PointerEvent<HTMLSpanElement>, index: number): void => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const grid = boardWrapRef.current?.querySelector<HTMLElement>('.dshc-board-columns')
    if (grid === null || grid === undefined) return
    const widths = [...grid.querySelectorAll<HTMLElement>('.dshc-board-column')].map(element => element.getBoundingClientRect().width)
    const available = widths.reduce((sum, width) => sum + width, 0)
    if (widths.length !== DEFAULT_BOARD_COLUMN_FR.length || available <= 0) return
    const startX = event.clientX
    const startFr = [...columnFrRef.current]
    setResizingColumns(true)
    const onMove = (moveEvent: PointerEvent): void => {
      const next = resizeBoardColumnFr(startFr, index, moveEvent.clientX - startX, available)
      columnFrRef.current = next
      setColumnFr(next)
    }
    const finish = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setResizingColumns(false)
      storeColumnFr(columnFrRef.current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const resetColumnWidths = (): void => {
    const next = [...DEFAULT_BOARD_COLUMN_FR]
    columnFrRef.current = next
    setColumnFr(next)
    storeColumnFr(next)
  }

  const openDrawer = (taskId: string): void => {
    // 打开详情即视为「查看」：记录 lastSeenAt，未读卡立即转为已读并回到已读分组。
    const row = state.tasks.find(item => item.id === taskId)
    if (row !== undefined) {
      const next = markBoardTaskSeen(readStateRef.current, row, Date.now())
      readStateRef.current = next
      storeBoardRead(next)
      setReadState(next)
    }
    setDrawer({ phase: 'loading', taskId })
    void store.getTaskDetail(taskId).then(result => {
      if (result.ok) {
        setDrawer({ phase: 'ready', taskId, detail: result.data })
        return
      }
      setDrawer({ phase: 'error', taskId, message: result.failure.message })
    })
  }

  const refreshDrawer = (taskId: string): void => {
    // 卡片 hover 快捷验收不打开详情：没有对应抽屉时不要因为刷新把抽屉弹出来。
    if (drawer === null || drawer.taskId !== taskId) return
    void store.getTaskDetail(taskId).then(result => {
      if (result.ok) setDrawer({ phase: 'ready', taskId, detail: result.data })
    })
  }

  const archiveTask = (task: TaskView): void => {
    void store.archiveTask(task.id).then(result => {
      if (result.ok && drawer !== null && drawer.taskId === task.id) setDrawer(null)
    })
  }

  const cancelTask = (task: TaskView): void => {
    void store.cancelTask(task.id).then(result => {
      if (result.ok && drawer !== null && drawer.taskId === task.id) setDrawer(null)
    })
  }

  const pauseTask = (task: TaskView): void => {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('board.pause.confirm'))) return
    void store.pauseTask(task.id).then(result => {
      if (result.ok) refreshDrawer(task.id)
    })
  }

  const restoreTask = async (task: TaskView): Promise<boolean> => {
    const result = await store.restoreTask(task.id)
    return result.ok
  }

  const changePriority = (task: TaskView, priority: string): void => {
    void store.patchBoardTask(task.id, buildBoardPatch('priority', priority)).then(result => {
      if (result.ok) refreshDrawer(task.id)
    })
  }

  const acceptTask = (task: TaskView, note?: string): void => {
    void store.acceptTask(task.id, note).then(result => {
      if (result.ok) refreshDrawer(task.id)
    })
  }

  const reworkTask = (task: TaskView, comment: string): void => {
    void store.reworkTask(task.id, comment).then(result => {
      if (result.ok) refreshDrawer(task.id)
    })
  }

  const changeTitle = (task: TaskView, title: string): void => {
    const value = title.trim()
    if (value === '' || value === task.title) return
    void store.patchBoardTask(task.id, buildBoardPatch('title', value.slice(0, 200))).then(result => {
      if (result.ok) refreshDrawer(task.id)
    })
  }

  const drawerTask = drawer === null ? undefined : findDrawerTask(state, drawer)
  const drawerSnapshotTask = drawer === null ? undefined : state.tasks.find(row => row.id === drawer.taskId)
  // 工作会话 turn/start|end、commander_task_report 等 Host 侧变化会推整行 task.updated；
  // 抽屉里的会话状态/最近更新来自 GET tasks/:id，打开后不会自己变，快照行变新就重拉一次。
  React.useEffect(() => {
    if (drawer === null || drawer.phase !== 'ready' || drawer.detail.task === undefined) return
    const snapshotUpdated = drawerSnapshotTask?.updatedAt ?? 0
    const detailUpdated = drawer.detail.task.updatedAt ?? 0
    if (snapshotUpdated <= detailUpdated) return
    refreshDrawer(drawer.taskId)
  }, [drawer, drawerSnapshotTask?.updatedAt])

  return (
    <div className="dshc-board dshc-root" ref={boardRef} aria-label={t('board.title')}>
      <style>{STYLES}</style>

      <header className="dshc-board-header">
        <div className="dshc-board-tabs" role="tablist" aria-label={t('board.title')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'board'}
            className="dshc-board-tab"
            data-active={tab === 'board' ? 'true' : 'false'}
            onClick={() => { setTab('board') }}
          >
            {t('board.tab.board')}
            <span className="dshc-board-tab-count">{BOARD_COLUMNS.reduce((sum, column) => sum + grouped[column.id].length, 0)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'trash'}
            className="dshc-board-tab"
            data-active={tab === 'trash' ? 'true' : 'false'}
            onClick={() => { setTab('trash') }}
          >
            {t('board.tab.trash')}
            <span className="dshc-board-tab-count">{trashCount(state)}</span>
          </button>
        </div>
        {tab === 'board' && activeSessionChain !== null && sessionHint !== null ? (
          <div
            className="dshc-board-hover-hint"
            data-tone="session"
            title={sessionHint.entries.map(entry => `${entry.title === '' ? t('board.drawer.unnamedSession') : entry.title} · ${entry.sessionId}`).join('\n')}
          >
            <i aria-hidden />
            <span>{t('board.card.sharedSession')}</span>
            <span className="dshc-board-hover-title">
              {sessionHint.entries.map(entry => (entry.title === '' ? t('board.drawer.unnamedSession') : entry.title)).join(t('board.card.sharedSessionJoin'))}
              {sessionHint.more > 0 ? ` +${String(sessionHint.more)}` : ''}
            </span>
            <em>{t('board.card.sharedSessionCount', { n: activeSessionChain.size })}</em>
          </div>
        ) : null}
      </header>

      {tab === 'board' ? (
        <BoardFilterBar
          filter={filter}
          onChange={changeFilter}
          onClear={clearFilter}
          workspaces={workspaceOptions}
          shown={boardVisibleTasks(filteredTasks).length}
          total={boardVisibleTasks(state.tasks).length}
          t={t}
        />
      ) : null}

      {tab === 'board' ? (
        <div className="dshc-board-columns-wrap" ref={boardWrapRef}>
          <div
            className="dshc-board-columns"
            data-resizing={resizingColumns ? 'true' : 'false'}
            style={{ gridTemplateColumns: columnFr.map(fr => `minmax(${String(BOARD_COLUMN_MIN_PX)}px, ${String(fr)}fr)`).join(' ') }}
          >
          {BOARD_COLUMNS.map((column, columnIndex) => (
            <section
              key={column.id}
              className="dshc-board-column"
              data-column={column.id}
              data-focus={focusedColumn === column.id ? 'true' : 'false'}
            >
              <header className="dshc-board-column-head">
                <span className="dshc-board-column-title">{t(column.labelKey)}</span>
                <span className="dshc-board-count">{grouped[column.id].length}</span>
              </header>
              <div className="dshc-board-column-body">
                {grouped[column.id].length === 0 ? (
                  <div className="dshc-board-column-empty">{t(filterActive ? 'board.filter.empty' : 'board.column.empty')}</div>
                ) : null}
                {grouped[column.id].map(task => {
                  const inChain = activeChain !== null && activeChain.has(task.id)
                  const inSession = activeSessionChain !== null && activeSessionChain.has(task.id)
                  // 淡化按「任一关系命中」判定：依赖链之外的会话卡不能被依赖高亮淡掉。
                  const related = inChain || inSession
                  const cardTime = formatBoardTime(task.createdAt ?? task.lastActivityAt ?? task.updatedAt)
                  // 只有当前轮的运行数据才进底行；旧轮 runtime 不冒充本轮。
                  const showsRun = task.status === 'running' && task.runtime !== undefined && task.runtime.round === taskRoundOf(task)
                  // 未读标识只属于待验收列：本次进入 review 后还没打开过详情。
                  const unread = column.id === 'review' && isReviewTaskUnread(task, readState[task.id])
                  const cardBadges: ReactNode[] = []
                  if (unread) cardBadges.push(<span key="unread" className="dshc-board-badge" data-tone="unread" title={t('board.card.unreadHint')}>{t('board.card.unread')}</span>)
                  if (hasPendingDispatch(task, pendingTaskIds)) cardBadges.push(<span key="pending" className="dshc-board-badge" data-tone="pending">{t('board.card.pendingConfirm')}</span>)
                  if (task.pendingContinue === true) cardBadges.push(<span key="continue" className="dshc-board-badge" data-tone="continue">{t('board.card.continueDispatch')}</span>)
                  // 状态机仍保留 queued（排队中），但它并入「运行中」列：用徽标区分，不另开列。
                  if (task.status === 'queued') cardBadges.push(<span key="queued" className="dshc-board-badge" data-tone="queued">{t('board.card.queued')}</span>)
                  return (
                  <article
                    key={task.id}
                    className="dshc-board-card"
                    data-task-id={task.id}
                    data-status={task.status ?? ''}
                    data-unread={unread ? 'true' : 'false'}
                    data-pending-dispatch={hasPendingDispatch(task, pendingTaskIds) ? 'true' : 'false'}
                    title={inSession && task.primarySessionId !== undefined
                      ? t('board.card.sharedSessionHint', { id: task.primarySessionId })
                      : undefined}
                    data-dep-dim={activeChain !== null && !related ? 'true' : 'false'}
                    data-dep-chain={inChain ? 'true' : 'false'}
                    data-dep-active={activeChain !== null && activeTaskId === task.id ? 'true' : 'false'}
                    data-session-dim={activeSessionChain !== null && !related ? 'true' : 'false'}
                    data-session-chain={inSession ? 'true' : 'false'}
                    data-session-active={activeSessionChain !== null && activeTaskId === task.id ? 'true' : 'false'}
                    tabIndex={0}
                    role="button"
                    aria-label={task.title ?? task.id}
                    onClick={() => { openDrawer(task.id) }}
                    onMouseEnter={() => { setHoveredTaskId(task.id) }}
                    onMouseLeave={() => { setHoveredTaskId(current => (current === task.id ? null : current)) }}
                    onFocus={() => { setHoveredTaskId(task.id) }}
                    onBlur={event => {
                      const next = event.relatedTarget
                      if (next instanceof Node && event.currentTarget.contains(next)) return
                      setHoveredTaskId(current => (current === task.id ? null : current))
                    }}
                    onKeyDown={event => {
                      // 卡片内图标按钮自己处理键盘；否则 Enter/Space 会先冒泡成「打开详情」。
                      if (event.target !== event.currentTarget) return
                      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDrawer(task.id) }
                    }}
                  >
                    <div className="dshc-board-card-head">
                      <span className="dshc-board-card-title">{task.title ?? task.id}</span>
                      {cardBadges.length === 0 ? null : <span className="dshc-board-card-flags">{cardBadges}</span>}
                    </div>
                    <div className="dshc-board-card-chips">
                      <WorkspaceChip
                        className="dshc-board-card-workspace"
                        name={workspaceName(task.workspaceId)}
                        tone={workspaceTone(task.workspaceId)}
                        title={t('board.card.workspaceHint', { name: workspaceName(task.workspaceId) })}
                      />
                      <span
                        className="dshc-board-priority"
                        data-priority={task.priority ?? 'normal'}
                        title={t('board.card.priorityHint', { priority: t(priorityLabelKey(task.priority)) })}
                      >
                        {t(priorityLabelKey(task.priority))}
                      </span>
                      <span className="dshc-board-round" title={formatRound(t, task.round)}>{formatRound(t, task.round)}</span>
                    </div>
                    {task.block?.reason === undefined && task.block?.code === undefined ? null : (
                      <div className="dshc-board-card-block">
                        {`${t('board.card.blocked')}：${blockDisplayText(task) ?? ''}`}
                      </div>
                    )}
                    <div className="dshc-board-card-foot">
                      <span className="dshc-board-card-run-group">
                        {showsRun ? <BoardRunStat runtime={task.runtime as TaskRuntimeView} t={t} /> : null}
                        {showsRun && cardTime !== '' ? <span className="dshc-board-card-sep" data-when-sep="true" aria-hidden>·</span> : null}
                        {cardTime === '' ? null : <span className="dshc-board-card-when">{cardTime}</span>}
                      </span>
                      {(() => {
                        // 运行中/待验收共用同一数据源（task.capability enabled/total）；缺失则隐藏。
                        const capability = boardCapabilityBadge(task)
                        if (capability === null) return null
                        // 降级必须可见，即使 0/0；正常空集显示「未选中能力」，不再隐藏。
                        if (capability.degraded) {
                          const detail = [
                            capability.errorCode ?? '',
                            capability.attempts !== undefined ? `attempts=${capability.attempts}` : '',
                          ].filter(item => item !== '').join(' · ')
                          return (
                            <span className="dshc-board-card-cap" data-field="capability" data-degraded="true" title={t('task.capabilityDegradedHint')}>
                              <span className="dshc-cap-degraded">
                                {`${t('task.capabilityDegraded')}：${capability.reason ?? 'unknown'}${detail === '' ? '' : ` (${detail})`}`}
                              </span>
                            </span>
                          )
                        }
                        const count = `${capability.enabled}/${capability.total}`
                        const label = capability.noSelection ? t('task.capabilityNoSelection') : t('task.capability')
                        const skipped = capability.unclosableCount !== undefined && capability.unclosableCount > 0
                          ? ` · ${t('task.capabilitySkipped', { count: String(capability.unclosableCount) })}`
                          : ''
                        return <span className="dshc-board-card-cap" data-field="capability" title={`${t('task.capabilityHint')}${skipped}`}>{`${label} (${count})`}</span>
                      })()}
                    </div>
                    <div className="dshc-board-card-actions" role="group" aria-label={t('board.card.actions')}>
                      {task.primarySessionId === undefined || openSession === undefined ? null : (
                        <BoardCardAction
                          action="open-session"
                          icon="open"
                          label={t('board.action.openSession')}
                          onClick={() => { openSession(task.primarySessionId ?? '') }}
                        />
                      )}
                      {canPauseTask(task) ? (
                        <BoardCardAction
                          action="pause"
                          icon="pause"
                          label={t('board.action.pause')}
                          onClick={() => { pauseTask(task) }}
                        />
                      ) : null}
                      {canRepairReply(task) ? (
                        <BoardCardAction
                          action="repair-reply"
                          icon="repair"
                          label={t('board.action.repairReply')}
                          onClick={() => { void store.repairTaskReply(task.id) }}
                        />
                      ) : null}
                      {canCancelTask(task) ? (
                        <BoardCardAction
                          action="cancel"
                          icon="cancel"
                          label={t('board.action.cancel')}
                          onClick={() => { cancelTask(task) }}
                        />
                      ) : null}
                      {canAcceptTask(task) ? (
                        <BoardCardAction
                          action="accept"
                          icon="accept"
                          label={t('board.action.quickAccept')}
                          onClick={() => { acceptTask(task) }}
                        />
                      ) : null}
                      {canArchiveTask(task) ? (
                        <BoardCardAction
                          action="archive"
                          icon="archive"
                          label={t('board.action.archive')}
                          onClick={() => { archiveTask(task) }}
                        />
                      ) : null}
                    </div>
                  </article>
                  )
                })}
              </div>
              {columnIndex < BOARD_COLUMNS.length - 1 ? (
                <span
                  className="dshc-board-resizer"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('board.columns.resize')}
                  title={t('board.columns.resize')}
                  onPointerDown={event => { beginColumnResize(event, columnIndex) }}
                  onDoubleClick={event => { event.preventDefault(); resetColumnWidths() }}
                />
              ) : null}
            </section>
          ))}
          </div>
          <DependencyOverlay
            tasks={filteredTasks}
            activeTaskId={activeChain === null ? null : activeTaskId}
            wrapRef={boardWrapRef}
            layoutKey={`${columnFr.join(',')}:${String(state.rev)}:${String(filteredTasks.length)}`}
          />
        </div>
      ) : (
        <ArchivePane
          store={store}
          t={t}
          workspaces={state.workspaces.map(workspace => ({ id: workspace.id }))}
          workspaceName={workspaceName}
          allTotal={trashCount(state)}
          onRestore={restoreTask}
        />
      )}

      {drawer === null ? null : (
        <TaskDrawer
          t={t}
          drawer={drawer}
          task={drawerTask}
          state={state}
          workspaceTones={workspaceTones}
          openSession={openSession}
          onClose={() => { setDrawer(null) }}
          onArchive={archiveTask}
          onCancel={cancelTask}
          onPause={pauseTask}
          onPriority={changePriority}
          onTitle={changeTitle}
          onAccept={acceptTask}
          onRework={reworkTask}
        />
      )}

      {/* 飞层固定在看板根节点内、列滚动容器外：ghost 不会被列 body 的 overflow 裁掉。 */}
      <div className="dshc-board-flight-layer" ref={flightLayerRef} aria-hidden="true" />
    </div>
  )
}

const SESSION_STATUS_KEYS: Readonly<Record<string, string>> = {
  queued: 'board.drawer.sessionStatus.queued',
  running: 'board.drawer.sessionStatus.running',
  idle: 'board.drawer.sessionStatus.idle',
  missing: 'board.drawer.sessionStatus.missing',
}

const DISPATCH_OUTCOME_KEYS: Readonly<Record<string, string>> = {
  auto: 'board.drawer.outcome.auto',
  confirmed: 'board.drawer.outcome.confirmed',
  overridden: 'board.drawer.outcome.overridden',
  cancelled: 'board.drawer.outcome.cancelled',
  jev_unavailable: 'board.drawer.outcome.jevUnavailable',
  rejected: 'board.drawer.outcome.rejected',
}

function sessionStatusKey(status: string | undefined): string {
  const key = status === undefined ? undefined : SESSION_STATUS_KEYS[status]
  return key ?? 'board.drawer.sessionStatus.unknown'
}

function dispatchOutcomeKey(outcome: string | undefined): string {
  const key = outcome === undefined ? undefined : DISPATCH_OUTCOME_KEYS[outcome]
  return key ?? 'board.drawer.outcome.other'
}

const EDIT_FIELD_KEYS: Readonly<Record<string, string>> = {
  status: 'board.field.status',
  priority: 'board.field.priority',
  title: 'board.field.title',
  progress: 'board.field.progress',
  capabilityNeeds: 'board.field.capabilityNeeds',
  dependsOn: 'board.field.dependsOn',
}

function editFieldKey(field: string | undefined): string {
  const key = field === undefined ? undefined : EDIT_FIELD_KEYS[field]
  return key ?? 'board.field.title'
}

function formatEditValue(field: string | undefined, value: unknown, t: Translate): string {
  if (typeof value === 'string') {
    if (field === 'status') return t(statusLabelKey(value))
    if (field === 'priority') return t(priorityLabelKey(value))
    return value === '' ? '—' : value
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '—'
    return value.map(item => typeof item === 'string' ? item : stringifyEditValue(item)).join('、')
  }
  return stringifyEditValue(value)
}

function roundTargetLabel(round: TaskRoundView, state: CommanderView, t: Translate, fallbackWorkspaceId?: string): string {
  const target = round.dispatch?.finalTarget
  const workspaceId = target?.workspaceId ?? fallbackWorkspaceId
  const name = workspaceNameOf(state, workspaceId)
  return target?.mode === 'new' || target?.mode === 'attach'
    ? `${name} · ${t(target.mode === 'new' ? 'dispatch.mode.new' : 'dispatch.mode.attach')}`
    : name
}

function roundTimeRange(round: TaskRoundView): string {
  const start = round.startedAt === undefined ? '' : formatClockTime(round.startedAt)
  const end = round.endedAt === undefined ? '' : formatClockTime(round.endedAt)
  if (start === '' && end === '') return ''
  if (start === '' || end === '' || start === end) return start || end
  return `${start}–${end}`
}

function roundEventText(item: { type?: string; text?: string }, t: Translate): string {
  const text = item.text ?? ''
  if (item.type === 'status') {
    const match = /^状态\s*->\s*([a-z_]+)$/u.exec(text)
    if (match?.[1] !== undefined) return `${t('board.drawer.feed.statusChanged')} ${t(statusLabelKey(match[1]))}`
  }
  return text
}

function roundEventLabel(type: string | undefined, t: Translate): string {
  switch (type) {
    case 'created': return t('board.drawer.feed.created')
    case 'status': return t('board.drawer.feed.status')
    case 'user_edit': return t('board.drawer.feed.edit')
    case 'edit': return t('board.drawer.feed.modified')
    case 'set_dependencies': return t('board.drawer.feed.dependencies')
    case 'block': return t('board.drawer.feed.block')
    case 'recover': return t('board.drawer.feed.recover')
    case 'cancel': return t('board.drawer.feed.cancel')
    case 'accept': return t('board.drawer.feed.accept')
    case 'session_stop': return t('board.drawer.feed.sessionStop')
    case 'rework': return t('board.drawer.feed.rework')
    case 'continue': return t('board.drawer.feed.continue')
    case 'continue_request': return t('board.drawer.feed.continueRequest')
    default: return t('board.drawer.feed.status')
  }
}

type TimelineActor = 'user' | 'commander' | 'host'

/** 旧记录没有 actor：只从明确的中文前缀回退推断，猜不出就不显示。 */
function timelineActorOf(item: TaskTimelineView): TimelineActor | undefined {
  if (item.actor !== undefined) return item.actor
  const text = item.text ?? ''
  if (text.startsWith('用户') || text.startsWith('看板')) return 'user'
  if (text.startsWith('指挥官') || text.startsWith('整理报告')) return 'commander'
  if (item.type === 'created') return 'commander'
  if (item.type === 'dispatch' || item.type === 'continue' || item.type === 'session_stop') return 'host'
  return undefined
}

function ActorBadge({ item, t }: { item: TaskTimelineView; t: Translate }): ReactNode {
  const actor = timelineActorOf(item)
  if (actor === undefined) return null
  return <span className="dshc-d-actor" data-actor={actor}>{t(`board.drawer.actor.${actor}`)}</span>
}

function ChangeRows({ changes, t, state }: {
  changes: readonly TaskTimelineChangeView[]
  t: Translate
  state: CommanderView
}): ReactNode {
  const rows = changes.filter(change => change !== undefined && (change.field ?? '') !== '')
  if (rows.length === 0) return null
  return (
    <ul className="dshc-d-diff">
      {rows.map((change, index) => {
        const field = change.field
        if (field === 'dependsOn') {
          const before = Array.isArray(change.before) ? change.before : []
          const after = Array.isArray(change.after) ? change.after : []
          const added = after.filter(id => !before.includes(id))
          const removed = before.filter(id => !after.includes(id))
          const titleOf = (id: string): string => state.tasks.find(row => row.id === id)?.title ?? id
          return (
            <li key={`change_${String(index)}`} data-field={field} className="dshc-d-diff-deps">
              <span>{t(editFieldKey(field))}</span>
              {added.length === 0 ? null : <span className="dshc-d-diff-added">{`+ ${added.map(titleOf).join('、')}`}</span>}
              {removed.length === 0 ? null : <span className="dshc-d-diff-removed">{`− ${removed.map(titleOf).join('、')}`}</span>}
              {added.length === 0 && removed.length === 0 ? <span>—</span> : null}
            </li>
          )
        }
        return (
          <li key={`change_${String(index)}`} data-field={field}>
            <span>{t(editFieldKey(field))}</span>
            <b>{formatEditValue(field, change.before, t)}</b>
            <i aria-hidden>{'→'}</i>
            <b>{formatEditValue(field, change.after, t)}</b>
          </li>
        )
      })}
    </ul>
  )
}

function RoundEvent({ kind, at, label, extra, children }: {
  kind: string
  at?: number | undefined
  label: string
  extra?: ReactNode | undefined
  children: ReactNode
}): ReactNode {
  return (
    <article className="dshc-d-round-ev" data-kind={kind}>
      <div className="dshc-d-round-rail" aria-hidden><span /></div>
      <div className="dshc-d-round-ev-main">
        <div className="dshc-d-round-ev-meta">
          {at === undefined ? null : <time>{formatClockTime(at)}</time>}
          <span className="dshc-d-round-ev-kind">{label}</span>
          {extra}
        </div>
        {children}
      </div>
    </article>
  )
}

function DispatchBriefBlock({ dispatch, t, workspaceName }: {
  dispatch: TaskDispatchDetailView
  t: Translate
  workspaceName: (workspaceId: string | undefined) => string
}): ReactNode {
  const [expanded, setExpanded] = React.useState(false)
  const brief = dispatch.brief ?? ''
  return (
    <div className="dshc-d-brief-card">
      <div className="dshc-d-brief-head">
        <b>{t('board.drawer.dispatchContent')}</b>
        <span>{t('board.drawer.dispatchNote')}</span>
        {brief === '' ? null : (
          <button type="button" className="dshc-d-link" onClick={() => { setExpanded(value => !value) }}>
            {expanded ? t('board.drawer.collapseBrief') : t('board.drawer.expandBrief')}
          </button>
        )}
      </div>
      {brief === ''
        ? <p className="dshc-d-brief-empty">{t('board.drawer.briefMissing')}</p>
        : <pre className="dshc-d-brief" data-open={expanded ? 'true' : 'false'}>{brief}</pre>}
      <DispatchReceipt dispatch={dispatch} at={dispatch.createdAt} t={t} workspaceName={workspaceName} />
    </div>
  )
}

function RoundSection({ round, task, state, t, openSession, acceptanceRef, expanded, onToggle }: {
  round: TaskRoundView
  task: TaskView
  state: CommanderView
  t: Translate
  openSession: ((sessionId: string) => void) | undefined
  acceptanceRef: React.MutableRefObject<HTMLElement | null>
  expanded: boolean
  onToggle: () => void
}): ReactNode {
  const summary = acceptanceSummary(round.acceptance)
  const materials = round.materials ?? []
  const imageMaterials = materials.filter(isPreviewableImage)
  const [previewId, setPreviewId] = React.useState<string | null>(null)
  const [fileMaterial, setFileMaterial] = React.useState<ReportMaterialView | null>(null)
  const [materialNotice, setMaterialNotice] = React.useState<string | null>(null)
  const materialNoticeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const materialsRef = React.useRef<HTMLDivElement | null>(null)
  const previewIndex = previewId === null ? -1 : imageMaterials.findIndex((material) => material.id === previewId)
  const showMaterialNotice = (text: string): void => {
    setMaterialNotice(text)
    if (materialNoticeTimer.current !== null) clearTimeout(materialNoticeTimer.current)
    materialNoticeTimer.current = setTimeout(() => {
      setMaterialNotice(null)
      materialNoticeTimer.current = null
    }, 6000)
  }
  React.useEffect(() => () => {
    if (materialNoticeTimer.current !== null) clearTimeout(materialNoticeTimer.current)
  }, [])
  React.useEffect(() => {
    setPreviewId(null)
    setFileMaterial(null)
    setMaterialNotice(null)
  }, [round.round])
  React.useEffect(() => {
    if (!expanded) {
      setPreviewId(null)
      setFileMaterial(null)
      setMaterialNotice(null)
    }
  }, [expanded])
  const openMaterial = (material: ReportMaterialView): void => {
    if (isPreviewableImage(material)) {
      setPreviewId(material.id ?? '')
      return
    }
    if (material.kind === 'link') {
      openMaterialLink(material.url)
      return
    }
    // HTML 直接交给 Host 用系统默认程序打开 file://；成功不显示任何结果窗口。
    if (previewRendererFor(material.path ?? material.url, material.meta?.mime) === 'html') {
      void openMaterialHtml(material).then((result) => {
        if (result === 'opened') {
          setMaterialNotice(null)
          return
        }
        showMaterialNotice(t('board.drawer.materialHtmlOpenFallback'))
      })
      return
    }
    setFileMaterial(material)
  }
  const dispatch = round.dispatch
  const target = roundTargetLabel(round, state, t, task.workspaceId)
  const timeRange = roundTimeRange(round)
  const created = round.timeline.find(item => item.type === 'created')
  const reportEvent = [...round.timeline].reverse().find(item => item.type === 'report')
  const auditEditItems = round.timeline.filter(item => item.type === 'user_edit' || item.type === 'edit')
  const matchedEditTimes = new Set(auditEditItems.map(item => item.at))
  // 旧 Host 只在 boardEdits 里存 diff、timeline 文案含糊：同 at 的 edit 行用 boardEdits 补差异，
  // 没有对应 timeline 的（更旧数据）才单独成行，避免同一改动出现两条历史。
  const legacyEdits = round.edits.filter(edit => !matchedEditTimes.has(edit.at))
  const simple = round.timeline.filter(item => {
    if (item.type === 'created' || item.type === 'dispatch' || item.type === 'report' || item.type === 'continue') return false
    if (item.type === 'user_edit' || item.type === 'edit') return false
    if (item.type === 'continue_request' && round.userRequest !== undefined) return false
    return true
  })
  return (
    <section className="dshc-d-round" data-current={round.isCurrent ? 'true' : 'false'} id={`dshc-round-${String(round.round)}`}>
      <header className="dshc-d-round-head">
        <div className="dshc-d-round-head-main">
          <span className="dshc-d-round-index">{formatRound(t, round.round)}</span>
          <span className="dshc-d-round-target">{target}</span>
          {round.isCurrent ? <span className="dshc-d-round-current">{t('board.drawer.currentRound')}</span> : null}
        </div>
        <div className="dshc-d-round-head-right">
          {timeRange === '' ? null : <span className="dshc-d-round-time">{timeRange}</span>}
          {round.acceptance.length === 0 ? null : <span className="dshc-d-round-acc">{`${String(summary.evidence)}/${String(summary.total)}`}</span>}
          {materials.length === 0 ? null : <span className="dshc-d-round-mat">{t('board.drawer.materialsShort', { count: String(materials.length) })}</span>}
          <button type="button" className="dshc-d-link" onClick={onToggle}>
            {expanded ? t('board.drawer.collapse') : t('board.drawer.expand')}
          </button>
        </div>
      </header>
      {expanded ? (
        <div className="dshc-d-round-events">
          {created === undefined ? null : (
            <RoundEvent kind="created" at={created.at} label={roundEventLabel('created', t)} extra={<ActorBadge item={created} t={t} />}>
              <p className="dshc-d-round-text">{roundEventText(created, t)}</p>
            </RoundEvent>
          )}
          {round.userRequest === undefined ? null : (
            <RoundEvent
              kind="user"
              at={round.userRequest.at}
              label={t('board.drawer.userRequest')}
              extra={
                <span className="dshc-d-round-source">
                  {t(round.userRequest.source === 'board' ? 'board.drawer.source.board' : 'board.drawer.source.chat')}
                </span>
              }
            >
              <blockquote className="dshc-d-user-quote">{round.userRequest.text}</blockquote>
            </RoundEvent>
          )}
          {dispatch === undefined ? null : (
            <RoundEvent
              kind="dispatch"
              at={dispatch.createdAt}
              label={t('board.drawer.feed.dispatch')}
              extra={
                <>
                  <span className="dshc-d-actor" data-actor="host">{t('board.drawer.actor.host')}</span>
                  <span className="dshc-d-round-target">{target}</span>
                </>
              }
            >
              <DispatchBriefBlock dispatch={dispatch} t={t} workspaceName={workspaceId => workspaceNameOf(state, workspaceId)} />
            </RoundEvent>
          )}
          {round.sessions.length === 0 ? null : (
            <RoundEvent
              kind="session"
              at={dispatch?.createdAt ?? round.startedAt}
              label={t('board.drawer.workSession')}
              extra={<span className="dshc-d-actor" data-actor="host">{t('board.drawer.actor.host')}</span>}
            >
              <div className="dshc-d-round-sessions">
                {round.sessions.map((row, index) => (
                  <DrawerSessionCard
                    key={row.sessionId ?? `round_${String(round.round)}_session_${String(index)}`}
                    row={row}
                    t={t}
                    primary={row.sessionId !== undefined && row.sessionId === task.primarySessionId}
                    onOpen={openSession === undefined || row.sessionId === undefined
                      ? undefined
                      : () => { openSession(row.sessionId ?? '') }}
                  />
                ))}
              </div>
            </RoundEvent>
          )}
          {round.acceptance.length === 0 && round.reportSummary === undefined && materials.length === 0 ? null : (
            <RoundEvent
              kind="report"
              at={reportEvent?.at ?? round.endedAt}
              label={t('board.drawer.feed.report')}
              extra={
                <>
                  <span className="dshc-d-actor" data-actor="commander">{t('board.drawer.actor.commander')}</span>
                  {round.acceptance.length === 0 && materials.length === 0
                    ? null
                    : (
                      <span className="dshc-d-round-report-badges">
                        {round.acceptance.length === 0 ? null : <span className="dshc-d-round-ok">{`${String(summary.evidence)}/${String(summary.total)} ${t('board.drawer.evidenceShort')}`}</span>}
                        {materials.length === 0 ? null : <span className="dshc-d-mat-badge">{t('board.drawer.materialsShort', { count: String(materials.length) })}</span>}
                      </span>
                      )}
                </>
              }
            >
              <div ref={round.isCurrent ? node => { acceptanceRef.current = node } : undefined}>
                {round.reportSummary === undefined ? null : (
                  <ConclusionCard
                    text={round.reportSummary}
                    t={t}
                    materials={materials}
                    onViewMaterials={() => { materialsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
                  />
                )}
                {materials.length === 0 ? null : (
                  <>
                    <MaterialsSection materials={materials} t={t} sectionRef={materialsRef} onOpen={openMaterial} />
                    {materialNotice === null ? null : <p className="dshc-d-mat-notice" role="status">{materialNotice}</p>}
                  </>
                )}
                {round.acceptance.length === 0 ? null : <AcceptanceList rows={round.acceptance} t={t} materials={materials} onMaterial={openMaterial} />}
              </div>
            </RoundEvent>
          )}
          {auditEditItems.map((item, index) => {
            const boardEdit = round.edits.find(edit => edit.at === item.at)
            const changes: readonly TaskTimelineChangeView[] = (item.changes?.length ?? 0) > 0
              ? (item.changes ?? [])
              : boardEdit === undefined
                ? []
                : [{ field: boardEdit.field ?? '', before: boardEdit.before, after: boardEdit.after }]
            return (
              <RoundEvent
                key={`round_${String(round.round)}_audit_edit_${String(index)}`}
                kind={item.type ?? 'edit'}
                at={item.at}
                label={roundEventLabel(item.type, t)}
                extra={<ActorBadge item={item} t={t} />}
              >
                {changes.length === 0
                  ? <p className="dshc-d-round-text">{roundEventText(item, t)}</p>
                  : <ChangeRows changes={changes} t={t} state={state} />}
              </RoundEvent>
            )
          })}
          {legacyEdits.map((edit, index) => (
            <RoundEvent
              key={`round_${String(round.round)}_legacy_edit_${String(index)}`}
              kind="user_edit"
              at={edit.at}
              label={t('board.drawer.feed.edit')}
              extra={<span className="dshc-d-actor" data-actor="user">{t('board.drawer.actor.user')}</span>}
            >
              <ChangeRows
                changes={[{ field: edit.field ?? '', before: edit.before, after: edit.after }]}
                t={t}
                state={state}
              />
            </RoundEvent>
          ))}
          {simple.map((item, index) => (
            <RoundEvent
              key={`round_${String(round.round)}_simple_${String(index)}`}
              kind={item.type ?? 'status'}
              at={item.at}
              label={roundEventLabel(item.type, t)}
              extra={<ActorBadge item={item} t={t} />}
            >
              {item.type === 'set_dependencies' && (item.changes?.length ?? 0) > 0
                ? <ChangeRows changes={item.changes ?? []} t={t} state={state} />
                : <p className="dshc-d-round-text">{roundEventText(item, t)}</p>}
            </RoundEvent>
          ))}
        </div>
      ) : (
        <p className="dshc-d-round-summary">
          {round.userRequest?.text ?? (round.reportSummary ?? '')}
          {round.acceptance.length === 0 ? '' : ` · ${String(summary.evidence)}/${String(summary.total)} ${t('board.drawer.evidenceShort')}`}
          {materials.length === 0 ? '' : ` · ${t('board.drawer.materialsShort', { count: String(materials.length) })}`}
        </p>
      )}
      {expanded && previewIndex >= 0 ? (
        <MaterialLightbox
          images={imageMaterials}
          index={previewIndex}
          t={t}
          onChange={(index) => { setPreviewId(imageMaterials[index]?.id ?? null) }}
          onClose={() => { setPreviewId(null) }}
        />
      ) : null}
      {expanded && fileMaterial !== null ? (
        <MaterialPreviewDialog material={fileMaterial} t={t} onClose={() => { setFileMaterial(null) }} />
      ) : null}
    </section>
  )
}

function PendingContinueCard({ text, at, t }: { text: string; at?: number | undefined; t: Translate }): ReactNode {
  return (
    <div className="dshc-d-pending-continue">
      <div className="dshc-d-pending-head">
        <b>{t('board.drawer.pendingContinue')}</b>
        {at === undefined ? null : <time>{formatClockTime(at)}</time>}
      </div>
      <p>{text}</p>
    </div>
  )
}

/** Right-side task detail drawer (scheme D: title first, then round-by-round review). */
function TaskDrawer({
  t, drawer, task, state, workspaceTones, openSession, onClose, onArchive, onCancel, onPause, onPriority, onTitle, onAccept, onRework,
}: {
  t: Translate
  drawer: DrawerState
  task: TaskView | undefined
  state: CommanderView
  workspaceTones: ReadonlyMap<string, number>
  openSession: ((sessionId: string) => void) | undefined
  onClose: () => void
  onArchive: (task: TaskView) => void
  onCancel: (task: TaskView) => void
  onPause: (task: TaskView) => void
  onPriority: (task: TaskView, priority: string) => void
  onTitle: (task: TaskView, title: string) => void
  onAccept: (task: TaskView, note?: string) => void
  onRework: (task: TaskView, comment: string) => void
}): ReactNode {
  const [confirmAccept, setConfirmAccept] = React.useState(false)
  const [acceptNote, setAcceptNote] = React.useState('')
  const [showRework, setShowRework] = React.useState(false)
  const [reworkComment, setReworkComment] = React.useState('')
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [expandedHistory, setExpandedHistory] = React.useState<Set<number>>(new Set())
  const [currentCollapsed, setCurrentCollapsed] = React.useState(false)
  const [goalExpanded, setGoalExpanded] = React.useState(false)
  const [railOverflow, setRailOverflow] = React.useState<'none' | 'start' | 'end' | 'both'>('none')
  const bodyRef = React.useRef<HTMLDivElement | null>(null)
  const acceptanceRef = React.useRef<HTMLElement | null>(null)
  const menuRef = React.useRef<HTMLDivElement | null>(null)
  const roundTrackRef = React.useRef<HTMLDivElement | null>(null)

  React.useEffect(() => {
    setConfirmAccept(false)
    setAcceptNote('')
    setShowRework(false)
    setReworkComment('')
    setMenuOpen(false)
    setExpandedHistory(new Set())
    setCurrentCollapsed(false)
    setGoalExpanded(false)
  }, [drawer.taskId])

  // Every task opens at its beginning (oldest round); the current review sits at the bottom.
  React.useEffect(() => {
    if (bodyRef.current !== null) bodyRef.current.scrollTop = 0
  }, [drawer.taskId])

  React.useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event: MouseEvent): void => {
      if (menuRef.current !== null && event.target instanceof Node && menuRef.current.contains(event.target)) return
      setMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => { document.removeEventListener('mousedown', onPointerDown) }
  }, [menuOpen])

  const rounds = React.useMemo(
    () => (task !== undefined && drawer.phase === 'ready' ? buildTaskRounds(task, drawer.detail) : []),
    [task, drawer],
  )
  const currentRound = rounds.find(round => round.isCurrent) ?? rounds[rounds.length - 1]

  // 轮次导轨在轮数多时横向滚动；默认贴到最右（当前轮一侧），打开详情就能看到最新几轮。
  // data-overflow 驱动两侧渐隐，提示「左边还有更早的轮次」，避免看起来像被裁掉。
  React.useEffect(() => {
    const track = roundTrackRef.current
    if (track === null) return undefined
    const sync = (): void => {
      const max = track.scrollWidth - track.clientWidth
      if (max <= 1) { setRailOverflow('none'); return }
      const atStart = track.scrollLeft <= 1
      const atEnd = track.scrollLeft >= max - 1
      setRailOverflow(atStart ? 'end' : atEnd ? 'start' : 'both')
    }
    track.scrollLeft = track.scrollWidth
    sync()
    track.addEventListener('scroll', sync, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null
    observer?.observe(track)
    return () => {
      track.removeEventListener('scroll', sync)
      observer?.disconnect()
    }
  }, [drawer.taskId, drawer.phase, rounds.length])
  const acceptance = currentRound?.acceptance ?? []
  const summary = acceptanceSummary(acceptance)
  const workspaceCount = task === undefined
    ? 0
    : Array.isArray(task.workspaceIds) && task.workspaceIds.length > 0
      ? task.workspaceIds.length
      : (task.workspaceId === undefined || task.workspaceId === '' ? 0 : 1)

  const isExpanded = (round: TaskRoundView): boolean => round.isCurrent ? !currentCollapsed : expandedHistory.has(round.round)
  const toggleRound = (round: TaskRoundView): void => {
    if (round.isCurrent) {
      setCurrentCollapsed(value => !value)
      return
    }
    setExpandedHistory(previous => {
      const next = new Set(previous)
      if (next.has(round.round)) next.delete(round.round)
      else next.add(round.round)
      return next
    })
  }
  const expandRound = (round: TaskRoundView): void => {
    if (round.isCurrent) setCurrentCollapsed(false)
    else setExpandedHistory(previous => new Set([...previous, round.round]))
  }
  const jumpToRound = (round: TaskRoundView): void => {
    expandRound(round)
    window.setTimeout(() => {
      const node = document.getElementById(`dshc-round-${String(round.round)}`)
      if (node !== null && typeof node.scrollIntoView === 'function') node.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 0)
  }
  const jumpToAcceptance = (): void => {
    setCurrentCollapsed(false)
    window.setTimeout(() => {
      const node = acceptanceRef.current
      if (node !== null && typeof node.scrollIntoView === 'function') node.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 0)
  }

  const closeButton = (
    <button type="button" className="dshc-icon-button" aria-label={t('board.drawer.close')} title={t('board.drawer.close')} onClick={onClose}>
      <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden>
        <path d="M6 6l12 12" /><path d="M18 6L6 18" />
      </svg>
    </button>
  )

  if (drawer.phase !== 'ready' || task === undefined) {
    return (
      <React.Fragment>
        <div className="dshc-board-mask" onClick={onClose} aria-hidden />
        <aside className="dshc-board-drawer" role="dialog" aria-label={t('board.drawer.title')}>
          <header className="dshc-d-head dshc-d-head--slim">
            <span className="dshc-d-slim-title">{t('board.drawer.title')}</span>
            {closeButton}
          </header>
          <div className="dshc-board-state">
            {drawer.phase === 'error' ? `${t('board.error.load')}：${drawer.message}` : t('board.loading')}
          </div>
        </aside>
      </React.Fragment>
    )
  }

  const detail = drawer.detail
  const goalText = (task.goal ?? '').trim()
  const goalLong = (task.goal ?? '').length > 240
  const latestRequest = [...(detail.dispatches ?? [])]
    .reverse()
    .find(row => row.userRequest?.text !== undefined && row.userRequest.text !== '')
    ?? (detail.dispatch?.userRequest?.text !== undefined && detail.dispatch.userRequest.text !== '' ? detail.dispatch : undefined)
  const canOpenPrimary = task.primarySessionId !== undefined && task.primarySessionId !== '' && openSession !== undefined
  const canArchive = canArchiveTask(task)
  const canCancel = canCancelTask(task)
  const canPause = canPauseTask(task)
  const titleOf = (id: string): string => state.tasks.find(row => row.id === id)?.title ?? id
  const nowHint = ((): string => {
    switch (task.status) {
      case 'review':
        return t('board.drawer.waitingReview')
      case 'running':
        return t('board.drawer.inProgress')
      case 'queued':
        // queued 已并入看板「运行中」列，但详情不能误报为已在跑。
        return t('board.drawer.waitingToRun')
      case 'blocked':
        return blockDisplayText(task) ?? t('board.drawer.blockedHint')
      case 'done':
      case 'cancelled':
      case 'archived':
        return t('board.drawer.closed')
      default:
        return t('board.drawer.waitingDispatch')
    }
  })()

  const commitTitle = (value: string): void => {
    const next = value.trim()
    if (next === '' || next === (task.title ?? '')) return
    onTitle(task, next)
  }

  return (
    <React.Fragment>
      <div className="dshc-board-mask" onClick={onClose} aria-hidden />
      <aside className="dshc-board-drawer" role="dialog" aria-label={t('board.drawer.title')}>
        <header className="dshc-d-head">
          <div className="dshc-d-head-actions" ref={menuRef}>
            {canOpenPrimary || canArchive || canCancel ? (
              <button
                type="button"
                className="dshc-icon-button"
                aria-label={t('board.drawer.more')}
                title={t('board.drawer.more')}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => { setMenuOpen(open => !open) }}
              >
                <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden>
                  <circle cx="5.5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="18.5" cy="12" r="1.5" />
                </svg>
              </button>
            ) : null}
            {menuOpen ? (
              <div className="dshc-d-menu" role="menu">
                {canOpenPrimary ? (
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); openSession?.(task.primarySessionId ?? '') }}>
                    {t('board.action.openSession')}
                  </button>
                ) : null}
                {canPause ? (
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onPause(task) }}>
                    {t('board.action.pause')}
                  </button>
                ) : null}
                {canCancel ? (
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onCancel(task) }}>
                    {t('board.action.cancel')}
                  </button>
                ) : null}
                {canArchive ? (
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onArchive(task) }}>
                    {t('board.action.archive')}
                  </button>
                ) : null}
              </div>
            ) : null}
            {closeButton}
          </div>

          <input
            key={`${task.id}:${task.title ?? ''}`}
            className="dshc-d-title"
            defaultValue={task.title ?? ''}
            maxLength={200}
            aria-label={t('board.field.title')}
            onBlur={event => { commitTitle(event.currentTarget.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') {
                event.currentTarget.value = task.title ?? ''
                event.currentTarget.blur()
              }
            }}
          />

          <div className="dshc-d-meta">
            <span className="dshc-d-status" data-status={task.status ?? 'other'}><i aria-hidden />{t(statusLabelKey(task.status))}</span>
            <span className="dshc-d-chip-group">
              <span className="dshc-d-workspace">
                <WorkspaceChip name={workspaceNameOf(state, task.workspaceId)} tone={workspaceTones.get(task.workspaceId ?? '')} />
              </span>
              <select
                className="dshc-d-priority"
                value={task.priority ?? 'normal'}
                aria-label={t('board.field.priority')}
                onChange={event => { onPriority(task, event.target.value) }}
              >
                {BOARD_PRIORITIES.map(priority => (
                  <option key={priority} value={priority}>{t(priorityLabelKey(priority))}</option>
                ))}
              </select>
              <em className="dshc-d-current-workspace">{t('board.drawer.currentWorkspace')}</em>
            </span>
            <span className="dshc-d-round-note">{formatRound(t, task.round)}</span>
            <span className="dshc-d-sep">·</span>
            <span>{t('board.drawer.workspaceCount', { count: workspaceCount })}</span>
            <span className="dshc-d-sep">·</span>
            <span>{`${t('board.drawer.updated')} ${formatBoardTime(task.updatedAt)}`}</span>
            {acceptance.length === 0 ? null : (
              <button type="button" className="dshc-d-jump" onClick={jumpToAcceptance}>
                {`${t('board.drawer.roundAcceptance', { round: roundNumber(task.round) })} ${String(summary.evidence)}/${String(summary.total)} ↓`}
              </button>
            )}
          </div>

          {detail.capabilities === null || detail.capabilities === undefined ? null : (
            <div className="dshc-d-capability" data-degraded={detail.capabilities.degraded === true ? 'true' : 'false'}>
              <b>{t('task.capability')}</b>
              {detail.capabilities.degraded === true ? (
                <>
                  <span className="dshc-cap-degraded">{t('task.capabilityDegraded')}</span>
                  <span>{`${detail.capabilities.reason ?? 'unknown'}${detail.capabilities.errorCode !== undefined ? ` · ${detail.capabilities.errorCode}` : ''}${detail.capabilities.attempts !== undefined ? ` · attempts=${String(detail.capabilities.attempts)}` : ''}`}</span>
                  <span className="dshc-d-capability-hint">{t('task.capabilityDegradedHint')}</span>
                </>
              ) : detail.capabilities.reason === 'no_capability_selected' ? (
                <>
                  <span>{t('task.capabilityNoSelection')}</span>
                  <span>{t('task.capabilityNoSelectionHint')}</span>
                </>
              ) : (
                <span>
                  {t('task.capabilityCount', {
                    enabled: String((detail.capabilities.enabled ?? []).length),
                    disabled: String(detail.capabilities.disabledCount ?? (detail.capabilities.disabled ?? []).length),
                  })}
                </span>
              )}
              {detail.capabilities.unclosableCount !== undefined && detail.capabilities.unclosableCount > 0 ? (
                <span className="dshc-d-capability-hint">{t('task.capabilitySkipped', { count: String(detail.capabilities.unclosableCount) })}</span>
              ) : null}
            </div>
          )}

          <ol className="dshc-d-steps" aria-label={t('board.drawer.progress')}>
            {TASK_STAGES.map((stage, index) => {
              const current = taskStage(task.status)
              const currentIndex = TASK_STAGES.indexOf(current)
              const state = taskTerminal(task.status) ? (index < TASK_STAGES.length - 1 ? 'done' : 'active') : index < currentIndex ? 'done' : index === currentIndex ? 'active' : 'todo'
              const blocked = stage === 'running' && taskStageBlocked(task.status)
              return (
                <li
                  key={stage}
                  data-state={state}
                  data-tone={stage === 'review' || stage === 'done' ? 'success' : undefined}
                  data-blocked={blocked ? 'true' : 'false'}
                  data-terminal={taskTerminal(task.status) ? 'true' : 'false'}
                  data-stage={stage}
                >
                  <i aria-hidden />
                  <span>{t(`board.drawer.stage.${stage}`)}</span>
                </li>
              )
            })}
          </ol>

          <div className="dshc-d-deps">
            <div>
              <b>{t('board.drawer.dependsOn')}</b>{' '}
              {(task.dependsOn ?? []).length === 0 ? t('board.drawer.dependsOnNone') : (task.dependsOn ?? []).map(titleOf).join('、')}
            </div>
            {waitingFor(task).length === 0 ? null : (
              <div className="dshc-d-deps-waiting">{t('board.card.waitingFor', { tasks: waitingFor(task).map(titleOf).join('、') })}</div>
            )}
            {task.ready === true && (task.dependsOn ?? []).length > 0 ? <div className="dshc-d-deps-ready">{t('board.card.dependencyReady')}</div> : null}
            {hasPendingDispatch(task) ? <div className="dshc-d-deps-pending">{t('board.card.pendingConfirm')}</div> : null}
            {task.block?.reason === undefined ? null : (
              <div className="dshc-d-deps-block">{`${t('board.drawer.blockReason')}：${task.block.reason}`}</div>
            )}
            <details className="dshc-d-debug">
              <summary>{t('board.drawer.version', { version: task.version ?? 0 })}</summary>
              <pre>{JSON.stringify({
                version: task.version ?? 0,
                updatedAt: task.updatedAt ?? null,
                dependsOn: task.dependsOn ?? [],
                waitingFor: waitingFor(task),
                ready: task.ready === true,
                pendingDispatch: task.pendingDispatch === true,
                // 与上方 timeline 同一份 Host 持久化数据（tasks.timeline），只有这一份历史。
                timeline: detail.timeline ?? [],
              }, null, 2)}</pre>
            </details>
          </div>

          {rounds.length > 1 ? (
            <nav className="dshc-d-rounds" aria-label={t('board.drawer.rounds')}>
              <span className="dshc-d-rounds-label" aria-hidden>{t('board.drawer.rounds')}</span>
              <div className="dshc-d-rounds-track" ref={roundTrackRef} data-overflow={railOverflow}>
                {rounds.map(round => {
                  const label = `${formatRound(t, round.round)} · ${roundTargetLabel(round, state, t, task.workspaceId)}`
                  return (
                    <button
                      key={round.round}
                      type="button"
                      className="dshc-d-round-tab"
                      data-current={round.isCurrent ? 'true' : 'false'}
                      aria-current={round.isCurrent ? 'true' : undefined}
                      aria-label={label}
                      title={label}
                      onClick={() => { jumpToRound(round) }}
                    >
                      <b>{round.round}</b>
                      {round.isCurrent ? <em>{t('board.drawer.currentRound')}</em> : null}
                    </button>
                  )
                })}
              </div>
              <span className="dshc-d-rounds-total">{t('board.drawer.roundsTotal', { count: rounds.length })}</span>
            </nav>
          ) : null}
        </header>

        <div className="dshc-d-body" ref={bodyRef}>
          <section className="dshc-d-goal" aria-label={t('board.drawer.goal')}>
            <div className="dshc-d-goal-head">
              <b>{t('board.drawer.goal')}</b>
              {!goalLong ? null : (
                <button type="button" className="dshc-d-link" onClick={() => { setGoalExpanded(value => !value) }}>
                  {goalExpanded ? t('board.drawer.goalCollapse') : t('board.drawer.goalExpand')}
                </button>
              )}
            </div>
            {goalText === ''
              ? <p className="dshc-d-goal-empty">{t('board.drawer.goalEmpty')}</p>
              : <p className="dshc-d-goal-text" data-open={goalExpanded ? 'true' : 'false'}>{task.goal}</p>}
            {latestRequest === undefined ? null : (
              <div className="dshc-d-goal-request">
                <div className="dshc-d-goal-request-head">
                  <span>{t('board.drawer.userRequest')}</span>
                  <span className="dshc-d-round-source">
                    {t(latestRequest.userRequest?.source === 'board' ? 'board.drawer.source.board' : 'board.drawer.source.chat')}
                  </span>
                  <span className="dshc-d-goal-request-note">{t('board.drawer.userRequestNote')}</span>
                </div>
                <blockquote className="dshc-d-user-quote">{latestRequest.userRequest?.text}</blockquote>
              </div>
            )}
          </section>
          <div className="dshc-d-rounds-body">
            {rounds.map(round => (
              <RoundSection
                key={round.round}
                round={round}
                task={task}
                state={state}
                t={t}
                openSession={openSession}
                acceptanceRef={acceptanceRef}
                expanded={isExpanded(round)}
                onToggle={() => { toggleRound(round) }}
              />
            ))}
            {detail.pendingInstruction?.text === undefined ? null : (
              <PendingContinueCard text={detail.pendingInstruction.text} at={detail.pendingInstruction.at} t={t} />
            )}
            {task.acceptNote?.text === undefined || task.acceptNote.text === '' ? null : (
              <div className="dshc-d-accept-note">
                <div className="dshc-d-accept-note-head">
                  <b>{t('board.drawer.acceptNote')}</b>
                  {task.acceptedBy === 'commander' ? <em>{t('board.drawer.acceptedByCommander')}</em> : null}
                </div>
                <p>{task.acceptNote.text}</p>
              </div>
            )}
            <div className="dshc-d-now" aria-current="step">
              <span className="dshc-d-now-dot" aria-hidden />
              <div className="dshc-d-now-main">
                <strong>{`${t('board.drawer.now')} · ${t(statusLabelKey(task.status))}`}{task.acceptedBy === 'commander' ? ` · ${t('board.drawer.acceptedByCommander')}` : ''}</strong>
                <p>{nowHint}</p>
                {task.status === 'blocked' ? <p className="dshc-d-blocked-resume">{t('board.drawer.blockedResumeHint')}</p> : null}
              </div>
            </div>
          </div>
        </div>

        {task.status === 'review' ? (
          <footer className="dshc-d-foot">
            {showRework ? (
              <div className="dshc-d-rework">
                <div className="dshc-d-rework-head">
                  <b>{t('board.drawer.continueRound', { round: task.round === undefined ? roundNumber(undefined) : task.round + 1 })}</b>
                  <span>{t('board.drawer.continueHint')}</span>
                </div>
                <textarea
                  className="dshc-field-textarea"
                  value={reworkComment}
                  maxLength={1000}
                  placeholder={t('board.rework.placeholder')}
                  aria-label={t('board.rework.placeholder')}
                  onChange={event => { setReworkComment(event.target.value) }}
                />
                <div className="dshc-d-rework-actions">
                  <button
                    type="button"
                    className="dshc-button"
                    data-variant="primary"
                    data-size="sm"
                    onClick={() => { setShowRework(false); onRework(task, reworkComment) }}
                  >
                    {t('board.rework.submit')}
                  </button>
                  <button type="button" className="dshc-button" data-variant="ghost" data-size="sm" onClick={() => { setShowRework(false) }}>
                    {t('board.accept.cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <React.Fragment>
                {confirmAccept ? (
                  <div className="dshc-d-confirm">
                    <span>{t('board.accept.confirm')}</span>
                    {task.hasPendingDependents === true ? (
                      <textarea
                        className="dshc-field-textarea"
                        value={acceptNote}
                        maxLength={1000}
                        placeholder={t('board.accept.notePlaceholder')}
                        aria-label={t('board.accept.notePlaceholder')}
                        onChange={event => { setAcceptNote(event.target.value) }}
                      />
                    ) : null}
                    <div className="dshc-d-confirm-actions">
                      <button
                        type="button"
                        className="dshc-button"
                        data-variant="primary"
                        data-size="sm"
                        onClick={() => { setConfirmAccept(false); onAccept(task, acceptNote.trim() === '' ? undefined : acceptNote) }}
                      >
                        {t('board.accept.ok')}
                      </button>
                      <button
                        type="button"
                        className="dshc-button"
                        data-variant="ghost"
                        data-size="sm"
                        onClick={() => { setConfirmAccept(false); setAcceptNote('') }}
                      >
                        {t('board.accept.cancel')}
                      </button>
                    </div>
                  </div>
                ) : null}
                <div className="dshc-d-foot-main">
                  <span className="dshc-d-foot-meta">{t('board.drawer.reviewHint')}</span>
                  <div className="dshc-d-foot-actions">
                    <button type="button" className="dshc-button" data-variant="secondary" onClick={() => { setConfirmAccept(false); setShowRework(true) }}>
                      {t('board.action.rework')}
                    </button>
                    <button type="button" className="dshc-button" data-variant="primary" onClick={() => {
                      setShowRework(false)
                      // 没有未终结的后继任务时，验收没有交接说明要填，直接落库；有后继仍走确认。
                      if (task.hasPendingDependents === true) { setConfirmAccept(true); return }
                      setConfirmAccept(false)
                      setAcceptNote('')
                      onAccept(task)
                    }}>
                      {t('board.action.accept')}
                    </button>
                  </div>
                </div>
                <p className="dshc-d-foot-hint">
                  {task.pendingContinue === true ? t('board.drawer.pendingContinue') : t('board.drawer.reworkHint')}
                </p>
              </React.Fragment>
            )}
          </footer>
        ) : null}
      </aside>
    </React.Fragment>
  )
}

/** One session card inside a dispatch/session event. */
function DrawerSessionCard({ row, t, primary, onOpen }: {
  row: TaskSessionLinkView
  t: Translate
  primary: boolean
  onOpen: (() => void) | undefined
}): ReactNode {
  const workspace = row.workspaceName === undefined ? '' : row.workspaceName.trim()
  const title = isUnnamedSession(row.sessionTitle)
    ? (row.sessionId !== undefined && row.sessionId !== '' ? shortSessionId(row.sessionId) : t('board.drawer.unnamedSession'))
    : (row.sessionTitle ?? '')
  const role = row.role === 'commander' ? t('board.drawer.role.commander') : t('board.drawer.role.work')
  const meta = workspace === '' ? role : `${workspace} · ${role}`
  const content = (
    <React.Fragment>
      <span className="dshc-d-avatar" aria-hidden>{workspace === '' ? 'S' : workspace.slice(0, 1)}</span>
      <span className="dshc-d-session-main">
        <span className="dshc-d-session-title">{title}</span>
        <span className="dshc-d-session-sub">{meta}</span>
      </span>
      {primary ? <span className="dshc-d-chip">{t('board.drawer.primarySession')}</span> : null}
      {row.status === undefined ? null : <span className="dshc-d-chip" data-status={row.status}>{t(sessionStatusKey(row.status))}</span>}
      {onOpen === undefined ? null : (
        <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="dshc-d-session-chev" aria-hidden>
          <path d="M9.4 5.8 15.6 12l-6.2 6.2" />
        </svg>
      )}
    </React.Fragment>
  )
  if (onOpen === undefined) return <div className="dshc-d-session">{content}</div>
  return (
    <button type="button" className="dshc-d-session" onClick={onOpen} title={sessionLabel(row, t)}>
      {content}
    </button>
  )
}

/** Dispatch receipt attached to the dispatch timeline row. */
function DispatchReceipt({ dispatch, at, t, workspaceName }: {
  dispatch: TaskDispatchDetailView
  at: number | undefined
  t: Translate
  workspaceName: (workspaceId: string | undefined) => string
}): ReactNode {
  const pMax = normalizeProbability(dispatch.jev?.pMax)
  const candidates = dispatch.candidates ?? []
  const target = dispatch.finalTarget
  return (
    <div className="dshc-d-receipt">
      <div className="dshc-d-receipt-top">
        {pMax === undefined ? null : <span className="dshc-d-jev">{`Jev ${formatPercent(pMax)}`}</span>}
        <span>{t(dispatchOutcomeKey(dispatch.outcome))}</span>
      </div>
      {target === undefined ? null : (
        <p className="dshc-d-receipt-target">
          {`${workspaceName(target.workspaceId)} · ${t(target.mode === 'attach' ? 'dispatch.mode.attach' : 'dispatch.mode.new')}`}
        </p>
      )}
      <div className="dshc-d-receipt-sub">
        <span>{`${String(candidates.length)} ${t('board.drawer.candidates')}`}</span>
        {at === undefined ? null : (
          <React.Fragment>
            <span className="dshc-d-dot">·</span>
            <span>{`${t('board.drawer.confirmedAt')} ${formatClockTime(at)}`}</span>
          </React.Fragment>
        )}
      </div>
      {candidates.length === 0 ? null : (
        <details className="dshc-d-candidates">
          <summary>
            <span>{t('board.drawer.candidatesMore')}</span>
            <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5.8 9.2 12 15.4l6.2-6.2" />
            </svg>
          </summary>
          <ul>
            {candidates.slice(0, 6).map((candidate, index) => (
              <li key={`${candidate.workspaceId ?? 'w'}_${String(index)}`}>
                <span>{`${workspaceName(candidate.workspaceId)} · ${t(candidate.mode === 'attach' ? 'dispatch.mode.attach' : 'dispatch.mode.new')}`}</span>
                <span className="dshc-d-pct">{formatPercent(candidateProbability(candidate))}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** 「结论」卡：commander_task_report 的 summary，默认 4 行折叠；强调色用深蓝，避开证据勾的语义绿。 */
function ConclusionCard({ text, t, materials, onViewMaterials }: {
  text: string
  t: Translate
  materials?: readonly ReportMaterialView[]
  onViewMaterials?: () => void
}): ReactNode {
  const ref = React.useRef<HTMLParagraphElement | null>(null)
  const [expanded, setExpanded] = React.useState(false)
  const [collapsible, setCollapsible] = React.useState(() => shouldCollapseSummary(text))
  React.useEffect(() => {
    const node = ref.current
    if (node === null || expanded) return
    const measure = (): void => {
      if (node.scrollHeight > node.clientHeight + 1) setCollapsible(true)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [text, expanded])
  return (
    <div className="dshc-d-conclusion" data-collapsible={collapsible ? 'true' : 'false'}>
      <div className="dshc-d-conclusion-head">
        <span className="dshc-d-conclusion-pill">{t('board.drawer.conclusion')}</span>
      </div>
      <p ref={ref} className="dshc-d-conclusion-text" data-expanded={expanded ? 'true' : 'false'}>{text}</p>
      {collapsible ? (
        <div className="dshc-d-conclusion-foot">
          <button
            type="button"
            className="dshc-d-conclusion-toggle"
            aria-expanded={expanded}
            onClick={() => { setExpanded(current => !current) }}
          >
            {expanded ? t('board.drawer.conclusionLess') : t('board.drawer.conclusionMore')}
            <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5.8 9.2 12 15.4l6.2-6.2" />
            </svg>
          </button>
        </div>
      ) : null}
      {materials === undefined || materials.length === 0 ? null : (
        <div className="dshc-d-conclusion-sources">
          <span>
            {t('board.drawer.materialsSummary', {
              images: String(materials.filter((material) => material.kind === 'image').length),
              links: String(materials.filter((material) => material.kind === 'link').length),
              files: String(materials.filter((material) => material.kind === 'file').length),
            })}
          </span>
          <button type="button" className="dshc-d-link" onClick={onViewMaterials}>{t('board.drawer.materialsView')}</button>
        </div>
      )}
    </div>
  )
}

/** Acceptance list: evidence summary is always visible, full evidence expands. */
function AcceptanceList({ rows, t, materials, onMaterial }: {
  rows: readonly TaskAcceptanceView[]
  t: Translate
  materials?: readonly ReportMaterialView[]
  onMaterial?: (material: ReportMaterialView) => void
}): ReactNode {
  return (
    <div className="dshc-d-checks">
      {rows.map((row, index) => {
        const evidence = row.evidence === undefined ? '' : row.evidence.trim()
        const verify = row.verify === undefined ? '' : row.verify.trim()
        const source = row.source === undefined ? '' : row.source.trim()
        const insufficient = row.state === 'insufficient'
        const hasFull = verify !== '' || source !== '' || evidence !== ''
        return (
          <div className="dshc-d-check" key={row.id ?? String(index)}>
            <span className="dshc-d-check-dot" data-state={insufficient ? 'insufficient' : 'present'} aria-hidden>
              {insufficient ? '!' : '✓'}
            </span>
            <div className="dshc-d-check-main">
              <p className="dshc-d-check-text">{row.text ?? t('board.drawer.empty')}</p>
              {hasFull ? (
                <details className="dshc-d-evfull">
                  <summary>
                    <span className="dshc-d-evtag">{t('board.drawer.evidence')}</span>
                    <span className="dshc-d-evsum" title={evidence || verify}>
                      {evidence || verify || (insufficient ? t('board.drawer.evidenceMissing') : '—')}
                    </span>
                    <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M5.8 9.2 12 15.4l6.2-6.2" />
                    </svg>
                  </summary>
                  <dl>
                    {evidence === '' ? null : <><dt>{t('board.drawer.evidence')}</dt><dd>{evidence}</dd></>}
                    {verify === '' ? null : <><dt>{t('board.drawer.verify')}</dt><dd>{verify}</dd></>}
                    {source === '' ? null : <><dt>{t('board.drawer.source')}</dt><dd>{source}</dd></>}
                  </dl>
                </details>
              ) : (
                <p className="dshc-d-evline">
                  <span className="dshc-d-evtag">{t('board.drawer.evidence')}</span>
                  <span className="dshc-d-evsum">
                    {insufficient ? t('board.drawer.evidenceMissing') : '—'}
                  </span>
                </p>
              )}
              {materials === undefined || materials.length === 0 || onMaterial === undefined ? null : (
                <AcceptanceMaterialChips materials={materials} acceptanceId={row.id} t={t} onOpen={onMaterial} />
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function stringifyEditValue(value: unknown): string {
  if (value === undefined || value === null) return '—'
  if (typeof value === 'string') return value === '' ? '—' : value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.label === 'string') {
      return typeof record.pct === 'number' ? `${record.label} ${Math.round(record.pct * 100)}%` : record.label
    }
  }
  return '…'
}

function workspaceNameOf(state: CommanderView, workspaceId: string | undefined): string {
  if (workspaceId === undefined || workspaceId === '') return '—'
  const row = state.workspaces.find(workspace => workspace.id === workspaceId)
  return row?.name ?? row?.id ?? workspaceId
}

function trashCount(state: CommanderView): number {
  return archiveCount(state)
}

/**
 * Merge the snapshot row with the detail payload: `GET /commander/tasks/:id`
 * carries the authoritative task fields (workspaceId/status/priority/...), while
 * the snapshot row may be the only source before the detail request lands.
 */
function findDrawerTask(state: CommanderView, drawer: DrawerState): TaskView | undefined {
  const direct = state.tasks.find(task => task.id === drawer.taskId)
  const detailTask = drawer.phase === 'ready' ? drawer.detail.task : undefined
  if (direct !== undefined && detailTask !== undefined) {
    // 快照行是较新的一份（SSE task.updated 会整行覆盖）；详情只补它没有的字段。
    return { ...detailTask, ...direct, id: direct.id }
  }
  return direct ?? detailTask
}

