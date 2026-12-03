/**
 * 浮球执行态（方案 F）Canvas 覆盖层。
 *
 * - 卫星数 = running 任务数（封顶 5），每颗卫星按 taskId 绑定一条随机独立轨道；
 * - 新卫星出现时随机生成轨道，并避开在场/最近历史轨道；生命周期内不换轨；
 * - 卫星点 2026-12-03 第 4 轮加大（3.05–3.5）；420ms 淡入/淡出；球后遮挡；
 * - 页面隐藏停 rAF；prefers-reduced-motion 只画一帧；
 * - 只读快照，不写任务状态/计数。
 */
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ORB_ACTIVITY_MAX, RandomOrbitFactory, orbitDepthAppearance, type OrbActivityOrbit } from './orb-activity'

const WINDOW_SIZE = 76
const CENTER = WINDOW_SIZE / 2
const BALL_RADIUS = 30
const PERSPECTIVE = 0.0021
const FADE_MS = 420
const TAU = Math.PI * 2

interface SatelliteState {
  id: string
  orbit: OrbActivityOrbit
  appearAt: number
  /** null = 在场；数字 = 开始淡出的时间。 */
  leaveAt: number | null
}

function hexRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

interface Projected {
  x: number
  y: number
  z: number
  p: number
  depth: number
  /** 连续暗影 0..1；替代正/背布尔量，避免尺寸/透明度跳变。 */
  shadow: number
}

function orbitPoint(orbit: OrbActivityOrbit, theta: number): Projected {
  const x0 = orbit.r * Math.cos(theta)
  const y0 = orbit.r * Math.sin(theta) * orbit.squash
  const z = orbit.r * Math.sin(theta) * Math.sqrt(1 - orbit.squash * orbit.squash)
  const cos = Math.cos(orbit.roll)
  const sin = Math.sin(orbit.roll)
  const x = x0 * cos - y0 * sin
  const y = x0 * sin + y0 * cos
  const p = 1 + z * PERSPECTIVE
  const sx = CENTER + x * p
  const sy = CENTER + y * p
  const appearance = orbitDepthAppearance(z, orbit.r, Math.hypot(sx - CENTER, sy - CENTER))
  return {
    x: sx,
    y: sy,
    z,
    p,
    depth: appearance.depth,
    shadow: appearance.shadow,
  }
}

function strokeRing(ctx: CanvasRenderingContext2D, orbit: OrbActivityOrbit, half: 'back' | 'front', alpha: number): void {
  const steps = 72
  ctx.beginPath()
  for (let i = 0; i <= steps; i += 1) {
    const ratio = i / steps
    const theta = half === 'back' ? Math.PI + ratio * Math.PI : ratio * Math.PI
    const point = orbitPoint(orbit, theta)
    if (i === 0) ctx.moveTo(point.x, point.y)
    else ctx.lineTo(point.x, point.y)
  }
  ctx.strokeStyle = rgba(orbit.glow, 0.22 * alpha)
  ctx.lineWidth = 0.6
  ctx.stroke()
}

function drawGlowDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  glow: string,
  alpha: number,
): void {
  if (radius <= 0.04 || alpha <= 0.01) return
  const haloRadius = radius * 3.6
  const halo = ctx.createRadialGradient(x, y, 0, x, y, haloRadius)
  halo.addColorStop(0, rgba(glow, alpha * 0.5))
  halo.addColorStop(0.32, rgba(glow, alpha * 0.17))
  halo.addColorStop(1, rgba(glow, 0))
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(x, y, haloRadius, 0, TAU)
  ctx.fill()

  ctx.fillStyle = rgba(color, alpha)
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
  ctx.fill()

  ctx.fillStyle = rgba('#ffffff', alpha * 0.78)
  ctx.beginPath()
  ctx.arc(x - radius * 0.2, y - radius * 0.22, radius * 0.4, 0, TAU)
  ctx.fill()
}

function drawTrail(
  ctx: CanvasRenderingContext2D,
  orbit: OrbActivityOrbit,
  theta: number,
  dotRadius: number,
  alpha: number,
  samples: number,
): void {
  let prev = orbitPoint(orbit, theta)
  for (let k = 1; k <= samples; k += 1) {
    const ratio = k / samples
    const point = orbitPoint(orbit, theta - orbit.dir * orbit.trail * ratio)
    const taper = (1 - ratio) ** 1.7
    const shadowScale = 1 - point.shadow * 0.72
    ctx.beginPath()
    ctx.moveTo(prev.x, prev.y)
    ctx.lineTo(point.x, point.y)
    ctx.strokeStyle = rgba(orbit.color, alpha * taper * 0.5 * shadowScale)
    ctx.lineWidth = Math.max(0.25, dotRadius * 0.8 * (0.25 + taper * 0.75) * point.p * (1 - point.shadow * 0.3))
    ctx.lineCap = 'round'
    ctx.stroke()
    prev = point
  }
}

function drawSatellite(
  ctx: CanvasRenderingContext2D,
  orbit: OrbActivityOrbit,
  timeSeconds: number,
  visibility: number,
): void {
  if (visibility <= 0.01) return
  const theta = (orbit.phase + orbit.dir * (timeSeconds / orbit.period)) * TAU
  drawTrail(ctx, orbit, theta, orbit.dotR * visibility, visibility, 10)
  const point = orbitPoint(orbit, theta)
  const radius = orbit.dotR
    * (0.98 + point.depth * 0.04)
    * point.p
    * (0.55 + visibility * 0.45)
    * (1 - point.shadow * 0.02)
  const alpha = visibility
    * (0.65 + point.depth * 0.35)
    * (1 - point.shadow * 0.48)
  drawGlowDot(ctx, point.x, point.y, radius, orbit.color, orbit.glow, alpha)
}

