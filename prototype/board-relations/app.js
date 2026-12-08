/*
 * 任务卡多关系视觉 · 原型逻辑
 *
 * 三套载体共用同一份关系注册表与同一份假数据：
 *   A 关系轨  —— 右缘分段竖轨 + 悬停清单
 *   B 关系行  —— 底部图标/计数行 + 卡内关系页
 *   C 关系封印 —— 标题右小封印 + 右侧关系检视栏
 *
 * 原型边界：不接 store/SSE、不发请求、不写 localStorage；刷新即还原。
 */
(() => {
  'use strict'

  /* ================================================================ 关系注册表 */

  const REL_DEFS = {
    dependency: {
      id: 'dependency', label: '先后依赖', short: '依赖', icon: 'link',
      colorVar: '--rel-dependency', kind: 'edge', order: 0,
      detailLabel: '前置 / 下游',
    },
    session: {
      id: 'session', label: '共享会话', short: '会话', icon: 'session',
      colorVar: '--rel-session', kind: 'hyperedge', order: 1,
      detailLabel: '同会话的卡',
    },
    goal: {
      id: 'goal', label: '同目标', short: '目标', icon: 'goal',
      colorVar: '--rel-goal', kind: 'hyperedge', order: 2,
      detailLabel: '同目标的卡',
    },
    batch: {
      id: 'batch', label: '同批次', short: '批次', icon: 'batch',
      colorVar: '--rel-batch', kind: 'hyperedge', order: 3,
      detailLabel: '同批次的卡',
    },
  }

  const ICON_PATHS = {
    link: '<circle cx="3" cy="3" r="1.45"/><circle cx="9" cy="9" r="1.45"/><path d="M4.1 4.1 7.9 7.9"/><path d="M9.6 2.4a1.9 1.9 0 0 1 0 2.7l-1 1"/><path d="M2.4 9.6a1.9 1.9 0 0 0 0-2.7l1-1"/>',
    session: '<path d="M2.4 2.7h7.2v5.1H6.3L3.7 9.8V7.8H2.4z"/><path d="M4.2 4.8h3.6M4.2 6.4h2.4"/>',
    goal: '<circle cx="6" cy="6" r="3.9"/><circle cx="6" cy="6" r="1.3"/><path d="M6 .9v1.6M6 9.5v1.6M.9 6h1.6M9.5 6h1.6"/>',
    batch: '<path d="M6 1.8 10.4 4 6 6.2 1.6 4z"/><path d="M1.6 6.3 6 8.5l4.4-2.2"/><path d="M1.6 8.6 6 10.8l4.4-2.2"/>',
    search: '<circle cx="5.2" cy="5.2" r="3.3"/><path d="m7.7 7.7 2.6 2.6"/>',
  }

  function icon(name, size = 12) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] ?? ''}</svg>`
  }

  /* ================================================================ 数据 */

  const WORKSPACE_TONE = {
    指挥官: 0,
    DSH壳: 2,
    文档: 1,
    原型: 3,
    测试: 5,
  }

  const WS_LABEL = { 'DSH壳': 'DSH 壳' }

  const STATUS_LABEL = {
    proposed: '待派发',
    running: '运行中',
    blocked: '受阻',
    review: '待验收',
    done: '已验收',
  }

  const PRIORITY_LABEL = { low: '低', normal: '普通', high: '高', urgent: '紧急' }

  const BADGE_LABEL = { unread: '未读', pending: '待确认', continue: '继续' }

  const SESSION_NAME = {
    'S-77': '看板关系重构',
    'S-88': '会话共享口径',
    'S-91': '关系图例走查',
    'S-95': '100 卡噪声压测',
  }

  const GOAL_NAME = {
    'G-3': '看板 0.3 · 关系表达',
    'G-4': '看板 0.3 · 扩展规则',
  }

  const BATCH_NAME = { 'B-2': '12-07 关系批次' }

  /** 24 张手工数据：覆盖单/双/三关系、跨列依赖、共享会话与同目标超边。 */
  const CURATED = [
    { id: 'T-101', title: '梳理看板关系规范', status: 'proposed', ws: '指挥官', priority: 'high', round: 1, deps: [], session: null, goal: null, time: '09:12', duration: '18m', steps: 4, cap: '0.84', badges: ['pending'] },
    { id: 'T-102', title: '关系数据模型对齐', status: 'proposed', ws: '指挥官', priority: 'normal', round: 1, deps: ['T-101'], session: 'S-77', goal: null, time: '09:18', duration: '12m', steps: 3, cap: '0.79' },
    { id: 'T-108', title: '关系类型扩展规则', status: 'proposed', ws: '文档', priority: 'high', round: 1, deps: [], session: null, goal: 'G-3', time: '09:50', duration: '20m', steps: 5, cap: '0.86' },
    { id: 'T-109', title: '关系图例与可访问性', status: 'proposed', ws: '测试', priority: 'low', round: 1, deps: [], session: 'S-91', goal: null, time: '09:52', duration: '8m', steps: 2, cap: '0.70', badges: ['pending'] },
    { id: 'T-117', title: '回收站关系兜底', status: 'proposed', ws: '指挥官', priority: 'normal', round: 1, deps: ['T-124'], session: null, goal: null, time: '10:24', duration: '6m', steps: 2, cap: '0.74' },

    { id: 'T-103', title: '卡片关系标记组件', status: 'running', ws: 'DSH壳', priority: 'high', round: 1, deps: ['T-101'], session: null, goal: null, time: '09:26', duration: '24m', steps: 6, cap: '0.88', badges: ['continue'] },
    { id: 'T-104', title: '多关系视觉走查', status: 'running', ws: '原型', priority: 'urgent', round: 1, deps: ['T-102', 'T-103'], session: 'S-77', goal: 'G-3', time: '09:31', duration: '38m', steps: 9, cap: '0.93' },
    { id: 'T-106', title: '关系索引缓存', status: 'running', ws: 'DSH壳', priority: 'normal', round: 1, deps: ['T-105'], session: 'S-77', goal: null, time: '09:40', duration: '15m', steps: 4, cap: '0.81' },
    { id: 'T-110', title: '整组高亮回归', status: 'running', ws: '原型', priority: 'normal', round: 1, deps: ['T-107'], session: null, goal: null, time: '09:58', duration: '11m', steps: 3, cap: '0.76' },
    { id: 'T-111', title: '看板筛选与关系索引', status: 'running', ws: '测试', priority: 'low', round: 1, deps: [], session: 'S-91', goal: null, time: '10:02', duration: '7m', steps: 2, cap: '0.72' },
    { id: 'T-113', title: '图例键盘可达', status: 'running', ws: 'DSH壳', priority: 'normal', round: 1, deps: [], session: 'S-95', goal: 'G-4', time: '10:09', duration: '16m', steps: 4, cap: '0.83' },

    { id: 'T-105', title: '任务状态机契约', status: 'blocked', ws: '文档', priority: 'high', round: 2, deps: [], session: null, goal: null, time: '08:47', duration: '6m', steps: 2, cap: '0.62', block: '等待状态机契约评审' },
    { id: 'T-107', title: '依赖整组高亮回归', status: 'blocked', ws: '原型', priority: 'normal', round: 1, deps: [], session: null, goal: null, time: '09:44', duration: '9m', steps: 2, cap: '0.58', block: '依赖覆盖层联动未确认' },
    { id: 'T-112', title: '动效期间关系载体跟随', status: 'blocked', ws: '原型', priority: 'normal', round: 1, deps: [], session: null, goal: 'G-4', time: '10:05', duration: '13m', steps: 3, cap: '0.55', block: '动效层与关系层冲突' },
    { id: 'T-114', title: '会话共享口径确认', status: 'blocked', ws: '测试', priority: 'high', round: 1, deps: [], session: 'S-88', goal: 'G-4', time: '10:12', duration: '5m', steps: 1, cap: '0.49', block: '会话共享口径待确认' },
    { id: 'T-118', title: '关系类型注册表导出', status: 'blocked', ws: 'DSH壳', priority: 'low', round: 1, deps: ['T-123'], session: null, goal: null, time: '10:28', duration: '4m', steps: 1, cap: '0.52' },

    { id: 'T-115', title: '多关系视觉验收', status: 'review', ws: '文档', priority: 'high', round: 1, deps: [], session: null, goal: 'G-3', time: '10:16', duration: '14m', steps: 4, cap: '0.90', badges: ['unread'] },
    { id: 'T-116', title: '扩展规则文档', status: 'review', ws: '文档', priority: 'normal', round: 1, deps: [], session: null, goal: 'G-4', time: '10:20', duration: '10m', steps: 3, cap: '0.87', badges: ['unread'] },
    { id: 'T-119', title: '深色对比度走查', status: 'review', ws: '测试', priority: 'low', round: 1, deps: [], session: null, goal: null, time: '10:31', duration: '3m', steps: 1, cap: '0.66' },
    { id: 'T-120', title: '100 卡噪声压测', status: 'review', ws: '测试', priority: 'normal', round: 1, deps: [], session: 'S-95', goal: null, time: '10:35', duration: '9m', steps: 2, cap: '0.80' },
    { id: 'T-121', title: '关系指标埋点', status: 'review', ws: '指挥官', priority: 'low', round: 1, deps: [], session: 'S-88', goal: null, time: '10:38', duration: '5m', steps: 1, cap: '0.68' },

    { id: 'T-122', title: '旧双框样式下线', status: 'done', ws: '原型', priority: 'normal', round: 1, deps: [], session: null, goal: null, time: '10:42', duration: '12m', steps: 3, cap: '0.91' },
    { id: 'T-123', title: '关系色板定稿', status: 'done', ws: '文档', priority: 'normal', round: 1, deps: [], session: null, goal: null, time: '10:45', duration: '8m', steps: 2, cap: '0.89' },
    { id: 'T-124', title: '卡片关系说明补全', status: 'done', ws: '指挥官', priority: 'low', round: 1, deps: [], session: null, goal: null, time: '10:48', duration: '4m', steps: 1, cap: '0.78' },
  ]

  const STRESS_TITLES = [
    '关系边缓存失效', '会话组批量回填', '目标超边去重', '组高亮回归', '键盘焦点顺序',
    '关系色板对比度', '筛选后关系重建', '空关系卡兜底', '依赖线层级', '卡片移动时标记跟随',
    '关系清单溢出', '窄列关系行折叠', '深色主题复核', '关系计数口径', '超边不连线',
    '关系注册表文档', '卡片详情关系区', '批量验收关系', '回收站关系隐藏', '关系指纹稳定',
  ]

  const EXTRA_BATCH = { 'T-104': 'B-2', 'T-115': 'B-2', 'T-108': 'B-2', 'T-119': 'B-2' }

  function buildStressCards() {
    const cards = CURATED.map(card => ({ ...card }))
    const statuses = ['proposed', 'running', 'blocked', 'review', 'done']
    const workspaces = ['指挥官', 'DSH壳', '文档', '原型', '测试']
    const priorities = ['low', 'normal', 'normal', 'high', 'urgent']
    for (let i = 0; i < 96; i += 1) {
      const id = `T-${String(201 + i)}`
      const status = statuses[i % statuses.length]
      const ws = workspaces[(i * 3 + 1) % workspaces.length]
      const deps = i % 9 === 0 && i > 0 ? [`T-${String(200 + i)}`] : []
      const session = i % 4 === 0 ? `S-${String(120 + (Math.floor(i / 3) % 8))}` : null
      const goal = i % 11 === 0 ? `G-${String(20 + (i % 3))}` : null
      cards.push({
        id,
        title: `${STRESS_TITLES[i % STRESS_TITLES.length]} ${String(Math.floor(i / STRESS_TITLES.length) + 1).padStart(2, '0')}`,
        status,
        ws,
        priority: priorities[i % priorities.length],
        round: (i % 3) + 1,
        deps,
        session,
        goal,
        time: `${String(9 + Math.floor(i / 20)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`,
        duration: `${4 + (i % 38)}m`,
        steps: 1 + (i % 7),
        cap: (0.48 + ((i * 13) % 45) / 100).toFixed(2),
        badges: i % 17 === 0 ? ['unread'] : [],
        block: i % 23 === 0 ? '等待上游关系确认' : null,
      })
    }
    return cards
  }

  /* ================================================================ 索引 */

  function pushTo(map, key, value) {
    const list = map.get(key)
    if (list === undefined) map.set(key, [value])
    else list.push(value)
  }

  function makeRow(id, count, detail, relatedIds) {
    const def = REL_DEFS[id]
    return {
      id,
      label: def.label,
      short: def.short,
      icon: def.icon,
      colorVar: def.colorVar,
      kind: def.kind,
      count,
      detail,
      relatedIds: relatedIds.filter(Boolean),
    }
  }

  function buildIndex(rawCards, extra) {
    const activeIds = ['dependency', 'session', 'goal', ...(extra ? ['batch'] : [])]
    const byId = new Map(rawCards.map(card => [card.id, card]))
    const dependents = new Map()
    const sessionGroups = new Map()
    const goalGroups = new Map()
    const batchGroups = new Map()

    for (const card of rawCards) {
      for (const dep of card.deps ?? []) if (byId.has(dep)) pushTo(dependents, dep, card.id)
      if (card.session) pushTo(sessionGroups, card.session, card.id)
      if (card.goal) pushTo(goalGroups, card.goal, card.id)
      if (extra && card.batch) pushTo(batchGroups, card.batch, card.id)
    }

    const adjacency = new Map(rawCards.map(card => [card.id, new Set()]))
    const connect = (a, b) => {
      if (a === b) return
      const left = adjacency.get(a)
      const right = adjacency.get(b)
      if (left === undefined || right === undefined) return
      left.add(b)
      right.add(a)
    }
    for (const card of rawCards) {
      for (const dep of card.deps ?? []) if (byId.has(dep)) connect(card.id, dep)
    }
    for (const groups of [sessionGroups, goalGroups, batchGroups]) {
      for (const ids of groups.values()) {
        if (ids.length < 2) continue
        for (let i = 0; i < ids.length; i += 1) {
          for (let j = i + 1; j < ids.length; j += 1) connect(ids[i], ids[j])
        }
      }
    }

    const relViewByCard = new Map()
    for (const card of rawCards) {
      const rows = []
      const deps = (card.deps ?? []).filter(id => byId.has(id))
      const downstream = dependents.get(card.id) ?? []
      if (deps.length + downstream.length > 0) {
        rows.push(makeRow('dependency', deps.length + downstream.length, `前置 ${String(deps.length)} · 下游 ${String(downstream.length)}`, [...deps, ...downstream]))
      }
      if (card.session) {
        const group = sessionGroups.get(card.session) ?? []
        if (group.length >= 2) {
          rows.push(makeRow('session', group.length - 1, `${String(group.length)} 张卡共享「${SESSION_NAME[card.session] ?? card.session}」`, group.filter(id => id !== card.id)))
        }
      }
      if (card.goal) {
        const group = goalGroups.get(card.goal) ?? []
        if (group.length >= 2) {
          rows.push(makeRow('goal', group.length - 1, `与 ${String(group.length - 1)} 张卡同属「${GOAL_NAME[card.goal] ?? card.goal}」`, group.filter(id => id !== card.id)))
        }
      }
      if (extra && card.batch) {
        const group = batchGroups.get(card.batch) ?? []
        if (group.length >= 2) {
          rows.push(makeRow('batch', group.length - 1, `与 ${String(group.length - 1)} 张卡同批「${BATCH_NAME[card.batch] ?? card.batch}」`, group.filter(id => id !== card.id)))
        }
      }
      rows.sort((left, right) => REL_DEFS[left.id].order - REL_DEFS[right.id].order)
      relViewByCard.set(card.id, rows)
    }

    return { activeIds, byId, dependents, sessionGroups, goalGroups, batchGroups, adjacency, relViewByCard }
  }

  /* ================================================================ 状态 */

  const params = new URLSearchParams(location.search)
  const state = {
    variant: ['A', 'B', 'C', 'baseline'].includes(params.get('variant')) ? params.get('variant') : 'A',
    theme: params.get('theme') === 'light' ? 'light' : 'dark',
    density: params.get('density') === '120' ? '120' : 'normal',
    lab: params.get('lab') === '1',
    extra: params.get('extra') === '1',
    preset: params.get('state') ?? 'rest',
    hoverId: null,
    pinnedId: null,
    activeId: null,
    hoverTimer: 0,
    strongDim: false,
  }

  const VARIANT_NAMES = { A: '关系轨', B: '关系行', C: '封印 + 检视', baseline: '现状双框' }

  let cards = state.density === '120' ? buildStressCards() : CURATED.map(card => ({ ...card }))
  if (state.extra) {
    for (const card of cards) if (EXTRA_BATCH[card.id]) card.batch = EXTRA_BATCH[card.id]
  }
  let index = buildIndex(cards, state.extra)

  const app = document.getElementById('app')
  const screen = document.getElementById('screen')
  const dock = document.getElementById('dock')
  const pop = document.getElementById('rel-pop')
  const inspector = document.getElementById('inspector')
  const toastEl = document.getElementById('toast')

  /* ================================================================ DOM 工具 */

  function esc(value) {
    return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
  }

  function cssVar(name) { return `var(${name})` }

  function relationStyleVar(row) { return cssVar(REL_DEFS[row.id].colorVar) }

  function groupOf(taskId) {
    if (!index.adjacency.has(taskId)) return null
    const seen = new Set([taskId])
    const queue = [taskId]
    for (let head = 0; head < queue.length; head += 1) {
      const id = queue[head]
      for (const next of index.adjacency.get(id) ?? []) {
        if (seen.has(next)) continue
        seen.add(next)
        queue.push(next)
      }
    }
    return seen.size > 1 ? seen : null
  }

  function primaryColor(taskId) {
    const rows = index.relViewByCard.get(taskId) ?? []
    return rows.length > 0 ? relationStyleVar(rows[0]) : 'var(--accent)'
  }

  function relationEdgeCount() {
    let total = 0
    for (const neighbors of index.adjacency.values()) total += neighbors.size
    return total / 2
  }

  function groupBreakdown(group) {
    let depEdges = 0
    const sessions = new Set()
    const goals = new Set()
    const batches = new Set()
    for (const card of cards) {
      if (!group.has(card.id)) continue
      for (const dep of card.deps ?? []) if (group.has(dep)) depEdges += 1
      if (card.session) sessions.add(card.session)
      if (card.goal) goals.add(card.goal)
      if (state.extra && card.batch) batches.add(card.batch)
    }
    return { depEdges, sessions: [...sessions], goals: [...goals], batches: [...batches] }
  }

  function relatedTitles(row) {
    return row.relatedIds
      .map(id => index.byId.get(id)?.title)
      .filter(Boolean)
      .slice(0, 2)
  }

  /* ================================================================ 卡片 */

  function badgesMarkup(card) {
    const badges = card.badges ?? []
    if (badges.length === 0) return ''
    return `<span class="card-badges">${badges.map(tone => `<span class="badge" data-tone="${esc(tone)}">${esc(BADGE_LABEL[tone] ?? tone)}</span>`).join('')}</span>`
  }

  function spectrum(rows, direction = '90deg') {
    const step = 100 / Math.max(1, rows.length)
    return `linear-gradient(${direction}, ${rows.map((row, i) => `${relationStyleVar(row)} ${(i * step).toFixed(1)}% ${((i + 1) * step).toFixed(1)}%`).join(', ')})`
  }

  function railMarkup(rows) {
    const segs = rows.length <= 4
      ? rows.map(row => `<i class="rel-seg" style="--seg:${relationStyleVar(row)}"></i>`)
      : [
          ...rows.slice(0, 3).map(row => `<i class="rel-seg" style="--seg:${relationStyleVar(row)}"></i>`),
          `<i class="rel-seg" style="--seg:${spectrum(rows.slice(3), '180deg')}"></i>`,
        ]
    return `<span class="rel-rail" aria-hidden="true">${segs.join('')}</span>`
  }

  function relRowMarkup(rows, anchor = false) {
    const visible = rows.slice(0, 3)
    const hidden = rows.length - visible.length
    const stops = rows.map((row, i) => {
      const from = (i / rows.length) * 100
      const to = ((i + 1) / rows.length) * 100
      return `${relationStyleVar(row)} ${String(from.toFixed(1))}% ${String(to.toFixed(1))}%`
    })
    return `
      <div class="rel-row" aria-hidden="true">
        <span class="rel-row-cap">${anchor ? '本卡' : '关联'}</span>
        ${visible.map(row => `<span class="rel-token" style="--c:${relationStyleVar(row)}" title="${esc(row.label)} ${String(row.count)}">${icon(row.icon, 9)}<b>${String(row.count)}</b></span>`).join('')}
        ${hidden > 0 ? `<span class="rel-more">+${String(hidden)}</span>` : ''}
        <span class="rel-under" style="--under:linear-gradient(90deg, ${stops.join(', ')})"></span>
      </div>`
  }

  function drawerMarkup(rows, groupSize) {
    return `
      <div class="rel-drawer" aria-hidden="true">
        <div class="rel-drawer-head">关联 ${String(rows.length)} 种<span>整组 ${String(groupSize ?? '-')} 张</span></div>
        ${rows.map(row => `
          <div class="rel-drow" style="--c:${relationStyleVar(row)}">
            <span class="rel-drow-icon">${icon(row.icon, 11)}</span>
            <span class="rel-drow-name">${esc(row.short)} <b>${String(row.count)}</b></span>
            <span class="rel-drow-detail">${esc(row.detail)}</span>
          </div>`).join('')}
      </div>`
  }

  function sealMarkup(rows) {
    const bars = (rows.length <= 4
      ? rows.map(row => `<i style="--c:${relationStyleVar(row)}"></i>`)
      : [
          ...rows.slice(0, 3).map(row => `<i style="--c:${relationStyleVar(row)}"></i>`),
          `<i style="--c:${spectrum(rows.slice(3), '90deg')}"></i>`,
        ]).join('')
    return `
      <span class="rel-seal" data-count="${String(rows.length)}" style="--seal-c:${relationStyleVar(rows[0])}" aria-hidden="true">
        <span class="rel-seal-num">${String(rows.length)}</span>
        <span class="rel-seal-bars">${bars}</span>
      </span>`
  }

  function cardMarkup(card, opts = {}) {
    const rows = opts.relView ?? index.relViewByCard.get(card.id) ?? []
    const count = rows.length
    const variant = state.variant
    const baseline = variant === 'baseline'
    const classes = ['card']
    if (opts.group === 'group') classes.push('is-group')
    if (opts.group === 'dim') classes.push('is-dim')
    if (opts.anchor) classes.push('is-anchor')
    if (state.hoverId === card.id && !state.lab) classes.push('is-hovered')
    if (baseline) classes.push('baseline')

    const primary = count > 0 ? relationStyleVar(rows[0]) : 'var(--accent)'
    const secondary = count > 1 ? relationStyleVar(rows[1]) : primary
    const wsTone = WORKSPACE_TONE[card.ws] ?? 0
    const block = card.block ? `<div class="card-block">受阻 · ${esc(card.block)}</div>` : ''
    const unread = (card.badges ?? []).includes('unread')
    const aria = count > 0
      ? `${card.title}。${String(count)} 种关联：${rows.map(row => row.label).join('、')}`
      : `${card.title}。无关联`
    const titleAttr = state.lab ? '' : `tabindex="0" role="button"`
    const seal = variant === 'C' && count > 0 ? sealMarkup(rows) : ''
    const rail = variant === 'A' && count > 0 ? railMarkup(rows) : ''
    const relRow = variant === 'B' && count > 0 ? relRowMarkup(rows, opts.anchor === true) : ''
    const drawer = variant === 'B' && count > 0 ? drawerMarkup(rows, opts.groupSize) : ''

    return `
      <article class="${classes.join(' ')}" data-id="${esc(card.id)}" data-status="${esc(card.status)}"
        data-rel-count="${String(count)}" data-rel-kinds="${esc(rows.map(row => row.id).join(' '))}"
        data-unread="${unread ? 'true' : 'false'}"
        style="--rel-primary:${primary};--ring1:${primary};--ring2:${secondary}"
        aria-label="${esc(aria)}" ${titleAttr}>
        <div class="card-head">
          <span class="card-title">${esc(card.title)}</span>
          ${badgesMarkup(card)}
          ${seal}
        </div>
        <div class="card-chips">
          <span class="ws-chip" data-ws="${String(wsTone)}"><i></i><span>${esc(WS_LABEL[card.ws] ?? card.ws)}</span></span>
          <span class="prio" data-p="${esc(card.priority)}">${esc(PRIORITY_LABEL[card.priority] ?? card.priority)}</span>
          <span class="round">第 ${String(card.round)} 轮</span>
        </div>
        ${relRow}
        ${block}
        <div class="card-foot">
          <span class="foot-run">${esc(card.duration)} · ${String(card.steps)} 步 · ${esc(card.time)}</span>
          <span class="foot-cap">能力 <b>${esc(card.cap)}</b></span>
        </div>
        ${rail}
        ${drawer}
      </article>`
  }

  /* ================================================================ 看板 */

  const COLUMNS = [
    { id: 'proposed', label: '待派发' },
    { id: 'running', label: '运行中' },
    { id: 'blocked', label: '受阻' },
    { id: 'review', label: '待验收' },
    { id: 'done', label: '已验收' },
  ]

  function columnCards(columnId) {
    return cards.filter(card => card.status === columnId)
  }

  function legendMarkup() {
    return `
      <span class="legend-cap">关联</span>
      ${index.activeIds.map(id => {
        const def = REL_DEFS[id]
        return `<span class="legend-item"><span class="legend-mark" style="--c:${cssVar(def.colorVar)}"></span>${esc(def.short)}</span>`
      }).join('')}
      <span class="legend-cap">${state.extra ? '4 类 · 可扩展' : '3 类 · 可扩展'}</span>`
  }

  function topbarMarkup() {
    return `
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">DSH</span>
          <span class="brand-copy">
            <span class="brand-title">任务看板</span>
            <span class="brand-sub">指挥官 · 多关系视觉原型</span>
          </span>
        </div>
        <div class="tabs" role="tablist" aria-label="看板切换">
          <button class="tab" role="tab" aria-selected="true" data-active="true">看板<span class="tab-count">${String(cards.length)}</span></button>
          <button class="tab" role="tab" aria-selected="false">回收站<span class="tab-count">6</span></button>
        </div>
        <div class="topbar-right">
          <span class="proto-badge">PROTOTYPE</span>
          <span class="topbar-meta">${String(cards.length)} 张卡 · ${String(relationEdgeCount())} 条关系对</span>
        </div>
      </header>`
  }

  function toolbarMarkup() {
    return `
      <div class="board-toolbar">
        <div class="search">${icon('search', 11)}<span>搜索任务、ID、工作区</span></div>
        <button class="filter" data-on="false">全部工作区</button>
        <button class="filter" data-on="true" style="--c:var(--rel-dependency)"><i></i>有依赖</button>
        <button class="filter" style="--c:var(--rel-session)"><i></i>有会话</button>
        <span class="toolbar-sep"></span>
        <button class="filter">只看有关联</button>
        <div class="legend">${legendMarkup()}</div>
        <div class="group-summary" id="group-summary"></div>
      </div>`
  }

  function boardMarkup() {
    return `
      ${topbarMarkup()}
      ${toolbarMarkup()}
      <div class="board-main" id="board-main">
        <div class="board-canvas" id="board-canvas">
          <svg class="edge-layer" id="edge-layer" aria-hidden="true"></svg>
          <div class="columns" id="columns">
            ${COLUMNS.map(column => {
              const list = columnCards(column.id)
              return `
                <section class="column" data-column="${column.id}">
                  <header class="column-head">
                    <span class="column-title">${esc(column.label)}</span>
                    <span class="column-count">${String(list.length)}</span>
                  </header>
                  <div class="column-body" data-column-body="${column.id}">
                    ${list.map(card => cardMarkup(card)).join('')}
                  </div>
                </section>`
            }).join('')}
          </div>
        </div>
      </div>`
  }

  /* --------------------------------------------------------------- 边线层 */

  let edgeFrame = 0

  function scheduleEdges() {
    if (edgeFrame !== 0) return
    edgeFrame = window.requestAnimationFrame(() => {
      edgeFrame = 0
      refreshEdges(state.activeId === null ? null : groupOf(state.activeId))
    })
  }

  function refreshEdges(group) {
    const svg = document.getElementById('edge-layer')
    const canvas = document.getElementById('board-canvas')
    if (svg === null || canvas === null) return
    if (group === null || group.size < 2) {
      svg.innerHTML = ''
      return
    }
    const canvasRect = canvas.getBoundingClientRect()
    const width = canvas.scrollWidth
    const height = canvas.scrollHeight
    svg.setAttribute('viewBox', `0 0 ${String(width)} ${String(height)}`)
    svg.setAttribute('width', String(width))
    svg.setAttribute('height', String(height))

    const paths = []
    for (const card of cards) {
      if (!group.has(card.id)) continue
      for (const depId of card.deps ?? []) {
        if (!group.has(depId)) continue
        const fromEl = document.querySelector(`.card[data-id="${CSS.escape(depId)}"]`)
        const toEl = document.querySelector(`.card[data-id="${CSS.escape(card.id)}"]`)
        if (fromEl === null || toEl === null) continue
        const from = fromEl.getBoundingClientRect()
        const to = toEl.getBoundingClientRect()
        const a = {
          left: from.left - canvasRect.left,
          right: from.right - canvasRect.left,
          top: from.top - canvasRect.top,
          bottom: from.bottom - canvasRect.top,
          midX: (from.left + from.width / 2) - canvasRect.left,
          midY: (from.top + from.height / 2) - canvasRect.top,
        }
        const b = {
          left: to.left - canvasRect.left,
          right: to.right - canvasRect.left,
          top: to.top - canvasRect.top,
          bottom: to.bottom - canvasRect.top,
          midX: (to.left + to.width / 2) - canvasRect.left,
          midY: (to.top + to.height / 2) - canvasRect.top,
        }
        const d = edgePath(a, b)
        if (d === null) continue
        paths.push(`<path class="edge-case" d="${d}"/><path class="edge" d="${d}"/>`)
      }
    }
    svg.innerHTML = `
      <defs>
        <marker id="rel-arrow" viewBox="0 0 8 8" refX="6.2" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path class="edge-arrow" d="M0 0 8 4 0 8 1.6 4z"/>
        </marker>
      </defs>
      ${paths.map(path => path.replace('<path class="edge" ', '<path class="edge" marker-end="url(#rel-arrow)" ')).join('')}`
  }

  function edgePath(a, b) {
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    let sx; let sy; let tx; let ty; let c1x; let c1y; let c2x; let c2y
    if (overlapX > 36 || overlapY > 24) {
      const downward = b.midY >= a.midY
      sx = a.midX
      sy = downward ? a.bottom : a.top
      tx = b.midX
      ty = downward ? b.top : b.bottom
      const c = Math.max(12, Math.abs(ty - sy) * 0.42) * (downward ? 1 : -1)
      c1x = sx; c1y = sy + c; c2x = tx; c2y = ty - c
    } else {
      const rightward = b.midX >= a.midX
      sx = rightward ? a.right : a.left
      sy = a.midY
      tx = rightward ? b.left : b.right
      ty = b.midY
      const c = Math.max(22, Math.abs(tx - sx) * 0.42) * (rightward ? 1 : -1)
      c1x = sx + c; c1y = sy; c2x = tx - c; c2y = ty
    }
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(tx) || !Number.isFinite(ty)) return null
    const round = value => String(Math.round(value * 10) / 10)
    return `M ${round(sx)} ${round(sy)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(tx)} ${round(ty)}`
  }

  /* --------------------------------------------------------------- 摘要/浮层 */

  function updateSummary(group) {
    const el = document.getElementById('group-summary')
    if (el === null) return
    const activeId = state.activeId
    if (group === null || activeId === null) {
      el.innerHTML = ''
      el.style.removeProperty('--rel-primary')
      return
    }
    const card = index.byId.get(activeId)
    if (card === undefined) return
    const color = primaryColor(activeId)
    el.style.setProperty('--rel-primary', color)
    const bd = groupBreakdown(group)
    const parts = []
    if (bd.depEdges > 0) parts.push(`依赖 ${String(bd.depEdges)} 条`)
    if (bd.sessions.length > 0) parts.push(`会话 ${String(bd.sessions.length)} 组`)
    if (bd.goals.length > 0) parts.push(`目标 ${String(bd.goals.length)} 组`)
    if (bd.batches.length > 0) parts.push(`批次 ${String(bd.batches.length)} 组`)
    el.innerHTML = `
      <span class="gs-dot"></span>
      <span><b>${esc(card.title)}</b> · 整组 <b>${String(group.size)}</b> 张</span>
      <span class="gs-break">${esc(parts.join(' · '))}</span>
      <button class="group-clear" type="button" aria-label="取消整组高亮">×</button>`
  }

  function updateDetail(group) {
    const variant = state.variant
    if (variant === 'A') updatePopover(group)
    else hidePopover()
    if (variant === 'C') updateInspector(group)
    else hideInspector()
  }

  function hidePopover() {
    pop.hidden = true
    pop.innerHTML = ''
  }

  function updatePopover(group) {
    if (state.activeId === null || group === null || !state.hoverId) {
      hidePopover()
      return
    }
    const card = index.byId.get(state.activeId)
    if (card === undefined) {
      hidePopover()
      return
    }
    const rows = index.relViewByCard.get(card.id) ?? []
    if (rows.length === 0) {
      hidePopover()
      return
    }
    pop.hidden = false
    pop.dataset.side = 'right'
    pop.style.visibility = 'hidden'
    pop.innerHTML = `
      <div class="rel-pop-head">这张卡的关联 <b>${String(rows.length)}</b> 种<span class="pop-group">整组 ${String(group.size)} 张</span></div>
      ${rows.map(row => {
        const related = relatedTitles(row)
        return `
          <div class="pop-row" style="--c:${relationStyleVar(row)}">
            <span class="pop-icon">${icon(row.icon, 11)}</span>
            <span class="pop-body">
              <span class="pop-name">${esc(row.label)} <b>${String(row.count)}</b></span>
              <span class="pop-detail">${esc(row.detail)}${related.length > 0 ? ` · ${esc(related.join(' / '))}` : ''}</span>
            </span>
          </div>`
      }).join('')}
      <div class="rel-pop-foot"><i></i>整组 ${String(group.size)} 张 · 依赖线已高亮 · Esc 取消</div>`

    const cardEl = document.querySelector(`.card[data-id="${CSS.escape(card.id)}"]`)
    if (cardEl === null) return
    const rect = cardEl.getBoundingClientRect()
    const panelRect = pop.getBoundingClientRect()
    const panelWidth = panelRect.width || 238
    const panelHeight = panelRect.height || 160
    let side = 'right'
    let left = rect.right + 12
    if (left + panelWidth > window.innerWidth - 10) {
      left = rect.left - panelWidth - 12
      side = 'left'
    }
    if (left < 8) {
      left = Math.min(window.innerWidth - panelWidth - 10, Math.max(8, rect.left + 8))
      side = 'right'
    }
    const top = Math.min(Math.max(64, rect.top - 4), Math.max(8, window.innerHeight - panelHeight - 18))
    pop.dataset.side = side
    pop.style.left = `${String(Math.round(left))}px`
    pop.style.top = `${String(Math.round(top))}px`
    pop.style.visibility = 'visible'
  }

  function hideInspector() {
    inspector.classList.remove('is-open')
    inspector.hidden = true
  }

  function updateInspector(group) {
    if (state.activeId === null || group === null) {
      hideInspector()
      return
    }
    const card = index.byId.get(state.activeId)
    if (card === undefined) {
      hideInspector()
      return
    }
    const rows = index.relViewByCard.get(card.id) ?? []
    if (rows.length === 0) {
      hideInspector()
      return
    }
    const bd = groupBreakdown(group)
    const color = primaryColor(activeIdSafe())
    inspector.hidden = false
    inspector.style.setProperty('--rel-primary', color)
    inspector.innerHTML = `
      <div class="ins-head">
        <span class="ins-kicker">Relation Inspector</span>
        <button class="ins-close" type="button" aria-label="关闭关系检视">×</button>
      </div>
      <div class="ins-card">
        <span class="ins-card-title">${esc(card.title)}</span>
        <span class="ins-card-meta">${esc(STATUS_LABEL[card.status] ?? card.status)} · ${esc(card.ws)} · 第 ${String(card.round)} 轮</span>
      </div>
      <div class="ins-section">这张卡 · ${String(rows.length)} 种关联</div>
      <div class="ins-rows">
        ${rows.map(row => {
          const related = relatedTitles(row)
          return `
            <div class="ins-row" style="--c:${relationStyleVar(row)}">
              <span class="ins-icon">${icon(row.icon, 10)}</span>
              <span class="ins-body">
                <span class="ins-name">${esc(row.label)} <b>${String(row.count)}</b></span>
                <span class="ins-detail">${esc(row.detail)}</span>
                ${related.length > 0 ? `<span class="ins-related">${esc(related.join(' / '))}</span>` : ''}
              </span>
            </div>`
        }).join('')}
      </div>
      <div class="ins-group">
        <div class="ins-group-head"><span class="gs-dot" style="background:${color}"></span>整组 <b>${String(group.size)}</b> 张卡</div>
        <div class="ins-break">
          ${bd.depEdges > 0 ? `<span style="--c:var(--rel-dependency)"><i></i>依赖 ${String(bd.depEdges)} 条</span>` : ''}
          ${bd.sessions.length > 0 ? `<span style="--c:var(--rel-session)"><i></i>会话 ${String(bd.sessions.length)} 组</span>` : ''}
          ${bd.goals.length > 0 ? `<span style="--c:var(--rel-goal)"><i></i>目标 ${String(bd.goals.length)} 组</span>` : ''}
          ${bd.batches.length > 0 ? `<span style="--c:var(--rel-batch)"><i></i>批次 ${String(bd.batches.length)} 组</span>` : ''}
        </div>
        <ul class="ins-members">
          ${[...group].slice(0, 4).map(id => {
            const member = index.byId.get(id)
            if (member === undefined) return ''
            return `<li><i data-status="${esc(member.status)}"></i><span>${esc(member.title)}</span></li>`
          }).join('')}
          ${group.size > 4 ? `<li class="ins-more">+${String(group.size - 4)} 张</li>` : ''}
        </ul>
      </div>
      <div class="ins-legend">
        ${index.activeIds.map(id => `<span style="--c:${cssVar(REL_DEFS[id].colorVar)}"><i></i>${esc(REL_DEFS[id].short)}</span>`).join('')}
      </div>
      <div class="ins-hint">依赖在卡间描线；会话 / 目标 / 批次是超边，不画两两连线，避免 n² 乱线。</div>`
    inspector.classList.add('is-open')
  }

  function activeIdSafe() {
    return state.activeId ?? ''
  }

  /* --------------------------------------------------------------- 应用状态 */

  function applyActive() {
    state.activeId = state.hoverId ?? state.pinnedId
    const group = state.activeId === null ? null : groupOf(state.activeId)
    app.dataset.active = group === null ? 'false' : 'true'
    app.dataset.variant = state.variant
    document.getElementById('board-main')?.setAttribute('data-dim-mode', state.strongDim ? 'strong' : 'normal')

    if (state.activeId !== null) {
      app.style.setProperty('--rel-primary', primaryColor(state.activeId))
      app.style.setProperty('--rel-primary-var', primaryColor(state.activeId))
    } else {
      app.style.removeProperty('--rel-primary')
    }

    for (const el of document.querySelectorAll('#columns .card')) {
      const id = el.getAttribute('data-id') ?? ''
      el.classList.toggle('is-group', group !== null && group.has(id))
      el.classList.toggle('is-dim', group !== null && !group.has(id))
      el.classList.toggle('is-anchor', state.activeId === id)
      el.classList.toggle('is-hovered', state.hoverId === id)
    }

    updateSummary(group)
    updateDetail(group)
    scheduleEdges()
    syncDockState()
  }

  function clearAll() {
    state.hoverId = null
    state.pinnedId = null
    state.strongDim = false
    state.preset = 'rest'
    applyActive()
    syncUrl()
  }

  function scheduleHoverClear() {
    window.clearTimeout(state.hoverTimer)
    state.hoverTimer = window.setTimeout(() => {
      if (state.hoverId === null) return
      state.hoverId = null
      applyActive()
    }, 130)
  }

  function cancelHoverClear() {
    window.clearTimeout(state.hoverTimer)
  }

  function setHover(taskId) {
    cancelHoverClear()
    if (state.hoverId === taskId) return
    state.hoverId = taskId
    applyActive()
  }

  function togglePin(taskId) {
    state.pinnedId = state.pinnedId === taskId ? null : taskId
    state.hoverId = null
    state.strongDim = false
    state.preset = 'rest'
    applyActive()
    syncUrl()
  }

  /* --------------------------------------------------------------- 绑定 */

  function bindBoard() {
    const main = document.getElementById('board-main')
    if (main === null) return

    main.addEventListener('pointerover', event => {
      const el = event.target instanceof Element ? event.target.closest('.card') : null
      if (el === null || !(el instanceof HTMLElement)) return
      setHover(el.dataset.id ?? '')
    })
    main.addEventListener('pointerout', event => {
      const el = event.target instanceof Element ? event.target.closest('.card') : null
      if (el === null || !(el instanceof HTMLElement)) return
      const to = event.relatedTarget
      if (to instanceof Node && el.contains(to)) return
      scheduleHoverClear()
    })
    main.addEventListener('focusin', event => {
      const el = event.target instanceof Element ? event.target.closest('.card') : null
      if (el === null || !(el instanceof HTMLElement)) return
      setHover(el.dataset.id ?? '')
    })
    main.addEventListener('focusout', event => {
      const el = event.target instanceof Element ? event.target.closest('.card') : null
      if (el === null) return
      const to = event.relatedTarget
      if (to instanceof Node && (el.contains(to) || pop.contains(to) || inspector.contains(to))) return
      scheduleHoverClear()
    })
    main.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null
      if (target === null) return
      const el = target.closest('.card')
      if (el instanceof HTMLElement) {
        event.preventDefault()
        togglePin(el.dataset.id ?? '')
        return
      }
      if (target.closest('button, select, input, .search, .column-head') !== null) return
      if (target.closest('.column-body') !== null || target.closest('.columns') !== null) clearAll()
    })
    main.addEventListener('keydown', event => {
      const target = event.target instanceof Element ? event.target : null
      const el = target?.closest('.card')
      if (!(el instanceof HTMLElement)) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        togglePin(el.dataset.id ?? '')
      } else if (event.key === 'Escape') {
        event.preventDefault()
        clearAll()
      }
    })
    main.addEventListener('scroll', scheduleEdges, true)
  }

  function bindGlobal() {
    pop.addEventListener('pointerenter', cancelHoverClear)
    pop.addEventListener('pointerleave', scheduleHoverClear)
    inspector.addEventListener('pointerenter', cancelHoverClear)
    inspector.addEventListener('pointerleave', scheduleHoverClear)
    inspector.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.ins-close') !== null) clearAll()
    })
    document.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.group-clear') !== null) clearAll()
    })
    document.addEventListener('keydown', event => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, button') !== null) return
      if (event.key === 'Escape') {
        clearAll()
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        cycleVariant(event.key === 'ArrowLeft' ? -1 : 1)
      }
    })
    window.addEventListener('resize', scheduleEdges)
  }

  /* ================================================================ 五态矩阵 */

  const LAB_ROWS = {
    single: [
      { id: 'dependency', count: 2, detail: '前置 1 · 下游 1' },
    ],
    dual: [
      { id: 'dependency', count: 2, detail: '前置 1 · 下游 1' },
      { id: 'session', count: 2, detail: '3 张卡共享「看板关系重构」' },
    ],
    triple: [
      { id: 'dependency', count: 2, detail: '前置 1 · 下游 1' },
      { id: 'session', count: 2, detail: '3 张卡共享「看板关系重构」' },
      { id: 'goal', count: 2, detail: '与 2 张卡同属「看板 0.3」' },
    ],
  }

  function labRows(kind) {
    return LAB_ROWS[kind].map(row => ({
      ...REL_DEFS[row.id],
      ...row,
      label: REL_DEFS[row.id].label,
      short: REL_DEFS[row.id].short,
      icon: REL_DEFS[row.id].icon,
      colorVar: REL_DEFS[row.id].colorVar,
      kind: REL_DEFS[row.id].kind,
      relatedIds: [],
    }))
  }

  const LAB_NOTES = {
    A: {
      single: '右缘 1 段实色轨；不占高度，不画外框。悬停展开关系清单。',
      dual: '同一根轨拆成 2 段，颜色分别对应 2 种关系；只有一根轨。',
      triple: '3 段轨；第 4 种仍是 4 段上限，第 5 种起末段变色谱段，细节交给清单。',
      group: '组内轨提亮、加宽到 5px 并带对应色辉光；锚点轨 6px。',
      dim: '组外卡淡到 30%，轨退成 2px 中性灰；只留「这里有关联」的位置痕迹。',
    },
    B: {
      single: '底行 1 枚图标 + 计数，下面 1 色细线；不占额外行时也无外框。',
      dual: '同一行并排 2 枚 token，共用一条双色下划线。',
      triple: '3 枚 token 同排；第 4 种起收成 3 枚 + 「+N」，点击/悬停看全量。',
      group: '组内 token 实色、下划线加粗；锚点描边更实。',
      dim: '组外 token 去色、下划线降到 20%；整卡淡出，关系行不再抢色。',
    },
    C: {
      single: '单关系退成 8px 色点，不显示数字——大多数卡都是单关系时最安静。',
      dual: '封印显示 2 + 2 段微条；数字回答「几种」，微条回答「哪几种」。',
      triple: '封印显示 3 + 3 段微条；不扩宽卡片。第 4 种起微条用色谱段。',
      group: '组内封印放大、微条实色；锚点外圈加一层同色光环。',
      dim: '组外封印收成 5px 空心点；数量与颜色都退场，只留位置痕迹。',
    },
  }

  function labCardMarkup(spec, relView, opts = {}) {
    const card = {
      id: spec.id,
      title: spec.title,
      status: spec.status,
      ws: spec.ws,
      priority: spec.priority,
      round: spec.round,
      deps: [],
      session: null,
      goal: null,
      time: spec.time,
      duration: spec.duration,
      steps: spec.steps,
      cap: spec.cap,
      badges: spec.badges ?? [],
      block: spec.block ?? null,
    }
    return cardMarkup(card, { lab: true, relView, ...opts })
  }

  function labCell(indexLabel, title, tag, body, note, span) {
    return `
      <section class="lab-cell" data-span="${String(span)}">
        <div class="lab-cell-head">
          <span class="lab-cell-index">${esc(indexLabel)}</span>
          <span class="lab-cell-title">${esc(title)}</span>
          <span class="lab-cell-tag">${esc(tag)}</span>
        </div>
        <div class="lab-stage" ${span === 3 ? 'data-tight="true"' : ''}>${body}</div>
        <p class="lab-note">${esc(note)}</p>
      </section>`
  }

  function renderLab() {
    document.title = `方案 ${state.variant} · 五态矩阵`
    app.dataset.variant = state.variant
    app.dataset.active = 'false'
    const variant = state.variant === 'baseline' ? 'A' : state.variant
    const notes = LAB_NOTES[variant]
    const specimen = (id, title, status, ws, priority, round, rels, extra = {}) =>
      labCardMarkup({ id, title, status, ws, priority, round, time: extra.time ?? '10:24', duration: extra.duration ?? '12m', steps: extra.steps ?? 3, cap: extra.cap ?? '0.82', badges: extra.badges ?? [] }, labRows(rels), extra.opts ?? {})
    const singleCard = specimen('LAB-S1', '关系数据模型对齐', 'running', '指挥官', 'high', 1, 'single')
    const dualCard = specimen('LAB-D1', '卡片关系标记组件', 'running', 'DSH壳', 'normal', 1, 'dual')
    const tripleCard = specimen('LAB-T1', '多关系视觉走查', 'running', '原型', 'urgent', 1, 'triple')
    const groupCards = [
      specimen('LAB-G1', '多关系视觉走查', 'running', '原型', 'urgent', 1, 'triple', { opts: { group: 'group', anchor: true } }),
      specimen('LAB-G2', '关系数据模型对齐', 'proposed', '指挥官', 'normal', 1, 'dual', { opts: { group: 'group' } }),
      specimen('LAB-G3', '关系类型扩展规则', 'review', '文档', 'high', 1, 'single', { opts: { group: 'group' } }),
    ].join('')
    const dimCards = [
      specimen('LAB-M1', '多关系视觉走查', 'running', '原型', 'urgent', 1, 'triple', { opts: { group: 'group', anchor: true } }),
      specimen('LAB-M2', '关系数据模型对齐', 'proposed', '指挥官', 'normal', 1, 'dual', { opts: { group: 'group' } }),
      specimen('LAB-M3', '回收站关系兜底', 'blocked', '文档', 'low', 1, 'single', { opts: { group: 'dim' } }),
    ].join('')

    screen.innerHTML = `
      <div class="lab">
        <header class="lab-head">
          <div class="lab-kicker"><i></i>Prototype · Board Relations · ${esc(VARIANT_NAMES[state.variant])}</div>
          <h1 class="lab-title">方案 ${esc(String(variant))} · ${esc(VARIANT_NAMES[state.variant])} —— 五态矩阵</h1>
          <p class="lab-sub">同一张卡可能有 1~3 种关联。这里把「单关系 / 双关系 / 三关系 / 组高亮 / 暗淡」拆开看：每个状态都只有一个关系载体，不叠外框；组高亮与暗淡是同一套 BFS 结果的两种呈现。</p>
          <nav class="lab-nav" aria-label="方案切换">
            <a href="?lab=1&amp;variant=A" ${variant === 'A' ? 'data-active="true"' : ''}>A · 关系轨</a>
            <a href="?lab=1&amp;variant=B" ${variant === 'B' ? 'data-active="true"' : ''}>B · 关系行</a>
            <a href="?lab=1&amp;variant=C" ${variant === 'C' ? 'data-active="true"' : ''}>C · 封印 + 检视</a>
            <span class="lab-nav-sep"></span>
            <a href="?variant=${esc(String(variant))}">回到看板</a>
            <a href="?lab=1&amp;variant=${esc(String(variant))}&amp;theme=${state.theme === 'dark' ? 'light' : 'dark'}">切到${state.theme === 'dark' ? '浅色' : '深色'}</a>
          </nav>
          <div class="lab-rules">
            <span class="lab-rule"><b>1 个载体</b>多关系不叠框</span>
            <span class="lab-rule"><b>颜色 × 数量</b>双通道读关系</span>
            <span class="lab-rule"><b>注册即扩展</b>新增类型不改版式</span>
            <span class="lab-rule"><b>组高亮</b>载体变亮 / 组外退为痕迹</span>
          </div>
        </header>
        <div class="lab-grid">
          ${labCell('01', '单关系', 'dependency', singleCard, notes.single, 2)}
          ${labCell('02', '双关系', 'dependency + session', dualCard, notes.dual, 2)}
          ${labCell('03', '三关系', 'dependency + session + goal', tripleCard, notes.triple, 2)}
          ${labCell('04', '组高亮', 'BFS 连通分量', groupCards, notes.group, 3)}
          ${labCell('05', '暗淡', '组外卡', dimCards, notes.dim, 3)}
        </div>
        <div class="lab-foot">
          <span>载体规则只读 <code>data-rel-kinds</code> / <code>--rel-color</code>，不写死关系 id。</span>
          <span>截图：<code>node prototype/board-relations/shot.mjs</code></span>
          <span>状态：<code>?lab=1&amp;variant=A|B|C&amp;theme=dark|light</code></span>
        </div>
      </div>`
  }

  /* ================================================================ 渲染入口 */

  function render() {
    document.documentElement.dataset.theme = state.theme
    app.dataset.variant = state.variant
    app.dataset.active = 'false'
    app.dataset.lab = state.lab ? 'true' : 'false'
    if (state.lab) {
      renderLab()
      renderDock()
      return
    }
    document.title = `任务卡多关系视觉 · 方案 ${state.variant}`
    screen.innerHTML = boardMarkup()
    bindBoard()
    renderDock()
    applyActive()
  }

  function renderDock() {
    const stateOptions = [
      ['rest', '静止'],
      ['single', '单关系'],
      ['dual', '双关系'],
      ['triple', '三关系'],
      ['group', '组高亮'],
      ['dim', '暗淡'],
      ['stress', '压力 120'],
    ]
    dock.innerHTML = `
      <button class="dock-arrow" type="button" data-cycle="-1" aria-label="上一个方案">‹</button>
      <span class="dock-name">${esc(state.variant)} · ${esc(VARIANT_NAMES[state.variant])}</span>
      <button class="dock-arrow" type="button" data-cycle="1" aria-label="下一个方案">›</button>
      <span class="dock-sep"></span>
      <span class="dock-label">状态</span>
      <select id="state-select" aria-label="切关系状态">
        ${stateOptions.map(([value, label]) => `<option value="${value}" ${state.preset === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      <select id="density-select" aria-label="切换卡片密度">
        <option value="normal" ${state.density === 'normal' ? 'selected' : ''}>24 张</option>
        <option value="120" ${state.density === '120' ? 'selected' : ''}>120 张</option>
      </select>
      <button class="dock-btn" type="button" id="theme-toggle">${state.theme === 'dark' ? '深色' : '浅色'}</button>
      <span class="dock-hint">← → 切方案 · Tab 聚焦 · Enter 固定</span>`

    dock.querySelectorAll('[data-cycle]').forEach(button => {
      button.addEventListener('click', () => cycleVariant(Number(button.getAttribute('data-cycle'))))
    })
    const select = document.getElementById('state-select')
    select?.addEventListener('change', event => {
      if (state.lab) {
        state.lab = false
        render()
        applyPreset(event.target.value, true)
        return
      }
      applyPreset(event.target.value, true)
    })
    const density = document.getElementById('density-select')
    density?.addEventListener('change', event => {
      state.density = event.target.value === '120' ? '120' : 'normal'
      rebuildData()
      state.preset = state.density === '120' ? 'stress' : 'rest'
      render()
      syncUrl()
    })
    document.getElementById('theme-toggle')?.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark'
      document.documentElement.dataset.theme = state.theme
      document.getElementById('theme-toggle').textContent = state.theme === 'dark' ? '深色' : '浅色'
      syncUrl()
      scheduleEdges()
    })
  }

  function syncDockState() {
    const select = document.getElementById('state-select')
    if (select !== null) select.value = state.preset
    const density = document.getElementById('density-select')
    if (density !== null) density.value = state.density
  }

  function rebuildData() {
    cards = state.density === '120' ? buildStressCards() : CURATED.map(card => ({ ...card }))
    if (state.extra) for (const card of cards) if (EXTRA_BATCH[card.id]) card.batch = EXTRA_BATCH[card.id]
    index = buildIndex(cards, state.extra)
    state.hoverId = null
    state.pinnedId = null
    state.activeId = null
    state.strongDim = false
  }

  function applyPreset(preset, sync = true) {
    state.preset = preset
    state.hoverId = null
    state.pinnedId = null
    state.strongDim = false
    const needStress = preset === 'stress'
    const needNormal = preset !== 'stress' && preset !== 'rest'
    if ((needStress && state.density !== '120') || (needNormal && state.density !== 'normal')) {
      state.density = needStress ? '120' : 'normal'
      rebuildData()
      render()
    }
    if (preset === 'stress') {
      applyActive()
      if (sync) syncUrl()
      return
    }
    if (preset === 'single') state.hoverId = 'T-101'
    if (preset === 'dual') state.hoverId = 'T-102'
    if (preset === 'triple') state.hoverId = 'T-104'
    if (preset === 'group') state.pinnedId = 'T-104'
    if (preset === 'dim') {
      state.pinnedId = 'T-104'
      state.strongDim = true
    }
    applyActive()
    if (sync) syncUrl()
  }

  function cycleVariant(delta) {
    const order = ['A', 'B', 'C']
    const current = order.indexOf(state.variant)
    const next = order[(current + delta + order.length) % order.length]
    state.variant = next
    hidePopover()
    hideInspector()
    render()
    syncUrl()
  }

  function syncUrl() {
    const url = new URL(location.href)
    url.searchParams.set('variant', state.variant)
    if (state.lab) url.searchParams.set('lab', '1')
    else url.searchParams.delete('lab')
    if (state.preset !== 'rest') url.searchParams.set('state', state.preset)
    else url.searchParams.delete('state')
    if (state.density === '120') url.searchParams.set('density', '120')
    else url.searchParams.delete('density')
    if (state.theme === 'light') url.searchParams.set('theme', 'light')
    else url.searchParams.delete('theme')
    if (state.extra) url.searchParams.set('extra', '1')
    else url.searchParams.delete('extra')
    try { history.replaceState(null, '', url) } catch { /* file:// 下忽略 */ }
  }

  /* ================================================================ 自检 API */

  window.__relations = {
    get state() { return { ...state, activeId: state.activeId } },
    get cards() { return cards.map(card => ({ id: card.id, status: card.status })) },
    get relations() { return index.activeIds },
    activate(taskId) {
      state.hoverId = taskId
      state.pinnedId = null
      applyActive()
    },
    pin(taskId) {
      state.hoverId = null
      state.pinnedId = taskId
      applyActive()
    },
    clear: clearAll,
    groupOf,
    relView(taskId) { return index.relViewByCard.get(taskId) ?? [] },
    setVariant(variant) { state.variant = variant; render() },
    setPreset(preset) { applyPreset(preset) },
    status() {
      return {
        variant: state.variant,
        preset: state.preset,
        cards: document.querySelectorAll('#columns .card').length,
        rails: document.querySelectorAll('.rel-rail').length,
        tokens: document.querySelectorAll('.rel-token').length,
        seals: document.querySelectorAll('.rel-seal').length,
        group: document.querySelectorAll('#columns .card.is-group').length,
        dim: document.querySelectorAll('#columns .card.is-dim').length,
        anchor: document.querySelectorAll('#columns .card.is-anchor').length,
        popOpen: !pop.hidden,
        inspectorOpen: inspector.classList.contains('is-open'),
        groupSummary: document.getElementById('group-summary')?.textContent?.trim() ?? '',
      }
    },
  }

  /* ================================================================ 启动 */

  bindGlobal()
  render()
  if (state.preset !== 'rest') applyPreset(state.preset, false)
  syncUrl()

  // 供截图/探针判断首帧就绪。
  window.__protoReady = true
  void toastEl
})()
