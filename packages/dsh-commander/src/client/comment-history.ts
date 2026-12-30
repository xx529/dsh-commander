/**
 * 任务卡评论历史：纯函数（分组 / 窗口 / 时间）。不依赖 React / DOM，方便单测。
 *
 * 字段真相：TaskCommentView 只有 author('user'|'commander') / text / at / round / parentId? /
 * notifiedAt? / status? 等；回复只能挂顶层用户评论（Host 约束），所以只分一层。
 */
import type { TaskCommentView } from './types'

/** 默认只渲染最近 8 个讨论串；每次「更早的 N 条」再加载最多 8 串（不拆散同一串）。 */
export const COMMENT_THREAD_WINDOW = 8
export const COMMENT_THREAD_STEP = 8
/** 评论正文默认最多显示 5 行（约 85px）；超出才给「展开全文」。 */
export const COMMENT_CLAMP_LINES = 5
/** 距列表底部 ≤ 24px 视为「在底部」：新回复直接滚到可见；否则只浮 pill。 */
export const COMMENT_NEAR_BOTTOM_PX = 24
/** 新回复 / 刚发送评论的高亮时长。 */
export const COMMENT_HIGHLIGHT_MS = 1600
/** SSE task.updated 后的详情重拉防抖。 */
export const COMMENT_REFRESH_DEBOUNCE_MS = 150

export interface CommentThread {
  root: TaskCommentView
  replies: TaskCommentView[]
}

/** 按 at 升序；同 at 保持输入数组原顺序（稳定）。空/非法 at 排在最前。 */
export function sortComments(comments: readonly TaskCommentView[]): TaskCommentView[] {
  const atOf = (comment: TaskCommentView): number => (Number.isFinite(comment.at) ? comment.at : 0)
  return comments
    .map((comment, index) => ({ comment, index }))
    .sort((left, right) => (atOf(left.comment) - atOf(right.comment)) || (left.index - right.index))
    .map(row => row.comment)
}

/**
 * 评论 → 讨论串：顶层评论（无 parentId）为 root，parentId 指向某 root 的挂到它下面；
 * parentId 指向不存在/非顶层 id（正常 API 不会产生）时把该评论当顶层，绝不丢评论。
 * root 按其 at 排序（同一毫秒按数组顺序），每个 root 的回复保持 at 升序。
 */
export function commentThreadsOf(comments: readonly TaskCommentView[]): CommentThread[] {
  const ordered = sortComments(comments)
  const rootIds = new Set(ordered.filter(comment => comment.parentId === undefined || comment.parentId === '').map(comment => comment.id))
  const replies = new Map<string, TaskCommentView[]>()
  const threads: CommentThread[] = []
  for (const comment of ordered) {
    if (comment.parentId === undefined || comment.parentId === '') {
      threads.push({ root: comment, replies: [] })
    }
  }
  const byRoot = new Map<string, CommentThread>()
  for (const thread of threads) byRoot.set(thread.root.id, thread)
  for (const comment of ordered) {
    if (comment.parentId === undefined || comment.parentId === '') continue
    if (rootIds.has(comment.parentId)) {
      const list = replies.get(comment.parentId) ?? []
      list.push(comment)
      replies.set(comment.parentId, list)
    } else {
      // 孤立/非法 parentId：当顶层渲染（保证不丢消息；不伪造第二层缩进）
      threads.push({ root: comment, replies: [] })
    }
  }
  for (const [rootId, list] of replies) {
    const thread = byRoot.get(rootId)
    if (thread !== undefined) thread.replies = list
  }
  // 顶层（含孤立降级）按 root.at 稳定排序；replies 已是 ordered 的子序列（at 升序）。
  return threads
    .map((thread, index) => ({ thread, index }))
    .sort((left, right) => ((Number.isFinite(left.thread.root.at) ? left.thread.root.at : 0) - (Number.isFinite(right.thread.root.at) ? right.thread.root.at : 0)) || (left.index - right.index))
    .map(row => row.thread)
}

/** 取最近 limit 个讨论串；hidden = 更早（不展示）的**消息总数**（含这些串里的回复）。 */
export function commentWindow(threads: readonly CommentThread[], limit: number = COMMENT_THREAD_WINDOW): { visible: CommentThread[]; hidden: number } {
  const size = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : COMMENT_THREAD_WINDOW))
  if (threads.length <= size) return { visible: [...threads], hidden: 0 }
  const visible = threads.slice(threads.length - size)
  const hidden = threads.slice(0, threads.length - size).reduce((sum, thread) => sum + 1 + thread.replies.length, 0)
  return { visible, hidden }
}

const pad2 = (value: number): string => String(value).padStart(2, '0')

/** 非法的 at（缺失 / 非有限 / ≤0）返回 ''，不显示 1970。 */
function validDate(at: number | undefined): Date | undefined {
  if (at === undefined || !Number.isFinite(at) || at <= 0) return undefined
  const date = new Date(at)
  return Number.isFinite(date.getTime()) ? date : undefined
}

/**
 * 评论可见时间（本地时区，绝对时间自适应精度）：
 * - 当天：`HH:mm`（不显示日期，用户 2026-12-30 调整）
 * - 非当天、同年：`MM-DD HH:mm`
 * - 跨年：`YYYY-MM-DD HH:mm`
 * 完整到秒的 `YYYY-MM-DD HH:mm:ss` 走 formatCommentFullTime，用于 title / datetime / aria-label。
 */
export function formatCommentTime(at: number | undefined, now: number = Date.now()): string {
  const date = validDate(at)
  if (date === undefined) return ''
  const today = validDate(now) ?? new Date()
  const hm = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  const sameDay = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate()
  if (sameDay) return hm
  const monthDay = `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
  if (date.getFullYear() === today.getFullYear()) return `${monthDay} ${hm}`
  return `${date.getFullYear()}-${monthDay} ${hm}`
}

/** 完整时间（到秒）：title / aria-label / `<time dateTime>` 的补充。 */
export function formatCommentFullTime(at: number | undefined): string {
  const date = validDate(at)
  if (date === undefined) return ''
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}
