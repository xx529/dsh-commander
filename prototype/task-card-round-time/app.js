/* 待验收卡「最后一轮起止 + 时长」原型（只读、独立于生产）。
 * 与生产同构的短格式函数：formatRoundDuration / formatRoundWindow / formatBoardTime。 */
(function () {
  var params = new URLSearchParams(location.search)
  var width = Number(params.get('w')) || 252
  if ([252, 220, 196, 164].indexOf(width) < 0) width = 252
  document.documentElement.style.setProperty('--col-w', width + 'px')
  document.getElementById('topmeta').textContent = '卡宽 ' + width + 'px · 本地时区 · 2026-12-25'

  function clockOf(at) {
    if (at === undefined || at === null || !isFinite(at) || at <= 0) return undefined
    var d = new Date(at)
    var mm = String(d.getMonth() + 1).padStart(2, '0')
    var dd = String(d.getDate()).padStart(2, '0')
    var hh = String(d.getHours()).padStart(2, '0')
    var mi = String(d.getMinutes()).padStart(2, '0')
    return { day: mm + '/' + dd, time: hh + ':' + mi, key: d.getFullYear() + '-' + mm + '-' + dd }
  }
  function formatRoundDuration(ms) {
    var total = isFinite(ms) ? Math.max(0, ms) : 0
    var totalMinutes = Math.floor(total / 60000)
    if (totalMinutes < 1) return '<1m'
    var hours = Math.floor(totalMinutes / 60)
    var minutes = totalMinutes % 60
    if (hours === 0) return totalMinutes + 'm'
    return minutes === 0 ? hours + 'h' : hours + 'h ' + minutes + 'm'
  }
  function formatRoundWindow(startedAt, endedAt) {
    var start = clockOf(startedAt)
    var end = clockOf(endedAt)
    if (!start && !end) return ''
    if (!start) return end.day + ' ' + end.time
    if (!end) return start.day + ' ' + start.time
    var endText = end.key === start.key ? end.time : end.day + ' ' + end.time
    return start.day + ' ' + start.time + ' → ' + endText + ' · ' + formatRoundDuration(endedAt - startedAt)
  }
  function formatBoardTime(at) {
    if (at === undefined || !isFinite(at) || at <= 0) return ''
    try { return new Date(at).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) } catch (e) { return '' }
  }
  function at(month, day, hour, minute) { return new Date(2026, month - 1, day, hour, minute, 0, 0).getTime() }

  var CASES = [
    { id: 'same-24', label: '同日 · 24 分钟', startedAt: at(12, 25, 10, 20), endedAt: at(12, 25, 10, 44), cap: '能力 (3/5)', title: '验证 companion-life-ui 整合千问实时语音的可行性' },
    { id: 'same-6', label: '同日 · 6 分钟', startedAt: at(12, 25, 10, 30), endedAt: at(12, 25, 10, 36), cap: '能力 (3/5)', title: '核实 dsh-commander 重启后新版本已生效' },
    { id: 'cross-day', label: '跨天 · 20 分钟', startedAt: at(12, 24, 23, 50), endedAt: at(12, 25, 0, 10), cap: '能力 (3/5)', title: '跨天验收：从 12/24 到 12/25' },
    { id: 'hours', label: '1 小时 40 分钟', startedAt: at(12, 25, 8, 0), endedAt: at(12, 25, 9, 40), cap: '能力 (3/5)', title: '长轮次：小时 + 分钟' },
    { id: 'exact-hour', label: '整 1 小时', startedAt: at(12, 25, 8, 0), endedAt: at(12, 25, 9, 0), cap: '能力 (3/5)', title: '整小时：省略 0m' },
    { id: 'subminute', label: '刚结束（<1 分钟）', startedAt: at(12, 25, 10, 36), endedAt: at(12, 25, 10, 36, 0) + 42000, cap: '能力 (3/5)', title: '刚结束：42 秒 → <1m' },
    { id: 'missing-end', label: '缺结束时间', startedAt: at(12, 25, 10, 30), endedAt: undefined, cap: '能力 (3/5)', title: '结束时间缺失：只显示开始时间' },
    { id: 'legacy', label: '旧记录无轮次字段', startedAt: undefined, endedAt: undefined, fallbackAt: at(12, 24, 19, 28), cap: '能力 (3/5)', title: '旧记录：回退旧版单时间（不变）' },
  ]

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] }) }
  // 轮次时间拆成两段非断行文本（开始 → / 结束 · 时长），优先在箭头后换行，避免把「· 20m」孤零零丢到下一行。
  function whenHtml(text, hasRound) {
    var attr = ' class="dshc-board-card-when" data-round-time="' + (hasRound ? 'true' : 'false') + '"'
    var i = hasRound ? text.indexOf(' → ') : -1
    if (i < 0) return '<span' + attr + '>' + esc(text) + '</span>'
    return '<span' + attr + '><span class="dshc-board-card-when-part">' + esc(text.slice(0, i + 2)) + '</span> <span class="dshc-board-card-when-part">' + esc(text.slice(i + 3)) + '</span></span>'
  }
  var html = ''
  CASES.forEach(function (c) {
    var range = formatRoundWindow(c.startedAt, c.endedAt)
    var text = range || formatBoardTime(c.fallbackAt)
    var hasRound = range !== ''
    var displayStart = c.startedAt === undefined ? '' : String(c.startedAt)
    var displayEnd = c.endedAt === undefined ? '' : String(c.endedAt)
    html += '<div class="case-label">' + esc(c.label) + '</div>'
    html += '<article class="dshc-board-card" data-case="' + c.id + '" data-round-time="' + (hasRound ? 'true' : 'false') + '"'
      + ' data-start="' + esc(displayStart) + '" data-end="' + esc(displayEnd) + '" data-fallback="' + esc(c.fallbackAt === undefined ? '' : String(c.fallbackAt)) + '">'
      + '<div class="dshc-board-card-top"><h2 class="dshc-board-card-title">' + esc(c.title) + '</h2><span class="dshc-concl-verdict">5/5</span></div>'
      + '<div class="dshc-board-card-meta"><span>第 3 轮</span><span class="sep">·</span><span>dsh-commander</span></div>'
      + '<div class="dshc-concl-kw"><span class="dshc-concl-kw-chip"><span class="dshc-concl-kw-dot"></span><span class="dshc-concl-kw-text">v0.5.3 已发布并安装</span></span><span class="dshc-concl-kw-chip"><span class="dshc-concl-kw-dot"></span><span class="dshc-concl-kw-text">待硬刷新后生效</span></span></div>'
      + '<div class="dshc-board-card-foot" data-round-time="' + (hasRound ? 'true' : 'false') + '"><span class="dshc-board-card-run-group">' + whenHtml(text, hasRound) + '</span>'
      + '<span class="dshc-board-card-cap">' + esc(c.cap) + '</span></div>'
      + '</article>'
  })
  document.getElementById('board').innerHTML = html
  document.getElementById('count').textContent = String(CASES.length)
  window.__protoReady = true
})()
