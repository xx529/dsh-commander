import { launchChrome } from './cdp.mjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const OUT = '/tmp/dshc-comment-design/out'
const SHEETS = `${OUT}/sheets`
const SHOTS = `${OUT}/shots`
mkdirSync(SHOTS, { recursive: true })
const manifest = JSON.parse(readFileSync(`${SHEETS}/manifest.json`, 'utf8'))
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null
const c = await launchChrome({ windowSize: '900,900' })
try {
  for (const m of manifest) {
    if (only && !only.includes(m.name)) continue
    await c.setTheme('dark')
    await c.setMetrics({ width: m.width, height: 900, deviceScaleFactor: 1 })
    await c.navigate(m.html, { waitFor: '.sheet', theme: 'dark', width: m.width, height: 900 })
    await c.sleep(180)
    await c.evaluate(`(() => { document.querySelectorAll('[data-sheet-scroll]').forEach(el => { const sc = el.querySelector('.dshc-ct-scroll'); if (!sc) return; const mode = el.getAttribute('data-sheet-scroll'); if (mode === 'bottom' || mode === 'to-new') sc.scrollTop = sc.scrollHeight; else if (mode === 'top') sc.scrollTop = 0; else if (mode === 'up-110') sc.scrollTop = Math.max(0, sc.scrollHeight - sc.clientHeight - 110); }); })()`)
    await c.sleep(120)
    const h = await c.evaluate('Math.ceil(document.documentElement.getBoundingClientRect().height)')
    await c.setMetrics({ width: m.width, height: h, deviceScaleFactor: 2 })
    await c.sleep(160)
    const shot = await c.screenshot({ clip: { x: 0, y: 0, width: m.width, height: h, scale: 1 }, captureBeyondViewport: true })
    writeFileSync(`${SHOTS}/${m.name}.png`, shot)
    console.log('sheet shot', m.name, m.width, h, shot.length)
  }
} finally { await c.close() }
