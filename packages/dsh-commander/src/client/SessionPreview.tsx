/**
 * 任务卡「预览会话」弹层。
 *
 * 渲染路径刻意不自己画消息：弹层只提供 Dialog 外壳与会话作用域，正文交给
 * DSH 官方 `conversation.content` Factory（其内部仍是 `conversation.session`
 * → `conversation.view` → Chat），因此消息气泡、工具卡、折叠态、图片/文件卡与
 * 滚动行为都与正常会话同一套组件。这里额外做三件外壳事：
 *  - 用 `SessionProvider` 绑定目标会话的只读 SessionReference；
 *  - 在 `conversation.composer` 链上为预览目标选举一个只读提示，隐藏可输入的
 *    官方 composer（默认「只读预览」）；
 *  - 官方首屏历史打开迟迟不完成时，先用现有只读 `/commander/session-transcript`
 *    把最近消息渲染出来（完整视图仍会在就绪后自动接管），并提供重试/打开会话，
 *    避免只剩 loading +「深度求索中」的空白。
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { markdownLabels } from './markdown'
import { CommanderMarkdown } from './commander-markdown'
import { STYLES } from './styles'
import type { SessionPreviewController, SessionPreviewState } from './session-preview'
import type { SessionReferenceLike } from './types'

type Translate = (key: string) => string

/** 官方首屏打开超过该时长才显示 fallback，避免正常快速加载时闪烁。 */
const FALLBACK_AFTER_MS = 600
/** 最近消息 fallback 最多显示的消息条数（Host 路由也截断）。 */
const FALLBACK_LIMIT = 40

interface TranscriptImage {
  attachmentId?: string
  mediaType?: string
  name?: string
  url?: string
}

interface TranscriptMessage {
  role: 'user' | 'assistant'
  text: string
  at?: number
  images?: TranscriptImage[]
}

/** 弹层可拿到的官方渲染入口（由 Slot 运行时注入）。 */
interface SessionPreviewOverlayProps {
  preview: SessionPreviewController
  t: Translate
  renderSlot?: (name: string, owner: Record<string, unknown>, options?: Record<string, unknown>) => ReactNode
  SessionProvider?: (props: { session: SessionReferenceLike; children?: ReactNode }) => ReactNode
}

/** 会话内容 Factory 的 `views` 局部槽：固定到 Chat，不显示视图切换/漫画式外壳。 */
function PreviewChatView({ renderSlot }: {
  renderSlot: (name: string, owner: Record<string, unknown>) => ReactNode
}): ReactNode {
  return <>{renderSlot('conversation.session', { view: 'chat' })}</>
}

/** `commander.preview.body` 收到的 owner 回调（由 overlay 传入）。 */
interface PreviewBodyOwnerProps {
  onRetry?: () => void
  onOpen?: () => void
  attempt?: number
}

