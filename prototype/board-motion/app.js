/**
 * 任务看板移动动效原型（一次性）
 *
 * 回答的问题：任务卡跨泳道 / 列内排序 / 空位补位，能不能看起来「真的移动过去」，
 * 以及快速连续改状态时动画会不会堆积、错位、卡死。
 *
 * 实现选择：
 * - 单事务编排：一次状态变化只做一次 First→Last 测量，统一决定飞行与 FLIP。
 * - 跨列：真实卡离开源列（源列立即补位），目标列保留虚线落点；一张 fixed 的
 *   ghost 沿二次曲线飞过去，落位时移除 ghost、揭开真实卡。
 * - 列内排序 / 补位：所有位置变化的卡做 FLIP（transform 从旧位置到 0）。
 * - 快速连点：每张卡最多一个飞行；新目标到来时从 ghost 当前姿态中断并重定向，
 *   不排队、不叠加，带看门狗兜底。
 *
 * 生产代码没有任何拖拽排序，本原型也不模拟拖拽；第 7 场景只在 README 说明衔接方式。
 */
'use strict'

/* ------------------------------------------------------------------ constants */

const COLUMNS = [
  { id: 'proposed', label: '待派发' },
  { id: 'running', label: '运行中' },
  { id: 'blocked', label: '受阻' },
  { id: 'review', label: '待验收' },
  { id: 'done', label: '已验收' },
]
const COLUMN_BY_ID = new Map(COLUMNS.map(column => [column.id, column]))
const COLUMN_INDEX = new Map(COLUMNS.map((column, index) => [column.id, index]))

const PRIORITY = {
  low: { label: '低' },
  normal: { label: '普通' },
  high: { label: '高' },
  urgent: { label: '紧急' },
}

const WORKSPACES = {
  'dsh-commander': { label: 'dsh-commander', tone: '0' },
  window: { label: 'dsh-window', tone: '3' },
  native: { label: 'dsh-native', tone: '2' },
  tests: { label: 'harness', tone: '5' },
}
const WS_KEYS = Object.keys(WORKSPACES)

const BASE_TASKS = [
  { id: 'T-1051', title: '设置页信息层级复盘', ws: 'dsh-commander', priority: 'normal', round: 1, createdAt: 1, time: '09:12', status: 'proposed' },
  { id: 'T-1052', title: '回收站分页与搜索接口对齐', ws: 'dsh-commander', priority: 'high', round: 1, createdAt: 2, time: '09:38', status: 'proposed' },
  { id: 'T-1053', title: '补充 client harness 的失败用例', ws: 'tests', priority: 'low', round: 1, createdAt: 3, time: '10:05', status: 'proposed' },
  { id: 'T-1042', title: '看板卡片跨泳道动效', ws: 'dsh-commander', priority: 'high', round: 2, createdAt: 4, time: '10:22', status: 'running' },
  { id: 'T-1041', title: '会话气泡未读计数修复', ws: 'window', priority: 'normal', round: 1, createdAt: 5, time: '10:31', status: 'running' },
  { id: 'T-1040', title: '依赖连线在窄列的折行', ws: 'dsh-commander', priority: 'normal', round: 2, createdAt: 6, time: '10:47', status: 'running' },
  { id: 'T-1039', title: '原生壳启动耗时采样', ws: 'native', priority: 'low', round: 1, createdAt: 7, time: '11:02', status: 'running' },
  { id: 'T-1032', title: '原生壳签名与公证', ws: 'native', priority: 'urgent', round: 1, createdAt: 8, time: '08:40', status: 'blocked' },
  { id: 'T-1038', title: '回收站批量恢复交互', ws: 'dsh-commander', priority: 'high', round: 1, createdAt: 9, time: '11:20', status: 'review' },
  { id: 'T-1037', title: '任务详情轮次时间线', ws: 'dsh-commander', priority: 'normal', round: 2, createdAt: 10, time: '11:34', status: 'review' },
  { id: 'T-1035', title: '工作区彩色 chip 分配', ws: 'dsh-commander', priority: 'low', round: 1, createdAt: 11, time: '11:51', status: 'review', read: true },
  { id: 'T-1031', title: '浮球计数徽标', ws: 'window', priority: 'normal', round: 1, createdAt: 12, time: '08:10', status: 'done' },
  { id: 'T-1029', title: '设置面板 v4 结构', ws: 'dsh-commander', priority: 'high', round: 2, createdAt: 13, time: '07:55', status: 'done' },
  { id: 'T-1027', title: '回收站空态与错误态', ws: 'dsh-commander', priority: 'normal', round: 1, createdAt: 14, time: '07:20', status: 'done' },
]

const NEW_TITLES = [
  '整理看板筛选的空态文案',
  '补齐会话标题冷读的失败重试',
  '回收站月份导航的键盘操作',
  '把依赖提示挪到卡片第二行',
  '检查 SSE 断线后的只读快照',
]
const STRESS_TITLES = [
  '压测：跨泳道批量移动',
  '压测：窄列补位',
  '压测：同一卡连续重定向',
  '压测：长列表可见区测量',
  '压测：目标列插入挤压',
]

/* -------------------------------------------------------------------- state */

// FLIP / 排序：快起、缓收；50% 处约走完 81%，200ms 的第一感觉仍是「快」。
const EASE = 'cubic-bezier(0.2, 0, 0.2, 1)'
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)'
const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)'

