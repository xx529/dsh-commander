/**
 * dsh-ui 围栏正文的解析与校验（零依赖，可在 node --test 里直接跑）。
 *
 * dsh-genui 的 ```dsh-ui 围栏里是严格 JSON：`{ title?, gap?, items: Node[] }`。
 * 指挥官的两个聊天渲染面（DSH 页内浮层 / 原生壳窗口）都拿不到 genui 的
 * `conversation.chat.markdown.fence` HOC 槽位，所以这里做**最小**协议实现：
 * 只认下面白名单里的展示型组件，校验失败时返回可读原因，由 UI 层回退到原文代码块。
 *
 * 安全边界：不执行任何模型文本，不解析 HTML；所有字段最终都作为 React 文本渲染。
 */

/** 单条 dsh-ui 围栏正文的字符上限（超过直接降级原文）。 */
export const DSH_UI_MAX_CHARS = 64 * 1024
/** 组件树节点总数上限。 */
export const DSH_UI_MAX_NODES = 300
/** 组件树嵌套深度上限。 */
export const DSH_UI_MAX_DEPTH = 12
/** 表格行数上限（避免超大 DOM 卡死聊天区）。 */
export const DSH_UI_MAX_TABLE_ROWS = 200
/** 图表数据点上限（单 series）。 */
export const DSH_UI_MAX_CHART_POINTS = 120
/** 列表 / 步骤 / 键值对条目上限。 */
export const DSH_UI_MAX_ITEMS = 200

/**
 * 本实现覆盖的组件类型（任务要求的 10 种展示组件 + 常用容器/文本）。
 * 不在白名单里的 type 一律整条围栏降级为原文 + 提示，绝不白屏。
 */
export const DSH_UI_SUPPORTED_TYPES = [
  'callout', 'table', 'keyvalue', 'steps', 'list', 'card', 'stat', 'badge', 'progress', 'chart',
  'text', 'row', 'col', 'grid', 'divider', 'hero',
] as const

export type DshUiSupportedType = typeof DSH_UI_SUPPORTED_TYPES[number]

const SUPPORTED: ReadonlySet<string> = new Set(DSH_UI_SUPPORTED_TYPES)

/** 一个已校验的组件节点（字段仍为 unknown，由渲染层按 type 读取）。 */
export type DshUiNode = Record<string, unknown> & { type: string }

export interface DshUiSpec {
  title?: string
  gap?: number
  items: DshUiNode[]
}

export type DshUiFailureReason =
  | 'unclosed'
  | 'too-large'
  | 'invalid-json'
  | 'invalid-shape'
  | 'unknown-type'
  | 'too-deep'

export interface DshUiParseFailure {
  ok: false
  reason: DshUiFailureReason
  /** 可读细节（JSON 错误 / 字段路径 / 超限值），已截断到 200 字符内。 */
  detail?: string
  /** reason === 'unknown-type' 时的类型名。 */
  type?: string
}

export type DshUiParseResult = { ok: true; spec: DshUiSpec } | DshUiParseFailure

