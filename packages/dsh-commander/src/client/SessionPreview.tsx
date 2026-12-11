/**
 * 任务卡「预览会话」弹层。
 *
 * 渲染路径刻意不自己画消息：弹层只提供 Dialog 外壳与会话作用域，正文交给
 * DSH 官方 `conversation.content` Factory（其内部仍是 `conversation.session`
 * → `conversation.view` → Chat），因此消息气泡、工具卡、折叠态、图片/文件卡与
 * 滚动行为都与正常会话同一套组件。这里只额外做两件外壳事：
 *  - 用 `SessionProvider` 绑定目标会话的只读 SessionReference；
 *  - 在 `conversation.composer` 链上为预览目标选举一个只读提示，隐藏可输入
 *    的官方 composer（默认「只读预览」）。
 */
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { STYLES } from './styles'
import type { SessionPreviewController, SessionPreviewState } from './session-preview'
import type { SessionReferenceLike } from './types'

type Translate = (key: string) => string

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

/** 弹层正文：官方 Factory 的宿主，固定 embedded/active，避免出现新建会话 Hero。 */
export function SessionPreviewBody({
  renderFactorySlot, sessionId, t,
}: {
  renderFactorySlot?: (
    name: string,
    owner: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => ReactNode
  sessionId?: string
  t?: Translate
}): ReactNode {
  const rootRef = useRef<HTMLDivElement | null>(null)

  // 默认「不记忆上次滚动位置」：ChatView 自己的 chatScroll 是按 session 共享的，
  // 若该会话刚在主视图滚动过，挂载时可能恢复旧位置。这里在首帧与首屏加载后
  // 各滚到最新一条；后续新消息仍由 ChatView 的 follow-tail 接管。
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
  return (
    <div ref={rootRef} className="dshc-preview-chat" data-session-preview-chat="">
      {renderFactorySlot(
        'conversation.content',
        { variant: 'embedded', phase: 'active', hero: false },
        { slots: { views: PreviewChatView } },
      )}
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
 * Modal 负责，footer 另给一个明确「关闭」。
 */
export function SessionPreviewOverlay({
  preview, t, renderSlot, SessionProvider,
}: SessionPreviewOverlayProps): ReactNode {
  const state = useSyncExternalStore(preview.subscribe, preview.getSnapshot, preview.getSnapshot)
  if (!state.open) return null
  const Provider = SessionProvider
  const title = t('board.preview.title')
  const description = descriptionOf(state)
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
            {renderSlot('commander.preview.body', {})}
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
            <Button variant="outline" data-action="preview-close" onClick={preview.close}>
              {t('board.preview.close')}
            </Button>
            <Button variant="primary" autoFocus data-action="preview-open" onClick={preview.jump}>
              {t('board.preview.open')}
            </Button>
          </>
        )}
      >
        <div className="dshc-preview-shell" data-session-preview-shell="">{body}</div>
      </Modal>
    </>
  )
}

/** 任务 + 会话标题合成 Modal 描述；两边都空时省略。 */
function descriptionOf(state: Extract<SessionPreviewState, { open: true }>): string | undefined {
  const parts = [state.subtitle, state.title].filter(part => part !== '')
  return parts.length === 0 ? undefined : parts.join(' · ')
}
