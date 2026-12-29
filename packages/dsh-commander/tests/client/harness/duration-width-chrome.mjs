/**
 * 极简 Chrome CDP 助手（无外部依赖），专用于 task-card 计时胶囊真实布局 harness。
 * 与 docs/validation 下的一次性几何脚本分开，保证 tests/client/harness 全量跑时自包含。
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function launchChrome({
  port = 9879,
  chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
} = {}) {
  const chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${String(port)}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-duration-width-'))}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--remote-allow-origins=*', '--no-sandbox', '--disable-dev-shm-usage',
    '--disable-breakpad', '--disable-crash-reporter', '--window-size=1440,4200', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  chrome.stderr.on('data', (chunk) => { stderr += String(chunk) })
  try {
    let version = null
    for (let i = 0; i < 120; i += 1) {
      try {
        version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json()
        break
      } catch { await sleep(200) }
    }
    if (version === null) throw new Error(`chrome did not start: ${stderr.slice(-800)}`)
    const target = await (await fetch(`http://127.0.0.1:${String(port)}/json/new?about:blank`, { method: 'PUT' })).json()
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
    let seq = 0
    const pending = new Map()
    ws.onmessage = (message) => {
      let data
      try { data = JSON.parse(String(message.data)) } catch { return }
      if (data.id === undefined) return
      const waiter = pending.get(data.id)
      if (waiter !== undefined) { pending.delete(data.id); waiter(data) }
    }
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, (data) => {
        if (data.error !== undefined) reject(new Error(`${method}: ${JSON.stringify(data.error)}`))
        else resolve(data.result ?? data)
      })
      ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)) } }, 30000)
    })
    await send('Page.enable')
    await send('Runtime.enable')
    const evaluate = async (expression) => {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (response.exceptionDetails !== undefined) throw new Error(JSON.stringify(response.exceptionDetails).slice(0, 1200))
      return response.result?.value
    }
    const setMetrics = ({ width, height, deviceScaleFactor = 1 }) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
    const setTheme = (theme) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    const navigate = async (url, expectedCards = 14) => {
      await send('Page.navigate', { url })
      for (let i = 0; i < 100; i += 1) {
        const ready = await evaluate(`document.readyState === 'complete' && document.querySelectorAll('.dshc-board-card').length === ${Number(expectedCards)}`)
        if (ready === true) { await evaluate('document.fonts.ready.then(() => true)'); return }
        await sleep(100)
      }
      throw new Error(`board cards not ready: ${url}`)
    }
    const screenshot = async ({ clip } = {}) => {
      const params = { format: 'png', captureBeyondViewport: false }
      if (clip !== undefined) params.clip = { ...clip, scale: clip.scale ?? 1 }
      const result = await send('Page.captureScreenshot', params)
      if (typeof result.data !== 'string') throw new Error('screenshot returned no data')
      return Buffer.from(result.data, 'base64')
    }
    const close = async () => {
      try { ws.send(JSON.stringify({ id: ++seq, method: 'Browser.close', params: {} })) } catch { /* ignore */ }
      try { ws.close() } catch { /* ignore */ }
      await sleep(300)
      try { chrome.kill('SIGTERM') } catch { /* already gone */ }
      await new Promise((resolve) => {
        if (chrome.exitCode !== null) { resolve(); return }
        chrome.once('exit', resolve)
        setTimeout(resolve, 500)
      })
      try { chrome.kill('SIGKILL') } catch { /* already gone */ }
    }
    return { version: version.Browser ?? '', send, evaluate, setMetrics, setTheme, navigate, screenshot, close }
  } catch (error) {
    chrome.kill('SIGKILL')
    throw error
  }
}

/** 隐藏工具条、把五列压成单列并强制每张卡外宽；与既有 board-*-shot 脚本口径一致。 */
export const forcedWidthCss = (cardWidth) => `
.dshc-board-columns { display:flex !important; grid-template-columns:none !important; overflow:visible !important; gap:8px !important; padding:8px 12px 14px !important; align-items:flex-start !important; }
.dshc-board-column { flex:none !important; width:${cardWidth + 18}px !important; height:auto !important; max-height:none !important; }
.dshc-board-column-body { overflow:visible !important; padding:8px !important; }
.dshc-board { overflow:visible !important; height:auto !important; }
body { overflow:visible !important; }
.dshc-deps-layer, .dshc-board-columns-wrap > svg { display:none !important; }
.dshc-board-filters, .dshc-board-tabs { display:none !important; }
.dshc-board-header { display:none !important; }
`
