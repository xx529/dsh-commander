// M1 路由集成：GET /commander/tasks/:id（含 404）、POST /commander/jev/test（无 key 时 ok:false 且不回传 key）。
import test from 'node:test'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

async function createAppliedHost() {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const task: TaskRecord = {
    v: 1,
    id: 'task_route_1',
    title: '路由任务',
    goal: '目标',
    status: 'proposed',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    reportSummary: { text: '本轮完成导出修复，测试通过；边界用例待补。', at: 2 },
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
  }
  await stores.tasks.put(task)
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true }])
  const webServer = createFakeWebServer()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: [] }]),
    },
  })
  await apply(ctx)
  return { ctx, webServer, stores }
}

test('GET /commander/tasks/:id returns task detail and 404 for unknown', async () => {
  const host = await createAppliedHost()
  const found = await host.webServer.invoke('GET', '/commander/tasks/task_route_1')
  assert.equal(found.status, 200)
  const body = found.body as { ok: boolean; task: { id: string; title: string }; timeline: unknown[]; sessions: unknown[]; reportSummary?: { text: string; at: number } }
  assert.equal(body.ok, true)
  assert.equal(body.task.id, 'task_route_1')
  assert.equal(body.task.title, '路由任务')
  assert.equal(body.timeline.length, 1)
  assert.deepEqual(body.sessions, [])
  // commander_task_report 的 summary 经详情接口透出（看板抽屉展示）。
  assert.deepEqual(body.reportSummary, { text: '本轮完成导出修复，测试通过；边界用例待补。', at: 2 })
  const missing = await host.webServer.invoke('GET', '/commander/tasks/task_missing')
  assert.equal(missing.status, 404)
  assert.equal((missing.body as { code: string }).code, 'not_found')
})

test('GET /commander/tasks/:id projects report materials and signs local image URLs', async () => {
  const host = await createAppliedHost()
  const task = host.stores.tasks.get('task_route_1')
  assert.ok(task !== undefined)
  await host.stores.tasks.put({
    ...task,
    reportMaterials: [
      { id: 'mat_link', kind: 'link', title: '官方发布记录', url: 'https://docs.z.ai/release-notes', source: 'commander', state: 'unverified' },
      { id: 'mat_img', kind: 'image', title: '配置截图', path: '/tmp/shot.png', source: 'presented', state: 'ok' },
    ],
    version: task.version + 1,
    updatedAt: task.updatedAt + 1,
  })
  const response = await host.webServer.invoke('GET', '/commander/tasks/task_route_1')
  assert.equal(response.status, 200)
  const body = response.body as { reportMaterials?: Array<{ id: string; kind: string; title: string; imageUrl?: string }> }
  assert.equal(body.reportMaterials?.length, 2)
  assert.equal(body.reportMaterials?.[0]?.imageUrl, undefined)
  assert.match(body.reportMaterials?.[1]?.imageUrl ?? '', /\/commander\/tasks\/task_route_1\/materials\/mat_img\?sig=/)
})

