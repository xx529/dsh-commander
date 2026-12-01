// 会话图片资产：本地路径解析/签名读取/越权拒绝 + DSH 附件读取。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createSessionImages, extractLocalImagePaths } from '../../src/host/api/session-images.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

async function makeTree() {
  const root = await mkdtemp(join(tmpdir(), 'dshc-session-images-'))
  const workspace = join(root, 'workspace')
  await mkdir(workspace, { recursive: true })
  const relative = join(workspace, 'relative.png')
  const outside = join(root, 'outside.png')
  await writeFile(relative, PNG)
  await writeFile(outside, PNG)
  return { root, workspace, relative, outside }
}

function userMessage(text: string, attachments: unknown[] = []) {
  return {
    type: 'user/message',
    seq: 1,
    time: 1,
    data: {
      source: { kind: 'user' },
      message: {
        id: 'm1',
        role: 'user',
        content: [
          { type: 'text', text },
          ...attachments.map(attachment => ({ type: 'image', attachment })),
        ],
      },
    },
  }
}

test('extractLocalImagePaths 识别 markdown/裸路径/file URL', () => {
  const paths = extractLocalImagePaths([
    '![截图](shot.png)',
    '绝对路径 /tmp/demo/abs.png 和 file:///tmp/demo/a%20b.jpg',
    '`./assets/c.webp`',
    '不是图片 /tmp/a.txt',
  ].join('\n'))
  assert.ok(paths.includes('shot.png'))
  assert.ok(paths.includes('/tmp/demo/abs.png'))
  assert.ok(paths.includes('/tmp/demo/a b.jpg'))
  assert.ok(paths.includes('./assets/c.webp'))
  assert.equal(paths.includes('/tmp/a.txt'), false)
})

test('相对路径按会话 cwd 解析，越权绝对路径被拒绝', async () => {
  const tree = await makeTree()
  try {
    const ctx = createFakeCtx()
    const images = createSessionImages({
      ctx,
      resolveCwd: async () => tree.workspace,
      readEvents: async () => [userMessage('![截图](relative.png)')],
    })
    const found = await images.pathUrl('sess-1', 'relative.png')
    assert.ok(found !== undefined)
    assert.match(found.url, /^\/commander\/session-image\?/)
    const url = new URL(found.url, 'http://127.0.0.1')
    const asset = await images.readPath(url.searchParams.get('session') ?? '', url.searchParams.get('path') ?? '', url.searchParams.get('sig') ?? '')
    assert.ok(asset !== undefined)
    assert.equal(asset.mime, 'image/png')
    assert.equal(asset.bytes.equals(PNG), true)

    // 绝对路径在 cwd 外且没有出现在消息里：拒绝。
    assert.equal(await images.pathUrl('sess-1', tree.outside), undefined)
    // 坏签名：拒绝。
    assert.equal(await images.readPath('sess-1', Buffer.from(tree.relative).toString('base64url'), 'bad'), undefined)
  } finally {
    await rm(tree.root, { recursive: true, force: true })
  }
})

test('消息里出现过的绝对路径可以解析（截图常在 cwd 外）', async () => {
  const tree = await makeTree()
  try {
    const ctx = createFakeCtx()
    const images = createSessionImages({
      ctx,
      resolveCwd: async () => tree.workspace,
      readEvents: async () => [userMessage(`截图保存在 ${tree.outside}`)],
    })
    const found = await images.pathUrl('sess-2', tree.outside)
    assert.ok(found !== undefined)
    const url = new URL(found.url, 'http://127.0.0.1')
    const asset = await images.readPath(url.searchParams.get('session') ?? '', url.searchParams.get('path') ?? '', url.searchParams.get('sig') ?? '')
    assert.ok(asset !== undefined)
    assert.equal(asset.bytes.equals(PNG), true)
  } finally {
    await rm(tree.root, { recursive: true, force: true })
  }
})

test('附件只服务该会话事件里出现的 ImageAttachmentRef', async () => {
  const tree = await makeTree()
  try {
    const ref = { attachmentId: 'sha256:abc', mediaType: 'image/png', bytes: PNG.length, width: 1, height: 1, name: 'shot.png' }
    const readCalls: unknown[] = []
    const ctx = createFakeCtx({
      services: {
        attachments: {
          async readImage(input: unknown) {
            readCalls.push(input)
            return { ref, data: new Uint8Array(PNG) }
          },
        },
      },
    })
    const images = createSessionImages({
      ctx,
      resolveCwd: async () => tree.workspace,
      readEvents: async () => [userMessage('带一张图', [ref])],
    })
    const url = images.attachmentUrl('sess-3', ref)
    assert.match(url, /\/commander\/session-attachment\?/)
    const parsed = new URL(url, 'http://127.0.0.1')
    const asset = await images.readAttachment(parsed.searchParams.get('session') ?? '', parsed.searchParams.get('id') ?? '', parsed.searchParams.get('sig') ?? '')
    assert.ok(asset !== undefined)
    assert.equal(asset.mime, 'image/png')
    assert.equal(asset.filename, 'shot.png')
    assert.deepEqual(readCalls, [ref])

    // 不属于该会话的附件 id 不能借签名读到。
    const other = { ...ref, attachmentId: 'sha256:other' }
    const otherUrl = new URL(images.attachmentUrl('sess-3', other), 'http://127.0.0.1')
    assert.equal(await images.readAttachment('sess-3', other.attachmentId, otherUrl.searchParams.get('sig') ?? ''), undefined)
  } finally {
    await rm(tree.root, { recursive: true, force: true })
  }
})

test('没有 cwd 时相对路径拒绝、绝对路径仍按消息白名单校验', async () => {
  const tree = await makeTree()
  try {
    const ctx = createFakeCtx()
    const images = createSessionImages({
      ctx,
      resolveCwd: async () => undefined,
      readEvents: async () => [],
    })
    assert.equal(await images.pathUrl('sess-4', 'relative.png'), undefined)
    assert.equal(await images.pathUrl('sess-4', tree.outside), undefined)
    const raw = await readFile(tree.relative)
    assert.equal(raw.equals(PNG), true)
    assert.equal(resolve(tree.workspace, 'relative.png'), tree.relative)
  } finally {
    await rm(tree.root, { recursive: true, force: true })
  }
})
