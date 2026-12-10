/**
 * 依赖 chip 浮层（设计 §13）：改一条入边的放行档位。
 * - 宽屏：锚定 chip 的 260px 浮层（列边界内、自动上下翻转）；
 * - 570/粗指针：全宽底部面板（遮罩 + 焦点困在面板内）。
 * 只在 commit 时写盘：放宽（done→report）二次确认；收紧/恢复默认立即生效（撤销由看板 toast 提供）。
 */
import * as React from 'react'
import { dependencyChipTitle, dependencyDotTone, dependencyStateKey, edgeWaitsNextRound } from './board'
import type { TaskDependencyEdgeView, TaskView } from './types'

type Translate = (key: string, vars?: Record<string, string | number>) => string

export interface GateChangeResult {
  ok: boolean
  message?: string
}

export interface DependencyGatePopoverProps {
  task: TaskView
  edge: TaskDependencyEdgeView
  anchor: HTMLElement
  t: Translate
  /** 写盘：mode + reset（reset=true 表示恢复默认 done 并删除显式键）。 */
  onChange: (mode: 'done' | 'report', reset: boolean) => Promise<GateChangeResult>
  onClose: () => void
  onOpenDrawer: () => void
  onToast: (message: string, undo?: () => void) => void
}

const NARROW_QUERY = '(max-width: 640px), (pointer: coarse)'
const isNarrowViewport = (): boolean => typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia(NARROW_QUERY).matches

