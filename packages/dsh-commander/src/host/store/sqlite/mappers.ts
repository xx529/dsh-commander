// JSON record ⇄ SQLite row 映射。
//
// 映射原则：
// - 查询/排序/关联字段落列；
// - 嵌套审计数据（acceptance/report/capabilities/jev 等）落 JSON1 TEXT，保证字段零丢失；
// - timeline 与 dependsOn 落子表（长期增长/关系数据，需要索引与外键）。
import type {
  BoardEditRecord,
  DispatchRecord,
  SessionLinkRecord,
  TaskRecord,
  TaskTimelineItem,
  WorkspaceRecord,
} from '../../schema.ts'
import type { SqlRow, SqlValue } from './db.ts'

export function jsonText(value: unknown): string | null {
  if (value === undefined) return null
  return JSON.stringify(value)
}

export function parseJson<T>(text: unknown, fallback: T): T {
  if (text === null || text === undefined || text === '') return fallback
  if (typeof text !== 'string') throw new Error(`invalid JSON column: expected TEXT, got ${typeof text}`)
  return JSON.parse(text) as T
}

const TASK_CORE = new Set([
  'v', 'id', 'title', 'goal', 'requirement', 'status', 'workspaceId', 'priority', 'commandId',
  'dispatchId', 'primarySessionId', 'round', 'acceptedBy', 'statusEnteredAt', 'archivedAt',
  'archivedFrom', 'reportOutcome', 'dependencyNotifiedAt', 'version', 'createdAt', 'updatedAt',
  'lastActivityAt',
])

export interface TaskWrite {
  row: Record<string, SqlValue>
  timeline: TaskTimelineItem[]
  dependencies: Array<{ dependsOn: string; unlockMode: 'done' | 'report'; ordinal: number }>
  hasDependsOn: boolean
}

export function taskToWrite(record: TaskRecord): TaskWrite {
  const { timeline, dependsOn, ...rest } = record
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(rest)) {
    if (!TASK_CORE.has(key)) extra[key] = value
  }
  const dependencies = (dependsOn ?? []).map((dependsOnId, ordinal) => ({
    dependsOn: dependsOnId,
    unlockMode: record.unlock?.[dependsOnId] === 'report' ? 'report' as const : 'done' as const,
    ordinal,
  }))
  return {
    row: {
      id: record.id,
      v: record.v,
      title: record.title,
      goal: record.goal,
      requirement: record.requirement ?? null,
      status: record.status,
      workspace_id: record.workspaceId,
      priority: record.priority,
      command_id: record.commandId ?? '',
      dispatch_id: record.dispatchId ?? null,
      primary_session_id: record.primarySessionId ?? null,
      round: record.round ?? null,
      accepted_by: record.acceptedBy ?? null,
      status_entered_at: record.statusEnteredAt ?? null,
      archived_at: record.archivedAt ?? null,
      archived_from: record.archivedFrom ?? null,
      report_outcome: record.reportOutcome ?? null,
      dependency_notified_at: record.dependencyNotifiedAt ?? null,
      version: record.version,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
      last_activity_at: record.lastActivityAt,
      has_depends_on: dependsOn !== undefined ? 1 : 0,
      extra_json: JSON.stringify(extra),
    },
    timeline,
    dependencies,
    hasDependsOn: dependsOn !== undefined,
  }
}

