// M3 commander_task_report 工具：schema/seq 校验/只整理不评估/状态迁移与 evidence 状态。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderTools } from '../../src/host/tools/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeAgent, createFakeCtx, createFakeSessionController, createFakeStorageDomain } from '../fakes/fakes.ts'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TaskRecord } from '../../src/host/schema.ts'


async function setup(taskOverrides: Partial<TaskRecord> = {}, events: Array<{ seq: number }> = [{ seq: 1 }, { seq: 5 }, { seq: 10 }]) {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  const task: TaskRecord = {
    v: 1, id: 'task_report_1', title: '报告任务', goal: '整理报告', status: 'running', workspaceId: 'ws-a', priority: 'normal',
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
  const spec = tools.specs()?.commander_task_report as { parameters?: unknown; output: { schema: unknown }; execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  return { stores, tools, spec, exec }
}

test('commander_task_report writes acceptance/timeline and sets review for delivered outcome', async () => {
  const { stores, tools, spec, exec } = await setup()
  const result = (await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [
      { text: '导出功能可用', evidence: 'commit abc123', derivedFromSeq: 5 },
      { text: '未覆盖边界', verify: '需要补充用例', derivedFromSeq: 8 },
    ],
    summary: '本轮完成导出修复，测试通过；边界用例待补。',
  }, exec)) as { taskId: string; status: string; evidenceState: string; insufficient?: string[] }
  assert.equal(result.status, 'review')
  assert.equal(result.evidenceState, 'insufficient')
  assert.deepEqual(result.insufficient, ['未覆盖边界'])
  const task = stores.tasks.get('task_report_1')
  assert.equal(task?.status, 'review')
  assert.equal(task?.acceptance.length, 2)
  assert.equal(task?.acceptance[0]?.state, 'evidence_present')
  assert.equal(task?.acceptance[1]?.state, 'insufficient')
  assert.deepEqual(task?.acceptance[0]?.derivedFrom, { sessionId: 'session-work-1', seq: 5 })
  // summary 原文必须落库（看板抽屉「整理报告」行展示），时间取本次整理的 now。
  assert.deepEqual(task?.reportSummary, { text: '本轮完成导出修复，测试通过；边界用例待补。', at: 5000, round: 1 })
  assert.equal(task?.timeline.at(-1)?.type, 'report')
  assert.equal(task?.timeline.at(-1)?.round, 1)
  tools.dispose()
})

test('commander_task_report summary：空串不落库（保留旧摘要）；blocked 报告也写 summary', async () => {
  const kept = await setup()
  await kept.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'blocked', acceptance: [], summary: '等外部依赖' }, kept.exec)
  assert.deepEqual(kept.stores.tasks.get('task_report_1')?.reportSummary, { text: '等外部依赖', at: 5000, round: 1 })
  await kept.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'no_progress', acceptance: [], summary: '' }, kept.exec)
  // 空 summary 不清空上一次摘要
  assert.deepEqual(kept.stores.tasks.get('task_report_1')?.reportSummary, { text: '等外部依赖', at: 5000, round: 1 })
  kept.tools.dispose()
})

test('commander_task_report blocked/no_progress outcome 状态迁移', async () => {
  const blocked = await setup()
  const blockedResult = (await blocked.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'blocked', acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 2 }], summary: 'blocked' }, blocked.exec)) as { status: string }
  assert.equal(blockedResult.status, 'blocked')
  const noProgress = await setup()
  const runningResult = (await noProgress.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'no_progress', acceptance: [], summary: 'none' }, noProgress.exec)) as { status: string }
  assert.equal(runningResult.status, 'running')
  blocked.tools.dispose()
  noProgress.tools.dispose()
})

