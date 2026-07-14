import { chmodSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readNumberEnv } from '../utils/numbers.mjs'
import { ensurePrivateFileMode, writePrivateTextFile } from '../utils/private-files.mjs'

const dbDir = path.dirname(fileURLToPath(import.meta.url))

export const DB_PROJECT_ROOT = path.resolve(dbDir, '..', '..')
export const DB_DATA_DIR = path.join(DB_PROJECT_ROOT, 'server-data')
export const DB_CONFIG_PATH = path.join(DB_DATA_DIR, 'mysql-config.json')
export const DB_POOL_CONNECTION_LIMIT = readNumberEnv('DB_POOL_CONNECTION_LIMIT', 10, { integer: true, min: 1, max: 100 })

export const DEFAULT_DB_CONFIG = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
}

export function readDbEnvOverrides() {
  const overrides = {}
  if (process.env.DB_HOST?.trim()) overrides.host = process.env.DB_HOST.trim()
  if (process.env.DB_PORT) {
    overrides.port = readNumberEnv('DB_PORT', DEFAULT_DB_CONFIG.port, { integer: true, min: 1, max: 65535 })
  }
  if (process.env.DB_USER?.trim()) overrides.user = process.env.DB_USER.trim()
  if (process.env.DB_PASSWORD !== undefined && process.env.DB_PASSWORD !== '') {
    overrides.password = process.env.DB_PASSWORD
  } else if (process.env.DB_PASSWORD_FILE?.trim()) {
    try {
      const passwordPath = process.env.DB_PASSWORD_FILE.trim()
      overrides.password = readFileSync(passwordPath, 'utf8').trim()
      chmodSync(passwordPath, 0o600)
    } catch {
      // 初始化容器会先创建密码文件；非 Docker 环境缺失文件时继续使用原有默认值。
    }
  }
  if (process.env.DB_NAME?.trim()) overrides.database = process.env.DB_NAME.trim()
  return overrides
}

export function defaultDbConfig(overrides = readDbEnvOverrides()) {
  return { ...DEFAULT_DB_CONFIG, ...overrides }
}

export async function readDbConfig() {
  const envOverrides = readDbEnvOverrides()
  const envDefaults = defaultDbConfig(envOverrides)
  try {
    const content = await readFile(DB_CONFIG_PATH, 'utf8')
    await ensurePrivateFileMode(DB_CONFIG_PATH)
    return { ...envDefaults, ...JSON.parse(content), ...envOverrides }
  } catch {
    return envDefaults
  }
}

export async function writeDbConfig(config) {
  await writePrivateTextFile(DB_CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`)
}

export function publicDbConfig(config) {
  return {
    ...config,
    password: '',
  }
}

export async function readPublicDbConfig() {
  return publicDbConfig(await readDbConfig())
}

export function sameConnection(left, right) {
  return (
    left?.host?.trim() === right?.host?.trim() &&
    Number(left?.port) === Number(right?.port) &&
    left?.user?.trim() === right?.user?.trim() &&
    left?.database?.trim() === right?.database?.trim()
  )
}

export async function mergeStoredPassword(config) {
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
  if (!config?.host?.trim()) throw new Error('MySQL 主机不能为空')
  if (!config?.user?.trim()) throw new Error('MySQL 用户名不能为空')
  if (!config?.database?.trim()) throw new Error('数据库名称不能为空')
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) {
    throw new Error('数据库名称只能包含英文字母、数字和下划线')
  }
}
