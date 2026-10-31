import { chmodSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readNumberEnv } from '../utils/numbers.mjs'
import { ensurePrivateFileMode, writePrivateTextFileAtomic } from '../utils/private-files.mjs'

const dbDir = path.dirname(fileURLToPath(import.meta.url))

export const DB_PROJECT_ROOT = path.resolve(process.env.APP_RESOURCE_ROOT || path.resolve(dbDir, '..', '..'))
export const DB_DATA_DIR = path.resolve(process.env.APP_DATA_DIR || path.join(DB_PROJECT_ROOT, 'server-data'))
export const DB_CONFIG_PATH = path.join(DB_DATA_DIR, 'database-config.json')
export const DB_CONFIG_BACKUP_PATH = `${DB_CONFIG_PATH}.bak`
export const LEGACY_MYSQL_CONFIG_PATH = path.join(DB_DATA_DIR, 'mysql-config.json')
export const DEFAULT_SQLITE_PATH = path.join(DB_DATA_DIR, 'random-token-studio.sqlite3')
export const DB_POOL_CONNECTION_LIMIT = readNumberEnv('DB_POOL_CONNECTION_LIMIT', 30, { integer: true, min: 1, max: 100 })
export const DB_POOL_QUEUE_LIMIT = readNumberEnv('DB_POOL_QUEUE_LIMIT', 200, { integer: true, min: 1, max: 10000 })
export const DB_DEPLOYMENT_INSTANCE_COUNT = readNumberEnv('DB_DEPLOYMENT_INSTANCE_COUNT', 1, { integer: true, min: 1, max: 1000 })
export const DB_SERVER_MAX_CONNECTIONS = readNumberEnv('DB_SERVER_MAX_CONNECTIONS', 0, { integer: true, min: 0, max: 1_000_000 })
export const DB_POOL_RESERVED_CONNECTIONS = readNumberEnv('DB_POOL_RESERVED_CONNECTIONS', 20, { integer: true, min: 0, max: 100_000 })
export const DB_POOL_MAX_IDLE = readNumberEnv('DB_POOL_MAX_IDLE', 10, { integer: true, min: 0, max: 100 })
export const DB_POOL_IDLE_TIMEOUT_MS = readNumberEnv('DB_POOL_IDLE_TIMEOUT_MS', 60_000, { integer: true, min: 1000, max: 60 * 60_000 })
export const SQLITE_READ_POOL_CONNECTION_LIMIT = readNumberEnv('SQLITE_READ_POOL_CONNECTION_LIMIT', 2, { integer: true, min: 1, max: 16 })
export const SQLITE_WRITE_POOL_CONNECTION_LIMIT = readNumberEnv('SQLITE_WRITE_POOL_CONNECTION_LIMIT', 1, { integer: true, min: 1, max: 4 })
export const SQLITE_CACHE_KIB = readNumberEnv('SQLITE_CACHE_KIB', 16 * 1024, { integer: true, min: 1024, max: 256 * 1024 })
export const SQLITE_MMAP_BYTES = readNumberEnv('SQLITE_MMAP_BYTES', 64 * 1024 * 1024, { integer: true, min: 0, max: 2 * 1024 * 1024 * 1024 })
export const DB_CONNECT_TIMEOUT_MS = readNumberEnv('DB_CONNECT_TIMEOUT_MS', 10_000, { integer: true, min: 500, max: 120_000 })
export const DB_QUERY_TIMEOUT_MS = readNumberEnv('DB_QUERY_TIMEOUT_MS', 45_000, { integer: true, min: 1000, max: 10 * 60_000 })
export const DB_ACQUIRE_TIMEOUT_MS = readNumberEnv('DB_ACQUIRE_TIMEOUT_MS', 15_000, { integer: true, min: 500, max: 120_000 })
// 请求级采样只记录数量和耗时，不保存 SQL、参数或结果；0 关闭，1 全量。
export const DB_METRICS_SAMPLE_RATE = readNumberEnv('DB_METRICS_SAMPLE_RATE', 0.1, { min: 0, max: 1 })

export function resolveMysqlPoolConnectionLimit({ requestedLimit, instanceCount, serverMaxConnections, reservedConnections }) {
  const requested = Math.max(1, Math.floor(Number(requestedLimit) || 1))
  const instances = Math.max(1, Math.floor(Number(instanceCount) || 1))
  const serverMaximum = Math.max(0, Math.floor(Number(serverMaxConnections) || 0))
  const reserved = Math.max(0, Math.floor(Number(reservedConnections) || 0))
  if (!serverMaximum) return requested
  const perInstanceBudget = Math.max(1, Math.floor(Math.max(0, serverMaximum - reserved) / instances))
  return Math.min(requested, perInstanceBudget)
}