test('commander_task_report rejects seq 越界/未绑定会话/缺 derivedFromSeq/非法 outcome', async () => {
  const { tools, spec, exec } = await setup()
  const outOfRange = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 2, seqTo: 99, outcome: 'delivered', acceptance: [], summary: 's' }, exec)) as { ok: boolean; code: string }
  assert.equal(outOfRange.code, 'invalid_request')
  const unbound = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-other', seqFrom: 1, seqTo: 10, outcome: 'delivered', acceptance: [], summary: 's' }, exec)) as { ok: boolean; code: string }
  assert.equal(unbound.code, 'conflict')
  const missingSeq = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered', acceptance: [{ text: 'A' }], summary: 's' }, exec)) as { ok: boolean; code: string }
  assert.equal(missingSeq.code, 'invalid_request')
  const badOutcome = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'nope', acceptance: [], summary: 's' }, exec)) as { ok: boolean; code: string }
  assert.equal(badOutcome.code, 'invalid_request')
  tools.dispose()
})


test('commander_task_report: review 必须有 acceptance（delivered/partial 空 → invalid_request 不改任务）；blocked 允许空', async () => {
  const rejected = await setup()
  const result = (await rejected.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered', acceptance: [], summary: 's' }, rejected.exec)) as { ok: boolean; code: string; message: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'invalid_request')
  assert.match(result.message, /at least 1 acceptance/)
  // 任务保持原状态（running），未被写成 review
  assert.equal(rejected.stores.tasks.get('task_report_1')?.status, 'running')
  const partial = (await rejected.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'partial', acceptance: [], summary: 's' }, rejected.exec)) as { ok: boolean; code: string }
  assert.equal(partial.code, 'invalid_request')
  const blocked = (await rejected.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'blocked', acceptance: [], summary: 's' }, rejected.exec)) as { status?: string; ok?: boolean }
  assert.equal(blocked.status, 'blocked') // blocked 允许空 acceptance
  assert.equal(rejected.stores.tasks.get('task_report_1')?.status, 'blocked')
  // no_progress + 空 acceptance 也允许（→ running，不触发 review 不变量）
  const noProgress = await setup()
  const noProgressResult = (await noProgress.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'no_progress', acceptance: [], summary: 's' }, noProgress.exec)) as { status?: string; ok?: boolean }
  assert.equal(noProgressResult.status, 'running')
  assert.equal(noProgress.stores.tasks.get('task_report_1')?.status, 'running')
  noProgress.tools.dispose()
  rejected.tools.dispose()
})

test('commander_task_report round>1：只接受当前轮主会话，报告 summary 带 round', async () => {
  const ok = await setup({ round: 2, primarySessionId: 'session-work-1', assignments: ['session-work-1', 'session-old'] })
  const result = (await ok.spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered', acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 2 }], summary: '第二轮' }, ok.exec)) as { status: string }
  assert.equal(result.status, 'review')
  const task = ok.stores.tasks.get('task_report_1')
  assert.equal(task?.reportSummary?.round, 2)
  assert.equal(task?.timeline.at(-1)?.round, 2)
  ok.tools.dispose()

  const stale = await setup({ round: 2, primarySessionId: 'session-work-1', assignments: ['session-work-1', 'session-old'] })
  const rejected = (await stale.spec.execute({ taskId: 'task_report_1', sessionId: 'session-old', seqFrom: 1, seqTo: 10, outcome: 'delivered', acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 2 }], summary: '旧会话' }, stale.exec)) as { ok: boolean; code: string }
  assert.equal(rejected.ok, false)
  assert.equal(rejected.code, 'conflict')
  stale.tools.dispose()
})


