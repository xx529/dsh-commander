/**
 * 浮球执行态（方案 F）：任务数即卫星数、每颗一条独立轨道。
 *
 * 纯逻辑：只负责从快照/配置里解析「是否开启、几颗卫星」，以及 5 条轨道的固定参数。
 * 实际绘制在 `OrbActivity.tsx` 的 Canvas 覆盖层里，不写任务状态、不改计数逻辑。
 */
import { boardColumnCounts } from './board.ts'
import type { ConfigView, TaskView } from './types'

/** 卫星上限：与 5 条固定异轨一一对应。 */
export const ORB_ACTIVITY_MAX = 5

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
  dotR: number
  /** 拖尾弧长（rad）。 */
  trail: number
}

/**
 * 5 条固定槽位：半径、椭圆度、倾角、速度、方向、相位都不同。
 * 顺序稳定，任务数增减时不会让已有卫星换轨。
 */
export const ORB_ACTIVITY_ORBITS: readonly OrbActivityOrbit[] = [
  { r: 32.6, squash: 0.46, roll: 0.26, period: 7.2, dir: 1, phase: 0.08, color: '#ffd39b', glow: '#ffb45f', dotR: 2.25, trail: 0.5 },
  { r: 31.0, squash: 0.18, roll: -0.62, period: 9.4, dir: -1, phase: 0.36, color: '#ffc178', glow: '#ff9d4d', dotR: 2.05, trail: 0.42 },
  { r: 33.0, squash: 0.66, roll: 0.02, period: 10.8, dir: 1, phase: 0.68, color: '#ffe6c0', glow: '#ffc978', dotR: 2.0, trail: 0.38 },
  { r: 30.4, squash: 0.34, roll: 0.95, period: 8.1, dir: -1, phase: 0.5, color: '#ffcf8a', glow: '#ffa85c', dotR: 1.95, trail: 0.35 },
  { r: 32.0, squash: 0.52, roll: -0.24, period: 11.6, dir: 1, phase: 0.82, color: '#ffd9a8', glow: '#ffb878', dotR: 1.9, trail: 0.4 },
]

export interface OrbActivityInput {
  config: ConfigView | null
  counts: Record<string, number>
  tasks: readonly Pick<TaskView, 'status'>[]
}

export interface OrbActivityState {
  enabled: boolean
  count: number
  includeQueued: boolean
}

function readCount(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback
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
  const total = running + (includeQueued ? queued : 0)
  return {
    enabled,
    includeQueued,
    count: Math.min(ORB_ACTIVITY_MAX, total),
  }
}
