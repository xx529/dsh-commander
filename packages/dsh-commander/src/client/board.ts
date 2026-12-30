/**
 * Moment-of-board pure helpers (M2, docs/architecture/m2m3-contract-patch.md §2).
 *
 * The board page renders five columns from the snapshot `tasks`; this module
 * owns the column mapping, legal human transitions, drag/drop payloads and
 * card formatting so they can be unit-tested without a DOM.
 */
import type {
  BoardEditView, BoardPatchRequest, BoardReadMap, BoardTaskReadRecord, CapabilityEnabledItem, ConclusionTagView, ReportMaterialView, TaskAcceptanceRoundView, TaskAcceptanceView, TaskDetailView, TaskDispatchDetailView,
  TaskDependencyEdgeView, TaskSessionLinkView, TaskTimelineView, TaskView,
} from './types'
export type { BoardReadMap, BoardTaskReadRecord } from './types'

/** Board column identifiers (five fixed columns + trash tab; task-state-machine-final §8.1). */
export type BoardColumnId = 'proposed' | 'running' | 'blocked' | 'review' | 'done'
/** Special bucket rendered as a tab/drawer instead of a column. */
export type BoardBucket = BoardColumnId | 'trash' | 'unknown'

/** One rendered board column. */
export interface BoardColumn {
  id: BoardColumnId
  /** Locale key of the column heading. */
  labelKey: string
  /** Task statuses that land in this column. */
  statuses: readonly string[]
}

/**
 * The five columns in product order. There is no drag/drop: status moves
 * through tools/human routes. `queued` is a display merge into 运行中; the
 * state machine keeps it as a distinct status.
 */
export const BOARD_COLUMNS: readonly BoardColumn[] = [
  { id: 'proposed', labelKey: 'board.column.proposed', statuses: ['draft', 'proposed'] },
  { id: 'running', labelKey: 'board.column.running', statuses: ['queued', 'running'] },
  { id: 'blocked', labelKey: 'board.column.blocked', statuses: ['blocked'] },
  { id: 'review', labelKey: 'board.column.review', statuses: ['review'] },
  { id: 'done', labelKey: 'board.column.done', statuses: ['done'] },
]

/** Statuses shown in the trash tab (archived/cancelled). */
export const TRASH_STATUSES = ['archived', 'cancelled'] as const

/** One column's live task count for the floating-ball hover bubble. */
export interface BoardColumnCount {
  id: BoardColumnId
  count: number
}

/**
 * Aggregate snapshot tasks into the five board columns.
 *
 * Draft+proposed share 待派发; queued+running share 运行中. Cancelled/archived
 * (trash) and unknown statuses are excluded, matching what the board renders.
 * Zero counts are kept so the caller can decide to hide them; the badge
 * component only renders non-zero.
 * @param tasks - snapshot task rows (`state.tasks`, refreshed by the store SSE).
 * @returns five entries in product order.
 */
export function boardColumnCounts(tasks: readonly Pick<TaskView, 'status'>[]): BoardColumnCount[] {
  const counts: Record<BoardColumnId, number> = { proposed: 0, running: 0, blocked: 0, review: 0, done: 0 }
  for (const task of tasks) {
    const column = boardColumnOf(task.status)
    if (column === 'trash' || column === 'unknown') continue
    counts[column] += 1
  }
  return BOARD_COLUMNS.map(column => ({ id: column.id, count: counts[column.id] }))
}

/** Map a task status onto its column (or trash/unknown). */
export function boardColumnOf(status: string | undefined): BoardBucket {
  if (status === undefined) return 'unknown'
  for (const column of BOARD_COLUMNS) {
    if (column.statuses.includes(status)) return column.id
  }
  if ((TRASH_STATUSES as readonly string[]).includes(status)) return 'trash'
  return 'unknown'
}

/** Valid priority values for the priority editor. */
export const BOARD_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const

/** Locale key for a priority pill. */
export function priorityLabelKey(priority: string | undefined): string {
  switch (priority) {
    case 'low':
    case 'normal':
    case 'high':
    case 'urgent':
      return `board.priority.${priority}`
    default:
      return 'board.priority.normal'
  }
}

/** Locale key for a board status pill (same keys as the panel's task strip). */
export function statusLabelKey(status: string | undefined): string {
  if (status === undefined) return 'task.status.other'
  return `task.status.${status}`
}

/** Mint a `edit_<32hex>` id for one board edit (m2m3 patch §2.4). */
export function newEditId(prefix = 'edit'): string {
  // Contract: `edit_<32hex>` → 16 random bytes rendered as 32 hex characters.
  return `${prefix}_${randomHex(16)}`
}

/** Mint a request id matching the global `[A-Za-z0-9_-]{8,64}` rule. */
export function newBoardRequestId(): string {
  return `req_board_${randomHex(8)}`
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount)
  const cryptoObject = typeof globalThis.crypto === 'object' && globalThis.crypto !== null ? globalThis.crypto : undefined
  if (cryptoObject !== undefined && typeof cryptoObject.getRandomValues === 'function') {
    cryptoObject.getRandomValues(bytes)
  } else {
    for (let index = 0; index < byteCount; index += 1) bytes[index] = Math.floor(Math.random() * 256)
  }
  let token = ''
  for (const byte of bytes) token += byte.toString(16).padStart(2, '0')
  return token
}

/** Build the exact `PATCH /commander/board/tasks/:id` body. */
export function buildBoardPatch(
  field: BoardPatchRequest['field'],
  value: string,
  ids: { editId?: string; requestId?: string } = {},
): BoardPatchRequest {
  return {
    field,
    value,
    editId: ids.editId ?? newEditId(),
    requestId: ids.requestId ?? newBoardRequestId(),
  }
}

/**
 * 任务排序（回收站/同日内）：创建时间升序（最早在上），同毫秒按 id 升序保证稳定。
 *
 * 旧快照/旧 Host 缺 `createdAt` 时退到 `updatedAt`（近似创建先后），最后仍用 id
 * 兜底；纯函数，列内滚动/筛选/高亮都只读顺序，不改变行为。
 */
function compareTaskCreatedAt(a: TaskView, b: TaskView): number {
  const created = (a.createdAt ?? a.updatedAt ?? 0) - (b.createdAt ?? b.updatedAt ?? 0)
  return created !== 0 ? created : a.id.localeCompare(b.id)
}

/** 创建时间降序（最新在上），同毫秒按 id 升序保证稳定。 */
function compareTaskCreatedAtDesc(a: TaskView, b: TaskView): number {
  const created = (b.createdAt ?? b.updatedAt ?? 0) - (a.createdAt ?? a.updatedAt ?? 0)
  return created !== 0 ? created : a.id.localeCompare(b.id)
}

/**
 * 列内排序键：卡片进入当前状态的时间（`statusEnteredAt`，Host 在每次状态迁移时写入）。
 *
 * 待派发列按创建时间；旧 Host 缺字段时：draft/proposed 退到 createdAt，其余退到
 * updatedAt/lastActivityAt。reportPending 置位/清除与未读/已读变化不参与排序。
 */
export function boardStatusEnteredAt(
  task: Pick<TaskView, 'status' | 'statusEnteredAt' | 'createdAt' | 'updatedAt' | 'lastActivityAt'>,
): number {
  if (typeof task.statusEnteredAt === 'number' && Number.isFinite(task.statusEnteredAt)) return task.statusEnteredAt
  if (task.status === 'draft' || task.status === 'proposed') return task.createdAt ?? task.updatedAt ?? 0
  return task.updatedAt ?? task.lastActivityAt ?? task.createdAt ?? 0
}

/** 进入状态时间降序；同值退到创建时间降序，再按 id 升序保持稳定。 */
function compareStatusEnteredAtDesc(a: TaskView, b: TaskView): number {
  const entered = boardStatusEnteredAt(b) - boardStatusEnteredAt(a)
  return entered !== 0 ? entered : compareTaskCreatedAtDesc(a, b)
}

/** 待派发列（draft+proposed）：创建时间降序，同毫秒按 id 升序。 */
export function sortProposedColumnTasks(tasks: readonly TaskView[]): TaskView[] {
  return [...tasks].sort(compareTaskCreatedAtDesc)
}

/** Sort one non-proposed column: status entry time descending, creation/id on ties. */
export function sortColumnTasks(tasks: readonly TaskView[]): TaskView[] {
  return [...tasks].sort(compareStatusEnteredAtDesc)
}

/* ---------------------------------------------------------------------------
 * Board filters (priority / workspace / time, AND-combined)
 *
 * Client-only view state: filtering never mutates tasks or status semantics; the
 * same rows feed the columns and their counts, so a filtered board stays
 * internally consistent. All helpers are pure and take `now` explicitly so the
 * relative ranges are testable without freezing the clock.
 * ------------------------------------------------------------------------- */

/** Which timestamp a time filter reads. */
export type BoardTimeField = 'created' | 'updated'
/** Quick relative range, or a custom local-date range. */
export type BoardTimeRange = 'all' | 'today' | '7d' | '30d' | 'custom'

/**
 * 「未设置」筛选值：需求为空 / 未绑定会话时使用。
 *
 * 空串已经表示「该维度不筛选」，所以「筛未设置」需要单独的保留值。
 */
export const BOARD_FILTER_UNSET = '__dshc_filter_unset__'

/**
 * Board filter state. Empty string / `all` / empty array = that dimension is not constrained.
 *
 * `workspaceIds` 是唯一的集合维度：多选是并集（任务工作区在集合内即命中）；空数组 = 全部。
 * 这是纯 Client 视图状态，不进任务数据、不进 Host 契约。
 */
export interface BoardFilter {
  /** Exact priority, '' = every priority. */
  priority: string
  /** Selected workspace ids (union); [] = every workspace. */
  workspaceIds: string[]
  /** Exact session id; `BOARD_FILTER_UNSET` = 未绑定会话; '' = every session. */
  sessionId: string
  /** 归一化后的需求名（`boardRequirementKey`）; `BOARD_FILTER_UNSET` = 未设需求; '' = every requirement. */
  requirement: string
  /** 关键词模糊匹配（标题 / 需求 / 会话标题，大小写不敏感子串）；'' = 不筛选。 */
  keyword: string
  timeField: BoardTimeField
  timeRange: BoardTimeRange
  /** Custom range start (`YYYY-MM-DD`, local), inclusive. */
  from: string
  /** Custom range end (`YYYY-MM-DD`, local), inclusive. */
  to: string
  /**
   * 是否显示全部对话：默认 false = 只显示 commander 派发的任务（等同旧行为）。
   * true 时「运行中」列额外显示用户直接发起的非 commander 会话（running / 完成未读）。
   * 纯 Client 视图状态；不持久化，每次打开看板回到 false。
   */
  showAllSessions: boolean
}

/** No filters active. */
export const EMPTY_BOARD_FILTER: BoardFilter = {
  priority: '',
  workspaceIds: [],
  sessionId: '',
  requirement: '',
  keyword: '',
  timeField: 'created',
  timeRange: 'all',
  from: '',
  to: '',
  showAllSessions: false,
}

/** Whether any dimension is constrained (time field alone does not count). */
export function hasBoardFilter(filter: BoardFilter): boolean {
  return filter.priority !== ''
    || filter.workspaceIds.length > 0
    || filter.sessionId !== ''
    || filter.requirement !== ''
    || normalizeBoardKeyword(filter.keyword) !== ''
    || filter.timeRange !== 'all'
}

/** 当前生效的筛选维度数（工作区多选算一项；隐藏列作为一项；时间字段单独变化不算筛选）。 */
export function boardFilterActiveCount(filter: BoardFilter, hiddenColumnCount = 0): number {
  return (filter.priority !== '' ? 1 : 0)
    + (filter.workspaceIds.length > 0 ? 1 : 0)
    + (filter.sessionId !== '' ? 1 : 0)
    + (filter.requirement !== '' ? 1 : 0)
    + (normalizeBoardKeyword(filter.keyword) !== '' ? 1 : 0)
    + (filter.timeRange !== 'all' ? 1 : 0)
    + (hiddenColumnCount > 0 ? 1 : 0)
}

/** Parse a local `YYYY-MM-DD` date into the start of that day; undefined when invalid. */
export function parseBoardFilterDate(value: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value)
  if (match === null) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  // Reject rollovers such as 2026-02-31.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined
  return date.getTime()
}

