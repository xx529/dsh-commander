// 设计提案的 DOM 注入器：只用于 docs/design 预览，不改生产组件。
// 输入：真实 BoardPage 渲染后打开评论的真实 card 元素；在其真实评论 composer 上插入「历史评论」DOM。

const SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"'

const ICON = {
  user: `<svg ${SVG_ATTRS}><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/></svg>`,
  orb: `<svg ${SVG_ATTRS}><circle cx="12" cy="12" r="4.4"/><ellipse cx="12" cy="12" rx="9" ry="3.3" transform="rotate(-28 12 12)"/><circle cx="20" cy="7" r="1.1" fill="currentColor" stroke="none"/></svg>`,
  chevronUp: `<svg ${SVG_ATTRS}><path d="m6 15 6-6 6 6"/></svg>`,
  arrowDown: `<svg ${SVG_ATTRS}><path d="M12 4.5v15"/><path d="m6.5 14 5.5 5.5 5.5-5.5"/></svg>`,
  arrowUp: `<svg ${SVG_ATTRS}><path d="M12 19.5v-15"/><path d="m6.5 10 5.5-5.5 5.5 5.5"/></svg>`,
  alert: `<svg ${SVG_ATTRS}><path d="M12 3.8 21 20H3z"/><path d="M12 9v5"/><circle cx="12" cy="17" r=".6" fill="currentColor" stroke="none"/></svg>`,
  check: `<svg ${SVG_ATTRS}><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`,
}

const COPY = {
  zh: {
    title: '评论',
    hint: '评论只通知指挥官，不改状态、不自动派发',
    collapse: '收起评论',
    countAria: '{n} 条评论（含指挥官回复）',
    empty: '还没有评论，写下第一条吧。',
    loading: '正在加载评论…',
    loadError: '评论加载失败',
    retry: '重试',
    expand: '展开全文',
    showLess: '收起',
    older: '更早的 {n} 条',
    olderAria: '加载更早的 {n} 条评论',
    newReplies: '{n} 条新回复',
    jumpNew: '查看 {n} 条新回复',
    you: '你',
    commander: '指挥官',
    atStatus: '评论时 · {status}',
    atStatusTitle: '评论时的任务状态：{status}',
    notNotified: '未通知指挥官',
    notNotifiedTitle: '已保存，但尚未成功通知指挥官',
    notified: '已通知指挥官',
    pending: '发送中…',
    pendingAria: '你的评论，发送中',
    replyAria: '指挥官回复你的评论',
    timeAria: '完整时间 {time}',
    historyAria: '已有评论',
    trayAria: '评论区：{n} 条评论',
    moreOlderTitle: '默认只显示最近 8 个讨论串；更早的收在这里',
  },
  en: {
    title: 'Comments',
    hint: 'Notifies the commander only — no state change, no auto-dispatch',
    collapse: 'Collapse comments',
    countAria: '{n} comments (including commander replies)',
    empty: 'No comments yet. Start the thread.',
    loading: 'Loading comments…',
    loadError: "Couldn't load comments",
    retry: 'Retry',
    expand: 'Show more',
    showLess: 'Show less',
    older: '{n} earlier',
    olderAria: 'Load {n} earlier comments',
    newReplies: '{n} new replies',
    jumpNew: 'View {n} new replies',
    you: 'You',
    commander: 'Commander',
    atStatus: 'When commented · {status}',
    atStatusTitle: 'Task status when this was written: {status}',
    notNotified: 'Commander not notified',
    notNotifiedTitle: 'Saved, but the commander has not been notified yet',
    notified: 'Commander notified',
    pending: 'Sending…',
    pendingAria: 'Your comment, sending',
    replyAria: "Commander's reply to your comment",
    timeAria: 'Full timestamp {time}',
    historyAria: 'Comment history',
    trayAria: 'Comments: {n}',
    moreOlderTitle: 'Shows the latest 8 threads first; earlier ones stay here',
  },
}

const STATUS_LABEL = {
  draft: '草稿', proposed: '待派发', queued: '待运行', running: '运行中', blocked: '受阻', review: '待验收', done: '已验收', cancelled: '已取消', archived: '已归档',
}
const STATUS_LABEL_EN = {
  draft: 'Draft', proposed: 'Proposed', queued: 'Queued', running: 'Running', blocked: 'Blocked', review: 'In review', done: 'Accepted', cancelled: 'Cancelled', archived: 'Archived',
}

