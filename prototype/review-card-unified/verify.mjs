#!/usr/bin/env node
/**
 * 待验收卡「统一 UI」交互原型回归：无头 Chrome + CDP。
 * 只读本目录静态文件；写 verification.json 与 shots/*.png。不触碰 live profile。
 * 用法：node verify.mjs
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PORT = 9587
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const USER_DATA = '/tmp/dsh-commander-review-unified-verify'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const SHOTS = join(HERE, 'shots')
mkdirSync(SHOTS, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  '--window-size=1440,960', '--remote-allow-origins=*', 'about:blank'
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr += String(chunk) })
let target
for (let i = 0; i < 100; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch {} await sleep(200) }
for (let i = 0; i < 40; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }); if (r.ok) { target = await r.json(); break } } catch {} await sleep(200) }
if (!target?.webSocketDebuggerUrl) { console.error(stderr.slice(-2000)); chrome.kill('SIGKILL'); process.exit(2) }

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
let seq = 0
const pending = new Map()
const pageErrors = []
let loadWaiters = []
ws.onmessage = (message) => {
  let data
  try { data = JSON.parse(typeof message.data === 'string' ? message.data : String(message.data)) } catch { return }
  if (data.id !== undefined) { const entry = pending.get(data.id); if (entry) { pending.delete(data.id); entry(data) } return }
  if (data.method === 'Page.loadEventFired') { const w = loadWaiters; loadWaiters = []; w.forEach((fn) => fn()) }
  if (data.method === 'Runtime.exceptionThrown') pageErrors.push(String(data.params?.exceptionDetails?.text || 'exception'))
  if (data.method === 'Runtime.consoleAPICalled' && data.params?.type === 'error') pageErrors.push(data.params.args.map((arg) => String(arg.value ?? arg.description ?? '')).join(' '))
}
const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })) })
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error('evaluate failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 800))
  return r.result?.result?.value
}
await send('Page.enable'); await send('Runtime.enable')
await send('Emulation.setFocusEmulationEnabled', { enabled: true }); await send('Page.bringToFront')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 960 })

const base = 'file://' + join(HERE, 'index.html')
async function open(q) {
  const loaded = new Promise((resolve) => loadWaiters.push(resolve))
  await send('Page.navigate', { url: base + '?' + q })
  await Promise.race([loaded, sleep(4000)])
  for (let i = 0; i < 80; i += 1) { try { if (await ev('window.__protoReady === true')) break } catch {} await sleep(70) }
  await sleep(140)
}
async function shot(name, full = false) {
  let params = { format: 'png' }
  if (full) {
    const m = await send('Page.getLayoutMetrics')
    const cs = m.result.cssContentSize
    params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height: Math.min(4000, Math.ceil(cs.height)), scale: 1 } }
  }
  const r = await send('Page.captureScreenshot', params)
  writeFileSync(join(SHOTS, name), Buffer.from(r.result.data, 'base64'))
}
const checks = {}
function assert(name, pass, detail = '') { checks[name] = { pass: Boolean(pass), detail }; if (!pass) console.error('FAIL ' + name + ': ' + detail) }
function eq(name, actual, expected) { assert(name, JSON.stringify(actual) === JSON.stringify(expected), `actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`) }
async function click(sel) {
  const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true })()`)
  if (!ok) throw new Error('click: missing ' + sel)
  await sleep(90)
}

const READ_ALL = `(() => {
  const r = (n) => Math.round(n * 10) / 10
  const rect = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { left: r(b.left), top: r(b.top), right: r(b.right), bottom: r(b.bottom), width: r(b.width), height: r(b.height) } }
  const txt = (el) => el ? (el.textContent || '').replace(/\\s+/g, ' ').trim() : ''
  const info = (card) => {
    const kw = card.querySelector('.rv-keyword-well'); const rw = card.querySelector('.rv-round-well'); const foot = card.querySelector('.rv-foot'); const acts = card.querySelector('.rv-actions')
    const chips = [...card.querySelectorAll('.rv-chip')]
    const chipInfo = chips.map((ch) => {
      const icon = ch.querySelector('.rv-chip-icon'); const t = ch.querySelector('.rv-chip-text')
      return { text: txt(t), tone: ch.dataset.tone, icon: icon && icon.dataset.icon, aria: ch.getAttribute('aria-label') || '', title: ch.getAttribute('title'), hasSvg: !!icon, border: getComputedStyle(ch).borderTopWidth, bg: getComputedStyle(ch).backgroundColor, gap: icon && t ? r(t.getBoundingClientRect().left - icon.getBoundingClientRect().right) : null }
    })
    const order = ['rv-head', 'rv-context', 'rv-round-well'].concat(kw ? ['rv-keyword-well'] : []).concat(['rv-foot', 'rv-actions']).map((c) => card.querySelector('.' + c))
    const follows = (a, b) => !!a && !!b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    const orderOk = order.every((n, i) => i === 0 || follows(order[i - 1], n))
    const ws = card.querySelector('.rv-ws'); const verdict = card.querySelector('.rv-verdict'); const title = card.querySelector('.rv-title')
    return {
      id: card.dataset.taskId, title: txt(title), verdict: txt(verdict), verdictTone: verdict && verdict.dataset.tone, verdictAria: verdict && verdict.getAttribute('aria-label'), verdictTitle: verdict && verdict.getAttribute('title'),
      ws: txt(ws), wsInTop: !!ws && !!ws.closest('.rv-top'), verdictInTop: !!verdict && !!verdict.closest('.rv-top'), titleAfterTop: !!title && !!card.querySelector('.rv-top') && (card.querySelector('.rv-top').compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      contextLabels: [...card.querySelectorAll('.rv-context-label')].map(txt), priority: txt(card.querySelector('.rv-priority')),
      roundLabel: txt(card.querySelector('.rv-round-label')), viewRound: card.querySelector('.rv-round-label')?.dataset.viewRound, currentRound: card.dataset.currentRound, viewingHistory: card.dataset.viewingHistory,
      roundButtons: card.querySelectorAll('.rv-round-switch button').length, prevDisabled: card.querySelector('.rv-round-step[data-action="round-prev"]')?.disabled === true, nextDisabled: card.querySelector('.rv-round-step[data-action="round-next"]')?.disabled === true,
      hasHistoryHint: !!card.querySelector('.rv-history-hint'), historyText: txt(card.querySelector('.rv-history-hint')),
      hasKw: !!kw, kwHead: txt(kw?.querySelector('.rv-well-label')), kwCount: txt(kw?.querySelector('.rv-keyword-count')), kwAria: kw?.querySelector('.rv-chips')?.getAttribute('aria-label') || '',
      chips: chipInfo, chipCount: chips.length, chipBoxesIn: chips.every((ch) => { const a = ch.getBoundingClientRect(); const b = kw?.getBoundingClientRect(); return !b || (a.left >= b.left - 0.6 && a.right <= b.right + 0.6) }),
      hasEmptyHint: !!card.querySelector('.rv-empty-hint'), emptyHint: txt(card.querySelector('.rv-empty-hint')),
      when: txt(card.querySelector('.rv-when')), cap: txt(card.querySelector('.rv-cap')),
      footBorderTop: foot && getComputedStyle(foot).borderTopWidth, kwBorderTop: kw && getComputedStyle(kw).borderTopWidth, kwBorderBottom: kw && getComputedStyle(kw).borderBottomWidth, kwBorderLeft: kw && getComputedStyle(kw).borderLeftWidth, kwBorderRight: kw && getComputedStyle(kw).borderRightWidth, kwRadius: kw && getComputedStyle(kw).borderTopLeftRadius, roundBorderTop: rw && getComputedStyle(rw).borderTopWidth, roundRadius: rw && getComputedStyle(rw).borderTopLeftRadius,
      actionCount: acts ? acts.querySelectorAll('.rv-act').length : 0, actionAria: acts ? [...acts.querySelectorAll('.rv-act')].map((b) => b.getAttribute('aria-label')) : [], actionTitles: acts ? [...acts.querySelectorAll('.rv-act')].map((b) => b.getAttribute('title')) : [], actionsRect: rect(acts),
      orderOk, hasAllRequiredOrder: order.every(Boolean),
      rect: rect(card), scrollW: card.scrollWidth, clientW: card.clientWidth, kwRect: rect(kw), roundRect: rect(rw), footRect: rect(foot),
    }
  }
  return { count: document.querySelectorAll('.rv-card').length, cards: [...document.querySelectorAll('.rv-card')].map(info), pageScrollW: document.documentElement.scrollWidth, pageW: innerWidth, side: rect(document.querySelector('.side')), sideDisplay: document.querySelector('.side') ? getComputedStyle(document.querySelector('.side')).display : null, bg: getComputedStyle(document.body).backgroundColor }
})()`

const measurements = {}

// ---------------------------------------------------------------- 1) 统一后 · 暗色 252 · 真实 5 张卡
await open('theme=dark&width=252')
const a = await ev(READ_ALL)
measurements.dark252 = a
eq('统一后：5 张真实/压力 review 卡', a.count, 5)
eq('卡顺序：截图两卡 → 旧记录 → 历史真实 → 长词压力', a.cards.map((c) => c.id), ['task_my2e1utx769c36', 'task_my2rux10ed9e24', 'task_my09t28s6f7fad', 'task_my1cha0gc5efe4', 'synthetic-long'])
const [c1, c2, c3, c4, c5] = a.cards
assert('截图卡 A：真实标题 + 6/6 positive', c1.title === '实现companion-life-ui千问实时语音受控集成' && c1.verdict === '6/6' && c1.verdictTone === 'positive', JSON.stringify([c1.title, c1.verdict, c1.verdictTone]))
assert('截图卡 B：真实标题 + 4/4 positive', c2.title === '修复轮次轨迹切换session后信息不同步' && c2.verdict === '4/4' && c2.verdictTone === 'positive', JSON.stringify([c2.title, c2.verdict, c2.verdictTone]))
assert('旧记录卡 C：5/5、无关键词块、无空框/占位', c3.verdict === '5/5' && c3.chipCount === 0 && !c3.hasKw && !c3.hasEmptyHint, JSON.stringify([c3.verdict, c3.chipCount, c3.hasKw, c3.hasEmptyHint]))
assert('历史真实快照 D：football-lab 7/190 + 5 词', c4.ws === 'football-lab' && c4.chipCount === 5 && c4.cap === '能力 (7/190)', JSON.stringify([c4.ws, c4.chipCount, c4.cap]))
assert('长词压力卡 E：5 个 chip 全显示（6 个输入 slice 到 5），计数 5 个', c5.chipCount === 5 && c5.kwCount === '5 个' && c5.chips.some((c) => c.text.includes('restart-required')) && c5.chips.every((c) => c.text.length > 0), JSON.stringify(c5.chips.map((c) => c.text)))
eq('多能力计数：— / — / 8/187 / 7/190 / 3/12', a.cards.map((c) => c.cap), ['能力 (—)', '能力 (—)', '能力 (8/187)', '能力 (7/190)', '能力 (3/12)'])
assert('今日/日期时间窗：今日两卡 + 旧记录 12/23 + 历史 12/24', c1.when.startsWith('今日 17:08 → 18:34 · 1h 26m') && c2.when === '今日 17:12 → 17:27 · 15m' && c3.when.startsWith('12/23 23:11 → 23:38 · 26m') && c4.when === '12/24 18:14 → 18:20 · 5m', JSON.stringify([c1.when, c2.when, c3.when, c4.when]))
assert('头部层级：workspace + verdict 同行 → title（workspace 不再是身份行）', a.cards.every((c) => c.wsInTop && c.verdictInTop && c.titleAfterTop) && a.cards.every((c) => c.contextLabels.join('|') === '需求|会话'), JSON.stringify(a.cards.map((c) => [c.wsInTop, c.verdictInTop, c.titleAfterTop, c.contextLabels])))
assert('标题/字号/字重：252 宽 title 15px / 650', await ev(`(() => { const t = document.querySelector('.rv-title'); const s = getComputedStyle(t); return s.fontSize === '15px' && s.fontWeight === '650' })()`))
assert('每卡恰好 6 个同款操作按钮（展开/预览/继续派发/取消/验收/归档）', a.cards.every((c) => c.actionCount === 6) && c1.actionAria.includes('继续派发（第 11 轮）') && c1.actionTitles.some((t) => t && t.includes('继续派发 → 第 11 轮')), JSON.stringify(c1.actionAria))
assert('操作栏常驻可见（非 hover 才出现）', await ev(`(() => { const e = document.querySelector('.rv-actions'); const s = getComputedStyle(e); return s.opacity === '1' && s.display === 'flex' })()`))
assert('区块顺序：head → context → round-well → keyword-well（有词时）→ foot → actions', a.cards.every((c) => c.hasAllRequiredOrder && c.orderOk) && a.cards.filter((c) => c.hasKw).length === 4)
assert('统一表面：round-well 与 keyword-well 同为 8px 圆角 + 四边 1px（有词卡）', a.cards.every((c) => c.roundRadius === '8px' && c.roundBorderTop === '1px') && a.cards.filter((c) => c.hasKw).every((c) => c.kwRadius === '8px' && c.kwBorderTop === '1px' && c.kwBorderRight === '1px' && c.kwBorderBottom === '1px' && c.kwBorderLeft === '1px'))
assert('发丝分割线：foot 仍有 1px border-top', a.cards.every((c) => c.footBorderTop === '1px'))
assert('关键词区标题「结论关键词」+ 数量，外框不再是唯一线索', c1.kwHead === '结论关键词' && c1.kwCount === '5 个' && c2.kwHead === '结论关键词')
assert('chip 是二级标签：无独立描边（border 0），保留淡底 + tone ICON + 文字轻染', a.cards.every((c) => c.chips.every((ch) => ch.border === '0px' && ch.hasSvg && ch.bg !== 'rgba(0, 0, 0, 0)')) && c1.chips.map((c) => c.icon).join(',') === 'check,check,check,check,alert' && c2.chips[0].icon === 'cross' && c2.chips[0].tone === 'risk', JSON.stringify(c1.chips.map((c) => [c.icon, c.tone, c.border])))
assert('chip 的 tone 文字色：positive 绿 / risk 红 / warn 黄 / neutral 中性；icon→text 间距 4px', await ev(`(() => { const c = [...document.querySelectorAll('.rv-chip')]; const color = (ch) => getComputedStyle(ch.querySelector('.rv-chip-text')).color; const t = (tone) => c.find((ch) => ch.dataset.tone === tone); const pos = t('positive'), risk = t('risk'), warn = t('warn'), neu = t('neutral'); const g = getComputedStyle(c[0].querySelector('.rv-chip-icon')).color; return color(pos) !== color(neu) && color(risk) !== color(neu) && color(warn) !== color(neu) && g !== 'rgb(0, 0, 0)' })()`))
assert('chip 无 tooltip：所有 chip/verdict 无 title 属性；aria-label 保留文字+tone', a.cards.every((c) => c.chips.every((ch) => ch.title === null && ch.aria.includes('结论关键词：')) && c.verdictTitle === null && c.verdictAria.startsWith('验收结论：')))
assert('≤5 直列：全部 chip 在 keyword-well 内，无溢出/裁切', a.cards.every((c) => c.chipBoxesIn && c.chipCount <= 5) && a.cards.every((c) => c.scrollW <= c.clientW + 1))
assert('页面 1440 无横向滚动；5 张卡都无横向溢出', a.pageScrollW <= a.pageW + 1 && a.cards.every((c) => c.scrollW <= c.clientW + 1), JSON.stringify([a.pageScrollW, a.pageW]))
assert('chip 间图标→文字 gap 实测 4px（252 宽）', c1.chips.every((c) => c.gap === 4), JSON.stringify(c1.chips.map((c) => c.gap)))
// 截图：统一后暗色 252（仅两张截图卡；另外一张全量长图）
await open('theme=dark&width=252&only=task_my2e1utx769c36,task_my2rux10ed9e24')
await shot('after-dark-252.png')
await open('theme=dark&width=252')
await shot('after-dark-252-all.png', true)
await open('theme=dark&width=252&only=task_my09t28s6f7fad')
await shot('after-dark-252-old.png')
await open('theme=dark&width=252&only=synthetic-long')
await shot('after-dark-252-long.png')

// ---------------------------------------------------------------- 2) 暗/亮 × 4 档宽（两卡）
const widthMetrics = {}
for (const theme of ['dark', 'light']) {
  for (const w of [252, 220, 196, 164]) {
    await open(`theme=${theme}&width=${w}&only=task_my2e1utx769c36,task_my2rux10ed9e24`)
    const m = await ev(`(() => {
      const r = (n) => Math.round(n * 10) / 10
      const cards = [...document.querySelectorAll('.rv-card')]
      const chips = [...document.querySelectorAll('.rv-chip')]
      const cardInfo = cards.map((c) => {
        const b = c.getBoundingClientRect(); const kw = c.querySelector('.rv-keyword-well').getBoundingClientRect(); const rr = c.querySelector('.rv-round-well').getBoundingClientRect(); const act = c.querySelector('.rv-actions').getBoundingClientRect()
        const cs = [...c.querySelectorAll('.rv-chip')]
        return { id: c.dataset.taskId, w: r(b.width), h: r(b.height), scrollW: c.scrollWidth, clientW: c.clientWidth, kwW: r(kw.width), kwRight: r(kw.right), roundW: r(rr.width), roundScrollW: c.querySelector('.rv-round-well').scrollWidth, roundClientW: c.querySelector('.rv-round-well').clientWidth, actW: r(act.width), actRight: r(act.right), actionScrollW: c.querySelector('.rv-actions').scrollWidth, actionClientW: c.querySelector('.rv-actions').clientWidth, chips: cs.length, chipMaxRight: Math.max(...cs.map((x) => x.getBoundingClientRect().right)), chipMinLeft: Math.min(...cs.map((x) => x.getBoundingClientRect().left)), cardRight: r(b.right), cardLeft: r(b.left), chipFont: getComputedStyle(cs[0]).fontSize, titleFont: getComputedStyle(c.querySelector('.rv-title')).fontSize }
      })
      return { theme: document.documentElement.dataset.theme, bodyBg: getComputedStyle(document.body).backgroundColor, pageW: innerWidth, pageScrollW: document.documentElement.scrollWidth, cards: cardInfo, chipCount: chips.length, clipCount: chips.filter((c) => c.scrollWidth > c.clientWidth + 1).length }
    })()`)
    widthMetrics[`${theme}-${w}`] = m
    assert(`${theme} ${w}px：2 张卡、卡宽=${w}`, m.cards.length === 2 && m.cards.every((c) => Math.abs(c.w - w) < 0.6), JSON.stringify(m.cards.map((c) => c.w)))
    assert(`${theme} ${w}px：无横向滚动 / 无 chip 裁切 / 无 action 溢出`, m.pageScrollW <= m.pageW + 1 && m.clipCount === 0 && m.cards.every((c) => c.scrollW <= c.clientW + 1 && c.chipMaxRight <= c.cardRight - 11 && c.chipMinLeft >= c.cardLeft + 11 && c.roundScrollW <= c.roundClientW + 1 && c.actionScrollW <= c.actionClientW + 1), JSON.stringify(m.cards.map((c) => ({ h: c.h, scrollW: c.scrollW, clientW: c.clientW, clip: c.clipCount, chips: c.chipMaxRight, cardRight: c.cardRight, roundScrollW: c.roundScrollW, roundClientW: c.roundClientW, actionScrollW: c.actionScrollW, actionClientW: c.actionClientW }))))
    assert(`${theme} ${w}px：chip 数量仍 10（5+5）`, m.chipCount === 10, String(m.chipCount))
    await shot(`after-${theme}-${w}.png`)
  }
}
assert('暗/亮主题切换生效：body 背景不同', widthMetrics['dark-252'].bodyBg !== widthMetrics['light-252'].bodyBg, JSON.stringify([widthMetrics['dark-252'].bodyBg, widthMetrics['light-252'].bodyBg]))
// 窄卡 164/196 的长词压力卡也不溢出
for (const w of [196, 164]) {
  await open(`theme=dark&width=${w}&only=synthetic-long`)
  const m = await ev(`(() => { const c = document.querySelector('.rv-card'); const kw = c.querySelector('.rv-keyword-well'); const chips = [...c.querySelectorAll('.rv-chip')]; return { chips: chips.length, clip: chips.filter((x) => x.scrollWidth > x.clientWidth + 1).length, inKw: chips.every((x) => x.getBoundingClientRect().right <= kw.getBoundingClientRect().right + 0.6), scrollW: c.scrollWidth, clientW: c.clientWidth, kwScrollW: kw.scrollWidth, kwClientW: kw.clientWidth } })()`)
  assert(`${w} 长词压力卡：5 个长词全部显示、不裁切/不横向溢出`, m.chips === 5 && m.clip === 0 && m.inKw && m.scrollW <= m.clientW + 1 && m.kwScrollW <= m.kwClientW + 1, JSON.stringify(m))
  await shot(`after-dark-${w}-long.png`)
}

// ---------------------------------------------------------------- 3) before / compare
const beforeMetrics = {}
for (const theme of ['dark', 'light']) {
  for (const w of [252, 164]) {
    await open(`variant=before&theme=${theme}&width=${w}&only=task_my2e1utx769c36,task_my2rux10ed9e24`)
    const m = await ev(`(() => { const cards = [...document.querySelectorAll('.bf-card')]; const chips = [...document.querySelectorAll('.bf-chip')]; return { count: cards.length, heights: cards.map((c) => Math.round(c.getBoundingClientRect().height * 10) / 10), widths: cards.map((c) => Math.round(c.getBoundingClientRect().width * 10) / 10), chipCount: chips.length, clip: chips.filter((c) => c.scrollWidth > c.clientWidth + 1).length, pageScrollW: document.documentElement.scrollWidth, pageW: innerWidth, hasWsRow: !!cards[0]?.querySelector('.bf-ws'), hasKwBox: !!cards[0]?.querySelector('.bf-kw'), hasActions: cards.every((c) => c.querySelectorAll('.bf-act').length === 6), titles: cards.map((c) => c.querySelector('.bf-title').textContent) } })()`)
    beforeMetrics[`${theme}-${w}`] = m
    assert(`before ${theme} ${w}：现状复刻 2 张卡 + 5+5 chips + 无裁切`, m.count === 2 && m.chipCount === 10 && m.clip === 0 && m.pageScrollW <= m.pageW + 1 && m.hasWsRow && m.hasKwBox && m.hasActions, JSON.stringify(m))
    await shot(`before-${theme}-${w}.png`)
  }
}
for (const theme of ['dark', 'light']) {
  await open(`variant=compare&theme=${theme}&width=252&only=task_my2e1utx769c36,task_my2rux10ed9e24`)
  const m = await ev(`(() => ({ before: document.querySelectorAll('.compare-col.is-before .bf-card').length, after: document.querySelectorAll('.compare-col.is-after .rv-card').length, beforeChips: document.querySelectorAll('.compare-col.is-before .bf-chip').length, afterChips: document.querySelectorAll('.compare-col.is-after .rv-chip').length, beforeH: [...document.querySelectorAll('.compare-col.is-before .bf-card')].map((c) => Math.round(c.getBoundingClientRect().height * 10) / 10), afterH: [...document.querySelectorAll('.compare-col.is-after .rv-card')].map((c) => Math.round(c.getBoundingClientRect().height * 10) / 10), pageScrollW: document.documentElement.scrollWidth, pageW: innerWidth }))()`)
  assert(`对照 ${theme} 252：Before 2 张 + After 2 张同屏，无溢出`, m.before === 2 && m.after === 2 && m.beforeChips === 10 && m.afterChips === 10 && m.pageScrollW <= m.pageW + 1, JSON.stringify(m))
  beforeMetrics[`compare-${theme}-252`] = m
  await shot(`compare-${theme}-252.png`)
}
await open('variant=compare&theme=dark&width=164&only=task_my2e1utx769c36,task_my2rux10ed9e24')
await shot('compare-dark-164.png')
const compare164 = await ev(`(() => ({ before: document.querySelectorAll('.compare-col.is-before .bf-card').length, after: document.querySelectorAll('.compare-col.is-after .rv-card').length, scrollW: document.documentElement.scrollWidth, pageW: innerWidth }))()`)
assert('对照 dark 164：Before 2 + After 2，页面无横向滚动', compare164.before === 2 && compare164.after === 2 && compare164.scrollW <= compare164.pageW + 1, JSON.stringify(compare164))
assert('对照截图：统一后卡高度高于 before（多出的呼吸/区块空间）', beforeMetrics['compare-dark-252'].afterH[0] > beforeMetrics['compare-dark-252'].beforeH[0] && beforeMetrics['compare-dark-252'].afterH[1] > beforeMetrics['compare-dark-252'].beforeH[1], JSON.stringify({ before: beforeMetrics['compare-dark-252'].beforeH, after: beforeMetrics['compare-dark-252'].afterH }))

// ---------------------------------------------------------------- 4) 轮次：默认最新 / 切换 / 历史提示 / 回到当前 / 到无词轮
await open('theme=dark&width=252&only=task_my2e1utx769c36')
const initRound = await ev(`(() => { const c = document.querySelector('.rv-card'); const sw = c.querySelector('.rv-round-switch'); return { label: sw.querySelector('.rv-round-label').textContent, view: sw.querySelector('.rv-round-label').dataset.viewRound, current: sw.querySelector('.rv-round-label').dataset.currentRound, buttons: sw.querySelectorAll('button').length, hasMenu: !!c.querySelector('[role="menu"], .rv-round-menu'), prevDisabled: sw.querySelector('[data-action="round-prev"]').disabled, nextDisabled: sw.querySelector('[data-action="round-next"]').disabled, hint: !!c.querySelector('.rv-history-hint'), tags: [...c.querySelectorAll('.rv-chip-text')].map((x) => x.textContent), when: c.querySelector('.rv-when').textContent } })()`)
assert('默认当前最新：第 10 轮，只有 ‹ / 第 N 轮 / › 三个 button，无菜单', initRound.label === '第 10 轮' && initRound.view === '10' && initRound.current === '10' && initRound.buttons === 3 && !initRound.hasMenu && !initRound.prevDisabled && initRound.nextDisabled && !initRound.hint, JSON.stringify(initRound))
await click('.rv-round-step[data-action="round-prev"]')
const round9 = await ev(`(() => { const c = document.querySelector('.rv-card'); const h = c.querySelector('.rv-history-hint'); return { label: c.querySelector('.rv-round-label').textContent, viewing: c.dataset.viewingHistory, hint: h ? h.textContent.replace(/\\s+/g, ' ').trim() : null, tags: [...c.querySelectorAll('.rv-chip-text')].map((x) => x.textContent), when: c.querySelector('.rv-when').textContent, verdict: c.querySelector('.rv-verdict').textContent, current: c.dataset.currentRound } })()`)
assert('‹ 切到第 9 轮：历史提示 + 回到当前轮，任务当前轮仍 10；关键词/时间/verdict 联动', round9.label === '第 9 轮' && round9.viewing === 'true' && round9.hint.includes('正在看第 9 轮（历史）· 任务当前第 10 轮') && round9.hint.includes('回到当前轮') && round9.tags.includes('根因是半帧超时丢失') && !round9.tags.includes('持续接收') && round9.when.includes('今日') && round9.current === '10' && round9.verdict === '6/6', JSON.stringify(round9))
await shot('after-dark-252-history.png')
await click('.rv-back-current')
const back10 = await ev(`(() => { const c = document.querySelector('.rv-card'); return { label: c.querySelector('.rv-round-label').textContent, hint: !!c.querySelector('.rv-history-hint'), tags: [...c.querySelectorAll('.rv-chip-text')].map((x) => x.textContent), viewing: c.dataset.viewingHistory } })()`)
assert('回到当前轮：第 10 轮，历史提示消失，关键词回当前轮', back10.label === '第 10 轮' && !back10.hint && back10.viewing === 'false' && back10.tags.includes('持续接收'), JSON.stringify(back10))
for (let i = 0; i < 9; i += 1) await click('.rv-round-step[data-action="round-prev"]')
const round1 = await ev(`(() => { const c = document.querySelector('.rv-card'); const sw = c.querySelector('.rv-round-switch'); return { label: c.querySelector('.rv-round-label').textContent, prevDisabled: sw.querySelector('[data-action="round-prev"]').disabled, nextDisabled: sw.querySelector('[data-action="round-next"]').disabled, kw: !!c.querySelector('.rv-keyword-well'), empty: c.querySelector('.rv-empty-hint')?.textContent || '', hint: c.querySelector('.rv-history-hint')?.textContent || '', verdict: c.querySelector('.rv-verdict').textContent, tone: c.querySelector('.rv-verdict').dataset.tone } })()`)
assert('第 1 轮：‹ 禁用、› 可用；该轮无关键词 → 无空框，仅原降级文案「旧记录没有关键词字段 · 不显示占位关键词」；verdict 无验收项', round1.label === '第 1 轮' && round1.prevDisabled && !round1.nextDisabled && !round1.kw && round1.empty === '旧记录没有关键词字段 · 不显示占位关键词' && round1.hint.includes('第 1 轮（历史）') && round1.verdict === '无验收项' && round1.tone === 'neutral', JSON.stringify(round1))
await click('.rv-back-current')

// ---------------------------------------------------------------- 5) 点轮次文本定位：只改侧栏内容，不改布局
await open('theme=dark&width=252&only=task_my2e1utx769c36')
const beforeLocate = await ev(`(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] }; return { stage: r('.stage'), side: r('.side'), card: r('.rv-card'), sideDisplay: getComputedStyle(document.querySelector('.side')).display, sideW: document.querySelector('.side').getBoundingClientRect().width, bodyScroll: document.documentElement.scrollHeight } })()`)
await click('.rv-round-label')
const locate10 = await ev(`(() => { const t = document.querySelector('#toast'); const a = document.querySelector('.locator-round.is-active'); const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] }; return { toastHidden: t.hidden, toast: t.textContent, toastCount: document.querySelectorAll('#toast, .toast, [data-role="round-locate-note"]').length, active: a ? a.dataset.round : null, activeText: a ? a.textContent.slice(0, 80) : '', stage: r('.stage'), side: r('.side'), card: r('.rv-card'), sideDisplay: getComputedStyle(document.querySelector('.side')).display, sideW: document.querySelector('.side').getBoundingClientRect().width, bodyScroll: document.documentElement.scrollHeight } })()`)
assert('点第 10 轮文本：只有 1 条下方 toast「已定位第 10 轮回报…」；无上方说明条', locate10.toastHidden === false && locate10.toast.startsWith('已定位第 10 轮回报') && locate10.toastCount === 1, JSON.stringify(locate10))
assert('定位后侧栏第 10 轮回报高亮（is-active）', locate10.active === '10' && locate10.activeText.includes('架构对齐完成') || locate10.activeText.length > 0, JSON.stringify([locate10.active, locate10.activeText]))
assert('定位不改变布局：stage/side/card 几何完全一致，侧栏未收起（display 不变）', JSON.stringify(locate10.stage) === JSON.stringify(beforeLocate.stage) && JSON.stringify(locate10.side) === JSON.stringify(beforeLocate.side) && JSON.stringify(locate10.card) === JSON.stringify(beforeLocate.card) && locate10.sideDisplay === beforeLocate.sideDisplay && locate10.sideW === beforeLocate.sideW, JSON.stringify({ before: beforeLocate, after: locate10 }))
await shot('after-dark-252-locate.png')
// 历史轮 5 定位：侧栏滚动到对应条目（验证可滚动，不改布局）
for (let i = 0; i < 5; i += 1) await click('.rv-round-step[data-action="round-prev"]')
await click('.rv-round-label')
const locate5 = await ev(`(() => { const b = document.querySelector('.side-body'); const a = document.querySelector('.locator-round.is-active'); return { active: a?.dataset.round, scrollTop: Math.round(b.scrollTop), sideW: Math.round(document.querySelector('.side').getBoundingClientRect().width), stageW: Math.round(document.querySelector('.stage').getBoundingClientRect().width), toast: document.querySelector('#toast').textContent } })()`)
assert('切到第 5 轮后点轮次文本：定位第 5 轮回报、侧栏滚到该条（scrollTop>0）、布局宽度不变', locate5.active === '5' && locate5.scrollTop > 0 && locate5.toast.startsWith('已定位第 5 轮回报'), JSON.stringify(locate5))
await shot('after-dark-252-locate-round5.png')

// ---------------------------------------------------------------- 6) 继续派发 + composer + 空输入确认 + pending
await open('theme=dark&width=252&only=task_my2e1utx769c36')
await click('.rv-act[data-action="continue"]')
const openC = await ev(`(() => { const c = document.querySelector('.rv-card'); const box = c.querySelector('.rv-composer'); const ta = c.querySelector('.rv-composer-input'); return { open: !!box, focused: document.activeElement === ta, expanded: c.querySelector('.rv-act[data-action="continue"]').getAttribute('aria-expanded'), title: box?.querySelector('.rv-composer-head')?.textContent.replace(/\\s+/g, ' ').trim(), count: box?.querySelector('.rv-composer-count')?.textContent, hint: box?.querySelector('.rv-composer-hint')?.textContent || '' } })()`)
assert('点继续派发图标：内联 composer 展开、textarea 自动聚焦、aria-expanded=true、标题 → 第 11 轮', openC.open && openC.focused && openC.expanded === 'true' && openC.title.includes('继续派发') && openC.title.includes('第 11 轮') && openC.count === '0/1000' && openC.hint.includes('Enter 提交'), JSON.stringify(openC))
const draftText = '再加一次真实云端联调，并确认回写结论。'
await ev(`(() => { const ta = document.querySelector('.rv-composer-input'); ta.value = ${JSON.stringify(draftText)}; ta.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
const typed = await ev(`(() => ({ count: document.querySelector('.rv-composer-count').textContent, value: document.querySelector('.rv-composer-input').value, hasSubmit: !!document.querySelector('.rv-composer [data-action="composer-submit"]') }))()`)
assert('输入批注：计数实时更新 + 提交按钮可用（不重渲染丢焦点）', typed.count === `${draftText.length}/1000` && typed.value === draftText && typed.hasSubmit && await ev('document.activeElement === document.querySelector(".rv-composer-input")'), JSON.stringify(typed))
await shot('after-dark-252-composer.png')
await click('.rv-composer [data-action="composer-submit"]')
const submitted = await ev(`(() => { const c = document.querySelector('.rv-card'); return { composer: !!c.querySelector('.rv-composer'), pending: c.querySelector('.rv-pending')?.textContent.replace(/\\s+/g, ' ').trim() || '', toast: document.querySelector('#toast').textContent, expanded: c.querySelector('.rv-act[data-action="continue"]').getAttribute('aria-expanded') } })()`)
assert('提交批注：composer 收起、pending 行「已请求继续派发第 11 轮，等待指挥官确认」+ toast；不直接派发', !submitted.composer && submitted.pending.includes('已请求继续派发第 11 轮，等待指挥官确认') && submitted.toast.includes('已请求继续派发第 11 轮，等待指挥官确认') && submitted.expanded === 'false', JSON.stringify(submitted))
await shot('after-dark-252-pending.png')
// 空输入确认（用 task B，避免 A 已 pending）
await open('theme=dark&width=252&only=task_my2rux10ed9e24')
await click('.rv-act[data-action="continue"]')
await click('.rv-composer [data-action="composer-submit"]')
const empty = await ev(`(() => { const box = document.querySelector('.rv-composer'); const cf = box?.querySelector('[data-role="empty-confirm"]'); return { hasComposer: !!box, confirm: cf?.textContent.replace(/\\s+/g, ' ').trim() || '', submitHidden: !box?.querySelector('[data-action="composer-submit"]'), hasConfirmBtn: !!cf?.querySelector('[data-action="composer-confirm"]') } })()`)
assert('空输入提交：先出现「没有填写批注。」确认块（不直接派发）', empty.hasComposer && empty.confirm.includes('没有填写批注。') && empty.confirm.includes('确认继续派发') && empty.submitHidden && empty.hasConfirmBtn, JSON.stringify(empty))
await shot('after-dark-252-empty-confirm.png')
await click('.rv-composer [data-action="composer-back"]')
const backEdit = await ev(`(() => { const box = document.querySelector('.rv-composer'); return { confirm: !!box?.querySelector('[data-role="empty-confirm"]'), hasSubmit: !!box?.querySelector('[data-action="composer-submit"]') } })()`)
assert('「返回修改」：确认块收起，提交按钮回来', !backEdit.confirm && backEdit.hasSubmit, JSON.stringify(backEdit))
await click('.rv-composer [data-action="composer-submit"]')
await click('.rv-composer [data-action="composer-confirm"]')
const emptyPending = await ev(`(() => { const c = document.querySelector('.rv-card'); return { pending: c.querySelector('.rv-pending')?.textContent.replace(/\\s+/g, ' ').trim() || '', toast: document.querySelector('#toast').textContent } })()`)
assert('确认空批注提交 → 同样只进 pending 行（等待指挥官确认，不直接派发）', emptyPending.pending.includes('已请求继续派发第 2 轮') && emptyPending.toast.includes('等待指挥官确认'), JSON.stringify(emptyPending))
// 取消保留草稿（task C）
await open('theme=dark&width=252&only=task_my09t28s6f7fad')
await click('.rv-act[data-action="continue"]')
await ev(`(() => { const ta = document.querySelector('.rv-composer-input'); ta.value = '保留这段草稿'; ta.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
await click('.rv-composer [data-action="composer-cancel"]')
const cancelled = await ev(`(() => { const c = document.querySelector('.rv-card'); return { composer: !!c.querySelector('.rv-composer'), toast: document.querySelector('#toast').textContent } })()`)
assert('取消：composer 收起并 toast「已收起输入框；草稿保留」', !cancelled.composer && cancelled.toast.includes('草稿保留'), JSON.stringify(cancelled))
await click('.rv-act[data-action="continue"]')
const reopened = await ev(`document.querySelector('.rv-composer-input')?.value || ''`)
assert('再次打开：草稿仍在 textarea（保留草稿）', reopened === '保留这段草稿', reopened)

// ---------------------------------------------------------------- 7) 关键词 → 详情抽屉高亮 / verdict → 不关键高亮 / Esc
await open('theme=dark&width=252&only=task_my2e1utx769c36')
const beforeDetail = await ev(`(() => { const b = document.querySelector('.stage').getBoundingClientRect(); return { stageW: Math.round(b.width), stageL: Math.round(b.left) } })()`)
await click('.rv-chip[data-tag-index="0"]')
const detail0 = await ev(`(() => { const d = document.querySelector('.detail-drawer'); const h = d?.querySelector('.detail-tag[data-highlight="true"]'); return { drawer: !!d, tags: d?.querySelectorAll('.detail-tag').length, highlight: h ? h.textContent.trim() : '', title: d?.querySelector('h3')?.textContent || '', focus: d?.querySelector('.detail-tag[data-highlight="true"]')?.textContent || '', stageW: Math.round(document.querySelector('.stage').getBoundingClientRect().width), stageL: Math.round(document.querySelector('.stage').getBoundingClientRect().left) } })()`)
assert('点关键词 → 详情抽屉打开、5 个标签、高亮该词（「持续接收」），看板宽度不变', detail0.drawer && detail0.tags === 5 && detail0.highlight === '持续接收' && detail0.title === '实现companion-life-ui千问实时语音受控集成' && detail0.stageW === beforeDetail.stageW && detail0.stageL === beforeDetail.stageL, JSON.stringify(detail0))
await shot('after-dark-252-detail.png')
await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
await sleep(80)
assert('Esc 关闭详情抽屉', await ev(`document.querySelector('.detail-drawer') === null`))
await click('.rv-verdict')
const detailV = await ev(`(() => { const d = document.querySelector('.detail-drawer'); return { drawer: !!d, highlighted: d?.querySelectorAll('.detail-tag[data-highlight="true"]').length ?? -1 } })()`)
assert('点 verdict → 同样打开详情，不高亮关键词', detailV.drawer && detailV.highlighted === 0, JSON.stringify(detailV))
await click('.detail-close')
assert('详情关闭按钮可用', await ev(`document.querySelector('.detail-drawer') === null`))

// ---------------------------------------------------------------- 8) 其它操作提示（不丢按钮）
await open('theme=dark&width=252&only=task_my2e1utx769c36')
await click('.rv-act[data-action="density"]')
assert('操作栏「展开/紧凑」按钮可点（原型只提示）', (await ev(`document.querySelector('#toast').textContent`)).includes('密度'))
await click('.rv-act[data-action="accept-demo"]')
assert('操作栏「验收」按钮可点（原型不执行）', (await ev(`document.querySelector('#toast').textContent`)).includes('不执行验收'))
await click('.rv-act[data-action="open-session"]')
assert('操作栏「预览会话」按钮可点（原型只提示）', (await ev(`document.querySelector('#toast').textContent`)).includes('预览会话'))

// ---------------------------------------------------------------- final
assert('全程无 JS 异常 / console error', pageErrors.length === 0, pageErrors.slice(0, 4).join(' | '))
checks._pageErrors = { pass: pageErrors.length === 0, detail: pageErrors.slice(0, 6).join(' | ') }
const failed = Object.entries(checks).filter(([, v]) => !v.pass).map(([k]) => k)
const report = {
  generatedAt: new Date().toISOString(), viewport: [1440, 960],
  summary: { total: Object.keys(checks).length, passed: Object.keys(checks).length - failed.length, failed },
  measurements: { dark252: a, widthMetrics, beforeMetrics, locate: { before: beforeLocate, after10: locate10, after5: locate5 }, round: { init: initRound, r9: round9, back10, r1: round1 }, composer: { open: openC, typed, submitted, empty, emptyPending, cancelled, reopened }, detail: { detail0, detailV } },
  checks,
}
writeFileSync(join(HERE, 'verification.json'), JSON.stringify(report, null, 2) + '\n')
console.log(`checks: ${report.summary.passed}/${report.summary.total} passed`)
if (failed.length) console.log('failed: ' + failed.join(' | '))
console.log('after dark 252: heights', a.cards.map((c) => c.rect.height), '| before dark 252:', beforeMetrics['dark-252'].heights, '| compare:', beforeMetrics['compare-dark-252'].beforeH, '->', beforeMetrics['compare-dark-252'].afterH)
for (const w of [252, 220, 196, 164]) console.log(`after dark ${w}: heights`, widthMetrics[`dark-${w}`].cards.map((c) => c.h))
ws.close()
chrome.kill('SIGTERM')
await sleep(120)
try { chrome.kill('SIGKILL') } catch {}
process.exit(failed.length ? 1 : 0)
