// 报告材料资产：本地图片的签名 URL + 只读字节读取；本地文档的签名预览/下载；
// HTML 材料的受控「系统默认程序打开」（不经过 Host http 渲染）。
// 安全：URL/请求只含 taskId/materialId + HMAC；不接收客户端任意路径；不同用途签名不可复用。
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { execFile } from 'node:child_process'
import { open, readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { StoreSet } from '../store/index.ts'
import type { ReportMaterial } from '../schema.ts'
import { isHtmlPath, isTextPreviewPath, mimeOfPath, readLocalImage, sanitizeFilename, statLocalFile } from '../materials.ts'
import { REPORT_FILE_MAX_BYTES, REPORT_PREVIEW_DOWNLOAD_MAX_BYTES, REPORT_PREVIEW_TEXT_MAX_BYTES } from '../config.ts'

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

/** 系统打开结果：undefined/404 表示材料或 token 不合法；open_failed 表示命令执行失败。 */
export type MaterialFileOpenResult =
  | { ok: true; command: string }
  | { ok: false; reason: 'open_failed' }

/** 平台命令映射（纯函数，测试可锁定参数数组；绝不拼 shell 字符串）。 */
export function openCommandForPlatform(platform: string, file: string): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: [file] }
  if (platform === 'win32') return { command: 'explorer.exe', args: [file] }
  return { command: 'xdg-open', args: [file] }
}

type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: { timeout: number; windowsHide: boolean },
  callback: (error: NodeJS.ErrnoException | null) => void,
) => unknown

export const OPEN_COMMAND_TIMEOUT_MS = 15_000

/** 用 execFile 参数数组调平台打开命令；Windows explorer 的退出码 1 可能是成功。 */
export function createLocalFileOpener(
  exec: ExecFileFn = execFile as unknown as ExecFileFn,
  platform: string = process.platform,
): (file: string) => Promise<{ command: string }> {
  return async (file) => {
    const { command, args } = openCommandForPlatform(platform, file)
    await new Promise<void>((resolve, reject) => {
      exec(command, args, { timeout: OPEN_COMMAND_TIMEOUT_MS, windowsHide: true }, (error) => {
        if (error === null) {
          resolve()
          return
        }
        // explorer.exe 常以 1 退出但已成功打开；spawn 失败（ENOENT 等）是字符串 code，仍然报错。
        if (platform === 'win32' && typeof error.code === 'number') {
          resolve()
          return
        }
        reject(error)
      })
    })
    return { command }
  }
}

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
  /** 详情接口用：HTML 材料的 POST 打开路径（不含 token，不含 file://）。 */
  fileOpenPath(taskId: string, material: ReportMaterial): string | undefined
  /** 详情接口用：HTML 材料的打开 token（POST body，HMAC 绑定用途/任务/材料）。 */
  fileOpenToken(taskId: string, material: ReportMaterial): string | undefined
  /** 打开路由用：校验 token + 文件 realpath + 类型后，用系统默认程序打开本地路径。 */
  openFile(taskId: string, materialId: string, token: string): Promise<MaterialFileOpenResult | undefined>
}

export interface MaterialAssetsOptions {
  stores: StoreSet
  /** 例如 http://127.0.0.1:PORT；为空时返回相对 URL。 */
  origin?: () => string
  /** 测试注入：真正执行平台打开命令的函数。 */
  openLocalFile?: (file: string) => Promise<{ command: string }>
}

export function createMaterialAssets(options: MaterialAssetsOptions): MaterialAssets {
  const secret = randomBytes(32)
  /** purpose 区分图片读取、文档预览/下载与 HTML 文件打开，签名不能跨用途复用。 */
  const sign = (purpose: 'image' | 'file' | 'file-open', taskId: string, materialId: string): string =>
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

  const materialPath = (purpose: 'image' | 'file', taskId: string, materialId: string): string => {
    const sig = encodeURIComponent(sign(purpose, taskId, materialId))
    const suffix = purpose === 'file' ? '/preview' : ''
    return `/commander/tasks/${encodeURIComponent(taskId)}/materials/${encodeURIComponent(materialId)}${suffix}?sig=${sig}`
  }

  const canOpenFile = (material: ReportMaterial): boolean =>
    material.kind === 'file'
    && material.path !== undefined
    && material.state !== 'missing'
    && material.state !== 'too_large'
    && isHtmlPath(material.path)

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

    fileOpenPath(taskId, material) {
      if (!canOpenFile(material)) return undefined
      return `/commander/tasks/${encodeURIComponent(taskId)}/materials/${encodeURIComponent(material.id)}/open-file`
    },

    fileOpenToken(taskId, material) {
      if (!canOpenFile(material)) return undefined
      return sign('file-open', taskId, material.id)
    },

    async openFile(taskId, materialId, token) {
      if (token === '' || !signatureMatches(token, sign('file-open', taskId, materialId))) return undefined
      const material = taskMaterial(taskId, materialId)
      if (material === undefined || !canOpenFile(material) || material.path === undefined) return undefined
      const info = await statLocalFile(material.path)
      // realpath 必须仍是记录时的同一个普通文件：拒绝被替换成符号链接/指向别处。
      if (info === undefined || info.realPath !== material.path) return undefined
      if (info.bytes > REPORT_FILE_MAX_BYTES) return undefined
      const opener = options.openLocalFile ?? createLocalFileOpener()
      try {
        const result = await opener(info.realPath)
        return { ok: true, command: result.command }
      } catch {
        return { ok: false, reason: 'open_failed' }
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
