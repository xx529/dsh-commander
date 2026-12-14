#!/usr/bin/env node
/**
 * 看板筛选/列内滚动依赖连线浏览器探针（无头 Chrome + 真实 lib/client.js + 真实 CSS 布局）。
 *
 * 复现 2026-12-14 第 2 轮用户截图场景：
 *   football-lab 待派发 2 张（依赖待验收列）；待验收 10 张（筛选后 6）、已验收 15 张（筛选后 6）。
 * 在真实布局下列内滚动，验证每条虚线两端都落在完全可见的卡片上（无悬空线），并输出截图。
 *
 * 用法：
 *   node tools/dev/board-filter-scroll-probe.mjs [--out-dir <dir>] [--width 1440] [--height 900]
 *   [--chrome <path>] [--port 9481]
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
const outDir = argOf('--out-dir', resolve(repo, 'packages/dsh-commander/tests/artifacts/board-filter-scroll'))
const width = Number(argOf('--width', '1440'))
const height = Number(argOf('--height', '900'))
const port = Number(argOf('--port', '9481'))
const chromePath = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const serverPath = resolve(repo, 'packages/dsh-commander/tests/client/harness/board-filter-scroll-live.mjs')

mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const results = []
function check(name, condition, detail) {
  const ok = Boolean(condition)
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}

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
console.log(`[filter-scroll] fixture ${base}`)

const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-filter-scroll-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  `--window-size=${String(width)},${String(height)}`, '--remote-allow-origins=*',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let chromeStderr = ''
chrome.stderr.on('data', chunk => { chromeStderr += String(chunk) })

const report = { base, width, height, assertions: results, states: [], shots: {} }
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
  const screenshot = async name => {
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    if (shot.result?.data === undefined) throw new Error(`screenshot failed: ${name}`)
    const file = resolve(outDir, `${name}.png`)
    writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
    report.shots[name] = file
    console.log(`[filter-scroll] shot ${file}`)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await send('Page.navigate', { url: base })
  let ready = false
  for (let i = 0; i < 120; i += 1) {
    ready = await evaluate(`document.querySelector('.dshc-board-card[data-task-id="p_1"]') !== null`).catch(() => false)
    if (ready) break
    await sleep(100)
  }
  if (!ready) {
    const title = await evaluate('document.title')
    throw new Error(`fixture board did not render (title=${String(title)}, stderr=${chromeStderr.slice(-400)})`)
  }
  await evaluate('document.fonts.ready.then(() => true)')
  await sleep(250)

  // 页面内统一量测：实际可见卡片（渲染 + 完整落在列滚动视口/列滚动容器内）、连线端点与卡片矩形。
  const measureScript = `(() => {
    const round = value => Math.round(value * 100) / 100;
    const rectOf = element => {
      const box = element.getBoundingClientRect();
      return { left: round(box.left), top: round(box.top), right: round(box.right), bottom: round(box.bottom), width: round(box.width), height: round(box.height) };
    };
    const wrap = document.querySelector('.dshc-board-columns-wrap');
    const columns = document.querySelector('.dshc-board-columns');
    const wrapRect = rectOf(wrap);
    const columnsRect = rectOf(columns);
    const cards = [...wrap.querySelectorAll('.dshc-board-card[data-task-id]')];
    const visibleIds = new Set();
    const rects = new Map();
    for (const card of cards) {
      const id = card.dataset.taskId;
      const body = card.closest('.dshc-board-column-body');
      const box = rectOf(card);
      const bodyRect = body === null ? null : rectOf(body);
      rects.set(id, box);
      const inWrap = box.left >= wrapRect.left - 0.5 && box.right <= wrapRect.right + 0.5
        && box.top >= wrapRect.top - 0.5 && box.bottom <= wrapRect.bottom + 0.5;
      const inColumns = box.left >= columnsRect.left - 0.5 && box.right <= columnsRect.right + 0.5
        && box.top >= columnsRect.top - 0.5 && box.bottom <= columnsRect.bottom + 0.5;
      const inBody = bodyRect !== null && box.left >= bodyRect.left - 0.5 && box.right <= bodyRect.right + 0.5
        && box.top >= bodyRect.top - 0.5 && box.bottom <= bodyRect.bottom + 0.5;
      if (inWrap && inColumns && inBody) visibleIds.add(id);
    }
    const edges = [...wrap.querySelectorAll('.dshc-dep-edge')].map(edge => {
      const key = edge.getAttribute('data-edge-key');
      const [depId, taskId] = String(key).split('->');
      const d = edge.getAttribute('d') ?? '';
      const nums = (d.match(/-?\\d+(?:\\.\\d+)?/g) ?? []).map(Number);
      // 连线 d 坐标相对 columns-wrap，卡片矩形是视口坐标：统一换算成视口坐标再比对。
      const start = { x: nums[0], y: nums[1] };
      const end = { x: nums[nums.length - 2], y: nums[nums.length - 1] };
      const startAbs = { x: start.x + wrapRect.left, y: start.y + wrapRect.top };
      const endAbs = { x: end.x + wrapRect.left, y: end.y + wrapRect.top };
      const inCard = (point, box) => point !== undefined && Number.isFinite(point.x) && Number.isFinite(point.y)
        && point.x >= box.left - 1.5 && point.x <= box.right + 1.5
        && point.y >= box.top - 1.5 && point.y <= box.bottom + 1.5;
      const depBox = rects.get(depId);
      const taskBox = rects.get(taskId);
      return {
        key,
        start: startAbs, end: endAbs,
        bothVisible: visibleIds.has(depId) && visibleIds.has(taskId),
        anchored: depBox !== undefined && taskBox !== undefined && inCard(startAbs, depBox) && inCard(endAbs, taskBox),
        inViewport: start.x >= -0.5 && start.x <= wrapRect.width + 0.5 && start.y >= -0.5 && start.y <= wrapRect.height + 0.5
          && end.x >= -0.5 && end.x <= wrapRect.width + 0.5 && end.y >= -0.5 && end.y <= wrapRect.height + 0.5,
      };
    });
    const reviewBody = document.querySelector('.dshc-board-column[data-column="review"] .dshc-board-column-body');
    const columnsCount = {};
    for (const section of document.querySelectorAll('.dshc-board-column')) {
      columnsCount[section.dataset.column] = section.querySelectorAll('.dshc-board-card[data-task-id]').length;
    }
    return {
      rects: Object.fromEntries(rects),
      visibleIds: [...visibleIds].sort(),
      clippedIds: cards.map(card => card.dataset.taskId).filter(id => !visibleIds.has(id)).sort(),
      edges,
      columnsCount,
      summary: document.querySelector('.dshc-board-filter-count')?.textContent ?? '',
      reviewScroll: reviewBody === null ? null : {
        scrollTop: Math.round(reviewBody.scrollTop),
        scrollHeight: reviewBody.scrollHeight,
        clientHeight: reviewBody.clientHeight,
        maxScroll: Math.max(0, reviewBody.scrollHeight - reviewBody.clientHeight),
      },
    };
  })()`
  const measure = () => evaluate(measureScript)
  const expectEdgesValid = (label, state) => {
    const dangling = state.edges.filter(edge => !edge.bothVisible || !edge.anchored || !edge.inViewport)
    check(`${label}：无悬空线（每条边两端卡片完整可见且端点落在卡片上）`, dangling.length === 0,
      dangling.length === 0 ? state.edges.map(edge => edge.key).join(',') : JSON.stringify(dangling))
  }
  const focusProposed = async () => {
    const point = await evaluate(`(() => {
      const card = document.querySelector('.dshc-board-card[data-task-id="p_1"]');
      if (card === null) return null;
      const rect = card.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`)
    if (point === null) throw new Error('p_1 card missing')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' })
    await sleep(220)
  }
  const scrollReview = async expression => {
    await evaluate(`(() => {
      const body = document.querySelector('.dshc-board-column[data-column="review"] .dshc-board-column-body');
      if (body === null) return false;
      body.scrollTop = ${expression};
      body.dispatchEvent(new Event('scroll'));
      return true;
    })()`)
    await sleep(220)
  }
  const recordState = async (name, state) => {
    report.states.push({ name, edges: state.edges.map(edge => edge.key), visibleIds: state.visibleIds, clippedIds: state.clippedIds, columnsCount: state.columnsCount, summary: state.summary, reviewScroll: state.reviewScroll })
    await screenshot(name)
  }

  // ---- 1) 未筛选：待验收 10 张列内可滚动，顶部只画可见依赖 ----
  await focusProposed()
  let state = await measure()
  check('未筛选：待派发 2 / 待验收 10 / 已验收 15',
    state.columnsCount.proposed === 2 && state.columnsCount.review === 10 && state.columnsCount.done === 15,
    state.columnsCount)
  check('未筛选：待验收列真实可滚动（scrollHeight > clientHeight）', state.reviewScroll !== null && state.reviewScroll.scrollHeight > state.reviewScroll.clientHeight, state.reviewScroll)
  check('未筛选顶部存在被列滚动裁掉但仍在 DOM 的待验收卡', state.clippedIds.some(id => id.startsWith('r_')), state.clippedIds.join(','))
  expectEdgesValid('未筛选顶部', state)
  check('未筛选顶部：边缘只连可见的 r_1..r_5（r_6 被列底裁掉）',
    state.edges.every(edge => !edge.key.startsWith('r_6->')) && state.edges.length > 0,
    state.edges.map(edge => edge.key).join(','))
  await recordState('01-unfiltered-top', state)

  // ---- 2) 列内滚动到中间/底部 ----
  await scrollReview(`${state.reviewScroll.maxScroll} * 0.5`)
  state = await measure()
  expectEdgesValid('未筛选滚动到中间', state)
  await recordState('02-unfiltered-middle', state)

  await scrollReview(`${state.reviewScroll.maxScroll}`)
  state = await measure()
  expectEdgesValid('未筛选滚动到底部', state)
  await recordState('03-unfiltered-bottom', state)

  // ---- 3) 工作区筛选（待验收 6 / 已验收 6）：清空滚动后重新聚焦 ----
  await scrollReview('0')
  await evaluate(`(() => {
    const chip = document.querySelector('.dshc-board-card[data-task-id="p_1"] [data-filter-field="workspace"]');
    chip?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  })()`)
  await sleep(260)
  await focusProposed()
  state = await measure()
  check('工作区筛选后：待派发 2 / 待验收 6 / 已验收 6', state.columnsCount.proposed === 2 && state.columnsCount.review === 6 && state.columnsCount.done === 6, state.columnsCount)
  check('工作区筛选后：摘要显示 14/27', state.summary === '显示 14/27', state.summary)
  expectEdgesValid('工作区筛选顶部', state)
  check('工作区筛选后：r_6 被列底裁掉时不画线', state.edges.every(edge => !edge.key.startsWith('r_6->')), state.edges.map(edge => edge.key).join(','))
  await recordState('04-filtered-6-6-top', state)

  await scrollReview(`${state.reviewScroll.maxScroll}`)
  state = await measure()
  expectEdgesValid('工作区筛选 + 滚动到底部', state)
  check('工作区筛选 + 滚到底：r_6 进入可视区后连线接回', state.edges.some(edge => edge.key === 'r_6->p_1'), state.edges.map(edge => edge.key).join(','))
  await recordState('05-filtered-6-6-bottom', state)

  // ---- 4) 清空筛选恢复 ----
  await evaluate(`(() => { document.querySelector('.dshc-board-filter-clear')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true })()`)
  await sleep(260)
  await scrollReview('0')
  await focusProposed()
  state = await measure()
  check('清空筛选恢复：2 / 10 / 15', state.columnsCount.proposed === 2 && state.columnsCount.review === 10 && state.columnsCount.done === 15, state.columnsCount)
  expectEdgesValid('恢复筛选', state)
  await recordState('06-restored', state)

  const failed = results.filter(entry => !entry.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  report.passed = failed.length === 0
  writeFileSync(resolve(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  ws.close()
  if (failed.length > 0) process.exitCode = 1
} finally {
  fixture.kill('SIGTERM')
  chrome.kill('SIGTERM')
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch { /* noop */ }
  try { fixture.kill('SIGKILL') } catch { /* noop */ }
}
