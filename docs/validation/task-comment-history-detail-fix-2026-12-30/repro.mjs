// 复现脚本：用真实任务夹具（task_mya7ajja77b6a9，只读快照）走真实 client 取数路径。
// 用法：node repro.mjs [state.ts 路径]   （before = v0.5.54 的 state.ts；after = 当前源码）
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const repo = '/Users/lzx/Documents/GitHub/dsh-commander'
const statePath = process.argv[2] ?? `${repo}/packages/dsh-commander/src/client/state.ts`
const { normalizeTaskDetail, fetchTaskDetail } = await import(pathToFileURL(statePath).href)
const { mergeTaskTimeline } = await import(`${repo}/packages/dsh-commander/src/host/tasks/comments.ts`)
const fixture = JSON.parse(readFileSync(`${repo}/packages/dsh-commander/tests/client/fixtures/task-mya7ajja77b6a9-comments.json`, 'utf8'))

// handleTaskGet 的真实响应形状：comments 与 timeline 并列在顶层（不在 task 里）。
const raw = {
  ok: true,
  task: { ...fixture.task },
  acceptance: [],
  timeline: mergeTaskTimeline({ timeline: [], comments: fixture.comments }),
  comments: fixture.comments,
  sessions: [],
  rev: 1,
}
console.log('== RAW /commander/tasks/:id (handler shape) ==')
console.log('task:', raw.task.id, raw.task.status, 'round', raw.task.round, 'version', raw.task.version)
console.log('comments.length =', raw.comments.length)
for (const c of raw.comments) console.log('  ', JSON.stringify({ id: c.id, author: c.author, round: c.round, status: c.status, parentId: c.parentId ?? null, at: c.at, notifiedAt: c.notifiedAt ?? null }))
console.log('timeline comment projections =', raw.timeline.filter(t => t.type === 'comment' || t.type === 'comment_reply').map(t => `${t.type}/${t.actor}/round${t.round}`).join(' ; '))
const norm = normalizeTaskDetail(raw)
console.log('== normalizeTaskDetail(raw) ==')
console.log('has comments?', Object.hasOwn(norm, 'comments'), '| norm.comments =', norm.comments === undefined ? 'undefined' : `Array(${norm.comments.length})`)
console.log('normalized timeline comment projections =', (norm.timeline ?? []).filter(t => t.type === 'comment' || t.type === 'comment_reply').length)
console.log('CommentTray 读法 (norm.comments ?? []).length =', (norm.comments ?? []).length, '→', (norm.comments ?? []).length === 0 ? '显示空态「还没有评论」' : '显示已有评论')
const server = createServer((req, res) => {
  if (req.url === `/commander/tasks/${raw.task.id}`) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(raw)); return }
  res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: { code: 'not_found', message: 'no' } }))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const result = await fetchTaskDetail(`http://127.0.0.1:${port}`, raw.task.id)
server.close()
console.log('== fetchTaskDetail (真实 client 请求/解包；loopback 返回真实 handler shape) ==')
console.log('ok =', result.ok)
if (result.ok) console.log('data.comments =', result.data.comments === undefined ? 'undefined' : `Array(${result.data.comments.length})`, '| (data.comments ?? []).length =', (result.data.comments ?? []).length, '| timeline comment projections =', (result.data.timeline ?? []).filter(t => t.type === 'comment' || t.type === 'comment_reply').length)
