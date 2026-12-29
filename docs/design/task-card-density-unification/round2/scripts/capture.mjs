#!/usr/bin/env node
/**
 * 用隔离 Chrome 拍 before / after 看板与单卡 hover 状态，并量按钮锚点几何。
 * 输出：evidence/raw/*.png、evidence/geometry.json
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
  beforeDetailed: join(root, 'evidence/before-detailed.html'),
  beforeCompact: join(root, 'evidence/before-compact.html'),
  afterDetailed: join(root, 'evidence/after-detailed.html'),
  afterCompact: join(root, 'evidence/after-compact.html'),
}

const c = await launchChrome()
const move = (x, y) => c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' })
const geomExpr = `(() => {
  const round = (n) => Math.round(n * 100) / 100
  const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
    const cr = card.getBoundingClientRect()
    const toggle = card.querySelector('.dshc-board-card-density-anchor') || card.querySelector('[data-action="toggle-density"]')
    const tr = toggle ? toggle.getBoundingClientRect() : null
    const sections = {}
    for (const sel of ['.dshc-board-card-top', '.dshc-board-card-head', '.dshc-card-metrics', '.dshc-board-card-identity', '.dshc-review-panel', '.dshc-deps', '.dshc-wtl-badge', '.dshc-board-card-block', '.dshc-activity', '.dshc-board-card-foot', '.dshc-board-card-actions', '.dshc-round-well', '.dshc-concl-kw--board']) {
      const el = card.querySelector(sel)
      if (el) { const r = el.getBoundingClientRect(); sections[sel] = { x: round(r.x - cr.x), y: round(r.y - cr.y), w: round(r.width), h: round(r.height) } }
    }
    const flagsEl = card.querySelector('.dshc-board-card-flags')
    const flags = flagsEl ? (() => { const r = flagsEl.getBoundingClientRect(); return { x: round(r.x - cr.x), y: round(r.y - cr.y), w: round(r.width), h: round(r.height), right: round(cr.right - r.right), top: round(r.top - cr.top) } })() : null
    const chipEl = card.querySelector('.dshc-board-card-top-workspace')
    const chip = chipEl ? (() => { const r = chipEl.getBoundingClientRect(); return { x: round(r.x - cr.x), y: round(r.y - cr.top + cr.top - cr.y), w: round(r.width), h: round(r.height) } })() : null
    const headEl = card.querySelector('.dshc-board-card-head')
    const titleEl = card.querySelector('.dshc-board-card-title')
    return {
      id: card.dataset.taskId, status: card.dataset.status, density: card.dataset.density,
      rect: { x: round(cr.x), y: round(cr.y), w: round(cr.width), h: round(cr.height) },
      anchor: tr ? { x: round(tr.x - cr.x), y: round(tr.y - cr.y), w: round(tr.width), h: round(tr.height), right: round(cr.right - tr.right), top: round(tr.top - cr.top), cx: round(tr.x - cr.x + tr.width / 2), cy: round(tr.y - cr.y + tr.height / 2) } : null,
      flags,
      headPadRight: headEl ? getComputedStyle(headEl).paddingRight : null,
      title: titleEl ? { w: round(titleEl.getBoundingClientRect().width), h: round(titleEl.getBoundingClientRect().height) } : null,
      sections,
      overflowX: card.scrollWidth - card.clientWidth,
    }
  })
  const board = document.querySelector('.dshc-board')
  const cols = [...document.querySelectorAll('.dshc-board-column')].map(el => round(el.getBoundingClientRect().width))
  return { viewport: { w: innerWidth, h: innerHeight }, doc: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }, boardDensity: board?.dataset.density, columnWidths: cols, cards }
})()`

const geometry = {}

try {
  // 1) full-board "clean" shots
  const boards = [
    ['beforeDetailed', 'board-before-detailed-1440-dark.png', 'dark', 1440, 900],
    ['beforeCompact', 'board-before-compact-1440-dark.png', 'dark', 1440, 900],
    ['afterDetailed', 'board-after-detailed-1440-dark.png', 'dark', 1440, 900],
    ['afterCompact', 'board-after-compact-1440-dark.png', 'dark', 1440, 900],
    ['afterCompact', 'board-after-compact-1440-light.png', 'light', 1440, 900],
    ['afterCompact', 'board-after-compact-1024-dark.png', 'dark', 1024, 768],
    ['afterCompact', 'board-after-compact-1024-light.png', 'light', 1024, 768],
    ['afterDetailed', 'board-after-detailed-1024-dark.png', 'dark', 1024, 768],
    ['beforeCompact', 'board-before-compact-1024-dark.png', 'dark', 1024, 768],
    ['beforeDetailed', 'board-before-detailed-1024-dark.png', 'dark', 1024, 768],
  ]
  for (const [page, name, theme, width, height] of boards) {
    await c.navigate(PAGES[page], { waitFor: '.dshc-board-card', theme, width, height })
    await c.sleep(250)
    await move(width - 2, height - 2)
    await c.sleep(120)
    const shot = await c.screenshot({ clip: { x: 0, y: 0, width, height, scale: 1 } })
    writeFileSync(join(raw, name), shot)
    if (width === 1440 || width === 1024) {
      geometry[`${page}@${width}-${theme}`] = await c.evaluate(geomExpr)
    }
    console.log('board', name)
  }

  // 2) 1440 dark: hover the representative running card, capture exact card clip
  const hoverCases = [
    ['beforeDetailed', 'card-before-detailed-running-hover.png'],
    ['beforeCompact', 'card-before-compact-running-hover.png'],
    ['afterDetailed', 'card-after-detailed-running-hover.png'],
    ['afterCompact', 'card-after-compact-running-hover.png'],
  ]
  for (const [page, name] of hoverCases) {
    await c.navigate(PAGES[page], { waitFor: '.dshc-board-card', theme: 'dark', width: 1440, height: 900 })
    await c.sleep(200)
    const rect = await c.evaluate(`(() => { const r = document.querySelector('.dshc-board-card[data-task-id="t-running"]').getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height } })()`)
    // hover in the card's right padding, away from titles/buttons
    await move(rect.x + rect.w - 4, rect.y + rect.h / 2)
    await c.sleep(300)
    const hovered = await c.evaluate(`document.querySelector('.dshc-board-card[data-task-id="t-running"]').matches(':hover')`)
    const shot = await c.screenshot({ clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 } })
    writeFileSync(join(raw, name), shot)
    console.log('hover', name, 'hovered=', hovered)
    geometry[`hover:${name}`] = { rect, hovered }
  }

  // 3) 1440 dark rest (no hover) exact clips for anatomy sheet, at 2x for crisp reading
  for (const [page, id, name] of [
    ['afterDetailed', 't-running', 'card-after-detailed-running-rest@2x.png'],
    ['afterCompact', 't-running', 'card-after-compact-running-rest@2x.png'],
    ['afterDetailed', 't-review-1', 'card-after-detailed-review-rest@2x.png'],
    ['afterCompact', 't-review-1', 'card-after-compact-review-rest@2x.png'],
    ['afterCompact', 't-proposed-1', 'card-after-compact-proposed-rest@2x.png'],
  ]) {
    await c.navigate(PAGES[page], { waitFor: '.dshc-board-card', theme: 'dark', width: 1440, height: 900 })
    await c.sleep(200)
    await move(1438, 898)
    await c.sleep(120)
    const rect = await c.evaluate(`(() => { const r = document.querySelector('.dshc-board-card[data-task-id="${id}"]').getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height } })()`)
    const shot = await c.screenshot({ clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 2 } })
    writeFileSync(join(raw, name), shot)
    console.log('rest@2x', name)
  }

  writeFileSync(join(root, 'evidence/geometry.json'), JSON.stringify(geometry, null, 2))
  console.log('wrote evidence/geometry.json')
} finally {
  await c.close()
}
