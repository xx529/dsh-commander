'use strict'

/* ==========================================================================
   指挥官设置重设计原型
   方案 A / B / C 共用状态与模块数据，布局与导航各自实现。
   纯本地模拟：无 Host、无持久化、无网络。
   ========================================================================== */

const app = document.getElementById('app')
const protoBar = document.getElementById('proto-bar')
const toastRoot = document.getElementById('toast-root')
const modalRoot = document.getElementById('modal-root')

const MODULES = [
  { id: 'commander', label: '指挥官', nav: '绑定与验收', icon: 'command', title: '指挥官', desc: '绑定指挥官的 DSH 会话，并设置验收权限。' },
  { id: 'rotation', label: '会话轮换', nav: '换任与交接简报', icon: 'rotate', title: '会话轮换', desc: '按周期把指挥官换到新会话；旧会话保留，可随时绑回。' },
  { id: 'workspace', label: '工作区', nav: '允许范围与默认', icon: 'folder', title: '工作区', desc: '勾选允许派发的工作区，并设置摘要、能力策略与权限默认值。' },
  { id: 'dispatch', label: '派发设置', nav: '自动派发与阈值', icon: 'send', title: '派发设置', desc: 'Jev 判断任务落到哪个工作区；自动派发只在两段概率都达到阈值时生效。' },
  { id: 'appearance', label: '外观', nav: '入口与浮球', icon: 'palette', title: '外观', desc: '控制浮窗入口、主题与浮球动效；部分选项需要重启 DSH。' },
]
const MODULE_MAP = Object.fromEntries(MODULES.map((item) => [item.id, item]))
const MODULE_IDS = MODULES.map((item) => item.id)
const VALID_VARIANTS = ['A', 'B', 'C']

const SESSIONS = [
  { id: 'ses_cmdr_8f31a2', title: '指挥官 · 主', meta: '当前绑定 · 2 分钟前活动 · 上下文 18%' },
  { id: 'ses_7c21d0', title: '结算导出修复', meta: '2 小时前活动 · 上下文 41%' },
  { id: 'ses_4a9e12', title: '', meta: '昨天 · 上下文 63%' },
]

const DEFAULT_DATA = {
  commander: {
    bound: true,
    workspacePick: 'htdot',
    workspaceId: 'htdot',
    workspaceName: 'HtDot',
    sessionId: 'ses_cmdr_8f31a2',
    provider: 'DeepSeek',
    model: 'deepseek-v4',
    reasoningEffort: 'high',
    agentPreset: 'standard',
    accept: true,
    advancedOpen: false,
    pickerOpen: false,
    selectedSessionId: 'ses_7c21d0',
  },
  rotation: {
    enabled: true,
    periodDays: 2,
    userTail: true,
    toolAudit: true,
    advancedOpen: false,
    generation: 3,
    currentSince: '2026-12-02 09:30',
    dueAt: '2026-12-06 09:30',
    due: false,
    lastError: null,
    former: [
      { gen: 2, id: 'ses_cmdr_6b2e91', startedAt: '2026-11-28 10:12', retiredAt: '2026-12-02 09:30', status: 'retired' },
      { gen: 1, id: 'ses_cmdr_31a7c4', startedAt: '2026-11-20 14:05', retiredAt: '2026-11-28 10:12', status: 'retired' },
    ],
  },
  workspaces: [
    {
      id: 'htdot', name: 'HtDot', path: '~/Documents/GitHub/HtDot',
      allowed: true, summary: '电商后台：订单、结算、导出链路',
      policy: 'auto', permissionPreset: 'workspace-write', source: 'manual', expanded: false,
    },
    {
      id: 'mira', name: 'Mira', path: '~/Documents/GitHub/Mira',
      allowed: true, summary: '知识库与检索：RAG、索引、文档站',
      policy: 'inherit', permissionPreset: '', source: 'model', expanded: false,
    },
    {
      id: 'live', name: 'Live', path: '~/Documents/GitHub/Live',
      allowed: false, summary: '直播中台：埋点、抽奖、回放',
      policy: 'inherit', permissionPreset: 'read-only', source: 'manual', expanded: false,
    },
  ],
  dispatch: {
    auto: false,
    endpoint: 'https://api.typesafe.ai/v1/systemone',
    model: 'jev-latest',
    apiKeyEnv: 'JEV_API_KEY',
    pWorkspace: 0.82,
    pSession: 0.70,
    timeoutMs: 8000,
    confirmTimeout: 30,
    advancedOpen: false,
    testing: false,
    test: { kind: 'ok', latencyMs: 412, model: 'jev-latest', at: '刚刚' },
  },
  appearance: {
    theme: 'follow',
    entry: true,
    nativeShell: true,
    orbActivity: 'f',
    includeQueued: false,
    advancedOpen: false,
  },
}

const clone = (value) => JSON.parse(JSON.stringify(value))
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
const icon = (name, cls = 'icon') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`
const parameter = (name) => new URLSearchParams(location.search).get(name)

let state = {
  variant: 'B',
  module: 'commander',
  activeSection: 'commander',
  shot: false,
  data: clone(DEFAULT_DATA),
  baseline: clone(DEFAULT_DATA),
  dirty: { commander: false, rotation: false, workspace: false, dispatch: false, appearance: false },
  saving: { commander: false, rotation: false, workspace: false, dispatch: false, appearance: false },
  savedAt: { commander: null, rotation: null, workspace: null, dispatch: null, appearance: null },
  errors: { commander: [], rotation: [], workspace: [], dispatch: [], appearance: [] },
  restartPending: false,
  capabilityInstalled: true,
  modal: null,
  pendingScroll: null,
  resetScroll: false,
  scrollTarget: null,
  focus: null,
}

let toastTimer = 0

function initFromUrl() {
  const variant = parameter('variant')
  state.variant = VALID_VARIANTS.includes(variant) ? variant : 'B'
  state.shot = parameter('shot') === '1'
  if (parameter('capability') === 'off') state.capabilityInstalled = false
  const moduleId = parameter('module')
  state.module = MODULE_IDS.includes(moduleId) ? moduleId : 'commander'
  state.activeSection = state.module
  if (state.variant === 'C' && state.module !== 'commander') state.pendingScroll = state.module
  const ws = parameter('ws')
  if (ws) {
    const row = state.data.workspaces.find((item) => item.id === ws)
    if (row) row.expanded = true
  }
  if (parameter('advanced') === '1') {
    const target = state.data[state.module]
    if (target && Object.prototype.hasOwnProperty.call(target, 'advancedOpen')) target.advancedOpen = true
  }
  if (parameter('picker') === '1') state.data.commander.pickerOpen = true
  if (parameter('theme') === 'light') state.data.appearance.theme = 'light'
  state.scrollTarget = parameter('scroll')
  state.focus = parameter('focus')
  state.baseline = clone(state.data)
  state.baseline.workspace = clone(state.data.workspaces)
  if (parameter('dirty') === '1') {
    state.data.commander.provider = 'tokfans'
    state.dirty.commander = true
  }
}

const activeModule = () => (state.variant === 'C' ? state.activeSection : state.module)
const dataKey = (mod) => (mod === 'workspace' ? 'workspaces' : mod)
const effectiveTheme = () => (state.data.appearance.theme === 'light' ? 'light' : 'dark')
const modOf = (path) => {
  const root = String(path).split('.')[0]
  return root === 'workspaces' ? 'workspace' : root
}
const dirtyCount = () => Object.values(state.dirty).filter(Boolean).length
const savedText = (mod) => (state.savedAt[mod] ? `上次保存 ${formatTime(state.savedAt[mod])}` : '')

function nowStamp() {
  const date = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatTime(value) {
  const date = new Date(value)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function getPath(path) {
  const [root, id, field] = String(path).split('.')
  if (root === 'workspaces') return state.data.workspaces.find((item) => item.id === id)?.[field]
  return state.data[root]?.[id]
}

function setPath(path, value) {
  const [root, id, field] = String(path).split('.')
  if (root === 'workspaces') {
    const row = state.data.workspaces.find((item) => item.id === id)
    if (row) row[field] = value
    return
  }
  if (state.data[root]) state.data[root][id] = value
}

function errorFor(mod, path) {
  return (state.errors[mod] ?? []).find((item) => item.path === path)?.message ?? ''
}

function markDirty(mod) {
  state.dirty[mod] = true
  state.errors[mod] = []
}

function flash(kind, text) {
  window.clearTimeout(toastTimer)
  toastRoot.innerHTML = `<div class="toast" data-kind="${kind}" role="status">${icon(kind === 'ok' ? 'check' : kind === 'error' ? 'alert' : 'info')}<span>${esc(text)}</span></div>`
  toastTimer = window.setTimeout(() => { toastRoot.innerHTML = '' }, 3000)
}

function render(options = {}) {
  const scrolls = {}
  if (options.preserveScroll) {
    document.querySelectorAll('.vA-scroll, .vB-scroll, .vC-scroll').forEach((node) => { scrolls[node.className] = node.scrollTop })
  }
  document.documentElement.dataset.theme = effectiveTheme()
  app.dataset.variant = state.variant
  app.innerHTML = shell()
  document.body.dataset.shot = state.shot ? 'true' : 'false'
  protoBar.hidden = state.shot
  if (options.preserveScroll) {
    document.querySelectorAll('.vA-scroll, .vB-scroll, .vC-scroll').forEach((node) => {
      if (scrolls[node.className] !== undefined) node.scrollTop = scrolls[node.className]
    })
  }
  afterRender()
  renderModal()
  syncProto()
  syncUrl()
}

function afterRender() {
  if (state.variant === 'C') {
    const scroller = document.querySelector('.vC-scroll')
    if (scroller) scroller.addEventListener('scroll', onCScroll, { passive: true })
    if (state.pendingScroll) {
      const target = state.pendingScroll
      state.pendingScroll = null
      requestAnimationFrame(() => scrollToSection(target, false))
    } else {
      updateAnchor()
    }
  } else {
    updateAnchor()
    if (state.resetScroll) {
      const scroller = document.querySelector('.vA-scroll, .vB-scroll')
      if (scroller) scroller.scrollTop = 0
    }
  }
  if (state.scrollTarget === 'advanced') {
    const target = document.querySelector('.vB-scroll .disclosure, .vA-scroll .disclosure')
    const scroller = document.querySelector('.vB-scroll, .vA-scroll')
    if (target && scroller) {
      const card = target.closest('.b-card, .panel') ?? target
      scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 14
    }
  }
  state.scrollTarget = null
  if (state.focus) {
    const target = document.querySelector(`[data-focus="${state.focus}"]`)
    const scroller = document.querySelector('.vB-scroll, .vA-scroll, .vC-scroll')
    if (target && scroller) {
      scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 14
    }
    state.focus = null
  }
  if (state.resetScroll) state.resetScroll = false
  refreshChrome()
}

function syncProto() {
  document.querySelectorAll('.proto-schemes button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.variant === state.variant))
  })
}

function syncUrl() {
  if (state.shot) return
  const query = new URLSearchParams()
  query.set('variant', state.variant)
  if (state.module !== 'commander') query.set('module', state.module)
  if (state.data.appearance.theme === 'light') query.set('theme', 'light')
  if (!state.capabilityInstalled) query.set('capability', 'off')
  const next = `${location.pathname}?${query.toString()}`
  try { history.replaceState(null, '', next) } catch { /* file URL, ignore */ }
}

/* ------------------------------------------------------------------ chrome */

function sidebar() {
  const items = [
    ['通用', 'monitor'],
    ['外观', 'palette'],
    ['模型与密钥', 'chip'],
    ['插件', 'link'],
    ['指挥官', 'command', true],
    ['快捷键', 'terminal'],
    ['关于', 'info'],
  ]
  const count = dirtyCount()
  return `
  <aside class="dsh-sidebar" aria-label="DSH 设置导航">
    <button type="button" class="side-back" data-action="other-settings">${icon('arrow-left')}<span>返回工作台</span></button>
    <div class="side-caption">DSH 设置</div>
    <nav class="side-nav">
      ${items.map(([label, iconName, active]) => `
        <button type="button" class="side-item" ${active ? 'aria-current="true"' : ''} data-action="other-settings">
          ${icon(iconName)}<span>${label}</span>${active && count > 0 ? `<span class="side-badge">${count}</span>` : ''}
        </button>`).join('')}
    </nav>
    <div class="side-footer">
      <div class="side-version"><strong>dsh-commander</strong><br>v0.2.38 · DSH 深色</div>
      <div class="side-conn"><span class="dot live" style="color:var(--success)"></span><span>SSE 实时同步</span></div>
    </div>
  </aside>`
}

function appbar() {
  const count = dirtyCount()
  return `
  <header class="appbar">
    <span class="brand-mark">${icon('command')}</span>
    <span class="brand-name">DeepSeek Harness</span>
    <span class="appbar-sep"></span>
    <span class="appbar-page">设置</span>
    <span class="appbar-fill"></span>
    <div class="appbar-meta">
      <span class="appbar-hint"><kbd>⌘</kbd><kbd>S</kbd> 保存当前模块</span>
      <button type="button" class="pill" data-tone="warning" data-action="jump-unsaved" data-unsaved-count ${count === 0 ? 'hidden' : ''}>
        <span class="dot"></span><span data-unsaved-text>未保存 ${count}</span>
      </button>
      <button type="button" class="btn" data-variant="ghost" data-size="sm" data-action="help" title="帮助与文档">${icon('doc')}<span class="link-optional">文档</span></button>
    </div>
  </header>`
}

function pageHead() {
  const binding = state.data.commander.bound
  const generation = state.data.rotation.generation
  const count = dirtyCount()
  return `
  <div class="page-head">
    <div>
      <div class="page-crumb">DSH ${icon('chevron-right')} 设置 ${icon('chevron-right')} 指挥官</div>
      <h1 class="page-title">指挥官设置</h1>
      <div class="page-sub">绑定、轮换、工作区、派发与外观，五项配置集中在这里。</div>
    </div>
    <div class="page-meta">
      ${state.variant !== 'B' ? `<span class="pill" data-tone="warning">历史对照 · 方案 ${state.variant}</span>` : ''}
      <span class="pill" data-tone="${binding ? 'success' : 'warning'}">
        <span class="dot"></span>${binding ? `已绑定 · 第 ${generation} 任` : '未绑定'}
      </span>
      <span class="pill" data-desktop="true"><span class="dot live" style="color:var(--success)"></span>实时同步</span>
      <button type="button" class="pill" data-tone="warning" data-action="jump-unsaved" data-unsaved-count ${count === 0 ? 'hidden' : ''}>
        <span class="dot"></span><span data-unsaved-text>未保存 ${count}</span>
      </button>
    </div>
  </div>`
}

function shell() {
  return `${appbar()}<div class="shell">${sidebar()}<main class="main">${pageHead()}${variantBody()}</main></div>`
}

function variantBody() {
  if (state.variant === 'A') return bodyA()
  if (state.variant === 'B') return bodyB()
  return bodyC()
}

function moduleMeta(mod) {
  const c = state.data.commander
  const r = state.data.rotation
  const d = state.data.dispatch
  const a = state.data.appearance
  const allowed = state.data.workspaces.filter((row) => row.allowed).length
  if (mod === 'commander') {
    return `<span class="pill" data-tone="${c.bound ? 'success' : 'warning'}"><span class="dot"></span>${c.bound ? '已绑定' : '未绑定'}</span><span class="pill">第 ${state.data.rotation.generation} 任</span>`
  }
  if (mod === 'rotation') {
    return `<span class="pill" data-tone="brand">${r.enabled ? `第 ${r.generation} 任` : '轮换已关闭'}</span><span class="pill">${r.enabled ? `每 ${r.periodDays} 天` : '仅手动绑定'}</span>`
  }
  if (mod === 'workspace') {
    return `<span class="pill">${state.data.workspaces.length} 个工作区</span><span class="pill" data-tone="${allowed > 0 ? 'success' : 'warning'}">${allowed} 个允许派发</span>`
  }
  if (mod === 'dispatch') {
    return `<span class="pill" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动派发' : '需确认'}</span><span class="pill">阈值 ${d.pWorkspace.toFixed(2)} / ${d.pSession.toFixed(2)}</span>`
  }
  return `<span class="pill">${a.theme === 'light' ? '浅色' : a.theme === 'dark' ? '深色' : '跟随 DSH'}</span><span class="pill" data-tone="${state.restartPending ? 'warning' : 'success'}">${state.restartPending ? '待重启' : '已生效'}</span>`
}

