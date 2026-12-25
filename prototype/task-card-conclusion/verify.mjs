#!/usr/bin/env node
/**
 * 原型回归（第 2 轮 · C 角标 + 底部关键词）：无头 Chrome + CDP 检查版式 / 交互 / 边界态。
 * 只读本目录静态文件；不触碰 live profile、不写 ~/.dsh、不启动应用服务。
 * 用法：node verify.mjs   → 写 verification.json
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PORT = 9583
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const USER_DATA = '/tmp/dsh-commander-conclusion-verify-r2'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  '--window-size=1440,960', '--remote-allow-origins=*', 'about:blank'
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr += String(chunk) })

let target
for (let i = 0; i < 100; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch { /* retry */ }
  await sleep(200)
}
for (let i = 0; i < 40; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }); if (r.ok) { target = await r.json(); break } } catch { /* retry */ }
  await sleep(200)
}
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
  if (data.id !== undefined) {
    const entry = pending.get(data.id)
    if (entry) { pending.delete(data.id); entry(data) }
    return
  }
  if (data.method === 'Page.loadEventFired') { const w = loadWaiters; loadWaiters = []; w.forEach((fn) => fn()) }
  if (data.method === 'Runtime.exceptionThrown') pageErrors.push(String(data.params?.exceptionDetails?.text || 'exception'))
  if (data.method === 'Runtime.consoleAPICalled' && data.params?.type === 'error') {
    pageErrors.push(data.params.args.map((arg) => String(arg.value ?? arg.description ?? '')).join(' '))
  }
}
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++seq
  pending.set(id, resolve)
  ws.send(JSON.stringify({ id, method, params }))
})
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error('evaluate failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 600))
  return r.result?.result?.value
}

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Page.bringToFront')
await send('Emulation.setDeviceMetricsOverride', {
  width: 1440, height: 960, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 960
})

const base = 'file://' + join(HERE, 'index.html')
async function open(q) {
  const loaded = new Promise((resolve) => loadWaiters.push(resolve))
  await send('Page.navigate', { url: base + '?' + q })
  await Promise.race([loaded, sleep(4000)])
  for (let i = 0; i < 80; i += 1) {
    try { if (await ev('window.__protoReady === true')) break } catch { /* navigation */ }
    await sleep(70)
  }
  await sleep(160)
}

const checks = {}
function assert(name, pass, detail = '') {
  checks[name] = { pass: Boolean(pass), detail }
  if (!pass) console.error('FAIL ' + name + ': ' + detail)
}
function eq(name, actual, expected) { assert(name, JSON.stringify(actual) === JSON.stringify(expected), `actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`) }

// 共用：一张 review 卡的几何读数（全部关键词必须可见、不溢出、不被裁）。
const READ_CARD = (id) => `(() => {
  const round=(n)=>Math.round(n*10)/10
  const card=document.querySelector('.tc-card[data-task="${id}"]')
  const kw=card.querySelector('.rc-kw'); const chips=[...card.querySelectorAll('.rc-kw-chip')]
  const kwR=kw?kw.getBoundingClientRect():null
  const tops=[...new Set(chips.map(x=>Math.round(x.getBoundingClientRect().top)))]
  return {
    cardH:round(card.getBoundingClientRect().height), cardW:round(card.getBoundingClientRect().width),
    kwH:kw?round(kwR.height):0, chips:chips.map(c=>c.querySelector('.rc-kw-text').textContent), chipCount:chips.length,
    rows:tops.length, heights:chips.map(c=>round(c.getBoundingClientRect().height)),
    wrapped:chips.filter(c=>c.getBoundingClientRect().height>24).length,
    inBounds: !!kwR && chips.every(c=>c.getBoundingClientRect().right<=kwR.right+0.6 && c.getBoundingClientRect().left>=kwR.left-0.6),
    clipped: chips.filter(c=>c.scrollWidth>c.clientWidth+1).length,
    kwScroll: kw?kw.scrollHeight>kw.clientHeight+1:false,
    verdict: card.querySelector('.tc-flags .rc-verdict-text')?.textContent.trim()||'',
    verdictTone: card.querySelector('.tc-flags .rc-verdict')?.dataset.tone||'',
    hasMore: !!card.querySelector('.rc-more'),
    emptyHint: card.querySelector('.rc-kw-empty')?.textContent.trim()||''
  }
})()`

