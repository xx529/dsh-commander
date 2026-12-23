#!/usr/bin/env node
/**
 * 原生壳快捷输入真实链路 E2E（真实 native shell + 真实 lib/window.js + 假 Host）。
 *
 * 为什么不用页面内 DOM 事件注入：2026-12-23 v0.4.12 的 NSPanel 重分类回归中，
 * 合成的 input/keydown 事件仍能通过 React 提交（旧 e2e 是绿的），但真实键盘
 * 根本进不了窗口。本脚本只用系统级键盘（osascript / System Events）走
 * WKWebView → NSTextInputClient → React onChange/onKeyDown 的真实路径。
 *
 * 覆盖：quick 输入框自动聚焦 → 键入 → 退格 → 粘贴中文 → Enter 发送 →
 * POST /commander/message 收到正确文本 → 发送后输入框收起。
 *
 * 用法：node tools/dev/native-quick-input-e2e.mjs
 * 前置：pnpm --filter dsh-commander build（lib/window.js + lib/host/native/window-page.js）
 *       + build:native；系统有 osascript 与辅助功能权限。
 * 环境变量 DSHC_PROBE_BINARY 可指定待测壳（默认工作区 native/dist）。
 * 退出码：0 = PASS；1 = FAIL；2 = 产物缺失。
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { arch, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../packages/dsh-commander')
const binary = process.env.DSHC_PROBE_BINARY || join(root, 'native', 'dist', `${platform()}-${arch() === 'x64' ? 'x64' : arch()}`, 'dsh-commander-shell')
const windowPageModule = join(root, 'lib', 'host', 'native', 'window-page.js')
if (!existsSync(binary) || !existsSync(windowPageModule) || !existsSync(join(root, 'lib', 'window.js'))) {
  console.error('[quick-e2e] missing shell binary / window-page / window bundle; run build + build:native first')
  process.exit(2)
}
const { createWindowPage } = await import(pathToFileURL(windowPageModule).href)
const page = createWindowPage({ token: 'quick-e2e', locale: 'zh' })

const now = Date.now()
const snapshot = {
  ok: true, rev: 1, connection: 'live',
  binding: { sessionId: 'sess-commander', workspaceId: 'ws-1', workspacePath: '/tmp/e2e' },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'ws-1', name: 'dsh-commander', path: '/tmp/e2e', allowed: true }],
  tasks: [], workSessions: [], messages: [], commanderBusy: false, commanderActivity: null,
  lastTurnId: 0, lastEventAt: 0, nativeShell: 'running', rotation: null, formerCommanders: [],
  pendingDispatch: null,
}
const posts = []
const pageErrors = []
const sseClients = new Set()
const stateDir = mkdtempSync(join(tmpdir(), 'dshc-quick-e2e-'))
let child
let finished = false
let clipboardBefore = null
let originalInputSource = null
let inputSourceChanged = false

const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))

/* ---------- 系统输入源 helper（临时切 ABC 做确定性键入，结束时恢复） ---------- */
const INPUTSLIST_SWIFT = `
import Carbon
func sourceId(_ src: TISInputSource) -> String {
    guard let ptr = TISGetInputSourceProperty(src, kTISPropertyInputSourceID) else { return "" }
    return (Unmanaged<CFString>.fromOpaque(ptr).takeUnretainedValue() as String)
}
let current = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue()
let currentId = current.map(sourceId) ?? ""
if CommandLine.arguments.count > 1 {
    let wanted = CommandLine.arguments[1]
    if wanted != currentId, let list = TISCreateInputSourceList(nil, false)?.takeRetainedValue() as? [TISInputSource] {
        if let target = list.first(where: { sourceId($0) == wanted }) {
            let status = TISSelectInputSource(target)
            print("select \\(wanted): status=\\(status)")
        } else {
            print("not found: \\(wanted)")
            exit(2)
        }
    }
}
if let cur = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue() {
    print(sourceId(cur))
}
`
const helperBin = join(tmpdir(), 'dshc-input-source-helper', 'inputsource')
function ensureInputSourceHelper() {
  if (existsSync(helperBin)) return true
  try {
    const helperDir = join(tmpdir(), 'dshc-input-source-helper')
    mkdirSync(helperDir, { recursive: true })
    const source = join(helperDir, 'inputsource.swift')
    writeFileSync(source, INPUTSLIST_SWIFT)
    const result = spawnSync('swiftc', ['-O', source, '-o', helperBin], { encoding: 'utf8' })
    return result.status === 0 && existsSync(helperBin)
  } catch { return false }
}
function restoreInputSource() {
  if (inputSourceChanged && originalInputSource && existsSync(helperBin)) {
    try { spawnSync(helperBin, [originalInputSource], { encoding: 'utf8' }) } catch {}
    inputSourceChanged = false
  }
}

