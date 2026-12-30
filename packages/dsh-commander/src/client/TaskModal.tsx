/**
 * 任务明细 · 居中双列弹窗（2026-12-06 第 2 轮定稿）。
 *
 * 唯一设计依据是 `prototype/task-detail/`：左侧只保留当前轮的概览/依赖/工作区
 * 与会话/验收/材料，右侧是可按轮次筛选、按轮次分组、整卡点击展开的 timeline。
 * 这里只做显示与命令：数据全部来自 `GET /commander/tasks/:id` 与看板快照，
 * 状态写入仍走 BoardPage 传入的既有 action。
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import type { CommanderView } from './store'
import type { ConclusionTagView, ReportMaterialView, TaskDetailView, TaskTimelineView, TaskView, TaskDependencyEdgeView } from './types'
import {
  acceptanceSummary, buildTaskRounds, canArchiveTask, canCancelTask, canPauseTask, formatClockTime,
  hasPendingDispatch, priorityLabelKey, statusLabelKey, waitingFor, dependencyEdgesOf, dependencyStateKey,
  edgeWaitsNextRound, isStartedTaskStatus,
  boardRequirementKey, boardRequirementOptions, DEPENDS_ON_MAX, REQUIREMENT_MAX_CHARS, workspaceDisplayName,
} from './board'
import type { TaskRoundView } from './board'
import { formatRound } from './locales'
import { ConclusionToneIcon } from './ConclusionToneIcon'
import { formatRelativeActivity, isUnnamedSession, sessionDisplayTitle, shortSessionId } from './session-display'
import { MaterialLightbox, MaterialPreviewDialog, isPreviewableImage, openMaterialHtml, openMaterialLink, copyMaterialText } from './Materials'
import { DependencyModeSwitch } from './BoardDependencies'
import { previewRendererFor } from './material-preview'
import {
  currentRoundSessions as pickCurrentRoundSessions, currentRoundWorkspaceId, filterTimeline, groupTimeBounds, groupTimeline,
  timelineActorOf, timelineRiskOf, timelineRoundCounts, visibleTimelineGroups, type TimelineActor,
} from './task-timeline'

type Translate = (key: string, vars?: Record<string, string | number>) => string

/** Detail load state kept by BoardPage (same shape the old drawer used). */
export type TaskDetailLoad =
  | { phase: 'loading'; taskId: string }
  | { phase: 'ready'; taskId: string; detail: TaskDetailView }
  | { phase: 'error'; taskId: string; message: string }

/** Props handed to the modal by BoardPage. */
export interface TaskModalProps {
  t: Translate
  load: TaskDetailLoad
  task: TaskView | undefined
  state: CommanderView
  openSession: ((sessionId: string) => void) | undefined
  onClose: () => void
  onArchive: (task: TaskView) => void
  onCancel: (task: TaskView) => void
  onPause: (task: TaskView) => void
  onPriority: (task: TaskView, priority: string) => void
  onTitle: (task: TaskView, title: string) => void
  onRequirement: (task: TaskView, requirement: string) => void
  onAccept: (task: TaskView, note?: string) => void
  onRework: (task: TaskView, comment: string) => void
  onComment: (task: TaskView, text: string) => Promise<{ ok: boolean; notified?: boolean; message?: string }>
  /** 行内改一条依赖边的档位（卡片与抽屉共用；失败只 toast，不弹确认框）。 */
  onDependencyMode?: (taskId: string, dependencyId: string, mode: 'done' | 'report') => Promise<{ ok: boolean; message?: string }>
  /** 人专用依赖编辑器保存（全量替换；开工后也可用）。缺省时抽屉只读。 */
  onSetDependencies?: (task: TaskView, dependsOn: string[], reason?: string) => Promise<{ ok: boolean; message?: string }>
  /** 从看板关键词进入详情时，要高亮 / 滚动到的标签文本（可选）。 */
  conclusionFocusTag?: string | null
}

/** Timeline event keys are scoped per group so filtering cannot collide. */
function eventKey(groupKey: string, index: number, item: TaskTimelineView): string {
  return `${groupKey}:${String(index)}:${String(item.at ?? 0)}:${item.type ?? 'event'}`
}

function formatAbsTime(at: number | undefined): string {
  if (at === undefined || !Number.isFinite(at) || at <= 0) return ''
  const date = new Date(at)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function requestFrame(callback: () => void): number {
  if (typeof window === 'undefined') return 0
  return typeof window.requestAnimationFrame === 'function'
    ? window.requestAnimationFrame(callback)
    : window.setTimeout(callback, 0)
}

function cancelFrame(id: number): void {
  if (typeof window === 'undefined' || id === 0) return
  if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(id)
  else window.clearTimeout(id)
}

function shortDuration(ms: number, t: Translate): string {
  const totalMinutes = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 60000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return hours > 0
    ? t('board.modal.durationHm', { h: String(hours), m: String(minutes) })
    : t('board.modal.durationM', { m: String(minutes) })
}

function relativeTime(at: number | undefined, t: Translate): string {
  return formatRelativeActivity(at, Date.now(), t)
}

function workspaceNameOf(state: CommanderView, workspaceId: string | undefined, t: Translate, hint?: string): string {
  return workspaceDisplayName(state.workspaces, workspaceId, { name: hint, unknown: t('board.card.unknownWorkspace') })
}

function workspacePathOf(state: CommanderView, workspaceId: string | undefined): string {
  if (workspaceId === undefined || workspaceId === '') return ''
  return state.workspaces.find(workspace => workspace.id === workspaceId)?.path ?? ''
}

/** Display value for a diff cell; never throws on structured rows. */
function valueText(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.map(item => typeof item === 'string' ? item : valueText(item)).join('、')
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.label === 'string') return record.label
    return JSON.stringify(value)
  }
  return '—'
}

function editFieldKey(field: string | undefined): string {
  switch (field) {
    case 'status': return 'board.field.status'
    case 'priority': return 'board.field.priority'
    case 'title': return 'board.field.title'
    case 'requirement': return 'board.field.requirement'
    case 'progress': return 'board.field.progress'
    case 'capabilityNeeds': return 'board.field.capabilityNeeds'
    case 'dependsOn': return 'board.field.dependsOn'
    default: return 'board.field.title'
  }
}

function editValueLabel(field: string | undefined, value: unknown, t: Translate, state: CommanderView): string {
  if (typeof value === 'string') {
    if (field === 'status') return t(statusLabelKey(value))
    if (field === 'priority') return t(priorityLabelKey(value))
    return value === '' ? '—' : value
  }
  if (field === 'dependsOn' && Array.isArray(value)) {
    return value.length === 0 ? '—' : value.map(id => state.tasks.find(row => row.id === id)?.title ?? id).join('、')
  }
  return valueText(value)
}

/** 15px 线框图标；只用当前色，不引入字体或外部资源。 */
type ModalIconName =
  | 'close' | 'chevron' | 'more' | 'terminal' | 'user' | 'cog' | 'orb' | 'folder' | 'external'
  | 'file' | 'image' | 'link' | 'check' | 'checkCircle' | 'alert' | 'info' | 'copy' | 'archive'
  | 'pause' | 'trash' | 'refresh' | 'spark' | 'clock' | 'send' | 'xCircle' | 'arrowDown' | 'shield'

function ModalIcon({ name, size = 14 }: { name: ModalIconName; size?: number }): ReactNode {
  const common = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.65, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
  }
  switch (name) {
    case 'close': return <svg {...common}><path d="M6 6l12 12" /><path d="M18 6L6 18" /></svg>
    case 'chevron': return <svg {...common}><path d="m6 9 6 6 6-6" /></svg>
    case 'more': return <svg {...common} fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="18.5" cy="12" r="1.5" /></svg>
    case 'terminal': return <svg {...common}><rect x="3" y="4.5" width="18" height="15" rx="2" /><path d="m7 9 3 3-3 3M12.5 15H17" /></svg>
    case 'user': return <svg {...common}><circle cx="12" cy="8" r="3.2" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0" /></svg>
    case 'cog': return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.2-1.6l1.6-1.2-1.8-3.1-1.9.8a7 7 0 0 0-2.8-1.6L13.5 3h-3l-.4 2.1a7 7 0 0 0-2.8 1.6l-1.9-.8-1.8 3.1 1.6 1.2A7 7 0 0 0 5 12c0 .5.1 1.1.2 1.6l-1.6 1.2 1.8 3.1 1.9-.8a7 7 0 0 0 2.8 1.6l.4 2.1h3l.4-2.1a7 7 0 0 0 2.8-1.6l1.9.8 1.8-3.1-1.6-1.2c.1-.5.2-1.1.2-1.6Z" /></svg>
    case 'orb': return <svg {...common}><circle cx="12" cy="12" r="4.4" /><ellipse cx="12" cy="12" rx="9" ry="3.3" transform="rotate(-28 12 12)" /><circle cx="20" cy="7" r="1.1" fill="currentColor" stroke="none" /></svg>
    case 'folder': return <svg {...common}><path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" /></svg>
    case 'external': return <svg {...common}><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M19 14v4.5A1.5 1.5 0 0 1 17.5 20h-11A1.5 1.5 0 0 1 5 18.5v-11A1.5 1.5 0 0 1 6.5 6H11" /></svg>
    case 'file': return <svg {...common}><path d="M6 3.5h8l4 4V20H6z" /><path d="M14 3.5V8h4" /></svg>
    case 'image': return <svg {...common}><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="9.5" r="1.4" /><path d="m5.5 17 4.6-4.5 3.1 2.9 2.6-2.2 2.7 3.8" /></svg>
    case 'link': return <svg {...common}><path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1.7 1.7" /><path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1.7-1.7" /></svg>
    case 'check': return <svg {...common}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
    case 'checkCircle': return <svg {...common}><circle cx="12" cy="12" r="8.6" /><path d="m8.2 12.3 2.5 2.5 5-5.3" /></svg>
    case 'alert': return <svg {...common}><path d="M12 3.8 21 20H3z" /><path d="M12 9v5" /><circle cx="12" cy="17" r=".6" fill="currentColor" stroke="none" /></svg>
    case 'info': return <svg {...common}><circle cx="12" cy="12" r="8.6" /><path d="M12 11v5" /><circle cx="12" cy="7.8" r=".65" fill="currentColor" stroke="none" /></svg>
    case 'copy': return <svg {...common}><rect x="8" y="8" width="11" height="12" rx="1.5" /><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" /></svg>
    case 'archive': return <svg {...common}><rect x="3.5" y="4.5" width="17" height="4" rx="1" /><path d="M5 8.5V20h14V8.5M10 12h4" /></svg>
    case 'pause': return <svg {...common}><path d="M9 5v14M15 5v14" /></svg>
    case 'trash': return <svg {...common}><path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /><path d="M10 11v5M14 11v5" /></svg>
    case 'refresh': return <svg {...common}><path d="M20 11a8 8 0 0 0-14.8-3.6L3.5 10" /><path d="M3.5 5.5V10H8" /><path d="M4 13a8 8 0 0 0 14.8 3.6l1.7-2.6" /><path d="M20.5 18.5V14H16" /></svg>
    case 'spark': return <svg {...common}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.3 2.3M15.7 15.7 18 18M18 6l-2.3 2.3M8.3 15.7 6 18" /></svg>
    case 'clock': return <svg {...common}><circle cx="12" cy="12" r="8.3" /><path d="M12 7.6V12l3 1.8" /></svg>
    case 'send': return <svg {...common}><path d="M20.5 3.8 3.9 10.2c-.8.3-.8 1.4 0 1.7l6.1 2.2 2.2 6.1c.3.8 1.4.8 1.7 0z" /><path d="m10 14 4.8-4.8" /></svg>
    case 'xCircle': return <svg {...common}><circle cx="12" cy="12" r="8.6" /><path d="m9 9 6 6M15 9l-6 6" /></svg>
    case 'arrowDown': return <svg {...common}><path d="M12 4.5v15" /><path d="m6.5 14 5.5 5.5 5.5-5.5" /></svg>
    case 'shield': return <svg {...common}><path d="M12 3.2 19 6v5.4c0 4.5-3 7.8-7 9.4-4-1.6-7-4.9-7-9.4V6z" /><path d="m9 12 2.2 2.2L15.4 10" /></svg>
    default: return null
  }
}

function actorIcon(actor: TimelineActor): ModalIconName {
  switch (actor) {
    case 'commander': return 'orb'
    case 'session': return 'terminal'
    case 'user': return 'user'
    default: return 'cog'
  }
}

function actorKey(actor: TimelineActor): string {
  switch (actor) {
    case 'commander': return 'board.drawer.actor.commander'
    case 'session': return 'board.timeline.role.session'
    case 'user': return 'board.drawer.actor.user'
    default: return 'board.drawer.actor.host'
  }
}