test('commander_task_report 写入显式材料并自动归并 present 文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-commander-report-mat-'))
  try {
    const png = join(dir, 'shot.png')
    const pdf = join(dir, 'report.pdf')
    await writeFile(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64'))
    await writeFile(pdf, Buffer.from('%PDF-1.4\n% test\n', 'utf8'))
    const realPng = await realpath(png)
    const events = [
      { seq: 1 },
      { seq: 5, type: 'deliverables/presented', data: { files: [{ path: png, description: '配置截图' }, { path: pdf, description: '评估报告' }] } },
      { seq: 10 },
    ] as never
    const { stores, tools, spec, exec } = await setup({}, events)
    const result = (await spec.execute({
      taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
      acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 5 }],
      summary: '带材料',
      materials: [
        { kind: 'link', title: '官方发布记录', url: 'https://docs.z.ai/release-notes', acceptanceIndex: 0 },
        { kind: 'image', title: '配置截图', path: png, acceptanceIndex: 0 },
      ],
    }, exec)) as { materials: number; materialWarnings?: string[] }
    assert.equal(result.materials, 3)
    assert.equal(result.materialWarnings, undefined)
    const task = stores.tasks.get('task_report_1')
    assert.equal(task?.reportMaterials?.length, 3)
    const link = task?.reportMaterials?.find((material) => material.kind === 'link')
    assert.deepEqual(link?.acceptanceIds, [task?.acceptance[0]?.id])
    const image = task?.reportMaterials?.find((material) => material.kind === 'image')
    assert.equal(image?.path, realPng)
    assert.equal(image?.source, 'commander')
    assert.equal(task?.reportMaterials?.find((material) => material.kind === 'file')?.source, 'presented')
    assert.equal(task?.timeline.at(-1)?.type, 'report')
    assert.match(task?.timeline.at(-1)?.text ?? '', /材料 3 项/)
    tools.dispose()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- 自动进待验收（待报）后的 report
const pendingTask = (overrides: Partial<TaskRecord> = {}) => setup({ status: 'review', statusEnteredAt: 3, reportPending: { since: 3, sessionId: 'session-work-1' }, ...overrides })

test('commander_task_report 接收自动进 review 的待报任务：delivered 清标记并写验收', async () => {
  const { stores, spec, exec, tools } = await pendingTask()
  const result = (await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [{ text: '自动进待验收后仍可报告', evidence: 'seq 5', derivedFromSeq: 5 }], summary: '报告到达',
  }, exec)) as { status: string; ok?: boolean }
  assert.equal(result.status, 'review')
  const task = stores.tasks.get('task_report_1')
  assert.equal(task?.status, 'review')
  assert.equal(task?.reportPending, undefined)
  assert.equal(task?.acceptance.length, 1)
  assert.deepEqual(task?.reportSummary, { text: '报告到达', at: 5000, round: 1 })
  // 清「待报」只更新 updatedAt；列内排序键仍是进入 review 的时刻。
  assert.equal(task?.updatedAt, 5000)
  assert.equal(task?.statusEnteredAt, 3)
  assert.equal(task?.timeline.at(-1)?.type, 'report')
  tools.dispose()
})

test('待报任务 report(delivered) 缺验收项仍拒绝且保留标记（可重试，不静默丢）', async () => {
  const { stores, spec, exec, tools } = await pendingTask()
  const result = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered', acceptance: [], summary: 's' }, exec)) as { ok: boolean; code: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'invalid_request')
  assert.equal(stores.tasks.get('task_report_1')?.status, 'review')
  assert.equal(stores.tasks.get('task_report_1')?.reportPending !== undefined, true)
  tools.dispose()
})

test('待报任务 report(blocked) 允许：转 blocked 并清标记', async () => {
  const { stores, spec, exec, tools } = await pendingTask()
  const result = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'blocked', acceptance: [], summary: '会话异常结束，等外部依赖' }, exec)) as { status: string }
  assert.equal(result.status, 'blocked')
  const task = stores.tasks.get('task_report_1')
  assert.equal(task?.status, 'blocked')
  assert.equal(task?.reportPending, undefined)
  assert.equal(task?.block?.code, 'report_blocked')
  assert.equal(task?.block?.reason, '会话异常结束，等外部依赖')
  tools.dispose()
})

