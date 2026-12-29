#!/usr/bin/env node
/**
 * v0.5.35 生产构建 before/after 几何回归：
 *   before = v0.5.34 的两枚胶囊 client；after = 合并后一枚「智能体 N」client。
 * 明暗 × 1440/1024 × 自然 + 强制 164/196/220/252 窄卡（1024 只自然宽）。
 * 断言 after：无溢出、顺序 context→agents→priority→verdict、每张有成员数据的卡恰 1 枚 agents 胶囊、
 * 0 / 旧 Host / 旧 teammate-only 合成态不显示、tooltip 精确、图标居中、旧胶囊 0 个。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, FORCED_WIDTH_CSS } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const beforeHtml = resolve(process.argv[2] ?? '/tmp/dsh-commander-agents-pill-2026-12-29/before.html')
const afterHtml = resolve(process.argv[3] ?? '/tmp/dsh-commander-agents-pill-2026-12-29/after.html')
const outJson = resolve(root, 'evidence/geometry.json')
const shotsDir = resolve(root, 'shots')
mkdirSync(shotsDir, { recursive: true })
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

// after 期望：N=subagents（总数）；teammates 只出现在 title/aria 明细。
const EXPECTED = {
  't-draft': { kinds: ['context', 'agents', 'priority'], agents: '12', title: '智能体 12：子 agent 12，其中 teammate 9' },
  't-proposed': { kinds: ['context', 'agents', 'priority'], agents: '1', title: '智能体 1：子 agent 1，其中 teammate 0' },
  't-queued': { kinds: ['context', 'agents', 'priority'], agents: '2', title: '智能体 2：子 agent 2，其中 teammate 2' },
  't-running': { kinds: ['duration', 'steps', 'tokens', 'context', 'agents', 'priority'], agents: '6', title: '智能体 6：子 agent 6，其中 teammate 6' },
  't-blocked': { kinds: ['context', 'agents', 'priority'], agents: '3', title: '智能体 3：子 agent 3，其中 teammate 0' },
  't-review': { kinds: ['context', 'agents', 'priority', 'verdict'], agents: '14', title: '智能体 14：子 agent 14，其中 teammate 14' },
  't-done': { kinds: ['context', 'priority'] },
  't-legacy': { kinds: ['context', 'priority'] },
  't-zero-teamonly': { kinds: ['context', 'priority'] },
}

const chrome = await launchChrome({ port: 9830 })
const report = { at: new Date().toISOString(), beforeHtml, afterHtml, chrome: chrome.version, cases: {}, checks: { pass: 0, fail: 0 }, failures: [] }
const record = (caseId, name, ok, detail = '') => {
  report.checks[ok ? 'pass' : 'fail'] += 1
  if (!ok) report.failures.push({ case: caseId, check: name, detail })
  return { name, ok: Boolean(ok), detail }
}

const MEASURE_JS = `(() => {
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
      const svg = icon?.querySelector('svg') ?? null
      return {
        metric: el.dataset.metric,
        text: (el.textContent ?? '').replace(/\\s+/g, ' ').trim(),
        title: el.getAttribute('title'),
        aria: el.getAttribute('aria-label'),
        iconWrapper: icon !== null && icon !== undefined,
        iconSvg: svg !== null,
        iconPath: svg?.innerHTML ?? '',
        iconCenterDelta: iconRect !== undefined && valueRect !== undefined
          ? round((iconRect.top + iconRect.bottom) / 2 - (valueRect.top + valueRect.bottom) / 2)
          : null,
        rect: { x: round(rb.x), y: round(rb.y), w: round(rb.width), h: round(rb.height) },
        overflow: el.scrollWidth > el.clientWidth + 1,
      }
    })
    return {
      id: card.dataset.taskId, status: card.dataset.status,
      width: round(box.width), height: round(box.height),
      scrollWidth: card.scrollWidth, clientWidth: card.clientWidth,
      overflowX: card.scrollWidth > card.clientWidth + 1,
      overflowChildren: children.length, metricOut: outMetrics.length,
      metrics: rows, kinds: rows.map(r => r.metric),
      memberPills: rows.filter(r => ['agents', 'subagents', 'teammates'].includes(r.metric)).length,
    }
  })
  return {
    viewport: { innerWidth, innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    cards,
  }
})()`

try {
  for (const label of ['before', 'after']) {
    const html = label === 'before' ? beforeHtml : afterHtml
    for (const viewport of [1440, 1024]) {
      for (const theme of ['light', 'dark']) {
        const widths = viewport === 1440 ? ['natural', 252, 220, 196, 164] : ['natural']
        for (const width of widths) {
          const height = viewport === 1440 ? 1500 : 1600
          await chrome.setMetrics({ width: viewport, height, deviceScaleFactor: 1 })
          await chrome.setTheme(theme)
          await chrome.navigate(pathToFileURL(html).href)
          await sleep(300)
          if (width !== 'natural') {
            await chrome.evaluate(`(() => {
              const st = document.createElement('style'); st.id = 'forced-width'
              st.textContent = ${JSON.stringify(FORCED_WIDTH_CSS(width))}
              document.head.appendChild(st)
            })()`)
            await sleep(200)
          } else {
            await chrome.evaluate(`document.getElementById('forced-width')?.remove()`)
            await sleep(100)
          }
          const info = await chrome.evaluate(MEASURE_JS)
          const caseId = `${label}-${viewport}-${theme}-${width}`
          const checks = []
          checks.push(record(caseId, 'page no horizontal overflow', info.viewport.scrollWidth <= info.viewport.innerWidth + 1, `scrollW=${info.viewport.scrollWidth} innerW=${info.viewport.innerWidth}`))
          checks.push(record(caseId, '9 cards rendered', info.cards.length === 9, `cards=${info.cards.length}`))
          const pillCounts = Object.fromEntries(info.cards.map(c => [c.id, c.memberPills]))
          if (label === 'after') {
            for (const card of info.cards) {
              const exp = EXPECTED[card.id]
              checks.push(record(caseId, `${card.id} no card horizontal overflow`, !card.overflowX && card.overflowChildren === 0 && card.metricOut === 0, `scrollW=${card.scrollWidth} clientW=${card.clientWidth} children=${card.overflowChildren} metricOut=${card.metricOut} width=${card.width}`))
              checks.push(record(caseId, `${card.id} metric kinds`, JSON.stringify(card.kinds) === JSON.stringify(exp.kinds), `${JSON.stringify(card.kinds)} vs ${JSON.stringify(exp.kinds)}`))
              checks.push(record(caseId, `${card.id} member pill count = ${exp.agents === undefined ? 0 : 1}`, card.memberPills === (exp.agents === undefined ? 0 : 1), `pills=${card.memberPills}`))
              checks.push(record(caseId, `${card.id} no old subagents/teammates pills`, !card.kinds.includes('subagents') && !card.kinds.includes('teammates'), card.kinds.join(',')))
              const agents = card.metrics.find(m => m.metric === 'agents')
              if (exp.agents === undefined) {
                checks.push(record(caseId, `${card.id} no agents pill for 0/legacy`, agents === undefined, ''))
                continue
              }
              checks.push(record(caseId, `${card.id} agents value = ${exp.agents}`, agents?.text === exp.agents, `${agents?.text}`))
              checks.push(record(caseId, `${card.id} agent title/aria exact`, agents?.title === exp.title && agents?.aria === exp.title, `${agents?.title}`))
              checks.push(record(caseId, `${card.id} agents icon wrapper+svg`, agents?.iconWrapper === true && agents?.iconSvg === true, ''))
              checks.push(record(caseId, `${card.id} agents robot path (not users-outline)`, (agents?.iconPath ?? '').includes('M11.95 4.45H12.15') && !(agents?.iconPath ?? '').includes('M6.18 8.2275'), ''))
              checks.push(record(caseId, `${card.id} agents icon/text center`, agents?.iconCenterDelta !== null && Math.abs(agents.iconCenterDelta) <= 0.75, `delta=${String(agents?.iconCenterDelta)}`))
              checks.push(record(caseId, `${card.id} agents chip no overflow`, agents?.overflow === false, ''))
              const k = card.kinds
              const iC = k.indexOf('context'); const iA = k.indexOf('agents'); const iP = k.indexOf('priority'); const iV = k.indexOf('verdict')
              checks.push(record(caseId, `${card.id} order context→agents→priority→verdict`, iC >= 0 && iA > iC && iP > iA && (iV < 0 || iV > iP), k.join(',')))
            }
            const totalPills = info.cards.reduce((n, c) => n + c.memberPills, 0)
            checks.push(record(caseId, 'no card has >1 member pill (max=1)', Math.max(...info.cards.map(c => c.memberPills)) <= 1, JSON.stringify(pillCounts)))
            checks.push(record(caseId, 'exactly 6 cards have 1 agents pill', totalPills === 6, `total=${totalPills}`))
          } else {
            // before：只记录几何/胶囊分布（用于前后对照量化）；不要求无旧胶囊。
            for (const card of info.cards) {
              checks.push(record(caseId, `${card.id} no card horizontal overflow (before)`, !card.overflowX && card.overflowChildren === 0 && card.metricOut === 0, `scrollW=${card.scrollWidth} clientW=${card.clientWidth} children=${card.overflowChildren} metricOut=${card.metricOut}`))
            }
          }
          if (width === 'natural' || width === 164) {
            const png = await chrome.screenshot()
            writeFileSync(resolve(shotsDir, `${label}-${viewport}-${theme}-${width}.png`), png)
          }
          report.cases[caseId] = {
            viewport: info.viewport, dark: info.dark, label, width,
            cards: info.cards.map(c => ({
              id: c.id, status: c.status, width: c.width, height: c.height,
              kinds: c.kinds, memberPills: c.memberPills,
              metrics: c.metrics.map(m => ({ metric: m.metric, text: m.text, title: m.title, rect: m.rect, iconCenterDelta: m.iconCenterDelta })),
            })),
            pillCounts,
            checks: checks.reduce((acc, c) => { acc[c.ok ? 'pass' : 'fail'] += 1; return acc }, { pass: 0, fail: 0 }),
          }
          console.log(`${caseId}: pass=${report.cases[caseId].checks.pass} fail=${report.cases[caseId].checks.fail} pills=${JSON.stringify(pillCounts)}`)
        }
      }
    }
  }
  writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n')
  const afterCases = Object.keys(report.cases).filter(k => k.startsWith('after-')).length
  console.log(`geometry: ${report.checks.pass}/${report.checks.pass + report.checks.fail} checks passed across ${Object.keys(report.cases).length} cases (after cases=${afterCases}) → ${outJson}`)
  if (report.checks.fail > 0) {
    console.log('FAILURES:')
    for (const f of report.failures.slice(0, 30)) console.log(' -', JSON.stringify(f))
    process.exitCode = 1
  }
} finally {
  await chrome.close()
}
