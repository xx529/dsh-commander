/**
 * 指挥官聊天区里的 ```dsh-ui 围栏渲染（零第三方依赖）。
 *
 * 两个聊天渲染面共用：
 *  - 原生壳窗口：`WindowMarkdown` 直接调用 <DshUiFence />；
 *  - DSH 页内浮层 / 会话预览：`CommanderMarkdown` 通过 primitives 的
 *    `MarkdownDelegateProvider.renderCode` 把 dsh-ui 围栏交给 <DshUiFence />。
 *
 * 解析失败、未知组件类型、超限、渲染异常都会回退到「原文代码块 + 可读提示」；
 * 每条围栏有独立的 ErrorBoundary，一条坏围栏不会影响整条消息的其它内容。
 */
import { Component, useMemo } from 'react'
import type { ReactNode } from 'react'
import {
  DSH_UI_MAX_CHARS, DSH_UI_MAX_DEPTH, parseDshUi,
  type DshUiNode, type DshUiParseFailure, type DshUiParseResult, type DshUiSpec,
} from './dsh-ui-spec'

export type DshUiTranslate = (key: string, vars?: Record<string, string | number>) => string

export interface DshUiFenceProps {
  /** 围栏正文（不含 ```dsh-ui 标记行）。 */
  code: string
  /** 围栏是否正常闭合；未闭合时直接按原文降级并给出提示。 */
  closed?: boolean
  t: DshUiTranslate
  /** 回退时渲染的原文代码块（由调用方按自己的 Markdown 样式提供）。 */
  renderRaw: () => ReactNode
}

const CHART_COLORS = [
  'var(--dsw-alias-brand-primary, #3b82f6)',
  'var(--dsw-alias-state-success-primary, #22c55e)',
  'var(--dsw-alias-state-warn-primary, #d97706)',
  'var(--dsw-alias-state-error-primary, #dc2626)',
  '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16',
]

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return fallback
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    const json = JSON.stringify(value)
    if (json === undefined) return ''
    return json.length > 200 ? `${json.slice(0, 200)}…` : json
  } catch {
    return ''
  }
}

function failureMessage(result: DshUiParseFailure, t: DshUiTranslate): string {
  // 有的宿主 t（或测试替身）不做插值：拿到文本后再补一次占位符替换。
  const fill = (key: string, vars?: Record<string, string | number>): string => {
    let out = t(key, vars)
    for (const [name, value] of Object.entries(vars ?? {})) out = out.split(`{${name}}`).join(String(value))
    return out
  }
  switch (result.reason) {
    case 'unclosed':
      return fill('genui.degraded.unclosed')
    case 'too-large':
      return fill('genui.degraded.tooLarge', { limit: DSH_UI_MAX_CHARS })
    case 'too-deep':
      return fill('genui.degraded.tooDeep', { limit: DSH_UI_MAX_DEPTH })
    case 'unknown-type':
      return fill('genui.degraded.unknownType', { type: result.type ?? '' })
    case 'invalid-shape':
      return fill('genui.degraded.invalidShape', { detail: result.detail ?? '' })
    case 'invalid-json':
    default:
      return fill('genui.degraded.invalidJson', { detail: result.detail ?? '' })
  }
}

