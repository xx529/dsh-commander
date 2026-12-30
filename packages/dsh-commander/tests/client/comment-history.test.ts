/**
 * 任务卡评论历史：日期规则 / 讨论串分组 / 窗口分页 / 两行提示移除（用户 2026-12-30 调整）。
 *
 * 日期：当天 HH:mm；非当天同年 MM-DD HH:mm；跨年 YYYY-MM-DD HH:mm。
 * 完整时间 YYYY-MM-DD HH:mm:ss 走 title / datetime / aria-label。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DICTIONARIES } from '../../src/client/locales.ts'
import { normalizeTaskDetail } from '../../src/client/state.ts'
import { mergeTaskTimeline } from '../../src/host/tasks/comments.ts'
import {
  COMMENT_THREAD_STEP, COMMENT_THREAD_WINDOW, commentThreadsOf, commentWindow, formatCommentFullTime, formatCommentTime, sortComments,
} from '../../src/client/comment-history.ts'
import type { TaskCommentView } from '../../src/client/types.ts'

const CLIENT_DIR = fileURLToPath(new URL('../../src/client/', import.meta.url))
const local = (y: number, m: number, d: number, hh: number, mm: number, ss = 0): number => new Date(y, m - 1, d, hh, mm, ss).getTime()

function comment(partial: Partial<TaskCommentView> & Pick<TaskCommentView, 'id' | 'at'>): TaskCommentView {
  return {
    author: 'user', text: `text-${partial.id}`, round: 1, requestId: `req-${partial.id}`,
    ...partial,
  }
}

test('评论时间：当天只显示 HH:mm（不显示日期）', () => {
  const now = local(2026, 12, 30, 21, 40)
  assert.equal(formatCommentTime(local(2026, 12, 30, 9, 5), now), '09:05')
  assert.equal(formatCommentTime(local(2026, 12, 30, 21, 40), now), '21:40')
  assert.equal(formatCommentTime(local(2026, 12, 30, 0, 0), now), '00:00')
  assert.equal(formatCommentTime(local(2026, 12, 30, 23, 59, 59), now), '23:59')
  // 秒不进入可见时间
  assert.equal(formatCommentTime(local(2026, 12, 30, 8, 7, 59), now), '08:07')
})

test('评论时间：非当天同年显示 MM-DD HH:mm（跨日边界按本地日历日）', () => {
  const now = local(2026, 12, 30, 0, 0, 1)
  assert.equal(formatCommentTime(local(2026, 12, 29, 23, 59, 59), now), '12-29 23:59')
  const jan1 = local(2026, 1, 1, 0, 10)
  assert.equal(formatCommentTime(local(2025, 12, 31, 23, 59), jan1), '2025-12-31 23:59')
  const sameYear = local(2026, 1, 1, 8, 9)
  assert.equal(formatCommentTime(local(2026, 2, 3, 4, 5), sameYear), '02-03 04:05')
})

test('评论时间：跨年显示 YYYY-MM-DD HH:mm', () => {
  const now = local(2026, 1, 2, 10, 0)
  assert.equal(formatCommentTime(local(2025, 12, 31, 23, 59), now), '2025-12-31 23:59')
  assert.equal(formatCommentTime(local(2024, 2, 29, 7, 3), now), '2024-02-29 07:03')
})

test('评论时间：缺失 / 非法 at 不显示 1970', () => {
  for (const bad of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(formatCommentTime(bad, local(2026, 12, 30, 10, 0)), '', `at=${String(bad)}`)
    assert.equal(formatCommentFullTime(bad), '', `full at=${String(bad)}`)
  }
})

test('完整时间到秒，用于 title / datetime / aria-label', () => {
  const at = local(2026, 12, 30, 9, 5, 7)
  assert.equal(formatCommentFullTime(at), '2026-12-30 09:05:07')
  assert.equal(formatCommentFullTime(local(2025, 1, 2, 3, 4, 5)), '2025-01-02 03:04:05')
})

test('讨论串：顶层按 at 升序（同 at 保持原顺序），回复挂在 parentId 对应的 root 下', () => {
  const comments: TaskCommentView[] = [
    comment({ id: 'user_b', at: 2000, author: 'user' }),
    comment({ id: 'cmd_b2', at: 6000, author: 'commander', parentId: 'user_b' }),
    comment({ id: 'cmd_b1', at: 3000, author: 'commander', parentId: 'user_b' }),
    comment({ id: 'user_a', at: 1000, author: 'user' }),
    comment({ id: 'cmd_a', at: 1500, author: 'commander', parentId: 'user_a' }),
  ]
  const threads = commentThreadsOf(comments)
  assert.deepEqual(threads.map(t => t.root.id), ['user_a', 'user_b'])
  assert.deepEqual(threads[0]?.replies.map(c => c.id), ['cmd_a'])
  assert.deepEqual(threads[1]?.replies.map(c => c.id), ['cmd_b1', 'cmd_b2'])
})

test('讨论串：同 at 稳定排序；parentId 找不到（非法数据）当顶层，不丢评论', () => {
  const comments: TaskCommentView[] = [
    comment({ id: 'r1', at: 1000 }),
    comment({ id: 'r2', at: 1000 }),
    comment({ id: 'orphan', at: 1500, author: 'commander', parentId: 'r1' }),
    comment({ id: 'ghost', at: 1600, author: 'commander', parentId: 'no_such_root' }),
  ]
  const threads = commentThreadsOf(comments)
  assert.deepEqual(threads.map(t => t.root.id), ['r1', 'r2', 'ghost'])
  // orphan 指向 r1（顶层）→ 挂在 r1 下；ghost 的 parent 不存在 → 顶层降级
  assert.deepEqual(threads[0]?.replies.map(c => c.id), ['orphan'])
  assert.deepEqual(threads[2]?.replies, [])
  // 回复不能再回复：parentId 指向另一条回复（非顶层）也只能降级为顶层
  const nested = commentThreadsOf([...comments, comment({ id: 'nested', at: 1700, author: 'commander', parentId: 'orphan' })])
  assert.equal(nested.some(t => t.root.id === 'nested'), true)
  assert.equal(nested.some(t => t.root.id === 'orphan' && t.replies.length > 0), false)
})

test('窗口：最近 8 个讨论串；hidden 是窗口外的消息数（含回复）；不拆散串', () => {
  const comments: TaskCommentView[] = []
  for (let i = 0; i < 10; i += 1) {
    comments.push(comment({ id: `root_${i}`, at: 1000 + i }))
    if (i < 2) comments.push(comment({ id: `reply_${i}`, at: 2000 + i, author: 'commander', parentId: `root_${i}` }))
  }
  const threads = commentThreadsOf(comments)
  const { visible, hidden } = commentWindow(threads)
  assert.equal(COMMENT_THREAD_WINDOW, 8)
  assert.equal(visible.length, 8)
  assert.deepEqual(visible.map(t => t.root.id), ['root_2', 'root_3', 'root_4', 'root_5', 'root_6', 'root_7', 'root_8', 'root_9'])
  assert.equal(hidden, 4) // root_0 + reply_0 + root_1 + reply_1
  assert.equal(visible.every(t => t.replies.every(r => r.parentId === t.root.id)), true)
  const more = commentWindow(threads, COMMENT_THREAD_WINDOW + COMMENT_THREAD_STEP)
  assert.equal(more.visible.length, 10)
  assert.equal(more.hidden, 0)
  assert.equal(COMMENT_THREAD_STEP, 8)
})

test('窗口：不足 / 恰等于限制时全部显示；limit 非法降级不崩', () => {
  const threads = commentThreadsOf([comment({ id: 'only', at: 1 })])
  assert.deepEqual(commentWindow(threads, 8), { visible: threads, hidden: 0 })
  assert.equal(commentWindow(threads, 0).visible.length, 1)
  assert.equal(commentWindow(threads, Number.NaN).visible.length, 1)
  assert.equal(sortComments([comment({ id: 'late', at: 9 }), comment({ id: 'early', at: 1 })]).map(c => c.id).join(','), 'early,late')
})

test('用户调整：两行小字不再由看板评论组件渲染，persisted 键从两份字典移除', () => {
  const board = readFileSync(`${CLIENT_DIR}BoardPage.tsx`, 'utf8')
  const tray = readFileSync(`${CLIENT_DIR}TaskComments.tsx`, 'utf8')
  assert.equal(board.includes('board.comment.hint'), false, 'BoardPage 不应再渲染评论提示')
  assert.equal(board.includes('board.comment.persisted'), false)
  assert.equal(board.includes('BoardCommentComposer'), false, '旧 composer 已替换')
  assert.equal(tray.includes('board.comment.hint'), false, 'tray 不应有「只通知指挥官…」小字')
  assert.equal(tray.includes('board.comment.persisted'), false, 'tray 不应有「独立保存…」小字')
  assert.equal(Object.hasOwn(DICTIONARIES.zh, 'board.comment.persisted'), false)
  assert.equal(Object.hasOwn(DICTIONARIES.en, 'board.comment.persisted'), false)
  // hint 仍被 TaskModal 的评论栏使用 → 保留 key（本轮不改 TaskModal）
  assert.equal(typeof DICTIONARIES.zh['board.comment.hint'], 'string')
  assert.equal(typeof DICTIONARIES.en['board.comment.hint'], 'string')
  // 输入区 placeholder / 字数 / 按钮等保留
  for (const token of ['board.comment.placeholder', 'board.comment.inputAria', 'board.comment.submit', 'board.comment.cancel', 'board.comment.submitting']) {
    assert.equal(tray.includes(token), true, `tray missing ${token}`)
  }
})

test('新增评论区 i18n：zh/en 双份且带插值；日期 helper 被 tray 使用', () => {
  const keys = [
    'board.comment.countAria', 'board.comment.collapse', 'board.comment.empty', 'board.comment.loading', 'board.comment.loadFailed',
    'board.comment.retry', 'board.comment.expand', 'board.comment.showLess', 'board.comment.older', 'board.comment.olderAria',
    'board.comment.newReplies', 'board.comment.newReplyOne', 'board.comment.jumpNew', 'board.comment.authorYou', 'board.comment.atStatus',
    'board.comment.atStatusTitle', 'board.comment.notNotified', 'board.comment.notNotifiedTitle', 'board.comment.notified', 'board.comment.pending',
    'board.comment.historyAria', 'board.comment.repliesAria', 'board.comment.timeAria', 'board.comment.trayAria',
  ]
  for (const key of keys) {
    assert.equal(typeof DICTIONARIES.zh[key], 'string', `zh missing ${key}`)
    assert.equal(typeof DICTIONARIES.en[key], 'string', `en missing ${key}`)
    assert.notEqual(DICTIONARIES.zh[key], DICTIONARIES.en[key], `unexpected untranslated ${key}`)
  }
  assert.match(DICTIONARIES.zh['board.comment.timeAria'] ?? '', /\{time\}/u)
  assert.match(DICTIONARIES.en['board.comment.older'] ?? '', /\{n\}/u)
  const tray = readFileSync(`${CLIENT_DIR}TaskComments.tsx`, 'utf8')
  assert.match(tray, /formatCommentTime\(/u)
  assert.match(tray, /formatCommentFullTime\(/u)
  assert.match(tray, /aria-label=\{t\('board\.comment\.timeAria'/u)
})


test('真实 bug 回归：detail.comments 在顶层，normalizeTaskDetail 不能丢；第 1 轮评论在任务 running 第 2 轮仍可见', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/task-mya7ajja77b6a9-comments.json', import.meta.url), 'utf8')) as {
    task: { id: string; title: string; status: string; round: number; version: number; updatedAt: number }
    comments: TaskCommentView[]
  }
  // handler `handleTaskGet` 的响应形状：comments 与 timeline 并列在顶层（不在 task 里）。
  const raw = {
    ok: true,
    task: { ...fixture.task },
    acceptance: [],
    timeline: [],
    comments: fixture.comments,
    sessions: [],
    rev: 1,
  }
  const detail = normalizeTaskDetail(raw)
  assert.equal(Object.hasOwn(detail, 'comments'), true, 'normalizeTaskDetail 必须保留 comments')
  assert.equal(detail.comments?.length, 2, '两条真实评论不能变成 undefined/[]')
  assert.deepEqual(detail.comments?.map(c => c.id), ['cmt_mya9iusx9b8f4a', 'cmt_mya9jlx26c3961'])
  assert.equal(detail.task?.status, 'running')
  assert.equal(detail.task?.round, 2)
  // 评论写入时是第 1 轮 review；任务现在第 2 轮 running —— 照常显示，不按当前轮过滤。
  assert.equal(detail.comments?.[0]?.round, 1)
  assert.equal(detail.comments?.[0]?.status, 'review')
  assert.equal(detail.comments?.[1]?.parentId, 'cmt_mya9iusx9b8f4a')
  assert.equal(detail.comments?.[1]?.author, 'commander')

  const threads = commentThreadsOf(detail.comments ?? [])
  assert.equal(threads.length, 1)
  assert.equal(threads[0]?.root.id, 'cmt_mya9iusx9b8f4a')
  assert.deepEqual(threads[0]?.replies.map(c => c.id), ['cmt_mya9jlx26c3961'])
  // 与 TaskModal timeline 用同一套 comments 投影（评论 + 回复共 2 条）。
  const projected = mergeTaskTimeline({ timeline: [], comments: detail.comments ?? [] })
  assert.deepEqual(projected.map(t => t.type), ['comment', 'comment_reply'])

  // 缺省 / 老响应：仍安全默认 []，不把 undefined 漏给 CommentTray。
  assert.deepEqual(normalizeTaskDetail({}).comments, [])
  assert.deepEqual(normalizeTaskDetail({ comments: null }).comments, [])
})
