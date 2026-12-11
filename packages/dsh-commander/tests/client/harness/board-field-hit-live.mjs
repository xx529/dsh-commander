#!/usr/bin/env node
/**
 * 需求/会话行命中区浏览器夹具（仅测试用）：真实 `lib/client.js` + 真实 React
 * （`tests/artifacts/board-live/boot.js`）+ 假快照，供 `tools/dev/board-field-hit-probe.mjs`
 * 在无头 Chrome 里量命中区、做 hover/点击/键盘回归与截图。
 *
 * 复现 2026-12-11 用户截图里的卡（taskId task_mxidhfnef9f80a）：
 *   工作区 football-adversarial-optimization
 *   需求   机器人足球对抗实验与调优平台
 *   会话   lab 集成仿真可行性评估
 * 另带「同需求卡 / 长文本卡 / 未设置卡」做宽度上限与省略号对照。
 *
 * 用法：node board-field-hit-live.mjs [--port 0]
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
  console.error(`[board-field-hit-live] missing ${bootPath}; package board-live-boot.ts with esbuild first`)
  process.exit(2)
}

const now = Date.now()
const base = {
  workspaceIds: ['ws-football'],
  priority: 'normal',
  round: 1,
  dependsOn: [],
  waitingFor: [],
  dependencyEdges: [],
  createdAt: now - 3_600_000,
  updatedAt: now - 600_000,
  lastActivityAt: now - 600_000,
}
const tasks = [
  {
    ...base,
    id: 'task_mxidhfnef9f80a',
    title: '改：任务板需求/对话行点击范围收为内容宽度',
    status: 'proposed',
    workspaceId: 'ws-football',
    workspaceIds: ['ws-football'],
    requirement: '机器人足球对抗实验与调优平台',
    priority: 'high',
    round: 2,
    primarySessionId: 'sess-lab',
    primarySessionTitle: 'lab 集成仿真可行性评估',
    sessionCount: 1,
  },
  {
    ...base,
    id: 'task_same_req',
    title: '同需求的另一张卡（点击需求后应同时可见）',
    status: 'running',
    workspaceId: 'ws-football',
    workspaceIds: ['ws-football'],
    requirement: '机器人足球对抗实验与调优平台',
    primarySessionId: 'sess-other',
    primarySessionTitle: '仿真环境搭建与回归',
    sessionCount: 1,
    runtime: { round: 1, startedAt: now - 90_000, elapsedMs: 90_000, steps: 4, sessionRunning: true, sessionLive: true, turnStateKnown: true },
    capability: { status: 'applied', enabledCount: 2, disabledCount: 0 },
  },
  {
    ...base,
    id: 'task_long_text',
    title: '超长需求名与会话标题：宽度到上限后单行省略',
    status: 'review',
    workspaceId: 'ws-board',
    workspaceIds: ['ws-board'],
    requirement: '把任务板身份行的可点击范围收窄到图标与文本本身并保留键盘可达并补充回归测试避免以后又拉满整行',
    priority: 'urgent',
    round: 12,
    primarySessionId: 'sess-long',
    primarySessionTitle: '把需求行与会话行的命中区改成内容宽度并回归跳转与筛选再补上键盘可达与悬停空白处的边界验证',
    sessionCount: 1,
    acceptanceCount: 1,
    capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
  },
  {
    ...base,
    id: 'task_unset',
    title: '未设需求 / 未绑定会话的短内容卡',
    status: 'done',
    workspaceId: 'ws-board',
    workspaceIds: ['ws-board'],
  },
]

const snapshot = {
  rev: 1,
  connection: 'live',
  binding: { sessionId: 'sess-commander', workspaceId: 'ws-football', workspacePath: '/tmp/football', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound',
  panel: 'present',
  counts: { proposed: 1, running: 1, review: 1, done: 1 },
  workspaces: [
    { id: 'ws-football', name: 'football-adversarial-optimization', path: '/tmp/football', allowed: true, summary: '足球对抗实验', policy: 'inherit' },
    { id: 'ws-board', name: 'dsh-commander', path: '/tmp/commander', allowed: true, summary: '看板', policy: 'inherit' },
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
<html lang="zh-CN"><head><meta charset="utf-8"><title>dsh-commander · 需求/会话行命中区</title>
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
  window.__dshcLive = { frames: [], apply(event, data) {
    window.__dshcLive.frames.push(event);
    state = B.applyEvent(state, { event, data: JSON.stringify(data), id: String(window.__dshcLive.frames.length + 1) });
    store.notify();
  } };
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
