#!/usr/bin/env node
/**
 * 待验收卡「最后一轮起止 + 时长」原型回归：无头 Chrome + CDP。
 * 只读本目录静态文件；四档卡宽下检查短格式文案、跨天/时长/缺失回退、换行与溢出（不裁剪）。
 * 用法：node verify.mjs   → 写 verification.json + shots/w*.png
 */
import { spawn, execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PORT = 9585
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const USER_DATA = '/tmp/dsh-commander-round-time-verify'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  '--window-size=1440,960', '--remote-allow-origins=*', 'about:blank'
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr += String(chunk) })

let target
for (let i = 0; i < 100; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch { /* retry */ }
  await sleep(200)
}
for (let i = 0; i < 40; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }); if (r.ok) { target = await r.json(); break } } catch { /* retry */ }
  await sleep(200)
}
if (!target?.webSocketDebuggerUrl) { console.error(stderr.slice(-2000)); chrome.kill('SIGKILL'); process.exit(2) }

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
let seq = 0
const pending = new Map()
const pageErrors = []
let loadWaiters = []
ws.onmessage = (message) => {
  let data
  try { data = JSON.parse(typeof message.data === 'string' ? message.data : String(message.data)) } catch { return }
  if (data.id !== undefined) {
    const entry = pending.get(data.id)
    if (entry) { pending.delete(data.id); entry(data) }
    return
  }
  if (data.method === 'Page.loadEventFired') { const w = loadWaiters; loadWaiters = []; w.forEach((fn) => fn()) }
  if (data.method === 'Runtime.exceptionThrown') pageErrors.push(String(data.params?.exceptionDetails?.text || 'exception'))
  if (data.method === 'Runtime.consoleAPICalled' && data.params?.type === 'error') pageErrors.push(data.params.args.map((arg) => String(arg.value ?? arg.description ?? '')).join(' '))
}
const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })) })
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error('evaluate failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 600))
  return r.result?.result?.value
}
await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 960 })

const base = 'file://' + join(HERE, 'index.html')
async function open(w, query = '') {
  const loaded = new Promise((resolve) => loadWaiters.push(resolve))
  await send('Page.navigate', { url: `${base}?w=${w}${query}` })
  await Promise.race([loaded, sleep(4000)])
  for (let i = 0; i < 80; i += 1) { try { if (await ev('window.__protoReady === true')) break } catch { /* navigation */ } await sleep(70) }
  await sleep(160)
}

