// 会话图片资产：把消息里的本地路径 / DSH 附件，换成只读签名 URL 并由 Host 读字节。
//
// 安全边界（与 material-assets.ts 同一口径）：
// - 本地路径只服务图片；相对路径按该会话 cwd 解析；绝对路径必须在该会话 cwd 内，
//   或确实出现在该会话消息文本里（避免把 /etc/... 之类的任意路径开放给本机其他进程）。
// - URL 只含 sessionId + base64url(realpath) + HMAC；客户端不能借 URL 读取任意文件。
// - 附件只认该会话事件里出现过的 ImageAttachmentRef，再由 DSH attachments 服务校验并读取。
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { basename, isAbsolute, resolve } from 'node:path'
import { realpath } from 'node:fs/promises'
import type { CordisContext, SessionEventLike } from '../dsh-types.ts'
import { isInside, readLocalImage, statLocalFile } from '../materials.ts'
import { readSessionEvents, readSessionsByIds } from '../session/session-records.ts'
import { REPORT_IMAGE_MAX_BYTES } from '../config.ts'

/** DSH 附件引用里会话图片需要的最小字段（与 @deepseek-ai/dsh-attachment 的 ImageAttachmentRef 对齐）。 */
export interface SessionImageAttachmentRef {
  attachmentId: string
  mediaType: string
  bytes: number
  width: number
  height: number
  name?: string
}

export interface SessionImageAsset {
  bytes: Buffer
  mime: string
  filename: string
}

export interface SessionImageUrlInfo {
  url: string
  name?: string
  bytes?: number
}

interface AttachmentsServiceLike {
  readImage?(ref: SessionImageAttachmentRef): Promise<{ ref: SessionImageAttachmentRef; data: Uint8Array }>
}

interface SessionScan {
  at: number
  cwd?: string
  realCwd?: string
  /** 消息文本里出现过的本地路径（原文与按 cwd 解析后的绝对路径）。 */
  paths: Set<string>
  attachments: Map<string, SessionImageAttachmentRef>
}

export interface SessionImagesOptions {
  ctx: CordisContext
  now?: () => number
  /** 测试注入：会话 cwd。默认 live session.cwd → sessionQuery 标题快照里的 header.cwd。 */
  resolveCwd?: (sessionId: string) => Promise<string | undefined>
  /** 测试注入：会话事件。默认 sessionQuery.readSession → live session。 */
  readEvents?: (sessionId: string) => Promise<SessionEventLike[]>
  /** 扫描缓存 TTL；默认 20s。 */
  cacheTtlMs?: number
}

export interface SessionImages {
  /** 本地路径 → 签名 URL；不是图片/越权/不存在返回 undefined。 */
  pathUrl(sessionId: string, rawPath: string): Promise<SessionImageUrlInfo | undefined>
  /** 校验签名并读取本地图片字节。 */
  readPath(sessionId: string, encodedPath: string, signature: string): Promise<SessionImageAsset | undefined>
  /** 该会话里出现过的附件 → 签名 URL（不需要扫描就能签，读取时再核验归属）。 */
  attachmentUrl(sessionId: string, ref: SessionImageAttachmentRef): string
  /** 校验签名 + 附件确属该会话后读取字节。 */
  readAttachment(sessionId: string, attachmentId: string, signature: string): Promise<SessionImageAsset | undefined>
}

