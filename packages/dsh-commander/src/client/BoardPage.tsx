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
import type { TaskRuntimeView, TaskSessionMembersView, TaskView } from './types'
import {
  BOARD_COLUMNS, BOARD_PRIORITIES, boardCapabilityBadge, boardCapabilityCountText, buildBoardPatch, canAcceptTask, canArchiveTask, canRepairReply,
  BOARD_COLUMN_FR_STORAGE_KEY, BOARD_COLUMN_MIN_PX, DEFAULT_BOARD_COLUMN_FR, canCancelTask, canPauseTask, blockDisplayText,
  boardColumnOf, boardHighlightGroups, boardWorkspaceCounts, buildBoardSessionIndex, boardRequirementKey, REQUIREMENT_MAX_CHARS, workspaceDisplayName,
  createHoverHysteresis, boardVisibleTasks, boardWorkspaceFilterOptions, boardWorkspaceFilterSummary,
  filterBoardTasks, hasBoardFilter, boardFilterActiveCount, EMPTY_BOARD_FILTER,
  formatBoardTime, formatRoundWindow, formatRunDuration, formatRunDurationCompact, durationWidthPlaceholder, formatTokenCount, groupBoardTasks, hasPendingDispatch, normalizeBoardColumnFr, taskRoundOf,
  activeRoundStartOfCard,
  archiveCount, isAutoContinueRecoveringTask, isReportPendingTask, isReviewTaskUnread, markBoardTaskSeen, priorityLabelKey, readStoredBoardRead, reconcileReviewAnchors, resizeBoardColumnFr,
  storeBoardRead, BOARD_FILTER_UNSET, boardRequirementFilterOptions, boardSessionFilterOptions, toggleBoardFilterValue,
  toggleBoardWorkspaceSelection,
  BOARD_HIDDEN_STORAGE_KEY, boardKeywordSegments, boardVisibleColumns, applyVisibleBoardColumnFr, normalizeBoardHidden,
  normalizeBoardKeyword, toggleBoardHidden, visibleBoardColumnFr,
  BOARD_DENSITY_STORAGE_KEY, BOARD_DENSITY_OVERRIDES_STORAGE_KEY, BOARD_DENSITY_EVENT,
  normalizeBoardDensity, normalizeBoardDensityOverrides, readStoredBoardDensity, readStoredBoardDensityOverrides, storeBoardDensityPref,
  boardCardDensity, toggleBoardCardDensity, taskReferenceText,
} from './board'
import type {
  BoardCapabilityBadge, BoardColumnId, BoardDensity, BoardDensityOverrides, BoardFilter, BoardFilterOption, BoardReadMap, BoardTimeRange,
  BoardWorkspaceOption,
} from './board'
import { assignWorkspaceTones } from './board-colors'
import { subscribeBoardColumnFocus } from './board-nav'
import { formatRound, roundNumber } from './locales'
import { STYLES } from './styles'
import { ArchivePane } from './ArchivePane'
import { BoardDependencyStrip, DependencyOverlay } from './BoardDependencies'
import { useBoardMotion } from './useBoardMotion'
import { TaskModal, type TaskDetailLoad } from './TaskModal'
import { BoardActivity } from './BoardActivity'
import { copyMaterialText } from './Materials'
import { WorkTimelineBadge, WorkTimelinePopover } from './TaskWorkTimeline'
import { workTimelineForCard } from './work-timeline'
import { conclusionTagsOf, conclusionVerdictOf } from './conclusion-tags'
import type { ConclusionVerdictView } from './conclusion-tags'
import { ConclusionToneIcon } from './ConclusionToneIcon'
import type { TaskRoundSummaryView } from './types'
import { locateRoundReport } from './round-locate'
import { EMPTY_FOREIGN_SESSIONS_SNAPSHOT, filterForeignSessionCards, workspaceIdForCwd } from './foreign-sessions'
import type { ForeignSessionCard as ForeignSessionCardModel, ForeignSessionsSnapshot, ForeignSessionsSource } from './foreign-sessions'
import { ForeignSessionCard } from './ForeignSessionCard'

/** 标题 pending 兜底：首次看到未就绪标题后，隔多久补一次 board 快照（每会话只一次）。 */
const TITLE_PENDING_RETRY_MS = 4_000

/** 无 foreignSessions 源 / 非运行中列时复用的空列表（保持引用稳定）。 */
const NO_FOREIGN_CARDS: readonly ForeignSessionCardModel[] = []
const subscribeNoForeign = (_listener: () => void): (() => void) => () => {}
const emptyForeignSnapshot = (): ForeignSessionsSnapshot => EMPTY_FOREIGN_SESSIONS_SNAPSHOT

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

/** 读取已隐藏的泳道；没有/损坏/未知列 id 时回落全部显示。 */
function readStoredHidden(): ReturnType<typeof normalizeBoardHidden> {
  try {
    if (typeof window === 'undefined' || window.localStorage === null) return []
    const raw = window.localStorage.getItem(BOARD_HIDDEN_STORAGE_KEY)
    if (raw === null) return []
    return normalizeBoardHidden(JSON.parse(raw))
  } catch {
    return []
  }
}

/** 隐藏状态只影响界面偏好，失败静默（刷新后回到全部显示）。 */
function storeHidden(hidden: readonly string[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage !== null) {
      window.localStorage.setItem(BOARD_HIDDEN_STORAGE_KEY, JSON.stringify(hidden))
    }
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
}

/**
 * 关键词命中高亮：只把命中片段包进 `<mark>`，不改变文本节点顺序与栅格，
 * 因而不影响 chip 的 `width: max-content` 与省略号逻辑。
 */
function BoardKeywordText({ text, keyword }: { text: string; keyword: string }): ReactNode {
  if (normalizeBoardKeyword(keyword) === '') return <>{text}</>
  const segments = boardKeywordSegments(text, keyword)
  return (
    <>
      {segments.map((segment, index) => (
        segment.hit
          ? <mark key={index} className="dshc-board-keyword-hit">{segment.text}</mark>
          : <React.Fragment key={index}>{segment.text}</React.Fragment>
      ))}
    </>
  )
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

/** A2 三行身份图标：tag / folder / terminal，统一 14 viewBox、1.2 stroke、13px。 */
type BoardIdentityIconName = 'requirement' | 'workspace' | 'session'

function BoardIdentityIcon({ name }: { name: BoardIdentityIconName }): ReactNode {
  const paths: Record<BoardIdentityIconName, ReactNode> = {
    requirement: <><path d="M2.2 2.2h4.05c.36 0 .7.14.95.39l4.9 4.9c.52.52.52 1.36 0 1.88l-1.86 1.86a1.33 1.33 0 0 1-1.88 0l-4.9-4.9a1.33 1.33 0 0 1-.39-.95V2.2Z" /><circle cx="4.75" cy="4.75" r=".8" /></>,
    workspace: <><path d="M1.7 4.1c0-.67.54-1.21 1.21-1.21h2.25c.4 0 .78.2 1 .54l.58.8h4.35c.67 0 1.21.54 1.21 1.21v5.05c0 .67-.54 1.21-1.21 1.21H2.91c-.67 0-1.21-.54-1.21-1.21V4.1Z" /><path d="M1.9 5.55h10.2" /></>,
    session: <><rect x="1.7" y="2.3" width="10.6" height="9.4" rx="1.8" /><path d="m4.1 5.25 1.55 1.55L4.1 8.35M6.75 8.95h2.9" /></>,
  }
  return (
    <svg
      className="dshc-board-card-identity-icon-svg"
      viewBox="0 0 14 14"
      width={13}
      height={13}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {paths[name]}
    </svg>
  )
}

/** 卡片操作图标：只做装饰，语义由按钮的 aria-label/title 提供。 */
type BoardCardIconName = 'open' | 'pause' | 'repair' | 'cancel' | 'accept' | 'archive' | 'collapse' | 'expand' | 'continue' | 'comment'

function BoardCardIcon({ name }: { name: BoardCardIconName }): ReactNode {
  const paths: Record<BoardCardIconName, ReactNode> = {
    open: <><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" /></>,
    pause: <><path d="M9 5v14" /><path d="M15 5v14" /></>,
    repair: <><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v6h-6" /></>,
    cancel: <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>,
    accept: <path d="M5 12l4 4L19 6" />,
    archive: <><path d="M4 7h16" /><path d="M6 7v12h12V7" /><path d="M9 11h6" /></>,
    // 继续派发：循环箭头（与设置页 refresh 同一套 24 栅格路径，和相邻操作同尺寸/描边/颜色）。
    continue: <><path d="M20 11a8 8 0 0 0-14.8-3.6L3.5 10" /><path d="M3.5 5.5V10H8" /><path d="M4 13a8 8 0 0 0 14.8 3.6l1.7-2.6" /><path d="M20.5 18.5V14H16" /></>,
    // 通用评论：对话气泡。
    comment: <><path d="M20 15a2 2 0 0 1-2 2H9l-5 3v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2Z" /><path d="M8 8h8" /><path d="M8 12h5" /></>,
    // 折叠 / 展开：双箭头方向比「卡片形状」更容易在 14px 下辨认。
    collapse: <><path d="m6 11 6-6 6 6" /><path d="m6 17 6-6 6 6" /></>,
    expand: <><path d="m6 7 6 6 6-6" /><path d="m6 13 6 6 6-6" /></>,
  }
  return (
    <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {paths[name]}
    </svg>
  )
}

/** 待验收结论角标（C 方案）的 14px 线框图标：check / bang / clock / half / dash。 */
type ConclusionIconName = 'check' | 'bang' | 'clock' | 'half' | 'dash'

function ConclusionIcon({ name }: { name: ConclusionIconName }): ReactNode {
  const paths: Record<ConclusionIconName, ReactNode> = {
    check: <path d="M2.7 7.3l2.5 2.6 5.7-6.2" />,
    bang: <><path d="M7 1.9 12 11.5H2L7 1.9Z" /><path d="M7 5.3v2.8" /><path d="M7 9.9v.1" /></>,
    clock: <><circle cx="7" cy="7" r="4.7" /><path d="M7 4.3V7l1.8 1.2" /></>,
    half: <><circle cx="7" cy="7" r="4.7" /><path d="M7 2.3a4.7 4.7 0 0 1 0 9.4Z" fill="currentColor" stroke="none" /></>,
    dash: <><circle cx="7" cy="7" r="4.7" /><path d="M4.6 7h4.8" /></>,
  }
  return (
    <svg viewBox="0 0 14 14" width={10} height={10} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {paths[name]}
    </svg>
  )
}

/** 悬停操作按钮：图标 + 中文 title/aria-label；纯图标，不渲染可见文字。 */
function BoardCardAction({ action, icon, label, onClick, ariaLabel, title, tip, expanded }: {
  action: string
  icon: BoardCardIconName
  label: string
  onClick: () => void
  /** 可选覆盖：aria-label / title（默认 label）。 */
  ariaLabel?: string
  title?: string
  /** hover/focus-visible 的 CSS 短提示（data-tip；不改变原生 title）。 */
  tip?: string
  expanded?: boolean
}): ReactNode {
  return (
    <button
      type="button"
      className="dshc-board-card-icon"
      data-action={action}
      title={title ?? label}
      aria-label={ariaLabel ?? label}
      {...(tip === undefined ? {} : { 'data-tip': tip })}
      {...(expanded === undefined ? {} : { 'aria-expanded': expanded })}
      onClick={event => { event.stopPropagation(); onClick() }}
    >
      <BoardCardIcon name={icon} />
    </button>
  )
}

/** 待验收卡底部「继续派发」输入区（卡内 composer；只写批注并通知指挥官，不改状态/轮次）。 */
function BoardContinueComposer({ taskId, draft, nextRound, sessionName, t, onChange, onSubmit, onDismissConfirm, onCancel }: {
  taskId: string
  draft: ContinueDraft
  nextRound: number
  sessionName: string
  t: Translate
  onChange: (text: string) => void
  onSubmit: (confirmedEmpty: boolean) => void
  onDismissConfirm: () => void
  onCancel: () => void
}): ReactNode {
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null)
  React.useEffect(() => {
    const node = inputRef.current
    if (node === null) return
    node.focus()
    try { node.setSelectionRange(node.value.length, node.value.length) } catch { /* 某些环境不支持 */ }
  }, [])
  const length = draft.text.length
  const over = length > 1000
  return (
    <div
      className="dshc-board-continue"
      data-role="continue-composer"
      data-task-id={taskId}
      data-next-round={nextRound}
      data-confirm-empty={draft.confirmEmpty ? 'true' : 'false'}
      onClick={event => { event.stopPropagation() }}
    >
      <div className="dshc-board-continue-head">
        <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
          <path d="M4 12h14" /><path d="m13 6 6 6-6 6" />
        </svg>
        <b>{t('board.continue.title')}</b>
        <span className="dshc-board-continue-to">{t('board.continue.toRound', { round: String(nextRound) })}</span>
        <span className="dshc-board-continue-same">{t('board.continue.sameAsDetail')}</span>
      </div>
      <textarea
        ref={inputRef}
        className="dshc-board-continue-input"
        data-role="continue-input"
        value={draft.text}
        maxLength={1000}
        disabled={draft.submitting}
        placeholder={t('board.continue.placeholder')}
        aria-label={t('board.continue.inputAria')}
        onChange={event => { onChange(event.target.value) }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
            return
          }
          if (event.key !== 'Enter' || event.shiftKey) return
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          event.preventDefault()
          onSubmit(draft.confirmEmpty)
        }}
      />
      <div className="dshc-board-continue-meta">
        <span className="dshc-board-continue-session">{t('board.continue.session', { name: sessionName })}</span>
        <span className="dshc-board-continue-count" data-over={over ? 'true' : 'false'}>{length}/1000</span>
      </div>
      {draft.confirmEmpty ? (
        <div className="dshc-board-continue-hint" data-kind="confirm-empty">
          <b>{t('board.continue.emptyTitle')}</b>{t('board.continue.emptyHint', { round: String(nextRound) })}
        </div>
      ) : (
        <div className="dshc-board-continue-hint">{t('board.continue.hint', { round: String(nextRound) })}</div>
      )}
      <div className="dshc-board-continue-actions">
        {draft.confirmEmpty ? (
          <>
            <button
              type="button"
              className="dshc-button"
              data-variant="primary"
              data-size="sm"
              data-action="continue-confirm-empty"
              disabled={draft.submitting}
              onClick={() => { onSubmit(true) }}
            >{draft.submitting ? t('board.continue.submitting') : t('board.continue.confirmSubmit')}</button>
            <button
              type="button"
              className="dshc-button"
              data-variant="ghost"
              data-size="sm"
              data-action="continue-dismiss-confirm"
              disabled={draft.submitting}
              onClick={onDismissConfirm}
            >{t('board.continue.back')}</button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="dshc-button"
              data-variant="primary"
              data-size="sm"
              data-action="continue-submit"
              disabled={draft.submitting || over}
              onClick={() => { onSubmit(false) }}
            >{draft.submitting ? t('board.continue.submitting') : t('board.continue.submit')}</button>
            <button
              type="button"
              className="dshc-button"
              data-variant="ghost"
              data-size="sm"
              data-action="continue-cancel"
              disabled={draft.submitting}
              onClick={onCancel}
            >{t('board.continue.cancel')}</button>
          </>
        )}
      </div>
    </div>
  )
}