function kindKey(type: string | undefined): string {
  switch (type) {
    case 'created': return 'board.timeline.kind.created'
    case 'status': return 'board.timeline.kind.status'
    case 'edit': return 'board.timeline.kind.edit'
    case 'user_edit': return 'board.timeline.kind.userEdit'
    case 'dispatch': return 'board.timeline.kind.dispatch'
    case 'continue': return 'board.timeline.kind.continue'
    case 'session_stop': return 'board.timeline.kind.sessionStop'
    case 'report': return 'board.timeline.kind.report'
    case 'accept': return 'board.timeline.kind.accept'
    case 'rework': return 'board.timeline.kind.rework'
    case 'continue_request': return 'board.timeline.kind.continueRequest'
    case 'comment': return 'board.timeline.kind.comment'
    case 'comment_reply': return 'board.timeline.kind.commentReply'
    case 'set_dependencies': return 'board.timeline.kind.dependencies'
    case 'block': return 'board.timeline.kind.block'
    case 'recover': return 'board.timeline.kind.recover'
    case 'cancel': return 'board.timeline.kind.cancel'
    default: return type ?? 'board.timeline.kind.status'
  }
}

function materialIcon(kind: ReportMaterialView['kind']): ModalIconName {
  return kind === 'image' ? 'image' : kind === 'link' ? 'link' : 'file'
}

function materialKindKey(kind: ReportMaterialView['kind']): string {
  return kind === 'image' ? 'board.modal.material.image' : kind === 'link' ? 'board.modal.material.link' : 'board.modal.material.file'
}

function outcomeKey(outcome: string | undefined): string {
  switch (outcome) {
    case 'delivered': return 'board.timeline.outcome.delivered'
    case 'partial': return 'board.timeline.outcome.partial'
    case 'blocked': return 'board.timeline.outcome.blocked'
    case 'no_progress': return 'board.timeline.outcome.no_progress'
    default: return 'board.timeline.outcome.other'
  }
}

function materialStateKey(state: ReportMaterialView['state']): string | undefined {
  switch (state) {
    case 'missing': return 'board.drawer.materialMissing'
    case 'too_large': return 'board.drawer.materialTooLarge'
    case 'unsupported': return 'board.drawer.materialUnsupported'
    default: return undefined
  }
}

/** 当前轮阶段导轨：4 段，blocked 落在运行中段；终态最后一段标记 active。 */
function StageRail({ task, t }: { task: TaskView; t: Translate }): ReactNode {
  const stages = ['proposed', 'running', 'review', 'done'] as const
  const index = task.status === 'review' ? 2 : task.status === 'done' ? 3 : task.status === 'cancelled' || task.status === 'archived' ? 3 : task.status === 'proposed' || task.status === 'draft' ? 0 : 1
  const terminal = task.status === 'cancelled' || task.status === 'archived'
  return (
    <div className="dshc-dm-stages" role="list" aria-label={t('board.drawer.progress')}>
      {stages.map((stage, stageIndex) => {
        const state = terminal
          ? (stageIndex === stages.length - 1 ? 'active' : 'done')
          : stageIndex < index ? 'done' : stageIndex === index ? 'active' : 'todo'
        const blocked = task.status === 'blocked' && stage === 'running'
        return (
          <span
            key={stage}
            className="dshc-dm-stage"
            role="listitem"
            data-state={state}
            data-blocked={blocked ? 'true' : 'false'}
            data-stage={stage}
          >
            <i aria-hidden />
            {t(`board.drawer.stage.${stage}`)}
          </span>
        )
      })}
    </div>
  )
}

/**
 * 左列依赖行：锁链 icon + 标题 + 状态 + 行内两档开关。
 * 与卡片同一数据源（dependencyEdges），不再打开浮层；默认/人设按设置页默认档位判定。
 */
function DependencyRows({ task, state, t, onDependencyMode }: { task: TaskView; state: CommanderView; t: Translate; onDependencyMode?: (taskId: string, dependencyId: string, mode: 'done' | 'report') => Promise<{ ok: boolean; message?: string }> }): ReactNode {
  const deps = task.dependsOn ?? []
  const edges = dependencyEdgesOf(task)
  const started = isStartedTaskStatus(task.status)
  const waitingIds = new Set(task.waitingFor ?? [])
  const waiting = edges.filter(edge => edge.state === 'waiting-accept' || edge.state === 'waiting-report')
  const titleOf = (id: string): string => state.tasks.find(row => row.id === id)?.title ?? edges.find(edge => edge.taskId === id)?.title ?? id
  /** 本任务作为上游的出边：下游任务 + 它对本任务的档位。 */
  const downstream = state.tasks
    .filter(row => row.id !== task.id && (row.dependsOn ?? []).includes(task.id))
    .map(row => ({ row, edge: dependencyEdgesOf(row).find(edge => edge.taskId === task.id) }))
    .filter(item => item.row.status !== 'done' && item.row.status !== 'cancelled' && item.row.status !== 'archived')
  if (deps.length === 0 && downstream.length === 0) {
    return (
      <React.Fragment>
        <div className="dshc-dm-dep-note">{t('board.modal.depNone')}</div>
        <div className="dshc-dm-dep-note" data-tone="success">
          <ModalIcon name="check" size={12} />
          <span>{t('board.modal.depReadyNote')}</span>
        </div>
      </React.Fragment>
    )
  }
  return (
    <React.Fragment>
      {deps.length === 0 ? null : (
        <div className="dshc-dm-dep-list">
          {deps.map(id => {
            const edge = edges.find(item => item.taskId === id)
            const row = state.tasks.find(item => item.id === id)
            const switchEdge: TaskDependencyEdgeView = edge ?? {
              taskId: id,
              mode: 'done',
              explicit: false,
              state: waitingIds.has(id) ? 'waiting-accept' : 'done',
            }
            const mode = switchEdge.mode
            const modeText = t(mode === 'report' ? 'board.gate.report' : 'board.gate.done')
            // 与配置默认档位一致时显示「默认」，只有偏离默认的显式改档才显示「人设」。
            const isDefault = mode === state.dependencyDefaultMode
            const source = isDefault ? t('board.modal.depGateDefault') : t('board.modal.depGateExplicit')
            const stateKey = edge === undefined
              ? (started ? 'board.card.depStateNextRoundWaitingAccept' : 'board.card.depStateWaitingAccept')
              : edgeWaitsNextRound(task, edge)
                ? (edge.state === 'waiting-report' ? 'board.card.depStateNextRoundWaitingReport' : 'board.card.depStateNextRoundWaitingAccept')
                : dependencyStateKey(edge)
            return (
              <div
                key={id}
                className="dshc-dm-dep-row"
                data-clickable="false"
                data-dep-id={id}
                data-mode={mode}
                data-state={switchEdge.state}
                title={`${titleOf(id)} · ${modeText}`}
              >
                <span className="dshc-dm-dep-icon" aria-hidden><ModalIcon name="link" size={12} /></span>
                <span className="dshc-dm-dep-title" title={row?.title ?? id}>{titleOf(id)}</span>
                <span className="dshc-dm-dep-meta">{t(stateKey)}</span>
                <span className="dshc-dm-dep-source" data-default={isDefault ? 'true' : 'false'}>{source}</span>
                {onDependencyMode === undefined
                  ? <span className="dshc-dm-dep-mode" data-mode={mode}>{modeText}</span>
                  : <DependencyModeSwitch taskId={task.id} edge={switchEdge} t={t} onChange={onDependencyMode} />}
              </div>
            )
          })}
        </div>
      )}
      <div className="dshc-dm-dep-note" data-tone={waiting.length > 0 ? 'warning' : 'success'}>
        <ModalIcon name={waiting.length > 0 ? 'clock' : 'check'} size={12} />
        <span>{waiting.length > 0
          ? (started
              ? t('board.modal.depNextRoundWaitingNote', { tasks: waiting.map(edge => titleOf(edge.taskId)).join('、') })
              : t('board.modal.depWaitingNote', { tasks: waiting.map(edge => titleOf(edge.taskId)).join('、') }))
          : t('board.modal.depReadyNote')}</span>
      </div>
      {downstream.length > 0 ? (
        <div className="dshc-dm-dep-downstream">
          <span className="dshc-dm-dep-downstream-label">{t('board.modal.depDownstream')}</span>
          {downstream.map(({ row, edge }) => (
            <span className="dshc-dm-dep-downstream-item" key={row.id} data-mode={edge?.mode ?? 'done'}>
              {row.title ?? row.id} · {t(edge?.mode === 'report' ? 'board.gate.report' : 'board.gate.done')}
            </span>
          ))}
        </div>
      ) : null}
      {task.ready === true && deps.length > 0 ? <div className="dshc-dm-dep-note" data-tone="success">{t('board.modal.depReady')}</div> : null}
      {hasPendingDispatch(task) ? <div className="dshc-dm-dep-note" data-tone="warning">{t('board.modal.depPending')}</div> : null}
      <div className="dshc-dm-dep-note" data-tone="muted">{t('board.modal.depGateHint')}</div>
      {task.block?.reason === undefined ? null : (
        <div className="dshc-dm-dep-note" data-tone="danger">
          <ModalIcon name="alert" size={12} />
          <span>{task.block.reason}</span>
        </div>
      )}
    </React.Fragment>
  )
}

/** 人专用依赖编辑器：全量替换（≤20、防环由 Host 校验），开工后也可补/删；只影响下一次派发。 */
function DependencyEditor({
  task, state, t, onSave, onCancel,
}: {
  task: TaskView
  state: CommanderView
  t: Translate
  onSave: (task: TaskView, dependsOn: string[], reason?: string) => Promise<{ ok: boolean; message?: string }>
  onCancel: () => void
}): ReactNode {
  const original = React.useMemo(() => task.dependsOn ?? [], [task.dependsOn])
  const [draft, setDraft] = React.useState<string[]>(original)
  const [query, setQuery] = React.useState('')
  const [reason, setReason] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const started = isStartedTaskStatus(task.status)
  const titleOf = (id: string): string => state.tasks.find(row => row.id === id)?.title ?? id
  const statusOf = (id: string): string => {
    const status = state.tasks.find(row => row.id === id)?.status
    return status === undefined ? t('task.status.archived') : t(statusLabelKey(status))
  }
  const candidates = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    return state.tasks
      .filter(row => row.id !== task.id && !draft.includes(row.id))
      .filter(row => row.status !== 'cancelled')
      .filter(row => !(row.status === 'archived' && row.archivedFrom !== 'done'))
      .filter(row => needle === '' || (row.title ?? row.id).toLowerCase().includes(needle) || row.id.toLowerCase().includes(needle))
      .sort((left, right) => (left.title ?? left.id).localeCompare(right.title ?? right.id))
      .slice(0, 24)
  }, [state.tasks, task.id, draft, query])
  const changed = draft.length !== original.length || draft.some((id, index) => id !== original[index])
  const add = (id: string): void => {
    if (draft.includes(id)) return
    if (draft.length >= DEPENDS_ON_MAX) { setError(t('board.modal.depsEditMax', { max: DEPENDS_ON_MAX })); return }
    setError(null)
    setDraft(current => [...current, id])
  }
  const remove = (id: string): void => {
    setError(null)
    setDraft(current => current.filter(item => item !== id))
  }
  const save = async (): Promise<void> => {
    if (busy) return
    if (!changed) { onCancel(); return }
    setBusy(true)
    setError(null)
    const result = await onSave(task, draft, reason.trim() === '' ? undefined : reason.trim())
    setBusy(false)
    if (!result.ok) {
      setError(result.message ?? t('board.modal.depsEditError'))
      return
    }
    onCancel()
  }
  return (
    <div className="dshc-dm-dep-editor" data-started={started ? 'true' : 'false'}>
      <div className="dshc-dm-dep-editor-title">{t('board.modal.depsEditTitle')}</div>
      {started ? <p className="dshc-dm-dep-editor-hint" data-tone="warning">{t('board.modal.depsEditStartedHint')}</p> : null}
      <p className="dshc-dm-dep-editor-hint">{t('board.modal.depsEditHint', { max: DEPENDS_ON_MAX })}</p>
      <ul className="dshc-dm-dep-editor-list">
        {draft.length === 0 ? <li className="dshc-dm-dep-editor-empty">{t('board.modal.depNone')}</li> : draft.map(id => (
          <li key={id} data-dep-id={id}>
            <span className="dshc-dm-dep-editor-name" title={titleOf(id)}>{titleOf(id)}</span>
            <em>{statusOf(id)}</em>
            <button type="button" className="dshc-dm-dep-editor-remove" onClick={() => { remove(id) }} disabled={busy}>
              {t('board.modal.depsEditRemove')}
            </button>
          </li>
        ))}
      </ul>
      <div className="dshc-dm-dep-editor-add">
        <input
          className="dshc-dm-dep-editor-search"
          type="search"
          value={query}
          placeholder={t('board.modal.depsEditSearch')}
          onChange={event => { setQuery(event.target.value) }}
          disabled={busy || draft.length >= DEPENDS_ON_MAX}
        />
        <div className="dshc-dm-dep-editor-candidates" role="listbox" aria-label={t('board.modal.depsEditCandidates')}>
          {candidates.length === 0
            ? <span className="dshc-dm-dep-editor-empty">{draft.length >= DEPENDS_ON_MAX ? t('board.modal.depsEditMax', { max: DEPENDS_ON_MAX }) : t('board.modal.depsEditNoCandidate')}</span>
            : candidates.map(row => (
              <button
                key={row.id}
                type="button"
                className="dshc-dm-dep-editor-candidate"
                title={`${row.title ?? row.id} · ${t(statusLabelKey(row.status))}`}
                onClick={() => { add(row.id) }}
                disabled={busy || draft.length >= DEPENDS_ON_MAX}
              >
                <span>{row.title ?? row.id}</span>
                <em>{t(statusLabelKey(row.status))}</em>
              </button>
            ))}
        </div>
      </div>
      <label className="dshc-dm-dep-editor-reason">
        <span>{t('board.modal.depsEditReason')}</span>
        <input value={reason} maxLength={200} onChange={event => { setReason(event.target.value) }} disabled={busy} />
      </label>
      {error === null ? null : <p className="dshc-dm-dep-editor-error" role="alert">{error}</p>}
      <div className="dshc-dm-dep-editor-actions">
        <button type="button" className="dshc-dm-btn" data-variant="ghost" onClick={onCancel} disabled={busy}>{t('board.modal.depsEditCancel')}</button>
        <button type="button" className="dshc-dm-btn" data-variant="primary" onClick={() => { void save() }} disabled={busy || !changed}>
          {busy ? t('board.modal.depsEditSaving') : t('board.modal.depsEditSave')}
        </button>
      </div>
    </div>
  )
}