/** 弹层正文：官方 Factory 的宿主，固定 embedded/active，避免出现新建会话 Hero。 */
export function SessionPreviewBody({
  renderFactorySlot, sessionId, t, useSession, onRetry, onOpen, attempt,
}: PreviewBodyOwnerProps & {
  renderFactorySlot?: (
    name: string,
    owner: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => ReactNode
  sessionId?: string
  t?: Translate
  useSession?: <S>(selector: (session: { openState?: string; running?: boolean }) => S) => S
}): ReactNode {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const openState = useSession === undefined ? undefined : useSession(session => session.openState)
  const running = useSession === undefined ? false : useSession(session => session.running === true)
  const [showFallback, setShowFallback] = useState(false)
  const [fallbackPhase, setFallbackPhase] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [messages, setMessages] = useState<TranscriptMessage[]>([])
  const [fallbackAttempt, setFallbackAttempt] = useState(0)
  const fallbackBodyRef = useRef<HTMLDivElement | null>(null)

  // 官方首屏历史未完成（loading/cold/无状态）超过阈值才启用 fallback；open/error 时让官方视图接管。
  useEffect(() => {
    if (openState === 'open' || openState === 'error') {
      setShowFallback(false)
      return undefined
    }
    const timer = window.setTimeout(() => { setShowFallback(true) }, FALLBACK_AFTER_MS)
    return () => { window.clearTimeout(timer) }
  }, [openState, sessionId, attempt])

  // 重试由 overlay 更新 attempt：重新拉一次最近消息，同时官方视图由 controller.reload() 重启。
  useEffect(() => {
    if (attempt === undefined) return
    setMessages([])
    setFallbackPhase('idle')
    setFallbackAttempt(value => value + 1)
  }, [attempt])

  useEffect(() => {
    if (!showFallback || sessionId === undefined || sessionId === '') return undefined
    let cancelled = false
    const abort = new AbortController()
    setFallbackPhase('loading')
    const timeout = window.setTimeout(() => { abort.abort() }, 4000)
    void fetch(`/commander/session-transcript?sessionId=${encodeURIComponent(sessionId)}&limit=${String(FALLBACK_LIMIT)}`, { signal: abort.signal })
      .then(response => {
        if (!response.ok) throw new Error(`transcript http ${String(response.status)}`)
        return response.json() as Promise<{ messages?: TranscriptMessage[] }>
      })
      .then(data => {
        if (cancelled) return
        setMessages(Array.isArray(data?.messages) ? data.messages.slice(-FALLBACK_LIMIT) : [])
        setFallbackPhase('ready')
      })
      .catch(() => { if (!cancelled) setFallbackPhase('error') })
      .finally(() => { window.clearTimeout(timeout) })
    return () => { cancelled = true; window.clearTimeout(timeout); abort.abort() }
  }, [showFallback, sessionId, fallbackAttempt])

  // fallback 与官方视图都从最新消息开始。
  useEffect(() => {
    if (!showFallback) return undefined
    const body = fallbackBodyRef.current
    if (body !== null) body.scrollTop = body.scrollHeight
    const timer = window.setTimeout(() => {
      const node = fallbackBodyRef.current
      if (node !== null) node.scrollTop = node.scrollHeight
    }, 80)
    return () => { window.clearTimeout(timer) }
  }, [showFallback, messages.length, fallbackPhase])

  useEffect(() => {
    const root = rootRef.current
    if (root === null) return undefined
    let cancelled = false
    const toBottom = (): void => {
      if (cancelled) return
      const scroller = root.querySelector<HTMLElement>('[data-conversation-scroll]')
      if (scroller !== null) scroller.scrollTop = scroller.scrollHeight
    }
    const frame = window.requestAnimationFrame(toBottom)
    const timer = window.setTimeout(toBottom, 400)
    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [sessionId])

  if (typeof renderFactorySlot !== 'function') {
    return <div className="dshc-preview-error" role="alert">{t?.('board.preview.unavailable') ?? ''}</div>
  }
  const label = t ?? ((key: string) => key)
  const showFallbackOverlay = showFallback && openState !== 'open' && openState !== 'error'
  return (
    <div ref={rootRef} className="dshc-preview-chat" data-session-preview-chat="">
      {renderFactorySlot(
        'conversation.content',
        { variant: 'embedded', phase: 'active', hero: false },
        { slots: { views: PreviewChatView } },
      )}
      {showFallbackOverlay ? (
        <div className="dshc-preview-fallback" data-session-preview-fallback="">
          <div className="dshc-preview-fallback-head">
            <span className="dshc-preview-fallback-title">{label('board.preview.fallbackTitle')}</span>
            <span className="dshc-preview-fallback-note">
              {fallbackPhase === 'loading' || fallbackPhase === 'idle'
                ? label('board.preview.fallbackLoading')
                : label('board.preview.fallbackNote')}
            </span>
          </div>
          <div ref={fallbackBodyRef} className="dshc-preview-fallback-body" data-fallback-phase={fallbackPhase}>
            {fallbackPhase === 'error' ? (
              <div className="dshc-preview-fallback-empty" role="alert">{label('board.preview.fallbackFailed')}</div>
            ) : null}
            {fallbackPhase === 'ready' && messages.length === 0 ? (
              <div className="dshc-preview-fallback-empty">{label('board.preview.transcriptEmpty')}</div>
            ) : null}
            {messages.map((message, index) => (
              <div key={`${String(index)}-${message.role}`} className="dshc-preview-fallback-row" data-role={message.role}>
                {message.images !== undefined && message.images.length > 0 ? (
                  <div className="dshc-preview-fallback-images">
                    {message.images.flatMap((image, imageIndex) => image.url === undefined ? [] : [
                      <img key={`${String(imageIndex)}-${image.attachmentId ?? image.url}`} src={image.url}
                        alt={image.name ?? ''} loading="lazy" />,
                    ])}
                  </div>
                ) : null}
                {message.text === '' ? null : message.role === 'assistant'
                  ? <div className="dshc-preview-fallback-assistant"><CommanderMarkdown text={message.text} labels={markdownLabels(label)} t={label} /></div>
                  : <div className="dshc-preview-fallback-user">{message.text}</div>}
              </div>
            ))}
            {running ? <div className="dshc-preview-fallback-running">{label('board.preview.running')}</div> : null}
          </div>
          {onRetry !== undefined || onOpen !== undefined ? (
            <div className="dshc-preview-fallback-actions">
              {onRetry === undefined ? null : <button type="button" onClick={onRetry}>{label('board.preview.retry')}</button>}
              {onOpen === undefined ? null : <button type="button" onClick={onOpen}>{label('board.preview.open')}</button>}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * `conversation.composer` 链的只读选举结果。官方 composer 的 fallback 会被
 * 链的 overlay 语义隐藏，因此预览里不会出现可输入框；它只在预览目标命中时
 * 挂载，普通会话/主视图完全不受影响。
 */
export function SessionPreviewReadOnlyComposer({ t }: { t?: Translate }): ReactNode {
  return (
    <div className="dshc-preview-readonly" data-session-preview-readonly="" role="note">
      {t?.('board.preview.readonly') ?? ''}
    </div>
  )
}

/**
 * 预览弹层本体。关闭动作统一走 controller.close()：Esc/遮罩/右上角由官方
 * Modal 负责，footer 另给一个明确「关闭」与「重试」。
 */
export function SessionPreviewOverlay({
  preview, t, renderSlot, SessionProvider,
}: SessionPreviewOverlayProps): ReactNode {
  const state = useSyncExternalStore(preview.subscribe, preview.getSnapshot, preview.getSnapshot)
  if (!state.open) return null
  const Provider = SessionProvider
  const title = t('board.preview.title')
  const description = descriptionOf(state)
  const notice = state.timedOut
    ? t('board.preview.timeout')
    : state.phase === 'failed' && state.reference !== undefined
      ? (state.failure ?? t('board.preview.loadFailed'))
      : state.slow
        ? t('board.preview.slow')
        : undefined
  const body = state.reference === undefined
    ? (
      <div className={state.error === undefined ? 'dshc-preview-loading' : 'dshc-preview-error'}
        role={state.error === undefined ? 'status' : 'alert'}>
        {state.error ?? t('board.preview.loading')}
      </div>
    )
    : Provider === undefined || renderSlot === undefined
      ? <div className="dshc-preview-error" role="alert">{t('board.preview.unavailable')}</div>
      : (
        <Provider session={state.reference}>
          <div className="dshc-preview-body" data-session-preview-body="">
            {renderSlot('commander.preview.body', {
              onRetry: () => { preview.reload() },
              onOpen: () => { preview.jump() },
              attempt: state.attempt,
            })}
          </div>
        </Provider>
      )
  return (
    <>
      <style>{STYLES}</style>
      <Modal
        open
        onClose={preview.close}
        closeLabel={t('board.preview.close')}
        title={title}
        {...(description === undefined ? {} : { description })}
        className="dshc-preview-dialog"
        footer={(
          <>
            <Button variant="ghost" data-action="preview-retry" onClick={() => { preview.reload() }}>
              {t('board.preview.retry')}
            </Button>
            <Button variant="outline" data-action="preview-close" onClick={preview.close}>
              {t('board.preview.close')}
            </Button>
            <Button variant="primary" autoFocus data-action="preview-open" onClick={preview.jump}>
              {t('board.preview.open')}
            </Button>
          </>
        )}
      >
        <div className="dshc-preview-shell" data-session-preview-shell="">
          {notice === undefined ? null : <div className="dshc-preview-banner" role="status">{notice}</div>}
          {body}
        </div>
      </Modal>
    </>
  )
}

/** 任务 + 会话标题合成 Modal 描述；两边都空时省略。 */
function descriptionOf(state: Extract<SessionPreviewState, { open: true }>): string | undefined {
  const parts = [state.subtitle, state.title].filter(part => part !== '')
  return parts.length === 0 ? undefined : parts.join(' · ')
}
