#!/usr/bin/env node
/**
 * v0.5.36 生产构建 before/after 几何 + 像素断言：
 *   ① 运行态时间：after 显示 Host 投影的 roundStartedAt（今日 HH:mm），before 是 createdAt；
 *      review 轮次窗口与其它状态旧语义不变；旧 Host 缺 roundStartedAt 回退 createdAt。
 *   ② 底部操作条：after 以 footer 内容盒为锚点（right:0, top:calc(50% + 4px)）、hover/focus
 *      接管右侧元数据并保持 footer 高度不变；before 是卡片 padding-box 锚点 right:7 bottom:4
 *      （对齐偏差、窄卡/待验收与时间重叠）。
 *
 * 矩阵：detailed + compact × before(v0.5.35) / after(v0.5.36) ×
 *       明/暗 × 1440(natural + 强制 252/220/196/164) + 1024(natural)。
 * 每场景各卡：rest → hover → focus 三态。另拍关键场景截图与 4x 放大图。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const tmp = process.env.DSH_COMMANDER_GEOMETRY_TMP ?? '/tmp/dsh-commander-footer-2026-12-29'
const outJson = resolve(root, 'evidence/geometry.json')
const shotsDir = resolve(root, 'shots')
mkdirSync(shotsDir, { recursive: true })
mkdirSync(resolve(root, 'evidence'), { recursive: true })
const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms))
const round = n => Math.round(n * 100) / 100

const DIMENSIONS = [
  { id: '1440-natural', viewport: 1440, width: null },
  { id: '1440-252', viewport: 1440, width: 252 },
  { id: '1440-220', viewport: 1440, width: 220 },
  { id: '1440-196', viewport: 1440, width: 196 },
  { id: '1440-164', viewport: 1440, width: 164 },
  { id: '1024-natural', viewport: 1024, width: null },
]
const THEMES = ['light', 'dark']
const DENSITIES = ['detailed', 'compact']
const LABELS = ['before', 'after']
const SHOT_CASES = new Set(['1440-natural', '1024-natural', '1440-164'])
const SHOT_THEMES = new Set(['dark', 'light'])

const AFTER_TIMES = {
  't-draft': '今日 10:15',
  't-queued': '今日 13:05',
  't-running': '今日 14:42',
  't-blocked': '今日 13:30',
  't-review': '今日 14:54 → 15:06 · 12m',
  't-review-pending': '今日 14:54 → 15:06 · 12m',
  't-legacy-running': '今日 11:37',
}
const BEFORE_TIMES = {
  't-draft': '今日 10:15',
  't-queued': '今日 11:20',
  't-running': '今日 09:15',
  't-blocked': '今日 11:20',
  't-review': '今日 14:54 → 15:06 · 12m',
  't-review-pending': '今日 14:54 → 15:06 · 12m',
  't-legacy-running': '今日 11:37',
}
const UNCHANGED_NON_ACTIVE = ['t-proposed', 't-done', 't-review-legacy']

function overlapArea(a, b) {
  if (!a || !b) return 0
  const w = Math.min(a.right, b.right) - Math.max(a.x, b.x)
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

function visibleOverlap(m) {
  if (!m.actions) return 0
  let total = 0
  for (const item of [m.when, m.roundMetric, m.cap]) {
    if (item && item.visible) total += overlapArea(m.actions, item)
  }
  return round(total)
}

function summarize(m) {
  const foot = m.foot
  const acts = m.actions
  let rightDelta = null
  let centerDelta = null
  if (foot && acts) {
    rightDelta = round(acts.right - foot.right)
    // footer 内容区中线：top + borderTop + paddingTop + (h - borderTop - paddingTop) / 2
    const contentCenter = foot.top + (m.footStyle.borderTopWidth + m.footStyle.paddingTop) + (foot.h - m.footStyle.borderTopWidth - m.footStyle.paddingTop) / 2
    centerDelta = round((acts.top + acts.bottom) / 2 - contentCenter)
  }
  let buttonsInside = true
  let buttonOverlapArea = 0
  for (let i = 0; i < m.buttons.length; i += 1) {
    const b = m.buttons[i]
    if (b.box.left < m.card.left - 0.75 || b.box.right > m.card.right + 0.75 || b.box.top < m.card.top - 0.75 || b.box.bottom > m.card.bottom + 0.75) buttonsInside = false
    for (let j = i + 1; j < m.buttons.length; j += 1) buttonOverlapArea += overlapArea(b.box, m.buttons[j].box)
  }
  return {
    id: m.id, status: m.status, density: m.density,
    card: m.card, foot: foot, contentWidth: m.contentWidth,
    cardH: m.card.h, footH: foot ? foot.h : null,
    actionsW: acts ? acts.w : null, actionsH: acts ? acts.h : null,
    rightDelta, centerDelta,
    actionsOpacity: m.actionsStyle?.opacity ?? null,
    actionsPointerEvents: m.actionsStyle?.pointerEvents ?? null,
    actionsInFoot: m.actionsInFoot,
    hover: m.state.hover, focusWithin: m.state.focusWithin,
    whenVisible: m.when?.visible ?? null, whenText: m.when?.text ?? null,
    roundVisible: m.roundMetric?.visible ?? null, capVisible: m.cap?.visible ?? null,
    floatingVisible: m.floating?.visible ?? null,
    buttons: m.buttons.map(b => ({ action: b.action, w: b.box.w, h: b.box.h, visible: b.visible })),
    buttonsInside, buttonOverlapArea: round(buttonOverlapArea),
    visibleOverlap: visibleOverlap(m),
    outsideCount: m.outsideCount,
    overflowX: m.scrollW > m.clientW + 1,
    footOverflowX: m.footScrollW !== null ? m.footScrollW > m.footClientW + 1 : false,
  }
}

const MEASURE_FN = `(function (card) {
  const r2 = n => Math.round(n * 100) / 100
  const box = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: r2(b.x), y: r2(b.y), w: r2(b.width), h: r2(b.height), top: r2(b.top), left: r2(b.left), right: r2(b.right), bottom: r2(b.bottom) } }
  const vis = e => {
    if (!e) return false
    const r = e.getBoundingClientRect()
    if (r.width === 0 && r.height === 0) return false
    for (let n = e; n; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) <= 0.01) return false
      if (n === card) break
    }
    return true
  }
  const cs = e => getComputedStyle(e)
  const cr = card.getBoundingClientRect()
  const csCard = cs(card)
  const foot = card.querySelector('.dshc-board-card-foot')
  const actions = card.querySelector('.dshc-board-card-actions')
  const when = card.querySelector('.dshc-board-card-when')
  const roundMetric = card.querySelector('.dshc-round-metric')
  const cap = card.querySelector('.dshc-board-card-cap')
  const floating = card.querySelector('.dshc-board-card-density-toggle')
  const buttons = actions ? [...actions.querySelectorAll('.dshc-board-card-icon')].map(b => ({ action: b.dataset.action ?? '', box: box(b), visible: vis(b) })) : []
  const contentWidth = card.clientWidth - parseFloat(csCard.paddingLeft) - parseFloat(csCard.paddingRight)
  const outside = []
  for (const el of card.querySelectorAll('*')) {
    if (!vis(el)) continue
    const b = el.getBoundingClientRect()
    if (b.width === 0 && b.height === 0) continue
    if (b.left < cr.left - 1 || b.right > cr.right + 1 || b.top < cr.top - 1 || b.bottom > cr.bottom + 1) {
      outside.push({ cls: typeof el.className === 'string' ? el.className : '', ...box(el) })
      if (outside.length >= 6) break
    }
  }
  const footCS = foot ? cs(foot) : null
  return {
    id: card.dataset.taskId, status: card.dataset.status, density: card.dataset.density,
    state: { hover: card.matches(':hover'), focusWithin: card.matches(':focus-within'), focusVisible: card.matches(':focus-visible') },
    card: { ...box(card), scrollW: card.scrollWidth, clientW: card.clientWidth },
    cardStyle: { overflow: csCard.overflow, clipPath: csCard.clipPath },
    foot: box(foot),
    footStyle: foot ? { position: footCS.position, top: footCS.top, paddingTop: parseFloat(footCS.paddingTop) || 0, paddingBottom: parseFloat(footCS.paddingBottom) || 0, borderTopWidth: parseFloat(footCS.borderTopWidth) || 0, lineHeight: footCS.lineHeight, overflow: footCS.overflow, clipPath: footCS.clipPath, transform: footCS.transform } : null,
    contentWidth: r2(contentWidth),
    actions: box(actions),
    actionsStyle: actions ? { opacity: cs(actions).opacity, pointerEvents: cs(actions).pointerEvents, position: cs(actions).position, right: cs(actions).right, top: cs(actions).top, transform: cs(actions).transform, zIndex: cs(actions).zIndex } : null,
    actionsInFoot: actions !== null && foot !== null && actions.closest('.dshc-board-card-foot') === foot,
    when: when ? { ...box(when), text: (when.textContent ?? '').replace(/\\s+/g, ' ').trim(), visible: vis(when) } : null,
    roundMetric: roundMetric ? { ...box(roundMetric), text: (roundMetric.textContent ?? '').trim(), visible: vis(roundMetric) } : null,
    cap: cap ? { ...box(cap), text: (cap.textContent ?? '').trim(), visible: vis(cap) } : null,
    floating: floating ? { ...box(floating), visible: vis(floating) } : null,
    buttons,
    scrollW: card.scrollWidth, clientW: card.clientWidth, scrollH: card.scrollHeight, clientH: card.clientHeight,
    footScrollW: foot ? foot.scrollWidth : null, footClientW: foot ? foot.clientWidth : null,
    outsideCount: outside.length, outside,
  }
})`

const measureAll = `(() => {
  const fn = ${MEASURE_FN};
  return {
    viewport: { innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
    cards: [...document.querySelectorAll('.dshc-board-card')].map(card => fn(card)),
  };
})()`
const measureOne = id => `(() => {
  const fn = ${MEASURE_FN};
  const card = document.querySelector('.dshc-board-card[data-task-id="' + ${JSON.stringify(id)} + '"]');
  return card ? fn(card) : null;
})()`

const chrome = await launchChrome({ port: 9836 })
const report = {
  at: new Date().toISOString(),
  chrome: chrome.version,
  matrix: { dimensions: DIMENSIONS.map(d => d.id), themes: THEMES, densities: DENSITIES, labels: LABELS, states: ['rest', 'hover', 'focus'] },
  checks: { pass: 0, fail: 0 },
  failures: [],
  cases: {},
  beforeTimes: null,
  summary: {},
}
function record(caseId, name, ok, detail = '') {
  report.checks[ok ? 'pass' : 'fail'] += 1
  if (!ok) {
    if (report.failures.length < 150) report.failures.push({ case: caseId, check: name, detail })
    return false
  }
  return true
}

const timeLabels = { before: {}, after: {} }
const restByCase = {}

try {
  for (const label of LABELS) {
    for (const density of DENSITIES) {
      const html = resolve(tmp, `${label}-${density}.html`)
      for (const dim of DIMENSIONS) {
        for (const theme of THEMES) {
          const caseId = `${label}-${density}-${dim.id}-${theme}`
          const width = dim.width
          const baseHeight = dim.viewport === 1440 ? 1900 : 2300
          await chrome.setMetrics({ width: dim.viewport, height: baseHeight, deviceScaleFactor: 1 })
          await chrome.setTheme(theme)
          await chrome.navigate(pathToFileURL(html).href)
          if (width !== null) {
            await chrome.evaluate(`(() => { const st = document.createElement('style'); st.id = 'forced-width'; st.textContent = ${JSON.stringify(FORCED_WIDTH_CSS(width))}; document.head.appendChild(st); return true })()`)
          }
          // 确定性几何：禁用过渡/动画（布局不变），避免等待 opacity 过渡。
          await chrome.evaluate(`(() => { const st = document.createElement('style'); st.id='dshc-geom-no-anim'; st.textContent='*,*::before,*::after{transition:none !important;animation:none !important}'; document.head.appendChild(st); return true })()`)
          await sleep(60)
          const scrollH = await chrome.evaluate('document.documentElement.scrollHeight')
          if (scrollH > baseHeight) await chrome.setMetrics({ width: dim.viewport, height: scrollH + 20, deviceScaleFactor: 1 })
          await sleep(40)
          await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
          await sleep(20)
          await chrome.evaluate('document.activeElement && document.activeElement.blur ? document.activeElement.blur() : true')

          const restRaw = await chrome.evaluate(measureAll)
          const ids = restRaw.cards.map(c => c.id)
          const rest = Object.fromEntries(restRaw.cards.map(c => [c.id, summarize(c)]))
          restByCase[caseId] = rest
          if (label === 'before' || label === 'after') {
            for (const c of restRaw.cards) {
              if (c.when?.text) timeLabels[label][c.id] = c.when.text
            }
          }
          const caseData = { label, density, dim: dim.id, viewport: dim.viewport, forcedWidth: width, theme, rest, hover: {}, focus: {}, checks: { pass: 0, fail: 0 } }
          const beforeCheckCount = report.checks.pass + report.checks.fail
          const beforeFailCount = report.checks.fail
          const rec = (name, ok, detail = '') => record(caseId, name, ok, detail)

          // ---------- rest assertions (after, detailed) ----------
          if (label === 'after' && density === 'detailed') {
            rec('9/10 cards rendered (10)', restRaw.cards.length === 10, `got ${restRaw.cards.length}`)
            rec('page no horizontal overflow', restRaw.viewport.scrollWidth <= restRaw.viewport.innerWidth + 1, `${restRaw.viewport.scrollWidth} vs ${restRaw.viewport.innerWidth}`)
            for (const c of restRaw.cards) {
              const s = rest[c.id]
              rec(`${c.id} rest actions inside footer`, c.actionsInFoot === true)
              rec(`${c.id} rest footer content box aligns to card padding`, Math.abs(c.foot.left - (c.card.left + 13)) <= 0.75 && Math.abs(c.foot.right - (c.card.right - 13)) <= 0.75,
                `foot=${JSON.stringify(c.foot)} card=${JSON.stringify(c.card)}`)
              rec(`${c.id} rest actions hidden`, c.actionsStyle?.opacity === '0' && c.actionsStyle?.pointerEvents === 'none', `${c.actionsStyle?.opacity} ${c.actionsStyle?.pointerEvents}`)
              rec(`${c.id} rest when visible`, c.when?.visible === true)
              if (AFTER_TIMES[c.id] !== undefined) rec(`${c.id} rest time = ${AFTER_TIMES[c.id]}`, c.when?.text === AFTER_TIMES[c.id], `${c.when?.text}`)
              if (UNCHANGED_NON_ACTIVE.includes(c.id)) rec(`${c.id} rest time unchanged from before`, c.when?.text === timeLabels.before[c.id], `${c.when?.text} vs ${timeLabels.before[c.id]}`)
              rec(`${c.id} rest no card overflow`, s.overflowX === false, `scrollW=${c.scrollW} clientW=${c.clientW}`)
            }
          }
          if (label === 'before' && density === 'detailed') {
            for (const id of Object.keys(BEFORE_TIMES)) {
              rec(`before baseline ${id} shows old time`, restRaw.cards.find(c => c.id === id)?.when?.text === BEFORE_TIMES[id], restRaw.cards.find(c => c.id === id)?.when?.text)
            }
          }

          // ---------- hover + focus per card ----------
          for (const id of ids) {
            const pos = await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id=${JSON.stringify(id)}]'); const r=c.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + Math.min(18, r.height/2) } })()`)
            await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y })
            await sleep(20)
            const hr = await chrome.evaluate(measureOne(id))
            const hs = summarize(hr)
            caseData.hover[id] = hs
            if (label === 'after' && density === 'detailed') {
              rec(`${id} hover matched :hover`, hr.state.hover === true)
              rec(`${id} hover actions visible`, parseFloat(hr.actionsStyle?.opacity ?? '0') >= 0.99 && hr.actionsStyle?.pointerEvents === 'auto', `${hr.actionsStyle?.opacity}/${hr.actionsStyle?.pointerEvents}`)
              rec(`${id} hover actions right = footer right`, Math.abs(hs.rightDelta) <= 0.75, `${hs.rightDelta}`)
              rec(`${id} hover actions center = footer content center`, Math.abs(hs.centerDelta) <= 0.75, `${hs.centerDelta}`)
              rec(`${id} hover actions inside footer content box`, hr.actions.left >= hr.foot.left - 0.75 && hr.actions.right <= hr.foot.right + 0.75, `${JSON.stringify(hr.actions)} vs ${JSON.stringify(hr.foot)}`)
              rec(`${id} hover no visible overlap (time/round/cap)`, hs.visibleOverlap === 0, `${hs.visibleOverlap}`)
              const expectTimeVisible = hr.status === 'review' ? hr.contentWidth > 340 : hr.contentWidth > 200
              rec(`${id} hover time visibility threshold (${expectTimeVisible ? 'keep' : 'fade'})`, (hr.when?.visible === true) === expectTimeVisible, `contentW=${hr.contentWidth} visible=${hr.when?.visible}`)
              rec(`${id} hover round metric faded`, hr.roundMetric === null || hr.roundMetric.visible === false, `${hr.roundMetric?.visible}`)
              rec(`${id} hover capability faded`, hr.cap === null || hr.cap.visible === false, `${hr.cap?.visible}`)
              rec(`${id} hover height stable (card/foot)`, Math.abs(hs.cardH - rest[id].cardH) <= 0.5 && Math.abs(hs.footH - rest[id].footH) <= 0.5, `card ${rest[id].cardH}->${hs.cardH} foot ${rest[id].footH}->${hs.footH}`)
              rec(`${id} hover no overflow (card/foot)`, hs.overflowX === false && hs.footOverflowX === false, `card=${hs.overflowX} foot=${hs.footOverflowX}`)
              rec(`${id} hover no child outside card`, hs.outsideCount === 0, `${hs.outsideCount}`)
              const expectedBtn = hr.contentWidth <= 165 ? 18 : hr.contentWidth <= 185 ? 20 : 22
              const expectedBtnH = hr.contentWidth <= 165 ? 18 : 20
              rec(`${id} hover buttons size ${expectedBtn}x${expectedBtnH}px`, hr.buttons.length > 0 && hr.buttons.every(b => Math.abs(b.box.w - expectedBtn) <= 0.5 && Math.abs(b.box.h - expectedBtnH) <= 0.5), hr.buttons.map(b => `${b.box.w}x${b.box.h}`).join(','))
              rec(`${id} hover buttons inside card`, hs.buttonsInside === true, '')
              rec(`${id} hover buttons do not overlap each other`, hs.buttonOverlapArea === 0, `${hs.buttonOverlapArea}`)
            }
            if (label === 'before' && density === 'detailed') {
              rec(`before ${id} actions NOT inside footer (old DOM)`, hr.actionsInFoot === false)
            }

            // focus: move mouse away, focus the article (tabindex=0) -> :focus-within reveals actions.
            await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
            await sleep(15)
            await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id=${JSON.stringify(id)}]'); c.focus(); return document.activeElement===c })()`)
            await sleep(20)
            const fr = await chrome.evaluate(measureOne(id))
            const fs = summarize(fr)
            caseData.focus[id] = fs
            if (label === 'after' && density === 'detailed') {
              rec(`${id} focus-within applied`, fr.state.focusWithin === true)
              rec(`${id} focus actions visible`, parseFloat(fr.actionsStyle?.opacity ?? '0') >= 0.99 && fr.actionsStyle?.pointerEvents === 'auto', `${fr.actionsStyle?.opacity}/${fr.actionsStyle?.pointerEvents}`)
              rec(`${id} focus actions right = footer right`, Math.abs(fs.rightDelta) <= 0.75, `${fs.rightDelta}`)
              rec(`${id} focus actions center = footer content center`, Math.abs(fs.centerDelta) <= 0.75, `${fs.centerDelta}`)
              rec(`${id} focus actions inside footer content box`, fr.actions.left >= fr.foot.left - 0.75 && fr.actions.right <= fr.foot.right + 0.75, '')
              rec(`${id} focus no visible overlap (time/round/cap)`, fs.visibleOverlap === 0, `${fs.visibleOverlap}`)
              const expectTimeVisible = fr.status === 'review' ? fr.contentWidth > 340 : fr.contentWidth > 200
              rec(`${id} focus time visibility threshold`, (fr.when?.visible === true) === expectTimeVisible, `contentW=${fr.contentWidth} visible=${fr.when?.visible}`)
              rec(`${id} focus round metric faded`, fr.roundMetric === null || fr.roundMetric.visible === false, `${fr.roundMetric?.visible}`)
              rec(`${id} focus capability faded`, fr.cap === null || fr.cap.visible === false, `${fr.cap?.visible}`)
              rec(`${id} focus height stable (card/foot)`, Math.abs(fs.cardH - rest[id].cardH) <= 0.5 && Math.abs(fs.footH - rest[id].footH) <= 0.5, `card ${rest[id].cardH}->${fs.cardH} foot ${rest[id].footH}->${fs.footH}`)
              rec(`${id} focus no overflow (card/foot)`, fs.overflowX === false && fs.footOverflowX === false, '')
              rec(`${id} focus no child outside card`, fs.outsideCount === 0, `${fs.outsideCount}`)
              rec(`${id} focus buttons inside card`, fs.buttonsInside === true, '')
              rec(`${id} focus buttons do not overlap each other`, fs.buttonOverlapArea === 0, `${fs.buttonOverlapArea}`)
            }
            await chrome.evaluate('document.activeElement && document.activeElement.blur ? document.activeElement.blur() : true')
          }

          // ---------- compact density assertions (after) ----------
          if (density === 'compact') {
            if (label === 'after') {
              rec('compact: 10 cards rendered', restRaw.cards.length === 10, `got ${restRaw.cards.length}`)
              rec('compact: no page horizontal overflow', restRaw.viewport.scrollWidth <= restRaw.viewport.innerWidth + 1)
              for (const id of ids) {
                const c = restRaw.cards.find(x => x.id === id)
                rec(`compact ${id}: no detailed footer/actions overlay`, c.actions === null && c.foot === null)
                rec(`compact ${id}: floating density toggle exists & hidden at rest`, c.floating !== null && c.floating.visible === false, `${c.floating?.visible}`)
                rec(`compact ${id}: no overflow`, c.scrollW <= c.clientW + 1, `${c.scrollW}/${c.clientW}`)
                const h = caseData.hover[id]
                rec(`compact ${id}: hover floating toggle visible`, h.floatingVisible === true, `${h.floatingVisible}`)
                rec(`compact ${id}: hover height stable`, Math.abs(h.cardH - c.card.h) <= 0.5, `${c.card.h}->${h.cardH}`)
                rec(`compact ${id}: hover no outside/overflow`, h.outsideCount === 0 && h.overflowX === false, `${h.outsideCount}/${h.overflowX}`)
                const f = caseData.focus[id]
                rec(`compact ${id}: focus-within floating toggle visible`, f.floatingVisible === true, `${f.floatingVisible}`)
                rec(`compact ${id}: focus no outside/overflow`, f.outsideCount === 0 && f.overflowX === false, `${f.outsideCount}/${f.overflowX}`)
              }
            }
          }

          // ---------- screenshots (detailed only) ----------
          const zoom = {}
          if (density === 'detailed' && SHOT_CASES.has(dim.id) && SHOT_THEMES.has(theme)) {
            await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
            await chrome.evaluate('document.activeElement && document.activeElement.blur ? document.activeElement.blur() : true')
            await sleep(20)
            const caseName = `${dim.id}-${theme}`
            writeFileSync(resolve(shotsDir, `${label}-${caseName}-rest.png`), await chrome.screenshot())
            const hoverAndShoot = async (id, suffix) => {
              const p = await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id=${JSON.stringify(id)}]'); const r=c.getBoundingClientRect(); return { x:r.left+r.width/2, y:r.top+Math.min(18,r.height/2) } })()`)
              await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y })
              await sleep(25)
              const mm = await chrome.evaluate(measureOne(id))
              writeFileSync(resolve(shotsDir, `${label}-${caseName}-hover-${suffix}.png`), await chrome.screenshot())
              const fb = mm.foot
              const cb = mm.card
              const clip = {
                x: Math.max(0, Math.round(cb.x - 4)),
                y: Math.max(0, Math.round(fb.top - 6)),
                width: Math.round(cb.w + 8),
                height: Math.round(Math.min(70, cb.bottom - fb.top + 12)),
                scale: 4,
              }
              writeFileSync(resolve(shotsDir, `${label}-${caseName}-zoom-${suffix}.png`), await chrome.screenshot({ clip }))
              zoom[suffix] = {
                file: `shots/${label}-${caseName}-zoom-${suffix}.png`,
                clip,
                card: { x: cb.x, y: cb.y, w: cb.w, h: cb.h },
                foot: mm.foot,
                actions: mm.actions,
                when: mm.when,
              }
              // For pixel-diff assertions: same clip with action layer suppressed.
              await chrome.evaluate(`(() => { const st=document.createElement('style'); st.id='dshc-hide-actions'; st.textContent='.dshc-board-card-actions{opacity:0 !important}'; document.head.appendChild(st); return true })()`)
              await sleep(15)
              writeFileSync(resolve(shotsDir, `${label}-${caseName}-zoom-${suffix}-noaction.png`), await chrome.screenshot({ clip }))
              await chrome.evaluate(`document.getElementById('dshc-hide-actions')?.remove()`)
              // Pixel-probe: paint the action box magenta so its exact border box can be measured
              // from screenshot pixels (glyph ink has different insets per icon).
              await chrome.evaluate(`(() => { const st=document.createElement('style'); st.id='dshc-paint-actions'; st.textContent='.dshc-board-card-actions{background:rgb(255,0,255) !important}'; document.head.appendChild(st); return true })()`)
              await sleep(15)
              writeFileSync(resolve(shotsDir, `${label}-${caseName}-zoom-${suffix}-paint.png`), await chrome.screenshot({ clip }))
              await chrome.evaluate(`document.getElementById('dshc-paint-actions')?.remove()`)
            }
            await hoverAndShoot('t-running', 'running')
            await hoverAndShoot('t-review-pending', 'review-pending')
            // reset pointer for next case
            await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
            await sleep(15)
          }
          if (Object.keys(zoom).length > 0) caseData.zoom = zoom

          {
            const added = report.checks.pass + report.checks.fail - beforeCheckCount
            const failed = report.checks.fail - beforeFailCount
            caseData.checks = { total: added, pass: added - failed, fail: failed }
          }
          report.cases[caseId] = caseData
          console.log(`${caseId}: ${JSON.stringify(caseData.checks)}`)
        }
      }
    }
  }

  // ---------- cross-label summary: before vs after ----------
  let beforeOverlap = 0, beforeOverlapCards = 0, beforeOffsetRight = 0, beforeOffsetCenter = 0, beforeBadAlign = 0, beforeActionsNotInFoot = 0
  let afterOverlap = 0, afterMaxRight = 0, afterMaxCenter = 0, afterHeightShift = 0, afterOutside = 0
  for (const [caseId, data] of Object.entries(report.cases)) {
    if (data.density !== 'detailed') continue
    for (const state of ['hover', 'focus']) {
      for (const s of Object.values(data[state])) {
        if (data.label === 'before') {
          if (s.visibleOverlap > 1) { beforeOverlap += s.visibleOverlap; beforeOverlapCards += 1 }
          if (s.rightDelta !== null) { beforeOffsetRight = Math.max(beforeOffsetRight, Math.abs(s.rightDelta)) }
          if (s.centerDelta !== null) { beforeOffsetCenter = Math.max(beforeOffsetCenter, Math.abs(s.centerDelta)) }
          if (Math.abs(s.rightDelta) > 0.75 || Math.abs(s.centerDelta) > 0.75) beforeBadAlign += 1
          if (!s.actionsInFoot) beforeActionsNotInFoot += 1
        } else {
          if (s.visibleOverlap > 1) afterOverlap += s.visibleOverlap
          afterMaxRight = Math.max(afterMaxRight, Math.abs(s.rightDelta ?? 0))
          afterMaxCenter = Math.max(afterMaxCenter, Math.abs(s.centerDelta ?? 0))
          const rest = data.rest[s.id]
          afterHeightShift = Math.max(afterHeightShift, Math.abs(s.cardH - rest.cardH), Math.abs(s.footH - rest.footH))
          afterOutside += s.outsideCount
        }
      }
    }
  }
  report.summary = {
    before: { overlapAreaSum: round(beforeOverlap), cardsWithVisibleOverlap: beforeOverlapCards, maxRightDelta: round(beforeOffsetRight), maxCenterDelta: round(beforeOffsetCenter), misalignedStates: beforeBadAlign, actionsNotInFooterStates: beforeActionsNotInFoot },
    after: { overlapAreaSum: round(afterOverlap), maxRightDelta: round(afterMaxRight), maxCenterDelta: round(afterMaxCenter), heightShiftMax: round(afterHeightShift), outsideChildrenTotal: afterOutside },
    timeBeforeAfter: {},
  }
  for (const id of Object.keys(AFTER_TIMES)) {
    report.summary.timeBeforeAfter[id] = { before: timeLabels.before[id], after: timeLabels.after[id] }
  }
  // before/after rest layout equality (scenario-by-scenario) — width/height unchanged for all cards.
  let layoutDeltas = 0
  for (const [caseId, rest] of Object.entries(restByCase)) {
    if (!caseId.startsWith('after-')) continue
    const beforeCase = caseId.replace(/^after-/, 'before-')
    const b = restByCase[beforeCase]
    if (!b) continue
    for (const id of Object.keys(rest)) {
      if (!b[id]) continue
      if (Math.abs(rest[id].cardH - b[id].cardH) > 0.75 || Math.abs(rest[id].card.w - b[id].card.w) > 0.75) layoutDeltas += 1
    }
  }
  report.summary.restLayoutDeltas = layoutDeltas

  writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n')
  console.log(`geometry: ${report.checks.pass}/${report.checks.pass + report.checks.fail} checks passed across ${Object.keys(report.cases).length} cases → ${outJson}`)
  console.log(JSON.stringify(report.summary, null, 2))
  if (report.checks.fail > 0) {
    console.log('FAILURES:')
    for (const f of report.failures.slice(0, 60)) console.log(' -', JSON.stringify(f))
    process.exitCode = 1
  }
} finally {
  await chrome.close()
}
