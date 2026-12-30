// 运行期常量与默认值（M0）。数值来源：ARCHITECTURE §3.3 / implementation-plan §4.3 / m0-contract-patch §1.6/§2。
export const DOMAIN_NAME = 'commander'
export const DOMAIN_VERSION = 1

/**
 * config 之外仍由 storageDomain 承载的表（v0.4 起业务数据已迁 SQLite）。
 * 保留这张清单只给测试/迁移期的 legacy JSON 仓储使用；生产只 open `config`。
 * `commands` 已于 v0.4 删除（死表；无任何写入方）。
 */
export const TABLE_NAMES = [
  'config',
  'workspaces',
  'tasks',
  'dispatches',
  'board_edits',
  'sessions',
] as const
export type TableName = (typeof TABLE_NAMES)[number]

/** config 表的 singleton key。 */
export const CONFIG_KEY = 'singleton'

/** 消息内存环 / 快照 / 截断（m0-contract-patch §1.6）。 */
export const MESSAGE_RING_MAX = 500
export const MESSAGE_SNAPSHOT_MAX = 200
export const MESSAGE_MAX_CHARS = 8192
export const MESSAGE_TRUNCATE_HEAD = 6144
export const MESSAGE_TRUNCATE_TAIL = 2048

/** 请求文本上限（POST /commander/message）。 */
export const PROMPT_TEXT_MAX = 8192

/**
 * 运行中工作会话的补充指令（steering）上限。
 * 只用 code point 计数；超长拒绝而不是截断（截断会悄悄改变指令含义）。
 */
export const STEER_TEXT_MAX = 4000

/** requestId 幂等 LRU（5 分钟）。 */
export const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000
export const IDEMPOTENCY_MAX_ENTRIES = 256

/** SSE 心跳（15s）。 */
export const SSE_HEARTBEAT_MS = 15_000

/** timeline 上限与折叠（implementation-plan §4.3-6）。 */
export const TIMELINE_MAX = 100
export const TIMELINE_FOLD_COUNT = 20

/** 快照 tasks 上限（implementation-plan §8.3）。 */
export const SNAPSHOT_TASKS_MAX = 200

/** 乐观并发重试次数（写失败可重试）与应用层 version 重试（§4.3-3）。 */
export const UPDATE_RETRY_ATTEMPTS = 3

/** 默认配置（PUT /commander/config 未提交段的默认值）。 */
export const DEFAULT_JEV = {
  provider: 'typesafe' as const,
  endpoint: 'https://api.typesafe.ai/v1/systemone',
  model: 'jev-latest',
  apiKeyEnv: 'JEV_API_KEY',
  workspaceThreshold: 0.8,
  sessionThreshold: 0.8,
  timeoutMs: 1500,
  onTimeout: 'pause_and_ask' as const,
  /** 超过阈值自动派发（默认关闭；用户 2026-11-19 开放为可配置项）。 */
  autoDispatch: false,
}

export const DEFAULT_UI = {
  theme: 'follow' as const,
  entryPosition: 'br' as const,
  /** 默认开启浮窗（用户可在指挥官设置里关闭）。 */
  entryEnabled: true,
  /** 默认开启 macOS 原生壳（桌面浮窗）；用户可在设置里关闭。 */
  nativeShell: true,
  /** 浮球执行态动效：默认 F（任务数即卫星数）；用户可切 off。 */
  orbActivity: 'f' as const,
  /** 是否把 queued 任务也计入卫星数；默认只算 running。 */
  orbIncludeQueued: false,
  hotkey: '',
}

/**
 * 依赖默认档位（设置页「指挥官」模块）：只影响**新建**依赖，不回溯已有边。
 * 缺省/非法值一律回退 done，保证旧配置行为不变（验收后放行）。
 */
export function resolveDependencyDefaultMode(
  board: { dependencyDefaultMode?: unknown } | undefined,
): 'done' | 'report' {
  return board?.dependencyDefaultMode === 'report' ? 'report' : 'done'
}