function drawFrame(canvas: HTMLCanvasElement, satellites: SatelliteState[], now: number, fixed: boolean): void {
  const ctx = canvas.getContext('2d')
  if (ctx === null) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const width = Math.round(WINDOW_SIZE * dpr)
  if (canvas.width !== width || canvas.height !== width) {
    canvas.width = width
    canvas.height = width
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, WINDOW_SIZE, WINDOW_SIZE)

  // reduced-motion：不留淡出帧，直接移除已离开的卫星。
  if (fixed) {
    for (let index = satellites.length - 1; index >= 0; index -= 1) {
      if (satellites[index]?.leaveAt !== null) satellites.splice(index, 1)
    }
  }

  const entries: { orbit: OrbActivityOrbit; visibility: number }[] = []
  for (const satellite of satellites) {
    const appear = fixed ? 1 : Math.min(1, Math.max(0, (now - satellite.appearAt) / FADE_MS))
    const leave = fixed || satellite.leaveAt === null
      ? 0
      : Math.min(1, Math.max(0, (now - satellite.leaveAt) / FADE_MS))
    const visibility = appear * (1 - leave)
    if (visibility > 0.001) entries.push({ orbit: satellite.orbit, visibility })
  }
  if (entries.length === 0) return

  // 后半个轨道先画，再用 destination-out 把球体区域擦掉，让 DOM 球体透出来。
  for (const entry of entries) strokeRing(ctx, entry.orbit, 'back', 0.55 * entry.visibility)
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.arc(CENTER, CENTER, BALL_RADIUS, 0, TAU)
  ctx.fill()
  ctx.restore()

  // 前半个轨道与卫星画在球体之上。
  for (const entry of entries) strokeRing(ctx, entry.orbit, 'front', entry.visibility)
  const seconds = now / 1000
  for (const entry of entries) drawSatellite(ctx, entry.orbit, seconds, entry.visibility)

  // 淡出结束后释放状态；任务再次出现时会重新随机一条轨道。
  if (!fixed) {
    for (let index = satellites.length - 1; index >= 0; index -= 1) {
      const satellite = satellites[index]
      if (satellite !== undefined && satellite.leaveAt !== null && now - satellite.leaveAt >= FADE_MS) {
        satellites.splice(index, 1)
      }
    }
  }
}

export interface OrbActivityProps {
  /** 当前 running（可选 queued）任务 id，按稳定顺序；最多 5 个。 */
  taskIds: readonly string[]
}

/** 浮球上的执行态覆盖层；父组件只在 orbActivity 开启时渲染。 */
export function OrbActivity({ taskIds }: OrbActivityProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const satellites = useRef<SatelliteState[]>([])
  const factory = useRef<RandomOrbitFactory | null>(null)
  const frame = useRef(0)
  const reduced = useRef(false)
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  const taskKey = taskIds.slice(0, ORB_ACTIVITY_MAX).join('\u0000')

  if (factory.current === null) factory.current = new RandomOrbitFactory()

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }, [])

  useEffect(() => {
    const onChange = (): void => { setVisible(!document.hidden) }
    document.addEventListener('visibilitychange', onChange)
    return () => { document.removeEventListener('visibilitychange', onChange) }
  }, [])

  useEffect(() => {
    const canvas: HTMLCanvasElement | null = canvasRef.current
    if (canvas === null) return
    const now = performance.now()
    const active = taskIds.slice(0, ORB_ACTIVITY_MAX)
    const activeIds = new Set(active)

    // 离开的任务：保留轨道，420ms 淡出后再移除。
    for (const satellite of satellites.current) {
      if (!activeIds.has(satellite.id) && satellite.leaveAt === null) satellite.leaveAt = now
    }
    // 新任务：随机一条轨道；已有任务保持原轨道。
    for (const id of active) {
      const existing = satellites.current.find(item => item.id === id)
      if (existing !== undefined) {
        if (existing.leaveAt !== null) {
          existing.leaveAt = null
          existing.appearAt = now
        }
        continue
      }
      const activeOrbits = satellites.current
        .filter(item => item.leaveAt === null)
        .map(item => item.orbit)
      satellites.current.push({
        id,
        orbit: (factory.current as RandomOrbitFactory).next(activeOrbits),
        appearAt: now,
        leaveAt: null,
      })
    }

    if (reduced.current) {
      drawFrame(canvas, satellites.current, now, true)
      return
    }
    if (!visible) return

    const tick = (time: number): void => {
      drawFrame(canvas, satellites.current, time, false)
      if (satellites.current.length === 0) {
        frame.current = 0
        return
      }
      frame.current = requestAnimationFrame(tick)
    }
    if (frame.current === 0) frame.current = requestAnimationFrame(tick)

    return () => {
      if (frame.current !== 0) {
        cancelAnimationFrame(frame.current)
        frame.current = 0
      }
    }
  }, [taskKey, visible])

  return <canvas ref={canvasRef} className="dshcn-activity-canvas" aria-hidden="true" />
}
