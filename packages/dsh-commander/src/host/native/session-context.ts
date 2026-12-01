// Host-side attribution for native attention cards.
//
// The approval/question waterfall payloads already carry an Agent identity
// (`agent.id` is the SessionId) and, for questions, the tool call id. The
// commander stores can map that session to its task/workspace. Keeping this in
// the native host bridge means the window page never has to guess attribution.
import { basename } from 'node:path'

export interface SessionContextView {
  sessionId?: string
  taskId?: string
  workspaceId?: string
  workspaceName?: string
  taskTitle?: string
  sessionTitle?: string
}

/** Map a session id to the commander task/workspace context, when known. */
export type ResolveSessionContext = (
  sessionId: string,
) => SessionContextView | undefined | Promise<SessionContextView | undefined>

/** Minimal workspace row from DSH workspaceRegistry / commander stores. */
export interface WorkspaceCandidate {
  id: string
  name?: string
  path?: string
  sessionIds?: readonly string[]
}

function underPath(cwd: string | undefined, path: string | undefined): boolean {
  if (cwd === undefined || path === undefined || path === '') return false
  const base = path.replace(/[\\/]+$/, '')
  if (base === '') return false
  return cwd === base || cwd.startsWith(`${base}/`) || cwd.startsWith(`${base}\\`)
}

/**
 * Resolve the workspace for a native card.
 *
 * Priority: the commander task's preferred workspace → registry sessionIds →
 * session cwd under a registered workspace path → commander stored workspace by
 * id/path → cwd basename. Falling back to the cwd basename is important for
 * sessions owned by other products (e.g. htDot) that are not commander task
 * work sessions; they never appear in SessionLinkRecord.
 */
export function resolveWorkspaceContext(input: {
  sessionId: string
  cwd?: string
  preferredId?: string
  preferredName?: string
  registered?: readonly WorkspaceCandidate[]
  stored?: readonly WorkspaceCandidate[]
}): { workspaceId?: string; workspaceName: string } {
  const candidates = new Map<string, WorkspaceCandidate>()
  for (const row of [...(input.registered ?? []), ...(input.stored ?? [])]) {
    if (row.id === '' || candidates.has(row.id)) continue
    candidates.set(row.id, row)
  }
  const all = [...candidates.values()]
  const preferred = input.preferredId !== undefined && input.preferredId !== ''
    ? candidates.get(input.preferredId)
    : undefined

  let matched = preferred
  // A commander task/workspace attribution is authoritative even if the
  // registry has not been refreshed yet; only fall through when there is no
  // preferred id at all.
  if (matched === undefined && (input.preferredId === undefined || input.preferredId === '')) {
    matched = all.find(row => (row.sessionIds ?? []).includes(input.sessionId))
  }
  if (matched === undefined && (input.preferredId === undefined || input.preferredId === '')) {
    matched = all
      .filter(row => underPath(input.cwd, row.path))
      .sort((a, b) => (b.path?.length ?? 0) - (a.path?.length ?? 0))[0]
  }

  const workspaceId = matched?.id ?? (input.preferredId !== undefined && input.preferredId !== '' ? input.preferredId : undefined)
  const fromRow = matched?.name?.trim() || (matched?.path === undefined ? '' : basename(matched.path))
  const fallback = input.preferredName?.trim()
    || (input.cwd === undefined ? '' : basename(input.cwd))
    || (workspaceId === undefined ? '' : workspaceId.slice(0, 8))
  return {
    ...(workspaceId === undefined ? {} : { workspaceId }),
    workspaceName: fromRow || fallback,
  }
}