// ------------------------------------------------------------------ 1. 252 默认
await open('theme=dark&width=252&mode=structured&viewport=desktop')
const a = await ev(`(() => {
  const round=(n)=>Math.round(n*10)/10
  const cards=[...document.querySelectorAll('.tc-card[data-kind="review"]')]
  const card=cards[0]
  const kw=card.querySelector('.rc-kw'); const chips=[...card.querySelectorAll('.rc-kw-chip')]
  const kwR=kw.getBoundingClientRect(); const tops=[...new Set(chips.map(x=>Math.round(x.getBoundingClientRect().top)))]
  const inBounds=chips.every(c=>c.getBoundingClientRect().right<=kwR.right+0.6 && c.getBoundingClientRect().left>=kwR.left-0.6)
  const iconEl=chips[0].querySelector('.rc-kw-icon')
  const iconColor=iconEl?getComputedStyle(iconEl).color:''
  const firstText=chips[0].querySelector('.rc-kw-text')
  const iconGap=round(firstText.getBoundingClientRect().left - iconEl.getBoundingClientRect().right)
  const toneTextColors={}
  for (const ch of document.querySelectorAll('.rc-kw-chip')) {
    const tn=ch.dataset.tone
    if (!(tn in toneTextColors)) toneTextColors[tn]=getComputedStyle(ch.querySelector('.rc-kw-text')).color
  }
  const iconNames=[...document.querySelectorAll('.rc-kw-chip .rc-kw-icon')].map(n=>n.dataset.icon)
  const iconTones=[...document.querySelectorAll('.rc-kw-chip .rc-kw-icon')].map(n=>n.dataset.tone)
  const dotCount=document.querySelectorAll('.rc-kw-dot').length
  const chipBg=getComputedStyle(chips[0]).backgroundColor
  const chipTextColor=getComputedStyle(chips[0].querySelector('.rc-kw-text')).color
  const foot=card.querySelector('.tc-foot'); const identity=card.querySelector('.tc-identity')
  const kwBeforeFoot = (kw.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  const kwAfterIdentity = identity !== null && (identity.compareDocumentPosition(kw) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  const kwNextSibling = kw.nextElementSibling === foot
  const kwInFoot = foot.contains(kw)
  const footBorderTop = getComputedStyle(foot).borderTopWidth
  const kwCS=getComputedStyle(kw)
  const kwBorderTop = kwCS.borderTopWidth
  const kwBorderRight=kwCS.borderRightWidth, kwBorderBottom=kwCS.borderBottomWidth, kwBorderLeft=kwCS.borderLeftWidth, kwBorderRadius=kwCS.borderTopLeftRadius, kwBg=kwCS.backgroundColor, kwPadding=kwCS.padding, kwMarginTop=kwCS.marginTop, kwBoxed=kw.classList.contains('rc-kw--board'), kwRole=kw.getAttribute('role'), kwAria=kw.getAttribute('aria-label')||''
  const kwBoxCount=document.querySelectorAll('.rc-kw--board').length
  const h=card.getBoundingClientRect().height
  if(kw) kw.style.display='none'
  const badge=card.querySelector('.tc-flags .rc-verdict')
  if(badge) badge.style.display='none'
  const hNo=card.getBoundingClientRect().height
  return {
    count: cards.length,
    totalChips: document.querySelectorAll('.rc-kw-chip').length,
    cardW:round(card.getBoundingClientRect().width), cardH:round(h), deltaH:round(h-hNo),
    kwH:round(kwR.height), rows:tops.length,
    chips:chips.map(c=>c.querySelector('.rc-kw-text').textContent), visible:chips.filter(c=>!c.hidden).length,
    inBounds,
    moreEls:document.querySelectorAll('.rc-more').length,
    popEls:document.querySelectorAll('.rc-pop').length,
    plusTexts:[...document.querySelectorAll('.tc-card *')].filter(e=>e.children.length===0 && /^\\+\\d+$/.test((e.textContent||'').trim())).length,
    verdict:card.querySelector('.tc-flags .rc-verdict-text').textContent.trim(),
    hasCornerBadge:!!card.querySelector('.tc-flags .rc-verdict--c'),
    titleText:card.querySelector('.tc-title').textContent.trim(),
    unread:!!card.querySelector('.tc-badge[data-tone="unread"]'),
    iconColor, iconGap, toneTextColors, iconNames, iconTones, dotCount, chipBg, chipTextColor,
    kwBeforeFoot, kwAfterIdentity, kwNextSibling, kwInFoot, footBorderTop, kwBorderTop, kwBorderRight, kwBorderBottom, kwBorderLeft, kwBorderRadius, kwBg, kwPadding, kwMarginTop, kwBoxed, kwRole, kwAria, kwBoxCount,
    hScroll: document.documentElement.scrollWidth>innerWidth || document.querySelector('.stage').scrollWidth>document.querySelector('.stage').clientWidth+1
  }
})()`)
eq('真实待验收卡 7 张', a.count, 7)
eq('全部直列：28 个关键词标签都渲染出来了（4+5+3+5+3+4+4）', a.totalChips, 28)
assert('卡宽 ≈252', a.cardW > 248 && a.cardW < 255, String(a.cardW))
assert('第 1 张卡：4 个关键词全部可见（无隐藏、无 +N）', a.chips.length === 4 && a.visible === 4, JSON.stringify(a.chips))
assert('第 1 张卡：标签行自然换行为 2 行', a.rows === 2, String(a.rows))
assert('关键词标签都在关键词块边界内，不溢出/不裁切', a.inBounds, `${a.inBounds}`)
assert('页面里没有任何 +N / 展开浮层 / 收起控件', a.moreEls === 0 && a.popEls === 0 && a.plusTexts === 0, JSON.stringify([a.moreEls, a.popEls, a.plusTexts]))
assert('角标徽章在标题右上角：5/5', a.hasCornerBadge && a.verdict === '5/5', a.verdict)
assert('首张未读徽标仍与角标共存', a.unread === true)
assert('1440 无横向滚动', a.hScroll === false)
assert('关键词块在身份区之后、.tc-foot 发丝分割线之前（DOM 顺序）', a.kwAfterIdentity && a.kwBeforeFoot && a.kwNextSibling && !a.kwInFoot, JSON.stringify([a.kwAfterIdentity, a.kwBeforeFoot, a.kwNextSibling, a.kwInFoot]))
assert('第 12 轮：关键词区有外围框（四边 1px 描边 + 圆角 7px + 浅底 + padding 4px 7px，无额外 margin）', a.kwBoxed === true && a.kwBorderTop === '1px' && a.kwBorderRight === '1px' && a.kwBorderBottom === '1px' && a.kwBorderLeft === '1px' && a.kwBorderRadius === '7px' && a.kwBg !== 'rgba(0, 0, 0, 0)' && a.kwPadding === '4px 7px' && a.kwMarginTop === '0px', JSON.stringify({boxed:a.kwBoxed,border:[a.kwBorderTop,a.kwBorderRight,a.kwBorderBottom,a.kwBorderLeft],radius:a.kwBorderRadius,bg:a.kwBg,padding:a.kwPadding,marginTop:a.kwMarginTop}))
assert('第 12 轮：7 张有词 review 卡都有外框，且框就是原关键词 role=group 容器（不新增内层）', a.kwBoxCount === 7 && a.kwRole === 'group' && a.kwAria.includes('结论关键词'), JSON.stringify({count:a.kwBoxCount,role:a.kwRole,aria:a.kwAria}))
assert('发丝分割线仍在关键词下方：.tc-foot 保留 1px border-top；关键词外框是独立区块（仍在 foot 之前、不是 foot）', a.footBorderTop === '1px' && a.kwBeforeFoot && a.kwNextSibling === true && a.kwInFoot === false, JSON.stringify({foot:a.footBorderTop,kwBeforeFoot:a.kwBeforeFoot,kwNextSibling:a.kwNextSibling,kwInFoot:a.kwInFoot}))
assert('新关键词视觉：有浅底 + tone ICON（非透明/非纯文字）', a.chipBg !== 'rgba(0, 0, 0, 0)' && a.iconColor !== 'rgba(0, 0, 0, 0)' && a.iconColor !== a.chipTextColor, `${a.chipBg} / icon=${a.iconColor} text=${a.chipTextColor}`)
assert('全部关键词只渲染 tone ICON：28 个 icon、0 个旧圆点', a.iconNames.length === 28 && a.dotCount === 0, `icons=${a.iconNames.length} dots=${a.dotCount}`)
const toneIconMap = Object.fromEntries(['positive', 'neutral', 'warn', 'risk'].map(tone => [tone, a.iconNames[a.iconTones.indexOf(tone)]]))
assert('四种 tone 的 ICON 映射：positive=check / neutral=info / warn=alert / risk=cross', JSON.stringify(toneIconMap) === JSON.stringify({ positive: 'check', neutral: 'info', warn: 'alert', risk: 'cross' }), JSON.stringify(toneIconMap))
assert('新增高度预算：252 宽、4 词≈+50px（>30 且 <70）', a.deltaH > 30 && a.deltaH < 70, String(a.deltaH))

