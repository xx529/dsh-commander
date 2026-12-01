#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
const req = modules ? createRequire(resolve(modules, 'anchor.cjs')) : createRequire(import.meta.url)
let JSDOM
try { JSDOM = req('jsdom').JSDOM } catch (error) { console.error(error.message); process.exit(2) }
const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { runScripts: 'dangerously', url: 'http://127.0.0.1:55111/', pretendToBeVisual: true })
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }
const now = Date.now()
const snapshot = {
  ok: true, rev: 1, binding: { sessionId: 's', workspaceId: 'w' }, commanderStatus: 'bound', panel: 'absent', counts: {},
  workspaces: [], tasks: [], pendingDispatch: {
    decisionId: 'd-timeout', taskId: 't-timeout', taskTitle: '已超时任务',
    recommendation: { workspaceId: 'w', workspaceName: '工作区', mode: 'new' },
    candidates: [], createdAt: now - 120000, expiresAt: now - 1000,
  }, workSessions: [], messages: [], commanderBusy: false, commanderActivity: null, lastTurnId: 1,
  nativeShell: 'running', rotation: null, formerCommanders: [],
}
window.__TAURI__ = { core: { invoke: async () => null }, window: { getCurrentWindow: () => ({ startDragging: async () => {} }) }, event: { listen: async () => () => {} } }
window.fetch = async () => ({ ok: true, status: 200, json: async () => snapshot })
class FakeEventSource { addEventListener() {} close() {} }
window.EventSource = FakeEventSource
window.eval(source)
await new Promise(r => setTimeout(r, 400))
const doc = window.document
const present = doc.querySelector('[data-kind="dispatch"]') !== null
const text = doc.body.textContent ?? ''
const ok = !present && !text.includes('已超时任务')
console.log(`${ok ? 'PASS' : 'FAIL'} timed-out dispatch card is auto-removed`)
window.close()
process.exit(ok ? 0 : 1)
