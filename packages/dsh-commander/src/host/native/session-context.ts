// Host-side attribution for native attention cards.
//
// The approval/question waterfall payloads already carry an Agent identity
// (`agent.id` is the SessionId) and, for questions, the tool call id. The
// commander stores can map that session to its task/workspace. Keeping this in
// the native host bridge means the window page never has to guess attribution.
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