function dirtyBadge(mod) {
  return `<span class="badge" data-tone="warning" data-mod-dirty="${mod}" ${state.dirty[mod] ? '' : 'hidden'}>未保存</span>`
}

/* ------------------------------------------------------------------ A layout */

function bodyA() {
  const mod = MODULE_MAP[state.module]
  return `
  <div class="vA-workspace">
    <aside class="vA-nav" aria-label="指挥官设置模块">
      <div class="vA-nav-head">
        <span class="avatar">${icon('command')}</span>
        <div class="vA-nav-copy">
          <div class="vA-nav-title">指挥官</div>
          <div class="vA-nav-sub">五项配置</div>
        </div>
      </div>
      <nav class="vA-nav-list">
        ${MODULES.map((item) => `
          <button type="button" class="vA-item" ${item.id === state.module ? 'aria-current="true"' : ''} data-action="set-module" data-module="${item.id}">
            ${icon(item.icon)}
            <span class="vA-item-copy">
              <span class="vA-item-label">${item.label}</span>
              <span class="vA-item-desc">${item.nav}</span>
            </span>
            <span class="vA-item-mark" data-dirty-dot="${item.id}" data-dirty="${state.dirty[item.id]}"></span>
          </button>`).join('')}
      </nav>
      <div class="vA-nav-foot">
        <div class="note">${icon('info')}<span>保存按模块生效，不会改动其他分区。</span></div>
      </div>
    </aside>
    <section class="vA-main">
      <div class="vA-module-head">
        <div>
          <h2 class="vA-module-title">${mod.title}</h2>
          <div class="vA-module-desc">${mod.desc}</div>
        </div>
        <div class="vA-module-meta">${moduleMeta(mod.id)}${dirtyBadge(mod.id)}</div>
      </div>
      <div class="vA-scroll" id="a-scroll"><div class="vA-inner">${moduleBodyA(state.module)}</div></div>
      <div class="savebar" data-savebar>${savebarInner(state.module, false)}</div>
    </section>
  </div>`
}

/* ------------------------------------------------------------------ B layout */

function bodyB() {
  const mod = MODULE_MAP[state.module]
  return `
  <div class="vB-main">
    <div class="vB-tabs" role="tablist" aria-label="指挥官设置模块">
      ${MODULES.map((item) => `
        <button type="button" class="vB-tab" role="tab" aria-selected="${item.id === state.module}" ${item.id === state.module ? 'aria-current="true"' : ''} data-action="set-module" data-module="${item.id}" aria-controls="b-panel">
          ${icon(item.icon)}<span>${item.label}</span>
          <span class="tab-dot" data-dirty-dot="${item.id}" data-dirty="${state.dirty[item.id]}" ${state.dirty[item.id] ? '' : 'hidden'}></span>
        </button>`).join('')}
    </div>
    <div class="vB-scroll" id="b-scroll">
      <div class="vB-inner" id="b-panel" role="tabpanel">
        <div class="b-module-head">
          <h2 class="b-module-title">${mod.title}</h2>
          <p class="b-module-desc">${mod.desc}</p>
          <div class="row wrap" style="margin-top:9px">${moduleMeta(mod.id)}${dirtyBadge(mod.id)}</div>
        </div>
        ${moduleBodyB(state.module)}
      </div>
    </div>
    <div class="vB-savebar" data-savebar>${savebarInner(state.module, false)}</div>
  </div>`
}

/* ------------------------------------------------------------------ C layout */

function bodyC() {
  return `
  <div class="vC-main">
    <div class="vC-scroll" id="c-scroll">
      <div class="vC-inner">
        <div class="c-intro">
          <h2 class="c-intro-title">全部设置</h2>
          <p class="c-intro-desc">一页看完五项配置。右侧锚点直达分区，保存按分区生效，不会一次提交全部更改。</p>
          <div class="c-intro-meta">
            <span class="pill"><span class="dot"></span>5 个分区</span>
            <span class="pill" data-tone="success"><span class="dot"></span>${state.data.commander.bound ? '已绑定' : '未绑定'}</span>
            <span class="pill">按分区保存</span>
          </div>
        </div>
        ${cSection('commander', commanderC())}
        ${cSection('rotation', rotationC())}
        ${cSection('workspace', workspaceC())}
        ${cSection('dispatch', dispatchC())}
        ${cSection('appearance', appearanceC())}
      </div>
    </div>
    <aside class="c-anchor" aria-label="本页分区导航">
      <div class="c-anchor-label">本页</div>
      <div class="c-anchor-list">
        ${MODULES.map((item) => `
          <button type="button" class="c-anchor-item" data-action="scroll-section" data-section="${item.id}" data-active="${state.activeSection === item.id}" aria-current="${state.activeSection === item.id ? 'true' : 'false'}" data-dirty="${state.dirty[item.id]}">
            <span class="c-anchor-dot"></span><span>${item.label}</span>
          </button>`).join('')}
      </div>
      <div class="c-anchor-fill"></div>
      <div class="c-anchor-foot">${icon('info')}<br>未保存的分区会在锚点和标题旁标出。保存只提交当前分区。</div>
    </aside>
    <div class="c-dock" data-savebar>${savebarInner(state.activeSection, true)}</div>
  </div>`
}

function cSection(mod, body) {
  const item = MODULE_MAP[mod]
  return `
  <section class="c-section" id="sec-${mod}" data-section="${mod}">
    <div class="c-section-head">
      <div>
        <h2 class="c-section-title">${icon(item.icon)}${item.label}</h2>
        <p class="c-section-desc">${item.desc}</p>
      </div>
      <div class="c-section-meta">${dirtyBadge(mod)}</div>
    </div>
    ${body}
  </section>`
}

function cRow({ label, hint, control, required = false, wide = false, center = false, error = '' }) {
  return `
  <div class="c-row" ${wide ? 'data-wide="true"' : ''} ${center ? 'data-center="true"' : ''}>
    <div class="c-row-copy">
      <div class="c-row-label">${label}${required ? '<span class="req">*</span>' : ''}</div>
      ${hint ? `<div class="c-row-hint">${hint}</div>` : ''}
    </div>
    <div class="c-row-control">
      ${control}
      ${error ? `<div class="field-error" style="margin-top:5px">${icon('alert')}${esc(error)}</div>` : ''}
    </div>
  </div>`
}

/* ------------------------------------------------------------------ savebar */

function savebarInner(mod, dock) {
  const dirty = state.dirty[mod]
  const saving = state.saving[mod]
  const errors = state.errors[mod].length
  const stateText = errors > 0 ? `${errors} 项需要修正` : dirty ? '有未保存的更改' : '所有更改已保存'
  return `
  ${dock ? `<span class="c-dock-section">${MODULE_MAP[mod].label}</span>` : ''}
  <div class="save-state" data-dirty="${dirty}" data-error="${errors > 0}">
    <span class="dot"></span>
    <span class="state-text">${stateText}${savedText(mod) ? `<span class="save-extra"> · ${savedText(mod)}</span>` : ''}</span>
  </div>
  <span class="savebar-fill"></span>
  <button type="button" class="btn" data-variant="ghost" data-size="sm" data-action="discard" data-mod="${mod}" ${!dirty || saving ? 'disabled' : ''}>放弃</button>
  <button type="button" class="btn" data-variant="primary" data-action="save" data-mod="${mod}" ${!dirty || saving ? 'disabled' : ''}>
    ${saving ? '<span class="spinner"></span>保存中' : dirty ? '保存更改' : '已保存'}
  </button>`
}

/* ------------------------------------------------------------------ refresh */

function refreshChrome() {
  const count = dirtyCount()
  document.querySelectorAll('[data-unsaved-count]').forEach((node) => {
    node.hidden = count === 0
    const text = node.querySelector('[data-unsaved-text]')
    if (text) text.textContent = `未保存 ${count}`
  })
  document.querySelectorAll('[data-dirty-dot]').forEach((node) => {
    const dirty = Boolean(state.dirty[node.dataset.dirtyDot])
    node.dataset.dirty = String(dirty)
    if (node.classList.contains('tab-dot')) node.hidden = !dirty
  })
  document.querySelectorAll('[data-mod-dirty]').forEach((node) => {
    node.hidden = !state.dirty[node.dataset.modDirty]
  })
  document.querySelectorAll('.c-anchor-item').forEach((node) => {
    const id = node.dataset.section
    node.dataset.active = String(id === state.activeSection)
    node.setAttribute('aria-current', id === state.activeSection ? 'true' : 'false')
    node.dataset.dirty = String(state.dirty[id])
  })
  const bar = document.querySelector('[data-savebar]')
  if (bar) bar.innerHTML = savebarInner(activeModule(), state.variant === 'C')
}

function updateAnchor() {
  document.querySelectorAll('.c-anchor-item').forEach((node) => {
    const id = node.dataset.section
    node.dataset.active = String(id === state.activeSection)
    node.setAttribute('aria-current', id === state.activeSection ? 'true' : 'false')
    node.dataset.dirty = String(state.dirty[id])
  })
}

function onCScroll() {
  const scroller = document.querySelector('.vC-scroll')
  if (!scroller) return
  const line = scroller.getBoundingClientRect().top + 64
  let current = MODULE_IDS[0]
  for (const id of MODULE_IDS) {
    const section = document.getElementById(`sec-${id}`)
    if (section && section.getBoundingClientRect().top <= line) current = id
  }
  if (current !== state.activeSection) {
    state.activeSection = current
    state.module = current
    refreshChrome()
  }
}

