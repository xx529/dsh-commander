#!/usr/bin/env node
/**
 * 看板卡片身份行几何测量 + 可选对齐参考线截图。
 *
 * 加载 tests/artifacts/board-chip/*.html（真实 lib/client.js 的静态渲染 + 真实 STYLES），
 * 用无头 Chrome 在指定宽度渲染；测量每张三行身份的 icon 左缘、文本起点、状态列右缘、
 * 工作区 chip 宽度/右缘与未读徽标左缘；--guides 1 时在目标卡上画三条竖参考线并截图。
 *
 * 用法：
 *   node tools/dev/board-align-shot.mjs --html <file.html> --out <png> \
 *     [--width 1440] [--height 900] [--dark 1] [--guides 0] [--card <task-id>] \
 *     [--clip x,y,w,h] [--scale 1] [--full 0]
 * 只读：只读本地 HTML、只写 --out；Chrome 使用临时 user-data-dir，结束即关闭。
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const htmlPath = argOf('--html')
const outPath = argOf('--out', '/tmp/board-align.png')
const width = Number(argOf('--width', '1440'))
const height = Number(argOf('--height', '900'))
const dark = argOf('--dark', '1') === '1'
const guides = argOf('--guides', '0') === '1'
const cardId = argOf('--card')
const clipArg = argOf('--clip')
const scale = Number(argOf('--scale', '1'))
const jsonPath = argOf('--json')
const full = argOf('--full', '0') === '1'
const port = Number(argOf('--port', '9460'))
const chromePath = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
if (htmlPath === undefined) throw new Error('usage: --html <html> --out <png>')
mkdirSync(dirname(outPath), { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-align-shot-'))}`,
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
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ error: { message: `timeout ${method}` } }) } }, 20000)
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
  await send('Page.navigate', { url: pathToFileURL(htmlPath).href })
  await sleep(900)
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.result?.exceptionDetails !== undefined) throw new Error(result.result.exceptionDetails.text)
    return result.result?.result?.value
  }
  await evaluate('document.fonts.ready.then(() => true)')

  const measure = await evaluate(`(() => {
    const round = value => Math.round(value * 100) / 100;
    const rect = element => {
      if (element === null) return null;
      const box = element.getBoundingClientRect();
      return { x: round(box.x), y: round(box.y), right: round(box.right), bottom: round(box.bottom), w: round(box.width), h: round(box.height) };
    };
    const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
      const rows = [...card.querySelectorAll('.dshc-board-card-identity-row')].map(row => ({
        kind: row.dataset.kind ?? '',
        icon: rect(row.querySelector('.dshc-board-card-identity-icon')),
        text: rect(row.querySelector('.dshc-board-card-identity-text')),
        textScroll: (() => { const el = row.querySelector('.dshc-board-card-identity-text'); return el === null ? null : Math.round(el.scrollWidth * 100) / 100; })(),
        textClient: (() => { const el = row.querySelector('.dshc-board-card-identity-text'); return el === null ? null : Math.round(el.clientWidth * 100) / 100; })(),
        ellipsis: (() => { const el = row.querySelector('.dshc-board-card-identity-text'); return el === null ? null : el.scrollWidth > el.clientWidth + 1; })(),
        status: rect(row.querySelector('.dshc-board-card-identity-status')),
        chip: rect(row.querySelector('.dshc-ws-chip')),
        row: rect(row),
        overflow: row.scrollWidth > row.clientWidth + 1,
      }));
      const badge = card.querySelector('.dshc-board-badge[data-tone="unread"]');
      return {
        id: card.dataset.taskId ?? '',
        unread: card.dataset.unread === 'true',
        card: rect(card),
        badge: rect(badge),
        rows,
      };
    });
    const columns = [...document.querySelectorAll('.dshc-board-column')].map(column => ({
      id: column.dataset.column ?? '',
      collapsed: column.dataset.collapsed === 'true',
      count: column.querySelector('.dshc-board-count')?.textContent ?? '',
      rect: rect(column),
      head: rect(column.querySelector('.dshc-board-column-head')),
      body: rect(column.querySelector('.dshc-board-column-body')),
      collapseButton: rect(column.querySelector('.dshc-board-column-collapse')),
    }));
    const filterBar = document.querySelector('.dshc-board-filters');
    const keywordInput = document.querySelector('.dshc-board-filter-input');
    return {
      viewport: { width: innerWidth, height: innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
      summary: document.querySelector('.dshc-board-filter-count')?.textContent ?? '',
      filterBar: filterBar === null ? null : {
        rect: rect(filterBar),
        overflow: filterBar.scrollWidth > filterBar.clientWidth + 1,
      },
      keywordInput: rect(keywordInput),
      restoreControl: (() => {
        const button = document.querySelector('.dshc-board-filter-restore');
        return button === null ? null : { text: button.textContent, rect: rect(button) };
      })(),
      columnsScroll: (() => {
        const grid = document.querySelector('.dshc-board-columns');
        return grid === null ? null : { clientWidth: grid.clientWidth, scrollWidth: grid.scrollWidth };
      })(),
      keywordHits: [...document.querySelectorAll('.dshc-board-keyword-hit')].map(mark => mark.textContent),
      columns,
      cards,
    };
  })()`)
  const report = { ...measure, html: htmlPath }
  console.log(JSON.stringify(measure))

  if (guides) {
    const targetId = cardId ?? measure.cards[0]?.id
    const target = measure.cards.find(card => card.id === targetId)
    if (target === undefined) throw new Error(`card not found for guides: ${String(targetId)}`)
    const reqRow = target.rows.find(row => row.kind === 'requirement')
    const sessRow = target.rows.find(row => row.kind === 'session')
    const wsRow = target.rows.find(row => row.kind === 'workspace')
    if (reqRow === undefined || sessRow === undefined || wsRow === undefined) throw new Error('identity rows incomplete')
    const iconX = reqRow.icon?.x
    const textX = reqRow.text?.x
    const statusRight = sessRow.status?.right
    const chipRight = wsRow.chip?.right
    const overlay = {
      iconX, textX, statusRight, chipRight,
      rows: target.rows.map(row => ({
        kind: row.kind,
        iconX: row.icon?.x ?? null,
        textX: row.text?.x ?? null,
        statusRight: row.status?.right ?? null,
        chipRight: row.chip?.right ?? null,
      })),
    }
    await evaluate(`(() => {
      const target = document.querySelector('.dshc-board-card[data-task-id="${targetId}"]');
      if (target === null) return false;
      const card = target.getBoundingClientRect();
      const old = document.getElementById('dshc-align-guides');
      if (old !== null) old.remove();
      const layer = document.createElement('div');
      layer.id = 'dshc-align-guides';
      layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;';
      const top = Math.max(8, card.top - 22);
      const bottom = Math.min(innerHeight - 4, card.bottom + 6);
      const line = (x, color, label, align, row) => {
        if (typeof x !== 'number') return;
        const el = document.createElement('div');
        el.style.cssText = 'position:absolute;top:' + top + 'px;height:' + Math.max(12, bottom - top) + 'px;width:0;border-left:1px dashed ' + color + ';';
        el.style.left = x + 'px';
        layer.appendChild(el);
        const tag = document.createElement('span');
        tag.textContent = label;
        const rightAligned = align === 'right';
        tag.style.cssText = 'position:absolute;left:' + (rightAligned ? x - 3 : x + 3) + 'px;top:' + (top - 2 - (row ?? 0) * 15) + 'px;padding:1px 4px;border-radius:3px;background:' + color + ';color:#fff;font-size:9px;line-height:12px;white-space:nowrap;'
          + (rightAligned ? 'transform:translateX(-100%);' : '');
        layer.appendChild(tag);
      };
      line(${JSON.stringify(iconX)}, '#3b82f6', 'icon ${String(iconX ?? '')}', 'left', 1);
      line(${JSON.stringify(textX)}, '#ef4444', 'text ${String(textX ?? '')}', 'left', 0);
      line(${JSON.stringify(statusRight)}, '#22c55e', 'status→${String(statusRight ?? '')}', 'right', 0);
      line(${JSON.stringify(chipRight)}, '#a855f7', 'chip→${String(chipRight ?? '')}', 'right', 2);
      const caption = document.createElement('div');
      caption.textContent = '三行文本起点一致：${String(textX ?? '')}px · icon 左缘 ${String(iconX ?? '')}px · 状态列右缘 ${String(statusRight ?? '')}px';
      caption.style.cssText = 'position:absolute;left:12px;top:12px;padding:5px 8px;border-radius:5px;background:rgba(15,23,42,.9);color:#f8fafc;font-size:11px;line-height:15px;box-shadow:0 2px 8px rgba(0,0,0,.35);';
      layer.appendChild(caption);
      document.body.appendChild(layer);
      return true;
    })()`)
    report.guides = overlay
    console.log(JSON.stringify({ guides: overlay }))
  }
  if (jsonPath !== undefined) writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`)

  const metrics = await send('Page.getLayoutMetrics')
  const content = metrics.result?.cssContentSize ?? { width, height }
  let clip
  if (clipArg !== undefined) {
    const [x, y, w, h] = clipArg.split(',').map(Number)
    clip = { x, y, width: w, height: h, scale }
  } else if (guides && cardId !== undefined) {
    // 目标卡 + 12px 边距；参考线标签在卡上方，向上多留 26px。
    const target = measure.cards.find(card => card.id === cardId)
    if (target !== undefined) {
      const x = Math.max(0, target.card.x - 12)
      const y = Math.max(0, target.card.y - 60)
      const w = Math.min(width - x, target.card.w + 24)
      const h = Math.min(height - y, target.card.h + 72)
      clip = { x, y, width: w, height: h, scale }
    }
  }
  const shotHeight = full ? Math.max(height, Math.ceil(content.height)) : (clip?.height ?? height)
  const shot = await send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: full && clipArg === undefined,
    ...(full && clipArg === undefined ? { clip: { x: 0, y: 0, width, height: shotHeight, scale } } : clip === undefined ? {} : { clip }),
  })
  if (shot.result?.data === undefined) throw new Error('screenshot failed')
  writeFileSync(outPath, Buffer.from(shot.result.data, 'base64'))
  console.log(`${outPath} ${width}x${shotHeight}${clip === undefined ? '' : ` clip=${JSON.stringify(clip)}`}`)
  ws.close()
} finally {
  chrome.kill('SIGTERM')
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch { /* noop */ }
}