export const JEVA_THRESHOLD_MIN = 0.5
export const JEVA_THRESHOLD_MAX = 0.99
export const JEV_TIMEOUT_MIN = 500
export const JEV_TIMEOUT_MAX = 30_000
export const WORKSPACES_MAX = 100
export const WORKSPACE_SUMMARY_MAX = 500
export const REQUEST_ID_MIN = 8
export const REQUEST_ID_MAX = 64
export const WORKSPACES_ALLOWED_POLICIES = ['inherit', 'auto'] as const
export const UI_THEMES = ['follow', 'light', 'dark'] as const
export const UI_ENTRY_POSITIONS = ['br', 'bl'] as const
export const UI_ORB_ACTIVITIES = ['off', 'f'] as const

// ---------------------------------------------------------------- M1 运行期常量（不写 ConfigRecord 冻结 schema；m1-contract-patch §1.1）
/** 全确认模式：M1 恒为 false；commander_task_dispatch 首次永远 needs_confirmation。 */
export const AUTO_DISPATCH = false

// ---------------------------------------------------------------- 派发确认超时（可配置，单位分钟）
/** 默认 30 分钟：到点只给 commander 注入提醒，不自动派发、不硬失效（第 9 轮语义）。 */
export const DISPATCH_CONFIRM_TIMEOUT_MINUTES_DEFAULT = 30
/** 合法范围 1..1440 分钟（24h）；API 越界/非整数直接 400，不做静默夹紧。 */
export const DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN = 1
export const DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX = 1_440

/**
 * 读取派发确认超时（分钟）：缺省/非法/越界回退默认 30（仅在读取旧数据时发生；写入侧已校验）。
 * 放在 `jev` 段与 `autoDispatch` 同段（设置页「派发与 Jev」），避免为一个值新增顶级配置段。
 */
export function resolveDispatchConfirmTimeoutMinutes(jev: { confirmTimeoutMinutes?: number } | undefined): number {
  const raw = jev?.confirmTimeoutMinutes
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DISPATCH_CONFIRM_TIMEOUT_MINUTES_DEFAULT
  const minutes = Math.round(raw)
  if (minutes < DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN) return DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN
  if (minutes > DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX) return DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX
  return minutes
}

/** 派发确认超时（毫秒），用于确认卡 expiresAt 与超时提醒定时器。 */
export function dispatchConfirmTimeoutMs(jev: { confirmTimeoutMinutes?: number } | undefined): number {
  return resolveDispatchConfirmTimeoutMinutes(jev) * 60_000
}

/** 决策过期/提醒阈值的默认毫秒数（旧调用方兼容）；实际取值走 `dispatchConfirmTimeoutMs`。 */
export const DECISION_TTL_MS = DISPATCH_CONFIRM_TIMEOUT_MINUTES_DEFAULT * 60 * 1000
/** 确认卡候选上限（m1-contract-patch §1.3）。 */
export const DISPATCH_CANDIDATES_MAX = 8
/** Jev 单请求 token 预算（字符数/3 近似；两段式后仅作观测口径，不再切换请求模式）。 */
export const JEV_TOKEN_BUDGET = 24_000
/** 会话段候选上限（Choice 最多 255 个选项，预留 new）。 */
export const JEV_SESSION_CANDIDATES_MAX = 250
/** 会话段证据：把该会话的用户提问放进选项描述（每条/每会话/总量限额，避免挤爆 32k）。 */
export const JEV_SESSION_QUESTION_MAX_CHARS = 240
export const JEV_SESSION_QUESTION_CHARS_PER_SESSION = 1200
export const JEV_SESSION_QUESTIONS_TOTAL_CHARS = 45_000
/** 最多为多少个候选（按最近活动倒序）读取提问，其余只带标题。 */
export const JEV_SESSION_QUESTIONS_SESSIONS_MAX = 60

// ---------------------------------------------------------------- 会话内容读取层（v0.2.14）
/**
 * attach 提问提取的默认 top-N：只对最近活跃的 N 个会话做“标题+提问”合并读取，
 * 其余同工作区会话只读标题。N=40 是 60（原上限）与读取成本之间的折中：
 * 目标工作区通常 20–40 个根会话，40 覆盖最近大部分活动；超过 40 的候选只读标题。
 */
