// 壳内图片路由集成：session-transcript 附件元数据 / image-url 签名 / session-image 字节。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../../src/host/index.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

test('GET /commander/session-transcript 返回图片附件与签名 URL，并可读取本地图片', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dshc-session-images-route-'))
  try {
    const local = join(dir, 'shot.png')
    await writeFile(local, PNG)
    const ref = { attachmentId: 'sha256:img1', mediaType: 'image/png', bytes: PNG.length, width: 1, height: 1, name: 'shot.png' }
    const events = [
      {
        type: 'user/message',
        seq: 1,
        time: 1,
        data: {
          source: { kind: 'user' },
          message: {
            id: 'm1',
            role: 'user',
            content: [
              { type: 'image', attachment: ref },
              { type: 'text', text: '看这张：![本地](shot.png)' },
            ],
          },
        },
      },
    ]
    const storage = createFakeStorageDomain()
    const webServer = createFakeWebServer()
    const ctx = createFakeCtx({
      services: {
        storageDomain: storage,
        webServer,
        sessionController: createFakeSessionController(),
        workspaceRegistry: createFakeWorkspaceRegistry([]),
        sessionQuery: {
          async readSession(sessionId: string) {
            return sessionId === 'sess-img' ? { events } : { events: [] }
          },
          async readTitleSnapshots(ids: readonly string[]) {
            return ids.map((id) => ({ status: 'fulfilled', sessionId: id, value: { session: { id, cwd: dir } } }))
          },
          async listSessions() {
            return []
          },
        },
        attachments: {
          async readImage() {
            return { ref, data: new Uint8Array(PNG) }
          },
        },
      },
    })
    await apply(ctx)

    const transcript = await webServer.invoke('GET', '/commander/session-transcript?sessionId=sess-img&limit=10')
    assert.equal(transcript.status, 200)
    const body = transcript.body as { messages: Array<{ role: string; text: string; images?: Array<{ url?: string; attachmentId: string }> }> }
    assert.equal(body.messages.length, 1)
    assert.equal(body.messages[0]?.text, '看这张：![本地](shot.png)')
    assert.equal(body.messages[0]?.images?.[0]?.attachmentId, 'sha256:img1')
    const attachmentUrl = body.messages[0]?.images?.[0]?.url
    assert.ok(attachmentUrl !== undefined)
    assert.match(attachmentUrl, /^\/commander\/session-attachment\?/)
    const attachmentAsset = await webServer.invoke('GET', new URL(attachmentUrl as string, 'http://127.0.0.1').pathname + new URL(attachmentUrl as string, 'http://127.0.0.1').search)
    assert.equal(attachmentAsset.status, 200)
    const attachmentHeaders = (attachmentAsset as { headers?: Record<string, string> }).headers ?? {}
    assert.equal(attachmentHeaders['content-type'], 'image/png')
    assert.equal(attachmentHeaders['x-content-type-options'], 'nosniff')

    const resolved = await webServer.invoke('POST', '/commander/image-url', { sessionId: 'sess-img', path: 'shot.png' })
    assert.equal(resolved.status, 200)
    const imageUrl = (resolved.body as { url?: string }).url
    assert.ok(imageUrl !== undefined)
    const parsed = new URL(imageUrl as string, 'http://127.0.0.1')
    const imageAsset = await webServer.invoke('GET', parsed.pathname + parsed.search)
    assert.equal(imageAsset.status, 200)
    const imageHeaders = (imageAsset as { headers?: Record<string, string> }).headers ?? {}
    assert.equal(imageHeaders['content-type'], 'image/png')
    assert.equal(imageHeaders['cache-control'], 'private, max-age=300')

    // 不存在/非图片路径返回 404，不把任意文件开放出去。
    const missing = await webServer.invoke('POST', '/commander/image-url', { sessionId: 'sess-img', path: 'missing.png' })
    assert.equal(missing.status, 404)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
