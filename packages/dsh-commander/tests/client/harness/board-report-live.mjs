#!/usr/bin/env node
/**
 * 「待报」实时消失的浏览器测试服务器（仅测试用）：
 * 真实 `lib/client.js` + 真实 React（`artifacts/board-live/boot.js`）+ 真实客户端状态机，
 * 通过真实 SSE 推送两帧：
 *   1) turn/end 自动进待验收：running → review + reportPending（看板应立刻出现「待报」）；
 *   2) commander_task_report 成功：review 行不再带 reportPending（看板应立刻去掉「待报」）。
 * 页面全程不刷新（`window.__loads` 固定为 1）。
 *
 * 用法：
 *   node board-report-live.mjs [lib/client.js] [--port 9413] [--t1 1200] [--t2 3000]
 * 前置：boot.js 由 smoke 脚本用 esbuild 生成到 tests/artifacts/board-live/boot.js。
 * 只写 stdout（打印 URL），不写仓库；Ctrl-C / kill 退出。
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
const clientPath = process.argv[2]?.startsWith('--') !== true && process.argv[2] !== undefined
  ? resolve(process.argv[2])
  : resolve(here, '../../../lib/client.js')
const bootPath = resolve(here, '../../artifacts/board-live/boot.js')
const port = Number(argOf('--port', '9413'))
const t1 = Number(argOf('--t1', '0'))
const t2 = Number(argOf('--t2', '0'))
if (!existsSync(bootPath)) {
  console.error(`[board-report-live] missing ${bootPath}; build it with esbuild (see docs/validation/report-live-2026-12-09/smoke.sh)`)
  process.exit(2)
}

const now = Date.now()
const WORKSPACE_ID = 'ws-live'
const SESSION_PENDING = '导出流程重构：把 CSV 导出从同步改成分批任务'
const baseTask = {
  id: 'task_pending',
  title: '工作会话已结束：报告待整理',
  status: 'running',
  workspaceId: WORKSPACE_ID,
  workspaceIds: [WORKSPACE_ID],
  priority: 'high',
  round: 1,
  pendingContinue: false,
  primarySessionId: 'sess_pending',
  primarySessionTitle: SESSION_PENDING,
  primarySessionTitleState: 'ready',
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
  binding: { sessionId: 'sess_commander', workspaceId: WORKSPACE_ID, workspacePath: '/tmp/live', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound',
  panel: 'present',
  counts: { running: 1, review: 0 },
  workspaces: [{ id: WORKSPACE_ID, name: 'dsh-commander', path: '/tmp/live', allowed: true, summary: '实时验证', policy: 'inherit' }],
  tasks: [baseTask],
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
/** 自动进待验收的行（turn/end）：review + reportPending。 */
const autoReviewed = {
  ...baseTask,
  status: 'review',
  reportPending: { since: now - 1_000, sessionId: 'sess_pending' },
  updatedAt: now - 1_000,
}
/** report 成功后的行：review，无 reportPending，验收 1 条。 */
const reported = {
  ...baseTask,
  status: 'review',
  acceptanceCount: 1,
  updatedAt: now,
}

const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const clients = new Set()
/** 手动放行一帧（浏览器测试按截图节奏调用 /phase?n=1|2）。 */
function emitPhase(phase) {
  for (const client of clients) {
    if (phase === 1) {
      client.write(frame('task.updated', { task: autoReviewed, rev: 2 }))
      client.write(frame('tasks.changed', { counts: { running: 0, review: 1 }, rev: 3 }))
    } else {
      client.write(frame('task.updated', { task: reported, rev: 4 }))
      client.write(frame('tasks.changed', { counts: { running: 0, review: 1 }, rev: 5 }))
    }
  }
}

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>dsh-commander · 待报实时消失</title>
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
  // DSH 主题变量（桌面壳里由宿主提供；独立页面注入 window-styles 里的 token）。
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
    getTaskDetail: async taskId => ({ ok: true, data: { task: state.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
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
    const file = url.pathname === '/boot.js' ? bootPath : clientPath
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
    response.end(readFileSync(file))
    return
  }
  if (url.pathname === '/commander/config') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    response.end(JSON.stringify({ ok: true, config: null }))
    return
  }
  if (url.pathname === '/commander/state') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    response.end(JSON.stringify(snapshot))
    return
  }
  if (url.pathname === '/state') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    response.end(JSON.stringify(snapshot))
    return
  }
  if (url.pathname === '/events') {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    response.write('retry: 2000\n\n')
    clients.add(response)
    request.on('close', () => { clients.delete(response) })
    if (t1 > 0) setTimeout(() => emitPhase(1), t1)
    if (t2 > 0) setTimeout(() => emitPhase(2), t2)
    return
  }
  if (url.pathname === '/phase') {
    const phase = Number(url.searchParams.get('n') ?? '0')
    if (phase !== 1 && phase !== 2) {
      response.writeHead(400, { 'content-type': 'text/plain' })
      response.end('n must be 1|2')
      return
    }
    emitPhase(phase)
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ ok: true, phase, clients: clients.size }))
    return
  }
  response.writeHead(404)
  response.end('not found')
})
server.listen(port, '127.0.0.1', () => {
  console.log(`LISTEN http://127.0.0.1:${String(port)}/  (manual: GET /phase?n=1 自动待验收, n=2 report；t1=${String(t1)} t2=${String(t2)})`)
})
