#!/usr/bin/env node
/**
 * 关系轨悬停截图 / 几何探针（无头 Chrome + CDP）。
 *
 * 用途：验证「关系轨不遮挡卡片右下角操作按钮」。加载
 * `tests/client/harness/board-relations-shot.mjs` 生成的 highlight.html（真实
 * `lib/client.js` 渲染结果 + 真实 CSS/token），把鼠标移到指定卡片上触发 :hover，
 * 截图并输出卡片 / 轨 / 操作行 / 每个按钮的 DOM 矩形、轨与按钮的交集和净空。
 *
 * 用法：
 *   node packages/dsh-commander/tests/client/harness/board-relations-shot.mjs
 *   node tools/dev/board-rail-shot.mjs \
 *     --html packages/dsh-commander/tests/artifacts/board-relations/highlight.html \
 *     --out  docs/validation/release-v0.3.3-2026-12-07/rail \
 *     --task task_rel_r
 *
 * 可选参数：
 *   --no-hover  不移动鼠标（静止态截图，验证无亮轨/无操作行）
 *   --width     视口宽，默认 1440
 *   --height    视口高，默认 900
 *
 * 只读：只读本地 HTML、只写 --out 目录；Chrome 使用独立 user-data-dir，结束即关闭。
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const htmlPath = argOf('--html', 'packages/dsh-commander/tests/artifacts/board-relations/highlight.html')
const outDir = argOf('--out', '/tmp/dshc-board-rail-shot')
const taskId = argOf('--task', 'task_rel_p')
const hover = !process.argv.includes('--no-hover')
const width = Number(argOf('--width', '1440'))
const height = Number(argOf('--height', '900'))
const port = Number(argOf('--port', '9444'))
const chromePath = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')

mkdirSync(outDir, { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-rail-shot-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  `--window-size=${String(width)},${String(height)}`, '--remote-allow-origins=*',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let chromeStderr = ''
chrome.stderr.on('data', chunk => { chromeStderr += String(chunk) })

try {
  let version
  for (let i = 0; i < 80; i += 1) {
    try { version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json(); break } catch { await sleep(250) }
  }
  if (version === undefined) throw new Error(`chrome did not start: ${chromeStderr.slice(-1000)}`)
  const target = await (await fetch(`http://127.0.0.1:${String(port)}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let seq = 0
  const pending = new Map()
  ws.onmessage = message => {
    const data = JSON.parse(String(message.data))
    const waiter = pending.get(data.id)
    if (waiter !== undefined) { pending.delete(data.id); waiter(data) }
  }
  const send = (method, params = {}) => new Promise(resolve => {
    const id = ++seq
    pending.set(id, resolve)
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ error: { message: `timeout ${method}` } }) } }, 15000)
  })
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.error !== undefined) throw new Error(result.error.message)
    if (result.result?.exceptionDetails !== undefined) throw new Error(result.result.exceptionDetails.text)
    return result.result?.result?.value
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: pathToFileURL(htmlPath).href })
  await sleep(2500)

  const pageState = await evaluate(`(() => {
    const card = document.querySelector('.dshc-board-card[data-task-id="${taskId}"]');
    if (card === null) throw new Error('card not found: ${taskId}');
    const r = el => { const b = el.getBoundingClientRect(); return {
      x: +b.x.toFixed(2), y: +b.y.toFixed(2), width: +b.width.toFixed(2), height: +b.height.toFixed(2),
      right: +b.right.toFixed(2), bottom: +b.bottom.toFixed(2),
    } };
    const rail = card.querySelector('.dshc-rel-rail');
    const actions = card.querySelector('.dshc-board-card-actions');
    const buttons = [...card.querySelectorAll('.dshc-board-card-icon')];
    const rects = {
      card: r(card),
      rail: rail === null ? null : r(rail),
      actions: actions === null ? null : r(actions),
      buttons: buttons.map(button => ({ action: button.dataset.action ?? '', rect: r(button) })),
    };
    const intersections = rects.rail === null ? [] : rects.buttons.filter(({ rect }) => !(
      rect.right <= rects.rail.x || rect.x >= rects.rail.right || rect.bottom <= rects.rail.y || rect.y >= rects.rail.bottom
    )).map(entry => entry.action);
    const maxButtonRight = rects.buttons.reduce((max, entry) => Math.max(max, entry.rect.right), -Infinity);
    return {
      rects,
      railDom: rail === null ? null : {
        right: getComputedStyle(rail).right, width: getComputedStyle(rail).width,
        opacity: getComputedStyle(rail).opacity, pointerEvents: getComputedStyle(rail).pointerEvents,
        position: getComputedStyle(rail).position, segments: rail.querySelectorAll('.dshc-rel-seg').length,
      },
      actionsDom: actions === null ? null : {
        right: getComputedStyle(actions).right, opacity: getComputedStyle(actions).opacity,
        pointerEvents: getComputedStyle(actions).pointerEvents,
      },
      intersections,
      clearancePx: rects.rail === null ? null : +(rects.rail.x - maxButtonRight).toFixed(2),
      buttonHits: buttons.map(button => {
        const b = button.getBoundingClientRect();
        const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return { action: button.dataset.action ?? '', tag: hit?.tagName ?? null, className: typeof hit?.className === 'string' ? hit.className : null };
      }),
    };
  })()`)
  if (pageState.rects.rail === null) throw new Error(`rail missing on ${taskId}`)

  if (hover) {
    const { card } = pageState.rects
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: card.x + card.width / 2, y: card.y + card.height / 2, button: 'none' })
    await sleep(700)
  }
  const hoverState = await evaluate(`(() => {
    const card = document.querySelector('.dshc-board-card[data-task-id="${taskId}"]');
    const rail = card.querySelector('.dshc-rel-rail');
    const actions = card.querySelector('.dshc-board-card-actions');
    return {
      hovered: card.matches(':hover'),
      railOpacity: rail === null ? null : getComputedStyle(rail).opacity,
      actionsOpacity: actions === null ? null : getComputedStyle(actions).opacity,
      actionsPointerEvents: actions === null ? null : getComputedStyle(actions).pointerEvents,
      litGroup: document.querySelectorAll('.dshc-board-card[data-rel-chain="true"]').length,
      dimmed: document.querySelectorAll('.dshc-board-card[data-rel-dim="true"]').length,
    };
  })()`)

  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  if (typeof shot.result?.data !== 'string') throw new Error('screenshot failed')
  writeFileSync(join(outDir, hover ? 'hover.png' : 'rest.png'), Buffer.from(shot.result.data, 'base64'))

  const { card } = pageState.rects
  const clip = {
    x: Math.max(0, card.x - 24), y: Math.max(0, card.y - 24),
    width: Math.min(width - Math.max(0, card.x - 24), card.width + 48),
    height: Math.min(height - Math.max(0, card.y - 24), card.height + 48), scale: 3,
  }
  const zoom = await send('Page.captureScreenshot', { format: 'png', clip })
  if (typeof zoom.result?.data === 'string') writeFileSync(join(outDir, hover ? 'hover-zoom.png' : 'rest-zoom.png'), Buffer.from(zoom.result.data, 'base64'))

  const report = {
    html: htmlPath, taskId, viewport: { width, height }, chrome: version.Browser,
    hovered: hover, page: pageState, hoverState,
    verdict: {
      railOutsideCard: pageState.rects.rail.x >= pageState.rects.card.right,
      overlapsAnyButton: pageState.intersections.length > 0,
      clearancePx: pageState.clearancePx,
      actionButtons: pageState.rects.buttons.length,
      actionsVisible: hoverState.actionsOpacity === '1',
      railLit: hoverState.railOpacity === '1',
    },
  }
  writeFileSync(join(outDir, 'probe.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report.verdict, null, 2))
  console.log(`saved ${outDir}`)
  ws.close()
} finally {
  chrome.kill('SIGTERM')
  await sleep(500)
  try { chrome.kill('SIGKILL') } catch { /* already gone */ }
}