/** 任意状态任务卡的通用评论输入区（只落评论并注入指挥官，不改状态/轮次/pendingInstruction）。 */
function BoardCommentComposer({ taskId, draft, t, onChange, onSubmit, onCancel }: {
  taskId: string
  draft: CommentDraft
  t: Translate
  onChange: (text: string) => void
  onSubmit: () => void
  onCancel: () => void
}): ReactNode {
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null)
  React.useEffect(() => {
    const node = inputRef.current
    if (node === null) return
    node.focus()
    try { node.setSelectionRange(node.value.length, node.value.length) } catch { /* 某些环境不支持 */ }
  }, [])
  const length = draft.text.length
  const over = length > 4000
  return (
    <div
      className="dshc-board-comment"
      data-role="comment-composer"
      data-task-id={taskId}
      onClick={event => { event.stopPropagation() }}
    >
      <div className="dshc-board-comment-head">
        <b>{t('board.comment.title')}</b>
        <span>{t('board.comment.hint')}</span>
      </div>
      <textarea
        ref={inputRef}
        className="dshc-board-comment-input"
        data-role="comment-input"
        value={draft.text}
        maxLength={4000}
        disabled={draft.submitting}
        placeholder={t('board.comment.placeholder')}
        aria-label={t('board.comment.inputAria')}
        onChange={event => { onChange(event.target.value) }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
            return
          }
          if (event.key !== 'Enter' || event.shiftKey) return
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          event.preventDefault()
          if (draft.text.trim() !== '') onSubmit()
        }}
      />
      <div className="dshc-board-comment-meta">
        <span>{t('board.comment.persisted')}</span>
        <span className="dshc-board-comment-count" data-over={over ? 'true' : 'false'}>{length}/4000</span>
      </div>
      <div className="dshc-board-comment-actions">
        <button
          type="button"
          className="dshc-button"
          data-variant="primary"
          data-size="sm"
          data-action="comment-submit"
          disabled={draft.submitting || over || draft.text.trim() === ''}
          onClick={onSubmit}
        >{draft.submitting ? t('board.comment.submitting') : t('board.comment.submit')}</button>
        <button
          type="button"
          className="dshc-button"
          data-variant="ghost"
          data-size="sm"
          data-action="comment-cancel"
          disabled={draft.submitting}
          onClick={onCancel}
        >{t('board.comment.cancel')}</button>
      </div>
    </div>
  )
}

/**
 * 单卡密度按钮：两种密度共用同一个 DOM 节点，绝对定位在标题行右端
 * （`.dshc-board-card-head` 内 top:-3px; right:0），与顶行状态徽标共用右对齐线。
 * 图标表示目标形态；点击只切换这一张，`stopPropagation` 避免打开详情/触发字段筛选。
 */
function BoardCardDensityToggle({ target, label, onClick }: {
  target: BoardDensity
  label: string
  onClick: () => void
}): ReactNode {
  return (
    <button
      type="button"
      className="dshc-board-card-density-toggle"
      data-action="toggle-density"
      data-target-density={target}
      title={label}
      aria-label={label}
      aria-expanded={target === 'compact'}
      onClick={event => { event.stopPropagation(); onClick() }}
    >
      <BoardCardIcon name={target === 'compact' ? 'collapse' : 'expand'} />
    </button>
  )
}

/** 卡片上展示上下文占用所需的最小字段集（来自 runtime 或 Host 下发的 sessionContext）。 */
interface ContextUsageView {
  pct?: number | undefined
  usedTokens?: number | undefined
  windowTokens?: number | undefined
}

type BoardMetricKind = 'duration' | 'steps' | 'tokens' | 'context' | 'agents' | 'capability' | 'priority'

function BoardMetricIcon({ kind, pct }: { kind: Exclude<BoardMetricKind, 'priority'>; pct?: number }): ReactNode {
  if (kind === 'duration') {
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
        <circle cx="8" cy="8" r="5.4" />
        <path d="M8 4.9V8l2.2 1.4" />
      </svg>
    )
  }
  if (kind === 'steps') {
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden focusable="false">
        <circle cx="3.2" cy="4.2" r=".9" fill="currentColor" stroke="none" />
        <path d="M5.4 4.2h7.2" />
        <circle cx="3.2" cy="8" r=".9" fill="currentColor" stroke="none" />
        <path d="M5.4 8h7.2" />
        <circle cx="3.2" cy="11.8" r=".9" fill="currentColor" stroke="none" />
        <path d="M5.4 11.8h7.2" />
      </svg>
    )
  }
  if (kind === 'tokens') {
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
        <ellipse cx="8" cy="4" rx="4.5" ry="1.8" />
        <path d="M3.5 4v3.2c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8V4" />
        <path d="M3.5 7.2v3.2c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8V7.2" />
      </svg>
    )
  }
  if (kind === 'context') {
    const dash = Math.max(3, Math.min(100, Number.isFinite(pct) ? pct as number : 0))
    return (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden focusable="false">
        <circle cx="8" cy="8" r="5" stroke="currentColor" strokeOpacity=".28" strokeWidth="1.6" />
        <circle cx="8" cy="8" r="5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" pathLength={100} strokeDasharray={`${String(dash)} 100`} transform="rotate(-90 8 8)" />
      </svg>
    )
  }
  if (kind === 'agents') {
    // DSH primitives `agents-outline` 的 16px 线性路径（机器人 + 次机器人剪影 = agent）。
    // 与 Session 面板的 subagent 活动图标同源；合并后只保留这一枚「智能体 N」总数胶囊。
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
        <rect x="2.6" y="3.35" width="7.6" height="5.4" rx="1.8" />
        <path d="M6.4 3.35V1.85" />
        <circle cx="5.05" cy="6.05" r="0.65" fill="currentColor" stroke="none" />
        <circle cx="7.75" cy="6.05" r="0.65" fill="currentColor" stroke="none" />
        <path d="M2.15 13.85C2.15 11.45 4 10.45 6.4 10.45C8.8 10.45 10.65 11.45 10.65 13.85" />
        <path d="M11.95 4.45H12.15C12.9 4.45 13.4 4.95 13.4 5.7V7.5C13.4 8.25 12.9 8.75 12.15 8.75H11.95" />
        <path d="M11.9 10.95C13.05 11.3 13.8 12.2 13.85 13.85" />
      </svg>
    )
  }
  if (kind === 'capability') {
    // 与 dsh-capability-settings 侧边栏「能力面板」入口同源：panel-entry.tsx 的 CapabilityPanelNavIcon
    // （viewBox 0 0 24 24 四角星 path，currentColor）；不另画近似图标。
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden focusable="false">
        <path d="M12 2.2 14.1 9.9 21.8 12 14.1 14.1 12 21.8 9.9 14.1 2.2 12 9.9 9.9Z" fill="currentColor" />
      </svg>
    )
  }
  return null
}

function BoardMetric({ kind, value, title, level, icon, valueClassName, valuePlaceholder, dataRunning, dataPriority }: {
  kind: BoardMetricKind
  value: ReactNode
  title: string
  level?: string
  icon?: ReactNode
  valueClassName?: string
  valuePlaceholder?: string
  dataRunning?: string
  dataPriority?: string
}): ReactNode {
  return (
    <span
      className="dshc-card-metric"
      data-metric={kind}
      data-level={level}
      data-priority={dataPriority}
      title={title}
      aria-label={title}
    >
      {icon === undefined ? null : <span className="dshc-card-metric-icon" aria-hidden>{icon}</span>}
      <span
        className={valueClassName === undefined ? 'dshc-card-metric-value' : `dshc-card-metric-value ${valueClassName}`}
        data-running={dataRunning}
        data-duration-placeholder={valuePlaceholder}
      >
        {value}
      </span>
    </span>
  )
}

/** 标题下的 body 指标带：时间 / 步数 / 本轮 tokens / 上下文 / 智能体 / 能力 / 优先级 / 待验收证据 verdict。无数据的项不渲染。 */
function BoardCardMetrics({ runtime, showsRun, contextUsage, showsContext, members, capability, priority, priorityText, verdict, onVerdictClick, t }: {
  runtime: TaskRuntimeView | undefined
  showsRun: boolean
  contextUsage: ContextUsageView | undefined
  showsContext: boolean
  members?: TaskSessionMembersView | undefined
  capability?: BoardCapabilityBadge | null | undefined
  priority: string | undefined
  priorityText: string
  verdict?: ConclusionVerdictView | undefined
  onVerdictClick?: (() => void) | undefined
  t: Translate
}): ReactNode {
  const ticking = showsRun && runtime !== undefined && runtime.sessionRunning && runtime.endedAt === undefined
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!ticking) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1_000)
    return () => { window.clearInterval(timer) }
  }, [ticking, runtime?.round, runtime?.startedAt])

  const metrics: ReactNode[] = []
  if (showsRun && runtime !== undefined) {
    const end = runtime.endedAt ?? (ticking ? now : undefined)
    const elapsed = end === undefined ? runtime.elapsedMs : Math.max(0, end - runtime.startedAt)
    const durationText = formatRunDurationCompact(elapsed)
    metrics.push(
      <BoardMetric
        key="duration"
        kind="duration"
        value={<span className="dshc-duration-value">{durationText}</span>}
        title={t('board.card.durationHint', { duration: formatRunDuration(elapsed, t) })}
        icon={<BoardMetricIcon kind="duration" />}
        valueClassName="dshc-board-card-run"
        valuePlaceholder={durationWidthPlaceholder(durationText)}
        dataRunning={ticking ? 'true' : 'false'}
      />,
    )
    metrics.push(
      <BoardMetric
        key="steps"
        kind="steps"
        value={String(runtime.steps)}
        title={t('board.card.stepsHint', { steps: String(runtime.steps) })}
        icon={<BoardMetricIcon kind="steps" />}
        valueClassName="dshc-board-card-steps"
      />,
    )
    // 本轮 token：新 Host 给 roundTokensTotal（主会话 + 子 agent + teammate 合计）；
    // 旧 Host 只有 roundTokens（主会话）→ 回退旧文案，不冒充合计。缺数据（complete=false）显示 ≥ 下限。
    const roundTokenValue = runtime.roundTokensTotal ?? runtime.roundTokens
    if (roundTokenValue !== undefined) {
      const aggregate = runtime.roundTokensTotal !== undefined
      const partial = aggregate && runtime.roundTokensComplete === false
      const tokensExact = roundTokenValue.toLocaleString('en-US')
      const windowExact = runtime.contextWindowTokens?.toLocaleString('en-US')
      let tokenTitle: string
      if (!aggregate) {
        tokenTitle = windowExact === undefined
          ? t('board.card.tokenHint', { tokens: tokensExact })
          : t('board.card.tokenHintWindow', { tokens: tokensExact, window: windowExact })
      } else if (partial) {
        if (runtime.roundTokensMissing === undefined) {
          tokenTitle = windowExact === undefined
            ? t('board.card.tokenHintTotalPartialUnknown', { tokens: tokensExact })
            : t('board.card.tokenHintTotalPartialUnknownWindow', { tokens: tokensExact, window: windowExact })
        } else {
          tokenTitle = windowExact === undefined
            ? t('board.card.tokenHintTotalPartial', { tokens: tokensExact, missing: String(runtime.roundTokensMissing) })
            : t('board.card.tokenHintTotalPartialWindow', { tokens: tokensExact, missing: String(runtime.roundTokensMissing), window: windowExact })
        }
      } else {
        tokenTitle = windowExact === undefined
          ? t('board.card.tokenHintTotal', { tokens: tokensExact })
          : t('board.card.tokenHintTotalWindow', { tokens: tokensExact, window: windowExact })
      }
      metrics.push(
        <BoardMetric
          key="tokens"
          kind="tokens"
          value={partial ? `≥${formatTokenCount(roundTokenValue)}` : formatTokenCount(roundTokenValue)}
          title={tokenTitle}
          icon={<BoardMetricIcon kind="tokens" />}
          valueClassName="dshc-board-card-tokens"
        />,
      )
    }
  }
  const contextPct = showsContext && contextUsage?.pct !== undefined ? contextUsage.pct : undefined
  if (contextUsage !== undefined && contextPct !== undefined) {
    const hint = contextUsage.usedTokens !== undefined && contextUsage.windowTokens !== undefined
      ? t('board.card.contextUsageHint', {
          percent: contextPct,
          used: formatTokenCount(contextUsage.usedTokens),
          window: formatTokenCount(contextUsage.windowTokens),
        })
      : t('board.card.contextUsageHintNoWindow', { percent: contextPct })
    const level = contextPct < 50 ? 'low' : contextPct < 80 ? 'mid' : 'high'
    metrics.push(
      <BoardMetric
        key="context"
        kind="context"
        value={t('board.card.contextUsage', { percent: contextPct })}
        title={hint}
        level={level}
        icon={<BoardMetricIcon kind="context" pct={contextPct} />}
      />,
    )
  }
  // v0.5.35：两枚成员胶囊（subagents / teammates）合并为一枚「智能体 N」。
  // N = members.subagents（全部可达后代总数）；teammates 只写进 tooltip 明细，不再单独渲染。
  // subagents=0（含旧 teammate-only 合成态 {0,2}）→ 不显示（总数 N=0 不显示）。
  const agentCount = members?.subagents !== undefined && Number.isFinite(members.subagents)
    ? Math.max(0, Math.trunc(members.subagents))
    : 0
  const teammateCount = members?.teammates !== undefined && Number.isFinite(members.teammates)
    ? Math.max(0, Math.trunc(members.teammates))
    : 0
  if (agentCount > 0) {
    metrics.push(
      <BoardMetric
        key="agents"
        kind="agents"
        value={String(agentCount)}
        title={t('board.card.agentsHint', { n: String(agentCount), teammates: String(teammateCount) })}
        icon={<BoardMetricIcon kind="agents" />}
      />,
    )
  }
  // v0.5.46：能力数量进入 body 指标带（所有有 task.capability 数据的状态卡共用）。
  // 只取 Host capabilitySummary 投影的已启用（已选择）数量 enabled；不展示总数/disabledCount。
  // capabilityNeeds 是草稿提示，不计入。
  if (capability !== undefined && capability !== null) {
    const countText = boardCapabilityCountText(capability)
    const countDetail = capability.noSelection
      ? t('task.capabilityNoSelectionHint')
      : t('task.capabilityHint')
    const label = capability.noSelection ? t('task.capabilityNoSelection') : t('task.capability')
    const skipped = capability.unclosableCount !== undefined && capability.unclosableCount > 0
      ? ` · ${t('task.capabilitySkipped', { count: String(capability.unclosableCount) })}`
      : ''
    const hint = `${label} ${countText} · ${countDetail}${skipped}`
    metrics.push(
      <BoardMetric
        key="capability"
        kind="capability"
        value={countText}
        title={hint}
        icon={<BoardMetricIcon kind="capability" />}
      />,
    )
  }
  const priorityLevel = priority === 'low' || priority === 'high' || priority === 'urgent' ? priority : 'normal'
  metrics.push(
    <BoardMetric
      key="priority"
      kind="priority"
      value={priorityText}
      title={t('board.card.priorityHint', { priority: priorityText })}
      level={priorityLevel}
      dataPriority={priorityLevel}
    />,
  )
  if (verdict !== undefined) {
    metrics.push(
      <button
        key="verdict"
        type="button"
        className="dshc-card-metric dshc-concl-verdict"
        data-metric="verdict"
        data-tone={verdict.tone}
        aria-label={t('board.conclusion.verdictAria', { label: t(verdict.labelKey, verdict.vars) })}
        onClick={event => { event.stopPropagation(); onVerdictClick?.() }}
      >
        <span className="dshc-card-metric-icon" aria-hidden><ConclusionIcon name={verdict.icon} /></span>
        <span className="dshc-concl-verdict-text">{t(verdict.shortKey, verdict.vars)}</span>
      </button>,
    )
  }
  if (metrics.length === 0) return null
  return (
    <div className="dshc-card-metrics" role="group" aria-label={t('board.card.metricsLabel')}>
      {metrics}
    </div>
  )
}

