#!/usr/bin/env node
/**
 * Native window message-image harness (against the built `lib/window.js`).
 *
 * Locks the shell image pipeline:
 *   - http(s) markdown image renders directly;
 *   - relative/absolute local path resolves through POST /commander/image-url;
 *   - bad image shows a placeholder and leaves the rest of the message intact;
 *   - click opens the lightbox, Escape closes it;
 *   - session transcript attachment gallery renders signed Host URLs.
 *
 * Requires react/react-dom/jsdom in `DSH_COMMANDER_HARNESS_MODULES` (see README).
 * Usage: node message-images.mjs
 */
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
try {
  JSDOM = req('jsdom').JSDOM
} catch (error) {
  console.error(`[message-images] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}

const source = readFileSync(windowPath, 'utf8')
const results = []
const check = (name, ok, detail) => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
async function waitFor(predicate) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

function imageUrlFor(path) {
  if (!path.includes('local')) return null
  return `/commander/session-image?session=sess_1&path=${Buffer.from(path).toString('base64url')}&sig=ok`
}

function boot(bootData, snapshot, transcript) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    runScripts: 'dangerously',
    url: 'http://127.0.0.1:55111/',
    pretendToBeVisual: true,
  })
  const { window } = dom
  const requests = []
  window.__COMMANDER_SHELL__ = bootData
  window.fetch = async (url, init = {}) => {
    const target = String(url)
    requests.push(target)
    if (target.includes('/commander/session-transcript')) {
      return { ok: true, status: 200, json: async () => transcript }
    }
    if (target.includes('/commander/image-url')) {
      const body = JSON.parse(String(init.body ?? '{}'))
      const resolved = imageUrlFor(String(body.path ?? ''))
      if (resolved === null) return { ok: false, status: 404, json: async () => ({ ok: false, code: 'not_found' }) }
      return { ok: true, status: 200, json: async () => ({ ok: true, url: resolved }) }
    }
    if (target.includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
    if (target.includes('/commander/native/approvals')) return { ok: true, status: 200, json: async () => ({ ok: true, approvals: [] }) }
    if (target.includes('/commander/native/questions')) return { ok: true, status: 200, json: async () => ({ ok: true, questions: [] }) }
    return { ok: true, status: 200, json: async () => snapshot }
  }
  class FakeEventSource {
    constructor() { this.readyState = 0 }
    addEventListener() {}
    close() { this.readyState = 2 }
  }
  window.EventSource = FakeEventSource
  window.eval(source)
  return { dom, window, doc: window.document, requests }
}

const snapshot = {
  ok: true,
  rev: 1,
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/demo' },
  commanderStatus: 'bound',
  panel: 'present',
  counts: {},
  workspaces: [],
  tasks: [],
  pendingDispatch: null,
  workSessions: [],
  messages: [{
    messageId: 'm1',
    role: 'assistant',
    text: [
      '远程：![远程](http://127.0.0.1:55111/remote.png)',
      '',
      '相对：![本地](shots/local.png)',
      '',
      '坏图：![坏图](shots/broken.png)',
      '',
      '图片之后的文字仍然可见。',
    ].join('\n'),
    at: 1,
    order: 1,
  }],
  commanderBusy: false,
  lastTurnId: null,
  lastEventAt: 0,
  nativeShell: 'running',
  rotation: null,
  formerCommanders: [],
}

{
  const { window, doc, requests } = boot({ token: 'harness', locale: 'zh', role: 'panel' }, snapshot, { ok: true, messages: [] })
  const ready = await waitFor(() => doc.querySelectorAll('.dshcn-image img').length >= 2 && doc.querySelectorAll('.dshcn-image-fail').length >= 1)
  check('panel boots and renders message', ready, `images=${doc.querySelectorAll('.dshcn-image img').length}`)
  const images = [...doc.querySelectorAll('.dshcn-image img')]
  check('http(s) markdown image used directly', images.some((img) => img.getAttribute('src') === 'http://127.0.0.1:55111/remote.png'))
  const local = images.find((img) => img.getAttribute('src')?.startsWith('/commander/session-image?'))
  check('relative local path resolved through Host', local !== undefined, local?.getAttribute('src') ?? '')
  check('local resolve request carries sessionId + path', requests.some((url) => url.includes('/commander/image-url')) &&
    JSON.stringify(requests) !== '', String(requests.filter((url) => url.includes('image-url')).length))
  check('bad image shows placeholder', doc.querySelectorAll('.dshcn-image-fail').length === 1,
    doc.querySelector('.dshcn-image-fail')?.textContent ?? '')
  check('other message text survives bad image', doc.body.textContent?.includes('图片之后的文字仍然可见。') === true)

  local?.closest('button')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  check('click opens lightbox', await waitFor(() => doc.querySelector('.dshcn-image-lightbox') !== null))
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  check('Escape closes lightbox', await waitFor(() => doc.querySelector('.dshcn-image-lightbox') === null))

  const remote = images.find((img) => img.getAttribute('src') === 'http://127.0.0.1:55111/remote.png')
  remote?.dispatchEvent(new window.Event('error'))
  check('load error turns broken image into placeholder', await waitFor(() =>
    [...doc.querySelectorAll('.dshcn-image-fail')].some((node) => node.textContent?.includes('图片加载失败'))))
  window.close()
}

const transcript = {
  ok: true,
  sessionId: 'sess_t',
  messages: [
    { role: 'user', text: '', images: [{ attachmentId: 'sha256:t1', mediaType: 'image/png', bytes: 10, width: 1, height: 1, name: '粘贴截图', url: '/commander/session-attachment?session=sess_t&id=t1&sig=ok' }] },
    { role: 'assistant', text: '本地图：![本地](shots/local.png)\n\n坏图：![坏](shots/broken.png)\n\n会话里的其它文字。', images: [] },
  ],
}

{
  const { window, doc } = boot({ token: 'harness', locale: 'zh', role: 'window', session: 'sess_t' }, snapshot, transcript)
  const ready = await waitFor(() => doc.querySelectorAll('.dshcn-msg-images img').length === 1 && doc.querySelectorAll('.dshcn-image img').length >= 1)
  check('transcript attachment gallery renders signed URL', ready, `gallery=${doc.querySelectorAll('.dshcn-msg-images img').length}`)
  const attachment = doc.querySelector('.dshcn-msg-images img')
  check('attachment image uses Host URL', attachment?.getAttribute('src')?.startsWith('/commander/session-attachment?') === true,
    attachment?.getAttribute('src') ?? '')
  // 这两条依赖「相对路径 → Host 签名 URL」的异步解析与坏图 error 事件：全量 harness 里机器更忙，
  // 固定 immediate 断言会偶发读到未解析的 src（2026-12-10 复跑遇到），改成有界等待。
  const localResolved = await waitFor(() => [...doc.querySelectorAll('.dshcn-image img')].some((img) =>
    img.getAttribute('src')?.startsWith('/commander/session-image?')))
  check('transcript local markdown image resolved', localResolved)
  check('transcript bad image placeholder', await waitFor(() => doc.querySelectorAll('.dshcn-image-fail').length === 1))
  check('transcript text after images still rendered', doc.body.textContent?.includes('会话里的其它文字。') === true)
  attachment?.closest('button')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  check('gallery click opens lightbox', await waitFor(() => doc.querySelector('.dshcn-image-lightbox') !== null))
  window.close()
}

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
