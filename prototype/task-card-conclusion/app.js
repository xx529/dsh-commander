/* ==========================================================================
   dsh-commander · 待验收卡片 · 角标 + 底部关键词（第 2 轮按批注重设计）
   一次性评审原型：无外部依赖、file:// 可开、不访问网络、不写任何存储。
   数据来自 ./data.js（window.PROTO_DATA）；标签文本为原型示意。
   ========================================================================== */
(function () {
  'use strict'

  var D = window.PROTO_DATA
  var MAX_KEYWORDS = 5

  var $ = function (sel, root) { return (root || document).querySelector(sel) }
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)) }

  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ESC_MAP[c] }) }

  var ICON_PATHS = {
    check: '<path d="M3.2 8.4l3 3 6.6-7"/>',
    bang: '<path d="M8 2.4l5.5 9.7h-11L8 2.4Z"/><path d="M8 6.2v2.9"/><path d="M8 10.9v.1"/>',
    clock: '<circle cx="8" cy="8" r="5.4"/><path d="M8 4.9V8l2.1 1.3"/>',
    half: '<circle cx="8" cy="8" r="5.4"/><path d="M8 2.6a5.4 5.4 0 0 1 0 10.8Z" fill="currentColor" stroke="none"/>',
    dash: '<circle cx="8" cy="8" r="5.4"/><path d="M5.2 8h5.6"/>',
    workspace: '<rect x="2.4" y="3.2" width="11.2" height="9.6" rx="1.8"/><path d="M2.4 6.4h11.2"/>',
    requirement: '<path d="M2.6 8.2V3.8a1 1 0 0 1 1-1h4.6l4.8 4.8-5.2 5.2-5.2-5.2Z"/><circle cx="5.6" cy="5.6" r=".9" fill="currentColor" stroke="none"/>',
    session: '<path d="M3 5a1.6 1.6 0 0 1 1.6-1.6h6.8A1.6 1.6 0 0 1 13 5v3.6a1.6 1.6 0 0 1-1.6 1.6H7.2L4.2 12.6V10.2h.4A1.6 1.6 0 0 1 3 8.6V5Z"/>',
    density: '<path d="M3 4.5h10M3 8h10M3 11.5h10"/>',
    open: '<path d="M9.5 3h3.5v3.5"/><path d="M13 3 7.2 8.8"/><path d="M11.5 9.5v2.2A1.3 1.3 0 0 1 10.2 13H4.3A1.3 1.3 0 0 1 3 11.7V5.8a1.3 1.3 0 0 1 1.3-1.3h2.2"/>',
    accept: '<circle cx="8" cy="8" r="5.5"/><path d="M5.2 8.3l1.9 1.9 3.7-4"/>'
  }
  function icon(name) {
    return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICON_PATHS[name] || '') + '</svg>'
  }

  var TONE = {}
  D.toneMeta.forEach(function (t) { TONE[t.id] = t })
  function toneLabel(tone) { return tone === 'pending' ? '待确认' : (TONE[tone] ? TONE[tone].label : tone) }
  function toneDesc(tone) { return tone === 'pending' ? '尚未就绪，等报告整理' : (TONE[tone] ? TONE[tone].desc : '') }

  var PRIORITY_TEXT = { low: '低', normal: '普通', high: '高', urgent: '紧急' }

  var params = new URLSearchParams(location.search)
  function pick(v, list, fallback) { return list.indexOf(v) >= 0 ? v : fallback }
  var state = {
    theme: pick(params.get('theme'), ['dark', 'light'], 'dark'),
    width: pick(Number(params.get('width')), [252, 220, 196, 164], 252),
    mode: pick(params.get('mode'), ['structured', 'detail', 'snapshot'], 'structured'),
    viewport: pick(params.get('viewport'), ['desktop', 'narrow'], 'desktop'),
    boundary: params.get('boundary') === '1'
  }

  // 只有第一张 pretend 未读：验证角标徽章 + 未读徽标 + 底部关键词能共存。
  var unreadIds = { task_my1kwpqu8c32bd: true }

  var liveTasks = D.tasks
  var taskById = {}
  liveTasks.forEach(function (t) { taskById[t.id] = t })
  D.contextRunning.concat(D.contextDone, D.boundary).forEach(function (t) { taskById[t.id] = t })

  function reviewTasks() { return state.boundary ? liveTasks.concat(D.boundary) : liveTasks }

  function fmtTime(ms) {
    if (!ms) return ''
    var d = new Date(ms)
    var p = function (n) { return n < 10 ? '0' + n : String(n) }
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
  }

  /* ------------------------------------------------------------------ verdict */

  function verdictOf(task) {
    if (task.reportPending) {
      return {
        key: 'pending', tone: 'pending', icon: 'clock', label: '待整理结论', short: '待整理',
        tip: '回合结束已自动进入待验收，commander_task_report 还没到；暂无结论可展示。'
      }
    }
    if (!task.acceptanceCount) {
      return {
        key: 'empty', tone: 'neutral', icon: 'dash', label: '无验收项', short: '无验收项',
        tip: '当前轮没有验收项（旧记录或尚未整理）。'
      }
    }
    var bad = task.evidenceInsufficientCount || 0
    if (bad > 0) {
      return {
        key: 'gap', tone: 'risk', icon: 'bang', label: bad + ' 项缺证据', short: '缺 ' + bad + ' 项',
        tip: task.acceptanceCount + ' 条验收项里有 ' + bad + ' 条没有写 evidence（state=insufficient）。'
      }
    }
    if (state.mode === 'structured' && task.reportOutcome === 'partial') {
      return {
        key: 'partial', tone: 'warn', icon: 'half', label: '部分交付', short: '部分交付',
        tip: '报告 outcome=partial：只交付了一部分，其余尚未完成。'
      }
    }
    return {
      key: 'ok', tone: 'positive', icon: 'check', label: '证据 ' + task.acceptanceCount + '/' + task.acceptanceCount, short: task.acceptanceCount + '/' + task.acceptanceCount,
      tip: task.acceptanceCount + ' 条验收项都写了 evidence（state=evidence_present）；这只表示有据，不等于已验收。'
    }
  }

  // 角标（C 方案）：标题右上角的短 verdict 徽章。
  function verdictCorner(v) {
    return '<button type="button" class="rc-verdict rc-verdict--c" data-tone="' + v.tone + '" data-act="verdict"'
      + ' data-tip="' + esc('验收结论 · ' + v.label + '：' + v.tip) + '"'
      + ' aria-label="' + esc('验收结论：' + v.label + '。' + v.tip) + '">'
      + icon(v.icon) + '<span class="rc-verdict-text">' + esc(v.short) + '</span></button>'
  }

  // 现状模式 / 详情抽屉里的完整 verdict 药丸。
  function verdictPill(v, asSpan) {
    var tag = asSpan ? 'span' : 'button'
    var attrs = asSpan ? '' : ' type="button" data-act="verdict"'
    return '<' + tag + attrs + ' class="rc-verdict' + (asSpan ? '' : ' rc-verdict--pill') + '" data-tone="' + v.tone + '"'
      + ' data-tip="' + esc('验收结论 · ' + v.label + '：' + v.tip) + '"'
      + ' aria-label="' + esc('验收结论：' + v.label + '。' + v.tip) + '">'
      + icon(v.icon) + '<span class="rc-verdict-text"><span class="rv-full">' + esc(v.label) + '</span><span class="rv-short">' + esc(v.short) + '</span></span></' + tag + '>'
  }

  /* --------------------------------------------------------------- keywords */

  function tagChip(tag) {
    var tip = tag.text + ' · ' + toneLabel(tag.tone) + '：' + toneDesc(tag.tone) + '（点击查看完整结论）'
    return '<button type="button" class="rc-kw-chip" data-tone="' + tag.tone + '" data-act="tag"'
      + ' data-tag="' + esc(tag.text) + '" data-tip="' + esc(tip) + '"'
      + ' aria-label="' + esc('结论关键词：' + tag.text + '（' + toneLabel(tag.tone) + '）') + '">'
      + '<span class="rc-kw-dot" aria-hidden="true"></span>'
      + '<span class="rc-kw-text">' + esc(tag.text) + '</span></button>'
  }

  // 底部关键词块：最多 MAX_KEYWORDS 个，全部直列；允许自然换行；没有 +N / 折叠。
  function keywordsHtml(task) {
    var tags = (task.tags || []).slice(0, MAX_KEYWORDS)
    if (!tags.length) {
      var hint = task.reportPending ? '报告整理中，暂无结论可展示' : '暂无结论标签（旧记录或未产出）'
      return '<div class="rc-kw rc-kw--empty"><span class="rc-kw-empty">' + esc(hint) + '</span></div>'
    }
    return '<div class="rc-kw" role="group" aria-label="' + esc('结论关键词（' + tags.length + ' 个，全部显示）') + '">'
      + tags.map(tagChip).join('') + '</div>'
  }

  /* ------------------------------------------------------------- fallback */

  function fallbackHtml(task, v) {
    // 待报卡只显示「待报」徽标；现状模式下也不再显示「待整理结论」药丸（第 4 轮去重）。
    if (task.reportPending) return ''
    if (state.mode === 'detail') {
      var quote = task.firstSentence || ''
      if (!quote) {
        return '<div class="rc-fb"><div class="rc-fb-head">' + verdictPill(v) + '<span class="rc-fb-src">无 reportSummary · 详情也给不出结论</span></div></div>'
      }
      return '<div class="rc-fb"><div class="rc-fb-head">' + verdictPill(v) + '<span class="rc-fb-src">reportSummary 首句 · 需 GET 详情</span></div>'
        + '<p class="rc-fb-quote">「' + esc(quote) + '」</p></div>'
    }
    return '<div class="rc-fb"><div class="rc-fb-head">' + verdictPill(v) + '<span class="rc-fb-src">仅快照字段 · 无结论文字</span></div></div>'
  }

  /* --------------------------------------------------------------------- card */

  function identityHtml(task) {
    return '<div class="tc-identity">'
      + '<div class="tc-row" data-kind="workspace">'
      + '<button type="button" class="tc-ws" data-tone="' + task.workspace.tone + '" data-act="filter" aria-label="' + esc('工作区：' + task.workspace.name) + '">'
      + '<span class="tc-ws-icon" aria-hidden="true">' + icon('workspace') + '</span>'
      + '<span class="tc-ws-text">' + esc(task.workspace.name) + '</span></button></div>'
      + '<div class="tc-row" data-kind="requirement">'
      + '<span class="tc-row-icon" aria-hidden="true">' + icon('requirement') + '</span>'
      + '<button type="button" class="tc-field" data-act="filter" aria-label="' + esc('需求：' + task.requirement) + '">'
      + '<span class="tc-field-text">' + esc(task.requirement) + '</span></button>'
      + '<span class="tc-status-note" data-kind="priority" data-value="' + esc(task.priority) + '">' + esc(PRIORITY_TEXT[task.priority] || task.priority) + '</span></div>'
      + '<div class="tc-row" data-kind="session">'
      + '<span class="tc-row-icon" aria-hidden="true">' + icon('session') + '</span>'
      + '<button type="button" class="tc-field" data-act="filter" aria-label="' + esc('会话：#' + task.sessionShort) + '">'
      + '<span class="tc-field-text">#' + esc(task.sessionShort) + '</span></button>'
      + '<span class="tc-status-note" data-kind="round">第 ' + esc(task.round) + ' 轮</span></div>'
      + '</div>'
  }

  function actionsHtml() {
    return '<div class="tc-actions" role="group" aria-label="卡片操作（原型示意，不执行）">'
      + '<button type="button" class="tc-action-icon" data-act="fake" data-fake="切换卡片密度（原型不执行）" aria-label="切换卡片密度">' + icon('density') + '</button>'
      + '<span class="tc-action-sep" aria-hidden="true"></span>'
      + '<button type="button" class="tc-action-icon" data-act="fake" data-fake="打开主会话（原型不执行）" aria-label="打开主会话">' + icon('open') + '</button>'
      + '<button type="button" class="tc-action-icon" data-act="fake" data-fake="验收（原型不提供验收操作）" aria-label="验收">' + icon('accept') + '</button>'
      + '</div>'
  }

  function cardHtml(task, kind) {
    var isReview = kind === 'review'
    var v = isReview ? verdictOf(task) : null
    var synthetic = task.synthetic === true
    var unread = isReview && unreadIds[task.id] === true
    var structured = isReview && state.mode === 'structured'

    var flags = ''
    // 第 4 轮：待报卡已有既有「待报」徽标 → 不再显示「待整理」角标（只保留待报）。
    if (structured && !task.reportPending) flags += verdictCorner(v)
    if (isReview && task.reportPending) flags += '<span class="tc-badge" data-tone="report">待报</span>'
    if (unread) flags += '<span class="tc-badge" data-tone="unread">未读</span>'
    if (synthetic) flags += '<span class="tc-badge" data-tone="syn">合成</span>'

    var body = ''
    if (isReview) {
      if (!structured) body += fallbackHtml(task, v)
      body += identityHtml(task)
      if (structured) body += keywordsHtml(task)
    } else {
      body += identityHtml(task)
    }
    body += '<div class="tc-foot"><span class="tc-foot-left"><span class="tc-foot-time" title="更新于">' + esc(fmtTime(task.updatedAt)) + '</span></span>'
      + (task.capability && task.capability.total > 0
        ? '<span class="tc-foot-cap" title="能力 (enabled/total)">能力 (' + task.capability.enabled + '/' + task.capability.total + ')</span>'
        : '')
      + '</div>'
    body += actionsHtml()

    return '<article class="tc-card" data-task="' + esc(task.id) + '" data-kind="' + kind + '" data-status="' + esc(task.status) + '"'
      + ' data-unread="' + (unread ? 'true' : 'false') + '"' + (synthetic ? ' data-synthetic="true"' : '')
      + (isReview ? '' : ' data-context="true"')
      + ' tabindex="0" role="button" aria-label="' + esc(task.title + '，' + (isReview ? (v.label + '，第 ' + task.round + ' 轮') : '状态 ' + task.status)) + '">'
      + '<div class="tc-head"><button type="button" class="tc-title" data-act="title" title="点击复制任务引用">' + esc(task.title) + '</button>'
      + (flags ? '<span class="tc-flags">' + flags + '</span>' : '')
      + '</div>'
      + body
      + '</article>'
  }

  /* -------------------------------------------------------------------- lanes */

  var COLUMNS = [
    { id: 'proposed', label: '待派发' },
    { id: 'running', label: '运行中' },
    { id: 'blocked', label: '受阻' },
    { id: 'review', label: '待验收' },
    { id: 'done', label: '已验收' }
  ]

  function lanesHtml() {
    var review = reviewTasks()
    var cols = state.viewport === 'narrow'
      ? [{ id: 'review', label: '待验收', tasks: review }]
      : COLUMNS.map(function (c) {
        var tasks = c.id === 'review' ? review : c.id === 'running' ? D.contextRunning : c.id === 'done' ? D.contextDone : []
        return { id: c.id, label: c.label, tasks: tasks }
      })
    return cols.map(function (col) {
      var cards = col.tasks.length
        ? col.tasks.map(function (t) { return cardHtml(t, col.id === 'review' ? 'review' : 'context') }).join('')
        : '<div class="column-empty">暂无任务</div>'
      return '<section class="column" data-column="' + col.id + '" aria-label="' + esc(col.label) + '">'
        + '<header class="column-head"><span class="column-dot" aria-hidden="true"></span><span class="column-title">' + esc(col.label) + '</span>'
        + '<span class="column-count">' + col.tasks.length + '</span></header>'
        + '<div class="column-body">' + cards + '</div></section>'
    }).join('')
  }

  function renderLanes() {
    var lanes = $('#lanes')
    lanes.innerHTML = lanesHtml()
  }

  /* ------------------------------------------------------------------- chrome */

  function bannerText() {
    if (state.mode === 'structured') {
      return '<b>本轮方案 · C 角标 + 底部关键词</b>：结论徽章固定在标题右上角；<b>最多 5 个</b>结论关键词全部直列在卡片底部（<b>不收起、不折叠为 +N</b>），按宽度自然换行。'
        + '关键词与色调为<b>由真实 reportSummary 人工提炼的示意值</b>（库里还没有这个字段）· 正式支持需 Host 改动。'
    }
    if (state.mode === 'detail') {
      return '<b>现状 · 纯前端拉详情</b>：每张待验收卡多一次 <code>GET /commander/tasks/:id</code>，取 <code>reportSummary</code> 首句原文（非摘要）；'
        + '没有结构化标签、没有色调、没有 SSE 推送，N 张卡 = N 次请求 · <b>不需要 Host 改动</b>。'
    }
    return '<b>现状 · 仅快照字段</b>：快照 TaskView 只有 <code>acceptanceCount</code> / <code>evidenceInsufficientCount</code> / <code>reportPending</code>（+ 其它现有字段）；'
      + '只能显示证据计数与待报，<b>看不到任何结论文字</b> · 不需要 Host 改动。'
  }

  function legendHtml() {
    return ['positive', 'neutral', 'warn', 'risk'].map(function (id) {
      return '<span data-tone="' + id + '"><i></i>' + esc(TONE[id].label) + '</span>'
    }).join('')
  }

  function syncChrome() {
    document.documentElement.dataset.theme = state.theme
    var lab = $('#lab')
    lab.dataset.theme = state.theme
    lab.dataset.viewport = state.viewport
    document.documentElement.style.setProperty('--card-w', state.width + 'px')

    $$('[data-control="theme"]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.value === state.theme ? 'true' : 'false') })
    $$('[data-control="width"]').forEach(function (b) { b.setAttribute('aria-pressed', Number(b.dataset.value) === state.width ? 'true' : 'false') })
    $$('[data-control="viewport"]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.value === state.viewport ? 'true' : 'false') })
    $('#mode-select').value = state.mode
    var bt = $('#boundary-toggle')
    bt.setAttribute('aria-pressed', state.boundary ? 'true' : 'false')
    bt.textContent = state.boundary ? '边界样例 开' : '边界样例'

    $('#lab-context').textContent = '真实待验收 ' + liveTasks.length + ' 张 · 快照 ' + D.meta.capturedAt + ' · 第 2 轮按批注：≤' + MAX_KEYWORDS + ' 个关键词全部直列、不可收起'
    $('#app-note').innerHTML = '<i></i>真实待验收 ' + liveTasks.length + ' 张' + (state.boundary ? ' + 合成边界 ' + D.boundary.length + ' 张' : '') + ' · 角标 + 底部关键词'
    $('#filter-legend').innerHTML = legendHtml()
    var total = reviewTasks().length
    $('#filter-count').textContent = state.viewport === 'narrow' ? '' : '显示 ' + total + ' / ' + total
    $('#lab-banner').innerHTML = bannerText()
  }

  function syncUrl() {
    var q = new URLSearchParams()
    q.set('theme', state.theme)
    q.set('width', String(state.width))
    q.set('mode', state.mode)
    q.set('viewport', state.viewport)
    if (state.boundary) q.set('boundary', '1')
    try { history.replaceState(null, '', '?' + q.toString()) } catch (e) { /* file:// 某些环境不允许 */ }
  }

  /* ------------------------------------------------------------------- tooltip */

  var tipEl = $('#tip')
  var tipTarget = null

  function showTip(target) {
    if (!target || !target.dataset.tip) return
    tipTarget = target
    tipEl.textContent = target.dataset.tip
    tipEl.hidden = false
    positionTip(target)
  }
  function positionTip(target) {
    var r = target.getBoundingClientRect()
    var tw = tipEl.offsetWidth
    var th = tipEl.offsetHeight
    var x = Math.max(4, Math.min(r.left, window.innerWidth - tw - 6))
    var y = r.bottom + 6
    if (y + th > window.innerHeight - 6) y = r.top - th - 6
    tipEl.style.left = x + 'px'
    tipEl.style.top = Math.max(4, y) + 'px'
  }
  function hideTip() { tipEl.hidden = true; tipTarget = null }

  /* ------------------------------------------------------------------ drawer */

  var lastFocus = null

  function drawerHtml(task, highlightTag) {
    var v = verdictOf(task)
    var tags = (task.tags || []).slice(0, MAX_KEYWORDS)
    var structured = state.mode === 'structured'
    var synthetic = task.synthetic === true
    var summary
    if (task.reportSummary) summary = '<p class="dw-summary">' + esc(task.reportSummary) + '</p>'
    else if (task.reportPending) summary = '<p class="dw-empty">报告尚未整理：回合已自动进入待验收，commander_task_report 还没到。卡片上只能显示「待整理结论」。</p>'
    else summary = '<p class="dw-empty">这条记录没有 reportSummary（旧 Host / 旧报告），只有验收计数。</p>'

    var verdictRow = '<div class="dw-tags">' + verdictPill(v, true)
      + (structured && tags.length
        ? tags.map(function (t) {
          var hl = highlightTag && t.text === highlightTag
          return '<span class="dw-tag" data-tone="' + t.tone + '" data-highlight="' + (hl ? 'true' : 'false') + '">'
            + esc(t.text) + '<span class="dw-tag-tone">' + esc(toneLabel(t.tone)) + '</span></span>'
        }).join('')
        : '')
      + '</div>'
    var locate = highlightTag ? '<p class="dw-empty" data-locator="true">已定位标签：<b>' + esc(highlightTag) + '</b></p>' : ''

    var accRows = (task.acceptance || []).map(function (a) {
      var ok = a.state === 'evidence_present'
      return '<div class="dw-acc-row"><span class="dw-acc-ic" data-state="' + (ok ? 'present' : 'insufficient') + '" aria-hidden="true">' + icon(ok ? 'check' : 'bang') + '</span><div>'
        + '<p class="dw-acc-text">' + esc(a.text) + '</p>'
        + '<p class="dw-acc-evidence" data-empty="' + (a.evidence ? 'false' : 'true') + '">' + (a.evidence ? 'evidence：' + esc(a.evidence) : '没有 evidence（state=insufficient）') + '</p>'
        + '</div></div>'
    }).join('')

    return '<div class="drawer-scrim" data-act="close-drawer"></div>'
      + '<aside class="drawer" role="dialog" aria-modal="true" aria-label="' + esc('任务详情（原型）：' + task.title) + '">'
      + '<header class="dw-head"><div class="dw-head-top"><span class="dw-status">待验收</span><span class="dw-id">' + esc(task.id) + '</span>'
      + '<button type="button" class="dw-close" data-act="close-drawer" aria-label="关闭详情">×</button></div>'
      + '<h2>' + esc(task.title) + '</h2>'
      + '<p class="dw-meta">' + esc(task.workspace.name + ' · ' + task.requirement + ' · 第 ' + task.round + ' 轮 · ' + fmtTime(task.updatedAt)) + '</p></header>'
      + '<div class="dw-body">'
      + (synthetic ? '<p class="dw-note">合成边界样例：' + esc(task.note || '') + '</p>' : '')
      + '<section class="dw-sec"><div class="dw-sec-title">结论 <span>commander_task_report · ' + (task.reportOutcome || '尚无 outcome') + '</span></div>'
      + locate + verdictRow + summary
      + '<div class="dw-kv"><span>报告：<b>' + (task.reportSummary ? task.reportSummary.length + ' 字' : '—') + '</b></span>'
      + '<span>材料：<b>' + (task.materialsCount || 0) + ' 项</b></span>'
      + '<span>验收：<b>' + (task.acceptanceCount - (task.evidenceInsufficientCount || 0)) + '/' + task.acceptanceCount + ' 有证据</b></span>'
      + '<span>历史轮次：<b>' + (task.acceptanceHistoryRounds || 0) + '</b></span></div></section>'
      + '<section class="dw-sec"><div class="dw-sec-title">验收项 <span>' + (task.acceptance || []).length + ' 条 · 当前轮</span></div>'
      + (accRows || '<p class="dw-empty">当前轮暂无验收项。</p>') + '</section>'
      + '<section class="dw-sec"><div class="dw-sec-title">材料 <span>' + (task.materialsCount || 0) + ' 项 · 报告级</span></div>'
      + '<p class="dw-empty">原型不展开材料清单；真实详情里是「依据与材料」区。</p></section>'
      + '</div>'
      + '<footer class="dw-foot">原型示意：这是真实任务详情抽屉的结论区位置；不提供验收 / 退回 / 状态修改操作。</footer>'
      + '</aside>'
  }

  function openDrawer(taskId, highlightTag) {
    var task = taskById[taskId]
    if (!task) return
    hideTip()
    lastFocus = document.activeElement
    var root = $('#drawer-root')
    root.innerHTML = drawerHtml(task, highlightTag || null)
    var closeBtn = $('.dw-close', root)
    if (closeBtn) closeBtn.focus({ preventScroll: true })
    var hl = root.querySelector('.dw-tag[data-highlight="true"]')
    if (hl) hl.scrollIntoView({ block: 'nearest' })
  }

  function closeDrawer() {
    var root = $('#drawer-root')
    if (root.innerHTML === '') return
    root.innerHTML = ''
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus({ preventScroll: true }) } catch (e) { /* noop */ }
    }
    lastFocus = null
  }

  /* ------------------------------------------------------------------- toast */

  var toastTimer = null
  function showToast(text) {
    var el = $('#toast')
    el.textContent = text
    el.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { el.hidden = true }, 2000)
  }

  /* ------------------------------------------------------------------- render */

  function render() {
    hideTip()
    syncChrome()
    renderLanes()
    syncUrl()
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { window.__protoReady = true })
    })
  }

  /* ------------------------------------------------------------------ events */

  document.addEventListener('click', function (event) {
    var t = event.target

    var ctrl = t.closest ? t.closest('[data-control]') : null
    if (ctrl) {
      var c = ctrl.dataset.control
      var val = ctrl.dataset.value
      if (c === 'theme') state.theme = val
      else if (c === 'viewport') state.viewport = val
      else if (c === 'width') state.width = Number(val)
      closeDrawer()
      render()
      return
    }

    // drawer internals first
    if (t.closest && t.closest('.drawer')) {
      if (t.closest('[data-act="close-drawer"]')) closeDrawer()
      return
    }
    if (t.closest && t.closest('[data-act="close-drawer"]')) { closeDrawer(); return }

    var actEl = t.closest ? t.closest('[data-act]') : null
    if (actEl && !actEl.closest('#drawer-root')) {
      var act = actEl.dataset.act
      if (act === 'tag' || act === 'verdict') {
        event.stopPropagation()
        var card2 = actEl.closest('.tc-card')
        if (card2) openDrawer(card2.getAttribute('data-task'), act === 'tag' ? actEl.dataset.tag : null)
        return
      }
      if (act === 'title') {
        event.stopPropagation()
        var card3 = actEl.closest('.tc-card')
        showToast('已复制任务引用（原型）：' + (card3 ? card3.getAttribute('data-task') : ''))
        return
      }
      if (act === 'filter') {
        event.stopPropagation()
        showToast('原型不执行筛选；这是现有卡片字段的点击语义')
        return
      }
      if (act === 'fake') {
        event.stopPropagation()
        showToast(actEl.dataset.fake || '原型不执行该操作')
        return
      }
    }

    var cardEl = t.closest ? t.closest('.tc-card') : null
    if (cardEl) {
      if (cardEl.getAttribute('data-kind') === 'review') openDrawer(cardEl.getAttribute('data-task'), null)
      else showToast('背景卡：不属于待验收，原型不展开')
      return
    }
  })

  // 键盘：Esc 关抽屉；卡片聚焦时 Enter/Space 打开详情（卡片内按钮自行处理）。
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if ($('#drawer-root').innerHTML !== '') closeDrawer()
      return
    }
    if ((event.key === 'Enter' || event.key === ' ') && event.target && event.target.classList && event.target.classList.contains('tc-card')) {
      event.preventDefault()
      if (event.target.getAttribute('data-kind') === 'review') openDrawer(event.target.getAttribute('data-task'), null)
      else showToast('背景卡：不属于待验收，原型不展开')
    }
  })

  // tooltip：hover / 键盘 focus 关键词或角标徽章
  document.addEventListener('pointerover', function (event) {
    var target = event.target.closest ? event.target.closest('[data-tip]') : null
    if (!target) return
    if (event.relatedTarget && target.contains(event.relatedTarget)) return
    showTip(target)
  })
  document.addEventListener('pointerout', function (event) {
    var target = event.target.closest ? event.target.closest('[data-tip]') : null
    if (!target) return
    if (event.relatedTarget && target.contains(event.relatedTarget)) return
    if (tipTarget === target) hideTip()
  })
  document.addEventListener('focusin', function (event) {
    var target = event.target.closest ? event.target.closest('[data-tip]') : null
    if (target) showTip(target)
  })
  document.addEventListener('focusout', function () {
    if (tipTarget) hideTip()
  })

  var modeSelect = $('#mode-select')
  modeSelect.addEventListener('change', function () {
    state.mode = modeSelect.value
    closeDrawer()
    render()
  })
  $('#boundary-toggle').addEventListener('click', function () {
    state.boundary = !state.boundary
    closeDrawer()
    render()
  })

  var resizeTimer = null
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(function () { hideTip() }, 80)
  })

  render()
})()