export function rowToTask(
  row: SqlRow,
  timeline: readonly TaskTimelineItem[],
  dependencies: readonly { dependsOn: string; unlockMode: string }[],
  hasDependsOn: boolean,
): TaskRecord {
  const extra = parseJson<Record<string, unknown>>(row.extra_json, {})
  const task = {
    v: 1 as const,
    id: String(row.id),
    title: String(row.title),
    goal: String(row.goal),
    status: String(row.status) as TaskRecord['status'],
    workspaceId: String(row.workspace_id),
    priority: String(row.priority) as TaskRecord['priority'],
    commandId: String(row.command_id ?? ''),
    version: Number(row.version),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    lastActivityAt: Number(row.last_activity_at),
    ...extra,
    timeline: [...timeline],
  } as TaskRecord

  if (row.requirement !== null) task.requirement = String(row.requirement)
  if (row.dispatch_id !== null) task.dispatchId = String(row.dispatch_id)
  if (row.primary_session_id !== null) task.primarySessionId = String(row.primary_session_id)
  if (row.round !== null) task.round = Number(row.round)
  if (row.accepted_by !== null) task.acceptedBy = String(row.accepted_by) as NonNullable<TaskRecord['acceptedBy']>
  if (row.status_entered_at !== null) task.statusEnteredAt = Number(row.status_entered_at)
  if (row.archived_at !== null) task.archivedAt = Number(row.archived_at)
  if (row.archived_from !== null) task.archivedFrom = String(row.archived_from) as NonNullable<TaskRecord['archivedFrom']>
  if (row.report_outcome !== null) task.reportOutcome = String(row.report_outcome) as NonNullable<TaskRecord['reportOutcome']>
  if (row.dependency_notified_at !== null) task.dependencyNotifiedAt = Number(row.dependency_notified_at)
  if (hasDependsOn) task.dependsOn = dependencies.map((item) => item.dependsOn)
  return task
}

export function timelineToRow(taskId: string, item: TaskTimelineItem, ordinal: number): Record<string, SqlValue> {
  return {
    task_id: taskId,
    ordinal,
    at: item.at,
    type: item.type,
    text: item.text,
    actor: item.actor ?? null,
    changes_json: jsonText(item.changes),
    deps_json: jsonText(item.deps),
    reason: item.reason ?? null,
    session_id: item.sessionId ?? null,
    seq: item.seq ?? null,
    round: item.round ?? null,
  }
}

export function rowToTimeline(row: SqlRow): TaskTimelineItem {
  const item = {
    at: Number(row.at),
    type: String(row.type) as TaskTimelineItem['type'],
    text: String(row.text),
  } as TaskTimelineItem
  if (row.actor !== null) item.actor = String(row.actor) as NonNullable<TaskTimelineItem['actor']>
  if (row.changes_json !== null) item.changes = parseJson(row.changes_json, [])
  if (row.deps_json !== null) item.deps = parseJson(row.deps_json, {})
  if (row.reason !== null) item.reason = String(row.reason)
  if (row.session_id !== null) item.sessionId = String(row.session_id)
  if (row.seq !== null) item.seq = Number(row.seq)
  if (row.round !== null) item.round = Number(row.round)
  return item
}

const DISPATCH_CORE = new Set([
  'v', 'id', 'taskId', 'createdAt', 'modelSuggestion', 'outcome', 'confirmedBy', 'round', 'kind',
  'requestId', 'sessionTitle',
])

export function dispatchToRow(record: DispatchRecord): Record<string, SqlValue> {
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (!DISPATCH_CORE.has(key)) extra[key] = value
  }
  return {
    id: record.id,
    v: record.v,
    task_id: record.taskId,
    created_at: record.createdAt,
    model_suggestion: record.modelSuggestion,
    outcome: record.outcome,
    confirmed_by: record.confirmedBy ?? null,
    round: record.round ?? null,
    kind: record.kind ?? null,
    request_id: record.requestId ?? null,
    session_title: record.sessionTitle ?? null,
    extra_json: JSON.stringify(extra),
  }
}

export function rowToDispatch(row: SqlRow): DispatchRecord {
  const extra = parseJson<Record<string, unknown>>(row.extra_json, {})
  const record = {
    v: 1 as const,
    id: String(row.id),
    taskId: String(row.task_id),
    createdAt: Number(row.created_at),
    modelSuggestion: String(row.model_suggestion ?? ''),
    outcome: String(row.outcome) as DispatchRecord['outcome'],
    ...extra,
  } as DispatchRecord
  if (row.confirmed_by !== null) record.confirmedBy = String(row.confirmed_by) as NonNullable<DispatchRecord['confirmedBy']>
  if (row.round !== null) record.round = Number(row.round)
  if (row.kind !== null) record.kind = String(row.kind) as NonNullable<DispatchRecord['kind']>
  if (row.request_id !== null) record.requestId = String(row.request_id)
  if (row.session_title !== null) record.sessionTitle = String(row.session_title)
  return record
}