// ---------------------------------------------------------- 第 11 轮：icon↔text 间距 / positive 文字绿
const channelsOf = (color) => {
  const nums = (String(color).match(/-?[\d.]+/gu) ?? []).map(Number)
  return String(color).startsWith('color(') ? nums.map(v => v <= 1 ? v * 255 : v) : nums
}
const isGreenish = (color) => { const [r, g, b] = channelsOf(color); return g > r + 15 && g > b }
const tt = a.toneTextColors
assert('第 11 轮：icon 与文本间距 = 4px（v0.5.9 实测 2px，已多空 2px）', a.iconGap === 4, `gap=${a.iconGap}px`)
assert('第 11 轮：positive 文字是对应 tone 绿（G 通道占优、不再等于中性灰）', isGreenish(tt.positive) && tt.positive !== tt.neutral, JSON.stringify({ positive: tt.positive, neutral: tt.neutral }))
assert('neutral 文字保持中性；warn/risk 维持既有轻染且互不相同', !isGreenish(tt.neutral) && tt.warn !== tt.neutral && tt.risk !== tt.neutral && tt.warn !== tt.positive && tt.risk !== tt.positive, JSON.stringify(tt))
assert('icon 颜色与 positive 文字同为 tone 家族（两者都不再是中性灰）', a.iconColor !== a.chipTextColor && isGreenish(tt.positive), `icon=${a.iconColor} text=${tt.positive}`)

