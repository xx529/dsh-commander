#!/usr/bin/env node
/**
 * 需求/会话行命中区探针（仅测试用）：无头 Chrome + 真实 `lib/client.js` + 真实 React。
 *
 * 起一个本地夹具页（`tests/client/harness/board-field-hit-live.mjs`），量：
 *   - 需求/会话字段按钮宽度 = icon + 间距 + 文本（不再拉满整行）；
 *   - 行尾空白处 elementFromPoint 不是字段按钮、hover 无底色；
 *   - 点内容 = 原有筛选切换；点行尾空白 = 不触发筛选（落回卡片打开详情）；
 *   - 键盘：Tab 可到字段按钮，Enter/Space 可切换筛选并显示焦点环。
 * 同时输出卡片 2x 截图（rest / hover-content / hover-tail / focus）。
 *
 * 用法：
 *   node tools/dev/board-field-hit-probe.mjs [--label after] [--out-dir <dir>]
 *     [--width 2560] [--height 1000] [--chrome <path>] [--port 9471] [--allow-fail]
 * 只读本地文件；Chrome 用临时 user-data-dir，结束即关闭；不碰 live。
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../..')
const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const label = argOf('--label', 'after')
const outDir = argOf('--out-dir', resolve(repo, 'packages/dsh-commander/tests/artifacts/board-field-hit', label))
const width = Number(argOf('--width', '2560'))
const height = Number(argOf('--height', '1000'))
const port = Number(argOf('--port', '9471'))
const allowFail = process.argv.includes('--allow-fail')
const chromePath = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const serverPath = resolve(repo, 'packages/dsh-commander/tests/client/harness/board-field-hit-live.mjs')
const targetId = 'task_mxidhfnef9f80a'

mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const results = []
function check(name, condition, detail) {
  const ok = Boolean(condition)
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}

// ---- fixture server -------------------------------------------------------
const fixture = spawn(process.execPath, [serverPath, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] })
let fixtureOut = ''
let fixtureErr = ''
fixture.stdout.on('data', chunk => { fixtureOut += String(chunk) })
fixture.stderr.on('data', chunk => { fixtureErr += String(chunk) })
let base = ''
for (let i = 0; i < 120; i += 1) {
  const match = /LISTEN (http:\/\/\S+)/u.exec(fixtureOut)
  if (match !== null) { base = match[1]; break }
  if (fixture.exitCode !== null) break
  await sleep(100)
}
if (base === '') {
  console.error(`fixture server did not start: ${fixtureErr}`)
  fixture.kill('SIGTERM')
  process.exit(2)
}
console.log(`[field-hit] fixture ${base}`)

const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-field-hit-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  `--window-size=${String(width)},${String(height)}`, '--remote-allow-origins=*',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let chromeStderr = ''
chrome.stderr.on('data', chunk => { chromeStderr += String(chunk) })

const report = { label, base, width, height, targetId, assertions: results, measurements: null, shots: {} }
try {
  let version
  for (let i = 0; i < 80; i += 1) {
    try { version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json(); break } catch { await sleep(250) }
  }
  if (version === undefined) throw new Error(`chrome did not start: ${chromeStderr.slice(-1200)}`)
  const target = await (await fetch(`http://127.0.0.1:${String(port)}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolvePromise, rejectPromise) => { ws.onopen = resolvePromise; ws.onerror = rejectPromise })
  let seq = 0
  const pending = new Map()
  ws.onmessage = message => {
    const data = JSON.parse(String(message.data))
    const waiter = pending.get(data.id)
    if (waiter !== undefined) { pending.delete(data.id); waiter(data) }
  }
  const send = (method, params = {}) => new Promise(resolvePromise => {
    const id = ++seq
    pending.set(id, resolvePromise)
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolvePromise({ error: { message: `timeout ${method}` } }) } }, 20000)
  })
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.result?.exceptionDetails !== undefined) {
      const details = result.result.exceptionDetails
      throw new Error(details.exception?.description ?? details.text)
    }
    return result.result?.result?.value
  }
  const screenshot = async (name, cardRect) => {
    const clip = cardRect === undefined ? undefined : { x: cardRect.x, y: cardRect.y, width: cardRect.w, height: cardRect.h, scale: 2 }
    const shot = await send('Page.captureScreenshot', { format: 'png', ...(clip === undefined ? {} : { clip }) })
    if (shot.result?.data === undefined) throw new Error(`screenshot failed: ${name}`)
    const file = resolve(outDir, `${name}.png`)
    writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
    report.shots[name] = file
    console.log(`[field-hit] shot ${file}`)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await send('Page.navigate', { url: base })
  let ready = false
  for (let i = 0; i < 120; i += 1) {
    ready = await evaluate(`document.querySelector('.dshc-board-card[data-task-id="${targetId}"]') !== null`).catch(() => false)
    if (ready) break
    await sleep(100)
  }
  if (!ready) {
    const title = await evaluate('document.title')
    throw new Error(`fixture board did not render (title=${String(title)}, stderr=${chromeStderr.slice(-400)})`)
  }
  await evaluate('document.fonts.ready.then(() => true)')
  await sleep(250)

  // ---- geometry ----------------------------------------------------------
  const measureScript = `(() => {
    const round = value => Math.round(value * 100) / 100;
    const rect = element => {
      if (element === null) return null;
      const box = element.getBoundingClientRect();
      return { x: round(box.x), y: round(box.y), right: round(box.right), bottom: round(box.bottom), w: round(box.width), h: round(box.height) };
    };
    const target = document.querySelector('.dshc-board-card[data-task-id="${targetId}"]');
    const rows = [...target.querySelectorAll('.dshc-board-card-identity-row')].map(row => {
      const field = row.querySelector('.dshc-board-card-field');
      const icon = row.querySelector('.dshc-board-card-identity-icon');
      const text = row.querySelector('.dshc-board-card-identity-text');
      const status = row.querySelector('.dshc-board-card-identity-status');
      const fieldStyle = field === null ? null : getComputedStyle(field);
      const rowRect = rect(row), fieldRect = rect(field), iconRect = rect(icon), textRect = rect(text), statusRect = rect(status);
      const pointY = rowRect.y + rowRect.h / 2;
      const tailX = statusRect === null ? rowRect.right - 8 : statusRect.x - Math.max(8, (statusRect.x - fieldRect.right) / 2);
      return {
        kind: row.dataset.kind,
        row: rowRect, field: fieldRect, icon: iconRect, text: textRect, status: statusRect,
        fieldFlex: fieldStyle?.flex ?? null,
        fieldWidth: fieldStyle?.width ?? null,
        fieldMaxWidth: fieldStyle?.maxWidth ?? null,
        fieldPadding: fieldStyle?.padding ?? null,
        fieldMargin: fieldStyle?.margin ?? null,
        contentWidth: round(iconRect.w + (textRect.x - iconRect.right) + textRect.w),
        fieldMinusContent: fieldRect === null ? null : round(fieldRect.w - (iconRect.w + (textRect.x - iconRect.right) + textRect.w)),
        ellipsis: text.scrollWidth > text.clientWidth + 1,
        tailWidth: fieldRect === null ? null : statusRect === null ? round(rowRect.right - fieldRect.right) : round(statusRect.x - fieldRect.right),
        tailPoint: fieldRect === null ? null : { x: round(tailX), y: round(pointY) },
        contentPoint: fieldRect === null ? null : { x: round(textRect.x + Math.min(12, textRect.w / 2)), y: round(pointY) },
        tailHitField: fieldRect === null ? null : (() => {
          const hit = document.elementFromPoint(tailX, pointY);
          return hit !== null && (hit === field || field.contains(hit));
        })(),
        statusRightGap: statusRect === null ? null : round(rowRect.right - statusRect.right),
      };
    });
    const card = rect(target);
    return { card, rows, filterCount: document.querySelector('.dshc-board-filter-count')?.textContent ?? '', cards: document.querySelectorAll('.dshc-board-card').length };
  })()`
  const measured = await evaluate(measureScript)
  report.measurements = measured
  console.log(`[field-hit] ${JSON.stringify(measured)}`)

  const reqRow = measured.rows.find(row => row.kind === 'requirement')
  const sessRow = measured.rows.find(row => row.kind === 'session')
  check('需求行字段宽度 = icon + 间距 + 文本（不拉满整行）', reqRow !== null && Math.abs(reqRow.fieldMinusContent) <= 1,
    reqRow === null ? 'missing row' : { field: reqRow.field.w, content: reqRow.contentWidth, delta: reqRow.fieldMinusContent })
  check('会话行字段宽度 = icon + 间距 + 文本（不拉满整行）', sessRow !== null && Math.abs(sessRow.fieldMinusContent) <= 1,
    sessRow === null ? 'missing row' : { field: sessRow.field.w, content: sessRow.contentWidth, delta: sessRow.fieldMinusContent })
  check('需求行行尾留白 ≥ 24px 且空白处不命中字段', reqRow !== null && reqRow.tailWidth >= 24 && reqRow.tailHitField === false,
    reqRow === null ? 'missing row' : { tail: reqRow.tailWidth, tailHitField: reqRow.tailHitField })
  check('会话行行尾留白 ≥ 24px 且空白处不命中字段', sessRow !== null && sessRow.tailWidth >= 24 && sessRow.tailHitField === false,
    sessRow === null ? 'missing row' : { tail: sessRow.tailWidth, tailHitField: sessRow.tailHitField })
  check('状态列仍钉在行右缘（不跟着字段一起收窄）',
    reqRow?.statusRightGap === 0 && sessRow?.statusRightGap === 0,
    { requirement: reqRow?.statusRightGap, session: sessRow?.statusRightGap })
  const longMeasured = await evaluate(`(() => {
    const card = document.querySelector('.dshc-board-card[data-task-id="task_long_text"]');
    if (card === null) return null;
    return [...card.querySelectorAll('.dshc-board-card-identity-row')].filter(row => row.querySelector('.dshc-board-card-field') !== null).map(row => {
      const field = row.querySelector('.dshc-board-card-field');
      const text = row.querySelector('.dshc-board-card-identity-text');
      const status = row.querySelector('.dshc-board-card-identity-status');
      const f = field.getBoundingClientRect(), s = status.getBoundingClientRect(), t = text.getBoundingClientRect(), r = row.getBoundingClientRect();
      return { kind: row.dataset.kind, fieldRight: Math.round(f.right), statusLeft: Math.round(s.left), rowRight: Math.round(r.right), textEllipsis: text.scrollWidth > text.clientWidth + 1, fieldW: Math.round(f.width) };
    });
  })()`)
  report.longTextRows = longMeasured
  const longReq = longMeasured?.find(row => row.kind === 'requirement')
  const longSess = longMeasured?.find(row => row.kind === 'session')
  check('长需求/会话文本在上限内单行省略，且不压到状态列',
    longReq?.textEllipsis === true && longSess?.textEllipsis === true
    && longReq.fieldRight <= longReq.statusLeft && longSess.fieldRight <= longSess.statusLeft,
    { requirement: longReq, session: longSess })

  await screenshot('rest-card', measured.card)

  // ---- hover: content vs tail -------------------------------------------
  const moveTo = async point => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' })
    await sleep(180)
  }
  const hoverState = async kind => evaluate(`(() => {
    const row = document.querySelector('.dshc-board-card[data-task-id="${targetId}"] .dshc-board-card-identity-row[data-kind="${kind}"]');
    const field = row.querySelector('.dshc-board-card-field');
    const style = getComputedStyle(field);
    return { hovered: field.matches(':hover'), background: style.backgroundColor, rowHovered: row.matches(':hover'), rowBackground: getComputedStyle(row).backgroundColor };
  })()`)

  await moveTo(sessRow.contentPoint)
  const contentHover = await hoverState('session')
  check('hover 文本内容：字段命中且出现底色，行本身无整条底色', contentHover.hovered && contentHover.background !== 'rgba(0, 0, 0, 0)' && contentHover.rowBackground === 'rgba(0, 0, 0, 0)', contentHover)
  await screenshot('hover-content-card', measured.card)

  await moveTo(sessRow.tailPoint)
  const tailHover = await hoverState('session')
  check('hover 行尾空白：字段不命中、无 hover 底色', tailHover.hovered === false && tailHover.background === 'rgba(0, 0, 0, 0)', tailHover)
  await screenshot('hover-tail-card', measured.card)

  // ---- click: content (toggle filter) -----------------------------------
  const clickAt = async point => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 })
    await sleep(260)
  }
  const clickState = async kind => evaluate(`(() => {
    const row = document.querySelector('.dshc-board-card[data-task-id="${targetId}"] .dshc-board-card-identity-row[data-kind="${kind}"]');
    const field = row?.querySelector('.dshc-board-card-field');
    return {
      pressed: field?.getAttribute('aria-pressed') ?? null,
      active: field?.getAttribute('data-filter-active') ?? null,
      cards: document.querySelectorAll('.dshc-board-card').length,
      filter: document.querySelector('.dshc-board-filter-count')?.textContent ?? '',
      drawer: document.querySelector('.dshc-dm') !== null,
    };
  })()`)

  await clickAt(reqRow.contentPoint)
  const contentClick = await clickState('requirement')
  check('点需求内容：仍按需求筛选（原行为回归）', contentClick.pressed === 'true' && contentClick.cards === 2, contentClick)
  await screenshot('click-content-card', measured.card)
  await clickAt(reqRow.contentPoint)
  const afterToggleOff = await clickState('requirement')
  check('再点同一需求内容：取消筛选（原行为回归）', afterToggleOff.pressed === 'false' && afterToggleOff.cards === 4, afterToggleOff)

  // ---- click: row tail should not filter, falls through to card ----------
  await clickAt(sessRow.tailPoint)
  const tailClick = await clickState('session')
  check('点会话行尾空白：不触发会话筛选', tailClick.pressed === 'false', tailClick)
  check('点会话行尾空白：落回卡片打开详情（与卡片其它空白一致）', tailClick.drawer === true, tailClick)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await sleep(200)

  // ---- keyboard: Tab from card → workspace chip → requirement field ------
  const focusResult = await evaluate(`(() => {
    const card = document.querySelector('.dshc-board-card[data-task-id="${targetId}"]');
    card.focus();
    return document.activeElement === card;
  })()`)
  check('卡片可聚焦（键盘起点）', focusResult)
  const pressTab = async () => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
    await sleep(80)
  }
  await pressTab()
  const firstTab = await evaluate(`document.activeElement?.className ?? ''`)
  await pressTab()
  const keyboardFocus = await evaluate(`(() => {
    const el = document.activeElement;
    const style = el === null ? null : getComputedStyle(el);
    return { className: el?.className ?? '', field: el?.getAttribute('data-filter-field') ?? null, outline: style === null ? null : style.outlineStyle + ' ' + style.outlineWidth };
  })()`)
  report.keyboard = { firstTab, keyboardFocus }
  check('Tab 依次经过工作区胶囊后到达需求字段', keyboardFocus.field === 'requirement', { firstTab, keyboardFocus })
  await screenshot('focus-card', measured.card)
  const pressKey = async (key, code, vk) => {
    const text = key === 'Enter' ? '\r' : undefined
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(text === undefined ? {} : { text, unmodifiedText: text }) })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
    await sleep(300)
  }
  await pressKey('Enter', 'Enter', 13)
  const keyboardEnter = await clickState('requirement')
  check('键盘 Enter 仍能切换需求筛选（键盘可达）', keyboardEnter.pressed === 'true' && keyboardEnter.cards === 2, keyboardEnter)
  await pressKey('Enter', 'Enter', 13)
  const keyboardToggleOff = await clickState('requirement')
  check('键盘再次 Enter 取消筛选', keyboardToggleOff.pressed === 'false' && keyboardToggleOff.cards === 4, keyboardToggleOff)

  await pressTab()
  const sessionFocus = await evaluate(`(() => {
    const el = document.activeElement;
    return { className: el?.className ?? '', field: el?.getAttribute('data-filter-field') ?? null };
  })()`)
  check('Tab 继续到达会话字段（两行都可键盘聚焦）', sessionFocus.field === 'session', sessionFocus)
  await pressKey('Enter', 'Enter', 13)
  const keyboardSession = await clickState('session')
  check('键盘 Enter 切换会话筛选', keyboardSession.pressed === 'true' && keyboardSession.cards === 1, keyboardSession)
  await pressKey('Enter', 'Enter', 13)
  const keyboardSessionOff = await clickState('session')
  check('键盘再次 Enter 取消会话筛选', keyboardSessionOff.pressed === 'false' && keyboardSessionOff.cards === 4, keyboardSessionOff)

  await screenshot('rest-board', undefined)

  // ---- narrow column: container query status widths must not overflow ----
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(500)
  const narrow = await evaluate(`(() => {
    const round = value => Math.round(value * 100) / 100;
    const card = document.querySelector('.dshc-board-card[data-task-id="${targetId}"]');
    if (card === null) return null;
    const cardBox = card.getBoundingClientRect();
    const rows = [...card.querySelectorAll('.dshc-board-card-identity-row')].filter(row => row.querySelector('.dshc-board-card-field') !== null).map(row => {
      const field = row.querySelector('.dshc-board-card-field');
      const text = row.querySelector('.dshc-board-card-identity-text');
      const status = row.querySelector('.dshc-board-card-identity-status');
      const f = field.getBoundingClientRect(), s = status.getBoundingClientRect(), t = text.getBoundingClientRect(), r = row.getBoundingClientRect();
      return {
        kind: row.dataset.kind,
        fieldW: round(f.width), fieldRight: round(f.right), statusLeft: round(s.left), statusW: round(s.width),
        rowRight: round(r.right), rowClient: row.clientWidth, rowScroll: row.scrollWidth,
        overflow: row.scrollWidth > row.clientWidth + 1,
        ellipsis: text.scrollWidth > text.clientWidth + 1,
        statusRightGap: round(r.right - s.right),
      };
    });
    return { card: { x: round(cardBox.x), y: round(cardBox.y), w: round(cardBox.width), h: round(cardBox.height) }, rows };
  })()`)
  report.narrow = narrow
  check('窄列（容器查询状态列 46/42px）字段收缩不溢出、文本省略、状态列仍在右缘',
    narrow !== null && narrow.rows.length === 2 && narrow.rows.every(row => row.overflow === false && row.fieldRight <= row.statusLeft && row.statusRightGap === 0),
    narrow)
  await screenshot('narrow-card', narrow?.card)
} catch (error) {
  console.error(`[field-hit] ERROR ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
  results.push({ name: 'probe completed', ok: false, detail: String(error) })
} finally {
  chrome.kill('SIGTERM')
  fixture.kill('SIGTERM')
}

const failed = results.filter(result => !result.ok)
report.passed = results.length - failed.length
report.total = results.length
report.failed = failed
writeFileSync(resolve(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
console.log(`\n${results.length - failed.length}/${results.length} checks passed · ${outDir}`)
if (failed.length > 0 && !allowFail) process.exit(1)
process.exit(0)
