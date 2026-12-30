#!/usr/bin/env node
/** 设计预览截图：真实组件 HTML → 隔离 Chrome（2x DPR 暗色）。用法：node capture.mjs [--only id1,id2] [--dsf 2] */
import { launchChrome } from './cdp.mjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
const dsfArg = args.includes('--dsf') ? Number(args[args.indexOf('--dsf') + 1]) : 2
const OUT = '/tmp/dshc-comment-design/out'
const manifest = JSON.parse(readFileSync(`${OUT}/manifest.json`, 'utf8')).filter(m => only === null || only.includes(m.id))
mkdirSync(`${OUT}/raw`, { recursive: true })
const geometry = {}
const c = await launchChrome({ windowSize: '1440,1000' })
try {
  for (const m of manifest) {
    const { width, height } = m.viewport
    await c.setTheme('dark')
    await c.setMetrics({ width, height, deviceScaleFactor: 1 })
    await c.navigate(m.html, { waitFor: m.archive ? '.dshc-archive-card' : '.dshc-board-card', theme: 'dark', width, height })
    await c.sleep(220)
    await c.setMetrics({ width, height, deviceScaleFactor: dsfArg })
    await c.sleep(120)
    // scroll / focus
    const scrollRes = await c.evaluate(`(() => {
      const mode = ${JSON.stringify(m.scroll ?? null)};
      const s = document.querySelector('.dshc-ct-scroll');
      if (s && mode) {
        if (mode === 'bottom' || mode === 'to-new') s.scrollTop = s.scrollHeight;
        else if (mode === 'top') s.scrollTop = 0;
        else if (mode === 'up-110') s.scrollTop = Math.max(0, s.scrollHeight - s.clientHeight - 110);
      }
      return s ? { top: s.scrollTop, h: s.scrollHeight, ch: s.clientHeight, cw: s.clientWidth, ow: s.offsetWidth } : null;
    })()`)
    if (m.focus) {
      await c.send('Emulation.setFocusEmulationEnabled', { enabled: true })
      await c.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(m.focus)}); if (el) el.focus({ preventScroll: true }); })()`)
      await c.sleep(60)
    }
    await c.sleep(160)
    const geo = await c.evaluate(`(() => {
      const q = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x*100)/100, y: Math.round(r.y*100)/100, w: Math.round(r.width*100)/100, h: Math.round(r.height*100)/100, bottom: Math.round(r.bottom*100)/100, right: Math.round(r.right*100)/100 }; };
      const cardSel = ${JSON.stringify(m.archive ? '.dshc-archive-card' : `.dshc-board-card[data-task-id="${m.targetId}"]`)};
      const card = document.querySelector(cardSel);
      const colBody = card?.closest('.dshc-board-column-body');
      const tray = card?.querySelector('.dshc-ct-head')?.closest('.dshc-board-comment');
      const clipped = colBody ? (card.getBoundingClientRect().bottom > colBody.getBoundingClientRect().bottom + 0.5) : null;
      return {
        viewport: { w: innerWidth, h: innerHeight, dsf: devicePixelRatio },
        card: q(cardSel), tray: tray ? q('.dshc-ct-head') : null,
        trayBox: tray ? (() => { const r = tray.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom } })() : null,
        colBody: colBody ? (() => { const r = colBody.getBoundingClientRect(); return { y: r.y, h: r.height, bottom: r.bottom } })() : null,
        clipped,
        head: q('.dshc-ct-head'), hint: q('.dshc-ct-hint'), history: q('.dshc-ct-history'), scroll: q('.dshc-ct-scroll'),
        scrollMetrics: (() => { const s = document.querySelector('.dshc-ct-scroll'); return s ? { top: s.scrollTop, h: s.scrollHeight, ch: s.clientHeight, cw: s.clientWidth, ow: s.offsetWidth } : null })(),
        compose: q('.dshc-ct-compose'), textarea: q('.dshc-board-comment-input'), actions: q('.dshc-ct-compose .dshc-board-comment-actions'),
        newPill: q('.dshc-ct-new'), more: q('.dshc-ct-more'),
        doc: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
        itemCount: document.querySelectorAll('.dshc-ct-thread').length,
        msgCount: document.querySelectorAll('.dshc-ct-msg').length,
        texts: [...document.querySelectorAll('.dshc-ct-text')].slice(0, 30).map(el => ({ h: el.getBoundingClientRect().height, lines: Math.round(el.getBoundingClientRect().height / 17), clamp: el.getAttribute('data-clamp') })),
      };
    })()`)
    geometry[m.id] = { ...geo, scrollRes }
    const boardShot = await c.screenshot({ clip: { x: 0, y: 0, width, height, scale: 1 } })
    writeFileSync(`${OUT}/raw/${m.id}-board.png`, boardShot)
    if (geo.card) {
      const pad = 14
      const x = Math.max(0, geo.card.x - pad)
      const y = Math.max(0, geo.card.y - pad)
      const cw = Math.min(width - x, geo.card.w + pad * 2)
      const ch = Math.min(height - y, geo.card.h + pad * 2)
      const cardShot = await c.screenshot({ clip: { x, y, width: cw, height: ch, scale: 1 } })
      writeFileSync(`${OUT}/raw/${m.id}-card.png`, cardShot)
    }
    console.log('shot', m.id, JSON.stringify({ card: geo.card && { y: geo.card.y, h: geo.card.h }, scroll: geo.scrollMetrics, clipped: geo.clipped }))
  }
  writeFileSync(`${OUT}/geometry.json`, JSON.stringify(geometry, null, 2))
} finally {
  await c.close()
}
