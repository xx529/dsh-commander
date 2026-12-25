/* dsh-commander · 待验收卡「统一 UI」交互原型（只读、无依赖、file:// 可开）
 * 数据：data.js（当前 commander.sqlite3 快照，3 张真实 review）
 *      data-extra.js（1 张历史真实 review 快照 football-lab + 1 张长词压力样例）
 * 不改生产代码；这里的交互仅演示卡片上的点击/切换/输入状态。 */
(function () {
  'use strict'

  var P = window.PROTO || { tasks: [], conversation: [] }
  var EXTRA = (window.PROTO_EXTRA && window.PROTO_EXTRA.tasks) || []
  var TASKS = P.tasks.concat(EXTRA)
  var TASK_BY_ID = {}
  TASKS.forEach(function (t) { TASK_BY_ID[t.id] = t })
  var CONV = P.conversation || []
  var DEMO_NOW = new Date(2026, 11, 25, 21, 45, 0, 0).getTime()
  var TODAY_KEY = dayKeyOf(DEMO_NOW)

  var WS_TONE = {
    'companion-life-ui': 'green', 'dsh-trace-inspect': 'violet', 'Research': 'teal',
    'football-lab': 'amber', 'dsh-commander': 'blue',
  }
  var PRIORITY_TEXT = { low: '低', normal: '普通', high: '高', urgent: '紧急' }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    })
  }
  function pad(n) { return n < 10 ? '0' + n : String(n) }
  function dayKeyOf(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) }
  function clockOf(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
  function dayStr(ts) { var d = new Date(ts); return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) }
  function stamp(ts) { return dayKeyOf(ts) === TODAY_KEY ? '今日 ' + clockOf(ts) : dayStr(ts) + ' ' + clockOf(ts) }
  function formatDuration(ms) {
    var totalMinutes = Math.floor(Math.max(0, ms) / 60000)
    if (totalMinutes < 1) return '<1m'
    var hours = Math.floor(totalMinutes / 60)
    var minutes = totalMinutes % 60
    if (hours === 0) return totalMinutes + 'm'
    return minutes === 0 ? hours + 'h' : hours + 'h ' + minutes + 'm'
  }
  function formatRoundWindow(start, end) {
    if ((start === undefined || start === null) && (end === undefined || end === null)) return ''
    if (end === undefined || end === null) return stamp(start)
    if (start === undefined || start === null) return stamp(end)
    var dur = formatDuration(end - start)
    if (dayKeyOf(start) === dayKeyOf(end)) return stamp(start) + ' → ' + clockOf(end) + ' · ' + dur
    return stamp(start) + ' → ' + stamp(end) + ' · ' + dur
  }
  function truncate(s, max) {
    var chars = Array.from(String(s || ''))
    return chars.length <= max ? chars.join('') : chars.slice(0, max).join('') + '…'
  }

  /* ------------------------------------------------------------------ 图标（与现有内联 SVG 同风格） */
  var ICON_PATHS = {
    check: '<path d="M3.4 8.4l2.8 2.8 6.4-6.4"/>',
    half: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11"/>',
    bang: '<path d="M8 2.6v6.6"/><path d="M8 12.2v.3"/>',
    dash: '<path d="M3.5 8h9"/>',
    workspace: '<rect x="2.5" y="3" width="11" height="10" rx="2"/><path d="M2.5 6.5h11"/>',
    requirement: '<path d="M3 4.2h10"/><path d="M3 8h7.5"/><path d="M3 11.8h5"/>',
    session: '<path d="M3 4.2h10v6.4H7l-3 2.4v-2.4H3z"/>',
    continueCycle: '<path d="M13.33 7.33a5.33 5.33 0 0 0-9.87-2.4L2.33 6.67"/><path d="M2.33 3.67V6.67H5.33"/><path d="M2.67 8.67a5.33 5.33 0 0 0 9.87 2.4l1.13-1.73"/><path d="M13.67 12.33V9.33H10.67"/>',
    open: '<path d="M6 3.5H3.5v9h9V10"/><path d="M9.2 3.5h3.3v3.3"/><path d="M12.5 3.5L7.6 8.4"/>',
    cancel: '<path d="M4 4l8 8"/><path d="M12 4l-8 8"/>',
    accept: '<path d="M3 8.4l3.2 3.2L13 4.8"/>',
    archive: '<rect x="2.4" y="3.2" width="11.2" height="3" rx="1"/><path d="M3.6 6.2v6.2h8.8V6.2"/><path d="M6.6 8.6h2.8"/>',
    density: '<path d="M3 4.5h10"/><path d="M3 8h10"/><path d="M3 11.5h10"/>',
    left: '<path d="M9.8 4.2L6 8l3.8 3.8"/>',
    right: '<path d="M6.2 4.2L10 8l-3.8 3.8"/>',
    clock: '<circle cx="8" cy="8" r="5.6"/><path d="M8 5v3.4l2.2 1.4"/>',
  }
  function icon(name, size) {
    var s = size || 13
    return '<svg viewBox="0 0 16 16" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICON_PATHS[name] || ICON_PATHS.dash) + '</svg>'
  }
  var TONE_ICONS = {
    positive: ['check', '<path d="M2.2 6.4 4.5 8.7 9.3 3.5"/>'],
    neutral: ['info', '<circle cx="6" cy="6" r="4.6"/><path d="M6 5.5v2.8"/><path d="M6 3.5v.1"/>'],
    warn: ['alert', '<path d="M6 1.8 10.8 10.2H1.2L6 1.8Z"/><path d="M6 4.9v2.3"/><path d="M6 8.8v.1"/>'],
    risk: ['cross', '<circle cx="6" cy="6" r="4.6"/><path d="M4.3 4.3l3.4 3.4M7.7 4.3 4.3 7.7"/>'],
  }
  function chipIcon(tone) {
    var it = TONE_ICONS[tone] || TONE_ICONS.neutral
    return '<svg class="rv-chip-icon" data-tone="' + tone + '" data-icon="' + it[0] + '" viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + it[1] + '</svg>'
  }

  /* ------------------------------------------------------------------ 状态 */
  var params = new URLSearchParams(location.search)
  function pick(v, list, fallback) { return list.indexOf(v) >= 0 ? v : fallback }
  var state = {
    theme: pick(params.get('theme'), ['dark', 'light'], 'dark'),
    width: pick(Number(params.get('width')), [252, 220, 196, 164], 252),
    variant: pick(params.get('variant'), ['after', 'before', 'compare'], 'after'),
    viewing: {},
    pending: {},
    drafts: {},
    detail: null,
    locate: null,
    toast: '',
    focusComposer: null,
  }
  var onlyParam = params.get('only')
  var ONLY = onlyParam ? onlyParam.split(',').map(function (s) { return s.trim() }).filter(Boolean) : null
  if (params.get('task') && params.get('round')) {
    var initTask = TASK_BY_ID[params.get('task')]
    if (initTask) state.viewing[initTask.id] = Math.max(1, Math.min(initTask.round, Number(params.get('round')) || initTask.round))
  }
  if (params.get('locate')) {
    var lp = String(params.get('locate')).split(':')
    if (TASK_BY_ID[lp[0]]) state.locate = { taskId: lp[0], round: Math.max(1, Math.min(TASK_BY_ID[lp[0]].round, Number(lp[1]) || TASK_BY_ID[lp[0]].round)) }
  }
  if (params.get('composer') && TASK_BY_ID[params.get('composer')]) {
    state.drafts[params.get('composer')] = { open: true, text: params.get('text') || '', confirmEmpty: params.get('confirm') === '1' }
  }
  if (params.get('detail') && TASK_BY_ID[params.get('detail')]) {
    state.detail = { taskId: params.get('detail'), focusIndex: params.get('focus') === null ? undefined : Number(params.get('focus')) }
  }

  function visibleTasks() { return TASKS.filter(function (t) { return !ONLY || ONLY.indexOf(t.id) >= 0 }) }
  function currentRoundOf(task) { return task.round }
  function viewRoundOf(task) { return state.viewing[task.id] || task.round }
  function roundOf(task, n) {
    var found = null
    ;(task.rounds || []).forEach(function (r) { if (Number(r.round) === Number(n)) found = r })
    return found || (task.rounds || [])[task.rounds.length - 1] || null
  }
  function verdictOf(round) {
    var total = (round && round.acceptanceTotal) || 0
    var ev = (round && round.acceptanceEvidence) || 0
    var missing = Math.max(0, total - ev)
    if (total === 0) return { tone: 'neutral', icon: 'dash', text: '无验收项', aria: '验收结论：无验收项' }
    if (missing > 0) return { tone: 'risk', icon: 'bang', text: '缺 ' + missing + ' 项', aria: '验收结论：' + missing + ' 项缺证据' }
    return { tone: 'positive', icon: 'check', text: ev + '/' + total, aria: '验收结论：证据 ' + ev + '/' + total }
  }
  function capabilityText(task) {
    var c = task.capabilities
    if (!c) return null
    var enabled = typeof c.enabled === 'number' ? c.enabled : (Array.isArray(c.enabled) ? c.enabled.length : (c.enabledCount || 0))
    var disabled = typeof c.disabledCount === 'number' ? c.disabledCount : (Array.isArray(c.disabled) ? c.disabled.length : (typeof c.disabled === 'number' ? c.disabled : 0))
    var total = enabled + disabled
    var degraded = c.degraded === true
    var noSelection = c.reason === 'no_capability_selected'
    if (total === 0 && !noSelection && !degraded) return null
    var count = degraded && total === 0 ? '—' : enabled + '/' + total
    return '能力 (' + count + ')'
  }
  function tagsOf(round) { return ((round && round.conclusionTags) || []).slice(0, 5) }
  function wsToneOf(task) { return task.workspaceTone || WS_TONE[task.workspaceName] || 'blue' }
  function whenHtml(round) {
    var text = formatRoundWindow(round && round.startedAt, round && round.endedAt)
    if (text === '') return ''
    var at = text.indexOf(' → ')
    if (at < 0) return '<span class="rv-when-part">' + esc(text) + '</span>'
    return '<span class="rv-when-part">' + esc(text.slice(0, at + 2)) + '</span> <span class="rv-when-part">' + esc(text.slice(at + 3)) + '</span>'
  }

  /* ------------------------------------------------------------------ 统一后卡片 */
  function roundControls(task, view, cls) {
    var cur = currentRoundOf(task)
    return '<button type="button" class="' + cls + '-round-step" data-action="round-prev" data-task-id="' + esc(task.id) + '" aria-label="上一轮" title="上一轮"' + (view <= 1 ? ' disabled' : '') + '>' + icon('left', 11) + '</button>'
      + '<button type="button" class="' + cls + '-round-label" data-action="round-locate" data-task-id="' + esc(task.id) + '" data-view-round="' + view + '" data-current-round="' + cur + '" data-viewing="' + (view !== cur ? 'true' : 'false') + '" aria-label="第 ' + view + ' 轮，点击定位该轮回报" title="点击定位第 ' + view + ' 轮回报（左侧会话）">第 ' + view + ' 轮</button>'
      + '<button type="button" class="' + cls + '-round-step" data-action="round-next" data-task-id="' + esc(task.id) + '" aria-label="下一轮" title="下一轮"' + (view >= cur ? ' disabled' : '') + '>' + icon('right', 11) + '</button>'
  }
  function composerHtml(task) {
    var draft = state.drafts[task.id]
    if (!draft || draft.open !== true) return ''
    var next = task.round + 1
    return '<div class="rv-composer" data-role="continue-composer" data-task-id="' + esc(task.id) + '">'
      + '<div class="rv-composer-head"><b>继续派发</b><span class="to">→ 第 ' + next + ' 轮</span><span class="same">等同于详情页底部</span></div>'
      + '<textarea class="rv-composer-input" data-role="continue-input" data-task-id="' + esc(task.id) + '" maxlength="1000" aria-label="继续派发批注" placeholder="下一轮要做什么？例如：再加一次真实云端联调，并把结论写回卡片">' + esc(draft.text || '') + '</textarea>'
      + '<div class="rv-composer-count" data-role="continue-count" data-over="false">' + String((draft.text || '').length) + '/1000</div>'
      + '<div class="rv-composer-hint">批注会作为第 ' + next + ' 轮的用户要求交给指挥官；提交后等指挥官确认才真正派发。Enter 提交 · Shift+Enter 换行 · Esc 收起。</div>'
      + (draft.confirmEmpty === true ? '<div class="rv-confirm" data-role="empty-confirm"><b>没有填写批注。</b><span>确认后将按「继续派发（无批注）」通知指挥官；真正的第 ' + next + ' 轮派发仍要等指挥官确认。</span><div class="rv-confirm-actions"><button type="button" class="rv-btn primary" data-action="composer-confirm" data-task-id="' + esc(task.id) + '">确认继续派发</button><button type="button" class="rv-btn" data-action="composer-back" data-task-id="' + esc(task.id) + '">返回修改</button></div></div>' : '')
      + '<div class="rv-composer-actions">'
      + '<button type="button" class="rv-btn" data-action="composer-cancel" data-task-id="' + esc(task.id) + '">取消</button>'
      + (draft.confirmEmpty === true ? '' : '<button type="button" class="rv-btn primary" data-action="composer-submit" data-task-id="' + esc(task.id) + '">通知指挥官继续派发</button>')
      + '</div></div>'
  }
  function actionBar(task, cls) {
    var open = state.drafts[task.id] && state.drafts[task.id].open === true
    var next = task.round + 1
    return '<div class="' + cls + '-actions" role="group" aria-label="卡片操作" data-role="card-actions">'
      + '<button type="button" class="' + cls + '-act" data-action="density" data-task-id="' + esc(task.id) + '" aria-label="切换展开或紧凑密度" title="切换展开/紧凑密度（原型）">' + icon('density', 14) + '</button>'
      + '<span class="' + cls + '-act-sep" aria-hidden="true"></span>'
      + '<button type="button" class="' + cls + '-act" data-action="open-session" data-task-id="' + esc(task.id) + '" aria-label="预览会话" title="预览会话（原型只提示）">' + icon('open', 14) + '</button>'
      + '<button type="button" class="' + cls + '-act" data-action="continue" data-task-id="' + esc(task.id) + '" aria-label="继续派发（第 ' + next + ' 轮）" title="继续派发 → 第 ' + next + ' 轮" aria-expanded="' + (open ? 'true' : 'false') + '">' + icon('continueCycle', 14) + '</button>'
      + '<button type="button" class="' + cls + '-act" data-action="cancel-demo" data-task-id="' + esc(task.id) + '" aria-label="取消" title="取消（原型不执行）">' + icon('cancel', 14) + '</button>'
      + '<button type="button" class="' + cls + '-act" data-action="accept-demo" data-task-id="' + esc(task.id) + '" aria-label="验收" title="验收（原型不执行）">' + icon('accept', 14) + '</button>'
      + '<button type="button" class="' + cls + '-act" data-action="archive-demo" data-task-id="' + esc(task.id) + '" aria-label="归档" title="归档（原型不执行）">' + icon('archive', 14) + '</button>'
      + '</div>'
  }
  function renderAfterCard(task) {
    var view = viewRoundOf(task)
    var round = roundOf(task, view) || {}
    var history = view !== currentRoundOf(task)
    var verdict = verdictOf(round)
    var tags = tagsOf(round)
    var hint = history ? (round.hasReport === false ? '该轮没有报告' : '旧记录没有关键词字段 · 不显示占位关键词') : undefined
    var when = whenHtml(round)
    var cap = capabilityText(task)
    var pending = state.pending[task.id] === true
    var located = state.locate && state.locate.taskId === task.id && state.locate.round === view
    var html = '<article class="rv-card" data-task-id="' + esc(task.id) + '" data-variant="after" data-round-view="' + view + '" data-current-round="' + currentRoundOf(task) + '" data-viewing-history="' + (history ? 'true' : 'false') + '" data-kind="' + esc(task.kind || 'review') + '" tabindex="0" aria-label="' + esc(task.title) + '">'
    html += '<header class="rv-head"><div class="rv-top">'
      + '<span class="rv-ws" data-ws="' + wsToneOf(task) + '" title="' + esc(task.workspaceName || '') + '"><span class="rv-ws-icon" aria-hidden="true">' + icon('workspace', 13) + '</span><span class="rv-ws-text">' + esc(task.workspaceName || '未设置工作区') + '</span></span>'
      + '<button type="button" class="rv-verdict" data-tone="' + verdict.tone + '" data-action="verdict" data-task-id="' + esc(task.id) + '" aria-label="' + esc(verdict.aria) + '">' + icon(verdict.icon, 11) + '<span>' + esc(verdict.text) + '</span></button>'
      + '</div><h3 class="rv-title" title="' + esc(task.title) + '">' + esc(task.title) + '</h3></header>'
    html += '<div class="rv-context">'
      + '<div class="rv-context-row" data-kind="requirement"><span class="rv-context-label">需求</span><span class="rv-context-text" title="' + esc(task.requirement || '') + '">' + esc(task.requirement || '未设置需求') + '</span><span class="rv-priority" data-priority="' + esc(task.priority || 'normal') + '">' + esc(PRIORITY_TEXT[task.priority] || task.priority || '普通') + '</span></div>'
      + '<div class="rv-context-row" data-kind="session"><span class="rv-context-label">会话</span><span class="rv-context-text" title="' + esc(round.sessionTitle || '') + '">' + esc(round.sessionTitle || '无会话') + '</span></div>'
      + '</div>'
    html += '<section class="rv-well rv-round-well" data-role="round-switch" data-located="' + (located ? 'true' : 'false') + '" aria-label="轮次切换">'
      + '<span class="rv-well-label">轮次</span><span class="rv-round-switch">' + roundControls(task, view, 'rv') + '</span>'
      + '<span class="rv-round-state" data-history="' + (history ? 'true' : 'false') + '">' + (history ? '历史' : '当前') + '</span></section>'
    if (history) html += '<div class="rv-history-hint" data-role="round-history-hint"><span class="rv-history-dot" aria-hidden="true"></span><span class="rv-history-text">正在看第 ' + view + ' 轮（历史）· 任务当前第 ' + currentRoundOf(task) + ' 轮</span><button type="button" class="rv-back-current" data-action="round-current" data-task-id="' + esc(task.id) + '">回到当前轮</button></div>'
    if (tags.length > 0) {
      html += '<section class="rv-well rv-keyword-well" data-role="keyword-well" aria-label="结论关键词（' + tags.length + ' 个，全部显示）"><div class="rv-well-head"><span class="rv-well-label">结论关键词</span><span class="rv-keyword-count">' + tags.length + ' 个</span></div><div class="rv-chips" role="group" aria-label="结论关键词（' + tags.length + ' 个，全部显示）">'
        + tags.map(function (t, i) {
          return '<button type="button" class="rv-chip" data-tone="' + t.tone + '" data-action="keyword" data-task-id="' + esc(task.id) + '" data-tag-index="' + i + '" aria-label="结论关键词：' + esc(t.text) + '（' + esc(t.tone === 'positive' ? '正向' : t.tone === 'neutral' ? '中性' : t.tone === 'warn' ? '待确认' : '风险') + '）">' + chipIcon(t.tone) + '<span class="rv-chip-text">' + esc(t.text) + '</span></button>'
        }).join('')
        + '</div></section>'
    } else if (hint) {
      html += '<div class="rv-empty-hint" data-role="round-keyword-empty" data-reason="' + (round.hasReport === false ? 'missing' : 'legacy') + '">' + esc(hint) + '</div>'
    }
    html += '<div class="rv-foot" data-round-time="' + (when !== '' ? 'true' : 'false') + '"><span class="rv-when" data-role="when">' + (when || '无轮次时间记录') + '</span>' + (cap === null ? '' : '<span class="rv-cap" data-role="capability">' + esc(cap) + '</span>') + '</div>'
    if (pending) html += '<div class="rv-pending" data-role="continue-pending">' + icon('clock', 11) + '<span>已请求继续派发第 ' + (task.round + 1) + ' 轮，等待指挥官确认</span></div>'
    html += composerHtml(task)
    html += actionBar(task, 'rv')
    html += '</article>'
    return html
  }

  /* ------------------------------------------------------------------ v0.5.11 现状复刻（before） */
  function renderBeforeCard(task) {
    var view = viewRoundOf(task)
    var round = roundOf(task, view) || {}
    var history = view !== currentRoundOf(task)
    var verdict = verdictOf(round)
    var tags = tagsOf(round)
    var when = whenHtml(round)
    var cap = capabilityText(task)
    var hint = history ? (round.hasReport === false ? '该轮没有报告' : '旧记录没有关键词字段 · 不显示占位关键词') : undefined
    var html = '<article class="bf-card" data-task-id="' + esc(task.id) + '" data-variant="before" data-round-view="' + view + '" data-current-round="' + currentRoundOf(task) + '" data-viewing-history="' + (history ? 'true' : 'false') + '" tabindex="0" aria-label="' + esc(task.title) + '">'
    html += '<div class="bf-head"><h3 class="bf-title">' + esc(task.title) + '</h3><button type="button" class="bf-verdict" data-tone="' + verdict.tone + '" data-action="verdict" data-task-id="' + esc(task.id) + '" aria-label="' + esc(verdict.aria) + '">' + icon(verdict.icon, 9) + '<span>' + esc(verdict.text) + '</span></button></div>'
    html += '<div class="bf-identity">'
      + '<div class="bf-row">' + icon('workspace', 12) + '<span class="bf-ws" data-ws="' + wsToneOf(task) + '" title="' + esc(task.workspaceName || '') + '">' + esc(task.workspaceName || '未设置工作区') + '</span></div>'
      + '<div class="bf-row">' + icon('requirement', 12) + '<span class="bf-idtext" title="' + esc(task.requirement || '') + '">' + esc(task.requirement || '未设置需求') + '</span><span class="bf-priority">' + esc(PRIORITY_TEXT[task.priority] || task.priority || '普通') + '</span></div>'
      + '<div class="bf-row">' + icon('session', 12) + '<span class="bf-idtext" title="' + esc(round.sessionTitle || '') + '">' + esc(round.sessionTitle || '无会话') + '</span><span class="bf-round-switch" data-role="round-switch">' + roundControls(task, view, 'bf') + '</span></div>'
      + '</div>'
    if (history) html += '<div class="bf-history-hint" data-role="round-history-hint"><span class="bf-history-dot" aria-hidden="true"></span><span>正在看第 ' + view + ' 轮（历史）· 任务当前第 ' + currentRoundOf(task) + ' 轮</span><button type="button" class="bf-back-current" data-action="round-current" data-task-id="' + esc(task.id) + '">回到当前轮</button></div>'
    if (tags.length > 0) {
      html += '<div class="bf-kw" data-role="keyword-well" role="group" aria-label="结论关键词（' + tags.length + ' 个，全部显示）">'
        + tags.map(function (t, i) { return '<button type="button" class="bf-chip" data-tone="' + t.tone + '" data-action="keyword" data-task-id="' + esc(task.id) + '" data-tag-index="' + i + '" aria-label="结论关键词：' + esc(t.text) + '">' + chipIcon(t.tone) + '<span class="bf-chip-text">' + esc(t.text) + '</span></button>' }).join('')
        + '</div>'
    } else if (hint) html += '<div class="bf-empty-hint" data-role="round-keyword-empty">' + esc(hint) + '</div>'
    html += '<div class="bf-foot" data-round-time="' + (when !== '' ? 'true' : 'false') + '"><span class="rv-when" data-role="when">' + (when || '无轮次时间记录') + '</span>' + (cap === null ? '' : '<span class="bf-cap" data-role="capability">' + esc(cap) + '</span>') + '</div>'
    html += actionBar(task, 'bf')
    html += '</article>'
    return html
  }

  /* ------------------------------------------------------------------ 会话回报（定位模拟） */
  function locatorHtml() {
    var tasks = visibleTasks()
    var task = state.locate ? TASK_BY_ID[state.locate.taskId] : tasks[0]
    if (!task) return '<div class="locator-empty">点击任意卡片的「第 N 轮」文本 → 这里会滚动并高亮该轮回报。</div>'
    var rounds = (task.rounds || []).slice().sort(function (a, b) { return b.round - a.round })
    var html = '<p class="locator-task">' + esc(task.title) + '</p><div class="locator-rounds">'
    rounds.forEach(function (r) {
      var active = !!state.locate && state.locate.taskId === task.id && Number(r.round) === Number(state.locate.round)
      var text = r.reportSummary || (CONV.filter(function (e) { return e.taskId === task.id && Number(e.round) === Number(r.round) && e.kind === 'reply' })[0] || {}).text || '（该轮没有回报记录）'
      html += '<div class="locator-round' + (active ? ' is-active' : '') + '" data-role="locator-round" data-round="' + r.round + '"' + (active ? ' data-active="true"' : '') + '>'
        + '<div class="locator-round-head">第 ' + r.round + ' 轮回报' + (active ? '<span class="tag">已定位 · 布局不变</span>' : '<span class="tag">' + (r.hasReport === false ? '无回报' : '回报') + '</span>') + '</div>'
        + '<div class="locator-round-text' + (active ? '' : ' is-clamped') + '">' + esc(truncate(text, active ? 900 : 240)) + '</div>'
        + '</div>'
    })
    return html + '</div>'
  }
  function renderSide() {
    return '<aside class="side" data-role="conversation-preview"><div class="side-head">会话回报 <span class="side-sub">定位模拟 · 布局不变</span></div><div class="side-body">' + locatorHtml() + '</div></aside>'
  }

  /* ------------------------------------------------------------------ 详情抽屉 / toast / chrome */
  function renderDetail() {
    if (!state.detail) return ''
    var task = TASK_BY_ID[state.detail.taskId]
    if (!task) return ''
    var view = viewRoundOf(task)
    var round = roundOf(task, view) || {}
    var tags = tagsOf(round)
    var html = '<div class="drawer-scrim" data-action="close-detail"></div><aside class="detail-drawer" data-role="detail-drawer" role="dialog" aria-modal="true" aria-label="任务详情（原型）">'
    html += '<div class="detail-top"><h3>' + esc(task.title) + '</h3><button type="button" class="detail-close" data-action="close-detail" aria-label="关闭详情">' + icon('cancel', 14) + '</button></div>'
    html += '<div class="detail-kicker">第 ' + view + ' 轮 · 结论关键词' + (tags.length ? ' · ' + tags.length + ' 个' : '') + '</div>'
    if (tags.length) {
      html += '<div class="detail-tags">' + tags.map(function (t, i) {
        return '<span class="detail-tag" data-tone="' + t.tone + '" data-highlight="' + (state.detail.focusIndex === i ? 'true' : 'false') + '">' + chipIcon(t.tone) + '<span>' + esc(t.text) + '</span></span>'
      }).join('') + '</div>'
    } else html += '<div class="detail-note">该轮没有结论关键词。</div>'
    html += '<p class="detail-summary">' + esc(truncate(round.reportSummary || '', 900)) + '</p>'
    html += '<div class="detail-note">原型只读：打开 / 高亮 / 关闭为交互模拟；真实产品会打开 TaskModal 并定位关键词。</div></aside>'
    return html
  }
  function renderToast() { return '<div class="toast" id="toast" role="status" aria-live="polite"' + (state.toast ? '' : ' hidden') + '>' + esc(state.toast || '') + '</div>' }

  function topbar() {
    function seg(group, options) {
      return '<div class="seg" role="group" aria-label="' + group.label + '">' + options.map(function (o) {
        var pressed = group.key === 'width' ? Number(o[0]) === state.width : state[group.key] === o[0]
        return '<button type="button" data-action="set-' + group.key + '" data-value="' + o[0] + '" aria-pressed="' + (pressed ? 'true' : 'false') + '">' + o[1] + '</button>'
      }).join('') + '</div>'
    }
    return '<header class="topbar"><div class="brand"><span class="brand-dot" aria-hidden="true"></span>待验收卡 · 统一 UI 原型<span class="badge-proto">PROTOTYPE</span></div><span class="topbar-spacer"></span><div class="controls">'
      + '<div class="control-group">方案' + seg({ key: 'variant', label: '方案' }, [['after', '统一后'], ['before', '现状 v0.5.11'], ['compare', '对照']]) + '</div>'
      + '<div class="control-group">主题' + seg({ key: 'theme', label: '主题' }, [['dark', '暗色'], ['light', '亮色']]) + '</div>'
      + '<div class="control-group">卡宽' + seg({ key: 'width', label: '卡宽' }, [['252', '252'], ['220', '220'], ['196', '196'], ['164', '164']]) + '</div>'
      + '</div></header>'
  }
  function stageHead(tasks) {
    return '<div class="stage-head"><span class="col-dot" aria-hidden="true"></span><b>待验收</b><span class="count">' + tasks.length + '</span><span class="meta">' + (state.variant === 'before' ? '现状复刻 · v0.5.11' : '统一后') + ' · ' + state.width + 'px · ' + (state.theme === 'dark' ? '暗色' : '亮色') + '</span></div>'
  }
  function mainHtml() {
    var tasks = visibleTasks()
    var cards = tasks.map(function (t) { return state.variant === 'before' ? renderBeforeCard(t) : renderAfterCard(t) }).join('')
    return '<main class="lab" data-variant="' + state.variant + '" data-width="' + state.width + '"><section class="stage">' + stageHead(tasks) + '<div class="cards">' + cards + '</div></section>' + renderSide() + '</main>'
  }
  function compareHtml() {
    var tasks = visibleTasks()
    return '<main class="lab" data-variant="compare"><div class="compare-grid">'
      + '<div class="compare-col is-before"><div class="compare-label"><span class="tag">Before</span>v0.5.11 现状复刻</div><div class="cards">' + tasks.map(renderBeforeCard).join('') + '</div></div>'
      + '<div class="compare-col is-after"><div class="compare-label"><span class="tag">After</span>统一版 · 统一层级 / 两套 well / 操作栏</div><div class="cards">' + tasks.map(renderAfterCard).join('') + '</div></div>'
      + '</div></main>'
  }

  function render() {
    var app = document.getElementById('app')
    document.documentElement.dataset.theme = state.theme
    document.documentElement.style.setProperty('--col-w', state.width + 'px')
    var html = topbar() + (state.variant === 'compare' ? compareHtml() : mainHtml()) + renderDetail() + renderToast()
    app.innerHTML = html
    // after-render: restore active locator scroll (no page scroll), focus composer if requested.
    if (state.locate) {
      var body = document.querySelector('.side-body')
      var active = document.querySelector('.locator-round.is-active')
      if (body && active) {
        var top = active.offsetTop - body.offsetTop - 10
        if (top > body.scrollTop || active.offsetTop + active.offsetHeight > body.scrollTop + body.clientHeight) body.scrollTop = Math.max(0, top)
      }
    }
    if (state.focusComposer) {
      var ta = document.querySelector('[data-role="continue-input"][data-task-id="' + state.focusComposer + '"]')
      if (ta) { ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length) } catch (e) {} }
      state.focusComposer = null
    }
    window.__protoReady = true
  }

  /* ------------------------------------------------------------------ 行为 */
  function toast(text) { state.toast = text }
  function viewChanged() { state.locate = null; state.detail = null; state.toast = '' }
  function changeRound(task, delta) {
    var view = viewRoundOf(task) + delta
    if (view < 1 || view > currentRoundOf(task)) return
    state.viewing[task.id] = view
    viewChanged()
    render()
  }
  function backToCurrent(task) {
    delete state.viewing[task.id]
    viewChanged()
    render()
  }
  function locateRound(task, round) {
    var r = roundOf(task, round) || {}
    if (r.hasReport === false) {
      state.locate = null
      state.toast = '第 ' + round + ' 轮没有可定位的回报锚点（不会伪造回报）'
      render()
      return
    }
    state.locate = { taskId: task.id, round: round }
    var label = task.title.length > 20 ? '（' + task.title.slice(0, 20) + '…）' : '（' + task.title + '）'
    state.toast = '已定位第 ' + round + ' 轮回报' + label
    render()
  }
  function openContinue(task) {
    if (state.pending[task.id]) { toast('已请求继续派发第 ' + (task.round + 1) + ' 轮，等待指挥官确认'); render(); return }
    if (state.variant !== 'after') { toast('Before 对照为静态复刻；请切到「统一后」体验继续派发'); render(); return }
    var d = state.drafts[task.id]
    state.drafts[task.id] = { open: true, text: d && d.text ? d.text : '', confirmEmpty: false }
    state.focusComposer = task.id
    toast('')
    render()
  }
  function closeContinue(task) {
    var d = state.drafts[task.id]
    if (d) { d.open = false; d.confirmEmpty = false }
    state.toast = '已收起输入框；草稿保留'
    render()
  }
  function submitContinue(task) {
    delete state.drafts[task.id]
    state.pending[task.id] = true
    state.toast = '已请求继续派发第 ' + (task.round + 1) + ' 轮，等待指挥官确认'
    render()
  }
  function openDetail(task, focusIndex) {
    state.detail = { taskId: task.id, focusIndex: focusIndex === undefined ? undefined : focusIndex }
    render()
  }
  function closeDetail() { state.detail = null; render() }

  document.addEventListener('click', function (event) {
    var el = event.target.closest && event.target.closest('[data-action]')
    if (!el) return
    var action = el.dataset.action
    var task = el.dataset.taskId ? TASK_BY_ID[el.dataset.taskId] : null
    if (action === 'set-theme') { state.theme = pick(el.dataset.value, ['dark', 'light'], state.theme); render(); return }
    if (action === 'set-width') { state.width = pick(Number(el.dataset.value), [252, 220, 196, 164], state.width); render(); return }
    if (action === 'set-variant') { state.variant = pick(el.dataset.value, ['after', 'before', 'compare'], state.variant); state.detail = null; render(); return }
    if (!task) { if (action === 'close-detail') closeDetail(); return }
    if (action === 'round-prev') { changeRound(task, -1); return }
    if (action === 'round-next') { changeRound(task, 1); return }
    if (action === 'round-current') { backToCurrent(task); return }
    if (action === 'round-locate') { locateRound(task, viewRoundOf(task)); return }
    if (action === 'keyword') { openDetail(task, Number(el.dataset.tagIndex)); return }
    if (action === 'verdict') { openDetail(task); return }
    if (action === 'continue') { openContinue(task); return }
    if (action === 'composer-cancel') { closeContinue(task); return }
    if (action === 'composer-submit') {
      var d = state.drafts[task.id]
      if (!d) return
      if (String(d.text || '').trim() === '') { d.confirmEmpty = true; render(); return }
      submitContinue(task); return
    }
    if (action === 'composer-confirm') { submitContinue(task); return }
    if (action === 'composer-back') { var d2 = state.drafts[task.id]; if (d2) d2.confirmEmpty = false; render(); return }
    if (action === 'density') { toast('切换展开/紧凑密度（原型只提示）'); render(); return }
    if (action === 'open-session') { toast('预览会话（原型只提示）'); render(); return }
    if (action === 'accept-demo') { toast('原型不执行验收'); render(); return }
    if (action === 'cancel-demo') { toast('原型不执行取消'); render(); return }
    if (action === 'archive-demo') { toast('原型不执行归档'); render(); return }
    if (action === 'close-detail') { closeDetail(); return }
  })

  document.addEventListener('input', function (event) {
    var el = event.target
    if (!el.matches || !el.matches('[data-role="continue-input"]')) return
    var task = TASK_BY_ID[el.dataset.taskId]
    var d = task && state.drafts[task.id]
    if (!d) return
    d.text = el.value
    var box = el.closest('.rv-composer')
    var counter = box && box.querySelector('[data-role="continue-count"]')
    if (counter) { counter.textContent = el.value.length + '/1000'; counter.dataset.over = el.value.length > 1000 ? 'true' : 'false' }
  })

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if (state.detail) { closeDetail(); return }
      var ids = Object.keys(state.drafts).filter(function (id) { return state.drafts[id].open === true })
      if (ids.length) { closeContinue(TASK_BY_ID[ids[ids.length - 1]]); return }
      return
    }
    var el = event.target
    if (event.key === 'Enter' && !event.shiftKey && el.matches && el.matches('[data-role="continue-input"]')) {
      if (event.isComposing) return
      event.preventDefault()
      var task = TASK_BY_ID[el.dataset.taskId]
      var d = task && state.drafts[task.id]
      if (!d) return
      if (String(d.text || '').trim() === '') { d.confirmEmpty = true; render(); return }
      submitContinue(task)
    }
  })

  render()
})()
