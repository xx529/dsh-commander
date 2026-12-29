#!/usr/bin/env node
/** Chrome geometry: verdict moved into body metrics strip; English priority at 164/196/220/252 card widths. */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const here = resolve('docs/validation/board-priority-p-2026-12-29')
const htmlPath = process.argv[2] ?? '/tmp/dshc-verdict-after.html'
const outPath = resolve(here, 'evidence/geometry-164-252.json')
const width = 1440, height = 1400, port = 9770
const sleep = ms => new Promise(r => setTimeout(r, ms))
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-verdict-geometry-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--disable-breakpad', '--disable-crash-reporter',
  `--window-size=${width},${height}`, '--remote-allow-origins=*', '--no-sandbox', '--disable-dev-shm-usage', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''; chrome.stderr.on('data', c => { stderr += String(c) })
try {
  let version
  for (let i = 0; i < 80; i++) { try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break } catch { await sleep(250) } }
  if (!version) throw new Error('chrome did not start: ' + stderr.slice(-500))
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let seq = 0; const pending = new Map()
  ws.onmessage = message => { const d = JSON.parse(String(message.data)); const w = pending.get(d.id); if (w) { pending.delete(d.id); w(d) } }
  const send = (method, params = {}) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800)); return r.result?.result?.value }
  await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const report = { html: htmlPath, at: new Date().toISOString(), cases: {} }; let pass = 0, total = 0
  for (const theme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    for (const cw of [252, 220, 196, 164]) {
      await send('Page.navigate', { url: pathToFileURL(htmlPath).href }); await sleep(700)
      await evaluate(`(() => {
        const st = document.createElement('style'); st.id = 'verdict-geometry-override';
        st.textContent = \`
          .dshc-board-columns { display:flex !important; overflow:visible !important; gap:8px !important; padding:8px 12px 14px !important; align-items:flex-start !important; }
          .dshc-board-column { flex:none !important; width:\${${cw} + 18}px !important; height:auto !important; max-height:none !important; }
          .dshc-board-column-body { overflow:visible !important; padding:8px !important; }
          .dshc-board { overflow:visible !important; height:auto !important; }
          body { overflow:visible !important; }
          .dshc-deps-layer, .dshc-board-columns-wrap > svg { display:none !important; }
        \`; document.head.appendChild(st);
        for (const e of document.querySelectorAll('.dshc-board-filters, .dshc-board-tabs')) e.style.display = 'none';
      })()`)
      await sleep(150)
      const info = await evaluate(`(() => {
        const round = n => Math.round(n * 10) / 10
        const cards = [...document.querySelectorAll('.dshc-board-card')]
        const review = cards.find(c => c.dataset.taskId === 't-review')
        const rows = cards.map(card => {
          const box = card.getBoundingClientRect()
          const metrics = [...card.querySelectorAll('.dshc-card-metric')]
          const children = [...card.querySelectorAll('*')].filter(el => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.left < box.left - 1 || b.right > box.right + 1) })
          const metricOut = metrics.filter(el => { const b = el.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1 || b.top < box.top - 1 || b.bottom > box.bottom + 1 })
          const verdicts = [...card.querySelectorAll('.dshc-concl-verdict')]
          const inMetrics = verdicts.filter(v => v.closest('.dshc-card-metrics') !== null).length
          const inTop = verdicts.filter(v => v.closest('.dshc-board-card-top') !== null).length
          const inPanel = verdicts.filter(v => v.closest('.dshc-review-panel') !== null).length
          const priority = card.querySelector('.dshc-card-metric[data-metric="priority"]')
          const priorityBox = priority?.getBoundingClientRect()
          const priorityValue = priority?.querySelector('.dshc-card-metric-value')?.getBoundingClientRect()
          const priorityCenterDelta = priorityBox && priorityValue
            ? round((priorityValue.top + priorityValue.height / 2) - (priorityBox.top + priorityBox.height / 2))
            : null
          const otherNoIcon = metrics.filter(m => m.dataset.metric !== 'priority').filter(m => m.querySelector('.dshc-card-metric-icon > svg') === null).length
          return { id: card.dataset.taskId, width: round(box.width), height: round(box.height), overflowX: card.scrollWidth > card.clientWidth + 1, overflowChildren: children.length, metricOut: metricOut.length, metricCount: metrics.length, metricKinds: metrics.map(m => m.dataset.metric), verdicts: verdicts.length, verdictInMetrics: inMetrics, verdictInTop: inTop, verdictInPanel: inPanel, priorityLevel: priority?.dataset.priority ?? '', priorityText: priority?.textContent?.trim() ?? '', priorityTitle: priority?.getAttribute('title') ?? '', prioritySvg: priority?.querySelectorAll('svg').length ?? -1, priorityIconWrap: priority?.querySelectorAll('.dshc-card-metric-icon').length ?? -1, priorityCenterDelta, otherNoIcon }
        })
        const reviewMetrics = review ? [...review.querySelectorAll('.dshc-card-metrics .dshc-card-metric')].map(m => m.textContent.trim()) : []
        return { pageScrollW: document.documentElement.scrollWidth, innerW: innerWidth, rows, reviewMetrics }
      })()`)
      const review = info.rows.find(r => r.id === 't-review')
      const checks = {
        pageNoOverflow: info.pageScrollW <= info.innerW,
        cardsNoOverflow: info.rows.every(r => !r.overflowX && r.overflowChildren === 0 && r.metricOut === 0),
        verdictInMetricsOnly: review?.verdicts === 1 && review?.verdictInMetrics === 1 && review?.verdictInTop === 0 && review?.verdictInPanel === 0,
        noVerdictElsewhere: info.rows.filter(r => r.id !== 't-review').every(r => r.verdicts === 0),
        reviewMetricsContainAll: info.reviewMetrics.length === 3 && info.reviewMetrics.some(t => t.includes('25%')) && info.reviewMetrics.some(t => t.includes('P1')) && info.reviewMetrics.some(t => t.includes('5/5')),
        pLevelMapping: info.rows.filter(r => r.priorityText !== '').every(r => ({ low: 'P3', normal: 'P2', high: 'P1', urgent: 'P0' })[r.priorityLevel] === r.priorityText) && review?.priorityTitle === '优先级：P1',
        allFourPriorities: new Set(info.rows.map(r => r.priorityLevel)).size === 4,
        noPriorityIcons: info.rows.every(r => r.prioritySvg === 0 && r.priorityIconWrap === 0),
        otherMetricsKeepIcons: info.rows.every(r => r.otherNoIcon === 0),
        priorityVerticallyCentered: info.rows.every(r => r.priorityCenterDelta !== null && Math.abs(r.priorityCenterDelta) <= 0.55),
      }
      total += Object.keys(checks).length; pass += Object.values(checks).filter(Boolean).length
      report.cases[`${theme}-${cw}`] = { ...info, checks }
      console.log(`${theme}-${cw}`, JSON.stringify(checks), 'review=', info.reviewMetrics.join(' | '), 'h=', info.rows.map(r => r.height).join(','))
    }
  }
  report.summary = { pass, total }
  writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')
  console.log(`geometry: ${pass}/${total} passed → ${outPath}`)
  ws.close(); if (pass !== total) process.exitCode = 1
} finally {
  chrome.kill('SIGTERM'); await sleep(200); try { chrome.kill('SIGKILL') } catch {}
}
