#!/usr/bin/env node
/**
 * 交互/选择态验证：明/暗 ×（自然 1440、强制 220 窄卡）× 6 种状态：
 *   hover（真实鼠标移入）、focus（focus 模拟 + :focus-visible）、pending-dispatch（待确认环）、
 *   filter-match（需求/会话命中「选中」高亮）、anchor（依赖锚点抬升）、card-dim（被筛选暗淡）。
 * 每个状态保存 with/without 截图 + geometry.json（含状态标志与悬浮按钮可见性）。
 *
 * 用法：
 *   node capture-states.mjs --html <detailed.html> --out <dir> --label after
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
const outDir = resolve(arg('--out', '/tmp/rail-fix/states-after'))
const label = arg('--label', 'after')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const BASE_GEO = `(() => {
  const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
    const r = card.getBoundingClientRect();
    const cs = getComputedStyle(card);
    const ps = getComputedStyle(card, '::before');
    const actions = card.querySelector('.dshc-board-card-actions');
    const icons = [...card.querySelectorAll('.dshc-board-card-icon')];
    return {
      id: card.dataset.taskId, status: card.dataset.status, density: card.dataset.density, tone: card.dataset.workspaceTone ?? null,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height }, radius: parseFloat(cs.borderTopLeftRadius),
      borderColor: cs.borderLeftColor, background: cs.backgroundColor, overflow: cs.overflow, clipPath: cs.clipPath, maskImage: cs.maskImage,
      before: { display: ps.display, position: ps.position, inset: ps.inset, width: ps.width, height: ps.height, borderRadius: ps.borderRadius, clipPath: ps.clipPath, maskImage: ps.maskImage, background: ps.backgroundColor, pointerEvents: ps.pointerEvents },
      rail: ps.backgroundColor,
      attrs: { pendingDispatch: card.dataset.pendingDispatch ?? null, reqMatch: card.dataset.reqMatch ?? null, sessionMatch: card.dataset.sessionMatch ?? null, anchor: card.dataset.anchor ?? null, cardDim: card.dataset.cardDim ?? null },
      flags: { hovered: card.matches(':hover'), focusVisible: card.matches(':focus-visible'), focused: card.matches(':focus') },
      actions: {
        count: icons.length,
        opacity: actions === null ? null : getComputedStyle(actions).opacity,
        pointerEvents: actions === null ? null : getComputedStyle(actions).pointerEvents,
        rect: actions === null ? null : (() => { const b = actions.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })(),
      },
      text: (card.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      childOrder: [...card.children].map(el => el.tagName + '.' + (typeof el.className === 'string' ? el.className : '')),
      box: { clientWidth: card.clientWidth, scrollWidth: card.scrollWidth, clientHeight: card.clientHeight, scrollHeight: card.scrollHeight },
    };
  });
  return { cards, viewport: { innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, dpr: devicePixelRatio } };
})()`

const themes = ['dark', 'light']
const widths = [
  { mode: 'natural1440', width: 1440, height: 1900, cardWidth: null },
  { mode: 'forced220', width: 1440, height: 1900, cardWidth: 220 },
]
const states = ['hover', 'focus', 'pending-dispatch', 'filter-match', 'anchor', 'card-dim']
const target = 't-review'

mkdirSync(resolve(outDir, 'states'), { recursive: true })
const chrome = await launchChrome()
const manifest = { label, at: new Date().toISOString(), html, states: [] }
try {
  await chrome.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  for (const theme of themes) {
    for (const w of widths) {
      for (const state of states) {
        const name = `${state}-${w.mode}-${theme}`
        const dir = resolve(outDir, 'states', name)
        mkdirSync(dir, { recursive: true })
        await chrome.setMetrics({ width: w.width, height: w.height, deviceScaleFactor: 1 })
        await chrome.setTheme(theme)
        await chrome.navigate(pathToFileURL(html).href)
        if (w.cardWidth !== null) {
          await chrome.evaluate(`(() => { const st=document.createElement('style'); st.id='rail-width-override'; st.textContent=${JSON.stringify(FORCED_WIDTH_CSS(w.cardWidth))}; document.head.appendChild(st); return true; })()`)
          await sleep(100)
        }
        if (state === 'hover') {
          const rect = await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id="${target}"]'); const r=c.getBoundingClientRect(); return { x:r.x + r.width/2, y:r.y + r.height/2 }; })()`)
          await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y, button: 'none' })
          await sleep(350)
        } else if (state === 'focus') {
          await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id="${target}"]'); c.focus({ focusVisible: true }); return true; })()`)
          await sleep(320)
        } else {
          await chrome.evaluate(`(() => {
            for (let i = 1; i < 100000; i += 1) clearInterval(i); // 冻结 1s 计时器触发的 React 重渲染，保持手动模拟的状态属性
            const c = document.querySelector('.dshc-board-card[data-task-id="${target}"]');
            ${state === 'pending-dispatch' ? "c.dataset.pendingDispatch = 'true';" : ''}
            ${state === 'filter-match' ? "c.dataset.reqMatch = 'true'; c.dataset.sessionMatch = 'true';" : ''}
            ${state === 'anchor' ? "c.dataset.anchor = 'true';" : ''}
            ${state === 'card-dim' ? "c.dataset.cardDim = 'true';" : ''}
            return true;
          })()`)
          await sleep(320)
        }
        const geometry = await chrome.evaluate(BASE_GEO)
        const t = geometry.cards.find(c => c.id === target)
        let applied = false
        if (state === 'hover') applied = t.flags.hovered
        else if (state === 'focus') applied = t.flags.focusVisible
        else if (state === 'pending-dispatch') applied = t.attrs.pendingDispatch === 'true'
        else if (state === 'filter-match') applied = t.attrs.reqMatch === 'true' && t.attrs.sessionMatch === 'true'
        else if (state === 'anchor') applied = t.attrs.anchor === 'true'
        else if (state === 'card-dim') applied = t.attrs.cardDim === 'true'
        if (!applied) throw new Error(`state not applied: ${name}`)
        writeFileSync(resolve(dir, 'geometry.json'), JSON.stringify({ state, target, theme, widthMode: w.mode, ...geometry }, null, 2) + '\n')
        writeFileSync(resolve(dir, 'with.png'), await chrome.screenshot())
        await chrome.evaluate(`(() => { const st=document.createElement('style'); st.id='rail-hidden'; st.textContent='.dshc-board-card::before { display: none !important; }'; document.head.appendChild(st); return true; })()`)
        await sleep(60)
        writeFileSync(resolve(dir, 'without.png'), await chrome.screenshot())
        await chrome.evaluate(`document.getElementById('rail-hidden')?.remove()`)
        manifest.states.push({ name, theme, widthMode: w.mode, state, applied })
        console.log(`state ${name} applied=${String(applied)}`)
      }
    }
  }
  writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`capture-states: wrote ${manifest.states.length} states → ${outDir}`)
} finally {
  await chrome.close()
}