function startOfLocalDay(at: number): number {
  const date = new Date(at)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function shiftLocalDays(at: number, days: number): number {
  const date = new Date(at)
  date.setDate(date.getDate() + days)
  return date.getTime()
}

/** Resolve the filter's time range into a half-open local `[from, to)` window. */
export function boardFilterTimeBounds(filter: BoardFilter, now = Date.now()): { from?: number; to?: number } {
  const today = startOfLocalDay(now)
  switch (filter.timeRange) {
    case 'all':
      return {}
    case 'today':
      return { from: today }
    case '7d':
      return { from: shiftLocalDays(today, -6) }
    case '30d':
      return { from: shiftLocalDays(today, -29) }
    case 'custom': {
      const from = parseBoardFilterDate(filter.from)
      const toStart = parseBoardFilterDate(filter.to)
      return {
        ...(from !== undefined ? { from } : {}),
        ...(toStart !== undefined ? { to: shiftLocalDays(toStart, 1) } : {}),
      }
    }
  }
}

/** Timestamp a task is filtered by (`created` falls back to updatedAt and vice versa). */
export function boardFilterTaskTime(task: TaskView, field: BoardTimeField): number | undefined {
  const created = task.createdAt ?? task.updatedAt
  const updated = task.updatedAt ?? task.lastActivityAt ?? task.createdAt
  const value = field === 'created' ? created : updated
  return value === undefined || !Number.isFinite(value) || value <= 0 ? undefined : value
}

/* ---------------------------------------------------------------------------
 * 关键词模糊匹配（标题 / 需求 / 会话标题）
 *
 * 只看快照字段：标题取 `task.title`，需求取与卡片同源的归一化键，会话标题取
 * `task.primarySessionTitle`，缺失时查调用方传入的会话标题索引（`workSessions`
 * 或看板会话筛选的同一份索引）。大小写不敏感，中文按子串匹配；纯函数。
 * ------------------------------------------------------------------------- */

/** 归一化关键词：去首尾空白；全空白等于不筛选。 */
export function normalizeBoardKeyword(value: string | undefined): string {
  return (value ?? '').trim()
}

/** One piece of text split by keyword hits (for optional inline highlighting). */
export interface BoardKeywordSegment {
  text: string
  hit: boolean
}

/**
 * 把文本按关键词切成命中/未命中片段（大小写不敏感，返回所有出现位置）。
 * 关键词为空时返回单段未命中；文本为空时返回空数组。
 */
export function boardKeywordSegments(text: string, keyword: string): BoardKeywordSegment[] {
  if (text === '') return []
  const needle = normalizeBoardKeyword(keyword)
  if (needle === '') return [{ text, hit: false }]
  const haystack = text.toLowerCase()
  const lowered = needle.toLowerCase()
  const segments: BoardKeywordSegment[] = []
  let index = 0
  while (index < text.length) {
    const found = haystack.indexOf(lowered, index)
    if (found < 0) {
      segments.push({ text: text.slice(index), hit: false })
      break
    }
    if (found > index) segments.push({ text: text.slice(index, found), hit: false })
    segments.push({ text: text.slice(found, found + needle.length), hit: true })
    index = found + needle.length
  }
  return segments
}

/** 关键词检索的三处文本（与卡片展示同源）。 */
export interface BoardKeywordFields {
  title: string
  requirement: string
  sessionTitle: string
}

/** 取一张卡参与关键词匹配的三个字段；会话标题缺失时用传入的标题索引兜底。 */
export function boardKeywordFields(
  task: Pick<TaskView, 'title' | 'requirement' | 'primarySessionId' | 'primarySessionTitle'>,
  sessionTitles?: ReadonlyMap<string, string>,
): BoardKeywordFields {
  const sessionId = task.primarySessionId ?? ''
  const ownTitle = (task.primarySessionTitle ?? '').trim()
  const indexedTitle = sessionId === '' ? '' : (sessionTitles?.get(sessionId) ?? '').trim()
  return {
    title: task.title ?? '',
    requirement: boardRequirementKey(task.requirement) ?? '',
    sessionTitle: ownTitle !== '' ? ownTitle : indexedTitle,
  }
}

/** 关键词是否命中该卡的任一字段；关键词为空时不构成约束（返回 false 供调用方短路）。 */
export function boardKeywordMatch(
  task: Pick<TaskView, 'title' | 'requirement' | 'primarySessionId' | 'primarySessionTitle'>,
  keyword: string,
  sessionTitles?: ReadonlyMap<string, string>,
): boolean {
  const needle = normalizeBoardKeyword(keyword).toLowerCase()
  if (needle === '') return false
  const fields = boardKeywordFields(task, sessionTitles)
  return [fields.title, fields.requirement, fields.sessionTitle]
    .some(text => text.toLowerCase().includes(needle))
}

/** Whether one task passes every active filter dimension (AND). */
export function matchesBoardFilter(
  task: TaskView,
  filter: BoardFilter,
  now = Date.now(),
  sessionTitles?: ReadonlyMap<string, string>,
): boolean {
  if (filter.priority !== '' && (task.priority ?? 'normal') !== filter.priority) return false
  if (filter.workspaceIds.length > 0 && !filter.workspaceIds.includes(task.workspaceId ?? '')) return false
  if (filter.sessionId !== '') {
    const sessionId = task.primarySessionId ?? ''
    if (filter.sessionId === BOARD_FILTER_UNSET ? sessionId !== '' : sessionId !== filter.sessionId) return false
  }
  if (filter.requirement !== '') {
    const requirement = boardRequirementKey(task.requirement)
    if (filter.requirement === BOARD_FILTER_UNSET ? requirement !== undefined : requirement !== filter.requirement) return false
  }
  if (normalizeBoardKeyword(filter.keyword) !== '' && !boardKeywordMatch(task, filter.keyword, sessionTitles)) return false
  const bounds = boardFilterTimeBounds(filter, now)
  if (bounds.from === undefined && bounds.to === undefined) return true
  const at = boardFilterTaskTime(task, filter.timeField)
  if (at === undefined) return false
  if (bounds.from !== undefined && at < bounds.from) return false
  if (bounds.to !== undefined && at >= bounds.to) return false
  return true
}

/** Apply the board filters; order is preserved (columns sort afterwards). */
export function filterBoardTasks(
  tasks: readonly TaskView[],
  filter: BoardFilter,
  now = Date.now(),
  sessionTitles?: ReadonlyMap<string, string>,
): TaskView[] {
  if (!hasBoardFilter(filter)) return [...tasks]
  return tasks.filter(task => matchesBoardFilter(task, filter, now, sessionTitles))
}

/** One workspace option in the filter bar. */
export interface BoardWorkspaceOption {
  id: string
  name: string
}

/** Workspaces that currently have a visible board card, sorted by display name. */
/** 可读工作区名：空串或与 workspaceId 相同的占位都不算可读名称。 */
export function readableWorkspaceName(value: unknown, workspaceId?: string): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.trim()
  if (name === '') return undefined
  const id = typeof workspaceId === 'string' ? workspaceId.trim() : ''
  if (id !== '' && name === id) return undefined
  return name
}

/**
 * 工作区展示名（看板/抽屉/回收站共用）：
 * 1) 快照 workspaces 里的可读 name；2) Host/历史下发到任务/会话上的 workspaceName；
 * 3) 都取不到时用本地化的「未知工作区」占位，绝不把裸 workspaceId 直接显示出来。
 */
export function workspaceDisplayName(
  workspaces: readonly { id: string; name?: string }[],
  workspaceId: string | undefined,
  options: { name?: string | undefined; unknown?: string; unset?: string } = {},
): string {
  const id = typeof workspaceId === 'string' ? workspaceId.trim() : ''
  if (id === '') return options.unset ?? '—'
  const row = workspaces.find((workspace) => workspace.id === id)
  const readable = readableWorkspaceName(row?.name, id) ?? readableWorkspaceName(options.name, id)
  return readable ?? options.unknown ?? '未知工作区'
}

export function boardWorkspaceOptions(
  tasks: readonly TaskView[],
  workspaces: readonly { id: string; name?: string }[],
  unknownLabel = '未知工作区',
): BoardWorkspaceOption[] {
  const names = new Map(workspaces.map(workspace => [workspace.id, workspace.name?.trim() ?? '']))
  const hints = new Map<string, string>()
  for (const task of boardVisibleTasks(tasks)) {
    const id = task.workspaceId ?? ''
    if (id === '') continue
    const hint = readableWorkspaceName(task.workspaceName, id)
    if (hint !== undefined && !hints.has(id)) hints.set(id, hint)
  }
  const ids: string[] = []
  for (const task of boardVisibleTasks(tasks)) {
    const id = task.workspaceId ?? ''
    if (id !== '' && !ids.includes(id)) ids.push(id)
  }
  return ids
    .map((id) => ({
      id,
      name: readableWorkspaceName(names.get(id), id) ?? hints.get(id) ?? unknownLabel,
    }))
    .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
}

/**
 * 工作区多选下拉的选项：仍从「当前有可见卡的工作区」生成；已选中但暂时没有卡
 * （例如筛选后快照变化）的工作区追加在末尾，用 id 兜底展示，保证仍可取消勾选。
 */
export function boardWorkspaceFilterOptions(
  tasks: readonly TaskView[],
  workspaces: readonly { id: string; name?: string }[],
  selectedIds: readonly string[] = [],
  unknownLabel = '未知工作区',
): BoardWorkspaceOption[] {
  const options = boardWorkspaceOptions(tasks, workspaces, unknownLabel)
  const known = new Set(options.map(option => option.id))
  for (const id of selectedIds) {
    if (id === '' || known.has(id)) continue
    known.add(id)
    const row = workspaces.find(workspace => workspace.id === id)
    options.push({ id, name: readableWorkspaceName(row?.name, id) ?? unknownLabel })
  }
  return options
}

/** 多选摘要文案：0 = 全部、1 = 工作区名、N = 本地化的「N 个工作区」。 */
export interface BoardWorkspaceFilterTexts {
  all: string
  many: (count: number) => string
  unknown?: string
}

/** 触发按钮摘要 + hover 名单（名单用于 title，不改可见文本）。 */
export interface BoardWorkspaceFilterSummary {
  label: string
  names: string[]
}

/** 纯函数：工作区多选摘要把 id 映射成展示名；未知 id 用 id 兜底。 */
export function boardWorkspaceFilterSummary(
  workspaceIds: readonly string[],
  options: readonly BoardWorkspaceOption[],
  texts: BoardWorkspaceFilterTexts,
): BoardWorkspaceFilterSummary {
  if (workspaceIds.length === 0) return { label: texts.all, names: [] }
  const namesById = new Map(options.map(option => [option.id, option.name.trim()]))
  const names = workspaceIds.map(id => {
    const name = namesById.get(id) ?? ''
    return name === '' ? (texts.unknown ?? '未知工作区') : name
  })
  const only = names.length === 1 ? names[0] : undefined
  return {
    label: only ?? texts.many(names.length),
    names,
  }
}

/**
 * 勾选/取消一个工作区（多选下拉的每一行）。
 * 返回新数组；空 id 不写筛选。顺序保持勾选顺序，便于摘要与 hover 名单稳定。
 */
export function toggleBoardWorkspaceSelection(workspaceIds: readonly string[], id: string): string[] {
  if (id === '') return [...workspaceIds]
  return workspaceIds.includes(id)
    ? workspaceIds.filter(current => current !== id)
    : [...workspaceIds, id]
}

/** One selectable value in the session / requirement filter bar. */
export interface BoardFilterOption {
  /** 写入 `BoardFilter` 的值（需求名、sessionId 或 `BOARD_FILTER_UNSET`）。 */
  value: string
  /** 展示名；`none` 选项为空串，由 UI 用本地化文案兜底。 */
  name: string
  /** 「未绑定会话」/「未设需求」分组。 */
  none?: boolean
}

/**
 * 会话筛选选项：从看板可见卡的主会话去重，名字取快照标题（`primarySessionTitle`）
 * → `workSessions[].title` 索引 → `#尾号`；有未绑定会话的卡时追加「未绑定会话」。
 *
 * 只读快照，不发起会话读取。
 */
export function boardSessionFilterOptions(
  tasks: readonly TaskView[],
  index: BoardSessionIndex,
): BoardFilterOption[] {
  const names = new Map<string, string>()
  let hasUnbound = false
  for (const task of tasks) {
    const sessionId = task.primarySessionId ?? ''
    if (sessionId === '') {
      hasUnbound = true
      continue
    }
    if (names.has(sessionId)) continue
    const title = (task.primarySessionTitle ?? '').trim() || (index.titles.get(sessionId) ?? '').trim()
    names.set(sessionId, title === '' ? `#${sessionId.slice(-4)}` : title)
  }
  const options: BoardFilterOption[] = [...names.entries()]
    .map(([value, name]) => ({ value, name }))
    .sort((left, right) => left.name.localeCompare(right.name) || left.value.localeCompare(right.value))
  if (hasUnbound) options.push({ value: BOARD_FILTER_UNSET, name: '', none: true })
  return options
}

/** 需求筛选选项：现有需求名（归一化去重排序）+ 有未设需求卡时的「未设需求」。 */
export function boardRequirementFilterOptions(tasks: readonly TaskView[]): BoardFilterOption[] {
  const options: BoardFilterOption[] = boardRequirementOptions(tasks).map(name => ({ value: name, name }))
  if (tasks.some(task => boardRequirementKey(task.requirement) === undefined)) {
    options.push({ value: BOARD_FILTER_UNSET, name: '', none: true })
  }
  return options
}

/**
 * 点卡片字段 = 把该维度设成这个值；再点同一处的同一个值 = 取消该维度。
 * 其它维度保持不变（AND 叠加），不会因为点卡而清掉已有筛选。
 *
 * 工作区是例外：多选状态下点卡片工作区 = 「替换为单个」（不是把该工作区追加进集合），
 * 这样卡片点击与旧行为一致；只有集合恰好是这一个工作区时再点才取消。
 */
export function toggleBoardFilterValue(
  filter: BoardFilter,
  field: 'workspaceId' | 'requirement' | 'sessionId',
  value: string,
): BoardFilter {
  if (value === '') return filter
  if (field === 'workspaceId') {
    const onlySelected = filter.workspaceIds.length === 1 && filter.workspaceIds[0] === value
    return { ...filter, workspaceIds: onlySelected ? [] : [value] }
  }
  const next = filter[field] === value ? '' : value
  if (field === 'requirement') return { ...filter, requirement: next }
  return { ...filter, sessionId: next }
}

/**
 * Capability badge data for one board card (all statuses share the same source:
 * `TaskView.capability`). `total` is used only for visibility/degraded boundaries;
 * the metric capsule renders `enabled` (selected count) only. `null` = no usable data, render nothing.
 */