function scrollToSection(id, smooth = true) {
  const scroller = document.querySelector('.vC-scroll')
  const section = document.getElementById(`sec-${id}`)
  if (!scroller || !section) return
  const top = scroller.scrollTop + section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8
  scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
  state.activeSection = id
  state.module = id
  refreshChrome()
  syncUrl()
}

/* ------------------------------------------------------------------ toast / modal */

function renderModal() {
  if (!state.modal) { modalRoot.innerHTML = ''; return }
  if (state.modal.type === 'rotate') {
    modalRoot.innerHTML = `
    <div class="modal-backdrop" data-action="close-modal">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rotate-title">
        <div class="modal-head">
          <span class="modal-icon">${icon('rotate')}</span>
          <div>
            <div class="modal-title" id="rotate-title">立即换任？</div>
            <div class="modal-desc">新会话会收到一份确定性交接简报：本周期任务、未完成项与最近原话。旧会话退役保留，可随时绑回。定时任务会跟随新会话。</div>
          </div>
        </div>
        <div class="modal-body">
          <div class="note" data-tone="warning">${icon('alert')}<span>当前是第 ${state.data.rotation.generation} 任。换任后立即生效，不会等待下一个轮换周期。</span></div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" data-action="close-modal">取消</button>
          <button type="button" class="btn" data-variant="danger" data-action="confirm-rotate">${icon('rotate')}立即换任</button>
        </div>
      </div>
    </div>`
  }
}

/* ------------------------------------------------------------------ url init */

/* ------------------------------------------------------------------ events */

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]')
  if (!target) return
  const action = target.dataset.action
  if (action === 'close-modal' && target.classList.contains('modal-backdrop') && event.target !== target) return
  if (action === 'switch-variant') {
    const variant = target.dataset.variant
    if (!VALID_VARIANTS.includes(variant) || variant === state.variant) return
    state.variant = variant
    state.module = state.variant === 'C' ? state.activeSection : state.module
    if (state.variant === 'C') state.pendingScroll = state.module
    state.resetScroll = true
    render()
    return
  }
  if (action === 'set-module') {
    const moduleId = target.dataset.module
    if (!MODULE_IDS.includes(moduleId)) return
    state.module = moduleId
    state.activeSection = moduleId
    state.resetScroll = true
    if (state.variant === 'C') state.pendingScroll = moduleId
    render()
    return
  }
  if (action === 'scroll-section') {
    const section = target.dataset.section
    if (MODULE_IDS.includes(section)) scrollToSection(section)
    return
  }
  if (action === 'jump-unsaved') {
    const first = MODULE_IDS.find((id) => state.dirty[id])
    if (!first) { flash('info', '没有未保存的更改'); return }
    if (state.variant === 'C') scrollToSection(first)
    else { state.module = first; state.activeSection = first; state.resetScroll = true; render() }
    return
  }
  if (action === 'save') { saveModule(target.dataset.mod); return }
  if (action === 'discard') { discardModule(target.dataset.mod); return }
  if (action === 'toggle-advanced') {
    const mod = target.dataset.mod
    state.data[mod].advancedOpen = !state.data[mod].advancedOpen
    render()
    return
  }
  if (action === 'toggle-switch') {
    const path = target.dataset.path
    const mod = modOf(path)
    setPath(path, !getPath(path))
    markDirty(mod)
    render()
    return
  }
  if (action === 'toggle-ws') {
    const row = state.data.workspaces.find((item) => item.id === target.dataset.id)
    if (row) { row.expanded = !row.expanded; render() }
    return
  }
  if (action === 'set-capability') {
    state.capabilityInstalled = target.dataset.installed === 'true'
    render()
    return
  }
  if (action === 'toggle-ws-allow') {
    const row = state.data.workspaces.find((item) => item.id === target.dataset.id)
    if (row) { row.allowed = !row.allowed; markDirty('workspace'); render() }
    return
  }
  if (action === 'toggle-picker') {
    state.data.commander.pickerOpen = !state.data.commander.pickerOpen
    if (state.data.commander.pickerOpen) {
      const current = SESSIONS.find((item) => item.id === state.data.commander.sessionId)
      state.data.commander.selectedSessionId = current?.id === 'ses_cmdr_8f31a2' ? 'ses_7c21d0' : state.data.commander.sessionId
    }
    render()
    return
  }
  if (action === 'select-session') {
    state.data.commander.selectedSessionId = target.dataset.id
    render()
    return
  }
  if (action === 'bind-selected') { bindSelected(); return }
  if (action === 'bind-new') { bindNew(); return }
  if (action === 'open-session') { flash('info', `打开会话 ${target.dataset.id ?? state.data.commander.sessionId}（原型不跳转）`); return }
  if (action === 'restore-former') { restoreFormer(target.dataset.id); return }
  if (action === 'rotate-now') {
    if (!state.data.rotation.enabled) { flash('info', '先启用轮换'); return }
    state.modal = { type: 'rotate' }
    renderModal()
    return
  }
  if (action === 'confirm-rotate') { confirmRotate(); return }
  if (action === 'close-modal') { state.modal = null; renderModal(); return }
  if (action === 'test-jev') { testJev(); return }
  if (action === 'reset-position') {
    state.restartPending = true
    flash('info', '已重置浮窗位置 · 重启 DSH 后生效')
    render()
    return
  }
  if (action === 'reset-prototype') { resetPrototype(); return }
  if (action === 'open-shot') {
    window.open(`${location.pathname}?variant=${state.variant}&module=${state.module}&shot=1`, '_blank')
    return
  }
  if (action === 'help') { flash('info', '原型内不接文档；生产可在页头放「查看文档」外链'); return }
  if (action === 'other-settings') { flash('info', '原型只覆盖「指挥官」设置分区'); return }
})

document.addEventListener('change', (event) => {
  const select = event.target.closest('[data-select]')
  if (!select) return
  const path = select.dataset.select
  const mod = modOf(path)
  let value = select.value
  if (path === 'rotation.periodDays') value = Number(value)
  if (path === 'commander.workspacePick') {
    setPath(path, value)
    const current = SESSIONS.find((item) => item.id === state.data.commander.sessionId)
    state.data.commander.selectedSessionId = current?.id ?? ''
    render()
    return
  }
  setPath(path, value)
  markDirty(mod)
  render()
})

document.addEventListener('input', (event) => {
  const range = event.target.closest('[data-range]')
  if (range) {
    const path = range.dataset.range
    const key = range.dataset.output
    const value = Number(range.value)
    setPath(path, value)
    markDirty(modOf(path))
    document.querySelectorAll(`[data-output-for="${key}"]`).forEach((node) => { node.textContent = value.toFixed(2) })
    document.querySelectorAll(`[data-flow-for="${key}"]`).forEach((node) => { node.textContent = value.toFixed(2) })
    refreshChrome()
    return
  }
  const input = event.target.closest('[data-model]')
  if (!input) return
  const path = input.dataset.model
  const raw = input.value
  const value = input.type === 'number' ? Number(raw) : raw
  setPath(path, value)
  markDirty(modOf(path))
  if (input.dataset.counterFor) {
    const counter = document.querySelector(`[data-counter-for="${input.dataset.counterFor}"]`)
    if (counter) {
      counter.textContent = `${raw.length}/500`
      counter.dataset.over = String(raw.length > 500)
      const labelCounter = document.querySelector(`[data-counter-label="${input.dataset.counterFor}"]`)
      if (labelCounter) labelCounter.textContent = `${raw.length}/500`
    }
  }
  refreshChrome()
})

document.addEventListener('keydown', (event) => {
  const tag = event.target.tagName
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-action][tabindex="0"]')) {
    event.preventDefault()
    event.target.click()
    return
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    saveModule(activeModule())
    return
  }
  if (event.key === 'Escape') {
    if (state.modal) { state.modal = null; renderModal(); return }
    if (state.data.commander.pickerOpen) { state.data.commander.pickerOpen = false; render(); return }
  }
  if (!typing && ['1', '2', '3'].includes(event.key)) {
    const variant = ['A', 'B', 'C'][Number(event.key) - 1]
    if (variant !== state.variant) {
      state.variant = variant
      state.module = state.variant === 'C' ? state.activeSection : state.module
      if (state.variant === 'C') state.pendingScroll = state.module
      state.resetScroll = true
      render()
    }
  }
})

/* ------------------------------------------------------------------ actions */

function bindSelected() {
  const c = state.data.commander
  const session = SESSIONS.find((item) => item.id === c.selectedSessionId)
  if (!c.workspacePick) { flash('error', '请先选择工作区'); return }
  if (!session) { flash('error', '请选择一个会话'); return }
  const workspace = state.data.workspaces.find((item) => item.id === c.workspacePick)
  c.bound = true
  c.sessionId = session.id
  c.workspaceId = c.workspacePick
  c.workspaceName = workspace?.name ?? c.workspacePick
  c.pickerOpen = false
  Object.assign(state.baseline.commander, {
    bound: c.bound, sessionId: c.sessionId, workspaceId: c.workspaceId,
    workspaceName: c.workspaceName, workspacePick: c.workspacePick,
    pickerOpen: false, selectedSessionId: c.selectedSessionId,
  })
  render()
  flash('ok', `已绑定到 ${session.title || '未命名会话'} · ${session.id}`)
}

function bindNew() {
  const c = state.data.commander
  if (!c.workspacePick) { flash('error', '请先选择工作区'); return }
  const workspace = state.data.workspaces.find((item) => item.id === c.workspacePick)
  const id = `ses_cmdr_${Math.random().toString(16).slice(2, 8)}`
  c.bound = true
  c.sessionId = id
  c.workspaceId = c.workspacePick
  c.workspaceName = workspace?.name ?? c.workspacePick
  c.pickerOpen = false
  Object.assign(state.baseline.commander, {
    bound: c.bound, sessionId: c.sessionId, workspaceId: c.workspaceId,
    workspaceName: c.workspaceName, workspacePick: c.workspacePick,
    pickerOpen: false, selectedSessionId: c.selectedSessionId,
  })
  render()
  flash('ok', '已创建并绑定新会话 · 未生成轮换交接简报')
}

function confirmRotate() {
  const r = state.data.rotation
  const c = state.data.commander
  const rotatedAt = nowStamp()
  r.former.unshift({
    gen: r.generation,
    id: c.sessionId,
    startedAt: r.currentSince || '未知',
    retiredAt: rotatedAt,
    status: 'retired',
  })
  r.generation += 1
  r.currentSince = rotatedAt
  r.dueAt = '2026-12-08 09:30'
  r.due = false
  c.sessionId = `ses_cmdr_${Math.random().toString(16).slice(2, 8)}`
  c.bound = true
  Object.assign(state.baseline.rotation, {
    generation: r.generation, currentSince: r.currentSince, former: clone(r.former),
    dueAt: r.dueAt, due: r.due,
  })
  Object.assign(state.baseline.commander, {
    bound: true, sessionId: c.sessionId, workspaceId: c.workspaceId,
    workspaceName: c.workspaceName, pickerOpen: false,
  })
  state.modal = null
  renderModal()
  render()
  flash('ok', `已换任到第 ${r.generation} 任 · 简报已注入 · 2 条定时任务已跟随`)
}

function testJev() {
  const d = state.data.dispatch
  if (!/^https?:\/\//.test(d.endpoint.trim())) {
    state.errors.dispatch = [{ path: 'dispatch.endpoint', message: 'Endpoint 需要以 http:// 或 https:// 开头' }]
    render()
    flash('error', 'Endpoint 格式不正确')
    return
  }
  d.testing = true
  render()
  window.setTimeout(() => {
    state.data.dispatch.testing = false
    state.data.dispatch.test = { kind: 'ok', latencyMs: 412, model: state.data.dispatch.model || 'jev-latest', at: '刚刚' }
    render({ preserveScroll: true })
    flash('ok', '连接成功 · 412ms · jev-latest')
  }, 850)
}

function restoreFormer(id) {
  const row = state.data.rotation.former.find((item) => item.id === id)
  if (!row) return
  const c = state.data.commander
  c.bound = true
  c.sessionId = row.id
  c.workspaceId = 'htdot'
  c.workspaceName = 'HtDot'
  c.workspacePick = 'htdot'
  Object.assign(state.baseline.commander, {
    bound: true, sessionId: c.sessionId, workspaceId: c.workspaceId,
    workspaceName: c.workspaceName, workspacePick: c.workspacePick,
    pickerOpen: false, selectedSessionId: c.selectedSessionId,
  })
  render()
  flash('ok', `已绑回第 ${row.gen} 任 · 不生成轮换交接简报`)
}

