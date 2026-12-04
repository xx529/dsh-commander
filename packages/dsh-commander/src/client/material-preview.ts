// 材料预览的纯逻辑：按扩展名/MIME 选渲染器、判断是否需要直接兜底、拼下载 URL。
// 不依赖 DOM，便于单测锁定「md/html/图片/文本/不支持」分支。
import type { ReportMaterialView } from './types'

export type MaterialPreviewRenderer = 'markdown' | 'html' | 'image' | 'text' | 'unsupported'
export type MaterialPreviewFallback = 'missing' | 'too_large' | 'no_url'

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx'])
const HTML_EXTENSIONS = new Set(['html', 'htm'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'])
const TEXT_EXTENSIONS = new Set([
  'txt', 'text', 'log', 'json', 'jsonc', 'json5', 'csv', 'tsv',
  'xml', 'css', 'scss', 'less', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'vue', 'svelte',
  'yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'env',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts',
  'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'swift', 'dart', 'lua', 'r',
  'sql', 'graphql', 'gql', 'proto', 'dockerfile',
])
const TEXT_MIMES = new Set([
  'application/json', 'application/xml', 'application/xhtml+xml',
  'application/javascript', 'application/yaml', 'application/x-yaml', 'application/toml',
])
const TEXT_BASENAMES = new Set([
  'dockerfile', 'makefile', 'license', 'readme', 'changelog', 'procfile',
  '.gitignore', '.gitattributes', '.npmrc', '.editorconfig', '.env',
])

/** 小写扩展名（不带点）；没有扩展名返回空串。 */
export function materialExtension(path: string | undefined): string {
  if (path === undefined || path === '') return ''
  const name = path.split(/[\\/]/u).at(-1) ?? ''
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toLowerCase()
}

/** 按路径扩展名 + MIME 选渲染器（Host 的 previewKindOfPath 与本函数同一口径）。 */
/** 文件名小写（含扩展名），用于无扩展名的常见文本文件判定。 */
function basenameOf(path: string | undefined): string {
  if (path === undefined || path === '') return ''
  return (path.split(/[\\/]/u).at(-1) ?? '').toLowerCase()
}

/** 按路径扩展名 + MIME 选渲染器（Host 的 previewKindOfPath 与本函数同一口径）。 */
export function previewRendererFor(path: string | undefined, mime?: string): MaterialPreviewRenderer {
  const ext = materialExtension(path)
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown'
  if (HTML_EXTENSIONS.has(ext)) return 'html'
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (TEXT_EXTENSIONS.has(ext)) return 'text'
  if (ext === '' && TEXT_BASENAMES.has(basenameOf(path))) return 'text'
  const type = (mime ?? '').toLowerCase()
  if (type === 'image/svg+xml') return 'image'
  if (type.startsWith('image/')) return 'image'
  if (type === 'text/markdown' || type === 'text/x-markdown') return 'markdown'
  if (type === 'text/html') return 'html'
  if (type.startsWith('text/') || TEXT_MIMES.has(type)) return 'text'
  return 'unsupported'
}

/** 打开预览前就能确定的兜底原因；返回 undefined 表示应请求 Host 预览。 */
export function previewFallbackOf(material: ReportMaterialView): MaterialPreviewFallback | undefined {
  if (material.state === 'missing') return 'missing'
  if (material.state === 'too_large') return 'too_large'
  const path = material.path ?? material.url
  if (material.previewUrl === undefined || path === undefined || path === '') return 'no_url'
  return undefined
}

/**
 * 预览请求地址：强制走页面同源路径。
 *
 * DSH Desktop 主窗口 origin 是 `dsh-app://app`，同源相对路径会经自定义协议转发到
 * Host（带 Host cookie）；Host 旧版返回的绝对 `http://127.0.0.1:PORT/...` 会绕过
 * 转发并被 CORS 拦截。新 Host 已返回相对路径；这里兼容旧 Host 并防止 regression。
 */
export function materialPreviewRequestUrl(material: ReportMaterialView): string | undefined {
  const raw = material.previewUrl
  if (raw === undefined) return undefined
  if (raw.startsWith('/')) return raw
  // data:/blob: 等测试或内联来源保持原样；http(s) 绝对地址只取其 path+query。
  return httpPathOf(raw) ?? raw
}

/** 从 http(s) 绝对 URL 取同源 path+query；相对路径原样返回。 */
function httpPathOf(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    if (url.protocol === 'http:' || url.protocol === 'https:') return `${url.pathname}${url.search}`
  } catch {
    return undefined
  }
  return undefined
}

export type HtmlOpenChannel = 'native-shell' | 'system-browser' | 'window'

export interface HtmlOpenTarget {
  /** native-shell=Tauri open_external；system-browser=dsh-app 触发 Electron shell.openExternal；window=普通浏览器新标签。 */
  channel: HtmlOpenChannel
  url: string
}

/**
 * HTML 材料的浏览器打开方案：
 * - 有原生壳桥：交给 `open_external`（只允许 loopback http）；
 * - Desktop 主窗口（dsh-app）：用绝对 http URL 触发 Electron `shell.openExternal`；
 * - 普通浏览器：同源相对路径新标签，避免把 Host 绝对地址暴露给远程页面。
 *
 * 返回 undefined = 没有可用通道（调用方显示「无法在浏览器打开」兜底）。
 */
export function htmlOpenTarget(openUrl: string | undefined, context: { protocol: string; bridgeAvailable: boolean }): HtmlOpenTarget | undefined {
  if (openUrl === undefined || openUrl === '') return undefined
  const absolute = /^https?:\/\//u.test(openUrl) ? openUrl : undefined
  const path = absolute !== undefined ? httpPathOf(absolute) : openUrl.startsWith('/') ? openUrl : undefined
  if (context.bridgeAvailable) return absolute === undefined ? undefined : { channel: 'native-shell', url: absolute }
  if (context.protocol === 'dsh-app:') return absolute === undefined ? undefined : { channel: 'system-browser', url: absolute }
  if (context.protocol === 'http:' || context.protocol === 'https:') return path === undefined ? undefined : { channel: 'window', url: path }
  return undefined
}

/** 预览下载入口：同一签名路径加 `download=1`；大文件/缺失不提供。 */
export function materialDownloadUrl(material: ReportMaterialView): string | undefined {
  const base = materialPreviewRequestUrl(material)
  if (base === undefined) return undefined
  if (material.state === 'missing' || material.state === 'too_large') return undefined
  const separator = base.includes('?') ? '&' : '?'
  return `${base}${separator}download=1`
}

/** SVG 文本转 data URL（<img> 内加载不会执行脚本/拉取外部资源）。 */
export function svgDataUrl(text: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
}

/** 预览面板的类型标签（扩展名大写；无扩展名时退回 MIME 子类型）。 */
export function previewTypeLabel(material: ReportMaterialView): string {
  const ext = materialExtension(material.path ?? material.url)
  if (ext !== '') return ext.toUpperCase()
  const mime = material.meta?.mime
  if (mime === undefined || mime === '') return ''
  return mime.split('/').at(-1)?.toUpperCase() ?? ''
}