export const DB_POOL_EFFECTIVE_CONNECTION_LIMIT = resolveMysqlPoolConnectionLimit({
  requestedLimit: DB_POOL_CONNECTION_LIMIT,
  instanceCount: DB_DEPLOYMENT_INSTANCE_COUNT,
  serverMaxConnections: DB_SERVER_MAX_CONNECTIONS,
  reservedConnections: DB_POOL_RESERVED_CONNECTIONS,
})

let dbConfigWriteQueue = Promise.resolve()
let dbConfigBackupWarningShown = false
let dbConfigReadCache = null
const DB_CONFIG_READ_CACHE_MS = 500

export const DEFAULT_MYSQL_DB_CONFIG = {
  driver: 'mysql',
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
  path: '',
}

// 云端与生产只采用 MySQL 8。本地桌面默认 SQLite 只服务离线形态，新生产查询不得按 SQLite 方言写。
export const DEFAULT_DB_CONFIG = {
  driver: 'sqlite',
  path: DEFAULT_SQLITE_PATH,
  host: '',
  port: 0,
  user: '',
  password: '',
  database: 'random_token_studio',
}

export function readDbEnvOverrides() {
  const mysqlEnvPresent = Boolean(process.env.DB_HOST?.trim() || process.env.DB_USER?.trim() || process.env.DB_PASSWORD_FILE?.trim())
  const requestedDriver = `${process.env.DB_DRIVER ?? (mysqlEnvPresent ? 'mysql' : '')}`.trim().toLowerCase()
  const overrides = {}
  if (requestedDriver) overrides.driver = requestedDriver
  if (process.env.SQLITE_PATH?.trim()) overrides.path = path.resolve(process.env.SQLITE_PATH.trim())
  if (process.env.DB_HOST?.trim()) overrides.host = process.env.DB_HOST.trim()
  if (process.env.DB_PORT) {
    overrides.port = readNumberEnv('DB_PORT', DEFAULT_MYSQL_DB_CONFIG.port, { integer: true, min: 1, max: 65535 })
  }
  if (process.env.DB_USER?.trim()) overrides.user = process.env.DB_USER.trim()
  if (process.env.DB_PASSWORD !== undefined && process.env.DB_PASSWORD !== '') {
    overrides.password = process.env.DB_PASSWORD
  } else if (process.env.DB_PASSWORD_FILE?.trim()) {
    try {
      const passwordPath = process.env.DB_PASSWORD_FILE.trim()
      overrides.password = readFileSync(passwordPath, 'utf8').trim()
      chmodSync(passwordPath, 0o600)
    } catch (error) {
      // 中文注释：显式声明密码文件意味着运维方要求使用该凭据；读取失败必须阻止误连空密码数据库。
      const credentialError = new Error(`无法读取 DB_PASSWORD_FILE：${error?.message ?? error}`, { cause: error })
      credentialError.code = 'DB_PASSWORD_FILE_UNAVAILABLE'
      throw credentialError
    }
  }
  if (process.env.DB_NAME?.trim()) overrides.database = process.env.DB_NAME.trim()
  return overrides
}

export function defaultDbConfig(overrides = readDbEnvOverrides()) {
  const base = overrides.driver === 'mysql' ? DEFAULT_MYSQL_DB_CONFIG : DEFAULT_DB_CONFIG
  return { ...base, ...overrides }
}

export async function readDbConfig() {
  const now = Date.now()
  if (dbConfigReadCache && dbConfigReadCache.expiresAt > now) return dbConfigReadCache.promise
  const envOverrides = readDbEnvOverrides()
  const promise = readDbConfigCandidates([
    { configPath: DB_CONFIG_PATH },
    { configPath: DB_CONFIG_BACKUP_PATH, backup: true },
    { configPath: LEGACY_MYSQL_CONFIG_PATH, legacyMysql: true },
  ], envOverrides)
  dbConfigReadCache = { expiresAt: now + DB_CONFIG_READ_CACHE_MS, promise }
  try {
    return await promise
  } catch (error) {
    if (dbConfigReadCache?.promise === promise) dbConfigReadCache = null
    throw error
  }
}