const probeState = { doc: false, active: null, value: null, hasInput: false, quick: false }
function readStateNotes() { try { return readFileSync(join(stateDir, 'bubble-state.json'), 'utf8') } catch { return '' } }
const keyLog = []
let sawQuickEvent = false
const stateSamples = []

function finish(code, reason) {
  if (finished) return
  finished = true
  if (code !== 0) {
    console.log('[quick-e2e] tail samples:', JSON.stringify(stateSamples.slice(-3)))
    console.log('[quick-e2e] pageErrors:', JSON.stringify(pageErrors.slice(-3)))
    try { console.log('[quick-e2e] bubble-state:', readStateNotes()) } catch {}
  }
  console.log(`[quick-e2e] ${code === 0 ? 'PASS' : 'FAIL'}: ${reason}`)
  process.exit(code)
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const accept = String(request.headers.accept ?? '')

  if (url.pathname === '/commander/window') {
    let html = page.html(request.url ?? '')
    if (html === null) { response.statusCode = 404; response.end('bad token'); return }
    // 真实 window.js 页面 + 仅观测脚本（不改输入/发送行为）。ball 页在页面加载后
    // 通过真实 Tauri 命令 set_quick_input 唤起输入框（与悬停 watcher 同一函数）。
    html = html.replace('</body>', `<script>
(() => {
  const role = new URLSearchParams(location.search).get('role') || '';
  if (role === 'ball') {
    let opened = false;
    setInterval(() => {
      if (opened) return;
      fetch('/probe/trigger').then((r) => r.text()).then((text) => {
        if (text !== '1' || opened) return;
        opened = true;
        window.__TAURI__.core.invoke('set_quick_input', { open: true }).catch(() => {});
      }).catch(() => {});
    }, 100);
    return;
  }
  if (role !== 'bubble') return;
  function post(path, data) {
    fetch(path, { method: 'POST', body: JSON.stringify(data) }).catch(() => {});
  }
  document.addEventListener('keydown', (event) => post('/probe/key', { key: event.key }), true);
  function sample(tag) {
    const input = document.querySelector('.dshcn-quick-input');
    post('/probe/state', {
      tag: tag,
      t: Math.round(performance.now()),
      doc: document.hasFocus(),
      active: document.activeElement ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : null,
      value: input ? input.value : null,
      hasInput: Boolean(input),
      quick: Boolean(input),
    });
  }
  window.addEventListener('focus', () => sample('win-focus'));
  window.addEventListener('blur', () => sample('win-blur'));
  setInterval(() => sample('tick'), 120);
})()
</script></body>`)
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(html)
    return
  }
  if (url.pathname === '/probe/state' && request.method === 'POST') {
    let body = ''
    request.on('data', (chunk) => { body += String(chunk) })
    request.on('end', () => {
      try {
        const item = JSON.parse(body)
        Object.assign(probeState, item)
        stateSamples.push(item)
        if (stateSamples.length > 400) stateSamples.shift()
      } catch {}
      response.statusCode = 204; response.end()
    })
    return
  }
  if (url.pathname === '/probe/trigger') {
    response.setHeader('content-type', 'text/plain')
    response.end(triggerOpen ? '1' : '0')
    return
  }
  if (url.pathname === '/probe/key' && request.method === 'POST') {
    let body = ''
    request.on('data', (chunk) => { body += String(chunk) })
    request.on('end', () => {
      try { keyLog.push(JSON.parse(body)) } catch {}
      response.statusCode = 204; response.end()
    })
    return
  }
  if (url.pathname === '/commander/state' && accept.includes('text/event-stream')) {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    response.write(frame('snapshot', snapshot))
    sseClients.add(response)
    request.on('close', () => sseClients.delete(response))
    return
  }
  if (url.pathname === '/commander/state') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(snapshot))
    return
  }
  if (url.pathname === '/commander/config') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, config: { ui: { theme: 'follow' } } }))
    return
  }
  if (url.pathname === '/commander/native/approvals') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, approvals: [] }))
    return
  }
  if (url.pathname === '/commander/native/questions') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, questions: [] }))
    return
  }
  if (url.pathname === '/commander/message' && request.method === 'POST') {
    let body = ''
    request.on('data', (chunk) => { body += String(chunk) })
    request.on('end', () => {
      posts.push({ path: url.pathname, body })
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ ok: true, accepted: true, messageId: 'probe-msg-1', sessionId: 'sess-commander' }))
    })
    return
  }
  if (url.pathname === '/commander/window-error') {
    pageErrors.push(url.searchParams.get('message') ?? '')
    response.statusCode = 204
    response.end()
    return
  }
  if (url.pathname === '/commander/sessions') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, sessions: [] }))
    return
  }
  response.statusCode = 404
  response.end('no')
})