/**
 * 工作区多选下拉。
 *
 * - 每行一个原生 checkbox，点行即勾选/取消；「全部工作区」= 一键清空所有勾选。
 * - 触发按钮只读摘要：0 个「全部工作区」、1 个工作区名、N 个「N 个工作区」；
 *   多个时 title 带完整名单（hover 可见）。
 * - 键盘：↑/↓ 在选项间移动，空格勾选，Esc 关闭并把焦点还给触发按钮。
 *
 * 主面板与右侧栏 panel 渲染的是同一个 BoardPage，因此两处行为天然一致。
 */
function BoardWorkspaceMultiSelect({
  options, selected, onChange, t,
}: {
  options: readonly BoardWorkspaceOption[]
  selected: readonly string[]
  onChange: (workspaceIds: string[]) => void
  t: Translate
}): ReactNode {
  const [open, setOpen] = React.useState(false)
  const rootRef = React.useRef<HTMLSpanElement | null>(null)
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const summary = boardWorkspaceFilterSummary(selected, options, {
    all: t('board.filter.anyWorkspace'),
    many: count => t('board.filter.workspaceMany', { n: count }),
    unknown: t('board.card.unknownWorkspace'),
  })
  const names = summary.names.join(t('board.filter.listSeparator'))
  const title = selected.length === 0
    ? t('board.filter.anyWorkspace')
    : selected.length === 1
      ? (summary.names[0] ?? summary.label)
      : names
  const close = (focusTrigger: boolean): void => {
    setOpen(false)
    if (focusTrigger) triggerRef.current?.focus()
  }
  // 打开时把焦点放到第一项（「全部工作区」），键盘用户可立即用 ↑/↓ + 空格操作。
  React.useEffect(() => {
    if (!open) return
    listRef.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus()
  }, [open])
  // 点外部关闭；打开期间才挂监听，避免常驻 document 事件。
  React.useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target) === true) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => { document.removeEventListener('pointerdown', onPointerDown) }
  }, [open])
  const onKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>): void => {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    if (!open) {
      // 关闭态按 ↓ 直接展开，视为进入下拉。
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setOpen(true)
      }
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      // 空格勾选：显式处理并阻止原生激活，避免真实浏览器里 click 再翻转一次。
      if (event.key === ' ' && event.target instanceof HTMLInputElement && event.target.type === 'checkbox') {
        event.preventDefault()
        if (event.target.dataset.workspaceAll === 'true') {
          onChange([])
        } else {
          const id = event.target.dataset.workspaceId
          if (id !== undefined) onChange(toggleBoardWorkspaceSelection(selected, id))
        }
      }
      return
    }
    event.preventDefault()
    const inputs = [...(listRef.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])]
    if (inputs.length === 0) return
    const current = inputs.indexOf(document.activeElement as HTMLInputElement)
    const delta = event.key === 'ArrowDown' ? 1 : -1
    const next = current === -1
      ? (delta === 1 ? 0 : inputs.length - 1)
      : (current + delta + inputs.length) % inputs.length
    inputs[next]?.focus()
  }
  return (
    <span className="dshc-board-filter-ws" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="dshc-board-filter-ws-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('board.filter.workspaceSelection', { label: summary.label })}
        title={title}
        onClick={() => { setOpen(current => !current) }}
      >
        <span className="dshc-board-filter-ws-text">{summary.label}</span>
        <svg viewBox="0 0 12 12" width={9} height={9} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
          <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
        </svg>
      </button>
      {open ? (
        <div
          ref={listRef}
          className="dshc-board-filter-ws-popover"
          role="group"
          aria-label={t('board.filter.workspace')}
        >
          <label className="dshc-board-filter-ws-option" data-all="true" title={t('board.filter.anyWorkspace')}>
            <input
              type="checkbox"
              data-workspace-all="true"
              checked={selected.length === 0}
              onChange={() => { onChange([]) }}
            />
            <span>{t('board.filter.anyWorkspace')}</span>
          </label>
          <span className="dshc-board-filter-ws-divider" aria-hidden />
          {options.map(option => (
            <label
              key={option.id}
              className="dshc-board-filter-ws-option"
              data-workspace-option={option.id}
              title={option.name}
            >
              <input
                type="checkbox"
                data-workspace-id={option.id}
                checked={selected.includes(option.id)}
                onChange={() => { onChange(toggleBoardWorkspaceSelection(selected, option.id)) }}
              />
              <span>{option.name}</span>
            </label>
          ))}
        </div>
      ) : null}
    </span>
  )
}

/**
 * 看板 / 回收站分段视图切换。
 * v0.5.42：从顶部独占的 header 行移入筛选/搜索行最右侧（filter-tail 的最后一项）。
 */
function BoardViewTabs({
  tab, onTabChange, boardCount, trashTotal, t,
}: {
  tab: 'board' | 'trash'
  onTabChange: (tab: 'board' | 'trash') => void
  boardCount: number
  trashTotal: number
  t: Translate
}): ReactNode {
  return (
    <div className="dshc-board-tabs" role="tablist" aria-label={t('board.title')}>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'board'}
        className="dshc-board-tab"
        data-active={tab === 'board' ? 'true' : 'false'}
        title={t('board.tab.boardHint')}
        onClick={() => { onTabChange('board') }}
      >
        {t('board.tab.board')}
        <span className="dshc-board-tab-count">{boardCount}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'trash'}
        className="dshc-board-tab"
        data-active={tab === 'trash' ? 'true' : 'false'}
        title={t('board.tab.trashHint')}
        onClick={() => { onTabChange('trash') }}
      >
        {t('board.tab.trash')}
        <span className="dshc-board-tab-count">{trashTotal}</span>
      </button>
    </div>
  )
}