class DshUiErrorBoundary extends Component<{ fallback: ReactNode; children?: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  override componentDidCatch(error: unknown): void {
    console.warn('[dsh-commander] dsh-ui 渲染失败，已回退原文', error)
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function Fallback({ message, code, renderRaw }: { message: string; code: string; renderRaw: () => ReactNode }): ReactNode {
  return (
    <div className="dshui-fallback" data-dsh-ui="fallback">
      <div className="dshui-hint" role="status">
        <span className="dshui-hint-mark" aria-hidden="true">!</span>
        <span>{message}</span>
      </div>
      {renderRaw()}
    </div>
  )
}

/** 一条 ```dsh-ui 围栏：解析 → 校验 → 渲染；失败回退原文代码块 + 提示。 */
export function DshUiFence({ code, closed = true, t, renderRaw }: DshUiFenceProps): ReactNode {
  const parsed = useMemo<DshUiParseResult>(() => {
    if (!closed) return { ok: false, reason: 'unclosed' }
    return parseDshUi(code)
  }, [code, closed])
  if (!parsed.ok) {
    return <Fallback message={failureMessage(parsed, t)} code={code} renderRaw={renderRaw} />
  }
  const fallback = <Fallback message={t('genui.degraded.renderFailed')} code={code} renderRaw={renderRaw} />
  return (
    <DshUiErrorBoundary fallback={fallback}>
      <DshUiSpecView spec={parsed.spec} t={t} />
    </DshUiErrorBoundary>
  )
}

/** 根容器：可选标题 + items。 */
export function DshUiSpecView({ spec, t }: { spec: DshUiSpec; t: DshUiTranslate }): ReactNode {
  const gap = spec.gap === undefined ? undefined : `${clamp(spec.gap, 0, 32)}px`
  return (
    <div className="dshui-block" data-dsh-ui="root" style={gap === undefined ? undefined : { gap }}>
      {spec.title === undefined || spec.title === '' ? null : <div className="dshui-title">{spec.title}</div>}
      {spec.items.map((node, index) => renderNode(node, index, t))}
    </div>
  )
}

function renderChildren(value: unknown, t: DshUiTranslate): ReactNode[] {
  return asArray(value).map((child, index) => renderNode(child, index, t))
}

function renderNode(raw: unknown, key: number, t: DshUiTranslate): ReactNode {
  const node = asRecord(raw) as DshUiNode
  switch (node.type) {
    case 'callout': return renderCallout(node, key)
    case 'table': return renderTable(node, key)
    case 'keyvalue': return renderKeyValue(node, key)
    case 'steps': return renderSteps(node, key)
    case 'list': return renderList(node, key, t)
    case 'card': return renderCard(node, key, t)
    case 'stat': return renderStat(node, key)
    case 'badge': return renderBadge(node, key)
    case 'progress': return renderProgress(node, key)
    case 'chart': return renderChart(node, key)
    case 'text': return renderText(node, key)
    case 'row': return <div key={key} className="dshui-row">{renderChildren(node.items, t)}</div>
    case 'col': {
      const width = asNumber(node.width, 0)
      return (
        <div key={key} className="dshui-col" style={width > 0 ? { width: `${clamp(width, 1, 100)}%` } : undefined}>
          {renderChildren(node.items, t)}
        </div>
      )
    }
    case 'grid': {
      const cols = clamp(Math.round(asNumber(node.cols, 2)), 1, 12)
      return (
        <div key={key} className="dshui-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {renderChildren(node.items, t)}
        </div>
      )
    }
    case 'divider': return <div key={key} className="dshui-divider" role="separator">{typeof node.label === 'string' ? <span>{node.label}</span> : null}</div>
    case 'hero': return renderHero(node, key)
    default: return null
  }
}

function renderCallout(node: DshUiNode, key: number): ReactNode {
  const tone = typeof node.tone === 'string' ? node.tone : 'info'
  const icon = tone === 'success' ? '✓' : tone === 'warning' ? '!' : tone === 'error' ? '✕' : 'i'
  return (
    <div key={key} className="dshui-callout" data-tone={tone}>
      <span className="dshui-callout-icon" aria-hidden="true">{icon}</span>
      <div className="dshui-callout-body">
        {typeof node.title === 'string' && node.title !== '' ? <div className="dshui-callout-title">{node.title}</div> : null}
        <div className="dshui-callout-content">{asString(node.content)}</div>
      </div>
    </div>
  )
}

function renderTable(node: DshUiNode, key: number): ReactNode {
  const columns = asArray(node.columns).map(column => asString(column))
  const rows = asArray(node.rows)
  const types = asArray(node.types).map(type => asString(type))
  return (
    <div key={key} className="dshui-table-wrap">
      <table className="dshui-table">
        <thead>
          <tr>{columns.map((column, columnIndex) => <th key={columnIndex}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((rawRow, rowIndex) => {
            const row = asArray(rawRow)
            return (
              <tr key={rowIndex}>
                {columns.map((_, columnIndex) => {
                  const value = row[columnIndex]
                  const type = types[columnIndex]
                  if (type === 'badge') return <td key={columnIndex}><span className="dshui-badge" data-tone="accent">{formatCell(value)}</span></td>
                  const numeric = typeof value === 'number' || type === 'num' || type === 'delta'
                  return <td key={columnIndex} className={numeric ? 'dshui-table-num' : undefined}>{formatCell(value)}</td>
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function renderKeyValue(node: DshUiNode, key: number): ReactNode {
  const pairs = asArray(node.pairs).map(pair => asRecord(pair))
  return (
    <dl key={key} className="dshui-kv">
      {pairs.map((pair, index) => (
        <div key={index} className="dshui-kv-row">
          <dt>{asString(pair.key)}</dt>
          <dd>{asString(pair.value)}</dd>
        </div>
      ))}
    </dl>
  )
}

function renderSteps(node: DshUiNode, key: number): ReactNode {
  const steps = asArray(node.steps).map(step => asRecord(step))
  const current = typeof node.current === 'number' ? node.current : undefined
  return (
    <ol key={key} className="dshui-steps">
      {steps.map((step, index) => {
        const state = current === undefined ? 'neutral' : index < current ? 'done' : index === current ? 'current' : 'todo'
        return (
          <li key={index} className="dshui-step" data-state={state}>
            <span className="dshui-step-index" aria-hidden="true">{index + 1}</span>
            <div className="dshui-step-body">
              <div className="dshui-step-title">{asString(step.title)}</div>
              {typeof step.desc === 'string' && step.desc !== '' ? <div className="dshui-step-desc">{step.desc}</div> : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function renderList(node: DshUiNode, key: number, t: DshUiTranslate): ReactNode {
  const items = asArray(node.items)
  return (
    <ul key={key} className="dshui-list">
      {items.map((item, index) => {
        if (typeof item === 'string') return <li key={index}>{item}</li>
        const record = asRecord(item)
        if (typeof record.type === 'string') return <li key={index} className="dshui-list-node">{renderNode(record, index, t)}</li>
        return (
          <li key={index}>
            <span className="dshui-list-title">{asString(record.title)}</span>
            {typeof record.desc === 'string' && record.desc !== '' ? <div className="dshui-list-desc">{record.desc}</div> : null}
          </li>
        )
      })}
    </ul>
  )
}

function renderCard(node: DshUiNode, key: number, t: DshUiTranslate): ReactNode {
  const tone = typeof node.tone === 'string' ? node.tone : 'neutral'
  const eyebrow = asString(node.eyebrow)
  const title = asString(node.title)
  return (
    <div key={key} className="dshui-card" data-tone={tone}>
      {eyebrow !== '' || title !== '' ? (
        <div className="dshui-card-head">
          {eyebrow === '' ? null : <div className="dshui-card-eyebrow">{eyebrow}</div>}
          {title === '' ? null : <div className="dshui-card-title">{title}</div>}
        </div>
      ) : null}
      <div className="dshui-card-body">{renderChildren(node.items, t)}</div>
    </div>
  )
}

function Sparkline({ values }: { values: number[] }): ReactNode {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const points = values.map((value, index) => `${(index / (values.length - 1)) * 64},${18 - ((value - min) / span) * 16}`).join(' ')
  return (
    <svg className="dshui-spark" viewBox="0 0 64 18" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function renderStat(node: DshUiNode, key: number): ReactNode {
  const delta = asString(node.delta)
  const spark = asArray(node.spark).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  const negative = delta.startsWith('-')
  return (
    <div key={key} className="dshui-stat" data-size={node.size === 'hero' ? 'hero' : undefined}>
      <div className="dshui-stat-label">{asString(node.label)}</div>
      <div className="dshui-stat-value">{asString(node.value)}</div>
      {delta === '' ? null : <div className="dshui-stat-delta" data-sign={negative ? 'down' : 'up'}>{delta}</div>}
      {spark.length > 1 ? <Sparkline values={spark} /> : null}
    </div>
  )
}

function renderBadge(node: DshUiNode, key: number): ReactNode {
  return <span key={key} className="dshui-badge" data-tone={typeof node.tone === 'string' ? node.tone : 'accent'}>{asString(node.label)}</span>
}

function renderProgress(node: DshUiNode, key: number): ReactNode {
  const value = clamp(asNumber(node.value, 0), 0, 100)
  const label = asString(node.label)
  const valueLabel = asString(node.valueLabel) || `${Math.round(value)}%`
  if (node.variant === 'ring') {
    return (
      <div key={key} className="dshui-progress dshui-progress--ring">
        <div className="dshui-progress-ring" style={{ background: `conic-gradient(var(--dsw-alias-brand-primary, #3b82f6) ${value}%, var(--dsw-alias-border-l2, #e5e7eb) 0)` }}>
          <span className="dshui-progress-ring-value">{valueLabel}</span>
        </div>
        {label === '' ? null : <div className="dshui-progress-label">{label}</div>}
      </div>
    )
  }
  const target = typeof node.target === 'number' ? clamp(node.target, 0, 100) : undefined
  return (
    <div key={key} className="dshui-progress">
      {label === '' && valueLabel === '' ? null : (
        <div className="dshui-progress-head">
          <span className="dshui-progress-label">{label}</span>
          <span className="dshui-progress-value">{valueLabel}</span>
        </div>
      )}
      <div className="dshui-progress-track">
        <div className="dshui-progress-fill" style={{ width: `${value}%` }} />
        {target === undefined ? null : <div className="dshui-progress-target" style={{ left: `${target}%` }} title={`${target}%`} />}
      </div>
    </div>
  )
}

function chartData(raw: unknown): Array<{ label: string; value: number; color?: string }> {
  return asArray(raw).map((item) => {
    const record = asRecord(item)
    return {
      label: asString(record.label),
      value: typeof record.value === 'number' && Number.isFinite(record.value) ? record.value : 0,
      ...(typeof record.color === 'string' ? { color: record.color } : {}),
    }
  })
}

function BarsChart({ data }: { data: Array<{ label: string; value: number; color?: string }> }): ReactNode {
  const max = Math.max(1, ...data.map(datum => datum.value))
  return (
    <div className="dshui-chart" data-kind="bars">
      <div className="dshui-chart-bars">
        {data.map((datum, index) => (
          <div key={index} className="dshui-chart-col" title={`${datum.label}: ${datum.value}`}>
            <span className="dshui-chart-value">{datum.value}</span>
            <span
              className="dshui-chart-bar"
              style={{ height: `${Math.max(2, (Math.max(0, datum.value) / max) * 100)}%`, background: datum.color ?? CHART_COLORS[0] }}
            />
          </div>
        ))}
      </div>
      <div className="dshui-chart-labels">
        {data.map((datum, index) => <span key={index}>{datum.label}</span>)}
      </div>
    </div>
  )
}

function HorizontalBarsChart({ data }: { data: Array<{ label: string; value: number; color?: string }> }): ReactNode {
  const max = Math.max(1, ...data.map(datum => datum.value))
  return (
    <div className="dshui-chart" data-kind="hbar">
      {data.map((datum, index) => (
        <div key={index} className="dshui-hbar">
          <span className="dshui-hbar-label">{datum.label}</span>
          <span className="dshui-hbar-track">
            <span className="dshui-hbar-fill" style={{ width: `${Math.max(1, (Math.max(0, datum.value) / max) * 100)}%`, background: datum.color ?? CHART_COLORS[0] }} />
          </span>
          <span className="dshui-hbar-value">{datum.value}</span>
        </div>
      ))}
    </div>
  )
}

function LineChart({ series }: { series: Array<{ label: string; color?: string; data: Array<{ label: string; value: number }> }> }): ReactNode {
  const all = series.flatMap(item => item.data.map(datum => datum.value))
  if (all.length === 0) return <div className="dshui-chart-empty">—</div>
  const min = Math.min(0, ...all)
  const max = Math.max(1, ...all)
  const span = max - min || 1
  const width = 300
  const height = 90
  const pointsFor = (data: Array<{ value: number }>): string => data
    .map((datum, index) => `${data.length <= 1 ? width / 2 : (index / (data.length - 1)) * width},${height - ((datum.value - min) / span) * height}`)
    .join(' ')
  const labels = series[0]?.data.map(datum => datum.label) ?? []
  return (
    <div className="dshui-chart" data-kind="line">
      {series.length > 1 ? (
        <div className="dshui-chart-legend">
          {series.map((item, index) => (
            <span key={index} className="dshui-chart-legend-item">
              <span className="dshui-chart-dot" style={{ background: item.color ?? CHART_COLORS[index % CHART_COLORS.length] }} />
              {item.label}
            </span>
          ))}
        </div>
      ) : null}
      <svg className="dshui-chart-line" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={series.map(item => item.label).filter(Boolean).join(', ')}>
        {series.map((item, index) => (
          <polyline
            key={index}
            points={pointsFor(item.data)}
            fill="none"
            stroke={item.color ?? CHART_COLORS[index % CHART_COLORS.length]}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <div className="dshui-chart-labels">
        {labels.map((label, index) => <span key={index}>{label}</span>)}
      </div>
    </div>
  )
}

function DonutChart({ data }: { data: Array<{ label: string; value: number; color?: string }> }): ReactNode {
  const positive = data.map(datum => ({ ...datum, value: Math.max(0, datum.value) }))
  const total = positive.reduce((sum, datum) => sum + datum.value, 0)
  if (total <= 0) return <div className="dshui-chart-empty">—</div>
  let acc = 0
  const stops = positive.map((datum, index) => {
    const from = (acc / total) * 100
    acc += datum.value
    const to = (acc / total) * 100
    return `${datum.color ?? CHART_COLORS[index % CHART_COLORS.length]} ${from}% ${to}%`
  }).join(', ')
  return (
    <div className="dshui-chart dshui-donut-wrap" data-kind="donut">
      <div className="dshui-donut" style={{ background: `conic-gradient(${stops})` }}>
        <span className="dshui-donut-hole">{total}</span>
      </div>
      <div className="dshui-donut-legend">
        {positive.map((datum, index) => (
          <div key={index} className="dshui-donut-legend-row">
            <span className="dshui-chart-dot" style={{ background: datum.color ?? CHART_COLORS[index % CHART_COLORS.length] }} />
            <span className="dshui-donut-legend-label">{datum.label}</span>
            <span className="dshui-donut-legend-value">{datum.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function renderChart(node: DshUiNode, key: number): ReactNode {
  const kind = node.kind === 'line' || node.kind === 'donut' ? node.kind : 'bars'
  const data = chartData(node.data)
  const series = asArray(node.series).map(item => {
    const record = asRecord(item)
    return {
      label: asString(record.label),
      ...(typeof record.color === 'string' ? { color: record.color } : {}),
      data: chartData(record.data),
    }
  })
  if (kind === 'donut') return <div key={key}>{<DonutChart data={data} />}</div>
  if (kind === 'line') {
    const lines = series.length > 0 ? series : [{ label: '', data }]
    return <div key={key}>{<LineChart series={lines} />}</div>
  }
  if (node.horizontal === true) return <div key={key}>{<HorizontalBarsChart data={data} />}</div>
  if (series.length > 0) {
    return (
      <div key={key} className="dshui-chart-group">
        {series.map((item, index) => (
          <div key={index} className="dshui-chart-series">
            <div className="dshui-chart-series-label">{item.label}</div>
            <BarsChart data={item.data} />
          </div>
        ))}
      </div>
    )
  }
  return <div key={key}>{<BarsChart data={data} />}</div>
}

function renderText(node: DshUiNode, key: number): ReactNode {
  return (
    <p key={key} className="dshui-text" data-size={typeof node.size === 'string' ? node.size : undefined} data-tone={typeof node.tone === 'string' ? node.tone : undefined}>
      {asString(node.content)}
    </p>
  )
}

function renderHero(node: DshUiNode, key: number): ReactNode {
  const tone = typeof node.tone === 'string' ? node.tone : 'accent'
  return (
    <div key={key} className="dshui-hero" data-tone={tone}>
      {typeof node.label === 'string' && node.label !== '' ? <div className="dshui-hero-label">{node.label}</div> : null}
      {typeof node.value === 'string' && node.value !== '' ? <div className="dshui-hero-value">{node.value}</div> : null}
      <div className="dshui-hero-title">{asString(node.title)}</div>
      {typeof node.subtitle === 'string' && node.subtitle !== '' ? <div className="dshui-hero-subtitle">{node.subtitle}</div> : null}
      {typeof node.delta === 'string' && node.delta !== '' ? <div className="dshui-stat-delta" data-sign={node.delta.startsWith('-') ? 'down' : 'up'}>{node.delta}</div> : null}
    </div>
  )
}
