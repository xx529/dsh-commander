#!/usr/bin/env node
/** v0.5.36：continue composer 打开（data-continue-open='true'）时操作条仍锚在 footer 内（不压 composer）。
 *  静态 fixture 无法点开 React composer，这里只对 after 生产构建 HTML 加该 data 属性验证 CSS 路径：
 *  actions 可见、右/中线对齐、时间/轮次/能力淡出、高度不变、无溢出。 */
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'
const here = dirname(fileURLToPath(import.meta.url)); const root = resolve(here, '..')
const html = process.env.DSH_COMMANDER_AFTER_HTML ?? '/tmp/dsh-commander-footer-2026-12-29/after-detailed.html'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const chrome = await launchChrome({ port: 9837 })
const report = { at: new Date().toISOString(), html, cases: {}, checks: { pass: 0, fail: 0 }, failures: [] }
const rec = (name, ok, detail='') => { report.checks[ok?'pass':'fail'] += 1; if(!ok) report.failures.push({name,detail}); }
const measure = id => chrome.evaluate(`(()=>{
  const card=document.querySelector('.dshc-board-card[data-task-id="${id}"]'); const foot=card.querySelector('.dshc-board-card-foot'); const a=card.querySelector('.dshc-board-card-actions'); const when=card.querySelector('.dshc-board-card-when');
  const b=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,top:r.top}};
  const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect();if(!r.width&&!r.height)return false;for(let n=e;n;n=n.parentElement){const s=getComputedStyle(n);if(s.display==='none'||s.visibility==='hidden'||parseFloat(s.opacity)<=0.01)return false;if(n===card)break}return true};
  const fb=b(foot), ab=b(a), cb=b(card);
  return {card:cb,foot:fb,actions:ab,rightDelta:ab.right-fb.right,centerDelta:(ab.top+ab.bottom)/2-(fb.top+1+8+(fb.h-1-8)/2),opacity:getComputedStyle(a).opacity,pe:getComputedStyle(a).pointerEvents,timeVisible:vis(when),roundVisible:vis(card.querySelector('.dshc-round-metric')),capVisible:vis(card.querySelector('.dshc-board-card-cap')),buttons:[...a.querySelectorAll('.dshc-board-card-icon')].map(x=>b(x).w),scrollW:card.scrollWidth,clientW:card.clientWidth,inside:ab.x>=fb.x-0.75&&ab.right<=fb.right+0.75};
})()`)
try {
  await chrome.setMetrics({ width: 1440, height: 1900, deviceScaleFactor: 1 })
  await chrome.setTheme('dark')
  await chrome.navigate(pathToFileURL(html).href)
  await chrome.evaluate(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none !important;animation:none !important}';document.head.appendChild(st);return true})()`)
  for (const width of ['natural', 252, 220, 196, 164]) {
    await chrome.evaluate(`document.getElementById('fw')?.remove(); if (${width === 'natural' ? 0 : Number(width)}) { const st=document.createElement('style'); st.id='fw'; st.textContent=${JSON.stringify(FORCED_WIDTH_CSS(width === 'natural' ? 0 : width))}; document.head.appendChild(st); }`)
    await sleep(150)
    for (const id of ['t-review','t-review-pending','t-review-legacy']) {
      const key=`${width}-${id}`
      await chrome.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1})
      const rest=await measure(id)
      await chrome.evaluate(`document.querySelector('.dshc-board-card[data-task-id="${id}"]').setAttribute('data-continue-open','true')`)
      await sleep(30)
      const m=await measure(id)
      await chrome.evaluate(`document.querySelector('.dshc-board-card[data-task-id="${id}"]').removeAttribute('data-continue-open')`)
      await sleep(15)
      report.cases[key]={rest:rest.card.h, ...m}
      rec(`${key} actions visible`, m.opacity==='1' && m.pe==='auto', `${m.opacity}/${m.pe}`)
      rec(`${key} right aligned`, Math.abs(m.rightDelta)<=0.75, `${m.rightDelta}`)
      rec(`${key} center aligned`, Math.abs(m.centerDelta)<=0.75, `${m.centerDelta}`)
      rec(`${key} time faded`, m.timeVisible===false, `${m.timeVisible}`)
      rec(`${key} round/cap faded`, m.roundVisible===false && m.capVisible===false, `${m.roundVisible}/${m.capVisible}`)
      rec(`${key} height unchanged`, Math.abs(m.card.h-rest.card.h)<=0.5, `${rest.card.h}->${m.card.h}`)
      rec(`${key} inside footer`, m.inside===true, JSON.stringify(m.actions))
      rec(`${key} no overflow`, m.scrollW<=m.clientW+1, `${m.scrollW}/${m.clientW}`)
    }
  }
  writeFileSync(resolve(root,'evidence/continue-open.json'), JSON.stringify(report,null,2)+'\n')
  console.log(`continue-open: ${report.checks.pass}/${report.checks.pass+report.checks.fail} checks passed`)
  if(report.checks.fail) { console.log(report.failures.slice(0,20)); process.exitCode=1 }
} finally { await chrome.close() }
