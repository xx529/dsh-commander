#!/usr/bin/env node
/**
 * 连线档位标签三档宽截图服务器（仅测试用）：真实 `lib/client.js` + 真实 React。
 * 快照：待派发列 3 张（含同列验收后边）、运行中列 2 张、待验收列 2 张（含同列报告后边）；
 * 「推送代码」同时依赖运行中卡（验收后）与另一张（报告后），hover 一次即可看到两种档位标签。
 * 用法：node board-edge-label-live.mjs [--port 9417]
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
const port = Number(argOf('--port', '9417'))
if (!existsSync(bootPath)) {
  console.error(`[board-edge-label-live] missing ${bootPath}; build it with esbuild first`)
  process.exit(2)
}

const now = Date.now()
const base = { workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1, createdAt: now - 90_000, updatedAt: now - 9_000, lastActivityAt: now - 9_000 }
const taskP1 = {
  ...base, id: 'task_p1', title: '梳理导出需求', status: 'proposed',
  dependsOn: [], waitingFor: [], dependencyEdges: [], blockingDownstream: 1,
  acceptanceCount: 0, evidenceInsufficientCount: 0, sessionCount: 0,
}
const taskP2 = {
  ...base, id: 'task_p2', title: '补充回滚步骤', status: 'proposed',
  dependsOn: ['task_p1'], waitingFor: ['task_p1'], gatingWaitingFor: ['task_p1'],
  dependencyEdges: [{ taskId: 'task_p1', title: '梳理导出需求', status: 'proposed', mode: 'done', explicit: false, state: 'waiting-accept' }],
}
const taskR1 = {
  ...base, id: 'task_r1', title: '重构导出流程', status: 'running',
  dependsOn: [], waitingFor: [], dependencyEdges: [], blockingDownstream: 1,
  sessionCount: 1, primarySessionId: 'sess-r1', primarySessionTitle: '重构导出流程',
  capability: { status: 'applied', enabledCount: 2, disabledCount: 0 },
}
const taskR2 = {
  ...base, id: 'task_r2', title: '接入新导出链路', status: 'running',
  dependsOn: [], waitingFor: [], dependencyEdges: [], blockingDownstream: 1,
  sessionCount: 1, primarySessionId: 'sess-r2', primarySessionTitle: '接入新导出链路',
  capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
}
const taskD1 = {
  ...base, id: 'task_d1', title: '推送代码', status: 'proposed',
  dependsOn: ['task_r1', 'task_r2'], waitingFor: ['task_r1', 'task_r2'], gatingWaitingFor: ['task_r1', 'task_r2'],
  dependencyEdges: [
    { taskId: 'task_r1', title: '重构导出流程', status: 'running', mode: 'done', explicit: false, state: 'waiting-accept' },
    { taskId: 'task_r2', title: '接入新导出链路', status: 'running', mode: 'report', explicit: true, state: 'waiting-report' },
  ],
}
const taskV1 = {
  ...base, id: 'task_v1', title: '验收导出流程', status: 'review',
  dependsOn: [], waitingFor: [], dependencyEdges: [], blockingDownstream: 1,
  sessionCount: 1, primarySessionId: 'sess-v1', primarySessionTitle: '验收导出流程',
}
const taskV2 = {
  ...base, id: 'task_v2', title: '整理发布说明', status: 'review',
  dependsOn: ['task_v1'], waitingFor: ['task_v1'], gatingWaitingFor: ['task_v1'],
  dependencyEdges: [{ taskId: 'task_v1', title: '验收导出流程', status: 'review', mode: 'report', explicit: true, state: 'waiting-report' }],
  sessionCount: 1, primarySessionId: 'sess-v2', primarySessionTitle: '整理发布说明',
}
const snapshot = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { proposed: 3, running: 2, review: 2 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [taskP1, taskP2, taskR1, taskR2, taskD1, taskV1, taskV2],
  workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>dsh-commander · 连线档位标签</title>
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
