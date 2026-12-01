// 壳内消息图片：与 DSH 主窗口 MarkdownText 的图片行为对齐——
// 直接 http(s)/data 图原样加载；本地路径/相对路径经 Host 换签名 URL；失败显示占位；
// 点击打开灯箱（Escape / 点遮罩关闭）。壳页没有 DSH 模块表，所以这里是窗口页的最小实现。
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'

const DIRECT_SRC = /^(?:https?:\/\/|data:image\/|blob:)/i
const SIGNED_SRC = /^\/commander\/session-(?:image|attachment)\?/i

/** 只允许主窗口同款来源：http(s)、data:image、blob、Host 签名 URL。 */
export function isDirectImageSrc(src: string): boolean {
  const text = src.trim()
  return DIRECT_SRC.test(text) || SIGNED_SRC.test(text)
}

/** 裸文本里的本地图片路径（绝对路径只认常见根，避免把 URL path 误当本地文件）。 */
export function isLocalImagePath(value: string): boolean {
  const text = value.trim().replace(/^[([{'"`]+/u, '').replace(/[)\]}>.,;:!?，。；：！？）】」』]+$/u, '')
  if (text.length === 0 || isDirectImageSrc(text)) return false
  if (!/\.(?:png|jpe?g|webp|gif)(?:[?#].*)?$/i.test(text)) return false
  return /^(?:file:\/\/|\/(?:Users|home|tmp|var|private|Volumes)\/|\.{1,2}\/|[A-Za-z]:[\\/])/i.test(text)
}

interface ResolveEntry {
  url?: string
  failed?: boolean
}

const resolveCache = new Map<string, ResolveEntry>()
const inflight = new Map<string, Promise<string | null>>()

/** 本地路径 → Host 签名 URL（同步缓存 + 并发去重）；失败返回 null。 */
async function requestImageUrl(sessionId: string, path: string): Promise<string | null> {
  const key = `${sessionId}\u0000${path}`
  const cached = resolveCache.get(key)
  if (cached !== undefined) return cached.url ?? null
  const pending = inflight.get(key)
  if (pending !== undefined) return pending
  const task = fetch('/commander/image-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, path }),
  })
    .then(async (response) => {
      if (!response.ok) return null
      const data = (await response.json()) as { url?: unknown } | null
      return typeof data?.url === 'string' ? data.url : null
    })
    .then((url) => {
      resolveCache.set(key, url === null ? { failed: true } : { url })
      return url
    })
    .catch(() => {
      resolveCache.set(key, { failed: true })
      return null
    })
    .finally(() => {
      inflight.delete(key)
    })
  inflight.set(key, task)
  return task
}

type ImageState =
  | { kind: 'loading' }
  | { kind: 'ready'; src: string }
  | { kind: 'failed' }

/** 解析一张消息图片的最终 src；本地路径在 sessionId 缺失时直接失败。 */
function useImageSrc(rawSrc: string, sessionId: string): ImageState {
  const direct = isDirectImageSrc(rawSrc)
  const [state, setState] = useState<ImageState>(() =>
    direct ? { kind: 'ready', src: rawSrc } : { kind: 'loading' })

  useEffect(() => {
    if (direct) {
      setState({ kind: 'ready', src: rawSrc })
      return
    }
    if (sessionId.trim() === '' || rawSrc.trim() === '') {
      setState({ kind: 'failed' })
      return
    }
    let live = true
    setState({ kind: 'loading' })
    void requestImageUrl(sessionId, rawSrc).then((url) => {
      if (!live) return
      setState(url === null ? { kind: 'failed' } : { kind: 'ready', src: url })
    })
    return () => {
      live = false
    }
  }, [direct, rawSrc, sessionId])

  return state
}

export interface WindowImageProps {
  /** markdown/消息里的原始 URL 或本地路径。 */
  src: string
  alt?: string
  /** 相对路径按这个会话的 cwd 解析；消息窗口传当前会话 id。 */
  sessionId?: string
  variant?: 'inline' | 'gallery'
}

/** 一张消息图片：加载态 → 图片（点击灯箱）或失败占位；单图失败不影响同消息其它内容。 */
export function WindowImage({ src, alt, sessionId = '', variant = 'inline' }: WindowImageProps): ReactNode {
  const state = useImageSrc(src, sessionId)
  const [broken, setBroken] = useState(false)
  const [open, setOpen] = useState(false)
  const label = alt !== undefined && alt.trim() !== '' ? alt : src

  useEffect(() => {
    setBroken(false)
  }, [src])

  const close = useCallback(() => setOpen(false), [])

  if (state.kind === 'failed' || broken) {
    return (
      <span className="dshcn-image-fail" data-variant={variant} title={src}>
        <span className="dshcn-image-fail-alt">{label}</span>
        <span className="dshcn-image-fail-label">图片加载失败</span>
      </span>
    )
  }

  if (state.kind === 'loading') {
    return (
      <span className="dshcn-image-loading" data-variant={variant} role="status" aria-label="图片加载中">
        <span className="dshcn-image-spinner" aria-hidden="true" />
        <span>图片加载中…</span>
      </span>
    )
  }

  return (
    <>
      <button
        type="button"
        className="dshcn-image"
        data-variant={variant}
        title={label}
        aria-label={`查看大图：${label}`}
        onClick={() => setOpen(true)}
      >
        <img
          src={state.src}
          alt={label}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      </button>
      {open ? <WindowImageLightbox src={state.src} alt={label} onClose={close} /> : null}
    </>
  )
}

/** 会话附件图片画廊：Host 已给签名 URL，只负责缩略图、失败占位与灯箱。 */
export function WindowImageGallery({ images }: { images: readonly { url: string; name?: string }[] }): ReactNode {
  if (images.length === 0) return null
  return (
    <div className="dshcn-msg-images">
      {images.map((image, index) => (
        <WindowImage key={`${image.url}:${index}`} src={image.url} alt={image.name ?? `图片 ${index + 1}`} variant="gallery" />
      ))}
    </div>
  )
}

/** 灯箱：与主窗口一致，遮罩/关闭按钮/Escape 关闭，图片本身不关闭。 */
export function WindowImageLightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }): ReactNode {
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const overlay = (
    <div className="dshcn-image-lightbox" role="dialog" aria-modal="true" aria-label={`图片预览：${alt}`} onClick={onClose}>
      <div className="dshcn-image-lightbox-stage" onClick={(event) => event.stopPropagation()}>
        <img src={src} alt={alt} referrerPolicy="no-referrer" />
      </div>
      <button
        ref={closeRef}
        type="button"
        className="dshcn-image-lightbox-close"
        aria-label="关闭图片预览"
        onClick={onClose}
      >
        ×
      </button>
    </div>
  )

  if (typeof document === 'undefined') return overlay
  return createPortal(overlay, document.body)
}
