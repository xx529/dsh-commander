/**
 * 浮球执行态（方案 F）：任务数即卫星数、每颗卫星一条随机独立轨道。
 *
 * 纯逻辑：解析「是否开启、哪些 running 任务」，并为每颗新卫星生成一条轨道。
 * 轨道随机生成后由调用方按 taskId 持有，卫星生命周期内不换轨；任务结束才释放。
 * 不写任务状态、不改计数逻辑。
 */
import { boardColumnCounts } from './board.ts'
import type { ConfigView, TaskView } from './types'

/** 卫星上限：同时最多 5 颗。 */
export const ORB_ACTIVITY_MAX = 5
/** 轨道历史的保留条数：新卫星同时避开当前在场与最近出现过的轨道。 */
const ORBIT_HISTORY_MAX = 16

export type OrbActivityMode = 'off' | 'f'

export interface OrbActivityOrbit {
  /** 轨道长轴半径（76px 窗坐标）。 */
  r: number
  /** 短轴/长轴；用于把圆轨压成倾斜椭圆。 */
  squash: number
  /** 椭圆在屏幕上的旋转角（rad）。 */
  roll: number
  /** 一圈秒数。 */
  period: number
  /** 1 顺行 / -1 逆行。 */
  dir: 1 | -1
  /** 初始相位 0..1。 */
  phase: number
  color: string
  glow: string
  /** 卫星本体半径；2026-12-03 第 4 轮加大到 3.05–3.5。 */
  dotR: number
  /** 拖尾弧长（rad）。 */
  trail: number
}

interface OrbitLimits {
  r: readonly [number, number]
  squash: readonly [number, number]
  roll: readonly [number, number]
  period: readonly [number, number]
  dotR: readonly [number, number]
  trail: readonly [number, number]
}

/** 76px 窗内不裁切的约束：r 上限 30.8，dotR 上限 3.5，透视 0.0021。 */
const LIMITS: OrbitLimits = {
  r: [28.6, 30.8],
  squash: [0.16, 0.62],
  roll: [-1.2, 1.2],
  period: [7.0, 12.8],
  dotR: [3.05, 3.5],
  trail: [0.38, 0.66],
}

/** 暖金系：所有执行态卫星同一族，和推理态的青色区分；随机取一组。 */
const PALETTE: readonly { color: string; glow: string }[] = [
  { color: '#ffd39b', glow: '#ffb45f' },
  { color: '#ffc178', glow: '#ff9d4d' },
  { color: '#ffe6c0', glow: '#ffc978' },
  { color: '#ffcf8a', glow: '#ffa85c' },
  { color: '#ffd9a8', glow: '#ffb878' },
  { color: '#ffddb5', glow: '#ffc48a' },
]

/** 判定两条轨道是否过于相似（同时接近半径/椭圆度/倾角/周期才算）。 */
export function orbitsTooSimilar(a: OrbActivityOrbit, b: OrbActivityOrbit): boolean {
  const dRoll = Math.abs(Math.atan2(Math.sin(a.roll - b.roll), Math.cos(a.roll - b.roll)))
  return dRoll < 0.28
    && Math.abs(a.squash - b.squash) < 0.16
    && Math.abs(a.r - b.r) < 1.8
    && Math.abs(a.period - b.period) < 1.2
}

function between(range: readonly [number, number], random: () => number): number {
  return range[0] + (range[1] - range[0]) * random()
}

/**
 * 生成一条新轨道。`existing` 里放当前在场的轨道；重复/近似重复会重试。
 * 失败 48 次后返回最后一次候选，保证任务一定有卫星。
 */
export function createOrbit(existing: readonly OrbActivityOrbit[], random: () => number = Math.random): OrbActivityOrbit {
  let candidate = buildOrbit(random)
  for (let attempt = 0; attempt < 48; attempt += 1) {
    if (!existing.some(orbit => orbitsTooSimilar(candidate, orbit))) return candidate
    candidate = buildOrbit(random)
  }
  return candidate
}

