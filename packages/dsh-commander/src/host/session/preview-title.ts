// 注入消息的预览标题（会话里 turn-trigger 卡片折叠行的标题）。
//
// 设计口径（task `task_mxiojodt15ff63` 第 1 轮）：
// - 标题在**投递时**生成并写进 durable `user/message.source.previewTitle`，之后不再随任务改名；
// - 对象优先任务标题，过长按统一规则截断；取不到标题再退回短 id；
// - 只影响展示，不改注入正文、投递时机或任务数据。
import type { TaskStatus } from '../schema.ts'

/** 标题里任务对象的最大码点数（含省略号）；统一规则，避免长标题把卡片撑成多行。 */
export const PREVIEW_TITLE_OBJECT_MAX = 40

/** 注入类型 → 预览标题前缀。新增注入类型必须同时在这里登记。 */
export const INJECTION_PREVIEW_LABELS = {
  'task-continue': '任务续派',
  'task-comment': '任务评论',
  'task-unblocked': '依赖解锁',
  'task-handoff': '上游交接',
  'task-upstream-reopened': '上游返工',
  'task-dependency-blocked': '依赖取消',
  'task-upstream-blocked': '上游受阻',
  'task-dependencies-changed': '依赖变更',
  'task-status': '看板状态',
  'dispatch-confirm': '确认卡',
  'dispatch-timeout': '确认超时',
  'session-reply': '任务回报',
  'task-session-stopped': '工作会话停止',
  'task-auto-continue-exhausted': '自动继续未接管',
  'task-paused': '任务暂停',
  'commander-handoff': '轮换简报',
  'board-edit': '看板改动',
  'steer': '补充指令',
  'rotation-redirect': '换任转投',
  'rotation-notice': '换任提醒',
} as const

export type InjectionPreviewKind = keyof typeof INJECTION_PREVIEW_LABELS

/** 预览标题的对象（一般是一个任务）；`title` 为空时用 `id` 的短写。 */
export interface PreviewSubject {
  title?: string | undefined
  id?: string | undefined
}

/** 看板状态的中文短名（Host 侧固定文案；与标题一起在投递时固化）。 */
export const TASK_STATUS_LABELS: Readonly<Record<TaskStatus, string>> = {
  draft: '草案',
  proposed: '待派发',
  queued: '待运行',
  running: '运行中',
  blocked: '受阻',
  review: '待验收',
  done: '已验收',
  cancelled: '已取消',
  archived: '已归档',
}

/** 按码点截断，保留一个省略号；不会把代理对（emoji）切成半个。换行/连续空白压成一个空格。 */
export function truncatePreviewTitle(text: string, max = PREVIEW_TITLE_OBJECT_MAX): string {
  const chars = Array.from(String(text ?? '').replace(/\s+/gu, ' ').trim())
  if (chars.length <= max) return chars.join('')
  if (max <= 1) return '…'
  return `${chars.slice(0, max - 1).join('')}…`
}

/** 任务 id 的短写：`task_mxiojodt15ff63` → `#15ff63`。 */
export function shortTaskId(id: string | undefined): string {
  const value = String(id ?? '').trim()
  if (value === '') return ''
  return `#${value.length <= 6 ? value : value.slice(-6)}`
}

/** 标题对象：优先截断后的任务标题，否则短 id，再否则空串。 */
export function previewSubject(subject: PreviewSubject | undefined): string {
  const title = truncatePreviewTitle(subject?.title ?? '')
  return title !== '' ? title : shortTaskId(subject?.id)
}

/**
 * 生成固定格式的预览标题：`<类型> · <对象><后缀> · 第 N 轮`。
 * 统一模板：类型在前、任务对象居中、轮次固定放末尾（`round` 有值时追加）。
 * @param kind - 注入类型（决定前缀）。
 * @param subject - 任务标题 / 短 id；省略时只渲染类型、后缀与轮次。
 * @param suffix - 紧贴对象的短后缀（自带分隔符，例如 ` 待验收→已验收`、` 等2条`）。
 * @param round - 任务轮次；有值时在末尾追加 ` · 第 N 轮`，合法值缺省/非法按第 1 轮处理。
 */
export function buildInjectionPreviewTitle(
  kind: InjectionPreviewKind,
  subject?: PreviewSubject,
  suffix = '',
  round?: number,
): string {
  const label = INJECTION_PREVIEW_LABELS[kind]
  const object = previewSubject(subject)
  const tail = suffix.trim() === '' ? '' : suffix
  const roundTail = round === undefined ? '' : ` · ${previewRoundLabel(round)}`
  return object === '' ? `${label}${tail}${roundTail}` : `${label} · ${object}${tail}${roundTail}`
}

/** 轮次展示：`第 1 轮`；缺省/非法值按第 1 轮处理。 */
export function previewRoundLabel(round: number | undefined): string {
  const value = typeof round === 'number' && Number.isFinite(round) ? Math.max(1, Math.trunc(round)) : 1
  return `第 ${value} 轮`
}

