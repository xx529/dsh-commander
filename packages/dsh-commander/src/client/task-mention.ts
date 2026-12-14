/**
 * Commander task `@` shortcut for the Web composer.
 *
 * DSH owns one shared input-trigger pipeline for `/` and `@` (`ctx.inputTriggers`).
 * This module registers one additional `@` source next to the workspace source:
 *   - candidates only appear in the bound commander session;
 *   - the list is the current board tasks (active columns only, trash excluded);
 *   - `@query` filters by task title or task id, case-insensitively;
 *   - picking inserts `任务标题 任务id ` as plain text at the trigger span.
 *
 * Data comes from the already running client store snapshot (`/commander/state`
 * + SSE); the Host and its routes are unchanged.
 */
import type { CommanderView } from './store'
import type {
  ClientContext, Disposer, InputTriggerCandidate, InputTriggerSource, TaskView,
} from './types.ts'
import { boardVisibleTasks, taskReferenceText } from './board.ts'
import { readInputTriggers } from './workspace-mention.ts'

/** Source name in the shared menu roster (unique per trigger). */
export const TASK_MENTION_SOURCE = 'commander-tasks'
/** The only trigger this source binds to. */
export const TASK_MENTION_TRIGGER = '@' as const
/** Between workspaces (-10) and the native file/session groups. */
export const TASK_MENTION_ORDER = -9

/** The subset of the client view this source reads. */
export type TaskMentionView = Pick<CommanderView, 'binding' | 'tasks' | 'connection'>

/** Dependencies injected so unit tests can exercise the source without a store. */
export interface TaskMentionDeps {
  /** Live client view (the store snapshot). */
  getView(): TaskMentionView
  /** Commander dictionary lookup (`dsh-commander` namespace). */
  t(key: string, vars?: Record<string, string | number>): string
}

/** One active board task projected to a menu row and its insertion text. */
export interface TaskMentionRow {
  readonly id: string
  readonly title: string
  /** `标题 id` (no trailing space; `onPick` appends the separating space). */
  readonly reference: string
}

/**
 * Project the current board tasks into menu rows.
 * Trash/unknown statuses are excluded via `boardVisibleTasks`; snapshot order
 * is preserved so the menu matches the board's task rows.
 * @param tasks - snapshot tasks (all statuses).
 * @returns rows for active board tasks.
 */
export function taskMentionRows(tasks: readonly TaskView[]): TaskMentionRow[] {
  return boardVisibleTasks(tasks).map((task) => {
    const title = (typeof task.title === 'string' ? task.title.trim() : '') || task.id
    return { id: task.id, title, reference: taskReferenceText(task) }
  })
}

/** One informational row: keeps the menu open while explaining an empty list. */
function infoCandidate(section: string, label: string, description?: string): InputTriggerCandidate {
  return {
    name: label,
    label,
    section,
    ...(description === undefined || description === '' ? {} : { description }),
  }
}

/** One task row; `value` carries the exact reference text for `onPick`. */
function rowCandidate(row: TaskMentionRow, section: string): InputTriggerCandidate {
  return {
    name: row.title,
    label: row.title,
    description: row.id,
    section,
    value: row.reference,
  }
}

/**
 * Build the candidates for one open `@` menu.
 *
 * Empty states are rows, not an auto-closed menu: a store still loading (or a
 * board with no active tasks) explains itself while the native file/session
 * groups stay available beside it.
 *
 * @param view - live client view.
 * @param query - text between `@` and the caret.
 * @param t - commander dictionary.
 * @returns menu rows in display order.
 */
export function taskMentionCandidates(
  view: TaskMentionView,
  query: string,
  t: TaskMentionDeps['t'],
): readonly InputTriggerCandidate[] {
  const rows = taskMentionRows(view.tasks)
  const section = t('at.tasksSection')
  if (rows.length === 0) {
    const loading = view.connection === 'idle' || view.connection === 'connecting'
    return [infoCandidate(
      section,
      loading ? t('at.tasksLoading') : t('at.tasksEmpty'),
      loading ? '' : t('at.tasksEmptyHint'),
    )]
  }
  const needle = query.trim().toLowerCase()
  if (needle === '') return rows.map(row => rowCandidate(row, section))
  return rows
    .filter(row => `${row.title}\n${row.id}`.toLowerCase().includes(needle))
    .map(row => rowCandidate(row, section))
}

/**
 * Build the `@` task source. Candidates are empty for every session other than
 * the bound commander session, which leaves the native `@` menu behavior intact.
 * @param deps - view reader and dictionary.
 * @returns the trigger source to register into `ctx.inputTriggers`.
 */
export function createTaskMentionSource(deps: TaskMentionDeps): InputTriggerSource {
  return {
    trigger: TASK_MENTION_TRIGGER,
    name: TASK_MENTION_SOURCE,
    order: TASK_MENTION_ORDER,
    showGroupTitle: false,
    async candidates(session, request) {
      const view = deps.getView()
      const commanderSessionId = view.binding?.sessionId
      if (commanderSessionId === undefined || commanderSessionId === ''
        || commanderSessionId !== session.sessionId) {
        return []
      }
      if (request.signal?.aborted === true) return []
      return taskMentionCandidates(view, request.query, deps.t)
    },
    onPick({ candidate }) {
      const reference = typeof candidate.value === 'string' ? candidate.value : ''
      // Information rows carry no value: leave the draft (and the `@` token)
      // untouched and let the shell close the menu.
      if (reference === '') return undefined
      return { text: `${reference} ` }
    },
  }
}

/**
 * Register the task source with the shell's trigger pipeline. As with the
 * workspace source, `inputTriggers` is resolved late through `ctx.inject` so
 * the bundle's `inject` boot graph stays unchanged.
 *
 * @param ctx - the Client plugin context.
 * @param deps - live view and dictionary.
 * @returns whether the dynamic dependency was requested.
 */
export function installTaskMention(ctx: ClientContext, deps: TaskMentionDeps): boolean {
  const inject = ctx.inject
  if (typeof inject !== 'function') {
    console.warn('[dsh-commander] ctx.inject unavailable; commander task @ shortcut disabled')
    return false
  }
  const source = createTaskMentionSource(deps)
  let disposeSource: Disposer | undefined
  const start = (scope: ClientContext): void => {
    disposeSource?.()
    disposeSource = undefined
    const inputTriggers = readInputTriggers(scope)
    if (inputTriggers === undefined) {
      console.warn('[dsh-commander] inputTriggers unavailable; commander task @ shortcut disabled')
      return
    }
    disposeSource = inputTriggers.registerSource(source)
    scope.effect(() => () => {
      disposeSource?.()
      disposeSource = undefined
    }, 'commander: task @ source')
    console.info('[dsh-commander] task @ source registered', {
      name: source.name,
      trigger: source.trigger,
      order: source.order,
    })
  }
  try {
    inject.call(ctx, ['inputTriggers'], start)
    return true
  } catch (error) {
    console.warn('[dsh-commander] commander task @ shortcut install failed', error)
    return false
  }
}
