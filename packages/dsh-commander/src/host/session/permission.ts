// 工作区固定权限模式（C 方案）：只在 mode=new 派发、会话创建成功后、首条 prompt 之前写一次。
// 未配置（字段缺省）时完全不做 set —— 用户 2026-12-04 决策：沿用宿主默认。
// attach 不调用：沿用会话现有策略。软依赖 permissionPresets，形状由 dsh-types 描述。
import type { AgentsService, CordisContext, PermissionPresetsService } from '../dsh-types.ts'
import type { WorkspacePermissionPreset } from '../schema.ts'

export type PermissionApplyCode =
  | 'permission_service_missing'
  | 'permission_preset_unknown'
  | 'permission_apply_failed'

export type PermissionApplyResult =
  | { ok: true; preset: string }
  | { ok: false; code: PermissionApplyCode; message: string }

const messageOf = (error: unknown): string =>
  String((error as Error)?.message ?? error).slice(0, 300)

/**
 * 给刚创建的会话写入工作区配置的权限预设。
 * 失败必须由调用方按派发失败处理（fail-closed）：不能在用户以为设置了只读时让会话跑在更宽的默认策略上。
 * @param input.ctx Host Cordis 上下文（软依赖 permissionPresets / agents）
 * @param input.sessionId 新建会话 id（create 返回）
 * @param input.preset 工作区记录上的 permissionPreset
 */
export function applyPermissionPreset(input: {
  ctx: CordisContext
  sessionId: string
  preset: WorkspacePermissionPreset
}): PermissionApplyResult {
  const service = input.ctx.get('permissionPresets') as Partial<PermissionPresetsService> | undefined
  if (service === undefined || typeof service.resolve !== 'function' || typeof service.set !== 'function') {
    return {
      ok: false,
      code: 'permission_service_missing',
      message: 'permissionPresets service is unavailable; cannot apply the workspace permission preset',
    }
  }
  // 先校验预设名，未知时不要继续（也不要在建会话之后才发现名字错了）。
  try {
    service.resolve(input.preset)
  } catch (error) {
    return {
      ok: false,
      code: 'permission_preset_unknown',
      message: `unknown permission preset '${input.preset}': ${messageOf(error)}`,
    }
  }
  const agent = (input.ctx.get('agents') as AgentsService | undefined)?.get?.(input.sessionId)
  const session = (agent as { session?: unknown } | undefined)?.session
  if (session === undefined || session === null) {
    return {
      ok: false,
      code: 'permission_apply_failed',
      message: `new session '${input.sessionId}' has no live session to apply permission preset '${input.preset}'`,
    }
  }
  try {
    service.set(session, input.preset)
  } catch (error) {
    return {
      ok: false,
      code: 'permission_apply_failed',
      message: `failed to apply permission preset '${input.preset}': ${messageOf(error)}`,
    }
  }
  return { ok: true, preset: input.preset }
}