const DEFAULT_CACHE_TTL_MS = 20_000
const MAX_PATH_CHARS = 4_096
const IMAGE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|gif)$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `file://` 去前缀 + 解码；不是 file URL 原样返回。 */
function decodeFileUrl(raw: string): string {
  const text = String(raw ?? '').trim()
  if (!/^file:\/\//i.test(text)) return text
  let rest = text.slice('file://'.length)
  if (rest.toLowerCase().startsWith('localhost/')) rest = rest.slice('localhost'.length)
  try {
    rest = decodeURIComponent(rest)
  } catch {
    // 保留原文；后续 stat 失败即可
  }
  return rest
}

/** 从一段消息文本里提取候选本地图片路径（markdown 图片 / 裸路径 / 反引号路径）。 */
export function extractLocalImagePaths(text: string): string[] {
  const found = new Set<string>()
  const add = (value: string, allowBareRelative = false): void => {
    const clean = value
      .trim()
      .replace(/^[([{<]+/u, '')
      .replace(/[)\]}>.,;:!?，。；：！？）】」』]+$/u, '')
    if (clean.length === 0 || clean.length > MAX_PATH_CHARS) return
    if (!IMAGE_EXTENSION.test(clean.replace(/[?#].*$/u, ''))) return
    const rooted = /^(?:file:\/\/|\/|\.{1,2}\/|[A-Za-z]:[\\/])/i.test(clean)
    if (!rooted && !allowBareRelative) return
    found.add(decodeFileUrl(clean))
  }

  // Markdown 图片：`![alt](dest)` / `![alt](<dest with space>)`；这里的相对文件名是明确的图片目标。
  for (const match of text.matchAll(/!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+["'][^)]*["'])?\s*\)/gu)) {
    add(match[1] ?? match[2] ?? '', true)
  }
  // 裸路径 / 反引号路径：只认绝对/./../file: 形式，避免把普通文件名当图片。
  for (const token of text.split(/[\s"'`]+/u)) add(token)
  return [...found]
}

export function imageRefOf(value: unknown): SessionImageAttachmentRef | undefined {
  if (!isRecord(value)) return undefined
  const attachmentId = value.attachmentId
  const mediaType = value.mediaType
  const bytes = value.bytes
  const width = value.width
  const height = value.height
  if (typeof attachmentId !== 'string' || attachmentId.length === 0 || attachmentId.length > 200) return undefined
  if (typeof mediaType !== 'string' || !IMAGE_MEDIA_TYPES.has(mediaType)) return undefined
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return undefined
  if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0) return undefined
  if (typeof height !== 'number' || !Number.isFinite(height) || height <= 0) return undefined
  const name = typeof value.name === 'string' && value.name !== '' ? value.name : undefined
  return { attachmentId, mediaType, bytes, width, height, ...(name === undefined ? {} : { name }) }
}

/** 读一个会话事件里的全部文本与图片块。 */
function contentOf(event: SessionEventLike): { texts: string[]; images: SessionImageAttachmentRef[] } {
  const texts: string[] = []
  const images: SessionImageAttachmentRef[] = []
  if (event.type !== 'user/message' && event.type !== 'assistant/message') return { texts, images }
  const data = (event.data ?? {}) as Record<string, unknown>
  const message = (isRecord(data.message) ? data.message : data) as Record<string, unknown>
  const content = message.content
  if (!Array.isArray(content)) return { texts, images }
  for (const block of content) {
    if (!isRecord(block)) continue
    if (block.type === 'text' && typeof block.text === 'string') texts.push(block.text)
    if (block.type === 'image') {
      const ref = imageRefOf(block.attachment)
      if (ref !== undefined) images.push(ref)
    }
  }
  return { texts, images }
}

/**
 * 创建会话图片签名/读取服务。
 * @param options - Cordis ctx、可注入的 cwd/事件读取、扫描缓存 TTL。
 */
export function createSessionImages(options: SessionImagesOptions): SessionImages {
  const now = options.now ?? (() => Date.now())
  const ttl = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
  const secret = randomBytes(32)
  const scans = new Map<string, SessionScan>()
  const inflight = new Map<string, Promise<SessionScan>>()

  const sign = (key: string): string =>
    createHmac('sha256', secret).update(key, 'utf8').digest('base64url').slice(0, 32)

  const signatureMatches = (actual: string, expected: string): boolean => {
    if (actual === '' || expected === '') return false
    const a = Buffer.from(actual)
    const b = Buffer.from(expected)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  const resolveCwd = options.resolveCwd ?? (async (sessionId: string): Promise<string | undefined> => {
    try {
      const sessions = options.ctx.get('sessions') as
        | { get?: (id: string) => Promise<{ cwd?: string } | undefined> | { cwd?: string } | undefined }
        | undefined
      const live = await sessions?.get?.(sessionId)
      if (typeof live?.cwd === 'string' && live.cwd !== '') return live.cwd
    } catch {
      // 软依赖缺失：继续走 sessionQuery
    }
    try {
      const headers = await readSessionsByIds(options.ctx, [sessionId])
      return headers.get(sessionId)?.cwd
    } catch {
      return undefined
    }
  })

  const readEvents = options.readEvents ?? ((sessionId: string) => readSessionEvents(options.ctx, sessionId))

  const scanSession = async (sessionId: string): Promise<SessionScan> => {
    const cached = scans.get(sessionId)
    if (cached !== undefined && now() - cached.at <= ttl) return cached
    const pending = inflight.get(sessionId)
    if (pending !== undefined) return pending
    const task = (async (): Promise<SessionScan> => {
      const cwd = await resolveCwd(sessionId)
      const realCwd = cwd === undefined ? undefined : await realpath(cwd).catch(() => undefined)
      const scan: SessionScan = {
        at: now(),
        ...(cwd === undefined ? {} : { cwd }),
        ...(realCwd === undefined ? {} : { realCwd }),
        paths: new Set<string>(),
        attachments: new Map<string, SessionImageAttachmentRef>(),
      }
      const events = await readEvents(sessionId).catch(() => [] as SessionEventLike[])
      for (const event of events) {
        const content = contentOf(event)
        for (const text of content.texts) {
          for (const raw of extractLocalImagePaths(text)) {
            scan.paths.add(raw)
            if (cwd !== undefined && !isAbsolute(raw)) scan.paths.add(resolve(cwd, raw))
          }
        }
        for (const ref of content.images) {
          if (!scan.attachments.has(ref.attachmentId)) scan.attachments.set(ref.attachmentId, ref)
        }
      }
      scans.set(sessionId, scan)
      // 只保留最近 64 个会话的扫描，避免长时间运行时无界增长。
      if (scans.size > 64) {
        const oldest = [...scans.entries()].sort((a, b) => a[1].at - b[1].at)[0]
        if (oldest !== undefined) scans.delete(oldest[0])
      }
      return scan
    })()
    inflight.set(sessionId, task)
    try {
      return await task
    } finally {
      inflight.delete(sessionId)
    }
  }

  const signedPathUrl = (sessionId: string, realPath: string): string => {
    const encoded = Buffer.from(realPath, 'utf8').toString('base64url')
    return `/commander/session-image?session=${encodeURIComponent(sessionId)}&path=${encoded}&sig=${encodeURIComponent(sign(`p\0${sessionId}\0${realPath}`))}`
  }

  const pathUrl = async (sessionId: string, rawPath: string): Promise<SessionImageUrlInfo | undefined> => {
    if (sessionId.trim() === '') return undefined
    const decoded = decodeFileUrl(rawPath)
    if (decoded.length === 0 || decoded.length > MAX_PATH_CHARS || /[\u0000-\u001f]/u.test(decoded)) return undefined
    const scan = await scanSession(sessionId)
    const absolute = isAbsolute(decoded)
      ? decoded
      : scan.cwd === undefined
        ? undefined
        : resolve(scan.cwd, decoded)
    if (absolute === undefined) return undefined
    const info = await statLocalFile(absolute)
    if (info === undefined || !info.image || info.bytes > REPORT_IMAGE_MAX_BYTES) return undefined
    const inside = scan.realCwd !== undefined && isInside(scan.realCwd, info.realPath)
    const mentioned = scan.paths.has(absolute) || scan.paths.has(info.realPath) || scan.paths.has(decoded)
    if (!inside && !mentioned) return undefined
    return {
      url: signedPathUrl(sessionId, info.realPath),
      name: info.name,
      bytes: info.bytes,
    }
  }

  const readPath = async (sessionId: string, encodedPath: string, signature: string): Promise<SessionImageAsset | undefined> => {
    let realPath: string
    try {
      realPath = Buffer.from(encodedPath, 'base64url').toString('utf8')
    } catch {
      return undefined
    }
    if (realPath === '' || !isAbsolute(realPath) || !signatureMatches(signature, sign(`p\0${sessionId}\0${realPath}`))) return undefined
    const info = await statLocalFile(realPath)
    if (info === undefined || !info.image || info.realPath !== realPath || info.bytes > REPORT_IMAGE_MAX_BYTES) return undefined
    const image = await readLocalImage(realPath)
    if (image === undefined) return undefined
    return { bytes: image.bytes, mime: image.mime, filename: basename(realPath) }
  }

  const attachmentUrl = (sessionId: string, ref: SessionImageAttachmentRef): string => {
    const id = encodeURIComponent(ref.attachmentId)
    return `/commander/session-attachment?session=${encodeURIComponent(sessionId)}&id=${id}&sig=${encodeURIComponent(sign(`a\0${sessionId}\0${ref.attachmentId}`))}`
  }

  const readAttachment = async (sessionId: string, attachmentId: string, signature: string): Promise<SessionImageAsset | undefined> => {
    if (attachmentId === '' || !signatureMatches(signature, sign(`a\0${sessionId}\0${attachmentId}`))) return undefined
    const scan = await scanSession(sessionId)
    const ref = scan.attachments.get(attachmentId)
    if (ref === undefined) return undefined
    let attachments: AttachmentsServiceLike | undefined
    try {
      attachments = options.ctx.get('attachments') as AttachmentsServiceLike | undefined
    } catch {
      attachments = undefined
    }
    if (attachments?.readImage === undefined) return undefined
    try {
      const stored = await attachments.readImage(ref)
      return {
        bytes: Buffer.from(stored.data),
        mime: ref.mediaType,
        filename: ref.name ?? 'image',
      }
    } catch {
      return undefined
    }
  }

  return { pathUrl, readPath, attachmentUrl, readAttachment }
}

