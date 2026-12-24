// 待验收卡「角标 + 底部关键词」的纯函数：verdict 派生 + 关键词截断/校验。
// 契约：角标 verdict 由快照里已有的验收计数 / reportPending / reportOutcome 派生（系统算，不由模型写）；
// 关键词来自 commander_task_report 落库的 reportSummary.conclusionTags（旧记录没有 → 不显示关键词）。
import type { ConclusionTagView, ConclusionTone, TaskView } from './types.ts'

/** 与 Host 的 CONCLUSION_TAGS_MAX 一致：最多 5 个；客户端再 slice 一次只作旧 Host 防御。 */
export const CONCLUSION_TAG_LIMIT = 5

export type ConclusionVerdictKey = 'pending' | 'empty' | 'gap' | 'partial' | 'ok'
export type ConclusionVerdictTone = ConclusionTone | 'pending'
export type ConclusionVerdictIcon = 'check' | 'bang' | 'clock' | 'half' | 'dash'

export interface ConclusionVerdictView {
  key: ConclusionVerdictKey
  tone: ConclusionVerdictTone
  icon: ConclusionVerdictIcon
  /** i18n key：完整文案（详情/无障碍） */
  labelKey: string
  /** i18n key：角标短文案 */
  shortKey: string
  /** i18n key：证据口径说明（tooltip） */
  tipKey: string
  /** 文案占位：n = 缺证据条数，total = 验收项总数 */
  vars: Record<string, string>
}

const CONCLUSION_TONES: readonly ConclusionTone[] = ['positive', 'neutral', 'warn', 'risk']

const isConclusionTone = (value: unknown): value is ConclusionTone =>
  typeof value === 'string' && (CONCLUSION_TONES as readonly string[]).includes(value)

/**
 * 取当前轮结论关键词（最多 5 个）。旧记录 / 旧 Host 没有 `conclusionTags` → 返回 []（不显示关键词、不显示占位）。
 * 对异常数据保守处理：非法项跳过、非法 tone 兜底 neutral；正常路径（Host 已归一化）不会走到这些分支。
 */
export function conclusionTagsOf(task: Pick<TaskView, 'conclusionTags'>): ConclusionTagView[] {
  const raw = task.conclusionTags
  if (!Array.isArray(raw)) return []
  const out: ConclusionTagView[] = []
  for (const item of raw) {
    if (out.length >= CONCLUSION_TAG_LIMIT) break
    if (item === null || typeof item !== 'object' || typeof item.text !== 'string') continue
    const text = item.text.trim()
    if (text === '') continue
    out.push({ text, tone: isConclusionTone(item.tone) ? item.tone : 'neutral' })
  }
  return out
}

/**
 * 验收结论角标（C 方案右上角）的分支。按优先级：
 * 待报（reportPending）→ 无验收项 → 缺证据 → 部分交付（reportOutcome=partial）→ 证据 N/N。
 * 只读既有字段；不改变任何验收状态、不替人验收。
 */
export function conclusionVerdictOf(
  task: Pick<TaskView, 'acceptanceCount' | 'evidenceInsufficientCount' | 'reportPending' | 'reportOutcome'>,
): ConclusionVerdictView {
  if (task.reportPending !== undefined && task.reportPending !== null) {
    return {
      key: 'pending', tone: 'pending', icon: 'clock',
      labelKey: 'board.conclusion.verdict.pending',
      shortKey: 'board.conclusion.verdict.pendingShort',
      tipKey: 'board.conclusion.tip.pending',
      vars: {},
    }
  }
  const total = typeof task.acceptanceCount === 'number' && Number.isFinite(task.acceptanceCount) && task.acceptanceCount > 0
    ? task.acceptanceCount
    : 0
  if (total === 0) {
    return {
      key: 'empty', tone: 'neutral', icon: 'dash',
      labelKey: 'board.conclusion.verdict.empty',
      shortKey: 'board.conclusion.verdict.emptyShort',
      tipKey: 'board.conclusion.tip.empty',
      vars: {},
    }
  }
  const missing = typeof task.evidenceInsufficientCount === 'number' && Number.isFinite(task.evidenceInsufficientCount)
    ? Math.max(0, Math.min(total, Math.trunc(task.evidenceInsufficientCount)))
    : 0
  if (missing > 0) {
    return {
      key: 'gap', tone: 'risk', icon: 'bang',
      labelKey: 'board.conclusion.verdict.gap',
      shortKey: 'board.conclusion.verdict.gapShort',
      tipKey: 'board.conclusion.tip.gap',
      vars: { n: String(missing), total: String(total) },
    }
  }
  if (task.reportOutcome === 'partial') {
    return {
      key: 'partial', tone: 'warn', icon: 'half',
      labelKey: 'board.conclusion.verdict.partial',
      shortKey: 'board.conclusion.verdict.partialShort',
      tipKey: 'board.conclusion.tip.partial',
      vars: {},
    }
  }
  return {
    key: 'ok', tone: 'positive', icon: 'check',
    labelKey: 'board.conclusion.verdict.ok',
    shortKey: 'board.conclusion.verdict.okShort',
    tipKey: 'board.conclusion.tip.ok',
    vars: { total: String(total) },
  }
}
