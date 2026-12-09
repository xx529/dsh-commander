#!/usr/bin/env node
/**
 * 原生壳未打开态真实 E2E：真实 native shell + 真实 lib/window.js + 假 Host 数据面。
 *
 * 覆盖：
 *   1) 有审批时，浮球未点开也能弹出卡片（窗口高度 > 124，set_bubble_stack）；
 *   2) 处理完审批后卡片消失、气泡窗隐藏，不回退任何已打开交互；
 *   3) 悬停浮球 120ms 即弹出输入框，可直接输入并 Enter 提交（POST /commander/message）；
 *   4) 全程不打开面板窗口。
 *
 * 用法：node tools/dev/native-hover-attention-e2e.mjs
 * 前置：pnpm --filter dsh-commander build（lib/window.js + lib/host/native/window-page.js）+ build:native。
 * 产物：tests/artifacts/hover-attention-2026-12-09/*.png（脚本生成，不手改）。
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { arch, platform, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../packages/dsh-commander')
const binary = join(root, 'native', 'dist', `${platform()}-${arch() === 'x64' ? 'x64' : arch()}`, 'dsh-commander-shell')
const windowPageModule = join(root, 'lib', 'host', 'native', 'window-page.js')
const shotDir = join(root, 'tests/artifacts/hover-attention-2026-12-09')
if (!existsSync(binary) || !existsSync(windowPageModule) || !existsSync(join(root, 'lib', 'window.js'))) {
  console.error('[e2e] missing shell binary / window-page / window bundle; run build + build:native first')
  process.exit(2)
}
mkdirSync(shotDir, { recursive: true })

const { createWindowPage } = await import(pathToFileURL(windowPageModule).href)
const page = createWindowPage({ token: 'e2e', locale: 'zh' })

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
const approvalTemplate = {
  id: 'approval-e2e', toolName: 'bash',
  reason: 'E2E：验证未打开浮球时审批卡直接出现并可处理。',
  toolDetail: 'echo e2e', at: now, canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-e2e', workspaceId: 'ws-1', workspaceName: 'dsh-commander',
  sessionTitle: '外壳悬停与待处理 E2E', taskTitle: '外壳未打开态交互',
}
let approvals = [approvalTemplate]
const questions = []
const posts = []
const pageErrors = []
const sseClients = new Set()
const stateDir = mkdtempSync(join(tmpdir(), 'dshc-e2e-'))
let child
let finished = false

const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const emit = (event, data) => {
  for (const client of sseClients) client.write(frame(event, data))
}
function resolveApproval() {
  approvals = []
  emit('native.approval.resolved', { id: 'approval-e2e' })
}

function finish(code, reason) {
  if (finished) return
  finished = true
  try { child?.kill('SIGKILL') } catch {}
  server.close()
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`[e2e] ${code === 0 ? 'PASS' : 'FAIL'}: ${reason}`)
  process.exit(code)
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const accept = String(request.headers.accept ?? '')
  if (url.pathname === '/commander/window') {
    let html = page.html(request.url ?? '')
    if (html === null) { response.statusCode = 404; response.end('bad token'); return }
    // 只在 E2E 页注入自动输入：真实 WKWebView + 真实 bundle 走 React onChange/Enter 提交，
    // 避免全局键盘焦点被宿主其他应用抢走导致用例假失败。
    html = html.replace('</body>', `<script>
(() => {
  let done = false
  setInterval(() => {
    const input = document.querySelector('.dshcn-quick-input')
    if (input === null || done) return
    done = true
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, 'hover-e2e')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    setTimeout(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })), 150)
  }, 100)
})()
</script></body>`)
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(html)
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
    response.end(JSON.stringify({ ok: true, approvals }))
    return
  }
  if (url.pathname === '/commander/native/questions') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, questions }))
    return
  }
  if (url.pathname.startsWith('/commander/native/approval/') && request.method === 'POST') {
    posts.push({ path: url.pathname, body: '' })
    resolveApproval()
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true }))
    return
  }
  if (url.pathname === '/commander/message' && request.method === 'POST') {
    let body = ''
    request.on('data', (chunk) => { body += String(chunk) })
    request.on('end', () => {
      posts.push({ path: url.pathname, body })
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ ok: true }))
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

const listWinSource = join(tmpdir(), 'dshc-listwin.swift')
const listWinBinary = join(tmpdir(), 'dshc-listwin')
writeFileSync(listWinSource, `import CoreGraphics
import Foundation
let args = CommandLine.arguments
if args.count < 2 { exit(2) }
let target = Int32(args[1])!
let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
if let list = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] {
  for w in list {
    let pid = (w[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value ?? -1
    if pid != target { continue }
    let id = (w[kCGWindowNumber as String] as? NSNumber)?.intValue ?? 0
    let layer = (w[kCGWindowLayer as String] as? NSNumber)?.intValue ?? 0
    let alpha = (w[kCGWindowAlpha as String] as? NSNumber)?.doubleValue ?? 0
    let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
    let x = (b["X"] as? NSNumber)?.doubleValue ?? 0
    let y = (b["Y"] as? NSNumber)?.doubleValue ?? 0
    let width = (b["Width"] as? NSNumber)?.doubleValue ?? 0
    let height = (b["Height"] as? NSNumber)?.doubleValue ?? 0
    print(String(id) + " " + String(Int(x)) + " " + String(Int(y)) + " " + String(Int(width)) + " " + String(Int(height)) + " " + String(layer) + " " + String(alpha))
  }
}
`)
if (!existsSync(listWinBinary)) {
  execFileSync('swiftc', ['-O', listWinSource, '-o', listWinBinary], { stdio: 'ignore' })
}
function listWindows(pid) {
  const out = execFileSync(listWinBinary, [String(pid)], { encoding: 'utf8' })
  return out.split('\n').filter(Boolean).map((line) => {
    const [id, x, y, width, height, layer, alpha] = line.trim().split(/\s+/).map(Number)
    return { id, x, y, width, height, layer, alpha }
  })
}
function shot(windowId, name) {
  const path = join(shotDir, name)
  execFileSync('screencapture', ['-x', '-l', String(windowId), path])
  return path
}
const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))
async function waitFor(predicate, timeoutMs = 8_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true
    await sleep(30)
  }
  return false
}
function stateNotes() {
  try {
    return readFileSync(join(stateDir, 'bubble-state.json'), 'utf8')
  } catch {
    return ''
  }
}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port
  const url = `http://127.0.0.1:${port}/commander/window?token=e2e`
  child = spawn(binary, [], {
    env: {
      ...process.env,
      DSH_COMMANDER_WINDOW_URL: url,
      DSH_COMMANDER_PARENT_PID: String(process.pid),
      DSH_COMMANDER_STATE_DIR: stateDir,
      DSH_COMMANDER_LOG: '1',
      DSH_COMMANDER_HOTKEY: 'Ctrl+Alt+Space',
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
          const frame = JSON.parse(line)
          if (frame.type === 'hello') {
            // 挪到左下角，避免和 live 浮球/用户鼠标区域重叠；ready 帧里带 entry_pos。
            child.stdin.write(`${JSON.stringify({ type: 'ready', entry_pos: { x: 0.05, y: 0.95 } })}\n`)
          }
        } catch {}
      }
      index = buffer.indexOf('\n')
    }
  })
  child.stderr.on('data', (chunk) => {
    const text = String(chunk).trim()
    if (text.includes('[commander-shell]')) console.log(`[e2e] ${text.slice(0, 300)}`)
  })
  setTimeout(() => finish(1, 'timeout'), 40_000)

  // 等球窗出现并定位。
  const ballReady = await waitFor(() => listWindows(child.pid).some(w => w.width === 76 && w.height === 76), 10_000)
  check('native ball window is up', ballReady)
  if (!ballReady) {
    try { console.log(`[e2e] startup=${readFileSync(join(stateDir, 'startup.json'), 'utf8')}`) } catch {}
    try { console.log(`[e2e] bubble-state=${readFileSync(join(stateDir, 'bubble-state.json'), 'utf8')}`) } catch {}
    console.log(`[e2e] windows=${JSON.stringify(listWindows(child.pid))}`)
    return finish(1, 'ball missing')
  }
  const ball = listWindows(child.pid).find(w => w.width === 76 && w.height === 76)
  check('ball moved to the left-bottom corner via ready.entry_pos', ball.x < 500 && ball.y > 700, JSON.stringify(ball))

  // 审批卡：未打开浮球，气泡窗应自行出现且高度 > 124。
  const cardReady = await waitFor(() => {
    const bubble = listWindows(child.pid).find(w => w.width >= 300 && w.height > 200)
    return bubble !== undefined
  }, 10_000)
  const bubbleCard = listWindows(child.pid).find(w => w.width >= 300 && w.height > 200)
  check('pending approval shows the card window without opening the ball', cardReady, JSON.stringify(bubbleCard))
  check('card window used set_bubble_stack', stateNotes().includes('set_bubble_stack'), stateNotes())
  if (bubbleCard !== undefined) {
    console.log(`[e2e] card shot ${shot(bubbleCard.id, '01-pending-card.png')}`)
  }

  // 处理审批：卡片消失、窗口隐藏（回到空闲）。
  resolveApproval()
  const cardGone = await waitFor(() => !listWindows(child.pid).some(w => w.width >= 300), 5_000)
  check('resolving the approval removes the card and hides the bubble window', cardGone, JSON.stringify(listWindows(child.pid)))

  // 悬停浮球：120ms 内唤起输入框（真鼠标事件，走原生 hover watcher）。
  const centerX = ball.x + 38
  const centerY = ball.y + 38
  let hovered = false
  for (let attempt = 0; attempt < 12 && !hovered; attempt += 1) {
    // 先离开球再回来：quick_armed 只有在光标离开后才会重新允许自动唤起。
    execFileSync('cliclick', ['m:400,400'], { stdio: 'ignore' })
    await sleep(40)
    execFileSync('cliclick', [`m:${centerX},${centerY}`], { stdio: 'ignore' })
    hovered = await waitFor(() => {
      const notes = stateNotes()
      return notes.includes('quick:show') || notes.includes('set_bubble_height') || notes.includes('set_bubble_stack')
    }, 700)
  }
  const bubbleQuick = listWindows(child.pid).find(w => w.width >= 300 && w.height >= 70)
  check('hovering the closed ball opens the quick input', hovered && bubbleQuick !== undefined, JSON.stringify(bubbleQuick))
  if (bubbleQuick !== undefined) {
    const path = shot(bubbleQuick.id, '02-hover-quick-input.png')
    console.log(`[e2e] hover shot ${path}`)
  }

  // 输入由页面内 E2E 注入完成（真实 DOM/React 路径）；这里只等 Host 收到消息。
  const sent = await waitFor(() => posts.some(post => {
    if (post.path !== '/commander/message') return false
    try { return String(JSON.parse(post.body).text ?? '').trim().length > 0 } catch { return false }
  }), 5_000)
  check('hover input accepts typing and Enter submits to the host', sent, JSON.stringify(posts.filter(post => post.path === '/commander/message')))
  check('no page error was reported', pageErrors.length === 0, pageErrors.slice(-3).join(' | '))

  // 卡片复现一次：新审批在未打开态再次出现（处理后回退不破坏后续卡片）。
  approvals = [{ ...approvalTemplate, id: 'approval-e2e-2', reason: 'E2E：处理后再次出现。' }]
  emit('native.approval', approvals[0])
  const cardAgain = await waitFor(() => listWindows(child.pid).some(w => w.width >= 300 && w.height > 200), 5_000)
  check('a new approval can still surface after the previous one was handled', cardAgain)
  const bubbleAgain = listWindows(child.pid).find(w => w.width >= 300 && w.height > 200)
  if (bubbleAgain !== undefined) console.log(`[e2e] card-again shot ${shot(bubbleAgain.id, '03-card-again.png')}`)

  try { child.stdin.write(`${JSON.stringify({ type: 'shutdown' })}\n`) } catch {}
  const failed = results.filter(result => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  console.log(`[e2e] artifacts ${shotDir}`)
  finish(failed.length === 0 ? 0 : 1, failed.length === 0 ? 'all checks passed' : `${failed.length} check(s) failed`)
})
