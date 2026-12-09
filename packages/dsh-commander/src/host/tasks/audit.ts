// 任务审计事件构造（纯函数）：所有写入口共用，保证 timeline 里的 actor/差异口径一致。
// 存储仍是 tasks 表的 timeline 字段（commander 域，per-record 持久化），不新增表、不靠前端推断。
import type { TaskTimelineActor, TaskTimelineChange, TaskTimelineItem } from '../schema.ts'

const FIELD_LABELS: Readonly<Record<string, string>> = {
  title: '标题',
  requirement: '需求',
  priority: '优先级',
  progress: '进度',
  capabilityNeeds: '能力项',
  dependsOn: '依赖',
  status: '状态',
}

function clip(text: string, max = 160): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`
}

/** 审计文案里的值格式化（与 Client 展示无关，只求可读、不丢字段）。 */
export function formatAuditValue(value: unknown): string {
  if (value === undefined || value === null) return '—'
  if (typeof value === 'string') return value === '' ? '—' : value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.map(item => formatAuditValue(item)).join('、')
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.label === 'string') {
      return typeof record.pct === 'number' ? `${record.label} ${Math.round(record.pct * 100)}%` : record.label
    }
    return JSON.stringify(value)
  }
  return String(value)
}

export function sameAuditValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

export interface EditAuditInput {
  at: number
  actor: TaskTimelineActor
  /** 文案前缀，如「指挥官编辑任务」「用户改板」。 */
  prefix: string
  changes: TaskTimelineChange[]
}

/** 元数据编辑：只记实际变化的字段；标题/优先级/进度/能力项都带 before → after。 */
export function buildEditTimeline(input: EditAuditInput): TaskTimelineItem {
  const changes = input.changes.filter(change => !sameAuditValue(change.before, change.after))
  const detail = changes
    .map(change => `${FIELD_LABELS[change.field] ?? change.field}「${clip(formatAuditValue(change.before))}」→「${clip(formatAuditValue(change.after))}」`)
    .join('；')
  return {
    at: input.at,
    type: 'edit',
    actor: input.actor,
    text: detail === '' ? `${input.prefix}（无变化）` : `${input.prefix}：${detail}`,
    changes,
  }
}

export interface DependencyAuditInput {
  at: number
  actor: TaskTimelineActor
  prefix: string
  before: string[]
  after: string[]
  /** taskId → 标题；缺省回退 id（删掉的卡也能读出是谁）。 */
  titleOf: (taskId: string) => string | undefined
  /** 人补边时可选填的原因；落 timeline.reason，文案末尾附「原因：…」。 */
  reason?: string
}

/** 依赖变更：deps 里落增删 taskId，文案里落标题（人读不出 id）。 */
export function buildDependencyTimeline(input: DependencyAuditInput): TaskTimelineItem {
  const added = input.after.filter(id => !input.before.includes(id))
  const removed = input.before.filter(id => !input.after.includes(id))
  const label = (id: string): string => input.titleOf(id) ?? id
  const parts: string[] = []
  if (added.length > 0) parts.push(`新增 ${added.map(label).join('、')}`)
  if (removed.length > 0) parts.push(`移除 ${removed.map(label).join('、')}`)
  const reason = input.reason?.trim()
  const detail = parts.length === 0 ? `${input.prefix}（无变化）` : `${input.prefix}：${parts.join('；')}`
  return {
    at: input.at,
    type: 'set_dependencies',
    actor: input.actor,
    text: reason === undefined || reason === '' ? detail : `${detail}（原因：${clip(reason, 120)}）`,
    deps: { added, removed },
    changes: [{ field: 'dependsOn', before: input.before, after: input.after }],
    ...(reason === undefined || reason === '' ? {} : { reason }),
  }
}