test('待报任务 report(no_progress) 被拒绝（已自动进待验收，不适用），标记保留', async () => {
  const { stores, spec, exec, tools } = await pendingTask()
  const result = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'no_progress', acceptance: [], summary: 's' }, exec)) as { ok: boolean; code: string; message: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'invalid_request')
  assert.match(result.message, /no_progress/u)
  assert.equal(stores.tasks.get('task_report_1')?.status, 'review')
  assert.equal(stores.tasks.get('task_report_1')?.reportPending !== undefined, true)
  tools.dispose()
})

test('普通待验收（无待报标记）仍拒绝 report，语义不变', async () => {
  const acceptance = [{ id: 'acc_1', text: 'A', source: 'commander' as const, state: 'evidence_present' as const }]
  const { spec, exec, tools } = await setup({ status: 'review', acceptance })
  const result = (await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered', acceptance: [{ text: 'B', derivedFromSeq: 5 }], summary: 's' }, exec)) as { ok: boolean; code: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'invalid_status')
  tools.dispose()
})

// ---------------------------------------------------------------- 证据口径回归（2026-12-11）
// 现场形态：指挥官只填 text/verify/derivedFromSeq、不填 evidence → 全部验收项判 insufficient。
test('commander_task_report：只填 text+verify+derivedFromSeq → 全部 insufficient（verify/derivedFromSeq 不算证据）', async () => {
  const { stores, spec, exec, tools } = await setup()
  const result = (await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [
      { text: '导出 CSV 可用', verify: '点击导出并检查文件', derivedFromSeq: 10 },
      { text: '空数据提示正确', verify: '空数据导出观察提示', derivedFromSeq: 10 },
    ],
    summary: '两项已实现。',
  }, exec)) as { status: string; evidenceState: string; insufficient?: string[] }
  assert.equal(result.status, 'review')
  assert.equal(result.evidenceState, 'insufficient')
  assert.deepEqual(result.insufficient, ['导出 CSV 可用', '空数据提示正确'])
  const task = stores.tasks.get('task_report_1')
  assert.deepEqual(task?.acceptance.map((item) => item.state), ['insufficient', 'insufficient'])
  // verify 原样保留（只做展示），但不参与 state 判定。
  assert.equal(task?.acceptance[0]?.verify, '点击导出并检查文件')
  assert.equal(task?.acceptance[0]?.evidence, undefined)
  tools.dispose()
})

test('commander_task_report render：insufficient 时点名 acceptance[].evidence（verify 不计入）', async () => {
  const { spec, exec, tools } = await setup()
  const result = await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [
      { text: 'A', verify: '看日志', derivedFromSeq: 10 },
      { text: 'B', verify: '看截图', derivedFromSeq: 10 },
    ],
    summary: 's',
  }, exec)
  const render = (spec as unknown as { output: { render: (args: unknown, value: unknown) => Array<{ text: string }> } }).output.render
  const text = render({}, result).map((block) => block.text).join('\n')
  assert.match(text, /insufficient=2/u)
  assert.match(text, /acceptance\[\]\.evidence/u)
  assert.match(text, /verify/u)
  tools.dispose()
})

test('commander_task_report：evidence 非字符串 → invalid_request（不再静默丢字段）', async () => {
  const { stores, spec, exec, tools } = await setup()
  const result = (await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [{ text: 'A', evidence: ['seq 5'], derivedFromSeq: 5 }],
    summary: 's',
  }, exec)) as { ok: boolean; code: string; message: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'invalid_request')
  assert.match(result.message, /evidence/u)
  assert.equal(stores.tasks.get('task_report_1')?.status, 'running')
  tools.dispose()
})

test('commander_task_get 暴露 reportPending：自动进待验收为 true，report 后为 false', async () => {
  const { tools, spec, exec } = await pendingTask()
  const getSpec = tools.specs()?.commander_task_get as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const before = (await getSpec.execute({ taskId: 'task_report_1' }, exec)) as { status: string; reportPending: boolean }
  assert.equal(before.status, 'review')
  assert.equal(before.reportPending, true)
  await spec.execute({ taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'partial', acceptance: [{ text: 'A', derivedFromSeq: 5 }], summary: '报告' }, exec)
  const after = (await getSpec.execute({ taskId: 'task_report_1' }, exec)) as { status: string; reportPending: boolean }
  assert.equal(after.status, 'review')
  assert.equal(after.reportPending, false)
  tools.dispose()
})