export function sessionToRow(record: SessionLinkRecord): Record<string, SqlValue> {
  return {
    workspace_id: record.workspaceId,
    session_id: record.sessionId,
    v: record.v,
    task_id: record.taskId === '' ? null : record.taskId,
    role: record.role,
    mode: record.mode,
    created_at: record.createdAt,
    last_injected_turn_id: record.lastInjected?.turnId ?? null,
    last_injected_seq: record.lastInjected?.seq ?? null,
    last_injected_at: record.lastInjected?.at ?? null,
    round: record.round ?? null,
    status: record.status,
    generation: record.generation ?? null,
    retired_at: record.retiredAt ?? null,
  }
}

export function rowToSession(row: SqlRow): SessionLinkRecord {
  const record = {
    v: 1 as const,
    sessionId: String(row.session_id),
    workspaceId: String(row.workspace_id),
    taskId: row.task_id === null ? '' : String(row.task_id),
    role: String(row.role) as SessionLinkRecord['role'],
    mode: String(row.mode) as SessionLinkRecord['mode'],
    createdAt: Number(row.created_at),
    status: String(row.status) as SessionLinkRecord['status'],
  } as SessionLinkRecord
  if (row.last_injected_turn_id !== null) {
    record.lastInjected = {
      turnId: String(row.last_injected_turn_id),
      seq: Number(row.last_injected_seq ?? 0),
      at: Number(row.last_injected_at ?? 0),
    }
  }
  if (row.round !== null) record.round = Number(row.round)
  if (row.generation !== null) record.generation = Number(row.generation)
  if (row.retired_at !== null) record.retiredAt = Number(row.retired_at)
  return record
}

export function workspaceToRow(record: WorkspaceRecord): Record<string, SqlValue> {
  return {
    id: record.id,
    v: record.v,
    name: record.name,
    path: record.path,
    allowed: record.allowed ? 1 : 0,
    summary: record.summary,
    summary_source: record.summarySource,
    summary_updated_at: record.summaryUpdatedAt ?? null,
    permission_preset: record.permissionPreset ?? null,
    capability_policy_json: JSON.stringify(record.capabilityPolicy ?? { mode: 'inherit' }),
  }
}

export function rowToWorkspace(row: SqlRow): WorkspaceRecord {
  const record = {
    v: 1 as const,
    id: String(row.id),
    name: String(row.name),
    path: String(row.path),
    allowed: Number(row.allowed) === 1,
    summary: String(row.summary),
    summarySource: String(row.summary_source) as WorkspaceRecord['summarySource'],
    capabilityPolicy: parseJson(row.capability_policy_json, { mode: 'inherit' }) as WorkspaceRecord['capabilityPolicy'],
  } as WorkspaceRecord
  if (row.summary_updated_at !== null) record.summaryUpdatedAt = Number(row.summary_updated_at)
  if (row.permission_preset !== null) record.permissionPreset = String(row.permission_preset) as NonNullable<WorkspaceRecord['permissionPreset']>
  return record
}

export function boardEditToRow(record: BoardEditRecord): Record<string, SqlValue> {
  return {
    id: record.id,
    v: record.v,
    task_id: record.taskId,
    field: record.field,
    before_json: jsonText(record.before),
    after_json: jsonText(record.after),
    actor: record.actor,
    at: record.at,
    injected_at: record.injectedAt ?? null,
    injection_key: record.injectionKey ?? null,
  }
}

export function rowToBoardEdit(row: SqlRow): BoardEditRecord {
  const record = {
    v: 1 as const,
    id: String(row.id),
    taskId: String(row.task_id),
    field: String(row.field),
    before: parseJson(row.before_json, undefined),
    after: parseJson(row.after_json, undefined),
    actor: 'user' as const,
    at: Number(row.at),
  } as BoardEditRecord
  if (row.injected_at !== null) record.injectedAt = Number(row.injected_at)
  if (row.injection_key !== null) record.injectionKey = String(row.injection_key)
  return record
}
