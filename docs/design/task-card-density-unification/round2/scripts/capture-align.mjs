#!/usr/bin/env node
/**
 * 第 2 轮状态徽标对齐证据：
 *  - 以 v0.5.41 无按钮基线 / v1（被批注版）/ v2 提案 三版，量同一张带状态徽标的卡的 flags 右缘 inset；
 *  - 截 2× 的卡片顶部区和右上角特写（用于 07 号放大对照图）。
 *  v1 页面读自 ../evidence/after-detailed.html（第一轮保留件，只读）。
 */
import { launchChrome } from './cdp.mjs'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const raw = join(root, 'evidence/raw')
mkdirSync(raw, { recursive: true })

const PAGES = {
  baseline: join(root, 'evidence/before-detailed.html'), // released v0.5.41 real UI
  v1: join(root, '..', 'evidence/after-detailed.html'), // first-round prototype (kept)
  v2: join(root, 'evidence/after-detailed.html'), // this round proposal
}
const SAMPLES = ['t-review-1', 't-review-2', 't-proposed-2', 't-queued']

const c = await launchChrome()
const align = { note: 'relative to card border box, CSS px; 1440x900; flags = .dshc-board-card-flags bounding rect', variants: {} }
try {
  for (const [variant, page] of Object.entries(PAGES)) {
    await c.navigate(page, { waitFor: '.dshc-board-card', theme: 'dark', width: 1440, height: 900 })
    await c.sleep(200)
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1438, y: 898, button: 'none' })
    await c.sleep(100)
    align.variants[variant] = { samples: {} }
    for (const id of SAMPLES) {
      const m = await c.evaluate(`(() => {
        const round = (n) => Math.round(n * 100) / 100
        const card = document.querySelector('.dshc-board-card[data-task-id="${id}"]')
        if (!card) return null
        const cr = card.getBoundingClientRect()
        const f = card.querySelector('.dshc-board-card-flags')
        const fr = f ? f.getBoundingClientRect() : null
        const t = card.querySelector('.dshc-board-card-title')
        return {
          card: { w: round(cr.width), h: round(cr.height) },
          flags: fr ? { x: round(fr.x - cr.x), y: round(fr.y - cr.y), w: round(fr.width), h: round(fr.height), right: round(cr.right - fr.right), top: round(fr.top - cr.top) } : null,
          title: t ? { w: round(t.getBoundingClientRect().width), h: round(t.getBoundingClientRect().height) } : null,
          clip: { x: cr.x, y: cr.y, w: cr.width, h: cr.height },
        }
      })()`)
      if (m === null) continue
      align.variants[variant].samples[id] = m
      const top = await c.screenshot({ clip: { x: m.clip.x, y: m.clip.y, width: m.clip.w, height: Math.min(110, m.clip.h), scale: 2 } })
      writeFileSync(join(raw, `align-${variant}-${id}-top@2x.png`), top)
      const chip = await c.screenshot({ clip: { x: m.clip.x + m.clip.w - 160, y: m.clip.y, width: 160, height: Math.min(58, m.clip.h), scale: 2 } })
      writeFileSync(join(raw, `align-${variant}-${id}-chip@2x.png`), chip)
      console.log('align', variant, id, JSON.stringify(m.flags))
    }
  }
  writeFileSync(join(root, 'evidence/alignment.json'), JSON.stringify(align, null, 2))
  console.log('wrote evidence/alignment.json')
} finally {
  await c.close()
}