export function statusLabel(status, locale) {
  return (locale === 'en' ? STATUS_LABEL_EN : STATUS_LABEL)[status] ?? status
}

const pad = (n) => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function fullTime(ts) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function visibleTime(ts, now, locale) {
  const d = new Date(ts)
  const n = new Date(now)
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (sameDay) return hm
  if (d.getFullYear() === n.getFullYear()) {
    return locale === 'en' ? `${MONTHS[d.getMonth()]} ${d.getDate()}, ${hm}` : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
  }
  return locale === 'en'
    ? `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${hm}`
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
}

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function fmt(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ''))
}

/** 按 parentId 分为「顶层评论 + 直接回复」：schema 保证回复只能指向顶层用户评论（深度 1）。 */
export function threadsOf(comments) {
  const ordered = comments.map((comment, index) => ({ comment, index }))
    .sort((a, b) => (a.comment.at - b.comment.at) || (a.index - b.index))
  const roots = ordered.filter(({ comment }) => comment.parentId === undefined || comment.parentId === '')
  const rootIds = new Set(roots.map(({ comment }) => comment.id))
  const replies = new Map()
  const orphans = []
  for (const entry of ordered) {
    const { comment } = entry
    if (comment.parentId === undefined || comment.parentId === '') continue
    if (rootIds.has(comment.parentId)) {
      const list = replies.get(comment.parentId) ?? []
      list.push(comment)
      replies.set(comment.parentId, list)
    } else {
      orphans.push(entry)
    }
  }
  const threads = roots.map(({ comment }) => ({ root: comment, replies: replies.get(comment.id) ?? [] }))
  for (const { comment } of orphans) threads.push({ root: comment, replies: [], orphan: true })
  threads.sort((a, b) => a.root.at - b.root.at)
  return threads
}

function iconOf(author) {
  return author === 'commander' ? ICON.orb : ICON.user
}

function renderMsg(comment, ctx) {
  const { locale, now, taskStatus, expandedIds, freshIds, pendingId } = ctx
  const c = COPY[locale]
  const author = comment.author === 'commander' ? 'commander' : 'user'
  const who = author === 'commander' ? c.commander : c.you
  const isPending = pendingId !== undefined && comment.id === pendingId
  const text = comment.text
  const expanded = expandedIds.has(comment.id)

  const long = (text.split('\n').length > 4) || text.length > 140
  const clamp = long && !expanded

  const meta = []
  meta.push(`<span class="dshc-ct-who">${esc(who)}</span>`)
  if (!isPending) {
    if (Number.isFinite(comment.round) && comment.round >= 1) {
      meta.push(`<span class="dshc-ct-ctx" title="${locale === 'zh' ? `评论所属轮次：第 ${comment.round} 轮` : `Round when written: ${comment.round}`}">${locale === 'zh' ? `第 ${comment.round} 轮` : `Round ${comment.round}`}</span>`)
    }
    if (typeof comment.status === 'string' && comment.status !== '' && comment.status !== taskStatus) {
      const label = statusLabel(comment.status, locale)
      meta.push(`<span class="dshc-ct-was" title="${esc(fmt(c.atStatusTitle, { status: label }))}">${esc(fmt(c.atStatus, { status: label }))}</span>`)
    }
    const vt = visibleTime(comment.at, now, locale)
    const ft = fullTime(comment.at)
    meta.push(`<time class="dshc-ct-time" datetime="${new Date(comment.at).toISOString()}" title="${esc(ft)}" aria-label="${esc(fmt(c.timeAria, { time: ft }))}">${esc(vt)}</time>`)
  } else {
    meta.push(`<span class="dshc-ct-pending-tag" role="status">${esc(c.pending)}</span>`)
  }

  const delivery = []
  if (!isPending && author === 'user' && comment.notifiedAt === undefined) {
    delivery.push(`<div class="dshc-ct-delivery" data-tone="warn" title="${esc(c.notNotifiedTitle)}">${ICON.alert}<span>${esc(c.notNotified)}</span></div>`)
  }
  if (!isPending && ctx.freshIds.has(comment.id) && author === 'user') {
    delivery.push(`<div class="dshc-ct-delivery" data-tone="ok">${ICON.check}<span>${esc(c.notified)}</span></div>`)
  }

  const attrs = [
    `class="dshc-ct-msg"`,
    `data-author="${author}"`,
    `data-comment-id="${esc(comment.id)}"`,
    isPending ? 'data-pending="true"' : '',
    freshIds.has(comment.id) ? 'data-fresh="true"' : '',
    author === 'commander' ? `data-reply="true"` : '',
  ].filter(Boolean).join(' ')

  return `<div ${attrs}>
  <span class="dshc-ct-avatar" aria-hidden="true">${iconOf(author)}</span>
  <div class="dshc-ct-content">
    <div class="dshc-ct-meta">${meta.join('')}</div>
    <p class="dshc-ct-text"${clamp ? ' data-clamp="true"' : ''}>${esc(text)}</p>
    ${long ? `<button type="button" class="dshc-ct-expand" data-ct-expand aria-expanded="${expanded ? 'true' : 'false'}">${esc(expanded ? c.showLess : c.expand)}</button>` : ''}
    ${delivery.join('')}
  </div>
</div>`
}

