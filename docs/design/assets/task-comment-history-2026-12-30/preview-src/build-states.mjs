import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { renderBoard } from './render-board.mjs'
import { applyTray, TRAY_CSS } from './tray.mjs'
import {
  NOW, makeView, SAMPLE_COMMENTS, MANY_COMMENTS, NEW_REPLY, LONG_COMMENT_TEXT, TASKS,
} from './fixture.mjs'

const OUT = '/tmp/dshc-comment-design/out'
mkdirSync(OUT, { recursive: true })

const at = (hhmmss) => Date.parse(`2026-12-30T${hhmmss}+08:00`)

const SENT_TEXT = '时间用绝对时间就挺好，打开时别跳来跳去。'
const SENT_COMMENT = {
  id: 'cmt_sent_1', author: 'user', text: SENT_TEXT, at: at('17:35:20'), round: 1,
  requestId: 'req_sample_sent_1', status: 'review', notifiedAt: at('17:35:20') + 96,
}
const LONG_COMMENT = {
  id: 'cmt_long_1', author: 'user', text: LONG_COMMENT_TEXT, at: at('17:12:00'), round: 1,
  requestId: 'req_sample_long_1', status: 'review', notifiedAt: at('17:12:00') + 90,
}
const LONG_REPLY = {
  id: 'cmt_long_2', author: 'commander', text: '收到，默认最多 5 行，点「展开全文」看完整内容；再点「收起」恢复。',
  at: at('17:13:10'), round: 1, requestId: 'req_sample_long_2', parentId: 'cmt_long_1',
  status: 'review', commanderSessionId: 'session-56f54e37-1e9c-4393-8acf-36b14d7220ef',
}
const UNNOTIFIED = {
  id: 'cmt_unnotified_1', author: 'user', text: '这条已经保存，但通知没有送达——应该明确告诉我，而不是看起来和已通知一样。',
  at: at('17:20:00'), round: 1, requestId: 'req_sample_unnotified', status: 'review',
  // notifiedAt 缺省：已落库但尚未成功通知指挥官
}

const EN_TASKS = TASKS.map(task => ({ ...task }))
EN_TASKS[0] = { ...EN_TASKS[0], title: 'Design the hover tooltip for task-card metadata chips', requirement: 'Task metadata chip interaction', primarySessionTitle: 'Task metadata chip tooltip design' }
EN_TASKS[1] = { ...EN_TASKS[1], title: 'Research the cross-instance Agent protocol and architecture for dsh-commander', requirement: 'Cross-instance Agent protocol choice' }
EN_TASKS[2] = { ...EN_TASKS[2], title: 'Design comment history in the task card comment area', requirement: 'Task comment area UX' }
const EN_COMMENTS = [
  {
    id: 'cmt_en_1', author: 'user', text: 'Show existing comments when I open Comments.',
    at: at('17:20:00'), round: 1, requestId: 'req_en_1', status: 'review', notifiedAt: at('17:20:00') + 80,
  },
  {
    id: 'cmt_en_2', author: 'commander', text: 'Agreed. Composer stays pinned; replies nest one level.',
    at: at('17:21:10'), round: 1, requestId: 'req_en_2', parentId: 'cmt_en_1', status: 'review',
  },
  {
    id: 'cmt_en_3', author: 'user', text: 'Round 1 comments still readable in round 2?',
    at: at('17:22:40'), round: 1, requestId: 'req_en_3', status: 'review', notifiedAt: at('17:22:40') + 80,
  },
  {
    id: 'cmt_en_4', author: 'commander', text: 'Each keeps its round tag.',
    at: at('17:23:20'), round: 1, requestId: 'req_en_4', parentId: 'cmt_en_3', status: 'review',
  },
]

function archiveTaskFromJson() {
  const raw = JSON.parse(readFileSync('/tmp/dshc-comment-design/archive-real.json', 'utf8'))
  return {
    ...raw,
    workspaceName: 'agent-workspace',
    status: 'archived',
    sessionCount: 1,
    lastActivityAt: raw.updatedAt,
  }
}

const SCENARIOS = []
function scenario(id, opts) {
  SCENARIOS.push({ id, ...opts })
}

