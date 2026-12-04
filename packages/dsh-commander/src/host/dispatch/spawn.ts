// 提交（确认后执行）：create/attach 会话 → capability auto（new 一律筛选）→ prompt。
// 契约：m1-contract-patch §1.6；session.create 二选一（M0-H1 合同）；prompt 保留 receiver + AbortSignal（M0 教训）。
// 2026-11-26 起：工作会话首条消息 = 指挥官给的 prompt，Host 原样透传（零拼接、零截断，见 dispatch-prompt-passthrough.md）。
import type { CordisContext, SessionControllerService } from '../dsh-types.ts'
import type { CapabilityPlan, TaskRecord, WorkspacePermissionPreset } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'
import type { ConfirmationCandidate } from './candidates.ts'
import { runAutoCapability } from './capability.ts'
import { applyPermissionPreset } from '../session/permission.ts'

export type SpawnErrorCode =
  | 'session_create_failed'
  | 'delivery_failed'
  | 'invalid_target'
  | 'unknown_task'
  | 'permission_service_missing'
  | 'permission_preset_unknown'
  | 'permission_apply_failed'

export interface SpawnInput {
  ctx: CordisContext
  stores: StoreSet
  task: TaskRecord
  decisionId: string
  target: ConfirmationCandidate
  requestId: string
  /** 指挥官写好的工作会话首条消息全文（原样投递）。 */
  prompt: string
  /** 新会话标题（仅 mode=new 时使用；attach 忽略，永不改已有会话标题）。 */
  sessionTitle?: string
  /**
   * 仅 mode=new 生效的权限预设。当前 C 方案由工作区配置提供；
   * 预留该字段便于后续 per-dispatch 覆盖（B 方案），attach 一律忽略。
   */
  permissionPreset?: WorkspacePermissionPreset
  capabilityNeeds?: string[]
  now?: () => number
  /** 测试注入：会话创建/prompt。 */
  controllerOverride?: SessionControllerService
  panelOverride?: unknown
  /** 测试注入：能力重试退避，避免真实等待。 */
  capabilitySleep?: (ms: number) => Promise<void>
}

export interface SpawnResult {
  ok: true
  sessionId: string
  sessionCreated: boolean
  capabilities?: CapabilityPlan
  /** 实际投递的原文（= 输入 prompt）。 */
  prompt: string
}

export interface SpawnFailure {
  ok: false
  code: SpawnErrorCode
  message: string
  sessionId?: string
}

const controllerOf = (ctx: CordisContext, override?: SessionControllerService): SessionControllerService | undefined =>
  override ?? (ctx.get('sessionController') as SessionControllerService | undefined)

/** 新会话标题的 rename 超时：标题是展示层产物，慢了就放弃，不拖住派发。 */
const SESSION_TITLE_RENAME_TIMEOUT_MS = 3_000

const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })

/** 构造能力面板 rank 的 draft（draft = 任务目标 + 能力需求建议；与派发消息无关）。 */
export function capabilityDraft(task: Pick<TaskRecord, 'title' | 'goal'>, capabilityNeeds: string[] | undefined): string {
  const needs = (capabilityNeeds ?? []).slice(0, 10).join('；')
  return needs === '' ? `${task.title}\n${task.goal}` : `${task.title}\n${task.goal}\n能力需求：${needs}`
}

/** 提交一次派发（由 service 在确认后调用，不写 dispatches/task 状态——service 负责落盘）。 */
export async function spawnDispatch(input: SpawnInput): Promise<SpawnResult | SpawnFailure> {
  const controller = controllerOf(input.ctx, input.controllerOverride)
  if (controller === undefined || typeof controller.create !== 'function' || typeof controller.prompt !== 'function') {
    return { ok: false, code: 'session_create_failed', message: 'sessionController is unavailable' }
  }
  const now = input.now ?? (() => Date.now())
  let sessionId = input.target.sessionId ?? ''
  let sessionCreated = false
  let capabilities: CapabilityPlan | undefined
  if (input.target.mode === 'new') {
    try {
      const created = await controller.create({
        ...(input.target.workspaceId !== '' ? { workspaceId: input.target.workspaceId } : {}),
      })
      const createdId = created?.sessionId ?? created?.id
      if (typeof createdId !== 'string' || createdId === '') return { ok: false, code: 'session_create_failed', message: 'sessionController.create returned no sessionId' }
      sessionId = createdId
      sessionCreated = true
    } catch (error) {
      return { ok: false, code: 'session_create_failed', message: String((error as Error)?.message ?? error).slice(0, 300) }
    }
    // C 方案：工作区固定权限模式。只在 create 成功后、首条 prompt 前写一次；
    // 字段缺省 = 不设置，完全不做 set（沿用宿主默认）；attach 不进这个分支。
    const permissionPreset = input.permissionPreset
      ?? (input.target.workspaceId !== '' ? input.stores.workspaces.get(input.target.workspaceId)?.permissionPreset : undefined)
    if (permissionPreset !== undefined) {
      const applied = applyPermissionPreset({ ctx: input.ctx, sessionId, preset: permissionPreset })
      if (!applied.ok) {
        return { ok: false, code: applied.code, message: applied.message, sessionId }
      }
    }
    // 新会话标题：create 不接受 title（见 rotation 补丁 §5.4），另调 rename 以 user 来源钉住，
    // 后续首次用户消息触发的自动标题不会覆盖。失败/旧宿主无 rename 只 warn，不阻断派发。
    const rename = controller.rename
    if (input.sessionTitle !== undefined && rename !== undefined) {
      try {
        await withTimeout(
          rename.call(controller, { sessionId, title: input.sessionTitle }),
          SESSION_TITLE_RENAME_TIMEOUT_MS,
          'session rename',
        )
      } catch (error) {
        input.ctx.logger?.warn?.(`[commander] dispatch session title rename failed: ${String((error as Error)?.message ?? error)}`)
      }
    }
    // v0.2.9：所有新会话派发都必须走能力筛选（workspace capabilityPolicy 不再作为开关；
    // 失败 3 次才回退该工作区默认能力，见 capability.ts）。
    const capability = await runAutoCapability({
      ctx: input.ctx,
      sessionId,
      draft: capabilityDraft(input.task, input.capabilityNeeds ?? input.task.capabilityNeeds),
      ...(input.target.workspacePath !== '' ? { cwd: input.target.workspacePath } : {}),
      policy: 'auto',
      now,
      ...(input.panelOverride !== undefined ? { panelOverride: input.panelOverride } : {}),
      ...(input.capabilitySleep !== undefined ? { sleep: input.capabilitySleep } : {}),
    })
    capabilities = capability.plan
  } else if (sessionId === '') {
    return { ok: false, code: 'invalid_target', message: 'attach target requires sessionId' }
  }
  try {
    // 原样投递：不拼模板、不加前后缀、不截断（用户 2026-11-26 口径）。
    const result = await controller.prompt(
      { requestId: input.requestId, sessionId, mode: 'queue', content: [{ type: 'text', text: input.prompt }] },
      new AbortController().signal,
    )
    if (result?.accepted !== true) {
      return { ok: false, code: 'delivery_failed', message: String(result?.error?.message ?? 'prompt was not accepted').slice(0, 300), sessionId }
    }
  } catch (error) {
    return { ok: false, code: 'delivery_failed', message: String((error as Error)?.message ?? error).slice(0, 300), sessionId }
  }
  return { ok: true, sessionId, sessionCreated, ...(capabilities !== undefined ? { capabilities } : {}), prompt: input.prompt }
}
