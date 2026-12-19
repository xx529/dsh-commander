// DSH 0.3.x 工具可见性集成：apply() 经 include(AgentToolRegistry) 注册 10 个工具，
// 绑定/换任（onBound → tools.sync）与 agent/created 都同步按 Agent 放行；不触碰真实宿主/DSH。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../../src/host/index.ts'
import {
  createFakeAgents,
  createFakeCtx,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
  disposeAll,
} from '../fakes/fakes.ts'
import { createFakeAgent } from '../fakes/fakes.ts'

interface FakeRegistry {
  registered: Array<{ name?: string }>
  sets: Array<{ agent: unknown; names: string[] }>
}

test('DSH 0.3.x：绑定/换任与 agent/created 同步 AgentToolRegistry 的按 Agent 工具可见性', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-commander-rc3-tools-'))
  const packageDir = join(root, 'node_modules', '@deepseek-ai', 'dsh-tools')
  mkdirSync(packageDir, { recursive: true })
  writeFileSync(join(root, 'bin.js'), '')
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-tools',
    version: '0.3.0-rc.3-fixture',
    type: 'module',
    exports: { '.': './index.js', './pipeline': './pipeline.js' },
  }))
  writeFileSync(join(packageDir, 'index.js'), 'export const defineTool = (spec) => spec\n')
  writeFileSync(join(packageDir, 'pipeline.js'), [
    'export class AgentToolRegistry {',
    '  constructor() {',
    '    this.registered = []',
    '    this.sets = []',
    '    globalThis.__commanderFakeAgentToolRegistries.push(this)',
    '  }',
    '  register(tool) {',
    '    this.registered.push(tool)',
    '    return () => {',
    '      const index = this.registered.indexOf(tool)',
    '      if (index >= 0) this.registered.splice(index, 1)',
    '    }',
    '  }',
    '  set(agent, names) { this.sets.push({ agent, names: [...names] }) }',
    '}',
    '',
  ].join('\n'))

  const registries: FakeRegistry[] = []
  ;(globalThis as Record<string, unknown>).__commanderFakeAgentToolRegistries = registries
  const previousEntry = process.env.DSH_CLI_ENTRY
  process.env.DSH_CLI_ENTRY = join(root, 'bin.js')

  try {
    const included: unknown[] = []
    const toolsService = {
      register: () => { throw new Error('rc3 路径不应调用 register(tool, {when})') },
      include(registry: unknown) {
        included.push(registry)
        return () => {
          const index = included.indexOf(registry)
          if (index >= 0) included.splice(index, 1)
        }
      },
    }
    const storage = createFakeStorageDomain()
    const webServer = createFakeWebServer()
    const controller = createFakeSessionController()
    const agents = createFakeAgents()
    agents.add('session-worker') // 插件加载时已存在的非指挥官 Agent
    const ctx = createFakeCtx({
      services: {
        storageDomain: storage,
        webServer,
        sessionController: controller,
        workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: [] }]),
        agents,
        tools: toolsService,
      },
    })
    await apply(ctx)
    assert.equal(registries.length, 1)
    const registry = registries[0] as FakeRegistry
    assert.equal(registry.registered.length, 10)
    assert.deepEqual(included, [registry])
    const lastSet = (agent: unknown): string[] | undefined => [...registry.sets].reverse().find((item) => item.agent === agent)?.names
    assert.deepEqual(lastSet(agents.get('session-worker')), [], '加载时已有非指挥官 Agent 不授予工具')

    // 首次绑定：onBound → tools.sync，新指挥官 Agent 得到 10 个工具
    controller.nextSessionId = 'session-commander-1'
    const commander1 = agents.add('session-commander-1')
    const bind1 = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/a', requestId: 'req_bind_1' })
    assert.equal(bind1.status, 200)
    assert.equal(lastSet(commander1)?.length, 10)

    // 换任：旧指挥官收回，新指挥官授予
    controller.nextSessionId = 'session-commander-2'
    const commander2 = agents.add('session-commander-2')
    const bind2 = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/a', requestId: 'req_bind_2' })
    assert.equal(bind2.status, 200)
    assert.deepEqual(lastSet(commander1), [], '旧指挥官应收回工具')
    assert.equal(lastSet(commander2)?.length, 10, '新指挥官应获得工具')

    // agent/created：晚创建/恢复的指挥官 Agent 立即获得工具
    controller.nextSessionId = 'session-commander-3'
    const bind3 = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/a', requestId: 'req_bind_3' })
    assert.equal(bind3.status, 200)
    const lateCommander = createFakeAgent({ sessionId: 'session-commander-3' })
    ctx.emit('agent/created', { agent: lateCommander })
    assert.equal(lastSet(lateCommander)?.length, 10)

    disposeAll(ctx)
    assert.equal(included.length, 0, 'dispose 应移除 include')
    assert.equal(registry.registered.length, 0, 'dispose 应注销全部工具')
  } finally {
    if (previousEntry === undefined) delete process.env.DSH_CLI_ENTRY
    else process.env.DSH_CLI_ENTRY = previousEntry
    delete (globalThis as Record<string, unknown>).__commanderFakeAgentToolRegistries
    rmSync(root, { recursive: true, force: true })
  }
})