function buildOrbit(random: () => number): OrbActivityOrbit {
  const palette = PALETTE[Math.floor(random() * PALETTE.length)] ?? PALETTE[0]
  return {
    r: between(LIMITS.r, random),
    squash: between(LIMITS.squash, random),
    roll: between(LIMITS.roll, random),
    period: between(LIMITS.period, random),
    dir: random() < 0.5 ? -1 : 1,
    phase: random(),
    color: palette?.color ?? '#ffd39b',
    glow: palette?.glow ?? '#ffb45f',
    dotR: between(LIMITS.dotR, random),
    trail: between(LIMITS.trail, random),
  }
}

/**
 * 轨道工厂：避让当前在场轨道 + 最近历史轨道，避免同一批/相邻几轮出现雷同组合。
 * 每个浮球窗口一个实例；窗口重载后历史清空，但任务生命周期内仍稳定。
 */
export class RandomOrbitFactory {
  private readonly random: () => number
  private history: OrbActivityOrbit[] = []

  constructor(random: () => number = Math.random) {
    this.random = random
  }

  next(active: readonly OrbActivityOrbit[]): OrbActivityOrbit {
    const orbit = createOrbit([...active, ...this.history], this.random)
    this.history.push(orbit)
    if (this.history.length > ORBIT_HISTORY_MAX) this.history.splice(0, this.history.length - ORBIT_HISTORY_MAX)
    return orbit
  }
}

/** 球体半径（76px 窗、球 60px）。 */
export const ORB_BALL_RADIUS = 30

export interface OrbDepthAppearance {
  /** 0=远侧，1=近侧；用于连续的近大远小。 */
  depth: number
  /** 0=正面/球外，1=球体正背面深处；用于连续压暗而不是布尔遮挡。 */
  shadow: number
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function smoothstep(value: number): number {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

/**
 * 连续景深：只依赖 z 与投影点到球心的距离，不在正/背分界或球缘做布尔跳变。
 * `z` 为轨道深度（-r..r），`distance` 为投影点到球心的距离。
 */
export function orbitDepthAppearance(z: number, orbitRadius: number, distance: number): OrbDepthAppearance {
  const depth = clamp01((z / orbitRadius + 1) / 2)
  const backness = clamp01(-z / orbitRadius)
  const inside = clamp01((ORB_BALL_RADIUS - distance) / (ORB_BALL_RADIUS * 0.55))
  return {
    depth,
    shadow: smoothstep(backness) * smoothstep(inside),
  }
}

export interface OrbActivityInput {
  config: ConfigView | null
  counts: Record<string, number>
  tasks: readonly Pick<TaskView, 'id' | 'status' | 'createdAt' | 'updatedAt'>[]
}

export interface OrbActivityState {
  enabled: boolean
  includeQueued: boolean
  count: number
  /** 与卫星一一对应的任务 id；快照缺 tasks 时用 synthetic id 占位。 */
  taskIds: readonly string[]
}

function readCount(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback
}

function sortKey(task: Pick<TaskView, 'createdAt' | 'updatedAt'>): number {
  return typeof task.createdAt === 'number' ? task.createdAt : typeof task.updatedAt === 'number' ? task.updatedAt : 0
}

/** 解析浮球执行态：默认 F 开启；只算 running，queued 需显式打开；上限 5。 */
export function resolveOrbActivity(input: OrbActivityInput): OrbActivityState {
  const mode = input.config?.ui?.orbActivity
  const enabled = mode !== 'off'
  const includeQueued = input.config?.ui?.orbIncludeQueued === true
  // 快照缺 counts 时用 boardColumnCounts 兜底。
  const derived = boardColumnCounts(input.tasks)
  const fallback = (id: 'running' | 'queued'): number =>
    derived.find(column => column.id === id)?.count ?? 0
  const running = readCount(input.counts.running, fallback('running'))
  const queued = readCount(input.counts.queued, fallback('queued'))
  const total = Math.min(ORB_ACTIVITY_MAX, running + (includeQueued ? queued : 0))
  if (total === 0) return { enabled, includeQueued, count: 0, taskIds: [] }

  const statuses = includeQueued ? new Set(['running', 'queued']) : new Set(['running'])
  const selected = input.tasks
    .filter(task => statuses.has(task.status ?? ''))
    .sort((a, b) => sortKey(a) - sortKey(b) || a.id.localeCompare(b.id))
    .slice(0, total)
  const taskIds = selected.map(task => task.id)
  while (taskIds.length < total) taskIds.push(`synthetic-${taskIds.length + 1}`)
  return { enabled, includeQueued, count: total, taskIds }
}
