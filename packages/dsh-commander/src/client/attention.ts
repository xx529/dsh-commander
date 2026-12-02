/**
 * 方案 B 的纯队列派生：Host 的 approval/question/dispatch 视图 → 排序后的待处理卡。
 * 不依赖 React/DOM，便于用 node:test 覆盖排序、stale/expired、dismissed 与归属。
 */
import type { PendingDispatchView } from './types'
import type { QuestionItemLike } from './questions'

/** 原生桥审批视图（Host 侧 ApprovalView 的客户端子集）。 */
export interface NativeApprovalView {
  id: string
  toolName?: string
  reason?: string
  toolDetail?: string
  at: number
  canAnswer?: boolean
  stale?: boolean
  staleAt?: number
  sessionId?: string
  taskId?: string
  workspaceId?: string
  workspaceName?: string
  taskTitle?: string
  sessionTitle?: string
  callId?: string
}

/** 原生桥提问视图（Host 侧 QuestionBatchView 的客户端子集）。 */
export interface NativeQuestionView {
  id: string
  questions?: readonly QuestionItemLike[]
  at: number
  canAnswer?: boolean
  stale?: boolean
  staleAt?: number
  sessionId?: string
  taskId?: string
  workspaceId?: string
  workspaceName?: string
  taskTitle?: string
  sessionTitle?: string
  callId?: string
}

export type AttentionKind = 'approval' | 'question' | 'dispatch'

/** 一张待处理卡：Host 视图 + 队列/过期派生字段。 */
export interface AttentionItem {
  id: string
  kind: AttentionKind
  createdAt: number
  stale: boolean
  staleAt?: number
  expired: boolean
  sessionId?: string
  taskId?: string
  workspaceId?: string
  workspaceName?: string
  taskTitle?: string
  sessionTitle?: string
  callId?: string
  approval?: NativeApprovalView
  question?: NativeQuestionView
  dispatch?: PendingDispatchView
}

/**
 * 派发确认卡上的目标短语：new 模式只出现一次「新会话」（工作区 · 新会话）；
 * attach 模式用真实会话标题，标题缺失时退回「未命名会话」，不再拼占位会话名。
 */
export function dispatchTargetLabel(
  workspaceName: string | undefined,
  mode: 'new' | 'attach' | undefined,
  sessionTitle: string | undefined,
  copy: { unknownWorkspace: string; modeNew: string; modeAttach: string; unnamedSession: string },
): string {
  const workspace = workspaceName?.trim() || copy.unknownWorkspace
  if (mode !== 'attach') return `${workspace} · ${copy.modeNew}`
  const title = sessionTitle?.trim()
  return `${workspace} · ${copy.modeAttach} · ${title !== undefined && title !== '' ? title : copy.unnamedSession}`
}

/** 派生队列：过滤 dismissed、标记 stale/expired，并按审批>提问>派发、同类型 FIFO 排序。 */
export function buildAttentionItems(input: {
  approvals: readonly NativeApprovalView[]
  questions: readonly NativeQuestionView[]
  dispatch: PendingDispatchView | null
  dismissed: readonly string[]
  now: number
}): AttentionItem[] {
  const dismissed = new Set(input.dismissed)
  const items: AttentionItem[] = []
  for (const approval of input.approvals) {
    const id = `approval:${approval.id}`
    if (dismissed.has(id)) continue
    // 10m TTL 只由 Host 做提醒；客户端不再按 staleAt 提前置灰。
    const stale = approval.stale === true
    items.push({
      id, kind: 'approval', createdAt: approval.at, stale, expired: false,
      ...(approval.staleAt === undefined ? {} : { staleAt: approval.staleAt }),
      ...(approval.sessionId === undefined ? {} : { sessionId: approval.sessionId }),
      ...(approval.taskId === undefined ? {} : { taskId: approval.taskId }),
      ...(approval.workspaceId === undefined ? {} : { workspaceId: approval.workspaceId }),
      ...(approval.workspaceName === undefined ? {} : { workspaceName: approval.workspaceName }),
      ...(approval.taskTitle === undefined ? {} : { taskTitle: approval.taskTitle }),
      ...(approval.sessionTitle === undefined ? {} : { sessionTitle: approval.sessionTitle }),
      ...(approval.callId === undefined ? {} : { callId: approval.callId }),
      approval,
    })
  }
  for (const question of input.questions) {
    const id = `question:${question.id}`
    if (dismissed.has(id)) continue
    // 10m TTL 只由 Host 做提醒；客户端不再按 staleAt 提前置灰。
    const stale = question.stale === true
    items.push({
      id, kind: 'question', createdAt: question.at, stale, expired: false,
      ...(question.staleAt === undefined ? {} : { staleAt: question.staleAt }),
      ...(question.sessionId === undefined ? {} : { sessionId: question.sessionId }),
      ...(question.taskId === undefined ? {} : { taskId: question.taskId }),
      ...(question.workspaceId === undefined ? {} : { workspaceId: question.workspaceId }),
      ...(question.workspaceName === undefined ? {} : { workspaceName: question.workspaceName }),
      ...(question.taskTitle === undefined ? {} : { taskTitle: question.taskTitle }),
      ...(question.sessionTitle === undefined ? {} : { sessionTitle: question.sessionTitle }),
      ...(question.callId === undefined ? {} : { callId: question.callId }),
      question,
    })
  }
  const dispatch = input.dispatch
  if (dispatch !== null) {
    const id = `dispatch:${dispatch.decisionId ?? dispatch.taskId ?? 'current'}`
    if (!dismissed.has(id)) {
      const createdAt = typeof dispatch.createdAt === 'number' ? dispatch.createdAt : input.now
      const expired = typeof dispatch.expiresAt === 'number' && input.now >= dispatch.expiresAt
      const recommendation = dispatch.recommendation
      // 推荐目标偶尔只有 id；名称/标题优先从同一目标的候选行补齐，避免卡头显示 uuid。
      const candidate = (dispatch.candidates ?? []).find(entry =>
        (recommendation?.sessionId !== undefined && entry.sessionId === recommendation.sessionId)
        || (recommendation?.workspaceId !== undefined && entry.workspaceId === recommendation.workspaceId
          && (recommendation.mode === undefined || entry.mode === undefined || entry.mode === recommendation.mode))
      ) ?? (dispatch.candidates ?? [])[0]
      const workspaceName = recommendation?.workspaceName?.trim() || candidate?.workspaceName?.trim()
      const sessionTitle = recommendation?.sessionTitle?.trim() || candidate?.sessionTitle?.trim()
      items.push({
        id, kind: 'dispatch', createdAt, stale: false, expired, dispatch,
        ...(recommendation?.workspaceId === undefined ? {} : { workspaceId: recommendation.workspaceId }),
        ...(workspaceName === undefined || workspaceName === '' ? {} : { workspaceName }),
        ...(dispatch.taskTitle === undefined ? {} : { taskTitle: dispatch.taskTitle }),
        ...(dispatch.taskId === undefined ? {} : { taskId: dispatch.taskId }),
        ...(recommendation?.sessionId === undefined ? {} : { sessionId: recommendation.sessionId }),
        ...(sessionTitle === undefined || sessionTitle === '' ? {} : { sessionTitle }),
      })
    }
  }
  return items.sort((a, b) => rank(a.kind) - rank(b.kind) || a.createdAt - b.createdAt)
}

function rank(kind: AttentionKind): number {
  return kind === 'approval' ? 0 : kind === 'question' ? 1 : 2
}
