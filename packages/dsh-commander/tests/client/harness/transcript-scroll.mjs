#!/usr/bin/env node
/** Native session transcript scroll harness. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
let JSDOM
try { JSDOM = req('jsdom').JSDOM } catch (error) { console.error(error.message); process.exit(2) }

const results = []
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`) }
const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { runScripts: 'dangerously', url: 'http://127.0.0.1:55111/', pretendToBeVisual: true })
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'window', session: 'sess_scroll' }
const wait = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(fn) { for (let i = 0; i < 300; i += 1) { if (fn()) return true; await wait(20) } return false }
let resolveTranscript
window.fetch = async (url) => {
  const u = String(url)
  if (u.includes('/commander/session-transcript')) {
    const body = await new Promise(r => { resolveTranscript = r })
    return { ok: true, status: 200, json: async () => body }
  }
  return { ok: true, status: 200, json: async () => ({ ok: true }) }
}
class FakeEventSource { addEventListener() {} close() {} }
window.EventSource = FakeEventSource
window.eval(source)
const doc = window.document
await waitFor(() => doc.querySelector('.dshcn-transcript-body') !== null)
const body = doc.querySelector('.dshcn-transcript-body')
let top = 0
Object.defineProperty(body, 'scrollHeight', { configurable: true, get: () => 1000 })
Object.defineProperty(body, 'clientHeight', { configurable: true, get: () => 200 })
Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => top, set: v => { top = v } })
check('loading state before transcript data', body.textContent.includes('加载中'), body.textContent.slice(0, 30))
// 窗口 bundle 可能先渲染壳、再发起 transcript 请求；等 fetch 真正到达后再 resolve。
if (!(await waitFor(() => typeof resolveTranscript === 'function'))) throw new Error('transcript request was never made')
resolveTranscript({ messages: [
  { role: 'user', text: '第一条' },
  { role: 'assistant', text: '第二条' },
  { role: 'assistant', text: '最新一条' },
] })
check('async data renders', await waitFor(() => body.textContent.includes('最新一条')))
await wait(420)
check('opens at latest (bottom) after async render', top === 1000, String(top))
check('stick marker stays true at bottom', body.getAttribute('data-stick') === 'true', body.getAttribute('data-stick') || '')
top = 120
body.dispatchEvent(new window.Event('scroll'))
await wait(380)
check('user scroll up is not forced back', top === 120, String(top))
check('stick marker false after user scroll', body.getAttribute('data-stick') === 'false', body.getAttribute('data-stick') || '')
window.close()
const failed = results.filter(ok => !ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
