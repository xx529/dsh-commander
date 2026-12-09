/**
 * 原生壳审批/提问的对账同步（SSE 之外的兜底）。
 *
 * 为什么需要：
 * - 壳的球窗/气泡窗在 DSH 启动时就加载，首屏那一次 `GET /commander/native/*`
 *   可能早于 Host 的审批/提问桥就绪，或正好被启动风暴打断；失败后再也没有第二次拉取，
 *   用户不点开面板就永远看不到待处理。
 * - SSE 只覆盖“之后发生”的事件；已存在但首拉漏掉的卡必须靠一次重新对账补回来。
 *
 * 这里只做只读拉取与合并，不写任何状态；Host 仍是唯一写者。
 */

/** 原生审批/提问接口的原始返回（类型由调用方按视图收窄）。 */
export interface NativeAttentionPayload {
  approvals: unknown[]
  questions: unknown[]
}

/** 合并时只需要 id 与创建时间；审批/提问视图都满足。 */
export interface AttentionRecordLike {
  id: string
  at?: number
}

/**
 * 把一次对账结果并回本地列表：
 * - 接口返回的行覆盖同 id 旧行（Host 的最新视图）；
 * - 接口里没有、但创建时间晚于本次请求开始的行保留，避免把请求在途期间
 *   由 SSE 新推来的卡误删；更早的缺失行视为已在其他界面处理。
 */
export function reconcileAttention<T extends AttentionRecordLike>(
  previous: readonly T[],
  next: readonly T[],
  startedAt: number,
): T[] {
  const nextIds = new Set(next.map(item => item.id))
  const createdDuringFetch = previous.filter(item =>
    !nextIds.has(item.id)
    && typeof item.at === 'number'
    && item.at >= startedAt,
  )
  return [...next, ...createdDuringFetch]
}

/** 拉一次审批/提问列表；任一请求失败/非 2xx 返回 null（调用方按失败重试）。 */
export async function fetchNativeAttention(
  fetcher: typeof fetch = fetch,
): Promise<NativeAttentionPayload | null> {
  try {
    const [approvalResponse, questionResponse] = await Promise.all([
      fetcher('/commander/native/approvals'),
      fetcher('/commander/native/questions'),
    ])
    if (!approvalResponse.ok || !questionResponse.ok) return null
    const approvalBody = await approvalResponse.json() as { approvals?: unknown[] } | null
    const questionBody = await questionResponse.json() as { questions?: unknown[] } | null
    return {
      approvals: Array.isArray(approvalBody?.approvals) ? approvalBody.approvals : [],
      questions: Array.isArray(questionBody?.questions) ? questionBody.questions : [],
    }
  } catch {
    return null
  }
}

export interface NativeAttentionSyncHandle {
  /** 停止定时器与窗口事件监听。 */
  stop(): void
  /** 立即对账一次（悬停浮球、面板收起、窗口重新可见时调用）。 */
  sync(): void
}

export interface NativeAttentionSyncOptions {
  /** 收到一份完整列表；`startedAt` 用于 reconcileAttention 保留在途新卡。 */
  apply(data: NativeAttentionPayload, startedAt: number): void
  /** 首次成功后的常规间隔，默认 5s。 */
  intervalMs?: number
  /** 失败重试节奏；用完后按 intervalMs 继续。 */
  retryDelays?: readonly number[]
  fetcher?: typeof fetch
  onError?(error: unknown): void
}

const DEFAULT_INTERVAL_MS = 5_000
const DEFAULT_RETRY_DELAYS = [500, 1_500, 3_000] as const

/**
 * 启动只读对账：立即拉一次，失败按 0.5s/1.5s/3s 重试；成功后每 5s 对一次。
 * 额外在窗口重新获得焦点/可见、以及宿主调用 sync() 时立即重拉。
 *
 * 定时器在隐藏的 WKWebView 里可能被节流，所以悬停/面板收起这些“用户已经回来”
 * 的时刻必须主动 sync，不能只靠 interval。
 */
export function startNativeAttentionSync(options: NativeAttentionSyncOptions): NativeAttentionSyncHandle {
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS
  const retryDelays = options.retryDelays ?? DEFAULT_RETRY_DELAYS
  const fetcher = options.fetcher ?? fetch
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let inFlight = false
  let rerun = false
  let attempt = 0

  const clearTimer = (): void => {
    if (timer === null) return
    clearTimeout(timer)
    timer = null
  }
  const schedule = (delay: number): void => {
    if (stopped) return
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void run()
    }, delay)
  }
  const run = async (): Promise<void> => {
    if (stopped) return
    if (inFlight) {
      rerun = true
      return
    }
    inFlight = true
    const startedAt = Date.now()
    try {
      const data = await fetchNativeAttention(fetcher)
      if (stopped) return
      if (data === null) {
        const delay = retryDelays[Math.min(attempt, retryDelays.length - 1)] ?? intervalMs
        attempt += 1
        schedule(delay)
        return
      }
      attempt = 0
      options.apply(data, startedAt)
      schedule(intervalMs)
    } catch (error) {
      attempt += 1
      options.onError?.(error)
      schedule(retryDelays[Math.min(attempt - 1, retryDelays.length - 1)] ?? intervalMs)
    } finally {
      inFlight = false
      if (rerun && !stopped) {
        rerun = false
        schedule(0)
      }
    }
  }

  const onWake = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    schedule(0)
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onWake)
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onWake)
  }
  schedule(0)

  return {
    stop(): void {
      stopped = true
      clearTimer()
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onWake)
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onWake)
      }
    },
    sync(): void {
      attempt = 0
      schedule(0)
    },
  }
}