export const SESSION_CONTENT_TOP_N = 40
/** top-N 上限（配置/测试不能超过它；与 Jev 会话选项上限一致）。 */
export const SESSION_CONTENT_TOP_N_MAX = JEV_SESSION_QUESTIONS_SESSIONS_MAX
/** 合并读取的串行预算：超时后不再启动新会话，已启动的读继续完成。 */
export const SESSION_CONTENT_BUDGET_MS = 8_000
/** 合并读取的并发度：低于宿主 4 worker × commander 4 chunk 的 16 路峰值，避免 IO 争抢。 */
export const SESSION_CONTENT_CONCURRENCY = 4
/**
 * 解析结果 LRU：默认最多 1024 个会话（只存 title/questions，不存 events）。
 * v0.2.18 起预热度默认对齐全部候选（scope=all），512 在真实数据（581 个根会话）会被提前淘汰；
 * 1024 覆盖当前规模且单条约 0.5–1KB，内存仍远低于 16MB 上限。
 */
export const SESSION_CONTENT_CACHE_MAX_ENTRIES = 1_024
/** 解析结果 LRU 的估算内存上限（16 MB；单条 title+20 条提问远小于此）。 */
export const SESSION_CONTENT_CACHE_MAX_BYTES = 16 * 1024 * 1024
/**
 * 缓存 TTL 默认 30 分钟（v0.2.18 由 5 分钟上调）；到期返回旧值并后台刷新。
 * 5 分钟在真实使用里动辄超过：用户静置十几分钟再 attach 就要全量 stale 刷新。
 * 30 分钟覆盖「一个工作段」的典型间隔；缓存只服务 title/questions，短时不准可接受。
 */
export const SESSION_CACHE_TTL_MS = 30 * 60_000
/** TTL 可配置范围 1 分钟–2 小时；超过 2 小时 freshness 收益递减且会掩盖会话变化。 */
export const SESSION_CACHE_TTL_MIN_MS = 60_000
export const SESSION_CACHE_TTL_MAX_MS = 2 * 60 * 60_000
/**
 * 单条缓存最大复用次数；达到后按 stale 处理并后台刷新。
 * 20 在 30 分钟 TTL 下会先于时间到期（高频 attach/标题读取很容易累计 20 次），
 * 上调到 40，让「时间」而不是「次数」成为主要失效条件。
 */
export const SESSION_CACHE_MAX_USES = 40
/**
 * 启动后台预热默认：**关闭**（2026-12-03 用户要求）。Host ready 后不再自动 schedule/扫描全量会话；
 * 会话缓存改为首次使用（看板打开/attach/手动触发）按需构建。
 * 显式 `sessionCache.prewarmEnabled=true` 可恢复启动预热；手动 `POST /commander/cache/prewarm`
 * 不受该开关影响，仍可用于一次性预热。
 * 延迟/预算/topN 保留：开启后仍按原参数运行（延迟 180s、5 分钟预算、并发 3、topN 60）。
 */
export const SESSION_CACHE_PREWARM_ENABLED = false
export const SESSION_CACHE_PREWARM_DELAY_MS = 180_000
export const SESSION_CACHE_PREWARM_TOP_N = 60
/**
 * 预热范围：all=全部非 live 候选（target 直接对齐候选集，v0.2.18 默认）；
 * topN=每工作区最近 N 个（有界模式，适合候选极多/IO 紧张的机器）。
 */
export const SESSION_CACHE_PREWARM_SCOPE = 'all' as const
export type SessionCachePrewarmScope = 'topN' | 'all'
export const SESSION_CACHE_PREWARM_CONCURRENCY = 3
export const SESSION_CACHE_PREWARM_BUDGET_MS = 300_000
/** 预热预算上限：默认 5 分钟，允许配置到 15 分钟（再长会长期占用低并发 IO）。 */
export const SESSION_CACHE_PREWARM_BUDGET_MAX_MS = 15 * 60_000
/** 后台 stale 刷新并发；与预热分开，避免同刻打满 IO。dispatch/attach 期间会整体暂停。 */
export const SESSION_CACHE_REFRESH_CONCURRENCY = 2
/** 预热失败后的单次退避（最多重试 1 次）。 */
export const SESSION_CACHE_PREWARM_RETRY_MS = 60_000