export interface BoardCapabilityBadge {
  enabled: number
  total: number
  noSelection: boolean
  /** 降级只用于卡片上的空数量占位；原因/错误码不进入卡片展示。 */
  degraded: boolean
  unclosableCount?: number
  /** 能力名称（旧 Host / 旧任务也能从 capability.enabled 读出；缺省=没有名称可列）。 */
  enabledNames?: string[]
  /** 名称 + kind/source 快照（新 Host；旧任务缺省 → 悬浮浮窗只列名称，不猜标签）。 */
  enabledItems?: CapabilityEnabledItem[]
}

export function boardCapabilityBadge(task: TaskView): BoardCapabilityBadge | null {
  const capability = task.capability
  if (capability === null || capability === undefined || typeof capability !== 'object') return null
  const status = typeof capability.status === 'string' ? capability.status : 'none'
  if (status === 'none') return null
  const enabled = typeof capability.enabledCount === 'number' ? capability.enabledCount : 0
  const disabled = typeof capability.disabledCount === 'number' ? capability.disabledCount : 0
  const total = enabled + disabled
  const noSelection = capability.reason === 'no_capability_selected'
  if (total === 0 && !noSelection && capability.degraded !== true) return null
  const enabledNames = Array.isArray(capability.enabled)
    ? capability.enabled.filter((name): name is string => typeof name === 'string' && name !== '')
    : undefined
  const enabledItems = Array.isArray(capability.enabledItems)
    ? capability.enabledItems.filter(item => typeof item === 'object' && item !== null && typeof item.name === 'string' && item.name !== '')
    : undefined
  return {
    enabled,
    total,
    noSelection,
    degraded: capability.degraded === true,
    ...(typeof capability.unclosableCount === 'number' ? { unclosableCount: capability.unclosableCount } : {}),
    ...(enabledNames !== undefined ? { enabledNames } : {}),
    ...(enabledItems !== undefined ? { enabledItems } : {}),
  }
}

/** 能力胶囊的数值文本：只显示已启用（已选择）数量；降级且数量为 0 时用「—」占位。 */
export function boardCapabilityCountText(badge: BoardCapabilityBadge): string {
  return badge.degraded && badge.total === 0 ? '—' : String(badge.enabled)
}

/** Group snapshot tasks into the five columns (trash excluded; see `trashTasks`). */
export function groupBoardTasks(tasks: readonly TaskView[]): Record<BoardColumnId, TaskView[]> {
  const grouped: Record<BoardColumnId, TaskView[]> = { proposed: [], running: [], blocked: [], review: [], done: [] }
  for (const task of tasks) {
    const column = boardColumnOf(task.status)
    if (column === 'trash' || column === 'unknown') continue
    grouped[column].push(task)
  }
  for (const column of BOARD_COLUMNS) {
    // 待派发按创建时间降序；其余列按进入当前状态的时间降序。待验收的未读标识只影响卡片外观。
    grouped[column.id] = column.id === 'proposed'
      ? sortProposedColumnTasks(grouped[column.id])
      : sortColumnTasks(grouped[column.id])
  }
  return grouped
}

/* ---------------------------------------------------------------------------
 * 待验收未读（Client-only，localStorage）
 *
 * 需要回答的问题只有一个：任务「本次进入 review」发生在用户「最后一次打开详情」之后吗？
 * Host 已有 `statusEnteredAt`，但未读标识仍沿用此前的客户端锚点（不改未读语义）：
 * 「首次观察到该任务以 (round, status=review) 出现时的 updatedAt」作为锚点，并按 taskId 持久化：
 *   - 同一轮内 updatedAt 再变（改优先级/标题、续派批注）不会刷新锚点，避免已读回退成未读；
 *   - 续派会把 round +1，新轮首次进入 review 时自然产生新锚点 → 重新未读；
 *   - 运行中打开过详情不算读过本次验收：那时锚点尚未存在，进入 review 时锚点晚于 lastSeenAt。
 * 打开详情时记录 lastSeenAt + 当时轮次；判断只看 lastSeenAt 是否早于锚点。
 * ------------------------------------------------------------------------- */

/** localStorage key（只存界面偏好，损坏时整表丢弃）。 */
export const BOARD_READ_STORAGE_KEY = 'dshc:board-read:v1'

/** localStorage 最小接口，方便 Node 单测注入假实现（Client 不引入 DOM 类型依赖）。 */
export interface BoardReadStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultBoardReadStorage(): BoardReadStorage | undefined {
  if (typeof window === 'undefined') return undefined
  const storage = window.localStorage as BoardReadStorage | null | undefined
  return storage ?? undefined
}

/** 规范化 Host/SSE 下发的已读表；非对象/非法时间戳条目直接丢弃。 */
export function normalizeBoardReadMap(value: unknown): BoardReadMap {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const map: Record<string, BoardTaskReadRecord> = {}
  for (const [taskId, item] of Object.entries(value as Record<string, unknown>)) {
    if (taskId === '' || typeof item !== 'object' || item === null || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const record: BoardTaskReadRecord = {}
    for (const key of ['lastSeenAt', 'reviewRound', 'reviewEnteredAt'] as const) {
      const field = row[key]
      if (typeof field === 'number' && Number.isFinite(field)) record[key] = field
    }
    if (Object.keys(record).length > 0) map[taskId] = record
  }
  return map
}

/** 解析并校验本地已读表；非对象/非法时间戳条目直接丢弃。 */
export function parseBoardReadMap(raw: string | null): BoardReadMap {
  if (raw === null || raw === '') return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  return normalizeBoardReadMap(parsed)
}

/** 读取本地已读表；localStorage 不可用/损坏时返回空表。 */
export function readStoredBoardRead(storage: BoardReadStorage | undefined = defaultBoardReadStorage()): BoardReadMap {
  try {
    return parseBoardReadMap(storage?.getItem(BOARD_READ_STORAGE_KEY) ?? null)
  } catch {
    return {}
  }
}

/** 写入本地已读表；失败静默（只影响标识，不影响任务数据）。 */
export function storeBoardRead(map: BoardReadMap, storage: BoardReadStorage | undefined = defaultBoardReadStorage()): void {
  try {
    storage?.setItem(BOARD_READ_STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
}

/** 任务的时间兜底：旧快照可能缺 updatedAt。 */
function boardTaskTime(task: Pick<TaskView, 'createdAt' | 'updatedAt' | 'lastActivityAt'>): number {
  return task.updatedAt ?? task.lastActivityAt ?? task.createdAt ?? 0
}

/**
 * 为「本轮首次以 review 出现」的任务冻结进入待验收的时间锚点。
 * 同一 (taskId, round) 一旦有锚点就不再改；返回原引用表示无变化（避免无谓 re-render）。
 */
export function reconcileReviewAnchors(tasks: readonly TaskView[], read: BoardReadMap): BoardReadMap {
  let next: Record<string, BoardTaskReadRecord> | null = null
  for (const task of tasks) {
    if (task.status !== 'review') continue
    const round = taskRoundOf(task)
    const prior = read[task.id]
    if (prior?.reviewRound === round && prior.reviewEnteredAt !== undefined) continue
    if (next === null) next = { ...read }
    next[task.id] = { ...prior, reviewRound: round, reviewEnteredAt: boardTaskTime(task) }
  }
  return next ?? read
}

/** 打开详情 = 查看：记录最后查看时间与轮次；review 卡片同时补齐本轮锚点。 */
export function markBoardTaskSeen(
  read: BoardReadMap,
  task: Pick<TaskView, 'id' | 'status' | 'round' | 'createdAt' | 'updatedAt' | 'lastActivityAt' | 'statusEnteredAt'>,
  at: number,
): BoardReadMap {
  const round = taskRoundOf(task)
  const prior = read[task.id]
  const record: BoardTaskReadRecord = { ...prior, lastSeenAt: at }
  if (task.status === 'review') {
    record.reviewRound = round
    record.reviewEnteredAt = prior?.reviewRound === round && prior.reviewEnteredAt !== undefined
      ? prior.reviewEnteredAt
      : (typeof task.statusEnteredAt === 'number' && Number.isFinite(task.statusEnteredAt) ? task.statusEnteredAt : boardTaskTime(task))
  }
  return { ...read, [task.id]: record }
}

/**
 * 待验收卡是否未读：本次 review 锚点晚于最后一次打开详情。
 * 锚点优先用 Host 落库的 reviewEnteredAt，其次用 statusEnteredAt（同轮 updatedAt 变化不影响）；
 * 旧 Host 缺 statusEnteredAt 时才回退 updatedAt。非 review 状态一律 false。
 */
export function isReviewTaskUnread(
  task: Pick<TaskView, 'status' | 'round' | 'createdAt' | 'updatedAt' | 'lastActivityAt'> & Pick<Partial<TaskView>, 'statusEnteredAt'>,
  record: BoardTaskReadRecord | undefined,
): boolean {
  if (task.status !== 'review') return false
  if (record?.lastSeenAt === undefined) return true
  if (record.reviewRound !== taskRoundOf(task)) return true
  const anchor = record.reviewEnteredAt
    ?? (typeof task.statusEnteredAt === 'number' && Number.isFinite(task.statusEnteredAt) ? task.statusEnteredAt : boardTaskTime(task))
  return record.lastSeenAt < anchor
}

/**
 * 回合结束自动进待验收、报告还没整理（review + reportPending）：
 * 卡片显示「待报」，和正常待验收卡区分。
 */
export function isReportPendingTask(task: Pick<TaskView, 'status' | 'reportPending'>): boolean {
  return task.status === 'review' && task.reportPending !== undefined
}

/**
 * 回合异常结束、等待 auto-continue 同轮续跑（running + awaitingAutoContinue）：
 * 卡片显示「恢复中」；旧 Host 无字段 → 不显示。
 */
export function isAutoContinueRecoveringTask(task: Pick<TaskView, 'status' | 'awaitingAutoContinue'>): boolean {
  return task.status === 'running' && task.awaitingAutoContinue !== undefined
}

/** 待验收未读只影响卡片标识，不参与列内排序（排序键见 `boardStatusEnteredAt`）。 */

/** Trash rows from a snapshot/counts fallback (archived|cancelled), same creation order. */
export function trashTasks(tasks: readonly TaskView[]): TaskView[] {
  return tasks
    .filter(task => (TRASH_STATUSES as readonly string[]).includes(task.status ?? ''))
    .sort(compareTaskCreatedAt)
}

/** Archive is allowed from review/done/cancelled only (m2m3 patch §2.5). */
export function canArchiveTask(task: TaskView): boolean {
  return ['review', 'done', 'cancelled'].includes(task.status ?? '')
}

/** Review→done is the only human accept transition; the card hover action is offered only in review. */
export function canAcceptTask(task: TaskView): boolean {
  return task.status === 'review'
}

/**
 * 补投回报只对卡在 running 且「回合已停」的任务提供。
 *
 * 不能只看任务状态：running 期间回合结束（报告注入前）才是人工兜底场景；正常在跑时不显示。
 * `turnStateKnown=false`（旧宿主/读不到会话事件）一律不显示，避免凭 lastActivityAt 猜。
 */
export function canRepairReply(task: TaskView): boolean {
  // 待报（回合结束自动进 review）同样允许补投：回合已停，只是指挥官还没收到/还没整理。
  if (isReportPendingTask(task)) return (task.primarySessionId ?? '') !== ''
  return task.status === 'running'
    && (task.primarySessionId ?? '') !== ''
    && task.runtime?.round === taskRoundOf(task)
    && task.runtime.turnStateKnown === true
    && task.runtime.sessionRunning === false
}

/**
 * 卡片底行的紧凑运行时长（`5:15` / `1:05:03`），语言无关、`tabular-nums` 友好。
 * 完整文案（「5 分 15 秒」）仍走 `formatRunDuration`，只用于 tooltip。
 */
export function formatRunDurationCompact(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  if (hours > 0) return `${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}`
  return `${String(minutes)}:${seconds}`
}

/**
 * v0.5.44：按当前文本的占位长度生成等长隐藏占位（数字统一为当前字体实测最宽的 4，保留冒号位）。
 * 同一个占位长度内所有时间值共用一个预设宽度，但不同长度（4/5/7/8/9…）可跨档增长。
 * 实测本机 -apple-system 比例字体中 4 比 8/9 略宽（7.003 vs 6.993/6.942），因此用 4
 * 占位可让实际数字文本不超出该宽；即使字体不支持 tnum，同档宽度也不随数字变。
 * 该占位只用于 CSS `::before` 的 `attr()`，不进入可读文本。
 */
export function durationWidthPlaceholder(text: string): string {
  return text.replace(/[0-9]/gu, '4')
}

/**
 * 紧凑 token 数（卡片本轮用量）：<1000 用整数，千位起用一位小数的 k/M。
 * 12,345 → `12.3k`，128,000 → `128k`，1,234,567 → `1.2M`。
 */
export function formatTokenCount(tokens: number): string {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0) return '—'
  const value = Math.round(tokens)
  if (value < 1000) return String(value)
  const scaled = (candidate: number): string => {
    const rounded = candidate >= 100 ? Math.round(candidate) : Math.round(candidate * 10) / 10
    return String(rounded)
  }
  if (value < 1_000_000) {
    const k = value / 1000
    return k >= 999.5 ? `${scaled(value / 1_000_000)}M` : `${scaled(k)}k`
  }
  return `${scaled(value / 1_000_000)}M`
}

/**
 * 任务卡「本轮 Token」专用格式（设计 §2.2）：chip、主指标、摘要、分项统一 M/B。
 *
 * | n | 可见格式 |
 * | 0 | `0M` |
 * | 0 < n < 10,000 | `<0.01M` |
 * | 10,000 ≤ n < 1,000,000 | M 两位小数 |
 * | 1,000,000 ≤ n < 1,000,000,000 | M 一位小数 |
 * | n ≥ 1,000,000,000 | B 两位小数 |
 *
 * 四舍五入为 half-up，且完全用整数商/余数判断，避免 `1.05 * 10 = 10.499…` 的浮点误差。
 * 非法（非数字/NaN/Infinity/负数）→ `—`。
 */
export function formatRoundTokens(tokens: number | undefined | null): string {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0) return '—'
  if (tokens === 0) return '0M'
  if (tokens < 10_000) return '<0.01M'
  const roundHalfUp = (divisor: number): number => {
    const quotient = Math.floor(tokens / divisor)
    const remainder = tokens - quotient * divisor
    return remainder * 2 >= divisor ? quotient + 1 : quotient
  }
  if (tokens < 1_000_000) {
    const hundredths = roundHalfUp(10_000)
    return `${String(Math.floor(hundredths / 100))}.${String(hundredths % 100).padStart(2, '0')}M`
  }
  if (tokens < 1_000_000_000) {
    const tenths = roundHalfUp(100_000)
    return `${String(Math.floor(tenths / 10))}.${String(tenths % 10)}M`
  }
  const hundredths = roundHalfUp(10_000_000)
  return `${String(Math.floor(hundredths / 100))}.${String(hundredths % 100).padStart(2, '0')}B`
}

/** 精确 token 数（千分位、无单位）：87,040；非法/缺失 → `—`。 */
export function formatExactTokenCount(tokens: number | undefined | null): string {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0) return '—'
  return Math.round(tokens).toLocaleString('en-US')
}