/** 左列材料行：复用既有材料预览/灯箱/HTML 打开路径。 */
function MaterialRows({ materials, t, onOpen }: {
  materials: readonly ReportMaterialView[]
  t: Translate
  onOpen: (material: ReportMaterialView) => void
}): ReactNode {
  return (
    <ul className="dshc-d-mat-list dshc-dm-mat-list">
      {materials.map((material, index) => {
        const stateKey = materialStateKey(material.state)
        return (
          <li key={material.id ?? `${String(index)}:${material.title ?? ''}`}>
            <button type="button" className="dshc-d-mat-row" onClick={() => { onOpen(material) }} title={material.title ?? material.path ?? material.url ?? ''}>
              <span className="dshc-d-mat-icon" data-kind={material.kind ?? 'file'}><ModalIcon name={materialIcon(material.kind)} size={12} /></span>
              <span className="dshc-d-mat-main">
                <b>{material.title ?? material.path ?? material.url ?? t('board.drawer.empty')}</b>
                <small>
                  {t(materialKindKey(material.kind))}
                  {material.meta?.mime === undefined ? '' : ` · ${material.meta.mime}`}
                  {stateKey === undefined ? '' : ` · ${t(stateKey)}`}
                </small>
              </span>
              <span className="dshc-d-mat-trail"><ModalIcon name="external" size={11} /></span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function FieldDiff({ changes, t, state }: {
  changes: readonly { field?: string; before?: unknown; after?: unknown }[]
  t: Translate
  state: CommanderView
}): ReactNode {
  const rows = changes.filter(change => (change.field ?? '') !== '')
  if (rows.length === 0) return null
  return (
    <div className="dshc-dm-diff">
      {rows.map((change, index) => {
        const field = change.field
        if (field === 'dependsOn' && Array.isArray(change.before) && Array.isArray(change.after)) {
          const before = change.before as string[]
          const after = change.after as string[]
          const added = after.filter(id => !before.includes(id))
          const removed = before.filter(id => !after.includes(id))
          const titleOf = (id: string): string => state.tasks.find(row => row.id === id)?.title ?? id
          return (
            <div className="dshc-dm-diff-row" key={`${field}:${String(index)}`}>
              <span className="k">{t(editFieldKey(field))}</span>
              <span className="before">{removed.length === 0 ? '—' : removed.map(titleOf).join('、')}</span>
              <span className="arrow" aria-hidden>→</span>
              <span className="after">{added.length === 0 ? '—' : added.map(titleOf).join('、')}</span>
            </div>
          )
        }
        return (
          <div className="dshc-dm-diff-row" key={`${field}:${String(index)}`}>
            <span className="k">{t(editFieldKey(field))}</span>
            <span className="before">{editValueLabel(field, change.before, t, state)}</span>
            <span className="arrow" aria-hidden>→</span>
            <span className="after">{editValueLabel(field, change.after, t, state)}</span>
          </div>
        )
      })}
    </div>
  )
}

const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const

/** 结论关键词（详情里的静态标签，非按钮）：与看板底部关键词同一套视觉（`.dshc-concl-kw*`）。 */
function ConclusionChips({ tags, t, highlight }: {
  tags: readonly ConclusionTagView[]
  t: Translate
  highlight?: string | null | undefined
}): ReactNode {
  return (
    <div className="dshc-concl-kw dshc-concl-kw--detail">
      {tags.map((tag, index) => {
        const toneLabel = t(`board.conclusion.tone.${tag.tone}`)
        return (
          <span
            key={`${tag.text}:${String(index)}`}
            className="dshc-concl-kw-chip"
            data-tone={tag.tone}
            data-highlight={highlight !== undefined && highlight !== null && highlight === tag.text ? 'true' : 'false'}
            aria-label={t('board.conclusion.tagAria', { text: tag.text, tone: toneLabel })}
          >
            <ConclusionToneIcon tone={tag.tone} />
            <span className="dshc-concl-kw-text">{tag.text}</span>
          </span>
        )
      })}
    </div>
  )
}

/** 居中双列任务明细弹窗。 */
export function TaskModal({
  t, load, task, state, openSession, onClose, onArchive, onCancel, onPause, onPriority, onTitle, onRequirement, onAccept, onRework, onComment, onDependencyMode, onSetDependencies, conclusionFocusTag,
}: TaskModalProps): ReactNode {
  const [confirmAccept, setConfirmAccept] = React.useState(false)
  const [acceptNote, setAcceptNote] = React.useState('')
  const [showRework, setShowRework] = React.useState(false)
  const [reworkComment, setReworkComment] = React.useState('')
  const [showComment, setShowComment] = React.useState(false)
  const [commentText, setCommentText] = React.useState('')
  const [commentSubmitting, setCommentSubmitting] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [goalExpanded, setGoalExpanded] = React.useState(false)
  // 「从已有需求名里选择」：同一快照内的名称去重，避免同一需求多种写法。
  const requirementOptions = React.useMemo(() => boardRequirementOptions(state.tasks), [state.tasks])
  const requirementListId = `dshc-dm-req-${task?.id ?? 'unknown'}`
  const [roundFilter, setRoundFilter] = React.useState<'all' | number>('all')
  const [expandedEvents, setExpandedEvents] = React.useState<ReadonlySet<string>>(() => new Set())
  const [collapsedGroups, setCollapsedGroups] = React.useState<ReadonlySet<string>>(() => new Set())
  const [visibleRounds, setVisibleRounds] = React.useState(4)
  const [flashedGroup, setFlashedGroup] = React.useState<string | null>(null)
  const [previewId, setPreviewId] = React.useState<string | null>(null)
  const [fileMaterial, setFileMaterial] = React.useState<ReportMaterialView | null>(null)
  const [materialNotice, setMaterialNotice] = React.useState<string | null>(null)
  const [toast, setToast] = React.useState<string | null>(null)
  const [depEditing, setDepEditing] = React.useState(false)
  const modalRef = React.useRef<HTMLElement | null>(null)
  const reworkRef = React.useRef<HTMLTextAreaElement | null>(null)
  const reworkTriggerRef = React.useRef<HTMLButtonElement | null>(null)
  /** 提交后把焦点还给「继续派发」按钮（等 showRework 收起后的下一帧）。 */
  const focusReworkTrigger = React.useRef(false)
  /** onClose 是父组件内联函数（每次渲染都是新引用）：放进 ref，避免焦点副作用随父渲染重跑。 */
  const onCloseRef = React.useRef(onClose)
  React.useEffect(() => { onCloseRef.current = onClose }, [onClose])
  const timelineScrollRef = React.useRef<HTMLDivElement | null>(null)
  const bodyRef = React.useRef<HTMLDivElement | null>(null)
  const menuRef = React.useRef<HTMLDivElement | null>(null)
  const flashTimer = React.useRef<number | undefined>(undefined)
  const toastTimer = React.useRef<number | undefined>(undefined)
  const materialTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const autoScrolled = React.useRef<string | null>(null)

  // 打开「继续派发」时把光标放进输入框（并落到末尾），避免用户以为能直接打字却打到了画布上。
  React.useEffect(() => {
    if (!showRework) {
      if (!focusReworkTrigger.current) return
      focusReworkTrigger.current = false
      reworkTriggerRef.current?.focus()
      return
    }
    const node = reworkRef.current
    if (node === null) return
    node.focus()
    node.setSelectionRange(node.value.length, node.value.length)
  }, [showRework])

  // 切换任务时退出依赖编辑态，避免把上一张卡的草稿带过去。
  React.useEffect(() => { setDepEditing(false) }, [task?.id])

  const readyDetail = load.phase === 'ready' ? load.detail : undefined
  const currentConclusionTags: ConclusionTagView[] = readyDetail?.reportSummary?.conclusionTags ?? []
  const conclusionTagsRef = React.useRef<HTMLElement | null>(null)
  React.useEffect(() => {
    if (conclusionFocusTag === undefined || conclusionFocusTag === null || conclusionFocusTag === '') return
    const node = conclusionTagsRef.current
    if (node === null) return
    // 只在从看板关键词进来时滚到详情结论区；兼容 jsdom（无 scrollIntoView 实现）。
    if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' })
  }, [conclusionFocusTag, readyDetail])
  const isReady = readyDetail !== undefined && task !== undefined
  const depsEditable = task !== undefined
    && onSetDependencies !== undefined
    && !['done', 'cancelled', 'archived'].includes(task.status ?? '')
    && !hasPendingDispatch(task)
  const rounds = React.useMemo(
    () => (isReady ? buildTaskRounds(task, readyDetail) : []),
    [isReady, task, readyDetail],
  )
  const currentRoundNumber = task?.round
  const currentRound = React.useMemo(
    () => rounds.find(round => round.isCurrent) ?? rounds[rounds.length - 1],
    [rounds],
  )
  const roundByNumber = React.useMemo(() => new Map(rounds.map(round => [round.round, round])), [rounds])
  const timeline = React.useMemo(() => readyDetail?.timeline ?? [], [readyDetail])
  const groups = React.useMemo(() => groupTimeline(timeline), [timeline])
  const roundCounts = React.useMemo(() => timelineRoundCounts(timeline), [timeline])
  const filteredEvents = React.useMemo(() => filterTimeline(timeline, roundFilter), [timeline, roundFilter])
  const filteredGroups = React.useMemo(() => groupTimeline(filteredEvents), [filteredEvents])
  const currentSessions = React.useMemo(
    () => pickCurrentRoundSessions(readyDetail?.sessions, currentRoundNumber),
    [readyDetail?.sessions, currentRoundNumber],
  )
  const workspace = React.useMemo(
    () => currentRoundWorkspaceId(task ?? {}, currentRound?.dispatch, readyDetail?.sessions ?? [], currentRoundNumber),
    [task, currentRound?.dispatch, readyDetail?.sessions, currentRoundNumber],
  )
  const currentAcceptance = readyDetail?.acceptance ?? []
  const currentMaterials = readyDetail?.reportMaterials ?? []
  const acceptance = acceptanceSummary(currentAcceptance)
  const imageMaterials = currentMaterials.filter(isPreviewableImage)
  const previewIndex = previewId === null ? -1 : imageMaterials.findIndex(material => material.id === previewId)

  // 切换任务时重置所有局部 UI；详情重新加载不应让弹窗保留上一任务的展开状态。
  React.useEffect(() => {
    setConfirmAccept(false)
    setAcceptNote('')
    setShowRework(false)
    setReworkComment('')
    setShowComment(false)
    setCommentText('')
    setCommentSubmitting(false)
    setMenuOpen(false)
    setGoalExpanded(false)
    setRoundFilter('all')
    setExpandedEvents(new Set())
    setCollapsedGroups(new Set())
    setVisibleRounds(4)
    setPreviewId(null)
    setFileMaterial(null)
    setMaterialNotice(null)
    setToast(null)
    autoScrolled.current = null
  }, [load.taskId])

  // Esc 关闭 + Tab 焦点圈在弹窗内；弹窗打开时把焦点交给容器，读屏从标题开始。
  // 只在打开/切任务时跑：BoardPage 会随 SSE `task.updated` 重渲染，父级传入的 onClose 每次都是新函数，
  // 若把它当依赖，每次任务更新都会把焦点从输入框抢回弹窗容器（继续派发输入框失焦的根因）。
  React.useEffect(() => {
    const node = modalRef.current
    node?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || modalRef.current === null) return
      const focusable = modalRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], select, input, textarea, [tabindex]:not([tabindex="-1"])',
      )
      const nodes = [...focusable].filter(item => item.offsetParent !== null)
      if (nodes.length === 0) return
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (first === undefined || last === undefined) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown) }
  }, [load.taskId])

  React.useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event: MouseEvent): void => {
      if (menuRef.current !== null && event.target instanceof Node && menuRef.current.contains(event.target)) return
      setMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => { document.removeEventListener('mousedown', onPointerDown) }
  }, [menuOpen])

  React.useEffect(() => () => {
    if (flashTimer.current !== undefined) window.clearTimeout(flashTimer.current)
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current)
    if (materialTimer.current !== undefined) clearTimeout(materialTimer.current)
  }, [])

  // 桌面默认定位到当前轮（原型 01）：只在打开/切任务时做一次，用户后续滚动不被抢走。
  React.useEffect(() => {
    if (!isReady || autoScrolled.current === load.taskId) return
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 960px)').matches) return
    const currentKey = currentRoundNumber === undefined ? null : `r${String(currentRoundNumber)}`
    if (currentKey === null) return
    autoScrolled.current = load.taskId
    const scroll = (): void => {
      const scroller = timelineScrollRef.current
      const target = scroller?.querySelector<HTMLElement>(`[data-group="${currentKey}"]`)
      if (scroller === null || target === null || target === undefined) return
      const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      scroller.scrollTop = Math.max(0, top - 8)
    }
    // 首帧布局/字体可能还没稳定：再补一次，避免默认停在前一轮的 sticky 组头。
    const ticket = requestFrame(scroll)
    const retry = window.setTimeout(scroll, 180)
    return () => {
      cancelFrame(ticket)
      window.clearTimeout(retry)
    }
  }, [isReady, load.taskId, currentRoundNumber])

  const showToast = (message: string): void => {
    setToast(message)
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => { setToast(null) }, 2200)
  }

  const showMaterialNotice = (message: string): void => {
    setMaterialNotice(message)
    if (materialTimer.current !== undefined) clearTimeout(materialTimer.current)
    materialTimer.current = setTimeout(() => { setMaterialNotice(null) }, 6000)
  }

  const openMaterial = (material: ReportMaterialView): void => {
    if (isPreviewableImage(material)) {
      setPreviewId(material.id ?? '')
      return
    }
    if (material.kind === 'link') {
      openMaterialLink(material.url)
      return
    }
    if (previewRendererFor(material.path ?? material.url, material.meta?.mime) === 'html') {
      void openMaterialHtml(material).then(result => {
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

  const flashGroup = (key: string): void => {
    setFlashedGroup(key)
    if (flashTimer.current !== undefined) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => { setFlashedGroup(null) }, 1200)
  }

  const changeRoundFilter = (next: 'all' | number): void => {
    setRoundFilter(next)
    setExpandedEvents(new Set())
    requestFrame(() => {
      requestFrame(() => {
        if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 960px)').matches) {
          modalRef.current?.querySelector<HTMLElement>('.dshc-dm-timeline')?.scrollIntoView({ block: 'start' })
          return
        }
        const scroller = timelineScrollRef.current
        if (scroller !== null && scroller !== undefined) scroller.scrollTop = 0
      })
    })
  }

  const scrollToGroup = (round: number | null): void => {
    const key = round === null ? 'task' : `r${String(round)}`
    const groupIndex = groups.findIndex(group => group.key === key)
    if (groupIndex < 0) return
    if (roundFilter !== 'all' && roundFilter !== round) {
      setRoundFilter('all')
      setVisibleRounds(prev => Math.max(prev, groups.length))
    }
    // 目标轮次可能在「加载更早」折叠区之外：先把窗口扩到它。
    const roundGroups = groups.filter(group => group.round !== null)
    const targetIndex = roundGroups.findIndex(group => group.round === round)
    if (targetIndex >= 0) setVisibleRounds(prev => Math.max(prev, roundGroups.length - targetIndex))
    requestFrame(() => {
      requestFrame(() => {
        const node = timelineScrollRef.current?.querySelector<HTMLElement>(`[data-group="${key}"]`)
        if (node === null || node === undefined) return
        if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 960px)').matches) {
          node.scrollIntoView({ block: 'start' })
          flashGroup(key)
          return
        }
        const scroller = timelineScrollRef.current
        if (scroller === null || scroller === undefined) return
        const top = node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
        scroller.scrollTop = Math.max(0, top - 8)
        flashGroup(key)
      })
    })
  }

  const scrollToTop = (): void => {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 960px)').matches) {
      const pane = modalRef.current?.querySelector<HTMLElement>('.dshc-dm-timeline')
      pane?.scrollIntoView({ block: 'start' })
      return
    }
    const scroller = timelineScrollRef.current
    if (scroller !== null && scroller !== undefined) scroller.scrollTop = 0
  }

  const jumpToCurrent = (): void => {
    if (currentRoundNumber === undefined) {
      scrollToTop()
      return
    }
    scrollToGroup(currentRoundNumber)
  }

  const copyTaskId = (): void => {
    if (task === undefined) return
    void copyMaterialText(task.id).then(ok => { showToast(ok ? t('board.modal.copied') : t('board.modal.copyFailed')) })
  }

  const goalText = (task?.goal ?? '').trim()
  const canOpenPrimary = task !== undefined && task.primarySessionId !== undefined && task.primarySessionId !== '' && openSession !== undefined
  const canArchive = task !== undefined && canArchiveTask(task)
  const canCancel = task !== undefined && canCancelTask(task)
  const canPause = task !== undefined && canPauseTask(task)

  const toggleEvent = (key: string): void => {
    setExpandedEvents(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleGroup = (key: string): void => {
    setCollapsedGroups(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const renderGroup = (key: string, round: number | null, events: TaskTimelineView[]): ReactNode => {
    const collapsed = collapsedGroups.has(key)
    const bounds = groupTimeBounds({ key, round, events })
    const roundView = round === null ? undefined : roundByNumber.get(round)
    const targetId = roundView?.dispatch?.finalTarget?.workspaceId
      ?? roundView?.sessions[0]?.workspaceId
      ?? (round === currentRoundNumber ? workspace.workspaceId : undefined)
    const target = targetId === undefined ? '' : workspaceNameOf(state, targetId, t, targetId === task?.workspaceId ? task?.workspaceName : undefined)
    const isCurrent = round !== null && round === currentRoundNumber
    const timeRange = bounds.start === undefined || bounds.end === undefined
      ? ''
      : `${formatClockTime(bounds.start)}${formatClockTime(bounds.end) === formatClockTime(bounds.start) ? '' : `–${formatClockTime(bounds.end)}`}`
    return (
      <section
        key={key}
        className="dshc-dm-group"
        data-group={key}
        data-current={isCurrent ? 'true' : 'false'}
        data-collapsed={collapsed ? 'true' : 'false'}
        data-flash={flashedGroup === key ? 'true' : 'false'}
      >
        <div className="dshc-dm-group-head">
          <span className="dshc-dm-round-badge">{round === null ? '任' : String(round)}</span>
          <div className="dshc-dm-group-title">
            <b>{round === null ? t('board.timeline.group.task') : t('board.timeline.group.round', { round: String(round) })}</b>
            {(round === null ? t('board.timeline.group.taskHint') : target) === '' ? null : <span>{round === null ? t('board.timeline.group.taskHint') : target}</span>}
            {isCurrent ? <span className="dshc-dm-current-tag">{t('board.timeline.current')}</span> : null}
          </div>
          <div className="dshc-dm-group-right">
            <span className="dshc-dm-group-count">{t('board.timeline.group.count', { count: String(events.length) })}</span>
            {timeRange === '' ? null : <span className="dshc-dm-group-range">{timeRange}</span>}
            <button type="button" className="dshc-dm-group-toggle" aria-label={t('board.timeline.group.toggle')} aria-expanded={!collapsed} onClick={() => { toggleGroup(key) }}>
              <ModalIcon name="chevron" size={12} />
            </button>
          </div>
        </div>
        {collapsed ? null : (
          <div className="dshc-dm-group-body">
            {events.map((item, index) => (
              <TimelineEvent
                key={eventKey(key, index, item)}
                item={item}
                task={task as TaskView}
                state={state}
                t={t}
                expanded={expandedEvents.has(eventKey(key, index, item))}
                onToggle={() => { toggleEvent(eventKey(key, index, item)) }}
                roundView={item.round === undefined ? undefined : roundByNumber.get(item.round)}
                openSession={openSession}
                currentStatus={(task as TaskView).status}
                acceptNote={(task as TaskView).acceptNote}
              />
            ))}
          </div>
        )}
      </section>
    )
  }

  const visibleGroups = React.useMemo(
    () => visibleTimelineGroups(groups, roundFilter, visibleRounds),
    [groups, roundFilter, visibleRounds],
  )

  const hiddenEventCount = React.useMemo(() => {
    if (roundFilter !== 'all') return 0
    const visibleKeys = new Set(visibleGroups.map(group => group.key))
    return filteredGroups.filter(group => !visibleKeys.has(group.key)).reduce((total, group) => total + group.events.length, 0)
  }, [filteredGroups, roundFilter, visibleGroups])

  const filteredCount = filteredEvents.length
  const allCount = timeline.length
  const groupCount = groups.length

  const closeButton = (
    <button type="button" className="dshc-icon-button" aria-label={t('board.drawer.close')} title={t('board.drawer.close')} onClick={onClose}>
      <ModalIcon name="close" size={16} />
    </button>
  )

  if (task === undefined || readyDetail === undefined) {
    return (
      <React.Fragment>
        <div className="dshc-dm-backdrop" onClick={onClose} aria-hidden />
        <section className="dshc-dm" role="dialog" aria-modal="true" aria-label={t('board.drawer.title')} ref={modalRef} tabIndex={-1}>
          <header className="dshc-dm-head">
            <div className="dshc-dm-identity">
              <div className="dshc-dm-kicker"><span>{t('board.drawer.title')}</span></div>
              <h2 className="dshc-dm-title" id="dshc-dm-title">{t('board.drawer.title')}</h2>
            </div>
            <div className="dshc-dm-head-actions">{closeButton}</div>
          </header>
          <div className="dshc-board-state">
            {load.phase === 'error' ? `${t('board.error.load')}：${load.message}` : t('board.loading')}
          </div>
        </section>
      </React.Fragment>
    )
  }

  const reviewContext = acceptance.total === 0
    ? t('board.modal.reviewNoAcceptance')
    : t('board.modal.reviewFooter', { good: String(acceptance.evidence), total: String(acceptance.total) })
  const reviewHint = task.status === 'review'
    ? (acceptance.evidence < acceptance.total ? t('board.modal.reviewGap', { n: String(acceptance.total - acceptance.evidence) }) : '')
      + (task.hasPendingDependents === true ? t('board.modal.reviewDependents') : t('board.modal.reviewPlain'))
    : ''
  const blockSince = task.block?.since ?? task.updatedAt
  /** 提交「继续派发」：清空草稿、收起输入区，并把焦点还给触发按钮。 */
  const submitRework = (): void => {
    const comment = reworkComment
    setShowRework(false)
    setReworkComment('')
    focusReworkTrigger.current = true
    onRework(task, comment)
  }
  const submitComment = async (): Promise<void> => {
    const text = commentText.trim()
    if (text === '' || commentSubmitting) return
    setCommentSubmitting(true)
    const result = await onComment(task, text)
    setCommentSubmitting(false)
    if (!result.ok) {
      showToast(result.message ?? t('board.comment.failed'))
      return
    }
    setShowComment(false)
    setCommentText('')
    showToast(result.notified === true ? t('board.comment.saved') : t('board.comment.savedNotNotified'))
  }
  const renderCommentBar = (): ReactNode => (
    <section className="dshc-dm-comment" data-role="detail-comment" onClick={event => { event.stopPropagation() }}>
      {showComment ? (
        <div className="dshc-dm-comment-box">
          <div className="dshc-dm-comment-head">
            <b>{t('board.comment.title')}</b>
            <span>{t('board.comment.hint')}</span>
          </div>
          <textarea
            className="dshc-field-textarea"
            data-role="detail-comment-input"
            value={commentText}
            maxLength={4000}
            disabled={commentSubmitting}
            placeholder={t('board.comment.placeholder')}
            aria-label={t('board.comment.inputAria')}
            onChange={event => { setCommentText(event.target.value) }}
          />
          <div className="dshc-dm-comment-actions">
            <span className="dshc-dm-comment-count">{commentText.length}/4000</span>
            <button
              type="button"
              className="dshc-button"
              data-variant="primary"
              data-size="sm"
              data-action="detail-comment-submit"
              disabled={commentSubmitting || commentText.trim() === ''}
              onClick={() => { void submitComment() }}
            >{commentSubmitting ? t('board.comment.submitting') : t('board.comment.submit')}</button>
            <button
              type="button"
              className="dshc-button"
              data-variant="ghost"
              data-size="sm"
              data-action="detail-comment-cancel"
              disabled={commentSubmitting}
              onClick={() => { setShowComment(false) }}
            >{t('board.comment.cancel')}</button>
          </div>
        </div>
      ) : (
        <div className="dshc-dm-comment-open">
          <span>{t('board.comment.detailHint')}</span>
          <button
            type="button"
            className="dshc-button"
            data-variant="secondary"
            data-size="sm"
            data-action="detail-comment-open"
            onClick={() => { setShowComment(true) }}
          >{t('board.comment.actionLabel')}</button>
        </div>
      )}
    </section>
  )
  const renderFooter = (): ReactNode => {
    if (task.status === 'review') {
      if (showRework) {
        return (
          <footer className="dshc-dm-foot">
            <div className="dshc-dm-rework">
              <div className="dshc-dm-rework-head">
                <b>{t('board.drawer.continueRound', { round: String((task.round ?? 0) + 1) })}</b>
                <span>{t('board.drawer.continueHint')}</span>
              </div>
              <textarea
                ref={reworkRef}
                className="dshc-field-textarea"
                value={reworkComment}
                maxLength={1000}
                placeholder={t('board.rework.placeholder')}
                aria-label={t('board.rework.placeholder')}
                onChange={event => { setReworkComment(event.target.value) }}
                onKeyDown={event => {
                  // Enter 提交；Shift+Enter 换行；输入法组合中（isComposing / keyCode 229）不提交。
                  if (event.key !== 'Enter' || event.shiftKey) return
                  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                  event.preventDefault()
                  submitRework()
                }}
              />
              <div className="dshc-dm-rework-actions">
                <button type="button" className="dshc-button" data-variant="primary" data-size="sm" onClick={() => { submitRework() }}>
                  {t('board.rework.submit')}
                </button>
                <button type="button" className="dshc-button" data-variant="ghost" data-size="sm" onClick={() => { setShowRework(false) }}>
                  {t('board.accept.cancel')}
                </button>
              </div>
            </div>
          </footer>
        )
      }
      return (
        <footer className="dshc-dm-foot">
          {confirmAccept ? (
            <div className="dshc-dm-confirm">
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
              <div className="dshc-dm-confirm-actions">
                <button type="button" className="dshc-button" data-variant="primary" data-size="sm" onClick={() => { setConfirmAccept(false); onAccept(task, acceptNote.trim() === '' ? undefined : acceptNote) }}>
                  {t('board.accept.ok')}
                </button>
                <button type="button" className="dshc-button" data-variant="ghost" data-size="sm" onClick={() => { setConfirmAccept(false); setAcceptNote('') }}>
                  {t('board.accept.cancel')}
                </button>
              </div>
            </div>
          ) : null}
          <div className="dshc-dm-foot-main">
            <span className="dshc-dm-foot-icon" data-tone="warning"><ModalIcon name="checkCircle" size={13} /></span>
            <div className="dshc-dm-foot-maintext">
              <b>{reviewContext}</b>
              <span>{reviewHint}</span>
            </div>
            <div className="dshc-dm-foot-actions">
              <button type="button" ref={reworkTriggerRef} className="dshc-button" data-variant="secondary" onClick={() => { setConfirmAccept(false); setShowRework(true) }}>
                <ModalIcon name="refresh" size={12} />{t('board.action.rework')}
              </button>
              <button type="button" className="dshc-button" data-variant="primary" onClick={() => {
                setShowRework(false)
                if (task.hasPendingDependents === true) { setConfirmAccept(true); return }
                setConfirmAccept(false)
                setAcceptNote('')
                onAccept(task)
              }}>
                <ModalIcon name="check" size={12} />{t('board.action.accept')}
              </button>
            </div>
          </div>
          <p className="dshc-dm-foot-hint">
            {task.pendingContinue === true ? t('board.drawer.pendingContinue') : t('board.drawer.reworkHint')}
          </p>
        </footer>
      )
    }
    if (task.status === 'blocked') {
      return (
        <footer className="dshc-dm-foot">
          <div className="dshc-dm-foot-main">
            <span className="dshc-dm-foot-icon" data-tone="danger"><ModalIcon name="alert" size={13} /></span>
            <div className="dshc-dm-foot-maintext">
              <b>{t('board.modal.blockedTitle', { time: relativeTime(blockSince, t) })}</b>
              <span>{t('board.modal.blockedBody', { reason: task.block?.reason ?? t('board.modal.blockedPlain') })}</span>
            </div>
            <div className="dshc-dm-foot-actions">
              {canCancel ? <button type="button" className="dshc-button" data-variant="danger" onClick={() => { onCancel(task) }}><ModalIcon name="trash" size={12} />{t('board.action.cancel')}</button> : null}
              {canOpenPrimary ? <button type="button" className="dshc-button" data-variant="primary" onClick={() => { openSession?.(task.primarySessionId ?? '') }}><ModalIcon name="terminal" size={12} />{t('board.modal.openPrimary')}</button> : null}
            </div>
          </div>
        </footer>
      )
    }
    if (task.status === 'proposed' || task.status === 'draft') {
      return (
        <footer className="dshc-dm-foot">
          <div className="dshc-dm-foot-main">
            <span className="dshc-dm-foot-icon" data-tone="brand"><ModalIcon name="send" size={13} /></span>
            <div className="dshc-dm-foot-maintext">
              <b>{t('board.modal.proposedTitle')}</b>
              <span>{t('board.modal.proposedHint')}</span>
            </div>
            <div className="dshc-dm-foot-actions">
              {canCancel ? <button type="button" className="dshc-button" data-variant="danger" onClick={() => { onCancel(task) }}><ModalIcon name="close" size={12} />{t('board.action.cancel')}</button> : null}
              {canOpenPrimary ? <button type="button" className="dshc-button" data-variant="primary" onClick={() => { openSession?.(task.primarySessionId ?? '') }}><ModalIcon name="terminal" size={12} />{t('board.modal.openPrimary')}</button> : null}
            </div>
          </div>
        </footer>
      )
    }
    if (task.status === 'done') {
      return (
        <footer className="dshc-dm-foot">
          <div className="dshc-dm-foot-main">
            <span className="dshc-dm-foot-icon" data-tone="success"><ModalIcon name="check" size={13} /></span>
            <div className="dshc-dm-foot-maintext">
              <b>{t('board.modal.doneTitle')}</b>
              <span>{task.acceptedBy === 'commander' ? t('board.modal.doneByCommander') : t('board.modal.doneByUser')}{task.acceptNote?.text ? ` · ${t('board.modal.doneNote')}` : ''}</span>
            </div>
            <div className="dshc-dm-foot-actions">
              {canArchive ? <button type="button" className="dshc-button" onClick={() => { onArchive(task) }}><ModalIcon name="archive" size={12} />{t('board.action.archive')}</button> : null}
            </div>
          </div>
        </footer>
      )
    }
    return (
      <footer className="dshc-dm-foot">
        <div className="dshc-dm-foot-main">
          <span className="dshc-dm-foot-icon"><ModalIcon name="info" size={13} /></span>
          <div className="dshc-dm-foot-maintext">
            <b>{t(statusLabelKey(task.status))}</b>
            <span>{task.status === 'running' ? t('board.drawer.inProgress') : task.status === 'queued' ? t('board.drawer.waitingToRun') : t('board.modal.noPrimaryAction')}</span>
          </div>
          <div className="dshc-dm-foot-actions">
            {canOpenPrimary ? <button type="button" className="dshc-button" onClick={() => { openSession?.(task.primarySessionId ?? '') }}><ModalIcon name="terminal" size={12} />{t('board.modal.openPrimary')}</button> : null}
          </div>
        </div>
      </footer>
    )
  }

  return (
    <React.Fragment>
      <div className="dshc-dm-backdrop" onClick={onClose} aria-hidden />
      <section className="dshc-dm" role="dialog" aria-modal="true" aria-labelledby="dshc-dm-title" ref={modalRef} tabIndex={-1}>
        <header className="dshc-dm-head">
          <div className="dshc-dm-identity">
            <div className="dshc-dm-kicker">
              <span>{t('board.drawer.title')}</span>
              <span className="sep" aria-hidden>/</span>
              <span>{`${t('board.modal.kickerBoard')} · ${t(statusLabelKey(task.status))}`}</span>
              <span className="sep" aria-hidden>/</span>
              <span className="dshc-dm-taskid">{task.id}</span>
            </div>
            <div className="dshc-dm-title-row">
              <input
                key={`${task.id}:${task.title ?? ''}`}
                className="dshc-dm-title dshc-dm-title-input"
                id="dshc-dm-title"
                defaultValue={task.title ?? ''}
                maxLength={200}
                aria-label={t('board.field.title')}
                onBlur={event => {
                  const next = event.currentTarget.value.trim()
                  if (next !== '' && next !== (task.title ?? '')) onTitle(task, next)
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                  if (event.key === 'Escape') {
                    event.currentTarget.value = task.title ?? ''
                    event.currentTarget.blur()
                  }
                }}
              />
            </div>
            <div className="dshc-dm-req-row">
              <label className="dshc-dm-req-label" htmlFor={requirementListId}>{t('board.field.requirement')}</label>
              <input
                key={`${task.id}:${task.requirement ?? ''}`}
                id={requirementListId}
                className="dshc-dm-req-input"
                list={`${requirementListId}-options`}
                defaultValue={boardRequirementKey(task.requirement) ?? ''}
                maxLength={REQUIREMENT_MAX_CHARS}
                placeholder={t('board.modal.requirementPlaceholder')}
                title={t('board.modal.requirementHint')}
                onBlur={event => { onRequirement(task, event.currentTarget.value) }}
                onKeyDown={event => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                  if (event.key === 'Escape') {
                    event.currentTarget.value = boardRequirementKey(task.requirement) ?? ''
                    event.currentTarget.blur()
                  }
                }}
              />
              <datalist id={`${requirementListId}-options`}>
                {requirementOptions.map(name => <option key={name} value={name} />)}
              </datalist>
              <span className="dshc-dm-req-limit" aria-hidden>{t('board.modal.requirementLimit', { max: String(REQUIREMENT_MAX_CHARS) })}</span>
            </div>
            <div className="dshc-dm-submeta">
              <select
                className="dshc-dm-priority"
                value={task.priority ?? 'normal'}
                aria-label={t('board.field.priority')}
                onChange={event => { onPriority(task, event.target.value) }}
              >
                {PRIORITIES.map(priority => <option key={priority} value={priority}>{`${t(priorityLabelKey(priority))}${t('board.modal.prioritySuffix')}`}</option>)}
              </select>
              <span className="dshc-dm-dot" aria-hidden />
              <span className="dshc-dm-round-note">{task.round === undefined ? t('board.modal.roundNone') : formatRound(t, task.round)}</span>
              <span className="dshc-dm-dot" aria-hidden />
              <span>{`v${String(task.version ?? 0)}${readyDetail.rev === undefined ? '' : ` · rev ${String(readyDetail.rev)}`}`}</span>
              <span className="dshc-dm-dot" aria-hidden />
              <span>{workspaceNameOf(state, task.workspaceId, t, task.workspaceName)}</span>
              <span className="dshc-dm-dot" aria-hidden />
              <span title={formatAbsTime(task.updatedAt)}>{`${t('board.drawer.updated')} ${formatClockTime(task.updatedAt)}${relativeTime(task.updatedAt, t) === '' ? '' : ` · ${relativeTime(task.updatedAt, t)}`}`}</span>
            </div>
          </div>
          <div className="dshc-dm-head-actions" ref={menuRef}>
            {canOpenPrimary ? (
              <button type="button" className="dshc-button dshc-dm-open" title={t('board.modal.openPrimary')} onClick={() => { openSession?.(task.primarySessionId ?? '') }}>
                <ModalIcon name="terminal" size={13} /><span>{t('board.modal.openPrimary')}</span>
              </button>
            ) : null}
            {(canPause || canArchive || canCancel || task.id !== '') ? (
              <div className="dshc-dm-menu-wrap">
                <button
                  type="button"
                  className="dshc-icon-button"
                  aria-label={t('board.drawer.more')}
                  title={t('board.drawer.more')}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => { setMenuOpen(open => !open) }}
                >
                  <ModalIcon name="more" size={16} />
                </button>
                {menuOpen ? (
                  <div className="dshc-d-menu dshc-dm-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); copyTaskId() }}>
                      <ModalIcon name="copy" size={13} />{t('board.modal.copyId')}
                    </button>
                    {canOpenPrimary ? (
                      <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); openSession?.(task.primarySessionId ?? '') }}>
                        <ModalIcon name="terminal" size={13} />{t('board.modal.openPrimary')}
                      </button>
                    ) : null}
                    {canPause || canArchive || canCancel ? <div className="dshc-dm-menu-sep" /> : null}
                    {canPause ? <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onPause(task) }}><ModalIcon name="pause" size={13} />{t('board.action.pause')}</button> : null}
                    {canArchive ? <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onArchive(task) }}><ModalIcon name="archive" size={13} />{t('board.action.archive')}</button> : null}
                    {canCancel ? <button type="button" role="menuitem" className="danger" onClick={() => { setMenuOpen(false); onCancel(task) }}><ModalIcon name="trash" size={13} />{t('board.action.cancel')}</button> : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            {closeButton}
          </div>
        </header>

        <div className="dshc-dm-body" ref={bodyRef}>
          <aside className="dshc-dm-meta" aria-label={t('board.modal.metaAria')}>
            <section className="dshc-dm-card">
              <div className="dshc-dm-summary-top">
                <span className="dshc-d-status" data-status={task.status ?? 'other'}><i aria-hidden />{t(statusLabelKey(task.status))}</span>
                <span className="dshc-dm-priority-tag" data-priority={task.priority ?? 'normal'}><i aria-hidden />{`${t(priorityLabelKey(task.priority))}${t('board.modal.prioritySuffix')}`}</span>
                <span className="dshc-dm-cap">{task.round === undefined ? t('board.modal.roundNone') : formatRound(t, task.round)}</span>
                <span className="dshc-dm-cap">{`v${String(task.version ?? 0)}`}</span>
              </div>
              <div className="dshc-dm-goal-row">
                <p className="dshc-dm-goal" data-open={goalExpanded ? 'true' : 'false'}>{goalText === '' ? t('board.drawer.goalEmpty') : task.goal}</p>
                {goalText.length <= 240 ? null : (
                  <button type="button" className="dshc-d-link" onClick={() => { setGoalExpanded(value => !value) }}>
                    {goalExpanded ? t('board.drawer.goalCollapse') : t('board.drawer.goalExpand')}
                  </button>
                )}
              </div>
              <dl className="dshc-dm-facts">
                <div><dt>{t('board.modal.factRound')}</dt><dd>{task.round === undefined ? t('board.modal.roundNone') : formatRound(t, task.round)}</dd></div>
                <div>
                  <dt>{t('board.modal.factRun')}</dt>
                  <dd title={task.runtime === undefined ? '' : `${String(task.runtime.steps)} 步`}>
                    {task.runtime === undefined
                      ? (currentRound?.startedAt === undefined
                          ? t('board.modal.notDispatched')
                          : `${formatClockTime(currentRound.startedAt)}${currentRound.endedAt === undefined ? '' : `–${formatClockTime(currentRound.endedAt)}`}`)
                      : `${shortDuration(task.runtime.elapsedMs, t)} · ${t('board.card.steps', { steps: String(task.runtime.steps) })}`}
                  </dd>
                </div>
                <div><dt>{t('board.modal.factUpdated')}</dt><dd title={formatAbsTime(task.updatedAt)}>{`${formatClockTime(task.updatedAt)}${relativeTime(task.updatedAt, t) === '' ? '' : ` · ${relativeTime(task.updatedAt, t)}`}`}</dd></div>
                <div><dt>{t('board.modal.factVersion')}</dt><dd>{`v${String(task.version ?? 0)}${readyDetail.rev === undefined ? '' : ` · rev ${String(readyDetail.rev)}`}`}</dd></div>
              </dl>
              <StageRail task={task} t={t} />
              <div className="dshc-dm-deps">
                <div className="dshc-dm-deps-head">
                  <ModalIcon name="link" size={12} />
                  <span>{t('board.modal.deps')}</span>
                  <span className="dshc-dm-deps-count">{t('board.modal.depsCount', { deps: String((task.dependsOn ?? []).length), waiting: String((task.gatingWaitingFor ?? waitingFor(task)).length) })}</span>
                  {!depsEditable || depEditing ? null : (
                    <button
                      type="button"
                      className="dshc-dm-deps-edit"
                      title={t('board.modal.depsEditHint', { max: DEPENDS_ON_MAX })}
                      onClick={() => { setDepEditing(true) }}
                    >{t('board.modal.depsEdit')}</button>
                  )}
                </div>
                <DependencyRows task={task} state={state} t={t} {...(onDependencyMode !== undefined ? { onDependencyMode } : {})} />
                {depEditing && onSetDependencies !== undefined ? (
                  <DependencyEditor
                    key={`${task.id}:${String(task.version ?? 0)}`}
                    task={task}
                    state={state}
                    t={t}
                    onSave={onSetDependencies}
                    onCancel={() => { setDepEditing(false) }}
                  />
                ) : null}
              </div>
            </section>

            {currentConclusionTags.length === 0 ? null : (
              <section className="dshc-dm-section" ref={conclusionTagsRef}>
                <div className="dshc-dm-section-head">
                  <ModalIcon name="spark" size={14} />
                  <span className="dshc-dm-section-title">{t('board.conclusion.detail.title')}</span>
                  <span className="dshc-dm-section-count">{t('board.conclusion.detail.count', { count: String(currentConclusionTags.length) })}</span>
                </div>
                <ConclusionChips tags={currentConclusionTags} t={t} highlight={conclusionFocusTag} />
              </section>
            )}

            <section className="dshc-dm-section">
              <div className="dshc-dm-section-head">
                <ModalIcon name="folder" size={14} />
                <span className="dshc-dm-section-title">{t('board.modal.workspaceSection')}</span>
                <span className="dshc-dm-section-count">{t('board.modal.roundSessions', { round: task.round === undefined ? t('board.modal.roundNone') : formatRound(t, task.round), count: String(currentSessions.length) })}</span>
              </div>
              <p className="dshc-dm-section-sub">{t('board.modal.workspaceHint')}</p>
              {workspace.workspaceId === undefined || workspace.workspaceId === '' ? (
                <div className="dshc-dm-dep-note">{t('board.modal.workspaceUnbound')}</div>
              ) : (
                <div className="dshc-dm-entity-list">
                  <div
                    className="dshc-dm-entity"
                    role={task.round === undefined ? undefined : 'button'}
                    tabIndex={task.round === undefined ? undefined : 0}
                    title={task.round === undefined ? undefined : t('board.modal.workspaceJump', { round: String(task.round) })}
                    onClick={task.round === undefined ? undefined : () => { scrollToGroup(task.round ?? null) }}
                    onKeyDown={task.round === undefined ? undefined : event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        scrollToGroup(task.round ?? null)
                      }
                    }}
                  >
                    <span className="dshc-dm-entity-icon"><ModalIcon name="folder" size={13} /></span>
                    <span className="dshc-dm-entity-main">
                      <span className="dshc-dm-entity-title">
                        <b>{workspaceNameOf(state, workspace.workspaceId, t, workspace.workspaceId === task.workspaceId ? task.workspaceName : undefined)}</b>
                        {task.round === undefined ? <span className="dshc-dm-tag">{t('board.modal.workspaceSuggested')}</span> : <span className="dshc-dm-tag" data-tone="brand">{formatRound(t, task.round)}</span>}
                      </span>
                      <span className="dshc-dm-entity-sub" title={workspacePathOf(state, workspace.workspaceId)}>
                        {`${workspacePathOf(state, workspace.workspaceId) || t('board.modal.workspaceNoPath')} · ${task.round === undefined ? t('board.modal.workspaceSuggestedHint') : t('board.modal.workspaceTarget')}`}
                      </span>
                    </span>
                    <span className="dshc-dm-entity-action"><ModalIcon name={task.round === undefined ? 'info' : 'arrowDown'} size={12} /></span>
                  </div>
                </div>
              )}
              <div className="dshc-dm-entity-list">
                {currentSessions.length === 0 ? (
                  <div className="dshc-dm-dep-note">{task.round === undefined ? t('board.modal.sessionNoRound') : t('board.modal.sessionNone')}</div>
                ) : currentSessions.map((row, index) => {
                  const title = isUnnamedSession(row.sessionTitle)
                    ? (row.sessionId === undefined || row.sessionId === '' ? sessionDisplayTitle(row.sessionTitle, t) : shortSessionId(row.sessionId))
                    : (row.sessionTitle ?? '')
                  const primary = row.sessionId !== undefined && row.sessionId === task.primarySessionId
                  return (
                    <div
                      key={row.sessionId ?? `session_${String(index)}`}
                      className="dshc-dm-entity"
                      role={row.sessionId === undefined ? undefined : 'button'}
                      tabIndex={row.sessionId === undefined ? undefined : 0}
                      title={t('board.modal.sessionOpen')}
                      onClick={row.sessionId === undefined ? undefined : () => { openSession?.(row.sessionId ?? '') }}
                      onKeyDown={row.sessionId === undefined ? undefined : event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          openSession?.(row.sessionId ?? '')
                        }
                      }}
                    >
                      <span className="dshc-dm-entity-icon"><ModalIcon name="terminal" size={13} /></span>
                      <span className="dshc-dm-entity-main">
                        <span className="dshc-dm-entity-title">
                          <b>{title}</b>
                          {primary ? <span className="dshc-dm-tag" data-tone="brand">{t('board.drawer.primarySession')}</span> : null}
                          {row.status === undefined ? null : <span className="dshc-dm-tag">{t(`board.drawer.sessionStatus.${row.status}`)}</span>}
                        </span>
                        <span className="dshc-dm-entity-sub">
                          {`${workspaceNameOf(state, row.workspaceId, t, row.workspaceName)} · ${row.sessionId ?? ''}`}
                        </span>
                      </span>
                      <span className="dshc-dm-entity-action"><ModalIcon name="external" size={12} /></span>
                    </div>
                  )
                })}
              </div>
            </section>

            <section className="dshc-dm-section">
              <div className="dshc-dm-section-head">
                <ModalIcon name="checkCircle" size={14} />
                <span className="dshc-dm-section-title">{t('board.modal.acceptance')}</span>
                <span className="dshc-dm-section-count">{t('board.modal.acceptanceCount', {
                  round: task.round === undefined ? t('board.modal.roundNone') : formatRound(t, task.round),
                  good: String(acceptance.evidence),
                  total: String(acceptance.total),
                })}</span>
              </div>
              {currentAcceptance.length === 0 ? (
                <div className="dshc-dm-dep-note">{t('board.modal.acceptanceEmpty')}</div>
              ) : (
                <div className="dshc-dm-acc">
                  <div className="dshc-dm-acc-progress">
                    <div className="dshc-dm-acc-bar"><i style={{ width: `${String(acceptance.total === 0 ? 0 : Math.round((acceptance.evidence / acceptance.total) * 100))}%` }} data-warn={acceptance.evidence < acceptance.total ? 'true' : 'false'} /></div>
                    <span>{`${String(acceptance.evidence)}/${String(acceptance.total)} ${t('board.drawer.evidenceShort')}`}</span>
                  </div>
                  {currentAcceptance.map((row, index) => {
                    const good = row.state === 'evidence_present'
                    const evidence = row.evidence?.trim() ?? ''
                    const verify = row.verify?.trim() ?? ''
                    return (
                      <div className="dshc-dm-acc-row" key={row.id ?? String(index)} data-state={good ? 'present' : 'insufficient'}>
                        <span className="dshc-dm-acc-icon"><ModalIcon name={good ? 'checkCircle' : 'alert'} size={13} /></span>
                        <div className="dshc-dm-acc-main">
                          <p>{row.text ?? t('board.drawer.empty')}</p>
                          {evidence === '' ? <div className="dshc-dm-acc-evidence empty">{t('board.modal.evidenceEmpty')}</div> : <div className="dshc-dm-acc-evidence"><b>{t('board.drawer.evidence')}</b> {evidence}</div>}
                          {verify === '' ? null : <div className="dshc-dm-acc-verify"><span>{t('board.drawer.verify')}</span> {verify}</div>}
                        </div>
                      </div>
                    )
                  })}
                  {acceptance.insufficient > 0 ? <div className="dshc-dm-acc-note">{t('board.modal.evidenceGapNote')}</div> : null}
                </div>
              )}
            </section>

            <section className="dshc-dm-section">
              <div className="dshc-dm-section-head">
                <ModalIcon name="file" size={14} />
                <span className="dshc-dm-section-title">{t('board.modal.materials')}</span>
                <span className="dshc-dm-section-count">{t('board.modal.materialsCount', {
                  round: task.round === undefined ? t('board.modal.roundNone') : formatRound(t, task.round),
                  count: String(currentMaterials.length),
                })}</span>
              </div>
              {currentMaterials.length === 0
                ? <div className="dshc-dm-dep-note">{t('board.modal.materialsEmpty')}</div>
                : <MaterialRows materials={currentMaterials} t={t} onOpen={openMaterial} />}
              {materialNotice === null ? null : <p className="dshc-d-mat-notice" role="status">{materialNotice}</p>}
            </section>
          </aside>

          <section className="dshc-dm-timeline" aria-label={t('board.timeline.title')}>
            <div className="dshc-dm-timeline-toolbar">
              <div className="dshc-dm-timeline-title">
                <h2>{t('board.timeline.title')}</h2>
                <p>
                  {roundFilter === 'all'
                    ? t('board.timeline.summaryAll', { events: String(allCount), groups: String(groupCount) })
                    : t('board.timeline.summaryFiltered', { shown: String(filteredCount), total: String(allCount) })}
                  {allCount > 1 ? (
                    <span className="dshc-dm-jump">
                      <button type="button" onClick={scrollToTop}>{t('board.timeline.fromTop')}</button>
                      <span aria-hidden>·</span>
                      <button type="button" onClick={jumpToCurrent}>{t('board.timeline.jumpCurrent')}</button>
                    </span>
                  ) : null}
                </p>
              </div>
            </div>
            {allCount === 0 ? null : (
              <div className="dshc-dm-filter-row" role="group" aria-label={t('board.timeline.filterAria')}>
                <button type="button" className="dshc-dm-filter" data-active={roundFilter === 'all' ? 'true' : 'false'} aria-pressed={roundFilter === 'all'} onClick={() => { changeRoundFilter('all') }}>
                  {t('board.timeline.filterAll')}<span className="n">{allCount}</span>
                </button>
                {roundCounts.map(count => (
                  <button
                    key={count.round}
                    type="button"
                    className="dshc-dm-filter"
                    data-active={roundFilter === count.round ? 'true' : 'false'}
                    aria-pressed={roundFilter === count.round}
                    onClick={() => { changeRoundFilter(count.round) }}
                  >
                    {t('board.timeline.filterRound', { round: String(count.round) })}<span className="n">{count.count}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="dshc-dm-timeline-scroll" ref={timelineScrollRef}>
              {allCount === 0 ? (
                <TimelineEmpty task={task} t={t} onCopy={copyTaskId} onCancel={canCancel ? () => { onCancel(task) } : undefined} />
              ) : filteredCount === 0 ? (
                <div className="dshc-dm-empty dshc-dm-empty--filter">
                  <span className="dshc-dm-empty-icon"><ModalIcon name="info" size={18} /></span>
                  <h3>{t('board.timeline.filterEmptyTitle')}</h3>
                  <p>{t('board.timeline.filterEmptyBody', { round: String(roundFilter) })}</p>
                  <div className="dshc-dm-empty-actions">
                    <button type="button" className="dshc-button" onClick={() => { changeRoundFilter('all') }}><ModalIcon name="refresh" size={12} />{t('board.timeline.filterEmptyAction')}</button>
                  </div>
                </div>
              ) : (
                <React.Fragment>
                  {hiddenEventCount > 0 ? (
                    <button type="button" className="dshc-dm-load-more" onClick={() => { setVisibleRounds(value => value + 4) }}>
                      {t('board.timeline.loadOlder', { count: String(hiddenEventCount) })}
                    </button>
                  ) : null}
                  {visibleGroups.map(group => renderGroup(group.key, group.round, group.events))}
                  {allCount <= 2 && roundFilter === 'all' ? (
                    <div className="dshc-dm-small-hint"><ModalIcon name="info" size={12} /><span>{t('board.timeline.smallHint')}</span></div>
                  ) : null}
                  <div className="dshc-dm-end">{roundFilter === 'all' && hiddenEventCount > 0 ? t('board.timeline.loadHint') : t('board.timeline.loadedAll', { count: String(filteredCount) })}</div>
                </React.Fragment>
              )}
            </div>
          </section>
        </div>

        {renderCommentBar()}
        {renderFooter()}
      </section>

      {previewIndex >= 0 ? (
        <MaterialLightbox
          images={imageMaterials}
          index={previewIndex}
          t={t}
          onChange={index => { setPreviewId(imageMaterials[index]?.id ?? null) }}
          onClose={() => { setPreviewId(null) }}
        />
      ) : null}
      {fileMaterial === null ? null : <MaterialPreviewDialog material={fileMaterial} t={t} onClose={() => { setFileMaterial(null) }} />}
      {toast === null ? null : <div className="dshc-dm-toast" role="status">{toast}</div>}
    </React.Fragment>
  )
}

/** 空 timeline：解释原因 + 接下来三步 + 复制 ID / 取消入口。 */
function TimelineEmpty({ task, t, onCopy, onCancel }: {
  task: TaskView
  t: Translate
  onCopy: () => void
  onCancel: (() => void) | undefined
}): ReactNode {
  const draft = task.status === 'draft' || task.status === 'proposed'
  return (
    <div className="dshc-dm-empty">
      <span className="dshc-dm-empty-icon"><ModalIcon name="spark" size={21} /></span>
      <h3>{draft ? t('board.timeline.emptyTitleDraft') : t('board.timeline.emptyTitle')}</h3>
      <p>{draft ? t('board.timeline.emptyBodyDraft') : t('board.timeline.emptyBody')}</p>
      <div className="dshc-dm-next">
        <div className="dshc-dm-next-head">{t('board.timeline.emptyNext')}</div>
        {[1, 2, 3].map(step => (
          <div className="dshc-dm-next-step" key={step}>
            <span className="dshc-dm-step-index">{step}</span>
            <span>
              <b>{t(`board.timeline.step${String(step)}Title`)}</b>
              {' · '}
              {t(`board.timeline.step${String(step)}Body`)}
            </span>
          </div>
        ))}
      </div>
      <div className="dshc-dm-empty-actions">
        <button type="button" className="dshc-button" onClick={onCopy}><ModalIcon name="copy" size={12} />{t('board.modal.copyId')}</button>
        {onCancel === undefined ? null : <button type="button" className="dshc-button" data-variant="danger" onClick={onCancel}><ModalIcon name="close" size={12} />{t('board.action.cancel')}</button>}
      </div>
    </div>
  )
}

/** 一条 timeline 事件：角色 icon + 动作 chip + 风险 + 时间 + chevron；整卡点击展开。 */
function TimelineEvent({ item, task, state, t, expanded, onToggle, roundView, openSession, currentStatus, acceptNote }: {
  item: TaskTimelineView
  task: TaskView
  state: CommanderView
  t: Translate
  expanded: boolean
  onToggle: () => void
  roundView: TaskRoundView | undefined
  openSession: ((sessionId: string) => void) | undefined
  currentStatus: string | undefined
  acceptNote: TaskView['acceptNote']
}): ReactNode {
  const actor = timelineActorOf(item)
  const risk = timelineRiskOf(item)
  const summary = eventSummary(item, roundView, task, state, t, currentStatus)
  const impact = eventImpact(item, t)
  const quote = eventQuote(item)
  return (
    <article className="dshc-dm-event" data-actor={actor} data-type={item.type ?? ''} data-risk={risk ?? ''} data-expanded={expanded ? 'true' : 'false'}>
      <div className="dshc-dm-marker"><span className="dshc-dm-dot" data-actor={actor}><ModalIcon name={actorIcon(actor)} size={12} /></span></div>
      <div
        className="dshc-dm-event-body"
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        title={expanded ? t('board.timeline.collapse') : t('board.timeline.expand')}
        onClick={event => {
          if (event.target instanceof Element && event.target.closest('.dshc-dm-details, button, a, blockquote') !== null) return
          onToggle()
        }}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onToggle()
          }
        }}
      >
        <div className="dshc-dm-event-meta">
          <span className="dshc-dm-who" data-actor={actor}>{t(actorKey(actor))}</span>
          <span className="dshc-dm-kind" data-tone={risk ?? undefined}>{t(kindKey(item.type))}</span>
          {risk === null ? null : <span className="dshc-dm-risk" data-risk={risk}>{t(risk === 'danger' ? 'board.timeline.riskDanger' : 'board.timeline.riskWarning')}</span>}
          <span className="dshc-dm-time" title={formatAbsTime(item.at)}>
            <span className="abs">{formatAbsTime(item.at)}</span>
            <span className="sep" aria-hidden />
            <span className="rel">{relativeTime(item.at, t)}</span>
          </span>
          <span className="dshc-dm-chevron"><ModalIcon name="chevron" size={12} /></span>
        </div>
        <p className="dshc-dm-summary">{summary}</p>
        {quote === null ? null : <blockquote className="dshc-dm-quote">{quote}</blockquote>}
        {impact === null ? null : (
          <div className="dshc-dm-impact" data-tone={impact.tone}>
            <ModalIcon name={impact.tone === 'danger' || impact.tone === 'warning' ? 'alert' : impact.tone === 'success' ? 'check' : 'info'} size={11} />
            <span><b>{t('board.timeline.impact')}</b> {impact.text}</span>
          </div>
        )}
        {expanded ? (
          <EventDetails
            item={item}
            task={task}
            state={state}
            t={t}
            roundView={roundView}
            openSession={openSession}
            acceptNote={acceptNote}
          />
        ) : null}
      </div>
    </article>
  )
}