export function DependencyGatePopover({
  task, edge, anchor, t, onChange, onClose, onOpenDrawer, onToast,
}: DependencyGatePopoverProps): React.ReactNode {
  const [selected, setSelected] = React.useState<'done' | 'report'>(edge.mode)
  const [confirming, setConfirming] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [narrow, setNarrow] = React.useState<boolean>(isNarrowViewport)
  const [layout, setLayout] = React.useState<{ top: number; left: number; width: number } | null>(null)
  const popRef = React.useRef<HTMLDivElement | null>(null)
  const okRef = React.useRef<HTMLButtonElement | null>(null)
  const cancelRef = React.useRef<HTMLButtonElement | null>(null)
  const currentRef = React.useRef<HTMLButtonElement | null>(null)
  const doneRef = React.useRef<HTMLButtonElement | null>(null)
  const reportRef = React.useRef<HTMLButtonElement | null>(null)
  const previousFocus = React.useRef<HTMLElement | null>(null)

  const currentMode: 'done' | 'report' = edge.mode
  const explicit = edge.explicit
  const count = edge.unlockableDownstream ?? 0
  const upstreamTitle = (edge.title ?? edge.taskId).trim()
  const dotTone = dependencyDotTone(edge)
  const labelOf = (mode: 'done' | 'report'): string => mode === 'report' ? t('board.gate.report') : t('board.gate.done')
  const sourceOf = explicit ? t('board.gate.sourceExplicit') : t('board.gate.sourceDefault')
  // 已开工任务的未放行边只拦下一次派发：文案明确「下一轮等待」，避免误读成当前轮被停。
  const edgeStateKey = edgeWaitsNextRound(task, edge)
    ? (edge.state === 'waiting-report' ? 'board.card.depStateNextRoundWaitingReport' : 'board.card.depStateNextRoundWaitingAccept')
    : dependencyStateKey(edge)

  React.useLayoutEffect(() => {
    previousFocus.current = anchor
    if (narrow) {
      popRef.current?.focus()
      return
    }
    const measure = (): void => {
      const el = popRef.current
      if (el === null) return
      const rect = anchor.getBoundingClientRect()
      const column = anchor.closest('.dshc-board-column') as HTMLElement | null
      const columnRect = column?.getBoundingClientRect()
      const viewportW = window.innerWidth
      const viewportH = window.innerHeight
      const width = Math.min(260, Math.max(180, (columnRect?.width ?? viewportW) - 8))
      const rightBound = (columnRect?.right ?? viewportW) - 4
      const left = Math.max(4, Math.min(rect.left, rightBound - width))
      const height = el.offsetHeight
      const below = viewportH - rect.bottom - 8
      const above = rect.top - 8
      let top = rect.bottom + 6
      if (below < height && above >= height) top = rect.top - height - 6
      else if (below < height) top = Math.max(8, Math.min(viewportH - height - 8, rect.bottom + 6))
      setLayout({ top: Math.max(8, top), left, width })
    }
    measure()
    window.setTimeout(() => currentRef.current?.focus(), 0)
    const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(measure) : 0
    window.addEventListener('resize', measure)
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame)
      window.removeEventListener('resize', measure)
    }
  }, [anchor, narrow])

  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia(NARROW_QUERY)
    const update = (): void => { setNarrow(media.matches) }
    media.addEventListener?.('change', update)
    return () => media.removeEventListener?.('change', update)
  }, [])

  const close = (): void => {
    const target = previousFocus.current
    onClose()
    // 等浮层卸载后再还焦点，避免与抽屉/看板 focus 抢。
    if (target !== null && target.isConnected) window.setTimeout(() => target.focus(), 0)
  }

  const commit = async (mode: 'done' | 'report', reset: boolean): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await onChange(mode, reset)
      if (!result.ok) {
        setError(result.message ?? t('board.gate.error'))
        setBusy(false)
        return
      }
      if (reset) {
        onToast(t('board.gate.toastReset'))
        close()
        return
      }
      if (mode === 'report') {
        onToast(t('board.gate.toastWidened', { n: count }))
        close()
        return
      }
      onToast(t('board.gate.toastTightened'), () => { void onChange('report', false) })
      close()
    } catch {
      setError(t('board.gate.error'))
      setBusy(false)
    }
  }

  const choose = (mode: 'done' | 'report'): void => {
    if (busy) return
    if (mode === currentMode) {
      close()
      return
    }
    if (mode === 'report') {
      setSelected('report')
      setConfirming(true)
      window.setTimeout(() => okRef.current?.focus(), 0)
      return
    }
    void commit('done', false)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      // 浮层挂在 BoardPage、明细的 Esc 监听在 document 上：不拦住冒泡会被明细一起关掉。
      event.preventDefault()
      event.stopPropagation()
      if (confirming) { setConfirming(false); setSelected(currentMode); currentRef.current?.focus() }
      else close()
      return
    }
    if (confirming) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const next = selected === 'done' ? 'report' : 'done'
      setSelected(next)
      window.setTimeout(() => (next === 'done' ? doneRef.current : reportRef.current)?.focus(), 0)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const target = event.target as HTMLElement
      if (target.getAttribute('role') === 'radio') {
        event.preventDefault()
        choose(selected)
      }
      return
    }
    if (event.key === 'Tab') {
      // 焦点不逃出浮层/面板。
      const focusable = Array.from(popRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])') ?? [])
      if (focusable.length === 0) return
      const first = focusable[0] as HTMLElement
      const last = focusable[focusable.length - 1] as HTMLElement
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
  }

  const overlay = (
    <>
      {narrow ? <div className="dshc-gate-sheet-overlay" onClick={close} aria-hidden /> : null}
      <div
        ref={popRef}
        className={narrow ? 'dshc-gate-sheet' : 'dshc-gate-pop'}
        role="dialog"
        tabIndex={-1}
        aria-modal={narrow ? 'true' : undefined}
        aria-label={t('board.gate.aria', { title: upstreamTitle })}
        style={narrow ? undefined : { top: layout?.top ?? 0, left: layout?.left ?? 0, width: layout?.width ?? 260, visibility: layout === null ? 'hidden' : 'visible' }}
        onKeyDown={onKeyDown}
      >
        <div className="dshc-gate-head">
          <span className="dshc-gate-title">{t('board.gate.title')}</span>
          <button type="button" className="dshc-gate-close" aria-label={t('board.gate.close')} onClick={close}>×</button>
        </div>
        <div className="dshc-gate-edge" title={t('board.gate.edgeHint', { title: upstreamTitle, id: edge.taskId })}>
          <span className="dshc-gate-dot" data-tone={dotTone} aria-hidden />
          <span className="dshc-gate-edge-title">{dependencyChipTitle(edge)}</span>
          <span className="dshc-gate-edge-state">{t(edgeStateKey)}</span>
          <span className="dshc-gate-source" data-default={explicit ? 'false' : 'true'}>{sourceOf}</span>
        </div>
        <div className="dshc-gate-current" data-mode={currentMode}>
          {t('board.gate.current', { mode: labelOf(currentMode), source: sourceOf })}
        </div>
        <div className="dshc-gate-seg" role="radiogroup" aria-label={t('board.gate.title')}>
          <button
            ref={ref => { if (ref !== null) { doneRef.current = ref; if (selected === 'done') currentRef.current = ref } }}
            type="button"
            role="radio"
            aria-checked={selected === 'done'}
            className="dshc-gate-seg-btn"
            data-selected={selected === 'done' ? 'true' : 'false'}
            tabIndex={selected === 'done' ? 0 : -1}
            onClick={() => { setSelected('done'); choose('done') }}
          >{t('board.gate.done')}</button>
          <button
            ref={ref => { if (ref !== null) { reportRef.current = ref; if (selected === 'report') currentRef.current = ref } }}
            type="button"
            role="radio"
            aria-checked={selected === 'report'}
            className="dshc-gate-seg-btn"
            data-selected={selected === 'report' ? 'true' : 'false'}
            tabIndex={selected === 'report' ? 0 : -1}
            onClick={() => { setSelected('report'); choose('report') }}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose('report') } }}
          >{t('board.gate.report')}</button>
        </div>
        <p className="dshc-gate-desc">{selected === 'report' ? t('board.gate.reportDesc') : t('board.gate.doneDesc')}</p>
        {edge.state === 'done' || edge.state === 'cancelled' ? (
          <p className="dshc-gate-note" data-tone="muted">
            {edge.state === 'done' ? t('board.gate.upstreamDone') : t('board.gate.upstreamClosed')}
          </p>
        ) : null}
        {error === null ? null : <p className="dshc-gate-error" role="alert">{error}</p>}
        {confirming ? (
          <div className="dshc-gate-confirm" role="alertdialog" aria-label={t('board.gate.confirmTitle')}>
            <div className="dshc-gate-confirm-title">{t('board.gate.confirmTitle')}</div>
            <p className="dshc-gate-confirm-body">{t('board.gate.confirmBody')}</p>
            <p className="dshc-gate-confirm-count">{t('board.gate.confirmCount', { n: count })}</p>
            <div className="dshc-gate-confirm-actions">
              <button ref={cancelRef} type="button" className="dshc-gate-btn" disabled={busy} onClick={() => { setConfirming(false); setSelected(currentMode); currentRef.current?.focus() }}>{t('board.gate.confirmCancel')}</button>
              <button ref={okRef} type="button" className="dshc-gate-btn dshc-gate-btn-primary" disabled={busy} onClick={() => { void commit('report', false) }}>{t('board.gate.confirmOk')}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="dshc-gate-links">
              {explicit ? (
                <button type="button" className="dshc-gate-link" disabled={busy} onClick={() => { void commit('done', true) }}>
                  {t('board.gate.reset')}
                </button>
              ) : <span className="dshc-gate-link" data-disabled="true">{t('board.gate.reset')}</span>}
              <button type="button" className="dshc-gate-link" onClick={() => { onOpenDrawer(); close() }}>
                {t('board.gate.openDrawer')}
              </button>
            </div>
            <p className="dshc-gate-hint">{t('board.gate.hint')}</p>
          </>
        )}
        {narrow ? <p className="dshc-gate-hint">{t('board.gate.sheetHint')}</p> : null}
      </div>
    </>
  )
  return overlay
}
