#!/usr/bin/env node
/**
 * Timeline 徽章响应式真实布局断言（Chrome CDP，不依赖 Playwright）。
 * 前置：先运行 board-work-timeline.mjs 生成 tests/artifacts/board-work-timeline/responsive.html
 * （同列 0 / 20 / 75 / 100% 四张 running + 一张 blocked 20%）。
 *
 * 断言：每一宽度/主题下徽章仍渲染；进度条 display != none、height=3、width>=24（最窄实际宽度需 >=40）；
 * top 行最后一项贴右（无尾部空白）；gap 统一；四档百分比 strong/pct 右缘完全一致；bar 宽度随卡片增宽。
 * 输出：responsive-result.json 与 responsive-*.png（可用 --out 指定目录）。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const artifactDir = resolve(here, '../../artifacts/board-work-timeline')
const pagePath = resolve(artifactDir, 'responsive.html')
const outArg = process.argv.indexOf('--out')
const outDir = outArg >= 0 ? resolve(process.argv[outArg + 1]) : artifactDir
if (!existsSync(pagePath)) {
  console.error(`[wtl-responsive] missing ${pagePath}; run board-work-timeline.mjs first`)
  process.exit(2)
}
const chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(chromePath)) {
  console.log(`[wtl-responsive] SKIP: Chrome not found at ${chromePath}`)
  process.exit(0)
}
const port = Number(process.env.DSH_COMMANDER_WTL_CHROME_PORT ?? '9491')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const checks = []
const check = (id, ok, detail = '') => { checks.push({ id, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`) }

mkdirSync(outDir, { recursive: true })
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/dshc-wtl-responsive-profile-${String(port)}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--no-sandbox',
  '--disable-dev-shm-usage', '--window-size=1440,1000', '--remote-allow-origins=*', 'about:blank',
], { stdio: 'ignore' })
let version = null
for (let i = 0; i < 100; i += 1) {
  try { version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json(); break } catch { await sleep(200) }
}
if (version === null) { console.error('[wtl-responsive] Chrome did not start'); chrome.kill('SIGKILL'); process.exit(2) }
let target = null
for (let i = 0; i < 40; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${String(port)}/json/new?about:blank`, { method: 'PUT' }); if (r.ok) { target = await r.json(); break } } catch { /* retry */ }
  await sleep(200)
}
if (target === null) { console.error('[wtl-responsive] no CDP target'); chrome.kill('SIGKILL'); process.exit(2) }
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
let seq = 0
const pending = new Map()
ws.onmessage = message => {
  let data
  try { data = JSON.parse(message.data) } catch { return }
  if (data.id === undefined) return
  const resolver = pending.get(data.id)
  if (resolver !== undefined) { pending.delete(data.id); resolver(data) }
}
const send = (method, params = {}) => new Promise(resolve => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })) })
const evaluate = async expression => {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true })
  if (response.result?.exceptionDetails !== undefined) throw new Error(JSON.stringify(response.result.exceptionDetails).slice(0, 800))
  return response.result?.result?.value
}
await send('Page.enable'); await send('Runtime.enable')

