#!/usr/bin/env node
/**
 * 生成「卡宽 164 / 208 / 169 / 252」的紧凑与详细宽度带（after 原型，暗色，1440 页面内）。
 * 说明：169 = 1024 宽 / 5 列的实测卡宽；164 = 列最小宽 180 下；208 与 252 覆盖容器查询边界。
 */
import { launchChrome } from './cdp.mjs'
import { writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const raw = join(root, 'evidence/raw')

const RESTRUCTURE = `(() => {
  const board = document.querySelector('.dshc-board');
  const wrap = document.querySelector('.dshc-board-columns');
  const running = document.querySelector('.dshc-board-column[data-column="running"]');
  if (!board || !wrap || !running) return { error: 'missing nodes' };
  for (const ch of [...board.children]) if (!ch.contains(wrap) && ch.tagName !== 'STYLE') ch.style.display = 'none';
  const colWrap = wrap.parentElement;
  if (colWrap) colWrap.style.cssText += '; flex:none !important; height:auto !important; min-height:0 !important; display:block !important;';
  document.querySelector('.dshc-board-deps-layer, .dshc-deps-layer')?.remove();
  for (const svg of wrap.querySelectorAll(':scope > svg')) svg.remove();
  board.style.cssText += '; height:auto !important; min-height:0 !important; padding-top:0 !important; background:transparent;';
  wrap.style.cssText = 'display:block !important; flex:none !important; overflow:visible !important; padding:0 !important; height:auto !important;';
  const old = running.cloneNode(true);
  const inner = document.createElement('div');
  inner.id = 'widths-strip';
  inner.style.cssText = 'display:flex; gap:14px; align-items:flex-start; padding:14px 20px 18px; background:var(--dsw-alias-bg-base, #1b1e23); width:fit-content;';
  wrap.innerHTML = '';
  for (const w of [164, 208, 169, 252]) {
    const item = document.createElement('div');
    item.style.cssText = 'display:flex; flex-direction:column; gap:8px; flex:none;';
    const cap = document.createElement('div');
    cap.textContent = '卡宽 ' + w + 'px';
    cap.style.cssText = 'font:600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing:.02em; color:var(--dsw-alias-label-tertiary, #8ea0b5); padding-left:2px;';
    const col = old.cloneNode(true);
    col.style.cssText += '; flex:none; width:' + (w + 18) + 'px; height:auto; min-height:0;';
    col.querySelectorAll('.dshc-board-resizer').forEach(e => e.remove());
    item.append(cap, col);
    inner.append(item);
  }
  wrap.append(inner);
  return { ok: true };
})()`

const c = await launchChrome()
try {
  for (const [page, outName] of [
    ['afterCompact', 'widths-compact-after-dark.png'],
    ['afterDetailed', 'widths-detailed-after-dark.png'],
  ]) {
    await c.navigate(join(root, `evidence/${page.replace(/([A-Z])/g, '-$1').toLowerCase()}.html`), { waitFor: '.dshc-board-card', theme: 'dark', width: 1440, height: 900 })
    await c.sleep(250)
    const r = await c.evaluate(RESTRUCTURE)
    if (r?.error) throw new Error(r.error)
    await c.sleep(350)
    const rect = await c.evaluate(`(() => { const r = document.querySelector('#widths-strip').getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height } })()`)
    const shot = await c.screenshot({ clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 }, captureBeyondViewport: true })
    writeFileSync(join(raw, outName), shot)
    console.log(outName, rect)
  }
} finally {
  await c.close()
}
