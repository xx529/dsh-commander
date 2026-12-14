#!/usr/bin/env node
/**
 * 看板列内滚动 + 筛选依赖连线的浏览器夹具（仅测试用）：
 * 真实 `lib/client.js` + 真实 React（`tests/artifacts/board-live/boot.js`）+ 真实 CSS 布局，
 * 供 `tools/dev/board-filter-scroll-probe.mjs` 在无头 Chrome 里验证并无悬空线截图。
 *
 * 复现用户截图场景（2026-12-14 第 2 轮）：
 *   工作区 football-lab：待派发 2 张卡（都依赖待验收列），待验收列 10 张（筛选后 6 张），
 *   已验收列 15 张（筛选后 6 张）；列内真实滚动，被滚出可视区的卡片仍在 DOM。
 *
 * 用法：node board-filter-scroll-live.mjs [--port 0]
 * 只读测试：不连 Host、不发请求；端口传 0 时由系统分配并打印实际端口。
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
const port = Number(argOf('--port', '0'))
if (!existsSync(bootPath)) {
  console.error(`[board-filter-scroll-live] missing ${bootPath}; package board-live-boot.ts with esbuild first`)
  process.exit(2)
}

const now = Date.now()
const FOOTBALL = 'ws_football'
const OTHER = 'ws_other'
const FOOTBALL_REQ = '足球实验调优平台'
const OLD = now - 10 * 24 * 60 * 60 * 1000
const base = {
  priority: 'normal', round: 1,
  createdAt: now - 3_600_000, updatedAt: now - 600_000, lastActivityAt: now - 600_000,
  dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [],
}
const withEdges = (task, depIds) => ({
  ...task,
  dependsOn: depIds,
  dependencyEdges: depIds.map(taskId => ({
    taskId, title: taskId, status: 'review', mode: 'done', explicit: false, state: 'waiting-accept',
  })),
})
const make = (id, status, workspaceId, extra = {}) => ({
  ...base, id, title: id, status, workspaceId,
  requirement: workspaceId === FOOTBALL ? FOOTBALL_REQ : '其它需求',
  ...extra,
})
const review = (id, workspaceId, extra = {}) => {
  const index = Number(id.slice(2))
  const at = now - 60_000 - index * 1000
  return make(id, 'review', workspaceId, { createdAt: at, updatedAt: at, statusEnteredAt: at, ...extra })
}
const done = (id, workspaceId) => make(id, 'done', workspaceId)

const tasks = [
  withEdges(make('p_1', 'proposed', FOOTBALL, { title: '实现足球实验调优平台P0', priority: 'high' }), ['r_1', 'r_2', 'r_3', 'r_4', 'r_5', 'r_6']),
  withEdges(make('p_2', 'proposed', FOOTBALL, { title: '做：按阶段实现足球实验调优平台' }), ['r_4', 'r_5', 'r_6']),
  review('r_1', FOOTBALL, { title: '待验收任务 1' }),
  review('r_2', FOOTBALL, { title: '待验收任务 2' }),
  review('r_3', FOOTBALL, { title: '待验收任务 3' }),
  review('r_4', FOOTBALL, { title: '待验收任务 4' }),
  review('r_5', FOOTBALL, { title: '待验收任务 5' }),
  review('r_6', FOOTBALL, { title: '待验收任务 6（列底外）', createdAt: OLD, updatedAt: OLD }),
  review('r_7', OTHER, { title: '待验收任务 7' }),
  review('r_8', OTHER, { title: '待验收任务 8' }),
  review('r_9', OTHER, { title: '待验收任务 9' }),
  review('r_10', OTHER, { title: '待验收任务 10' }),
  ...Array.from({ length: 6 }, (_, index) => done(`d_${String(index + 1)}`, FOOTBALL)),
  ...Array.from({ length: 9 }, (_, index) => done(`d_${String(index + 7)}`, OTHER)),
]

const snapshot = {
  rev: 1,
  connection: 'live',
  binding: { sessionId: 'sess-commander', workspaceId: FOOTBALL, workspacePath: '/tmp/football', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound',
  panel: 'present',
  counts: { proposed: 2, review: 10, done: 15 },
  workspaces: [
    { id: FOOTBALL, name: 'football-lab', path: '/tmp/football', allowed: true, summary: '', policy: 'inherit' },
    { id: OTHER, name: 'other-lab', path: '/tmp/other', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks,
  workSessions: [],
  pendingDispatch: null,
  messages: [],
  busy: false,
  lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' },
  sending: false,
  notice: null,
  config: null,
  configLoaded: true,
}

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>dsh-commander · 筛选/滚动依赖连线</title>
<style>html,body{margin:0;height:100%}body{background:var(--dsw-alias-bg-base,#f5f6f8);overflow:hidden}#root{height:100vh}</style>
</head><body><div id="root"></div>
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
  fetch('/state').then(response => response.json()).then(snap => {
    state = B.applySnapshot(state, snap);
    render();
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
  const address = server.address()
  const actual = typeof address === 'object' && address !== null ? address.port : port
  console.log(`LISTEN http://127.0.0.1:${String(actual)}/`)
})