function renderThread(thread, ctx) {
  const replies = thread.replies.map(reply => renderMsg(reply, ctx)).join('\n')
  return `<li class="dshc-ct-thread" data-root-id="${esc(thread.root.id)}">
${renderMsg(thread.root, ctx)}
${thread.replies.length === 0 ? '' : `<div class="dshc-ct-replies" role="group" aria-label="${esc(ctx.locale === 'zh' ? '指挥官回复' : 'Commander replies')}">
${replies}
</div>`}
</li>`
}

/**
 * 把设计稿的历史评论块注入真实 composer DOM。
 * @param {Element} card 真实 BoardPage 渲染出的 .dshc-board-card
 * @param {object} options
 */
export function applyTray(card, options) {
  const {
    comments = [], taskStatus, now = Date.now(), locale = 'zh', state = 'ready',
    pending = null, draftText = '', submitting = false, expandedIds = [], freshIds = [],
    newReplies = 0, windowThreads = 8, forceHiddenThreads = 0, focusTimeId = null,
  } = options
  const c = COPY[locale]
  const tray = card.querySelector('.dshc-board-comment')
  if (tray === null) throw new Error('comment composer not found — open the comment action first')
  const oldHead = tray.querySelector('.dshc-board-comment-head')
  const textarea = tray.querySelector('.dshc-board-comment-input')
  const meta = tray.querySelector('.dshc-board-comment-meta')
  const actions = tray.querySelector('.dshc-board-comment-actions')
  const oldHint = oldHead?.querySelector('span')?.textContent ?? c.hint

  const expandedSet = new Set(expandedIds)
  const freshSet = new Set(freshIds)
  const ctx = { locale, now, taskStatus, expandedIds: expandedSet, freshIds: freshSet, pendingId: pending !== null ? 'pending-local' : undefined }

  const allThreads = threadsOf(comments)
  let visible = allThreads
  let hiddenMessages = 0
  if (forceHiddenThreads > 0 && allThreads.length > forceHiddenThreads) {
    visible = allThreads.slice(allThreads.length - forceHiddenThreads)
    hiddenMessages = allThreads.slice(0, allThreads.length - forceHiddenThreads).reduce((sum, t) => sum + 1 + t.replies.length, 0)
  } else if (allThreads.length > windowThreads) {
    visible = allThreads.slice(allThreads.length - windowThreads)
    hiddenMessages = allThreads.slice(0, allThreads.length - windowThreads).reduce((sum, t) => sum + 1 + t.replies.length, 0)
  }

  const listItems = []
  if (state === 'ready') for (const thread of visible) listItems.push(renderThread(thread, ctx))
  if (pending !== null) {
    listItems.push(renderThread({ root: { id: 'pending-local', author: 'user', text: pending.text, at: now, round: pending.round }, replies: [] }, ctx))
  }
  const listHtml = listItems.length === 0 ? '' : `<ol class="dshc-ct-list" aria-label="${esc(c.historyAria)}">${listItems.join('\n')}</ol>`

  let bodyHtml = ''
  if (state === 'loading') {
    bodyHtml = `<div class="dshc-ct-state dshc-ct-loading" role="status"><span class="dshc-ct-spinner" aria-hidden="true"></span><span>${esc(c.loading)}</span></div>`
  } else if (state === 'error') {
    bodyHtml = `<div class="dshc-ct-state dshc-ct-error" role="alert"><span class="dshc-ct-errtext">${ICON.alert}<span>${esc(c.loadError)}</span></span><button type="button" class="dshc-ct-retry">${esc(c.retry)}</button></div>`
  } else if (state === 'empty' || (visible.length === 0 && pending === null)) {
    bodyHtml = `<div class="dshc-ct-state dshc-ct-empty">${esc(c.empty)}</div>`
  } else {
    const more = hiddenMessages > 0
      ? `<div class="dshc-ct-more-row"><button type="button" class="dshc-ct-more" aria-label="${esc(fmt(c.olderAria, { n: hiddenMessages }))}" title="${esc(c.moreOlderTitle)}">${ICON.arrowUp}<span>${esc(fmt(c.older, { n: hiddenMessages }))}</span></button></div>`
      : ''
    const newPill = newReplies > 0
      ? `<button type="button" class="dshc-ct-new" aria-label="${esc(fmt(c.jumpNew, { n: newReplies }))}">${ICON.arrowDown}<span>${esc(fmt(c.newReplies, { n: newReplies }))}</span></button>`
      : ''
    bodyHtml = `<div class="dshc-ct-history" data-role="comment-history">${more}<div class="dshc-ct-scroll" data-role="comment-scroll" tabindex="0" role="group" aria-label="${esc(c.historyAria)}">${listHtml}</div>${newPill}</div>`
  }

  const count = comments.length
  const countHtml = state === 'ready' && count > 0
    ? `<span class="dshc-ct-count" title="${esc(fmt(c.countAria, { n: count }))}" aria-label="${esc(fmt(c.countAria, { n: count }))}">${count}</span>`
    : ''
  const headHtml = `<div class="dshc-ct-head">
  <span class="dshc-ct-title"><span>${esc(c.title)}</span>${countHtml}</span>
  <button type="button" class="dshc-ct-collapse" aria-label="${esc(c.collapse)}" title="${esc(c.collapse)}">${ICON.chevronUp}</button>
</div>
<p class="dshc-ct-hint">${esc(oldHint || c.hint)}</p>`

  // rebuild: 保留真实 textarea / meta / actions 节点，仅重新编组
  if (oldHead !== null) oldHead.remove()
  if (textarea === null || meta === null || actions === null) throw new Error('unexpected composer DOM')
  const compose = card.ownerDocument.createElement('div')
  compose.className = 'dshc-ct-compose'
  textarea.before(compose)
  compose.appendChild(textarea)
  compose.appendChild(meta)
  compose.appendChild(actions)

  const holder = card.ownerDocument.createElement('div')
  holder.innerHTML = headHtml + bodyHtml
  const nodes = [...holder.childNodes]
  for (const node of nodes) compose.before(node)
  // 若 history 为空态（state==='empty' 的 bodyHtml 已是 .dshc-ct-state），放进一个 history 容器以统一样式
  if (state === 'loading' || state === 'error' || state === 'empty') {
    const st = tray.querySelector('.dshc-ct-state')
    if (st !== null && st.parentElement === tray) {
      const hist = card.ownerDocument.createElement('div')
      hist.className = 'dshc-ct-history dshc-ct-history--state'
      hist.dataset.role = 'comment-history'
      st.before(hist)
      hist.appendChild(st)
    }
  }

  tray.dataset.role = 'comment-tray'
  tray.dataset.ctState = state
  tray.setAttribute('role', 'region')
  tray.setAttribute('aria-label', fmt(c.trayAria, { n: count }))

  // draft / submitting 的静态还原
  textarea.value = draftText
  textarea.textContent = draftText
  const countEl = meta.querySelector('.dshc-board-comment-count')
  if (countEl !== null) countEl.textContent = `${[...draftText].length}/4000`
  const submitBtn = actions.querySelector('[data-action="comment-submit"]')
  const cancelBtn = actions.querySelector('[data-action="comment-cancel"]')
  if (submitting) {
    textarea.setAttribute('disabled', '')
    if (submitBtn !== null) { submitBtn.setAttribute('disabled', ''); submitBtn.textContent = locale === 'zh' ? '发送中…' : 'Sending…' }
    if (cancelBtn !== null) cancelBtn.setAttribute('disabled', '')
  } else if (draftText.trim() === '') {
    if (submitBtn !== null) submitBtn.setAttribute('disabled', '')
  }

  // comments data for interactive demo
  tray.dataset.commentCount = String(count)
  return { count, hiddenMessages, threads: allThreads.length, visibleThreads: visible.length }
}

