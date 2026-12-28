#!/usr/bin/env node
/** Production build geometry check: 10-card unified fixture at 164/196/220/252 card widths, light/dark. */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const here = resolve('docs/validation/board-metric-align-2026-12-29')
const htmlPath = process.argv[2] ?? '/tmp/dshc-prod-unified.html'
const outPath = resolve(here, 'evidence/geometry-164-252.json')
const width = 1440
const height = 1400
const sleep = ms => new Promise(r => setTimeout(r, ms))
const port = 9710
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-prod-geometry-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--disable-breakpad', '--disable-crash-reporter',
  `--window-size=${String(width)},${String(height)}`, '--remote-allow-origins=*', '--no-sandbox', '--disable-dev-shm-usage', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', c => { stderr += String(c) })
try {
  let version
  for (let i = 0; i < 80; i += 1) {
    try { version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json(); break } catch { await sleep(250) }
  }
  if (version === undefined) throw new Error('chrome did not start: ' + stderr.slice(-1000))
  const target = await (await fetch(`http://127.0.0.1:${String(port)}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let seq = 0
  const pending = new Map()
  ws.onmessage = message => { const data = JSON.parse(String(message.data)); const waiter = pending.get(data.id); if (waiter !== undefined) { pending.delete(data.id); waiter(data) } }
  const send = (method, params = {}) => new Promise(resolve => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1000))
    return r.result?.result?.value
  }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const report = { html: htmlPath, viewport: [width, height], at: new Date().toISOString(), cases: {} }
  let pass = 0
  let total = 0
  for (const theme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    for (const cw of [252, 220, 196, 164]) {
      await send('Page.navigate', { url: pathToFileURL(htmlPath).href })
      await sleep(700)
      await evaluate(`(() => {
        const st = document.createElement('style'); st.id = 'prod-geometry-override';
        st.textContent = \`
          .dshc-board-columns { display: flex !important; overflow: visible !important; gap: 8px !important; padding: 8px 12px 14px !important; align-items: flex-start !important; }
          .dshc-board-column { flex: none !important; width: \${${cw} + 18}px !important; height: auto !important; max-height: none !important; }
          .dshc-board-column-body { overflow: visible !important; padding: 8px !important; }
          .dshc-board { overflow: visible !important; height: auto !important; }
          body { overflow: visible !important; }
          .dshc-deps-layer, .dshc-board-columns-wrap > svg { display: none !important; }
        \`;
        document.head.appendChild(st);
        for (const e of document.querySelectorAll('.dshc-board-filters, .dshc-board-tabs')) e.style.display = 'none';
      })()`)
      await sleep(150)
      const info = await evaluate(`(() => {
        const round = n => Math.round(n * 10) / 10
        const cards = [...document.querySelectorAll('.dshc-board-card')]
        const rows = cards.map(card => {
          const box = card.getBoundingClientRect()
          const metrics = [...card.querySelectorAll('.dshc-card-metric')]
          const children = [...card.querySelectorAll('*')].filter(el => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.left < box.left - 1 || b.right > box.right + 1) })
          const metricOut = metrics.filter(el => { const b = el.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1 || b.top < box.top - 1 || b.bottom > box.bottom + 1 })
          const panel = card.querySelector('.dshc-review-panel')
          return {
            id: card.dataset.taskId, width: round(box.width), height: round(box.height),
            scrollW: card.scrollWidth, clientW: card.clientWidth, overflowX: card.scrollWidth > card.clientWidth + 1,
            overflowChildren: children.length, metricCount: metrics.length, metricKinds: metrics.map(m => m.dataset.metric),
            metricOut: metricOut.length, hasReviewPanel: panel !== null,
            panelHasRound: panel?.querySelector('.dshc-round-well') !== null, panelHasKeywords: panel?.querySelector('.dshc-concl-kw--board') !== null,
          }
        })
        return { pageScrollW: document.documentElement.scrollWidth, innerW: innerWidth, rows }
      })()`)
      const checks = {
        pageNoHorizontalOverflow: info.pageScrollW <= info.innerW,
        cardsNoHorizontalOverflow: info.rows.every(r => !r.overflowX && r.overflowChildren === 0 && r.metricOut === 0),
        runningHasFiveMetrics: info.rows.filter(r => r.id === 't-running' || r.id === 't-timeline').every(r => r.metricCount === 5),
        reviewHasPanel: info.rows.filter(r => r.id === 't-review' || r.id === 't-review-four').every(r => r.hasReviewPanel && r.panelHasRound && r.panelHasKeywords),
        allCardsHavePriority: info.rows.every(r => r.metricKinds.includes('priority')),
      }
      total += Object.keys(checks).length
      pass += Object.values(checks).filter(Boolean).length
      report.cases[`${theme}-${cw}`] = { ...info, checks, heights: info.rows.map(r => r.height) }
      console.log(`${theme}-${cw}`, JSON.stringify(checks), 'heights=', info.rows.map(r => r.height).join(','))
    }
  }
  report.summary = { pass, total }
  writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')
  console.log(`geometry: ${pass}/${total} passed → ${outPath}`)
  ws.close()
  if (pass !== total) process.exitCode = 1
} finally {
  chrome.kill('SIGTERM')
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch {}
}
