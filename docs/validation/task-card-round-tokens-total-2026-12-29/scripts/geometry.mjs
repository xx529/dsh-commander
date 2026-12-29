#!/usr/bin/env node
/**
 * 本轮 token 合计生产构建 geometry / screenshot：明暗 × 1440/1024 × 自然宽 + 强制 252/220/196/164 窄卡。
 * 断言：无横向溢出/越界子节点；running 的 token 值/title/口径正确（完整/≥/旧 Host 回退/1.2M）；
 * token 图标居中、chip 无溢出、顺序 duration→steps→tokens→context→priority 不变。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const htmlPath = resolve(process.argv[2] ?? '/tmp/dsh-commander-round-tokens/fixture.html')
const outJson = resolve(root, 'evidence/geometry.json')
const shotsDir = resolve(root, 'shots')
mkdirSync(shotsDir, { recursive: true })
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

const runningIds = ['t-total', 't-partial', 't-partial-unknown', 't-old', 't-big']
const expectedToken = {
  't-total': '20k',
  't-partial': '≥12.3k',
  't-partial-unknown': '≥5k',
  't-old': '12.3k',
  't-big': '1.2M',
}
const expectedExact = {
  't-total': '20,000 tokens',
  't-partial': '12,345 tokens',
  't-partial-unknown': '5,000 tokens',
  't-old': '12,345 tokens',
  't-big': '1,234,567 tokens',
}

const chrome = await launchChrome({ port: 9821 })
const report = { at: new Date().toISOString(), html: htmlPath, chrome: chrome.version, cases: {}, checks: { pass: 0, fail: 0 }, failures: [] }
const record = (caseId, name, ok, detail = '') => {
  report.checks[ok ? 'pass' : 'fail'] += 1
  if (!ok) report.failures.push({ case: caseId, check: name, detail })
  return { name, ok: Boolean(ok), detail }
}

try {
  for (const viewport of [1440, 1024]) {
    for (const theme of ['light', 'dark']) {
      const widths = viewport === 1440 ? ['natural', 252, 220, 196, 164] : ['natural']
      for (const width of widths) {
        const height = viewport === 1440 ? 1400 : 1500
        await chrome.setMetrics({ width: viewport, height, deviceScaleFactor: 1 })
        await chrome.setTheme(theme)
        await chrome.navigate(pathToFileURL(htmlPath).href)
        await sleep(300)
        if (width !== 'natural') {
          await chrome.evaluate(`(() => {
            const st = document.createElement('style'); st.id = 'forced-width';
            st.textContent = ${JSON.stringify(FORCED_WIDTH_CSS(width))};
            document.head.appendChild(st)
          })()`)
          await sleep(200)
        } else {
          await chrome.evaluate(`document.getElementById('forced-width')?.remove()`)
          await sleep(100)
        }
        const info = await chrome.evaluate(`(() => {
          const round = (n) => Math.round(n * 100) / 100
          const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
            const box = card.getBoundingClientRect()
            const metrics = [...card.querySelectorAll('.dshc-card-metrics .dshc-card-metric')]
            const children = [...card.querySelectorAll('*')].filter(el => {
              const b = el.getBoundingClientRect()
              if (b.width === 0) return false
              return b.left < box.left - 1 || b.right > box.right + 1
            })
            const outMetrics = metrics.filter(el => {
              const b = el.getBoundingClientRect()
              return b.left < box.left - 1 || b.right > box.right + 1 || b.top < box.top - 1 || b.bottom > box.bottom + 1
            })
            const rows = metrics.map(el => {
              const rb = el.getBoundingClientRect()
              const icon = el.querySelector(':scope > .dshc-card-metric-icon')
              const iconRect = icon?.getBoundingClientRect()
              const value = el.querySelector(':scope > .dshc-card-metric-value')
              const valueRect = value?.getBoundingClientRect()
              return {
                metric: el.dataset.metric,
                text: (el.textContent ?? '').replace(/\\s+/g, ' ').trim(),
                title: el.getAttribute('title'),
                aria: el.getAttribute('aria-label'),
                iconWrapper: icon !== null && icon !== undefined,
                iconSvg: icon?.querySelector('svg') !== null && icon?.querySelector('svg') !== undefined,
                iconCenterDelta: iconRect !== undefined && valueRect !== undefined
                  ? round((iconRect.top + iconRect.bottom) / 2 - (valueRect.top + valueRect.bottom) / 2)
                  : null,
                rect: { x: round(rb.x), y: round(rb.y), w: round(rb.width), h: round(rb.height) },
                overflow: el.scrollWidth > el.clientWidth + 1,
              }
            })
            return {
              id: card.dataset.taskId,
              status: card.dataset.status,
              width: round(box.width), height: round(box.height),
              scrollWidth: card.scrollWidth, clientWidth: card.clientWidth,
              overflowX: card.scrollWidth > card.clientWidth + 1,
              overflowChildren: children.length,
              metricOut: outMetrics.length,
              metrics: rows,
              kinds: rows.map(r => r.metric),
            }
          })
          return {
            viewport: { innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
            dark: matchMedia('(prefers-color-scheme: dark)').matches,
            cards,
          }
        })()`)
        const caseId = `${viewport}-${theme}-${width}`
        const checks = []
        checks.push(record(caseId, 'page no horizontal overflow', info.viewport.scrollWidth <= info.viewport.innerWidth + 1, `scrollW=${info.viewport.scrollWidth} innerW=${info.viewport.innerWidth}`))
        checks.push(record(caseId, '8 cards rendered', info.cards.length === 8, `cards=${info.cards.length}`))
        for (const card of info.cards) {
          checks.push(record(caseId, `${card.id} no card horizontal overflow`, !card.overflowX && card.overflowChildren === 0 && card.metricOut === 0, `scrollW=${card.scrollWidth} clientW=${card.clientWidth} children=${card.overflowChildren} metricOut=${card.metricOut} width=${card.width}`))
          const token = card.metrics.find(m => m.metric === 'tokens')
          if (runningIds.includes(card.id)) {
            checks.push(record(caseId, `${card.id} has tokens metric`, token !== undefined, card.kinds.join(',')))
            if (token !== undefined) {
              checks.push(record(caseId, `${card.id} token text`, token.text === expectedToken[card.id], `${token.text} vs ${expectedToken[card.id]}`))
              checks.push(record(caseId, `${card.id} token exact in title`, (token.title ?? '').includes(expectedExact[card.id]), token.title ?? ''))
              checks.push(record(caseId, `${card.id} token title/aria equal`, token.title === token.aria, ''))
              checks.push(record(caseId, `${card.id} token icon wrapper+svg`, token.iconWrapper && token.iconSvg, ''))
              checks.push(record(caseId, `${card.id} token icon/text center`, token.iconCenterDelta !== null && Math.abs(token.iconCenterDelta) <= 0.75, `delta=${String(token.iconCenterDelta)}`))
              checks.push(record(caseId, `${card.id} token chip no overflow`, !token.overflow, ''))
              if (card.id === 't-total' || card.id === 't-partial' || card.id === 't-partial-unknown' || card.id === 't-big') {
                checks.push(record(caseId, `${card.id} tooltip states 主会话 + 子 agent + teammate 合计`, (token.title ?? '').includes('主会话 + 子 agent + teammate 合计'), token.title ?? ''))
              }
              if (card.id === 't-old') {
                checks.push(record(caseId, `${card.id} tooltip stays old wording (no 合计 claim)`, (token.title ?? '').includes('本轮已用') && !(token.title ?? '').includes('合计'), token.title ?? ''))
              }
              if (card.id === 't-partial') checks.push(record(caseId, `${card.id} tooltip says 2 个子会话用量缺失`, (token.title ?? '').includes('2 个子会话用量缺失'), token.title ?? ''))
              if (card.id === 't-partial-unknown') checks.push(record(caseId, `${card.id} tooltip says 子会话清单不完整`, (token.title ?? '').includes('子会话清单不完整'), token.title ?? ''))
            }
            const order = ['duration', 'steps', 'tokens', 'context', 'priority'].map(k => card.kinds.indexOf(k))
            checks.push(record(caseId, `${card.id} metric order duration→steps→tokens→context→priority`, order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), card.kinds.join(',')))
          } else {
            checks.push(record(caseId, `${card.id} non-running has no tokens metric`, token === undefined, card.kinds.join(',')))
          }
        }
        const shot = width === 'natural' || width === 164
        if (shot) {
          const png = await chrome.screenshot()
          writeFileSync(resolve(shotsDir, `tokens-${viewport}-${theme}-${width}.png`), png)
        }
        report.cases[caseId] = {
          viewport: info.viewport, dark: info.dark, width,
          cards: info.cards.map(c => ({ id: c.id, width: c.width, height: c.height, kinds: c.kinds, metrics: c.metrics })),
          checks: checks.reduce((acc, c) => { acc[c.ok ? 'pass' : 'fail'] += 1; return acc }, { pass: 0, fail: 0 }),
        }
        console.log(`${caseId}: pass=${report.cases[caseId].checks.pass} fail=${report.cases[caseId].checks.fail} cards=${info.cards.length}`)
      }
    }
  }
  writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n')
  console.log(`geometry: ${report.checks.pass}/${report.checks.pass + report.checks.fail} checks passed → ${outJson}`)
  if (report.checks.fail > 0) {
    console.log('FAILURES:')
    for (const f of report.failures.slice(0, 30)) console.log(' -', JSON.stringify(f))
    process.exitCode = 1
  }
} finally {
  await chrome.close()
}
