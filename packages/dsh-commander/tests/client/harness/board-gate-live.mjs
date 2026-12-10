#!/usr/bin/env node
/**
 * 依赖档位三档宽截图服务器（仅测试用）：真实 `lib/client.js` + 真实 React。
 * 快照里带一张有 3 条入边的卡（waiting/report-ready/done）、一张被阻塞的下游卡。
 * 用法：node board-gate-live.mjs [--port 9416]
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
const port = Number(argOf('--port', '9416'))
if (!existsSync(bootPath)) {
  console.error(`[board-gate-live] missing ${bootPath}; build it with esbuild first`)
  process.exit(2)
}

const now = Date.now()
const taskUp = {
  id: 'task_up', title: '导出流程重构', status: 'review', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, createdAt: now - 90_000, updatedAt: now - 9_000, lastActivityAt: now - 9_000,
  dependsOn: [], waitingFor: [], dependencyEdges: [], blockingDownstream: 1,
  acceptanceCount: 1, evidenceInsufficientCount: 0, sessionCount: 1, primarySessionId: 'sess-up', primarySessionTitle: '导出流程重构',
  capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
}
const taskB = { id: 'task_b', title: '补回滚步骤', status: 'review', workspaceId: 'ws-a', priority: 'normal', round: 1, createdAt: now - 80_000, updatedAt: now - 8_000, dependsOn: [], waitingFor: [], dependencyEdges: [], primarySessionId: 'sess-b', primarySessionTitle: '补回滚步骤' }
const taskC = { id: 'task_c', title: '已放行任务', status: 'done', workspaceId: 'ws-a', priority: 'normal', round: 1, createdAt: now - 70_000, updatedAt: now - 7_000, dependsOn: [], waitingFor: [], dependencyEdges: [] }
const taskDown = {
  id: 'task_down', title: '推送代码', status: 'draft', workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1,
  createdAt: now - 60_000, updatedAt: now - 6_000, lastActivityAt: now - 6_000,
  dependsOn: ['task_b', 'task_up', 'task_c'], waitingFor: ['task_b', 'task_up'], gatingWaitingFor: ['task_b', 'task_up'],
  dependencyEdges: [
    { taskId: 'task_b', title: '补回滚步骤', status: 'review', mode: 'done', explicit: false, state: 'waiting-accept', reportPending: true, unlockableDownstream: 2 },
    { taskId: 'task_up', title: '导出流程重构', status: 'review', mode: 'report', explicit: true, state: 'waiting-report' },
    { taskId: 'task_c', title: '已放行任务', status: 'done', mode: 'done', explicit: false, state: 'done' },
  ],
  blockingDownstream: 0,
}
const taskDone2 = { id: 'task_done2', title: '已验收任务', status: 'done', workspaceId: 'ws-a', priority: 'normal', round: 1, createdAt: now - 68_000, updatedAt: now - 6_500, dependsOn: [], waitingFor: [], dependencyEdges: [] }
const taskAll = {
  id: 'task_all', title: '全部已放行', status: 'draft', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 50_000, updatedAt: now - 5_000, dependsOn: ['task_c', 'task_done2'], waitingFor: [],
  dependencyEdges: [
    { taskId: 'task_c', title: '已放行任务', status: 'done', mode: 'done', explicit: false, state: 'done' },
    { taskId: 'task_done2', title: '已验收任务', status: 'done', mode: 'done', explicit: false, state: 'done' },
  ],
}
const taskSingle = {
  id: 'task_single', title: '单条依赖卡', status: 'draft', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 55_000, updatedAt: now - 5_000, dependsOn: ['task_b'], waitingFor: ['task_b'], gatingWaitingFor: ['task_b'],
  dependencyEdges: [{ taskId: 'task_b', title: '补回滚步骤', status: 'review', mode: 'done', explicit: false, state: 'waiting-accept', reportPending: true }],
}
const snapshot = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { running: 1, review: 2, draft: 2, done: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [taskUp, taskB, taskC, taskDone2, taskDown, taskSingle, taskAll], workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>dsh-commander · 依赖档位</title>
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
    setDependencyUnlock: async () => ({ ok: true, data: {} }),
    getTaskDetail: async taskId => ({ ok: true, data: { task: state.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] } }),
    clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
  };
  const root = B.createRoot(document.getElementById('root'));
  const render = () => root.render(B.React.createElement(board.component, { ...board.options.inject(), store, t }));
  window.__dshcLive = { frames: [], apply(event, data) {
    window.__dshcLive.frames.push(event);
    state = B.applyEvent(state, { event, data: JSON.stringify(data), id: String(window.__dshcLive.frames.length + 1) });
    store.notify();
  } };
  fetch('/state').then(response => response.json()).then(snap => {
    state = B.applySnapshot(state, snap);
    render();
    // 截图用可选状态：?expand=1 展开多条依赖；?hover=task_b 悬停某条依赖行。
    const params = new URLSearchParams(location.search);
    if (params.get('expand') === '1') {
      setTimeout(() => document.querySelector('.dshc-board-card[data-task-id="task_down"] .dshc-dep-summary')?.click(), 120);
    }
    if (params.get('hover') === 'task_b') {
      setTimeout(() => {
        const row = document.querySelector('.dshc-board-card[data-task-id="task_down"] .dshc-dep-row[data-dep-id="task_b"]');
        row?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        document.querySelector('.dshc-board-card[data-task-id="task_down"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      }, 160);
    }
    if (params.get('shot') === '1') return;
    const es = new EventSource('/events');
    for (const name of ['task.updated', 'tasks.changed']) es.addEventListener(name, event => window.__dshcLive.apply(name, JSON.parse(event.data)));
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
  if (url.pathname === '/state' || url.pathname === '/commander/state') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(snapshot))
    return
  }
  if (url.pathname === '/events') {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    response.write('retry: 2000\n\n')
    return
  }
  response.writeHead(404)
  response.end('not found')
})
server.listen(port, '127.0.0.1', () => {
  console.log(`LISTEN http://127.0.0.1:${String(port)}/`)
})
