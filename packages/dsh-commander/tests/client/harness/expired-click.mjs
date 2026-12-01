#!/usr/bin/env node
/** Expired source: the card remains clickable and shows an explicit error. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')
function depRequire() { const modules = process.env.DSH_COMMANDER_HARNESS_MODULES; return modules ? createRequire(resolve(modules, 'harness-anchor.cjs')) : createRequire(fileURLToPath(import.meta.url)) }
const req = depRequire(); let JSDOM
try { JSDOM = req('jsdom').JSDOM } catch (error) { console.error(`[expired-click] ${error.message}`); process.exit(2) }
const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { runScripts: 'dangerously', url: 'http://127.0.0.1:55116/', pretendToBeVisual: true })
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }
const now = Date.now(); const approvals = [{ id: 'gone', toolName: 'bash', reason: '已失效审批', at: now - 10 * 60_000, canAnswer: true, stale: false, staleAt: now - 1, sessionId: 's', workspaceName: 'htdot-project', sessionTitle: '会话' }]
const snapshot = { ok: true, rev: 1, binding: { sessionId: 's', workspaceId: 'w' }, commanderStatus: 'bound', panel: 'absent', counts: {}, workspaces: [], tasks: [], pendingDispatch: null, workSessions: [], messages: [], commanderBusy: false, commanderActivity: null, lastTurnId: 1, nativeShell: 'running', rotation: null, formerCommanders: [] }
window.fetch = async (url, init) => {
  const path = String(url)
  if (init?.method === 'POST' && path.includes('/native/approval/')) return { ok: false, status: 404, json: async () => ({ ok: false, code: 'not_found', message: 'gone' }) }
  if (path.includes('/native/approvals')) return { ok: true, status: 200, json: async () => ({ ok: true, approvals }) }
  if (path.includes('/native/questions')) return { ok: true, status: 200, json: async () => ({ ok: true, questions: [] }) }
  if (path.includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  return { ok: true, status: 200, json: async () => snapshot }
}
class FakeEventSource { constructor(){this.listeners=new Map()} addEventListener(n,l){this.listeners.set(n,l)} close(){} }
window.EventSource = FakeEventSource
window.__TAURI__ = { core: { invoke: async () => null }, window: { getCurrentWindow: () => ({ startDragging: async () => {} }) }, event: { listen: async () => () => {} } }
window.eval(source)
const sleep = ms => new Promise(r => setTimeout(r, ms)); async function waitFor(p){for(let i=0;i<80;i++){if(p())return true;await sleep(20)}return false}
const doc = window.document; const button = label => [...doc.querySelectorAll('button')].find(n => (n.textContent ?? '').trim() === label)
const results=[]; function check(name, condition, detail){results.push(Boolean(condition)); console.log(`${condition?'PASS':'FAIL'} ${name}${detail===undefined?'':` — ${detail}`}`)}
check('old peek still actionable after staleAt', await waitFor(() => doc.querySelector('.dshcn-attn-peek') !== null) && button('允许本次') !== undefined)
button('允许本次')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('404 shows explicit expired error', await waitFor(() => (doc.body.textContent ?? '').includes('请求已过期或已处理')))
check('card/peek is not silently removed', doc.querySelector('.dshcn-attn-peek') !== null)
check('no confirm UI appears', button('确认允许') === undefined)
window.close(); const failed=results.filter(ok=>!ok).length; console.log(`\n${results.length-failed}/${results.length} checks passed`); process.exit(failed===0?0:1)
