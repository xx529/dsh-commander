#!/usr/bin/env node
/**
 * 卡片会话标题实时更新浏览器测试服务器（仅测试用）：
 * 真实 `lib/client.js` + 真实 React + 真实客户端状态机；初始快照里标题是 pending，
 * 通过真实 SSE 推 task.updated（带标题）→ 卡片从「标题加载中」变真实名称；再推改名 → 跟着变。
 *
 * 用法：node board-title-live.mjs [--port 9415]
 * 手动相位：GET /phase?n=1 推送标题、n=2 推送改名。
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
const port = Number(argOf('--port', '9415'))
if (!existsSync(bootPath)) {
  console.error(`[board-title-live] missing ${bootPath}; build it with esbuild first`)
  process.exit(2)
}

const now = Date.now()
const task = {
  id: 'task_title',
  title: '卡片会话标题实时更新',
  status: 'running',
  workspaceId: 'ws-a',
  workspaceIds: ['ws-a'],
  priority: 'normal',
  round: 1,
  pendingContinue: false,
  primarySessionId: 'sess-title-1',
  primarySessionTitleState: 'pending',
  createdAt: now - 600_000,
  sessionCount: 1,
  acceptanceCount: 0,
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
  counts: { running: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '标题', policy: 'inherit' }],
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
const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const clients = new Set()
let phase = 0
/** Host 的 session/title 推送：同一会话的新标题随整行 task.updated 下发。 */
function emitTitle(title) {
  phase += 1
  const next = { ...task, primarySessionTitle: title, primarySessionTitleState: 'ready', updatedAt: task.updatedAt + phase * 1_000 }
  for (const client of clients) {
    client.write(frame('task.updated', { task: next, rev: phase + 1 }))
    client.write(frame('tasks.changed', { counts: { running: 1 }, rev: phase + 2 }))
  }
}

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>dsh-commander · 卡片标题实时更新</title>
<style>html,body{margin:0;height:100%}body{background:var(--dsw-alias-bg-base,#f5f6f8);overflow:hidden}#root{height:100vh}</style>
</head><body><div id="root"></div>
<script>window.__loads = (window.__loads || 0) + 1</script>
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
    acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
    repairTaskReply: async () => ({ ok: true, data: {} }),
    getTaskDetail: async taskId => ({ ok: true, data: { task: state.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] } }),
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
  fetch('/state').then(response => response.json()).then(snap => {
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
    const n = Number(url.searchParams.get('n') ?? '0')
    if (n === 1) emitTitle('导出流程重构')
    else if (n === 2) emitTitle('导出流程重构 v2')
    else {
      response.writeHead(400)
      response.end('n must be 1|2')
      return
    }
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ ok: true, phase, clients: clients.size }))
    return
  }
  response.writeHead(404)
  response.end('not found')
})
server.listen(port, '127.0.0.1', () => {
  console.log(`LISTEN http://127.0.0.1:${String(port)}/  (GET /phase?n=1 标题, n=2 改名)`)
})