function validate(mod) {
  const errors = []
  if (mod === 'commander' && state.variant !== 'B') {
    if (state.data.commander.provider.trim() === '') errors.push({ path: 'commander.provider', message: 'Provider 不能为空' })
    if (state.data.commander.model.trim() === '') errors.push({ path: 'commander.model', message: '模型不能为空' })
  }
  if (mod === 'dispatch') {
    const d = state.data.dispatch
    if (!/^https?:\/\//.test(d.endpoint.trim())) errors.push({ path: 'dispatch.endpoint', message: 'Endpoint 需要以 http:// 或 https:// 开头' })
    if (d.model.trim() === '') errors.push({ path: 'dispatch.model', message: 'Jev 模型不能为空' })
    if (!Number.isFinite(d.timeoutMs) || d.timeoutMs < 500 || d.timeoutMs > 30000) errors.push({ path: 'dispatch.timeoutMs', message: '超时需要在 500 到 30000 毫秒之间' })
    if (!Number.isFinite(d.confirmTimeout) || d.confirmTimeout < 1 || d.confirmTimeout > 1440) errors.push({ path: 'dispatch.confirmTimeout', message: '确认超时需要在 1 到 1440 分钟之间' })
  }
  if (mod === 'workspace') {
    state.data.workspaces.forEach((row) => {
      if (row.summary.length > 500) errors.push({ path: `workspaces.${row.id}.summary`, message: `${row.name} 的摘要超过 500 字` })
    })
  }
  return errors
}

function saveModule(mod) {
  if (!MODULE_IDS.includes(mod) || state.saving[mod]) return
  const errors = validate(mod)
  if (errors.length > 0) {
    state.errors[mod] = errors
    render({ preserveScroll: true })
    flash('error', errors[0].message)
    window.setTimeout(() => {
      const field = document.querySelector(`[data-model="${errors[0].path}"], [data-select="${errors[0].path}"]`)
      if (field) field.focus()
    }, 30)
    return
  }
  const restartAfterSave = mod === 'appearance' && state.data.appearance.nativeShell !== state.baseline.appearance.nativeShell
  state.saving[mod] = true
  refreshChrome()
  window.setTimeout(() => {
    state.saving[mod] = false
    state.dirty[mod] = false
    state.errors[mod] = []
    state.savedAt[mod] = Date.now()
    state.baseline[mod] = clone(state.data[dataKey(mod)])
    if (restartAfterSave) state.restartPending = true
    render({ preserveScroll: true })
    flash('ok', restartAfterSave ? '已保存 · 重启 DSH 后生效' : `已保存 · ${MODULE_MAP[mod].label}`)
  }, 560)
}

function discardModule(mod) {
  if (!MODULE_IDS.includes(mod)) return
  state.data[dataKey(mod)] = clone(state.baseline[mod])
  state.dirty[mod] = false
  state.errors[mod] = []
  render({ preserveScroll: true })
  flash('info', `已放弃「${MODULE_MAP[mod].label}」的未保存更改`)
}

function resetPrototype() {
  state.data = clone(DEFAULT_DATA)
  state.baseline = clone(DEFAULT_DATA)
  state.baseline.workspace = clone(state.data.workspaces)
  state.dirty = { commander: false, rotation: false, workspace: false, dispatch: false, appearance: false }
  state.saving = { commander: false, rotation: false, workspace: false, dispatch: false, appearance: false }
  state.savedAt = { commander: null, rotation: null, workspace: null, dispatch: null, appearance: null }
  state.errors = { commander: [], rotation: [], workspace: [], dispatch: [], appearance: [] }
  state.restartPending = false
  state.modal = null
  state.module = 'commander'
  state.activeSection = 'commander'
  state.pendingScroll = state.variant === 'C' ? 'commander' : null
  state.resetScroll = true
  render()
  flash('info', '原型状态已重置')
}

/* ------------------------------------------------------------------ field atoms */

function options(list, selected) {
  return list.map(([value, label]) => `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`).join('')
}

function inputField({ label, path, value, placeholder = '', hint = '', required = false, optional = false, span = false, type = 'text', min, max, step, disabled = false, error = '' }) {
  const invalid = error ? ' aria-invalid="true"' : ''
  const numeric = type === 'number'
  return `
  <label class="field ${span ? 'span-2' : ''}">
    <span class="field-label">${label}${required ? '<span class="req">*</span>' : ''}${optional ? '<span class="optional">可选</span>' : ''}</span>
    <input class="control" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}"
      ${min !== undefined ? `min="${min}"` : ''} ${max !== undefined ? `max="${max}"` : ''} ${step !== undefined ? `step="${step}"` : ''}
      ${disabled ? 'disabled' : ''} ${invalid}
      data-model="${path}" data-mod="${modOf(path)}" ${numeric ? 'inputmode="numeric"' : ''}>
    ${hint ? `<span class="field-hint">${hint}</span>` : ''}
    ${error ? `<span class="field-error">${icon('alert')}${esc(error)}</span>` : ''}
  </label>`
}

function selectField({ label, path, value, list, hint = '', required = false, span = false, disabled = false, error = '' }) {
  const invalid = error ? ' aria-invalid="true"' : ''
  return `
  <label class="field ${span ? 'span-2' : ''}">
    <span class="field-label">${label}${required ? '<span class="req">*</span>' : ''}</span>
    <select class="control" ${disabled ? 'disabled' : ''} ${invalid} data-select="${path}" data-mod="${modOf(path)}">
      ${options(list, value)}
    </select>
    ${hint ? `<span class="field-hint">${hint}</span>` : ''}
    ${error ? `<span class="field-error">${icon('alert')}${esc(error)}</span>` : ''}
  </label>`
}

function textareaField({ label, path, value, hint = '', counterFor = '', maxLength = 500, span = true, rows = 3, placeholder = '', error = '' }) {
  return `
  <label class="field ${span ? 'span-2' : ''}">
    <span class="field-label">${label}<span class="optional" ${counterFor ? `data-counter-label="${counterFor}"` : ""}>${String(value).length}/${maxLength}</span></span>
    <textarea class="control" rows="${rows}" maxlength="${maxLength}" placeholder="${esc(placeholder)}"
      data-model="${path}" data-mod="${modOf(path)}" ${counterFor ? `data-counter-for="${counterFor}"` : ''} ${error ? 'aria-invalid="true"' : ''}>${esc(value)}</textarea>
    ${hint ? `<span class="field-hint">${hint}</span>` : ''}
    ${error ? `<span class="field-error">${icon('alert')}${esc(error)}</span>` : ''}
  </label>`
}

function switchButton({ path, checked, disabled = false, label = '', size = '', action = 'toggle-switch', id = '' }) {
  const attrs = action === 'toggle-ws-allow'
    ? `data-action="toggle-ws-allow" data-id="${id}"`
    : `data-action="toggle-switch" data-path="${path}" data-mod="${modOf(path)}"`
  return `<button type="button" class="switch" ${size ? `data-size="${size}"` : ''} role="switch" aria-checked="${checked}" aria-label="${esc(label)}" ${attrs} ${disabled ? 'disabled' : ''}></button>`
}

function toggleRow({ title, desc, path, checked, disabled = false, badge = '', action = 'toggle-switch', id = '', label = '' }) {
  return `
  <div class="toggle-row">
    <div class="toggle-copy">
      <div class="toggle-title">${title}${badge}</div>
      <div class="toggle-desc">${desc}</div>
    </div>
    <div class="toggle-side">${switchButton({ path, checked, disabled, label: label || title, action, id })}</div>
  </div>`
}

function advancedDisclosure(mod, label, body, hint = '可选') {
  const open = state.data[mod].advancedOpen
  return `
  <div class="disclosure">
    <button type="button" class="disclosure-toggle" aria-expanded="${open}" data-action="toggle-advanced" data-mod="${mod}">
      ${icon('command')}<span>${label}</span><span class="opt">${hint}</span>
      <span class="chev">${icon('chevron-down')}</span>
    </button>
    ${open ? `<div class="disclosure-body">${body}</div>` : ''}
  </div>`
}

function panel({ title, sub = '', glyph = 'command', headExtra = '', body, pad = '' }) {
  return `
  <section class="panel">
    <div class="panel-head">
      <span class="panel-icon">${icon(glyph)}</span>
      <div class="panel-head-fill">
        <div class="panel-title">${title}</div>
        ${sub ? `<div class="panel-sub">${sub}</div>` : ''}
      </div>
      ${headExtra}
    </div>
    <div class="panel-body" ${pad ? `data-pad="${pad}"` : ''}>${body}</div>
  </section>`
}

function fieldGrid(fields) {
  return `<div class="field-grid">${fields.filter(Boolean).join('')}</div>`
}

function actionRow(buttons) {
  return `<div class="row wrap">${buttons.join('')}</div>`
}

const POLICY_LABEL = { inherit: '继承工作区', auto: '自动选择' }
const CAPABILITY_LABEL = { inherit: '继承工作区能力', auto: '自动选择能力' }
const PERM_LABEL = { '': '跟随宿主默认', 'read-only': '只读', 'workspace-write': '工作区内修改', 'danger-full-access': '完全权限' }
const THEME_LABEL = { follow: '跟随 DSH', light: '浅色', dark: '深色' }

function capabilityOptions(selected, enabled) {
  return [['inherit', '继承工作区能力'], ['auto', '自动选择能力']].map(([value, label]) =>
    `<option value="${value}" ${value === selected ? 'selected' : ''} ${enabled ? '' : 'disabled'}>${esc(label)}</option>`).join('')
}

function workspaceOptions() {
  return [['', '选择工作区'], ...state.data.workspaces.map((row) => [row.id, `${row.name} · ${row.path}`])]
}

function sessionPicker() {
  const c = state.data.commander
  if (!c.pickerOpen) return ''
  return `
  <div class="picker">
    <div class="picker-head">
      <span class="picker-title">选择已有会话</span>
      <span class="badge">${c.workspacePick ? `工作区 · ${esc(state.data.workspaces.find((row) => row.id === c.workspacePick)?.name ?? c.workspacePick)}` : '未选择工作区'}</span>
    </div>
    ${!c.workspacePick ? `<div class="note" data-tone="warning">${icon('alert')}<span>请先选择工作区，再加载该工作区的会话。</span></div>` : ''}
    <div class="picker-list" role="listbox" aria-label="选择已有会话">
      ${SESSIONS.map((session) => {
        const selected = c.selectedSessionId === session.id
        const current = c.sessionId === session.id
        return `
        <button type="button" class="picker-row" role="option" aria-selected="${selected}" data-action="select-session" data-id="${session.id}">
          <span class="picker-radio"></span>
          <span class="picker-copy">
            <span class="picker-name">${esc(session.title || '未命名会话')} ${current ? '<span class="badge" data-tone="success">当前绑定</span>' : ''}</span>
            <span class="picker-meta"><span class="mono">${session.id}</span> · ${esc(session.meta)}</span>
          </span>
          ${selected ? `<span class="badge" data-tone="brand">已选</span>` : ''}
        </button>`
      }).join('')}
    </div>
    <div class="picker-actions">
      <button type="button" class="btn" data-size="sm" data-action="toggle-picker">取消</button>
      <button type="button" class="btn" data-variant="primary" data-size="sm" data-action="bind-selected" ${!c.selectedSessionId || !c.workspacePick ? 'disabled' : ''}>确认绑定</button>
    </div>
  </div>`
}

function historyRows() {
  const r = state.data.rotation
  const c = state.data.commander
  const rows = [
    { gen: r.generation, id: c.sessionId, startedAt: r.currentSince || '未知', retiredAt: '', current: true },
    ...r.former,
  ]
  return `<div class="history-rows">
    ${rows.map((row) => `
      <div class="history-row" data-current="${row.current === true}">
        <span class="history-gen">第 ${row.gen} 任</span>
        <div class="history-main">
          <div class="history-title">${row.current ? '当前指挥官' : `指挥官 · 第 ${row.gen} 任`}${row.current ? '<span class="badge" data-tone="success">当前</span>' : ''}</div>
          <div class="history-meta"><span class="mono">${esc(row.id)}</span><span class="history-time">${esc(row.startedAt)} → ${row.retiredAt ? esc(row.retiredAt) : '至今'}</span></div>
        </div>
        <span class="badge" data-tone="${row.current ? 'success' : 'default'}">${row.current ? '运行中' : '已退役'}</span>
        <div class="history-actions">
          <button type="button" class="btn" data-size="sm" data-variant="ghost" data-action="open-session" data-id="${esc(row.id)}">${icon('external')}打开</button>
          ${row.current ? '' : `<button type="button" class="btn" data-size="sm" data-action="restore-former" data-id="${esc(row.id)}">${icon('rotate')}绑回</button>`}
        </div>
      </div>`).join('')}
  </div>`
}

function testResult() {
  const d = state.data.dispatch
  if (d.testing) return `<span class="test-result"><span class="spinner"></span>正在探测 Endpoint 与模型…</span>`
  if (!d.test) return `<span class="test-result">尚未测试连接</span>`
  if (d.test.kind === 'ok') return `<span class="test-result" data-kind="ok">${icon('check')}连接成功 · ${d.test.latencyMs}ms · ${esc(d.test.model)} · ${esc(d.test.at)}</span>`
  return `<span class="test-result" data-kind="error">${icon('alert')}${esc(d.test.message ?? '连接失败')}</span>`
}

/* ------------------------------------------------------------------ A modules */

function moduleBodyA(mod) {
  if (mod === 'commander') return commanderA()
  if (mod === 'rotation') return rotationA()
  if (mod === 'workspace') return workspaceA()
  if (mod === 'dispatch') return dispatchA()
  return appearanceA()
}

function commanderA() {
  const c = state.data.commander
  const model = `${c.provider || '未设置'} / ${c.model || '未设置'}`
  return `
  <div class="status-strip">
    <div class="status-cell">
      <div class="status-k">状态</div>
      <div class="status-v"><span class="row" style="gap:6px"><span class="dot" style="color:var(--success)"></span>已绑定</span></div>
    </div>
    <div class="status-cell">
      <div class="status-k">工作区</div>
      <div class="status-v">${esc(c.workspaceName)}</div>
    </div>
    <div class="status-cell">
      <div class="status-k">会话 id</div>
      <div class="status-v"><span class="mono">${esc(c.sessionId)}</span></div>
    </div>
    <div class="status-cell">
      <div class="status-k">模型</div>
      <div class="status-v">${esc(model)}</div>
    </div>
    <div class="status-action">
      <button type="button" class="btn" data-size="sm" data-action="open-session" data-id="${esc(c.sessionId)}">${icon('external')}打开会话</button>
    </div>
  </div>

  ${panel({
    title: '会话绑定',
    sub: '指挥官在自己的 DSH 会话里运行，绑定决定消息与注入落点。',
    glyph: 'link',
    headExtra: `<span class="badge" data-tone="${c.bound ? 'success' : 'warning'}">${c.bound ? '已绑定' : '未绑定'}</span>`,
    body: `
      ${selectField({ label: '选择工作区', path: 'commander.workspacePick', value: c.workspacePick, list: workspaceOptions(), span: true, hint: '绑定时使用；已有会话不会被改动。' })}
      ${actionRow([
        `<button type="button" class="btn" data-variant="secondary" data-action="toggle-picker">${icon('session')}选择已有会话</button>`,
        `<button type="button" class="btn" data-variant="primary" data-action="bind-new">${icon('command')}绑定到新会话</button>`,
      ])}
      ${sessionPicker()}
      <div class="note">${icon('info')}<span>绑定只切换会话，不生成轮换交接简报。轮换开启时，「绑定到新会话」会应用轮换默认标题与工具审计。</span></div>
    `,
  })}

  ${panel({
    title: '模型与推理',
    sub: '只影响指挥官自己的会话，不改工作会话的模型。',
    glyph: 'chip',
    body: `
      ${fieldGrid([
        inputField({ label: 'Provider', path: 'commander.provider', value: c.provider, required: true, placeholder: 'tokfans', error: errorFor('commander', 'commander.provider') }),
        inputField({ label: '模型', path: 'commander.model', value: c.model, required: true, placeholder: 'deepseek-v4', error: errorFor('commander', 'commander.model') }),
      ])}
      ${advancedDisclosure('commander', '高级模型选项', fieldGrid([
        inputField({ label: '推理力度', path: 'commander.reasoningEffort', value: c.reasoningEffort, placeholder: 'high', optional: true, hint: '留空则使用 Provider 默认值。' }),
        inputField({ label: 'Agent 预设', path: 'commander.agentPreset', value: c.agentPreset, placeholder: 'standard', optional: true, hint: '例如 standard、research。' }),
      ]))}
      <div class="divider"></div>
      ${toggleRow({
        title: '允许指挥官验收有下游的任务',
        desc: '开启后，存在后续任务时指挥官可代为验收；链尾任务仍需你在看板验收。关闭则全部由人验收。',
        path: 'commander.accept',
        checked: c.accept,
      })}
    `,
  })}`
}

function rotationA() {
  const r = state.data.rotation
  return `
  <div class="status-strip">
    <div class="status-cell">
      <div class="status-k">当前任</div>
      <div class="status-v">第 ${r.generation} 任</div>
    </div>
    <div class="status-cell">
      <div class="status-k">下次换任</div>
      <div class="status-v">${r.enabled ? esc(r.dueAt) : '未启用'}</div>
    </div>
    <div class="status-cell">
      <div class="status-k">状态</div>
      <div class="status-v"><span class="row" style="gap:6px"><span class="dot" style="color:${r.enabled ? 'var(--success)' : 'var(--text-4)'}"></span>${r.enabled ? (r.due ? '已到点 · 待换任' : '轮换已启用') : '轮换已关闭'}</span></div>
    </div>
    <div class="status-cell">
      <div class="status-k">历任</div>
      <div class="status-v">${r.former.length} 位</div>
    </div>
    <div class="status-action">
      <button type="button" class="btn" data-size="sm" data-variant="secondary" data-action="rotate-now" ${r.enabled ? '' : 'disabled'}>${icon('rotate')}立即换任</button>
    </div>
  </div>

  ${panel({
    title: '轮换策略',
    sub: '默认关闭；开启后每 N 天在指挥官空闲时换任。',
    glyph: 'rotate',
    headExtra: `<span class="badge" data-tone="${r.enabled ? 'success' : 'default'}">${r.enabled ? '已启用' : '已关闭'}</span>`,
    body: `
      ${toggleRow({
        title: '启用轮换',
        desc: '换任时创建新会话，只带一份确定性交接简报：本周期任务、未完成项与最近原话。旧会话退役保留。',
        path: 'rotation.enabled',
        checked: r.enabled,
      })}
      ${fieldGrid([
        selectField({ label: '轮换周期', path: 'rotation.periodDays', value: r.periodDays, list: [1, 2, 3, 4, 5, 6, 7].map((day) => [String(day), `${day} 天`]), disabled: !r.enabled, hint: '到点后不会立即换任，等指挥官空闲时执行。' }),
      ])}
      ${advancedDisclosure('rotation', '交接简报选项', `
        ${toggleRow({
          title: '简报包含用户最近原话',
          desc: '最多 10 条 / 800 字。关闭后只带任务与未完成项。',
          path: 'rotation.userTail',
          checked: r.userTail,
          disabled: !r.enabled,
        })}
        <div class="divider"></div>
        ${toggleRow({
          title: '换代后默认开启工具审计',
          desc: '仅在已安装 dsh-trace-inspect 时生效；新会话首轮前预置工具审计。',
          path: 'rotation.toolAudit',
          checked: r.toolAudit,
          disabled: !r.enabled,
        })}
      `)}
      ${r.lastError ? `<div class="note" data-tone="warning">${icon('alert')}<span>最近失败：${esc(r.lastError.code)} · ${esc(r.lastError.message)}</span></div>` : ''}
      <div class="note">${icon('info')}<span>轮换关闭时，唯一的换任路径是设置页「绑定到新会话」，该路径不生成交接简报。</span></div>
    `,
  })}

  ${panel({
    title: '历任指挥官',
    sub: '旧会话与日志保留；点开可在 DSH 中查看。',
    glyph: 'session',
    body: `
      ${historyRows()}
      <div class="note">${icon('info')}<span>历任会话可以随时用「选择已有会话」绑回；绑回不会生成新简报。</span></div>
    `,
  })}`
}

function workspaceA() {
  const rows = state.data.workspaces
  const allowed = rows.filter((row) => row.allowed).length
  return `
  <div class="ws-toolbar">
    <div class="ws-toolbar-copy">
      <strong>派发白名单</strong><span class="faint">·</span><span>来自 DSH 工作区注册表</span>
    </div>
    <span class="badge">点击行展开编辑</span>
  </div>
  <div class="ws-table-wrap">
    <table class="ws-table">
      <thead>
        <tr>
          <th style="width:180px">工作区</th>
          <th style="width:220px">路径</th>
          <th style="width:82px">允许派发</th>
          <th style="width:112px">能力策略</th>
          <th style="width:132px">权限模式</th>
          <th>摘要</th>
          <th style="width:28px"></th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((row, index) => `
          <tr class="ws-row" data-action="toggle-ws" data-id="${row.id}" data-expanded="${row.expanded}" aria-expanded="${row.expanded}" tabindex="0">
            <td>
              <div class="cell-name">
                <span class="ws-avatar" data-tone="${index % 3}">${esc(row.name.slice(0, 1))}</span>
                <div>
                  <div class="ws-name">${esc(row.name)}</div>
                  <div class="ws-sub">${row.source === 'model' ? '摘要由模型生成' : '摘要由人工维护'}</div>
                </div>
              </div>
            </td>
            <td><span class="ws-path mono" title="${esc(row.path)}">${esc(row.path)}</span></td>
            <td>${switchButton({ path: `workspaces.${row.id}.allowed`, checked: row.allowed, action: 'toggle-ws-allow', id: row.id, size: 'sm', label: `允许 ${row.name} 派发` })}</td>
            <td><span class="badge" data-tone="${row.policy === 'auto' ? 'brand' : 'default'}">${POLICY_LABEL[row.policy]}</span></td>
            <td><span class="badge">${PERM_LABEL[row.permissionPreset]}</span></td>
            <td><span class="ws-summary-cell" title="${esc(row.summary)}">${esc(row.summary || '未填写摘要')}</span></td>
            <td>${icon('chevron-right', 'icon ws-chev')}</td>
          </tr>
          ${row.expanded ? `
          <tr class="ws-detail">
            <td colspan="7">
              <div class="ws-editor">
                <div class="field full">
                  <div class="field-label">摘要 <span class="optional">最多 500 字 · 进入 Jev 判定输入</span></div>
                  <textarea class="control" maxlength="500" rows="3" data-model="workspaces.${row.id}.summary" data-mod="workspace" data-counter-for="${row.id}" placeholder="这个工作区负责什么…">${esc(row.summary)}</textarea>
                  <div class="summary-meta">
                    <span class="field-hint">${row.source === 'model' ? '当前来源：模型生成' : '当前来源：人工维护'}；保存后立即影响下一次派发判定。</span>
                    <span class="counter" data-counter-for="${row.id}">${row.summary.length}/500</span>
                  </div>
                </div>
                <label class="field">
                  <span class="field-label">能力策略</span>
                  <select class="control" data-select="workspaces.${row.id}.policy" data-mod="workspace">
                    ${options([['inherit', '继承工作区'], ['auto', '自动选择（new 派发默认）']], row.policy)}
                  </select>
                  <span class="field-hint">自动选择由能力面板按任务筛选，仅本次会话生效。</span>
                </label>
                <label class="field">
                  <span class="field-label">权限模式</span>
                  <select class="control" data-select="workspaces.${row.id}.permissionPreset" data-mod="workspace">
                    ${options([['', '不设置（跟随宿主默认）'], ['read-only', '只读'], ['workspace-write', '工作区内修改'], ['danger-full-access', '完全权限']], row.permissionPreset)}
                  </select>
                  <span class="field-hint">仅影响之后 new 的工作会话，attach 不改。</span>
                </label>
                <div class="ws-editor-foot">
                  <span class="field-hint">权限模式是派发默认值，不是会话当前策略。</span>
                  <button type="button" class="btn" data-size="sm" data-action="toggle-ws" data-id="${row.id}">${icon('check')}完成</button>
                </div>
              </div>
            </td>
          </tr>` : ''}
        `).join('')}
      </tbody>
    </table>
  </div>
  <div class="note">${icon('info')}<span>工作区来自 DSH 配置；新增或移除请到 DSH 工作区设置，这里只维护白名单、摘要与派发默认值。</span></div>`
}

function dispatchA() {
  const d = state.data.dispatch
  return `
  ${panel({
    title: '派发模式',
    sub: '自动派发需要工作区与会话两段概率同时达到阈值；任一不足仍走确认卡。',
    glyph: 'send',
    headExtra: `<span class="badge" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动派发' : '需确认'}</span>`,
    body: `
      ${toggleRow({
        title: '自动派发',
        desc: '开启后，Jev 两段概率都达标即自动创建或 attach 工作会话；任一低于阈值仍生成确认卡。',
        path: 'dispatch.auto',
        checked: d.auto,
        badge: `<span class="badge" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动' : '人工确认'}</span>`,
      })}
      <div class="flow">
        <span class="flow-step"><span class="faint">任务</span></span>
        ${icon('chevron-right', 'icon flow-arrow')}
        <span class="flow-step"><span class="faint">工作区</span><span class="v" data-flow-for="pWorkspace">${d.pWorkspace.toFixed(2)}</span></span>
        ${icon('chevron-right', 'icon flow-arrow')}
        <span class="flow-step"><span class="faint">会话</span><span class="v" data-flow-for="pSession">${d.pSession.toFixed(2)}</span></span>
        ${icon('chevron-right', 'icon flow-arrow')}
        <span class="badge" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动派发' : '确认卡'}</span>
      </div>
    `,
  })}

  ${panel({
    title: 'Jev 连接',
    sub: '密钥只从环境变量读取，不落盘。',
    glyph: 'link',
    headExtra: `<span class="badge" data-tone="${d.test?.kind === 'ok' ? 'success' : 'default'}">${d.test?.kind === 'ok' ? '最近测试成功' : '未验证'}</span>`,
    body: `
      ${fieldGrid([
        inputField({ label: 'Endpoint', path: 'dispatch.endpoint', value: d.endpoint, span: true, required: true, placeholder: 'https://api.typesafe.ai/v1/systemone', error: errorFor('dispatch', 'dispatch.endpoint') }),
        inputField({ label: 'Jev 模型', path: 'dispatch.model', value: d.model, required: true, placeholder: 'jev-latest', error: errorFor('dispatch', 'dispatch.model') }),
        inputField({ label: 'API Key 环境变量', path: 'dispatch.apiKeyEnv', value: d.apiKeyEnv, placeholder: 'JEV_API_KEY', hint: '只读取变量名，不保存密钥明文。' }),
      ])}
      <div class="row-between">
        ${testResult()}
        <button type="button" class="btn" data-size="sm" data-action="test-jev" ${d.testing ? 'disabled' : ''}>${icon('refresh')}${d.testing ? '测试中…' : '测试连接'}</button>
      </div>
    `,
  })}

  ${panel({
    title: '判定阈值',
    sub: '两段概率各自独立；滑块范围 0.50 到 0.99。',
    glyph: 'command',
    body: `
      ${fieldGrid([
        thresholdField('工作区阈值 pWorkspace', 'dispatch.pWorkspace', d.pWorkspace, '工作区匹配置信度；越高越谨慎。'),
        thresholdField('会话阈值 pSession', 'dispatch.pSession', d.pSession, '工作会话匹配置信度；越高越谨慎。'),
      ])}
      ${advancedDisclosure('dispatch', '超时与确认提醒', fieldGrid([
        inputField({ label: 'Jev 超时（毫秒）', path: 'dispatch.timeoutMs', value: d.timeoutMs, type: 'number', min: 500, max: 30000, step: 100, hint: '范围 500 到 30000。', error: errorFor('dispatch', 'dispatch.timeoutMs') }),
        inputField({ label: '派发确认超时（分钟）', path: 'dispatch.confirmTimeout', value: d.confirmTimeout, type: 'number', min: 1, max: 1440, step: 1, hint: '到点只提醒，不自动派发。', error: errorFor('dispatch', 'dispatch.confirmTimeout') }),
      ]))}
      <div class="note" data-tone="warning">${icon('alert')}<span>阈值与自动派发属于产品门禁配置，不提供「全部自动」捷径；派发首次仍先确认，除非两段概率都达标。</span></div>
    `,
  })}`
}

