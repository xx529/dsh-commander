/* dsh-commander · 悬停气泡六列任务计数 · 原型交互
 * 假数据、纯前端；点数字 → 壳内任务面板（模拟 Tauri panel 窗口的 board 模式）。 */
(function () {
  'use strict'

  var COLUMNS = [
    { id: 'proposed', label: '待派发', color: 'var(--c-proposed)' },
    { id: 'queued', label: '待运行', color: 'var(--c-queued)' },
    { id: 'running', label: '运行中', color: 'var(--c-running)' },
    { id: 'blocked', label: '受阻', color: 'var(--c-blocked)' },
    { id: 'review', label: '待验收', color: 'var(--c-review)' },
    { id: 'done', label: '已验收', color: 'var(--c-done)' }
  ]

  var DATA = {
    default: { proposed: 1, queued: 2, running: 3, blocked: 0, review: 1, done: 2 },
    empty: { proposed: 0, queued: 0, running: 0, blocked: 0, review: 0, done: 0 },
    many: { proposed: 12, queued: 8, running: 5, blocked: 3, review: 7, done: 21 }
  }

  var TASKS = {
    proposed: ['梳理新需求：批量导出', '补充工作区白名单', '确认验收口径'],
    queued: ['接入支付回调', '补会话标题快照', '导出 CSV 模板'],
    running: ['重构登录重试链路', '看板列宽持久化', '修复浮球焦点环'],
    blocked: ['等待网关灰度', '缺产品确认稿', '依赖第三方 SDK'],
    review: ['审阅错误码映射', '验收截图补充', '确认埋点字段'],
    done: ['启动装配收口', 'SSE 心跳看门狗', '侧栏入口图标']
  }

  var params = new URLSearchParams(location.search)
  var state = {
    theme: params.get('theme') === 'light' ? 'light' : 'dark',
    view: ['idle', 'hover', 'panel'].indexOf(params.get('state')) >= 0 ? params.get('state') : 'hover',
    column: COLUMNS.some(function (c) { return c.id === params.get('column') }) ? params.get('column') : 'running',
    data: DATA[params.get('data')] !== undefined ? params.get('data') : 'default',
    ui: params.get('ui') !== '0',
    expanded: true,
    active: null,
    timer: null
  }

  function counts() { return DATA[state.data] }
  function total() { return COLUMNS.reduce(function (sum, c) { return sum + counts()[c.id] }, 0) }
  function visible() { return COLUMNS.filter(function (c) { return counts()[c.id] > 0 }) }
  function column(id) { return COLUMNS.find(function (c) { return c.id === id }) }

  function q(sel, root) { return (root || document).querySelector(sel) }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)) }

  function apply() {
    document.body.dataset.theme = state.theme
    document.body.dataset.state = state.view
    document.body.dataset.ui = state.ui ? '1' : '0'
    var bubble = q('.bubble')
    if (bubble) {
      bubble.dataset.expanded = state.expanded ? 'true' : 'false'
      bubble.dataset.empty = visible().length === 0 ? 'true' : 'false'
    }
    var focus = column(state.column)
    var locate = q('.panel-locate')
    if (locate && focus) locate.innerHTML = '<i></i>已定位 · ' + focus.label + ' ' + counts()[focus.id]
    syncControls()
  }

  function syncControls() {
    qa('.proto-ui [data-set-theme]').forEach(function (b) { b.classList.toggle('is-on', b.dataset.setTheme === state.theme) })
    qa('.proto-ui [data-set-state]').forEach(function (b) { b.classList.toggle('is-on', b.dataset.setState === state.view) })
    qa('.proto-ui [data-set-data]').forEach(function (b) { b.classList.toggle('is-on', b.dataset.setData === state.data) })
  }

  function pushParams() {
    var next = new URLSearchParams(location.search)
    next.set('theme', state.theme)
    next.set('state', state.view)
    next.set('column', state.column)
    next.set('data', state.data)
    if (!state.ui) next.set('ui', '0'); else next.delete('ui')
    history.replaceState(null, '', location.pathname + '?' + next.toString())
  }

  function setHead(id) {
    var head = q('.cap-head')
    if (!head) return
    var name = head.querySelector('span')
    var num = head.querySelector('b')
    if (id) {
      var c = column(id)
      name.textContent = c.label
      num.textContent = counts()[id]
    } else {
      name.textContent = '任务'
      num.textContent = total()
    }
    var specFocus = q('.spec-focus')
    if (specFocus) {
      specFocus.textContent = id ? column(id).label + ' ' + counts()[id] : '点数字开壳内看板'
    }
  }

  function renderStats(variant) {
    var slot = q('.stats-slot')
    if (!slot) return
    slot.innerHTML = ''
    if (visible().length === 0) return

    if (variant === 'a') {
      var wrap = document.createElement('div')
      wrap.className = 'stats-a'
      wrap.innerHTML = '<div class="cap-head"><span>任务</span><b>' + total() + '</b></div><div class="caps"></div>'
      var caps = wrap.querySelector('.caps')
      visible().forEach(function (c) {
        var b = document.createElement('button')
        b.type = 'button'
        b.className = 'cap'
        b.dataset.col = c.id
        b.style.setProperty('--c', c.color)
        b.title = c.label + ' ' + counts()[c.id]
        b.setAttribute('aria-label', c.label + ' ' + counts()[c.id])
        b.innerHTML = '<b>' + counts()[c.id] + '</b>'
        caps.appendChild(b)
      })
      slot.appendChild(wrap)
      qa('.cap', wrap).forEach(function (b) {
        b.addEventListener('mouseenter', function () { setHead(b.dataset.col) })
        b.addEventListener('mouseleave', function () { setHead(null) })
        b.addEventListener('click', function () { pick(b.dataset.col, b) })
      })
    }

    if (variant === 'b') {
      var wrapB = document.createElement('div')
      wrapB.className = 'stats-b'
      wrapB.innerHTML =
        '<div class="spec-head"><span class="left"><span class="spec-name">任务</span><span class="spec-focus">点数字开壳内看板</span></span><span class="spec-total">' + total() + '</span></div>' +
        '<div class="spectrum" role="group" aria-label="六列任务分布"></div>'
      var rail = wrapB.querySelector('.spectrum')
      var sum = total()
      visible().forEach(function (c) {
        var pct = counts()[c.id] / sum
        var b = document.createElement('button')
        b.type = 'button'
        b.className = 'seg'
        b.dataset.col = c.id
        b.style.setProperty('--c', c.color)
        b.style.flexGrow = String(Math.max(pct * 100, 3))
        b.dataset.tiny = pct < 0.075 ? 'true' : 'false'
        b.dataset.tone = ['running', 'review', 'done'].indexOf(c.id) >= 0 ? 'dark' : 'light'
        b.title = c.label + ' ' + counts()[c.id]
        b.setAttribute('aria-label', c.label + ' ' + counts()[c.id])
        b.innerHTML = '<span class="seg-num">' + counts()[c.id] + '</span>'
        b.addEventListener('mouseenter', function () { setHead(b.dataset.col) })
        b.addEventListener('mouseleave', function () { setHead(null) })
        b.addEventListener('click', function () { pick(b.dataset.col, b) })
        rail.appendChild(b)
      })
      slot.appendChild(wrapB)
    }

    if (variant === 'c') {
      var wrapC = document.createElement('div')
      wrapC.className = 'stats-c'
      var mini = ''
      var totalC = total()
      visible().forEach(function (c) {
        mini += '<i style="--c:' + c.color + ';flex:' + counts()[c.id] + '"></i>'
      })
      wrapC.innerHTML =
        '<button type="button" class="dock-toggle" aria-expanded="' + (state.expanded ? 'true' : 'false') + '">' +
          '<span class="dock-title">任务</span><b>' + totalC + '</b>' +
          '<span class="mini" aria-hidden="true">' + mini + '</span>' +
          '<svg class="chev" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>' +
        '<div class="dock-grid"></div>'
      var grid = wrapC.querySelector('.dock-grid')
      COLUMNS.filter(function (c) { return counts()[c.id] > 0 }).forEach(function (c) {
        var b = document.createElement('button')
        b.type = 'button'
        b.className = 'dock-tile'
        b.dataset.col = c.id
        b.style.setProperty('--c', c.color)
        b.title = c.label + ' ' + counts()[c.id]
        b.setAttribute('aria-label', c.label + ' ' + counts()[c.id])
        b.innerHTML = '<i class="dot" aria-hidden="true"></i><span class="name">' + c.label + '</span><b>' + counts()[c.id] + '</b>'
        b.addEventListener('click', function () { pick(c.id, b) })
        grid.appendChild(b)
      })
      wrapC.querySelector('.dock-toggle').addEventListener('click', function () {
        state.expanded = !state.expanded
        if (state.view === 'idle') state.view = 'hover'
        apply()
        pushParams()
      })
      slot.appendChild(wrapC)
    }
  }

  function renderBoard() {
    var board = q('.board')
    if (!board) return
    board.innerHTML = ''
    COLUMNS.forEach(function (c) {
      var n = counts()[c.id]
      var col = document.createElement('section')
      col.className = 'col'
      col.dataset.col = c.id
      col.style.setProperty('--c', c.color)
      var html = '<header class="col-head"><span class="name"><i></i>' + c.label + '</span><span class="num">' + n + '</span></header><div class="col-body">'
      if (n === 0) {
        html += '<div class="col-empty">暂无任务</div>'
      } else {
        var list = TASKS[c.id] || []
        for (var i = 0; i < Math.min(n, 3); i += 1) {
          html += '<article class="card' + (i > 0 ? ' is-dim' : '') + '"><b>' + (list[i % list.length] || c.label + '任务 ' + (i + 1)) + '</b><span>' + (i === 0 ? 'HtDot · 第 ' + (i + 1) + ' 轮' : '指挥官 · 待处理') + '</span></article>'
        }
        if (n > 3) html += '<div class="col-empty">还有 ' + (n - 3) + ' 项…</div>'
      }
      html += '</div>'
      col.innerHTML = html
      board.appendChild(col)
    })
    var focus = q('.col[data-col="' + state.column + '"]')
    if (focus) {
      focus.classList.add('is-focus')
      var body = q('.col-body', focus)
      if (body) body.scrollTop = 0
    }
  }

  function pick(id, node) {
    if (!node || node.classList.contains('is-loading')) return
    state.active = id
    state.column = id
    qa('.cap,.seg,.dock-tile').forEach(function (n) { n.classList.remove('is-active') })
    node.classList.add('is-active', 'is-loading')
    if (state.timer) clearTimeout(state.timer)
    state.timer = setTimeout(function () {
      node.classList.remove('is-loading')
      openPanel(id)
    }, 320)
  }

  function openPanel(id) {
    state.column = id
    state.view = 'panel'
    apply()
    renderBoard()
    pushParams()
    var focus = q('.col[data-col="' + id + '"]')
    if (focus && typeof focus.scrollIntoView === 'function') {
      focus.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
    var c = column(id)
    toast('已打开壳内任务面板 · ' + c.label + ' ' + counts()[id])
    var close = q('.panel-close')
    if (close) close.focus({ preventScroll: true })
  }

  function closePanel() {
    state.view = 'hover'
    state.active = null
    qa('.cap,.seg,.dock-tile').forEach(function (n) { n.classList.remove('is-active') })
    apply()
    pushParams()
  }

  function toast(text) {
    var el = q('.toast')
    if (!el) return
    el.textContent = text
    el.classList.add('is-on')
    clearTimeout(el.__t)
    el.__t = setTimeout(function () { el.classList.remove('is-on') }, 2200)
  }

  function showBubble() {
    if (state.view === 'panel') return
    state.view = 'hover'
    apply()
    pushParams()
  }
  function hideBubble() {
    if (state.view === 'panel') return
    state.view = 'idle'
    apply()
    pushParams()
  }

  function bind() {
    var ball = q('.ball')
    if (ball) {
      ball.addEventListener('click', function () {
        if (state.view === 'idle') showBubble(); else hideBubble()
      })
      ball.addEventListener('mouseenter', function () {
        if (state.view === 'idle' && state.ui) showBubble()
      })
    }
    var close = q('.panel-close')
    if (close) close.addEventListener('click', closePanel)
    var send = q('.quick .send')
    var input = q('.quick input')
    function submit() {
      var value = (input && input.value || '').trim()
      if (!value) return
      input.value = ''
      toast('已发送（原型）：' + value)
    }
    if (send) send.addEventListener('click', submit)
    if (input) input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit() }
    })
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (state.view === 'panel') closePanel()
        else if (state.view === 'hover') hideBubble()
      }
    })

    qa('.proto-ui [data-set-theme]').forEach(function (b) {
      b.addEventListener('click', function () { state.theme = b.dataset.setTheme; apply(); pushParams() })
    })
    qa('.proto-ui [data-set-state]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.view = b.dataset.setState
        if (state.view === 'panel') openPanel(state.column)
        else { apply(); pushParams() }
      })
    })
    qa('.proto-ui [data-set-data]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.data = b.dataset.setData
        renderStats(document.body.dataset.variant)
        renderBoard()
        apply()
        pushParams()
      })
    })
  }

  window.Proto = {
    init: function (variant) {
      document.body.dataset.variant = variant
      if (!q('.hint')) {
        var hint = document.createElement('div')
        hint.className = 'hint'
        hint.textContent = '原型 · 点数字 → 壳内任务面板（不是 DSH 页面）'
        document.body.appendChild(hint)
      }
      renderStats(variant)
      renderBoard()
      var focus = params.get('focus')
      setHead(focus && visible().some(function (c) { return c.id === focus }) ? focus : null)
      if (focus) {
        var node = q('[data-col="' + focus + '"]')
        if (node) node.classList.add('is-demo')
      }
      apply()
      bind()
      if (state.view === 'panel') openPanel(state.column)
    }
  }
})()
