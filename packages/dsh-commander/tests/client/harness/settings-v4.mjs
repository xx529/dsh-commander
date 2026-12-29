#!/usr/bin/env node
/**
 * v4 settings harness: mounts the real Client settings section in jsdom and
 * drives the B-layout tabs, capability disabled states, the removed acceptance switch,
 * compact workspace rows, timeout stack and rotation button placement.
 *
 * Usage: node settings-v4.mjs [path-to-lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DICTIONARIES } from '../../../src/client/locales.ts'

const here = dirname(fileURLToPath(import.meta.url))

function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try {
    return req(name)
  } catch (error) {
    console.error(`[settings-v4] missing optional dependency "${name}": ${error.message}`)
    console.error('[settings-v4] install react/react-dom/jsdom in a scratch dir and set DSH_COMMANDER_HARNESS_MODULES=<dir>')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* Node exposes a read-only navigator */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React

if (typeof window.HTMLElement.prototype.attachEvent !== 'function') window.HTMLElement.prototype.attachEvent = () => {}
if (typeof window.HTMLElement.prototype.detachEvent !== 'function') window.HTMLElement.prototype.detachEvent = () => {}
window.document.attachEvent = () => {}
window.document.detachEvent = () => {}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
check('bundle registers module', loaded?.id === 'dsh-commander')

const jsxRuntime = load('react/jsx-runtime')
const primitivesStub = { MarkdownText: ({ text }) => React.createElement('div', null, text) }
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`unexpected require: ${id}`)
})

const registrations = []
const ctx = {
  slots: {
    inject(name, register) { return register() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  effect(callback) { return callback() },
  get() { return undefined },
}
moduleExports.apply(ctx)
const settings = registrations.find(entry => entry.options.name === 'settings.section')
const t = key => DICTIONARIES.zh[key] ?? key

const DAY = 86_400_000
const now = Date.now()
const baseView = {
  rev: 3,
  connection: 'live',
  binding: { sessionId: 'ses_cmdr_8f31a2', workspaceId: 'ws_1', workspacePath: '/Users/lzx/Documents/GitHub/HtDot' },
  commanderStatus: 'bound',
  panel: 'present',
  capabilityPanel: 'absent',
  counts: {},
  workspaces: [
    { id: 'ws_1', name: 'HtDot', path: '/Users/lzx/Documents/GitHub/HtDot', allowed: true, summary: '电商后台', policy: 'auto', permissionPreset: 'workspace-write' },
    { id: 'ws_2', name: 'LowCode', path: '/Users/lzx/Documents/GitHub/LowCode', allowed: false, summary: '', policy: 'inherit', permissionPreset: '' },
  ],
  tasks: [],
  pendingDispatch: null,
  workSessions: [],
  messages: [],
  busy: false,
  lastTurnId: null,
  activity: null,
  lastEventAt: now,
  ui: { theme: 'follow' },
  rotation: {
    enabled: true,
    periodDays: 3,
    includeUserTail: true,
    generation: 4,
    startedAt: now - 2 * DAY,
    dueAt: now + DAY,
    due: false,
    rotating: false,
  },
  formerCommanders: [
    { sessionId: 'ses_old_2', generation: 3, startedAt: now - 5 * DAY, retiredAt: now - 2 * DAY },
    { sessionId: 'ses_old_1', generation: 2, startedAt: now - 9 * DAY, retiredAt: now - 5 * DAY },
  ],
  config: {
    commander: {
      sessionId: 'ses_cmdr_8f31a2',
      workspaceId: 'ws_1',
      rotation: { enabled: true, periodDays: 3, includeUserTail: true, toolAudit: true, generation: 4 },
    },
    jev: {
      endpoint: 'https://api.typesafe.ai/v1/systemone',
      model: 'jev-latest',
      apiKeyEnv: 'TYPESAFE_API_KEY',
      workspaceThreshold: 0.8,
      sessionThreshold: 0.8,
      timeoutMs: 1500,
      autoDispatch: false,
      confirmTimeoutMinutes: 30,
    },
    board: { dependencyDefaultMode: 'done' },
    injection: { maxChars: 8192 },
    ui: { theme: 'follow', entryEnabled: true, nativeShell: true, orbActivity: 'f', orbIncludeQueued: false },
  },
  configLoaded: true,
}

let view = { ...baseView }
let refreshCalls = 0
let loadConfigCalls = 0
const listeners = new Set()
const configPatches = []
const workspacePatches = []
const bindings = []
const rotations = []
const sent = []
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
  notify(patch) { view = { ...view, ...patch }; for (const listener of listeners) listener() },
  start() {}, dispose() {}, refresh: async () => { refreshCalls += 1 },
  loadConfig: async () => { loadConfigCalls += 1 },
  listSessions: async (workspaceId) => { sent.push({ listSessions: workspaceId }); return { ok: true, data: { sessions: [], truncated: false } } },
  saveConfig: async (patch) => { configPatches.push(patch); return { ok: true, data: {} } },
  saveWorkspaces: async (rows) => { workspacePatches.push(rows); return { ok: true, data: [] } },
  bind: async (request) => { bindings.push(request); return { ok: true, data: {} } },
  rotateCommander: async (force) => { rotations.push(force); return { ok: true, data: { rotated: true, generation: 5, sessionId: 'ses_new' } } },
  testJev: async () => ({ ok: true, data: { ok: true, latencyMs: 12, model: 'jev-latest' } }),
  saveEntryPos: async () => {},
  send: async () => ({ ok: true, messageId: 'x' }),
  sendInjection: async () => ({ ok: true, messageId: 'x' }),
  patchBoardTask: async () => ({ ok: true, data: {} }),
  archiveTask: async () => ({ ok: true, data: {} }),
  restoreTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }),
  pauseTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }),
  reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  loadArchive: async () => ({ ok: true, data: { tasks: [] } }),
  getTaskDetail: async () => ({ ok: true, data: {} }),
}