function thresholdField(label, path, value, hint) {
  return `
  <label class="field">
    <span class="field-label">${label}</span>
    <div class="range-row">
      <input type="range" class="range" min="0.50" max="0.99" step="0.01" value="${value}" data-range="${path}" data-output="${path.split('.')[1]}" data-mod="${modOf(path)}">
      <span class="range-value" data-output-for="${path.split('.')[1]}">${Number(value).toFixed(2)}</span>
    </div>
    <div class="range-scale"><span>0.50 更宽松</span><span>0.99 更谨慎</span></div>
    <span class="field-hint">${hint}</span>
  </label>`
}

function appearanceA() {
  const a = state.data.appearance
  const changed = a.nativeShell !== state.baseline.appearance.nativeShell || state.restartPending
  return `
  ${panel({
    title: '界面与入口',
    sub: '入口互斥：应用外浮窗运行时，DSH 页内球会自动隐藏。',
    glyph: 'monitor',
    body: `
      ${fieldGrid([
        selectField({ label: '主题', path: 'appearance.theme', value: a.theme, list: [['follow', '跟随 DSH'], ['dark', '深色'], ['light', '浅色']], hint: '原型中切换浅色会即时预览；生产保存后跟随 DSH。' }),
      ])}
      <div class="divider"></div>
      ${toggleRow({
        title: '应用内浮窗',
        desc: '在 DSH 页面内显示悬浮球；桌面浮窗运行时自动隐藏，避免出现两个球。',
        path: 'appearance.entry',
        checked: a.entry,
      })}
      ${toggleRow({
        title: '应用外浮窗（原生壳）',
        desc: '在桌面显示独立悬浮球，切到其他应用或桌面空间仍可见。',
        path: 'appearance.nativeShell',
        checked: a.nativeShell,
        badge: '<span class="badge" data-tone="warning">需重启</span>',
      })}
      ${changed ? `<div class="restart-note">${icon('alert')}${state.restartPending ? '已保存 · 重启 DSH 后生效' : '保存后需重启 DSH 生效'}</div>` : ''}
    `,
  })}

  ${panel({
    title: '浮球动效',
    sub: '任务数即卫星数；每颗一条独立轨道，上限 5。',
    glyph: 'orb',
    body: `
      ${fieldGrid([
        selectField({ label: '任务执行动效', path: 'appearance.orbActivity', value: a.orbActivity, list: [['f', 'F · 任务数即卫星数'], ['off', '关闭']], hint: '默认开启 F。' }),
      ])}
      ${toggleRow({
        title: '排队任务计数',
        desc: '默认只统计 running；开启后 queued 也占一颗卫星，总数仍封顶 5。',
        path: 'appearance.includeQueued',
        checked: a.includeQueued,
      })}
    `,
  })}

  ${panel({
    title: '浮窗位置',
    sub: '拖动浮窗到页面任意位置，松手后自动保存。',
    glyph: 'monitor',
    body: `
      <div class="row-between">
        <span class="field-hint">重置后浮窗回到默认位置，重启 DSH 后生效。</span>
        <button type="button" class="btn" data-size="sm" data-action="reset-position">${icon('refresh')}重置位置</button>
      </div>
    `,
  })}`
}

