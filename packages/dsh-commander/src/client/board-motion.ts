/**
 * 看板卡片移动动效：纯逻辑（无 React / DOM 依赖）。
 *
 * 这里只回答「一次布局变化应该产生哪些飞行、哪些 FLIP、各自多长、谁先动」。
 * DOM 测量、ghost 克隆、WAAPI 播放和中断在 `useBoardMotion.ts`；
 * 拆开是为了让 `tests/client/board-motion.test.ts` 不依赖 react/jsdom。
 *
 * 参数与 `prototype/board-motion` 的默认值一致：
 * 跨列 190–250ms、列内 160–240ms、进入 180ms、删除 150ms、
 * 飞行 cubic-bezier(0.65,0,0.35,1)、FLIP cubic-bezier(0.2,0,0.2,1)。
 */

/** 动效三档：完整 / 精简（无飞行）/ 即时。 */
export type MotionMode = 'full' | 'lite' | 'instant'

/** 视口坐标矩形（只取动效需要的四个字段）。 */
export interface MotionRect {
  left: number
  top: number
  width: number
  height: number
}

/** 事务开始/结束时的单卡快照。 */
export interface MotionSnapshot {
  id: string
  /** 五列之一：proposed/running/blocked/review/done。 */
  column: string
  /** 同列内顺序（0 开始）。 */
  index: number
  rect: MotionRect
  /** 所属列 body 的顶边，用于判断是否首行（首行不向上拱弧，避免压列头）。 */
  bodyTop: number
}

/** 一张卡的跨列飞行计划。 */
export interface MotionFlightPlan {
  id: string
  from: MotionSnapshot
  to: MotionSnapshot
  /** 起飞延迟（批量分波 / 补位锚点用）。 */
  delay: number
  duration: number
  /** 起终点中心距离（px）。 */
  distance: number
  /** 是否是从上一次飞行中断后的重定向。 */
  retarget: boolean
}

/** 一张卡的列内位移计划。 */
export interface MotionFlipPlan {
  id: string
  dx: number
  dy: number
  delay: number
  duration: number
  /** 是否是「被操作的那张卡」，播放时抬到 z-index: 6。 */
  sort: boolean
}

/** 一次事务的完整计划。 */
export interface MotionPlan {
  flights: MotionFlightPlan[]
  flips: MotionFlipPlan[]
  added: string[]
  removed: string[]
  /** 批量事务：飞行分波、进入/退场走更短的节奏。 */
  batch: boolean
  /** 列内排序的主动卡；null 表示只是补位/挤压，不抬升某一张。 */
  sortingId: string | null
}

/** 补位锚点：源列的「被移走位置」/目标列的「插入位置」。 */
export interface MotionAnchors {
  out: readonly { index: number; delay: number }[]
  in: readonly { index: number; delay: number }[]
}

/** 原型 -> 生产的参数表，全部集中在这里，测试直接锁值。 */
export const MOTION_TIMING = {
  flight: {
    tiny: 190,
    adjacent: 210,
    medium: 230,
    far: 250,
    batch: 200,
    minRetarget: 140,
    retargetStep: 18,
    retargetBase: 200,
    retargetWindowMs: 700,
  },
  flip: {
    tiny: 160,
    short: 190,
    medium: 210,
    far: 240,
    batch: 200,
  },
  enter: 180,
  exit: 150,
  lite: 120,
  landingShadow: 170,
  watchdogExtra: 480,
  waveSize: 6,
  waveGapMs: 220,
  fillStepMs: 16,
  targetStepMs: 6,
  fillCapMs: 140,
  arcMax: 48,
  arcBase: 12,
  arcFactor: 0.04,
  firstRowThresholdPx: 16,
  liteCardLimit: 80,
} as const

/** 飞行/FLIP/进入/退场的缓动（与原型一致）。 */
export const MOTION_EASING = {
  flight: 'cubic-bezier(0.65, 0, 0.35, 1)',
  flip: 'cubic-bezier(0.2, 0, 0.2, 1)',
  enter: 'cubic-bezier(0.16, 1, 0.3, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
} as const

/** 降级输入；全部显式传入，便于单测覆盖每个分支。 */
export interface MotionModeInput {
  reducedMotion: boolean
  lowPerformance: boolean
  hidden: boolean
  visibleCards: number
}

/**
 * 选择本次事务的动效档位。
 *
 * 优先级：reduced-motion > 低性能/后台/可见卡 >80 > 完整。
 * 可见卡 >80 只影响本次事务，不永久改用户设置。
 */
export function resolveMotionMode(input: MotionModeInput): MotionMode {
  if (input.reducedMotion) return 'instant'
  if (input.lowPerformance || input.hidden) return 'lite'
  if (input.visibleCards > MOTION_TIMING.liteCardLimit) return 'lite'
  return 'full'
}

