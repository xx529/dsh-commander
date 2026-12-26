// 任务变更广播调度器：leading + trailing 节流合并、同 taskId 保留最新视图、计数每批一次、不丢最后状态。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_TASK_BROADCAST_WINDOW_MS,
  createTaskBroadcastScheduler,
  resolveTaskBroadcastWindowMs,
} from '../../src/host/query/task-broadcast-scheduler.ts'

interface FakeTimer {
  fire(): void
  pending(): boolean
}

function createHarness(windowMs: number) {
  const tasks: Array<[string, string]> = []
  let counts = 0
  let timer: (() => void) | undefined
  let timerMs: number | undefined
  const harness: FakeTimer & {
    tasks: typeof tasks
    countCalls(): number
    timerMs(): number | undefined
    scheduler: ReturnType<typeof createTaskBroadcastScheduler<string>>
  } = {
    tasks,
    countCalls: () => counts,
    timerMs: () => timerMs,
    fire() {
      const fn = timer
      timer = undefined
      timerMs = undefined
      fn?.()
    },
    pending: () => timer !== undefined,
    scheduler: createTaskBroadcastScheduler<string>({
      windowMs,
      onTask: (taskId, view) => { tasks.push([taskId, view]) },
      onCounts: () => { counts += 1 },
      setTimer: (fn, ms) => {
        timer = fn
        timerMs = ms
        return fn
      },
      clearTimer: () => {
        timer = undefined
        timerMs = undefined
      },
    }),
  }
  return harness
}

test('窗口内首个变更立即发（leading），后续同 taskId 覆盖，窗口结束发最后状态（trailing）且计数每批一次', () => {
  const h = createHarness(300)
  h.scheduler.push('a', 'a-v1')
  // leading：首个变更立即下发，并开一个 300ms 窗口。
  assert.deepEqual(h.tasks, [['a', 'a-v1']])
  assert.equal(h.countCalls(), 1)
  assert.equal(h.timerMs(), 300)

  h.scheduler.push('a', 'a-v2')
  h.scheduler.push('b', 'b-v1')
  h.scheduler.push('a', 'a-v3')
  // 窗口内只入 pending，不立即下发；同 taskId 只留最新视图。
  assert.deepEqual(h.tasks, [['a', 'a-v1']])
  assert.equal(h.countCalls(), 1)
  assert.equal(h.scheduler.pendingCount(), 2)

  h.fire()
  // trailing：按首次入 pending 的顺序发 a-v3、b-v1；计数只发一次。
  assert.deepEqual(h.tasks, [['a', 'a-v1'], ['a', 'a-v3'], ['b', 'b-v1']])
  assert.equal(h.countCalls(), 2)
  assert.equal(h.scheduler.pendingCount(), 0)

  // 窗口已关闭：下一个变更重新 leading。
  h.scheduler.push('c', 'c-v1')
  assert.deepEqual(h.tasks.at(-1), ['c', 'c-v1'])
  assert.equal(h.countCalls(), 3)
})

test('窗口内只有首个变更时，窗口结束不重复广播（无 pending 不发 counts）', () => {
  const h = createHarness(300)
  h.scheduler.push('a', 'only')
  h.fire()
  assert.deepEqual(h.tasks, [['a', 'only']])
  assert.equal(h.countCalls(), 1)
})

test('不丢最后一次变更：连续覆盖后 trailing 发出的是最新视图', () => {
  const h = createHarness(300)
  h.scheduler.push('a', 'v1')
  for (let i = 2; i <= 10; i += 1) h.scheduler.push('a', `v${i}`)
  assert.equal(h.scheduler.pendingCount(), 1)
  h.fire()
  assert.deepEqual(h.tasks, [['a', 'v1'], ['a', 'v10']])
})

test('windowMs <= 0 退化为逐条立即下发（每条都带一次 counts）', () => {
  const h = createHarness(0)
  h.scheduler.push('a', 'v1')
  h.scheduler.push('a', 'v2')
  assert.deepEqual(h.tasks, [['a', 'v1'], ['a', 'v2']])
  assert.equal(h.countCalls(), 2)
  assert.equal(h.pending(), false)
})

test('flush 立即发出 pending 并关闭窗口；dispose 清掉定时器与 pending', () => {
  const h = createHarness(300)
  h.scheduler.push('a', 'v1')
  h.scheduler.push('a', 'v2')
  h.scheduler.flush()
  assert.deepEqual(h.tasks, [['a', 'v1'], ['a', 'v2']])
  assert.equal(h.countCalls(), 2)
  assert.equal(h.pending(), false)
  assert.equal(h.scheduler.pendingCount(), 0)

  h.scheduler.push('a', 'v3')
  h.scheduler.push('a', 'v4')
  h.scheduler.dispose()
  assert.equal(h.pending(), false)
  assert.equal(h.scheduler.pendingCount(), 0)
  // dispose 后不再入队 / 不再发。
  h.scheduler.push('a', 'v5')
  assert.deepEqual(h.tasks, [['a', 'v1'], ['a', 'v2'], ['a', 'v3']])
})

test('resolveTaskBroadcastWindowMs：默认 300ms，node --test 下 0，环境变量优先并校验非法值', () => {
  assert.equal(DEFAULT_TASK_BROADCAST_WINDOW_MS, 300)
  assert.equal(resolveTaskBroadcastWindowMs({} as NodeJS.ProcessEnv), 300)
  assert.equal(resolveTaskBroadcastWindowMs({ NODE_TEST_CONTEXT: 'child-v8' } as NodeJS.ProcessEnv), 0)
  assert.equal(resolveTaskBroadcastWindowMs({ NODE_TEST_CONTEXT: 'child-v8', DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS: '50' } as NodeJS.ProcessEnv), 50)
  assert.equal(resolveTaskBroadcastWindowMs({ DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS: '0' } as NodeJS.ProcessEnv), 0)
  // 非法值回落默认。
  assert.equal(resolveTaskBroadcastWindowMs({ DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS: 'abc' } as NodeJS.ProcessEnv), 300)
  assert.equal(resolveTaskBroadcastWindowMs({ DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS: '-5' } as NodeJS.ProcessEnv), 300)
})