// 列宽 → 卡片外宽（column border 1×2 + column body padding 8×2 = 18px）
const scenarios = [
  { name: 'min180-dark', width: 1000, height: 1000, scheme: 'dark', columns: 180, expectCard: 162, expectGap: 4 },
  { name: 'w164-dark', width: 1000, height: 1000, scheme: 'dark', columns: 182, expectCard: 164, expectGap: 4 },
  { name: 'w196-dark', width: 1160, height: 1000, scheme: 'dark', columns: 214, expectCard: 196, expectGap: 5 },
  { name: 'w252-dark', width: 1440, height: 1000, scheme: 'dark', columns: 270, expectCard: 252, expectGap: 6 },
  { name: 'wide-dark', width: 2000, height: 1000, scheme: 'dark', columns: null, expectCard: null, expectGap: 6 },
  { name: 'min180-light', width: 1000, height: 1000, scheme: 'light', columns: 180, expectCard: 162, expectGap: 4 },
  { name: 'w196-light', width: 1160, height: 1000, scheme: 'light', columns: 214, expectCard: 196, expectGap: 5 },
  { name: 'w252-light', width: 1440, height: 1000, scheme: 'light', columns: 270, expectCard: 252, expectGap: 6 },
  { name: 'wide-light', width: 2000, height: 1000, scheme: 'light', columns: null, expectCard: null, expectGap: 6 },
]
const measurements = []
const fileUrl = pathToFileURL(pagePath).href
const measureExpression = `JSON.stringify([...document.querySelectorAll('.dshc-board-card')].filter(card => card.querySelector('.dshc-wtl-badge')).map(card => {
  const badge = card.querySelector('.dshc-wtl-badge');
  const top = badge.querySelector('.dshc-wtl-top');
  const brand = badge.querySelector('.dshc-wtl-brand');
  const bar = badge.querySelector('.dshc-wtl-bar');
  const pct = badge.querySelector('.dshc-wtl-pct');
  const strong = pct.querySelector('strong');
  const chevron = badge.querySelector('.dshc-wtl-chevron');
  const rect = element => { const r = element.getBoundingClientRect(); return { x: r.x, right: r.right, width: r.width, height: r.height } };
  const cs = getComputedStyle(card);
  return {
    id: badge.dataset.taskId, cardWidth: card.getBoundingClientRect().width,
    contentWidth: card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    badgeWidth: badge.getBoundingClientRect().width,
    top: rect(top), brand: rect(brand), bar: rect(bar), pct: rect(pct), strong: rect(strong), chevron: rect(chevron),
    barDisplay: getComputedStyle(bar).display, barMinWidth: getComputedStyle(bar).minWidth,
    pctText: pct.innerText.replace(/\\s+/gu, ''), gap: parseFloat(getComputedStyle(top).columnGap),
    brandWordDisplay: getComputedStyle(badge.querySelector('.dshc-wtl-brand-word')).display,
    strongWidth: getComputedStyle(strong).width, strongTextAlign: getComputedStyle(strong).textAlign,
  };
}))`
for (const scenario of scenarios) {
  await send('Emulation.setDeviceMetricsOverride', { width: scenario.width, height: scenario.height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scenario.scheme }] })
  await send('Page.navigate', { url: `${fileUrl}?case=${scenario.name}` })
  await sleep(350)
  if (scenario.columns !== null) {
    await evaluate(`(() => { const s = document.createElement('style'); s.id = 'wtl-responsive-test'; s.textContent = '.dshc-board-columns { grid-template-columns: repeat(5, ${String(scenario.columns)}px) !important; }'; document.head.appendChild(s); return true })()`)
    await sleep(50)
  }
  const rows = JSON.parse(await evaluate(measureExpression))
  measurements.push({ scenario, rows })
  const prefix = scenario.name
  check(`${prefix} 渲染 5 张徽章（0/20/75/100 running + blocked 20）`, rows.length === 5 && ['layout-0', 'layout-20', 'layout-75', 'layout-100', 'layout-blocked-20'].every(id => rows.some(row => row.id === id)), `count=${rows.length}`)
  const cardWidth = rows[0]?.cardWidth ?? 0
  if (scenario.expectCard !== null) check(`${prefix} 卡片外宽=${scenario.expectCard}`, Math.abs(cardWidth - scenario.expectCard) < 0.6, `actual=${cardWidth.toFixed(2)}`)
  check(`${prefix} 徽章占满卡片内容宽`, rows.every(row => Math.abs(row.badgeWidth - row.contentWidth) < 0.6), rows.map(row => `${row.badgeWidth.toFixed(1)}/${row.contentWidth.toFixed(1)}`).join(' '))
  const barsVisible = rows.every(row => row.barDisplay !== 'none' && row.bar.height === 3 && row.bar.width >= 24)
  check(`${prefix} 每张卡进度条可见且高度=3 / width>=24`, barsVisible, rows.map(row => `${row.id}:${row.barDisplay}/${row.bar.width.toFixed(1)}`).join(' '))
  if (scenario.expectCard !== null && scenario.expectCard <= 164) {
    check(`${prefix} 最窄卡进度条仍有可辨识弹性宽度（>=40px）`, rows.every(row => row.bar.width >= 40), `min=${Math.min(...rows.map(row => row.bar.width)).toFixed(1)}`)
  }
  const topSlack = rows.map(row => row.top.right - row.chevron.right)
  check(`${prefix} top 行最后一项贴右（无右侧空白）`, topSlack.every(slack => Math.abs(slack) < 0.6), topSlack.map(value => value.toFixed(2)).join(','))
  const gaps = rows.map(row => ({ g1: row.bar.x - row.brand.right, g2: row.pct.x - row.bar.right, g3: row.chevron.x - row.pct.right, expected: scenario.expectGap }))
  check(`${prefix} 品牌/进度条/百分比/箭头间距统一`, gaps.every(g => Math.abs(g.g1 - g.expected) < 0.6 && Math.abs(g.g2 - g.expected) < 0.6 && Math.abs(g.g3 - g.expected) < 0.6), JSON.stringify(gaps[0]))
  // 只比较同一 running 列的四张卡（blocked 卡在另一列，x 自然不同）。
  const runningRows = rows.filter(row => row.id !== 'layout-blocked-20')
  const pctRights = runningRows.map(row => row.pct.right)
  const strongRights = runningRows.map(row => row.strong.right)
  const spread = arr => Math.max(...arr) - Math.min(...arr)
  check(`${prefix} 0/20/75/100% 百分比右缘位置一致`, spread(pctRights) < 0.2 && spread(strongRights) < 0.2, `pct spread=${spread(pctRights).toFixed(3)} strong spread=${spread(strongRights).toFixed(3)}`)
  check(`${prefix} 百分比数值固定 3ch 右对齐且不折行`, runningRows.every(row => row.strongTextAlign === 'right' && row.strong.width === runningRows[0].strong.width) && runningRows.map(row => row.pctText).sort().join(',') === '0%,100%,20%,75%', runningRows.map(row => `${row.pctText}:${row.strong.width.toFixed(1)}`).join(' '))
  if (scenario.columns === null) {
    check(`${prefix} 宽卡进度条弹性铺满（bar>=180 且大于 100px 旧上限）`, rows.every(row => row.bar.width >= 180), `bar=${rows[0].bar.width.toFixed(1)} top=${rows[0].top.width.toFixed(1)}`)
  }
  if (scenario.name === 'w164-dark' || scenario.name === 'min180-dark') {
    check(`${prefix} 最窄时 Timeline 品牌字隐藏但图标仍在`, rows.every(row => row.brandWordDisplay === 'none' && row.brand.width === 12), `brand=${rows[0].brand.width}`)
  }
  if (scenario.name === 'w252-dark' || scenario.name === 'wide-dark') {
    check(`${prefix} Timeline 品牌字在宽于阈值时可见`, rows.every(row => row.brandWordDisplay !== 'none'), `brandWordDisplay=${rows[0].brandWordDisplay}`)
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(resolve(outDir, `responsive-${scenario.name}.png`), Buffer.from(shot.result.data, 'base64'))
}
// 宽卡（2000）bar 应明显大于 252 卡；证明 flex 随可用宽度增长，而不是停在固定上限。
const bar252 = measurements.find(m => m.scenario.name === 'w252-dark').rows[0].bar.width
const barWide = measurements.find(m => m.scenario.name === 'wide-dark').rows[0].bar.width
check('宽卡进度条随卡片增宽（wide bar > 252 bar + 50px）', barWide > bar252 + 50, `252=${bar252.toFixed(1)} wide=${barWide.toFixed(1)}`)
check('所有截图暗亮主题成对生成', scenarios.every(scenario => existsSync(resolve(outDir, `responsive-${scenario.name}.png`))))