const osa = (script) => spawnSync('osascript', ['-e', `tell application "System Events" to ${script}`], { encoding: 'utf8' })
const lastValue = () => probeState.value
let phase = 'boot'
let triggerOpen = false

async function waitFor(predicate, timeoutMs = 8000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true
    await sleep(30)
  }
  return false
}

async function verify() {
  if (phase !== 'boot') return
  phase = 'verify'

  const focused = await waitFor(() => probeState.hasInput === true && probeState.doc === true && String(probeState.active ?? '').includes('dshcn-quick-input'), 5000)
  console.log('[quick-e2e] focus state:', JSON.stringify(probeState))
  if (!focused) return finish(1, `quick input did not become focused (hasInput=${probeState.hasInput} doc=${probeState.doc} active=${probeState.active})`)

  clipboardBefore = spawnSync('pbpaste', { encoding: 'utf8' }).stdout ?? ''
  const helperOk = ensureInputSourceHelper()
  if (helperOk) {
    const current = spawnSync(helperBin, [], { encoding: 'utf8' })
    originalInputSource = (current.stdout ?? '').trim().split('\n').pop() ?? null
    if (originalInputSource && originalInputSource !== 'com.apple.keylayout.ABC') {
      spawnSync(helperBin, ['com.apple.keylayout.ABC'], { encoding: 'utf8' })
      inputSourceChanged = true
      await sleep(300)
    }
  }

  // 1) 真实键入
  osa('keystroke "hello"'); await sleep(500)
  if (lastValue() !== 'hello') return finish(1, `typing failed: value=${JSON.stringify(lastValue())}`)
  // 2) 真实退格
  osa('key code 51'); await sleep(300)
  if (lastValue() !== 'hell') return finish(1, `backspace failed: value=${JSON.stringify(lastValue())}`)
  // 3) 粘贴中文
  spawnSync('pbcopy', { input: '中文粘贴' })
  await sleep(150)
  osa('key code 9 using command down'); await sleep(700)
  if (lastValue() !== 'hell中文粘贴') return finish(1, `paste failed: value=${JSON.stringify(lastValue())}`)
  // 4) Enter 发送 → 真实 store.send → POST /commander/message
  osa('key code 36')
  const posted = await waitFor(() => posts.some((post) => post.path === '/commander/message'), 5000)
  if (!posted) return finish(1, `Enter did not POST /commander/message (value=${JSON.stringify(lastValue())})`)
  let sentText = ''
  try { sentText = String(JSON.parse(posts[posts.length - 1].body).text ?? '') } catch {}
  if (sentText !== 'hell中文粘贴') return finish(1, `POST text mismatch: ${JSON.stringify(sentText)}`)
  // 5) 发送成功后输入框收起
  const closed = await waitFor(() => probeState.hasInput === false, 3000)
  if (!closed) return finish(1, 'quick input did not close after send')

  finish(0, `focus + typing + backspace + paste(中文) + Enter sent ${JSON.stringify(sentText)} and closed; keys=${keyLog.length}`)
}

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port
  // 先把系统指针挪离浮球：否则 hover watcher 可能在 React 订阅事件前就唤起 quick input
  // （早于监听注册的 commander:quick-input 事件会丢，测试就永远等不到输入框）。
  if (spawnSync('which', ['cliclick']).status === 0) spawnSync('cliclick', ['m:400,400'], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}/commander/window?token=quick-e2e`
  child = spawn(binary, [], {
    env: {
      ...process.env,
      DSH_COMMANDER_WINDOW_URL: url,
      DSH_COMMANDER_PARENT_PID: String(process.pid),
      DSH_COMMANDER_STATE_DIR: stateDir,
      DSH_COMMANDER_LOG: '1',
      DSH_COMMANDER_HOTKEY: 'Ctrl+Alt+F12',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let buffer = ''
  child.stdout.on('data', (chunk) => {
    buffer += String(chunk)
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line.length > 0) {
        try {
          const frameObj = JSON.parse(line)
          if (frameObj.type === 'hello') {
            child.stdin.write(`${JSON.stringify({ type: 'ready', theme: 'follow', locale: 'zh', hotkey: 'Ctrl+Alt+F12' })}\n`)
            setTimeout(() => void verify(), 300)
          }
        } catch {}
      }
      index = buffer.indexOf('\n')
    }
  })
  child.stderr.on('data', (chunk) => {
    const text = String(chunk).trim()
    if (text.includes('[commander-shell]')) console.log(`[quick-e2e] ${text.slice(0, 300)}`)
    if (text.includes('bubble page loaded')) setTimeout(() => { triggerOpen = true }, 800)
  })
  child.on('exit', (code, signal) => {
    if (!finished) finish(1, `shell exited early code=${String(code)} signal=${String(signal)}`)
  })
  setTimeout(() => finish(1, 'timeout'), 30000)
})