/** 会话读取缓存的运行期配置（ConfigRecord.sessionCache 的可选覆盖）。 */
export interface SessionCacheConfig {
  enabled?: boolean
  ttlMs?: number
  maxUses?: number
  maxEntries?: number
  maxBytes?: number
  prewarmEnabled?: boolean
  prewarmDelayMs?: number
  prewarmTopN?: number
  prewarmScope?: SessionCachePrewarmScope
  prewarmConcurrency?: number
  prewarmBudgetMs?: number
}

export interface ResolvedSessionCacheConfig {
  enabled: boolean
  ttlMs: number
  maxUses: number
  maxEntries: number
  maxBytes: number
  prewarmEnabled: boolean
  prewarmDelayMs: number
  prewarmTopN: number
  prewarmScope: SessionCachePrewarmScope
  prewarmConcurrency: number
  prewarmBudgetMs: number
}

const intIn = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : fallback

/** 归一化 sessionCache 配置；缺省/非法值回退默认（不抛错，旧配置无需迁移）。 */
export function resolveSessionCacheConfig(config: SessionCacheConfig | undefined): ResolvedSessionCacheConfig {
  return {
    enabled: config?.enabled !== false,
    ttlMs: intIn(config?.ttlMs, SESSION_CACHE_TTL_MS, SESSION_CACHE_TTL_MIN_MS, SESSION_CACHE_TTL_MAX_MS),
    maxUses: intIn(config?.maxUses, SESSION_CACHE_MAX_USES, 1, 1_000),
    maxEntries: intIn(config?.maxEntries, SESSION_CONTENT_CACHE_MAX_ENTRIES, 16, 4_096),
    maxBytes: intIn(config?.maxBytes, SESSION_CONTENT_CACHE_MAX_BYTES, 256 * 1024, 256 * 1024 * 1024),
    prewarmEnabled: config?.prewarmEnabled ?? SESSION_CACHE_PREWARM_ENABLED,
    prewarmDelayMs: intIn(config?.prewarmDelayMs, SESSION_CACHE_PREWARM_DELAY_MS, 0, 10 * 60_000),
    prewarmTopN: intIn(config?.prewarmTopN, SESSION_CACHE_PREWARM_TOP_N, 1, SESSION_CONTENT_TOP_N_MAX),
    prewarmScope: config?.prewarmScope === 'topN' || config?.prewarmScope === 'all' ? config.prewarmScope : SESSION_CACHE_PREWARM_SCOPE,
    prewarmConcurrency: intIn(config?.prewarmConcurrency, SESSION_CACHE_PREWARM_CONCURRENCY, 1, 4),
    prewarmBudgetMs: intIn(config?.prewarmBudgetMs, SESSION_CACHE_PREWARM_BUDGET_MS, 1_000, SESSION_CACHE_PREWARM_BUDGET_MAX_MS),
  }
}
/** Jev 请求默认 model / key 环境变量（key 只从 env 读，不落盘）。 */
export const JEV_DEFAULT_MODEL = 'jev-latest'
export const JEV_DEFAULT_ENDPOINT = 'https://api.typesafe.ai/v1/systemone'
export const JEV_DEFAULT_KEY_ENV = 'JEV_API_KEY'
export const JEV_KEY_ENV_FALLBACKS = ['TYPESAFE_API_KEY'] as const
/** Jev 429/529 最多重试次数（退避 1 次）。 */
export const JEV_RETRY_MAX = 1
export const JEV_RETRY_DELAY_MS = 500

