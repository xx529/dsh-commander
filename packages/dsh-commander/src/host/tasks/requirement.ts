// 任务「需求」归属名（2026-12-07）：单值、可选，只存名称不建实体。
// 归一化口径写进 docs/architecture/task-requirement-contract-patch.md §1：
// trim → 连续空白压成一个空格 → 空串等同未设置；超限拒绝，不截断。
import { REQUIREMENT_MAX } from '../config.ts'

export type NormalizedRequirement =
  | { ok: true; value: string | undefined }
  | { ok: false; message: string }

/**
 * 归一化工具入参/看板 PATCH 的 requirement。
 * - `undefined` / `null`：未提供（保持旧值/不写入），不是清空。
 * - `''` 或纯空白：显式清空 → `value: undefined`。
 * - 非字符串：拒绝（不隐式 String()，避免 `[object Object]` 落库）。
 */
export function normalizeRequirement(value: unknown): NormalizedRequirement {
  if (value === undefined || value === null) return { ok: true, value: undefined }
  if (typeof value !== 'string') return { ok: false, message: 'requirement must be a string' }
  const normalized = value.trim().replace(/\s+/gu, ' ')
  if (normalized === '') return { ok: true, value: undefined }
  if (normalized.length > REQUIREMENT_MAX) {
    return { ok: false, message: `requirement length must be 1..${String(REQUIREMENT_MAX)} after trimming` }
  }
  return { ok: true, value: normalized }
}

/** 关系/分组用的比较键：与写入时同一归一化，空串视为无归属。 */
export function requirementKey(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const normalized = value.trim().replace(/\s+/gu, ' ')
  return normalized === '' ? undefined : normalized
}
