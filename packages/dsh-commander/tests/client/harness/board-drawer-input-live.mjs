#!/usr/bin/env node
/**
 * 「继续派发」输入稳定性浏览器测试服务器（仅测试用）：
 * 真实 `lib/client.js` + 真实 React（artifacts/board-live/boot.js）+ 真实客户端状态机；
 * 打开待验收卡的详情抽屉 → 继续派发 → 打字 → 通过真实 SSE 推 task.updated（对象引用变化），
 * 页面不刷新，用于断言焦点/文本不被抢走，以及 Enter/Shift+Enter/输入法组合行为。
 *
 * 用法：node board-drawer-input-live.mjs [--port 9414]
 * 手动相位：GET /phase?n=1 推一次 task.updated（光标/文本必须保持）。
 */
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const clientPath = resolve(here, '../../../lib/client.js')
const bootPath = resolve(here, '../../artifacts/board-live/boot.js')
const port = Number(argOf('--port', '9414'))
if (!existsSync(bootPath)) {
  console.error(`[board-drawer-input-live] missing ${bootPath}; build it with esbuild first`)
  process.exit(2)
}

const now = Date.now()
const task = {
  id: 'task_input',
  title: '继续派发输入稳定性',
  status: 'review',
  workspaceId: 'ws-a',
  workspaceIds: ['ws-a'],
  priority: 'normal',
  round: 1,
  pendingContinue: false,
  primarySessionId: 'sess-1',
  primarySessionTitle: '导出流程重构：把 CSV 导出从同步改成分批任务',
  primarySessionTitleState: 'ready',
  createdAt: now - 600_000,
  sessionCount: 1,
  acceptanceCount: 1,
  evidenceInsufficientCount: 0,
  lastActivityAt: now - 60_000,
  updatedAt: now - 60_000,
  capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
  dependsOn: [],
  waitingFor: [],
  ready: false,
  hasPendingDependents: false,
  pendingDispatch: false,
}
const snapshot = {
  rev: 1,
  connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound',
  panel: 'present',
  counts: { review: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '输入稳定性', policy: 'inherit' }],
  tasks: [task],
  workSessions: [],
  pendingDispatch: null,
  messages: [],
  commanderBusy: false,
  lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' },
  sending: false,
  notice: null,
  config: null,
  configLoaded: true,
}
const detail = {
  task: { ...task },
  acceptance: [{ id: 'acc_1', text: '导出可用', state: 'evidence_present', evidence: '截图' }],
  timeline: [],
  sessions: [],
  reportMaterials: [],
}
const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const clients = new Set()
let phase = 0
/** 手动放行一次 task.updated（模拟 Host 在用户打字期间推整行）。 */
function emitUpdate() {
  phase += 1
  const next = { ...task, acceptanceCount: 1 + phase, updatedAt: task.updatedAt + phase * 1_000 }
  for (const client of clients) {
    client.write(frame('task.updated', { task: next, rev: phase + 1 }))
    client.write(frame('tasks.changed', { counts: { review: 1 }, rev: phase + 2 }))
  }
}

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>dsh-commander · 继续派发输入稳定性</title>
<style>html,body{margin:0;height:100%}body{background:var(--dsw-alias-bg-base,#f5f6f8);overflow:hidden}#root{height:100vh}</style>
</head><body><div id="root"></div>
<script>window.__loads = (window.__loads || 0) + 1; window.__reworkCalls = []</script>
<script src="/boot.js"></script>
<script src="/client.js"></script>
<script>
(() => {
  const B = window.__dshcBoot;
  const loaded = B.loaded;
  if (!loaded || loaded.id !== 'dsh-commander') { document.title = 'LOAD_FAIL'; return }
  const mod = loaded.factory(id => {
    if (id === 'react') return B.React;
    if (id === 'react/jsx-runtime') return B.jsxRuntime;
    if (id === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText: ({ text }) => B.React.createElement('div', null, text) };
    throw new Error('unexpected require ' + id);
  });
  const regs = [];
  mod.apply({
    slots: { inject(name, register) { return register() }, register(options, component) { regs.push({ options, component }); return () => {} } },
    effect(cb) { return cb() },
    get() { return undefined },
  });
  const board = regs.find(entry => entry.options.name === 'main');
  if (!board) { document.title = 'BOARD_MISSING'; return }
  const t = (key, vars) => B.fallbackTranslate(key, vars);
  const tokenStyle = document.createElement('style');
  tokenStyle.textContent = B.windowStyles;
  document.head.appendChild(tokenStyle);
  let state = B.createInitialState();
  let detail = null;
  const listeners = new Set();
  const store = {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    notify() { for (const listener of [...listeners]) listener() },
    start() {}, dispose() {}, refresh: async () => {},
    send: async () => ({ ok: true }), sendInjection: async () => ({ ok: true }),
    loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
    bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
    saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
    patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
    cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
    acceptTask: async () => ({ ok: true, data: {} }),
    reworkTask: async (taskId, note) => { window.__reworkCalls.push({ taskId, note }); return { ok: true, data: {} } },
    repairTaskReply: async () => ({ ok: true, data: {} }),
    getTaskDetail: async taskId => ({ ok: true, data: { ...detail, task: { ...detail.task, ...(state.tasks.find(row => row.id === taskId) ?? {}) } } }),
    clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
  };
  const root = B.createRoot(document.getElementById('root'));
  const render = () => root.render(B.React.createElement(board.component, { ...board.options.inject(), store, t }));
  window.__dshcLive = {
    frames: [],
    apply(event, data) {
      window.__dshcLive.frames.push(event);
      state = B.applyEvent(state, { event, data: JSON.stringify(data), id: String(window.__dshcLive.frames.length + 1) });
      store.notify();
    },
  };
  Promise.all([
    fetch('/state').then(response => response.json()),
    fetch('/detail').then(response => response.json()),
  ]).then(([snap, det]) => {
    detail = det;
    state = B.applySnapshot(state, snap);
    render();
    const es = new EventSource('/events');
    window.__dshcLive.es = es;
    for (const name of ['task.updated', 'tasks.changed']) {
      es.addEventListener(name, event => window.__dshcLive.apply(name, JSON.parse(event.data)));
    }
  });
})();
</script></body></html>`

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === '/') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    response.end(PAGE)
    return
  }
  if (url.pathname === '/boot.js' || url.pathname === '/client.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
    response.end(readFileSync(url.pathname === '/boot.js' ? bootPath : clientPath))
    return
  }
  if (url.pathname === '/state') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(snapshot))
    return
  }
  if (url.pathname === '/detail') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(detail))
    return
  }
  if (url.pathname === '/commander/config' || url.pathname === '/commander/state') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(snapshot))
    return
  }
  if (url.pathname === '/events') {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    response.write('retry: 2000\n\n')
    clients.add(response)
    request.on('close', () => { clients.delete(response) })
    return
  }
  if (url.pathname === '/phase') {
    emitUpdate()
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ ok: true, phase, clients: clients.size }))
    return
  }
  response.writeHead(404)
  response.end('not found')
})
server.listen(port, '127.0.0.1', () => {
  console.log(`LISTEN http://127.0.0.1:${String(port)}/  (GET /phase?n=1 推一次 task.updated)`)
})
