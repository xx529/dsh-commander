#!/usr/bin/env node
/**
 * 任务卡多关系原型自检：CDP 驱动无头 Chrome，打开原型并断言交互/载体/五态矩阵。
 *
 * 用法：
 *   node probe.mjs
 *   node probe.mjs --base 'file:///…/index.html' --json 1
 *   node probe.mjs --eval 'document.querySelectorAll(".card").length'
 */
import { spawn } from 'node:child_process'

const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const BASE = argOf('--base', new URL('./index.html', import.meta.url).href)
const PORT = Number(argOf('--port', '9452'))
const USER_DATA = argOf('--user-data-dir', '/tmp/dsh-commander-board-relations-probe')
const CHROME = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const EXPR = argOf('--eval', null)
const AS_JSON = argOf('--json', '0') === '1'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  '--window-size=1440,900', '--remote-allow-origins=*', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr += String(chunk) })
const fetchJson = async (path) => {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`)
  return response.json()
}
let version
for (let i = 0; i < 80; i += 1) {
  try { version = await fetchJson('/json/version'); break } catch { await sleep(250) }
}
if (version === undefined) { console.error(stderr.slice(-2000)); chrome.kill('SIGKILL'); process.exit(3) }
let target
for (let i = 0; i < 40; i += 1) {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
    if (response.ok) { target = await response.json(); break }
  } catch { /* retry */ }
  await sleep(250)
}
if (target?.webSocketDebuggerUrl === undefined) { console.error('cannot create page target'); chrome.kill('SIGKILL'); process.exit(3) }
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
let seq = 0
const pending = new Map()
ws.onmessage = (message) => {
  let data
  try { data = JSON.parse(typeof message.data === 'string' ? message.data : String(message.data)) } catch { return }
  if (data.id !== undefined) {
    const entry = pending.get(data.id)
    if (entry !== undefined) { pending.delete(data.id); entry.resolve(data) }
  }
}
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++seq
  pending.set(id, { resolve })
  ws.send(JSON.stringify({ id, method, params }))
})
await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: 1440, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 900,
})

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression: `(async () => { ${expression} })()`,
    returnByValue: true,
    awaitPromise: true,
  })
  if (result.result?.exceptionDetails !== undefined) {
    throw new Error(result.result.exceptionDetails.text + ': ' + JSON.stringify(result.result.exceptionDetails.exception?.description ?? ''))
  }
  return result.result?.result?.value
}

async function open(url) {
  await send('Page.navigate', { url })
  for (let i = 0; i < 40; i += 1) {
    try {
      const ready = await evaluate('return window.__protoReady === true')
      if (ready === true) break
    } catch { /* navigating */ }
    await sleep(100)
  }
  await sleep(220)
}

if (EXPR !== null) {
  await open(BASE)
  const value = await evaluate(EXPR)
  console.log(JSON.stringify(value, null, 2))
  ws.close()
  chrome.kill('SIGKILL')
  process.exit(0)
}

const results = []
function check(name, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual)
  results.push({ name, ok, expected, actual })
  if (!ok) console.log(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`)
}

