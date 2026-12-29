#!/usr/bin/env node
/** 把 prototype/sheets/*.html 整页截图到 shots/（1440 宽，图片与字体加载完成后）。 */
import { launchChrome } from './cdp.mjs'
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const sheetsDir = join(root, 'prototype/sheets')
const shotsDir = join(root, 'shots')
mkdirSync(shotsDir, { recursive: true })

const names = readdirSync(sheetsDir).filter(n => n.endsWith('.html')).sort()
const c = await launchChrome({ windowSize: '1440,2400' })
try {
  for (const name of names) {
    await c.setMetrics({ width: 1440, height: 2400, deviceScaleFactor: 1 })
    await c.navigate(join(sheetsDir, name), { waitFor: '.sheet', theme: 'dark', width: 1440, height: 2400 })
    await c.evaluate(`Promise.all([document.fonts.ready, ...[...document.images].map(i => i.complete ? true : new Promise(r => { i.onload = r; i.onerror = r }))]).then(() => true)`)
    await c.sleep(250)
    const m = await c.evaluate(`(() => { const s=document.querySelector('.sheet').getBoundingClientRect(); return { h: Math.ceil(s.height), w: Math.ceil(s.width) } })()`)
    const out = join(shotsDir, name.replace(/\.html$/, '.png'))
    const png = await c.screenshot({ clip: { x: 0, y: 0, width: 1440, height: m.h, scale: 1 }, captureBeyondViewport: true })
    writeFileSync(out, png)
    console.log(`${name} -> ${out} (${1440}x${m.h})`)
  }
} finally {
  await c.close()
}
