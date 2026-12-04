// 报告材料资产：本地图片的签名 URL + 只读字节读取；本地文档的签名预览/下载；
// HTML 材料的浏览器打开页 + 同目录静态资源（CSS/JS/图片/字体）。
// 安全：URL 只含 taskId/materialId + HMAC；不接收客户端任意路径；不同用途签名不可复用。
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { open, readFile, realpath } from 'node:fs/promises'
import { basename, dirname, extname, resolve } from 'node:path'
import type { StoreSet } from '../store/index.ts'
import type { ReportMaterial } from '../schema.ts'
import { isHtmlPath, isInside, isTextPreviewPath, mimeOfPath, readLocalImage, sanitizeFilename, statLocalFile } from '../materials.ts'
import { REPORT_FILE_MAX_BYTES, REPORT_HTML_ASSET_MAX_BYTES, REPORT_PREVIEW_DOWNLOAD_MAX_BYTES, REPORT_PREVIEW_TEXT_MAX_BYTES } from '../config.ts'

export interface MaterialAssetBytes {
  bytes: Buffer
  mime: string
  filename: string
}

/** 可预览文本：text 已按上限截断，truncated 表示还有内容未返回。 */
export interface MaterialPreviewText {
  previewable: true
  text: string
  truncated: boolean
  bytes: number
  mime?: string
  filename: string
}

/** 不可预览的文件：二进制/格式不支持，或超过预览/下载上限。 */
export interface MaterialPreviewUnavailable {
  previewable: false
  reason: 'binary' | 'too_large'
  bytes: number
  mime?: string
  filename: string
}

export type MaterialPreview = MaterialPreviewText | MaterialPreviewUnavailable

export type MaterialDownload =
  | { bytes: Buffer; mime: string; filename: string }
  | { tooLarge: true; bytes: number; filename: string }

/** 浏览器打开页/静态资源：sandbox 表示响应需要 CSP sandbox（HTML/SVG）。 */
export interface MaterialOpenAsset {
  bytes: Buffer
  mime: string
  filename: string
  sandbox: boolean
}

/** HTML 打开页允许加载的同目录静态资源扩展名。 */
const OPEN_ASSET_EXTENSIONS: ReadonlySet<string> = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.json', '.map', '.webmanifest',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.txt', '.xml', '.csv',
])

export interface MaterialAssets {
  /** 详情接口用：本地图片返回签名绝对 URL；远程/文档/无路径返回 undefined。 */
  url(taskId: string, material: ReportMaterial): string | undefined
  /**
   * 详情接口用：本地文档返回**同源相对**预览路径（下载复用同一路径 + `download=1`）。
   *
   * 不能返回绝对 `http://127.0.0.1:PORT/...`：DSH Desktop 主窗口 origin 是
   * `dsh-app://app`，相对路径会经自定义协议 forwardWebRequest 转发到 Host 并带上
   * Host cookie；绝对 http URL 会绕过转发，变成跨源 fetch，被 CORS 拦截（且不带认证）。
   */
  previewUrl(taskId: string, material: ReportMaterial): string | undefined
  /** 资产路由用：校验签名 + 重新校验文件后返回图片字节。 */
  read(taskId: string, materialId: string, signature: string): Promise<MaterialAssetBytes | undefined>
  /** 预览路由用：返回截断后的文本，或明确的不可预览原因。 */
  preview(taskId: string, materialId: string, signature: string): Promise<MaterialPreview | undefined>
  /** 下载路由用：返回完整字节（超过上限返回 tooLarge，不读入内存）。 */
  download(taskId: string, materialId: string, signature: string): Promise<MaterialDownload | undefined>
  /** 详情接口用：HTML 材料的浏览器打开绝对 URL；其他类型返回 undefined。 */
  openUrl(taskId: string, material: ReportMaterial): string | undefined
  /**
   * 浏览器打开路由用：校验签名 + HTML 材料身份 + 同目录路径，返回入口 HTML
   * 或其引用的静态资源字节。`relativePath` 只能是材料所在目录内的相对路径。
   */
  open(taskId: string, materialId: string, signature: string, relativePath: string): Promise<MaterialOpenAsset | undefined>
}

export interface MaterialAssetsOptions {
  stores: StoreSet
  /** 例如 http://127.0.0.1:PORT；为空时返回相对 URL。 */
  origin?: () => string
}

