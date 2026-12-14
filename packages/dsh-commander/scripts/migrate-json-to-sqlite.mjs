#!/usr/bin/env node
/**
 * JSON → SQLite 迁移 CLI（一次性/预迁移/损坏修复）。
 *
 * 用法：
 *   node scripts/migrate-json-to-sqlite.mjs --dry-run
 *   node scripts/migrate-json-to-sqlite.mjs --keep-pending   # 预迁移；下次 Host 启动按最新 JSON 重跑并激活
 *   node scripts/migrate-json-to-sqlite.mjs                 # 直接激活
 *   node scripts/migrate-json-to-sqlite.mjs --force         # 已激活后强制从 JSON 重导
 *   node scripts/migrate-json-to-sqlite.mjs --repair-corrupt
 *
 * 默认路径：
 *   JSON: <DSH_HOME>/storages/commander
 *   DB:   <JSON>/commander.sqlite3
 *   BACKUP: <DSH_HOME>/storages/commander-backups
 *
 * 迁移只读旧 JSON；写 DB 前先备份 JSON 树与已有 DB；失败回滚，不删/不改旧 JSON。
 * 运行前需 `pnpm --filter dsh-commander build:host`（脚本 import lib/）。
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  allowPositionals: false,
  options: {
    'json-dir': { type: 'string' },
    db: { type: 'string' },
    'backup-root': { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    'keep-pending': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    'repair-corrupt': { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
})

if (values.help) {
  console.log(`Usage: migrate-json-to-sqlite.mjs [options]
  --json-dir <path>    旧 JSON 单元目录（默认 <DSH_HOME>/storages/commander）
  --db <path>          SQLite 文件（默认 <json-dir>/commander.sqlite3）
  --backup-root <path> 备份根（默认 <DSH_HOME>/storages/commander-backups）
  --dry-run            只读校验 JSON，不写 DB
  --keep-pending       预迁移：成功仍保持 pending，下次 Host 启动按最新 JSON 重跑并激活
  --force              active 状态也强制从 JSON 重导
  --repair-corrupt     把损坏 DB 改名保留后按 JSON 重建
`)
  process.exit(0)
}

const libRoot = new URL('../lib/host/store/sqlite/', import.meta.url)
if (!existsSync(new URL('db.js', libRoot))) {
  console.error(`[commander] missing ${new URL('db.js', libRoot).pathname}; run pnpm --filter dsh-commander build:host first`)
  process.exit(2)
}

const { CommanderDatabase } = await import(new URL('db.js', libRoot).href)
const { ensureJsonMigration, jsonSourceFingerprint, readJsonSource, repairCommanderDatabase } = await import(new URL('migrate.js', libRoot).href)

const dshHome = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const jsonDir = values['json-dir'] ?? join(dshHome, 'storages', 'commander')
const dbPath = values.db ?? join(jsonDir, 'commander.sqlite3')
const backupRoot = values['backup-root'] ?? join(dshHome, 'storages', 'commander-backups')
const logger = {
  info: (message) => console.error(message),
  warn: (message) => console.error(message),
  error: (message) => console.error(message),
}

try {
  if (values['dry-run']) {
    const source = readJsonSource(jsonDir)
    console.log(JSON.stringify({ ok: true, dryRun: true, jsonDir, dbPath, counts: source.counts, fingerprint: jsonSourceFingerprint(jsonDir) }, null, 2))
    process.exit(0)
  }
  if (values['repair-corrupt']) {
    const result = await repairCommanderDatabase({ dbPath, jsonDir, backupRoot, logger })
    console.log(JSON.stringify({ ok: true, repair: true, dbPath, ...result }, null, 2))
    process.exit(0)
  }
  const db = CommanderDatabase.open({ path: dbPath, lock: true })
  try {
    const result = await ensureJsonMigration({
      db,
      jsonDir,
      backupRoot,
      force: values.force === true,
      keepPending: values['keep-pending'] === true,
      logger,
    })
    console.log(JSON.stringify({ ok: true, dbPath, jsonDir, backupRoot, ...result }, null, 2))
  } finally {
    db.close()
  }
} catch (error) {
  console.error(`[commander] migration failed: ${String(error?.stack ?? error)}`)
  process.exit(1)
}