let tasks = []
let taskById = new Map()
let readSeed = new Map()
let addSeq = 0
let stressOffset = 0
let motionMode = 'full'
let manualMode = false
let autoModeReason = ''
let captureMode = null
let rapidToken = 0
let rapidTimers = []
let flightSeq = 0
let lastCommit = null
let rngState = 20261205

const cardNodes = new Map()
const flipAnims = new Map()
const flights = new Map()
const retargetInfo = new Map()

let boardEl = null
let flightLayer = null

const reducedQuery = typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : { matches: false, addEventListener: null }

/* ------------------------------------------------------------------- helpers */

const raf = () => new Promise(resolve => requestAnimationFrame(() => resolve()))
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
// 飞行路径进度：两端稍慢、中段快；50% 时正好在路径中点。
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2)

function rectToPlain(rect) {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

function byCreatedAt(left, right) {
  return (left.createdAt - right.createdAt) || left.id.localeCompare(right.id)
}

function rebuildIndex() {
  taskById = new Map(tasks.map(task => [task.id, task]))
}

function laneElement(columnId) {
  return boardEl?.querySelector(`.lane[data-column="${columnId}"]`) ?? null
}

function laneCards(columnId) {
  return laneElement(columnId)?.querySelector('.lane-cards') ?? null
}

function cloneBaseTasks() {
  return BASE_TASKS.map(task => ({ ...task, read: task.read === true }))
}

/* --------------------------------------------------------------- data layout */

/**
 * 生产排序规则：非待验收列按 createdAt 升序；待验收列未读在前、组内仍按 createdAt。
 * 这里完全照抄，避免原型为了「好看」发明一套生产没有的顺序。
 */
function layoutTasks() {
  const buckets = { proposed: [], running: [], blocked: [], review: [], done: [] }
  for (const task of [...tasks].sort(byCreatedAt)) {
    const bucket = buckets[task.status]
    if (bucket) bucket.push(task)
  }
  const unread = buckets.review.filter(task => !task.read).sort(byCreatedAt)
  const seen = buckets.review.filter(task => task.read).sort(byCreatedAt)
  buckets.review = [...unread, ...seen]
  return Object.fromEntries(COLUMNS.map(column => [column.id, buckets[column.id].map(task => task.id)]))
}

function totalCardCount() {
  return tasks.length
}

/* --------------------------------------------------------------- card render */

function createCard(task) {
  const node = document.createElement('article')
  node.className = 'card'
  node.dataset.taskId = task.id
  node.tabIndex = 0
  node.innerHTML = `
    <div class="card-head">
      <h3 class="card-title"></h3>
      <span class="prio"></span>
    </div>
    <div class="card-meta">
      <span class="ws-chip"></span>
      <span class="round"></span>
      <span class="meta-spacer"></span>
      <span class="time"></span>
      <button class="read-toggle" type="button" data-read-toggle hidden></button>
    </div>
    <div class="card-foot">
      <span class="move-label">切到</span>
      <span class="move-actions"></span>
    </div>`
  node.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null
    const moveButton = target?.closest('[data-to]')
    if (moveButton) {
      event.stopPropagation()
      moveTask(task.id, moveButton.dataset.to)
      return
    }
    const readButton = target?.closest('[data-read-toggle]')
    if (readButton) {
      event.stopPropagation()
      toggleRead(task.id)
    }
  })
  node.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (event.target !== event.currentTarget) return
    event.preventDefault()
  })
  syncCard(task, node)
  return node
}

function syncCard(task, node) {
  node.dataset.status = task.status
  node.dataset.unread = task.status === 'review' && !task.read ? 'true' : 'false'
  const column = COLUMN_BY_ID.get(task.status)
  node.setAttribute('aria-label', `${task.title}，${column?.label ?? task.status}`)

  const title = node.querySelector('.card-title')
  if (title && title.textContent !== task.title) title.textContent = task.title

  const workspace = WORKSPACES[task.ws] ?? { label: task.ws, tone: '0' }
  const chip = node.querySelector('.ws-chip')
  if (chip) {
    chip.textContent = workspace.label
    chip.dataset.tone = workspace.tone
  }

  const priority = PRIORITY[task.priority] ?? PRIORITY.normal
  const prio = node.querySelector('.prio')
  if (prio) {
    prio.textContent = priority.label
    prio.dataset.priority = task.priority ?? 'normal'
  }

  const round = node.querySelector('.round')
  if (round) round.textContent = `第 ${task.round} 轮`
  const time = node.querySelector('.time')
  if (time) time.textContent = task.time

  const readButton = node.querySelector('[data-read-toggle]')
  if (readButton) {
    const isReview = task.status === 'review'
    readButton.hidden = !isReview
    readButton.dataset.read = task.read ? 'true' : 'false'
    readButton.textContent = task.read ? '已读' : '未读'
    readButton.title = task.read ? '标记未读（会移到未读组）' : '标记已读（会移到已读组）'
    readButton.setAttribute('aria-pressed', task.read ? 'true' : 'false')
  }

  const actions = node.querySelector('.move-actions')
  if (actions && actions.dataset.for !== task.status) {
    actions.dataset.for = task.status
    const buttons = COLUMNS
      .filter(columnItem => columnItem.id !== task.status)
      .map(columnItem => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'move-btn'
        button.dataset.to = columnItem.id
        button.textContent = columnItem.label
        button.title = `切到「${columnItem.label}」`
        return button
      })
    actions.replaceChildren(...buttons)
  }
}