/** 设备启发式：<=4 核或 <=4GB 内存视为低性能（只作为默认值，用户可切档）。 */
export function isLowPerformanceDevice(
  nav: { hardwareConcurrency?: number; deviceMemory?: number } | undefined,
): boolean {
  if (nav === undefined) return false
  const cores = nav.hardwareConcurrency
  const memory = nav.deviceMemory
  return (typeof cores === 'number' && cores > 0 && cores <= 4)
    || (typeof memory === 'number' && memory > 0 && memory <= 4)
}

/** 重定向越连越短：140ms 下限。 */
export function retargetDurationFor(base: number, retargetCount: number): number {
  if (retargetCount <= 0) return base
  return Math.min(base, Math.max(
    MOTION_TIMING.flight.minRetarget,
    MOTION_TIMING.flight.retargetBase - retargetCount * MOTION_TIMING.flight.retargetStep,
  ))
}

/** 跨列飞行时长：按距离分档；批量 >8 张缩短到 200ms。 */
export function flightDurationFor(distance: number, flightCount: number, retargetCount = 0): number {
  let duration: number
  if (distance < 40) duration = MOTION_TIMING.flight.tiny
  else if (distance < 320) duration = MOTION_TIMING.flight.adjacent
  else if (distance < 640) duration = MOTION_TIMING.flight.medium
  else duration = MOTION_TIMING.flight.far
  if (flightCount > 8) duration = Math.min(duration, MOTION_TIMING.flight.batch)
  return retargetDurationFor(duration, retargetCount)
}

/** 列内 FLIP 时长：按位移距离分档；批量略短。 */
export function flipDurationFor(dx: number, dy: number, batch: boolean): number {
  const distance = Math.hypot(dx, dy)
  let duration: number
  if (distance < 24) duration = MOTION_TIMING.flip.tiny
  else if (distance < 160) duration = MOTION_TIMING.flip.short
  else if (distance < 400) duration = MOTION_TIMING.flip.medium
  else duration = MOTION_TIMING.flip.far
  if (batch) duration = Math.min(duration, MOTION_TIMING.flip.batch)
  return duration
}

/**
 * 飞行弧高。首行卡片不向上拱弧，否则弧线会压住泳道标题；
 * 第二行及以下保留 12–48px。
 */
export function flightArcHeight(horizontalDistance: number, startTop: number, bodyTop: number): number {
  if (startTop - bodyTop < MOTION_TIMING.firstRowThresholdPx) return 0
  return Math.min(
    MOTION_TIMING.arcMax,
    MOTION_TIMING.arcBase + Math.abs(horizontalDistance) * MOTION_TIMING.arcFactor,
  )
}

/**
 * 源列补位 / 目标列挤压的延迟。
 *
 * - 源列：离空位越近越先动，`(距离-1) * 16ms`，夹到 140ms；
 * - 目标列：第一张 +6ms，之后每行 +16ms；
 * - 含起飞延迟（批量分波/重定向），保证补位不早于卡离开。
 */
export function fillDelayFor(
  beforeIndex: number,
  afterIndex: number,
  group: MotionAnchors | undefined,
): number {
  if (group === undefined) return 0
  let best = Number.POSITIVE_INFINITY
  if (afterIndex < beforeIndex) {
    for (const anchor of group.out) {
      const distance = beforeIndex - anchor.index
      if (distance > 0 && distance < best) best = distance
    }
    if (best !== Number.POSITIVE_INFINITY) {
      return Math.min(
        MOTION_TIMING.fillCapMs,
        (best - 1) * MOTION_TIMING.fillStepMs + minAnchorDelay(group.out),
      )
    }
  } else if (afterIndex > beforeIndex) {
    for (const anchor of group.in) {
      const distance = afterIndex - anchor.index
      if (distance > 0 && distance < best) best = distance
    }
    if (best !== Number.POSITIVE_INFINITY) {
      return Math.min(
        MOTION_TIMING.fillCapMs,
        (best - 1) * MOTION_TIMING.fillStepMs + MOTION_TIMING.targetStepMs + minAnchorDelay(group.in),
      )
    }
  }
  return 0
}

function minAnchorDelay(list: readonly { delay: number }[]): number {
  return list.length === 0 ? 0 : Math.min(...list.map(item => item.delay))
}

function addAnchor(
  anchors: Map<string, { out: { index: number; delay: number }[]; in: { index: number; delay: number }[] }>,
  column: string,
  side: 'out' | 'in',
  item: { index: number; delay: number },
): void {
  let group = anchors.get(column)
  if (group === undefined) {
    group = { out: [], in: [] }
    anchors.set(column, group)
  }
  group[side].push(item)
}