scenario('main', {
  locale: 'zh', comments: SAMPLE_COMMENTS, draftText: '', scroll: 'bottom',
  focus: '[data-role="comment-input"]', board: true, clipTitle: '主效果：已有评论 + 指挥官回复 + 输入区',
})

scenario('empty', {
  locale: 'zh', comments: [], state: 'empty', draftText: '',
})
scenario('loading', {
  locale: 'zh', comments: [], state: 'loading', draftText: '',
})
scenario('error', {
  locale: 'zh', comments: [], state: 'error', draftText: '',
})
scenario('unnotified', {
  locale: 'zh', comments: [UNNOTIFIED], state: 'ready', draftText: '',
})
scenario('many', {
  locale: 'zh', comments: MANY_COMMENTS, state: 'ready', draftText: '', scroll: 'bottom',
})
scenario('newpill', {
  locale: 'zh', comments: [...MANY_COMMENTS, NEW_REPLY], state: 'ready', draftText: '', newReplies: 1,
  scroll: 'up-110',
})
scenario('newrevealed', {
  locale: 'zh', comments: [...MANY_COMMENTS, NEW_REPLY], state: 'ready', draftText: '',
  freshIds: [NEW_REPLY.id], scroll: 'to-new',
})
scenario('long-collapsed', {
  locale: 'zh', comments: [LONG_COMMENT, LONG_REPLY], expandedIds: [], draftText: '', scroll: 'top',
})
scenario('long-expanded', {
  locale: 'zh', comments: [LONG_COMMENT, LONG_REPLY], expandedIds: [LONG_COMMENT.id], draftText: '', scroll: 'bottom',
})
scenario('sending', {
  locale: 'zh', comments: SAMPLE_COMMENTS, draftText: SENT_TEXT, submitting: true,
  pending: { text: SENT_TEXT, round: 1 }, scroll: 'bottom',
})
scenario('sent', {
  locale: 'zh', comments: [...SAMPLE_COMMENTS, SENT_COMMENT], freshIds: [SENT_COMMENT.id],
  draftText: '', scroll: 'bottom',
})
scenario('english', {
  locale: 'en', comments: EN_COMMENTS, draftText: '', tasks: EN_TASKS, viewport: { width: 1280, height: 900 },
  board: true, scroll: 'top',
})
scenario('archive', {
  locale: 'zh', archive: true, comments: undefined, draftText: '', scroll: 'top',
  viewport: { width: 1440, height: 1000 },
})