function eventQuote(item: TaskTimelineView): string | null {
  if (item.type === 'comment' || item.type === 'comment_reply') {
    const text = (item.text ?? '').trim()
    return text === '' ? null : text
  }
  if (item.type === 'continue_request' || item.type === 'rework') {
    const text = (item.text ?? '').split('：').slice(1).join('：').trim()
    return text === '' ? null : text
  }
  if (item.type === 'block' && item.reason !== undefined && item.reason !== '') return item.reason
  return null
}

function eventImpact(item: TaskTimelineView, t: Translate): { tone: 'danger' | 'warning' | 'success' | 'neutral' | 'brand'; text: string } | null {
  switch (item.type) {
    case 'status': {
      const to = item.changes?.find(change => change.field === 'status')?.after
      if (typeof to !== 'string') return null
      if (to === 'review') return { tone: 'warning', text: t('board.timeline.impactReview') }
      if (to === 'blocked') return { tone: 'danger', text: t('board.timeline.impactBlocked') }
      if (to === 'running') return { tone: 'brand', text: t('board.timeline.impactRunning') }
      return null
    }
    case 'report': {
      const gap = /证据不足\s*(\d+)/u.exec(item.text ?? '')?.[1]
      if (gap !== undefined && Number(gap) > 0) return { tone: 'warning', text: t('board.timeline.impactGap', { n: gap }) }
      if (/outcome=delivered/u.test(item.text ?? '')) return { tone: 'success', text: t('board.timeline.impactDelivered') }
      return null
    }
    case 'continue_request': return { tone: 'neutral', text: t('board.timeline.impactContinueRequest') }
    case 'set_dependencies': return { tone: 'neutral', text: t('board.timeline.impactDependencies') }
    case 'block': return { tone: 'danger', text: t('board.timeline.impactBlock') }
    case 'accept': return { tone: 'success', text: t('board.timeline.impactAccept') }
    case 'cancel': return { tone: 'danger', text: t('board.timeline.impactCancel') }
    case 'rework': return { tone: 'warning', text: t('board.timeline.impactRework') }
    case 'session_stop': return { tone: 'neutral', text: t('board.timeline.impactSessionStop') }
    default: return null
  }
}