const container = document.createElement('div')
document.body.append(container)
const root = createRoot(container)
let mountError = null
try {
  await act(async () => {
    root.render(React.createElement(settings.component, { store, t }))
  })
} catch (error) {
  mountError = error
}
check('settings mounts without throwing', mountError === null, mountError?.message)
check('settings mount refreshes the snapshot on open (close/reopen cannot rely on stale page store)',
  refreshCalls === 1, `refreshCalls=${refreshCalls}`)
check('settings mount still loads config once', loadConfigCalls === 1, `loadConfigCalls=${loadConfigCalls}`)

const panel = container.querySelector('.dshc-settings-panel')
const saveBar = container.querySelector('.dshc-savebar')
const tab = id => container.querySelector(`.dshc-settings-tab[data-module="${id}"]`)
const click = async element => {
  if (element === undefined || element === null) throw new Error('click target missing')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const saveCurrent = async () => {
  const button = saveBar.querySelector('button[data-variant="primary"]')
  check('save button exists', button !== undefined)
  await click(button)
}

check('renders exactly five top tabs', container.querySelectorAll('.dshc-settings-tab').length === 5)
check('default tab is commander', tab('commander')?.getAttribute('aria-selected') === 'true')
check('no second settings navigation rail', container.querySelector('[class*="settings-nav"]') === null)
check('page header shows bound generation', container.querySelector('.dshc-page-head')?.textContent?.includes('已绑定 · 第 4 任') === true)
check('binding summary has workspace/session/rotation stats',
  panel?.textContent?.includes('工作区') === true
  && panel?.textContent?.includes('会话') === true
  && panel?.textContent?.includes('轮换') === true
  && panel?.textContent?.includes('ses_cmdr_8f31a2') === true)
check('commander module has no model/reasoning surface',
  panel?.textContent?.includes('Provider') === false
  && panel?.textContent?.includes('推理力度') === false
  && panel?.textContent?.includes('模型与推理') === false
  && panel?.textContent?.includes('Agent 预设') === false)
check('settings text leaks no i18n key', /\bsettings\.[a-z]/u.test(container.textContent) === false, container.textContent.match(/\bsettings\.[a-z][a-zA-Z.]*/u)?.[0])

// v4（2026-12-09）：验收只属于人；2026-12-11 指挥官模块新增唯一可保存字段「依赖默认档位」。
check('acceptance permission card is gone', panel?.textContent?.includes('验收权限') === false)
check('commander module exposes dependency default gate', panel?.textContent?.includes('依赖默认档位') === true)
const depDefaultSelect = panel?.querySelector('[data-role="dependency-default-mode"]')
check('dependency default reads back done', depDefaultSelect?.value === 'done', depDefaultSelect?.value)
check('commander tab posts no config patch before saving', configPatches.length === 0, JSON.stringify(configPatches))
check('save bar reports everything saved on the commander tab', saveBar?.textContent?.includes('已保存') === true, saveBar?.textContent)
await act(async () => {
  depDefaultSelect.value = 'report'
  depDefaultSelect.dispatchEvent(new window.Event('change', { bubbles: true }))
})
const depSave = panel?.querySelector('[data-role="dependency-default-save"]')
check('changing default enables its save button', depSave?.disabled === false)
await click(depSave)
check('dependency default save posts board patch', configPatches.length === 1 && configPatches[0]?.board?.dependencyDefaultMode === 'report', JSON.stringify(configPatches[0] ?? null))
check('dependency default save shows saved text', panel?.textContent?.includes('依赖默认档位已保存') === true)

// 2026-12-27：指挥官模块新增「截断最大字符数」（injection.maxChars）。
const injectionCard = [...container.querySelectorAll('.dshc-settings-panel section.dshc-card')]
  .find(node => node.textContent?.includes('截断最大字符数') === true)
check('commander module exposes truncation max chars card', injectionCard !== undefined)
const injectionInput = injectionCard?.querySelector('[data-role="injection-max-chars"]')
check('truncation max input reads back 8192', injectionInput?.value === '8192', injectionInput?.value)
check('truncation card shows effective value, default and code-point unit',
  injectionCard?.textContent?.includes('当前生效 8192') === true
  && injectionCard?.textContent?.includes('当前生效值：8192') === true
  && injectionCard?.textContent?.includes('默认值：8192') === true
  && injectionCard?.textContent?.includes('Unicode 字符（码点）') === true)
check('truncation hint shows configurable and recommended ranges',
  injectionCard?.textContent?.includes('1024–32768') === true
  && injectionCard?.textContent?.includes('2048–16384') === true)
check('truncation card explains what it controls and what it does not',
  injectionCard?.textContent?.includes('管什么：') === true
  && injectionCard?.textContent?.includes('不管什么：') === true
  && injectionCard?.textContent?.includes('仍限 8192 字符') === true)
const injectionSave = injectionCard?.querySelector('[data-role="injection-max-save"]')
check('truncation save is disabled while unchanged', injectionSave?.disabled === true)
const injectionNumberSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
await act(async () => {
  injectionNumberSetter.call(injectionInput, '512')
  injectionInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('out-of-range truncation value shows readable error before saving',
  injectionCard?.querySelector('[data-role="injection-error"]')?.textContent?.includes('1024–32768') === true)
await click(injectionSave)
check('out-of-range truncation value is rejected without a config request', configPatches.length === 1, JSON.stringify(configPatches))
await act(async () => {
  injectionNumberSetter.call(injectionInput, '2000.5')
  injectionInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await click(injectionSave)
check('non-integer truncation value is rejected without a config request', configPatches.length === 1)
await act(async () => {
  injectionNumberSetter.call(injectionInput, '2000')
  injectionInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('valid truncation value clears inline error', injectionCard?.querySelector('[data-role="injection-error"]') === null)
await click(injectionSave)
check('truncation save posts injection.maxChars=2000',
  configPatches.length === 2 && configPatches.at(-1)?.injection?.maxChars === 2000,
  JSON.stringify(configPatches.at(-1) ?? null))
check('truncation save shows saved text', injectionCard?.textContent?.includes('截断最大字符数已保存') === true)
await act(async () => {
  store.notify({ config: { ...view.config, injection: { maxChars: 2000 } } })
})
check('effective badge follows the saved config value',
  [...container.querySelectorAll('.dshc-settings-panel section.dshc-card')]
    .find(node => node.textContent?.includes('截断最大字符数') === true)?.textContent?.includes('当前生效 2000') === true)

// 工作区：插件 absent，两个 option + select 禁用；auto 原值保留只读。
await click(tab('workspace'))
const wsRows = () => [...container.querySelectorAll('.dshc-ws-row')]
check('workspace tab shows both workspaces', wsRows().length === 2, String(wsRows().length))
const policySelect = wsRows()[0]?.querySelector('[data-role="workspace-policy"]')
check('capability select is disabled when panel absent', policySelect?.disabled === true)
check('both capability options are disabled when panel absent',
  [...(policySelect?.querySelectorAll('option') ?? [])].every(option => option.disabled === true))
check('stored auto value is preserved read-only', policySelect?.value === 'auto', policySelect?.value)
check('permission select stays enabled', wsRows()[0]?.querySelector('[data-role="workspace-permission"]')?.disabled === false)
check('row explains auto is treated as inherit and not rewritten',
  wsRows()[0]?.textContent?.includes('按「继承工作区能力」处理，不会被改写') === true)
check('capability reason block is visible',
  container.querySelector('#dshc-capability-reason')?.textContent?.includes('未检测到 dsh-capability-settings') === true)
check('unavailable options are previewed as disabled',
  container.querySelectorAll('.dshc-capability-option[data-disabled="true"]').length === 2)

const summaryButton = wsRows()[0]?.querySelector('.dshc-ws-summary-btn')
await click(summaryButton)
const editor = wsRows()[0]?.querySelector('.dshc-ws-summary-editor')
check('summary expands in place', editor !== undefined && editor !== null)
check('expanded editor contains only the summary textarea, no policy/permission selects',
  editor?.querySelectorAll('select').length === 0 && editor?.querySelector('textarea') !== undefined)
const textarea = editor.querySelector('textarea')
const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
await act(async () => {
  valueSetter.call(textarea, '电商后台与订单导出')
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await saveCurrent()
check('workspace save preserves the stored auto policy while panel absent',
  workspacePatches.length === 1 && workspacePatches[0][0]?.policy === 'auto' && workspacePatches[0][0]?.summary === '电商后台与订单导出',
  JSON.stringify(workspacePatches[0]?.[0]))

// 插件 present：同一个面板重渲染后 select 与两个 option 都恢复可用。
await act(async () => { store.notify({ capabilityPanel: 'present' }) })
const enabledPolicy = wsRows()[0]?.querySelector('[data-role="workspace-policy"]')
check('capability select enables when panel present', enabledPolicy?.disabled === false)
check('both options enable when panel present',
  [...(enabledPolicy?.querySelectorAll('option') ?? [])].every(option => option.disabled === false))
check('capability reason block disappears when panel present', container.querySelector('#dshc-capability-reason') === null)

// 派发：超时与确认提醒单列。
await click(tab('dispatch'))
const timeoutStack = container.querySelector('.dshc-field-stack')
const stackFields = [...(timeoutStack?.children ?? [])]
check('timeout stack contains exactly two field rows', stackFields.length === 2, String(stackFields.length))
check('timeout fields are full-row labels', stackFields.every(node => node.classList.contains('dshc-field')))
check('timeout and confirmation timeout are separate rows',
  stackFields[0]?.textContent?.includes('Jev 超时（毫秒）') === true
  && stackFields[1]?.textContent?.includes('派发确认超时（分钟）') === true)
const confirmInput = stackFields[1]?.querySelector('input[type="number"]')
const numberSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
await act(async () => {
  numberSetter.call(confirmInput, '1')
  confirmInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await saveCurrent()
check('dispatch save sends confirmTimeoutMinutes=1',
  configPatches.at(-1)?.jev?.confirmTimeoutMinutes === 1,
  JSON.stringify(configPatches.at(-1)))

// 轮换：secondary 按钮在绑定卡右侧；历任行可绑回。
await click(tab('rotation'))
// R7：上下文用量阈值配置（开关 + 1–99 整数阈值 + 校验 + 保存负载 + 头部摘要）。
const ctxToggle = [...container.querySelectorAll('[role="switch"]')].find(el => el.getAttribute('aria-label') === '上下文用量达到阈值时轮换')
const ctxInput = container.querySelector('[data-role="rotation-context-threshold"]')
check('rotation exposes context threshold toggle + input', ctxToggle !== undefined && ctxInput !== null)
check('context threshold defaults off/80 and input disabled when off',
  ctxToggle?.getAttribute('aria-checked') === 'false' && ctxInput?.value === '80' && ctxInput?.disabled === true)
await click(ctxToggle)
check('enabling context threshold enables the threshold input', ctxInput?.disabled === false)
const ctxValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
await act(async () => {
  ctxValueSetter.call(ctxInput, '100')
  ctxInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await saveCurrent()
check('out-of-range context threshold blocks save with a readable error',
  configPatches.every(patch => patch?.commander?.rotation === undefined || patch.commander.rotation.contextThresholdPct !== 100)
  && container.textContent?.includes('上下文用量阈值必须是 1–99 的整数') === true)
await act(async () => {
  ctxValueSetter.call(ctxInput, '85')
  ctxInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await saveCurrent()
check('rotation save sends contextThresholdEnabled/Pct',
  configPatches.at(-1)?.commander?.rotation?.contextThresholdEnabled === true
  && configPatches.at(-1)?.commander?.rotation?.contextThresholdPct === 85,
  JSON.stringify(configPatches.at(-1)))
check('rotation header reflects the context condition', container.textContent?.includes('上下文 ≥ 85%') === true)

const rotateButton = container.querySelector('[data-role="rotate-now"]')
check('rotate now is secondary', rotateButton?.getAttribute('data-variant') === 'secondary')
check('rotate now sits in the binding card side group', rotateButton?.parentElement?.classList.contains('dshc-binding-side') === true)
check('binding side places the status pill before rotate now',
  rotateButton?.parentElement?.children?.[0]?.classList.contains('dshc-pill') === true)
check('rotation history has current + two retired rows', container.querySelectorAll('.dshc-history-row').length === 3)
check('current row is marked and both actions exist',
  container.querySelector('.dshc-history-row[data-current="true"]') !== null
  && container.querySelector('[data-role="rebind"]') !== null)
await click(container.querySelector('[data-role="rebind"]'))
check('rebind posts select for the retired session',
  bindings.at(-1)?.mode === 'select' && bindings.at(-1)?.sessionId === 'ses_old_2',
  JSON.stringify(bindings.at(-1)))
await click(rotateButton)
check('rotate now calls the existing rotation route', rotations.at(-1) === true)
// Host refresh brings the old current session into formerCommanders; the UI reads the list.
await act(async () => {
  store.notify({
    binding: { sessionId: 'ses_new', workspaceId: 'ws_1', workspacePath: '/Users/lzx/Documents/GitHub/HtDot' },
    rotation: { ...view.rotation, generation: 5, startedAt: now },
    formerCommanders: [
      { sessionId: 'ses_cmdr_8f31a2', generation: 4, startedAt: now - 2 * DAY, retiredAt: now },
      ...baseView.formerCommanders,
    ],
  })
})
check('rotation refresh inserts the old current session into history', container.querySelectorAll('.dshc-history-row').length === 4)
check('history keeps the new current row first and the retired old current second',
  container.querySelector('.dshc-history-row[data-current="true"]')?.textContent?.includes('ses_new') === true
  && container.querySelectorAll('.dshc-history-row')[1]?.textContent?.includes('ses_cmdr_8f31a2') === true)

// 外观：原型三卡。
await click(tab('appearance'))
check('appearance tab keeps three cards', container.querySelectorAll('.dshc-settings-panel section.dshc-card').length === 3)

// 关闭再打开 = DSH SettingsRoot 的 {open && <SettingsPanel/>} 卸载后重新挂载本组件。
await act(async () => { root.unmount() })
const reopened = document.createElement('div')
document.body.append(reopened)
const reopenedRoot = createRoot(reopened)
await act(async () => {
  reopenedRoot.render(React.createElement(settings.component, { store, t }))
})
check('reopening settings refreshes the snapshot again', refreshCalls === 2, `refreshCalls=${refreshCalls}`)
await act(async () => { reopenedRoot.unmount() })

const failed = results.filter(item => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) {
  console.error('FAILED:', failed.map(item => item.name).join(' | '))
  process.exit(1)
}
process.exit(0)