/** 可复用静态 CSS（预览用；与真实 STYLES 同页加载，全部用现有 token）。 */
export const TRAY_CSS = `
/* ===== 设计提案：任务卡评论历史（仅 docs/design 预览使用，不改生产） ===== */
.dshc-board-comment[data-role='comment-tray'] { gap: 5px; }
.dshc-ct-head { display: flex; align-items: center; gap: 4px; min-width: 0; }
.dshc-ct-title { display: inline-flex; align-items: center; gap: 5px; min-width: 0; font-size: 10px; font-weight: 600; line-height: 16px; color: var(--dsw-alias-label-primary); }
.dshc-ct-count { display: inline-flex; align-items: center; justify-content: center; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 5px; font-size: 9px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); }
.dshc-ct-collapse { margin-left: auto; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin-top: -3px; margin-bottom: -3px; margin-right: -3px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.dshc-ct-collapse:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-ct-collapse:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-ct-collapse svg { display: block; width: 12px; height: 12px; }
.dshc-ct-hint { margin: 0; font-size: 9px; line-height: 13px; color: var(--dsw-alias-label-quaternary); }

.dshc-ct-history { position: relative; display: flex; flex-direction: column; min-width: 0; }
.dshc-ct-more-row { display: flex; justify-content: center; padding-bottom: 3px; }
.dshc-ct-more { display: inline-flex; align-items: center; gap: 3px; height: 20px; padding: 0 6px; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 9.5px; line-height: 14px; cursor: pointer; }
.dshc-ct-more:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.dshc-ct-more:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-ct-more svg { width: 10px; height: 10px; }

.dshc-ct-scroll { position: relative; display: flex; flex-direction: column; max-height: min(272px, 42vh); overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; margin-right: -2px; }
.dshc-ct-scroll:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; border-radius: 4px; }
.dshc-ct-scroll::-webkit-scrollbar { width: 6px; }
.dshc-ct-scroll::-webkit-scrollbar-track { background: transparent; }
.dshc-ct-scroll::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--dsw-alias-border-l3) 42%, transparent); border-radius: 99px; }
.dshc-ct-scroll::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--dsw-alias-border-l3) 66%, transparent); }

.dshc-ct-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.dshc-ct-thread { padding: 0 0 7px; }
.dshc-ct-thread + .dshc-ct-thread { padding-top: 7px; border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 80%, transparent); }
.dshc-ct-thread:last-child { padding-bottom: 0; }

.dshc-ct-msg { display: grid; grid-template-columns: 18px minmax(0, 1fr); column-gap: 6px; align-items: start; min-width: 0; border-radius: 6px; }
.dshc-ct-msg[data-fresh='true'] { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
.dshc-ct-msg[data-pending='true'] { opacity: .62; }
.dshc-ct-avatar { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; margin-top: 0; border-radius: 50%; border: 1px solid var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); color: var(--dsw-alias-label-tertiary); }
.dshc-ct-avatar svg { display: block; width: 11px; height: 11px; }
.dshc-ct-msg[data-author='user'] .dshc-ct-avatar { color: var(--dshc-session-accent, #c4b5fd); border-color: color-mix(in srgb, var(--dshc-session-accent, #c4b5fd) 30%, transparent); background: color-mix(in srgb, var(--dshc-session-accent, #c4b5fd) 10%, transparent); }
.dshc-ct-msg[data-author='commander'] .dshc-ct-avatar { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }

.dshc-ct-content { min-width: 0; }
.dshc-ct-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 5px; min-width: 0; min-height: 16px; font-size: 9.5px; line-height: 14px; color: var(--dsw-alias-label-tertiary); }
.dshc-ct-who { flex: none; font-size: 10px; font-weight: 600; line-height: 15px; }
.dshc-ct-msg[data-author='user'] .dshc-ct-who { color: var(--dshc-session-accent, #c4b5fd); }
.dshc-ct-msg[data-author='commander'] .dshc-ct-who { color: var(--dsw-alias-brand-primary); }
.dshc-ct-ctx { flex: none; display: inline-flex; align-items: center; height: 14px; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); color: var(--dsw-alias-label-tertiary); font-size: 8.5px; font-weight: 500; line-height: 1; white-space: nowrap; }
.dshc-ct-was { flex: none; display: inline-flex; align-items: center; height: 14px; padding: 0 4px; border-radius: 4px; color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 78%, var(--dsw-alias-label-primary)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); font-size: 8.5px; font-weight: 500; line-height: 1; white-space: nowrap; }
.dshc-ct-time { margin-left: auto; flex: none; white-space: nowrap; font-size: 9.5px; line-height: 14px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-ct-pending-tag { margin-left: auto; font-size: 9px; line-height: 14px; color: var(--dsw-alias-label-tertiary); }
.dshc-ct-text { margin: 2px 0 0; padding: 0; font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere; }
.dshc-ct-text[data-clamp='true'] { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; line-clamp: 4; overflow: hidden; }
.dshc-ct-expand { display: inline-flex; align-items: center; margin: 2px 0 0; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 9.5px; line-height: 14px; cursor: pointer; }
.dshc-ct-expand:hover { text-decoration: underline; }
.dshc-ct-expand:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; border-radius: 3px; }
.dshc-ct-delivery { display: flex; align-items: center; gap: 3px; margin-top: 3px; font-size: 9px; line-height: 13px; }
.dshc-ct-delivery svg { flex: none; width: 9px; height: 9px; }
.dshc-ct-delivery[data-tone='warn'] { color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 82%, var(--dsw-alias-label-primary)); }
.dshc-ct-delivery[data-tone='ok'] { color: var(--dsw-alias-state-success-primary); }

.dshc-ct-replies { display: flex; flex-direction: column; gap: 6px; margin: 5px 0 0 8px; padding-left: 7px; border-left: 1px solid var(--dsw-alias-border-l2); }
.dshc-ct-replies .dshc-ct-msg { grid-template-columns: 16px minmax(0, 1fr); column-gap: 5px; }
.dshc-ct-replies .dshc-ct-avatar { width: 16px; height: 16px; }
.dshc-ct-replies .dshc-ct-avatar svg { width: 10px; height: 10px; }

.dshc-ct-new { position: absolute; left: 50%; bottom: 6px; transform: translateX(-50%); z-index: 2; display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 9px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l2)); background: var(--dsw-alias-bg-layer-2, #24282e); color: var(--dsw-alias-brand-primary); font: inherit; font-size: 10px; font-weight: 600; line-height: 1; white-space: nowrap; cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, .35); }
.dshc-ct-new:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-2, #24282e)); }
.dshc-ct-new:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-ct-new svg { width: 11px; height: 11px; }

.dshc-ct-state { margin: 0; font-size: 9.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.dshc-ct-empty { padding: 1px 0 1px; }
.dshc-ct-history--state { padding: 1px 0; }
.dshc-ct-loading { display: inline-flex; align-items: center; gap: 5px; }
.dshc-ct-spinner { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid color-mix(in srgb, var(--dsw-alias-label-tertiary) 30%, transparent); border-top-color: var(--dsw-alias-label-secondary); animation: dshc-ct-spin .9s linear infinite; }
@keyframes dshc-ct-spin { to { transform: rotate(360deg); } }
.dshc-ct-error { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.dshc-ct-errtext { display: inline-flex; align-items: center; gap: 4px; color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 82%, var(--dsw-alias-label-primary)); }
.dshc-ct-errtext svg { width: 11px; height: 11px; flex: none; }
.dshc-ct-retry { flex: none; height: 20px; padding: 0 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 9.5px; cursor: pointer; }
.dshc-ct-retry:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-ct-retry:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }

.dshc-ct-compose { display: flex; flex-direction: column; gap: 5px; min-width: 0; padding-top: 5px; border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 72%, transparent); }

@media (prefers-reduced-motion: reduce) {
  .dshc-ct-spinner { animation: none; }
}
`