function statusWord(value: string | undefined, t: Translate): string {
  return value === undefined ? '—' : t(statusLabelKey(value))
}

function eventSummary(item: TaskTimelineView, roundView: TaskRoundView | undefined, task: TaskView, state: CommanderView, t: Translate, currentStatus: string | undefined): ReactNode {
  const text = item.text ?? ''
  const round = item.round
  switch (item.type) {
    case 'created':
      return t('board.timeline.summary.created')
    case 'status': {
      const change = item.changes?.find(row => row.field === 'status')
      const to = change?.after
      if (typeof to === 'string') {
        if (to === 'review') return t('board.timeline.summary.statusReview')
        if (to === 'blocked') return t('board.timeline.summary.statusBlocked')
        if (to === 'running') return t('board.timeline.summary.statusRunning')
        return t('board.timeline.summary.statusOther', { before: statusWord(change?.before as string | undefined, t), after: statusWord(to, t) })
      }
      return text
    }
    case 'edit':
    case 'user_edit': {
      const rows = (item.changes ?? []).filter(change => (change.field ?? '') !== '')
      if (rows.length === 0) return text
      return (
        <React.Fragment>
          {rows.map((change, index) => (
            <React.Fragment key={`${change.field ?? ''}:${String(index)}`}>
              {index === 0 ? '' : t('board.timeline.summary.join')}
              {`${t(editFieldKey(change.field))}：`}
              {editValueLabel(change.field, change.before, t, state)}
              {' → '}
              <strong>{editValueLabel(change.field, change.after, t, state)}</strong>
            </React.Fragment>
          ))}
        </React.Fragment>
      )
    }
    case 'dispatch':
    case 'continue': {
      const target = roundView?.dispatch?.finalTarget
      const workspace = target?.workspaceId === undefined ? '' : workspaceNameOf(state, target.workspaceId, t, target.workspaceId === task.workspaceId ? task.workspaceName : undefined)
      const mode = target?.mode === 'attach' ? t('board.timeline.summary.modeAttach') : target?.mode === 'new' ? t('board.timeline.summary.modeNew') : ''
      return t(item.type === 'continue' ? 'board.timeline.summary.continue' : 'board.timeline.summary.dispatch', {
        round: String(round ?? 1), workspace: workspace === '' ? '—' : workspace, mode,
      })
    }
    case 'session_stop':
      return t('board.timeline.summary.sessionStop')
    case 'report': {
      const outcome = /outcome=([a-z_]+)/u.exec(text)?.[1]
      const acceptance = /验收\s*(\d+)\s*条/u.exec(text)?.[1]
      const materials = /材料\s*(\d+)\s*项/u.exec(text)?.[1]
      const gap = /证据不足\s*(\d+)/u.exec(text)?.[1]
      const lead = outcome === 'delivered' ? t('board.timeline.summary.reportDelivered')
        : outcome === 'partial' ? t('board.timeline.summary.reportPartial')
          : outcome === 'blocked' ? t('board.timeline.summary.reportBlocked')
            : outcome === 'no_progress' ? t('board.timeline.summary.reportNoProgress')
              : t('board.timeline.summary.reportGeneric')
      const bits: string[] = []
      if (acceptance !== undefined) bits.push(t('board.timeline.summary.reportAcceptance', { count: acceptance }))
      if (materials !== undefined) bits.push(t('board.timeline.summary.reportMaterials', { count: materials }))
      const head = bits.length === 0 ? t('board.timeline.summary.reportOnly', { lead }) : t('board.timeline.summary.reportHead', { lead, bits: bits.join(t('board.timeline.summary.join')) })
      return gap !== undefined && Number(gap) > 0
        ? <React.Fragment>{head}<strong>{t('board.timeline.summary.reportGap', { n: gap })}</strong>{t('board.timeline.summary.reportGapTail')}</React.Fragment>
        : head
    }
    case 'accept':
      return t(item.actor === 'commander' ? 'board.timeline.summary.acceptCommander' : 'board.timeline.summary.acceptUser', { round: String(round ?? 1) })
    case 'rework':
      return t('board.timeline.summary.rework')
    case 'continue_request':
      return t('board.timeline.summary.continueRequest', { status: statusWord(currentStatus, t) })
    case 'comment':
      return t('board.timeline.summary.comment')
    case 'comment_reply':
      return t('board.timeline.summary.commentReply')
    case 'set_dependencies': {
      const added = item.deps?.added ?? []
      const removed = item.deps?.removed ?? []
      const titleOf = (id: string): string => state.tasks.find(row => row.id === id)?.title ?? id
      const parts: string[] = []
      if (added.length > 0) parts.push(t('board.timeline.summary.depsAdded', { tasks: added.map(titleOf).join('、') }))
      if (removed.length > 0) parts.push(t('board.timeline.summary.depsRemoved', { tasks: removed.map(titleOf).join('、') }))
      return parts.length === 0 ? t('board.timeline.summary.depsEmpty') : t('board.timeline.summary.deps', { parts: parts.join(t('board.timeline.summary.depsJoin')) })
    }
    case 'block':
      return t('board.timeline.summary.block')
    case 'recover':
      return t('board.timeline.summary.recover')
    case 'cancel':
      return t('board.timeline.summary.cancel')
    default:
      return text
  }
}