export async function readDbConfigCandidates(candidates, envOverrides = {}) {
  const envDefaults = defaultDbConfig(envOverrides)
  const failures = []
  let foundStoredConfig = false
  for (const candidate of candidates) {
    const configPath = candidate.configPath
    try {
      const content = await readFile(configPath, 'utf8')
      foundStoredConfig = true
      await ensurePrivateFileMode(configPath)
      const stored = JSON.parse(content)
      const storedDriver = candidate.legacyMysql ? 'mysql' : stored.driver
      const resolved = defaultDbConfig({ ...stored, ...(storedDriver ? { driver: storedDriver } : {}), ...envOverrides })
      validateDbConfig(resolved)
      if (candidate.backup && !dbConfigBackupWarningShown) {
        dbConfigBackupWarningShown = true
        console.warn('[database-config] 主配置不可用，已使用上一份有效配置')
      }
      return resolved
    } catch (error) {
      if (error?.code === 'ENOENT') continue
      foundStoredConfig = true
      failures.push(`${path.basename(configPath)}：${error?.message ?? error}`)
    }
  }
  if (foundStoredConfig) {
    const error = new Error(`数据库配置不可用，已拒绝回退到默认数据库（${failures.join('；')}）`)
    error.code = 'DB_CONFIG_INVALID'
    throw error
  }
  validateDbConfig(envDefaults)
  return envDefaults
}

export async function writeDbConfig(config) {
  validateDbConfig(config)
  dbConfigReadCache = null
  const pendingWrite = dbConfigWriteQueue.catch(() => undefined).then(async () => {
    let existing = null
    try {
      existing = await readFile(DB_CONFIG_PATH, 'utf8')
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    if (existing !== null) {
      let validExisting = false
      try {
        const parsed = JSON.parse(existing)
        validateDbConfig(defaultDbConfig(parsed))
        validExisting = true
      } catch {
        // 中文注释：损坏的主配置允许被显式初始化修复，但绝不能覆盖上一份有效备份。
      }
      if (validExisting) {
        await writePrivateTextFileAtomic(DB_CONFIG_BACKUP_PATH, existing.endsWith('\n') ? existing : `${existing}\n`)
      }
    }
    await writePrivateTextFileAtomic(DB_CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`)
  })
  dbConfigWriteQueue = pendingWrite.catch(() => undefined)
  return pendingWrite.finally(() => { dbConfigReadCache = null })
}

export function isDatabaseConfigLocked() {
  const raw = `${process.env.DATABASE_CONFIG_LOCKED ?? ''}`.trim().toLowerCase()
  if (raw) return !['0', 'false', 'no', 'off'].includes(raw)
  return !/^(1|true|yes)$/i.test(process.env.LOCAL_DESKTOP ?? '')
}

export function publicDbConfig(config) {
  return {
    ...config,
    password: '',
    configLocked: isDatabaseConfigLocked(),
  }
}

export async function readPublicDbConfig() {
  return publicDbConfig(await readDbConfig())
}

export function sameConnection(left, right) {
  if (left?.driver !== right?.driver) return false
  if (left?.driver === 'sqlite') return path.resolve(left?.path ?? '') === path.resolve(right?.path ?? '')
  return (
    left?.host?.trim() === right?.host?.trim() &&
    Number(left?.port) === Number(right?.port) &&
    left?.user?.trim() === right?.user?.trim() &&
    left?.database?.trim() === right?.database?.trim()
  )
}

export async function mergeStoredPassword(config) {
  if (config?.driver === 'sqlite' || config?.password) return config
  const saved = await readDbConfig()
  if (!config?.password && saved.password && sameConnection(config, saved)) {
    return {
      ...config,
      password: saved.password,
    }
  }
  return config
}

export function validateDbConfig(config) {
  if (config?.driver === 'sqlite') {
    if (!config?.path?.trim()) throw new Error('SQLite 数据文件路径不能为空')
    return
  }
  if (config?.driver !== 'mysql') throw new Error('数据库驱动仅支持 sqlite 或 mysql')
  if (!config?.host?.trim()) throw new Error('MySQL 主机不能为空')
  if (!config?.user?.trim()) throw new Error('MySQL 用户名不能为空')
  if (!config?.database?.trim()) throw new Error('数据库名称不能为空')
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) {
    throw new Error('数据库名称只能包含英文字母、数字和下划线')
  }
}