// ------------------------------------------------------------------ 2. 5 词 / 长词 / 各宽度
const widths = {}
for (const w of [252, 220, 196, 164]) {
  await open(`theme=dark&width=${w}&mode=structured&viewport=desktop`)
  widths[w] = await ev(`(() => {
    const round=(n)=>Math.round(n*10)/10
    const cards=[...document.querySelectorAll('.tc-card[data-kind="review"]')]
    const get=(id)=>cards.find(c=>c.getAttribute('data-task')===id)
    const five=get('task_my1kwpak58cfd5'); const chips=[...five.querySelectorAll('.rc-kw-chip')]
    const fiveR=five.getBoundingClientRect(); const kw=five.querySelector('.rc-kw'); const kwR=kw.getBoundingClientRect()
    const h=fiveR.height
    const rows=new Set(chips.map(x=>Math.round(x.getBoundingClientRect().top))).size
    const fiveAllIn=chips.every(c=>c.getBoundingClientRect().right<=kwR.right+0.6)
    const heights=cards.map(c=>round(c.getBoundingClientRect().height))
    const chipCounts=cards.map(c=>c.querySelectorAll('.rc-kw-chip').length)
    const allIn=cards.every(c=>{ const k=c.querySelector('.rc-kw'); if(!k) return true; const kr=k.getBoundingClientRect(); return [...c.querySelectorAll('.rc-kw-chip')].every(ch=>ch.getBoundingClientRect().right<=kr.right+0.6) })
    const anyClip=[...document.querySelectorAll('.rc-kw-chip')].some(c=>c.scrollWidth>c.clientWidth+1)
    const rowCounts=cards.map(c=>new Set([...c.querySelectorAll('.rc-kw-chip')].map(x=>Math.round(x.getBoundingClientRect().top))).size)
    kw.style.display='none'; const badge=five.querySelector('.tc-flags .rc-verdict'); if(badge) badge.style.display='none'
    const hNo=five.getBoundingClientRect().height
    return {
      cardW:round(cards[0].getBoundingClientRect().width),
      heights, chipCounts, rowCounts,
      five: { h:round(h), deltaH:round(h-hNo), chips:chips.map(c=>c.querySelector('.rc-kw-text').textContent), rows, allIn:fiveAllIn, clipped:chips.filter(c=>c.scrollWidth>c.clientWidth+1).length },
      allIn, anyClip,
      hScroll: document.documentElement.scrollWidth>innerWidth || document.querySelector('.stage').scrollWidth>document.querySelector('.stage').clientWidth+1
    }
  })()`)
  const m = widths[w]
  assert(`${w} 宽：卡宽 ≈${w}`, Math.abs(m.cardW - (w - 0.8)) < 2.5, String(m.cardW))
  assert(`${w} 宽：5 个关键词全部直列（不截断）`, m.five.chips.length === 5 && m.five.chips[0] === 'v0.4.18 已发布' && m.five.chips[4] === '1231 测试通过', JSON.stringify(m.five.chips))
  assert(`${w} 宽：5 词自然换行（2–5 行），全部在界内、无横向溢出`, m.five.rows >= 2 && m.five.rows <= 5 && m.five.allIn && !m.hScroll && m.allIn, JSON.stringify({ rows: m.five.rows, allIn: m.five.allIn, hScroll: m.hScroll }))
  assert(`${w} 宽：所有可见标签都完整显示（无 ellipsis 裁切）`, m.anyClip === false, JSON.stringify(m.chipCounts))
}
assert('宽度收窄时卡片确实变高（164 > 252）', widths['164'].heights[0] > widths['252'].heights[0], `${widths['164'].heights[0]} > ${widths['252'].heights[0]}`)
assert('220 宽：全部 7 张卡都有 28 个标签', widths['220'].chipCounts.reduce((s, n) => s + n, 0) === 28, JSON.stringify(widths['220'].chipCounts))
eq('各卡标签数 = 4/5/3/5/3/4/4', widths['252'].chipCounts, [4, 5, 3, 5, 3, 4, 4])