export function createMaterialAssets(options: MaterialAssetsOptions): MaterialAssets {
  const secret = randomBytes(32)
  /** purpose 区分图片读取、文档预览/下载与 HTML 浏览器打开，签名不能跨用途复用。 */
  const sign = (purpose: 'image' | 'file' | 'open', taskId: string, materialId: string): string =>
    createHmac('sha256', secret).update(`${purpose}\u0000${taskId}\u0000${materialId}`, 'utf8').digest('base64url').slice(0, 32)

  const signatureMatches = (actual: string, expected: string): boolean => {
    const a = Buffer.from(actual)
    const b = Buffer.from(expected)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  const materialsOf = (taskId: string): ReportMaterial[] => {
    const task = options.stores.tasks.get(taskId)
    if (task === undefined) return []
    return [
      ...(task.reportMaterials ?? []),
      ...(task.acceptanceHistory ?? []).flatMap((round) => round.materials ?? []),
    ]
  }

  const taskMaterial = (taskId: string, materialId: string): ReportMaterial | undefined =>
    materialsOf(taskId).find((item) => item.id === materialId)

  const baseUrl = (): string => (options.origin?.() ?? '').replace(/\/+$/, '')

  /** 与页面同源的路径。预览必须走相对路径，原因见 previewUrl()。 */
  const materialPath = (purpose: 'image' | 'file', taskId: string, materialId: string): string => {
    const sig = encodeURIComponent(sign(purpose, taskId, materialId))
    const suffix = purpose === 'file' ? '/preview' : ''
    return `/commander/tasks/${encodeURIComponent(taskId)}/materials/${encodeURIComponent(materialId)}${suffix}?sig=${sig}`
  }

  /** HTML 浏览器打开入口：/open/<basename>，同目录资源解析为 /open/<asset>。 */
  const openPathOf = (taskId: string, material: ReportMaterial): string | undefined => {
    if (material.kind !== 'file' || material.path === undefined || material.state === 'missing' || material.state === 'too_large') return undefined
    if (!isHtmlPath(material.path)) return undefined
    const sig = encodeURIComponent(sign('open', taskId, material.id))
    return `/commander/tasks/${encodeURIComponent(taskId)}/materials/${encodeURIComponent(material.id)}/open/${encodeURIComponent(basename(material.path))}?sig=${sig}`
  }

  return {
    url(taskId, material) {
      if (material.kind !== 'image' || material.path === undefined || material.state === 'too_large' || material.state === 'unsupported') return undefined
      const base = (options.origin?.() ?? '').replace(/\/+$/, '')
      return `${base}${materialPath('image', taskId, material.id)}`
    },

    previewUrl(taskId, material) {
      if (material.kind !== 'file' || material.path === undefined || material.state === 'missing') return undefined
      return materialPath('file', taskId, material.id)
    },

    openUrl(taskId, material) {
      const path = openPathOf(taskId, material)
      if (path === undefined) return undefined
      // 浏览器打开需要绝对 http URL：dsh-app 下 window.open 相对地址会落到自定义协议，
      // Electron 不会交给系统浏览器；绝对 loopback URL 才会触发 shell.openExternal。
      return `${baseUrl()}${path}`
    },

    async open(taskId, materialId, signature, relativePath) {
      if (signature === '' || !signatureMatches(signature, sign('open', taskId, materialId))) return undefined
      const material = taskMaterial(taskId, materialId)
      if (material === undefined || material.kind !== 'file' || material.path === undefined) return undefined
      if (!isHtmlPath(material.path) || material.state === 'missing' || material.state === 'too_large') return undefined
      const rel = String(relativePath ?? '')
      if (rel === '' || rel.includes('\u0000')) return undefined
      const root = await realpath(dirname(material.path)).catch(() => undefined)
      if (root === undefined) return undefined
      const target = resolve(root, rel)
      const info = await statLocalFile(target)
      if (info === undefined || !isInside(root, info.realPath)) return undefined
      const isEntry = info.realPath === material.path
      const ext = extname(info.realPath).toLowerCase()
      if (!isEntry && !OPEN_ASSET_EXTENSIONS.has(ext)) return undefined
      const maxBytes = isEntry ? REPORT_FILE_MAX_BYTES : REPORT_HTML_ASSET_MAX_BYTES
      if (info.bytes > maxBytes) return undefined
      try {
        const bytes = await readFile(info.realPath)
        return {
          bytes,
          mime: mimeOfPath(info.realPath) ?? 'application/octet-stream',
          filename: sanitizeFilename(info.name),
          sandbox: ext === '.html' || ext === '.htm' || ext === '.svg',
        }
      } catch {
        return undefined
      }
    },

    async read(taskId, materialId, signature) {
      if (signature === '' || !signatureMatches(signature, sign('image', taskId, materialId))) return undefined
      const material = taskMaterial(taskId, materialId)
      if (material === undefined || material.kind !== 'image' || material.path === undefined) return undefined
      const image = await readLocalImage(material.path)
      if (image === undefined) return undefined
      return { bytes: image.bytes, mime: image.mime, filename: sanitizeFilename(basename(material.path)) }
    },

    async preview(taskId, materialId, signature) {
      if (signature === '' || !signatureMatches(signature, sign('file', taskId, materialId))) return undefined
      const material = taskMaterial(taskId, materialId)
      if (material === undefined || material.kind !== 'file' || material.path === undefined) return undefined
      const path = material.path
      const filename = sanitizeFilename(basename(path))
      if (material.state === 'too_large') {
        return {
          previewable: false,
          reason: 'too_large',
          bytes: material.meta?.bytes ?? 0,
          ...(material.meta?.mime !== undefined ? { mime: material.meta.mime } : {}),
          filename,
        }
      }
      const info = await statLocalFile(path)
      if (info === undefined) return undefined
      const mime = mimeOfPath(info.realPath) ?? material.meta?.mime
      if (!isTextPreviewPath(info.realPath, mime)) {
        return {
          previewable: false,
          reason: 'binary',
          bytes: info.bytes,
          ...(mime !== undefined ? { mime } : {}),
          filename: sanitizeFilename(info.name),
        }
      }
      const head = await readTextHead(info.realPath)
      if (head === undefined) return undefined
      if (head.binary) {
        return {
          previewable: false,
          reason: 'binary',
          bytes: info.bytes,
          ...(mime !== undefined ? { mime } : {}),
          filename: sanitizeFilename(info.name),
        }
      }
      return {
        previewable: true,
        text: head.text,
        truncated: head.truncated,
        bytes: info.bytes,
        ...(mime !== undefined ? { mime } : {}),
        filename: sanitizeFilename(info.name),
      }
    },

    async download(taskId, materialId, signature) {
      if (signature === '' || !signatureMatches(signature, sign('file', taskId, materialId))) return undefined
      const material = taskMaterial(taskId, materialId)
      if (material === undefined || material.kind !== 'file' || material.path === undefined) return undefined
      const filename = sanitizeFilename(basename(material.path))
      if (material.state === 'too_large') return { tooLarge: true, bytes: material.meta?.bytes ?? 0, filename }
      const info = await statLocalFile(material.path)
      if (info === undefined) return undefined
      if (info.bytes > REPORT_PREVIEW_DOWNLOAD_MAX_BYTES) return { tooLarge: true, bytes: info.bytes, filename }
      try {
        const bytes = await readFile(info.realPath)
        return {
          bytes,
          mime: mimeOfPath(info.realPath) ?? material.meta?.mime ?? 'application/octet-stream',
          filename: sanitizeFilename(info.name),
        }
      } catch {
        return undefined
      }
    },
  }
}

/** 只读文件头（上限 + 1 字节）判断截断/二进制，避免把大文件整份读入内存。 */
async function readTextHead(path: string): Promise<{ text: string; truncated: boolean; binary: boolean } | undefined> {
  try {
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(REPORT_PREVIEW_TEXT_MAX_BYTES + 1)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      const truncated = bytesRead > REPORT_PREVIEW_TEXT_MAX_BYTES
      const body = buffer.subarray(0, Math.min(bytesRead, REPORT_PREVIEW_TEXT_MAX_BYTES))
      // 扩展名像文本但内容含 NUL：按二进制处理，避免把乱码塞进预览。
      if (body.subarray(0, 8192).includes(0)) return { text: '', truncated, binary: true }
      const text = new TextDecoder('utf-8', { fatal: false }).decode(body)
      return { text: text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, truncated, binary: false }
    } finally {
      await handle.close()
    }
  } catch {
    return undefined
  }
}