const manifest = []
for (const sc of SCENARIOS) {
  let view
  if (sc.archive) {
    const arch = archiveTaskFromJson()
    view = makeView({ comments: [] })
    // 回收站里只放归档任务；活跃列保留真实在板任务
    view.archiveTasks = [arch]
    view.tasks = view.tasks.filter(t => t.id !== 'task_my9wtpfu111dbf')
    view.counts = { running: 2, review: 0, archived: 1 }
  } else {
    const tasks = sc.tasks ? sc.tasks.map(t => ({ ...t })) : TASKS.map(t => ({ ...t }))
    view = makeView({ comments: [] })
    view.tasks = tasks
    if (sc.locale === 'en') {
      view.tasks = view.tasks.map(t => ({ ...t }))
    }
  }
  const targetId = sc.archive ? 'task_my9lv3lr53d58c' : 'task_my9wtpfu111dbf'
  if (sc.archive) {
    // mark target's comments only for design injection (never rendered by real component)
  }

  const r = await renderBoard({ view, locale: sc.locale ?? 'zh', outDir: OUT })
  let card
  if (sc.archive) {
    const tabs = r.rootContainer.querySelectorAll('.dshc-board-tab')
    await r.act(async () => { tabs[1]?.click() })
    for (let i = 0; i < 12; i += 1) await r.act(async () => { await new Promise(res => setTimeout(res, 20)) })
    card = r.rootContainer.querySelector(`.dshc-archive-card [data-action="archive-comment"]`)?.closest('.dshc-archive-card')
    if (!card) { console.error('no archive card', r.rootContainer.innerHTML.slice(0, 1000)); throw new Error('archive card missing') }
    await r.act(async () => { card.querySelector('[data-action="archive-comment"]').click() })
    await r.act(async () => {})
    card = r.rootContainer.querySelector('.dshc-archive-card')
    // 归档卡目前只有 textarea（无历史区）。预览把同一套评论 tray 组件放进归档卡：
    // 用与 BoardCommentComposer 相同的真实 class/结构，再交给 applyTray 注入历史。
    const holder = r.document.createElement('div')
    holder.innerHTML = `<div class="dshc-board-comment" data-role="comment-composer">
      <div class="dshc-board-comment-head"><b>评论</b><span>评论只通知指挥官，不改状态、不自动派发</span></div>
      <textarea class="dshc-board-comment-input" data-role="comment-input" maxlength="4000" placeholder="写下评论（≤4000 字）…" aria-label="任务评论"></textarea>
      <div class="dshc-board-comment-meta"><span>独立保存，不随时间线折叠</span><span class="dshc-board-comment-count">0/4000</span></div>
      <div class="dshc-board-comment-actions"><button type="button" class="dshc-button" data-variant="primary" data-size="sm" data-action="comment-submit" disabled>发送评论</button><button type="button" class="dshc-button" data-variant="ghost" data-size="sm" data-action="comment-cancel">取消</button></div>
    </div>`
    const oldComposer = card.querySelector('[data-role="archive-comment-composer"]')
    oldComposer?.replaceWith(holder.firstElementChild)
  } else {
    card = r.rootContainer.querySelector(`.dshc-board-card[data-task-id="${targetId}"]`)
    const btn = card.querySelector('[data-action="comment"]')
    await r.act(async () => { btn.click() })
    await r.act(async () => {})
    card = r.rootContainer.querySelector(`.dshc-board-card[data-task-id="${targetId}"]`)
  }

  const cs = readFileSync('/tmp/dshc-comment-design/archive-real.json', 'utf8')
  const comments = sc.archive ? JSON.parse(cs).comments : sc.comments
  const info = applyTray(card, {
    comments: comments ?? [],
    taskStatus: sc.archive ? 'archived' : 'review',
    now: NOW,
    locale: sc.locale ?? 'zh',
    state: sc.state ?? 'ready',
    pending: sc.pending ?? null,
    draftText: sc.draftText ?? '',
    submitting: sc.submitting === true,
    expandedIds: sc.expandedIds ?? [],
    freshIds: sc.freshIds ?? [],
    newReplies: sc.newReplies ?? 0,
  })

  // 标注：设计预览 / 示例数据（非产品 UI；不进真实实现）
  const marker = r.document.createElement('div')
  marker.className = 'dshc-design-preview-marker'
  marker.setAttribute('aria-hidden', 'true')
  marker.textContent = sc.locale === 'en'
    ? 'DESIGN PREVIEW · not production · sample data'
    : '设计预览 · 非生产界面 · 示例数据'
  // r.html() 只序列化 #root 内部，因此把标记直接插到最终 HTML 的 body 末尾

  let html = r.html()
  html = html.replace('</body>', `<div class="dshc-design-preview-marker">${sc.locale === 'en' ? 'DESIGN PREVIEW · not production · sample data' : '设计预览 · 非生产界面 · 示例数据'}</div></body>`)
  html = html.replace('</head>', `<style id="tray-css">${TRAY_CSS}\nhtml, body { overflow: hidden; }\n#root { height: 100%; }\n${sc.archive ? '.dshc-board { height: 100%; }' : ''}\n.dshc-design-preview-marker { position: fixed; right: 14px; bottom: 10px; z-index: 999; padding: 3px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; background: var(--dsw-alias-bg-layer-2, #24282e); color: var(--dsw-alias-label-tertiary); font: 500 10px/16px -apple-system, BlinkMacSystemFont, \"PingFang SC\", sans-serif; letter-spacing: .02em; opacity: .9; pointer-events: none; }\n</style></head>`)
  writeFileSync(`${OUT}/${sc.id}.html`, html)
  manifest.push({
    id: sc.id, html: `${OUT}/${sc.id}.html`, targetId,
    archive: sc.archive === true, board: sc.board === true,
    viewport: sc.viewport ?? { width: 1440, height: 1000 },
    ...(sc.scroll ? { scroll: sc.scroll } : {}),
    ...(sc.focus ? { focus: sc.focus } : {}),
    info,
  })
  console.log('built', sc.id, JSON.stringify(info))
  await r.unmount()
}
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2))
console.log('wrote manifest', manifest.length)
process.exit(0)