/** 解析派发门控阈值：新字段优先，旧配置回退到 `threshold`，再回退默认值。 */
export function resolveJevThresholds(jev: {
  workspaceThreshold?: number
  sessionThreshold?: number
  /** 旧版单一阈值（兼容已存在的配置记录）。 */
  threshold?: number
}): { workspace: number; session: number } {
  const legacy = typeof jev.threshold === 'number' ? jev.threshold : undefined
  return {
    workspace: typeof jev.workspaceThreshold === 'number' ? jev.workspaceThreshold : legacy ?? DEFAULT_JEV.workspaceThreshold,
    session: typeof jev.sessionThreshold === 'number' ? jev.sessionThreshold : legacy ?? DEFAULT_JEV.sessionThreshold,
  }
}
/** M2：看板人工改动注入合并窗口（一次性 timer，非 scheduler）。 */
export const BOARD_EDIT_MERGE_MS = 30_000
/** M2：任务详情 boardEdits 摘要条数。 */
export const BOARD_EDITS_DETAIL_MAX = 20
/** M2：回收站列表上限。 */
export const ARCHIVE_LIST_MAX = 100
/** M2：人工改板标题长度上限。 */
export const BOARD_TITLE_MAX = 200
/** 2026-12-07：任务「需求」归属名单值上限（归一化后计；超限拒绝，不截断）。 */
export const REQUIREMENT_MAX = 80
/** 任务依赖数量上限（dependsOn；≤20，仍保留无环/自依赖/重复/终态校验）。 */
export const DEPENDS_ON_MAX = 20
/**
 * M3：turn/end 注入文本上限的**默认值**（整条，含元数据行与截断标记）。
 * 运行期实际值走 ConfigRecord.injection.maxChars（缺省/非法回退此默认 8192）。
 */
export const INJECTION_TEXT_MAX = 8_192
/** 可配置范围：过小会只剩标记/无意义，过大易挤爆上下文与 token；建议 2048–16384。 */
export const INJECTION_TEXT_MAX_MIN = 1_024
export const INJECTION_TEXT_MAX_LIMIT = 32_768
export const INJECTION_TEXT_MAX_RECOMMENDED_MIN = 2_048
export const INJECTION_TEXT_MAX_RECOMMENDED_MAX = 16_384
/** M3：截断保留的头部上限；尾部用剩余预算（max - head - 标记预留）。 */
export const INJECTION_HEAD_MAX = 6_144
/** M3：注入投递失败补一次（之后无论成败写 lastInjected，避免风暴）。 */
export const INJECTION_RETRY_MAX = 1
/** M3：允许注入的 turn/end reason。 */
export const INJECTION_REASONS = ['completed', 'error', 'blocked', 'max-tokens'] as const
/** M3：commander_task_report summary 上限。 */
export const REPORT_SUMMARY_MAX = 800
/** 待验收卡结论关键词（conclusionTags）：最多 5 个、单条 ≤16 字；超限由 Host 截断，不拒绝报告。 */
export const CONCLUSION_TAGS_MAX = 5
export const CONCLUSION_TAG_TEXT_MAX = 16

// ---------------------------------------------------------------- 能力筛选（v0.2.9）
/** capabilityNeeds 上限：最多 10 条，单条 120 字（工具 schema 建议 40 字，不强制）。 */
export const CAPABILITY_NEEDS_MAX = 10
export const CAPABILITY_NEEDS_ITEM_MAX = 120
/**
 * 能力 rank/apply 的失败重试：总尝试 3 次（含首次），退避 500ms → 1500ms。
 * 只对 timeout/network/异常/apply write-failed 重试；429/529 由面板自己重试，commander 不叠加。
 */
export const CAPABILITY_RETRY_MAX_ATTEMPTS = 3
export const CAPABILITY_RETRY_DELAYS_MS = [500, 1500] as const

/** 报告材料（方案 A：报告级链接/文档/图片）上限与字段长度。 */
export const REPORT_MATERIALS_MAX = 24
/** 从工作会话最后回复自动抓取的链接/图片上限（避免长报告把材料区刷爆）。 */
export const REPORT_SESSION_MATERIALS_MAX = 12
export const REPORT_MATERIAL_TITLE_MAX = 200
export const REPORT_MATERIAL_DESCRIPTION_MAX = 500
export const REPORT_MATERIAL_URL_MAX = 2048
export const REPORT_MATERIAL_PATH_MAX = 1024
/** 本地图片读取/展示上限（DSH 图片附件同量级）。 */
export const REPORT_IMAGE_MAX_BYTES = 8 * 1024 * 1024
/** 本地文档只做元数据校验；超过该大小仍可记录为 too_large，不阻塞报告。 */
export const REPORT_FILE_MAX_BYTES = 50 * 1024 * 1024
/**
 * 文件预览一次最多读入的文本字节数（256 KiB）。超过只截断展示并提示，
 * 不把大文件整份塞进详情响应；下载走独立路由。
 */
