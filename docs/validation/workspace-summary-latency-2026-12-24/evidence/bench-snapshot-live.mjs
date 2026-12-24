// 用 live commander SQLite 的副本量一次 buildSnapshot 的耗时（只读 /tmp 副本，不碰 live）。
import { performance } from 'node:perf_hooks'
import { CommanderDatabase } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/store/sqlite/db.ts'
import { createSqliteStores, createStores } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/store/index.ts'
import { commanderDomainSpec } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/domain.ts'
import { buildSnapshot } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/api/state.ts'
import { createFakeCtx, createFakeStorageDomain } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/tests/fakes/fakes.ts'

const db = CommanderDatabase.open({ path: '/tmp/snapbench/commander.sqlite3', lock: false })
const storage = createFakeStorageDomain()
const domain = await storage.open(commanderDomainSpec)
const legacy = createStores(domain)
const sqlite = createSqliteStores(domain, db)
const stores = { ...sqlite, config: legacy.config }
const ctx = createFakeCtx({ services: {} })
console.log('tasks', stores.tasks.list().length, 'workspaces', stores.workspaces.list().length)

const depsBase = {
  ctx,
  stores,
  binding: { status: 'bound', binding: { sessionId: 'session-c7c218d5-b1d1-42f6-926a-137baa7d3aa9', workspaceId: 'ws', workspacePath: '/x' } },
  messages: [],
  commanderBusy: true,
  rev: 100,
}

for (let i = 0; i < 5; i++) {
  const t0 = performance.now()
  const snap = await buildSnapshot(depsBase)
  const t1 = performance.now()
  console.log(`run ${i}: buildSnapshot ${(t1 - t0).toFixed(1)} ms; active tasks=${snap.tasks.length}; workspaces=${snap.workspaces.length}; target summary?`, snap.workspaces.find(w => w.id === '301f6403-d20e-4f6f-b818-0e790f11f21b')?.summary?.slice(0, 30))
}
db.close()
