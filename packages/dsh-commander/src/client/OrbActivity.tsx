/**
 * 浮球执行态（方案 F）Canvas 覆盖层。
 *
 * - 卫星数 = running 任务数（封顶 5），每颗一条独立轨道；
 * - 420ms 淡入/淡出；球后卫星被球体遮挡；
 * - 页面隐藏停 rAF；prefers-reduced-motion 只画一帧；
 * - 只读快照，不写任务状态/计数。
 */
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ORB_ACTIVITY_MAX, ORB_ACTIVITY_ORBITS, type OrbActivityOrbit } from './orb-activity'

const WINDOW_SIZE = 76
const CENTER = WINDOW_SIZE / 2
const BALL_RADIUS = 30
const PERSPECTIVE = 0.0025
const FADE_MS = 420
const TAU = Math.PI * 2

interface VisualState {
  from: number
  target: number
  changedAt: number
  started: boolean
  frame: number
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
  hidden: boolean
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
  return {
    x: sx,
    y: sy,
    z,
    p,
    depth: (z / orbit.r + 1) / 2,
    hidden: z < 0 && Math.hypot(sx - CENTER, sy - CENTER) < BALL_RADIUS * 0.985,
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
  ctx.strokeStyle = rgba(orbit.color, 0.2 * alpha)
  ctx.lineWidth = 0.55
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
  const haloRadius = radius * 5
  const halo = ctx.createRadialGradient(x, y, 0, x, y, haloRadius)
  halo.addColorStop(0, rgba(glow, alpha * 0.55))
  halo.addColorStop(0.3, rgba(glow, alpha * 0.18))
  halo.addColorStop(1, rgba(glow, 0))
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(x, y, haloRadius, 0, TAU)
  ctx.fill()

  ctx.fillStyle = rgba(color, alpha)
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
  ctx.fill()

  ctx.fillStyle = rgba('#ffffff', alpha * 0.74)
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
    if (prev.hidden && point.hidden) {
      prev = point
      continue
    }
    if (point.hidden) {
      prev = point
      continue
    }
    const taper = (1 - ratio) ** 1.7
    ctx.beginPath()
    ctx.moveTo(prev.x, prev.y)
    ctx.lineTo(point.x, point.y)
    ctx.strokeStyle = rgba(orbit.color, alpha * taper * 0.55)
    ctx.lineWidth = Math.max(0.2, dotRadius * 1.15 * (0.25 + taper * 0.75) * point.p)
    ctx.lineCap = 'round'
    ctx.stroke()
    prev = point
  }
}

function drawOrbit(
  ctx: CanvasRenderingContext2D,
  orbit: OrbActivityOrbit,
  timeSeconds: number,
  visibility: number,
): void {
  if (visibility <= 0.01) return
  const theta = (orbit.phase + orbit.dir * (timeSeconds / orbit.period)) * TAU
  drawTrail(ctx, orbit, theta, orbit.dotR * visibility, visibility, 10)
  const point = orbitPoint(orbit, theta)
  if (point.hidden) return
  const radius = orbit.dotR * (0.7 + point.depth * 0.5) * point.p * (0.55 + visibility * 0.45)
  const alpha = visibility * (0.42 + point.depth * 0.58)
  drawGlowDot(ctx, point.x, point.y, radius, orbit.color, orbit.glow, alpha)
}

function drawFrame(canvas: HTMLCanvasElement, state: VisualState, now: number, fixed: boolean): void {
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

  const target = state.target
  const from = state.from
  if (target === 0 && from === 0) return

  const progress = fixed || from === target
    ? 1
    : Math.min(1, Math.max(0, (now - state.changedAt) / FADE_MS))
  const limit = Math.max(from, target)
  const minCount = Math.min(from, target)
  const visibility = ORB_ACTIVITY_ORBITS.map((_orbit, index) => {
    if (index >= limit) return 0
    if (index < minCount) return 1
    return target > from ? progress : 1 - progress
  })

  // 后半个轨道先画，再用 destination-out 把球体区域擦掉，让 DOM 球体透出来。
  for (let index = 0; index < limit; index += 1) {
    const vis = visibility[index] ?? 0
    const orbit = ORB_ACTIVITY_ORBITS[index]
    if (orbit !== undefined && vis > 0.01) strokeRing(ctx, orbit, 'back', 0.55 * vis)
  }
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.arc(CENTER, CENTER, BALL_RADIUS, 0, TAU)
  ctx.fill()
  ctx.restore()

  // 前半个轨道与卫星画在球体之上。
  for (let index = 0; index < limit; index += 1) {
    const vis = visibility[index] ?? 0
    const orbit = ORB_ACTIVITY_ORBITS[index]
    if (orbit !== undefined && vis > 0.01) strokeRing(ctx, orbit, 'front', vis)
  }
  const seconds = now / 1000
  for (let index = 0; index < limit; index += 1) {
    const orbit = ORB_ACTIVITY_ORBITS[index]
    if (orbit !== undefined) drawOrbit(ctx, orbit, seconds, visibility[index] ?? 0)
  }

  if (progress >= 1) state.from = target
}

export interface OrbActivityProps {
  count: number
}

/** 浮球上的执行态覆盖层；父组件只在 orbActivity 开启时渲染。 */
export function OrbActivity({ count }: OrbActivityProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const visual = useRef<VisualState>({ from: 0, target: 0, changedAt: 0, started: false, frame: 0 })
  const reduced = useRef(false)
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden)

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
    const state = visual.current
    const target = Math.min(ORB_ACTIVITY_MAX, Math.max(0, Math.round(count)))
    if (!state.started) {
      state.started = true
      state.from = target
      state.target = target
      state.changedAt = performance.now()
    } else if (target !== state.target) {
      state.from = state.target
      state.target = target
      state.changedAt = performance.now()
    }

    if (reduced.current) {
      drawFrame(canvas, state, performance.now(), true)
      return
    }
    if (!visible) return

    const tick = (now: number): void => {
      drawFrame(canvas, state, now, false)
      if (state.target === 0 && state.from === 0) {
        state.frame = 0
        return
      }
      state.frame = requestAnimationFrame(tick)
    }
    if (state.frame === 0) state.frame = requestAnimationFrame(tick)

    return () => {
      if (state.frame !== 0) {
        cancelAnimationFrame(state.frame)
        state.frame = 0
      }
    }
  }, [count, visible])

  return <canvas ref={canvasRef} className="dshcn-activity-canvas" aria-hidden="true" />
}