// ------------------------------------------------------------------ 3. 边界：最多 5 个 + 长词（252 & 164）
await open('theme=dark&width=252&mode=structured&viewport=desktop&boundary=1')
const bd = await ev(`(() => {
  const round=(n)=>Math.round(n*10)/10
  const cards=[...document.querySelectorAll('.tc-card[data-kind="review"]')]
  const get=(id)=>document.querySelector('.tc-card[data-task="'+id+'"]')
  const pend=get('synthetic-pending'), gap=get('synthetic-gap'), part=get('synthetic-partial'), legacy=get('synthetic-legacy'), long=get('synthetic-long')
  const longChips=[...long.querySelectorAll('.rc-kw-chip')]
  const longTexts=longChips.map(c=>c.querySelector('.rc-kw-text').textContent)
  return {
    count:cards.length,
    pendBadge:pend.querySelector('.tc-flags .rc-verdict-text')?.textContent.trim()||'', pendCornerCount:pend.querySelectorAll('.tc-flags .rc-verdict').length, pendReport:!!pend.querySelector('.tc-badge[data-tone="report"]'), pendHint:pend.querySelector('.rc-kw-empty')?.textContent.trim()||'', pendChips:pend.querySelectorAll('.rc-kw-chip').length,
    gapBadge:gap.querySelector('.tc-flags .rc-verdict-text').textContent.trim(), gapChips:gap.querySelectorAll('.rc-kw-chip').length,
    partBadge:part.querySelector('.tc-flags .rc-verdict-text').textContent.trim(), partChips:part.querySelectorAll('.rc-kw-chip').length,
    legacyBadge:legacy.querySelector('.tc-flags .rc-verdict-text').textContent.trim(), legacyHint:legacy.querySelector('.rc-kw-empty')?.textContent.trim()||'',
    longChips:longChips.length, longTexts, sixthShown:/主进程未重启/.test(long.innerText),
    longHasDidNot:long.querySelectorAll('.rc-kw-chip').length===5,
    plus:document.querySelectorAll('.rc-more').length, longH:round(long.getBoundingClientRect().height),
    boxed:document.querySelectorAll('.rc-kw--board').length, pendBox:pend.querySelector('.rc-kw--board')!==null, legacyBox:legacy.querySelector('.rc-kw--board')!==null
  }
})()`)
eq('边界样例后 12 张待验收卡', bd.count, 12)
assert('待报样例：不再显示「待整理」角标（无角标），只保留既有「待报」徽标 + 说明文字，无关键词', bd.pendCornerCount === 0 && bd.pendBadge === '' && bd.pendReport && bd.pendChips === 0 && bd.pendHint.includes('报告整理中'), JSON.stringify(bd))
assert('缺证据样例：角标「缺 1 项」+ 4 个关键词仍在', bd.gapBadge === '缺 1 项' && bd.gapChips === 4, JSON.stringify([bd.gapBadge, bd.gapChips]))
assert('部分交付样例：角标「部分交付」+ 5 个关键词', bd.partBadge === '部分交付' && bd.partChips === 5, JSON.stringify([bd.partBadge, bd.partChips]))
assert('旧记录样例：角标「4/4」+ 暂无结论标签', bd.legacyBadge === '4/4' && bd.legacyHint.includes('暂无结论标签'), JSON.stringify([bd.legacyBadge, bd.legacyHint]))
assert('上限样例：数据 6 个标签 → 只渲染前 5 个（第 6 个不出现）', bd.longChips === 5 && bd.sixthShown === false && bd.longTexts[0] === 'v0.4.18 三资产 SHA 全部一致', JSON.stringify([bd.longChips, bd.sixthShown]))
assert('边界页：没有 +N / 不需要收起', bd.plus === 0)
assert('第 12 轮：待报/旧记录无关键词时不渲染空框（无 rc-kw--board；旧记录仍是无框占位说明）', bd.pendBox === false && bd.legacyBox === false && bd.pendBox === false && bd.pendHint.includes('报告整理中') && bd.legacyHint.includes('暂无结论标签') && bd.boxed >= 4, JSON.stringify({boxed:bd.boxed,pendBox:bd.pendBox,legacyBox:bd.legacyBox}))

