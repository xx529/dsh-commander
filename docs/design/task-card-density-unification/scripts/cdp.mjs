/** 极简 Chrome CDP 助手（无外部依赖）— 隔离临时 profile，只用于本地静态原型截图。 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
export const CHROME = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

export async function launchChrome({ port = 9600 + Math.floor(Math.random() * 300), windowSize = '1440,900' } = {}) {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${String(port)}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-density-design-'))}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--remote-allow-origins=*', '--no-sandbox', '--disable-dev-shm-usage',
    '--disable-breakpad', '--disable-crash-reporter', `--window-size=${windowSize}`, '--force-color-profile=srgb',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  chrome.stderr.on('data', chunk => { stderr += String(chunk) })
  try {
    let version = null
    for (let i = 0; i < 150; i += 1) {
      try { version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json(); break } catch { await sleep(200) }
    }
    if (version === null) throw new Error(`chrome did not start: ${stderr.slice(-800)}`)
    const target = await (await fetch(`http://127.0.0.1:${String(port)}/json/new?about:blank`, { method: 'PUT' })).json()
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
    let seq = 0
    const pending = new Map()
    ws.onmessage = message => {
      let data
      try { data = JSON.parse(String(message.data)) } catch { return }
      if (data.id === undefined) return
      const waiter = pending.get(data.id)
      if (waiter !== undefined) { pending.delete(data.id); waiter(data) }
    }
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, data => {
        if (data.error !== undefined) reject(new Error(`${method}: ${JSON.stringify(data.error)}`))
        else resolve(data.result ?? data)
      })
      ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)) } }, 30000)
    })
    await send('Page.enable'); await send('Runtime.enable')
    const evaluate = async expression => {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (response.exceptionDetails !== undefined) throw new Error(JSON.stringify(response.exceptionDetails).slice(0, 1500))
      return response.result?.value
    }
    const setMetrics = ({ width, height, deviceScaleFactor = 1 }) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
    const setTheme = async theme => {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    }
    const navigate = async (url, { waitFor = '.dshc-board-card', theme, width, height } = {}) => {
      if (theme !== undefined) await setTheme(theme)
      if (width !== undefined && height !== undefined) await setMetrics({ width, height })
      await send('Page.navigate', { url: url.startsWith('file:') || url.startsWith('http') ? url : pathToFileURL(url).href })
      for (let i = 0; i < 120; i += 1) {
        const ready = await evaluate(`Boolean(document.querySelector(${JSON.stringify(waitFor)})) && document.readyState === 'complete'`)
        if (ready === true) return
        await sleep(100)
      }
      throw new Error(`page not ready for ${waitFor}: ${url}`)
    }
    const screenshot = async ({ clip, format = 'png', captureBeyondViewport = false } = {}) => {
      const params = { format, captureBeyondViewport, fromSurface: true }
      if (clip !== undefined) params.clip = { ...clip, scale: clip.scale ?? 1 }
      const result = await send('Page.captureScreenshot', params)
      if (typeof result.data !== 'string') throw new Error('screenshot returned no data')
      return Buffer.from(result.data, 'base64')
    }
    const layoutMetrics = async () => {
      const r = await send('Page.getLayoutMetrics')
      return { cssWidth: r.cssLayoutViewport.clientWidth, cssHeight: r.cssLayoutViewport.clientHeight, contentHeight: r.cssContentSize.height, contentWidth: r.cssContentSize.width }
    }
    const close = async () => {
      try { ws.close() } catch { /* ignore */ }
      chrome.kill('SIGTERM')
      await sleep(200)
      try { chrome.kill('SIGKILL') } catch { /* already gone */ }
    }
    return { version: version.Browser ?? '', send, evaluate, setMetrics, setTheme, navigate, screenshot, layoutMetrics, close, sleep }
  } catch (error) {
    chrome.kill('SIGKILL')
    throw error
  }
}
