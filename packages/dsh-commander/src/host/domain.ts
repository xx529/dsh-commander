// commander 域声明（v0.4）。
//
// 生产只把 config 继续放在 storageDomain 的 per-record JSON 里；tasks/dispatches/
// sessions/workspaces/board_edits 已迁 SQLite（见 store/sqlite/）。
// 这里同时保留 6 表 legacy spec，仅供旧 JSON 仓储测试与迁移工具复用；生产不再 open 它。
// 零运行时依赖：不静态 import @deepseek-ai/dsh-storage-domain。
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { DOMAIN_NAME, DOMAIN_VERSION, TABLE_NAMES, type TableName } from './config.ts'
import {
  createValueSchema,
  isBoardEditRecord,
  isConfigRecord,
  isDispatchRecord,
  isSessionLinkRecord,
  isTaskRecord,
  isWorkspaceRecord,
  type BoardEditRecord,
  type ConfigRecord,
  type DispatchRecord,
  type SessionLinkRecord,
  type TaskRecord,
  type ValueSchemaLike,
  type WorkspaceRecord,
} from './schema.ts'

export interface TableValueMap {
  config: ConfigRecord
  workspaces: WorkspaceRecord
  tasks: TaskRecord
  dispatches: DispatchRecord
  board_edits: BoardEditRecord
  sessions: SessionLinkRecord
}

export interface CommanderDomainSpec {
  readonly name: string
  readonly version: number
  /** 平台契约：per-record 布局（ARCHITECTURE §3.1/§4.1、V4 验证口径）。缺省会被 storageDomain 按 single 打开。 */
  readonly layout: 'per-record'
  readonly tables: Record<string, { readonly valueSchema: ValueSchemaLike<unknown> }>
}

export const TABLE_NAME_RE = /^[a-z][a-z0-9_]*$/

/** 生产 spec：只声明 config，业务表由 SQLite 承载。 */
export const commanderConfigSpec: CommanderDomainSpec = {
  name: DOMAIN_NAME,
  version: DOMAIN_VERSION,
  layout: 'per-record',
  tables: {
    config: { valueSchema: createValueSchema(isConfigRecord, 'config') },
  },
}

/**
 * Legacy 6 表 spec：只给旧 JSON 仓储的测试/迁移期使用，生产不 open。
 * 保留它是为了不把 443 条任务的历史测试一次性改成 SQLite 夹具。
 */
export const commanderDomainSpec: CommanderDomainSpec = {
  name: DOMAIN_NAME,
  version: DOMAIN_VERSION,
  layout: 'per-record',
  tables: {
    config: { valueSchema: createValueSchema(isConfigRecord, 'config') },
    workspaces: { valueSchema: createValueSchema(isWorkspaceRecord, 'workspaces') },
    tasks: { valueSchema: createValueSchema(isTaskRecord, 'tasks') },
    dispatches: { valueSchema: createValueSchema(isDispatchRecord, 'dispatches') },
    board_edits: { valueSchema: createValueSchema(isBoardEditRecord, 'board_edits') },
    sessions: { valueSchema: createValueSchema(isSessionLinkRecord, 'sessions') },
  },
}

export const TABLE_NAMES_SET: ReadonlySet<string> = new Set(TABLE_NAMES)

function assertBase(spec: CommanderDomainSpec): void {
  if (!TABLE_NAME_RE.test(spec.name)) throw new Error(`domain name '${spec.name}' must match ${TABLE_NAME_RE}`)
  if (!Number.isInteger(spec.version) || spec.version < 0) throw new Error(`domain '${spec.name}' version must be a non-negative integer`)
  if (spec.layout !== 'per-record') throw new Error(`domain '${spec.name}' layout must be 'per-record', got ${String(spec.layout)}`)
  for (const [table, declaration] of Object.entries(spec.tables)) {
    if (!TABLE_NAME_RE.test(table)) throw new Error(`domain '${spec.name}' table name '${table}' must match ${TABLE_NAME_RE}`)
    if (typeof declaration?.valueSchema?.parse !== 'function') {
      throw new Error(`domain '${spec.name}' table '${table}' valueSchema must expose parse()`)
    }
  }
}

/** 声明层自检：legacy 6 表必须与 TABLE_NAMES 完全一致。 */
export function assertDomainSpec(spec: CommanderDomainSpec = commanderDomainSpec): CommanderDomainSpec {
  assertBase(spec)
  const tables = Object.keys(spec.tables)
  if (tables.length !== TABLE_NAMES.length) throw new Error(`domain '${spec.name}' must declare ${TABLE_NAMES.length} tables, got ${tables.length}`)
  for (const table of tables) {
    if (!TABLE_NAMES_SET.has(table)) throw new Error(`domain '${spec.name}' unexpected table '${table}'`)
  }
  return spec
}

/** 声明层自检：生产 config-only spec。 */
export function assertConfigDomainSpec(spec: CommanderDomainSpec = commanderConfigSpec): CommanderDomainSpec {
  assertBase(spec)
  const tables = Object.keys(spec.tables)
  if (tables.length !== 1 || tables[0] !== 'config') {
    throw new Error(`domain '${spec.name}' runtime spec must declare exactly the config table, got [${tables.join(', ')}]`)
  }
  return spec
}

/**
 * 尝试用宿主包的 defineDomain 做声明层校验（与平台约束保持一致）；不可解析时回退本地自检。
 * 返回实际交给 storageDomain.open 的 spec。
 */
async function resolveSpec(
  spec: CommanderDomainSpec,
  anchor: string,
): Promise<{ spec: CommanderDomainSpec; via: 'defineDomain' | 'local' }> {
  try {
    const requireFunction = createRequire(anchor)
    const entry = requireFunction.resolve('@deepseek-ai/dsh-storage-domain')
    const mod = (await import(pathToFileURL(entry).href)) as { defineDomain?: (input: unknown) => unknown }
    if (typeof mod.defineDomain === 'function') {
      return { spec: mod.defineDomain(spec) as CommanderDomainSpec, via: 'defineDomain' }
    }
  } catch {
    // 宿主包不可解析（单测/隔离仓库）：使用本地 spec（V4 已证 storageDomain 只需 valueSchema.parse）。
  }
  return { spec, via: 'local' }
}

/** 生产：config-only spec。 */
export async function resolveCommanderConfigSpec(anchor = process.argv[1] ?? import.meta.url): Promise<{ spec: CommanderDomainSpec; via: 'defineDomain' | 'local' }> {
  assertConfigDomainSpec(commanderConfigSpec)
  return resolveSpec(commanderConfigSpec, anchor)
}

/** legacy 6 表 spec（测试/迁移）。 */
export async function resolveCommanderDomainSpec(anchor = process.argv[1] ?? import.meta.url): Promise<{ spec: CommanderDomainSpec; via: 'defineDomain' | 'local' }> {
  assertDomainSpec(commanderDomainSpec)
  return resolveSpec(commanderDomainSpec, anchor)
}

/** 所有 legacy 表名（供旧 JSON store 使用）。 */
export function tableValueValidator(table: TableName): ValueSchemaLike<unknown> {
  const schema = commanderDomainSpec.tables[table]?.valueSchema
  if (schema === undefined) throw new Error(`unknown table '${table}'`)
  return schema
}
