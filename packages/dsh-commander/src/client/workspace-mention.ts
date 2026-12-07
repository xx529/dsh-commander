/**
 * Commander workspace `@` shortcut for the Web composer.
 *
 * The DSH client ships one shared input-trigger pipeline for `/` and `@`
 * (`ctx.inputTriggers`). This module registers one additional `@` source into
 * that pipeline instead of owning a second popup, so:
 *   - the native `@file` / `@session` mentions keep working in every session;
 *   - the workspace group only produces candidates when the composer belongs
 *     to the bound commander session;
 *   - the shell's own keyboard handling (↑/↓/Enter/Esc, IME guard, pointer)
 *     and its anchored menu surface are reused unchanged.
 *
 * Picking a row returns `{ text }`, the pipeline's plain-text reference path:
 * the trigger span (`@query`) is replaced with `@workspace ` and the caret
 * lands after the trailing space. No chip or structured payload is produced;
 * the text is what the commander reads.
 *
 * Transport: nothing here talks to the Host. Workspaces come from the already
 * running client store snapshot (`/commander/state` + SSE), filtered to the
 * workspaces the commander has enabled (`allowed === true`).
 */
import type { CommanderView } from './store'
import type {
  ClientContext, Disposer, InputTriggerCandidate, InputTriggerService,
  InputTriggerSource, WorkspaceView,
} from './types'

/** Source name in the shared menu roster (unique per trigger). */
export const WORKSPACE_MENTION_SOURCE = 'commander-workspace'
/** The only trigger this source binds to. */
export const WORKSPACE_MENTION_TRIGGER = '@' as const
/** Menu group order: the commander's workspaces lead, native file groups follow. */
export const WORKSPACE_MENTION_ORDER = -10

/** The subset of the client view this source reads. */
export type WorkspaceMentionView = Pick<CommanderView, 'binding' | 'workspaces' | 'connection'>

/** Dependencies injected so unit tests can exercise the source without a store. */
export interface WorkspaceMentionDeps {
  /** Live client view (the store snapshot). */
  getView(): WorkspaceMentionView
  /** Commander dictionary lookup (`dsh-commander` namespace). */
  t(key: string, vars?: Record<string, string | number>): string
}

/** One enabled workspace projected to the menu row and its insertion text. */
export interface WorkspaceMentionRow {
  readonly id: string
  readonly name: string
  readonly path: string
  /** `@name`, or `@name(id8)` when another enabled workspace shares the name. */
  readonly mention: string
}

/** Workspaces the commander may dispatch to; the registry order is preserved. */
export function enabledWorkspaces(workspaces: readonly WorkspaceView[]): WorkspaceView[] {
  return workspaces.filter(workspace => workspace.allowed === true && workspace.id !== '')
}

/** Display name: registry name, falling back to the id (the Host does the same). */
function displayName(workspace: WorkspaceView): string {
  const name = typeof workspace.name === 'string' ? workspace.name.trim() : ''
  return name === '' ? workspace.id : name
}

/**
 * Project enabled workspaces into menu rows. A shared display name gets the
 * first eight id characters appended so the inserted token is unambiguous.
 * @param workspaces - snapshot workspaces (all, enabled or not).
 * @returns rows for enabled workspaces, in snapshot order.
 */