try {
  // 1) 三套方案都能打开；卡片只有一种载体。
  for (const variant of ['A', 'B', 'C']) {
    await open(`${BASE}?variant=${variant}`)
    const info = await evaluate(`
      const s = window.__relations.status()
      const cards = [...document.querySelectorAll('#columns .card')]
      return {
        cards: s.cards, rails: s.rails, rows: document.querySelectorAll('.rel-row').length, seals: s.seals,
        dashedOutlines: cards.filter(c => getComputedStyle(c).outlineStyle.includes('dashed')).length,
        variant: document.querySelector('#app').dataset.variant,
        relationCards: cards.filter(c => Number(c.dataset.relCount) > 0).length,
      }
    `)
    check(`${variant} 看板 24 张`, 24, info.cards)
    check(`${variant} 卡片不使用虚线外框`, 0, info.dashedOutlines)
    check(`${variant} 卡片有 22 张带关系`, 22, info.relationCards)
    if (variant === 'A') check('A 载体是关系轨', info.relationCards, info.rails)
    if (variant === 'B') check('B 载体是关系行', info.relationCards, info.rows)
    if (variant === 'C') check('C 载体是封印', info.relationCards, info.seals)
  }

  // 2) 三关系锚点：载体数量与内容。
  await open(`${BASE}?variant=A`)
  const aTriple = await evaluate(`
    window.__relations.activate('T-104')
    const card = document.querySelector('.card[data-id="T-104"]')
    const segs = [...card.querySelectorAll('.rel-seg')].map(s => getComputedStyle(s).backgroundColor)
    const s = window.__relations.status()
    return { segs, group: s.group, dim: s.dim, anchor: s.anchor, popOpen: s.popOpen, summary: s.groupSummary }
  `)
  check('A 锚点 3 段轨', 3, aTriple.segs.length)
  check('A 整组 8 张', 8, aTriple.group)
  check('A 组外 16 张暗淡', 16, aTriple.dim)
  check('A 锚点唯一', 1, aTriple.anchor)
  check('A 悬停清单打开', true, aTriple.popOpen)
  check('A 摘要含整组 8 张', true, aTriple.summary.includes('整组 8 张'))

  await open(`${BASE}?variant=B`)
  const bTriple = await evaluate(`
    window.__relations.activate('T-104')
    const card = document.querySelector('.card[data-id="T-104"]')
    const row = card.querySelector('.rel-row')
    const drawer = card.querySelector('.rel-drawer')
    const s = window.__relations.status()
    return {
      tokens: row.querySelectorAll('.rel-token').length,
      drawerRows: drawer.querySelectorAll('.rel-drow').length,
      drawerVisible: getComputedStyle(drawer).display !== 'none',
      group: s.group, dim: s.dim,
    }
  `)
  check('B 锚点 3 枚 token', 3, bTriple.tokens)
  check('B 展开 3 行', 3, bTriple.drawerRows)
  check('B 抽屉可见', true, bTriple.drawerVisible)
  check('B 整组 8 张', 8, bTriple.group)
  check('B 组外 16 张暗淡', 16, bTriple.dim)

  await open(`${BASE}?variant=C`)
  const cTriple = await evaluate(`
    window.__relations.activate('T-104')
    const card = document.querySelector('.card[data-id="T-104"]')
    const seal = card.querySelector('.rel-seal')
    const s = window.__relations.status()
    return {
      count: seal.dataset.count,
      bars: seal.querySelectorAll('.rel-seal-bars i').length,
      number: seal.querySelector('.rel-seal-num').textContent,
      inspectorOpen: s.inspectorOpen,
      group: s.group, dim: s.dim,
    }
  `)
  check('C 锚点封印数字 3', '3', cTriple.number)
  check('C 锚点 3 段微条', 3, cTriple.bars)
  check('C 检视栏打开', true, cTriple.inspectorOpen)
  check('C 整组 8 张', 8, cTriple.group)
  check('C 组外 16 张暗淡', 16, cTriple.dim)

  // 3) 单/双关系：载体数量随关系种类增长，不新增第二个载体。
  for (const [variant, selector] of [['A', '.rel-rail'], ['B', '.rel-row'], ['C', '.rel-seal']]) {
    await open(`${BASE}?variant=${variant}`)
    const counts = await evaluate(`
      const pick = id => document.querySelector('.card[data-id="' + id + '"]')
      const kinds = id => Number(pick(id).dataset.relCount)
      return {
        single: kinds('T-101'), dual: kinds('T-102'), triple: kinds('T-104'),
        carriers: [...document.querySelectorAll('${selector}')].length,
        multiCarriers: [...document.querySelectorAll('.card[data-rel-count="3"] ${selector}')].length,
      }
    `)
    check(`${variant} 单关系种类 1`, 1, counts.single)
    check(`${variant} 双关系种类 2`, 2, counts.dual)
    check(`${variant} 三关系种类 3`, 3, counts.triple)
    check(`${variant} 三关系卡仍只有一个载体`, 1, counts.multiCarriers)
  }

  // 4) 键盘 focus 与 BFS 整组联动。
  await open(`${BASE}?variant=A`)
  const focusInfo = await evaluate(`
    const card = document.querySelector('.card[data-id="T-104"]')
    card.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await new Promise(r => setTimeout(r, 200))
    const s = window.__relations.status()
    return { group: s.group, dim: s.dim, anchor: s.anchor, active: document.querySelector('#app').dataset.active }
  `)
  check('键盘 focus 触发整组 8 张', 8, focusInfo.group)
  check('键盘 focus 触发组外暗淡', 16, focusInfo.dim)
  check('键盘 focus 触发锚点', 1, focusInfo.anchor)
  check('键盘 focus 设置 active', 'true', focusInfo.active)

  // 5) 五态矩阵：每套方案都有 5 格，且组高亮/暗淡同时出现。
  for (const variant of ['A', 'B', 'C']) {
    await open(`${BASE}?lab=1&variant=${variant}`)
    const lab = await evaluate(`
      const cells = [...document.querySelectorAll('.lab-cell')]
      const groupCell = cells.find(c => c.querySelector('.lab-cell-title')?.textContent === '组高亮')
      const dimCell = cells.find(c => c.querySelector('.lab-cell-title')?.textContent === '暗淡')
      return {
        cells: cells.length,
        titles: cells.map(c => c.querySelector('.lab-cell-title')?.textContent),
        groupCards: groupCell ? groupCell.querySelectorAll('.card.is-group').length : 0,
        groupOutsidersDim: groupCell ? groupCell.querySelectorAll('.card.is-dim').length : 0,
        dimCards: dimCell ? dimCell.querySelectorAll('.card.is-dim').length : 0,
        dimGrouped: dimCell ? dimCell.querySelectorAll('.card.is-group').length : 0,
      }
    `)
    check(`lab ${variant} 五格`, 5, lab.cells)
    check(`lab ${variant} 五态标题`, ['单关系', '双关系', '三关系', '组高亮', '暗淡'], lab.titles)
    check(`lab ${variant} 组高亮 3 张`, 3, lab.groupCards)
    check(`lab ${variant} 组内无暗淡`, 0, lab.groupOutsidersDim)
    check(`lab ${variant} 暗淡 1 张`, 1, lab.dimCards)
    check(`lab ${variant} 暗淡格仍有组内卡`, 2, lab.dimGrouped)
  }

  // 6) 扩展第 4 种关系：不改版式，载体自动多一段/少一个 token/多一段微条。
  await open(`${BASE}?variant=A&extra=1`)
  const extraA = await evaluate(`
    window.__relations.activate('T-104')
    const card = document.querySelector('.card[data-id="T-104"]')
    return {
      rels: window.__relations.relations,
      kinds: card.dataset.relKinds.split(' ').length,
      segs: card.querySelectorAll('.rel-seg').length,
      legend: document.querySelectorAll('.legend-item').length,
    }
  `)
  check('扩展后注册 4 类关系', 4, extraA.rels.length)
  check('扩展后锚点 4 种关系', 4, extraA.kinds)
  check('A 扩展后 4 段轨', 4, extraA.segs)

  await open(`${BASE}?variant=B&extra=1`)
  const extraB = await evaluate(`
    const card = document.querySelector('.card[data-id="T-104"]')
    return {
      tokens: card.querySelectorAll('.rel-token').length,
      more: card.querySelector('.rel-more')?.textContent ?? '',
      rows: card.querySelectorAll('.rel-drow').length,
    }
  `)
  check('B 扩展后只显示 3 枚 token', 3, extraB.tokens)
  check('B 扩展后 +1', '+1', extraB.more)
  check('B 展开仍可列出 4 行', 4, extraB.rows)

  await open(`${BASE}?variant=C&extra=1`)
  const extraC = await evaluate(`
    const card = document.querySelector('.card[data-id="T-104"]')
    return {
      number: card.querySelector('.rel-seal-num').textContent,
      bars: card.querySelectorAll('.rel-seal-bars i').length,
    }
  `)
  check('C 扩展后数字 4', '4', extraC.number)
  check('C 扩展后 4 段微条', 4, extraC.bars)

  // 7) 压力：120 张卡仍只有一种载体，且无虚线外框。
  await open(`${BASE}?variant=A&density=120`)
  const stress = await evaluate(`
    const s = window.__relations.status()
    const cards = [...document.querySelectorAll('#columns .card')]
    return {
      cards: s.cards,
      rails: s.rails,
      dashed: cards.filter(c => getComputedStyle(c).outlineStyle.includes('dashed')).length,
      columns: document.querySelectorAll('.column').length,
    }
  `)
  check('压力态 120 张卡', 120, stress.cards)
  check('压力态 5 列', 5, stress.columns)
  check('压力态不使用虚线外框', 0, stress.dashed)
  check('压力态关系轨仍按卡出现', true, stress.rails > 20 && stress.rails < 120)

  // 8) 恢复默认。
  await open(`${BASE}?variant=A`)
  const reset = await evaluate('return window.__relations.status()')
  check('默认态无整组', 0, reset.group)
  check('默认态无浮层', false, reset.popOpen)
} catch (error) {
  results.push({ name: 'probe crashed', ok: false, expected: 'no crash', actual: String(error) })
  console.log('ERROR', error)
}

const passed = results.filter(r => r.ok).length
console.log(`\n${passed}/${results.length} PASS`)
if (AS_JSON) console.log(JSON.stringify(results, null, 2))
ws.close()
chrome.kill('SIGKILL')
process.exit(results.every(r => r.ok) ? 0 : 1)
