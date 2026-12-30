/* 预览专用：模拟 hover 打开只读浮窗；不参与生产构建。 */
(function () {
  const tips = window.__PREVIEW_TIPS__ || {}
  let tooltip = null
  let activeChip = null
  let openTimer = null
  let closeTimer = null
  let preferTop = false
  const TYPE_META = {
    MCP: {
      label: 'MCP',
      svg: '<svg viewBox="-2 -2 28 28" width="12" height="12" fill="currentColor" aria-hidden="true" focusable="false"><path d="M13.85 0a4.16 4.16 0 0 0-2.95 1.217L1.456 10.66a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l9.442-9.442a2.49 2.49 0 0 1 3.541 0 2.49 2.49 0 0 1 0 3.541L8.59 12.97l-.1.1a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l.1-.098 7.03-7.034a2.49 2.49 0 0 1 3.542 0l.049.05a2.49 2.49 0 0 1 0 3.54l-8.54 8.54a1.96 1.96 0 0 0 0 2.755l1.753 1.753a.835.835 0 0 0 1.18 0 .835.835 0 0 0 0-1.18l-1.753-1.753a.266.266 0 0 1 0-.394l8.54-8.54a4.185 4.185 0 0 0 0-5.9l-.05-.05a4.16 4.16 0 0 0-2.95-1.218c-.2 0-.401.02-.6.048a4.17 4.17 0 0 0-1.17-3.552A4.16 4.16 0 0 0 13.85 0m0 3.333a.84.84 0 0 0-.59.245L6.275 10.56a4.186 4.186 0 0 0 0 5.902 4.186 4.186 0 0 0 5.902 0L19.16 9.48a.835.835 0 0 0 0-1.18.835.835 0 0 0-1.18 0l-6.985 6.984a2.49 2.49 0 0 1-3.54 0 2.49 2.49 0 0 1 0-3.54l6.983-6.985a.835.835 0 0 0 0-1.18.84.84 0 0 0-.59-.245"/></svg>',
    },
    SKILL: {
      label: 'SKILL',
      svg: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg>',
    },
    Plugin: {
      label: 'Plugin',
      svg: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    },
    unknown: {
      label: '未知',
      svg: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>',
    },
  }

  function typeIcon(kind, size = 12) {
    const meta = TYPE_META[kind] || TYPE_META.unknown
    const wrap = document.createElement('span')
    wrap.className = 'dshc-preview-tooltip-type-icon'
    wrap.dataset.kind = TYPE_META[kind] ? kind : 'unknown'
    wrap.setAttribute('role', 'img')
    wrap.setAttribute('aria-label', `类型：${meta.label}`)
    wrap.setAttribute('title', `类型：${meta.label}`)
    wrap.innerHTML = meta.svg
    const svg = wrap.querySelector('svg')
    if (svg !== null) {
      svg.setAttribute('width', String(size))
      svg.setAttribute('height', String(size))
    }
    return wrap
  }

  function clearTimers() {
    if (openTimer !== null) { window.clearTimeout(openTimer); openTimer = null }
    if (closeTimer !== null) { window.clearTimeout(closeTimer); closeTimer = null }
  }

  function hide() {
    clearTimers()
    if (activeChip !== null) activeChip.removeAttribute('data-preview-hover')
    activeChip = null
    if (tooltip !== null) {
      tooltip.remove()
      tooltip = null
    }
  }

  function make(tag, className, text) {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (text !== undefined) el.textContent = text
    return el
  }

  function position(chip) {
    if (tooltip === null) return
    const rect = chip.getBoundingClientRect()
    const width = tooltip.offsetWidth
    const height = tooltip.offsetHeight
    const margin = 12
    const gap = 8
    // 默认向下：上方会盖住卡片自己的标题；__previewPlacement('top') 用于对照上一轮的上方优先。
    let placement = preferTop ? 'top' : 'bottom'
    let top = preferTop ? rect.top - height - gap : rect.bottom + gap
    if (preferTop ? top < margin : top + height > window.innerHeight - margin) {
      placement = preferTop ? 'bottom' : 'top'
      top = preferTop ? rect.bottom + gap : rect.top - height - gap
      if (placement === 'top' && top < margin) {
        top = Math.max(margin, Math.min(window.innerHeight - height - margin, rect.top - height - gap))
        placement = top < rect.top ? 'top' : 'bottom'
      }
    }
    let left = rect.left + rect.width / 2 - width / 2
    left = Math.max(margin, Math.min(window.innerWidth - width - margin, left))
    const arrowX = Math.max(18, Math.min(width - 18, rect.left + rect.width / 2 - left))
    tooltip.dataset.placement = placement
    tooltip.style.left = `${Math.round(left)}px`
    tooltip.style.top = `${Math.round(top)}px`
    tooltip.style.setProperty('--arrow-x', `${Math.round(arrowX)}px`)
  }

  function show(taskId, kind) {
    hide()
    const card = document.querySelector(`.dshc-board-card[data-task-id="${taskId}"]`)
    const chip = card && card.querySelector(`.dshc-card-metric[data-metric="${kind}"]`)
    const data = tips[taskId] && tips[taskId][kind]
    if (!chip || !data) return false
    activeChip = chip
    chip.setAttribute('data-preview-hover', 'true')
    tooltip = make('div', 'dshc-preview-tooltip')
    tooltip.setAttribute('role', 'tooltip')
    tooltip.dataset.kind = kind

    const head = make('div', 'dshc-preview-tooltip-head')
    const sourceIcon = chip.querySelector('.dshc-card-metric-icon svg')
    if (sourceIcon !== null) {
      const iconWrap = make('span', 'dshc-preview-tooltip-icon')
      const icon = sourceIcon.cloneNode(true)
      icon.style.color = window.getComputedStyle(sourceIcon).color
      iconWrap.appendChild(icon)
      head.appendChild(iconWrap)
    }
    head.appendChild(make('span', 'dshc-preview-tooltip-title', data.title))
    if (data.capabilities) {
      const counts = new Map()
      for (const item of data.capabilities) {
        const kind = TYPE_META[item.kind] ? item.kind : 'unknown'
        counts.set(kind, (counts.get(kind) || 0) + 1)
      }
      const countWrap = make('span', 'dshc-preview-tooltip-kicker dshc-preview-tooltip-type-counts')
      for (const kind of ['MCP', 'SKILL', 'Plugin', 'unknown']) {
        const count = counts.get(kind)
        if (!count) continue
        const group = make('span', 'dshc-preview-tooltip-type-count')
        group.appendChild(typeIcon(kind, 11))
        group.appendChild(make('span', 'dshc-preview-tooltip-type-count-num', String(count)))
        countWrap.appendChild(group)
      }
      head.appendChild(countWrap)
    } else if (data.kicker) {
      head.appendChild(make('span', 'dshc-preview-tooltip-kicker', data.kicker))
    }
    tooltip.appendChild(head)
    tooltip.appendChild(make('div', 'dshc-preview-tooltip-hero', data.hero))
    tooltip.appendChild(make('div', 'dshc-preview-tooltip-rule'))
    if (data.rows) {
      for (const [label, value] of data.rows) {
        const row = make('div', 'dshc-preview-tooltip-row')
        row.appendChild(make('span', 'dshc-preview-tooltip-label', label))
        row.appendChild(make('span', 'dshc-preview-tooltip-value', value))
        tooltip.appendChild(row)
      }
    }
    if (data.tokens) {
      tooltip.appendChild(make('div', 'dshc-preview-tooltip-rule dshc-preview-tooltip-rule--list'))
      const list = make('div', 'dshc-preview-tooltip-token-list')
      for (const item of data.tokens) {
        const row = make('div', 'dshc-preview-tooltip-token-row')
        row.appendChild(make('span', 'dshc-preview-tooltip-token-name', item.name))
        row.appendChild(make('span', 'dshc-preview-tooltip-token-value', item.value))
        list.appendChild(row)
      }
      tooltip.appendChild(list)
    }
    if (data.agents) {
      tooltip.appendChild(make('div', 'dshc-preview-tooltip-rule dshc-preview-tooltip-rule--list'))
      const list = make('div', 'dshc-preview-tooltip-agent-list')
      for (const agent of data.agents) {
        const row = make('div', 'dshc-preview-tooltip-agent')
        row.dataset.tone = agent.tone || 'unknown'
        const line1 = make('div', 'dshc-preview-tooltip-agent-line')
        const dot = make('span', 'dshc-preview-tooltip-agent-dot')
        dot.dataset.tone = agent.tone || 'unknown'
        line1.appendChild(dot)
        line1.appendChild(make('span', 'dshc-preview-tooltip-agent-name', agent.name))
        if (agent.teammate && data.showTeammateBadge) line1.appendChild(make('span', 'dshc-preview-tooltip-teammate', 'teammate'))
        line1.appendChild(make('span', 'dshc-preview-tooltip-agent-status', agent.status))
        row.appendChild(line1)
        const task = make('div', 'dshc-preview-tooltip-agent-task', agent.task)
        const taskTone = agent.task.startsWith('进行中') ? 'running'
          : agent.task.startsWith('待处理') ? 'pending'
            : agent.task.startsWith('已完成') ? 'done' : 'none'
        if (taskTone !== 'none') task.dataset.tone = taskTone
        row.appendChild(task)
        if (agent.sub) row.appendChild(make('div', 'dshc-preview-tooltip-agent-sub', agent.sub))
        list.appendChild(row)
      }
      tooltip.appendChild(list)
    }
    if (data.capabilities) {
      const list = make('div', 'dshc-preview-tooltip-capability-list')
      list.setAttribute('role', 'list')
      const scopeLabels = { global: '全局', project: '项目', external: '外部' }
      for (const item of data.capabilities) {
        const row = make('div', 'dshc-preview-tooltip-capability-row')
        row.setAttribute('role', 'listitem')
        if (item.scope) {
          const scopeTag = make('span', 'dshc-preview-tooltip-cap-tag', scopeLabels[item.scope] || '未知')
          scopeTag.dataset.scope = item.scope
          row.appendChild(scopeTag)
        }
        row.appendChild(typeIcon(TYPE_META[item.kind] ? item.kind : 'unknown', 12))
        const name = make('span', 'dshc-preview-tooltip-capability-name', item.name)
        name.title = item.name
        row.appendChild(name)
        list.appendChild(row)
      }
      tooltip.appendChild(list)
    }
    tooltip.addEventListener('mouseenter', () => { if (closeTimer !== null) { window.clearTimeout(closeTimer); closeTimer = null } })
    tooltip.addEventListener('mouseleave', scheduleClose)
    document.body.appendChild(tooltip)
    position(chip)
    return true
  }

  function scheduleClose() {
    if (closeTimer !== null) window.clearTimeout(closeTimer)
    closeTimer = window.setTimeout(() => { closeTimer = null; hide() }, 120)
  }

  function openForChip(chip) {
    const card = chip.closest('.dshc-board-card')
    const taskId = card && card.dataset.taskId
    const kind = chip.dataset.metric
    if (!taskId || !kind) return
    clearTimers()
    const alreadyOpen = tooltip !== null
    openTimer = window.setTimeout(() => {
      openTimer = null
      if (!show(taskId, kind)) return
    }, alreadyOpen ? 80 : 350)
  }

  for (const chip of document.querySelectorAll('.dshc-card-metric[data-metric]')) {
    chip.addEventListener('mouseenter', () => {
      if (closeTimer !== null) { window.clearTimeout(closeTimer); closeTimer = null }
      openForChip(chip)
    })
    chip.addEventListener('mouseleave', scheduleClose)
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hide()
  })
  window.addEventListener('resize', () => { if (activeChip !== null) position(activeChip) })
  window.addEventListener('scroll', () => { if (activeChip !== null) position(activeChip) }, true)

  window.__previewShow = show
  window.__previewHide = hide
  window.__previewPlacement = mode => { preferTop = mode === 'top' }
  window.__previewRects = (taskId, kind) => {
    const card = document.querySelector(`.dshc-board-card[data-task-id="${taskId}"]`)
    const tip = document.querySelector('.dshc-preview-tooltip')
    if (!card || !tip) return null
    const c = card.getBoundingClientRect()
    const t = tip.getBoundingClientRect()
    return {
      card: { left: c.left, top: c.top, right: c.right, bottom: c.bottom, width: c.width, height: c.height },
      tooltip: { left: t.left, top: t.top, right: t.right, bottom: t.bottom, width: t.width, height: t.height },
    }
  }
})()
