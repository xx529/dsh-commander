#!/usr/bin/env node
/**
 * 高 DPI 放大对照素材：自然 1440 / 自然 1024 / 窄卡 220 × 明/暗，截取
 *   t-review（截图同款：上传companion-life-ui到robot并启动 · companion-life-ui 紫）
 *   t-proposed（dsh-commander 橙）、t-draft（voice-gateway 青）、t-running（agent-workspace 靛）
 * 的整卡、左上角、左下角（deviceScaleFactor=2）。
 *
 * 用法：node capture-zoom.mjs --html <detailed.html> --out <dir> --label after
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const html = resolve(arg('--html', '/tmp/rail-fix/after-detailed.html'))
const outDir = resolve(arg('--out', '/tmp/rail-fix/zoom-after'))
const label = arg('--label', 'after')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const targets = ['t-review', 't-proposed', 't-draft', 't-running']
const scenes = [
  { name: 'natural1440', width: 1440, height: 780, cardWidth: null },
  { name: 'natural1024', width: 1024, height: 780, cardWidth: null },
  { name: 'forced220', width: 1440, height: 780, cardWidth: 220 },
]
const themes = ['dark', 'light']

mkdirSync(outDir, { recursive: true })
const chrome = await launchChrome()
const manifest = { label, at: new Date().toISOString(), html, targets, scenes: [] }
try {
  for (const sc of scenes) {
    for (const theme of themes) {
      await chrome.setMetrics({ width: sc.width, height: sc.height, deviceScaleFactor: 2 })
      await chrome.setTheme(theme)
      await chrome.navigate(pathToFileURL(html).href)
      if (sc.cardWidth !== null) {
        await chrome.evaluate(`(() => { const st=document.createElement('style'); st.id='rail-width-override'; st.textContent=${JSON.stringify(FORCED_WIDTH_CSS(sc.cardWidth))}; document.head.appendChild(st); return true; })()`)
        await sleep(120)
      }
      const geo = await chrome.evaluate(`(() => [...document.querySelectorAll('.dshc-board-card')].map(card => { const r=card.getBoundingClientRect(); return { id: card.dataset.taskId, x:r.x, y:r.y, w:r.width, h:r.height }; }))()`)
      const dir = resolve(outDir, `${sc.name}-${theme}`)
      mkdirSync(dir, { recursive: true })
      writeFileSync(resolve(dir, 'geometry.json'), JSON.stringify({ scene: sc, theme, cards: geo }, null, 2) + '\n')
      for (const target of targets) {
        const c = geo.find(row => row.id === target)
        if (c === undefined) throw new Error(`card missing ${target}`)
        const widths = [{ name: 'full', x: c.x - 8, y: c.y - 8, width: c.w + 16, height: c.h + 16 }, { name: 'tl', x: c.x - 12, y: c.y - 12, width: 48, height: 48 }, { name: 'bl', x: c.x - 12, y: c.y + c.h - 36, width: 48, height: 48 }]
        for (const clip of widths) {
          if (clip.x < 0 || clip.y < 0 || clip.x + clip.width > sc.width || clip.y + clip.height > sc.height) throw new Error(`clip out of viewport ${sc.name} ${theme} ${target} ${clip.name}`)
          writeFileSync(resolve(dir, `${target}-${clip.name}.png`), await chrome.screenshot({ clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: 1 } }))
        }
      }
      manifest.scenes.push({ name: sc.name, theme, dir: `${sc.name}-${theme}`, cards: geo.filter(g => targets.includes(g.id)) })
      console.log(`zoom ${sc.name}-${theme}`)
    }
  }
  writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`capture-zoom: wrote → ${outDir}`)
} finally {
  await chrome.close()
}
