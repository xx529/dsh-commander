/**
 * `settings.section` entry — v4 production layout.
 *
 * Layout B: a page header, five top tabs and a single card column, mounted in
 * the host settings page's content column. There is no second navigation rail.
 * Every colour comes from a DSH theme alias token; every write still goes
 * through the existing Host routes.
 *
 * v4 decisions that this file owns:
 * - the commander module has no model/reasoning surface and no save surface:
 *   acceptance is human-only, so there is no commander acceptance switch;
 * - the capability dropdown is disabled (select + both options) when the Host
 *   reports `capabilityPanel: 'absent'`, while a stored `auto` stays visible;
 * - workspaces are compact rows whose summary expands in place;
 * - timeouts are one field per row;
 * - “rotate now” is a secondary button in the binding card's right-hand side.
 */
import * as React from 'react'
import type { ReactNode } from 'react'
import type { BindingRequest, ConfigPatch, ConfigView, SessionOptionView, UiConfig, WorkspacePermissionPreset, WorkspaceView, WriteResult } from './types'
import {
  describeBindingFailure, formatRelativeActivity, formatSessionCreatedAt, isUnnamedSession, sessionDisplayTitle,
  shortSessionId,
} from './session-display'
import type { CommanderStore } from './store'
import {
  INJECTION_TEXT_MAX_DEFAULT,
  INJECTION_TEXT_MAX_LIMIT,
  INJECTION_TEXT_MAX_MIN,
  INJECTION_TEXT_MAX_RECOMMENDED_MAX,
  INJECTION_TEXT_MAX_RECOMMENDED_MIN,
  defaultJevConfig,
  normalizeWorkspacePermissionPreset,
} from './state'
import { STYLES } from './styles'

/** Face the plugin injects into the settings section entry. */
export interface SettingsInjected {
  store: CommanderStore
  t: (key: string) => string
  /** R1：打开某一任（含 retired）指挥官的 DSH 会话；宿主不提供时只展示不可点。 */
  openSession?: (sessionId: string) => void
}

/** Props received by the slot entry: only the inject face. */
export type CommanderSettingsProps = SettingsInjected

type SettingsModule = 'commander' | 'rotation' | 'workspace' | 'dispatch' | 'appearance'

interface ModuleDefinition {
  id: SettingsModule
  labelKey: string
  descKey: string
}

/** The five v4 modules, in tab order. */
const MODULES: readonly ModuleDefinition[] = [
  { id: 'commander', labelKey: 'settings.group.commander', descKey: 'settings.module.commander.desc' },
  { id: 'rotation', labelKey: 'settings.group.rotation', descKey: 'settings.module.rotation.desc' },
  { id: 'workspace', labelKey: 'settings.group.workspace', descKey: 'settings.module.workspace.desc' },
  { id: 'dispatch', labelKey: 'settings.group.jev', descKey: 'settings.module.dispatch.desc' },
  { id: 'appearance', labelKey: 'settings.group.appearance', descKey: 'settings.module.appearance.desc' },
]

/** Local draft of one workspace row (mirrors `WorkspaceView` but fully editable). */
interface WorkspaceDraft {
  id: string
  name: string
  path: string
  allowed: boolean
  summary: string
  policy: 'inherit' | 'auto'
  /** '' = 不设置（沿用宿主默认）。 */
  permissionPreset: '' | WorkspacePermissionPreset
}

interface JevForm {
  endpoint: string
  model: string
  apiKeyEnv: string
  workspaceThreshold: number
  sessionThreshold: number
  timeoutMs: number
  autoDispatch: boolean
  /** 派发确认超时（分钟）；只影响提醒阈值，不自动派发。 */
  confirmTimeoutMinutes: number
}

interface UiForm {
  theme: 'follow' | 'light' | 'dark'
  entryEnabled: boolean
  nativeShell: boolean
  orbActivity: 'off' | 'f'
  orbIncludeQueued: boolean
}

/** 依赖默认档位草稿（board 段）。 */
interface BoardForm {
  dependencyDefaultMode: 'done' | 'report'
}

/** 「截断最大字符数」草稿（injection 段；Unicode 码点）。 */
interface InjectionForm {
  maxChars: number
}

/** R1：轮换草稿（generation/generationStartedAt 由 Host 管理，不在这里编辑）。 */
interface RotationForm {
  enabled: boolean
  periodDays: number
  includeUserTail: boolean
  toolAudit: boolean
  /** R7：上下文用量达到阈值时轮换（默认 false）。 */
  contextThresholdEnabled: boolean
  /** R7：上下文用量阈值（1..99 整数百分比，默认 80）。 */
  contextThresholdPct: number
}

interface Baselines {
  rotation: RotationForm
  jev: JevForm
  ui: UiForm
  board: BoardForm
  injection: InjectionForm
  workspaces: WorkspaceDraft[]
}

interface GroupResult {
  kind: 'ok' | 'error'
  text: string
}

/** Local result of one `POST /commander/jev/test` probe (key never displayed). */
interface JevTestState {
  kind: 'ok' | 'error'
  latencyMs?: number
  model?: string
  code?: string
  message?: string
}

function initialJevForm(): JevForm {
  const defaults = defaultJevConfig()
  return {
    endpoint: defaults.endpoint,
    model: defaults.model,
    apiKeyEnv: defaults.apiKeyEnv,
    workspaceThreshold: defaults.workspaceThreshold,
    sessionThreshold: defaults.sessionThreshold,
    timeoutMs: defaults.timeoutMs,
    autoDispatch: defaults.autoDispatch,
    confirmTimeoutMinutes: defaults.confirmTimeoutMinutes,
  }
}

const DEFAULT_ROTATION: RotationForm = {
  enabled: false,
  periodDays: 1,
  includeUserTail: true,
  toolAudit: true,
  contextThresholdEnabled: false,
  contextThresholdPct: 80,
}
const DEFAULT_UI: UiForm = { theme: 'follow', entryEnabled: true, nativeShell: true, orbActivity: 'f', orbIncludeQueued: false }
const DEFAULT_BOARD: BoardForm = { dependencyDefaultMode: 'done' }
const DEFAULT_INJECTION: InjectionForm = { maxChars: INJECTION_TEXT_MAX_DEFAULT }