function syncAllCards() {
  for (const task of tasks) {
    let node = cardNodes.get(task.id)
    if (!node) {
      node = createCard(task)
      cardNodes.set(task.id, node)
    }
    syncCard(task, node)
  }
}

/* --------------------------------------------------------------- measurements */

function captureLayout(carried = null) {
  const map = new Map()
  for (const column of COLUMNS) {
    const container = laneCards(column.id)
    if (!container) continue
    const nodes = [...container.children].filter(child => child.classList.contains('card'))
    nodes.forEach((node, index) => {
      const id = node.dataset.taskId
      const carriedRect = carried?.get(id)
      const rect = carriedRect ?? node.getBoundingClientRect()
      map.set(id, { node, column: column.id, index, rect: rectToPlain(rect) })
    })
  }
  return map
}

/* --------------------------------------------------------------- animations */

function trackTemporary(node, animation, options = {}) {
  const id = node.dataset.taskId
  const previous = flipAnims.get(id)
  if (previous && previous !== animation) previous.cancel()
  flipAnims.set(id, animation)
  node.classList.add('is-motion')
  node.style.willChange = options.willChange ?? 'transform, opacity'
  if (options.sort) {
    node.classList.add('is-sorting')
    node.style.zIndex = '6'
  }

  const cleanup = () => {
    if (flipAnims.get(id) !== animation) return
    flipAnims.delete(id)
    node.classList.remove('is-motion', 'is-sorting')
    node.style.zIndex = ''
    node.style.willChange = ''
  }
  animation.onfinish = cleanup
  animation.oncancel = () => {
    if (flipAnims.get(id) === animation) flipAnims.delete(id)
  }

  if (!captureMode) {
    const timing = animation.effect?.getComputedTiming?.()
    const delay = Number(timing?.delay ?? 0)
    const duration = Number(timing?.duration ?? 0)
    window.setTimeout(() => {
      if (flipAnims.get(id) === animation && animation.playState === 'finished') cleanup()
    }, delay + duration + 220)
  }
  return animation
}

function playFlip(node, dx, dy, options) {
  const animation = node.animate(
    [
      { transform: `translate3d(${dx}px, ${dy}px, 0)` },
      { transform: 'translate3d(0, 0, 0)' },
    ],
    {
      duration: options.duration,
      delay: options.delay,
      easing: options.easing ?? EASE,
      fill: 'both',
    },
  )
  trackTemporary(node, animation, { sort: options.sort === true, willChange: 'transform' })
  return animation
}

function playEnter(node, duration, delay) {
  const animation = node.animate(
    [
      { opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.985)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
    ],
    { duration, delay, easing: EASE_OUT, fill: 'both' },
  )
  trackTemporary(node, animation, { willChange: 'transform, opacity' })
  return animation
}

function playLiteTarget(node) {
  const animation = node.animate(
    [
      { opacity: 0.18, transform: 'scale(0.988)' },
      { opacity: 1, transform: 'scale(1)' },
    ],
    { duration: 120, easing: EASE_OUT, fill: 'both' },
  )
  trackTemporary(node, animation, { willChange: 'transform, opacity' })
  return animation
}

function cancelFlips() {
  for (const [id, animation] of [...flipAnims]) {
    const node = cardNodes.get(id)
    animation.cancel()
    if (node) {
      node.classList.remove('is-motion', 'is-sorting')
      node.style.zIndex = ''
      node.style.willChange = ''
    }
  }
  flipAnims.clear()
}

function applyFixedRect(node, rect) {
  node.style.position = 'fixed'
  node.style.left = `${rect.left}px`
  node.style.top = `${rect.top}px`
  node.style.width = `${rect.width}px`
  node.style.height = `${rect.height}px`
  node.style.margin = '0'
  node.style.transformOrigin = 'top left'
}

function createExitGhost(node, rect) {
  if (motionMode === 'instant') return null
  const ghost = node.cloneNode(true)
  ghost.classList.remove('is-motion', 'is-sorting', 'is-flight-target', 'is-landing')
  ghost.classList.add('exit-card')
  ghost.removeAttribute('data-task-id')
  ghost.setAttribute('aria-hidden', 'true')
  applyFixedRect(ghost, rect)
  ghost.style.zIndex = String(90 + flightSeq)
  flightSeq += 1
  flightLayer.appendChild(ghost)
  const animation = ghost.animate(
    [
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
      { opacity: 0, transform: 'translate3d(0, -7px, 0) scale(0.985)' },
    ],
    {
      duration: motionMode === 'lite' ? 100 : 150,
      easing: EASE_IN,
      fill: 'both',
    },
  )
  animation.onfinish = () => ghost.remove()
  window.setTimeout(() => ghost.remove(), 650)
  return ghost
}

