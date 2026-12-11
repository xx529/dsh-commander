import React from 'react'
import { createRoot } from 'react-dom/client'
import * as jsxRuntime from 'react/jsx-runtime'

declare global { interface Window { [k: string]: any } }
const w = window as any
const params = new URLSearchParams(w.location.search)
const bundleUrl = params.get('bundle') === 'old' ? '/old.js' : '/new.js'
const N = Number(params.get('cards') ?? '100')
const STORM_MS = Number(params.get('ms') ?? '1500')
const CASE = params.get('case') ?? 'storm'

const RealMO = w.MutationObserver
w.__mo = { created: 0, calls: 0, records: 0 }
w.MutationObserver = class CountedMO extends RealMO {
  constructor(cb: any) {
    super((r: any, o: any) => { w.__mo.calls++; w.__mo.records += r.length; cb(r, o) })
    w.__mo.created++
  }
}
const attrWrites = { count: 0 }
const realSetAttribute = w.Element.prototype.setAttribute
w.Element.prototype.setAttribute = function setAttribute(this: any, name: string, value: string) {
  if (name === 'data-commander-injection-title') attrWrites.count++
  return realSetAttribute.call(this, name, value)
}
const longTasks: any[] = []
try { new PerformanceObserver(l => { for (const e of l.getEntries()) longTasks.push({ start: Math.round(e.startTime), duration: Math.round(e.duration) }) }).observe({ type: 'longtask', buffered: true }) } catch {}

const listeners = new Set<() => void>()
let snap: any
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l) }
const getSnap = () => snap
const publish = (s: any) => { snap = s; for (const l of [...listeners]) l() }
function useChat<T>(sel: (v: any) => T): T {
  const s = React.useSyncExternalStore(subscribe, getSnap)
  return sel(s)
}

const keys = Array.from({ length: N }, (_, i) => `node-${i}`)
const titles = new Map(keys.map((k, i) => [k, `任务回报 · 第 ${i + 1} 轮 · 说hello并等待归档`]))
const commanderSnapshot = {
  order: keys,
  nodes: new Map(keys.map((k, i) => [k, { key: k, data: { source: { kind: 'commander-session-reply', previewTitle: titles.get(k) } } }])),
}

function Card({ nodeKey, title }: { nodeKey: string; title: string }) {
  return (
    <div data-chat-node-key={nodeKey} data-chat-flow-kind="turn-trigger" data-chat-flow-key={nodeKey}>
      <section data-turn-trigger="">
        <button aria-expanded={false} type="button">
          <span><svg width="14" height="14" /></span>
          <span className="title">{title}</span>
          <time>01:09</time>
          <svg width="12" height="12" />
        </button>
      </section>
    </div>
  )
}

function App({ seat }: { seat: any }) {
  React.useEffect(() => {
    const t = setTimeout(() => publish(commanderSnapshot), 50)
    return () => clearTimeout(t)
  }, [])
  return (
    <div>
      <div id="header"><seat.component useChat={useChat} /></div>
      <div id="flow">{keys.map(k => <Card key={k} nodeKey={k} title="收到执行请求" />)}</div>
      <div id="stream"><span id="stream-text">stream</span></div>
    </div>
  )
}

async function main() {
  const code = await (await fetch(bundleUrl)).text()
  let loaded: any = null
  w.__ModuleLoader__ = { load(options: any) { loaded = options } }
  new Function('window', code)(w)
  const regs: any[] = []
  const ctx = {
    slots: {
      inject(_n: string, register: () => any) { const d = register(); return typeof d === 'function' ? d : () => {} },
      register(options: any, component: any) { regs.push({ options, component }); return () => {} },
    },
    effect(cb: () => any) { const d = cb(); return typeof d === 'function' ? d : () => {} },
    get() { return undefined },
    locale: { register: () => () => {}, bind: () => (k: string) => k },
  }
  const mod = loaded.factory((id: string) => {
    if (id === 'react') return React
    if (id === 'react/jsx-runtime') return jsxRuntime
    if (id === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText: ({ text }: any) => React.createElement('div', null, text) }
    throw new Error('unexpected module: ' + id)
  })
  mod.apply(ctx)
  const seat = regs.find(r => r.options.name === 'conversation.session.header.utilities')
  createRoot(document.getElementById('root')!).render(<App seat={seat} />)
  await new Promise(r => setTimeout(r, 800)) // let the seat publish + initial retitle
  const initial = { attrWrites: attrWrites.count, mo: { ...w.__mo } }
  for (const k of keys) {
    const el = document.querySelector(`[data-chat-node-key="${k}"] .title`)
    if (el?.textContent !== titles.get(k)) { w.__result = { error: 'initial retitle failed', key: k, text: el?.textContent }; return }
  }
  const streamText = document.getElementById('stream-text')!.firstChild as Text
  if (CASE === 'hostile') {
    // 模拟页面上另一个观察者/插件反复把标题改回默认值（有界，避免测试本身永远跑不完）。
    let reverts = 0
    const hostile = new RealMO((records) => {
      for (const record of records) {
        const target = record.target
        const el = (target as any).nodeType === 1 ? target as Element : (target as any).parentElement
        if (reverts >= 5000) continue
        const span = el?.closest?.('[data-chat-flow-kind="turn-trigger"]')?.querySelector('span.title')
        if (span && span.textContent !== '收到执行请求') { reverts++; span.textContent = '收到执行请求' }
      }
    })
    hostile.observe(document.body, { childList: true, subtree: true, characterData: true })
    // 触发一次“React 重渲染把标题写回默认值”，让桥和外部写者开始抢同一个文本节点。
    const first = document.querySelector('[data-chat-node-key="node-0"] .title')
    if (first) first.textContent = '收到执行请求'
    const start = performance.now()
    const before = { attrWrites: attrWrites.count, mo: { ...w.__mo } }
    await new Promise(r => setTimeout(r, 300))
    const elapsed = performance.now() - start
    const after = { attrWrites: attrWrites.count, mo: { ...w.__mo } }
    const final = document.querySelector('[data-chat-node-key="node-0"] .title')?.textContent
    hostile.disconnect()
    w.__result = { case: 'hostile', bundle: bundleUrl, initial, elapsed: Math.round(elapsed), writesDelta: after.attrWrites - before.attrWrites, moDelta: after.mo.calls - before.mo.calls, reverts, final, longTasks }
    return
  }
  // 无关文本的 mutation 风暴：模拟流式输出/打字机插件每秒几十到上百批 DOM 变更。
  const start = performance.now()
  const before = { attrWrites: attrWrites.count, mo: { ...w.__mo } }
  let batches = 0
  let done = false
  const channel = new MessageChannel()
  const pump = () => {
    if (done) return
    streamText.nodeValue = `stream-${batches++}`
    if (performance.now() - start >= STORM_MS) { done = true; channel.port1.onmessage = null; setTimeout(finish, 0); return }
    channel.port2.postMessage(0)
  }
  channel.port1.onmessage = pump
  const finish = () => {
    const elapsed = performance.now() - start
    const after = { attrWrites: attrWrites.count, mo: { ...w.__mo } }
    w.__result = {
      case: 'storm', bundle: bundleUrl, cards: N, initial, elapsed: Math.round(elapsed), batches,
      writesDelta: after.attrWrites - before.attrWrites, moDelta: after.mo.calls - before.mo.calls,
      mo: after.mo, longTasks,
    }
  }
  channel.port2.postMessage(0)
}
main().catch(e => { w.__result = { error: String(e?.stack ?? e) } })