/** Render the v4 commander settings page. */
export function CommanderSettingsSection({ store, t, openSession }: CommanderSettingsProps): ReactNode {
  const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)

  const [activeModule, setActiveModule] = React.useState<SettingsModule>('commander')
  const [commanderWorkspaceId, setCommanderWorkspaceId] = React.useState('')
  const [jevForm, setJevForm] = React.useState<JevForm>(initialJevForm)
  const [uiForm, setUiForm] = React.useState<UiForm>(DEFAULT_UI)
  const [boardForm, setBoardForm] = React.useState<BoardForm>(DEFAULT_BOARD)
  const [injectionForm, setInjectionForm] = React.useState<InjectionForm>(DEFAULT_INJECTION)
  const [rotationForm, setRotationForm] = React.useState<RotationForm>(DEFAULT_ROTATION)
  const [workspaces, setWorkspaces] = React.useState<WorkspaceDraft[]>([])
  const [expandedWorkspaces, setExpandedWorkspaces] = React.useState<Record<string, boolean>>({})
  const [baselines, setBaselines] = React.useState<Baselines>(() => ({
    rotation: { ...DEFAULT_ROTATION },
    jev: initialJevForm(),
    ui: { ...DEFAULT_UI },
    board: { ...DEFAULT_BOARD },
    injection: { ...DEFAULT_INJECTION },
    workspaces: [],
  }))

  const [savingGroup, setSavingGroup] = React.useState('')
  const [results, setResults] = React.useState<Record<string, GroupResult>>({})
  const [injectionResult, setInjectionResult] = React.useState<GroupResult | undefined>(undefined)
  const [savedAt, setSavedAt] = React.useState<Partial<Record<SettingsModule, number>>>({})
  const [testingJev, setTestingJev] = React.useState(false)
  const [testResult, setTestResult] = React.useState<JevTestState | null>(null)
  const [rebindingSession, setRebindingSession] = React.useState('')

  const [selectOpen, setSelectOpen] = React.useState(false)
  const [selectPhase, setSelectPhase] = React.useState<'idle' | 'loading' | 'ready' | 'error' | 'missing'>('idle')
  const [selectRows, setSelectRows] = React.useState<SessionOptionView[]>([])
  const [selectedSessionId, setSelectedSessionId] = React.useState('')
  const [selectError, setSelectError] = React.useState('')
  const [selectTruncated, setSelectTruncated] = React.useState(false)

  const configApplied = React.useRef(false)
  const workspacesDirty = React.useRef(false)
  const settingsScroll = React.useRef<HTMLDivElement>(null)

  // Read the current config once (the store reports configLoaded either way).
  React.useEffect(() => {
    void store.loadConfig()
  }, [store])

  // 工作区没有单独接口：state.workspaces 只来自页面级 store 的整帧 snapshot（SSE）。
  // 关闭再打开设置只是重新挂载本组件（DSH SettingsRoot 的 {open && …}），不会自动重读，
  // 重开仍复用同一份旧 store。挂载时主动拉一次整帧快照，避免错过一次 snapshot 广播
  // 或被 rev 守卫丢弃后，要等到下次偶然的整帧快照/刷新页面才看见最新值。
  React.useEffect(() => {
    void store.refresh()
  }, [store])

  React.useEffect(() => {
    if (!state.configLoaded || configApplied.current) return
    configApplied.current = true
    const config = state.config
    const nextJev: JevForm = {
      endpoint: config?.jev?.endpoint ?? jevForm.endpoint,
      model: config?.jev?.model ?? jevForm.model,
      apiKeyEnv: config?.jev?.apiKeyEnv ?? jevForm.apiKeyEnv,
      workspaceThreshold: typeof config?.jev?.workspaceThreshold === 'number' ? config.jev.workspaceThreshold : jevForm.workspaceThreshold,
      sessionThreshold: typeof config?.jev?.sessionThreshold === 'number' ? config.jev.sessionThreshold : jevForm.sessionThreshold,
      timeoutMs: typeof config?.jev?.timeoutMs === 'number' ? config.jev.timeoutMs : jevForm.timeoutMs,
      autoDispatch: config?.jev?.autoDispatch === true,
      confirmTimeoutMinutes: typeof config?.jev?.confirmTimeoutMinutes === 'number' ? config.jev.confirmTimeoutMinutes : jevForm.confirmTimeoutMinutes,
    }
    const nextUi: UiForm = {
      theme: mergeTheme(config?.ui, uiForm.theme),
      entryEnabled: config?.ui?.entryEnabled !== false,
      nativeShell: config?.ui?.nativeShell !== false,
      orbActivity: config?.ui?.orbActivity === 'off' ? 'off' : 'f',
      orbIncludeQueued: config?.ui?.orbIncludeQueued === true,
    }
    const nextRotation: RotationForm = {
      enabled: config?.commander?.rotation?.enabled === true,
      periodDays: clampRotationDays(config?.commander?.rotation?.periodDays),
      includeUserTail: config?.commander?.rotation?.includeUserTail !== false,
      toolAudit: config?.commander?.rotation?.toolAudit !== false,
      contextThresholdEnabled: config?.commander?.rotation?.contextThresholdEnabled === true,
      contextThresholdPct: clampContextThresholdPct(config?.commander?.rotation?.contextThresholdPct),
    }
    const nextBoard: BoardForm = {
      dependencyDefaultMode: config?.board?.dependencyDefaultMode === 'report' ? 'report' : 'done',
    }
    const nextInjection: InjectionForm = {
      maxChars: typeof config?.injection?.maxChars === 'number' ? config.injection.maxChars : INJECTION_TEXT_MAX_DEFAULT,
    }
    setJevForm(nextJev)
    setUiForm(nextUi)
    setRotationForm(nextRotation)
    setBoardForm(nextBoard)
    setInjectionForm(nextInjection)
    setCommanderWorkspaceId(current => current !== ''
      ? current
      : (config?.commander?.workspaceId ?? state.binding?.workspaceId ?? ''))
    setBaselines(current => ({ rotation: nextRotation, jev: nextJev, ui: nextUi, board: nextBoard, injection: nextInjection, workspaces: current.workspaces }))
  }, [state.configLoaded, state.config, state.binding?.workspaceId, jevForm, uiForm.theme])

  React.useEffect(() => {
    if (settingsScroll.current !== null) settingsScroll.current.scrollTop = 0
  }, [activeModule])

  const bindingSessionId = state.binding?.sessionId ?? ''
  const bindingWorkspaceId = state.binding?.workspaceId ?? ''
  React.useEffect(() => {
    if (bindingSessionId === '') return
    setCommanderWorkspaceId(bindingWorkspaceId)
  }, [bindingSessionId, bindingWorkspaceId])

  React.useEffect(() => {
    if (workspacesDirty.current) {
      // 工作区被删除/新增时，即使本地有未保存改动也移除已不在列表里的行，避免保存已删除工作区。
      const liveIds = new Set(state.workspaces.map(row => row.id))
      setWorkspaces(current => {
        if (current.every(row => liveIds.has(row.id))) return current
        return current.filter(row => liveIds.has(row.id))
      })
      return
    }
    const rows = state.workspaces.map(toDraft)
    setWorkspaces(rows)
    setBaselines(current => ({ ...current, workspaces: rows }))
  }, [state.workspaces])

  const status = state.commanderStatus
  const rotation = state.rotation ?? null
  const formerCommanders = state.formerCommanders ?? []
  const generation = rotation?.generation ?? 1
  const capabilityAbsent = state.capabilityPanel === 'absent'
  const bound = status === 'bound' && bindingSessionId !== ''

  const rotationDirty = !sameJson(rotationForm, baselines.rotation)
  const workspaceDirty = !sameJson(workspaces, baselines.workspaces)
  const dispatchDirty = !sameJson(jevForm, baselines.jev)
  const appearanceDirty = !sameJson(uiForm, baselines.ui)
  const boardDirty = !sameJson(boardForm, baselines.board)
  const injectionDirty = !sameJson(injectionForm, baselines.injection)
  /** 当前生效值：以 Host GET/PUT 回来的配置为准；未加载时回退默认 8192。 */
  const effectiveInjectionMax = typeof state.config?.injection?.maxChars === 'number'
    ? state.config.injection.maxChars
    : INJECTION_TEXT_MAX_DEFAULT
  const dirtyByModule: Record<SettingsModule, boolean> = {
    // 指挥官模块可保存字段：依赖默认档位 + 截断最大字符数；绑定动作各自即时提交。
    commander: boardDirty || injectionDirty,
    rotation: rotationDirty,
    workspace: workspaceDirty,
    dispatch: dispatchDirty,
    appearance: appearanceDirty,
  }
  const dirtyCount = MODULES.filter(item => dirtyByModule[item.id]).length
  const currentDirty = dirtyByModule[activeModule]
  const activeDefinition: ModuleDefinition = MODULES.find(item => item.id === activeModule)
    ?? { id: 'commander', labelKey: 'settings.group.commander', descKey: 'settings.module.commander.desc' }

  const markSaved = (patch: Partial<Baselines>): void => {
    setBaselines(current => ({ ...current, ...patch }))
  }

  const stampSaved = (module: SettingsModule): void => {
    setSavedAt(current => ({ ...current, [module]: Date.now() }))
  }

  const runSave = async <T,>(
    group: SettingsModule,
    action: () => Promise<WriteResult<T>>,
    onSuccess: () => void,
    successText?: string,
  ): Promise<boolean> => {
    setSavingGroup(group)
    try {
      const result = await action()
      if (result.ok === false) {
        setResults(current => ({
          ...current,
          [group]: { kind: 'error', text: `${t('settings.save.failed')}：${result.failure.code} · ${result.failure.message}` },
        }))
        return false
      }
      onSuccess()
      stampSaved(group)
      const label = t(MODULES.find(item => item.id === group)?.labelKey ?? 'settings.group.commander')
      setResults(current => ({
        ...current,
        [group]: { kind: 'ok', text: successText ?? t('settings.save.savedModule').replace('{name}', label) },
      }))
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setResults(current => ({ ...current, [group]: { kind: 'error', text: `${t('settings.save.failed')}：${message}` } }))
      return false
    } finally {
      setSavingGroup('')
    }
  }

  const saveRotation = (): void => {
    // R7：阈值与 Host 校验一致（1..99 整数），先拦一次给可读提示。
    if (!Number.isInteger(rotationForm.contextThresholdPct)
      || rotationForm.contextThresholdPct < 1
      || rotationForm.contextThresholdPct > 99) {
      setResults(current => ({ ...current, rotation: { kind: 'error', text: t('settings.rotation.contextThresholdError') } }))
      return
    }
    void runSave(
      'rotation',
      () => store.saveConfig({
        commander: {
          rotation: {
            enabled: rotationForm.enabled,
            periodDays: rotationForm.periodDays,
            includeUserTail: rotationForm.includeUserTail,
            toolAudit: rotationForm.toolAudit,
            contextThresholdEnabled: rotationForm.contextThresholdEnabled,
            contextThresholdPct: rotationForm.contextThresholdPct,
          },
        },
      }),
      () => { markSaved({ rotation: { ...rotationForm } }) },
    )
  }

  const saveDependencyDefault = (): void => {
    void runSave(
      'commander',
      () => store.saveConfig({ board: { dependencyDefaultMode: boardForm.dependencyDefaultMode } }),
      () => { markSaved({ board: { ...boardForm } }) },
      t('settings.deps.saved'),
    )
  }

  const injectionValidationError = (): string | null => {
    const value = injectionForm.maxChars
    if (!Number.isFinite(value) || !Number.isInteger(value)) return t('settings.injection.error.integer')
    if (value < INJECTION_TEXT_MAX_MIN || value > INJECTION_TEXT_MAX_LIMIT) {
      return t('settings.injection.error.range')
        .replace('{min}', String(INJECTION_TEXT_MAX_MIN))
        .replace('{max}', String(INJECTION_TEXT_MAX_LIMIT))
        .replace('{recMin}', String(INJECTION_TEXT_MAX_RECOMMENDED_MIN))
        .replace('{recMax}', String(INJECTION_TEXT_MAX_RECOMMENDED_MAX))
    }
    return null
  }

  const saveInjection = async (): Promise<void> => {
    const error = injectionValidationError()
    if (error !== null) {
      setInjectionResult({ kind: 'error', text: error })
      return
    }
    const payload: InjectionForm = { maxChars: Math.round(injectionForm.maxChars) }
    setSavingGroup('commander')
    try {
      const result = await store.saveConfig({ injection: payload })
      if (result.ok === false) {
        setInjectionResult({ kind: 'error', text: `${t('settings.save.failed')}：${result.failure.code} · ${result.failure.message}` })
        return
      }
      setInjectionForm(payload)
      markSaved({ injection: { ...payload } })
      stampSaved('commander')
      setInjectionResult({ kind: 'ok', text: t('settings.injection.saved') })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setInjectionResult({ kind: 'error', text: `${t('settings.save.failed')}：${message}` })
    } finally {
      setSavingGroup('')
    }
  }

  /** 指挥官模块底部保存：把「依赖默认档位」与「截断最大字符数」里已改的字段一次 PUT。 */
  const saveModuleCommander = (): void => {
    if (!boardDirty && !injectionDirty) return
    const error = injectionDirty ? injectionValidationError() : null
    if (error !== null) {
      setInjectionResult({ kind: 'error', text: error })
      return
    }
    const patch: ConfigPatch = {}
    if (boardDirty) patch.board = { dependencyDefaultMode: boardForm.dependencyDefaultMode }
    if (injectionDirty) patch.injection = { maxChars: Math.round(injectionForm.maxChars) }
    void runSave(
      'commander',
      () => store.saveConfig(patch),
      () => {
        if (boardDirty) markSaved({ board: { ...boardForm } })
        if (injectionDirty) {
          const saved: InjectionForm = { maxChars: Math.round(injectionForm.maxChars) }
          setInjectionForm(saved)
          markSaved({ injection: { ...saved } })
          setInjectionResult({ kind: 'ok', text: t('settings.injection.saved') })
        }
      },
    )
  }

  const saveWorkspaces = (): void => {
    const liveIds = new Set(state.workspaces.map(row => row.id))
    const rows = workspaces.filter(row => liveIds.has(row.id))
    void runSave(
      'workspace',
      () => store.saveWorkspaces(rows.map(row => ({
        id: row.id,
        allowed: row.allowed,
        summary: row.summary,
        policy: row.policy,
        permissionPreset: row.permissionPreset,
      }))),
      () => {
        workspacesDirty.current = false
        setWorkspaces(rows.map(row => ({ ...row })))
        markSaved({ workspaces: rows.map(row => ({ ...row })) })
      },
    )
  }

  const saveDispatch = (): void => {
    if (jevForm.endpoint.trim() === '') {
      setResults(current => ({ ...current, dispatch: { kind: 'error', text: t('settings.jev.error.endpoint') } }))
      return
    }
    if (jevForm.model.trim() === '') {
      setResults(current => ({ ...current, dispatch: { kind: 'error', text: t('settings.jev.error.model') } }))
      return
    }
    if (!Number.isFinite(jevForm.timeoutMs) || jevForm.timeoutMs < 500 || jevForm.timeoutMs > 30_000) {
      setResults(current => ({ ...current, dispatch: { kind: 'error', text: t('settings.jev.error.timeout') } }))
      return
    }
    if (!Number.isFinite(jevForm.confirmTimeoutMinutes) || jevForm.confirmTimeoutMinutes < 1 || jevForm.confirmTimeoutMinutes > 1_440) {
      setResults(current => ({ ...current, dispatch: { kind: 'error', text: t('settings.jev.error.confirmTimeout') } }))
      return
    }
    const payload: JevForm = {
      ...jevForm,
      endpoint: jevForm.endpoint.trim(),
      model: jevForm.model.trim(),
      apiKeyEnv: jevForm.apiKeyEnv.trim(),
      timeoutMs: Math.round(jevForm.timeoutMs),
      confirmTimeoutMinutes: Math.round(jevForm.confirmTimeoutMinutes),
    }
    void runSave(
      'dispatch',
      () => store.saveConfig({ jev: payload }),
      () => {
        setJevForm(payload)
        markSaved({ jev: { ...payload } })
      },
    )
  }

  const saveAppearance = (): void => {
    void runSave(
      'appearance',
      () => store.saveConfig({
        ui: {
          theme: uiForm.theme,
          entryEnabled: uiForm.entryEnabled,
          nativeShell: uiForm.nativeShell,
          orbActivity: uiForm.orbActivity,
          orbIncludeQueued: uiForm.orbIncludeQueued,
        },
      }),
      () => { markSaved({ ui: { ...uiForm } }) },
    )
  }

  const saveCurrent = (): void => {
    if (savingGroup !== '') return
    if (!currentDirty) return
    if (activeModule === 'rotation') saveRotation()
    else if (activeModule === 'workspace') saveWorkspaces()
    else if (activeModule === 'dispatch') saveDispatch()
    else if (activeModule === 'commander') saveModuleCommander()
    else saveAppearance()
  }

  const discardCurrent = (): void => {
    if (!currentDirty || savingGroup !== '') return
    if (activeModule === 'rotation') setRotationForm({ ...baselines.rotation })
    else if (activeModule === 'dispatch') setJevForm({ ...baselines.jev })
    else if (activeModule === 'appearance') setUiForm({ ...baselines.ui })
    else if (activeModule === 'commander') {
      setBoardForm({ ...baselines.board })
      setInjectionForm({ ...baselines.injection })
      setInjectionResult(undefined)
    }
    else {
      workspacesDirty.current = false
      setWorkspaces(baselines.workspaces.map(row => ({ ...row })))
    }
    setResults(current => {
      const next = { ...current }
      delete next[activeModule]
      return next
    })
  }

  /** Load `GET /commander/sessions?workspaceId=` for the binding picker. */
  const loadBindingSessions = (workspaceId: string): void => {
    if (workspaceId === '') {
      setSelectPhase('idle')
      setSelectRows([])
      setSelectedSessionId('')
      return
    }
    setSelectPhase('loading')
    setSelectRows([])
    setSelectError('')
    setSelectTruncated(false)
    setSelectedSessionId('')
    void store.listSessions(workspaceId).then(result => {
      if (result.ok) {
        setSelectRows(result.data.sessions)
        setSelectTruncated(result.data.truncated === true)
        setSelectPhase('ready')
        return
      }
      if (result.failure.code === 'not_found' || result.failure.code === 'route_missing') {
        setSelectPhase('missing')
        return
      }
      setSelectPhase('error')
      setSelectError(result.failure.message)
    })
  }

  const toggleSelectPicker = (): void => {
    const next = !selectOpen
    setSelectOpen(next)
    if (next) loadBindingSessions(commanderWorkspaceId)
    else { setSelectedSessionId(''); setSelectPhase('idle') }
  }

  /** Send one binding request and report a readable, code-preserving failure. */
  const submitBinding = (request: BindingRequest, resultKey: 'binding' | 'selectBinding'): void => {
    const group = resultKey === 'binding' ? 'binding' : 'bindingSelect'
    setSavingGroup(group)
    void store.bind(request).then(result => {
      setSavingGroup('')
      setResults(current => ({
        ...current,
        [resultKey]: result.ok
          ? { kind: 'ok', text: t('settings.save.ok') }
          : { kind: 'error', text: describeBindingFailure(result.failure, t) },
      }))
      if (!result.ok) return
      if (resultKey === 'selectBinding') {
        setSelectOpen(false)
        setSelectRows([])
        setSelectedSessionId('')
        setSelectPhase('idle')
        setSelectTruncated(false)
      }
    })
  }

  const bindSelectedSession = (): void => {
    if (commanderWorkspaceId === '' || selectedSessionId === '') return
    submitBinding({ mode: 'select', workspaceId: commanderWorkspaceId, sessionId: selectedSessionId }, 'selectBinding')
  }

  const bindNewSession = (): void => {
    if (commanderWorkspaceId === '') {
      setResults(current => ({ ...current, binding: { kind: 'error', text: t('settings.needWorkspace') } }))
      return
    }
    submitBinding({ mode: 'new', workspaceId: commanderWorkspaceId }, 'binding')
  }

  const testJevConnection = (): void => {
    setTestingJev(true)
    setTestResult(null)
    void store.testJev({
      endpoint: jevForm.endpoint.trim(),
      model: jevForm.model.trim(),
      apiKeyEnv: jevForm.apiKeyEnv.trim(),
      timeoutMs: Math.round(jevForm.timeoutMs),
    }).then(result => {
      setTestingJev(false)
      if (result.ok) {
        const data = result.data
        if (data.ok === false) {
          setTestResult({
            kind: 'error',
            ...(typeof data.latencyMs === 'number' ? { latencyMs: data.latencyMs } : {}),
            ...(data.error?.code === undefined ? {} : { code: data.error.code }),
            ...(data.error?.message === undefined ? {} : { message: data.error.message }),
            ...(data.message === undefined ? {} : { message: data.message }),
          })
          return
        }
        setTestResult({
          kind: 'ok',
          ...(typeof data.latencyMs === 'number' ? { latencyMs: data.latencyMs } : {}),
          ...(data.model === undefined ? {} : { model: data.model }),
        })
        return
      }
      setTestResult({ kind: 'error', code: result.failure.code, message: result.failure.message })
    })
  }

  const rotateNow = (): void => {
    setSavingGroup('rotation')
    void store.rotateCommander(true)
      .then(result => {
        const migration = result.ok ? result.data.scheduleMigration : undefined
        const failed = migration?.failed.length ?? 0
        const migrated = migration?.migrated ?? 0
        const suffix = failed > 0
          ? ` · ${t('settings.rotation.scheduleMigrationFailed').replace('{n}', String(failed))}`
          : migrated > 0
            ? ` · ${t('settings.rotation.scheduleMigrated').replace('{n}', String(migrated))}`
            : ''
        setResults(current => ({
          ...current,
          rotation: result.ok
            ? { kind: failed > 0 ? 'error' : 'ok', text: `${t('settings.rotation.rotated')}${suffix}` }
            : { kind: 'error', text: `${t('settings.save.failed')}：${result.failure.code} · ${result.failure.message}` },
        }))
      })
      .finally(() => { setSavingGroup('') })
  }

  const rebindFormer = (sessionId: string): void => {
    if (rebindingSession !== '' || sessionId === '') return
    setRebindingSession(sessionId)
    void store.bind({ mode: 'select', sessionId }).then(result => {
      setResults(current => ({
        ...current,
        rebind: result.ok
          ? { kind: 'ok', text: t('settings.save.ok') }
          : { kind: 'error', text: describeBindingFailure(result.failure, t) },
      }))
    }).finally(() => { setRebindingSession('') })
  }

  const updateWorkspace = (id: string, patch: Partial<WorkspaceDraft>): void => {
    workspacesDirty.current = true
    setWorkspaces(current => current.map(row => (row.id === id ? { ...row, ...patch } : row)))
  }

  const toggleWorkspaceSummary = (id: string): void => {
    setExpandedWorkspaces(current => ({ ...current, [id]: current[id] !== true }))
  }

  const meta = moduleMeta({
    module: activeModule,
    t,
    rotation,
    workspaceCount: workspaces.length,
    allowedCount: workspaces.filter(row => row.allowed).length,
    autoDispatch: jevForm.autoDispatch,
    workspaceThreshold: jevForm.workspaceThreshold,
    sessionThreshold: jevForm.sessionThreshold,
    theme: uiForm.theme,
    restartPending: uiForm.nativeShell !== baselines.ui.nativeShell,
  })

  const pageStatus = status === 'bound' && bindingSessionId !== ''
    ? t('settings.page.bound').replace('{n}', String(generation))
    : status === 'broken'
      ? t('status.broken')
      : t('settings.page.unbound')
  const pageTone = status === 'bound' && bindingSessionId !== '' ? 'success' : 'warning'
  const dueLabel = rotation === null
    ? '—'
    : rotation.enabled
      ? (rotation.due
          ? `${formatDateTime(rotation.dueAt)} · ${t('settings.rotation.pending')}`
          : formatDateTime(rotation.dueAt))
      : t('settings.rotation.off')
  const injectionDraftError = injectionValidationError()

  return (
    <div className="dshc-settings">
      <style>{STYLES}</style>

      <header className="dshc-page-head">
        <div className="dshc-page-head-copy">
          <h1 className="dshc-page-title">{t('settings.page.title')}</h1>
          <p className="dshc-page-sub">{t('settings.page.sub')}</p>
        </div>
        <div className="dshc-page-meta">
          <Pill tone={pageTone} dot>{pageStatus}</Pill>
        </div>
      </header>

      <div className="dshc-settings-tabs" role="tablist" aria-label={t('settings.page.title')}>
        {MODULES.map(item => {
          const selected = item.id === activeModule
          return (
            <button
              key={item.id}
              type="button"
              className="dshc-settings-tab"
              role="tab"
              id={`dshc-settings-tab-${item.id}`}
              aria-selected={selected}
              aria-controls="dshc-settings-panel"
              data-module={item.id}
              data-active={selected ? 'true' : 'false'}
              onClick={() => { setActiveModule(item.id) }}
            >
              <SettingsIcon name={moduleIcon(item.id)} size={15} />
              <span>{t(item.labelKey)}</span>
              <span className="dshc-settings-tab-dot" data-dirty={dirtyByModule[item.id] ? 'true' : 'false'} aria-hidden="true" />
            </button>
          )
        })}
      </div>

      <div className="dshc-settings-scroll" ref={settingsScroll}>
        <section
          className="dshc-settings-panel"
          id="dshc-settings-panel"
          role="tabpanel"
          aria-labelledby={`dshc-settings-tab-${activeModule}`}
        >
          <div className="dshc-module-head">
            <div>
              <h2 className="dshc-module-title">{t(activeDefinition.labelKey)}</h2>
              <p className="dshc-module-desc">{t(activeDefinition.descKey)}</p>
            </div>
            <div className="dshc-module-meta">
              {dirtyByModule[activeModule] ? <span className="dshc-badge" data-tone="warning">{t('settings.pill.dirty')}</span> : null}
              {meta}
            </div>
          </div>

          {activeModule === 'commander' ? (
            <>
              <section className="dshc-card dshc-bind-card" data-focus="binding">
                <div className="dshc-bind-main">
                  <span className="dshc-orb"><SettingsIcon name="command" size={19} /></span>
                  <div className="dshc-bind-copy">
                    <div className="dshc-bind-name">{t('settings.commander.name')}</div>
                    <div className="dshc-bind-meta">{t('settings.commander.meta').replace('{n}', String(generation))}</div>
                  </div>
                  <div className="dshc-binding-side">
                    <Pill tone={bound ? 'success' : 'warning'} dot>{bound ? t('settings.commander.running') : t('settings.binding.none')}</Pill>
                    <button
                      type="button"
                      className="dshc-button"
                      data-variant="ghost"
                      data-size="sm"
                      disabled={!bound || openSession === undefined}
                      onClick={() => { if (bindingSessionId !== '') openSession?.(bindingSessionId) }}
                    >
                      <SettingsIcon name="external" size={13} />
                      {t('settings.binding.open')}
                    </button>
                  </div>
                </div>
                <div className="dshc-bind-stats">
                  <div className="dshc-bind-stat">
                    <div className="dshc-bind-stat-label">{t('settings.binding.summary.workspace')}</div>
                    <div className="dshc-bind-stat-value" title={bindingWorkspaceLabel(state.workspaces, state.binding?.workspaceId ?? state.binding?.workspacePath ?? '')}>
                      {bindingWorkspaceLabel(state.workspaces, state.binding?.workspaceId ?? state.binding?.workspacePath ?? '') || t('settings.binding.none')}
                    </div>
                  </div>
                  <div className="dshc-bind-stat">
                    <div className="dshc-bind-stat-label">{t('settings.binding.summary.session')}</div>
                    <div className="dshc-bind-stat-value dshc-mono" title={bindingSessionId}>
                      {bindingSessionId === '' ? t('settings.binding.none') : bindingSessionId}
                    </div>
                  </div>
                  <div className="dshc-bind-stat">
                    <div className="dshc-bind-stat-label">{t('settings.binding.summary.rotation')}</div>
                    <div className="dshc-bind-stat-value">{t('settings.binding.generation').replace('{n}', String(generation))}</div>
                  </div>
                </div>
              </section>

              <Card title={t('settings.binding.title')} desc={t('settings.binding.desc')} icon="link" extra={<Pill tone={bound ? 'success' : 'warning'}>{bound ? t('status.bound') : t('settings.binding.none')}</Pill>}>
                <Field label={t('settings.binding.workspaceSelect')} hint={t('settings.binding.hint')}>
                  <select
                    className="dshc-field-select"
                    value={commanderWorkspaceId}
                    onChange={event => {
                      setCommanderWorkspaceId(event.target.value)
                      if (selectOpen) loadBindingSessions(event.target.value)
                    }}
                  >
                    <option value="">{t('settings.binding.workspaceSelect')}</option>
                    {state.workspaces.map(row => <option key={row.id} value={row.id}>{row.name ?? row.id}</option>)}
                  </select>
                </Field>
                {state.workspaces.length === 0 ? <div className="dshc-card-desc">{t('settings.binding.unavailable')}</div> : null}
                <div className="dshc-row-actions dshc-row-actions-start">
                  <button
                    type="button"
                    className="dshc-button"
                    data-variant="secondary"
                    data-size="sm"
                    disabled={savingGroup !== ''}
                    title={t('settings.binding.select')}
                    aria-expanded={selectOpen}
                    onClick={toggleSelectPicker}
                  >
                    <SettingsIcon name="session" size={13} />
                    {t('settings.binding.select')}
                  </button>
                  <button
                    type="button"
                    className="dshc-button"
                    data-variant="primary"
                    data-size="sm"
                    disabled={savingGroup !== ''}
                    onClick={bindNewSession}
                  >
                    <SettingsIcon name="command" size={13} />
                    {savingGroup === 'binding' ? t('settings.save.saving') : t('settings.binding.new')}
                  </button>
                </div>
                <ResultLine result={results.binding} />

                {selectOpen ? (
                  <div className="dshc-binding-picker">
                    <div className="dshc-card-desc">{t('settings.binding.selectTitle')}</div>
                    {commanderWorkspaceId === '' ? <div className="dshc-session-state">{t('settings.binding.selectNeedWorkspace')}</div> : null}
                    {selectPhase === 'loading' ? <div className="dshc-session-state">{t('settings.binding.selectLoading')}</div> : null}
                    {selectPhase === 'missing' ? <div className="dshc-session-state" data-tone="warn">{t('settings.binding.selectUnavailable')}</div> : null}
                    {selectPhase === 'error' ? (
                      <div className="dshc-session-state" data-tone="error">
                        {`${t('settings.binding.selectError')}：${selectError}`}
                        <button type="button" className="dshc-msg-toggle" onClick={() => { loadBindingSessions(commanderWorkspaceId) }}>
                          {t('settings.binding.selectRetry')}
                        </button>
                      </div>
                    ) : null}
                    {selectPhase === 'ready' && selectRows.length === 0 ? <div className="dshc-session-state">{t('settings.binding.selectEmpty')}</div> : null}
                    {selectPhase === 'ready' && selectRows.length > 0 ? (
                      <div className="dshc-session-list" role="listbox" aria-label={t('settings.binding.selectTitle')}>
                        {selectRows.map(row => {
                          const isBound = bindingSessionId === row.sessionId
                          return (
                            <button
                              key={row.sessionId}
                              type="button"
                              className="dshc-session-row"
                              role="option"
                              aria-selected={selectedSessionId === row.sessionId}
                              data-selected={selectedSessionId === row.sessionId ? 'true' : 'false'}
                              data-bound={isBound ? 'true' : 'false'}
                              disabled={savingGroup !== ''}
                              onClick={() => { setSelectedSessionId(row.sessionId) }}
                            >
                              <span
                                className="dshc-session-title"
                                data-unnamed={isUnnamedSession(row.title) ? 'true' : 'false'}
                                title={isUnnamedSession(row.title) ? row.sessionId : row.title}
                              >
                                <span className="dshc-session-name">{sessionDisplayTitle(row.title, t)}</span>
                                <span className="dshc-session-shortid">{shortSessionId(row.sessionId)}</span>
                              </span>
                              <span className="dshc-session-meta">
                                {(() => {
                                  const activity = formatRelativeActivity(row.lastActiveAt, Date.now(), t)
                                  return activity === '' ? t('settings.binding.unknownTime') : activity
                                })()}
                                {row.contextPct === undefined ? '' : ` · ${t('dispatch.custom.session.context')} ${String(row.contextPct)}%`}
                                {formatSessionCreatedAt(row.createdAt) === '' ? '' : ` · ${t('settings.binding.createdAt')} ${formatSessionCreatedAt(row.createdAt)}`}
                                {isBound ? ` · ${t('settings.binding.selectBound')}` : ''}
                              </span>
                            </button>
                          )
                        })}
                        {selectTruncated ? <span className="dshc-session-state" data-tone="muted">{t('sessions.truncatedLimit20')}</span> : null}
                      </div>
                    ) : null}
                    <div className="dshc-row-actions">
                      <button type="button" className="dshc-button" data-variant="ghost" data-size="sm" disabled={savingGroup === 'bindingSelect'} onClick={() => { setSelectOpen(false); setSelectedSessionId('') }}>
                        {t('settings.binding.selectCancel')}
                      </button>
                      <button
                        type="button"
                        className="dshc-button"
                        data-variant="primary"
                        data-size="sm"
                        disabled={savingGroup !== '' || selectPhase !== 'ready' || selectedSessionId === ''}
                        onClick={bindSelectedSession}
                      >
                        {savingGroup === 'bindingSelect' ? t('settings.binding.selectSaving') : t('settings.binding.selectConfirm')}
                      </button>
                    </div>
                  </div>
                ) : null}
                <ResultLine result={results.selectBinding} />
              </Card>

              <Card
                title={t('settings.deps.title')}
                desc={t('settings.deps.desc')}
                icon="link"
                extra={<Pill tone={boardForm.dependencyDefaultMode === 'report' ? 'success' : 'default'}>{boardForm.dependencyDefaultMode === 'report' ? t('settings.deps.report') : t('settings.deps.done')}</Pill>}
              >
                <Field label={t('settings.deps.label')} hint={t('settings.deps.hint')}>
                  <select
                    className="dshc-field-select"
                    data-role="dependency-default-mode"
                    value={boardForm.dependencyDefaultMode}
                    disabled={savingGroup === 'commander'}
                    onChange={event => {
                      const mode = event.target.value === 'report' ? 'report' : 'done'
                      setBoardForm({ dependencyDefaultMode: mode })
                    }}
                  >
                    <option value="done">{t('settings.deps.done')}</option>
                    <option value="report">{t('settings.deps.report')}</option>
                  </select>
                </Field>
                <div className="dshc-row-actions dshc-row-actions-start">
                  <button
                    type="button"
                    className="dshc-button"
                    data-variant="primary"
                    data-size="sm"
                    data-role="dependency-default-save"
                    disabled={savingGroup !== '' || !boardDirty}
                    onClick={saveDependencyDefault}
                  >
                    {savingGroup === 'commander' ? t('settings.save.saving') : t('settings.save.button')}
                  </button>
                </div>
                <ResultLine result={results.commander} />
              </Card>

              <Card
                title={t('settings.injection.title')}
                desc={t('settings.injection.desc')}
                icon="send"
                extra={<span className="dshc-badge" data-tone="brand">{t('settings.injection.effectiveBadge').replace('{n}', String(effectiveInjectionMax))}</span>}
              >
                <Field
                  label={t('settings.injection.maxChars')}
                  hint={t('settings.injection.maxCharsHint')
                    .replace('{min}', String(INJECTION_TEXT_MAX_MIN))
                    .replace('{max}', String(INJECTION_TEXT_MAX_LIMIT))
                    .replace('{recMin}', String(INJECTION_TEXT_MAX_RECOMMENDED_MIN))
                    .replace('{recMax}', String(INJECTION_TEXT_MAX_RECOMMENDED_MAX))
                    .replace('{default}', String(INJECTION_TEXT_MAX_DEFAULT))}
                >
                  <input
                    type="number"
                    className="dshc-field-input"
                    data-role="injection-max-chars"
                    min={INJECTION_TEXT_MAX_MIN}
                    max={INJECTION_TEXT_MAX_LIMIT}
                    step={1}
                    value={injectionForm.maxChars}
                    disabled={savingGroup === 'commander'}
                    onChange={event => {
                      setInjectionForm({ maxChars: Number(event.target.value) })
                      if (injectionResult?.kind === 'error') setInjectionResult(undefined)
                    }}
                  />
                </Field>
                <div className="dshc-note dshc-note-subtle" data-role="injection-effective">
                  {t('settings.injection.effectiveNote')
                    .replace('{effective}', String(effectiveInjectionMax))
                    .replace('{default}', String(INJECTION_TEXT_MAX_DEFAULT))}
                </div>
                <div className="dshc-note dshc-note-subtle">{t('settings.injection.scope')}</div>
                <div className="dshc-note dshc-note-subtle">{t('settings.injection.notGoverned')}</div>
                {injectionDraftError === null ? null : (
                  <div className="dshc-result" data-kind="error" data-role="injection-error">{injectionDraftError}</div>
                )}
                <div className="dshc-row-actions dshc-row-actions-start">
                  <button
                    type="button"
                    className="dshc-button"
                    data-variant="primary"
                    data-size="sm"
                    data-role="injection-max-save"
                    disabled={savingGroup !== '' || !injectionDirty}
                    onClick={() => { void saveInjection() }}
                  >
                    {savingGroup === 'commander' ? t('settings.save.saving') : t('settings.save.button')}
                  </button>
                </div>
                <ResultLine result={injectionResult} />
              </Card>
            </>
          ) : null}

          {activeModule === 'rotation' ? (
            <>
              <section className="dshc-card dshc-bind-card">
                <div className="dshc-bind-main">
                  <span className="dshc-orb dshc-orb-rotation"><SettingsIcon name="rotate" size={19} /></span>
                  <div className="dshc-bind-copy">
                    <div className="dshc-bind-name">{t('settings.rotation.name').replace('{n}', String(generation))}</div>
                    <div className="dshc-bind-meta">
                      {rotationForm.enabled
                        ? (rotationForm.contextThresholdEnabled
                            ? t('settings.rotation.subOnContext').replace('{n}', String(rotationForm.periodDays)).replace('{pct}', String(rotationForm.contextThresholdPct)).replace('{at}', formatDateTime(rotation?.dueAt ?? 0))
                            : t('settings.rotation.subOn').replace('{n}', String(rotationForm.periodDays)).replace('{at}', formatDateTime(rotation?.dueAt ?? 0)))
                        : t('settings.rotation.subOff')}
                    </div>
                  </div>
                  <div className="dshc-binding-side">
                    <Pill tone={rotationForm.enabled ? 'success' : 'warning'} dot>{rotationForm.enabled ? t('settings.rotation.statusOn') : t('settings.rotation.statusOff')}</Pill>
                    <button
                      type="button"
                      className="dshc-button"
                      data-variant="secondary"
                      data-size="sm"
                      data-role="rotate-now"
                      disabled={savingGroup !== '' || !rotationForm.enabled}
                      onClick={rotateNow}
                    >
                      <SettingsIcon name="rotate" size={13} />
                      {t('settings.rotation.rotateNow')}
                    </button>
                  </div>
                </div>
                <div className="dshc-bind-stats">
                  <div className="dshc-bind-stat">
                    <div className="dshc-bind-stat-label">{t('settings.rotation.statCurrent')}</div>
                    <div className="dshc-bind-stat-value">{t('settings.rotation.generation').replace('{n}', String(generation))}</div>
                  </div>
                  <div className="dshc-bind-stat">
                    <div className="dshc-bind-stat-label">{t('settings.rotation.statNext')}</div>
                    <div className="dshc-bind-stat-value" title={dueLabel}>{rotationForm.enabled ? dueLabel : t('settings.rotation.offValue')}</div>
                  </div>
                  <div className="dshc-bind-stat">
                    <div className="dshc-bind-stat-label">{t('settings.rotation.statRetired')}</div>
                    <div className="dshc-bind-stat-value">{t('settings.rotation.retiredCount').replace('{n}', String(formerCommanders.length))}</div>
                  </div>
                </div>
              </section>

              <Card title={t('settings.rotation.policyTitle')} desc={t('settings.rotation.policyDesc')} icon="rotate">
                <ToggleRow
                  title={t('settings.rotation.enabled')}
                  desc={t('settings.rotation.enableHint')}
                  checked={rotationForm.enabled}
                  onChange={value => { setRotationForm(current => ({ ...current, enabled: value })) }}
                />
                <Field label={t('settings.rotation.period')} hint={t('settings.rotation.periodHint')}>
                  <select
                    className="dshc-field-select"
                    value={String(rotationForm.periodDays)}
                    disabled={!rotationForm.enabled}
                    onChange={event => { setRotationForm(current => ({ ...current, periodDays: clampRotationDays(Number(event.target.value)) })) }}
                  >
                    {[1, 2, 3, 4, 5, 6, 7].map(day => (
                      <option key={day} value={String(day)}>{`${day} ${t('settings.rotation.daysUnit')}`}</option>
                    ))}
                  </select>
                </Field>
                <ToggleRow
                  title={t('settings.rotation.contextEnabled')}
                  desc={t('settings.rotation.contextEnabledHint')}
                  checked={rotationForm.contextThresholdEnabled}
                  disabled={!rotationForm.enabled}
                  onChange={value => { setRotationForm(current => ({ ...current, contextThresholdEnabled: value })) }}
                />
                <Field
                  label={t('settings.rotation.contextThreshold')}
                  hint={t('settings.rotation.contextThresholdHint')
                    .replace('{pct}', rotation?.contextPct === undefined ? t('settings.rotation.contextUnknown') : `${rotation.contextPct}%`)}
                >
                  <input
                    type="number"
                    className="dshc-field-input"
                    data-role="rotation-context-threshold"
                    min={1}
                    max={99}
                    step={1}
                    value={rotationForm.contextThresholdPct}
                    disabled={!rotationForm.enabled || !rotationForm.contextThresholdEnabled}
                    onChange={event => { setRotationForm(current => ({ ...current, contextThresholdPct: Number(event.target.value) })) }}
                  />
                </Field>
                <details className="dshc-details">
                  <summary>
                    <span>{t('settings.rotation.briefTitle')}</span>
                    <span className="dshc-field-hint">{t('settings.rotation.briefHint')}</span>
                  </summary>
                  <div className="dshc-details-body">
                    <ToggleRow
                      title={t('settings.rotation.userTail')}
                      desc={t('settings.rotation.userTailHint')}
                      checked={rotationForm.includeUserTail}
                      disabled={!rotationForm.enabled}
                      onChange={value => { setRotationForm(current => ({ ...current, includeUserTail: value })) }}
                    />
                    <div className="dshc-divider" />
                    <ToggleRow
                      title={t('settings.rotation.toolAudit')}
                      desc={t('settings.rotation.toolAuditHint')}
                      checked={rotationForm.toolAudit}
                      disabled={!rotationForm.enabled}
                      onChange={value => { setRotationForm(current => ({ ...current, toolAudit: value })) }}
                    />
                  </div>
                </details>
                <ResultLine result={results.rotation} />
              </Card>

              <Card
                title={t('settings.rotation.former')}
                desc={t('settings.rotation.historyDesc')}
                icon="session"
                focus="former"
                extra={<span className="dshc-badge">{t('settings.rotation.historyRecords').replace('{n}', String(formerCommanders.length + 1))}</span>}
              >
                <div className="dshc-history">
                  <div className="dshc-history-row" data-current="true">
                    <div className="dshc-history-main">
                      <div className="dshc-history-title">
                        <span className="dshc-history-generation">{t('settings.rotation.generation').replace('{n}', String(generation))}</span>
                        <span className="dshc-badge">{t('settings.rotation.currentRow')}</span>
                      </div>
                      <div className="dshc-history-id dshc-mono" title={bindingSessionId}>{bindingSessionId || t('settings.binding.none')}</div>
                      <div className="dshc-history-meta">
                        {t('settings.rotation.since').replace('{at}', formatDateTime(rotation?.startedAt ?? 0))}
                      </div>
                    </div>
                    <div className="dshc-history-actions">
                      <span className="dshc-badge" data-tone={bound ? 'success' : 'warning'}>{bound ? t('settings.rotation.runningRow') : t('settings.binding.none')}</span>
                      <button
                        type="button"
                        className="dshc-button"
                        data-variant="ghost"
                        data-size="sm"
                        disabled={!bound || openSession === undefined}
                        onClick={() => { if (bindingSessionId !== '') openSession?.(bindingSessionId) }}
                      >
                        {t('settings.rotation.open')}
                      </button>
                    </div>
                  </div>
                  {formerCommanders.map(item => (
                    <div className="dshc-history-row" key={item.sessionId}>
                      <div className="dshc-history-main">
                        <div className="dshc-history-title">
                          <span className="dshc-history-generation">{t('settings.rotation.generation').replace('{n}', String(item.generation))}</span>
                        </div>
                        <div className="dshc-history-id dshc-mono" title={item.sessionId}>{item.sessionId}</div>
                        <div className="dshc-history-meta">
                          {t('settings.rotation.range')
                            .replace('{start}', formatDateTime(item.startedAt))
                            .replace('{end}', formatDateTime(item.retiredAt))}
                        </div>
                      </div>
                      <div className="dshc-history-actions">
                        <span className="dshc-badge">{t('settings.rotation.retiredRow')}</span>
                        <button
                          type="button"
                          className="dshc-button"
                          data-variant="ghost"
                          data-size="sm"
                          disabled={openSession === undefined}
                          onClick={() => { openSession?.(item.sessionId) }}
                        >
                          {t('settings.rotation.open')}
                        </button>
                        <button
                          type="button"
                          className="dshc-button"
                          data-variant="secondary"
                          data-size="sm"
                          data-role="rebind"
                          disabled={rebindingSession !== ''}
                          onClick={() => { rebindFormer(item.sessionId) }}
                        >
                          {rebindingSession === item.sessionId ? t('settings.rotation.rebinding') : t('settings.rotation.rebind')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="dshc-note dshc-note-subtle">{t('settings.rotation.historyNote')}</div>
                <ResultLine result={results.rebind} />
              </Card>
            </>
          ) : null}

          {activeModule === 'workspace' ? (
            <Card
              title={t('settings.group.workspace')}
              desc={t('settings.workspace.desc')}
              icon="folder"
              focus="workspace"
              extra={<span className="dshc-badge" data-tone={workspaces.some(row => row.allowed) ? 'success' : 'warning'}>{t('settings.workspace.allowedCount').replace('{n}', String(workspaces.filter(row => row.allowed).length)).replace('{total}', String(workspaces.length))}</span>}
            >
              <div className="dshc-ws-toolbar">
                <span className="dshc-ws-toolbar-count">{t('settings.workspace.count').replace('{n}', String(workspaces.length))}</span>
                <span className="dshc-ws-toolbar-faint">{t('settings.workspace.registry')}</span>
                <span className="dshc-ws-toolbar-hint">{t('settings.workspace.allowedHint')}</span>
              </div>

              {capabilityAbsent ? (
                <>
                  <div className="dshc-capability-options" aria-label={t('settings.workspace.capabilityPreview')}>
                    <span className="dshc-capability-options-label">{t('settings.workspace.capabilityPreview')}</span>
                    <span className="dshc-capability-option" data-disabled="true"><SettingsIcon name="lock" size={11} />{t('settings.workspace.inherit')}</span>
                    <span className="dshc-capability-option" data-disabled="true"><SettingsIcon name="lock" size={11} />{t('settings.workspace.auto')}</span>
                    <span className="dshc-capability-options-state">{t('settings.workspace.capabilityPreviewState')}</span>
                  </div>
                  <div className="dshc-plugin-warning" id="dshc-capability-reason" role="status">
                    <SettingsIcon name="alert" size={14} />
                    <div>
                      <strong>{t('settings.workspace.capabilityAbsentTitle')}</strong>
                      <span>{t('settings.workspace.capabilityAbsentDesc')}</span>
                    </div>
                  </div>
                </>
              ) : null}

              {workspaces.length === 0 ? <div className="dshc-card-desc">{t('settings.workspace.empty')}</div> : null}
              <div className="dshc-ws-list">
                {workspaces.map(row => {
                  const expanded = expandedWorkspaces[row.id] === true
                  return (
                    <div className="dshc-ws-row" key={row.id} data-expanded={expanded ? 'true' : 'false'}>
                      <div className="dshc-ws-main">
                        <Switch
                          checked={row.allowed}
                          label={`${t('settings.workspace.allowed')} ${row.name}`}
                          onChange={value => { updateWorkspace(row.id, { allowed: value }) }}
                        />
                        <div className="dshc-ws-identity">
                          <div className="dshc-ws-title">{row.name}</div>
                          <div className="dshc-ws-meta">
                            {row.path !== '' ? <span className="dshc-ws-path dshc-mono" title={row.path}>{row.path}</span> : null}
                            {row.path !== '' ? <span className="dshc-ws-sep">·</span> : null}
                            <span className="dshc-ws-summary-preview" title={row.summary || t('settings.workspace.summaryPreviewEmpty')}>
                              {row.summary || t('settings.workspace.summaryPreviewEmpty')}
                            </span>
                          </div>
                        </div>
                        <div className="dshc-ws-controls">
                          <select
                            className="dshc-ws-select"
                            data-role="workspace-policy"
                            aria-label={`${row.name} ${t('settings.workspace.policy')}`}
                            value={row.policy}
                            disabled={capabilityAbsent}
                            aria-describedby={capabilityAbsent ? `dshc-capability-reason dshc-capability-note-${row.id}` : undefined}
                            title={capabilityAbsent ? t('settings.workspace.capabilityDisabledTitle') : t('settings.workspace.policy')}
                            onChange={event => { updateWorkspace(row.id, { policy: event.target.value === 'auto' ? 'auto' : 'inherit' }) }}
                          >
                            <option value="inherit" disabled={capabilityAbsent}>{t('settings.workspace.inherit')}</option>
                            <option value="auto" disabled={capabilityAbsent}>{t('settings.workspace.auto')}</option>
                          </select>
                          <select
                            className="dshc-ws-select dshc-ws-select-perm"
                            data-role="workspace-permission"
                            aria-label={`${row.name} ${t('settings.workspace.permission')}`}
                            value={row.permissionPreset}
                            title={t('settings.workspace.permissionHint')}
                            onChange={event => { updateWorkspace(row.id, { permissionPreset: normalizeWorkspacePermissionPreset(event.target.value) }) }}
                          >
                            <option value="">{t('settings.workspace.permissionDefault')}</option>
                            <option value="read-only">{t('settings.workspace.permissionReadOnly')}</option>
                            <option value="workspace-write">{t('settings.workspace.permissionWorkspaceWrite')}</option>
                            <option value="danger-full-access">{t('settings.workspace.permissionFullAccess')}</option>
                          </select>
                          <button
                            type="button"
                            className="dshc-button dshc-ws-summary-btn"
                            data-variant="ghost"
                            data-size="sm"
                            aria-expanded={expanded}
                            onClick={() => { toggleWorkspaceSummary(row.id) }}
                          >
                            {expanded ? t('settings.workspace.summaryClose') : t('settings.workspace.summaryOpen')}
                          </button>
                        </div>
                      </div>
                      {capabilityAbsent ? (
                        <div className="dshc-ws-capability-note" id={`dshc-capability-note-${row.id}`}>
                          <SettingsIcon name="lock" size={11} />
                          <span>{row.policy === 'auto' ? t('settings.workspace.capabilityAutoKept') : t('settings.workspace.capabilityInheritKept')}</span>
                        </div>
                      ) : null}
                      {expanded ? (
                        <div className="dshc-ws-summary-editor">
                          <div className="dshc-ws-summary-head">
                            <span>{t('settings.workspace.summary')}</span>
                            <span className="dshc-ws-counter">{`${row.summary.length}/500`}</span>
                          </div>
                          <textarea
                            className="dshc-field-textarea"
                            value={row.summary}
                            rows={3}
                            maxLength={500}
                            placeholder={t('settings.workspace.summaryPlaceholder')}
                            onChange={event => { updateWorkspace(row.id, { summary: event.target.value }) }}
                          />
                          <div className="dshc-ws-summary-foot">
                            <span>{t('settings.workspace.summaryHint')}</span>
                            <button type="button" className="dshc-button" data-variant="secondary" data-size="sm" onClick={() => { toggleWorkspaceSummary(row.id) }}>
                              {t('settings.workspace.summaryDone')}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
              <div className="dshc-note dshc-note-subtle">{t('settings.workspace.registryNote')}</div>
              <ResultLine result={results.workspace} />
            </Card>
          ) : null}

          {activeModule === 'dispatch' ? (
            <>
              <Card
                title={t('settings.jev.card.mode')}
                desc={t('settings.jev.card.modeDesc')}
                icon="send"
                focus="dispatch"
                extra={<span className="dshc-badge" data-tone={jevForm.autoDispatch ? 'warning' : 'brand'}>{jevForm.autoDispatch ? t('settings.jev.flow.auto') : t('settings.jev.flow.confirm')}</span>}
              >
                <ToggleRow
                  title={t('settings.jev.autoTitle')}
                  desc={t('settings.jev.autoDesc')}
                  checked={jevForm.autoDispatch}
                  onChange={value => { setJevForm(current => ({ ...current, autoDispatch: value })) }}
                />
                <div className="dshc-flow">
                  <span className="dshc-flow-step">{t('settings.jev.flow.task')}</span>
                  <SettingsIcon name="chevron" size={12} />
                  <span className="dshc-flow-step">{t('settings.jev.flow.workspace')}<span className="dshc-flow-value">{jevForm.workspaceThreshold.toFixed(2)}</span></span>
                  <SettingsIcon name="chevron" size={12} />
                  <span className="dshc-flow-step">{t('settings.jev.flow.session')}<span className="dshc-flow-value">{jevForm.sessionThreshold.toFixed(2)}</span></span>
                  <SettingsIcon name="chevron" size={12} />
                  <span className="dshc-badge" data-tone={jevForm.autoDispatch ? 'warning' : 'brand'}>{jevForm.autoDispatch ? t('settings.jev.flow.auto') : t('settings.jev.flow.confirm')}</span>
                </div>
              </Card>

              <Card
                title={t('settings.jev.card.connection')}
                desc={t('settings.jev.card.connectionDesc')}
                icon="link"
                extra={<span className="dshc-badge" data-tone={testResult?.kind === 'ok' ? 'success' : undefined}>{testResult?.kind === 'ok' ? t('settings.jev.testStatus.ok') : t('settings.jev.testStatus.idle')}</span>}
              >
                <Field label={t('settings.jev.endpoint')}>
                  <input
                    className="dshc-field-input"
                    value={jevForm.endpoint}
                    placeholder="https://api.typesafe.ai/v1/systemone"
                    onChange={event => { setJevForm(current => ({ ...current, endpoint: event.target.value })) }}
                  />
                </Field>
                <Field label={t('settings.jev.model')}>
                  <input
                    className="dshc-field-input"
                    value={jevForm.model}
                    placeholder="jev-latest"
                    onChange={event => { setJevForm(current => ({ ...current, model: event.target.value })) }}
                  />
                </Field>
                <Field label={t('settings.jev.apiKeyEnv')}>
                  <input
                    className="dshc-field-input"
                    value={jevForm.apiKeyEnv}
                    placeholder="JEV_API_KEY"
                    onChange={event => { setJevForm(current => ({ ...current, apiKeyEnv: event.target.value })) }}
                  />
                </Field>
                {testResult === null ? null : <TestResultLine result={testResult} t={t} />}
                <div className="dshc-row-actions dshc-row-actions-start">
                  <button
                    type="button"
                    className="dshc-button"
                    data-variant="secondary"
                    data-size="sm"
                    disabled={savingGroup !== '' || testingJev}
                    onClick={testJevConnection}
                  >
                    <SettingsIcon name="refresh" size={13} />
                    {testingJev ? t('jev.testing') : t('jev.test')}
                  </button>
                </div>
              </Card>

              <Card title={t('settings.jev.card.threshold')} desc={t('settings.jev.card.thresholdDesc')} icon="command">
                <Field label={t('settings.jev.workspaceThreshold')} hint={t('jev.workspaceThresholdHint')}>
                  <div className="dshc-field-range-row">
                    <input
                      type="range"
                      className="dshc-field-range"
                      min={0.5}
                      max={0.99}
                      step={0.01}
                      value={jevForm.workspaceThreshold}
                      onChange={event => { setJevForm(current => ({ ...current, workspaceThreshold: Number(event.target.value) })) }}
                    />
                    <span className="dshc-field-range-value">{jevForm.workspaceThreshold.toFixed(2)}</span>
                  </div>
                </Field>
                <Field label={t('settings.jev.sessionThreshold')} hint={t('jev.sessionThresholdHint')}>
                  <div className="dshc-field-range-row">
                    <input
                      type="range"
                      className="dshc-field-range"
                      min={0.5}
                      max={0.99}
                      step={0.01}
                      value={jevForm.sessionThreshold}
                      onChange={event => { setJevForm(current => ({ ...current, sessionThreshold: Number(event.target.value) })) }}
                    />
                    <span className="dshc-field-range-value">{jevForm.sessionThreshold.toFixed(2)}</span>
                  </div>
                </Field>
              </Card>

              <Card title={t('settings.jev.card.timeout')} desc={t('settings.jev.card.timeoutDesc')} icon="rotate" focus="timeout">
                <div className="dshc-field-stack">
                  <Field label={t('settings.jev.timeout')} hint={t('settings.jev.timeoutHint')}>
                    <input
                      type="number"
                      className="dshc-field-input"
                      min={500}
                      max={30_000}
                      step={100}
                      value={jevForm.timeoutMs}
                      onChange={event => { setJevForm(current => ({ ...current, timeoutMs: Number(event.target.value) })) }}
                    />
                  </Field>
                  <Field label={t('settings.jev.confirmTimeout')} hint={t('settings.jev.confirmTimeoutHint')}>
                    <input
                      type="number"
                      className="dshc-field-input"
                      min={1}
                      max={1_440}
                      step={1}
                      value={jevForm.confirmTimeoutMinutes}
                      onChange={event => { setJevForm(current => ({ ...current, confirmTimeoutMinutes: Number(event.target.value) })) }}
                    />
                  </Field>
                </div>
                <div className="dshc-note dshc-note-subtle">{t('settings.jev.note')}</div>
              </Card>
            </>
          ) : null}

          {activeModule === 'appearance' ? (
            <>
              <Card title={t('settings.appearance.card.theme')} desc={t('settings.appearance.card.themeDesc')} icon="monitor" focus="appearance">
                {state.configLoaded && state.config === null ? <div className="dshc-card-desc">{t('settings.configUnavailable')}</div> : null}
                <Field label={t('settings.appearance.theme')}>
                  <select
                    className="dshc-field-select"
                    value={uiForm.theme}
                    onChange={event => { setUiForm(current => ({ ...current, theme: event.target.value === 'light' ? 'light' : event.target.value === 'dark' ? 'dark' : 'follow' })) }}
                  >
                    <option value="follow">{t('settings.appearance.theme.follow')}</option>
                    <option value="light">{t('settings.appearance.theme.light')}</option>
                    <option value="dark">{t('settings.appearance.theme.dark')}</option>
                  </select>
                </Field>
                <div className="dshc-divider" />
                <ToggleRow
                  title={t('settings.appearance.entry')}
                  desc={t('settings.appearance.entryHint')}
                  checked={uiForm.entryEnabled}
                  onChange={value => { setUiForm(current => ({ ...current, entryEnabled: value })) }}
                />
                <ToggleRow
                  title={t('settings.appearance.nativeShell')}
                  desc={t('settings.appearance.nativeShellHint')}
                  checked={uiForm.nativeShell}
                  badge={<span className="dshc-badge" data-tone="warning">{t('settings.appearance.restart')}</span>}
                  onChange={value => { setUiForm(current => ({ ...current, nativeShell: value })) }}
                />
              </Card>

              <Card title={t('settings.appearance.card.orb')} desc={t('settings.appearance.card.orbDesc')} icon="orb">
                <Field label={t('settings.appearance.orbActivity')} hint={t('settings.appearance.orbActivityHint')}>
                  <select
                    className="dshc-field-select"
                    value={uiForm.orbActivity}
                    onChange={event => { setUiForm(current => ({ ...current, orbActivity: event.target.value === 'off' ? 'off' : 'f' })) }}
                  >
                    <option value="f">{t('settings.appearance.orbActivity.f')}</option>
                    <option value="off">{t('settings.appearance.orbActivity.off')}</option>
                  </select>
                </Field>
                <ToggleRow
                  title={t('settings.appearance.orbIncludeQueued')}
                  desc={t('settings.appearance.orbIncludeQueuedHint')}
                  checked={uiForm.orbIncludeQueued}
                  onChange={value => { setUiForm(current => ({ ...current, orbIncludeQueued: value })) }}
                />
              </Card>

              <Card title={t('settings.appearance.card.position')} desc={t('settings.appearance.card.positionDesc')} icon="monitor">
                <div className="dshc-row-between">
                  <span className="dshc-field-hint">{t('settings.appearance.positionHint')}</span>
                  <button
                    type="button"
                    className="dshc-button"
                    data-variant="secondary"
                    data-size="sm"
                    disabled={savingGroup !== ''}
                    onClick={() => {
                      void store.saveEntryPos(null).then(() => {
                        setResults(current => ({ ...current, appearance: { kind: 'ok', text: t('settings.appearance.positionReset') } }))
                      })
                    }}
                  >
                    <SettingsIcon name="refresh" size={13} />
                    {t('settings.appearance.resetPosition')}
                  </button>
                </div>
                <ResultLine result={results.appearance} />
              </Card>
            </>
          ) : null}
        </section>
      </div>

      <footer className="dshc-savebar">
        <div className="dshc-savebar-copy">
          <span className="dshc-savebar-status" data-tone={results[activeModule]?.kind === 'error' ? 'error' : dirtyCount > 0 ? 'warn' : 'muted'}>
            {savingGroup === activeModule
              ? t('settings.save.saving')
              : results[activeModule]?.kind === 'error'
                ? results[activeModule]?.text
                : currentDirty
                  ? t('settings.save.unsaved').replace('{n}', String(dirtyCount))
                  : results[activeModule]?.kind === 'ok'
                    ? results[activeModule]?.text
                    : t('settings.save.allSaved')}
          </span>
          {savedAt[activeModule] === undefined || currentDirty ? null : (
            <span className="dshc-savebar-time">{t('settings.save.savedAt').replace('{at}', formatClock(savedAt[activeModule] ?? 0))}</span>
          )}
        </div>
        <div className="dshc-savebar-actions">
          <button
            type="button"
            className="dshc-button"
            data-variant="ghost"
            data-size="sm"
            disabled={!currentDirty || savingGroup !== ''}
            onClick={discardCurrent}
          >
            {t('settings.save.discard')}
          </button>
          <button
            type="button"
            className="dshc-button"
            data-variant="primary"
            data-size="sm"
            disabled={!currentDirty || savingGroup !== ''}
            onClick={saveCurrent}
          >
            {savingGroup === activeModule ? t('settings.save.saving') : currentDirty ? t('settings.save.button') : t('settings.save.ok')}
          </button>
        </div>
      </footer>
    </div>
  )
}

/** Inline Jev probe result: ok/latency/model, or a sanitized error code + message. */
function TestResultLine({ result, t }: { result: JevTestState; t: (key: string) => string }): ReactNode {
  const parts: string[] = []
  if (result.kind === 'ok') parts.push(t('jev.test.ok'))
  else parts.push(t('jev.test.fail'))
  if (result.latencyMs !== undefined) parts.push(`${t('jev.test.latency')} ${String(result.latencyMs)}ms`)
  if (result.model !== undefined) parts.push(`${t('jev.test.model')} ${result.model}`)
  if (result.code !== undefined) parts.push(`${t('jev.test.code')} ${result.code}`)
  if (result.message !== undefined) parts.push(result.message)
  return <div className="dshc-test-result" data-kind={result.kind} role="status">{parts.join(' · ')}</div>
}

/** One settings card surface. */
function Card({
  title,
  desc = '',
  icon = 'command',
  extra,
  focus,
  children,
}: {
  title: string
  desc?: string
  icon?: IconName
  extra?: ReactNode
  focus?: string
  children: ReactNode
}): ReactNode {
  return (
    <section className="dshc-card" data-focus={focus}>
      <div className="dshc-card-head">
        <span className="dshc-card-icon"><SettingsIcon name={icon} size={15} /></span>
        <div className="dshc-card-fill">
          <div className="dshc-card-title">{title}</div>
          {desc === '' ? null : <div className="dshc-card-desc">{desc}</div>}
        </div>
        {extra === undefined ? null : <div className="dshc-card-extra">{extra}</div>}
      </div>
      {children}
    </section>
  )
}

/** Inline save/action result for one group. */
function ResultLine({ result }: { result: GroupResult | undefined }): ReactNode {
  if (result === undefined) return null
  return <div className="dshc-result" data-kind={result.kind} role="status">{result.text}</div>
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <label className="dshc-field">
      <span>{label}</span>
      {children}
      {hint === undefined || hint === '' ? null : <span className="dshc-field-hint">{hint}</span>}
    </label>
  )
}

function ToggleRow({
  title,
  desc,
  checked,
  disabled = false,
  badge,
  onChange,
}: {
  title: string
  desc?: string
  checked: boolean
  disabled?: boolean
  badge?: ReactNode
  onChange: (value: boolean) => void
}): ReactNode {
  return (
    <div className="dshc-toggle-row" data-disabled={disabled ? 'true' : 'false'}>
      <div className="dshc-toggle-copy">
        <div className="dshc-toggle-title">{title}{badge === undefined ? null : <> {badge}</>}</div>
        {desc === undefined || desc === '' ? null : <div className="dshc-toggle-desc">{desc}</div>}
      </div>
      <Switch checked={checked} label={title} disabled={disabled} onChange={onChange} />
    </div>
  )
}

function Switch({ checked, label, disabled = false, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: (value: boolean) => void }): ReactNode {
  return (
    <button
      type="button"
      className="dshc-switch"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled ? 'true' : undefined}
      disabled={disabled}
      onClick={() => { onChange(!checked) }}
    >
      <span className="dshc-switch-knob" />
    </button>
  )
}

function Pill({ tone = 'default', dot = false, children }: { tone?: 'default' | 'success' | 'warning' | 'brand' | 'danger'; dot?: boolean; children: ReactNode }): ReactNode {
  return <span className="dshc-pill" data-tone={tone}>{dot ? <span className="dshc-pill-dot" aria-hidden="true" /> : null}{children}</span>
}

function moduleMeta({
  module,
  t,
  rotation,
  workspaceCount,
  allowedCount,
  autoDispatch,
  workspaceThreshold,
  sessionThreshold,
  theme,
  restartPending,
}: {
  module: SettingsModule
  t: (key: string) => string
  rotation: { enabled: boolean; generation: number; periodDays: number; dueAt: number } | null
  workspaceCount: number
  allowedCount: number
  autoDispatch: boolean
  workspaceThreshold: number
  sessionThreshold: number
  theme: UiForm['theme']
  restartPending: boolean
}): ReactNode {
  if (module === 'rotation') {
    return (
      <>
        <Pill tone={rotation?.enabled === true ? 'brand' : 'default'}>{rotation?.enabled === true ? t('settings.rotation.generation').replace('{n}', String(rotation.generation)) : t('settings.rotation.statusOff')}</Pill>
        <Pill>{rotation?.enabled === true ? t('settings.rotation.subOn').replace('{n}', String(rotation.periodDays)).replace('{at}', formatDateTime(rotation.dueAt)) : t('settings.rotation.subOff')}</Pill>
      </>
    )
  }
  if (module === 'workspace') {
    return (
      <>
        <Pill>{t('settings.workspace.count').replace('{n}', String(workspaceCount))}</Pill>
        <Pill tone={allowedCount > 0 ? 'success' : 'warning'}>{t('settings.workspace.allowedCount').replace('{n}', String(allowedCount)).replace('{total}', String(workspaceCount))}</Pill>
      </>
    )
  }
  if (module === 'dispatch') {
    return (
      <>
        <Pill tone={autoDispatch ? 'warning' : 'brand'}>{autoDispatch ? t('settings.jev.flow.auto') : t('settings.jev.flow.confirm')}</Pill>
        <Pill>{`${workspaceThreshold.toFixed(2)} / ${sessionThreshold.toFixed(2)}`}</Pill>
      </>
    )
  }
  if (module === 'appearance') {
    return (
      <>
        <Pill>{theme === 'light' ? t('settings.appearance.theme.light') : theme === 'dark' ? t('settings.appearance.theme.dark') : t('settings.appearance.theme.follow')}</Pill>
        <Pill tone={restartPending ? 'warning' : 'success'}>{restartPending ? t('settings.appearance.pendingRestart') : t('settings.appearance.effective')}</Pill>
      </>
    )
  }
  return null
}

function toDraft(row: WorkspaceView): WorkspaceDraft {
  return {
    id: row.id,
    name: row.name ?? row.id,
    path: row.path ?? '',
    allowed: row.allowed === true,
    summary: row.summary ?? '',
    policy: row.policy === 'auto' ? 'auto' : 'inherit',
    permissionPreset: normalizeWorkspacePermissionPreset(row.permissionPreset),
  }
}

function bindingWorkspaceLabel(workspaces: readonly WorkspaceView[], idOrPath: string): string {
  if (idOrPath === '') return ''
  const found = workspaces.find(row => row.id === idOrPath || row.path === idOrPath)
  if (found !== undefined) return found.name ?? found.id
  return idOrPath
}

function clampRotationDays(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 1
  return Math.min(7, Math.max(1, numeric))
}

/** R7：上下文阈值归一化（1..99 整数，默认 80）；与 Host clampContextThresholdPct 同值。 */
function clampContextThresholdPct(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 80
  return Math.min(99, Math.max(1, numeric))
}

function formatDateTime(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return '—'
  const date = new Date(at)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatClock(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return '—'
  const date = new Date(at)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function mergeTheme(ui: UiConfig | undefined, fallback: UiForm['theme']): UiForm['theme'] {
  const theme = ui?.theme
  return theme === 'light' || theme === 'dark' || theme === 'follow' ? theme : fallback
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function moduleIcon(module: SettingsModule): IconName {
  if (module === 'rotation') return 'rotate'
  if (module === 'workspace') return 'folder'
  if (module === 'dispatch') return 'send'
  if (module === 'appearance') return 'palette'
  return 'command'
}

type IconName = 'command' | 'rotate' | 'folder' | 'send' | 'palette' | 'link' | 'check' | 'session' | 'external' | 'lock' | 'alert' | 'monitor' | 'orb' | 'refresh' | 'chevron'

const ICON_PATHS: Record<IconName, ReactNode> = {
  command: <><path d="M5 7h14M5 12h9M5 17h6" /><circle cx="17" cy="12" r="2.2" /><circle cx="13" cy="17" r="2.2" /></>,
  rotate: <><path d="M20 7v5h-5" /><path d="M19.1 12a7.2 7.2 0 1 0-1.7 4.7" /><path d="M12 8.5v4l2.8 1.7" /></>,
  folder: <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />,
  send: <><path d="M20.5 3.8 3.9 10.2c-.8.3-.8 1.4 0 1.7l6.1 2.2 2.2 6.1c.3.8 1.4.8 1.7 0z" /><path d="m10 14 4.8-4.8" /></>,
  palette: <><path d="M12 3.5a8.5 8.5 0 0 0 0 17h1.4a1.9 1.9 0 0 0 1.1-3.4 1.9 1.9 0 0 1 1.1-3.4h1.7A3.2 3.2 0 0 0 20.5 10 6.7 6.7 0 0 0 12 3.5Z" /><circle cx="7.8" cy="10" r="1" /><circle cx="10.4" cy="6.8" r="1" /><circle cx="14.6" cy="7" r="1" /><circle cx="17" cy="10.2" r="1" /></>,
  link: <><path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1.7 1.7" /><path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1.7-1.7" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  session: <path d="M20 12a7.4 7.4 0 0 1-7.4 7.4H8.2L4 21l1.2-3.6A7.4 7.4 0 0 1 12.6 4.6 7.4 7.4 0 0 1 20 12Z" />,
  external: <><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M19 14v4.5A1.5 1.5 0 0 1 17.5 20h-11A1.5 1.5 0 0 1 5 18.5v-11A1.5 1.5 0 0 1 6.5 6H11" /></>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V7.5a4 4 0 0 1 8 0V10" /></>,
  alert: <><path d="M12 3.8 21 20H3z" /><path d="M12 9v5" /><circle cx="12" cy="17" r=".6" fill="currentColor" stroke="none" /></>,
  monitor: <><rect x="3.5" y="5" width="17" height="11" rx="1.6" /><path d="M9 20h6M12 16v4" /></>,
  orb: <><circle cx="12" cy="12" r="4.4" /><ellipse cx="12" cy="12" rx="9" ry="3.3" transform="rotate(-28 12 12)" /><circle cx="20" cy="7" r="1.1" fill="currentColor" stroke="none" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.8-3.6L3.5 10" /><path d="M3.5 5.5V10H8" /><path d="M4 13a8 8 0 0 0 14.8 3.6l1.7-2.6" /><path d="M20.5 18.5V14H16" /></>,
  chevron: <path d="m9 6 6 6-6 6" />,
}

function SettingsIcon({ name, size = 15 }: { name: IconName; size?: number }): ReactNode {
  return (
    <svg
      className="dshc-settings-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  )
}