/** 展开详情：结构化 payload + 审计原文。 */
function EventDetails({ item, task, state, t, roundView, openSession, acceptNote }: {
  item: TaskTimelineView
  task: TaskView
  state: CommanderView
  t: Translate
  roundView: TaskRoundView | undefined
  openSession: ((sessionId: string) => void) | undefined
  acceptNote: TaskView['acceptNote']
}): ReactNode {
  const raw = (
    <div className="dshc-dm-raw">{t('board.timeline.raw', { text: item.text ?? '' })}</div>
  )
  const head = (label: string): ReactNode => (
    <div className="dshc-dm-detail-head">
      <ModalIcon name="info" size={12} />
      <b>{label}</b>
      <span>{t('board.timeline.detailsSource')}</span>
    </div>
  )
  const grid = (children: ReactNode): ReactNode => <div className="dshc-dm-detail-grid">{children}</div>
  const cell = (key: string, value: ReactNode, mono = false): ReactNode => (
    <div className="dshc-dm-detail-cell" key={key}>
      <dt>{key}</dt>
      <dd data-mono={mono ? 'true' : undefined}>{value}</dd>
    </div>
  )
  const openButton = (sessionId: string | undefined): ReactNode => sessionId === undefined || sessionId === '' || openSession === undefined
    ? null
    : (
      <div className="dshc-dm-detail-actions">
        <button type="button" className="dshc-button" data-size="sm" onClick={() => { openSession(sessionId) }}>
          <ModalIcon name="terminal" size={12} />{t('board.timeline.details.openSession')}
        </button>
      </div>
    )

  switch (item.type) {
    case 'created':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.created'))}
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.taskId'), task.id, true)}
              {cell(t('board.timeline.details.createdAt'), `${formatAbsTime(task.createdAt)}${relativeTime(task.createdAt, t) === '' ? '' : ` · ${relativeTime(task.createdAt, t)}`}`)}
              {cell(t('board.timeline.details.initialStatus'), statusWord(task.status, t))}
              {cell(t('board.timeline.details.operator'), t('board.drawer.actor.commander'))}
            </React.Fragment>,
          )}
          {raw}
        </div>
      )
    case 'dispatch':
    case 'continue': {
      const dispatch = roundView?.dispatch
      const target = dispatch?.finalTarget
      const sessionId = target?.sessionId ?? item.sessionId
      return (
        <div className="dshc-dm-details">
          {head(t(item.type === 'continue' ? 'board.timeline.details.continueReceipt' : 'board.timeline.details.dispatchReceipt'))}
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.targetWorkspace'), target?.workspaceId === undefined ? '—' : workspaceNameOf(state, target.workspaceId, t, target.workspaceId === task.workspaceId ? task.workspaceName : undefined))}
              {cell(t('board.timeline.details.dispatchMode'), target?.mode === 'attach' ? t('board.timeline.details.modeAttach') : target?.mode === 'new' ? t('board.timeline.details.modeNew') : '—')}
              {cell(t('board.timeline.details.sessionId'), sessionId ?? '—', true)}
              {cell(t('board.timeline.details.result'), t(dispatch?.outcome === undefined ? 'board.drawer.outcome.confirmed' : `board.drawer.outcome.${dispatch.outcome}`))}
            </React.Fragment>,
          )}
          <div className="dshc-dm-detail-quote-label">{t('board.timeline.details.brief')} <span>· {t('board.timeline.details.briefHint')}</span></div>
          <blockquote className="dshc-dm-detail-quote" data-long="true">{dispatch?.brief === undefined || dispatch.brief === '' ? t('board.timeline.details.briefMissing') : dispatch.brief}</blockquote>
          {openButton(sessionId)}
          {raw}
        </div>
      )
    }
    case 'session_stop': {
      const session = roundView?.sessions.find(row => row.sessionId === item.sessionId)
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.sessionReply'))}
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.sessionId'), item.sessionId ?? '—', true)}
              {cell(t('board.timeline.details.sessionTitle'), session?.sessionTitle ?? t('board.drawer.unnamedSession'))}
              {cell(t('board.timeline.details.seq'), String(item.seq ?? '—'), true)}
              {cell(t('board.timeline.details.round'), formatRound(t, item.round))}
            </React.Fragment>,
          )}
          <div className="dshc-dm-detail-note" data-tone="neutral">{t('board.timeline.details.sessionReplyNote')}</div>
          {openButton(item.sessionId)}
          {raw}
        </div>
      )
    }
    case 'report': {
      const acceptance = roundView?.acceptance ?? []
      const materials = roundView?.materials ?? []
      const outcome = /outcome=([a-z_]+)/u.exec(item.text ?? '')?.[1]
      const gap = Number(/证据不足\s*(\d+)/u.exec(item.text ?? '')?.[1] ?? 0)
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.report'))}
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.outcome'), outcome === undefined ? '—' : `${outcome} · ${t(outcomeKey(outcome))}`)}
              {cell(t('board.timeline.details.acceptance'), t('board.timeline.details.acceptanceDetail', { count: String(acceptance.length), gap: String(gap) }))}
              {cell(t('board.timeline.details.materials'), t('board.timeline.details.materialsDetail', { count: String(materials.length) }))}
              {cell(t('board.timeline.details.round'), formatRound(t, item.round))}
            </React.Fragment>,
          )}
          {roundView?.reportSummary === undefined || roundView.reportSummary === '' ? null : (
            <React.Fragment>
              <div className="dshc-dm-detail-quote-label">{t('board.timeline.details.reportSummary')} <span>· {t('board.timeline.details.reportSummaryHint')}</span></div>
              <blockquote className="dshc-dm-detail-quote">{roundView.reportSummary}</blockquote>
            </React.Fragment>
          )}
          {roundView?.conclusionTags === undefined || roundView.conclusionTags.length === 0 ? null : (
            <ConclusionChips tags={roundView.conclusionTags} t={t} />
          )}
          {acceptance.length === 0 ? null : (
            <div className="dshc-dm-mini-acc">
              {acceptance.map((row, index) => (
                <div className="dshc-dm-mini-acc-row" data-state={row.state === 'insufficient' ? 'insufficient' : 'present'} key={row.id ?? String(index)}>
                  <ModalIcon name={row.state === 'insufficient' ? 'alert' : 'checkCircle'} size={11} />
                  <span>{row.text ?? t('board.drawer.empty')}{row.state === 'insufficient' ? ` ${t('board.timeline.details.evidenceMissing')}` : ''}</span>
                </div>
              ))}
            </div>
          )}
          {materials.length === 0 ? null : (
            <div className="dshc-dm-mini-mat">
              {materials.map((material, index) => (
                <span key={material.id ?? String(index)}><ModalIcon name={materialIcon(material.kind)} size={9} />{material.title ?? material.path ?? material.url ?? ''}</span>
              ))}
            </div>
          )}
          {gap > 0 ? <div className="dshc-dm-detail-note">{t('board.timeline.details.gapNote', { n: String(gap) })}</div> : null}
          {raw}
        </div>
      )
    }
    case 'continue_request':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.boardNote'))}
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.source'), t('board.timeline.details.sourceBoard'))}
              {cell(t('board.timeline.details.targetRound'), formatRound(t, item.round))}
              {cell(t('board.timeline.details.taskStatus'), t('board.timeline.details.keepStatus', { status: statusWord(task.status, t) }))}
              {cell(t('board.timeline.details.operator'), t('board.drawer.actor.user'))}
            </React.Fragment>,
          )}
          <div className="dshc-dm-detail-note" data-tone="neutral">{t('board.timeline.details.boardNoteHint')}</div>
          {raw}
        </div>
      )
    case 'set_dependencies':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.dependencies'))}
          <FieldDiff changes={item.changes ?? []} t={t} state={state} />
          <div className="dshc-dm-detail-note" data-tone="neutral">{t('board.timeline.details.depsHint')}</div>
          {raw}
        </div>
      )
    case 'edit':
    case 'user_edit':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.diff'))}
          <FieldDiff changes={item.changes ?? []} t={t} state={state} />
          {raw}
        </div>
      )
    case 'rework':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.rework'))}
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.round'), formatRound(t, item.round))}
              {cell(t('board.timeline.details.reworkedBy'), item.actor === 'commander' ? t('board.drawer.actor.commander') : t('board.drawer.actor.user'))}
              {cell(t('board.timeline.details.taskStatus'), t('board.timeline.details.keepStatus', { status: statusWord(task.status, t) }))}
              {cell(t('board.timeline.details.next'), t('board.timeline.details.nextContinue'))}
            </React.Fragment>,
          )}
          <blockquote className="dshc-dm-detail-quote">{item.text}</blockquote>
          <div className="dshc-dm-detail-note">{t('board.timeline.details.reworkNote')}</div>
          {raw}
        </div>
      )
    case 'status':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.status'))}
          <FieldDiff changes={item.changes ?? []} t={t} state={state} />
          <div className="dshc-dm-detail-note" data-tone="neutral">{t('board.timeline.details.statusHint')}</div>
          {raw}
        </div>
      )
    case 'accept':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.accept'))}
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.round'), formatRound(t, item.round))}
              {cell(t('board.timeline.details.confirmedBy'), item.actor === 'commander' ? t('board.drawer.actor.commander') : t('board.drawer.actor.user'))}
              {cell(t('board.timeline.details.result'), t('board.timeline.details.resultAccepted'))}
              {cell(t('board.timeline.details.downstream'), task.hasPendingDependents === true ? t('board.timeline.details.downstreamPending') : t('board.timeline.details.downstreamNone'))}
            </React.Fragment>,
          )}
          {acceptNote?.text === undefined || acceptNote.text === '' ? null : <blockquote className="dshc-dm-detail-quote">{acceptNote.text}</blockquote>}
          {raw}
        </div>
      )
    case 'block':
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.block'))}
          <div className="dshc-dm-detail-note" data-tone="danger">{item.reason ?? item.text ?? ''}</div>
          {grid(
            <React.Fragment>
              {cell(t('board.timeline.details.blockCode'), task.block?.code ?? '—', true)}
              {cell(t('board.timeline.details.since'), formatAbsTime(task.block?.since ?? item.at))}
              {cell(t('board.timeline.details.autoRetry'), t('board.timeline.details.never'))}
              {cell(t('board.timeline.details.next'), t('board.timeline.details.nextManual'))}
            </React.Fragment>,
          )}
          {raw}
        </div>
      )
    default:
      return (
        <div className="dshc-dm-details">
          {head(t('board.timeline.details.event'))}
          <blockquote className="dshc-dm-detail-quote">{item.text}</blockquote>
          {raw}
        </div>
      )
  }
}
