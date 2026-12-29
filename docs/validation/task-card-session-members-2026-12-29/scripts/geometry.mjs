#!/usr/bin/env node
/**
 * 生产构建 geometry / screenshot：明暗 × 1440/1024 × 自然宽 + 强制 164/196/220/252 窄卡。
 * 用真实 lib/client.js 渲染的 fixture HTML（8 卡：both/sub only/team only/none/旧 Host）。
 * 断言：无横向溢出、无越界子节点、指标顺序/文案/图标居中、0 与缺省不渲染。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const htmlPath = resolve(process.argv[2] ?? '/tmp/dsh-commander-session-members/fixture.html')
const outJson = resolve(root, 'evidence/geometry.json')
const shotsDir = resolve(root, 'shots')
mkdirSync(shotsDir, { recursive: true })
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

const expected = {
  't-draft': { kinds: ['context', 'subagents', 'teammates', 'priority'], sub: '12', team: '9' },
  't-proposed': { kinds: ['context', 'subagents', 'priority'], sub: '2' },
  't-queued': { kinds: ['context', 'teammates', 'priority'], team: '2' },
  't-running': { kinds: ['duration', 'steps', 'tokens', 'context', 'subagents', 'teammates', 'priority'], sub: '3', team: '1' },
  't-blocked': { kinds: ['context', 'subagents', 'priority'], sub: '3' },
  't-review': { kinds: ['context', 'subagents', 'teammates', 'priority', 'verdict'], sub: '14', team: '14' },
  't-done': { kinds: ['context', 'priority'] },
  't-legacy': { kinds: ['context', 'priority'] },
}

const chrome = await launchChrome({ port: 9820 })
let report = { at: new Date().toISOString(), html: htmlPath, chrome: chrome.version, cases: {}, checks: { pass: 0, fail: 0 }, failures: [] }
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
          const exp = expected[card.id]
          checks.push(record(caseId, `${card.id} no card horizontal overflow`, !card.overflowX && card.overflowChildren === 0 && card.metricOut === 0, `scrollW=${card.scrollWidth} clientW=${card.clientWidth} children=${card.overflowChildren} metricOut=${card.metricOut} width=${card.width}`))
          checks.push(record(caseId, `${card.id} metric kinds`, JSON.stringify(card.kinds) === JSON.stringify(exp.kinds), `${JSON.stringify(card.kinds)} vs ${JSON.stringify(exp.kinds)}`))
          const sub = card.metrics.find(m => m.metric === 'subagents')
          const team = card.metrics.find(m => m.metric === 'teammates')
          if (exp.sub !== undefined) checks.push(record(caseId, `${card.id} subagents text`, sub?.text === exp.sub, `${sub?.text} vs ${exp.sub}`))
          if (exp.team !== undefined) checks.push(record(caseId, `${card.id} teammates text`, team?.text === exp.team, `${team?.text} vs ${exp.team}`))
          for (const m of card.metrics.filter(x => x.metric === 'subagents' || x.metric === 'teammates')) {
            checks.push(record(caseId, `${card.id} ${m.metric} icon wrapper+svg`, m.iconWrapper && m.iconSvg, ''))
            checks.push(record(caseId, `${card.id} ${m.metric} icon/text center`, m.iconCenterDelta !== null && Math.abs(m.iconCenterDelta) <= 0.75, `delta=${String(m.iconCenterDelta)}`))
            checks.push(record(caseId, `${card.id} ${m.metric} chip no overflow`, !m.overflow, ''))
            checks.push(record(caseId, `${card.id} ${m.metric} title/aria`, typeof m.title === 'string' && m.title === m.aria && m.title.includes(String(m.text.match(/\d+/)?.[0] ?? '')), `${m.title}`))
            checks.push(record(caseId, `${card.id} ${m.metric} title names kind`, (m.title ?? '').includes(m.metric === 'subagents' ? '子 agent' : 'teammate'), `${m.title}`))
          }
          if (card.metrics.some(m => m.metric === 'subagents')) {
            const kinds = card.kinds
            const iC = kinds.indexOf('context'); const iS = kinds.indexOf('subagents'); const iT = kinds.indexOf('teammates'); const iP = kinds.indexOf('priority'); const iV = kinds.indexOf('verdict')
            checks.push(record(caseId, `${card.id} order context→subagents→teammates→priority→verdict`, iC >= 0 && iS > iC && (iT < 0 || iT > iS) && iP > (iT >= 0 ? iT : iS) && (iV < 0 || iV > iP), kinds.join(',')))
          }
        }
        const shot = width === 'natural' || width === 164
        if (shot) {
          const png = await chrome.screenshot()
          const shotPath = resolve(shotsDir, `members-${viewport}-${theme}-${width}.png`)
          writeFileSync(shotPath, png)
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