/**
 * 卡片当前轮统计的文案时长（已运行 X 分 Y 秒）。
 * 与 `formatBoardTime` 不同：这是相对时长，不是绝对时间。
 */
export function formatRunDuration(ms: number, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return t('board.duration.hms', { h: hours, m: minutes, s: seconds })
  if (minutes > 0) return t('board.duration.ms', { m: minutes, s: seconds })
  return t('board.duration.s', { s: seconds })
}

/** Restore is allowed for trash tasks: archived or cancelled (cancelled restores to pre-cancel active state). */
export function canRestoreTask(task: TaskView): boolean {
  return task.status === 'archived' || task.status === 'cancelled'
}

/** 时间短格式选项：`now` 可注入（测试/原型固定今天）；`todayLabel` 由调用方按语言传入（zh 今日 / en Today）。 */
export interface TimeDisplayOptions {
  now?: number
  todayLabel?: string
}

/** 本地时区「今天」的日键（YYYY-M-D）；用于同一天判断（与 now 同一本地日）。 */
function localDayKeyOf(at: number): string {
  const d = new Date(at)
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Format an absolute timestamp for a card (short, host-locale aware).
 * 2026-12-25 第 8 轮：本地时区当天 → `今日 10:15`（英文由调用方传 Today）；其它日期仍 `toLocaleString` 旧短格式。
 * 「今天」按本地日界；`options.now` 可注入用于测试。
 */
export function formatBoardTime(at: number | undefined, options: TimeDisplayOptions = {}): string {
  if (at === undefined || !Number.isFinite(at) || at <= 0) return ''
  try {
    const date = new Date(at)
    const now = options.now !== undefined && Number.isFinite(options.now) ? options.now : Date.now()
    if (localDayKeyOf(at) === localDayKeyOf(now)) {
      const hh = String(date.getHours()).padStart(2, '0')
      const mm = String(date.getMinutes()).padStart(2, '0')
      return `${options.todayLabel ?? '今日'} ${hh}:${mm}`
    }
    return date.toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

/**
 * 运行态卡（queued/running/blocked）底部显示「当前轮开始时间」：Host 投影的 roundStartedAt。
 * 待验收仍由 formatRoundWindow 画轮次窗口；draft/proposed/done 等继续用 createdAt 旧语义。
 * 旧 Host 未投影该字段时返回 undefined → 调用方回退旧时间。
 */
export function activeRoundStartOfCard(task: Pick<TaskView, 'status' | 'roundStartedAt'>): number | undefined {
  const status = task.status
  if (status !== 'queued' && status !== 'running' && status !== 'blocked') return undefined
  return task.roundStartedAt
}

/* ---------------------------------------------------------------------------
 * 待验收卡底部「最后一轮起止 + 时长」（2026-12-25 第 7 轮）
 * 本地时区短格式：12/25 10:20 → 10:36 · 16m；跨天：12/24 23:50 → 12/25 00:10 · 20m。
 * 缺结束时间：只显示开始时间（不画箭头/时长）；两者皆缺 → ''（调用方回退旧版时间）。
 * ------------------------------------------------------------------------- */

const roundClockOf = (at: number | undefined): { day: string; time: string; key: string } | undefined => {
  if (at === undefined || !Number.isFinite(at) || at <= 0) return undefined
  const date = new Date(at)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  return { day: `${month}/${day}`, time: `${hour}:${minute}`, key: `${String(date.getFullYear())}-${month}-${day}` }
}

/** 轮次时长（短）：<1m / 16m / 1h / 1h 5m。负数按 0 处理。 */
export function formatRoundDuration(ms: number): string {
  const total = Number.isFinite(ms) ? Math.max(0, ms) : 0
  const totalMinutes = Math.floor(total / 60_000)
  if (totalMinutes < 1) return '<1m'
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${String(totalMinutes)}m`
  return minutes === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(minutes)}m`
}

/**
 * 待验收卡「最后一轮起止 + 时长」短文案；无有效字段 → ''（调用方回退旧版单时间）。
 * 2026-12-25 第 8 轮：「今天」按本地日界逐端点判断——同一本地日：今日 10:20 → 10:44 · 24m；
 * 跨天时每个端点各自显示「今日」或 MM/DD（如 12/24 23:50 → 今日 00:10 · 20m）；时长计算不变。
 */
export function formatRoundWindow(startedAt: number | undefined, endedAt: number | undefined, options: TimeDisplayOptions = {}): string {
  const start = roundClockOf(startedAt)
  const end = roundClockOf(endedAt)
  if (start === undefined && end === undefined) return ''
  const now = options.now !== undefined && Number.isFinite(options.now) ? options.now : Date.now()
  const nowKey = localDayKeyOf(now)
  const todayLabel = options.todayLabel ?? '今日'
  const stamp = (clock: { day: string; time: string; key: string }): string => clock.key === nowKey ? `${todayLabel} ${clock.time}` : `${clock.day} ${clock.time}`
  if (start === undefined) return end === undefined ? '' : stamp(end)
  if (end === undefined) return stamp(start)
  const endText = end.key === start.key ? end.time : stamp(end)
  return `${stamp(start)} → ${endText} · ${formatRoundDuration((endedAt as number) - (startedAt as number))}`
}

/* ---------------------------------------------------------------------------
 * Task detail feed (M3 detail drawer, scheme D)
 *
 * The drawer tells one chronological story: the Host `timeline` is the spine,
 * structured payloads (dispatch receipt, acceptance, session cards, board-edit
 * diffs) attach to the timeline rows that produced them. Rows without a
 * timestamp (acceptance/sessions in older payloads) fall back to blocks at the
 * end, right above the "now" marker.
 * ------------------------------------------------------------------------- */

/** One timeline row the drawer can render as a feed event (plus two fallback kinds). */
export type TaskFeedKind =
  | 'created' | 'dispatch' | 'session_stop' | 'report' | 'status' | 'user_edit' | 'accept' | 'rework'
  | 'acceptance' | 'sessions'

/** One rendered feed event, with the structured payloads that belong to it. */
export interface TaskFeedEvent {
  id: string
  kind: TaskFeedKind
  at?: number
  text: string
  /** Timeline row session id (used to attach session cards to their event). */
  sessionId?: string
  /** Dispatch receipt; only the latest dispatch record is exposed by the Host. */
  dispatch?: TaskDispatchDetailView
  /** Acceptance list; attaches to the last `report` row, else becomes its own block. */
  acceptance?: readonly TaskAcceptanceView[]
  /** commander_task_report summary text; attaches to the same row as the acceptance list. */
  summary?: string
  /** Session cards attached to this event. */
  sessions?: readonly TaskSessionLinkView[]
  /** Human board edit matched by timestamp (before → after). */
  edit?: BoardEditView
}

const TIMELINE_KINDS: Readonly<Record<string, TaskFeedKind>> = {
  created: 'created',
  dispatch: 'dispatch',
  session_stop: 'session_stop',
  report: 'report',
  status: 'status',
  user_edit: 'user_edit',
  // 新审计事件（2026-12-03）：编辑归入人工改动 feed，其余暂按状态行渲染。
  edit: 'user_edit',
  set_dependencies: 'status',
  block: 'status',
  recover: 'status',
  cancel: 'status',
  accept: 'accept',
  rework: 'rework',
}

/**
 * Build the drawer feed from the detail payload.
 *
 * Ordering: ascending `at` (oldest first), then untimed blocks (leftover
 * sessions, acceptance fallback) at the end. This is the contract the UI shows;
 * it does not invent timestamps.
 */
export function buildTaskFeed(task: TaskView, detail: TaskDetailView): TaskFeedEvent[] {
  const events: TaskFeedEvent[] = []
  // A pending continue request has no dispatch yet; render it via `pendingInstruction`,
  // not as a phantom next round with only a continue_request row.
  const timeline = (detail.timeline ?? []).filter(item => item.type !== 'continue_request')
  let lastDispatch: TaskFeedEvent | undefined
  let lastReport: TaskFeedEvent | undefined

  for (let index = 0; index < timeline.length; index += 1) {
    const item = timeline[index]
    if (item === undefined) continue
    // 内部派发决策的 needs_confirmation 行对用户没有阅读价值（真正的等待态由状态/看板表达），
    // 且常带 decisionId/reason 技术串；有后续成功派发时更是噪音。
    if (item.type === 'dispatch' && (item.text ?? '').startsWith('needs_confirmation')) continue
    const kind = TIMELINE_KINDS[item.type ?? ''] ?? 'status'
    const event: TaskFeedEvent = {
      id: `tl_${String(index)}`,
      kind,
      text: item.text ?? '',
      ...(item.at !== undefined ? { at: item.at } : {}),
      ...(item.sessionId !== undefined ? { sessionId: item.sessionId } : {}),
    }
    if (kind === 'dispatch') lastDispatch = event
    if (kind === 'report') lastReport = event
    events.push(event)
  }

  // Dispatch record: attach to the last dispatch row; legacy payloads without
  // that row still get a receipt (use the record's createdAt when present).
  if (detail.dispatch !== undefined && detail.dispatch !== null) {
    if (lastDispatch !== undefined) {
      lastDispatch.dispatch = detail.dispatch
    } else {
      const record = detail.dispatch
      lastDispatch = {
        id: 'dispatch_record',
        kind: 'dispatch',
        text: '',
        ...(record.createdAt !== undefined ? { at: record.createdAt } : {}),
        dispatch: record,
      }
      events.push(lastDispatch)
    }
  }

  // Human edits: merge the timeline row with its `boardEdits` diff when the
  // timestamps match; otherwise keep the diff as its own event.
  const edits = detail.boardEdits ?? []
  for (let index = 0; index < edits.length; index += 1) {
    const edit = edits[index]
    if (edit === undefined) continue
    const matched = edit.at === undefined
      ? undefined
      : events.find(event => event.kind === 'user_edit' && event.at === edit.at && event.edit === undefined)
    if (matched !== undefined) {
      matched.edit = edit
      continue
    }
    events.push({
      id: `edit_${edit.editId ?? String(index)}`,
      kind: 'user_edit',
      text: '',
      ...(edit.at !== undefined ? { at: edit.at } : {}),
      edit,
    })
  }

  // Session cards: attach to the latest timeline row carrying that sessionId
  // (dispatch or session_stop); the primary session may fall back to the last
  // dispatch row. Anything left is one "sessions" block at the end.
  const sessions = detail.sessions ?? []
  const attached = new Set<string>()
  for (const session of sessions) {
    if (session.sessionId === undefined || session.sessionId === '') continue
    let target: TaskFeedEvent | undefined
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const candidate = events[index]
      if (candidate !== undefined && candidate.sessionId === session.sessionId) {
        target = candidate
        break
      }
    }
    if (target === undefined) continue
    target.sessions = [...(target.sessions ?? []), session]
    attached.add(session.sessionId)
  }
  const primary = task.primarySessionId === undefined || task.primarySessionId === ''
    ? undefined
    : sessions.find(session => session.sessionId === task.primarySessionId)
  if (primary !== undefined && primary.sessionId !== undefined && !attached.has(primary.sessionId) && lastDispatch !== undefined) {
    lastDispatch.sessions = [...(lastDispatch.sessions ?? []), primary]
    attached.add(primary.sessionId)
  }
  const leftovers = sessions.filter(session => session.sessionId === undefined || !attached.has(session.sessionId))

  events.sort((left, right) => (left.at ?? Number.POSITIVE_INFINITY) - (right.at ?? Number.POSITIVE_INFINITY))

  if (leftovers.length > 0) {
    events.push({ id: 'sessions', kind: 'sessions', text: '', sessions: leftovers })
  }
  const acceptance = detail.acceptance ?? []
  const summaryText = detail.reportSummary?.text
  const reportSummary = summaryText === undefined || summaryText === '' ? undefined : summaryText
  if (acceptance.length > 0) {
    if (lastReport !== undefined) {
      lastReport.acceptance = acceptance
      if (reportSummary !== undefined) lastReport.summary = reportSummary
    } else {
      events.push({
        id: 'acceptance',
        kind: 'acceptance',
        text: '',
        acceptance,
        ...(reportSummary !== undefined ? { summary: reportSummary } : {}),
      })
    }
  } else if (reportSummary !== undefined) {
    // 只有 summary、没有验收（如 blocked/no_progress 报告）：仍挂到最后一条 report 行。
    if (lastReport !== undefined) lastReport.summary = reportSummary
    else events.push({ id: 'report_summary', kind: 'report', text: '', summary: reportSummary })
  }
  return events
}

/** Five-step progress shown in the drawer header: 待派发 → 待运行 → 运行中 → 待验收 → 已验收. */
export type TaskStage = 'proposed' | 'queued' | 'running' | 'review' | 'done'
export const TASK_STAGES: readonly TaskStage[] = ['proposed', 'queued', 'running', 'review', 'done']

/** 当前轮次（展示与 runtime 对齐用；旧快照缺省 1，不把 `round ?? 1` 散落在 JSX）。 */
export function taskRoundOf(task: Pick<TaskView, 'round'>): number {
  return typeof task.round === 'number' && Number.isFinite(task.round) && task.round >= 1 ? Math.trunc(task.round) : 1
}

/** Map the frozen status machine onto the five drawer steps (blocked overlays the running step). */
export function taskStage(status: string | undefined): TaskStage {
  switch (status) {
    case 'draft':
    case 'proposed':
      return 'proposed'
    case 'queued':
      return 'queued'
    case 'running':
    case 'blocked':
      return 'running'
    case 'review':
      return 'review'
    case 'done':
    case 'cancelled':
    case 'archived':
      return 'done'
    default:
      return 'proposed'
  }
}

/** blocked 在「运行中」段叠加受阻标记（不改五段本身）。 */
export function taskStageBlocked(status: string | undefined): boolean {
  return status === 'blocked'
}

/** 取消/归档 = 终止标记（抽屉不再显示后续段为进行中）。 */
export function taskTerminal(status: string | undefined): boolean {
  return status === 'cancelled' || status === 'archived'
}

/** 看板「取消」按钮：任何非终态（done/cancelled/archived 不允许）。 */
export function canCancelTask(task: TaskView): boolean {
  return !['done', 'cancelled', 'archived'].includes(task.status ?? '')
}

/**
 * 看板「暂停会话」按钮：按 session 实际运行状态显示，而不是只看任务状态。
 *
 * - running：会话仍在跑（live 且当前回合未结束）才显示；回合已结束/会话已停不再显示伪「暂停」。
 * - queued：排队中只要有 live 会话（尚未运行/等待运行）就可以暂停；明确已停才隐藏。
 * - blocked：默认 block 会先停会话，只有 keepSession 后会话仍在执行（running=true）才显示补停按钮；
 *   已停止/不确定一律不显示。
 * - 旧 Host 缺 sessionLive/sessionRunning 时：running 保留旧行为；blocked 保守按已停隐藏。
 */
export function canPauseTask(task: TaskView): boolean {
  const status = task.status ?? ''
  if (!(status === 'running' || status === 'queued' || status === 'blocked')) return false
  if ((task.primarySessionId ?? '') === '') return false
  const runtime = task.runtime !== undefined && task.runtime.round === taskRoundOf(task) ? task.runtime : undefined
  const live = task.sessionLive ?? runtime?.sessionLive
  const running = task.sessionRunning ?? runtime?.sessionRunning
  if (status === 'queued') return live !== false
  if (live === false) return false
  if (running !== undefined) return running === true
  if (live === true) return true
  return status === 'running'
}

/** 受阻文案：manual code 不展示原始 code，优先展示原因；机器 code 保留 code。 */
export function blockDisplayText(task: TaskView): string | undefined {
  const code = task.block?.code
  const reason = task.block?.reason
  if (code === undefined || code === 'manual') return reason
  return code
}

/** 卡片依赖 badge 文案数据：waitingFor 有值 = 仍在等待。 */
export function waitingFor(task: TaskView): readonly string[] {
  return Array.isArray(task.waitingFor) ? task.waitingFor : []
}

/** 任务是否有待确认派发卡。 */
export function hasPendingDispatch(task: TaskView, pendingTaskIds: readonly string[] = []): boolean {
  return task.pendingDispatch === true || pendingTaskIds.includes(task.id)
}

/** Evidence tally for the drawer header / acceptance block. */
export interface AcceptanceSummary {  total: number
  /** Rows whose Host state is `evidence_present`. */
  evidence: number
  insufficient: number
}

export function acceptanceSummary(rows: readonly TaskAcceptanceView[] | undefined): AcceptanceSummary {
  const list = rows ?? []
  let evidence = 0
  for (const row of list) {
    if (row.state === 'evidence_present') evidence += 1
  }
  return { total: list.length, evidence, insufficient: list.length - evidence }
}

/**
 * 结论卡默认折叠阈值（字符数）：12.5px 字号、抽屉宽约 460px 时 4 行约 140 字。
 * jsdom/无布局环境量不到 scrollHeight，用字数兜底保证长结论一定出现「展开」。
 */
export const SUMMARY_COLLAPSE_CHARS = 140

/** 摘要是否需要折叠（实测溢出也会折叠，这里只做无布局环境的兜底判定）。 */
export function shouldCollapseSummary(text: string | undefined): boolean {
  return (text ?? '').trim().length > SUMMARY_COLLAPSE_CHARS
}

/** `HH:mm` for feed rows (24-hour, locale-independent shape). */
export function formatClockTime(at: number | undefined): string {
  if (at === undefined || !Number.isFinite(at) || at <= 0) return ''
  try {
    return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  } catch {
    return ''
  }
}

/** Whether two timestamps fall on the same local calendar day. */
export function sameLocalDay(left: number | undefined, right: number | undefined): boolean {
  if (left === undefined || right === undefined || !Number.isFinite(left) || !Number.isFinite(right)) return false
  const a = new Date(left)
  const b = new Date(right)
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** Day separator label (`11月18日` / `Nov 18`). */
export function formatDayLabel(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return ''
  try {
    return new Date(at).toLocaleDateString([], { month: 'long', day: 'numeric' })
  } catch {
    return ''
  }
}

/* ---------------------------------------------------------------------------
 * M5 multi-round model
 *
 * A task can be dispatched several times. The detail payload carries
 * `dispatches[]`, `acceptanceHistory[]`, `sessions[].round` and `timeline[].round`;
 * this helper folds them into one section per round so the drawer can render
 * 「用户原话 → 派发原文 → 工作会话 → 报告/验收」 without duplicating joins in JSX.
 * ------------------------------------------------------------------------- */

export interface TaskRoundUserRequest {
  text: string
  at?: number
  source?: 'chat' | 'board'
}

/** One round of a task, assembled from the detail payload. */
export interface TaskRoundView {
  round: number
  isCurrent: boolean
  userRequest?: TaskRoundUserRequest
  dispatch?: TaskDispatchDetailView
  sessions: TaskSessionLinkView[]
  timeline: TaskTimelineView[]
  acceptance: TaskAcceptanceView[]
  reportSummary?: string
  /** 该轮报告的结论关键词（旧记录 / 旧 Host 缺省 → 不渲染关键词行）。 */
  conclusionTags?: ConclusionTagView[]
  /** 方案 A：本轮报告的材料；空数组 = 无材料。 */
  materials: ReportMaterialView[]
  edits: BoardEditView[]
  startedAt?: number
  endedAt?: number
}

function timelineRoundOf(item: TaskTimelineView, dispatches: readonly TaskDispatchDetailView[], fallback: number): number {
  if (typeof item.round === 'number' && item.round >= 1) return item.round
  const at = item.at ?? 0
  if (item.type === 'created') return 1
  if (item.type === 'continue_request') return fallback + 1
  let chosen = 1
  for (const dispatch of dispatches) {
    const createdAt = dispatch.createdAt ?? 0
    if (createdAt <= at) chosen = dispatch.round ?? chosen
  }
  return chosen
}

/** Deterministic round model used by the drawer. Legacy payloads (no round) collapse to round 1. */
export function buildTaskRounds(task: TaskView, detail: TaskDetailView): TaskRoundView[] {
  const current = Math.max(1, task.round ?? 1)
  const fallbackDispatches = detail.dispatch === undefined || detail.dispatch === null ? [] : [detail.dispatch]
  const dispatches = (detail.dispatches !== undefined && detail.dispatches.length > 0 ? detail.dispatches : fallbackDispatches)
    .filter((dispatch): dispatch is TaskDispatchDetailView => dispatch !== undefined && dispatch !== null)
  const history = detail.acceptanceHistory ?? []
  // A pending continue request has no dispatch yet; render it via `pendingInstruction`,
  // not as a phantom next round with only a continue_request row.
  const timeline = (detail.timeline ?? []).filter(item => item.type !== 'continue_request')
  const sessions = detail.sessions ?? []

  const maxRound = Math.max(
    current,
    1,
    ...dispatches.map((dispatch, index) => dispatch.round ?? index + 1),
    ...history.map((row: TaskAcceptanceRoundView) => row.round ?? 1),
    ...timeline.map(item => timelineRoundOf(item, dispatches, current)),
  )

  const rounds: TaskRoundView[] = []
  for (let round = 1; round <= maxRound; round += 1) {
    const roundDispatches = dispatches.filter((dispatch, index) => (dispatch.round ?? index + 1) === round)
    const dispatch = roundDispatches.length > 0 ? roundDispatches[roundDispatches.length - 1] : undefined
    const roundTimeline = timeline
      .filter(item => timelineRoundOf(item, dispatches, current) === round)
      .sort((left, right) => (left.at ?? 0) - (right.at ?? 0))
    const historyRow = history.find(row => (row.round ?? 1) === round)
    const acceptance = round === current ? (detail.acceptance ?? []) : (historyRow?.items ?? [])
    const reportSummary = round === current ? detail.reportSummary?.text : historyRow?.reportSummary?.text
    const conclusionTags = round === current ? detail.reportSummary?.conclusionTags : historyRow?.reportSummary?.conclusionTags
    const materials = round === current ? (detail.reportMaterials ?? []) : (historyRow?.materials ?? [])
    const roundSessions = sessions.filter(session => (session.round ?? 1) === round)
    const roundEdits = (detail.boardEdits ?? []).filter(edit => {
      const at = edit.at ?? 0
      let chosen = 1
      for (const item of dispatches) {
        const createdAt = item.createdAt ?? 0
        if (createdAt <= at) chosen = item.round ?? chosen
      }
      return chosen === round
    })
    const times = [
      ...(dispatch?.createdAt !== undefined ? [dispatch.createdAt] : []),
      ...roundTimeline.map(item => item.at).filter((at): at is number => typeof at === 'number'),
      ...(historyRow?.at !== undefined ? [historyRow.at] : []),
      ...(historyRow?.reportSummary?.at !== undefined ? [historyRow.reportSummary.at] : []),
      ...(round === current && detail.reportSummary?.at !== undefined ? [detail.reportSummary.at] : []),
    ]
    const userRequest = dispatch?.userRequest !== undefined && dispatch.userRequest.text !== undefined && dispatch.userRequest.text !== ''
      ? {
          text: dispatch.userRequest.text,
          ...(dispatch.userRequest.at !== undefined ? { at: dispatch.userRequest.at } : {}),
          ...(dispatch.userRequest.source !== undefined ? { source: dispatch.userRequest.source } : {}),
        }
      : undefined
    rounds.push({
      round,
      isCurrent: round === current,
      ...(userRequest !== undefined ? { userRequest } : {}),
      ...(dispatch !== undefined ? { dispatch } : {}),
      sessions: roundSessions,
      timeline: roundTimeline,
      acceptance,
      ...(reportSummary !== undefined && reportSummary !== '' ? { reportSummary } : {}),
      ...(conclusionTags !== undefined && conclusionTags.length > 0 ? { conclusionTags } : {}),
      materials,
      edits: roundEdits,
      ...(times.length > 0 ? { startedAt: Math.min(...times), endedAt: Math.max(...times) } : {}),
    })
  }
  return rounds
}

/**
 * 依赖图的连通分量（包含自身）：沿 dependsOn 双向（前置 ⇄ 下游）做 BFS。
 *
 * 不是「只走本节点的上下游」：同一张依赖图里，`C 依赖 A 和 B` 时鼠标落在 A 上
 * 也要把兄弟前置 B 一起点亮，否则同一张图会按悬停的节点忽大忽小
 * （用户反馈：悬停 C 高亮 A+B，悬停 A 只高亮 C）。
 */
export function dependencyClosure(tasks: readonly TaskView[], taskId: string): ReadonlySet<string> {
  const neighbors = new Map<string, string[]>()
  const present = new Set(tasks.map((task) => task.id))
  const link = (id: string, other: string): void => {
    const list = neighbors.get(id) ?? []
    if (!list.includes(other)) list.push(other)
    neighbors.set(id, list)
  }
  for (const task of tasks) {
    for (const dep of task.dependsOn ?? []) {
      // 只连当前集合内确实存在的卡片：被筛选/隐藏列/回收站移除的节点不能把两头串起来。
      if (!present.has(dep)) continue
      link(task.id, dep)
      link(dep, task.id)
    }
  }
  const seen = new Set<string>([taskId])
  const queue: string[] = [taskId]
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head]
    if (id === undefined) continue
    for (const next of neighbors.get(id) ?? []) {
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return seen
}

export interface DependencyRenderEdge {
  key: string
  dependencyId: string
  taskId: string
  waiting: boolean
  mode: 'done' | 'report'
}

/**
 * 当前可见卡片集合上的依赖连线：只遍历 visibleTaskIds 里实际渲染的卡片，
 * 两端都必须可见；锚点不可见、任一端被筛选/分页/隐藏列拿掉时整条边隐藏。
 * 与 DependencyOverlay 的 DOM 测量同源，供渲染层与单测共用。
 */
export function visibleDependencyEdges(
  tasks: readonly TaskView[],
  activeTaskId: string | null,
  visibleTaskIds?: ReadonlySet<string>,
): DependencyRenderEdge[] {
  if (activeTaskId === null || activeTaskId === '') return []
  const visibleTasks = visibleTaskIds === undefined
    ? tasks
    : tasks.filter((task) => visibleTaskIds.has(task.id))
  const visibleIds = new Set(visibleTasks.map((task) => task.id))
  if (!visibleIds.has(activeTaskId)) return []
  const chain = dependencyClosure(visibleTasks, activeTaskId)
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const edges: DependencyRenderEdge[] = []
  for (const task of visibleTasks) {
    if (!chain.has(task.id)) continue
    for (const depId of task.dependsOn ?? []) {
      if (!chain.has(depId) || !visibleIds.has(depId)) continue
      const hasEdgeViews = Array.isArray(task.dependencyEdges) && task.dependencyEdges.length > 0
      const edgeView = hasEdgeViews ? dependencyEdgesOf(task).find((edge) => edge.taskId === depId) : undefined
      const waiting = edgeView !== undefined
        ? edgeView.state === 'waiting-accept' || edgeView.state === 'waiting-report'
        : byId.get(depId)?.status !== 'done'
      const mode: 'done' | 'report' = edgeView?.mode ?? 'done'
      edges.push({
        key: `${depId}->${task.id}`,
        dependencyId: depId,
        taskId: task.id,
        waiting,
        mode,
      })
    }
  }
  return edges
}

/** 每个任务被多少个任务依赖（卡片「下游 N」）。 */
export function downstreamCounts(tasks: readonly TaskView[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const task of tasks) {
    for (const dep of task.dependsOn ?? []) counts.set(dep, (counts.get(dep) ?? 0) + 1)
  }
  return counts
}

/** 本地时区的归档月份 key（YYYY-MM），与 Host 月份导航一致。 */
export function archiveMonthKey(at: number): string {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/** 月份 key → [from, to)：本地自然月，用作 archive 的 from/to。 */
export function archiveMonthBounds(key: string): { from: number; to: number } {
  const [yearRaw, monthRaw] = key.split('-')
  const year = Number(yearRaw)
  const month = Number(monthRaw)
  return { from: new Date(year, month - 1, 1).getTime(), to: new Date(year, month, 1).getTime() }
}

/** 回收站按「月 → 日」分组；跨天按归档时间（updatedAt）倒序，同一天内按 createdAt 升序。 */
export interface ArchiveDayGroup {
  key: string
  at: number
  tasks: TaskView[]
}
export interface ArchiveMonthGroup {
  key: string
  days: ArchiveDayGroup[]
}
export function groupArchiveByMonthDay(tasks: readonly TaskView[]): ArchiveMonthGroup[] {
  const months: ArchiveMonthGroup[] = []
  for (const task of [...tasks].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.id.localeCompare(b.id))) {
    const at = task.updatedAt ?? 0
    const monthKey = archiveMonthKey(at)
    const date = new Date(at)
    const dayKey = `${monthKey}-${String(date.getDate()).padStart(2, '0')}`
    let month = months.find((row) => row.key === monthKey)
    if (month === undefined) {
      month = { key: monthKey, days: [] }
      months.push(month)
    }
    let day = month.days.find((row) => row.key === dayKey)
    if (day === undefined) {
      day = { key: dayKey, at, tasks: [] }
      month.days.push(day)
    }
    day.tasks.push(task)
  }
  // 同一天内最早创建的在上面；跨天/月仍按归档时间倒序（Host 分页游标也是 updatedAt）。
  for (const month of months) {
    for (const day of month.days) day.tasks.sort(compareTaskCreatedAt)
  }
  return months
}

/**
 * 回收站数量（tab 徽标 / 「全量 N 条」）：counts 是全域权威计数，tasks 只在旧快照
 * 缺 counts 时兜底；两者按状态取 max，避免 cancelled 同时在 counts 与 tasks 中被算两次。
 */
export function archiveCount(input: { counts?: Readonly<Record<string, number | undefined>>; tasks: readonly TaskView[] }): number {
  const counts = input.counts ?? {}
  const archivedInTasks = input.tasks.filter((task) => task.status === 'archived').length
  const cancelledInTasks = input.tasks.filter((task) => task.status === 'cancelled').length
  return Math.max(counts.archived ?? 0, archivedInTasks) + Math.max(counts.cancelled ?? 0, cancelledInTasks)
}

/**
 * 悬停依赖聚焦用的图：只有存在**可见关联**（快照里能找到的同图节点）时才返回连通分量；
 * 无依赖的卡返回 null，避免「淡出全板但没有任何高亮/连线」的空效果。
 */
export function dependencyHighlightChain(tasks: readonly TaskView[], taskId: string): ReadonlySet<string> | null {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  if (!byId.has(taskId)) return null
  const chain = dependencyClosure(tasks, taskId)
  for (const id of chain) {
    if (id !== taskId && byId.has(id)) return chain
  }
  return null
}

/** 看板五列实际渲染的任务：cancelled/archived/未知状态不在列里，不参与悬停关联。 */
export function boardVisibleTasks(tasks: readonly TaskView[]): TaskView[] {
  return tasks.filter((task) => {
    const column = boardColumnOf(task.status)
    return column !== 'trash' && column !== 'unknown'
  })
}

/**
 * 任务引用纯文本：`任务标题 + 空格 + 任务 id`。
 * 卡片标题点击复制与 `@` 任务引用共用同一格式；无标题时退化为任务 id。
 */
export function taskReferenceText(task: Pick<TaskView, 'id' | 'title'>): string {
  const title = typeof task.title === 'string' ? task.title.trim() : ''
  return title === '' ? task.id : `${title} ${task.id}`
}

/** 快照 `workSessions` 里与看板提示相关的字段（Host 已带 title 时直接复用）。 */
export interface BoardSessionLink {
  sessionId: string
  taskId: string
  title?: string
}

/**
 * 看板「共享会话」索引：按任务当前绑定的 `primarySessionId` 分组。
 *
 * 一次构建、悬停 O(1) 查组（不按 hover 重扫全板）；只读快照字段，不改任务语义。
 * `primarySessionId`/`primarySessionTitle` 由 Host 的 `buildTaskView` 输出；缺省/空串
 * 的任务只参与依赖高亮。标题同样只来自快照（任务行或 `workSessions`），悬停不发请求。
 */
export interface BoardSessionIndex {
  /** taskId → primarySessionId（仅非空；高亮口径只看它） */
  byTask: ReadonlyMap<string, string>
  /** primarySessionId → 使用该会话的任务 id（保持快照顺序） */
  bySession: ReadonlyMap<string, readonly string[]>
  /** taskId → 关联会话 id（primary 在前，`workSessions` 追加去重）；只服务提示文案 */
  sessionsByTask: ReadonlyMap<string, readonly string[]>
  /** sessionId → 快照下发的标题（空串/缺省 = 未命名或未加载） */
  titles: ReadonlyMap<string, string>
  /** sessionId → 关联的可见卡数（含非 primary 的 work 会话），用于判断“共享” */
  cardCountBySession: ReadonlyMap<string, number>
}

export function buildBoardSessionIndex(
  tasks: readonly TaskView[],
  workSessions: readonly BoardSessionLink[] = [],
): BoardSessionIndex {
  const byTask = new Map<string, string>()
  const bySession = new Map<string, string[]>()
  const sessionsByTask = new Map<string, string[]>()
  const titles = new Map<string, string>()
  const cardCountBySession = new Map<string, number>()
  /** 同一 (task, session) 只计一次；标题先到先得（primary 优先），后到的只补空标题。 */
  const linkSession = (taskId: string, sessionId: string, title: string | undefined): void => {
    if (sessionId === '') return
    const kept = title?.trim() ?? ''
    if (kept !== '' && !titles.has(sessionId)) titles.set(sessionId, kept)
    const list = sessionsByTask.get(taskId)
    if (list === undefined) {
      sessionsByTask.set(taskId, [sessionId])
      cardCountBySession.set(sessionId, (cardCountBySession.get(sessionId) ?? 0) + 1)
      return
    }
    if (list.includes(sessionId)) return
    list.push(sessionId)
    cardCountBySession.set(sessionId, (cardCountBySession.get(sessionId) ?? 0) + 1)
  }
  for (const task of tasks) {
    const sessionId = task.primarySessionId
    if (sessionId === undefined || sessionId === '') continue
    byTask.set(task.id, sessionId)
    const group = bySession.get(sessionId)
    if (group === undefined) bySession.set(sessionId, [task.id])
    else group.push(task.id)
    linkSession(task.id, sessionId, task.primarySessionTitle)
  }
  const visible = new Set(tasks.map((task) => task.id))
  for (const link of workSessions) {
    if (!visible.has(link.taskId)) continue
    linkSession(link.taskId, link.sessionId, link.title)
  }
  return { byTask, bySession, sessionsByTask, titles, cardCountBySession }
}

/** 悬停提示最多列几个会话标题；其余折叠成「+M」。 */
export const BOARD_SESSION_HINT_MAX = 3

export interface BoardSessionHintEntry {
  sessionId: string
  /** 快照标题；空串表示未命名/未加载，渲染时兜底文案。 */
  title: string
}

export interface BoardSessionHint {
  entries: BoardSessionHintEntry[]
  /** 超出上限被折叠的会话数（0 = 全部展示）。 */
  more: number
}

/**
 * 悬停卡片的会话标题列表：只列「至少两张可见卡关联」的会话（真共享），最多 max 个。
 * 现在通常只有 primarySessionId 一项；未来一张卡关联多个共享会话时自然显示多条 + 「+M」。
 */
export function boardSessionHint(index: BoardSessionIndex, taskId: string, max = BOARD_SESSION_HINT_MAX): BoardSessionHint | null {
  const ids = index.sessionsByTask.get(taskId)
  if (ids === undefined) return null
  const shared = ids.filter((id) => (index.cardCountBySession.get(id) ?? 0) >= 2)
  if (shared.length === 0) return null
  const limit = Math.max(1, Math.trunc(max))
  return {
    entries: shared.slice(0, limit).map((id) => ({ sessionId: id, title: index.titles.get(id) ?? '' })),
    more: Math.max(0, shared.length - limit),
  }
}

/**
 * 悬停/聚焦一张卡时要高亮的同会话任务集合；没有「至少两张卡共享」时返回 null，
 * 与 `dependencyHighlightChain` 一样避免「淡出全板却没有任何高亮」的空效果。
 */
export function sessionHighlightChain(index: BoardSessionIndex, taskId: string): ReadonlySet<string> | null {
  const sessionId = index.byTask.get(taskId)
  if (sessionId === undefined) return null
  const group = index.bySession.get(sessionId)
  if (group === undefined || group.length < 2) return null
  return new Set(group)
}

/**
 * 看板卡片的直接高亮组（A2，2026-12-08；2026-12-08 第 3 轮加依赖并集）：
 * - 同需求：requirement 归一化后完全相等的可见卡（≥2 张才生效）
 * - 同会话：primarySessionId 相同的可见卡（≥2 张才生效）
 * - 有依赖：dependsOn 双向连通的可见卡（≥2 张才生效）
 *
 * `related` 是三类关系的并集，并始终包含锚点：悬停一张卡时组内卡保持原样，
 * 组外卡暗淡；没有任何关系时 `related` 只有锚点，效果是「只亮自己」。
 * 锚点不在可见快照（被筛掉/回收站）时 `related` 为 null，不淡化整板。
 */
export interface BoardHighlightGroups {
  /** 同需求组（含锚点）；少于两张或未设置需求时为 null。 */
  requirement: ReadonlySet<string> | null
  /** 同会话组（含锚点）；少于两张或未绑定会话时为 null。 */
  session: ReadonlySet<string> | null
  /** 依赖连通分量（含锚点）；没有可见依赖时为 null。 */
  dependency: ReadonlySet<string> | null
  /** 锚点 + 三类关系并集；锚点不在可见快照时为 null。 */
  related: ReadonlySet<string> | null
}

export function boardHighlightGroups(
  tasks: readonly TaskView[],
  sessions: BoardSessionIndex,
  taskId: string,
): BoardHighlightGroups {
  const active = tasks.find(task => task.id === taskId)
  let requirement: ReadonlySet<string> | null = null
  const key = boardRequirementKey(active?.requirement)
  if (active !== undefined && key !== undefined) {
    const group = tasks.filter(task => boardRequirementKey(task.requirement) === key)
    if (group.length > 1) requirement = new Set(group.map(task => task.id))
  }
  const session = sessionHighlightChain(sessions, taskId)
  const dependency = dependencyHighlightChain(tasks, taskId)
  const related = active === undefined || taskId === '' ? null : new Set([taskId])
  for (const group of [requirement, session, dependency]) {
    if (group === null || related === null) continue
    for (const id of group) related.add(id)
  }
  return { requirement, session, dependency, related }
}

/**
 * 悬停迟滞（2026-12-08）：卡片之间是 8px 空隙，正常速度横穿时指针会短暂
 * 落在死区。离开卡片只安排一次延迟清除（80–150ms），期间进入新卡即取消，
 * 于是高亮不会在空隙里闪断；真正离开看板由容器 `clearNow` 立即收起。
 * 时间源与回调都可注入，便于单测不依赖真实计时。
 */
export const BOARD_HOVER_CLEAR_MS = 120

export interface HoverHysteresisClock {
  set(callback: () => void, delayMs: number): number
  clear(handle: number): void
}

export interface HoverHysteresis {
  /** 进入卡片：取消待执行的清除。 */
  enter(): void
  /** 离开卡片：延迟清除；重复调用只保留一个计时器。 */
  leave(): void
  /** 立即清除（真正离开看板/切 tab）。 */
  clearNow(): void
  /** 取消待执行清除且不触发回调（卸载）。 */
  dispose(): void
  /** 是否有待执行的清除。 */
  pending(): boolean
}

const DEFAULT_HOVER_CLOCK: HoverHysteresisClock = {
  set: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clear: handle => { globalThis.clearTimeout(handle) },
}

export function createHoverHysteresis(
  clear: () => void,
  delayMs = BOARD_HOVER_CLEAR_MS,
  clock: HoverHysteresisClock = DEFAULT_HOVER_CLOCK,
): HoverHysteresis {
  let handle: number | null = null
  const cancel = (): void => {
    if (handle === null) return
    clock.clear(handle)
    handle = null
  }
  return {
    enter: cancel,
    leave() {
      cancel()
      handle = clock.set(() => {
        handle = null
        clear()
      }, Math.max(0, delayMs))
    },
    clearNow() {
      cancel()
      clear()
    },
    dispose: cancel,
    pending: () => handle !== null,
  }
}

/** 可见卡按工作区分组计数：卡片工作区行 tooltip 的「看板内 N 张卡」。 */
export function boardWorkspaceCounts(tasks: readonly TaskView[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>()
  for (const task of tasks) {
    const key = task.workspaceId ?? ''
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

/** 与 Host `REQUIREMENT_MAX` 一致：输入框 maxLength 与本地截断用。 */
export const REQUIREMENT_MAX_CHARS = 80

/** 与 Host `DEPENDS_ON_MAX` 一致：依赖编辑器前端上限（Host 侧仍会校验）。 */
export const DEPENDS_ON_MAX = 20

/** 需求名比较键：与 Host 写入时同一归一化（trim + 连续空白压一），空串=未设置。 */
export function boardRequirementKey(value: string | undefined | null): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().replace(/\s+/gu, ' ')
  return normalized === '' ? undefined : normalized
}

/** 明细里「从已有需求名里选择」的候选：去重、按本地化排序，避免同一需求多种写法。 */
export function boardRequirementOptions(tasks: readonly Pick<TaskView, 'requirement'>[]): string[] {
  const names = new Set<string>()
  for (const task of tasks) {
    const key = boardRequirementKey(task.requirement)
    if (key !== undefined) names.add(key)
  }
  return [...names].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

/** 卡片在依赖连线覆盖层坐标系里的矩形（相对看板滚动容器）。 */
export interface BoardCardBox {
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * 卡片是否完整落在所有裁剪祖先（列滚动区 / 列横向滚动容器）的可视矩形内。
 *
 * 被列滚动区滚出或被列容器裁剪的卡片仍然留在 DOM 里，`getBoundingClientRect()` 也仍有坐标；
 * 只按 `[data-task-id]` 判断会把连线画到被裁剪卡片所在的空白/列底，所以连线两端必须
 * 同时满足「已渲染 + 未被列裁剪」。部分被裁的卡片同样视为不可见（避免线端落在被裁边缘）；
 * 四边全 0 的裁剪框是未布局占位（如无布局测试环境），不参与裁剪；容差 0.5px 吸收子像素误差。
 */
export function isBoardCardVisibleInClips(
  box: BoardCardBox,
  clips: readonly BoardCardBox[],
  tolerance = 0.5,
): boolean {
  if (!(box.right > box.left && box.bottom > box.top)) return false
  if (!Number.isFinite(box.left) || !Number.isFinite(box.right) || !Number.isFinite(box.top) || !Number.isFinite(box.bottom)) {
    return false
  }
  for (const clip of clips) {
    if (clip.left === 0 && clip.right === 0 && clip.top === 0 && clip.bottom === 0) continue
    if (
      box.left < clip.left - tolerance
      || box.right > clip.right + tolerance
      || box.top < clip.top - tolerance
      || box.bottom > clip.bottom + tolerance
    ) return false
  }
  return true
}

function formatPathPoint(value: number): string {
  return String(Math.round(value * 10) / 10)
}

/** 依赖连线的三次贝塞尔控制点（与 `dependencyEdgePath` 同一套锚点规则）。 */
export interface DependencyEdgeCurve {
  sx: number
  sy: number
  c1x: number
  c1y: number
  c2x: number
  c2y: number
  tx: number
  ty: number
}

/**
 * 两卡之间连线的曲线参数：取**最近的一对边**进出，两端都钉在该边的**中点**——
 * 纵排（同一列，x 区间重叠）时连下卡的顶边中点与上卡的底边中点，跨列时连左右相对两条竖边的中点。
 * 中点锚定让「同一张卡的多条连线」共用一个进出点：不会从卡片角落出发，
 * 也不会出现同一个目标卡上三个箭头落在三个高度的乱线。投影/转角内缩已废弃。
 */
export function dependencyEdgeCurve(from: BoardCardBox, to: BoardCardBox): DependencyEdgeCurve {
  const fromMidX = (from.left + from.right) / 2
  const fromMidY = (from.top + from.bottom) / 2
  const toMidX = (to.left + to.right) / 2
  const toMidY = (to.top + to.bottom) / 2
  const sameColumn = Math.min(from.right, to.right) > Math.max(from.left, to.left)
  if (sameColumn) {
    const downward = toMidY >= fromMidY
    const sx = fromMidX
    const tx = toMidX
    const sy = downward ? from.bottom : from.top
    const ty = downward ? to.top : to.bottom
    const control = Math.max(10, Math.abs(ty - sy) * 0.42) * (downward ? 1 : -1)
    return { sx, sy, c1x: sx, c1y: sy + control, c2x: tx, c2y: ty - control, tx, ty }
  }
  const rightward = toMidX >= fromMidX
  const sx = rightward ? from.right : from.left
  const tx = rightward ? to.left : to.right
  const sy = fromMidY
  const ty = toMidY
  const control = Math.max(30, Math.abs(tx - sx) * 0.42) * (rightward ? 1 : -1)
  return { sx, sy, c1x: sx + control, c1y: sy, c2x: tx - control, c2y: ty, tx, ty }
}

/** 曲线路径字符串；与 `dependencyEdgeCurve` 共用一套锚点。 */
export function dependencyEdgePath(from: BoardCardBox, to: BoardCardBox): string {
  const curve = dependencyEdgeCurve(from, to)
  return `M ${formatPathPoint(curve.sx)} ${formatPathPoint(curve.sy)} C ${formatPathPoint(curve.c1x)} ${formatPathPoint(curve.c1y)}, ${formatPathPoint(curve.c2x)} ${formatPathPoint(curve.c2y)}, ${formatPathPoint(curve.tx)} ${formatPathPoint(curve.ty)}`
}

/** 曲线上参数 t（0–1）处的点；用于把档位标签钉在线上的可读位置。 */
export function dependencyEdgePointAt(curve: DependencyEdgeCurve, t: number): { x: number; y: number } {
  const mt = 1 - t
  const a = mt * mt * mt
  const b = 3 * mt * mt * t
  const c = 3 * mt * t * t
  const d = t * t * t
  return {
    x: a * curve.sx + b * curve.c1x + c * curve.c2x + d * curve.tx,
    y: a * curve.sy + b * curve.c1y + c * curve.c2y + d * curve.ty,
  }
}

/** 连线档位标签的字号与高度（CSS 与测量共用）。 */
export const DEPENDENCY_LABEL_FONT_SIZE = 9.5
export const DEPENDENCY_LABEL_HEIGHT = 16
export const DEPENDENCY_LABEL_GLYPH_WIDTH = 18
/** 单字退化的最小定位边距（相对 columns-wrap 可视区）。 */
export const DEPENDENCY_LABEL_MARGIN = 2
/** 覆盖层宽度低于该值时只画单字档位符号（570 档）。 */
export const DEPENDENCY_LABEL_FULL_MIN_WIDTH = 640

const CJK_CHAR = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/

/** 标签宽度估算：CJK 全角按字号计，拉丁/数字按 0.56 字号计，再加左右内边距。 */
export function dependencyEdgeLabelWidth(text: string): number {
  let units = 0
  for (const char of Array.from(text)) units += CJK_CHAR.test(char) ? 1 : 0.56
  return Math.max(DEPENDENCY_LABEL_GLYPH_WIDTH, Math.round(units * DEPENDENCY_LABEL_FONT_SIZE + 10))
}

/** 标签矩形（覆盖层坐标）。 */
export interface DependencyLabelBox {
  left: number
  right: number
  top: number
  bottom: number
}

export interface DependencyLabelBounds {
  width: number
  height: number
}

function boxesOverlap(a: DependencyLabelBox, b: DependencyLabelBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/** 标签优先落在线中点；被卡片内容/已有标签挡住时沿曲线前后找最近的空位。 */
const DEPENDENCY_LABEL_SAMPLES: readonly number[] = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9]

/**
 * 计算标签中心点：盒子必须留在看板可视区内、不与任何卡片内容框相交、不与已放标签相交。
 * 找不到位置返回 null（调用方再降级文案或隐藏标签）。
 */
export function placeDependencyLabel(
  curve: DependencyEdgeCurve,
  width: number,
  height: number,
  bounds: DependencyLabelBounds,
  obstacles: readonly DependencyLabelBox[],
  placed: readonly DependencyLabelBox[],
): { x: number; y: number } | null {
  const halfWidth = width / 2
  const halfHeight = height / 2
  for (const t of DEPENDENCY_LABEL_SAMPLES) {
    const point = dependencyEdgePointAt(curve, t)
    const box = {
      left: point.x - halfWidth,
      right: point.x + halfWidth,
      top: point.y - halfHeight,
      bottom: point.y + halfHeight,
    }
    if (box.left < DEPENDENCY_LABEL_MARGIN || box.right > bounds.width - DEPENDENCY_LABEL_MARGIN) continue
    if (box.top < DEPENDENCY_LABEL_MARGIN || box.bottom > bounds.height - DEPENDENCY_LABEL_MARGIN) continue
    if (obstacles.some(obstacle => boxesOverlap(box, obstacle))) continue
    if (placed.some(other => boxesOverlap(box, other))) continue
    return { x: point.x, y: point.y }
  }
  return null
}

/** 看板列宽：默认五列等分；拖动只改相邻两列的 fr 比例。 */
export const BOARD_COLUMN_COUNT = 5
export const BOARD_COLUMN_MIN_PX = 180
export const BOARD_COLUMN_FR_STORAGE_KEY = 'dshc:board-column-fr:v1'
export const DEFAULT_BOARD_COLUMN_FR: readonly number[] = [1, 1, 1, 1, 1]

/* ---------------------------------------------------------------------------
 * 卡片密度（纯界面偏好）
 *
 * `detailed` = 现有三段大卡；`compact` = 只渲染标题 + 工作区的小卡。
 * 只影响渲染，不进入任务数据、筛选或排序。localStorage 存字符串枚举；
 * 缺失/损坏/未知值一律回落 detailed。
 * ------------------------------------------------------------------------- */

/** 卡片密度。 */
export type BoardDensity = 'detailed' | 'compact'

/** 单卡覆盖：taskId → 该卡的密度；只存与全局基准不同的卡。 */
export type BoardDensityOverrides = Readonly<Record<string, BoardDensity>>

/** localStorage key（全局基准）。 */
export const BOARD_DENSITY_STORAGE_KEY = 'dshc:board-density:v1'

/** localStorage key（单卡覆盖，按 taskId）。 */
export const BOARD_DENSITY_OVERRIDES_STORAGE_KEY = 'dshc:board-density-overrides:v1'

/** 同文档多实例（主面板 + 右侧栏页签）同步用的自定义事件。 */
export const BOARD_DENSITY_EVENT = 'dshc:board-density-changed'

/** 自定义事件载荷：全局基准 + 覆盖表一起带，避免两个 BoardPage 读到半更新状态。 */
export interface BoardDensityEventDetail {
  density: BoardDensity
  overrides: BoardDensityOverrides
}

/** 归一化密度值：只有显式 compact 才紧凑，其它一律详细。 */
export function normalizeBoardDensity(value: unknown): BoardDensity {
  return value === 'compact' ? 'compact' : 'detailed'
}

/** 解析覆盖表：非对象/非法条目丢弃；`__proto__` 等危险 key 不接收。 */
export function normalizeBoardDensityOverrides(value: unknown): BoardDensityOverrides {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const overrides: Record<string, BoardDensity> = {}
  for (const [taskId, density] of Object.entries(value as Record<string, unknown>)) {
    if (taskId === '' || taskId === '__proto__' || taskId === 'constructor' || taskId === 'prototype') continue
    if (density === 'compact' || density === 'detailed') overrides[taskId] = density
  }
  return overrides
}

/** 解析 localStorage 里的覆盖表 JSON；损坏时整表丢弃。 */
export function parseBoardDensityOverrides(raw: string | null): BoardDensityOverrides {
  if (raw === null || raw === '') return {}
  try {
    return normalizeBoardDensityOverrides(JSON.parse(raw))
  } catch {
    return {}
  }
}

/** 读取本地密度偏好；localStorage 不可用/损坏时回落 detailed。 */
export function readStoredBoardDensity(storage: BoardReadStorage | undefined = defaultBoardReadStorage()): BoardDensity {
  try {
    return normalizeBoardDensity(storage?.getItem(BOARD_DENSITY_STORAGE_KEY) ?? null)
  } catch {
    return 'detailed'
  }
}

/** 读取单卡覆盖；localStorage 不可用/损坏时回落空表。 */
export function readStoredBoardDensityOverrides(
  storage: BoardReadStorage | undefined = defaultBoardReadStorage(),
): BoardDensityOverrides {
  try {
    return parseBoardDensityOverrides(storage?.getItem(BOARD_DENSITY_OVERRIDES_STORAGE_KEY) ?? null)
  } catch {
    return {}
  }
}

/** 写覆盖表；只影响界面偏好，失败静默。 */
export function storeBoardDensityOverrides(
  overrides: BoardDensityOverrides,
  storage: BoardReadStorage | undefined = defaultBoardReadStorage(),
): void {
  try {
    storage?.setItem(BOARD_DENSITY_OVERRIDES_STORAGE_KEY, JSON.stringify(normalizeBoardDensityOverrides(overrides)))
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
}

/** 某张卡的有效密度：有覆盖用覆盖，否则用全局基准。 */
export function boardCardDensity(
  globalDensity: BoardDensity,
  overrides: BoardDensityOverrides,
  taskId: string,
): BoardDensity {
  return overrides[taskId] ?? globalDensity
}

/**
 * 单卡切换：目标 = 当前有效密度的反面。
 * 若目标等于全局基准，删除覆盖（回到跟随全局）；否则写入覆盖。
 * 已无变化时返回原引用，避免无谓 re-render。
 */
export function toggleBoardCardDensity(
  overrides: BoardDensityOverrides,
  taskId: string,
  globalDensity: BoardDensity,
): BoardDensityOverrides {
  const current = boardCardDensity(globalDensity, overrides, taskId)
  const next = current === 'compact' ? 'detailed' : 'compact'
  if (next === globalDensity) {
    if (overrides[taskId] === undefined) return overrides
    const copy: Record<string, BoardDensity> = { ...overrides }
    delete copy[taskId]
    return copy
  }
  if (overrides[taskId] === next) return overrides
  return { ...overrides, [taskId]: next }
}

/**
 * 写入全局基准 + 覆盖表，并在同文档广播完整载荷。
 * 顶部全局切换传 `{}` 覆盖表，即「全部切详细/紧凑并清空单卡覆盖」。
 * 跨窗口同步由另一个 BoardPage 监听两个 storage key 完成；写入失败静默。
 */
export function storeBoardDensityPref(
  density: BoardDensity,
  overrides: BoardDensityOverrides,
  storage: BoardReadStorage | undefined = defaultBoardReadStorage(),
): void {
  const nextDensity = normalizeBoardDensity(density)
  const nextOverrides = normalizeBoardDensityOverrides(overrides)
  try {
    storage?.setItem(BOARD_DENSITY_STORAGE_KEY, nextDensity)
    storage?.setItem(BOARD_DENSITY_OVERRIDES_STORAGE_KEY, JSON.stringify(nextOverrides))
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try {
    window.dispatchEvent(new CustomEvent(BOARD_DENSITY_EVENT, {
      detail: { density: nextDensity, overrides: nextOverrides } satisfies BoardDensityEventDetail,
    }))
  } catch {
    /* 自定义事件不可用时由调用方本地 state 兜底 */
  }
}

/** 兼容入口：只改全局基准并清空覆盖。 */
export function storeBoardDensity(
  density: BoardDensity,
  storage: BoardReadStorage | undefined = defaultBoardReadStorage(),
): void {
  storeBoardDensityPref(density, {}, storage)
}

/* ---------------------------------------------------------------------------
 * 泳道隐藏（整列，含列头）
 *
 * 纯视图状态：隐藏的列不渲染，剩余列按原 fr 比例重新分配宽度；不改筛选、
 * 不改列计数、不改任务状态。localStorage 只存列 id 数组；读取时过滤未知 id、
 * 去重、按看板列顺序归一化，旧版本/被手改的存储值不会让布局出问题。
 * ------------------------------------------------------------------------- */

/** localStorage key：隐藏的列 id 数组（v2 语义 = 整列隐藏；旧 v1 收起正文的键不复用）。 */
export const BOARD_HIDDEN_STORAGE_KEY = 'dshc:board-hidden:v2'

/**
 * 归一化已隐藏的列集合：只保留五个已知列 id，去重并按看板列顺序排序。
 * 非数组（或存储损坏）回落空数组 = 全部显示。
 */
export function normalizeBoardHidden(value: unknown): BoardColumnId[] {
  if (!Array.isArray(value)) return []
  const known = new Set<string>(BOARD_COLUMNS.map(column => column.id))
  const picked = new Set<string>()
  for (const item of value) {
    if (typeof item === 'string' && known.has(item)) picked.add(item)
  }
  return BOARD_COLUMNS.map(column => column.id).filter(id => picked.has(id))
}

/** 点列头隐藏按钮：已隐藏则显示，未隐藏则隐藏；返回归一化后的新数组。 */
export function toggleBoardHidden(hidden: readonly BoardColumnId[], id: BoardColumnId): BoardColumnId[] {
  const next = hidden.includes(id) ? hidden.filter(item => item !== id) : [...hidden, id]
  return normalizeBoardHidden(next)
}

/** 当前可见的列（保持看板列顺序）；隐藏列整列不渲染。 */
export function boardVisibleColumns(hidden: readonly BoardColumnId[]): BoardColumn[] {
  const hiddenSet = new Set<string>(hidden)
  return BOARD_COLUMNS.filter(column => !hiddenSet.has(column.id))
}

/** 只取可见列的 fr：grid 列数随隐藏列减少，剩余列按原比例吃掉空出来的宽度。 */
export function visibleBoardColumnFr(fr: readonly number[], hidden: readonly BoardColumnId[]): number[] {
  const hiddenSet = new Set<string>(hidden)
  return fr.filter((_, index) => {
    const column = BOARD_COLUMNS[index]
    return column !== undefined && !hiddenSet.has(column.id)
  })
}

/**
 * 把可见列拖拽后的 fr 写回五列数组：隐藏列保留原值，可见列按顺序落位，
 * 这样恢复隐藏列时仍回到它原来的宽度比例。
 */
export function applyVisibleBoardColumnFr(
  fr: readonly number[],
  hidden: readonly BoardColumnId[],
  visibleFr: readonly number[],
): number[] {
  const hiddenSet = new Set<string>(hidden)
  let cursor = 0
  return fr.map((value, index) => {
    const column = BOARD_COLUMNS[index]
    if (column === undefined || hiddenSet.has(column.id)) return value
    const next = visibleFr[cursor]
    cursor += 1
    return next ?? value
  })
}

/** localStorage 读回的列宽必须是 5 个正数，否则回落默认等分。 */
export function normalizeBoardColumnFr(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== BOARD_COLUMN_COUNT) return null
  const numbers: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isFinite(item) || item <= 0) return null
    numbers.push(item)
  }
  return numbers
}

/**
 * 拖动第 index 与 index+1 列之间的分隔条：按 px 位移换算成 fr，总和保持不变，
 * 两列都不低于 minPx（换算成 minFr）；拖过头时反向补偿，避免总宽漂移。
 */
export function resizeBoardColumnFr(
  fr: readonly number[],
  index: number,
  deltaPx: number,
  availablePx: number,
  minPx = BOARD_COLUMN_MIN_PX,
): number[] {
  const next = [...fr]
  if (index < 0 || index >= next.length - 1 || availablePx <= 0) return next
  const sum = next.reduce((total, value) => total + value, 0)
  if (sum <= 0) return next
  const minFr = (minPx * sum) / availablePx
  const deltaFr = (deltaPx * sum) / availablePx
  let left = (next[index] ?? 1) + deltaFr
  let right = (next[index + 1] ?? 1) - deltaFr
  if (left < minFr) {
    right -= minFr - left
    left = minFr
  }
  if (right < minFr) {
    left -= minFr - right
    right = minFr
  }
  next[index] = Math.max(minFr, left)
  next[index + 1] = Math.max(minFr, right)
  // 极端情况下（两列都无法再压缩）保持总和不变。
  const drift = sum - next.reduce((total, value) => total + value, 0)
  next[index] = (next[index] ?? minFr) + drift
  return next
}

/* ---------------------------------------------------------------------------
 * 依赖边档位（done/report）：卡片第 4 行 chip、阻塞徽标与 chip 浮层共用。
 * 只读快照字段；旧 Host 缺 dependencyEdges 时按 dependsOn + waitingFor 降级。
 * ------------------------------------------------------------------------- */

export type DependencyEdgeState = 'done' | 'report-ready' | 'waiting-report' | 'waiting-accept' | 'cancelled' | 'missing'

/** 入边视图：优先用 Host 下发的 dependencyEdges；旧 Host 按 dependsOn/waitingFor 降级为 done 档。 */
export function dependencyEdgesOf(task: TaskView): TaskDependencyEdgeView[] {
  if (Array.isArray(task.dependencyEdges) && task.dependencyEdges.length > 0) return task.dependencyEdges
  const ids = task.dependsOn ?? []
  if (ids.length === 0) return []
  const waiting = new Set(task.waitingFor ?? [])
  return ids.map(id => ({
    taskId: id,
    mode: 'done' as const,
    explicit: false,
    state: waiting.has(id) ? 'waiting-accept' as const : 'done' as const,
  }))
}

/** 标题徽标「阻塞 N」：Host 计算；旧 Host 缺省为 0。 */
export function blockingDownstreamOf(task: Pick<TaskView, 'blockingDownstream'>): number {
  return typeof task.blockingDownstream === 'number' && task.blockingDownstream > 0 ? task.blockingDownstream : 0
}

/** chip 排序：未放行的门控边在前，其余保持原顺序（稳定分区）。 */
export function sortDependencyEdges(edges: readonly TaskDependencyEdgeView[]): TaskDependencyEdgeView[] {
  const blocking = edges.filter(edge => edge.state === 'waiting-accept' || edge.state === 'waiting-report')
  const rest = edges.filter(edge => edge.state !== 'waiting-accept' && edge.state !== 'waiting-report')
  return [...blocking, ...rest]
}

/** 全部入边都已放行（压缩成绿色汇总 chip 的条件）。 */
export function dependenciesAllReleased(edges: readonly TaskDependencyEdgeView[]): boolean {
  return edges.length > 0 && edges.every(edge => edge.state === 'done' || edge.state === 'report-ready' || edge.state === 'cancelled' || edge.state === 'missing')
}

/** chip 用的上游短标题（最多 6 个码点；缺标题时用 id 末 4 位）。 */
export function dependencyChipTitle(edge: TaskDependencyEdgeView, taskById?: ReadonlyMap<string, TaskView>): string {
  const raw = (edge.title ?? taskById?.get(edge.taskId)?.title ?? '').trim()
  if (raw === '') return `#${edge.taskId.slice(-4)}`
  const chars = Array.from(raw)
  return chars.length <= 6 ? raw : `${chars.slice(0, 6).join('')}…`
}

/** 档位词三档：long/short/compact（容器查询控制显示哪一份）。 */
export function dependencyModeLabels(mode: 'done' | 'report'): { long: string; short: string; compact: string } {
  return mode === 'report'
    ? { long: '报告后', short: '报告', compact: '◐' }
    : { long: '验收后', short: '验收', compact: '✓' }
}

/** 状态点色调（沿用依赖 dot 语义）。 */
export function dependencyDotTone(edge: TaskDependencyEdgeView): 'success' | 'warn' | 'danger' | 'muted' | 'accent' {
  if (edge.state === 'cancelled' || edge.state === 'missing') return 'muted'
  if (edge.state === 'done' || edge.state === 'report-ready') return 'success'
  if (edge.status === 'blocked') return 'danger'
  if (edge.status === 'review') return 'accent'
  return 'warn'
}

/** 已开工（非 draft/proposed、非终态）状态：门控只表示「下一轮」等待，不影响当前轮。 */
export function isStartedTaskStatus(status: string | undefined): boolean {
  return status === 'queued' || status === 'running' || status === 'blocked' || status === 'review'
}

/** 该边是否在当前轮之后才会被门控（已开工任务上未放行的边）。 */
export function edgeWaitsNextRound(task: Pick<TaskView, 'status'>, edge: TaskDependencyEdgeView): boolean {
  return isStartedTaskStatus(task.status) && (edge.state === 'waiting-accept' || edge.state === 'waiting-report')
}

/** 状态说明的 i18n key（卡片 tooltip / 抽屉 / 浮层共用）。 */
export function dependencyStateKey(edge: TaskDependencyEdgeView, short = false): string {
  switch (edge.state) {
    case 'done': return short ? 'board.card.depStateDone' : 'board.card.depStateDoneLong'
    case 'report-ready': return 'board.card.depStateReportReady'
    case 'waiting-report': return 'board.card.depStateWaitingReport'
    case 'waiting-accept': return edge.reportPending === true ? 'board.card.depStatePendingReport' : 'board.card.depStateWaitingAccept'
    case 'cancelled': return 'board.card.depStateCancelled'
    case 'missing': return 'board.card.depStateMissing'
  }
}