/** `planBoardMotion` 的输入。 */
export interface MotionPlanInput {
  before: ReadonlyMap<string, MotionSnapshot>
  after: ReadonlyMap<string, MotionSnapshot>
  /** 上一次事务里仍在飞行的卡（ghost 当前 rect 应已写进 before）。 */
  carried: ReadonlySet<string>
  /** id -> 700ms 内的重定向次数。 */
  retargetCounts?: ReadonlyMap<string, number>
  /** 批量分波参数；缺省用 MOTION_TIMING。 */
  waveSize?: number
  waveGapMs?: number
}

/**
 * 一次事务的纯计划函数。
 *
 * 不读 DOM；只根据 before/after 快照产出飞行、FLIP、进入、退场。
 * 跨列卡只进 flights，不进 flips；仍在飞的卡即使列/序没变也会重新计划
 * （从 carried rect 续飞到最终槽位，这是 latest-wins 的核心）。
 */
export function planBoardMotion(input: MotionPlanInput): MotionPlan {
  const waveSize = input.waveSize ?? MOTION_TIMING.waveSize
  const waveGapMs = input.waveGapMs ?? MOTION_TIMING.waveGapMs
  const added = [...input.after.keys()].filter(id => !input.before.has(id))
  const removed = [...input.before.keys()].filter(id => !input.after.has(id))

  const seeds: {
    id: string
    from: MotionSnapshot
    to: MotionSnapshot
    distance: number
    retarget: boolean
  }[] = []
  for (const [id, from] of input.before) {
    const to = input.after.get(id)
    if (to === undefined) continue
    const moved = to.column !== from.column
    const carried = input.carried.has(id)
    if (!moved && !carried) continue
    seeds.push({
      id,
      from,
      to,
      distance: Math.hypot(to.rect.left - from.rect.left, to.rect.top - from.rect.top),
      retarget: carried,
    })
  }

  // 批量分波按屏幕上的起飞位置排序，避免同一列的卡在视觉上「一起弹」。
  seeds.sort((left, right) => (
    (left.from.rect.left + left.from.rect.top) - (right.from.rect.left + right.from.rect.top)
  ))
  const batch = seeds.length > 2
  const flights: MotionFlightPlan[] = seeds.map((seed, index) => {
    const retargetCount = input.retargetCounts?.get(seed.id) ?? 0
    const delay = batch && !seed.retarget ? Math.floor(index / waveSize) * waveGapMs : 0
    return {
      id: seed.id,
      from: seed.from,
      to: seed.to,
      delay,
      duration: flightDurationFor(seed.distance, seeds.length, retargetCount),
      distance: seed.distance,
      retarget: seed.retarget,
    }
  })
  const flightIds = new Set(flights.map(flight => flight.id))

  const anchors = new Map<string, { out: { index: number; delay: number }[]; in: { index: number; delay: number }[] }>()
  for (const flight of flights) {
    if (flight.from.column === flight.to.column) continue
    addAnchor(anchors, flight.from.column, 'out', { index: flight.from.index, delay: flight.delay })
    addAnchor(anchors, flight.to.column, 'in', { index: flight.to.index, delay: flight.delay })
  }

  const rawFlips: { id: string; dx: number; dy: number; indexDelta: number }[] = []
  for (const [id, before] of input.before) {
    const after = input.after.get(id)
    if (after === undefined || flightIds.has(id)) continue
    const dx = before.rect.left - after.rect.left
    const dy = before.rect.top - after.rect.top
    if (Math.abs(dx) + Math.abs(dy) < 0.5) continue
    rawFlips.push({ id, dx, dy, indexDelta: Math.abs(after.index - before.index) })
  }

  const sortingId = flights.length === 0 && added.length === 0 && removed.length === 0
    ? rawFlips.reduce<{ id: string; delta: number } | null>((best, item) => (
      item.indexDelta > 0 && (best === null || item.indexDelta > best.delta)
        ? { id: item.id, delta: item.indexDelta }
        : best
    ), null)?.id ?? null
    : null

  const flips: MotionFlipPlan[] = rawFlips.map(item => {
    const before = input.before.get(item.id) as MotionSnapshot
    const after = input.after.get(item.id) as MotionSnapshot
    const delay = sortingId === null
      ? fillDelayFor(before.index, after.index, anchors.get(after.column))
      : item.id === sortingId
        ? 0
        : Math.min(28, item.indexDelta * 6)
    return {
      id: item.id,
      dx: item.dx,
      dy: item.dy,
      delay,
      duration: flipDurationFor(item.dx, item.dy, batch),
      sort: item.id === sortingId,
    }
  })

  return { flights, flips, added, removed, batch, sortingId }
}
