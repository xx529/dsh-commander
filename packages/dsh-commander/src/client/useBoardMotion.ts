/**
 * 看板卡片移动动效的生产实现（Client-only）。
 *
 * 一次状态变化 = 一个事务：
 *   1. 记下上一帧 rects / 列 / 顺序（`previousRef`），并处理仍在飞的 ghost；
 *   2. useLayoutEffect 在 React 改完 DOM、浏览器 paint 前测 Last；
 *   3. 跨列卡用 fixed ghost 沿二次曲线飞过去，目标槽保留占位；
 *      同列卡用 WAAPI 做 FLIP；新增/删除用进入/退场；
 *   4. ghost 落位时与真实卡同帧交换；快速连点从 ghost 当前 rect 重定向。
 *
 * 只动 transform/opacity；不改 Host、不改状态、不写持久化。
 * 纯计划函数在 `board-motion.ts`，本文件只做 DOM/WAAPI 编排。
 */
import * as React from 'react'
import {
  MOTION_EASING, MOTION_TIMING, fillDelayFor, flightArcHeight, flightDurationFor, flipDurationFor,
  isLowPerformanceDevice, planBoardMotion, resolveMotionMode,
} from './board-motion'
import type {
  MotionMode, MotionPlan, MotionRect, MotionSnapshot,
} from './board-motion'

/** 一帧 DOM 快照；element 只在本文件内部用。 */
interface LiveSnapshot extends MotionSnapshot {
  element: HTMLElement
}

interface MeasuredBoard {
  live: Map<string, LiveSnapshot>
  visibleCards: number
  boardRect: MotionRect
}

type TemporaryKind = 'flip' | 'enter' | 'lite'

interface TemporaryState {
  kind: TemporaryKind
  animation: Animation
  token: symbol
  element: HTMLElement
  sort: boolean
}

interface FlightState {
  animation: Animation
  ghost: HTMLElement
  target: HTMLElement
  token: symbol
  watchdog: number | undefined
  queuedTimer: number | undefined
}

interface ExitState {
  animation: Animation
  ghost: HTMLElement
  token: symbol
}

interface RetargetInfo {
  count: number
  at: number
}

