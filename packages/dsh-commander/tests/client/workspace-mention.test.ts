/**
 * Commander workspace `@` shortcut: source projection, empty states, and the
 * late registration path into the shell's input-trigger pipeline.
 *
 * The pipeline itself (detection, keyboard, menu surface, span replacement) is
 * owned by DSH; these tests pin this bundle's half: only the bound commander
 * session contributes candidates, mentions are unambiguous, and picks produce
 * plain text that the commander can parse.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WORKSPACE_MENTION_ORDER, WORKSPACE_MENTION_SOURCE, WORKSPACE_MENTION_TRIGGER,
  createWorkspaceMentionSource, installWorkspaceMention, readInputTriggers, workspaceMentionCandidates,
  workspaceMentionRows, type WorkspaceMentionDeps, type WorkspaceMentionView,
} from '../../src/client/workspace-mention.ts'
import type { ClientContext, InputTriggerSource, WorkspaceView } from '../../src/client/types.ts'

const t: WorkspaceMentionDeps['t'] = key => key

function workspace(overrides: Partial<WorkspaceView> & Pick<WorkspaceView, 'id'>): WorkspaceView {
  return { allowed: true, ...overrides }
}

function view(overrides: Partial<WorkspaceMentionView> = {}): WorkspaceMentionView {
  return {
    binding: { sessionId: 'session-commander' },
    workspaces: [
      workspace({ id: 'aaaaaaaa1111', name: 'Alpha', path: '/repos/alpha' }),
      workspace({ id: 'bbbbbbbb2222', name: 'Beta', path: '/repos/beta' }),
    ],
    connection: 'live',
    ...overrides,
  }
}

const deps = (overrides: Partial<WorkspaceMentionView> = {}, translate = t): WorkspaceMentionDeps => ({
  getView: () => view(overrides),
  t: translate,
})

test('rows keep only enabled workspaces and preserve registry order', () => {
  const rows = workspaceMentionRows([
    workspace({ id: 'aaaaaaaa1111', name: 'Alpha', path: '/repos/alpha' }),
    workspace({ id: 'bbbbbbbb2222', name: 'Beta', path: '/repos/beta', allowed: false }),
    workspace({ id: '', name: 'Broken' }),
  ])
  assert.deepEqual(rows.map(row => [row.id, row.name, row.path, row.mention]), [
    ['aaaaaaaa1111', 'Alpha', '/repos/alpha', '@Alpha'],
  ])
})

test('duplicate names append the first eight id characters', () => {
  const rows = workspaceMentionRows([
    workspace({ id: 'aaaaaaaa1111', name: 'Shared', path: '/repos/one' }),
    workspace({ id: 'bbbbbbbb2222', name: 'Shared', path: '/repos/two' }),
    workspace({ id: 'cccccccc3333', name: 'Other', path: '/repos/three' }),
  ])
  assert.deepEqual(rows.map(row => row.mention), ['@Shared(aaaaaaaa)', '@Shared(bbbbbbbb)', '@Other'])
})

test('a missing display name falls back to the id (and stays callable)', () => {
  const rows = workspaceMentionRows([workspace({ id: 'dddddddd4444', path: '/repos/d' })])
  assert.equal(rows[0]?.name, 'dddddddd4444')
  assert.equal(rows[0]?.mention, '@dddddddd4444')
})

test('candidates show the name, the path, and the localized section', () => {
  const rows = workspaceMentionCandidates(view(), '', t)
  assert.deepEqual(rows.map(row => [row.label, row.description, row.section, row.value]), [
    ['Alpha', '/repos/alpha', 'at.section', '@Alpha'],
    ['Beta', '/repos/beta', 'at.section', '@Beta'],
  ])
})

test('the query filters by name, path, or id (case-insensitive)', () => {
  assert.deepEqual(workspaceMentionCandidates(view(), 'bet', t).map(row => row.label), ['Beta'])
  assert.deepEqual(workspaceMentionCandidates(view(), 'REPOS', t).map(row => row.label), ['Alpha', 'Beta'])
  assert.deepEqual(workspaceMentionCandidates(view(), 'bbbb', t).map(row => row.label), ['Beta'])
  assert.deepEqual(workspaceMentionCandidates(view(), 'missing', t), [])
})

test('an empty enabled list is an explanation row, not a silent empty menu', () => {
  const rows = workspaceMentionCandidates(view({ workspaces: [] }), '', t)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.label, 'at.empty')
  assert.equal(rows[0]?.description, 'at.emptyHint')
  assert.equal(rows[0]?.value, undefined)
})

test('a store that is still loading explains itself too', () => {
  const rows = workspaceMentionCandidates(view({ workspaces: [], connection: 'connecting' }), '', t)
  assert.equal(rows[0]?.label, 'at.loading')
  assert.equal(rows[0]?.description, undefined)
})

test('the source serves only the bound commander session', async () => {
  const source = createWorkspaceMentionSource(deps())
  assert.equal(source.trigger, '@')
  assert.equal(source.name, WORKSPACE_MENTION_SOURCE)
  assert.equal(source.order, WORKSPACE_MENTION_ORDER)
  assert.equal(source.showGroupTitle, false)

  const commander = await source.candidates({ sessionId: 'session-commander' }, { query: '' })
  assert.deepEqual(commander.map(row => row.label), ['Alpha', 'Beta'])

  const normal = await source.candidates({ sessionId: 'session-worker' }, { query: '' })
  assert.deepEqual(normal, [])

  const unbound = createWorkspaceMentionSource(deps({ binding: null }))
  assert.deepEqual(await unbound.candidates({ sessionId: 'session-commander' }, { query: '' }), [])
})

test('a pick returns plain @workspace text with a trailing space', () => {
  const source = createWorkspaceMentionSource(deps())
  assert.deepEqual(source.onPick({
    candidate: { name: 'Alpha', value: '@Alpha' },
    session: { sessionId: 'session-commander' },
  }), { text: '@Alpha ' })
  assert.deepEqual(source.onPick({
    candidate: { name: 'Shared', value: '@Shared(aaaaaaaa)' },
    session: { sessionId: 'session-commander' },
  }), { text: '@Shared(aaaaaaaa) ' })
})

test('an information row leaves the draft untouched', () => {
  const source = createWorkspaceMentionSource(deps({ workspaces: [] }))
  assert.equal(source.onPick({
    candidate: { name: 'at.empty' },
    session: { sessionId: 'session-commander' },
  }), undefined)
})

/** Minimal fake Cordis context whose dynamic inject resolves the fake service. */
function fakeContext(inputTriggers: { registerSource(source: InputTriggerSource): () => void } | undefined): ClientContext {
  const ctx: ClientContext = {
    slots: {
      inject: () => () => {},
      register: () => () => {},
    },
    effect(callback) { const dispose = callback(); if (typeof dispose === 'function') dispose() },
    get: () => undefined,
    inject(_deps, callback) {
      callback({
        ...ctx,
        ...(inputTriggers === undefined ? {} : { inputTriggers }),
      })
    },
  }
  return ctx
}

test('install resolves inputTriggers late and registers one source', () => {
  const registered: InputTriggerSource[] = []
  const ctx = fakeContext({ registerSource(source) { registered.push(source); return () => {} } })
  assert.equal(installWorkspaceMention(ctx, deps()), true)
  assert.equal(registered.length, 1)
  assert.equal(registered[0]?.name, WORKSPACE_MENTION_SOURCE)
  assert.equal(registered[0]?.trigger, '@')
})

test('install never throws when the service or ctx.inject is missing', () => {
  const ctx = fakeContext(undefined)
  assert.equal(installWorkspaceMention(ctx, deps()), true)
  assert.equal(readInputTriggers(ctx), undefined)

  const noInject: ClientContext = {
    slots: { inject: () => () => {}, register: () => () => {} },
    effect: () => {},
  }
  assert.equal(installWorkspaceMention(noInject, deps()), false)
})