await open('theme=dark&width=164&mode=structured&viewport=desktop&boundary=1')
const long164 = await ev(`(() => {
  const round=(n)=>Math.round(n*10)/10
  const card=document.querySelector('.tc-card[data-task="synthetic-long"]')
  const kw=card.querySelector('.rc-kw'); const kr=kw.getBoundingClientRect()
  const chips=[...card.querySelectorAll('.rc-kw-chip')]
  return { h:round(card.getBoundingClientRect().height), kwH:round(kr.height), chips:chips.map(c=>({t:c.querySelector('.rc-kw-text').textContent,h:round(c.getBoundingClientRect().height),w:round(c.getBoundingClientRect().width)})), wrapped:chips.filter(c=>c.getBoundingClientRect().height>28).length, allIn:chips.every(c=>c.getBoundingClientRect().right<=kr.right+0.6), hScroll:document.querySelector('.stage').scrollWidth>document.querySelector('.stage').clientWidth+1 }
})()`)
assert('164 宽 + 长词：超长标签在 chip 内折成 2 行展示完整文字（不省略）', long164.wrapped >= 2 && long164.allIn && !long164.hScroll, JSON.stringify({ wrapped: long164.wrapped, allIn: long164.allIn }))
assert('164 宽 + 长词：5 个标签仍全部可见', long164.chips.length === 5, String(long164.chips.length))