/** Top filter bar: priority × workspace × session × requirement × keyword × time, AND-combined. */
function BoardFilterBar({
  filter, open, onToggle, onChange, onClear, workspaces, sessionOptions, requirementOptions,
  hiddenColumns, onToggleHidden, onRestoreHidden, density, onDensityChange, canShowAllSessions,
  tab, onTabChange, boardCount, trashTotal, t,
}: {
  filter: BoardFilter
  open: boolean
  onToggle: () => void
  onChange: (patch: Partial<BoardFilter>) => void
  onClear: () => void
  workspaces: readonly { id: string; name: string }[]
  sessionOptions: readonly BoardFilterOption[]
  requirementOptions: readonly BoardFilterOption[]
  /** 已隐藏的泳道：作为筛选条件之一展示在展开面板中。 */
  hiddenColumns: readonly BoardColumnId[]
  onToggleHidden: (column: BoardColumnId) => void
  onRestoreHidden: () => void
  /** 当前全局卡片密度；单卡覆盖不改变这里的选中态。 */
  density: BoardDensity
  onDensityChange: (density: BoardDensity) => void
  /** 非 commander 会话卡数据源可用（DSH 主窗口内、owner peer）时才显示开关。 */
  canShowAllSessions: boolean
  /** 当前视图：看板显示筛选/搜索/密度控件，回收站只保留同一行的视图切换。 */
  tab: 'board' | 'trash'
  onTabChange: (tab: 'board' | 'trash') => void
  boardCount: number
  trashTotal: number
  t: Translate
}): ReactNode {
  const panelId = React.useId()
  const active = hasBoardFilter(filter)
  const activeCount = boardFilterActiveCount(filter, hiddenColumns.length)
  const selectedSessionMissing = filter.sessionId !== '' && !sessionOptions.some(option => option.value === filter.sessionId)
  const selectedRequirementMissing = filter.requirement !== ''
    && !requirementOptions.some(option => option.value === filter.requirement)
  // 「未设置」分组用卡片同一套文案；其余选项直接用快照里的名字。
  const optionLabel = (option: BoardFilterOption, noneKey: string): string => (option.none === true ? t(noneKey) : option.name)
  const hiddenNames = BOARD_COLUMNS
    .filter(column => hiddenColumns.includes(column.id))
    .map(column => t(column.labelKey))
    .join(t('board.filter.listSeparator'))
  return (
    <div
      className="dshc-board-filters"
      data-tab={tab}
      data-open={tab === 'board' && open ? 'true' : 'false'}
      role={tab === 'board' ? 'group' : undefined}
      aria-label={tab === 'board' ? t('board.filter.label') : undefined}
    >
      <div className="dshc-board-filter-head">
        {tab === 'board' ? (
          <React.Fragment key="filter-controls">
            <button
              type="button"
              className="dshc-board-filter-toggle"
              aria-expanded={open}
              aria-controls={panelId}
              title={open ? t('board.filter.collapse') : t('board.filter.expand')}
              onClick={onToggle}
            >
              <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
                <path d="M4 5h16l-6.2 7.3v5.2L10 19v-6.7z" />
              </svg>
              <span>{t('board.filter.label')}</span>
              {/* 徽标槽位常驻：无筛选时也占位（visibility:hidden），输入关键词后按钮宽度不变。 */}
              <span
                className="dshc-board-filter-active"
                data-active-count={activeCount}
                data-empty={activeCount === 0 ? 'true' : 'false'}
                aria-hidden={activeCount === 0 ? true : undefined}
              >
                <span className="dshc-board-filter-active-count" aria-hidden="true">{activeCount > 0 ? String(activeCount) : ''}</span>
                <span className="dshc-board-filter-active-label">
                  {activeCount > 0 ? t('board.filter.activeCount', { n: activeCount }) : ''}
                </span>
              </span>
              <svg className="dshc-board-filter-chevron" viewBox="0 0 12 12" width={9} height={9} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
                <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
              </svg>
            </button>

            <label className="dshc-board-filter-item dshc-board-filter-keyword">
              <input
                type="search"
                className="dshc-board-filter-input"
                value={filter.keyword}
                placeholder={t('board.filter.keywordPlaceholder')}
                aria-label={t('board.filter.keyword')}
                onChange={event => { onChange({ keyword: event.target.value }) }}
              />
            </label>
          </React.Fragment>
        ) : null}
        <div className="dshc-board-filter-tail" key="filter-tail">
          {tab === 'board' ? (
            <div className="dshc-board-filter-actions" key="filter-actions">
              <button
                type="button"
                className="dshc-board-filter-clear"
                disabled={!active}
                title={t('board.filter.clear')}
                aria-label={t('board.filter.clear')}
                onClick={onClear}
              >
                <svg className="dshc-board-filter-clear-icon" viewBox="0 0 12 12" width={10} height={10} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden focusable="false">
                  <path d="m3 3 6 6M9 3 3 9" />
                </svg>
                <span>{t('board.filter.clear')}</span>
              </button>
              {/* 密度切换：贴右、位于「显示 N/N」左侧；只改卡片渲染，不碰筛选/排序。
                  顶部始终按全局基准高亮；单卡覆盖不改变这里的选中态。 */}
              <div className="dshc-board-density" role="group" aria-label={t('board.density.label')}>
                <button
                  type="button"
                  className="dshc-board-density-option"
                  data-density="detailed"
                  data-active={density === 'detailed' ? 'true' : 'false'}
                  aria-pressed={density === 'detailed'}
                  title={t('board.density.detailedHint')}
                  onClick={() => { onDensityChange('detailed') }}
                >
                  <svg viewBox="0 0 14 14" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
                    <rect x="2" y="1.7" width="10" height="10.6" rx="1.5" />
                    <path d="M4.2 4.4h5.6M4.2 6.7h5.6M4.2 9h3.4" />
                  </svg>
                  <span>{t('board.density.detailed')}</span>
                </button>
                <button
                  type="button"
                  className="dshc-board-density-option"
                  data-density="compact"
                  data-active={density === 'compact' ? 'true' : 'false'}
                  aria-pressed={density === 'compact'}
                  title={t('board.density.compactHint')}
                  onClick={() => { onDensityChange('compact') }}
                >
                  <svg viewBox="0 0 14 14" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
                    <rect x="1.7" y="2.2" width="10.6" height="4" rx="1.1" />
                    <rect x="1.7" y="7.8" width="10.6" height="4" rx="1.1" />
                  </svg>
                  <span>{t('board.density.compact')}</span>
                </button>
              </div>
            </div>
          ) : null}
          <BoardViewTabs
            key="view-tabs"
            tab={tab}
            onTabChange={onTabChange}
            boardCount={boardCount}
            trashTotal={trashTotal}
            t={t}
          />
        </div>
      </div>

      {tab === 'board' ? (
        <div id={panelId} className="dshc-board-filter-grid" hidden={!open}>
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

          <div className="dshc-board-filter-item">
            <span>{t('board.filter.workspace')}</span>
            <BoardWorkspaceMultiSelect
              options={workspaces}
              selected={filter.workspaceIds}
              onChange={workspaceIds => { onChange({ workspaceIds }) }}
              t={t}
            />
          </div>

          <label className="dshc-board-filter-item">
            <span>{t('board.filter.session')}</span>
            <select
              className="dshc-board-filter-select"
              value={filter.sessionId}
              aria-label={t('board.filter.session')}
              onChange={event => { onChange({ sessionId: event.target.value }) }}
            >
              <option value="">{t('board.filter.anySession')}</option>
              {selectedSessionMissing ? (
                <option value={filter.sessionId}>
                  {filter.sessionId === BOARD_FILTER_UNSET ? t('board.card.noSession') : filter.sessionId}
                </option>
              ) : null}
              {sessionOptions.map(option => (
                <option key={option.value} value={option.value}>
                  {optionLabel(option, 'board.card.noSession')}
                </option>
              ))}
            </select>
          </label>

          <label className="dshc-board-filter-item">
            <span>{t('board.filter.requirement')}</span>
            <select
              className="dshc-board-filter-select"
              value={filter.requirement}
              aria-label={t('board.filter.requirement')}
              onChange={event => { onChange({ requirement: event.target.value }) }}
            >
              <option value="">{t('board.filter.anyRequirement')}</option>
              {selectedRequirementMissing ? (
                <option value={filter.requirement}>
                  {filter.requirement === BOARD_FILTER_UNSET ? t('board.card.noRequirement') : filter.requirement}
                </option>
              ) : null}
              {requirementOptions.map(option => (
                <option key={option.value} value={option.value}>
                  {optionLabel(option, 'board.card.noRequirement')}
                </option>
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

          {canShowAllSessions ? (
            <label
              className="dshc-board-filter-item dshc-board-filter-show-all"
              title={t('board.filter.showAllHint')}
            >
              <span>{t('board.filter.showAll')}</span>
              <span className="dshc-board-filter-check">
                <input
                  type="checkbox"
                  checked={filter.showAllSessions}
                  aria-label={t('board.filter.showAll')}
                  onChange={event => { onChange({ showAllSessions: event.target.checked }) }}
                />
                <span>{filter.showAllSessions ? t('board.filter.showAllOn') : t('board.filter.showAllOff')}</span>
              </span>
            </label>
          ) : null}

          <div className="dshc-board-filter-item dshc-board-filter-columns">
            <div className="dshc-board-filter-columns-head">
              <span>{t('board.filter.columns')}</span>
              {hiddenColumns.length === 0 ? null : (
                <button
                  type="button"
                  className="dshc-board-filter-restore"
                  data-hidden-count={hiddenColumns.length}
                  title={t('board.filter.hiddenHint', { n: hiddenColumns.length, names: hiddenNames })}
                  aria-label={t('board.filter.hiddenHint', { n: hiddenColumns.length, names: hiddenNames })}
                  onClick={onRestoreHidden}
                >
                  {t('board.filter.hidden')}
                </button>
              )}
            </div>
            <div className="dshc-board-filter-columns-list" role="group" aria-label={t('board.filter.columns')}>
              {BOARD_COLUMNS.map(column => {
                const visible = !hiddenColumns.includes(column.id)
                return (
                  <label
                    key={column.id}
                    className="dshc-board-filter-column-toggle"
                    data-column={column.id}
                    data-visible={visible ? 'true' : 'false'}
                  >
                    <input
                      type="checkbox"
                      checked={visible}
                      aria-label={t(column.labelKey)}
                      onChange={() => { onToggleHidden(column.id) }}
                    />
                    <span>{t(column.labelKey)}</span>
                  </label>
                )
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Face the plugin injects into the board page entry. */
export interface BoardInjected {
  store: CommanderStore
  t: Translate
  /** Switch the main panel back to the conversation. */
  closeBoard: () => void
  /** 切到主对话面板（点击「第 N 轮」文本定位回报时用；右侧栏看板也能切主区）。 */
  showConversation?: () => void
  /** Open a DSH session from a card/drawer; absent when the service is unavailable. */
  openSession?: (sessionId: string) => void
  /**
   * Open the read-only conversation preview for one session.
   * @returns false when preview is unavailable and the caller should fall back
   * to `openSession`; true when the dialog opened (including its error state).
   */
  previewSession?: (target: { sessionId: string; title?: string; subtitle?: string }) => boolean
  /**
   * 运行中列的非 commander 会话卡数据源（方案 A：纯 Client）。
   * 缺席（如原生壳窗）时开关与会话卡都不渲染；默认外观与旧行为不变。
   */
  foreignSessions?: ForeignSessionsSource
}

/** Props received by the slot entry. */
export type BoardPageProps = BoardInjected

/** 卡内「继续派发」草稿：取消只收起并保留 text；提交成功才清空。 */
interface ContinueDraft {
  open: boolean
  text: string
  confirmEmpty: boolean
  submitting: boolean
}

/** 卡内通用评论草稿：取消只收起并保留 text；提交成功才清空。 */
interface CommentDraft {
  open: boolean
  text: string
  submitting: boolean
}

/** Detail load state for one task (shared with the centered modal). */
type DrawerState = TaskDetailLoad

/** Render the full board page. */
export function BoardPage({ store, t, closeBoard, openSession, previewSession, showConversation, foreignSessions }: BoardPageProps): ReactNode {
  const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  // 非 commander 会话卡（纯 Client）：服务缺席时是稳定空快照，不渲染任何卡片 / 开关。
  const foreignSnapshot = React.useSyncExternalStore(
    foreignSessions?.subscribe ?? subscribeNoForeign,
    foreignSessions?.getSnapshot ?? emptyForeignSnapshot,
  )
  const [tab, setTab] = React.useState<'board' | 'trash'>('board')
  const [drawer, setDrawer] = React.useState<DrawerState | null>(null)
  // 点击关键词后的详情高亮（第 6 轮起角标与关键词都没有 tooltip）。
  const [conclusionFocus, setConclusionFocus] = React.useState<string | null>(null)
  // 工作会话 Timeline 详情（C 进度徽章）：锚点 + taskId；只允许一张卡浮层，渲染在列滚动容器外。
  const [workTimelineOpen, setWorkTimelineOpen] = React.useState<{ taskId: string; anchor: HTMLButtonElement } | null>(null)
  const closeWorkTimeline = React.useCallback((): void => { setWorkTimelineOpen(null) }, [])
  const toggleWorkTimeline = React.useCallback((taskId: string, anchor: HTMLButtonElement): void => {
    setWorkTimelineOpen(current => (current?.taskId === taskId ? null : { taskId, anchor }))
  }, [])
  // 明细加载请求序号：关闭/切换任务时递增；旧请求返回后不得再写回 drawer。
  // 修复「加载中按 Esc 关闭，请求完成后弹框又出现」的竞态。
  const drawerRequestRef = React.useRef(0)
  // 待验收未读：Host 单源（快照/SSE boardRead）与旧 Host 的 localStorage 降级。
  // 桌面壳（独立 WebView）与 DSH 主窗口读同一份 Host 状态，避免各写各的本地存储。
  const [legacyReadState, setLegacyReadState] = React.useState<BoardReadMap>(() => readStoredBoardRead())
  const legacyReadStateRef = React.useRef<BoardReadMap>(legacyReadState)
  legacyReadStateRef.current = legacyReadState
  const readState: BoardReadMap = state.boardRead ?? legacyReadState
  const [columnFr, setColumnFr] = React.useState<number[]>(() => readStoredColumnFr())
  const columnFrRef = React.useRef<number[]>(columnFr)
  columnFrRef.current = columnFr
  // 泳道隐藏：整列（含列头）不渲染，剩余列按原 fr 比例重新分配宽度；不改筛选与列计数。
  const [hidden, setHidden] = React.useState<BoardColumnId[]>(() => readStoredHidden())
  const hiddenRef = React.useRef<BoardColumnId[]>(hidden)
  hiddenRef.current = hidden
  const visibleColumns = React.useMemo(() => boardVisibleColumns(hidden), [hidden])
  const visibleFr = React.useMemo(() => visibleBoardColumnFr(columnFr, hidden), [columnFr, hidden])
  const toggleHidden = React.useCallback((id: BoardColumnId): void => {
    // 卡片会被移出 DOM，不会触发 mouseleave：先收掉悬停高亮，避免残留整板暗淡。
    hoverClearRef.current?.clearNow()
    setHoveredTaskId(null)
    setHidden(current => {
      const next = toggleBoardHidden(current, id)
      storeHidden(next)
      return next
    })
  }, [])
  const restoreHidden = React.useCallback((): void => {
    setHidden(current => {
      if (current.length === 0) return current
      storeHidden([])
      return []
    })
  }, [])
  // 卡片密度：全局基准 + 单卡覆盖。主面板与右侧栏页签各挂一个 BoardPage，
  // 同文档用自定义事件同步完整载荷，跨窗口（原生看板窗）用两个 storage key 重读。
  const [density, setDensity] = React.useState<BoardDensity>(() => readStoredBoardDensity())
  const [overrides, setOverrides] = React.useState<BoardDensityOverrides>(() => readStoredBoardDensityOverrides())
  const densityRef = React.useRef(density)
  densityRef.current = density
  const overridesRef = React.useRef(overrides)
  overridesRef.current = overrides
  React.useEffect(() => {
    const apply = (nextDensity: unknown, nextOverrides: unknown): void => {
      const resolvedDensity = normalizeBoardDensity(nextDensity)
      const resolvedOverrides = normalizeBoardDensityOverrides(nextOverrides)
      densityRef.current = resolvedDensity
      overridesRef.current = resolvedOverrides
      setDensity(current => (current === resolvedDensity ? current : resolvedDensity))
      setOverrides(current => (current === resolvedOverrides ? current : resolvedOverrides))
    }
    const onLocal = (event: Event): void => {
      const detail = (event as CustomEvent).detail as unknown
      if (typeof detail === 'string') {
        // 兼容只带全局值的旧事件：视为清空覆盖。
        apply(detail, {})
        return
      }
      if (typeof detail !== 'object' || detail === null) return
      const row = detail as { density?: unknown; overrides?: unknown }
      apply(row.density, row.overrides)
    }
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== BOARD_DENSITY_STORAGE_KEY && event.key !== BOARD_DENSITY_OVERRIDES_STORAGE_KEY) return
      // 两个 key 分开写：任一变化都重读完整偏好，避免半更新。
      apply(readStoredBoardDensity(), readStoredBoardDensityOverrides())
    }
    window.addEventListener(BOARD_DENSITY_EVENT, onLocal)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(BOARD_DENSITY_EVENT, onLocal)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  /** 顶部全局切换：所有卡统一形态，并清空单卡覆盖。 */
  const changeDensity = React.useCallback((next: BoardDensity): void => {
    const resolved = normalizeBoardDensity(next)
    densityRef.current = resolved
    overridesRef.current = {}
    setDensity(resolved)
    setOverrides({})
    storeBoardDensityPref(resolved, {})
  }, [])
  /** 单卡切换：只改这一张；切回全局值时自动删除覆盖。 */
  const toggleCardDensity = React.useCallback((taskId: string): void => {
    const next = toggleBoardCardDensity(overridesRef.current, taskId, densityRef.current)
    if (next === overridesRef.current) return
    overridesRef.current = next
    setOverrides(next)
    storeBoardDensityPref(densityRef.current, next)
  }, [])
  const [resizingColumns, setResizingColumns] = React.useState(false)
  const [hoveredTaskId, setHoveredTaskId] = React.useState<string | null>(null)
  // 空隙迟滞：离开卡片后延迟清除，进入新卡即取消；离开看板容器立即清除。
  const hoverClearRef = React.useRef<ReturnType<typeof createHoverHysteresis> | null>(null)
  if (hoverClearRef.current === null) {
    hoverClearRef.current = createHoverHysteresis(() => { setHoveredTaskId(null) })
  }
  React.useEffect(() => () => { hoverClearRef.current?.dispose() }, [])
  const [focusedColumn, setFocusedColumn] = React.useState<BoardColumnId | null>(null)
  const [filter, setFilter] = React.useState<BoardFilter>(() => ({ ...EMPTY_BOARD_FILTER }))
  // 筛选区默认折叠；展开态只存在本次页面生命周期，不持久化。
  const [filterOpen, setFilterOpen] = React.useState(false)
  /** 悬停某条入边（`depId->taskId`）：覆盖层只高亮这一条。 */
  const [hoveredDependencyEdge, setHoveredDependencyEdge] = React.useState<string | null>(null)
  /** 依赖动作 toast（行内改档位 / 依赖编辑撤销）。 */
  const [gateToast, setGateToast] = React.useState<{ message: string; undo?: () => void } | null>(null)
  const gateToastTimer = React.useRef<number | undefined>(undefined)
  React.useEffect(() => () => { if (gateToastTimer.current !== undefined) window.clearTimeout(gateToastTimer.current) }, [])
  const showGateToast = (message: string, undo?: () => void, durationMs = 5000): void => {
    setGateToast({ message, ...(undo !== undefined ? { undo } : {}) })
    if (gateToastTimer.current !== undefined) window.clearTimeout(gateToastTimer.current)
    gateToastTimer.current = window.setTimeout(() => { setGateToast(null); gateToastTimer.current = undefined }, durationMs)
  }
  /** 待验收卡「正在看第 N 轮」本地显示态（缺省 = 当前最新轮；不改任务数据）。 */
  const [roundViews, setRoundViews] = React.useState<Record<string, number>>({})
  const previousTaskRoundsRef = React.useRef<Record<string, number>>({})
  /** 卡内「继续派发」草稿（取消保留文本；提交成功才清空）。 */
  const [continueDrafts, setContinueDrafts] = React.useState<Record<string, ContinueDraft>>({})
  const continueDraftsRef = React.useRef<Record<string, ContinueDraft>>(continueDrafts)
  continueDraftsRef.current = continueDrafts
  const [commentDrafts, setCommentDrafts] = React.useState<Record<string, CommentDraft>>({})
  const commentDraftsRef = React.useRef<Record<string, CommentDraft>>(commentDrafts)
  commentDraftsRef.current = commentDrafts
  const boardMountedRef = React.useRef(true)
  React.useEffect(() => () => { boardMountedRef.current = false }, [])
  const roundSignature = state.tasks.map(task => `${task.id}:${taskRoundOf(task)}:${task.status ?? ''}`).join('|')
  // 轮次推进（初始 / 确认派发 / 重置）→ 回当前最新轮：清掉本地「正在看历史轮」覆盖。
  React.useEffect(() => {
    const previous = previousTaskRoundsRef.current
    const next: Record<string, number> = {}
    const changed: string[] = []
    for (const task of state.tasks) {
      const round = taskRoundOf(task)
      next[task.id] = round
      if (previous[task.id] !== undefined && previous[task.id] !== round) changed.push(task.id)
      if (task.status !== 'review') changed.push(task.id)
    }
    previousTaskRoundsRef.current = next
    if (changed.length === 0) return
    setRoundViews(current => {
      let touched = false
      const copy = { ...current }
      for (const id of changed) if (id in copy) { delete copy[id]; touched = true }
      return touched ? copy : current
    })
  }, [roundSignature])
  /** 标题 pending 超过兜底窗口的会话：显示短 id，避免永远停在「标题加载中」。 */
  const [titleGraceOver, setTitleGraceOver] = React.useState<ReadonlySet<string>>(() => new Set())
  const boardWrapRef = React.useRef<HTMLDivElement | null>(null)
  const boardRef = React.useRef<HTMLDivElement | null>(null)
  const flightLayerRef = React.useRef<HTMLDivElement | null>(null)

  // 看板首次打开：让 Host 在 surface=board 的快照里冷读最多 24 个会话标题；
  // 启动/SSE 快照默认只读缓存，避免重启时批量冷读整包日志。
  React.useEffect(() => { void store.refresh('board') }, [store])

  // SSE 断线重连：普通快照只读标题缓存，可能拿不到最新标题；重连后补一次 board 快照（冷读 ≤24）。
  const connectionWasLost = React.useRef(false)
  React.useEffect(() => {
    if (state.connection === 'reconnecting') {
      connectionWasLost.current = true
      return
    }
    if (state.connection !== 'live' || !connectionWasLost.current) return
    connectionWasLost.current = false
    void store.refresh('board')
  }, [state.connection, store])

  // 标题未就绪兜底：每个会话只在首次看到 pending 时补一次 board 快照（不轮询）。
  // Host 正常会随 session/title 事件推整行；这里覆盖「断开期间错过标题事件 / 缓存未命中」。
  const titleRetryDone = React.useRef<Set<string>>(new Set())
  const titleRetryTimer = React.useRef<number | undefined>(undefined)
  React.useEffect(() => {
    if (titleRetryTimer.current !== undefined) return
    const pending = state.tasks.filter(task => {
      const sessionId = task.primarySessionId
      if (sessionId === undefined || sessionId === '') return false
      if ((task.primarySessionTitle ?? '').trim() !== '') return false
      if (task.primarySessionTitleState === 'missing') return false
      return !titleRetryDone.current.has(sessionId)
    })
    if (pending.length === 0) return
    const pendingIds = pending.map(task => task.primarySessionId).filter((id): id is string => id !== undefined)
    for (const id of pendingIds) titleRetryDone.current.add(id)
    titleRetryTimer.current = window.setTimeout(() => {
      titleRetryTimer.current = undefined
      setTitleGraceOver(previous => {
        const next = new Set(previous)
        for (const id of pendingIds) next.add(id)
        return next
      })
      void store.refresh('board')
    }, TITLE_PENDING_RETRY_MS)
  }, [state.tasks, store])
  React.useEffect(() => () => {
    if (titleRetryTimer.current !== undefined) window.clearTimeout(titleRetryTimer.current)
  }, [])

  // 旧 Host（snapshot/SSE 不带 boardRead）才在本地冻结待验收锚点并落 localStorage；
  // 新 Host 以 statusEnteredAt / config.boardRead 为准，客户端不再写本地已读表。
  React.useEffect(() => {
    if (state.boardRead !== undefined) return
    const next = reconcileReviewAnchors(state.tasks, legacyReadStateRef.current)
    if (next === legacyReadStateRef.current) return
    legacyReadStateRef.current = next
    storeBoardRead(next)
    setLegacyReadState(next)
  }, [state.tasks, state.boardRead, legacyReadState])

  // 浮球计数徽标 → 打开/定位列：滚动到该列并短暂高亮，不动任务数据。
  React.useEffect(() => {
    let timer: number | undefined
    const focus = (column: BoardColumnId): void => {
      if (!BOARD_COLUMNS.some(item => item.id === column)) return
      setTab('board')
      // 浮球计数点击可能指向已隐藏的列：先恢复显示，再滚动定位，避免「点了没反应」。
      setHidden(current => {
        if (!current.includes(column)) return current
        const next = toggleBoardHidden(current, column)
        storeHidden(next)
        return next
      })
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
  // 筛选项始终从「全集可见卡」生成，不随筛选结果收缩（否则选中后面板只剩一个选项）。
  const allVisibleTasks = React.useMemo(() => boardVisibleTasks(state.tasks), [state.tasks])
  const filterSessionIndex = React.useMemo(
    () => buildBoardSessionIndex(allVisibleTasks, state.workSessions),
    [allVisibleTasks, state.workSessions],
  )
  // 关键词除了卡片自带的标题/需求，也会命中快照索引里的会话标题，所以筛选带上这份索引。
  const filteredTasks = React.useMemo(
    () => filterBoardTasks(state.tasks, filter, undefined, filterSessionIndex.titles),
    [state.tasks, filter, filterSessionIndex],
  )
  const grouped = groupBoardTasks(filteredTasks)
  // 非 commander 会话卡：只在「显示全部对话」开启时进入运行中列；既有筛选按
  // foreign-sessions.ts 的口径套用（任务维度不适用时会话卡隐藏）。
  const foreignCards = React.useMemo(
    () => filterForeignSessionCards(foreignSnapshot.cards, { filter, workspaces: state.workspaces }),
    [foreignSnapshot.cards, filter, state.workspaces],
  )
  const showForeignToggle = foreignSnapshot.available && foreignSnapshot.owner
  // 布局签名含每张可见卡的有效密度：单卡切换时签名变化，触发一次 FLIP 事务；
  // 全局切换仍由 resetKey 先拦下并直接重测落位。
  const motionSignature = BOARD_COLUMNS
    .map(column => `${column.id}:${grouped[column.id]
      .map(task => `${task.id}:${boardCardDensity(density, overrides, task.id)}`)
      .join(',')}`)
    .join('|')
  useBoardMotion({
    boardRef,
    flightLayerRef,
    signature: motionSignature,
    // 密度切换会整体改卡片高度：先落位重测，不把旧高度当 FLIP 起点。
    resetKey: density,
    // 抽屉/回收站/列宽拖拽期间不做卡片飞行：避免 ghost 压住抽屉、和 resize 互相测量。
    enabled: tab === 'board' && drawer === null && !resizingColumns,
  })
  const unknownWorkspace = t('board.card.unknownWorkspace')
  const workspaceName = (workspaceId: string | undefined, hint?: string): string =>
    workspaceDisplayName(state.workspaces, workspaceId, { name: hint, unknown: unknownWorkspace })
  // 选项从全集可见卡生成，不随筛选结果收缩；已选中但暂时没有卡的工作区追加在末尾，
  // 保证下拉里仍能看到并取消它（与旧单选保留「缺失工作区」选项的行为一致）。
  const workspaceOptions = React.useMemo(
    () => boardWorkspaceFilterOptions(state.tasks, state.workspaces, filter.workspaceIds, unknownWorkspace),
    [state.tasks, state.workspaces, filter.workspaceIds, unknownWorkspace],
  )
  const sessionFilterOptions = React.useMemo(
    () => boardSessionFilterOptions(allVisibleTasks, filterSessionIndex),
    [allVisibleTasks, filterSessionIndex],
  )
  const requirementFilterOptions = React.useMemo(
    () => boardRequirementFilterOptions(allVisibleTasks),
    [allVisibleTasks],
  )
  // 配色按「全部任务工作区」一次性分配（不随筛选变化），卡片与抽屉共用这份结果。
  const workspaceTones = React.useMemo(
    () => assignWorkspaceTones(state.tasks.map(task => task.workspaceId)),
    [state.tasks],
  )
  const workspaceTone = (workspaceId: string | undefined): number | undefined => (
    workspaceTones.get(workspaceId ?? '')
  )
  // 悬停优先；打开详情抽屉时把该任务的整组固定在高亮状态（看板始终开着，抽屉关闭即恢复）。
  // 筛选后只索引仍然可见的卡，避免整板被不可见节点淡出。
  const activeTaskId = hoveredTaskId ?? drawer?.taskId ?? null
  const visibleBoardTasks = React.useMemo(() => boardVisibleTasks(filteredTasks), [filteredTasks])
  // 当前打开的 Timeline 详情（C 进度徽章）。状态离开 running/blocked、被筛选掉、切紧凑或开抽屉
  // 时立刻失效：浮层绝不残留，徽章本体也由每张卡的 workTimelineForCard 重新判定。
  const openWorkTimeline = (() => {
    if (workTimelineOpen === null || drawer !== null || tab !== 'board') return undefined
    const task = visibleBoardTasks.find(item => item.id === workTimelineOpen.taskId)
    if (task === undefined) return undefined
    const compact = boardCardDensity(density, overrides, task.id) === 'compact'
    const view = workTimelineForCard(task, { compact })
    if (view === undefined) return undefined
    return { task, view, anchor: workTimelineOpen.anchor }
  })()
  React.useEffect(() => {
    if (workTimelineOpen === null) return
    if (openWorkTimeline === undefined || !workTimelineOpen.anchor.isConnected) setWorkTimelineOpen(null)
  }, [workTimelineOpen, openWorkTimeline])
  // 会话索引只在任务/会话快照变化时重建；悬停只查直接组，不按 hover 重扫全板。
  const sessionIndex = React.useMemo(
    () => buildBoardSessionIndex(visibleBoardTasks, state.workSessions),
    [visibleBoardTasks, state.workSessions],
  )
  const highlightGroups = React.useMemo(
    () => (activeTaskId === null ? null : boardHighlightGroups(visibleBoardTasks, sessionIndex, activeTaskId)),
    [activeTaskId, visibleBoardTasks, sessionIndex],
  )
  const taskById = React.useMemo(() => new Map(state.tasks.map(task => [task.id, task])), [state.tasks])
  const activeRequirementChain = highlightGroups?.requirement ?? null
  const activeSessionChain = highlightGroups?.session ?? null
  // 锚点 + 同需求/同会话/依赖并集：并集之外都暗淡；无任何关系时只剩锚点自己。
  const relatedTaskIds = highlightGroups?.related ?? null
  const hasHighlight = relatedTaskIds !== null
  const requirementCounts = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const task of visibleBoardTasks) {
      const key = boardRequirementKey(task.requirement)
      if (key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [visibleBoardTasks])
  const workspaceCounts = React.useMemo(() => boardWorkspaceCounts(visibleBoardTasks), [visibleBoardTasks])
  // 卡片被筛选/搜索隐藏后不会触发 mouseleave：清掉指向已隐藏任务的悬停/行高亮，避免旧链残留。
  React.useEffect(() => {
    if (hoveredTaskId === null) return
    if (visibleBoardTasks.some(task => task.id === hoveredTaskId)) return
    hoverClearRef.current?.clearNow()
    setHoveredTaskId(null)
    setHoveredDependencyEdge(null)
  }, [hoveredTaskId, visibleBoardTasks])
  React.useEffect(() => {
    if (hoveredDependencyEdge === null) return
    const taskId = hoveredDependencyEdge.split('->')[1]
    if (taskId === undefined || !visibleBoardTasks.some(task => task.id === taskId)) setHoveredDependencyEdge(null)
  }, [hoveredDependencyEdge, visibleBoardTasks])
  // 实际渲染的卡片集合（筛选/搜索/隐藏列/终态排除后）参与布局签名：任何可见集合变化都重算连线。
  const renderedCardIds = React.useMemo(
    () => filteredTasks
      .filter(task => {
        const column = boardColumnOf(task.status)
        return column !== 'trash' && column !== 'unknown' && !hidden.includes(column)
      })
      .map(task => task.id)
      .sort()
      .join(','),
    [filteredTasks, hidden],
  )
  // 切到回收站时清掉悬停态与待清除计时器，避免回到看板时残留一条旧链。
  React.useEffect(() => {
    hoverClearRef.current?.dispose()
    setHoveredTaskId(null)
  }, [tab])
  const changeFilter = React.useCallback((patch: Partial<BoardFilter>): void => {
    setFilter(current => ({ ...current, ...patch }))
  }, [])
  const clearFilter = React.useCallback((): void => {
    setFilter({ ...EMPTY_BOARD_FILTER })
  }, [])
  const toggleFilterOpen = React.useCallback((): void => {
    setFilterOpen(current => !current)
  }, [])
  // 卡片字段点击：与筛选器写同一份状态；同值再点即取消。
  const toggleCardFilter = React.useCallback((
    field: 'workspaceId' | 'requirement' | 'sessionId',
    value: string,
  ): void => {
    setFilter(current => toggleBoardFilterValue(current, field, value))
  }, [])

  const beginColumnResize = (event: React.PointerEvent<HTMLSpanElement>, index: number): void => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const grid = boardWrapRef.current?.querySelector<HTMLElement>('.dshc-board-columns')
    if (grid === null || grid === undefined) return
    const widths = [...grid.querySelectorAll<HTMLElement>('.dshc-board-column')].map(element => element.getBoundingClientRect().width)
    const available = widths.reduce((sum, width) => sum + width, 0)
    // index 是「可见列」下标：隐藏列不渲染，也不参与分隔条编号。
    const hiddenNow = hiddenRef.current
    const startAllFr = [...columnFrRef.current]
    const startFr = visibleBoardColumnFr(startAllFr, hiddenNow)
    if (widths.length !== startFr.length || available <= 0) return
    const startX = event.clientX
    setResizingColumns(true)
    const onMove = (moveEvent: PointerEvent): void => {
      const nextVisible = resizeBoardColumnFr(startFr, index, moveEvent.clientX - startX, available)
      const next = applyVisibleBoardColumnFr(startAllFr, hiddenNow, nextVisible)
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

  const openDrawer = (taskId: string, tagFocus?: string): void => {
    setWorkTimelineOpen(null)
    setConclusionFocus(tagFocus ?? null)
    // 打开详情即视为「查看」：记录 lastSeenAt，未读卡立即转为已读并回到已读分组。
    const row = state.tasks.find(item => item.id === taskId)
    if (row !== undefined) {
      if (state.boardRead !== undefined) {
        void store.markBoardTaskRead(taskId)
      } else {
        const next = markBoardTaskSeen(legacyReadStateRef.current, row, Date.now())
        legacyReadStateRef.current = next
        storeBoardRead(next)
        setLegacyReadState(next)
      }
    }
    const request = ++drawerRequestRef.current
    setDrawer({ phase: 'loading', taskId })
    void store.getTaskDetail(taskId).then(result => {
      // 用户关闭或切换到别的任务后，旧请求的结果必须丢弃（关闭优先）。
      if (drawerRequestRef.current !== request) return
      if (result.ok) {
        setDrawer({ phase: 'ready', taskId, detail: result.data })
        return
      }
      setDrawer({ phase: 'error', taskId, message: result.failure.message })
    })
  }

  /**
   * 点击非 commander 会话卡：整卡直接跳到对应 session 页面（不是任务详情）。
   * - 进行中：按 updatedAt 版本写入本地 dismissed（本轮内隐藏；新活动 / 新未读再出现）；
   * - 完成未读：请求 Host 置读（官方自动 acknowledge 仍会兜底）。
   */
  const openForeignSession = React.useCallback((card: ForeignSessionCardModel): void => {
    if (openSession === undefined) return
    if (card.running) foreignSessions?.dismiss(card.sessionId, card.updatedAt)
    if (card.unread) void foreignSessions?.markRead(card.sessionId)
    openSession(card.sessionId)
  }, [foreignSessions, openSession])

  /**
   * 关明细的唯一入口（X / Esc / 点遮罩 / 归档 / 取消都走这里）。
   * 依赖档位浮层挂在 BoardPage 而不是明细内部，必须与明细共用同一卸载时机：
   * 否则明细关了、浮层会留在看板上。
   */
  const closeDrawer = (): void => {
    drawerRequestRef.current += 1
    setConclusionFocus(null)
    setDrawer(null)
  }

  const refreshDrawer = (taskId: string): void => {
    // 卡片 hover 快捷验收不打开详情：没有对应抽屉时不要因为刷新把抽屉弹出来。
    if (drawer === null || drawer.taskId !== taskId) return
    const request = ++drawerRequestRef.current
    void store.getTaskDetail(taskId).then(result => {
      if (drawerRequestRef.current !== request) return
      if (result.ok) setDrawer({ phase: 'ready', taskId, detail: result.data })
    })
  }

  const archiveTask = (task: TaskView): void => {
    void store.archiveTask(task.id).then(result => {
      if (result.ok && drawer !== null && drawer.taskId === task.id) closeDrawer()
    })
  }

  const cancelTask = (task: TaskView): void => {
    void store.cancelTask(task.id).then(result => {
      if (result.ok && drawer !== null && drawer.taskId === task.id) closeDrawer()
    })
  }

  const pauseTask = (task: TaskView): void => {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('board.pause.confirm'))) return
    void store.pauseTask(task.id).then(result => {
      if (result.ok) refreshDrawer(task.id)
    })
  }

  const restoreTask = async (task: TaskView): Promise<boolean> => {
    const from = task.status === 'archived' || task.status === 'cancelled' ? task.status : undefined
    const result = await store.restoreTask(task.id, from)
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

  /** 点击卡片标题：复制「标题 taskId」并给出短暂反馈，不打开详情。 */
  const copyTaskReference = (task: TaskView): void => {
    void copyMaterialText(taskReferenceText(task)).then(ok => {
      showGateToast(ok ? t('board.modal.copied') : t('board.modal.copyFailed'), undefined, 1600)
    })
  }

  const changeRequirement = (task: TaskView, requirement: string): void => {
    const value = boardRequirementKey(requirement) ?? ''
    if (value === (boardRequirementKey(task.requirement) ?? '')) return
    void store.patchBoardTask(task.id, buildBoardPatch('requirement', value.slice(0, REQUIREMENT_MAX_CHARS))).then(result => {
      if (result.ok) refreshDrawer(task.id)
    })
  }

  /**
   * 人专用依赖编辑（补/删边）：写入后只影响下一次派发，不打断当前会话；
   * 成功给 5 秒撤销（用同一 CAS 路由写回旧数组）。
   */
  const changeDependencies = async (target: TaskView, dependsOn: string[], reason?: string): Promise<{ ok: boolean; message?: string }> => {
    const before = target.dependsOn ?? []
    const result = await store.setTaskDependencies(target.id, dependsOn, reason === undefined ? {} : { reason })
    if (!result.ok) return { ok: false, message: result.failure.message }
    refreshDrawer(target.id)
    showGateToast(t('board.modal.depsEditSaved'), () => {
      void store.setTaskDependencies(target.id, before).then(undo => {
        if (!undo.ok) return
        showGateToast(t('board.modal.depsEditUndone'))
        refreshDrawer(target.id)
      })
    })
    return { ok: true }
  }

  /**
   * 行内改依赖档位：即时写盘，不弹确认框。
   * 失败只 toast（含旧 Host 路由缺失），成功也 toast 一行动作文案。
   */
  const changeDependencyMode = async (
    taskId: string,
    dependencyId: string,
    mode: 'done' | 'report',
  ): Promise<{ ok: boolean; message?: string }> => {
    const result = await store.setDependencyUnlock(taskId, dependencyId, mode)
    if (!result.ok) {
      const message = result.failure.code === 'route_missing'
        ? t('board.gate.errorOldHost')
        : result.failure.code === 'conflict'
          ? t('board.gate.errorConflict')
          : (result.failure.message !== '' ? result.failure.message : t('board.gate.error'))
      showGateToast(message)
      return { ok: false, message }
    }
    showGateToast(t(mode === 'report' ? 'board.card.depModeChangedReport' : 'board.card.depModeChangedDone'))
    return { ok: true }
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

  // ------------------------------------------------------------ 待验收卡：轮次切换 / 文本定位 / 图标继续派发
  const roundsOfTask = (task: TaskView): TaskRoundSummaryView[] =>
    Array.isArray(task.rounds) ? task.rounds : []
  const currentRoundOfTask = (task: TaskView): number => taskRoundOf(task)
  const viewRoundOfTask = (task: TaskView): number => {
    const current = currentRoundOfTask(task)
    const picked = roundViews[task.id]
    return typeof picked === 'number' && Number.isFinite(picked)
      ? Math.max(1, Math.min(Math.trunc(picked), current))
      : current
  }
  const setRoundViewOf = (task: TaskView, round: number): void => {
    const current = currentRoundOfTask(task)
    if (round === current) {
      setRoundViews(prev => {
        if (!(task.id in prev)) return prev
        const next = { ...prev }
        delete next[task.id]
        return next
      })
      return
    }
    setRoundViews(prev => ({ ...prev, [task.id]: round }))
  }
  const changeRound = (task: TaskView, delta: number): void => {
    const current = currentRoundOfTask(task)
    const next = Math.max(1, Math.min(current, viewRoundOfTask(task) + delta))
    if (next !== viewRoundOfTask(task)) setRoundViewOf(task, next)
  }
  const locateRound = (task: TaskView, round: number): void => {
    const summary = roundsOfTask(task).find(item => item.round === round)
    void locateRoundReport({
      round,
      ...(task.title === undefined ? {} : { title: task.title }),
      ...(summary?.anchor === undefined ? {} : { anchor: summary.anchor }),
      ...(summary?.fallbackAnchor === undefined ? {} : { fallbackAnchor: summary.fallbackAnchor }),
      showConversation: showConversation ?? closeBoard,
    })
  }
  const patchContinueDraft = (taskId: string, patch: Partial<ContinueDraft>): void => {
    setContinueDrafts(current => {
      const base: ContinueDraft = current[taskId] ?? { open: false, text: '', confirmEmpty: false, submitting: false }
      return { ...current, [taskId]: { ...base, ...patch } }
    })
  }
  const openContinueDraft = (task: TaskView): void => {
    if (task.status !== 'review') return
    const nextRound = currentRoundOfTask(task) + 1
    if (task.pendingContinue === true) {
      showGateToast(t('board.continue.pendingToast', { round: String(nextRound) }))
      return
    }
    const existing = continueDraftsRef.current[task.id]
    if (existing?.open === true) return
    patchContinueDraft(task.id, {
      open: true,
      confirmEmpty: false,
      submitting: false,
      ...(existing === undefined ? { text: '' } : {}),
    })
  }
  const closeContinueDraft = (taskId: string, toast?: string): void => {
    patchContinueDraft(taskId, { open: false, confirmEmpty: false, submitting: false })
    if (toast !== undefined) showGateToast(toast)
  }
  const submitContinueDraft = async (task: TaskView, confirmedEmpty: boolean): Promise<void> => {
    const draft = continueDraftsRef.current[task.id]
    if (draft === undefined || draft.submitting) return
    const text = draft.text
    if (text.trim() === '' && !confirmedEmpty) {
      patchContinueDraft(task.id, { confirmEmpty: true })
      return
    }
    patchContinueDraft(task.id, { submitting: true })
    const result = await store.continueTask(task.id, text.trim() === '' ? undefined : text)
    if (!boardMountedRef.current) return
    if (result.ok) {
      patchContinueDraft(task.id, { open: false, text: '', confirmEmpty: false, submitting: false })
      showGateToast(t('board.continue.pendingToast', { round: String(currentRoundOfTask(task) + 1) }))
    } else {
      patchContinueDraft(task.id, { submitting: false })
      showGateToast(result.failure.message)
    }
  }
  const updateContinueText = (taskId: string, text: string): void => {
    patchContinueDraft(taskId, { text, confirmEmpty: false })
  }

  const patchCommentDraft = (taskId: string, patch: Partial<CommentDraft>): void => {
    setCommentDrafts(current => {
      const base: CommentDraft = current[taskId] ?? { open: false, text: '', submitting: false }
      return { ...current, [taskId]: { ...base, ...patch } }
    })
  }
  const openCommentDraft = (task: TaskView): void => {
    const existing = commentDraftsRef.current[task.id]
    if (existing?.open === true) return
    patchCommentDraft(task.id, {
      open: true,
      submitting: false,
      ...(existing === undefined ? { text: '' } : {}),
    })
  }
  const closeCommentDraft = (taskId: string, toast?: string): void => {
    patchCommentDraft(taskId, { open: false, submitting: false })
    if (toast !== undefined) showGateToast(toast)
  }
  const updateCommentText = (taskId: string, text: string): void => {
    patchCommentDraft(taskId, { text })
  }
  const commentTask = async (task: TaskView, text: string): Promise<{ ok: boolean; notified?: boolean; message?: string }> => {
    const result = await store.commentTask(task.id, text)
    if (!result.ok) return { ok: false, message: result.failure.message }
    refreshDrawer(task.id)
    return { ok: true, notified: result.data.notified, ...(result.data.message === undefined ? {} : { message: result.data.message }) }
  }
  const submitCommentDraft = async (task: TaskView): Promise<void> => {
    const draft = commentDraftsRef.current[task.id]
    if (draft === undefined || draft.submitting || draft.text.trim() === '') return
    patchCommentDraft(task.id, { submitting: true })
    const result = await commentTask(task, draft.text)
    if (!boardMountedRef.current) return
    if (result.ok) {
      patchCommentDraft(task.id, { open: false, text: '', submitting: false })
      showGateToast(result.notified === true ? t('board.comment.saved') : t('board.comment.savedNotNotified'))
    } else {
      patchCommentDraft(task.id, { submitting: false })
      showGateToast(result.message ?? t('board.comment.failed'))
    }
  }

  return (
    <div
      className="dshc-board dshc-root"
      ref={boardRef}
      data-density={density}
      aria-label={t('board.title')}
      onMouseLeave={() => { hoverClearRef.current?.clearNow() }}
    >
      <style>{STYLES}</style>

      {/* v0.5.42：视图切换不再独占顶部一行，移入下面筛选/搜索行的最右侧；回收站视图共用同一行，
          只保留右侧切换（筛选/搜索/密度是看板视图的控件）。 */}
      <BoardFilterBar
        tab={tab}
        onTabChange={setTab}
        boardCount={BOARD_COLUMNS.reduce((sum, column) => sum + grouped[column.id].length, 0)}
        trashTotal={trashCount(state)}
        filter={filter}
        open={filterOpen}
        onToggle={toggleFilterOpen}
        onChange={changeFilter}
        onClear={clearFilter}
        workspaces={workspaceOptions}
        sessionOptions={sessionFilterOptions}
        requirementOptions={requirementFilterOptions}
        hiddenColumns={hidden}
        onToggleHidden={toggleHidden}
        onRestoreHidden={restoreHidden}
        density={density}
        onDensityChange={changeDensity}
        canShowAllSessions={showForeignToggle}
        t={t}
      />

      {tab === 'board' ? (
        <div className="dshc-board-columns-wrap" ref={boardWrapRef}>
          <div
            className="dshc-board-columns"
            data-resizing={resizingColumns ? 'true' : 'false'}
            style={{ gridTemplateColumns: visibleFr.map(fr => `minmax(${String(BOARD_COLUMN_MIN_PX)}px, ${String(fr)}fr)`).join(' ') }}
          >
          {visibleColumns.map((column, columnIndex) => {
            const columnForeign = column.id === 'running' ? foreignCards : NO_FOREIGN_CARDS
            return (
            <section
              key={column.id}
              className="dshc-board-column"
              data-column={column.id}
              data-focus={focusedColumn === column.id ? 'true' : 'false'}
            >
              <header className="dshc-board-column-head">
                <span className="dshc-board-column-title">{t(column.labelKey)}</span>
                <span className="dshc-board-column-head-end">
                  <span className="dshc-board-count">{grouped[column.id].length + columnForeign.length}</span>
                  <button
                    type="button"
                    className="dshc-board-column-hide"
                    aria-label={t('board.columns.hide', { name: t(column.labelKey) })}
                    title={t('board.columns.hide', { name: t(column.labelKey) })}
                    onClick={() => { toggleHidden(column.id) }}
                  >
                    <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
                      <path d="M6 6l12 12" />
                      <path d="M18 6L6 18" />
                    </svg>
                  </button>
                </span>
              </header>
              <div className="dshc-board-column-body" id={`dshc-board-column-body-${column.id}`}>
                {grouped[column.id].length === 0 && columnForeign.length === 0 ? (
                  <div className="dshc-board-column-empty">{t(filterActive ? 'board.filter.empty' : 'board.column.empty')}</div>
                ) : null}
                {grouped[column.id].map(task => {
                  const requirement = boardRequirementKey(task.requirement)
                  const requirementText = requirement ?? t('board.card.noRequirement')
                  const workspace = (task.workspaceId ?? '') === ''
                    ? t('board.card.unsetWorkspace')
                    : workspaceName(task.workspaceId, task.workspaceName)
                  const workspaceToneValue = workspaceTone(task.workspaceId)
                  // 待验收卡：本地显示轮次（缺省 = 当前最新轮）；其它列保持原样。
                  const isReviewColumn = column.id === 'review'
                  const roundSummaries = isReviewColumn ? roundsOfTask(task) : []
                  const hasRoundSwitch = isReviewColumn && roundSummaries.length > 0
                  const currentRoundNumber = currentRoundOfTask(task)
                  const viewRound = isReviewColumn ? viewRoundOfTask(task) : currentRoundNumber
                  const roundView = hasRoundSwitch ? roundSummaries.find(item => item.round === viewRound) : undefined
                  const viewingHistory = isReviewColumn && viewRound !== currentRoundNumber
                  const continueDraft = isReviewColumn ? continueDrafts[task.id] : undefined
                  const continueOpen = continueDraft?.open === true
                  const commentDraft = commentDrafts[task.id]
                  const commentOpen = commentDraft?.open === true
                  const sessionId = roundView?.sessionId ?? (viewingHistory ? undefined : task.primarySessionId)
                  const isPrimarySession = sessionId !== undefined && sessionId === task.primarySessionId
                  const sessionTitle = sessionId === undefined || sessionId === ''
                    ? ''
                    : ((isPrimarySession ? task.primarySessionTitle?.trim() : '')
                      || sessionIndex.titles.get(sessionId)?.trim()
                      || roundView?.sessionTitle?.trim()
                      || '')
                  const sessionTitleLoading = !viewingHistory && sessionId !== undefined && sessionId !== ''
                    && sessionTitle === '' && task.primarySessionTitleState !== 'missing'
                  // 兜底窗口内显示「标题加载中」；超时仍无标题则退回短 id（避免永远占位）。
                  const sessionTitlePending = sessionTitleLoading && !titleGraceOver.has(sessionId ?? '')
                  const sessionName = sessionId === undefined || sessionId === ''
                    ? t('board.card.noSession')
                    : sessionTitle !== ''
                      ? sessionTitle
                      : sessionTitlePending
                        ? t('board.card.sessionTitlePending')
                        : `#${sessionId.slice(-4)}`
                  const sessionGroupSize = sessionId === undefined || sessionId === '' ? 0 : sessionIndex.bySession.get(sessionId)?.length ?? 0
                  const requirementGroupSize = requirement === undefined ? 0 : requirementCounts.get(requirement) ?? 0
                  const workspaceCardCount = workspaceCounts.get(task.workspaceId ?? '') ?? 0
                  // 与筛选器同一份状态：点字段=设为该值，再点=取消；空值归入「未设置」分组。
                  const requirementFilterValue = requirement ?? BOARD_FILTER_UNSET
                  const sessionFilterValue = sessionId === undefined || sessionId === '' ? BOARD_FILTER_UNSET : sessionId
                  const requirementFilterActive = filter.requirement === requirementFilterValue
                  const sessionFilterActive = filter.sessionId === sessionFilterValue
                  const workspaceFilterActive = (task.workspaceId ?? '') !== ''
                    && filter.workspaceIds.includes(task.workspaceId ?? '')
                  const reqMatch = activeRequirementChain?.has(task.id) === true
                  const sessionMatch = activeSessionChain?.has(task.id) === true
                  const related = relatedTaskIds?.has(task.id) === true
                  const dimmed = hasHighlight && !related
                  const isAnchor = activeTaskId === task.id
                  const requirementTitle = requirement === undefined
                    ? t('board.card.noRequirement')
                    : requirementGroupSize > 1
                      ? t('board.card.requirementGroupHint', { name: requirement, n: requirementGroupSize })
                      : t('board.card.requirementNameHint', { name: requirement })
                  const sessionRowTitle = sessionId === undefined || sessionId === ''
                    ? t('board.card.noSession')
                    : sessionTitleLoading
                      ? t('board.card.sessionTitlePendingHint', { id: sessionId })
                      : isPrimarySession && task.primarySessionTitleState === 'missing'
                        ? t('board.card.sessionMissingHint', { name: sessionName, id: sessionId })
                        : sessionGroupSize > 1
                          ? t('board.card.sessionGroupHint', { name: sessionName, n: sessionGroupSize, id: sessionId })
                          : t('board.card.sessionNameHint', { name: sessionName, id: sessionId })
                  const workspaceTitle = t('board.card.workspaceCountHint', { name: workspace, n: workspaceCardCount })
                  // 有效密度：单卡覆盖优先；顶部全局切换会把覆盖清空，所以这里始终是最终形态。
                  const cardDensity = boardCardDensity(density, overrides, task.id)
                  const compact = cardDensity === 'compact'
                  // C 进度徽章：只有详细卡 + running/blocked + 有效 Timeline 摘要才出现；其余状态完全不渲染。
                  const workTimeline = workTimelineForCard(task, { compact })
                  const densityTarget: BoardDensity = compact ? 'detailed' : 'compact'
                  const densityToggleLabel = compact ? t('board.density.cardToDetailed') : t('board.density.cardToCompact')
                  // 工作区 chip 两种密度共用：详细卡里是身份行第一行，紧凑卡里是第二行。
                  const workspaceChip = (
                    <button
                      type="button"
                      className="dshc-ws-chip"
                      data-tone={workspaceToneValue === undefined ? 'unknown' : String(workspaceToneValue)}
                      data-filter-field="workspace"
                      data-filter-active={workspaceFilterActive ? 'true' : 'false'}
                      aria-pressed={workspaceFilterActive}
                      disabled={(task.workspaceId ?? '') === ''}
                      onClick={event => {
                        // 字段点击只改筛选，绝不冒泡成「打开详情」。
                        event.stopPropagation()
                        toggleCardFilter('workspaceId', task.workspaceId ?? '')
                      }}
                    >
                      <span className="dshc-board-card-identity-icon" data-icon="workspace"><BoardIdentityIcon name="workspace" /></span>
                      <span className="dshc-board-card-identity-text">{workspace}</span>
                    </button>
                  )
                  const priorityText = t(priorityLabelKey(task.priority))
                  const roundText = formatRound(t, task.round)
                  // v0.5.38：round=1 也不再默认隐藏（与第 2/3 轮同一位置显示「第 1 轮」）。
                  // 仅保留两条旧规则：没有有效轮次（旧记录/缺失）不显示「第 — 轮」；待验收的 round-switch 卡片仍由轮次控件展示。
                  const hasRoundNumber = roundNumber(task.round) !== '—'
                  // 第 7 轮：待验收卡脚注 = 最后一轮开始 → 结束 · 时长；旧 Host 无字段时回退旧版单时间。
                  // 看历史轮时脚注也换成该轮时间窗（仅显示，不改任务）。
                  const viewedRoundStart = viewingHistory ? roundView?.startedAt : (task.roundStartedAt ?? roundView?.startedAt)
                  const viewedRoundEnd = viewingHistory ? roundView?.endedAt : (task.roundEndedAt ?? roundView?.endedAt)
                  const roundTimeText = isReviewColumn ? formatRoundWindow(viewedRoundStart, viewedRoundEnd, { todayLabel: t('board.time.today') }) : ''
                  // v0.5.36：运行态（queued/running/blocked）显示当前轮开始时间（Host 投影的 roundStartedAt）；
                  // 待验收仍显示该轮起止 + 时长；其它状态保持 createdAt 旧语义。
                  const activeRoundStart = isReviewColumn ? undefined : activeRoundStartOfCard(task)
                  const activeRoundTime = activeRoundStart === undefined ? '' : formatBoardTime(activeRoundStart, { todayLabel: t('board.time.today') })
                  const cardTime = roundTimeText !== '' ? roundTimeText : activeRoundTime !== '' ? activeRoundTime : formatBoardTime(task.createdAt ?? task.lastActivityAt ?? task.updatedAt, { todayLabel: t('board.time.today') })
                  const hasRoundTime = roundTimeText !== ''
                  // 轮次时间在「→」后拆成两段非断行文本：窄列优先在这里换行，不把「· 时长」单独丢到下一行。
                  const roundArrowAt = hasRoundTime ? cardTime.indexOf(' → ') : -1
                  const roundTimeFirst = roundArrowAt >= 0 ? cardTime.slice(0, roundArrowAt + 2) : ''
                  const roundTimeSecond = roundArrowAt >= 0 ? cardTime.slice(roundArrowAt + 3) : ''
                  // 只有当前轮的运行数据才显示：计时/步数进顶行右侧角标组，activity 仍进卡片主体；旧轮 runtime 不冒充本轮。
                  const showsRun = task.status === 'running' && task.runtime !== undefined && task.runtime.round === taskRoundOf(task)
                  // v0.5.27：会话上下文占比对所有列生效（待派发/运行中/受阻/待验收/已验收）。
                  // 运行中卡优先用同事件更新的 runtime（缺失时回退 Host 的 sessionContext）；
                  // 其它状态用 Host 从 contextPressure 投影派生的 sessionContext（旧 Host 无该字段 → 不显示）。
                  const runtimeContext: ContextUsageView | undefined = showsRun && task.runtime !== undefined
                    ? { pct: task.runtime.contextPct, usedTokens: task.runtime.contextUsedTokens, windowTokens: task.runtime.contextWindowTokens }
                    : undefined
                  const sessionContextView: ContextUsageView | undefined = task.sessionContext === undefined
                    ? undefined
                    : { pct: task.sessionContext.pct, usedTokens: task.sessionContext.usedTokens, windowTokens: task.sessionContext.windowTokens }
                  const contextUsage: ContextUsageView | undefined = runtimeContext !== undefined && runtimeContext.pct !== undefined
                    ? runtimeContext
                    : sessionContextView ?? runtimeContext
                  // 只给当前主会话显示；待验收看历史轮（sessionId 非主会话）时不把当前会话的占比冒充历史轮。
                  const showsContext = isPrimarySession && (sessionId ?? '') !== '' && contextUsage !== undefined
                  // 未读标识只属于待验收列：本次进入 review 后还没打开过详情。
                  const unread = column.id === 'review' && isReviewTaskUnread(task, readState[task.id])
                  const reportPending = isReportPendingTask(task)
                  const recovering = isAutoContinueRecoveringTask(task)
                  // C 方案（待验收专属）：标题下指标带结论徽章 + 底部结论关键词（≤5 个全部直列；旧记录无字段 → 不显示）。
                  // 待报卡已有既有「待报」徽标：conclusionVerdictOf 返回 undefined，不再显示「待整理」角标（第 4 轮去重）。
                  const historyVerdict = viewingHistory && roundView !== undefined
                    ? conclusionVerdictOf({
                        acceptanceCount: roundView.acceptanceTotal ?? 0,
                        evidenceInsufficientCount: Math.max(0, (roundView.acceptanceTotal ?? 0) - (roundView.acceptanceEvidence ?? 0)),
                      })
                    : undefined
                  const conclusion = isReviewColumn ? (viewingHistory ? historyVerdict : conclusionVerdictOf(task)) : undefined
                  const capabilityBadge = boardCapabilityBadge(task)
                  const conclusionTags = isReviewColumn
                    ? (viewingHistory ? conclusionTagsOf({ conclusionTags: roundView?.conclusionTags ?? [] }) : conclusionTagsOf(task))
                    : []
                  const historyKeywordHint = viewingHistory && conclusionTags.length === 0
                    ? (roundView?.hasReport === false ? 'missing' : 'legacy')
                    : undefined
                  const cardBadges: ReactNode[] = []
                  // 回合已结束、报告尚未整理：待验收里最优先的动作提示（先于未读/待确认）。
                  if (reportPending) cardBadges.push(<span key="report" className="dshc-board-badge" data-tone="report" title={t('board.card.pendingReportHint')}>{t('board.card.pendingReport')}</span>)
                  if (recovering) cardBadges.push(<span key="recovering" className="dshc-board-badge" data-tone="recovering" title={t('board.card.recoveringHint')}>{t('board.card.recovering')}</span>)
                  if (unread) cardBadges.push(<span key="unread" className="dshc-board-badge" data-tone="unread" title={t('board.card.unreadHint')}>{t('board.card.unread')}</span>)
                  if (hasPendingDispatch(task, pendingTaskIds)) cardBadges.push(<span key="pending" className="dshc-board-badge" data-tone="pending">{t('board.card.pendingConfirm')}</span>)
                  if (task.pendingContinue === true) cardBadges.push(<span key="continue" className="dshc-board-badge" data-tone="continue">{t('board.card.continueDispatch')}</span>)
                  // 状态机仍保留 queued（排队中），但它并入「运行中」列：用徽标区分，不另开列。
                  if (task.status === 'queued') cardBadges.push(<span key="queued" className="dshc-board-badge" data-tone="queued">{t('board.card.queued')}</span>)
                  // 分类标签只在「显示全部对话」开启时出现（默认外观保持不变）。
                  const ownerTag = filter.showAllSessions
                    ? <span key="owner" className="dshc-board-badge" data-tone="commander">{t('board.card.commanderTag')}</span>
                    : null
                  const flagCount = cardBadges.length + (ownerTag === null ? 0 : 1)
                  return (
                  <article
                    key={task.id}
                    className="dshc-board-card"
                    data-task-id={task.id}
                    // 工作区色轨与顶行淡底的唯一来源：与工作区 chip 共用同一份 tone 分配，
                    // 同一工作区跨状态 / 泳道 / 刷新恒定；未知工作区不写该属性（保持原外观）。
                    data-workspace-tone={workspaceToneValue === undefined ? undefined : String(workspaceToneValue)}
                    data-density={cardDensity}
                    data-status={task.status ?? ''}
                    data-unread={unread ? 'true' : 'false'}
                    data-report-pending={reportPending ? 'true' : 'false'}
                    data-recovering={recovering ? 'true' : 'false'}
                    data-pending-dispatch={hasPendingDispatch(task, pendingTaskIds) ? 'true' : 'false'}
                    data-req-match={reqMatch ? 'true' : 'false'}
                    data-session-match={sessionMatch ? 'true' : 'false'}
                    data-overlap={reqMatch && sessionMatch ? 'true' : 'false'}
                    data-card-dim={dimmed ? 'true' : 'false'}
                    data-anchor={isAnchor ? 'true' : 'false'}
                    data-round-view={isReviewColumn ? viewRound : undefined}
                    data-current-round={isReviewColumn ? currentRoundNumber : undefined}
                    data-viewing-history={viewingHistory ? 'true' : 'false'}
                    data-continue-open={continueOpen ? 'true' : undefined}
                    data-comment-open={commentOpen ? 'true' : undefined}
                    tabIndex={0}
                    role="button"
                    aria-label={task.title ?? task.id}
                    onClick={() => { openDrawer(task.id) }}
                    onMouseEnter={() => {
                      hoverClearRef.current?.enter()
                      setHoveredTaskId(task.id)
                    }}
                    onMouseLeave={() => { hoverClearRef.current?.leave() }}
                    onFocus={() => {
                      hoverClearRef.current?.enter()
                      setHoveredTaskId(task.id)
                    }}
                    onBlur={event => {
                      const next = event.relatedTarget
                      if (next instanceof Node && event.currentTarget.contains(next)) return
                      hoverClearRef.current?.dispose()
                      setHoveredTaskId(current => (current === task.id ? null : current))
                    }}
                    onKeyDown={event => {
                      // 卡片内图标按钮自己处理键盘；否则 Enter/Space 会先冒泡成「打开详情」。
                      if (event.target !== event.currentTarget) return
                      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDrawer(task.id) }
                    }}
                  >
                    {/* 顶行两种密度共用：工作区 chip + 状态徽标，紧凑态也不再丢徽标、不再让位给密度按钮。 */}
                    <div className="dshc-board-card-top">
                      <div className="dshc-board-card-top-workspace" title={workspaceTitle}>{workspaceChip}</div>
                      {ownerTag === null && cardBadges.length === 0 ? null : (
                        <span className="dshc-board-card-flags" data-flag-count={flagCount}>
                          {ownerTag}
                          {cardBadges}
                        </span>
                      )}
                    </div>
                    <div className="dshc-board-card-head">
                      <button
                        type="button"
                        className="dshc-board-card-title"
                        title={compact ? (task.title ?? task.id) : t('board.card.titleCopyHint')}
                        onClick={event => {
                          // 标题点击只复制引用，绝不冒泡成「打开详情」。
                          event.stopPropagation()
                          copyTaskReference(task)
                        }}
                      ><BoardKeywordText text={task.title ?? task.id} keyword={filter.keyword} /></button>
                      {/* 密度按钮挂标题行右端：同一节点、同一坐标，与顶行状态徽标共用 13px 右对齐线。 */}
                      <BoardCardDensityToggle
                        target={densityTarget}
                        label={densityToggleLabel}
                        onClick={() => { toggleCardDensity(task.id) }}
                      />
                    </div>
                    {/* 指标胶囊行两种密度共用：时间 / 步数 / tokens / 上下文 / 智能体 / 能力 / 优先级 / 待验收结论。 */}
                    <BoardCardMetrics
                      runtime={showsRun ? task.runtime as TaskRuntimeView : undefined}
                      showsRun={showsRun}
                      contextUsage={contextUsage}
                      showsContext={showsContext}
                      members={isPrimarySession ? task.sessionMembers : undefined}
                      capability={capabilityBadge}
                      priority={task.priority}
                      priorityText={priorityText}
                      verdict={conclusion}
                      onVerdictClick={() => { openDrawer(task.id) }}
                      t={t}
                    />
                    {compact ? null : (
                    <>
                    <div className="dshc-board-card-identity">
                      <div className="dshc-board-card-identity-row" data-kind="requirement" title={requirementTitle}>
                        <span className="dshc-board-card-identity-icon" data-icon="requirement" role="img" aria-label={t('board.card.requirement')}><BoardIdentityIcon name="requirement" /></span>
                        <button
                          type="button"
                          className="dshc-board-card-field"
                          data-filter-field="requirement"
                          data-filter-active={requirementFilterActive ? 'true' : 'false'}
                          aria-pressed={requirementFilterActive}
                          onClick={event => {
                            event.stopPropagation()
                            toggleCardFilter('requirement', requirementFilterValue)
                          }}
                        >
                          <span className="dshc-board-card-identity-text" data-empty={requirement === undefined ? 'true' : 'false'}><BoardKeywordText text={requirementText} keyword={filter.keyword} /></span>
                        </button>
                      </div>
                      <div className="dshc-board-card-identity-row" data-kind="session" title={sessionRowTitle}>
                        <span className="dshc-board-card-identity-icon" data-icon="session" role="img" aria-label={t('board.card.session')}><BoardIdentityIcon name="session" /></span>
                        <button
                          type="button"
                          className="dshc-board-card-field"
                          data-filter-field="session"
                          data-filter-active={sessionFilterActive ? 'true' : 'false'}
                          aria-pressed={sessionFilterActive}
                          onClick={event => {
                            event.stopPropagation()
                            toggleCardFilter('sessionId', sessionFilterValue)
                          }}
                        >
                          <span
                            className="dshc-board-card-identity-text"
                            data-empty={sessionId === undefined || sessionId === '' ? 'true' : 'false'}
                            data-session-title-state={sessionTitlePending ? 'pending' : isPrimarySession && task.primarySessionTitleState === 'missing' ? 'missing' : 'ready'}
                          ><BoardKeywordText text={sessionName} keyword={filter.keyword} /></span>
                          {sessionMatch && sessionGroupSize > 1 ? <em className="dshc-board-card-identity-count">{t('board.card.sessionCountShort', { n: sessionGroupSize })}</em> : null}
                        </button>
                      </div>
                    </div>
                    {hasRoundSwitch || viewingHistory || conclusionTags.length > 0 || historyKeywordHint !== undefined ? (
                      <div className="dshc-review-panel" data-role="review-panel">
                        {hasRoundSwitch ? (
                          <div className="dshc-round-well" data-role="round-well">
                            <span className="dshc-round-well-label">{t('board.round.label')}</span>
                            <span
                              className="dshc-round-switch"
                              data-role="round-switch"
                              data-view-round={viewRound}
                              data-current-round={currentRoundNumber}
                            >
                              <button
                                type="button"
                                className="dshc-round-step"
                                data-action="round-prev"
                                aria-label={t('board.round.prev')}
                                title={t('board.round.prev')}
                                disabled={viewRound <= 1}
                                onClick={event => { event.stopPropagation(); changeRound(task, -1) }}
                              >
                                <svg viewBox="0 0 24 24" width={10} height={10} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false"><path d="m14.5 5.5-6.5 6.5 6.5 6.5" /></svg>
                              </button>
                              <button
                                type="button"
                                className="dshc-round-label"
                                data-action="round-locate"
                                data-viewing={viewingHistory ? 'true' : 'false'}
                                title={t('board.round.locateTitle', { round: String(viewRound) })}
                                aria-label={t('board.round.locateAria', { round: String(viewRound) })}
                                onClick={event => { event.stopPropagation(); locateRound(task, viewRound) }}
                              >{formatRound(t, viewRound)}</button>
                              <button
                                type="button"
                                className="dshc-round-step"
                                data-action="round-next"
                                aria-label={t('board.round.next')}
                                title={t('board.round.next')}
                                disabled={viewRound >= currentRoundNumber}
                                onClick={event => { event.stopPropagation(); changeRound(task, 1) }}
                              >
                                <svg viewBox="0 0 24 24" width={10} height={10} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false"><path d="m9.5 5.5 6.5 6.5-6.5 6.5" /></svg>
                              </button>
                            </span>
                            <span className="dshc-round-state" data-history={viewingHistory ? 'true' : 'false'}>
                              {t(viewingHistory ? 'board.round.stateHistory' : 'board.round.stateCurrent')}
                            </span>
                          </div>
                        ) : null}
                        {viewingHistory ? (
                          <div className="dshc-round-hint" data-role="round-history-hint">
                            <span className="dshc-round-hint-dot" aria-hidden />
                            <span className="dshc-round-hint-text">{t('board.round.history', { round: String(viewRound), current: String(currentRoundNumber) })}</span>
                            <button
                              type="button"
                              className="dshc-round-hint-back"
                              data-action="round-current"
                              onClick={event => { event.stopPropagation(); setRoundViewOf(task, currentRoundNumber) }}
                            >{t('board.round.backCurrent')}</button>
                          </div>
                        ) : null}
                        {conclusionTags.length === 0 ? null : (
                          <div
                            className="dshc-concl-kw dshc-concl-kw--board"
                            role="group"
                            aria-label={t('board.conclusion.groupAria', { count: String(conclusionTags.length) })}
                          >
                            {conclusionTags.map((tag, index) => {
                              const toneLabel = t(`board.conclusion.tone.${tag.tone}`)
                              return (
                                <button
                                  key={`${task.id}:concl:${String(index)}`}
                                  type="button"
                                  className="dshc-concl-kw-chip"
                                  data-tone={tag.tone}
                                  aria-label={t('board.conclusion.tagAria', { text: tag.text, tone: toneLabel })}
                                  onClick={event => {
                                    // 关键词点击只打开详情并定位该词；不冒泡成普通整卡点击。
                                    // 第 5 轮：关键词不再有 hover/focus tooltip；第 6 轮角标也没有；仍是原生 button，键盘可达。
                                    event.stopPropagation()
                                    openDrawer(task.id, tag.text)
                                  }}
                                >
                                  <ConclusionToneIcon tone={tag.tone} />
                                  <span className="dshc-concl-kw-text">{tag.text}</span>
                                </button>
                              )
                            })}
                          </div>
                        )}
                        {historyKeywordHint === undefined ? null : (
                          <div
                            className="dshc-round-empty"
                            data-role="round-keyword-empty"
                            data-reason={historyKeywordHint}
                          >
                            {t(historyKeywordHint === 'missing' ? 'board.round.noKeywords.missing' : 'board.round.noKeywords.legacy')}
                          </div>
                        )}
                      </div>
                    ) : null}
                    <BoardDependencyStrip
                      task={task}
                      taskById={taskById}
                      t={t}
                      onChange={changeDependencyMode}
                      onHoverEdge={setHoveredDependencyEdge}
                    />
                    {workTimeline === undefined ? null : (
                      <WorkTimelineBadge
                        taskId={task.id}
                        timeline={workTimeline}
                        t={t}
                        open={workTimelineOpen?.taskId === task.id}
                        onToggle={(anchor) => { toggleWorkTimeline(task.id, anchor) }}
                      />
                    )}
                    {task.block?.reason === undefined && task.block?.code === undefined ? null : (
                      <div className="dshc-board-card-block">
                        {`${t('board.card.blocked')}：${blockDisplayText(task) ?? ''}`}
                      </div>
                    )}
                    {showsRun && (task.runtime as TaskRuntimeView).activity !== undefined ? (
                      <BoardActivity
                        runtime={task.runtime as TaskRuntimeView}
                        activity={(task.runtime as TaskRuntimeView).activity!}
                        connection={state.connection}
                        t={t}
                      />
                    ) : null}
                    {isReviewColumn && task.pendingContinue === true ? (
                      <div className="dshc-board-continue-pending" data-role="continue-pending">
                        <svg viewBox="0 0 24 24" width={11} height={11} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
                          <circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" />
                        </svg>
                        <span>{t('board.continue.pendingRow', { round: String(currentRoundNumber + 1) })}</span>
                      </div>
                    ) : null}
                    <div className="dshc-board-card-foot" data-round-time={hasRoundTime ? 'true' : undefined}>
                      {/* 脚注字段顺序：时间在最前 → 轮次标签。能力数量在 body 指标带（v0.5.46）。 */}
                      <span className="dshc-board-card-run-group">
                        {cardTime === '' ? null : roundArrowAt >= 0 ? (
                          <span className="dshc-board-card-when" data-round-time="true">
                            <span className="dshc-board-card-when-part">{roundTimeFirst}</span>{' '}
                            <span className="dshc-board-card-when-part">{roundTimeSecond}</span>
                          </span>
                        ) : (
                          <span className="dshc-board-card-when" data-round-time={hasRoundTime ? 'true' : undefined}>{cardTime}</span>
                        )}
                      </span>
                      {!hasRoundSwitch && hasRoundNumber ? (
                        <span className="dshc-board-card-identity-status dshc-round-metric" data-kind="round" title={roundText}>{roundText}</span>
                      ) : null}
                    <div className="dshc-board-card-actions" role="group" aria-label={t('board.card.actions')}>
                      {sessionId === undefined || (openSession === undefined && previewSession === undefined) ? null : (
                        <BoardCardAction
                          action="open-session"
                          icon="open"
                          label={t('board.action.previewSession')}
                          onClick={() => {
                            if (sessionId === '') return
                            // 预览当前显示的轮次会话（当前轮 = primarySessionId；历史轮 = 该轮 dispatch 的 session）。
                            const opened = previewSession?.({
                              sessionId,
                              title: sessionName,
                              ...(task.title === undefined ? {} : { subtitle: task.title }),
                            }) ?? false
                            if (!opened) openSession?.(sessionId)
                          }}
                        />
                      )}
                      <BoardCardAction
                        action="comment"
                        icon="comment"
                        label={t('board.comment.actionLabel')}
                        title={t('board.comment.actionLabel')}
                        tip={t('board.comment.actionLabel')}
                        expanded={commentOpen}
                        onClick={() => { openCommentDraft(task) }}
                      />
                      {isReviewColumn ? (
                        <BoardCardAction
                          action="continue"
                          icon="continue"
                          label={t('board.continue.actionLabel')}
                          ariaLabel={t('board.continue.actionAria', { round: String(currentRoundNumber + 1) })}
                          title={t('board.continue.actionTitle', { round: String(currentRoundNumber + 1) })}
                          tip={t('board.continue.actionTitle', { round: String(currentRoundNumber + 1) })}
                          expanded={continueOpen}
                          onClick={() => { openContinueDraft(task) }}
                        />
                      ) : null}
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
                    </div>
                    {continueOpen && continueDraft !== undefined ? (
                      <BoardContinueComposer
                        taskId={task.id}
                        draft={continueDraft}
                        nextRound={currentRoundNumber + 1}
                        sessionName={sessionName}
                        t={t}
                        onChange={text => { updateContinueText(task.id, text) }}
                        onSubmit={confirmedEmpty => { void submitContinueDraft(task, confirmedEmpty) }}
                        onDismissConfirm={() => { patchContinueDraft(task.id, { confirmEmpty: false }) }}
                        onCancel={() => { closeContinueDraft(task.id, t('board.continue.cancelledToast')) }}
                      />
                    ) : null}
                    {commentOpen && commentDraft !== undefined ? (
                      <BoardCommentComposer
                        taskId={task.id}
                        draft={commentDraft}
                        t={t}
                        onChange={text => { updateCommentText(task.id, text) }}
                        onSubmit={() => { void submitCommentDraft(task) }}
                        onCancel={() => { closeCommentDraft(task.id, t('board.comment.cancelledToast')) }}
                      />
                    ) : null}
                    </>
                    )}
                  </article>
                  )
                })}
                {columnForeign.map(card => {
                  const label = foreignWorkspaceLabel(card, state.workspaces, t('board.card.unknownWorkspace'))
                  return (
                    <ForeignSessionCard
                      key={`foreign:${card.sessionId}`}
                      card={card}
                      workspace={label.text}
                      {...(label.title === undefined ? {} : { workspaceTitle: label.title })}
                      t={t}
                      onOpen={() => { openForeignSession(card) }}
                    />
                  )
                })}
              </div>
              {columnIndex < visibleColumns.length - 1 ? (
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
            )
          })}
          </div>
          <DependencyOverlay
            tasks={visibleBoardTasks}
            activeTaskId={activeTaskId}
            wrapRef={boardWrapRef}
            t={t}
            highlightEdgeKey={hoveredDependencyEdge}
            layoutKey={`${columnFr.join(',')}:${hidden.join(',')}:${density}:${String(state.rev)}:${renderedCardIds}`}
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

      {gateToast === null ? null : (
        <div className="dshc-gate-toast" role="status" aria-live="polite">
          <span className="dshc-gate-toast-text">{gateToast.message}</span>
          {gateToast.undo === undefined ? null : (
            <button
              type="button"
              className="dshc-gate-toast-undo"
              title={t('board.gate.undoHint')}
              onClick={() => {
                const undo = gateToast.undo
                setGateToast(null)
                if (gateToastTimer.current !== undefined) { window.clearTimeout(gateToastTimer.current); gateToastTimer.current = undefined }
                undo?.()
              }}
            >{t('board.gate.undo')}</button>
          )}
        </div>
      )}

      {openWorkTimeline === undefined ? null : (
        <WorkTimelinePopover
          timeline={openWorkTimeline.view}
          taskTitle={openWorkTimeline.task.title ?? openWorkTimeline.task.id}
          anchor={openWorkTimeline.anchor}
          t={t}
          onClose={closeWorkTimeline}
        />
      )}

      {drawer === null ? null : (
        <TaskModal
          t={t}
          load={drawer}
          task={drawerTask}
          state={state}
          openSession={openSession}
          onClose={closeDrawer}
          onArchive={archiveTask}
          onCancel={cancelTask}
          onPause={pauseTask}
          onPriority={changePriority}
          onTitle={changeTitle}
          onRequirement={changeRequirement}
          onAccept={acceptTask}
          onRework={reworkTask}
          onComment={commentTask}
          onDependencyMode={changeDependencyMode}
          onSetDependencies={changeDependencies}
          conclusionFocusTag={conclusionFocus}
        />
      )}

      {/* 飞层固定在看板根节点内、列滚动容器外：ghost 不会被列 body 的 overflow 裁掉。 */}
      <div className="dshc-board-flight-layer" ref={flightLayerRef} aria-hidden="true" />
    </div>
  )
}

function trashCount(state: CommanderView): number {
  return archiveCount(state)
}

/**
 * 会话卡的工作区显示名：优先用 cwd 匹配到的已注册工作区名称；否则用 cwd 末段；
 * 都没有时回退「未知工作区」。完整路径只进 hover title。
 */
function foreignWorkspaceLabel(
  card: { cwd?: string },
  workspaces: readonly { id: string; name?: string; path?: string }[],
  unknown: string,
): { text: string; title?: string } {
  const workspaceId = workspaceIdForCwd(card.cwd, workspaces)
  if (workspaceId !== undefined) {
    const workspace = workspaces.find(item => item.id === workspaceId)
    const name = (workspace?.name ?? '').trim()
    if (name !== '') {
      const path = workspace?.path
      return { text: name, ...(typeof path === 'string' && path !== '' ? { title: path } : {}) }
    }
  }
  const cwd = card.cwd ?? ''
  if (cwd !== '') {
    const base = cwd.replace(/[\\/]+$/u, '').split(/[\\/]/u).filter(Boolean).pop()
    return { text: base ?? cwd, title: cwd }
  }
  return { text: unknown }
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