/* ------------------------------------------------------------------ B modules */

function bCard({ title, desc = '', glyph = 'command', body, flat = false, extra = '', focus = '' }) {
  return `
  <section class="b-card" ${flat ? 'data-flat="true"' : ''} ${focus ? `data-focus="${focus}"` : ''}>
    <div class="b-card-head">
      <span class="b-card-icon">${icon(glyph)}</span>
      <div class="b-card-fill">
        <div class="b-card-title">${title}</div>
        ${desc ? `<div class="b-card-desc">${desc}</div>` : ''}
      </div>
      ${extra}
    </div>
    ${body}
  </section>`
}

function moduleBodyB(mod) {
  if (mod === 'commander') return commanderB()
  if (mod === 'rotation') return rotationB()
  if (mod === 'workspace') return workspaceB()
  if (mod === 'dispatch') return dispatchB()
  return appearanceB()
}

function commanderB() {
  const c = state.data.commander
  return `
  <section class="b-card b-binding-card">
    <div class="b-binding-main">
      <span class="b-orb">${icon('command')}</span>
      <div class="b-card-fill">
        <div class="b-binding-name">指挥官 · 主</div>
        <div class="b-binding-meta">第 ${state.data.rotation.generation} 任 · 运行在独立的 DSH 会话里</div>
      </div>
      <div class="b-binding-side">
        <span class="pill" data-tone="${c.bound ? 'success' : 'warning'}"><span class="dot"></span>${c.bound ? '运行中' : '未绑定'}</span>
        <button type="button" class="btn" data-size="sm" data-variant="ghost" data-action="open-session" data-id="${esc(c.sessionId)}">${icon('external')}打开</button>
      </div>
    </div>
    <div class="b-binding-stats">
      <div class="b-stat"><div class="b-stat-k">工作区</div><div class="b-stat-v">${esc(c.workspaceName)}</div></div>
      <div class="b-stat"><div class="b-stat-k">会话</div><div class="b-stat-v"><span class="mono">${esc(c.sessionId)}</span></div></div>
      <div class="b-stat"><div class="b-stat-k">轮换</div><div class="b-stat-v">第 ${state.data.rotation.generation} 任</div></div>
    </div>
  </section>

  ${bCard({
    title: '会话绑定',
    desc: '绑定决定指挥官的回复与注入落点。选择已有会话不会生成轮换简报。',
    glyph: 'link',
    extra: `<span class="badge" data-tone="${c.bound ? 'success' : 'warning'}">${c.bound ? '已绑定' : '未绑定'}</span>`,
    body: `
      ${selectField({ label: '工作区', path: 'commander.workspacePick', value: c.workspacePick, list: workspaceOptions(), hint: '只列出 DSH 已注册的工作区。' })}
      <div class="b-actions">
        <button type="button" class="btn" data-size="sm" data-action="toggle-picker">${icon('session')}选择已有会话</button>
        <button type="button" class="btn" data-size="sm" data-action="bind-new">${icon('command')}绑定到新会话</button>
      </div>
      ${sessionPicker()}
    `,
  })}

  ${bCard({
    title: '验收权限',
    desc: '链尾任务始终由人在看板验收。',
    glyph: 'check',
    focus: 'accept',
    body: `
      ${toggleRow({
        title: '允许指挥官验收有下游的任务',
        desc: '开启后，存在后续任务时指挥官可代为验收；关闭则全部由人验收。',
        path: 'commander.accept',
        checked: c.accept,
      })}
    `,
  })}`
}

function rotationB() {
  const r = state.data.rotation
  return `
  <section class="b-card b-binding-card">
    <div class="b-binding-main">
      <span class="b-orb" style="background:radial-gradient(circle at 35% 30%, #c0a4ff, #6d4fd0 70%)">${icon('rotate')}</span>
      <div class="b-card-fill">
        <div class="b-binding-name">第 ${r.generation} 任指挥官</div>
        <div class="b-binding-meta">${r.enabled ? `每 ${r.periodDays} 天轮换 · 下次 ${esc(r.dueAt)}` : '轮换已关闭 · 仅手动绑定'}</div>
      </div>
      <div class="b-binding-side">
        <span class="pill" data-tone="${r.enabled ? 'success' : 'warning'}"><span class="dot"></span>${r.enabled ? '已启用' : '已关闭'}</span>
        <button type="button" class="btn" data-size="sm" data-variant="secondary" data-action="rotate-now" ${r.enabled ? '' : 'disabled'}>${icon('rotate')}立即换任</button>
      </div>
    </div>
    <div class="b-binding-stats">
      <div class="b-stat"><div class="b-stat-k">当前任</div><div class="b-stat-v">第 ${r.generation} 任</div></div>
      <div class="b-stat"><div class="b-stat-k">下次换任</div><div class="b-stat-v">${r.enabled ? esc(r.dueAt) : '未启用'}</div></div>
      <div class="b-stat"><div class="b-stat-k">已退役</div><div class="b-stat-v">${r.former.length} 位</div></div>
    </div>
  </section>

  ${bCard({
    title: '轮换策略',
    desc: '默认关闭；开启后每 N 天在指挥官空闲时换任。',
    glyph: 'rotate',
    body: `
      ${toggleRow({
        title: '启用轮换',
        desc: '换任时创建新会话，只带一份确定性交接简报：本周期任务、未完成项与最近原话。旧会话退役保留。',
        path: 'rotation.enabled',
        checked: r.enabled,
      })}
      ${selectField({ label: '轮换周期', path: 'rotation.periodDays', value: r.periodDays, list: [1, 2, 3, 4, 5, 6, 7].map((day) => [String(day), `${day} 天`]), disabled: !r.enabled, hint: '到点后不会立即换任，等指挥官空闲时执行。' })}
      ${advancedDisclosure('rotation', '交接简报选项', `
        ${toggleRow({ title: '简报包含用户最近原话', desc: '最多 10 条 / 800 字。', path: 'rotation.userTail', checked: r.userTail, disabled: !r.enabled })}
        <div class="divider"></div>
        ${toggleRow({ title: '换代后默认开启工具审计', desc: '仅在已安装 dsh-trace-inspect 时生效。', path: 'rotation.toolAudit', checked: r.toolAudit, disabled: !r.enabled })}
      `)}
    `,
  })}

  ${bCard({
    title: '历任指挥官',
    desc: '列表展示每一任的状态与任免时间；旧会话保留，可随时绑回。',
    glyph: 'session',
    focus: 'former',
    extra: `<span class="badge">${r.former.length + 1} 条记录</span>`,
    body: `
      ${historyRows()}
      <div class="note">${icon('info')}<span>绑回不会生成新简报；只有轮换开启时的「绑定到新会话」会应用轮换默认值。任免时间对齐 Host 的 startedAt / retiredAt，原型用格式化示例展示。</span></div>
    `,
  })}`
}