test('GET material asset route serves a signed local image', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-commander-route-mat-'))
  try {
    const png = join(dir, 'shot.png')
    await writeFile(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64'))
    const realPng = await realpath(png)
    const host = await createAppliedHost()
    const task = host.stores.tasks.get('task_route_1')
    assert.ok(task !== undefined)
    await host.stores.tasks.put({
      ...task,
      reportMaterials: [{ id: 'mat_route_img', kind: 'image', title: '截图', path: realPng, source: 'presented', state: 'ok' }],
      version: task.version + 1,
      updatedAt: task.updatedAt + 1,
    })
    const detail = await host.webServer.invoke('GET', '/commander/tasks/task_route_1')
    const imageUrl = (detail.body as { reportMaterials?: Array<{ imageUrl?: string }> }).reportMaterials?.[0]?.imageUrl
    assert.ok(imageUrl !== undefined)
    const url = new URL(imageUrl as string)
    const asset = await host.webServer.invoke('GET', `${url.pathname}${url.search}`)
    assert.equal(asset.status, 200)
    const headers = (asset as { headers?: Record<string, string> }).headers ?? {}
    assert.equal(headers['content-type'], 'image/png')
    assert.equal(headers['x-content-type-options'], 'nosniff')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('GET material preview route returns text JSON and a download attachment', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-commander-route-preview-'))
  try {
    const readme = join(dir, 'README.md')
    await writeFile(readme, '# 预览标题\n\n- 一\n- 二\n')
    const realReadme = await realpath(readme)
    const host = await createAppliedHost()
    const task = host.stores.tasks.get('task_route_1')
    assert.ok(task !== undefined)
    await host.stores.tasks.put({
      ...task,
      reportMaterials: [{ id: 'mat_route_md', kind: 'file', title: 'README.md', path: realReadme, source: 'presented', state: 'ok' }],
      version: task.version + 1,
      updatedAt: task.updatedAt + 1,
    })
    const detail = await host.webServer.invoke('GET', '/commander/tasks/task_route_1')
    const previewUrl = (detail.body as { reportMaterials?: Array<{ previewUrl?: string }> }).reportMaterials?.[0]?.previewUrl
    assert.ok(previewUrl !== undefined)
    // 真实 Desktop 页面 origin 是 dsh-app://app：只有相对路径会经自定义协议转发到 Host。
    assert.equal((previewUrl as string).startsWith('http'), false)
    assert.match(previewUrl as string, /^\/commander\/tasks\/task_route_1\/materials\/mat_route_md\/preview\?sig=/)
    const resolved = new URL(previewUrl as string, 'dsh-app://app/')
    assert.equal(resolved.protocol, 'dsh-app:')
    assert.equal(resolved.host, 'app')
    assert.equal(resolved.pathname, new URL(previewUrl as string, 'http://127.0.0.1:1').pathname)
    const url = new URL(previewUrl as string, 'http://127.0.0.1:1')
    const preview = await host.webServer.invoke('GET', `${url.pathname}${url.search}`)
    assert.equal(preview.status, 200)
    const body = preview.body as { ok?: boolean; previewable?: boolean; text?: string; truncated?: boolean; mime?: string }
    assert.equal(body.ok, true)
    assert.equal(body.previewable, true)
    assert.equal(body.text, '# 预览标题\n\n- 一\n- 二\n')
    assert.equal(body.truncated, false)
    assert.equal(body.mime, 'text/markdown')

    const download = await host.webServer.invoke('GET', `${url.pathname}${url.search}&download=1`)
    assert.equal(download.status, 200)
    const headers = (download as { headers?: Record<string, string> }).headers ?? {}
    assert.equal(headers['content-type'], 'text/markdown')
    assert.match(headers['content-disposition'] ?? '', /^attachment; filename="README.md"$/u)
    assert.equal(download.text, '# 预览标题\n\n- 一\n- 二\n')

    const bad = await host.webServer.invoke('GET', `${url.pathname}?sig=bad`)
    assert.equal(bad.status, 404)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('material preview path works over a real HTTP server (dsh-app forwarder semantics)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-commander-real-http-preview-'))
  const outside = await mkdtemp(join(tmpdir(), 'dsh-commander-real-http-outside-'))
  let server: ReturnType<typeof createServer> | undefined
  try {
    const readme = join(dir, 'README.md')
    const html = join(dir, 'index.html')
    const css = join(dir, 'styles.css')
    const secret = join(outside, 'secret.txt')
    await writeFile(readme, '# 真实 HTTP\n\n- 一\n- 二\n')
    await writeFile(html, '<!doctype html><link rel="stylesheet" href="styles.css"><h1>HTML 真实 HTTP</h1>')
    await writeFile(css, 'h1 { color: green; }')
    await writeFile(secret, 'outside')
    const realReadme = await realpath(readme)
    const realHtml = await realpath(html)
    const host = await createAppliedHost()
    const task = host.stores.tasks.get('task_route_1')
    assert.ok(task !== undefined)
    await host.stores.tasks.put({
      ...task,
      reportMaterials: [
        { id: 'mat_real_http', kind: 'file', title: 'README.md', path: realReadme, source: 'presented', state: 'ok' },
        { id: 'mat_real_html', kind: 'file', title: 'index.html', path: realHtml, source: 'presented', state: 'ok' },
      ],
      version: task.version + 1,
      updatedAt: task.updatedAt + 1,
    })
    const registration = host.webServer.registrations.find((item) => item.path === '/commander')
    assert.ok(registration !== undefined)
    // 把 Host 真实注册的 /commander handler 挂到 node:http 上：不是 fakeWebServer.invoke，
    // 而是真实 HTTP 请求/响应（query、header、body 都走真实链路）。
    server = createServer((req, res) => {
      const request = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        on(event: 'data' | 'end' | 'close' | 'error', listener: (...args: unknown[]) => void) {
          req.on(event, listener as never)
          return request
        },
      }
      const response = {
        get statusCode() { return res.statusCode },
        set statusCode(value: number) { res.statusCode = value },
        setHeader(name: string, value: string) { res.setHeader(name, value) },
        write(chunk: string) { res.write(chunk); return true },
        end(chunk?: string | Uint8Array) { res.end(chunk) },
        on(event: 'close' | 'error', listener: (...args: unknown[]) => void) {
          res.on(event, listener as never)
          return response
        },
        flushHeaders() { res.flushHeaders() },
      }
      Promise.resolve(registration.handler(request as never, response as never)).catch((error: unknown) => {
        res.statusCode = 500
        res.end(String(error))
      })
    })
    await new Promise<void>((resolve) => { server?.listen(0, '127.0.0.1', resolve) })
    const address = server.address()
    assert.ok(address !== null && typeof address === 'object')
    const origin = `http://127.0.0.1:${String(address.port)}`

    const detail = await fetch(`${origin}/commander/tasks/task_route_1`)
    assert.equal(detail.status, 200)
    const detailBody = await detail.json() as { reportMaterials?: Array<{ previewUrl?: string; openUrl?: string }> }
    const previewUrl = detailBody.reportMaterials?.[0]?.previewUrl
    assert.ok(previewUrl !== undefined)
    assert.equal(previewUrl.startsWith('/'), true)
    const preview = await fetch(`${origin}${previewUrl}`)
    assert.equal(preview.status, 200)
    const body = await preview.json() as { ok?: boolean; previewable?: boolean; text?: string }
    assert.equal(body.ok, true)
    assert.equal(body.previewable, true)
    assert.equal(body.text, '# 真实 HTTP\n\n- 一\n- 二\n')

    const download = await fetch(`${origin}${previewUrl}&download=1`)
    assert.equal(download.status, 200)
    assert.match(download.headers.get('content-disposition') ?? '', /attachment; filename="README.md"/u)
    assert.equal(await download.text(), '# 真实 HTTP\n\n- 一\n- 二\n')

    // HTML：详情给绝对 openUrl（浏览器打开需要），真实 HTTP 下入口与同目录 CSS 都能读。
    const openUrl = detailBody.reportMaterials?.[1]?.openUrl
    assert.ok(openUrl !== undefined)
    assert.equal(openUrl.startsWith('http://'), true)
    const open = new URL(openUrl)
    assert.match(open.pathname, /\/commander\/tasks\/task_route_1\/materials\/mat_real_html\/open\/index\.html$/u)
    const openPage = await fetch(`${origin}${open.pathname}${open.search}`)
    assert.equal(openPage.status, 200)
    assert.match(openPage.headers.get('content-type') ?? '', /^text\/html; charset=utf-8$/u)
    assert.match(openPage.headers.get('content-security-policy') ?? '', /sandbox/u)
    assert.match(await openPage.text(), /<h1>HTML 真实 HTTP<\/h1>/u)
    const cssUrl = `${origin}${open.pathname.replace(/index\.html$/u, 'styles.css')}${open.search}`
    const cssResponse = await fetch(cssUrl)
    assert.equal(cssResponse.status, 200)
    assert.match(cssResponse.headers.get('content-type') ?? '', /^text\/css; charset=utf-8$/u)
    assert.equal(await cssResponse.text(), 'h1 { color: green; }')
    // 越界路径与跨用途签名都拒绝。
    const traversal = `${origin}${open.pathname.replace(/index\.html$/u, '')}%2e%2e%2f${encodeURIComponent(basename(outside))}%2fsecret.txt${open.search}`
    assert.equal((await fetch(traversal)).status, 404)
    const openWithPreviewSig = await fetch(`${origin}${open.pathname.replace(/index\.html$/u, '')}index.html?sig=${encodeURIComponent(new URL(previewUrl as string, origin).searchParams.get('sig') ?? '')}`)
    assert.equal(openWithPreviewSig.status, 404)
  } finally {
    if (server !== undefined) await new Promise<void>((resolve) => { server?.close(() => { resolve() }) })
    await rm(dir, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('POST /commander/jev/test without configured key returns ok:false and never echoes a key', async () => {
  const host = await createAppliedHost()
  const previous = process.env.JEV_TEST_MISSING_ENV
  delete process.env.JEV_TEST_MISSING_ENV
  const response = await host.webServer.invoke('POST', '/commander/jev/test', { apiKeyEnv: 'JEV_TEST_MISSING_ENV' })
  assert.equal(response.status, 200)
  const body = response.body as { ok: boolean; code?: string; hasApiKey?: boolean; apiKeyEnv?: string }
  assert.equal(body.ok, false)
  assert.equal(body.code, 'jev_unavailable')
  assert.equal(body.hasApiKey, false)
  assert.equal(body.apiKeyEnv, 'JEV_TEST_MISSING_ENV')
  assert.equal(JSON.stringify(body).toLowerCase().includes('bearer'), false)
  if (previous !== undefined) process.env.JEV_TEST_MISSING_ENV = previous
})

test('snapshot exposes pendingDispatch:null before any dispatch (M1 field present)', async () => {
  const host = await createAppliedHost()
  const state = await host.webServer.invoke('GET', '/commander/state')
  assert.equal(state.status, 200)
  const body = state.body as { pendingDispatch: unknown; tasks: Array<{ capability?: { status: string } }> }
  assert.equal(body.pendingDispatch, null)
  assert.equal(body.tasks[0]?.capability?.status, 'none')
})
