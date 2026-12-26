#!/usr/bin/env node
/**
 * dsh-ui 围栏渲染截图（真实 lib/window.js + Host createWindowPage + 无头 Chrome）。
 *
 * 起一个只读的假 Host 数据面，用真实 `createWindowPage()` 生成面板页，
 * 在 420px 宽（与原生壳面板同宽）的视口里截图：
 *   dsh-ui-components.png   callout + table + list
 *   dsh-ui-more.png         keyvalue / steps / card / stat / badge / progress / chart
 *   dsh-ui-degraded.png     非法 JSON / 未知 type / 未闭合 的原文 + 提示降级
 *   dsh-ui-regression.png   普通 Markdown / 代码块回归
 *
 * 用法：node tools/dev/dsh-ui-shot.mjs [outDir]
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const outDir = resolve(process.argv[2] ?? join(root, 'docs/validation/dsh-ui-fence-2026-12-27/evidence'))
mkdirSync(outDir, { recursive: true })

const { createWindowPage } = await import(pathToFileURL(join(root, 'packages/dsh-commander/lib/host/native/window-page.js')).href)
const page = createWindowPage({ token: 'shot', locale: 'zh' })

const fence = (body, lang = 'dsh-ui') => `\`\`\`${lang}\n${body}\n\`\`\``
const validMain = JSON.stringify({
  title: 'dsh-ui 组件',
  items: [
    { type: 'callout', tone: 'success', title: '结论', content: 'callout / table / list 三种组件全部渲染成功。' },
    { type: 'table', columns: ['组件', '状态', '备注'], rows: [['callout', '✓', '提示卡'], ['table', '✓', '表格'], ['list', '✓', '列表']] },
    { type: 'list', items: ['callout 提示卡', { title: 'table 表格', desc: '含表头与两行数据' }, 'list 列表'] },
  ],
})
const validMore = JSON.stringify({
  title: '其余展示组件',
  items: [
    { type: 'keyvalue', pairs: [{ key: '负责人', value: 'Hang' }, { key: '版本', value: '0.5.21' }] },
    { type: 'steps', current: 1, steps: [{ title: '调研', desc: '实读渲染链路' }, { title: '实现' }, { title: '发布' }] },
    { type: 'card', title: '发布卡片', items: [{ type: 'badge', label: '已通过', tone: 'success' }, { type: 'stat', label: '测试通过', value: '10/10', delta: '+2' }] },
    { type: 'badge', label: '进行中', tone: 'accent' },
    { type: 'progress', label: '完成率', value: 82 },
    { type: 'chart', kind: 'bars', data: [{ label: '一月', value: 98 }, { label: '二月', value: 112 }, { label: '三月', value: 128 }] },
    { type: 'chart', kind: 'line', data: [{ label: 'A', value: 3 }, { label: 'B', value: 7 }, { label: 'C', value: 5 }] },
    { type: 'chart', kind: 'donut', data: [{ label: '通过', value: 72 }, { label: '其余', value: 28 }] },
  ],
})
const invalidJson = '{"items":[{"type":"callout","content":"缺少收尾"}'
const unknownType = JSON.stringify({ items: [{ type: 'hologram', label: 'x' }] })
const unclosedBody = JSON.stringify({ items: [{ type: 'badge', label: '未闭合' }] })
const normalMarkdown = [
  '### 普通 Markdown 回归',
  '',
  '**加粗**、`行内代码` 与 [示例链接](https://example.com)。',
  '',
  '| 列 A | 列 B |',
  '| --- | --- |',
  '| 值 1 | 值 2 |',
  '',
  '![示意图](data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAiIGhlaWdodD0iNDAiPjxyZWN0IHdpZHRoPSIxMjAiIGhlaWdodD0iNDAiIHJ4PSI4IiBmaWxsPSIjM2I4MmY2Ii8+PHRleHQgeD0iNjAiIHk9IjI2IiBmb250LXNpemU9IjE2IiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmaWxsPSJ3aGl0ZSI+5Zu+54mHPC90ZXh0Pjwvc3ZnPg==)',
  '',
  '```js',
  'const ok = true',
  '```',
].join('\n')

const scenarios = {
  components: [
    { messageId: 'm1', role: 'assistant', text: `## 发布检查\n\n${fence(validMain)}`, at: 1, order: 1 },
  ],
  more: [
    { messageId: 'm2', role: 'assistant', text: fence(validMore), at: 2, order: 2 },
  ],
  degraded: [
    { messageId: 'm3', role: 'assistant', text: `**非法 JSON 降级**\n\n${fence(invalidJson)}\n\n这一行在坏围栏之后仍正常渲染。`, at: 3, order: 3 },
    { messageId: 'm4', role: 'assistant', text: `**未知组件降级**\n\n${fence(unknownType)}`, at: 4, order: 4 },
    { messageId: 'm5', role: 'assistant', text: `**未闭合围栏降级**\n\n\`\`\`dsh-ui\n${unclosedBody}`, at: 5, order: 5 },
  ],
  regression: [
    { messageId: 'm6', role: 'assistant', text: normalMarkdown, at: 6, order: 6 },
  ],
}

let active = 'components'
const baseSnapshot = (messages) => ({
  ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'ws_1' }, commanderStatus: 'bound', panel: 'present',
  counts: {}, workspaces: [{ id: 'ws_1', name: 'Demo', path: '/tmp/demo', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [], pendingDispatch: null, workSessions: [], messages,
  commanderBusy: false, commanderActivity: null, lastTurnId: 2, lastEventAt: 0, nativeShell: 'running', rotation: null, formerCommanders: [],
})

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === '/commander/window') {
    const html = page.html(request.url ?? '')
    if (html === null) { response.statusCode = 404; response.end('bad token'); return }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(html)
    return
  }
  if (url.pathname === '/commander/state' && String(request.headers.accept ?? '').includes('text/event-stream')) {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    response.write(`event: snapshot\ndata: ${JSON.stringify(baseSnapshot(scenarios[active]))}\n\n`)
    return
  }
  if (url.pathname === '/commander/state') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(baseSnapshot(scenarios[active])))
    return
  }
  if (url.pathname === '/commander/config') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ rev: 1, config: {} }))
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
  response.statusCode = 404
  response.end('no')
})
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
const port = server.address().port

const chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(chromePath)) { console.error('[dsh-ui-shot] Chrome not found'); server.close(); process.exit(2) }
const cdpPort = 9551
const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms))
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=/tmp/dshc-dsh-ui-shot-${String(cdpPort)}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--no-sandbox',
  '--disable-dev-shm-usage', '--window-size=420,1200', '--force-device-scale-factor=2', '--remote-allow-origins=*', 'about:blank',
], { stdio: 'ignore' })
let version = null
for (let i = 0; i < 100; i += 1) {
  try { version = await (await fetch(`http://127.0.0.1:${String(cdpPort)}/json/version`)).json(); break } catch { await sleep(200) }
}
if (version === null) { console.error('[dsh-ui-shot] Chrome did not start'); chrome.kill('SIGKILL'); server.close(); process.exit(2) }
let target = null
for (let i = 0; i < 40; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${String(cdpPort)}/json/new?about:blank`, { method: 'PUT' }); if (r.ok) { target = await r.json(); break } } catch { /* retry */ }
  await sleep(200)
}
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolveOpen, rejectOpen) => { ws.onopen = resolveOpen; ws.onerror = rejectOpen })
let seq = 0
const pending = new Map()
ws.onmessage = message => {
  let data
  try { data = JSON.parse(message.data) } catch { return }
  if (data.id === undefined) return
  const resolver = pending.get(data.id)
  if (resolver !== undefined) { pending.delete(data.id); resolver(data) }
}
const send = (method, params = {}) => new Promise(resolveSend => { const id = ++seq; pending.set(id, resolveSend); ws.send(JSON.stringify({ id, method, params })) })
const evaluate = async expression => {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (response.result?.exceptionDetails !== undefined) throw new Error(JSON.stringify(response.result.exceptionDetails).slice(0, 800))
  return response.result?.result?.value
}
await send('Page.enable')
await send('Runtime.enable')