function workspaceB() {
  const rows = state.data.workspaces
  const allowed = rows.filter((row) => row.allowed).length
  return `
  ${bCard({
    title: '工作区',
    desc: '默认紧凑展示；能力策略与权限模式可直接选择，摘要点开修改。',
    glyph: 'folder',
    focus: 'workspace',
    extra: `<span class="badge" data-tone="${allowed > 0 ? 'success' : 'warning'}">${allowed} / ${rows.length} 允许</span>`,
    body: `
      <div class="ws-toolbar">
        <div class="ws-toolbar-copy"><strong>${rows.length} 个工作区</strong><span class="faint">·</span><span>来自 DSH 工作区注册表</span></div>
        <span class="faint" style="font-size:10px">策略与权限直接选，摘要点开编辑</span>
      </div>
      <div class="capability-demo">
        <span class="capability-demo-name">${icon('command')}dsh-capability-settings</span>
        <span class="badge" data-tone="${state.capabilityInstalled ? 'success' : 'warning'}">${state.capabilityInstalled ? '已安装' : '未安装'}</span>
        <div class="capability-switch" role="group" aria-label="演示能力插件状态">
          <button type="button" data-action="set-capability" data-installed="true" aria-pressed="${state.capabilityInstalled}">已安装</button>
          <button type="button" data-action="set-capability" data-installed="false" aria-pressed="${!state.capabilityInstalled}">未安装</button>
        </div>
        <span class="capability-demo-hint">原型演示 · 生产由 Host 上报</span>
      </div>
      ${!state.capabilityInstalled ? `<div class="capability-options-preview" aria-label="能力下拉选项，当前均禁用">
        <span class="capability-options-label">下拉选项预览</span>
        <span class="capability-option" data-disabled="true">${icon('lock')}继承工作区能力</span>
        <span class="capability-option" data-disabled="true">${icon('lock')}自动选择能力</span>
        <span class="capability-options-state">两项均禁用</span>
      </div>` : ''}
      ${!state.capabilityInstalled ? `<div class="plugin-warning" id="capability-reason" role="status">${icon('alert')}<div><strong>未检测到 dsh-capability-settings 插件</strong><span>能力策略不可选；工作区原始值只读保留，按「继承工作区能力」处理，不会被改写。</span></div></div>` : ''}
      <div class="b-ws-list">
        ${rows.map((row) => `
          <div class="b-ws-row" data-expanded="${row.expanded}">
            <div class="b-ws-main">
              ${switchButton({ path: `workspaces.${row.id}.allowed`, checked: row.allowed, action: 'toggle-ws-allow', id: row.id, size: 'sm', label: `允许 ${row.name} 派发` })}
              <div class="b-ws-identity">
                <div class="b-ws-title">${esc(row.name)} <span class="badge">${row.source === 'model' ? '模型摘要' : '人工摘要'}</span></div>
                <div class="b-ws-meta">
                  <span class="b-ws-path mono" title="${esc(row.path)}">${esc(row.path)}</span>
                  <span class="b-ws-sep">·</span>
                  <span class="b-ws-summary-preview" title="${esc(row.summary || '未填写摘要')}">${esc(row.summary || '未填写摘要')}</span>
                </div>
              </div>
              <div class="b-ws-controls">
                <select class="control b-ws-select" data-select="workspaces.${row.id}.policy" data-mod="workspace" aria-label="${esc(row.name)} 的能力策略" ${state.capabilityInstalled ? '' : `disabled aria-describedby="capability-reason capability-note-${row.id}" title="未检测到 dsh-capability-settings；当前值按继承处理，不会被改写"`}>
                  ${capabilityOptions(row.policy, state.capabilityInstalled)}
                </select>
                <select class="control b-ws-select b-ws-select-perm" data-select="workspaces.${row.id}.permissionPreset" data-mod="workspace" aria-label="${esc(row.name)} 的权限模式">
                  ${options([['', '跟随默认'], ['read-only', '只读'], ['workspace-write', '工作区写'], ['danger-full-access', '完全权限']], row.permissionPreset)}
                </select>
                <button type="button" class="btn b-ws-summary-btn" data-size="sm" data-action="toggle-ws" data-id="${row.id}">${row.expanded ? '收起' : '摘要'}</button>
              </div>
            </div>
            ${!state.capabilityInstalled ? `<div class="b-ws-capability-note" id="capability-note-${row.id}">${icon('lock')}${row.policy === 'auto' ? '当前值「自动选择能力」按「继承工作区能力」处理，不会被改写。' : '当前值「继承工作区能力」保持只读，不会被改写。'}</div>` : ''}
            ${row.expanded ? `
            <div class="b-ws-summary-editor">
              <div class="b-ws-summary-head">
                <span>摘要</span>
                <span class="counter" data-counter-for="${row.id}">${row.summary.length}/500</span>
              </div>
              <textarea class="control" maxlength="500" rows="3" placeholder="这个工作区负责什么…" data-model="workspaces.${row.id}.summary" data-mod="workspace" data-counter-for="${row.id}">${esc(row.summary)}</textarea>
              <div class="b-ws-summary-foot">
                <span>${row.source === 'model' ? '当前来源：模型生成' : '当前来源：人工维护'} · 进入 Jev 判定输入</span>
                <button type="button" class="btn" data-size="sm" data-action="toggle-ws" data-id="${row.id}">${icon('check')}完成</button>
              </div>
            </div>` : ''}
          </div>`).join('')}
      </div>
      <div class="note">${icon('info')}<span>新增或移除工作区请到 DSH 工作区设置；这里只维护白名单、摘要与派发默认值。</span></div>
    `,
  })}`
}

