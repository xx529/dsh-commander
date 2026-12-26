#!/usr/bin/env node
/**
 * 原生壳窗口（真实 dsh-commander-shell + 真实 lib/window.js）的 dsh-ui 截图。
 *
 * 假 Host 数据面 + createWindowPage()；壳加载球窗后自动 set_mode('panel')；
 * 通过 CGWindowList 找到本进程的窗口 ID，再用 `screencapture -l <id>` 只截该窗口
 * （不截整屏、不碰用户窗口）。每张图一次独立启动，避免滚动状态互相影响。
 *
 * 用法：node tools/dev/dsh-ui-native-shot.mjs [outDir]
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const outDir = resolve(process.argv[2] ?? join(root, 'docs/validation/dsh-ui-fence-2026-12-27/evidence'))
mkdirSync(outDir, { recursive: true })
const binary = join(root, 'packages/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell')
if (!existsSync(binary)) { console.error('[native-shot] missing shell binary'); process.exit(2) }

const { createWindowPage } = await import(pathToFileURL(join(root, 'packages/dsh-commander/lib/host/native/window-page.js')).href)
const page = createWindowPage({ token: 'shot', locale: 'zh' })

const fence = body => `\`\`\`dsh-ui\n${body}\n\`\`\``
const valid = JSON.stringify({
  title: 'dsh-ui 组件',
  items: [
    { type: 'callout', tone: 'success', title: '结论', content: 'callout / table / list 三种组件全部渲染成功。' },
    { type: 'table', columns: ['组件', '状态'], rows: [['callout', '✓'], ['table', '✓'], ['list', '✓']] },
    { type: 'list', items: ['callout 提示卡', { title: 'table 表格', desc: '含表头与两行数据' }, 'list 列表'] },
  ],
})
const invalid = '{"items":[{"type":"callout","content":"缺少收尾"}'
const scenarios = {
  components: [{ messageId: 'n1', role: 'assistant', text: fence(valid), at: 1, order: 1 }],
  degraded: [{ messageId: 'n2', role: 'assistant', text: `**非法 JSON 降级**\n\n${fence(invalid)}`, at: 2, order: 2 }],
}
let active = 'components'
const snapshot = () => ({
  ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'ws_1' }, commanderStatus: 'bound', panel: 'present',
  counts: {}, workspaces: [{ id: 'ws_1', name: 'Demo', path: '/tmp/demo', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [], pendingDispatch: null, workSessions: [], messages: scenarios[active],
  commanderBusy: false, commanderActivity: null, lastTurnId: 2, lastEventAt: 0, nativeShell: 'running', rotation: null, formerCommanders: [],
})

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === '/commander/window') {
    let html = page.html(request.url ?? '')
    if (html === null) { response.statusCode = 404; response.end('bad token'); return }
    // 让球窗自动切到面板态（生产由点击/热键触发）。
    html = html.replace('<head>', '<head><script>window.addEventListener("load",function(){setTimeout(function(){try{if(window.__TAURI__&&window.__TAURI__.core&&window.__TAURI__.core.invoke){window.__TAURI__.core.invoke("set_mode",{mode:"panel"}).catch(function(){})}}catch(_){}},1200)})</script>')
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(html)
    return
  }
  if (url.pathname === '/commander/state' && String(request.headers.accept ?? '').includes('text/event-stream')) {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    response.write(`event: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`)
    return
  }
  if (url.pathname === '/commander/state') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(snapshot()))
    return
  }
  if (url.pathname === '/commander/config') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ rev: 1, config: {} }))
    return
  }
  if (url.pathname === '/commander/native/approvals') {
    response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ ok: true, approvals: [] })); return
  }
  if (url.pathname === '/commander/native/questions') {
    response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ ok: true, questions: [] })); return
  }
  response.statusCode = 404; response.end('no')
})
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
const port = server.address().port

const swift = join(tmpdir(), 'dshc-window-id.swift')
writeFileSync(swift, [
  'import CoreGraphics',
  'import Foundation',
  'let arr = (CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as NSArray?) ?? []',
  'for case let w as NSDictionary in arr {',
  '  let name = (w["kCGWindowOwnerName"] as? String) ?? ""',
  '  if name.lowercased().contains("commander") {',
  '    let pid = (w["kCGWindowOwnerPID"] as? NSNumber)?.intValue ?? -1',
  '    let num = (w["kCGWindowNumber"] as? NSNumber)?.intValue ?? -1',
  '    let b = w["kCGWindowBounds"] as? NSDictionary',
  '    let width = (b?["Width"] as? NSNumber)?.doubleValue ?? 0',
  '    let height = (b?["Height"] as? NSNumber)?.doubleValue ?? 0',
  '    let nm = (w["kCGWindowName"] as? String) ?? ""',
  '    let x = (b?["X"] as? NSNumber)?.doubleValue ?? 0',
  '    let y = (b?["Y"] as? NSNumber)?.doubleValue ?? 0',
  '    print("\\(pid) \\(num) \\(Int(width)) \\(Int(height)) \\(Int(x)) \\(Int(y)) \\(nm)")',
  '  }',
  '}',
].join('\n'))

const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms))

async function capture(name) {
  active = name
  const stateDir = mkdtempSync(join(tmpdir(), 'dshc-dsh-ui-native-'))
  const target = join(outDir, `dsh-ui-native-${name}.png`)
  let child
  let buffer = ''
  let finished = false
  const finish = (code, reason) => {
    if (finished) return
    finished = true
    try { child?.kill('SIGKILL') } catch {}
    rmSync(stateDir, { recursive: true, force: true })
    console.log(`[native-shot] ${name}: ${code === 0 ? 'PASS' : 'FAIL'} ${reason}`)
  }
  try {
    child = spawn(binary, [], {
      env: {
        ...process.env,
        DSH_COMMANDER_WINDOW_URL: `http://127.0.0.1:${String(port)}/commander/window?token=shot`,
        DSH_COMMANDER_PARENT_PID: String(process.pid),
        DSH_COMMANDER_STATE_DIR: stateDir,
        DSH_COMMANDER_LOG: '1',
        DSH_COMMANDER_HOTKEY: 'Ctrl+Alt+Space',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    child.stderr.on('data', chunk => {
      const text = String(chunk)
      if (text.includes('[commander-shell]')) console.log(`[native-shot] ${text.trim().slice(0, 180)}`)
    })
    // Wait until the shell is alive, then for the panel to render.
    await sleep(5500)
    let windows = []
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        const out = execFileSync('swift', [swift], { encoding: 'utf8', timeout: 30000 }).trim()
        const all = out.split('\n').filter(Boolean).map(line => {
          const parts = line.split(' ')
          const [pid, id, width, height, x, y] = parts.slice(0, 6).map(Number)
          return { pid, id, width, height, x, y, name: parts.slice(6).join(' ') }
        })
        console.log('[native-shot] all windows:', JSON.stringify(all.filter(w => w.pid === child.pid)))
        windows = all.filter(w => w.pid === child.pid && Number.isFinite(w.id) && w.width >= 300 && w.height >= 300)
      } catch (error) {
        console.log(`[native-shot] window list failed: ${String(error).slice(0, 200)}`)
      }
      if (windows.length > 0) break
      await sleep(500)
    }
    if (windows.length === 0) { finish(1, 'no panel window found'); return }
    const panel = windows.sort((a, b) => b.width * b.height - a.width * a.height)[0]
    console.log(`[native-shot] ${name}: window ${panel.id} ${panel.width}x${panel.height}`)
    execFileSync('screencapture', ['-x', '-o', '-l', String(panel.id), target], { timeout: 20000 })
    if (!existsSync(target)) { finish(1, 'screencapture produced no file'); return }
    finish(0, `saved ${target}`)
  } catch (error) {
    finish(1, String(error).slice(0, 300))
  } finally {
    await sleep(300)
    try { child?.kill('SIGKILL') } catch {}
  }
}

for (const name of Object.keys(scenarios)) await capture(name)
server.close()
console.log(`[native-shot] done -> ${outDir}`)
