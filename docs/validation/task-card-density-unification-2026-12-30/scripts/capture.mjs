#!/usr/bin/env node
/**
 * v0.5.43 (before) / v0.5.44 (after) 任务卡密度统一 · 真实生产构建截图 + 几何。
 * 页面来自 docs/design/.../round2/scripts/fixture.mjs（同一组 8 卡 5 列），
 * 用 Chrome CDP 在 1440×900 / 1024×768 暗色下截图并量 anchor / flags / 容器样式。
 * 输入：/tmp/dshc-val-{before,after}-{detailed,compact}.html
 */
import { launchChrome } from '../../../design/task-card-density-unification/round2/scripts/cdp.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const shots = join(root, 'shots')
mkdirSync(shots, { recursive: true })

const EXPR = `(() => {
  const round = (n) => Math.round(n * 100) / 100
  const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
    const cr = card.getBoundingClientRect()
    const a = card.querySelector('.dshc-board-card-density-toggle') || card.querySelector('[data-action="toggle-density"]')
    const ar = a ? a.getBoundingClientRect() : null
    const f = card.querySelector('.dshc-board-card-flags')
    const fr = f ? f.getBoundingClientRect() : null
    const t = card.querySelector('.dshc-board-card-title')
    const ts = t ? getComputedStyle(t) : null
    const cs = getComputedStyle(card)
    const chip = card.querySelector('.dshc-ws-chip')
    return {
      id: card.dataset.taskId, status: card.dataset.status, density: card.dataset.density,
      rect: { x: round(cr.x), y: round(cr.y), w: round(cr.width), h: round(cr.height) },
      anchor: ar ? { x: round(ar.x - cr.x), y: round(ar.y - cr.y), w: round(ar.width), h: round(ar.height), right: round(cr.right - ar.right), top: round(ar.top - cr.top) } : null,
      flags: fr ? { right: round(cr.right - fr.right), top: round(fr.top - cr.top), w: round(fr.width), h: round(fr.height) } : null,
      style: { padding: cs.padding, gap: cs.gap, radius: cs.borderRadius, titleFont: ts?.fontSize, titleLine: ts?.lineHeight, chipHeight: chip ? round(chip.getBoundingClientRect().height) : null },
      has: { top: !!card.querySelector('.dshc-board-card-top'), metrics: !!card.querySelector('.dshc-card-metrics'), identity: !!card.querySelector('.dshc-board-card-identity'), foot: !!card.querySelector('.dshc-board-card-foot'), actions: !!card.querySelector('.dshc-board-card-actions'), compactWorkspace: !!card.querySelector('.dshc-board-card-compact-workspace') || !!card.querySelector('.dshc-activity-compact') },
      overflowX: card.scrollWidth - card.clientWidth,
      descendantOverflow: [...card.querySelectorAll('*')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.left < cr.left - 1 || r.right > cr.right + 1) }).length,
    }
  })
  return { viewport: { w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth }, cards }
})()`

const result = {}
const c = await launchChrome()
try {
  for (const stage of ['before', 'after']) {
    for (const density of ['detailed', 'compact']) {
      for (const [width, height] of [[1440, 900], [1024, 768]]) {
        const url = `/tmp/dshc-val-${stage}-${density}.html`
        await c.navigate(url, { waitFor: '.dshc-board-card', theme: 'dark', width, height })
        await c.sleep(250)
        const key = `${stage}-${density}-${width}`
        const geo = await c.evaluate(EXPR)
        result[key] = geo
        writeFileSync(join(shots, `${key}.png`), await c.screenshot({ clip: { x: 0, y: 0, width, height, scale: 1 } }))
        console.log(key, geo.cards.map(x => Math.round(x.rect.h)).join(','), 'anchor', JSON.stringify(geo.cards[0].anchor))
      }
    }
  }
  // 之后把 after 的 light 图也拍一张（harness 已验布局相同）
  await c.navigate('/tmp/dshc-val-after-compact.html', { waitFor: '.dshc-board-card', theme: 'light', width: 1440, height: 900 })
  await c.sleep(250)
  writeFileSync(join(shots, 'after-compact-1440-light.png'), await c.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
  await c.navigate('/tmp/dshc-val-after-detailed.html', { waitFor: '.dshc-board-card', theme: 'light', width: 1440, height: 900 })
  await c.sleep(250)
  writeFileSync(join(shots, 'after-detailed-1440-light.png'), await c.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
  writeFileSync(join(root, 'evidence', 'geometry.json'), JSON.stringify(result, null, 2))
  console.log('wrote geometry.json')
} finally {
  await c.close()
}