export const REPORT_PREVIEW_TEXT_MAX_BYTES = 256 * 1024
/** 预览下载路由允许的最大字节数（与材料记录上限一致，避免一次请求占满内存）。 */
export const REPORT_PREVIEW_DOWNLOAD_MAX_BYTES = REPORT_FILE_MAX_BYTES
/** commander_task_report 一次返回的丢弃/截断原因上限。 */
export const REPORT_MATERIAL_WARNINGS_MAX = 10
/** M3：rework 批注上限。 */
export const REWORK_COMMENT_MAX = 1_000
/** 任务卡通用评论 / 指挥官回复上限（与 steering 一致）。 */
export const TASK_COMMENT_MAX = 4_000
/** M3：快照 workSessions 上限。 */
export const WORK_SESSIONS_MAX = 200
/** M1 不启用 turn/end 注入（M3）；只做 turn/start 的 queued→running 机械状态更新。 */
export const INJECTION_ENABLED = false

/**
 * 可选的注入配置（ConfigRecord.injection；旧配置缺省 = 8192）。
 * maxChars 是 [session-reply] 注入整条文本的截断预算（Unicode 码点，含元数据行与截断标记）。
 */
export interface InjectionConfig {
  maxChars?: number
}

/** 读取截断最大字符数：缺省/非法/越界回退默认 8192（写入侧已校验；这里只兜底旧数据）。 */
export function resolveInjectionMaxChars(injection: { maxChars?: unknown } | undefined): number {
  const raw = injection?.maxChars
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return INJECTION_TEXT_MAX
  if (raw < INJECTION_TEXT_MAX_MIN || raw > INJECTION_TEXT_MAX_LIMIT) return INJECTION_TEXT_MAX
  return raw
}

// ---------------------------------------------------------------- R1 会话轮换 / 交接简报
/** 轮换周期（天）允许范围与默认值。 */
export const ROTATION_PERIOD_MIN_DAYS = 1
export const ROTATION_PERIOD_MAX_DAYS = 7
export const ROTATION_DEFAULT_PERIOD_DAYS = 1
/** 一天毫秒数（纯时间差判定，与时区/自然日无关）。 */
export const ROTATION_DAY_MS = 86_400_000
/** 交接简报总量上限（Unicode 码点）；未完成段不计入裁剪。 */
export const BRIEF_MAX_CHARS = 4_096
/** 简报分节上限：本周期任务 / 当前未完成 / 用户最近原话。 */
export const BRIEF_TASKS_MAX = 20
export const BRIEF_UNFINISHED_MAX = 10
export const BRIEF_USER_LINES_MAX = 10
/** 用户原话单条与总量上限。 */
export const BRIEF_USER_LINE_CHARS = 120
export const BRIEF_USER_TAIL_CHARS = 800
/** 任务标题、结论、阻塞原因上限。 */
export const BRIEF_TITLE_CHARS = 60
export const BRIEF_CONCLUSION_CHARS = 80
export const BRIEF_BLOCK_REASON_CHARS = 100
/** 轮换失败后的自动重试退避（手动 force 不受限）。 */
export const ROTATION_FAILURE_BACKOFF_MS = 10 * 60 * 1000
/** create 后等待 Agent 注册的重试（次数 / 间隔）。 */
export const ROTATION_AGENT_RETRY_COUNT = 3
export const ROTATION_AGENT_RETRY_DELAY_MS = 50
/** 单次轮换超时（超过按失败处理；不阻塞旧绑定）。 */
export const ROTATION_TIMEOUT_MS = 10_000
/**
 * R7：上下文用量阈值条件（百分比，占 DSH contextPressure 的 contextWindow）。
 * `pct >= contextThresholdPct` 触发；开启开关默认 false（旧配置行为不变），阈值默认 80。
 */
export const ROTATION_CONTEXT_THRESHOLD_DEFAULT_PCT = 80
export const ROTATION_CONTEXT_THRESHOLD_MIN_PCT = 1
export const ROTATION_CONTEXT_THRESHOLD_MAX_PCT = 99
/** 换代/绑定后定时任务跟随迁移的总超时（本地存储写；超时按 partial/timeout，不阻断绑定）。 */
export const SCHEDULE_MIGRATION_TIMEOUT_MS = 3_000
/** 退役指挥官在快照里的展示上限。 */
export const FORMER_COMMANDERS_MAX = 10