// ------------------------------------------------------------------ 4. 交互：关键词/角标均无 tooltip / 详情 / Esc / 整卡
await open('theme=dark&width=252&mode=structured&viewport=desktop')
const tip = await ev(`(() => {
  const chip=document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"] .rc-kw-chip')
  chip.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))
  chip.focus()
  const focusActive=document.activeElement===chip
  chip.blur()
  const hasDataTip=chip.hasAttribute('data-tip') || chip.hasAttribute('title')
  const aria=chip.getAttribute('aria-label')||''
  const noTipEl=document.querySelector('#tip')===null && document.querySelector('[role="tooltip"]')===null
  const before=document.querySelector('.drawer')===null
  chip.click()
  const d=document.querySelector('.drawer'); const hl=document.querySelector('.dw-tag[data-highlight="true"]')
  return { noTipEl, focusActive, hasDataTip, aria, drawer:!!d, highlight:hl?hl.textContent.trim():null, locator:document.querySelector('[data-locator="true"]')?.textContent.trim()||'', accRows:document.querySelectorAll('.dw-acc-row').length, hadNoDrawerBefore:before }
})()`)
assert('第 6 轮：提示元素已删除（无 #tip / [role=tooltip]），hover/focus 关键词无 tooltip', tip.noTipEl && !tip.hasDataTip && tip.focusActive, JSON.stringify({noTipEl:tip.noTipEl,hasDataTip:tip.hasDataTip,focusActive:tip.focusActive}))
assert('关键词 aria-label 不再含 tone 含义或「点击查看完整结论」', !tip.aria.includes('点击查看') && !tip.aria.includes('事实、范围'), tip.aria)
assert('点击关键词 → 详情抽屉 + 高亮该标签 + 定位提示', tip.drawer && tip.highlight === '美东未上架风险' && tip.locator.includes('美东未上架') && tip.accRows === 5, JSON.stringify(tip))
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`)
assert('Esc 关闭详情', await ev(`document.querySelector('.drawer')===null`))

const verdictCheck = await ev(`(() => {
  const v=document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"] .tc-flags .rc-verdict')
  v.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))
  v.focus()
  const focused=document.activeElement===v
  const noTipEl=document.querySelector('#tip')===null && document.querySelector('[role="tooltip"]')===null
  const aria=v.getAttribute('aria-label')||''
  const hasTipAttr=v.hasAttribute('data-tip')||v.hasAttribute('title')||v.hasAttribute('aria-describedby')
  v.dispatchEvent(new PointerEvent('pointerout',{bubbles:true}))
  v.blur()
  const before=!!document.querySelector('.drawer')
  v.click()
  const d=!!document.querySelector('.drawer')
  const hl=!!document.querySelector('.dw-tag[data-highlight="true"]')
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
  const after=!!document.querySelector('.drawer')
  return { focused, noTipEl, aria, hasTipAttr, before, drawer:d, highlight:hl, closed:!after }
})()`)
assert('第 6 轮：角标 verdict 无 hover/focus tooltip（无 #tip / data-tip / title / aria-describedby）', verdictCheck.noTipEl && verdictCheck.focused && !verdictCheck.hasTipAttr, JSON.stringify(verdictCheck))
assert('角标 aria-label 仅简洁「验收结论：证据 5/5」，不含旧解释文案', verdictCheck.aria === '验收结论：证据 5/5', verdictCheck.aria)
assert('点击角标仍打开详情（不高亮关键词）且 Esc 可关闭', !verdictCheck.before && verdictCheck.drawer && !verdictCheck.highlight && verdictCheck.closed, JSON.stringify(verdictCheck))

// 键盘可达：focus 关键词后 Enter / Space 触发原生 button 点击 → 详情 + 高亮该词
for (const key of ['Enter', ' ']) {
  const keyName = key === ' ' ? 'Space' : 'Enter'
  const keyParams = key === ' '
    ? { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: ' ' }
    : { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' }
  const before = await ev(`(() => { const chip=document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"] .rc-kw-chip'); chip.focus(); return { active:document.activeElement===chip, hasFocus:document.hasFocus(), tag:document.activeElement.tagName, cls:document.activeElement.className } })()`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...keyParams })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...keyParams })
  await sleep(120)
  const kb = await ev(`(() => { const d=document.querySelector('.drawer'); const hl=document.querySelector('.dw-tag[data-highlight="true"]'); return { drawer:!!d, highlight:hl?hl.textContent.trim():null, locator:document.querySelector('[data-locator="true"]')?.textContent.trim()||'', active:document.activeElement?.className||'', hasFocus:document.hasFocus() } })()`)
  assert('键盘 ' + keyName + ' 聚焦关键词可触发详情并高亮该词', kb.drawer && kb.highlight === '美东未上架风险' && kb.locator.includes('美东未上架'), JSON.stringify({before,kb}))
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`)
  await sleep(50)
  assert('键盘 ' + keyName + ' 打开的详情 Esc 可关闭', await ev(`document.querySelector('.drawer')===null`))
}

const cardClick = await ev(`(() => {
  const card=document.querySelector('.tc-card[data-task="task_my1kwpak58cfd5"]')
  card.click()
  const open=!!document.querySelector('.drawer'); const text=document.querySelector('.dw-summary')?.textContent.slice(0,22)||''
  const dwTags=document.querySelectorAll('.dw-tag').length
  document.querySelector('.drawer-scrim').click()
  return { open, text, dwTags, closed:document.querySelector('.drawer')===null }
})()`)
assert('整卡点击 → 打开详情；详情含 5 个标签（与卡片一致）', cardClick.open && cardClick.text.startsWith('dsh-commander v0.4.18') && cardClick.dwTags === 5, JSON.stringify(cardClick))
assert('点遮罩关闭详情', cardClick.closed === true)

// ------------------------------------------------------------------ 5. 亮色 / 窄屏
await open('theme=light&width=252&mode=structured&viewport=desktop')
const light = await ev(`(() => {
  const chip=document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"] .rc-kw-chip')
  const kwIcon=chip.querySelector('.rc-kw-icon')
  const toneTextColors={}
  for (const ch of document.querySelectorAll('.rc-kw-chip')) { const tn=ch.dataset.tone; if (!(tn in toneTextColors)) toneTextColors[tn]=getComputedStyle(ch.querySelector('.rc-kw-text')).color }
  return { theme:document.documentElement.dataset.theme, chipBg:getComputedStyle(chip).backgroundColor, chipColor:getComputedStyle(chip).color, icon:kwIcon?.dataset.icon, iconColor:getComputedStyle(kwIcon).color, toneTextColors, bodyBg:getComputedStyle(document.body).backgroundColor }
})()`)
assert('亮色主题生效，关键词浅底/文字与暗色不同', light.theme === 'light' && light.bodyBg !== 'rgb(11, 13, 17)' && light.chipBg !== a.chipBg && light.chipColor !== a.chipTextColor, JSON.stringify(light))
assert('亮色主题：positive 文字同样是对应绿色（G 占优、不同于中性；与暗色值不同）', isGreenish(light.toneTextColors.positive) && light.toneTextColors.positive !== light.toneTextColors.neutral && light.toneTextColors.positive !== a.toneTextColors.positive, JSON.stringify(light.toneTextColors))

await open('theme=dark&width=252&mode=structured&viewport=narrow')
const mobile = await ev(`(() => {
  const round=(n)=>Math.round(n*10)/10
  const cards=[...document.querySelectorAll('.tc-card[data-kind="review"]')]
  const allChips=[...document.querySelectorAll('.rc-kw-chip')]
  const first=cards[0]
  return {
    cols:document.querySelectorAll('.column').length, reviewCol:!!document.querySelector('.column[data-column="review"]'),
    boardW:round(document.querySelector('.board-window').getBoundingClientRect().width), cardW:round(first.getBoundingClientRect().width),
    chips:allChips.length, visible:allChips.filter(c=>c.getBoundingClientRect().width>0).length,
    tapH:round(first.querySelector('.rc-kw-chip').getBoundingClientRect().height), firstRows:new Set([...first.querySelectorAll('.rc-kw-chip')].map(x=>Math.round(x.getBoundingClientRect().top))).size,
    more:document.querySelectorAll('.rc-more').length, hScroll:document.documentElement.scrollWidth>innerWidth
  }
})()`)
eq('窄屏：只留待验收一列', [mobile.cols, mobile.reviewCol], [1, true])
assert('窄屏：看板 390、卡约 350，28 个关键词全部可见', mobile.boardW === 390 && mobile.cardW > 330 && mobile.chips === 28 && mobile.visible === 28, JSON.stringify(mobile))
assert('窄屏：关键词可点高度 ≥24px，无 +N，无横向滚动', mobile.tapH >= 24 && mobile.more === 0 && mobile.hScroll === false, JSON.stringify(mobile))

// ------------------------------------------------------------------ 6. 现状两种数据模式
await open('theme=dark&width=252&mode=detail&viewport=desktop')
const detail = await ev(`(() => {
  const card=document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"]')
  return { fb:document.querySelectorAll('.rc-fb').length, chips:document.querySelectorAll('.rc-kw-chip').length, kw:document.querySelectorAll('.rc-kw').length, quote:card.querySelector('.rc-fb-quote')?.textContent.trim()||'', corner:document.querySelectorAll('.rc-verdict--c').length }
})()`)
assert('现状·拉详情：无关键词块，只有 verdict + reportSummary 首句摘录', detail.fb === 7 && detail.chips === 0 && detail.kw === 0 && detail.quote.startsWith('「直接答案：没有。') && detail.corner === 0, JSON.stringify(detail))

await open('theme=dark&width=252&mode=detail&viewport=desktop&boundary=1')
const detailPartial = await ev(`(() => ({ part:document.querySelector('.tc-card[data-task="synthetic-partial"] .rc-verdict-text').innerText.trim(), legacy:document.querySelector('.tc-card[data-task="synthetic-legacy"] .rc-fb-src')?.textContent.trim()||'' }))()`)
assert('现状·拉详情也拿不到 reportOutcome：partial 样例仍是「证据 5/5」', detailPartial.part.includes('证据 5/5'), JSON.stringify(detailPartial))

await open('theme=dark&width=252&mode=snapshot&viewport=desktop')
const snapshot = await ev(`(() => ({ fb:document.querySelectorAll('.rc-fb').length, chips:document.querySelectorAll('.rc-kw-chip').length, quotes:document.querySelectorAll('.rc-fb-quote').length, verdict:document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"] .rc-verdict-text').innerText.trim(), src:document.querySelector('.rc-fb-src')?.textContent.trim()||'' }))()`)
assert('现状·仅快照：只有证据徽章 + 说明，无关键词/无结论文字', snapshot.fb === 7 && snapshot.chips === 0 && snapshot.quotes === 0 && snapshot.verdict === '证据 5/5' && snapshot.src.includes('仅快照字段'), JSON.stringify(snapshot))

// ------------------------------------------------------------------ summary
checks._pageErrors = { pass: pageErrors.length === 0, detail: pageErrors.slice(0, 6).join(' | ') }
const failed = Object.entries(checks).filter(([, v]) => !v.pass).map(([k]) => k)
const report = {
  generatedAt: new Date().toISOString(),
  round: 'R2 · 按用户批注：C 方案角标 + 底部关键词，最多 5 个全部直列，不可收起',
  viewport: '1440x960, headless Chrome via CDP',
  summary: { total: Object.keys(checks).length, passed: Object.keys(checks).length - failed.length, failed },
  measurements: {
    'C-252-us-east': a,
    widths: Object.fromEntries(Object.entries(widths).map(([w, m]) => [w, { cardW: m.cardW, heights: m.heights, chipCounts: m.chipCounts, rowCounts: m.rowCounts, five: m.five }])),
    boundary: bd,
    long164,
    mobile
  },
  checks
}
writeFileSync(join(HERE, 'verification.json'), JSON.stringify(report, null, 2) + '\n')
console.log(`checks: ${report.summary.passed}/${report.summary.total} passed`)
if (failed.length) console.log('failed: ' + failed.join(', '))
console.log('252 us-east height:', a.cardH, 'delta:', a.deltaH, '| keywords rows:', a.rows)
for (const w of [252, 220, 196, 164]) console.log(`width ${w}: cardW`, widths[w].cardW, 'heights', JSON.stringify(widths[w].heights), 'five', JSON.stringify(widths[w].five.rows) + ' rows, delta', widths[w].five.deltaH)
ws.close()
chrome.kill('SIGTERM')
await sleep(100)
try { chrome.kill('SIGKILL') } catch { /* noop */ }
process.exit(failed.length ? 1 : 0)