function fail(reason: DshUiFailureReason, detail?: string, type?: string): DshUiParseFailure {
  const clipped = detail === undefined ? undefined : detail.length > 200 ? `${detail.slice(0, 200)}…` : detail
  return type === undefined
    ? { ok: false, reason, ...(clipped === undefined ? {} : { detail: clipped }) }
    : { ok: false, reason, type, ...(clipped === undefined ? {} : { detail: clipped }) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** 校验一条围栏正文。绝不抛错：任何异常都转成 invalid-json / invalid-shape。 */
export function parseDshUi(raw: string): DshUiParseResult {
  if (typeof raw !== 'string') return fail('invalid-shape', 'body')
  if (raw.length > DSH_UI_MAX_CHARS) return fail('too-large', `${raw.length} > ${DSH_UI_MAX_CHARS}`)
  const text = raw.trim()
  if (text === '') return fail('invalid-json', 'empty')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return fail('invalid-json', error instanceof Error ? error.message : String(error))
  }
  return validateRoot(parsed)
}

/** 对已经 JSON.parse 出来的值做结构校验（供测试复用）。 */
export function validateRoot(value: unknown): DshUiParseResult {
  let items: unknown[]
  let title: string | undefined
  let gap: number | undefined
  if (Array.isArray(value)) {
    items = value
  } else if (isRecord(value)) {
    if (Array.isArray(value.items)) {
      items = value.items
      if (isString(value.title)) title = value.title
      if (isNumber(value.gap)) gap = value.gap
    } else if (isString(value.type)) {
      // 宽容：单节点对象也当成一个 item。
      items = [value]
    } else {
      return fail('invalid-shape', 'items')
    }
  } else {
    return fail('invalid-shape', 'root')
  }
  if (items.length === 0) return fail('invalid-shape', 'items empty')
  if (items.length > DSH_UI_MAX_NODES) return fail('too-large', `items ${items.length} > ${DSH_UI_MAX_NODES}`)

  const state = { nodes: 0 }
  for (let index = 0; index < items.length; index += 1) {
    const problem = validateNode(items[index], 1, state, `items[${index}]`)
    if (problem !== null) return problem
  }
  return { ok: true, spec: { ...(title === undefined ? {} : { title }), ...(gap === undefined ? {} : { gap }), items: items as DshUiNode[] } }
}

function validateNode(value: unknown, depth: number, state: { nodes: number }, path: string): DshUiParseFailure | null {
  if (depth > DSH_UI_MAX_DEPTH) return fail('too-deep', `${path} > ${DSH_UI_MAX_DEPTH}`)
  if (!isRecord(value)) return fail('invalid-shape', path)
  const type = value.type
  if (!isString(type) || type === '') return fail('invalid-shape', `${path}.type`)
  if (!SUPPORTED.has(type)) return fail('unknown-type', undefined, type)
  state.nodes += 1
  if (state.nodes > DSH_UI_MAX_NODES) return fail('too-large', `nodes > ${DSH_UI_MAX_NODES}`)

  const failAt = (field: string): DshUiParseFailure => fail('invalid-shape', `${path}(${type}).${field}`)

  switch (type) {
    case 'callout':
      if (!isString(value.content)) return failAt('content')
      if (value.title !== undefined && !isString(value.title)) return failAt('title')
      return null
    case 'table': {
      if (!Array.isArray(value.columns) || !value.columns.every(isString)) return failAt('columns')
      if (!Array.isArray(value.rows)) return failAt('rows')
      if (value.rows.length > DSH_UI_MAX_TABLE_ROWS) return fail('too-large', `${path}.rows > ${DSH_UI_MAX_TABLE_ROWS}`)
      if (!value.rows.every(row => Array.isArray(row))) return failAt('rows')
      return null
    }
    case 'keyvalue': {
      if (!Array.isArray(value.pairs)) return failAt('pairs')
      if (value.pairs.length > DSH_UI_MAX_ITEMS) return fail('too-large', `${path}.pairs > ${DSH_UI_MAX_ITEMS}`)
      if (!value.pairs.every(pair => isRecord(pair) && isString(pair.key) && (isString(pair.value) || isNumber(pair.value)))) {
        return failAt('pairs')
      }
      return null
    }
    case 'steps': {
      if (!Array.isArray(value.steps)) return failAt('steps')
      if (value.steps.length > DSH_UI_MAX_ITEMS) return fail('too-large', `${path}.steps > ${DSH_UI_MAX_ITEMS}`)
      if (!value.steps.every(step => isRecord(step) && isString(step.title))) return failAt('steps')
      if (value.current !== undefined && !isNumber(value.current)) return failAt('current')
      return null
    }
    case 'list': {
      if (!Array.isArray(value.items)) return failAt('items')
      if (value.items.length > DSH_UI_MAX_ITEMS) return fail('too-large', `${path}.items > ${DSH_UI_MAX_ITEMS}`)
      for (let index = 0; index < value.items.length; index += 1) {
        const item = value.items[index]
        if (isString(item)) continue
        if (isRecord(item) && isString(item.type)) {
          const problem = validateNode(item, depth + 1, state, `${path}.items[${index}]`)
          if (problem !== null) return problem
          continue
        }
        if (isRecord(item) && isString(item.title)) continue
        return failAt(`items[${index}]`)
      }
      return null
    }
    case 'card': {
      if (!Array.isArray(value.items)) return failAt('items')
      return validateChildren(value.items, depth, state, `${path}.items`)
    }
    case 'stat':
      if (!isString(value.label)) return failAt('label')
      if (!(isString(value.value) || isNumber(value.value))) return failAt('value')
      if (value.delta !== undefined && !isString(value.delta)) return failAt('delta')
      if (value.spark !== undefined && !(Array.isArray(value.spark) && value.spark.every(isNumber))) return failAt('spark')
      return null
    case 'badge':
      if (!isString(value.label)) return failAt('label')
      return null
    case 'progress':
      if (!isNumber(value.value)) return failAt('value')
      if (value.label !== undefined && !isString(value.label)) return failAt('label')
      if (value.valueLabel !== undefined && !isString(value.valueLabel)) return failAt('valueLabel')
      if (value.variant !== undefined && value.variant !== 'bar' && value.variant !== 'ring') return failAt('variant')
      if (value.target !== undefined && !isNumber(value.target)) return failAt('target')
      return null
    case 'chart': {
      if (!Array.isArray(value.data)) return failAt('data')
      if (value.data.length > DSH_UI_MAX_CHART_POINTS) return fail('too-large', `${path}.data > ${DSH_UI_MAX_CHART_POINTS}`)
      const dataProblem = validateChartData(value.data, `${path}.data`)
      if (dataProblem !== null) return dataProblem
      if (value.series !== undefined) {
        if (!Array.isArray(value.series)) return failAt('series')
        for (let index = 0; index < value.series.length; index += 1) {
          const series = value.series[index]
          if (!isRecord(series) || !Array.isArray(series.data)) return failAt(`series[${index}]`)
          if (series.data.length > DSH_UI_MAX_CHART_POINTS) return fail('too-large', `${path}.series[${index}] > ${DSH_UI_MAX_CHART_POINTS}`)
          const seriesProblem = validateChartData(series.data, `${path}.series[${index}].data`)
          if (seriesProblem !== null) return seriesProblem
        }
      }
      return null
    }
    case 'text':
      if (!isString(value.content)) return failAt('content')
      return null
    case 'row':
    case 'col':
      if (!Array.isArray(value.items)) return failAt('items')
      return validateChildren(value.items, depth, state, `${path}.items`)
    case 'grid':
      if (!Array.isArray(value.items)) return failAt('items')
      if (value.cols !== undefined && !isNumber(value.cols)) return failAt('cols')
      return validateChildren(value.items, depth, state, `${path}.items`)
    case 'divider':
      if (value.label !== undefined && !isString(value.label)) return failAt('label')
      return null
    case 'hero':
      if (!isString(value.title)) return failAt('title')
      return null
    default:
      return fail('unknown-type', undefined, type)
  }
}

function validateChildren(items: unknown[], depth: number, state: { nodes: number }, path: string): DshUiParseFailure | null {
  if (items.length > DSH_UI_MAX_NODES) return fail('too-large', `${path} > ${DSH_UI_MAX_NODES}`)
  for (let index = 0; index < items.length; index += 1) {
    const problem = validateNode(items[index], depth + 1, state, `${path}[${index}]`)
    if (problem !== null) return problem
  }
  return null
}

function validateChartData(data: unknown[], path: string): DshUiParseFailure | null {
  for (let index = 0; index < data.length; index += 1) {
    const datum = data[index]
    if (!isRecord(datum) || !isString(datum.label) || !(datum.value === null || datum.value === undefined || isNumber(datum.value))) {
      return fail('invalid-shape', `${path}[${index}]`)
    }
  }
  return null
}
