// 「尚未提供证据」最小复现：用指挥官现场调用形态跑 commander_task_report。
// 运行：node /tmp/dsh-repro/evidence-repro.mts
import { createCommanderTools } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/tools/index.ts'
import { createStores } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/store/index.ts'
import { commanderDomainSpec } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/domain.ts'
import { createFakeAgent, createFakeCtx, createFakeSessionController, createFakeStorageDomain } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/tests/fakes/fakes.ts'
import type { TaskRecord } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/schema.ts'

const events = [{ seq: 1 }, { seq: 5 }, { seq: 10 }]

async function run(taskOverrides: Partial<TaskRecord>, args: Record<string, unknown>) {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  const task: TaskRecord = {
    v: 1, id: 'task_mxiuwuax069b2c', title: '复现任务', goal: '复现', status: 'running', workspaceId: 'ws-a', priority: 'normal',
    commandId: '', primarySessionId: 'session-work-1', assignments: ['session-work-1'], acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...taskOverrides,
  }
  await stores.tasks.put(task)
  const ctx = createFakeCtx({
    services: {
      sessions: { get: async (sessionId: string) => ({ id: sessionId, events }) },
      sessionController: createFakeSessionController(),
      sessionQuery: { listSessions: async () => [] },
      workspaceRegistry: { list: async () => [], get: async () => undefined },
    },
  }) as never
  const tools = createCommanderTools({
    ctx,
    stores,
    dispatchService: { dispatchTask: async () => ({ status: 'rejected', code: 'x', message: 'x' }), currentPending: () => null, prune: () => 0, decisions: {} as never },
    commanderSessionId: () => 'session-commander',
    now: () => 5000,
  })
  await tools.prepare()
  const spec = tools.specs()?.commander_task_report as {
    output: { render: (args: unknown, value: unknown) => Array<{ text: string }> }
    execute: (args: unknown, exec: unknown) => Promise<unknown>
  }
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const result = await spec.execute(args, exec)
  const rendered = spec.output.render({}, result).map((block) => block.text).join('\n')
  const stored = stores.tasks.get('task_mxiuwuax069b2c')
  tools.dispose()
  return { result, rendered, acceptance: stored?.acceptance.map((item) => ({ text: item.text, verify: item.verify, evidence: item.evidence, state: item.state })) }
}

const baseArgs = {
  taskId: 'task_mxiuwuax069b2c',
  sessionId: 'session-work-1',
  seqFrom: 1,
  seqTo: 10,
  outcome: 'delivered',
  summary: '工作会话已实现导出与提示，调用方给出验收项。',
  // 现场形态：远端绝对路径 + 工作区外路径，材料挂不上（和证据判定无关）。
  materials: [{ kind: 'file', title: '评估报告', path: '/home/sunteng/Open Design/out/report.pdf' }],
}

const noEvidence = await run({}, {
  ...baseArgs,
  acceptance: [
    { text: '导出 CSV 可用', verify: '点击导出并检查文件', derivedFromSeq: 10 },
    { text: '空数据提示正确', verify: '空数据导出观察提示', derivedFromSeq: 10 },
  ],
})
console.log('=== A. 现场形态：只有 text/verify/derivedFromSeq（无 evidence） ===')
console.log('tool result:', JSON.stringify(noEvidence.result))
console.log('render     :', noEvidence.rendered)
console.log('stored     :', JSON.stringify(noEvidence.acceptance))

const withEvidence = await run({}, {
  ...baseArgs,
  acceptance: [
    { text: '导出 CSV 可用', verify: '点击导出并检查文件', evidence: 'seq 9 tool/result: export.csv 3 行，exit 0', derivedFromSeq: 9 },
    { text: '空数据提示正确', verify: '空数据导出观察提示', evidence: 'seq 10 assistant: 提示「没有可导出的数据」', derivedFromSeq: 10 },
  ],
})
console.log('\n=== B. 同样两条，但每条补上 evidence ===')
console.log('tool result:', JSON.stringify(withEvidence.result))
console.log('render     :', withEvidence.rendered)
console.log('stored     :', JSON.stringify(withEvidence.acceptance))
