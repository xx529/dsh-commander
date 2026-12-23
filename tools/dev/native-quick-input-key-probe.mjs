#!/usr/bin/env node
/**
 * 快捷输入键盘焦点探针（回归护栏）。
 *
 * 背景：v0.4.12 为「全屏置顶」把 bubble 窗从 TaoWindow(NSWindow) 重分类为无边框 NSPanel。
 * 无边框 NSPanel 默认 canBecomeKeyWindow=false，重分类又丢掉了 tao 的
 * `canBecomeKeyWindow -> focusable` 覆写，于是 quick 输入框拿不到 key window 焦点，
 * 点击后无法键入文本。
 *
 * 本探针用最小 loopback 页面 + 真实 native shell（不启动 DSH）：
 *  1. bubble 页打开 quick 输入框并 focus() → 断言 document.hasFocus() 为 true（旧壳为 false）；
 *  2. 用系统级键盘（osascript / System Events，需要辅助功能权限）真实键入 abc → 退格 →
 *     全选清空 → 粘贴中文 → 退格 → Enter；
 *  3. 恢复用户原输入法后（若是拼音输入法）再发一次按键，观察 IME composition 事件；
 *     真实中文候选词上屏取决于用户输入法词库，不做硬断言，只记录。
 * 会临时切到 ABC 输入源完成确定性键入，结束时（含失败）恢复原输入源与剪贴板。
 * 环境变量 DSHC_PROBE_NO_KEYS=1 时只做焦点断言（不做系统键盘注入）。
 *
 * 用法：node tools/dev/native-quick-input-key-probe.mjs
 * 前置：pnpm --filter dsh-commander build:native
 * 退出码：0 = PASS；1 = FAIL；2 = 原生壳产物缺失
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { arch, platform, tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('../../packages/dsh-commander/', import.meta.url).pathname
const binary = process.env.DSHC_PROBE_BINARY || join(root, 'native', 'dist', `${platform()}-${arch() === 'x64' ? 'x64' : arch()}`, 'dsh-commander-shell')
if (!existsSync(binary)) {
  console.error(`[quick-key] missing shell binary: ${binary}`)
  console.error('[quick-key] run: pnpm --filter dsh-commander build:native')
  process.exit(2)
}
const noKeys = process.env.DSHC_PROBE_NO_KEYS === '1'

const INPUTSLIST_SWIFT = `
import Carbon
func sourceId(_ src: TISInputSource) -> String {
    guard let ptr = TISGetInputSourceProperty(src, kTISPropertyInputSourceID) else { return "" }
    return (Unmanaged<CFString>.fromOpaque(ptr).takeUnretainedValue() as String)
}
let current = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue()
let currentId = current.map(sourceId) ?? ""
if CommandLine.arguments.count > 1 {
    let wanted = CommandLine.arguments[1]
    if wanted != currentId, let list = TISCreateInputSourceList(nil, false)?.takeRetainedValue() as? [TISInputSource] {
        if let target = list.first(where: { sourceId($0) == wanted }) {
            let status = TISSelectInputSource(target)
            print("select \\(wanted): status=\\(status)")
        } else {
            print("not found: \\(wanted)")
            exit(2)
        }
    }
}
if let cur = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue() {
    print(sourceId(cur))
}
`

const helperDir = join(tmpdir(), 'dshc-input-source-helper')
const helperBin = join(helperDir, 'inputsource')

function ensureInputSourceHelper() {
  if (existsSync(helperBin)) return true
  try {
    mkdirSync(helperDir, { recursive: true })
    const source = join(helperDir, 'inputsource.swift')
    writeFileSync(source, INPUTSLIST_SWIFT)
    const result = spawnSync('swiftc', ['-O', source, '-o', helperBin], { encoding: 'utf8' })
    return result.status === 0 && existsSync(helperBin)
  } catch {
    return false
  }
}

function pageFor(role) {
  const common = `
  window.__COMMANDER_SHELL__ = { token: 'quick-key', locale: 'zh', theme: 'follow', role: ${JSON.stringify(role)}, panel: false };
  function beacon(tag, extra) {
    fetch('/beacon?m=' + encodeURIComponent(JSON.stringify(Object.assign({ role: ${JSON.stringify(role)}, tag: tag, t: Math.round(performance.now()) }, extra || {})))).catch(function () {});
  }
  window.addEventListener('focus', function () { beacon('win-focus'); });
  window.addEventListener('blur', function () { beacon('win-blur'); });
  `
  if (role === 'ball') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body,#root{width:100%;height:100%;margin:0;background:transparent}</style></head><body><div id="root"></div><script>
    ${common}
    // 等三个窗都加载好再唤起 quick 输入（真实路径：Rust show_quick_input → set_focus + emit）。
    setTimeout(function () {
      window.__TAURI__.core.invoke('set_quick_input', { open: true })
        .then(function () { beacon('quick-invoke-ok'); })
        .catch(function (error) { beacon('quick-invoke-error', { error: String(error) }); });
    }, 1200);
    </script></body></html>`
  }
  if (role === 'bubble') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body,#root{width:100%;height:100%;margin:0;padding:0;background:transparent;overflow:hidden}
    #quick{position:absolute;left:20px;right:60px;top:16px;height:36px;font:14px -apple-system;background:#fff;color:#000;border:1px solid #888}
    </style></head><body><div id="root"><input id="quick" autocomplete="off" spellcheck="false"></div><script>
    ${common}
    var input = document.getElementById('quick');
    var focusedOnce = false;
    function snapshot(tag) {
      beacon(tag, {
        doc: document.hasFocus(),
        active: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null,
        value: input.value,
        focus: input.matches(':focus'),
      });
    }
    input.addEventListener('input', function () { snapshot('value:' + input.value); });
    input.addEventListener('keydown', function (event) { beacon('key:' + event.key); });
    input.addEventListener('compositionstart', function () { beacon('compositionstart'); });
    input.addEventListener('compositionend', function () { beacon('compositionend:' + input.value); });
    window.addEventListener('focus', function () { snapshot('win-focus-snap'); });
    window.addEventListener('blur', function () { snapshot('win-blur-snap'); });
    window.__TAURI__.event.listen('commander:quick-input', function (event) {
      if (!event.payload) return;
      beacon('quick-event');
      if (!focusedOnce) {
        focusedOnce = true;
        // 和真实 QuickInput 组件一样显示后聚焦输入框；Rust 侧已先 set_focus()。
        setTimeout(function () { input.focus(); snapshot('focus-try'); }, 60);
      }
    });
    </script></body></html>`
  }
  return `<!doctype html><html><body>role</body></html>`
}

const stateDir = mkdtempSync(join(tmpdir(), 'dshc-quick-key-'))
const beacons = []
let child
let finished = false
let phase = 'boot'
let clipboardBefore = null
let originalInputSource = null
let inputSourceChanged = false

function restoreInputSource() {
  if (inputSourceChanged && originalInputSource && existsSync(helperBin)) {
    try { spawnSync(helperBin, [originalInputSource], { encoding: 'utf8' }) } catch {}
    inputSourceChanged = false
  }
}

function finish(code, reason) {
  if (finished) return
  finished = true
  try { child?.kill('SIGKILL') } catch {}
  restoreInputSource()
  if (clipboardBefore !== null) spawnSync('pbcopy', { input: clipboardBefore })
  server.close()
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`[quick-key] ${code === 0 ? 'PASS' : 'FAIL'}: ${reason}`)
  process.exit(code)
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === '/commander/window') {
    const role = url.searchParams.get('role') ?? 'none'
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(pageFor(role))
    return
  }
  if (url.pathname === '/beacon') {
    try {
      const item = JSON.parse(url.searchParams.get('m') ?? '{}')
      if (typeof item.role === 'string') {
        beacons.push(item)
        if (item.tag === 'focus-try') setTimeout(() => void verify(), 700)
      }
    } catch {}
    response.statusCode = 204
    response.end()
    return
  }
  response.statusCode = 404
  response.end('not found')
})

const osa = (script) => spawnSync('osascript', ['-e', `tell application "System Events" to ${script}`], { encoding: 'utf8' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const lastValue = () => {
  const valued = beacons.filter((item) => typeof item.value === 'string')
  return valued.length > 0 ? valued[valued.length - 1].value : ''
}
const wait = async (ms) => { await sleep(ms) }

function failStep(step, got) {
  finish(1, `${step} failed: value=${JSON.stringify(got)}`)
}

async function verify() {
  if (phase !== 'boot') return
  phase = 'verify'
  const focusSamples = beacons.filter((item) => ['focus-try', 't200', 't500', 't1000'].includes(item.tag))
  const focusedOk = beacons.some((item) => item.doc === true && item.focus === true && item.active === 'quick')
  console.log('[quick-key] focus samples:', JSON.stringify(focusSamples))
  if (!focusedOk) {
    finish(1, 'quick input window never became key (document.hasFocus()/input :focus stayed false)')
    return
  }
  if (noKeys) {
    finish(0, 'focus OK (DSHC_PROBE_NO_KEYS=1: system keyboard skipped)')
    return
  }

  clipboardBefore = spawnSync('pbpaste', { encoding: 'utf8' }).stdout ?? ''
  let helperOk = ensureInputSourceHelper()
  if (helperOk) {
    const current = spawnSync(helperBin, [], { encoding: 'utf8' })
    originalInputSource = (current.stdout ?? '').trim().split('\n').pop() ?? null
    if (originalInputSource && originalInputSource !== 'com.apple.keylayout.ABC') {
      spawnSync(helperBin, ['com.apple.keylayout.ABC'], { encoding: 'utf8' })
      inputSourceChanged = true
      await wait(300)
    }
  }
  console.log('[quick-key] input source:', originalInputSource, 'helper:', helperOk)

  // 1) 真键盘键入 abc
  osa('keystroke "abc"'); await wait(500)
  if (lastValue() !== 'abc') return failStep('typing abc', lastValue())
  // 2) 退格删除
  osa('key code 51'); await wait(300)
  if (lastValue() !== 'ab') return failStep('backspace delete', lastValue())
  // 3) Cmd+A 全选 + 退格清空
  osa('key code 0 using command down'); await wait(150)
  osa('key code 51'); await wait(300)
  if (lastValue() !== '') return failStep('select-all clear', lastValue())
  // 4) 粘贴中文
  spawnSync('pbcopy', { input: '中文粘贴' })
  await wait(150)
  osa('key code 9 using command down'); await wait(700)
  if (lastValue() !== '中文粘贴') return failStep('paste Chinese', lastValue())
  // 5) 退格删除一个中文字符（UTF-16 光标按 code unit 处理，这里只断言值发生变化）
  osa('key code 51'); await wait(300)
  if (lastValue() === '中文粘贴' || lastValue() === '') return failStep('backspace after paste', lastValue())
  // 6) Enter keydown 送达（发送动作本身由真实 bundle e2e 覆盖）
  const enterBefore = beacons.filter((item) => item.tag === 'key:Enter').length
  osa('key code 36'); await wait(400)
  const enterAfter = beacons.filter((item) => item.tag === 'key:Enter').length
  if (enterAfter <= enterBefore) return failStep('Enter keydown', lastValue())

  // 7) 恢复用户输入法后观察 IME composition（有拼音输入法时）
  if (inputSourceChanged) restoreInputSource()
  await wait(300)
  osa('key code 0 using command down'); await wait(80)
  osa('key code 51'); await wait(200)
  const compBefore = beacons.filter((item) => item.tag === 'compositionstart').length
  if (originalInputSource && /pinyin|inputmethod|scim|kotoeri/i.test(originalInputSource)) {
    osa('key code 0 using command down'); await wait(80)
    osa('key code 51'); await wait(200)
    osa('keystroke "ni"'); await wait(600)
    const compAfter = beacons.filter((item) => item.tag === 'compositionstart').length
    console.log(`[quick-key] IME composition events: before=${compBefore} after=${compAfter} value=${JSON.stringify(lastValue())}`)
    // 清掉可能仍在的组字/候选状态（Esc 取消组字，Cmd+A + 退格清空）
    osa('key code 53'); await wait(120)
    osa('key code 0 using command down'); await wait(80)
    osa('key code 51'); await wait(200)
  }

  finish(0, `focus + typing + delete + select-all + paste(中文) + Enter OK; inputSource=${originalInputSource ?? 'unknown'}`)
}

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port
  const url = `http://127.0.0.1:${port}/commander/window?token=quick-key`
  child = spawn(binary, [], {
    env: {
      ...process.env,
      DSH_COMMANDER_WINDOW_URL: url,
      DSH_COMMANDER_PARENT_PID: String(process.pid),
      DSH_COMMANDER_STATE_DIR: stateDir,
      DSH_COMMANDER_LOG: '1',
      DSH_COMMANDER_HOTKEY: 'Ctrl+Alt+F12',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stderr.on('data', (chunk) => {
    const text = String(chunk).trim()
    if (text.length > 0) console.log(`[quick-key] shell stderr: ${text.slice(0, 240)}`)
  })
  child.on('exit', (code, signal) => {
    if (!finished) finish(1, `shell exited early code=${String(code)} signal=${String(signal)}`)
  })
  setTimeout(() => finish(1, 'timeout while waiting for quick input focus'), 30000)
})