const checks = {}
function assert(name, pass, detail = '') {
  checks[name] = { pass: Boolean(pass), detail }
  if (!pass) console.error('FAIL ' + name + ': ' + detail)
}
const pad = (n) => String(n).padStart(2, '0')
const fmt = (d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
const at = (m, d, h, mi) => new Date(2026, m - 1, d, h, mi, 0, 0).getTime()
const EXPECTED = {
  'same-24': '今日 10:20 → 10:44 · 24m',
  'same-6': '今日 10:30 → 10:36 · 6m',
  'cross-day': '12/24 23:50 → 今日 00:10 · 20m',
  'hours': '今日 08:00 → 09:40 · 1h 40m',
  'exact-hour': '今日 08:00 → 09:00 · 1h',
  'subminute': '今日 10:36 → 10:36 · <1m',
  'missing-end': '今日 10:30',
  'legacy-today': '今日 10:15',
}
let LEGACY_FALLBACK = ''

const widths = [252, 220, 196, 164]
const measurements = {}
for (const w of widths) {
  await open(w)
  if (LEGACY_FALLBACK === '') LEGACY_FALLBACK = await ev(`new Date(${at(12, 24, 19, 28)}).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })`)
  const snap = await ev(`(() => {
    const round=(n)=>Math.round(n*10)/10
    const info=(card)=>{
      const foot=card.querySelector('.dshc-board-card-foot'); const when=card.querySelector('.dshc-board-card-when'); const cap=card.querySelector('.dshc-board-card-cap')
      const wr=when.getBoundingClientRect(), fr=foot.getBoundingClientRect(), cr=cap.getBoundingClientRect()
      const range=document.createRange(); range.selectNodeContents(when)
      const rects=[...range.getClientRects()].filter(r=>r.width>0)
      const cs=getComputedStyle(when)
      const lh=parseFloat(cs.lineHeight) || 14
      const lines=Math.max(1, Math.round(wr.height / lh))
      return { id:card.dataset.case, text:when.textContent, hasRound:foot.dataset.roundTime, footH:round(foot.getBoundingClientRect().height),
        whenW:round(wr.width), whenH:round(wr.height), whenTop:round(wr.top), whenLeft:round(wr.left), whenRight:round(Math.max(...rects.map(r=>r.right))), footLeft:round(fr.left), footRight:round(fr.right),
        lines, capTop:round(cr.top), capLeft:round(cr.left), capRight:round(cr.right), capWrapped:Math.round(cr.top) > Math.round(wr.top),
        cardW:round(card.getBoundingClientRect().width), cardScrollW:card.scrollWidth, cardClientW:card.clientWidth,
        footScrollW:foot.scrollWidth, footClientW:foot.clientWidth, whiteSpace:cs.whiteSpace, textOverflow:cs.textOverflow, overflow:cs.overflow }
    }
    const cards=[...document.querySelectorAll('.dshc-board-card')]
    return { colW:document.querySelector('.column').getBoundingClientRect().width, pageW:innerWidth, pageScrollW:document.documentElement.scrollWidth, cards:cards.map(info) }
  })()`)
  measurements[w] = snap
  assert(`w=${w}：页面无横向滚动`, snap.pageScrollW <= snap.pageW + 1, `scroll=${snap.pageScrollW} vs ${snap.pageW}`)
  assert(`w=${w}：卡宽生效（${w}）`, Math.abs(snap.colW - w) < 1, String(snap.colW))
  for (const row of snap.cards) {
    const expected = row.id === 'legacy' ? LEGACY_FALLBACK : EXPECTED[row.id]
    assert(`w=${w} ${row.id}：短格式文案正确`, row.text === expected, `${JSON.stringify(row.text)} != ${JSON.stringify(expected)}`)
    assert(`w=${w} ${row.id}：时间文本完整不溢出（right ≤ foot right）`, row.whenRight <= row.footRight + 0.8 && row.whenLeft >= row.footLeft - 0.8, JSON.stringify({whenLeft:row.whenLeft,whenRight:row.whenRight,footLeft:row.footLeft,footRight:row.footRight}))
    assert(`w=${w} ${row.id}：卡片无横向溢出 / 非裁剪（whiteSpace=${row.whiteSpace}）`, row.cardScrollW <= row.cardClientW + 1 && row.footScrollW <= row.footClientW + 1 && row.textOverflow !== 'ellipsis', JSON.stringify({cardScrollW:row.cardScrollW,cardClientW:row.cardClientW,footScrollW:row.footScrollW,footClientW:row.footClientW,textOverflow:row.textOverflow}))
  }
  assert(`w=${w}：旧记录回退不含箭头/时长`, !snap.cards.find(c => c.id === 'legacy').text.includes('→') && !snap.cards.find(c => c.id === 'legacy').text.includes('·'), snap.cards.find(c => c.id === 'legacy').text)
  assert(`w=${w}：缺结束只显示开始（无箭头/时长）`, snap.cards.find(c => c.id === 'missing-end').text === EXPECTED['missing-end'] && snap.cards.find(c => c.id === 'missing-end').hasRound === 'true', snap.cards.find(c => c.id === 'missing-end').text)

  // 截图（供评审）：每个宽度一张 1440x960
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  mkdirSync(join(HERE, 'shots'), { recursive: true })
  writeFileSync(join(HERE, 'shots', `w${w}.png`), Buffer.from(shot.result.data, 'base64'))
}


// ------------------------------------------------------------------ 第 9 轮：各状态脚注字段顺序（view=order）
await open(252, '&view=order')
const ORDER = await ev(`(() => {
  const cards=[...document.querySelectorAll('.dshc-board-card')]
  const info=(card)=>{
    const foot=card.querySelector('.dshc-board-card-foot'); const rg=card.querySelector('.dshc-board-card-run-group')
    const when=card.querySelector('.dshc-board-card-when'); const cap=card.querySelector('.dshc-board-card-cap')
    const run=card.querySelector('.dshc-board-card-run'); const steps=card.querySelector('.dshc-board-card-steps'); const sep=card.querySelector('.dshc-board-card-sep[data-when-sep="true"]')
    const follows=(a,b)=>!!a && !!b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)!==0
    return { id:card.dataset.case, status:card.dataset.status, text:when?when.textContent:'', run:run?run.textContent:'', steps:steps?steps.textContent:'', cap:cap?cap.textContent:'',
      childClasses:[...rg.children].map(el=>el.className),
      whenBeforeCap:follows(when,cap), whenBeforeRunSep:follows(when,sep), runBeforeSteps:follows(run,steps), stepsBeforeCap:follows(steps,cap), hasRound:foot.dataset.roundTime,
      cardScrollW:card.scrollWidth, cardClientW:card.clientWidth, footScrollW:foot.scrollWidth, footClientW:foot.clientWidth }
  }
  return { pageW:innerWidth, pageScrollW:document.documentElement.scrollWidth, cards: cards.map(info) }
})()`)
const ORDER_EXPECT = {
  'order-draft': '今日 10:15', 'order-proposed': '12/24 19:28', 'order-queued': '今日 11:37', 'order-running': '今日 11:37',
  'order-blocked': '今日 11:37', 'order-review': '今日 10:20 → 10:44 · 24m', 'order-done': '12/24 19:28',
}
assert('view=order：7 张卡（待派发2/运行中2/受阻/待验收/已验收）', ORDER.cards.length === 7 && ORDER.cards.map(c=>c.id).sort().join(',') === Object.keys(ORDER_EXPECT).sort().join(','), ORDER.cards.map(c=>c.id).join(','))
for (const [id, expected] of Object.entries(ORDER_EXPECT)) {
  const c = ORDER.cards.find(x => x.id === id)
  assert(`order ${id}：时间为「${expected}」且在最前`, c?.text === expected, c?.text)
  assert(`order ${id}：时间在能力计数之前（when < cap）`, c?.whenBeforeCap === true, JSON.stringify(c))
}
const ocRun = ORDER.cards.find(x => x.id === 'order-running')
assert('order-running：今日 11:37 · 13:59 · 38 步 · 能力 (3/5)', ocRun?.text === '今日 11:37' && ocRun?.run === '13:59' && ocRun?.steps === '38 步' && ocRun?.cap === '能力 (3/5)', JSON.stringify(ocRun))
assert('order-running：DOM 顺序 when < when-sep < run < steps < cap', ocRun?.whenBeforeRunSep === true && ocRun?.runBeforeSteps === true && ocRun?.stepsBeforeCap === true && ocRun?.childClasses[2]==='dshc-board-card-run', JSON.stringify(ocRun?.childClasses))
assert('order-view：待验收区间卡的 data-round-time=true，其它状态为 false', ORDER.cards.find(x=>x.id==='order-review')?.hasRound === 'true' && ORDER.cards.filter(x=>x.id!=='order-review').every(x=>x.hasRound === 'false'), JSON.stringify(ORDER.cards.map(x=>[x.id,x.hasRound])))
assert('order-view：252 宽无横向溢出', ORDER.pageScrollW <= ORDER.pageW + 1 && ORDER.cards.every(c => c.cardScrollW <= c.cardClientW + 1 && c.footScrollW <= c.footClientW + 1), JSON.stringify(ORDER.cards.map(c=>({id:c.id,cs:c.cardScrollW,cc:c.cardClientW,fs:c.footScrollW,fc:c.footClientW}))))
const orderShot = await send('Page.captureScreenshot', { format: 'png' })
writeFileSync(join(HERE, 'shots', 'order-w252.png'), Buffer.from(orderShot.result.data, 'base64'))

assert('页面无 JS 异常', pageErrors.length === 0, pageErrors.join(' | '))
const summary = Object.fromEntries(widths.map(w => [w, measurements[w].cards.map(c => ({ id: c.id, text: c.text, lines: c.lines, whenW: c.whenW, whenH: c.whenH, footH: c.footH, capWrapped: c.capWrapped }))]))
const failed = Object.entries(checks).filter(([, c]) => !c.pass)
writeFileSync(join(HERE, 'verification.json'), JSON.stringify({ date: new Date().toISOString(), widths, expected: EXPECTED, legacyFallback: LEGACY_FALLBACK, summary, orderSummary: ORDER, orderExpected: ORDER_EXPECT, checks, failed: failed.map(([k]) => k), pageErrors }, null, 2) + '\n')
console.log(`checks: ${Object.keys(checks).length - failed.length}/${Object.keys(checks).length} passed`)
for (const w of widths) console.log(`w=${w}: ` + summary[w].map(c => `${c.id}=${c.lines}行${c.capWrapped ? '/cap换行' : ''}`).join(' | '))
ws.close(); chrome.kill('SIGKILL')
process.exit(failed.length === 0 ? 0 : 1)