test('commander_task_report conclusionTags：可选字段；trim/折空白/去重/每条截 16 字/取前 5；非法 tone→neutral；永远不拒绝报告', async () => {
  const { stores, spec, exec } = await setup()
  const result = (await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 5 }],
    summary: '本轮结论摘要',
    conclusionTags: [
      { text: '  美东未上架  ', tone: 'risk' },
      { text: '美东未上架', tone: 'positive' }, // 去重（trim 后同名）
      { text: '', tone: 'warn' }, // 空串跳过
      { text: '多\n行  文本', tone: 'positive' }, // 折成单空格
      { text: '字'.repeat(18), tone: 'warn' }, // 截 16 字
      { text: '仅北京 新加坡', tone: 'unsupported' }, // 未知 tone → neutral
      { text: '待手动重启', tone: 'warn' }, // 第 5 条
      { text: '第六条应被丢弃', tone: 'positive' }, // 超过 5 条 → 丢弃
    ],
  }, exec)) as { status?: string }
  assert.equal(result.status, 'review')
  const task = stores.tasks.get('task_report_1')
  assert.equal(task?.reportSummary?.text, '本轮结论摘要')
  assert.equal(task?.reportSummary?.at, 5000)
  assert.equal(task?.reportSummary?.round, 1)
  assert.deepEqual(task?.reportSummary?.conclusionTags, [
    { text: '美东未上架', tone: 'risk' },
    { text: '多 行 文本', tone: 'positive' },
    { text: '字'.repeat(16), tone: 'warn' },
    { text: '仅北京 新加坡', tone: 'neutral' },
    { text: '待手动重启', tone: 'warn' },
  ])
})

test('commander_task_report conclusionTags：同一轮重新整理不带标签 → reportSummary 重写并清掉旧标签；旧记录不受影响', async () => {
  const { stores, spec, exec } = await setup()
  await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 5 }],
    summary: '第一版', conclusionTags: [{ text: '美东未上架', tone: 'risk' }],
  }, exec)
  const first = stores.tasks.get('task_report_1')
  assert.deepEqual(first?.reportSummary?.conclusionTags, [{ text: '美东未上架', tone: 'risk' }])
  // 自动进 review 的待报态（review + reportPending）仍允许再报一次。
  await stores.tasks.update('task_report_1', current => ({ ...current, reportPending: { since: 1, sessionId: 'session-work-1' } }), first?.version)
  await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [{ text: 'B', evidence: 'e2', derivedFromSeq: 5 }],
    summary: '第二版（不带标签）',
  }, exec)
  const second = stores.tasks.get('task_report_1')
  assert.deepEqual(second?.reportSummary, { text: '第二版（不带标签）', at: 5000, round: 1 })
  assert.equal('conclusionTags' in (second?.reportSummary ?? {}), false)
})

test('commander_task_report conclusionTags：无有效标签 / 标签形状异常时照常落报告、不写空字段', async () => {
  const { stores, spec, exec } = await setup()
  const result = (await spec.execute({
    taskId: 'task_report_1', sessionId: 'session-work-1', seqFrom: 1, seqTo: 10, outcome: 'delivered',
    acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 5 }],
    summary: '标签异常也不拒绝报告',
    conclusionTags: [{ text: '' }, { tone: 'positive' }, { text: '   ', tone: 'warn' }],
  }, exec)) as { status?: string; ok?: boolean }
  assert.equal(result.status, 'review')
  assert.deepEqual(stores.tasks.get('task_report_1')?.reportSummary, { text: '标签异常也不拒绝报告', at: 5000, round: 1 })
})