// 浮层回归：`.dshc-wtl-bar[data-size='lg']` 的 flex:none + width:auto 仍须铺满浮层内容宽。
const openPath = resolve(artifactDir, 'open.html')
if (existsSync(openPath)) {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await send('Page.navigate', { url: `${pathToFileURL(openPath).href}?case=open` })
  await sleep(500)
  const popMetrics = JSON.parse(await evaluate(`(() => { const pop = document.querySelector('.dshc-wtl-pop'); const bar = pop?.querySelector('.dshc-wtl-bar[data-size="lg"]'); if (!pop || !bar) return 'null'; const cs = getComputedStyle(pop); const content = pop.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); return JSON.stringify({ content, bar: bar.getBoundingClientRect().width, popover: pop.getBoundingClientRect().width, text: pop.innerText.slice(0, 30) }) })()`))
  check('浮层大进度条仍铺满浮层内容宽（width:auto 回归）', popMetrics !== null && Math.abs(popMetrics.bar - popMetrics.content) < 0.6, JSON.stringify(popMetrics))
  const openShot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(resolve(outDir, 'responsive-open-dark.png'), Buffer.from(openShot.result.data, 'base64'))
}
const failed = checks.filter(item => !item.ok)
writeFileSync(resolve(outDir, 'responsive-result.json'), JSON.stringify({ checks, failed: failed.length, measurements }, null, 2))
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
ws.close(); chrome.kill('SIGTERM'); await sleep(150); try { chrome.kill('SIGKILL') } catch { /* already gone */ }
process.exit(failed.length === 0 ? 0 : 1)