const reports = {}
for (const [name, messages] of Object.entries(scenarios)) {
  active = name
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: name === 'more' ? 1300 : 1000, deviceScaleFactor: 2, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await send('Page.navigate', { url: `http://127.0.0.1:${String(port)}/commander/window?token=shot&panel=1&role=panel&case=${name}` })
  let ready = false
  for (let i = 0; i < 120; i += 1) {
    await sleep(100)
    const count = await evaluate(`document.querySelectorAll('.dshcn-panel').length`)
    if (count > 0) {
      if (name === 'components') { ready = (await evaluate(`document.querySelectorAll('.dshui-block').length`)) > 0 }
      else if (name === 'more') { ready = (await evaluate(`document.querySelectorAll('.dshui-block').length`)) > 0 }
      else if (name === 'degraded') { ready = (await evaluate(`document.querySelectorAll('.dshui-fallback').length`)) === 3 }
      else { ready = (await evaluate(`document.querySelectorAll('.dshcn-md-table').length`)) > 0 }
      if (ready) break
    }
  }
  await sleep(400)
  const info = await evaluate(`JSON.stringify({
    blocks: document.querySelectorAll('.dshui-block').length,
    fallbacks: document.querySelectorAll('.dshui-fallback').length,
    callouts: document.querySelectorAll('.dshui-callout').length,
    tableRows: document.querySelectorAll('.dshui-table tbody tr').length,
    listItems: document.querySelectorAll('.dshui-list > li').length,
    badges: document.querySelectorAll('.dshui-badge').length,
    charts: document.querySelectorAll('.dshui-chart').length,
    rawCodeBlocks: [...document.querySelectorAll('pre.dshcn-md-pre')].map(n => n.getAttribute('data-lang')),
    hints: [...document.querySelectorAll('.dshui-hint')].map(n => n.textContent),
    panelText: document.querySelector('.dshcn-panel')?.innerText?.slice(0, 1600),
  })`)
  reports[name] = JSON.parse(info)
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const file = join(outDir, `dsh-ui-${name}.png`)
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
  console.log(`[dsh-ui-shot] ${name}: ready=${String(ready)} blocks=${reports[name].blocks} fallbacks=${reports[name].fallbacks} -> ${file}`)
}
writeFileSync(join(outDir, 'dsh-ui-shot-report.json'), JSON.stringify({ capturedAt: new Date().toISOString(), scenarios: reports }, null, 2))

ws.close()
chrome.kill('SIGTERM')
await sleep(200)
try { chrome.kill('SIGKILL') } catch { /* already gone */ }
server.close()
console.log(`[dsh-ui-shot] done -> ${outDir}`)
