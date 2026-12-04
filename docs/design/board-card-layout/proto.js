/* ============================================================================
 * 看板任务卡排版原型 · 渲染脚本（一次性原型，不属于生产代码）
 *
 * 同一份示例数据 → 四种排版（cur 现状 / a 分层 / b 高密度 / c 焦点强化）。
 * 所有文案、图标路径、配色都对齐 dsh-commander v0.2.31 的真实实现，
 * 便于之后按变体直接改 BoardPage.tsx + styles.ts。
 * ========================================================================== */

/* 图标沿用 BoardPage.tsx 的 BoardCardIcon / BoardRunStat 路径，尺寸也一致。 */
const svg = (paths, size = 14) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`

const ICON = {
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 11),
  open: svg('<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>'),
  pause: svg('<path d="M9 5v14"/><path d="M15 5v14"/>'),
  cancel: svg('<path d="M6 6l12 12"/><path d="M18 6L6 18"/>'),
  repair: svg('<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v6h-6"/>'),
  accept: svg('<path d="M5 12l4 4L19 6"/>'),
  steps: svg('<path d="M5 19V11"/><path d="M12 19V8"/><path d="M19 19v-4"/>', 11),
}

/* ---------------------------------------------------------------- 示例数据
 * 主卡严格使用用户截图里的那条任务；两张上下文卡用于看对齐与密度，
 * 三个方案共用同一份，不改数值。
 */
const TASKS = [
  {
    id: 't-primary',
    title: '设计：dsh-quick-action 工作区分组/标签 + 快速筛选原型',
    status: 'running',
    statusLabel: '运行中',
    workspace: 'dsh-quick-action',
    wsTone: 11,
    priority: 'normal',
    priorityLabel: '普通',
    round: 1,
    elapsed: '5:15',
    elapsedFull: '5 分 15 秒',
    steps: 24,
    time: '12/04 10:39',
    capability: '12/212',
    capabilityNote: '能力 12/212',
    badges: [],
    actions: ['open', 'pause', 'cancel'],
    primary: true,
  },
  {
    id: 't-pending',
    title: '修复：SSE 断线后看板不刷新',
    status: 'running',
    statusLabel: '运行中',
    workspace: 'dsh-commander',
    wsTone: 7,
    priority: 'high',
    priorityLabel: '高',
    round: 3,
    elapsed: '1:02',
    elapsedFull: '1 分 02 秒',
    steps: 6,
    time: '12/04 10:31',
    capability: '3/212',
    capabilityNote: '能力 3/212',
    badges: [{ tone: 'pending', label: '待确认' }],
    actions: ['open', 'pause', 'cancel'],
  },
  {
    id: 't-queued',
    title: '接入：任务级能力计数（task.capability）',
    status: 'queued',
    statusLabel: '排队中',
    workspace: 'dsh-commander',
    wsTone: 7,
    priority: 'low',
    priorityLabel: '低',
    round: 2,
    elapsed: null,
    elapsedFull: null,
    steps: null,
    time: '12/04 10:22',
    capability: '0/0',
    capabilityNote: '未选中能力',
    badges: [{ tone: 'queued', label: '排队中' }],
    actions: ['open', 'cancel'],
  },
]

const ACT_LABEL = {
  open: '打开会话',
  pause: '暂停',
  cancel: '取消',
  repair: '修复回复',
  accept: '验收',
}

const wsStyle = tone => `--ws: var(--ws-${tone}-fg)`

const renderActButtons = task =>
  task.actions
    .map(
      key =>
        `<button type="button" class="act" title="${ACT_LABEL[key]}" aria-label="${ACT_LABEL[key]}">${ICON[key]}</button>`,
    )
    .join('')

const renderActs = task => `<div class="acts" role="group" aria-label="卡片操作">${renderActButtons(task)}</div>`

const renderBadges = task =>
  task.badges.map(b => `<span class="badge" data-tone="${b.tone}">${b.label}</span>`).join('')

const renderPrio = task =>
  task.priority === 'high' || task.priority === 'urgent'
    ? `<span class="prio" data-p="${task.priority}" title="优先级：${task.priorityLabel}">${task.priorityLabel}</span>`
    : ''

/* 轮次：第 1 轮是默认值，A/C 藏起来；>1 才显示（B 有固定列，始终显示）。 */
const showRound = task => task.round > 1

/* ------------------------------------------------------------------ 现状卡 */
function cardCurrent(task) {
  return `
  <article class="card" data-v="cur" data-status="${task.status}" data-task-id="${task.id}" tabindex="0" aria-label="${task.title}">
    <span class="title cur-title">${task.title}</span>
    <div class="cur-meta">
      <span class="cur-status"><i aria-hidden></i>${task.statusLabel}</span>
      <span class="ws-chip" style="--ws-fg:var(--ws-${task.wsTone}-fg);--ws-bg:var(--ws-${task.wsTone}-bg);--ws-bd:var(--ws-${task.wsTone}-bd)"><i aria-hidden></i>${task.workspace}</span>
      <span class="prio-chip">${task.priorityLabel}</span>
      <span class="tail">第 ${task.round} 轮</span>
    </div>
    ${task.elapsed ? `<div class="cur-run">${ICON.clock}<span>已运行 ${task.elapsedFull} · ${task.steps} 步</span></div>` : ''}
    <div class="cur-foot"><span>${task.time}</span><span class="cap">能力 (${task.capability})</span></div>
    <div class="cur-acts" role="group" aria-label="卡片操作">${renderActButtons(task)}</div>
  </article>`
}

/* ------------------------------------------------------- 方案 A · 分层清晰
 * v3（第 3 轮）：三段结构「标题行 / 胶囊标签行 / 底部信息」。
 * - 工作区、优先级、轮次统一为 18px 胶囊，同一套规格；工作区沿用彩色 tone。
 * - 运行时长与步数合并为「5:15 · 24 步」，绝对时间跟在同组尾部（窄列让位）。
 * - 卡内仍不展示状态；queued 并入运行中列，保留「排队中」徽标作为泳道补偿。
 */
function cardA(task) {
  const when = `<span class="when">${task.time}</span>`
  let runGroup = ''
  if (task.elapsed) {
    const steps = task.steps === null ? '' : `<span class="sep run-sep">·</span><span class="steps">${task.steps} 步</span>`
    runGroup = `<span class="run" title="已运行 ${task.elapsedFull}${task.steps === null ? '' : ` · ${task.steps} 步`}">${ICON.clock}${task.elapsed}</span>${steps}`
      + `<span class="sep when-sep">·</span>${when.replace('class="when"', 'class="when when-after-run"')}`
  } else {
    runGroup = when
  }
  const flags = renderBadges(task)
  return `
  <article class="card" data-v="a" data-status="${task.status}" data-task-id="${task.id}" tabindex="0" aria-label="${task.title}">
    <div class="a-head">
      <span class="title a-title">${task.title}</span>
      ${flags === '' ? '' : `<span class="a-flags">${flags}</span>`}
    </div>
    <div class="a-chips">
      <span class="chip ws-chip" style="--ws-fg:var(--ws-${task.wsTone}-fg);--ws-bg:var(--ws-${task.wsTone}-bg);--ws-bd:var(--ws-${task.wsTone}-bd)" title="工作区：${task.workspace}"><i aria-hidden></i><span class="ws-name">${task.workspace}</span></span>
      <span class="chip prio-chip" data-p="${task.priority}" title="优先级：${task.priorityLabel}">${task.priorityLabel}</span>
      <span class="chip round-chip" title="第 ${task.round} 轮">第 ${task.round} 轮</span>
    </div>
    <div class="a-foot">
      <span class="a-run-group">${runGroup}</span>
      <span class="cap"><b>能力</b>${task.capability}</span>
      ${renderActs(task)}
    </div>
  </article>`
}

/* ------------------------------------------------- 方案 B · 高密度扫视 */
function cardB(task) {
  const right = task.badges.length > 0
    ? renderBadges(task)
    : task.elapsed
      ? `<span class="b-elapsed">${ICON.clock}${task.elapsed}</span>`
      : ''
  return `
  <article class="card" data-v="b" data-status="${task.status}" data-task-id="${task.id}" tabindex="0" aria-label="${task.title}" title="${task.title}">
    <div class="b-top">
      <span class="st-dot${task.status === 'running' ? ' live' : ''}" aria-hidden></span>
      <span class="title b-title">${task.title}</span>
      ${renderPrio(task)}
      ${right}
    </div>
    <div class="b-grid">
      <span class="b-ws" title="工作区：${task.workspace}"><i class="ws-dot" style="${wsStyle(task.wsTone)}" aria-hidden></i><span class="ws-name">${task.workspace}</span></span>
      <span class="b-c round">第${task.round}轮</span>
      <span class="b-c steps">${task.steps === null ? '—' : `${task.steps}步`}</span>
      <span class="b-c cap" title="${task.capabilityNote}">${task.capability === '0/0' ? '未选' : task.capability}</span>
      <span class="b-c time">${task.time.slice(6)}</span>
      ${renderActs(task)}
    </div>
  </article>`
}

/* ------------------------------------------------- 方案 C · 焦点强化 */
function cardC(task) {
  const run = task.elapsed
    ? `<span class="c-run"><span class="lbl">已运行</span><span class="num">${task.elapsed}</span></span>`
    : ''
  const round = showRound(task) ? `<span class="round">第 ${task.round} 轮</span>` : ''
  return `
  <article class="card" data-v="c" data-status="${task.status}" data-task-id="${task.id}" tabindex="0" aria-label="${task.title}">
    <span class="c-topline${task.status === 'running' ? ' live' : ''}" aria-hidden></span>
    <div class="c-status">
      <span class="st-dot${task.status === 'running' ? ' live' : ''}" aria-hidden></span>
      <span class="st-label">${task.statusLabel}</span>
      ${renderPrio(task)}
      ${round}
      ${run}
    </div>
    <span class="title c-title">${task.title}</span>
    <div class="c-foot">
      ${task.steps === null ? '' : `<span class="steps">${task.steps} 步</span>`}
      <span class="ws" title="${task.workspace}"><i class="ws-dot" style="${wsStyle(task.wsTone)}" aria-hidden></i><span class="ws-name">${task.workspace}</span></span>
      ${task.badges.filter(b => b.tone !== 'queued').map(b => `<span class="badge" data-tone="${b.tone}">${b.label}</span>`).join('')}
    </div>
    <div class="c-ribbon">
      <span class="st-dot" aria-hidden></span>
      <span class="v">${task.time}</span>
      <span><span class="k cap-label">能力 </span><span class="v">${task.capability}</span></span>
      ${renderActs(task)}
    </div>
  </article>`
}

const RENDER = { cur: cardCurrent, a: cardA, b: cardB, c: cardC }

/* ------------------------------------------------------------- 列 / 画布 */
function renderColumn({ variant, tasks = TASKS, title = '运行中', count, force = false }) {
  const cards = tasks
    .map(t => RENDER[variant](t))
    .map(html => (force ? html.replace('class="card"', 'class="card force"') : html))
    .join('')
  return `
  <section class="board" aria-label="${title}列">
    <header class="board-head">
      <span class="dot" aria-hidden></span>
      <span class="name">${title}</span>
      <span class="count">${count ?? tasks.length}</span>
    </header>
    <div class="board-body" data-variant="${variant}">${cards}</div>
  </section>`
}

function mountBoard(el, opts) {
  el.innerHTML = renderColumn(opts)
  const body = el.querySelector('.board-body')
  if (body !== null && opts.report) {
    const cards = [...body.children]
    const gaps = Math.max(0, cards.length - 1) * 8
    const total = cards.reduce((sum, c) => sum + c.getBoundingClientRect().height, 0) + gaps
    opts.report(Math.round(total), Math.round(cards[0]?.getBoundingClientRect().height ?? 0))
  }
}

/* --------------------------------------------------------------- 页面装配 */
function parseQuery() {
  const q = new URLSearchParams(location.search)
  return {
    width: Number(q.get('w') ?? 0),
    force: q.get('state') === 'hover',
    ui: q.get('ui') !== '0',
    variant: q.get('v') ?? '',
    data: q.get('data') ?? 'default',
    solo: q.get('solo') === '1',
    one: q.get('one') === '1',
  }
}

function initVariantPage() {
  const variant = document.body.dataset.variant
  const q = parseQuery()
  const width = q.width > 0 ? q.width : 300
  const board = document.getElementById('board')
  const noteEl = document.getElementById('board-note')
  if (board === null) return
  board.style.setProperty('--col', `${width}px`)
  // 量一份同列宽的「现状」卡作为对照（不显示，只取总高）
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;left:-9999px;top:0'
  probe.style.setProperty('--col', `${width}px`)
  probe.innerHTML = renderColumn({ variant: 'cur' })
  document.body.append(probe)
  const curCards = [...probe.querySelectorAll('.card')].map(card => card.getBoundingClientRect().height)
  const curTotal = Math.round(curCards.reduce((sum, h) => sum + h, 0) + Math.max(0, curCards.length - 1) * 8)
  probe.remove()

  mountBoard(board, {
    variant,
    tasks: q.one ? [TASKS[0]] : TASKS,
    force: q.force,
    report: (total, cardH) => {
      if (noteEl !== null) {
        noteEl.innerHTML = `<b>${TASKS.length} 张卡 · 总高 ${total}px</b>（单卡 ${cardH}px，列宽 ${width}px）· 同一份数据的现状列总高 ${curTotal}px`
      }
    },
  })
  // 控制条
  const bar = document.getElementById('toolbar')
  if (bar !== null) {
    bar.hidden = !q.ui
    bar.querySelectorAll('[data-w]').forEach(btn => {
      btn.dataset.on = String(Number(btn.dataset.w) === width)
      btn.addEventListener('click', () => {
        const next = new URLSearchParams(location.search)
        next.set('w', btn.dataset.w)
        location.search = next.toString()
      })
    })
    bar.querySelectorAll('[data-state]').forEach(btn => {
      btn.dataset.on = String((btn.dataset.state === 'hover') === q.force)
      btn.addEventListener('click', () => {
        const next = new URLSearchParams(location.search)
        if (btn.dataset.state === 'hover') next.set('state', 'hover')
        else next.delete('state')
        location.search = next.toString()
      })
    })
  }
  // 悬停态用于截图：真实交互仍由 CSS :hover 完成
  if (q.force) document.body.dataset.force = 'true'
  // 只截看板列（去掉页头与说明侧栏），用于对比画廊
  if (q.solo) document.body.dataset.solo = 'true'
}

function initIndex() {
  document.querySelectorAll('[data-mount]').forEach(el => {
    const [variant, width, mode] = el.dataset.mount.split(':')
    el.style.setProperty('--col', `${width}px`)
    mountBoard(el, {
      variant,
      tasks: mode === 'primary' ? [TASKS[0]] : TASKS,
      force: mode === 'hover',
      report: null,
    })
  })
}

if (document.body.dataset.page === 'variant') initVariantPage()
if (document.body.dataset.page === 'index') initIndex()
