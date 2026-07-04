import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readNumberEnv } from '../utils/numbers.mjs'

const dbDir = path.dirname(fileURLToPath(import.meta.url))

export const DB_PROJECT_ROOT = path.resolve(dbDir, '..', '..')
export const DB_DATA_DIR = path.join(DB_PROJECT_ROOT, 'server-data')
export const DB_CONFIG_PATH = path.join(DB_DATA_DIR, 'mysql-config.json')

export const DEFAULT_DB_CONFIG = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
}

// 中文注释：是什么：读取数据库环境变量覆盖项；为什么：Docker/云部署通常只注入 DB_* 或 MYSQL_ROOT_PASSWORD；用处：生成运行时数据库配置；目的：让业务层不关心配置来源。
export function readDbEnvOverrides() {
  const overrides = {}
  const dbEnvNames = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']
  const hasDbEnv = dbEnvNames.some((name) => process.env[name] !== undefined && process.env[name] !== '')
  if (process.env.DB_HOST?.trim()) overrides.host = process.env.DB_HOST.trim()
  if (process.env.DB_PORT) {
    overrides.port = readNumberEnv('DB_PORT', DEFAULT_DB_CONFIG.port, { integer: true, min: 1, max: 65535 })
  }
  if (process.env.DB_USER?.trim()) overrides.user = process.env.DB_USER.trim()
  if (process.env.DB_PASSWORD !== undefined && process.env.DB_PASSWORD !== '') {
    overrides.password = process.env.DB_PASSWORD
  } else if (hasDbEnv && process.env.MYSQL_ROOT_PASSWORD) {
    overrides.password = process.env.MYSQL_ROOT_PASSWORD
  }
  if (process.env.DB_NAME?.trim()) overrides.database = process.env.DB_NAME.trim()
  return overrides
}

// 中文注释：是什么：合成默认数据库配置；为什么：文件配置缺失时仍需可启动；用处：配置读取和连接测试；目的：集中默认值和环境变量优先级。
export function defaultDbConfig(overrides = readDbEnvOverrides()) {
  return { ...DEFAULT_DB_CONFIG, ...overrides }
}

// 中文注释：是什么：读取最终数据库配置；为什么：运行时需要合并默认值、配置文件和环境变量；用处：连接、健康检查和初始化；目的：统一数据库配置入口。
export async function readDbConfig() {
  const envOverrides = readDbEnvOverrides()
  const envDefaults = defaultDbConfig(envOverrides)
  try {
    const content = await readFile(DB_CONFIG_PATH, 'utf8')
    return { ...envDefaults, ...JSON.parse(content), ...envOverrides }
  } catch {
    return envDefaults
  }
}

// 中文注释：是什么：保存数据库配置；为什么：初始化后需要持久化用户填写的连接信息；用处：数据库配置命令；目的：把配置文件路径细节留在数据库基础层。
export async function writeDbConfig(config) {
  await mkdir(DB_DATA_DIR, { recursive: true })
  await writeFile(DB_CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`)
}

// 中文注释：是什么：脱敏数据库配置；为什么：前端只需要展示连接信息不能拿到密码；用处：appData 和配置界面；目的：统一输出安全形态。
export function publicDbConfig(config) {
  return {
    ...config,
    password: '',
  }
}

// 中文注释：是什么：读取脱敏数据库配置；为什么：业务响应只应依赖公共配置结果；用处：初始化失败兜底和首屏数据；目的：避免 domain 直接关心配置合并细节。
export async function readPublicDbConfig() {
  return publicDbConfig(await readDbConfig())
}

// 中文注释：是什么：判断两个数据库配置是否指向同一连接；为什么：空密码提交时需要复用已保存密码；用处：连接测试和初始化；目的：避免重复暴露密码字段。
export function sameConnection(left, right) {
  return (
    left?.host?.trim() === right?.host?.trim() &&
    Number(left?.port) === Number(right?.port) &&
    left?.user?.trim() === right?.user?.trim() &&
    left?.database?.trim() === right?.database?.trim()
  )
}

// 中文注释：是什么：补齐已保存密码；为什么：前端脱敏后再次提交配置时密码可能为空；用处：连接测试和初始化；目的：保持配置编辑体验并避免业务层读取配置文件。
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

// 中文注释：是什么：校验数据库连接配置；为什么：连接前需要给出明确错误并保护数据库名拼接；用处：连接和初始化；目的：集中连接配置边界。
export function validateDbConfig(config) {
  if (!config?.host?.trim()) throw new Error('MySQL 主机不能为空')
  if (!config?.user?.trim()) throw new Error('MySQL 用户名不能为空')
  if (!config?.database?.trim()) throw new Error('数据库名称不能为空')
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) {
    throw new Error('数据库名称只能包含英文字母、数字和下划线')
  }
}
