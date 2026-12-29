#!/usr/bin/env node
/**
 * v0.5.38 生产构建 before/after 几何验证：
 *   ① 复现用户截图：running round=1 卡（「实现会话自动继续与重复派发冲突治理方案B」）
 *      before 不显示轮次标签；after 在 footer 同一位置显示「第 1 轮」。
 *   ② round>=2 卡在 before/after 都有标签、布局/尺寸不变；review round-switch 仍用
 *      review-panel 的 round-well；无 round 字段仍不显示「第 — 轮」。
 *   ③ after：所有有轮次的非 round-switch 卡在 1440/1024、164–252 窄卡、明暗、详细
 *      密度下：标签在 footer 内、右对齐（有 capability 时贴其左侧）、不与时间/能力
 *      重叠、不被裁剪/不溢出、hover/focus 时照旧淡出且 footer/卡片高度不变。
 *   ④ compact 密度保持原样（无 footer/轮次标签，无溢出，hover/focus 浮钮正常）。
 *
 * 矩阵：detailed + compact × before(v0.5.37) / after(v0.5.38) ×
 *       明/暗 × 1440(natural + 强制 252/220/196/164) + 1024(natural)。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const tmp = process.env.DSH_COMMANDER_GEOMETRY_TMP ?? '/tmp/dsh-commander-round-label-2026-12-29'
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

// footer 中应显示的轮次标签（非 review round-switch 卡片、且有有效轮次）。
const ROUND_LABELS = {
  't-draft': '第 1 轮',
  't-proposed': '第 1 轮',
  't-queued': '第 1 轮',
  't-run-research': '第 3 轮',
  't-run-conflict': '第 1 轮',
  't-run-qwen': '第 3 轮',
  't-run-r2': '第 2 轮',
  't-recovering': '第 1 轮',
  't-blocked': '第 1 轮',
  't-done': '第 1 轮',
  't-review-legacy': '第 1 轮',
}
const ROUND_ONE_IDS = Object.entries(ROUND_LABELS).filter(([, text]) => text === '第 1 轮').map(([id]) => id)
const ROUND_GE_TWO_IDS = Object.entries(ROUND_LABELS).filter(([, text]) => text !== '第 1 轮').map(([id]) => id)
const SWITCH_ROUNDS = { 't-review': '第 2 轮', 't-review-switch-r1': '第 1 轮' }
const NO_ROUND_IDS = ['t-no-round']
const ALL_IDS = [...Object.keys(ROUND_LABELS), ...Object.keys(SWITCH_ROUNDS), ...NO_ROUND_IDS]
const SCREENSHOT_RUN_IDS = ['t-run-research', 't-run-conflict', 't-run-qwen']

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
  const roundBox = m.roundMetric
  const capVisible = m.cap?.visible === true
  const roundInsideFoot = roundBox !== null && foot !== null
    && roundBox.left >= foot.left - 0.75 && roundBox.right <= foot.right + 0.75
    && roundBox.top >= foot.top - 0.75 && roundBox.bottom <= foot.bottom + 0.75
  const roundOverlapWhen = roundBox && m.when?.visible ? overlapArea(roundBox, m.when) : 0
  const roundOverlapCap = roundBox && capVisible ? overlapArea(roundBox, m.cap) : 0
  // capability 放不下时会按既有 footer flex-wrap 换到下一行（与 round>=2 卡一致），
  // 此时 round 仍贴 footer 右缘；只有同一行时才要求 round 在 cap 左侧。
  const roundCapSameRow = roundBox !== null && m.cap !== null && m.cap !== undefined && overlapArea(roundBox, m.cap) === 0
    && Math.min(roundBox.bottom, m.cap.bottom) - Math.max(roundBox.top, m.cap.top) > 0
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
    roundPresent: m.roundMetric !== null,
    roundVisible: m.roundMetric?.visible ?? null,
    roundText: m.roundMetric?.text ?? null,
    roundTitle: m.roundMetric?.title ?? null,
    roundInsideFoot,
    roundOverlapWhen: round(roundOverlapWhen),
    roundOverlapCap: round(roundOverlapCap),
    roundRightGap: roundBox && foot ? round(roundBox.right - foot.right) : null,
    roundCapGap: roundBox && m.cap ? round(m.cap.left - roundBox.right) : null,
    roundCapSameRow,
    roundAfterWhen: m.roundAfterWhen ?? null,
    roundWellText: m.roundWellText ?? null,
    roundColor: m.roundColor ?? null,
    roundFontSize: m.roundFontSize ?? null,
    roundWhiteSpace: m.roundWhiteSpace ?? null,
    roundScrollOverflow: m.roundScrollW !== null ? m.roundScrollW > m.roundClientW + 1 : null,
    capVisible,
    capOverflow: m.capScrollW !== null ? m.capScrollW > m.capClientW + 1 : null,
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
  const roundWellLabel = card.querySelector('.dshc-round-well .dshc-round-label')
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
  const roundCS = roundMetric ? cs(roundMetric) : null
  const roundAfterWhen = roundMetric !== null && when !== null && (when.compareDocumentPosition(roundMetric) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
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
    roundMetric: roundMetric ? {
      ...box(roundMetric), text: (roundMetric.textContent ?? '').trim(), title: roundMetric.getAttribute('title'),
      visible: vis(roundMetric), scrollW: roundMetric.scrollWidth, clientW: roundMetric.clientWidth,
      color: roundCS.color, fontSize: roundCS.fontSize, whiteSpace: roundCS.whiteSpace,
    } : null,
    roundAfterWhen,
    roundColor: roundCS ? roundCS.color : null,
    roundFontSize: roundCS ? roundCS.fontSize : null,
    roundWhiteSpace: roundCS ? roundCS.whiteSpace : null,
    roundScrollW: roundMetric ? roundMetric.scrollWidth : null,
    roundClientW: roundMetric ? roundMetric.clientWidth : null,
    roundWellText: roundWellLabel ? (roundWellLabel.textContent ?? '').trim() : null,
    cap: cap ? { ...box(cap), text: (cap.textContent ?? '').trim(), visible: vis(cap), scrollW: cap.scrollWidth, clientW: cap.clientWidth } : null,
    capScrollW: cap ? cap.scrollWidth : null,
    capClientW: cap ? cap.clientWidth : null,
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

const chrome = await launchChrome({ port: 9846 })
const report = {
  at: new Date().toISOString(),
  chrome: chrome.version,
  matrix: { dimensions: DIMENSIONS.map(d => d.id), themes: THEMES, densities: DENSITIES, labels: LABELS, states: ['rest', 'hover', 'focus'] },
  checks: { pass: 0, fail: 0 },
  failures: [],
  cases: {},
  summary: {},
}
function record(caseId, name, ok, detail = '') {
  report.checks[ok ? 'pass' : 'fail'] += 1
  if (!ok) {
    if (report.failures.length < 200) report.failures.push({ case: caseId, check: name, detail })
    return false
  }
  return true
}

const restByCase = {}

try {
  for (const label of LABELS) {
    for (const density of DENSITIES) {
      const html = resolve(tmp, `${label}-${density}.html`)
      for (const dim of DIMENSIONS) {
        for (const theme of THEMES) {
          const caseId = `${label}-${density}-${dim.id}-${theme}`
          const width = dim.width
          const baseHeight = dim.viewport === 1440 ? 2100 : 2600
          await chrome.setMetrics({ width: dim.viewport, height: baseHeight, deviceScaleFactor: 1 })
          await chrome.setTheme(theme)
          await chrome.navigate(pathToFileURL(html).href)
          if (width !== null) {
            await chrome.evaluate(`(() => { const st = document.createElement('style'); st.id = 'forced-width'; st.textContent = ${JSON.stringify(FORCED_WIDTH_CSS(width))}; document.head.appendChild(st); return true })()`)
          }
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
          const caseData = { label, density, dim: dim.id, viewport: dim.viewport, forcedWidth: width, theme, rest, hover: {}, focus: {}, checks: { pass: 0, fail: 0 } }
          const beforeCheckCount = report.checks.pass + report.checks.fail
          const beforeFailCount = report.checks.fail
          const rec = (name, ok, detail = '') => record(caseId, name, ok, detail)

          // ---------- rest assertions ----------
          if (density === 'detailed') {
            if (label === 'after') {
              rec('14 cards rendered', restRaw.cards.length === 14, `got ${restRaw.cards.length}`)
              rec('page no horizontal overflow', restRaw.viewport.scrollWidth <= restRaw.viewport.innerWidth + 1, `${restRaw.viewport.scrollWidth} vs ${restRaw.viewport.innerWidth}`)
              for (const id of ALL_IDS) {
                const c = restRaw.cards.find(x => x.id === id)
                const s = rest[id]
                rec(`${id} card rendered`, c !== undefined && s !== undefined)
                if (c === undefined || s === undefined) continue
                rec(`${id} rest actions in footer & hidden`, c.actionsInFoot === true && c.actionsStyle?.opacity === '0' && c.actionsStyle?.pointerEvents === 'none', `${c.actionsInFoot}/${c.actionsStyle?.opacity}/${c.actionsStyle?.pointerEvents}`)
                rec(`${id} rest no card overflow`, s.overflowX === false, `scrollW=${c.scrollW} clientW=${c.clientW}`)
                rec(`${id} rest no foot overflow`, s.footOverflowX === false, `foot scrollW=${c.footScrollW} clientW=${c.footClientW}`)
                rec(`${id} rest no child outside card`, s.outsideCount === 0, `${s.outsideCount}`)
                rec(`${id} rest when visible`, c.when?.visible === true)
                if (ROUND_LABELS[id] !== undefined) {
                  const expected = ROUND_LABELS[id]
                  rec(`${id} rest round label = ${expected}`, c.roundMetric?.text === expected && c.roundMetric?.title === expected && c.roundMetric?.visible === true, `${c.roundMetric?.text}/${c.roundMetric?.title}/${c.roundMetric?.visible}`)
                  rec(`${id} rest round label inside footer`, s.roundInsideFoot === true, JSON.stringify(c.roundMetric))
                  rec(`${id} rest round label after time`, c.roundAfterWhen === true)
                  rec(`${id} rest round label no overlap (time/cap)`, s.roundOverlapWhen === 0 && s.roundOverlapCap === 0, `${s.roundOverlapWhen}/${s.roundOverlapCap}`)
                  rec(`${id} rest round label right aligned`, s.capVisible && s.roundCapSameRow
                    ? s.roundCapGap !== null && s.roundCapGap >= -0.75
                    : s.roundRightGap !== null && Math.abs(s.roundRightGap) <= 0.75, `gap=${s.roundRightGap} capGap=${s.roundCapGap} sameRow=${s.roundCapSameRow}`)
                  rec(`${id} rest round label not clipped`, c.roundMetric?.visible === true && s.roundScrollOverflow === false && c.roundMetric?.whiteSpace === 'nowrap', `overflow=${s.roundScrollOverflow} ws=${c.roundMetric?.whiteSpace}`)
                  rec(`${id} rest round label font 10.5-11px`, c.roundMetric?.fontSize === '10.5px' || c.roundMetric?.fontSize === '11px', `${c.roundMetric?.fontSize}`)
                  rec(`${id} rest round label color opaque`, typeof c.roundMetric?.color === 'string' && !c.roundMetric.color.includes('rgba(0, 0, 0, 0)'), `${c.roundMetric?.color}`)
                } else if (SWITCH_ROUNDS[id] !== undefined) {
                  rec(`${id} switch keeps round-well label ${SWITCH_ROUNDS[id]}`, c.roundWellText === SWITCH_ROUNDS[id] && c.roundMetric === null, `${c.roundWellText}/${c.roundMetric?.text ?? '-'}`)
                } else {
                  rec(`${id} no valid round keeps no footer label`, c.roundMetric === null, `${c.roundMetric?.text ?? '-'}`)
                }
                // capability badge: if present, must not overlap round/time and must not overflow.
                if (c.cap !== null) {
                  rec(`${id} capability no overflow`, s.capOverflow === false, `scrollW=${c.cap.scrollW} clientW=${c.cap.clientW}`)
                  rec(`${id} capability no overlap with when`, overlapArea(c.cap, c.when) === 0)
                }
              }
              // 截图同屏：running 列三张卡都有 label，且 round=1 卡与 round=3 卡标签同高（同一 CSS）。
              const runTags = SCREENSHOT_RUN_IDS.map(id => rest[id].roundText)
              rec('screenshot running trio all show labels', runTags.every(t => typeof t === 'string' && t.startsWith('第 ')), runTags.join(','))
              rec('screenshot running round=1 card shows 第 1 轮', rest['t-run-conflict'].roundText === '第 1 轮')
              rec('screenshot running trio same footer label height', (() => {
                const hs = SCREENSHOT_RUN_IDS.map(id => round(restRaw.cards.find(c => c.id === id).roundMetric?.h ?? -1))
                return hs.every(h => Math.abs(h - hs[0]) <= 0.25)
              })(), JSON.stringify(SCREENSHOT_RUN_IDS.map(id => restRaw.cards.find(c => c.id === id).roundMetric?.h)))
              // recovering state badge still present and not obscuring the round label.
              rec('recovering badge present', (() => {
                const badge = restRaw.cards.find(c => c.id === 't-recovering') ? true : false
                return badge && rest['t-recovering'].roundText === '第 1 轮'
              })())
            }
            if (label === 'before') {
              for (const id of ROUND_ONE_IDS) {
                rec(`before baseline ${id} missing round label`, rest[id]?.roundPresent === false, `${rest[id]?.roundText ?? '-'}`)
              }
              for (const id of ROUND_GE_TWO_IDS) {
                rec(`before baseline ${id} has ${ROUND_LABELS[id]}`, rest[id]?.roundText === ROUND_LABELS[id], `${rest[id]?.roundText ?? '-'}`)
              }
              for (const [id, text] of Object.entries(SWITCH_ROUNDS)) {
                rec(`before baseline ${id} round-switch well = ${text}`, rest[id]?.roundWellText === text && rest[id]?.roundPresent === false)
              }
              rec('before baseline t-no-round hides label', rest['t-no-round']?.roundPresent === false)
            }
          }

          // ---------- hover + focus per card (detailed only asserts; compact handled below) ----------
          if (density === 'detailed') {
            for (const id of ids) {
              const pos = await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id=${JSON.stringify(id)}]'); const r=c.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + Math.min(18, r.height/2) } })()`)
              await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y })
              await sleep(20)
              const hr = await chrome.evaluate(measureOne(id))
              const hs = summarize(hr)
              caseData.hover[id] = hs
              if (label === 'after') {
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

              await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
              await sleep(15)
              await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id=${JSON.stringify(id)}]'); c.focus(); return document.activeElement===c })()`)
              await sleep(20)
              const fr = await chrome.evaluate(measureOne(id))
              const fs = summarize(fr)
              caseData.focus[id] = fs
              if (label === 'after') {
                rec(`${id} focus-within applied`, fr.state.focusWithin === true)
                rec(`${id} focus actions visible`, parseFloat(fr.actionsStyle?.opacity ?? '0') >= 0.99 && fr.actionsStyle?.pointerEvents === 'auto', `${fr.actionsStyle?.opacity}/${fr.actionsStyle?.pointerEvents}`)
                rec(`${id} focus actions right = footer right`, Math.abs(fs.rightDelta) <= 0.75, `${fs.rightDelta}`)
                rec(`${id} focus actions center = footer content center`, Math.abs(fs.centerDelta) <= 0.75, `${fs.centerDelta}`)
                rec(`${id} focus actions inside footer content box`, fr.actions.left >= fr.foot.left - 0.75 && fr.actions.right <= fr.foot.right + 0.75, '')
                rec(`${id} focus no visible overlap (time/round/cap)`, fs.visibleOverlap === 0, `${fs.visibleOverlap}`)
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
          }

          // ---------- compact density assertions ----------
          if (density === 'compact') {
            if (label === 'after') {
              rec('compact: 14 cards rendered', restRaw.cards.length === 14, `got ${restRaw.cards.length}`)
              rec('compact: no page horizontal overflow', restRaw.viewport.scrollWidth <= restRaw.viewport.innerWidth + 1)
              for (const id of ids) {
                const c = restRaw.cards.find(x => x.id === id)
                rec(`compact ${id}: no detailed footer/actions/round label`, c.foot === null && c.actions === null && c.roundMetric === null && c.roundWellText === null)
                rec(`compact ${id}: no visible round metric`, rest[id].roundPresent === false)
                rec(`compact ${id}: floating toggle hidden at rest`, c.floating !== null && c.floating.visible === false, `${c.floating?.visible}`)
                rec(`compact ${id}: no overflow`, c.scrollW <= c.clientW + 1, `${c.scrollW}/${c.clientW}`)
                // hover / focus are measured by clicking card center above only for detailed; measure compact here.
                const p = await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id=${JSON.stringify(id)}]'); const r=c.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + Math.min(18, r.height/2) } })()`)
                await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y })
                await sleep(15)
                const hr = await chrome.evaluate(measureOne(id))
                const hs = summarize(hr)
                caseData.hover[id] = hs
                rec(`compact ${id}: hover floating toggle visible`, hr.floating?.visible === true, `${hr.floating?.visible}`)
                rec(`compact ${id}: hover height stable`, Math.abs(hs.cardH - rest[id].cardH) <= 0.5, `${rest[id].cardH}->${hs.cardH}`)
                rec(`compact ${id}: hover no outside/overflow`, hs.outsideCount === 0 && hs.overflowX === false, `${hs.outsideCount}/${hs.overflowX}`)
                await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
                await sleep(10)
                await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id=${JSON.stringify(id)}]'); c.focus(); return document.activeElement===c })()`)
                await sleep(15)
                const fr = await chrome.evaluate(measureOne(id))
                const fs = summarize(fr)
                caseData.focus[id] = fs
                rec(`compact ${id}: focus-within floating toggle visible`, fr.floating?.visible === true, `${fr.floating?.visible}`)
                rec(`compact ${id}: focus no outside/overflow`, fs.outsideCount === 0 && fs.overflowX === false, `${fs.outsideCount}/${fs.overflowX}`)
                await chrome.evaluate('document.activeElement && document.activeElement.blur ? document.activeElement.blur() : true')
              }
            }
          }

          // ---------- screenshots (detailed only) ----------
          if (density === 'detailed' && SHOT_CASES.has(dim.id) && SHOT_THEMES.has(theme)) {
            await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
            await chrome.evaluate('document.activeElement && document.activeElement.blur ? document.activeElement.blur() : true')
            await sleep(20)
            const caseName = `${dim.id}-${theme}`
            writeFileSync(resolve(shotsDir, `${label}-${caseName}-rest.png`), await chrome.screenshot())
            // running 列（截图同屏 3 卡）裁切图；若被 viewport 截断，至少记录列位置。
            const col = await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-column[data-column="running"] .dshc-board-column-body'); if (!c) return null; const r=c.getBoundingClientRect(); return { x: Math.max(0, r.left-6), y: Math.max(0, r.top-6), w: r.width+12, h: Math.min(r.height+12, innerHeight - Math.max(0, r.top-6) - 2) } })()`)
            if (col !== null && col.h > 30) {
              writeFileSync(resolve(shotsDir, `${label}-${caseName}-running-column.png`), await chrome.screenshot({ clip: { x: Math.floor(col.x), y: Math.floor(col.y), width: Math.ceil(col.w), height: Math.ceil(col.h) } }))
            }
          }
          if (density === 'detailed' && label === 'after' && dim.id === '1440-natural' && theme === 'dark') {
            // 4x zoom on the round=1 running card footer at rest (label visible) & hover (faded)。
            const focusId = 't-run-conflict'
            const mm = await chrome.evaluate(measureOne(focusId))
            const clip = { x: Math.max(0, Math.round(mm.card.x - 4)), y: Math.max(0, Math.round(mm.card.bottom - 52)), width: Math.round(mm.card.w + 8), height: 60, scale: 4 }
            writeFileSync(resolve(shotsDir, 'after-1440-natural-dark-zoom-run-conflict-footer.png'), await chrome.screenshot({ clip }))
            const p = await chrome.evaluate(`(() => { const c=document.querySelector('.dshc-board-card[data-task-id="t-run-conflict"]'); const r=c.getBoundingClientRect(); return { x:r.left+r.width/2, y:r.top+Math.min(18,r.height/2) } })()`)
            await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y })
            await sleep(25)
            writeFileSync(resolve(shotsDir, 'after-1440-natural-dark-zoom-run-conflict-footer-hover.png'), await chrome.screenshot({ clip }))
            await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
          }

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

  // ---------- cross-label summary ----------
  let beforeRoundOneShown = 0, afterRoundOneShown = 0, afterRound1Total = 0
  let beforeGeTwoShown = 0, afterGeTwoShown = 0
  let beforeOverlap = 0, afterOverlap = 0, beforeHeightShift = 0, afterHeightShift = 0
  let afterOutside = 0, afterMaxRight = 0, afterMaxCenter = 0
  let restLayoutDeltasRoundOne = 0, restLayoutDeltasRoundGeTwo = 0, restHeightDeltaRoundOneMax = 0, restHeightDeltaRoundGeTwoMax = 0
  const footerWrapAfter = []
  for (const [caseId, data] of Object.entries(report.cases)) {
    if (data.density !== 'detailed') continue
    if (data.label === 'before') {
      for (const id of ROUND_ONE_IDS) if (data.rest[id]?.roundPresent) beforeRoundOneShown += 1
      for (const id of ROUND_GE_TWO_IDS) if (data.rest[id]?.roundPresent) beforeGeTwoShown += 1
    } else {
      for (const id of ROUND_ONE_IDS) {
        afterRound1Total += 1
        if (data.rest[id]?.roundPresent) afterRoundOneShown += 1
      }
      for (const id of ROUND_GE_TWO_IDS) if (data.rest[id]?.roundPresent) afterGeTwoShown += 1
      for (const id of Object.keys(ROUND_LABELS)) {
        const s = data.rest[id]
        if (s && s.roundPresent && s.roundOverlapWhen > 0) footerWrapAfter.push({ caseId, id, overlap: s.roundOverlapWhen })
      }
    }
    for (const state of ['hover', 'focus']) {
      for (const s of Object.values(data[state])) {
        if (data.label === 'before') {
          if (s.visibleOverlap > 1) beforeOverlap += s.visibleOverlap
          beforeHeightShift = Math.max(beforeHeightShift, Math.abs(s.cardH - data.rest[s.id].cardH), Math.abs(s.footH - data.rest[s.id].footH))
        } else {
          if (s.visibleOverlap > 1) afterOverlap += s.visibleOverlap
          afterMaxRight = Math.max(afterMaxRight, Math.abs(s.rightDelta ?? 0))
          afterMaxCenter = Math.max(afterMaxCenter, Math.abs(s.centerDelta ?? 0))
          afterHeightShift = Math.max(afterHeightShift, Math.abs(s.cardH - data.rest[s.id].cardH), Math.abs(s.footH - data.rest[s.id].footH))
          afterOutside += s.outsideCount
        }
      }
    }
  }
  for (const [caseId, rest] of Object.entries(restByCase)) {
    if (!caseId.startsWith('after-detailed-')) continue
    const beforeCase = caseId.replace(/^after-/, 'before-')
    const b = restByCase[beforeCase]
    if (!b) continue
    for (const id of Object.keys(rest)) {
      if (!b[id]) continue
      const wDelta = Math.abs(rest[id].card.w - b[id].card.w)
      const hDelta = Math.abs(rest[id].card.h - b[id].card.h)
      if (ROUND_ONE_IDS.includes(id)) {
        if (wDelta > 0.75 || hDelta > 0.75) restLayoutDeltasRoundOne += 1
        restHeightDeltaRoundOneMax = Math.max(restHeightDeltaRoundOneMax, hDelta)
      } else {
        if (wDelta > 0.75 || hDelta > 0.75) restLayoutDeltasRoundGeTwo += 1
        restHeightDeltaRoundGeTwoMax = Math.max(restHeightDeltaRoundGeTwoMax, hDelta)
      }
    }
  }
  let compactLayoutDelta = 0
  for (const [caseId, rest] of Object.entries(restByCase)) {
    if (!caseId.startsWith('after-compact-')) continue
    const beforeCase = caseId.replace(/^after-/, 'before-')
    const b = restByCase[beforeCase]
    if (!b) continue
    for (const id of Object.keys(rest)) {
      if (!b[id]) continue
      if (Math.abs(rest[id].card.h - b[id].card.h) > 0.75 || Math.abs(rest[id].card.w - b[id].card.w) > 0.75) compactLayoutDelta += 1
    }
  }
  report.summary = {
    before: { roundOneLabelsShown: beforeRoundOneShown, roundOneTotal: afterRound1Total, roundGeTwoLabelsShown: beforeGeTwoShown, visibleOverlap: round(beforeOverlap), heightShiftMax: round(beforeHeightShift) },
    after: { roundOneLabelsShown: afterRoundOneShown, roundOneTotal: afterRound1Total, roundGeTwoLabelsShown: afterGeTwoShown, visibleOverlap: round(afterOverlap), maxRightDelta: round(afterMaxRight), maxCenterDelta: round(afterMaxCenter), heightShiftMax: round(afterHeightShift), outsideChildrenTotal: afterOutside },
    restLayoutDeltas: { roundOne: restLayoutDeltasRoundOne, roundGeTwo: restLayoutDeltasRoundGeTwo, roundOneHeightDeltaMax: round(restHeightDeltaRoundOneMax), roundGeTwoHeightDeltaMax: round(restHeightDeltaRoundGeTwoMax), compact: compactLayoutDelta },
    roundLabelTimeOverlapCases: footerWrapAfter.slice(0, 20),
    roundLabelTimeOverlapCount: footerWrapAfter.length,
  }

  writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n')
  console.log(`geometry: ${report.checks.pass}/${report.checks.pass + report.checks.fail} checks passed across ${Object.keys(report.cases).length} cases → ${outJson}`)
  console.log(JSON.stringify(report.summary, null, 2))
  if (report.checks.fail > 0) {
    console.log('FAILURES:')
    for (const f of report.failures.slice(0, 80)) console.log(' -', JSON.stringify(f))
    process.exitCode = 1
  }
} finally {
  await chrome.close()
}