function playFlight(seed) {
  const node = cardNodes.get(seed.id)
  if (!node) return null
  const { from, to, delay, duration } = seed
  const start = from.rect
  const end = to.rect

  const ghost = node.cloneNode(true)
  ghost.classList.remove('is-motion', 'is-sorting', 'is-flight-target', 'is-landing')
  ghost.classList.add('flight-card')
  ghost.removeAttribute('data-task-id')
  ghost.setAttribute('aria-hidden', 'true')
  applyFixedRect(ghost, start)
  ghost.style.zIndex = String(100 + flightSeq)
  flightSeq += 1
  flightLayer.appendChild(ghost)

  const dx = end.left - start.left
  const dy = end.top - start.top
  // 从列首行起飞的卡不再向上拱弧，避免飞行路径压住泳道标题；
  // 从第二行及以下起飞时保留 12–48px 的抬升弧线。
  const arc = Math.min(48, 12 + Math.abs(dx) * 0.04, Math.max(0, start.top - 158))
  const frames = []
  const steps = 16
  for (let index = 0; index <= steps; index += 1) {
    const time = index / steps
    const progress = easeInOutCubic(time)
    const x = dx * progress
    const y = dy * progress - Math.sin(Math.PI * time) * arc
    const scale = 1 + Math.sin(Math.PI * time) * 0.035
    frames.push({ transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})` })
  }
  const animation = ghost.animate(frames, {
    duration,
    delay,
    easing: 'linear',
    fill: 'both',
  })

  const flight = { id: seed.id, ghost, animation, start, end, duration, delay }
  flights.set(seed.id, flight)
  node.classList.add('is-flight-target')
  if (delay > 0) {
    node.classList.add('is-queued')
    if (!captureMode) {
      flight.queuedTimer = window.setTimeout(() => node.classList.remove('is-queued'), delay)
    }
  }

  const finish = () => {
    if (flights.get(seed.id) !== flight) return
    window.clearTimeout(flight.watchdog)
    window.clearTimeout(flight.queuedTimer)
    ghost.remove()
    flights.delete(seed.id)
    node.classList.remove('is-flight-target', 'is-queued')
    node.classList.add('is-landing')
    window.setTimeout(() => node.classList.remove('is-landing'), 190)
    const info = retargetInfo.get(seed.id)
    if (info) {
      window.setTimeout(() => {
        if (retargetInfo.get(seed.id) === info) retargetInfo.delete(seed.id)
      }, 520)
    }
  }
  animation.onfinish = finish

  if (!captureMode) {
    flight.watchdog = window.setTimeout(() => {
      if (flights.get(seed.id) !== flight) return
      animation.cancel()
      finish()
    }, delay + duration + 480)
  }
  return flight
}

function suspendFlights() {
  const carried = new Map()
  for (const [id, flight] of [...flights]) {
    window.clearTimeout(flight.watchdog)
    window.clearTimeout(flight.queuedTimer)
    const rect = flight.ghost.getBoundingClientRect()
    carried.set(id, rectToPlain(rect))
    flight.animation.cancel()
    flight.ghost.remove()
    flights.delete(id)
  }
  for (const id of carried.keys()) {
    const node = cardNodes.get(id)
    node?.classList.remove('is-flight-target', 'is-queued')
  }
  return carried
}

function settleAllFlights() {
  for (const [id, flight] of [...flights]) {
    window.clearTimeout(flight.watchdog)
    window.clearTimeout(flight.queuedTimer)
    flight.animation.cancel()
    flight.ghost.remove()
    cardNodes.get(id)?.classList.remove('is-flight-target', 'is-queued')
    flights.delete(id)
  }
}

/* --------------------------------------------------------------- transaction */

function chooseTxMode(cardCount) {
  if (motionMode === 'instant') return 'instant'
  if (motionMode === 'lite') return 'lite'
  if (document.hidden) return 'lite'
  if (cardCount > 80) {
    if (!chooseTxMode.warned) {
      chooseTxMode.warned = true
      toast('可见卡超过 80 张：本次自动改用精简动效')
    }
    return 'lite'
  }
  return 'full'
}

function flipDuration(dx, dy) {
  const distance = Math.hypot(dx, dy)
  if (distance < 24) return 160
  if (distance < 160) return 190
  if (distance < 400) return 210
  return 240
}

function anchorMinDelay(list) {
  return list.length === 0 ? 0 : Math.min(...list.map(item => item.delay))
}

function fillDelay(before, after, anchors) {
  const group = anchors.get(after.column)
  if (!group) return 0
  let best = Number.POSITIVE_INFINITY
  if (after.index < before.index) {
    for (const item of group.out) {
      const distance = before.index - item.index
      if (distance > 0 && distance < best) best = distance
    }
    if (best !== Number.POSITIVE_INFINITY) {
      return Math.min(140, (best - 1) * 16 + anchorMinDelay(group.out))
    }
  } else if (after.index > before.index) {
    for (const item of group.in) {
      const distance = after.index - item.index
      if (distance > 0 && distance < best) best = distance
    }
    if (best !== Number.POSITIVE_INFINITY) {
      return Math.min(140, (best - 1) * 16 + 6 + anchorMinDelay(group.in))
    }
  }
  return 0
}

function addAnchor(anchors, column, side, item) {
  let group = anchors.get(column)
  if (!group) {
    group = { out: [], in: [] }
    anchors.set(column, group)
  }
  group[side].push(item)
}

function planTransaction(before, after, carried, reason, options) {
  const txMode = chooseTxMode(before.size)
  const now = performance.now()
  const moved = []
  for (const [id, first] of before) {
    const last = after.get(id)
    if (last && last.column !== first.column) moved.push({ id, from: first, to: last })
  }
  const movedIds = new Set(moved.map(item => item.id))
  const added = [...after.keys()].filter(id => !before.has(id))
  const addedSet = new Set(added)
  const carriedIds = [...carried.keys()].filter(id => after.has(id))

  const flightSeeds = []
  if (txMode === 'full') {
    const seen = new Set()
    for (const item of moved) {
      flightSeeds.push({ id: item.id, from: item.from, to: item.to })
      seen.add(item.id)
    }
    for (const id of carriedIds) {
      if (seen.has(id)) continue
      flightSeeds.push({ id, from: before.get(id), to: after.get(id) })
    }
  }

  const batch = flightSeeds.length > 2 || reason === 'batch'
  flightSeeds.sort((left, right) => (
    (left.from.rect.left + left.from.rect.top) - (right.from.rect.left + right.from.rect.top)
  ))
  flightSeeds.forEach((seed, index) => {
    const isRetarget = carried.has(seed.id)
    seed.isRetarget = isRetarget
    // 单波并发上限 6：第 7 张起排队到下一波（220ms 后）。
    // 排队期间 ghost 停在源位、源列补位也一起延后，目标槽先不画虚线，
    // 视觉上就是「前面 6 张先走，后面的还在原位等」。
    const wave = batch && !isRetarget ? Math.floor(index / 6) : 0
    seed.delay = wave * 220
    seed.distance = Math.hypot(seed.to.rect.left - seed.from.rect.left, seed.to.rect.top - seed.from.rect.top)
    let duration = seed.distance < 40 ? 190 : seed.distance < 320 ? 210 : seed.distance < 640 ? 230 : 250
    if (batch && flightSeeds.length > 8) duration = 200
    if (isRetarget) {
      const info = retargetInfo.get(seed.id)
      if (info && now - info.at < 700) duration = Math.min(duration, Math.max(140, 200 - info.count * 18))
    }
    seed.duration = duration
  })

  const anchors = new Map()
  for (const seed of flightSeeds) {
    if (seed.from.column === seed.to.column) continue
    addAnchor(anchors, seed.from.column, 'out', { index: seed.from.index, delay: seed.delay })
    addAnchor(anchors, seed.to.column, 'in', { index: seed.to.index, delay: seed.delay })
  }
  if (txMode !== 'full') {
    for (const item of moved) {
      addAnchor(anchors, item.from.column, 'out', { index: item.from.index, delay: 0 })
      addAnchor(anchors, item.to.column, 'in', { index: item.to.index, delay: 0 })
    }
  }

  const flips = []
  for (const [id, first] of before) {
    const last = after.get(id)
    if (!last || movedIds.has(id) || addedSet.has(id)) continue
    const dx = first.rect.left - last.rect.left
    const dy = first.rect.top - last.rect.top
    if (Math.abs(dx) + Math.abs(dy) < 0.5) continue
    let delay = 0
    if (reason === 'sort') {
      delay = id === options.sortingId ? 0 : Math.min(28, Math.abs(last.index - first.index) * 6)
    } else {
      delay = fillDelay(first, last, anchors)
    }
    let duration = flipDuration(dx, dy)
    if (txMode === 'lite') duration = 120
    flips.push({ id, node: last.node, dx, dy, delay, duration, sort: id === options.sortingId })
  }

  let flightCount = 0
  if (txMode === 'full') {
    for (const seed of flightSeeds) {
      if (seed.distance < 1.5) continue
      const flight = playFlight(seed)
      if (!flight) continue
      flightCount += 1
      const info = retargetInfo.get(seed.id)
      const recent = info && now - info.at < 700
      retargetInfo.set(seed.id, {
        count: recent ? info.count + 1 : 1,
        at: now,
      })
    }
  } else if (txMode === 'lite') {
    for (const item of moved) {
      const node = cardNodes.get(item.id)
      if (node) playLiteTarget(node)
    }
  } else {
    for (const item of moved) cardNodes.get(item.id)?.classList.remove('is-flight-target')
  }

  for (const id of added) {
    const node = cardNodes.get(id)
    if (!node) continue
    if (txMode === 'full') playEnter(node, 180, 40)
    else if (txMode === 'lite') playEnter(node, 120, 0)
  }

  if (txMode !== 'instant') {
    for (const flip of flips) {
      playFlip(flip.node, flip.dx, flip.dy, flip)
    }
  }

  return {
    mode: txMode,
    flights: flightCount,
    flips: txMode === 'instant' ? 0 : flips.length,
    moved: moved.length,
    added: added.length,
    removed: [...before.keys()].filter(id => !after.has(id)).length,
    retargets: flightSeeds.filter(seed => seed.isRetarget).length,
  }
}

function updateLaneMeta(layout) {
  for (const column of COLUMNS) {
    const lane = laneElement(column.id)
    if (!lane) continue
    const count = lane.querySelector('[data-count]')
    if (count) count.textContent = String(layout[column.id].length)
    const empty = lane.querySelector('.lane-empty')
    if (empty) empty.hidden = layout[column.id].length > 0
  }
}

function updateHud(stat) {
  const metrics = document.getElementById('metrics')
  if (!metrics) return
  const count = totalCardCount()
  if (!stat) {
    metrics.textContent = `${count} 张卡 · 模式 ${modeLabel(motionMode)}${autoModeReason === '' ? '' : `（${autoModeReason}）`}`
    metrics.dataset.warn = 'false'
    return
  }
  const modeName = stat.mode === motionMode ? modeLabel(stat.mode) : `${modeLabel(stat.mode)}·自动`
  metrics.textContent = `${count} 张卡 · 事务 ${stat.ms.toFixed(1)}ms · 飞 ${stat.flights} · FLIP ${stat.flips} · ${modeName}`
  metrics.dataset.warn = stat.ms > 12 ? 'true' : 'false'
}

function commit(mutate, reason, options = {}) {
  const startedAt = performance.now()
  const carried = suspendFlights()
  const before = captureLayout(carried)
  cancelFlips()

  mutate?.()
  rebuildIndex()

  const layout = layoutTasks()
  syncAllCards()

  const present = new Set(COLUMNS.flatMap(column => layout[column.id]))
  for (const [id, first] of before) {
    if (present.has(id)) continue
    const node = cardNodes.get(id) ?? first.node
    if (node) createExitGhost(node, first.rect)
    node?.remove()
    cardNodes.delete(id)
  }

  for (const column of COLUMNS) {
    const container = laneCards(column.id)
    if (!container) continue
    const ids = layout[column.id]
    ids.forEach((id, index) => {
      const node = cardNodes.get(id)
      if (!node) return
      const current = container.children[index]
      if (current !== node) container.insertBefore(node, current ?? null)
    })
  }
  updateLaneMeta(layout)

  const after = captureLayout()
  const result = planTransaction(before, after, carried, reason, options)

  lastCommit = {
    ms: performance.now() - startedAt,
    cards: before.size,
    reason,
    ...result,
    at: Date.now(),
  }
  updateHud(lastCommit)
  return lastCommit
}

/* ------------------------------------------------------------------- actions */

function moveTask(id, to, options = {}) {
  if (!options.fromScript) cancelRapid()
  const task = taskById.get(id)
  if (!task || !COLUMN_BY_ID.has(to) || task.status === to) return
  commit(() => {
    task.status = to
    if (to === 'review') task.read = false
  }, 'move')
}

function toggleRead(id) {
  const task = taskById.get(id)
  if (!task || task.status !== 'review') return
  cancelRapid()
  task.read = !task.read
  commit(null, 'sort', { sortingId: id })
}

function reset(options = {}) {
  cancelRapid()
  settleAllFlights()
  cancelFlips()
  flightLayer?.replaceChildren()
  retargetInfo.clear()
  chooseTxMode.warned = false
  stressOffset = 0
  addSeq = 0
  rngState = 20261205
  tasks = cloneBaseTasks()
  rebuildIndex()
  renderStatic()
  document.documentElement.dataset.captureReady = 'false'
  if (!options.silent) toast('已重置到基线数据')
}

function renderStatic() {
  settleAllFlights()
  cancelFlips()
  flightLayer?.replaceChildren()

  for (const column of COLUMNS) {
    laneCards(column.id)?.replaceChildren()
  }
  cardNodes.clear()

  const layout = layoutTasks()
  for (const column of COLUMNS) {
    const container = laneCards(column.id)
    if (!container) continue
    for (const id of layout[column.id]) {
      const task = taskById.get(id)
      if (!task) continue
      const node = createCard(task)
      cardNodes.set(id, node)
      container.appendChild(node)
    }
  }
  updateLaneMeta(layout)
  updateHud(null)
}

function cancelRapid() {
  rapidToken += 1
  for (const timer of rapidTimers) window.clearTimeout(timer)
  rapidTimers = []
}

function runRapid() {
  reset({ silent: true })
  const id = 'T-1042'
  const sequence = ['review', 'blocked', 'done', 'running', 'review']
  const token = rapidToken
  toast('快速连点 ×5：每 78ms 改一次目标泳道')
  sequence.forEach((target, index) => {
    const timer = window.setTimeout(() => {
      if (token !== rapidToken) return
      moveTask(id, target, { fromScript: true })
      if (index === sequence.length - 1) {
        toast('快速连点结束：卡片从当前位置重定向到「待验收」')
      }
    }, 120 + index * 78)
    rapidTimers.push(timer)
  })
}

function shuffle(options = {}) {
  if (!options.silent) cancelRapid()
  if (options.seed !== undefined) rngState = options.seed >>> 0
  const statuses = tasks.map(task => task.status)
  let moved = 0
  for (let attempt = 0; attempt < 12; attempt += 1) {
    for (let index = statuses.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(rand() * (index + 1))
      ;[statuses[index], statuses[swap]] = [statuses[swap], statuses[index]]
    }
    moved = statuses.reduce((sum, status, index) => sum + (status === tasks[index].status ? 0 : 1), 0)
    if (moved >= Math.min(5, tasks.length - 1)) break
  }
  commit(() => {
    tasks.forEach((task, index) => {
      task.status = statuses[index]
      if (task.status === 'review') task.read = rand() < 0.45
    })
  }, 'batch')
  if (!options.silent) toast(`全部打乱：${moved} 张卡跨列移动（压力帧）`)
}

/**
 * 批量轮转：每列把第一张卡移到下一列，5 张同时飞。
 * 比「全部打乱」更容易看清并发协作：每列都同时发生「源列补位 + 目标列挤压」。
 */
function rotateBatch(options = {}) {
  if (!options.silent) cancelRapid()
  const layout = layoutTasks()
  // 只让“至少有两张卡”的列参与轮转：取第二张起飞，避开列头；
  // 单卡列不参与，否则它只能从首行起飞，会横穿其它列头。
  const active = COLUMNS.filter(column => layout[column.id].length >= 2)
  const picks = []
  active.forEach((column, index) => {
    const task = taskById.get(layout[column.id][1])
    if (!task) return
    picks.push({ task, target: active[(index + 1) % active.length].id })
  })
  if (picks.length < 2) {
    if (!options.silent) toast('批量轮转至少需要两个列各有两张卡')
    return
  }
  commit(() => {
    for (const pick of picks) {
      pick.task.status = pick.target
      if (pick.target === 'review') pick.task.read = false
    }
  }, 'batch')
  if (!options.silent) toast(`批量轮转：${picks.length} 张卡同时换列（只取有足够余量的列）`)
}

function addTask() {
  cancelRapid()
  addSeq += 1
  const id = `T-${1200 + addSeq}`
  const task = {
    id,
    title: NEW_TITLES[(addSeq - 1) % NEW_TITLES.length],
    ws: 'dsh-commander',
    priority: 'normal',
    round: 1,
    createdAt: 500 + addSeq,
    time: nowTime(),
    status: 'proposed',
    read: false,
  }
  commit(() => {
    tasks.push(task)
  }, 'add')
  toast(`新增「${task.title}」→ 待派发末尾`)
}

function archiveOne() {
  cancelRapid()
  const target = tasks.find(task => task.status === 'done') ?? tasks.find(task => task.status === 'review')
  if (!target) {
    toast('没有可归档的卡')
    return
  }
  commit(() => {
    tasks = tasks.filter(task => task.id !== target.id)
  }, 'remove')
  toast(`已归档「${target.title}」：源列补位，卡片退场`)
}

function addStress(options = {}) {
  if (stressOffset > 0) {
    if (!options.silent) toast('压测卡已加入；点「重置」移除')
    return
  }
  const extra = []
  for (let index = 0; index < 40; index += 1) {
    extra.push({
      id: `S-${String(index + 1).padStart(2, '0')}`,
      title: STRESS_TITLES[index % STRESS_TITLES.length],
      ws: WS_KEYS[index % WS_KEYS.length],
      priority: ['low', 'normal', 'high'][index % 3],
      round: 1 + (index % 3),
      createdAt: 1000 + index,
      time: '12:00',
      status: COLUMNS[index % COLUMNS.length].id,
      read: false,
    })
  }
  tasks = [...tasks, ...extra]
  stressOffset = extra.length
  rebuildIndex()
  renderStatic()
  if (!options.silent) toast('已加入 40 张压测卡；再点「全部打乱」看 54 张并发')
}

function nowTime() {
  const date = new Date()
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function rand() {
  rngState |= 0
  rngState = (rngState + 0x6D2B79F5) | 0
  let value = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState)
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296
}

/* ---------------------------------------------------------------- demo wiring */

function runDemo(name) {
  switch (name) {
    case 'move': {
      let card = tasks.find(task => task.status === 'running')
        ?? tasks.find(task => task.status === 'proposed')
        ?? tasks[0]
      if (!card) return
      const target = card.status === 'running' ? 'review' : COLUMNS[(COLUMN_INDEX.get(card.status) + 1) % COLUMNS.length].id
      moveTask(card.id, target)
      toast(`「${card.title}」${COLUMN_BY_ID.get(card.status)?.label} → ${COLUMN_BY_ID.get(target)?.label}`)
      return
    }
    case 'sort': {
      const reviewTasks = tasks.filter(task => task.status === 'review')
      if (reviewTasks.length === 0) {
        toast('待验收列没有卡；试试「全部打乱」或重置')
        return
      }
      const target = reviewTasks.find(task => !task.read) ?? reviewTasks[0]
      target.read = !target.read
      commit(null, 'sort', { sortingId: target.id })
      toast(`「${target.title}」${target.read ? '标记已读 → 移到已读组' : '标记未读 → 回到未读组'}（FLIP 列内位移）`)
      return
    }
    case 'fill': {
      const busiest = [...COLUMNS]
        .map(column => ({ column, cards: tasks.filter(task => task.status === column.id) }))
        .sort((left, right) => right.cards.length - left.cards.length)[0]
      if (!busiest || busiest.cards.length < 2) {
        toast('至少需要一张非首卡才能看出补位；可先点「压测 +40」')
        return
      }
      const card = busiest.cards[Math.min(1, busiest.cards.length - 1)]
      const target = busiest.column.id === 'blocked' ? 'done' : 'blocked'
      moveTask(card.id, target)
      toast(`「${card.title}」移出${busiest.column.label}：下方卡片依次补位`)
      return
    }
    case 'shuffle': shuffle(); return
    case 'rotate': rotateBatch(); return
    case 'rapid': runRapid(); return
    case 'add': addTask(); return
    case 'remove': archiveOne(); return
    case 'stress': addStress(); return
    default: return
  }
}

function wireControls() {
  for (const button of document.querySelectorAll('[data-demo]')) {
    button.addEventListener('click', () => runDemo(button.dataset.demo))
  }
  const resetButton = document.getElementById('reset-btn')
  resetButton?.addEventListener('click', () => reset())
  const themeButton = document.getElementById('theme-btn')
  themeButton?.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light')
  })
  const modeSelect = document.getElementById('motion-mode')
  modeSelect?.addEventListener('change', event => {
    manualMode = true
    setMode(event.target.value)
  })

  if (typeof reducedQuery.addEventListener === 'function') {
    reducedQuery.addEventListener('change', event => {
      if (event.matches && !manualMode) setMode('instant', { silent: true })
    })
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return
    settleAllFlights()
    cancelFlips()
  })
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme
  const button = document.getElementById('theme-btn')
  if (button) button.textContent = theme === 'light' ? '深色' : '浅色'
}

function modeLabel(mode) {
  if (mode === 'instant') return '即时'
  if (mode === 'lite') return '精简'
  return '完整'
}

function setMode(mode, options = {}) {
  if (!['full', 'lite', 'instant'].includes(mode)) return
  motionMode = mode
  const select = document.getElementById('motion-mode')
  if (select) select.value = mode
  const note = document.getElementById('mode-note')
  if (note) note.textContent = `${modeLabel(mode)}动效${autoModeReason === '' ? '' : ` · ${autoModeReason}`}`
  if (mode !== 'full') {
    settleAllFlights()
    cancelFlips()
  }
  updateHud(null)
  if (!options.silent) toast(`动效模式：${modeLabel(mode)}`)
}

function detectMode() {
  if (reducedQuery.matches) {
    autoModeReason = '系统偏好'
    return 'instant'
  }
  const cores = navigator.hardwareConcurrency ?? 8
  const memory = navigator.deviceMemory ?? 8
  if (cores <= 4 || memory <= 4) {
    autoModeReason = '设备性能'
    return 'lite'
  }
  autoModeReason = ''
  return 'full'
}

function toast(message) {
  const element = document.getElementById('toast')
  if (!element) return
  element.textContent = message
  element.classList.add('show')
  window.clearTimeout(toast.timer)
  toast.timer = window.setTimeout(() => element.classList.remove('show'), 2800)
}

/* ------------------------------------------------------------------ capture */

async function runCapture(kind) {
  reset({ silent: true })
  await raf()
  await raf()
  if (kind === 'batch') {
    rotateBatch({ silent: true })
  } else if (kind === 'chaos') {
    shuffle({ silent: true, seed: 20261205 })
  } else if (kind === 'sort') {
    toggleRead('T-1038')
  } else {
    if (kind === 'fill') moveTask('T-1040', 'done', { fromScript: true })
    else moveTask('T-1041', 'review', { fromScript: true })
  }
  await raf()

  const animations = document.getAnimations()
  for (const animation of animations) animation.pause()
  let time = 0
  if (kind === 'mid' || kind === 'light-mid') time = 110
  else if (kind === 'fill') time = 120
  else if (kind === 'batch') time = 104
  else if (kind === 'chaos') time = 104
  else if (kind === 'sort') time = 100
  else if (kind === 'land') {
    time = animations.reduce((max, animation) => {
      const timing = animation.effect?.getComputedTiming?.()
      const end = Number(timing?.delay ?? 0) + Number(timing?.duration ?? 0)
      return Number.isFinite(end) ? Math.max(max, end) : max
    }, 0) - 1
  }
  for (const animation of animations) {
    const timing = animation.effect?.getComputedTiming?.()
    const end = Number(timing?.delay ?? 0) + Number(timing?.duration ?? 0)
    animation.currentTime = Math.min(time, Number.isFinite(end) ? Math.max(0, end - 1) : time)
  }
  await raf()
  await raf()
  document.documentElement.dataset.captureTime = String(time)
  document.documentElement.dataset.captureReady = 'true'
}

/* --------------------------------------------------------------------- init */

function injectLanes() {
  boardEl.innerHTML = COLUMNS.map(column => `
    <section class="lane" data-column="${column.id}" aria-label="${column.label}">
      <header class="lane-head">
        <span class="lane-dot" aria-hidden="true"></span>
        <span class="lane-title">${column.label}</span>
        <span class="lane-count" data-count="0">0</span>
      </header>
      <div class="lane-body">
        <div class="lane-empty">暂无任务</div>
        <div class="lane-cards"></div>
      </div>
    </section>`).join('')
}

async function init() {
  boardEl = document.getElementById('board')
  flightLayer = document.getElementById('flight-layer')
  injectLanes()
  wireControls()

  const params = new URLSearchParams(window.location.search)
  if (params.get('theme') === 'light') setTheme('light')
  const requestedMode = params.get('mode')
  if (requestedMode !== null) {
    manualMode = true
    setMode(requestedMode, { silent: true })
  } else {
    setMode(detectMode(), { silent: true })
  }

  reset({ silent: true })
  if (params.get('stress') === '1') addStress({ silent: true })

  const capture = params.get('capture')
  if (capture !== null) {
    captureMode = capture
    await runCapture(capture)
  }
  document.documentElement.dataset.ready = 'true'
}

/* --------------------------------------------------------------- debug api */

window.__boardMotion = {
  move: (id, to) => moveTask(id, to, { fromScript: true }),
  toggleRead,
  shuffle: () => shuffle({ silent: true }),
  rotate: () => rotateBatch({ silent: true }),
  stress: () => addStress({ silent: true }),
  reset: () => reset({ silent: true }),
  mode: value => setMode(value, { silent: true }),
  snapshot: () => ({
    mode: motionMode,
    cards: tasks.length,
    columns: layoutTasks(),
    flights: [...flights.keys()],
    flips: [...flipAnims.keys()],
    hidden: [...document.querySelectorAll('.card.is-flight-target')].map(node => node.dataset.taskId),
    ghosts: document.querySelectorAll('.flight-card').length,
    exits: document.querySelectorAll('.exit-card').length,
    hud: document.getElementById('metrics')?.textContent ?? '',
    last: lastCommit,
  }),
}

void init()