export function workspaceMentionRows(workspaces: readonly WorkspaceView[]): WorkspaceMentionRow[] {
  const enabled = enabledWorkspaces(workspaces)
  const counts = new Map<string, number>()
  for (const workspace of enabled) {
    const name = displayName(workspace)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return enabled.map((workspace) => {
    const name = displayName(workspace)
    const duplicate = (counts.get(name) ?? 0) > 1
    return {
      id: workspace.id,
      name,
      path: typeof workspace.path === 'string' ? workspace.path : '',
      mention: duplicate ? `@${name}(${workspace.id.slice(0, 8)})` : `@${name}`,
    }
  })
}

/** One informational row: it keeps the menu open while explaining an empty list. */
function infoCandidate(section: string, label: string, description?: string): InputTriggerCandidate {
  return {
    name: label,
    label,
    section,
    icon: 'folder',
    ...(description === undefined || description === '' ? {} : { description }),
  }
}

/** One workspace row; `value` carries the exact mention text for `onPick`. */
function rowCandidate(row: WorkspaceMentionRow, section: string): InputTriggerCandidate {
  return {
    name: row.name,
    label: row.name,
    ...(row.path === '' ? {} : { description: row.path }),
    icon: 'folder',
    section,
    value: row.mention,
  }
}

/**
 * Build the candidates for one open `@` menu.
 *
 * Empty states are rows, not an auto-closed menu: a commander with no enabled
 * workspaces (or a store still loading) sees why the list is empty, while the
 * native file/session groups stay available beside it.
 *
 * @param view - live client view.
 * @param query - text between `@` and the caret.
 * @param t - commander dictionary.
 * @returns menu rows in display order.
 */
export function workspaceMentionCandidates(
  view: WorkspaceMentionView,
  query: string,
  t: WorkspaceMentionDeps['t'],
): readonly InputTriggerCandidate[] {
  const rows = workspaceMentionRows(view.workspaces)
  const section = t('at.section')
  if (rows.length === 0) {
    const loading = view.connection === 'idle' || view.connection === 'connecting'
    return [infoCandidate(
      section,
      loading ? t('at.loading') : t('at.empty'),
      loading ? '' : t('at.emptyHint'),
    )]
  }
  const needle = query.trim().toLowerCase()
  if (needle === '') return rows.map(row => rowCandidate(row, section))
  return rows
    .filter(row => `${row.name}\n${row.path}\n${row.id}`.toLowerCase().includes(needle))
    .map(row => rowCandidate(row, section))
}

/**
 * Build the `@` source. Candidates are empty for every session other than the
 * bound commander session, which leaves the native `@` menu behavior intact.
 * @param deps - view reader and dictionary.
 * @returns the trigger source to register into `ctx.inputTriggers`.
 */
export function createWorkspaceMentionSource(deps: WorkspaceMentionDeps): InputTriggerSource {
  return {
    trigger: WORKSPACE_MENTION_TRIGGER,
    name: WORKSPACE_MENTION_SOURCE,
    order: WORKSPACE_MENTION_ORDER,
    showGroupTitle: false,
    async candidates(session, request) {
      const view = deps.getView()
      const commanderSessionId = view.binding?.sessionId
      if (commanderSessionId === undefined || commanderSessionId === ''
        || commanderSessionId !== session.sessionId) {
        return []
      }
      if (request.signal?.aborted === true) return []
      return workspaceMentionCandidates(view, request.query, deps.t)
    },
    onPick({ candidate }) {
      const mention = typeof candidate.value === 'string' ? candidate.value : ''
      // Information rows carry no value: leave the draft (and the `@` token)
      // untouched and let the shell close the menu.
      if (!mention.startsWith('@')) return undefined
      return { text: `${mention} ` }
    },
  }
}

/** Resolve `inputTriggers` without tripping the Cordis strict proxy. */
export function readInputTriggers(ctx: ClientContext): InputTriggerService | undefined {
  try {
    const viaGet = ctx.get?.<InputTriggerService>('inputTriggers', false)
    if (viaGet !== undefined) return viaGet
  } catch {
    // Strict context: `get` is not available on the scope; fall through.
  }
  try {
    return ctx.inputTriggers
  } catch {
    return undefined
  }
}

/**
 * Register the workspace source with the shell's trigger pipeline. The
 * dependency is resolved late via `ctx.inject`, so this does not change the
 * bundle's `inject` boot graph (no reinstall/restart needed for a client-only
 * update) and works when the input-trigger plugin activates after this one.
 *
 * @param ctx - the Client plugin context.
 * @param deps - live view and dictionary.
 * @returns whether the dynamic dependency was requested.
 */
export function installWorkspaceMention(ctx: ClientContext, deps: WorkspaceMentionDeps): boolean {
  const inject = ctx.inject
  if (typeof inject !== 'function') {
    console.warn('[dsh-commander] ctx.inject unavailable; commander workspace @ shortcut disabled')
    return false
  }
  const source = createWorkspaceMentionSource(deps)
  // The injected scope can re-run when the service is rebuilt; release the
  // previous registration first so the roster never sees a duplicate source.
  let disposeSource: Disposer | undefined
  const start = (scope: ClientContext): void => {
    disposeSource?.()
    disposeSource = undefined
    const inputTriggers = readInputTriggers(scope)
    if (inputTriggers === undefined) {
      console.warn('[dsh-commander] inputTriggers unavailable; commander workspace @ shortcut disabled')
      return
    }
    disposeSource = inputTriggers.registerSource(source)
    scope.effect(() => () => {
      disposeSource?.()
      disposeSource = undefined
    }, 'commander: workspace @ source')
    console.info('[dsh-commander] workspace @ source registered', {
      name: source.name,
      trigger: source.trigger,
      order: source.order,
    })
  }
  try {
    inject.call(ctx, ['inputTriggers'], start)
    return true
  } catch (error) {
    console.warn('[dsh-commander] commander workspace @ shortcut install failed', error)
    return false
  }
}
