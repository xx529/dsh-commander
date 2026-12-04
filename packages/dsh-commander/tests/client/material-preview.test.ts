/**
 * 材料预览渲染器选择（2026-12-04 用户反馈「文件卡只能复制路径，不能预览」）。
 *
 * 这里锁住按扩展名/MIME 选 Markdown / HTML / 图片 / 文本 / 不支持的映射，
 * 以及缺失、过大、无签名 URL 的即时兜底；渲染细节由 harness 覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  htmlOpenTarget, materialDownloadUrl, materialExtension, materialPreviewRequestUrl, previewFallbackOf, previewRendererFor, previewTypeLabel, svgDataUrl,
} from '../../src/client/material-preview.ts'
import type { ReportMaterialView } from '../../src/client/types.ts'

function fileMaterial(overrides: Partial<ReportMaterialView> = {}): ReportMaterialView {
  return { kind: 'file', title: 'f', path: '/tmp/README.md', previewUrl: '/commander/tasks/t/materials/m/preview?sig=x', state: 'ok', ...overrides }
}

test('renderer is chosen by extension: markdown / html / image / text / unsupported', () => {
  for (const [path, expected] of [
    ['/tmp/README.md', 'markdown'],
    ['/tmp/notes.markdown', 'markdown'],
    ['/tmp/page.mdx', 'markdown'],
    ['/tmp/index.html', 'html'],
    ['/tmp/index.htm', 'html'],
    ['/tmp/shot.png', 'image'],
    ['/tmp/shot.jpg', 'image'],
    ['/tmp/shot.jpeg', 'image'],
    ['/tmp/shot.webp', 'image'],
    ['/tmp/shot.gif', 'image'],
    ['/tmp/icon.svg', 'image'],
    ['/tmp/notes.txt', 'text'],
    ['/tmp/data.json', 'text'],
    ['/tmp/main.ts', 'text'],
    ['/tmp/main.tsx', 'text'],
    ['/tmp/main.js', 'text'],
    ['/tmp/style.css', 'text'],
    ['/tmp/config.yaml', 'text'],
    ['/tmp/config.yml', 'text'],
    ['/tmp/run.sh', 'text'],
    ['/tmp/README', 'text'],
    ['/tmp/UNKNOWN', 'unsupported'],
    ['/tmp/report.pdf', 'unsupported'],
    ['/tmp/archive.zip', 'unsupported'],
    ['/tmp/book.xlsx', 'unsupported'],
  ] as const) {
    assert.equal(previewRendererFor(path), expected, path)
  }
})

test('renderer falls back to MIME when the extension is unknown', () => {
  assert.equal(previewRendererFor('/tmp/noext', 'text/plain'), 'text')
  assert.equal(previewRendererFor('/tmp/noext', 'text/markdown'), 'markdown')
  assert.equal(previewRendererFor('/tmp/noext', 'text/html'), 'html')
  assert.equal(previewRendererFor('/tmp/blob', 'image/png'), 'image')
  assert.equal(previewRendererFor('/tmp/blob', 'image/svg+xml'), 'image')
  assert.equal(previewRendererFor('/tmp/blob', 'application/json'), 'text')
  assert.equal(previewRendererFor('/tmp/blob', 'application/pdf'), 'unsupported')
  assert.equal(previewRendererFor('/tmp/unknown.weird'), 'unsupported')
  // 已知扩展名优先于 MIME，避免 Host 的旧 MIME 把 .md 误判成纯文本。
  assert.equal(previewRendererFor('/tmp/README.md', 'text/plain'), 'markdown')
  assert.equal(previewRendererFor('/tmp/index.html', 'text/plain'), 'html')
})

test('immediate fallback covers missing, too_large and missing preview URL', () => {
  assert.equal(previewFallbackOf(fileMaterial()), undefined)
  assert.equal(previewFallbackOf(fileMaterial({ state: 'missing' })), 'missing')
  assert.equal(previewFallbackOf(fileMaterial({ state: 'too_large' })), 'too_large')
  assert.equal(previewFallbackOf(fileMaterial({ previewUrl: undefined })), 'no_url')
  assert.equal(previewFallbackOf(fileMaterial({ path: undefined })), 'no_url')
})

test('download URL reuses the signed preview URL and hides for missing/too_large', () => {
  assert.equal(materialDownloadUrl(fileMaterial()), '/commander/tasks/t/materials/m/preview?sig=x&download=1')
  assert.equal(materialDownloadUrl(fileMaterial({ previewUrl: '/p' })), '/p?download=1')
  assert.equal(materialDownloadUrl(fileMaterial({ state: 'missing' })), undefined)
  assert.equal(materialDownloadUrl(fileMaterial({ state: 'too_large' })), undefined)
  assert.equal(materialDownloadUrl(fileMaterial({ previewUrl: undefined })), undefined)
})

test('extension and type labels are stable for the preview header', () => {
  assert.equal(materialExtension('/tmp/a/B.MD'), 'md')
  assert.equal(materialExtension('/tmp/a/.env'), '')
  assert.equal(previewRendererFor('/tmp/a/.env'), 'text')
  assert.equal(materialExtension('/tmp/a/README'), '')
  assert.equal(materialExtension(undefined), '')
  assert.equal(previewTypeLabel(fileMaterial({ path: '/tmp/README.md' })), 'MD')
  assert.equal(previewTypeLabel(fileMaterial({ path: '/tmp/noext', meta: { mime: 'application/pdf' } })), 'PDF')
  assert.equal(previewTypeLabel(fileMaterial({ path: undefined })), '')
})

test('svg preview becomes a data URL without script or external-request execution', () => {
  const src = svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"><text>你好</text></svg>')
  assert.match(src, /^data:image\/svg\+xml;charset=utf-8,/u)
  assert.equal(decodeURIComponent(src.slice('data:image/svg+xml;charset=utf-8,'.length)), '<svg xmlns="http://www.w3.org/2000/svg"><text>你好</text></svg>')
})


test('preview request URL stays same-origin even if an older Host returns an absolute URL', () => {
  // DSH Desktop 页面是 dsh-app://app；绝对 http URL 会绕过协议转发并被 CORS 拦截。
  const absolute = fileMaterial({ previewUrl: 'http://127.0.0.1:54701/commander/tasks/t/materials/m/preview?sig=x' })
  assert.equal(materialPreviewRequestUrl(absolute), '/commander/tasks/t/materials/m/preview?sig=x')
  assert.equal(materialDownloadUrl(absolute), '/commander/tasks/t/materials/m/preview?sig=x&download=1')
  // 已经是相对路径时原样返回。
  assert.equal(materialPreviewRequestUrl(fileMaterial()), '/commander/tasks/t/materials/m/preview?sig=x')
  // data:/blob: 等内联来源不剥协议（harness/未来内联预览）。
  const dataUrl = 'data:application/json,%7B%7D'
  assert.equal(materialPreviewRequestUrl(fileMaterial({ previewUrl: dataUrl })), dataUrl)
  assert.equal(materialDownloadUrl(fileMaterial({ previewUrl: dataUrl })), `${dataUrl}?download=1`)
})


test('HTML opens through the available browser channel, never an inline renderer', () => {
  const absolute = 'http://127.0.0.1:54701/commander/tasks/t/materials/m/open/index.html?sig=open'
  // Desktop 主窗口：绝对 http URL 交给 Electron shell.openExternal。
  assert.deepEqual(
    htmlOpenTarget(absolute, { protocol: 'dsh-app:', bridgeAvailable: false }),
    { channel: 'system-browser', url: absolute },
  )
  // 原生壳：open_external 只接受 loopback http。
  assert.deepEqual(
    htmlOpenTarget(absolute, { protocol: 'http:', bridgeAvailable: true }),
    { channel: 'native-shell', url: absolute },
  )
  // 普通浏览器：同源相对路径新标签。
  assert.deepEqual(
    htmlOpenTarget(absolute, { protocol: 'http:', bridgeAvailable: false }),
    { channel: 'window', url: '/commander/tasks/t/materials/m/open/index.html?sig=open' },
  )
  // dsh-app 下没有绝对地址就不能把相对路径丢给自定义协议。
  assert.equal(htmlOpenTarget('/commander/tasks/t/materials/m/open/index.html', { protocol: 'dsh-app:', bridgeAvailable: false }), undefined)
  assert.equal(htmlOpenTarget(undefined, { protocol: 'http:', bridgeAvailable: false }), undefined)
})
