/**
 * 客户端首屏计时探针（诊断用，不参与产品渲染）。
 *
 * 背景：0.2.21 重启后 Host ready ~3.9s、commander 首个请求/SSE <1s，但主窗口内容
 * 约 +45s 才恢复会话。Host 侧预热已延迟 180s，无法解释这段。本探针在 commander
 * client（bootstrap 批）里记录：
 *   - apply 开始/结束、navigation timing；
 *   - `connection` 服务状态迁移（connecting/connected/disconnected）；
 *   - PerformanceObserver longtask（主线程长任务）；
 *   - 60s 内 >300ms 的资源加载。
 * 结果 POST 到 `/commander/client-timing`，由 `GET /commander/health` 回显，便于
 * 用户下一次 reload/重启后判定「连接 baseline 慢」还是「客户端 JS/插件长任务」。
 */
import type { ClientContext } from './types'

interface ConnectionStateLike {
  getSnapshot?: () => unknown
}
interface ConnectionLike {
  state?: ConnectionStateLike
}

interface StateTransition {
  at: number
  state: string
}

interface LongTask {
  start: number
  duration: number
}

interface TimingPayload {
  phase: '15s' | '60s'
  at: number
  timeOrigin: number
  applyStart: number
  applyEnd: number
  navigation?: {
    responseEnd: number
    domContentLoaded: number
    load: number
    duration: number
  }
  connectionAtApply?: string
  connectionTransitions: StateTransition[]
  longTasks: LongTask[]
  slowResources: Array<{ name: string; start: number; duration: number; type: string }>
}

/** 发送一次计时快照；失败静默（诊断不能影响产品）。 */
function post(payload: TimingPayload): void {
  try {
    void fetch('/commander/client-timing', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // ignore
  }
}

/**
 * 启动客户端计时；只在浏览器环境生效，最多观察 60s。
 * @param ctx - commander client 根上下文（用于读取 connection 软依赖）。
 */
export function startBootTiming(ctx: ClientContext): void {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return
  const applyStart = performance.now()
  let applyEnd = 0
  setTimeout(() => { applyEnd = performance.now() }, 0)

  const nav = (performance.getEntriesByType('navigation')[0] ?? undefined) as
    | PerformanceNavigationTiming
    | undefined
  const navigation = nav === undefined ? undefined : {
    responseEnd: Math.round(nav.responseEnd),
    domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
    load: Math.round(nav.loadEventEnd),
    duration: Math.round(nav.duration),
  }

  const connectionTransitions: StateTransition[] = []
  let connectionAtApply: string | undefined
  let lastState = ''
  const readConnection = (): string | undefined => {
    try {
      const connection = ctx.get?.<ConnectionLike>('connection', false)
      const state = connection?.state?.getSnapshot?.()
      return typeof state === 'string' ? state : undefined
    } catch {
      return undefined
    }
  }
  connectionAtApply = readConnection()
  if (connectionAtApply !== undefined) {
    lastState = connectionAtApply
    connectionTransitions.push({ at: Math.round(performance.now()), state: lastState })
  }
  const poll = setInterval(() => {
    const state = readConnection()
    if (state === undefined || state === lastState) return
    lastState = state
    connectionTransitions.push({ at: Math.round(performance.now()), state })
    if (state === 'connected') clearInterval(poll)
  }, 100)

  const longTasks: LongTask[] = []
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        longTasks.push({ start: Math.round(entry.startTime), duration: Math.round(entry.duration) })
      }
      if (longTasks.length > 50) longTasks.splice(0, longTasks.length - 50)
    })
    observer.observe({ type: 'longtask', buffered: true })
  } catch {
    // 浏览器不支持 longtask：忽略。
  }

  const snapshot = (phase: TimingPayload['phase']): TimingPayload => {
    const slowResources = performance.getEntriesByType('resource')
      .filter((entry) => entry.duration >= 300)
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 20)
      .map((entry) => {
        const resource = entry as PerformanceResourceTiming
        return {
          name: resource.name.slice(0, 180),
          start: Math.round(resource.startTime),
          duration: Math.round(resource.duration),
          type: resource.initiatorType,
        }
      })
    return {
      phase,
      at: Math.round(performance.now()),
      timeOrigin: Math.round(performance.timeOrigin),
      applyStart: Math.round(applyStart),
      applyEnd: Math.round(applyEnd),
      ...(navigation === undefined ? {} : { navigation }),
      ...(connectionAtApply === undefined ? {} : { connectionAtApply }),
      connectionTransitions: [...connectionTransitions],
      longTasks: [...longTasks].sort((a, b) => b.duration - a.duration).slice(0, 20),
      slowResources,
    }
  }

  setTimeout(() => {
    clearInterval(poll)
    post(snapshot('15s'))
  }, 15_000)
  setTimeout(() => post(snapshot('60s')), 60_000)
}