/** 接入参数。 */
export interface BoardMotionOptions {
  /** `.dshc-board` 根节点。 */
  boardRef: React.RefObject<HTMLElement | null>
  /** 飞层节点（`position: fixed`，在根节点内、列滚动容器外）。 */
  flightLayerRef: React.RefObject<HTMLElement | null>
  /**
   * 布局签名：五列 id + 顺序。只由任务/筛选/已读顺序变化驱动；
   * hover、抽屉、输入等无关 render 不触发事务。
   */
  signature: string
  /** 抽屉打开、回收站 tab、列宽拖拽时关闭，避免 ghost 压住抽屉或和 resize 打架。 */
  enabled?: boolean
  /**
   * 布局形态切换（如卡片密度）。变化时取消在飞动画、重测当前 rects 并直接落位，
   * 不把旧形态的高度当成 FLIP 起点，避免切换后第一次任务更新从错误位置飞入。
   */
  resetKey?: string
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function rectOf(element: Element): MotionRect {
  const rect = element.getBoundingClientRect()
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

function toSnapshot(live: LiveSnapshot): MotionSnapshot {
  return { id: live.id, column: live.column, index: live.index, rect: live.rect, bodyTop: live.bodyTop }
}

function intersects(rect: MotionRect, board: MotionRect, margin: number): boolean {
  return rect.left + rect.width >= board.left - margin
    && rect.left <= board.left + board.width + margin
    && rect.top + rect.height >= board.top - margin
    && rect.top <= board.top + board.height + margin
}

/** 读当前 DOM：卡片 -> 列/顺序/rect/bodyTop，并数可见卡（含 80px 缓冲）。 */
function measureBoard(board: HTMLElement): MeasuredBoard {
  const live = new Map<string, LiveSnapshot>()
  const counts = new Map<string, number>()
  const bodyTops = new Map<Element, number>()
  const cards = board.querySelectorAll<HTMLElement>('.dshc-board-card[data-task-id]')
  for (const element of cards) {
    const id = element.dataset.taskId
    if (id === undefined) continue
    const columnElement = element.closest<HTMLElement>('.dshc-board-column')
    const column = columnElement?.dataset.column ?? 'unknown'
    const body = columnElement?.querySelector<HTMLElement>('.dshc-board-column-body')
    let bodyTop = 0
    if (body !== null && body !== undefined) {
      const cached = bodyTops.get(body)
      if (cached === undefined) {
        bodyTop = rectOf(body).top
        bodyTops.set(body, bodyTop)
      } else {
        bodyTop = cached
      }
    }
    const index = counts.get(column) ?? 0
    counts.set(column, index + 1)
    live.set(id, { id, column, index, rect: rectOf(element), bodyTop, element })
  }

  const boardRect = rectOf(board)
  let visibleCards = live.size
  if (boardRect.width > 0 && boardRect.height > 0) {
    visibleCards = 0
    for (const snapshot of live.values()) {
      if (snapshot.rect.width > 0 && snapshot.rect.height > 0 && intersects(snapshot.rect, boardRect, 80)) {
        visibleCards += 1
      }
    }
  }
  return { live, visibleCards, boardRect }
}

/** 只对可见区 +80px 缓冲内的卡做动效；视口外的卡直接落位。 */
function nearBoard(rect: MotionRect, board: MotionRect): boolean {
  if (board.width <= 0 || board.height <= 0) return true
  if (rect.width <= 0 || rect.height <= 0) return false
  return intersects(rect, board, 80)
}

function cloneGhost(
  source: HTMLElement,
  rect: MotionRect,
  layer: HTMLElement,
  className: string,
  zIndex: number,
): HTMLElement {
  const ghost = source.cloneNode(true) as HTMLElement
  ghost.classList.add(className)
  ghost.removeAttribute('data-task-id')
  ghost.removeAttribute('data-motion')
  ghost.removeAttribute('data-motion-target')
  ghost.removeAttribute('data-motion-target-queued')
  ghost.removeAttribute('data-motion-sort')
  ghost.removeAttribute('data-motion-landing')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.tabIndex = -1
  const layerRect = layer.getBoundingClientRect()
  ghost.style.position = 'fixed'
  ghost.style.left = `${rect.left - layerRect.left}px`
  ghost.style.top = `${rect.top - layerRect.top}px`
  ghost.style.width = `${rect.width}px`
  ghost.style.height = `${rect.height}px`
  ghost.style.margin = '0'
  ghost.style.transformOrigin = 'top left'
  ghost.style.pointerEvents = 'none'
  ghost.style.zIndex = String(zIndex)
  for (const child of ghost.querySelectorAll<HTMLElement>('button, a, input, select, textarea, [tabindex]')) {
    child.tabIndex = -1
  }
  layer.appendChild(ghost)
  return ghost
}

/**
 * 把 FLIP/ghost 动效挂到看板根节点上。调用一次即可；返回 void。
 *
 * 事务失败/动画不可用时静默退回最终布局，不阻塞任何看板操作。
 */
export function useBoardMotion(options: BoardMotionOptions): void {
  const { boardRef, flightLayerRef, signature, enabled = true, resetKey = '' } = options
  const previousRef = React.useRef<Map<string, LiveSnapshot> | null>(null)
  const initializedRef = React.useRef(false)
  const resetKeyRef = React.useRef(resetKey)
  const flightsRef = React.useRef(new Map<string, FlightState>())
  const temporaryRef = React.useRef(new Map<string, TemporaryState>())
  const exitsRef = React.useRef(new Set<ExitState>())
  const tokensRef = React.useRef(new Set<symbol>())
  const retargetRef = React.useRef(new Map<string, RetargetInfo>())
  const enabledRef = React.useRef(enabled)
  const flightSequenceRef = React.useRef(0)
  enabledRef.current = enabled

  const reducedRef = React.useRef(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )
  const lowPerformanceRef = React.useRef(isLowPerformanceDevice(
    typeof navigator === 'undefined' ? undefined : navigator,
  ))

  const beginMotion = (): symbol => {
    const token = Symbol('dshc-board-motion')
    tokensRef.current.add(token)
    if (boardRef.current !== null) boardRef.current.dataset.motionActive = 'true'
    return token
  }

  const endMotion = (token: symbol): void => {
    tokensRef.current.delete(token)
    if (tokensRef.current.size === 0 && boardRef.current !== null) {
      boardRef.current.dataset.motionActive = 'false'
    }
  }

  const clearTarget = (target: HTMLElement): void => {
    delete target.dataset.motionTarget
    delete target.dataset.motionTargetQueued
    target.style.pointerEvents = ''
  }

  const markTarget = (target: HTMLElement, queued: boolean): void => {
    target.dataset.motionTarget = 'true'
    target.style.pointerEvents = 'none'
    if (queued) target.dataset.motionTargetQueued = 'true'
    else delete target.dataset.motionTargetQueued
  }

  const finishFlight = (id: string, flight: FlightState): void => {
    if (flightsRef.current.get(id) !== flight) return
    if (flight.watchdog !== undefined) window.clearTimeout(flight.watchdog)
    if (flight.queuedTimer !== undefined) window.clearTimeout(flight.queuedTimer)
    flight.ghost.remove()
    clearTarget(flight.target)
    flight.target.dataset.motionLanding = 'true'
    window.setTimeout(() => { delete flight.target.dataset.motionLanding }, MOTION_TIMING.landingShadow)
    flightsRef.current.delete(id)
    endMotion(flight.token)
    const info = retargetRef.current.get(id)
    if (info !== undefined) {
      window.setTimeout(() => {
        if (retargetRef.current.get(id) === info) retargetRef.current.delete(id)
      }, 520)
    }
  }

  const suspendFlights = (): Map<string, MotionRect> => {
    const carried = new Map<string, MotionRect>()
    for (const [id, flight] of [...flightsRef.current]) {
      if (flight.watchdog !== undefined) window.clearTimeout(flight.watchdog)
      if (flight.queuedTimer !== undefined) window.clearTimeout(flight.queuedTimer)
      carried.set(id, rectOf(flight.ghost))
      flight.animation.cancel()
      flight.ghost.remove()
      clearTarget(flight.target)
      flightsRef.current.delete(id)
      endMotion(flight.token)
    }
    return carried
  }

  const cleanupTemporary = (id: string, state: TemporaryState): void => {
    if (temporaryRef.current.get(id) !== state) return
    temporaryRef.current.delete(id)
    state.element.removeAttribute('data-motion')
    state.element.removeAttribute('data-motion-sort')
    state.element.style.zIndex = ''
    state.element.style.willChange = ''
    endMotion(state.token)
  }

  const cancelTemporary = (): Map<string, MotionRect> => {
    const rects = new Map<string, MotionRect>()
    for (const [id, state] of [...temporaryRef.current]) {
      if (state.kind === 'flip' && state.element.isConnected) {
        rects.set(id, rectOf(state.element))
      }
      state.animation.cancel()
      cleanupTemporary(id, state)
    }
    return rects
  }

  const cancelExits = (): void => {
    for (const exit of [...exitsRef.current]) {
      exit.animation.cancel()
      exit.ghost.remove()
      exitsRef.current.delete(exit)
      endMotion(exit.token)
    }
  }

  const settleAll = (): void => {
    suspendFlights()
    cancelTemporary()
    cancelExits()
    retargetRef.current.clear()
    tokensRef.current.clear()
    if (boardRef.current !== null) boardRef.current.dataset.motionActive = 'false'
  }

  const startFlip = (element: HTMLElement, dx: number, dy: number, duration: number, delay: number, sort: boolean): void => {
    if (typeof element.animate !== 'function') return
    element.dataset.motion = 'true'
    if (sort) {
      element.dataset.motionSort = 'true'
      element.style.zIndex = '6'
    }
    element.style.willChange = 'transform'
    const animation = element.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      { duration, delay, easing: MOTION_EASING.flip, fill: 'both' },
    )
    const token = beginMotion()
    const state: TemporaryState = { kind: 'flip', animation, token, element, sort }
    temporaryRef.current.set(element.dataset.taskId ?? '', state)
    const cleanup = (): void => { cleanupTemporary(element.dataset.taskId ?? '', state) }
    animation.onfinish = cleanup
    animation.oncancel = cleanup
    window.setTimeout(() => {
      if (temporaryRef.current.get(element.dataset.taskId ?? '') === state && animation.playState === 'finished') {
        cleanup()
      }
    }, delay + duration + 220)
  }

  const startEnter = (element: HTMLElement, duration: number, delay: number): void => {
    if (typeof element.animate !== 'function') return
    element.dataset.motion = 'true'
    element.style.willChange = 'transform, opacity'
    const animation = element.animate(
      [
        { opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.985)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
      ],
      { duration, delay, easing: MOTION_EASING.enter, fill: 'both' },
    )
    const token = beginMotion()
    const state: TemporaryState = { kind: 'enter', animation, token, element, sort: false }
    temporaryRef.current.set(element.dataset.taskId ?? '', state)
    const cleanup = (): void => { cleanupTemporary(element.dataset.taskId ?? '', state) }
    animation.onfinish = cleanup
    animation.oncancel = cleanup
    window.setTimeout(() => {
      if (temporaryRef.current.get(element.dataset.taskId ?? '') === state && animation.playState === 'finished') {
        cleanup()
      }
    }, delay + duration + 220)
  }

  const startLiteTarget = (element: HTMLElement): void => {
    if (typeof element.animate !== 'function') return
    element.dataset.motion = 'true'
    element.style.willChange = 'transform, opacity'
    const animation = element.animate(
      [
        { opacity: 0.18, transform: 'scale(0.988)' },
        { opacity: 1, transform: 'scale(1)' },
      ],
      { duration: MOTION_TIMING.lite, easing: MOTION_EASING.enter, fill: 'both' },
    )
    const token = beginMotion()
    const state: TemporaryState = { kind: 'lite', animation, token, element, sort: false }
    temporaryRef.current.set(element.dataset.taskId ?? '', state)
    const cleanup = (): void => { cleanupTemporary(element.dataset.taskId ?? '', state) }
    animation.onfinish = cleanup
    animation.oncancel = cleanup
    window.setTimeout(() => {
      if (temporaryRef.current.get(element.dataset.taskId ?? '') === state && animation.playState === 'finished') {
        cleanup()
      }
    }, MOTION_TIMING.lite + 220)
  }

  const startExit = (source: HTMLElement, rect: MotionRect, mode: MotionMode): void => {
    const layer = flightLayerRef.current
    if (layer === null || typeof source.cloneNode !== 'function') return
    const ghost = cloneGhost(source, rect, layer, 'dshc-board-exit-card', 90 + flightSequenceRef.current)
    flightSequenceRef.current += 1
    if (typeof ghost.animate !== 'function') {
      ghost.remove()
      return
    }
    const duration = mode === 'lite' ? 100 : MOTION_TIMING.exit
    const animation = ghost.animate(
      [
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        { opacity: 0, transform: 'translate3d(0, -7px, 0) scale(0.985)' },
      ],
      { duration, easing: MOTION_EASING.exit, fill: 'both' },
    )
    const token = beginMotion()
    const exit: ExitState = { animation, ghost, token }
    exitsRef.current.add(exit)
    const cleanup = (): void => {
      if (!exitsRef.current.has(exit)) return
      exitsRef.current.delete(exit)
      ghost.remove()
      endMotion(token)
    }
    animation.onfinish = cleanup
    animation.oncancel = cleanup
    window.setTimeout(cleanup, duration + 220)
  }

  const startFlight = (
    flight: MotionPlan['flights'][number],
    previous: Map<string, LiveSnapshot>,
    measured: Map<string, LiveSnapshot>,
  ): boolean => {
    const target = measured.get(flight.id)?.element
    if (target === undefined) return false
    if (flight.distance < 1.5) {
      clearTarget(target)
      return false
    }
    const layer = flightLayerRef.current
    if (layer === null) return false
    // 用当前目标节点克隆：普通跨列显示目标状态；快速重定向时也不会显示上一跳的旧内容。
    const source = target ?? previous.get(flight.id)?.element
    if (source === undefined) return false
    const ghost = cloneGhost(source, flight.from.rect, layer, 'dshc-board-flight-card', 100 + flightSequenceRef.current)
    flightSequenceRef.current += 1
    if (typeof ghost.animate !== 'function') {
      ghost.remove()
      return false
    }
    const dx = flight.to.rect.left - flight.from.rect.left
    const dy = flight.to.rect.top - flight.from.rect.top
    const arc = flight.from.column === flight.to.column
      ? 0
      : flightArcHeight(dx, flight.from.rect.top, flight.from.bodyTop)
    const frames: Keyframe[] = []
    const steps = 16
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps
      const x = dx * t
      const y = dy * t - Math.sin(Math.PI * t) * arc
      const scale = 1 + Math.sin(Math.PI * t) * 0.035
      frames.push({ transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})` })
    }
    const animation = ghost.animate(frames, {
      duration: flight.duration,
      delay: flight.delay,
      easing: MOTION_EASING.flight,
      fill: 'both',
    })
    const token = beginMotion()
    const state: FlightState = {
      animation,
      ghost,
      target,
      token,
      watchdog: undefined,
      queuedTimer: undefined,
    }
    flightsRef.current.set(flight.id, state)
    markTarget(target, flight.delay > 0)
    if (flight.delay > 0) {
      state.queuedTimer = window.setTimeout(() => {
        delete target.dataset.motionTargetQueued
      }, flight.delay)
    }
    state.watchdog = window.setTimeout(() => {
      if (flightsRef.current.get(flight.id) !== state) return
      animation.cancel()
      finishFlight(flight.id, state)
    }, flight.delay + flight.duration + MOTION_TIMING.watchdogExtra)
    animation.onfinish = () => { finishFlight(flight.id, state) }
    const info = retargetRef.current.get(flight.id)
    const recent = info !== undefined && nowMs() - info.at < MOTION_TIMING.flight.retargetWindowMs
    retargetRef.current.set(flight.id, { count: recent ? info.count + 1 : 1, at: nowMs() })
    return true
  }

  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined') return
    if (!enabled) {
      settleAll()
      initializedRef.current = false
      previousRef.current = null
      return
    }
    const board = boardRef.current
    if (board === null) return
    if (resetKey !== resetKeyRef.current) {
      // 形态切换：旧 rect 属于另一套卡片高度，不能当 FLIP 起点。
      resetKeyRef.current = resetKey
      settleAll()
      previousRef.current = measureBoard(board).live
      initializedRef.current = true
      return
    }
    const startedAt = nowMs()

    const carried = suspendFlights()
    const flipRects = cancelTemporary()
    const measured = measureBoard(board)
    const boardRect = measured.boardRect
    const after = new Map<string, MotionSnapshot>()
    for (const [id, live] of measured.live) after.set(id, toSnapshot(live))

    if (!initializedRef.current || previousRef.current === null) {
      previousRef.current = measured.live
      initializedRef.current = true
      return
    }
    const previous = previousRef.current
    // 首屏从空数据到有数据：不播 100 张卡的进入动画，直接落位。
    if (previous.size === 0 && measured.live.size > 0) {
      previousRef.current = measured.live
      return
    }

    const before = new Map<string, MotionSnapshot>()
    for (const [id, live] of previous) {
      const rect = carried.get(id) ?? flipRects.get(id) ?? live.rect
      before.set(id, { id, column: live.column, index: live.index, rect, bodyTop: live.bodyTop })
    }

    const retargetCounts = new Map<string, number>()
    for (const id of carried.keys()) {
      const info = retargetRef.current.get(id)
      if (info !== undefined && nowMs() - info.at < MOTION_TIMING.flight.retargetWindowMs) {
        retargetCounts.set(id, info.count)
      }
    }
    const plan = planBoardMotion({ before, after, carried: new Set(carried.keys()), retargetCounts })
    const mode = resolveMotionMode({
      reducedMotion: reducedRef.current,
      lowPerformance: lowPerformanceRef.current,
      hidden: typeof document !== 'undefined' && document.hidden === true,
      visibleCards: measured.visibleCards,
    })
    board.dataset.motionMode = mode

    if (mode !== 'instant') {
      for (const id of plan.removed) {
        const live = previous.get(id)
        if (live !== undefined && nearBoard(live.rect, boardRect)) startExit(live.element, live.rect, mode)
      }
      for (const id of plan.added) {
        const live = measured.live.get(id)
        if (live === undefined || !nearBoard(live.rect, boardRect)) continue
        if (mode === 'full') startEnter(live.element, MOTION_TIMING.enter, 40)
        else startEnter(live.element, MOTION_TIMING.lite, 0)
      }
      for (const flip of plan.flips) {
        const live = measured.live.get(flip.id)
        if (live === undefined) continue
        const beforeLive = previous.get(flip.id)
        if (beforeLive !== undefined && !nearBoard(beforeLive.rect, boardRect) && !nearBoard(live.rect, boardRect)) continue
        startFlip(live.element, flip.dx, flip.dy, mode === 'lite' ? MOTION_TIMING.lite : flip.duration, flip.delay, flip.sort)
      }
      if (mode === 'full') {
        for (const flight of plan.flights) {
          if (!nearBoard(flight.from.rect, boardRect) || !nearBoard(flight.to.rect, boardRect)) continue
          startFlight(flight, previous, measured.live)
        }
      } else {
        for (const flight of plan.flights) {
          if (flight.from.column === flight.to.column) continue
          const live = measured.live.get(flight.id)
          if (live === undefined) continue
          if (!nearBoard(flight.from.rect, boardRect) || !nearBoard(flight.to.rect, boardRect)) continue
          startLiteTarget(live.element)
        }
      }
    }

    previousRef.current = measured.live
    board.dataset.motionLastMode = mode
    board.dataset.motionLastFlights = String(plan.flights.length)
    board.dataset.motionLastFlips = String(plan.flips.length)
    board.dataset.motionLastMs = (nowMs() - startedAt).toFixed(2)
  }, [signature, enabled, resetKey])

  // 滚动 / 窗口 resize / 列宽变化：不硬接动画，先落位再刷新 rects。
  React.useEffect(() => {
    if (typeof window === 'undefined' || !enabled) return undefined
    const board = boardRef.current
    if (board === null) return undefined
    let frame = 0
    let lastRun = 0
    const schedule = (): void => {
      if (frame !== 0) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (!enabledRef.current) return
        const at = nowMs()
        if (at - lastRun < 32) return
        lastRun = at
        settleAll()
        previousRef.current = measureBoard(board).live
        initializedRef.current = true
      })
    }
    const scrollTargets: EventTarget[] = [
      board,
      ...board.querySelectorAll('.dshc-board-columns, .dshc-board-column-body'),
    ]
    for (const target of scrollTargets) target.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    if (observer !== null) {
      observer.observe(board)
      board.querySelectorAll('.dshc-board-column-body').forEach(element => observer.observe(element))
    }
    return () => {
      for (const target of scrollTargets) target.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
      if (frame !== 0) window.cancelAnimationFrame(frame)
    }
  }, [enabled])

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (event: MediaQueryListEvent): void => {
      reducedRef.current = event.matches
      if (event.matches) settleAll()
    }
    query.addEventListener?.('change', onChange)
    return () => { query.removeEventListener?.('change', onChange) }
  }, [])

  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onVisibility = (): void => {
      if (document.hidden) settleAll()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { document.removeEventListener('visibilitychange', onVisibility) }
  }, [])

  React.useEffect(() => () => {
    settleAll()
  }, [])
}