/**
 * 任务回报的预览标题：`任务回报 · <任务标题> · 第 N 轮`。
 * 统一模板把轮次固定放末尾；对象仍按 40 码点截断，轮次不参与截断。
 * @param subject - 任务标题 / 短 id。
 * @param round - 任务当前轮次（`task.round`）。
 */
export function buildTaskReplyPreviewTitle(subject?: PreviewSubject, round?: number): string {
  return buildInjectionPreviewTitle('session-reply', subject, '', round ?? 1)
}

/**
 * 工作会话停止（对账补 review）的预览标题：`工作会话停止 · <任务标题> · 第 N 轮`。
 * 与 `任务回报` 同一版式（轮次在末尾）；避免又显示成「收到执行请求」。
 */
export function buildSessionStoppedPreviewTitle(subject?: PreviewSubject, round?: number): string {
  return buildInjectionPreviewTitle('task-session-stopped', subject, '', round ?? 1)
}

/**
 * watchdog 判定自动继续未接管后的预览标题：`自动继续未接管 · <任务标题> · 第 N 轮`。
 */
export function buildRecoveryExhaustedPreviewTitle(subject?: PreviewSubject, round?: number): string {
  return buildInjectionPreviewTitle('task-auto-continue-exhausted', subject, '', round ?? 1)
}

/**
 * 人暂停（看板 pause → manual block）的预览标题：`任务暂停 · <任务标题> · 第 N 轮`。
 * 与 `任务回报`/`工作会话停止` 同一版式；只在 pause 单独一条待注入时使用，
 * 与其它人工状态变更合并时仍用 `看板状态` 标题。
 */
export function buildTaskPausedPreviewTitle(subject?: PreviewSubject, round?: number): string {
  return buildInjectionPreviewTitle('task-paused', subject, '', round ?? 1)
}

/** 状态迁移的展示短名：`待验收→已验收`。 */
export function statusTransitionLabel(from: TaskStatus, to: TaskStatus): string {
  return `${TASK_STATUS_LABELS[from] ?? from}→${TASK_STATUS_LABELS[to] ?? to}`
}

/** 一条看板状态变更的标题输入（`taskId` 用于标题缺失时退回短 id）。 */
export interface StatusPreviewEntry {
  taskId: string
  title?: string | undefined
  from: TaskStatus
  to: TaskStatus
  /** 变更时间；有值时按与注入正文相同的顺序（早→晚）取第一条。 */
  at?: number | undefined
}

/**
 * 合并后的看板状态通知标题：
 * - 单条：`看板状态 · <任务标题> 待验收→已验收`
 * - 多条：`看板状态 · <第一条任务标题> <迁移> 等N项`
 *   （条目顺序由调用方按时间排好，与注入正文一致）。
 */
export function buildTaskStatusPreviewTitle(entries: readonly StatusPreviewEntry[]): string {
  if (entries.length === 0) return INJECTION_PREVIEW_LABELS['task-status']
  const ordered = entries.every((entry) => typeof entry.at === 'number')
    ? [...entries].sort((left, right) => (left.at as number) - (right.at as number) || left.taskId.localeCompare(right.taskId))
    : entries
  const first = ordered[0] as StatusPreviewEntry
  const more = entries.length > 1 ? ` 等${entries.length}项` : ''
  return buildInjectionPreviewTitle(
    'task-status',
    { title: first.title, id: first.taskId },
    ` ${statusTransitionLabel(first.from, first.to)}${more}`,
  )
}

/** 一条依赖变更的标题输入（`taskId` 用于标题缺失时退回短 id）。 */
export interface DependencyChangedPreviewEntry {
  taskId: string
  title?: string | undefined
  at?: number | undefined
  round?: number | undefined
}

/**
 * 看板人工依赖变更通知标题：
 * - 单条：`依赖变更 · <任务标题> · 第 N 轮`
 * - 多条：`依赖变更 · <第一条任务标题> 等N项 · 第 N 轮`
 *   （条目顺序由调用方按时间排好，与注入正文一致；轮次取第一条）。
 */
export function buildTaskDependenciesPreviewTitle(entries: readonly DependencyChangedPreviewEntry[]): string {
  if (entries.length === 0) return INJECTION_PREVIEW_LABELS['task-dependencies-changed']
  const ordered = entries.every((entry) => typeof entry.at === 'number')
    ? [...entries].sort((left, right) => (left.at as number) - (right.at as number) || left.taskId.localeCompare(right.taskId))
    : entries
  const first = ordered[0] as DependencyChangedPreviewEntry
  const more = entries.length > 1 ? ` 等${entries.length}项` : ''
  return buildInjectionPreviewTitle(
    'task-dependencies-changed',
    { title: first.title, id: first.taskId },
    more,
    first.round ?? 1,
  )
}
