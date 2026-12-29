#!/usr/bin/env node
/**
 * 色轨圆角矩阵截图：24 个场景 = 明/暗 × detailed/compact ×（自然 1440、自然 1024、强制窄卡 252/220/196/164）。
 * 每个场景保存：
 *   scenarios/<name>/with.png       真实构建（带动画样式、可见色轨）
 *   scenarios/<name>/without.png    同一页面同一状态，只隐藏 `.dshc-board-card::before`（无轨基线）
 *   scenarios/<name>/geometry.json  卡片矩形/圆角/::before 计算样式/文案结构
 *
 * 用法：
 *   node capture-matrix.mjs --detailed <detailed.html> --compact <compact.html> --out <dir> [--label after]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const detailedHtml = resolve(arg('--detailed', '/tmp/rail-fix/after-detailed.html'))
const compactHtml = resolve(arg('--compact', '/tmp/rail-fix/after-compact.html'))
const outDir = resolve(arg('--out', '/tmp/rail-fix/capture-after'))
const label = arg('--label', 'after')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const GEO_JS = `(() => {
  const rgba = value => value.split(' ').map(Number);
  const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
    const r = card.getBoundingClientRect();
    const cs = getComputedStyle(card);
    const ps = getComputedStyle(card, '::before');
    return {
      id: card.dataset.taskId,
      status: card.dataset.status,
      density: card.dataset.density,
      tone: card.dataset.workspaceTone ?? null,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      radius: parseFloat(cs.borderTopLeftRadius),
      borderColor: cs.borderLeftColor,
      background: cs.backgroundColor,
      overflow: cs.overflow,
      clipPath: cs.clipPath,
      before: {
        display: ps.display, position: ps.position, inset: ps.inset, top: ps.top, left: ps.left, right: ps.right, bottom: ps.bottom,
        width: ps.width, height: ps.height, borderRadius: ps.borderRadius, clipPath: ps.clipPath,
        background: ps.backgroundColor, pointerEvents: ps.pointerEvents,
      },
      rail: ps.backgroundColor,
      text: (card.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      childOrder: [...card.children].map(el => el.tagName + '.' + (typeof el.className === 'string' ? el.className : '')),
      box: { clientWidth: card.clientWidth, scrollWidth: card.scrollWidth, clientHeight: card.clientHeight, scrollHeight: card.scrollHeight },
    };
  });
  return {
    cards,
    viewport: { innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, dpr: devicePixelRatio },
    prefersDark: matchMedia('(prefers-color-scheme: dark)').matches,
    bodyBg: getComputedStyle(document.body).backgroundColor,
  };
})()`

const scenarios = []
for (const theme of ['dark', 'light']) {
  for (const density of ['detailed', 'compact']) {
    const html = density === 'detailed' ? detailedHtml : compactHtml
    for (const viewportWidth of [1440, 1024]) {
      scenarios.push({ name: `natural-${viewportWidth}-${theme}-${density}`, html, theme, density, mode: 'natural', viewportWidth, viewportHeight: 1900 })
    }
    for (const cardWidth of [252, 220, 196, 164]) {
      scenarios.push({ name: `w${cardWidth}-${theme}-${density}`, html, theme, density, mode: 'forced', cardWidth, viewportWidth: 1440, viewportHeight: 1900 })
    }
  }
}

mkdirSync(resolve(outDir, 'scenarios'), { recursive: true })
const chrome = await launchChrome()
const manifest = { label, chrome: chrome.version, at: new Date().toISOString(), detailedHtml, compactHtml, scenarios: [] }
let scenarioIndex = 0
try {
  for (const sc of scenarios) {
    scenarioIndex += 1
    const dir = resolve(outDir, 'scenarios', sc.name)
    mkdirSync(dir, { recursive: true })
    await chrome.setMetrics({ width: sc.viewportWidth, height: sc.viewportHeight, deviceScaleFactor: 1 })
    await chrome.setTheme(sc.theme)
    await chrome.navigate(pathToFileURL(sc.html).href)
    if (sc.mode === 'forced') {
      await chrome.evaluate(`(() => {
        const st = document.createElement('style'); st.id = 'rail-width-override';
        st.textContent = ${JSON.stringify(FORCED_WIDTH_CSS(sc.cardWidth))};
        document.head.appendChild(st); return true;
      })()`)
      await sleep(120)
    }
    await sleep(60)
    const geometry = await chrome.evaluate(GEO_JS)
    if (geometry.cards.length !== 7) throw new Error(`${sc.name}: expected 7 cards, got ${geometry.cards.length}`)
    if (geometry.prefersDark !== (sc.theme === 'dark')) throw new Error(`${sc.name}: prefers-color-scheme emulation mismatch`)
    if (geometry.viewport.scrollWidth > geometry.viewport.innerWidth) throw new Error(`${sc.name}: page horizontal overflow ${geometry.viewport.scrollWidth} > ${geometry.viewport.innerWidth}`)
    if (sc.mode === 'forced') {
      for (const card of geometry.cards) {
        if (Math.abs(card.rect.w - sc.cardWidth) > 0.6) throw new Error(`${sc.name}: ${card.id} width ${card.rect.w} != ${sc.cardWidth}`)
      }
    }
    for (const card of geometry.cards) {
      if (card.rect.x < -1 || card.rect.y < 0 || card.rect.y + card.rect.h > geometry.viewport.innerHeight + 1) {
        throw new Error(`${sc.name}: ${card.id} not fully in viewport (${JSON.stringify(card.rect)})`)
      }
    }
    writeFileSync(resolve(dir, 'geometry.json'), JSON.stringify({ scenario: sc, ...geometry }, null, 2) + '\n')
    writeFileSync(resolve(dir, 'with.png'), await chrome.screenshot())
    await chrome.evaluate(`(() => {
      const st = document.createElement('style'); st.id = 'rail-hidden';
      st.textContent = '.dshc-board-card::before { display: none !important; }';
      document.head.appendChild(st); return true;
    })()`)
    await sleep(60)
    writeFileSync(resolve(dir, 'without.png'), await chrome.screenshot())
    await chrome.evaluate(`document.getElementById('rail-hidden')?.remove()`)
    manifest.scenarios.push({
      name: sc.name, theme: sc.theme, density: sc.density, mode: sc.mode, cardWidth: sc.cardWidth ?? null,
      viewportWidth: sc.viewportWidth, viewportHeight: sc.viewportHeight,
      widths: geometry.cards.map(c => +c.rect.w.toFixed(2)),
      heights: geometry.cards.map(c => +c.rect.h.toFixed(2)),
    })
    console.log(`[${String(scenarioIndex).padStart(2, '0')}/${scenarios.length}] ${sc.name} cards=7`)
  }
  writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`capture-matrix: wrote ${manifest.scenarios.length} scenarios → ${outDir}`)
} finally {
  await chrome.close()
}