function dispatchB() {
  const d = state.data.dispatch
  return `
  ${bCard({
    title: '派发模式',
    desc: '自动派发只在两段概率都达到阈值时生效；任一不足仍走确认卡。',
    glyph: 'send',
    focus: 'dispatch',
    extra: `<span class="badge" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动派发' : '需确认'}</span>`,
    body: `
      ${toggleRow({
        title: '自动派发',
        desc: '开启后，Jev 两段概率都达标即自动创建或 attach 工作会话。',
        path: 'dispatch.auto',
        checked: d.auto,
      })}
      <div class="flow">
        <span class="flow-step"><span class="faint">任务</span></span>
        ${icon('chevron-right', 'icon flow-arrow')}
        <span class="flow-step"><span class="faint">工作区</span><span class="v" data-flow-for="pWorkspace">${d.pWorkspace.toFixed(2)}</span></span>
        ${icon('chevron-right', 'icon flow-arrow')}
        <span class="flow-step"><span class="faint">会话</span><span class="v" data-flow-for="pSession">${d.pSession.toFixed(2)}</span></span>
        ${icon('chevron-right', 'icon flow-arrow')}
        <span class="badge" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动派发' : '确认卡'}</span>
      </div>
    `,
  })}

  ${bCard({
    title: 'Jev 连接',
    desc: '密钥只从环境变量读取，不落盘。',
    glyph: 'link',
    extra: `<span class="badge" data-tone="${d.test?.kind === 'ok' ? 'success' : 'default'}">${d.test?.kind === 'ok' ? '已连通' : '未验证'}</span>`,
    body: `
      ${inputField({ label: 'Endpoint', path: 'dispatch.endpoint', value: d.endpoint, required: true, placeholder: 'https://api.typesafe.ai/v1/systemone', error: errorFor('dispatch', 'dispatch.endpoint') })}
      ${inputField({ label: 'Jev 模型', path: 'dispatch.model', value: d.model, required: true, placeholder: 'jev-latest', error: errorFor('dispatch', 'dispatch.model') })}
      ${inputField({ label: 'API Key 环境变量', path: 'dispatch.apiKeyEnv', value: d.apiKeyEnv, placeholder: 'JEV_API_KEY', hint: '只读取变量名，不保存密钥明文。' })}
      <div class="row-between">
        ${testResult()}
        <button type="button" class="btn" data-size="sm" data-action="test-jev" ${d.testing ? 'disabled' : ''}>${icon('refresh')}${d.testing ? '测试中…' : '测试连接'}</button>
      </div>
    `,
  })}

  ${bCard({
    title: '判定阈值',
    desc: '两段概率各自独立；滑块范围 0.50 到 0.99。',
    glyph: 'command',
    body: `
      ${thresholdField('工作区阈值 pWorkspace', 'dispatch.pWorkspace', d.pWorkspace, '工作区匹配置信度；越高越谨慎。')}
      ${thresholdField('会话阈值 pSession', 'dispatch.pSession', d.pSession, '工作会话匹配置信度；越高越谨慎。')}
    `,
  })}

  ${bCard({
    title: '超时与确认提醒',
    desc: '到点只提醒指挥官，不自动派发；两项都直接可改。',
    glyph: 'rotate',
    focus: 'timeout',
    body: `
      <div class="field-stack">
        ${inputField({ label: 'Jev 超时（毫秒）', path: 'dispatch.timeoutMs', value: d.timeoutMs, type: 'number', min: 500, max: 30000, step: 100, hint: '范围 500 到 30000。', error: errorFor('dispatch', 'dispatch.timeoutMs') })}
        ${inputField({ label: '派发确认超时（分钟）', path: 'dispatch.confirmTimeout', value: d.confirmTimeout, type: 'number', min: 1, max: 1440, step: 1, hint: '默认 30，范围 1 到 1440。', error: errorFor('dispatch', 'dispatch.confirmTimeout') })}
      </div>
      <div class="note" data-tone="warning">${icon('alert')}<span>不提供「全部自动」捷径；派发首次仍先确认，除非两段概率都达标。</span></div>
    `,
  })}`
}

function appearanceB() {
  const a = state.data.appearance
  const changed = a.nativeShell !== state.baseline.appearance.nativeShell || state.restartPending
  return `
  ${bCard({
    title: '主题与入口',
    desc: '入口互斥：应用外浮窗运行时，DSH 页内球会自动隐藏。',
    glyph: 'monitor',
    focus: 'appearance',
    body: `
      ${selectField({ label: '主题', path: 'appearance.theme', value: a.theme, list: [['follow', '跟随 DSH'], ['dark', '深色'], ['light', '浅色']], hint: '原型中切换浅色会即时预览。' })}
      <div class="divider"></div>
      ${toggleRow({ title: '应用内浮窗', desc: '在 DSH 页面内显示悬浮球；桌面浮窗运行时自动隐藏。', path: 'appearance.entry', checked: a.entry })}
      ${toggleRow({ title: '应用外浮窗（原生壳）', desc: '在桌面显示独立悬浮球，切到其他应用仍可见。', path: 'appearance.nativeShell', checked: a.nativeShell, badge: '<span class="badge" data-tone="warning">需重启</span>' })}
      ${changed ? `<div class="restart-note">${icon('alert')}${state.restartPending ? '已保存 · 重启 DSH 后生效' : '保存后需重启 DSH 生效'}</div>` : ''}
    `,
  })}

  ${bCard({
    title: '浮球动效',
    desc: '任务数即卫星数；每颗一条独立轨道，上限 5。',
    glyph: 'orb',
    body: `
      ${selectField({ label: '任务执行动效', path: 'appearance.orbActivity', value: a.orbActivity, list: [['f', 'F · 任务数即卫星数'], ['off', '关闭']], hint: '默认开启 F。' })}
      ${toggleRow({ title: '排队任务计数', desc: '开启后 queued 也占一颗卫星，总数仍封顶 5。', path: 'appearance.includeQueued', checked: a.includeQueued })}
    `,
  })}

  ${bCard({
    title: '浮窗位置',
    desc: '拖动浮窗到任意位置，松手后自动保存。',
    glyph: 'monitor',
    body: `
      <div class="row-between">
        <span class="field-hint">重置后浮窗回到默认位置，重启 DSH 后生效。</span>
        <button type="button" class="btn" data-size="sm" data-action="reset-position">${icon('refresh')}重置位置</button>
      </div>
    `,
  })}`
}

/* ------------------------------------------------------------------ C modules */

function commanderC() {
  const c = state.data.commander
  return `
  <div class="c-binding-panel">
    <span class="c-binding-orb">${icon('command')}</span>
    <div class="c-binding-copy">
      <div class="c-binding-name">指挥官 · 主 <span class="badge" data-tone="${c.bound ? 'success' : 'warning'}">${c.bound ? '已绑定' : '未绑定'}</span></div>
      <div class="c-binding-meta">${esc(c.workspaceName)} · <span class="mono">${esc(c.sessionId)}</span> · ${esc(c.provider)} / ${esc(c.model)}</div>
    </div>
    <div class="c-actions">
      <button type="button" class="btn" data-size="sm" data-action="open-session" data-id="${esc(c.sessionId)}">${icon('external')}打开会话</button>
      <button type="button" class="btn" data-size="sm" data-variant="primary" data-action="bind-new">${icon('command')}绑定到新会话</button>
    </div>
  </div>
  ${sessionPicker()}
  ${cRow({
    label: '选择工作区',
    hint: '绑定时使用；已有会话不会被改动。',
    control: `<select class="control" data-select="commander.workspacePick" data-mod="commander">${options(workspaceOptions(), c.workspacePick)}</select>`,
  })}
  ${cRow({
    label: '选择已有会话',
    hint: '同一工作区的会话；不生成轮换简报。',
    control: `<button type="button" class="btn" data-size="sm" data-action="toggle-picker">${icon('session')}${c.pickerOpen ? '收起会话列表' : '展开会话列表'}</button>`,
  })}
  ${cRow({
    label: 'Provider',
    hint: '必填',
    required: true,
    control: `<input class="control" value="${esc(c.provider)}" placeholder="tokfans" data-model="commander.provider" data-mod="commander" ${errorFor('commander', 'commander.provider') ? 'aria-invalid="true"' : ''}>`,
    error: errorFor('commander', 'commander.provider'),
  })}
  ${cRow({
    label: '模型',
    hint: '必填',
    required: true,
    control: `<input class="control" value="${esc(c.model)}" placeholder="deepseek-v4" data-model="commander.model" data-mod="commander" ${errorFor('commander', 'commander.model') ? 'aria-invalid="true"' : ''}>`,
    error: errorFor('commander', 'commander.model'),
  })}
  ${cRow({
    label: '高级模型选项',
    hint: '推理力度与 Agent 预设；留空使用默认值。',
    wide: true,
    control: advancedDisclosure('commander', '展开高级模型选项', fieldGrid([
      inputField({ label: '推理力度', path: 'commander.reasoningEffort', value: c.reasoningEffort, placeholder: 'high', optional: true }),
      inputField({ label: 'Agent 预设', path: 'commander.agentPreset', value: c.agentPreset, placeholder: 'standard', optional: true }),
    ])),
  })}
  ${cRow({
    label: '验收权限',
    hint: '链尾任务始终由人在看板验收。',
    center: true,
    control: switchButton({ path: 'commander.accept', checked: c.accept, label: '允许指挥官验收有下游的任务' }),
  })}`
}

function rotationC() {
  const r = state.data.rotation
  return `
  ${cRow({
    label: '启用轮换',
    hint: '默认关闭；到点等指挥官空闲时换任。',
    center: true,
    control: switchButton({ path: 'rotation.enabled', checked: r.enabled, label: '启用轮换' }),
  })}
  ${cRow({
    label: '轮换周期',
    hint: '每 N 天；关闭轮换时不可编辑。',
    control: `<select class="control" ${r.enabled ? '' : 'disabled'} data-select="rotation.periodDays" data-mod="rotation">${options([1, 2, 3, 4, 5, 6, 7].map((day) => [String(day), `${day} 天`]), r.periodDays)}</select>`,
  })}
  ${cRow({
    label: '当前任',
    hint: 'generation 由 Host 管理，不在这里编辑。',
    center: true,
    control: `<span class="c-value">第 ${r.generation} 任 ${r.due ? '<span class="badge" data-tone="warning">已到点</span>' : ''}</span>`,
  })}
  ${cRow({
    label: '下次换任',
    hint: '只在轮换启用时显示日期。',
    center: true,
    control: `<span class="c-value">${r.enabled ? esc(r.dueAt) : '未启用'}</span>`,
  })}
  ${cRow({
    label: '交接简报选项',
    hint: '用户最近原话、工具审计；可选。',
    wide: true,
    control: advancedDisclosure('rotation', '展开交接简报选项', `
      ${toggleRow({ title: '简报包含用户最近原话', desc: '最多 10 条 / 800 字。', path: 'rotation.userTail', checked: r.userTail, disabled: !r.enabled })}
      <div class="divider"></div>
      ${toggleRow({ title: '换代后默认开启工具审计', desc: '仅在已安装 dsh-trace-inspect 时生效。', path: 'rotation.toolAudit', checked: r.toolAudit, disabled: !r.enabled })}
    `),
  })}
  ${cRow({
    label: '历任指挥官',
    hint: '旧会话与日志保留，可随时绑回。',
    wide: true,
    control: historyRows(),
  })}
  ${cRow({
    label: '立即换任',
    hint: '会创建新会话并注入交接简报，需要二次确认。',
    control: `<div class="c-actions"><button type="button" class="btn" data-variant="secondary" data-action="rotate-now" ${r.enabled ? '' : 'disabled'}>${icon('rotate')}立即换任</button><span class="field-hint">不会等待下一个周期</span></div>`,
  })}
  ${r.lastError ? `<div class="note" data-tone="warning">${icon('alert')}<span>最近失败：${esc(r.lastError.code)} · ${esc(r.lastError.message)}</span></div>` : ''}`
}

function workspaceC() {
  const rows = state.data.workspaces
  const allowed = rows.filter((row) => row.allowed).length
  return `
  ${cRow({
    label: '派发范围',
    hint: '只有勾选的工作区才会进入 Jev 候选集。',
    control: `<span class="c-value"><strong>${rows.length} 个工作区</strong> · ${allowed} 个允许派发</span>`,
  })}
  <div>
    ${rows.map((row, index) => `
      <article class="c-ws" data-id="${row.id}" data-expanded="${row.expanded}">
        <div class="c-ws-head" role="button" tabindex="0" aria-expanded="${row.expanded}" data-action="toggle-ws" data-id="${row.id}">
          ${switchButton({ path: `workspaces.${row.id}.allowed`, checked: row.allowed, action: 'toggle-ws-allow', id: row.id, label: `允许 ${row.name} 派发` })}
          <span class="ws-avatar" data-tone="${index % 3}">${esc(row.name.slice(0, 1))}</span>
          <div class="c-ws-copy">
            <div class="c-ws-name">${esc(row.name)} <span class="badge">${row.source === 'model' ? '模型摘要' : '人工摘要'}</span></div>
            <div class="c-ws-path mono">${esc(row.path)}</div>
          </div>
          <span class="badge" data-tone="${row.policy === 'auto' ? 'brand' : 'default'}">${POLICY_LABEL[row.policy]}</span>
          <span class="badge">${PERM_LABEL[row.permissionPreset]}</span>
          ${icon('chevron-down', 'icon c-ws-chev')}
        </div>
        ${row.expanded ? `
        <div class="c-ws-body">
          <div class="c-ws-editor">
            <div class="full">
              ${textareaField({ label: '摘要', path: `workspaces.${row.id}.summary`, value: row.summary, counterFor: row.id, hint: '进入 Jev 判定输入；保存后立即影响下一次派发。', placeholder: '这个工作区负责什么…', rows: 3 })}
            </div>
            <label class="field">
              <span class="field-label">能力策略</span>
              <select class="control" data-select="workspaces.${row.id}.policy" data-mod="workspace">${options([['inherit', '继承工作区'], ['auto', '自动选择（new 派发默认）']], row.policy)}</select>
              <span class="field-hint">自动选择由能力面板按任务筛选。</span>
            </label>
            <label class="field">
              <span class="field-label">权限模式</span>
              <select class="control" data-select="workspaces.${row.id}.permissionPreset" data-mod="workspace">${options([['', '不设置（跟随宿主默认）'], ['read-only', '只读'], ['workspace-write', '工作区内修改'], ['danger-full-access', '完全权限']], row.permissionPreset)}</select>
              <span class="field-hint">仅影响之后 new 的工作会话。</span>
            </label>
          </div>
        </div>` : ''}
      </article>`).join('')}
  </div>
  <div class="note">${icon('info')}<span>新增或移除工作区请到 DSH 工作区设置；这里只维护白名单、摘要与派发默认值。</span></div>`
}

function dispatchC() {
  const d = state.data.dispatch
  return `
  ${cRow({
    label: '自动派发',
    hint: '两段概率都达标才自动；任一不足仍走确认卡。',
    center: true,
    control: `<div class="row" style="gap:8px"><span class="badge" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动' : '人工确认'}</span>${switchButton({ path: 'dispatch.auto', checked: d.auto, label: '自动派发' })}</div>`,
  })}
  ${cRow({
    label: '判定链路',
    hint: '任务 → 工作区概率 → 会话概率 → 自动或确认。',
    wide: true,
    control: `<div class="flow">
      <span class="flow-step"><span class="faint">任务</span></span>
      ${icon('chevron-right', 'icon flow-arrow')}
      <span class="flow-step"><span class="faint">工作区</span><span class="v" data-flow-for="pWorkspace">${d.pWorkspace.toFixed(2)}</span></span>
      ${icon('chevron-right', 'icon flow-arrow')}
      <span class="flow-step"><span class="faint">会话</span><span class="v" data-flow-for="pSession">${d.pSession.toFixed(2)}</span></span>
      ${icon('chevron-right', 'icon flow-arrow')}
      <span class="badge" data-tone="${d.auto ? 'warning' : 'brand'}">${d.auto ? '自动派发' : '确认卡'}</span>
    </div>`,
  })}
  ${cRow({
    label: 'Endpoint',
    hint: '必填，http:// 或 https://。',
    required: true,
    wide: true,
    control: `<input class="control" value="${esc(d.endpoint)}" placeholder="https://api.typesafe.ai/v1/systemone" data-model="dispatch.endpoint" data-mod="dispatch" ${errorFor('dispatch', 'dispatch.endpoint') ? 'aria-invalid="true"' : ''}>`,
    error: errorFor('dispatch', 'dispatch.endpoint'),
  })}
  ${cRow({
    label: 'Jev 模型',
    hint: '必填。',
    required: true,
    control: `<input class="control" value="${esc(d.model)}" placeholder="jev-latest" data-model="dispatch.model" data-mod="dispatch" ${errorFor('dispatch', 'dispatch.model') ? 'aria-invalid="true"' : ''}>`,
    error: errorFor('dispatch', 'dispatch.model'),
  })}
  ${cRow({
    label: 'API Key 环境变量',
    hint: '只读取变量名，不保存密钥明文。',
    control: `<input class="control" value="${esc(d.apiKeyEnv)}" placeholder="JEV_API_KEY" data-model="dispatch.apiKeyEnv" data-mod="dispatch">`,
  })}
  ${cRow({
    label: '判定阈值',
    hint: '范围 0.50 到 0.99；两段独立。',
    wide: true,
    control: `<div class="c-inline-pair">${thresholdField('工作区 pWorkspace', 'dispatch.pWorkspace', d.pWorkspace, '越高越谨慎。')}${thresholdField('会话 pSession', 'dispatch.pSession', d.pSession, '越高越谨慎。')}</div>`,
  })}
  ${cRow({
    label: '超时与确认提醒',
    hint: '高级项；到点只提醒，不自动派发。',
    wide: true,
    control: advancedDisclosure('dispatch', '展开超时设置', fieldGrid([
      inputField({ label: 'Jev 超时（毫秒）', path: 'dispatch.timeoutMs', value: d.timeoutMs, type: 'number', min: 500, max: 30000, step: 100, hint: '500 到 30000。', error: errorFor('dispatch', 'dispatch.timeoutMs') }),
      inputField({ label: '派发确认超时（分钟）', path: 'dispatch.confirmTimeout', value: d.confirmTimeout, type: 'number', min: 1, max: 1440, step: 1, hint: '默认 30；1 到 1440。', error: errorFor('dispatch', 'dispatch.confirmTimeout') }),
    ])),
  })}
  ${cRow({
    label: '连接测试',
    hint: '只探测 Endpoint、模型与密钥变量，不触发派发。',
    center: true,
    control: `<div class="row" style="gap:10px">${testResult()}<button type="button" class="btn" data-size="sm" data-action="test-jev" ${d.testing ? 'disabled' : ''}>${icon('refresh')}${d.testing ? '测试中…' : '测试连接'}</button></div>`,
  })}`
}

function appearanceC() {
  const a = state.data.appearance
  const changed = a.nativeShell !== state.baseline.appearance.nativeShell || state.restartPending
  return `
  ${cRow({
    label: '主题',
    hint: '原型中切换浅色会即时预览；生产跟随 DSH。',
    control: `<select class="control" data-select="appearance.theme" data-mod="appearance">${options([['follow', '跟随 DSH'], ['dark', '深色'], ['light', '浅色']], a.theme)}</select>`,
  })}
  ${cRow({
    label: '应用内浮窗',
    hint: '只在 DSH 页面内可见；桌面浮窗运行时自动隐藏。',
    center: true,
    control: switchButton({ path: 'appearance.entry', checked: a.entry, label: '应用内浮窗' }),
  })}
  ${cRow({
    label: '应用外浮窗',
    hint: '桌面独立悬浮球；修改后需重启 DSH。',
    center: true,
    control: `<div class="row" style="gap:9px"><span class="badge" data-tone="warning">需重启</span>${switchButton({ path: 'appearance.nativeShell', checked: a.nativeShell, label: '应用外浮窗' })}</div>`,
  })}
  ${changed ? `<div class="restart-note c-restart">${icon('alert')}${state.restartPending ? '已保存 · 重启 DSH 后生效' : '保存后需重启 DSH 生效'}</div>` : ''}
  ${cRow({
    label: '任务执行动效',
    hint: '任务数即卫星数，每颗一条独立轨道，上限 5。',
    control: `<select class="control" data-select="appearance.orbActivity" data-mod="appearance">${options([['f', 'F · 任务数即卫星数'], ['off', '关闭']], a.orbActivity)}</select>`,
  })}
  ${cRow({
    label: '排队任务计数',
    hint: '默认只统计 running；开启后 queued 也占一颗。',
    center: true,
    control: switchButton({ path: 'appearance.includeQueued', checked: a.includeQueued, label: '排队任务计数' }),
  })}
  ${cRow({
    label: '浮窗位置',
    hint: '拖动浮窗自动保存；重置后需重启 DSH。',
    control: `<button type="button" class="btn" data-size="sm" data-action="reset-position">${icon('refresh')}重置位置</button>`,
  })}`
}


initFromUrl()
render()
