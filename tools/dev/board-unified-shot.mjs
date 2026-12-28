#!/usr/bin/env node
/**
 * 全列统一任务卡 · 真实 Chrome 几何验证 + 截图。
 *
 * 输入：board-unified-card.mjs --html=<file> 导出的真实 lib/client.js 渲染结果（8 卡 / 5 列 / 7 状态）。
 * 对 252 / 220 / 196 / 164 四档卡宽 × 暗 / 亮主题：
 *   - 把列宽调到「卡宽 + 16px body padding + 2px border」，整板同屏；
 *   - 量每张卡 scrollWidth <= clientWidth、chip/round-well/footer 是否在卡内、时间/能力/步骤是否可见；
 *   - 检查工作区 chip 的 computed background 非透明、folder icon 存在；
 *   - 输出 full-page 截图 + 几何 JSON。
 *
 * 用法：node tools/dev/board-unified-shot.mjs --html /tmp/dshc-unified-html/unified.html \
 *         --out-dir docs/validation/board-card-unified-2026-12-25/evidence/unified-shots
 * 只读本地文件；Chrome 用临时 user-data-dir，结束即关闭；不碰 live。
 */
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const argOf = (flag, fallback) => { const i = process.argv.indexOf(flag); return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback }
const htmlPath = argOf('--html')
const outDir = argOf('--out-dir', resolve('docs/validation/board-card-unified-2026-12-25/evidence/unified-shots'))
const width = Number(argOf('--width', '1440'))
const height = Number(argOf('--height', '1180'))
const port = Number(argOf('--port', '9541'))
const doAssert = argOf('--assert', '0') === '1'
const chromePath = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
if (htmlPath === undefined) throw new Error('usage: --html <html> [--out-dir <dir>]')
mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-unified-shot-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  `--window-size=${String(width)},${String(height)}`, '--remote-allow-origins=*',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let chromeStderr = ''
chrome.stderr.on('data', c => { chromeStderr += String(c) })
let report = null
try {
  let version
  for (let i = 0; i < 80; i += 1) { try { version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json(); break } catch { await sleep(250) } }
  if (version === undefined) throw new Error('chrome did not start: ' + chromeStderr.slice(-1000))
  const target = await (await fetch(`http://127.0.0.1:${String(port)}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let seq = 0
  const pending = new Map()
  ws.onmessage = message => { const data = JSON.parse(String(message.data)); const w = pending.get(data.id); if (w !== undefined) { pending.delete(data.id); w(data) } }
  const send = (method, params = {}) => new Promise(resolve => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) throw new Error(String(r.result.exceptionDetails.text) + ' ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500))
    return r.result?.result?.value
  }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  report = { html: htmlPath, viewport: [width, height], at: new Date().toISOString(), cases: {} }

  for (const dark of [true, false]) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
    const theme = dark ? 'dark' : 'light'
    for (const cw of [252, 220, 196, 164]) {
      await send('Page.navigate', { url: pathToFileURL(htmlPath).href })
      await sleep(700)
      // 统一注入：让 5 列同屏且每卡正好 cw 宽。
      await evaluate(`(() => {
        const st = document.createElement('style'); st.id = 'unified-shot-override';
        st.textContent = \`
          .dshc-board-columns { display: flex !important; overflow: visible !important; gap: 8px !important; padding: 8px 12px 14px !important; align-items: flex-start !important; }
          .dshc-board-column { flex: none !important; width: \${${cw} + 18}px !important; height: auto !important; max-height: none !important; }
          .dshc-board-column-body { overflow: visible !important; padding: 8px !important; }
          .dshc-board { overflow: visible !important; height: auto !important; }
          body { overflow: visible !important; }
          .dshc-deps-layer, .dshc-board-columns-wrap > svg { display: none !important; }
        \`;
        document.head.appendChild(st);
        // 隐藏筛选工具条/列头按钮只在测量中不隐藏（保持原结构），只缩掉大块头部高度。
        for (const e of document.querySelectorAll('.dshc-board-filters, .dshc-board-tabs')) e.style.display = 'none';
      })()`)
      await sleep(150)
      const metrics = await evaluate(`(() => {
        const r = n => Math.round(n * 10) / 10
        const rect = el => { const b = el.getBoundingClientRect(); return { left: r(b.left), right: r(b.right), top: r(b.top), bottom: r(b.bottom), width: r(b.width), height: r(b.height) } }
        const cards = [...document.querySelectorAll('.dshc-board-card')]
        const body = document.querySelector('.dshc-board-column-body')
        const inner = cards.map(card => {
          const cb = card.getBoundingClientRect()
          const cs = [...card.querySelectorAll('.dshc-concl-kw-chip, .dshc-round-well, .dshc-board-card-foot, .dshc-board-card-actions, .dshc-board-card-top, .dshc-board-card-context')]
          const out = cs.filter(el => { const b = el.getBoundingClientRect(); return b.left < cb.left - 0.6 || b.right > cb.right + 0.6 }).length
          const ws = card.querySelector('.dshc-ws-chip'); const wst = ws ? getComputedStyle(ws) : null
          const icon = ws?.querySelector('.dshc-board-card-identity-icon[data-icon="workspace"]')
          const when = card.querySelector('.dshc-board-card-when'); const cap = card.querySelector('.dshc-board-card-cap'); const run = card.querySelector('.dshc-board-card-run'); const steps = card.querySelector('.dshc-board-card-steps')
          const vis = el => { if (!el) return true; const st = getComputedStyle(el); const b = el.getBoundingClientRect(); return st.display !== 'none' && st.visibility !== 'hidden' && b.width > 0 && b.height > 0 }
          const cv = card.querySelector('.dshc-concl-kw-chip')
          const topEl = card.querySelector('.dshc-board-card-top')
          const headEl = card.querySelector('.dshc-board-card-head')
          const titleEl = card.querySelector('.dshc-board-card-title')
          const tokensEl = card.querySelector('.dshc-board-card-tokens')
          const contextEl = card.querySelector('.dshc-board-card-context')
          const sessionRowEl = card.querySelector('.dshc-board-card-identity-row[data-kind="session"]')
          const sessionFieldEl = sessionRowEl?.querySelector('.dshc-board-card-field')
          const follows = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
          const flags = topEl?.querySelector('.dshc-board-card-flags')
          const flagNodes = [...(flags?.children ?? [])]
          const flagInfo = flagNodes.map(n => {
            const b = n.getBoundingClientRect(); const st = getComputedStyle(n)
            return { text: (n.textContent ?? '').trim(), top: r(b.top), bottom: r(b.bottom), left: r(b.left), right: r(b.right), width: r(b.width), height: r(b.height), radius: st.borderTopLeftRadius, padL: st.paddingLeft, padR: st.paddingRight, fontSize: st.fontSize, fontWeight: st.fontWeight, gap: st.columnGap, borderTop: st.borderTopWidth, bg: st.backgroundColor }
          })
          const rowMap = new Map()
          for (const f of flagInfo) { const k = Math.round(f.top); rowMap.set(k, (rowMap.get(k) ?? 0) + 1) }
          const rowCounts = [...rowMap.entries()].sort((a,b) => a[0]-b[0]).map(x => x[1])
          const flagRect = flags ? rect(flags) : null
          const chipRect = ws ? rect(ws) : null
          const iconRect = icon ? rect(icon) : null
          const wsText = ws?.querySelector('.dshc-board-card-identity-text') ?? null
          const topRect = topEl ? rect(topEl) : null
          return {
            id: card.dataset.taskId, status: card.dataset.status, width: r(cb.width), height: r(cb.height),
            cardText: (card.textContent ?? '').replace(/\s+/g, ' ').trim(),
            scrollW: card.scrollWidth, clientW: card.clientWidth,
            childOut: out, overflowX: card.scrollWidth > card.clientWidth + 1,
            title: card.querySelector('.dshc-board-card-title')?.textContent ?? '',
            wsTone: ws?.getAttribute('data-tone') ?? null,
            wsBg: wst?.backgroundColor ?? null, wsColor: wst?.color ?? null,
            wsHasFolder: !!icon, wsText: (ws?.textContent ?? '').trim(),
            when: when?.textContent?.trim() ?? '', whenVisible: vis(when), cap: cap?.textContent?.trim() ?? '', capVisible: vis(cap),
            runVisible: vis(run), stepsVisible: vis(steps), steps: steps?.textContent?.trim() ?? '',
            runInTop: topEl?.contains(run) === true, stepsInTop: topEl?.contains(steps) === true,
            runInFoot: card.querySelector('.dshc-board-card-foot')?.contains(run) === true, stepsInFoot: card.querySelector('.dshc-board-card-foot')?.contains(steps) === true,
            runBadge: card.querySelector('.dshc-board-card-run-badge') !== null,
            runTokenText: tokensEl?.textContent?.trim() ?? '', tokenVisible: tokensEl ? vis(tokensEl) : false,
            tokenInTop: topEl?.contains(tokensEl) === true, tokenInFoot: card.querySelector('.dshc-board-card-foot')?.contains(tokensEl) === true,
            tokenLines: (() => {
              if (!tokensEl) return 0
              const b = tokensEl.getBoundingClientRect()
              const groups = [...(topEl?.querySelectorAll('.dshc-board-card-run-main, .dshc-board-card-run-tokens') ?? [])]
              const rows = new Set(groups.map(g => Math.round(g.getBoundingClientRect().top)))
              return groups.length === 2 && rows.size === 2 && b.height > 0 ? 2 : groups.length === 2 ? 1 : 0
            })(),
            contextText: contextEl?.textContent?.trim() ?? '', contextVisible: contextEl ? vis(contextEl) : false,
            contextInHead: headEl?.contains(contextEl) === true,
            contextInSessionRow: sessionRowEl?.contains(contextEl) === true, contextAfterSessionTitle: follows(sessionFieldEl, contextEl),
            contextTitle: contextEl?.getAttribute('title') ?? '', contextAria: contextEl?.getAttribute('aria-label') ?? '',
            contextHeight: contextEl ? r(contextEl.getBoundingClientRect().height) : null,
            contextInRow: (() => {
              if (!contextEl || !sessionRowEl) return false
              const b = contextEl.getBoundingClientRect(); const rb = sessionRowEl.getBoundingClientRect()
              return b.top >= rb.top - 0.6 && b.bottom <= rb.bottom + 0.6 && b.left >= rb.left - 0.6 && b.right <= rb.right + 0.6
            })(),
            hasVerdict: !!card.querySelector('.dshc-concl-verdict'), hasRoundWell: !!card.querySelector('.dshc-round-well'),
            chips: card.querySelectorAll('.dshc-concl-kw-chip').length,
            chipWidths: cv ? [...card.querySelectorAll('.dshc-concl-kw-chip')].map(c => r(c.getBoundingClientRect().width)) : [],
            chipFont: cv ? getComputedStyle(cv).fontSize : null, titleFont: getComputedStyle(card.querySelector('.dshc-board-card-title')).fontSize,
            top: topRect,
            chip: chipRect ? { ...chipRect, height: chipRect.height, paddingLeft: getComputedStyle(ws).paddingLeft, paddingRight: getComputedStyle(ws).paddingRight, fontSize: getComputedStyle(ws).fontSize, iconLeftGap: iconRect ? r(iconRect.left - chipRect.left) : null, iconSize: iconRect ? iconRect.width : null, textClipped: wsText ? wsText.scrollWidth > wsText.clientWidth + 1 : null, chipClipped: ws.scrollWidth > ws.clientWidth + 1 } : null,
            flags: flags ? { ...flagRect, count: flagNodes.length, dataCount: flags.dataset.flagCount ?? null, rowCount: rowCounts.length, rowCounts, orphan: rowCounts.length > 1 && rowCounts.includes(1), items: flagInfo, rightInset: r(cb.right - flagRect.right), sameLineAsChip: chipRect ? Math.abs(flagRect.top - chipRect.top) < 1.5 : null } : null,
          }
        })
        return {
          theme: getComputedStyle(document.documentElement).getPropertyValue('color-scheme').trim() || null,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          cardBg: getComputedStyle(cards[0]).backgroundColor,
          pageW: innerWidth, pageScrollW: document.documentElement.scrollWidth, pageScrollH: document.documentElement.scrollHeight,
          columns: document.querySelectorAll('.dshc-board-column').length, cards: cards.length,
          bodyRect: body ? rect(body) : null,
          cardsInfo: inner,
        }
      })()`)
      await sleep(100)
      const clipTop = await evaluate(`Math.max(0, Math.min(...[...document.querySelectorAll('.dshc-board-column')].map(c => c.getBoundingClientRect().top)) - 10)`)
      const clipHeight = Math.min(4000, Math.max(200, Math.ceil(metrics.pageScrollH - clipTop)))
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: clipTop, width, height: clipHeight, scale: 1 } })
      const file = `unified-${theme}-${cw}.png`
      writeFileSync(join(outDir, file), Buffer.from(shot.result.data, 'base64'))
      report.cases[`${theme}-${cw}`] = { ...metrics, screenshot: file }
      const bad = metrics.cardsInfo.filter(c => c.overflowX || c.childOut > 0 || !c.whenVisible || !c.capVisible || !c.wsHasFolder || c.wsBg === 'rgba(0, 0, 0, 0)')
      console.log(`${theme} ${cw}: cards=${metrics.cardsInfo.length} pageScrollW=${metrics.pageScrollW}/${metrics.pageW} bad=${bad.length} heights=${metrics.cardsInfo.map(c => c.height).join(',')}`)
      if (bad.length) console.log('  BAD: ' + JSON.stringify(bad.map(c => ({ id: c.id, overflowX: c.overflowX, childOut: c.childOut, whenVisible: c.whenVisible, capVisible: c.capVisible, wsHasFolder: c.wsHasFolder, wsBg: c.wsBg }))))
    }
  }
  // v0.5.18 密度对照：沿用 1440×900 下 733px 列体可视高度（见 docs/validation/task-card-density-2026-12-10/REPORT.md），
  // 详细模式列体内 gap 8px。capacity = floor((733 + 8) / (cardH + 8))。
  const DENSITY_REF = { columnBodyViewportPx: 733, columnGapPx: 8 }
  for (const c of Object.values(report.cases)) {
    const byId = Object.fromEntries(c.cardsInfo.map(x => [x.id, x]))
    const fit = h => Math.floor((DENSITY_REF.columnBodyViewportPx + DENSITY_REF.columnGapPx) / (h + DENSITY_REF.columnGapPx))
    c.density = {
      standardCardHeight: byId['t-draft']?.height ?? null,
      standardCardsFit: byId['t-draft'] ? fit(byId['t-draft'].height) : null,
      reviewHeight: byId['t-review']?.height ?? null, reviewCardsFit: byId['t-review'] ? fit(byId['t-review'].height) : null,
      reviewFourHeight: byId['t-review-four']?.height ?? null, reviewFourCardsFit: byId['t-review-four'] ? fit(byId['t-review-four'].height) : null,
      timelineHeight: byId['t-timeline']?.height ?? null, timelineCardsFit: byId['t-timeline'] ? fit(byId['t-timeline'].height) : null,
    }
  }
  report.densityReference = { ...DENSITY_REF, formula: 'floor((733 + 8) / (cardHeight + 8))', baseline: 'v0.5.11 标准详细卡 123px / 同屏 5 张；v0.5.17 161.4px / 同屏 4 张' }
  const checks = []
  const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); if (!ok) console.log('FAIL ' + name + (detail === '' ? '' : ' — ' + detail)) }
  for (const [key, c] of Object.entries(report.cases)) {
    const items = c.cardsInfo
    check(`${key} 无横向溢出/越界`, items.every(x => !x.overflowX && x.childOut === 0))
    check(`${key} chip 文本不截断（10 张卡）`, items.every(x => x.chip && x.chip.textClipped === false && x.chip.chipClipped === false))
    check(`${key} 时间与能力计数全宽可见（未靠隐藏信息变矮）`, items.every(x => x.whenVisible === true && x.capVisible === true) && items.filter(x => x.id === 't-running' || x.id === 't-timeline').every(x => x.runVisible === true && x.stepsVisible === true))
    check(`${key} icon 左侧有内边距（>=6px）`, items.every(x => x.chip && x.chip.iconLeftGap !== null && x.chip.iconLeftGap >= 6))
    const expectedChipH = key.endsWith('-252') ? 24 : 22
    check(`${key} 工作区 chip 高度=${expectedChipH}px（紧凑版，仍大于 v0.5.11 的 16px）`, items.every(x => x.chip && Math.abs(x.chip.height - expectedChipH) < 0.6))
    check(`${key} 没有孤立单角标换行`, items.every(x => !x.flags || x.flags.orphan === false))
    const three = items.find(x => x.id === 't-review'); const four = items.find(x => x.id === 't-review-four')
    check(`${key} 3 角标同排`, three?.flags?.rowCount === 1 && three?.flags?.rowCounts?.[0] === 3 && three?.flags?.orphan === false)
    check(`${key} 4 角标规则：单排或 2×2，不掉单`, four?.flags && !four.flags.orphan && (four.flags.rowCount === 1 || JSON.stringify(four.flags.rowCounts) === JSON.stringify([2, 2])))
    const items3 = three?.flags?.items ?? []
    const styleKeys = ['height', 'radius', 'padL', 'padR', 'fontSize', 'fontWeight', 'gap', 'borderTop']
    const same = styleKeys.every(k => new Set(items3.map(i => i[k])).size === 1) && items3.every(i => i.bg !== 'rgba(0, 0, 0, 0)')
    check(`${key} verdict/未读/待确认 统一角标壳`, items3.length === 3 && same, JSON.stringify(items3.map(i => [i.text, i.height, i.radius, i.padL, i.padR, i.fontSize, i.fontWeight, i.gap, i.borderTop])))
    const expectedFlagH = key.endsWith('-252') ? 22 : 20
    check(`${key} 顶行角标高度=${expectedFlagH}px`, items3.every(i => Math.abs(i.height - expectedFlagH) < 0.6))
    const runningCards = items.filter(x => x.id === 't-running' || x.id === 't-timeline')
    check(`${key} v0.5.19 运行中卡：计时+步数在顶行 flags（单壳 count=1），footer 无 run/steps`, runningCards.length === 2 && runningCards.every(x => x.runInTop && x.stepsInTop && x.runInFoot === false && x.stepsInFoot === false && x.runBadge && x.flags?.dataCount === '1' && x.flags?.count === 1 && x.flags?.rowCount === 1 && x.flags?.orphan === false && x.flags?.items?.[0]?.text?.includes('步') === true && x.flags?.items?.[0]?.text?.includes(':') === true && x.whenVisible && x.capVisible), JSON.stringify(runningCards.map(x => [x.id, x.runInTop, x.stepsInTop, x.runInFoot, x.stepsInFoot, x.flags?.dataCount, x.flags?.items?.[0]?.text])))
    check(`${key} runtime 角标排布：追加 token 后整组换到 chip 下一行（单 badge 不 orphan，chip 不截断）`, runningCards.every(x => x.chip?.textClipped === false && x.chip?.chipClipped === false && x.flags?.sameLineAsChip === false && x.flags?.rowCount === 1 && x.flags?.orphan === false))
    const runStyles = runningCards.map(x => x.flags?.items?.[0]).filter(Boolean)
    const narrowRuntime = !key.endsWith('-252')
    const expectedRunHeight = key.endsWith('-252') ? 22 : 20
    const expectedTokenLines = 1
    check(`${key} runtime 角标复用统一壳：高=${expectedRunHeight} / 圆角6 / 字重650 / 同字号 / 13% 底（≤208 仅 runtime 内部 padding/gap 更紧）`, runStyles.length === 2 && runStyles.every(i => Math.abs(i.height - expectedRunHeight) < 0.6 && i.radius === '6px' && i.fontWeight === '650' && i.fontSize === items3[0]?.fontSize && i.borderTop === items3[0]?.borderTop && /0\.13\)$/u.test(i.bg) && (narrowRuntime ? (i.padL === '3px' && i.padR === '3px' && i.gap === '2px') : (i.padL === items3[0]?.padL && i.padR === items3[0]?.padR && i.gap === items3[0]?.gap))) && runningCards.every(x => x.tokenLines === expectedTokenLines), JSON.stringify({ styles: runStyles, tokenLines: runningCards.map(x => x.tokenLines) }))
    const expectedContexts = { 't-draft': '35%', 't-queued': '12%', 't-running': '47%', 't-timeline': '47%', 't-blocked': '52%', 't-review': '61%', 't-review-four': '23%', 't-legacy': '44%', 't-done': '71%' }
    check(`${key} v0.5.27 全状态有会话的卡：会话标题后显示上下文百分比；运行中 token 只显示数值 12.3k`, runningCards.every(x => x.runTokenText === '12.3k' && x.tokenVisible && x.tokenInTop && x.tokenInFoot === false && x.contextText === '47%' && x.contextVisible && x.contextInHead === false && x.contextInSessionRow && x.contextAfterSessionTitle && x.contextInRow && x.contextTitle.includes('最近一次请求 60k / 128k tokens') && x.contextAria.includes('会话上下文已用 47%'))
      && items.every(x => {
        if (x.id === 't-proposed') return x.contextText === '' && x.contextVisible === false
        const expected = expectedContexts[x.id]
        return expected !== undefined && x.contextText === expected && x.contextVisible && x.contextInHead === false && x.contextInSessionRow && x.contextAfterSessionTitle && x.contextInRow && x.contextHeight !== null && x.contextHeight >= 14 && x.contextHeight <= 16 && x.contextTitle.includes('最近一次请求')
      })
      && items.filter(x => x.id !== 't-running' && x.id !== 't-timeline').every(x => x.runTokenText === '' && x.tokenVisible === false))
    check(`${key} 非 running 卡没有 runtime 角标（仅 running 的 2 张）`, items.filter(x => x.id !== 't-running' && x.id !== 't-timeline').every(x => x.runInTop === false && x.stepsInTop === false && x.runBadge === false && x.runInFoot === false && x.stepsInFoot === false))
    check(`${key} 典型详细卡 ≤ 124px（回到 v0.5.11 的 123px 节奏）`, c.density.standardCardHeight !== null && c.density.standardCardHeight <= 124, String(c.density.standardCardHeight))
    check(`${key} 733px 列体同屏标准卡 ≥ 5 张（v0.5.11=5；v0.5.17=4）`, c.density.standardCardsFit >= 5, `${c.density.standardCardHeight}px → ${c.density.standardCardsFit} 张`)
    check(`${key} Timeline+activity 信息仍完整（100% / 全部 8 个阶段已完成 / read_image 行 / footer 保留）`, (() => { const t = items.find(x => x.id === 't-timeline'); return t !== undefined && (t.cardText ?? '').includes('Timeline100%') && (t.cardText ?? '').includes('全部 8 个阶段已完成') && (t.cardText ?? '').includes('read_image') && (t.cardText ?? '').includes('200m') && t.stepsVisible === true && t.whenVisible === true && t.wsHasFolder === true })())
  }
  report.checks = checks
  if (doAssert) {
    const failed = checks.filter(c => !c.ok)
    console.log(`geometry checks: ${checks.length - failed.length}/${checks.length} passed`)
    if (failed.length > 0) process.exitCode = 1
  }
  writeFileSync(join(outDir, 'unified-geometry.json'), JSON.stringify(report, null, 2) + '\n')
  console.log('wrote ' + join(outDir, 'unified-geometry.json'))
  ws.close()
} finally {
  chrome.kill('SIGTERM')
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch { /* noop */ }
}
