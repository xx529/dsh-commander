#!/usr/bin/env node
/**
 * 壳内消息图片演示服务：真实 lib/window.js + 假 Host 数据面，供浏览器截图修复前后对比。
 *
 * 用法：
 *   OLD_BUNDLE=/path/to/old/window.js NEW_BUNDLE=packages/dsh-commander/lib/window.js \
 *     node tools/dev/shell-image-demo.mjs 55123
 *   open http://127.0.0.1:55123/window-chat?token=demo&bundle=old
 *
 * 页面：
 *   /window-chat   — 面板对话（远程/http、本地绝对路径、本地相对路径、坏图）
 *   /window-session — 只读会话窗（用户附件图 + assistant markdown 图 + 坏图）
 */
import { readFileSync, existsSync } from 'node:fs'
import http from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../..')
const oldBundle = process.env.OLD_BUNDLE ?? ''
const newBundle = process.env.NEW_BUNDLE ?? join(repo, 'packages/dsh-commander/lib/window.js')
const assets = join(repo, 'docs/validation/shell-message-images-2026-12-02/assets')
const imageRemote = join(assets, 'remote.png')
const imageAbs = join(assets, 'local-abs.png')
const imageRel = join(assets, 'local-rel.png')
const imageAttachment = join(assets, 'attachment.png')
const port = Number(process.argv[2] ?? 55123)

function bundleFor(name) {
  const path = name === 'old' ? oldBundle : newBundle
  if (path === '' || !existsSync(path)) throw new Error(`bundle missing: ${name} -> ${path}`)
  return readFileSync(path, 'utf8')
}

const now = Date.now()
const chatMessage = [
  '修复前/后的消息图片对比：',
  '',
  '远程 http 图片：![远程](http://127.0.0.1:' + port + '/demo/remote.png)',
  '',
  '本地绝对路径：![本地绝对](/tmp/demo/local.png)',
  '',
  '本地相对路径：![本地相对](shots/relative.png)',
  '',
  '坏图：![坏图](shots/broken.png)',
  '',
  '图片之后的文字必须仍然可见。',
].join('\n')

const transcriptMessages = [
  {
    role: 'user',
    text: '',
    at: now - 2000,
    images: [{ attachmentId: 'sha256:demo', mediaType: 'image/png', bytes: 1, width: 1, height: 1, name: '用户粘贴的截图', url: '/commander/session-attachment?session=sess_demo&id=demo&sig=ok' }],
  },
  {
    role: 'assistant',
    text: '会话里的 markdown 图片：![会话图](/tmp/demo/session.png)\n\n坏图：![坏图](shots/broken.png)\n\n会话其它文字仍然可见。',
    at: now - 1000,
  },
]

function snapshot() {
  return {
    ok: true,
    rev: 1,
    binding: { sessionId: 'sess_demo', workspaceId: 'ws_demo', workspacePath: '/tmp/demo' },
    commanderStatus: 'bound',
    panel: 'present',
    counts: {},
    workspaces: [{ id: 'ws_demo', name: 'Demo', path: '/tmp/demo' }],
    tasks: [],
    pendingDispatch: null,
    workSessions: [],
    messages: [{ messageId: 'm1', role: 'assistant', text: chatMessage, at: now, order: 1 }],
    commanderBusy: false,
    lastTurnId: null,
    lastEventAt: now,
    nativeShell: 'running',
    rotation: null,
    formerCommanders: [],
  }
}

function html(bundle, view) {
  const boot = view === 'session'
    ? { token: 'demo', locale: 'zh', panel: false, session: 'sess_demo', role: 'window' }
    : { token: 'demo', locale: 'zh', panel: true, session: '', role: 'panel' }
  return `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Commander images demo</title>
<style>html,body,#root{width:100%;height:100%;margin:0;padding:0;background:transparent;overflow:hidden}body{background:#0b0c0e}</style></head>
<body><div id="root"></div><script>window.__COMMANDER_SHELL__=${JSON.stringify(boot)};</script><script>${bundle.replaceAll('</script', '<\\/script')}</script></body></html>`
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)
  if (url.pathname === '/window-chat' || url.pathname === '/window-session') {
    const view = url.pathname === '/window-session' ? 'session' : 'chat'
    const bundle = bundleFor(url.searchParams.get('bundle') ?? 'new')
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.setHeader('cache-control', 'no-store')
    response.end(html(bundle, view))
    return
  }
  if (url.pathname === '/commander/state') {
    if (String(request.headers.accept ?? '').includes('text/event-stream')) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      response.write(`event: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`)
      return
    }
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(snapshot()))
    return
  }
  if (url.pathname === '/commander/config') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ rev: 1, config: {} }))
    return
  }
  if (url.pathname === '/commander/native/approvals') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, approvals: [] }))
    return
  }
  if (url.pathname === '/commander/native/questions') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, questions: [] }))
    return
  }
  if (url.pathname === '/commander/session-transcript') {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ ok: true, sessionId: 'sess_demo', messages: transcriptMessages }))
    return
  }
  if (url.pathname === '/commander/image-url' && request.method === 'POST') {
    let body = ''
    request.on('data', (chunk) => { body += chunk })
    request.on('end', () => {
      let path = ''
      try { path = String(JSON.parse(body).path ?? '') } catch {}
      if (path.includes('broken')) {
        response.statusCode = 404
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ ok: false, code: 'not_found', message: 'missing' }))
        return
      }
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ ok: true, url: `/commander/session-image?session=sess_demo&path=${Buffer.from(path).toString('base64url')}&sig=ok` }))
    })
    return
  }
  if (url.pathname === '/commander/session-image' || url.pathname === '/commander/session-attachment' || url.pathname === '/demo/remote.png') {
    let imagePath = ''
    try { imagePath = Buffer.from(url.searchParams.get('path') ?? '', 'base64url').toString('utf8') } catch {}
    const file = url.pathname === '/demo/remote.png'
      ? imageRemote
      : url.pathname === '/commander/session-attachment'
        ? imageAttachment
        : imagePath.includes('relative')
          ? imageRel
          : imageAbs
    response.setHeader('content-type', 'image/png')
    response.setHeader('cache-control', 'no-store')
    response.end(readFileSync(file))
    return
  }
  response.statusCode = 404
  response.end('not found')
})

server.listen(port, '127.0.0.1', () => {
  console.log(`[demo] http://127.0.0.1:${port}/window-chat?token=demo&bundle=old`)
  console.log(`[demo] http://127.0.0.1:${port}/window-chat?token=demo&bundle=new`)
  console.log(`[demo] http://127.0.0.1:${port}/window-session?token=demo&bundle=new`)
})
