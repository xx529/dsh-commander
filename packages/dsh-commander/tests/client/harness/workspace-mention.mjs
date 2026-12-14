#!/usr/bin/env node
/**
 * Commander workspace `@` shortcut, against the built `lib/client.js`:
 * the bundle must resolve the official input-trigger service late through
 * `ctx.inject`, register exactly one extra `@` source, serve candidates only
 * for the bound commander session, and pick plain `@workspace ` text.
 *
 * The real DSH pipeline owns trigger detection, the menu, keyboard/IME and
 * span replacement; this script pins the Client half's wiring and data.
 *
 * Usage: node workspace-mention.mjs [path-to-lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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
    console.error(`[workspace-mention] missing optional dependency "${name}": ${error.message}`)
    console.error('[workspace-mention] install react/react-dom in a scratch dir and set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}
const React = load('react')
const jsxRuntime = load('react/jsx-runtime')

const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition), ...(detail === undefined ? {} : { detail }) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

// ---- fake Host snapshot (one commander binding + enabled/disabled workspaces) ----
const snapshot = {
  rev: 1,
  binding: { sessionId: 'session-commander', workspaceId: 'ws-cmd', workspacePath: '/repo/cmd' },
  commanderStatus: 'bound',
  panel: 'present',
  capabilityPanel: 'present',
  counts: {},
  tasks: [
    { id: 'task_p0', title: '实现足球实验调优平台P0', status: 'running' },
    { id: 'task_docs', title: '整理看板交互说明', status: 'review' },
    { id: 'task_archived', title: '已归档任务', status: 'archived' },
    { id: 'task_cancelled', title: '已取消任务', status: 'cancelled' },
  ],
  workspaces: [
    { id: 'aaaaaaaa1111', name: 'Alpha', path: '/repos/alpha', allowed: true },
    { id: 'bbbbbbbb2222', name: 'Beta', path: '/repos/beta', allowed: true },
    { id: 'cccccccc3333', name: 'Hidden', path: '/repos/hidden', allowed: false },
  ],
  pendingDispatch: null,
  messages: [],
  commanderBusy: false,
  rotation: null,
  formerCommanders: [],
}
const originalFetch = globalThis.fetch
globalThis.fetch = async (input) => {
  const url = String(input)
  const body = url.includes('/commander/config')
    ? { ui: { entryEnabled: false }, commander: { sessionId: 'session-commander' } }
    : snapshot
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

// ---- load the wrapped Client bundle ----
let loaded = null
globalThis.window = {
  __ModuleLoader__: {
    load(options) { loaded = options },
  },
}
const source = readFileSync(clientPath, 'utf8')
// eslint-disable-next-line no-new-func
new Function('window', source)(globalThis.window)
check('loader called', loaded !== null)
check('module id', loaded?.id === 'dsh-commander', String(loaded?.id))
const primitivesStub = {
  MarkdownText: ({ text }) => React.createElement('div', { className: 'markdown' }, text),
}
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`unexpected runtime require: ${id}`)
})
check('no cross-plugin input-trigger import', !source.includes('dsh-client-ui-input-trigger'), 'service is resolved through ctx.inject')
check('inputTriggers stays a soft dependency', Array.isArray(moduleExports.inject) && !moduleExports.inject.includes('inputTriggers'), JSON.stringify(moduleExports.inject))

// ---- fake Cordis client context; capture the late-injected source ----
const registered = []
const disposers = []
const ctx = {
  slots: {
    inject(name, register) { const dispose = register(); disposers.push(dispose); return dispose },
    register() { return () => {} },
  },
  effect(callback, label) {
    const dispose = callback()
    if (typeof dispose === 'function') disposers.push(dispose)
    void label
  },
  get() { return undefined },
  inject(deps, callback) {
    callback({
      ...ctx,
      ...(deps.includes('inputTriggers')
        ? {
          inputTriggers: {
            registerSource(src) { registered.push(src); return () => {} },
          },
        }
        : {}),
    })
  },
}
const applyError = (() => {
  try {
    moduleExports.apply(ctx)
    return null
  } catch (error) {
    return error
  }
})()
check('apply() does not throw', applyError === null, applyError?.message)

await new Promise(resolveWait => setTimeout(resolveWait, 100))
check('two extra @ sources registered', registered.length === 2, registered.map(source => source.name).join(','))
const triggerSource = registered.find(source => source.name === 'commander-workspace')
const taskSource = registered.find(source => source.name === 'commander-tasks')
check('source trigger is @', triggerSource?.trigger === '@', String(triggerSource?.trigger))
check('source name is unique', triggerSource?.name === 'commander-workspace', String(triggerSource?.name))
check('source order leads native groups', triggerSource?.order === -10, String(triggerSource?.order))
check('source hides its raw group title', triggerSource?.showGroupTitle === false, String(triggerSource?.showGroupTitle))
check('task source trigger/order are wired', taskSource?.trigger === '@' && taskSource?.order === -9, `${String(taskSource?.trigger)}/${String(taskSource?.order)}`)

const worker = await triggerSource.candidates({ sessionId: 'session-worker' }, { query: '' })
check('normal session contributes no workspace rows', worker.length === 0, String(worker.length))

const commander = await triggerSource.candidates({ sessionId: 'session-commander' }, { query: '' })
check('commander session lists enabled workspaces', commander.length === 2, commander.map(row => row.label).join(','))
check('rows show name + path', commander[0]?.label === 'Alpha' && commander[0]?.description === '/repos/alpha', JSON.stringify(commander[0]))
check('rows carry the localized commander section', commander[0]?.section === '指挥官工作区', String(commander[0]?.section))
check('disabled workspace is hidden', commander.every(row => row.label !== 'Hidden'))

const filtered = await triggerSource.candidates({ sessionId: 'session-commander' }, { query: 'beta' })
check('query filters the workspace list', filtered.length === 1 && filtered[0]?.label === 'Beta', filtered.map(row => row.label).join(','))

const pick = commander.length === 0
  ? undefined
  : triggerSource.onPick({ candidate: commander[0], session: { sessionId: 'session-commander' } })
check('pick returns plain text with a trailing space', pick?.text === '@Alpha ', JSON.stringify(pick))
check('picked text has no structured payload', pick !== undefined && Object.keys(pick).sort().join(',') === 'text', pick === undefined ? 'undefined' : Object.keys(pick).join(','))

const workerTasks = await taskSource.candidates({ sessionId: 'session-worker' }, { query: '' })
check('normal session contributes no task rows', workerTasks.length === 0, String(workerTasks.length))

const boardTasks = await taskSource.candidates({ sessionId: 'session-commander' }, { query: '' })
check('commander session lists active board tasks', boardTasks.length === 2, boardTasks.map(row => row.label).join(','))
check('task rows show title + id + section', boardTasks[0]?.label === '实现足球实验调优平台P0' && boardTasks[0]?.description === 'task_p0' && boardTasks[0]?.section === '看板任务', JSON.stringify(boardTasks[0]))
check('trash tasks are excluded', boardTasks.every(row => row.label !== '已归档任务' && row.label !== '已取消任务'))

const filteredTasks = await taskSource.candidates({ sessionId: 'session-commander' }, { query: '看板' })
check('query filters tasks by title', filteredTasks.length === 1 && filteredTasks[0]?.label === '整理看板交互说明', filteredTasks.map(row => row.label).join(','))
const filteredById = await taskSource.candidates({ sessionId: 'session-commander' }, { query: 'TASK_P0' })
check('query filters tasks by id case-insensitively', filteredById.length === 1 && filteredById[0]?.description === 'task_p0', filteredById.map(row => row.label).join(','))

const taskPick = boardTasks.length === 0
  ? undefined
  : taskSource.onPick({ candidate: boardTasks[0], session: { sessionId: 'session-commander' } })
check('task pick returns title + id + trailing space', taskPick?.text === '实现足球实验调优平台P0 task_p0 ', JSON.stringify(taskPick))

for (const dispose of disposers.reverse()) {
  try { if (typeof dispose === 'function') dispose() } catch { /* best effort */ }
}
globalThis.fetch = originalFetch

const failed = results.filter(result => !result.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
