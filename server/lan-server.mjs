import { createReadStream } from 'node:fs'
import { appendFile, mkdir, readFile, readdir, rename, rm, stat, statfs, unlink, writeFile } from 'node:fs/promises'
import { createHash, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import mysql from 'mysql2/promise'
import { generateRandomSelection } from './random-engine.mjs'

const MAX_GENERATION_COUNT = 10000
const MAX_RANDOM_WEIGHT = 1_000_000
const DEFAULT_MATERIAL_PAGE_SIZE = 200
const MAX_MATERIAL_PAGE_SIZE = 500
const DEFAULT_HISTORY_PAGE_SIZE = 100
const MAX_HISTORY_PAGE_SIZE = 300
const DEFAULT_BACKGROUND_PAGE_SIZE = 80
const MAX_BACKGROUND_PAGE_SIZE = 240
const MAX_MYSQL_UNSIGNED_INT = 4_294_967_295
const ASSET_DATA_URL_CACHE_LIMIT = 300
const MAX_THUMBNAIL_BYTES = 1024 * 1024
const MEDIA_CACHE_SECONDS = 30 * 24 * 60 * 60
const MEDIA_MISSING_CACHE_SECONDS = 60
const MEDIA_MISSING_CACHE_LIMIT = 500
const MEDIA_ROW_CACHE_MS = 30 * 1000
const MEDIA_ROW_CACHE_LIMIT = 1000
const PORT = readNumberEnv('MOBILE_PORT', 4174, { integer: true, min: 1, max: 65535 })
const HOST = '0.0.0.0'
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(projectRoot, 'dist')
const dataDir = path.join(projectRoot, 'server-data')
const configPath = path.join(dataDir, 'mysql-config.json')
const accessPath = path.join(dataDir, 'access.json')
const materialUploadDir = path.join(dataDir, 'uploads', 'materials')
const backgroundUploadDir = path.join(dataDir, 'uploads', 'backgrounds')
const importStagingDir = path.join(dataDir, 'uploads', 'import-staging')
const logsDir = path.join(dataDir, 'logs')
const accessLogPath = path.join(logsDir, 'access.log')
const errorLogPath = path.join(logsDir, 'error.log')
const auditLogPath = path.join(logsDir, 'audit.log')
const backupStatePath = path.join(dataDir, 'backup-status.json')
const alertStatePath = path.join(dataDir, 'ops-alert-status.json')
const backupDir = process.env.BACKUP_DIR ?? path.join(projectRoot, 'backups')
const MAX_LOG_BYTES = 10 * 1024 * 1024
const sessionTokens = new Map()
const accessFailures = new Map()
const assetDataUrlCache = new Map()
const missingMediaCache = new Map()
const mediaAssetRowCache = new Map()
let backgroundSummaryCache = null
let accessConfig = null
let importQueueRunning = false
let importAssetRepairRunning = false
const IMPORT_QUEUE_STALE_SECONDS = 30 * 60
const IMPORT_QUEUE_BATCH_LIMIT = 30
const startedAt = new Date().toISOString()
const importQueueWorkerHost = os.hostname().replace(/[^A-Za-z0-9_.-]/g, '_')
const importQueueWorkerId = `lan-${importQueueWorkerHost}-${process.pid}`.slice(0, 80)

const DEFAULT_DB_CONFIG = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
}

const DEFAULT_SETTINGS = {
  defaultGroupId: null,
  defaultAllowRepeat: true,
  defaultOutputFormat: 'lines',
  autoDeduplicate: true,
  includeIndex: false,
  resultDisplayMode: 'auto',
  resultDensity: 'standard',
  theme: 'system',
  language: 'zh-CN',
  memoryEnabled: true,
  memoryAutoAddHistory: true,
  memoryNotifyTime: '19:00',
  memoryMaxDailyReviews: 50,
  memoryDesiredRetention: 0.9,
}
const MEMORY_ALGORITHM_VERSION = 'personal-dsr-v1'
const MEMORY_FORGETTING_FACTOR = 0.2345679012
const MAX_MEMORY_COUNTER = MAX_MYSQL_UNSIGNED_INT - 1
const MAX_MEMORY_STABILITY_DAYS = 365
const MAX_MEMORY_INTERVAL_MINUTES = 365 * 24 * 60
const MAX_COMPLEX_MATERIAL_ITEMS = 2500
const MAX_IMAGES_PER_MATERIAL = 30
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const IMPORT_TEXT_PREVIEW_CHARS = 1200
const IMPORT_DISK_WATERMARK_BYTES = readNumberEnv('IMPORT_DISK_WATERMARK_BYTES', 512 * 1024 * 1024, { min: 0 })
const IMPORT_LIBRARY_QUOTA_BYTES = readNumberEnv('IMPORT_LIBRARY_QUOTA_BYTES', 0, { min: 0 })
const IMPORT_STAGING_TTL_MS = readNumberEnv('IMPORT_STAGING_TTL_MS', 7 * 24 * 60 * 60 * 1000, { min: 60 * 1000 })
const DEFAULT_BACKUP_ASSET_BYTES = 500 * 1024 * 1024
const MAX_BACKUP_ASSET_BYTES = readNumberEnv('MAX_BACKUP_ASSET_BYTES', DEFAULT_BACKUP_ASSET_BYTES, { integer: true, min: 1024 * 1024 })
const MAX_ZIP_RESTORE_BYTES = readNumberEnv('MAX_ZIP_RESTORE_BYTES', MAX_BACKUP_ASSET_BYTES + 100 * 1024 * 1024, { integer: true, min: 1024 * 1024 })
const MAX_JSON_BODY_BYTES = readNumberEnv('MAX_JSON_BODY_BYTES', 80 * 1024 * 1024, { integer: true, min: 1024 * 1024 })
const ACCESS_CONTROL_ALLOW_ORIGIN = process.env.ACCESS_CONTROL_ALLOW_ORIGIN ?? 'same-origin'
const TRUST_PROXY_HEADERS = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY_HEADERS ?? '')
const ACCESS_ALLOWED_IPS = (process.env.ACCESS_ALLOWED_IPS ?? '')
  .split(',')
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map((value) => value.trim())
  .filter(Boolean)
const ACCESS_FAILURE_WINDOW_MS = readNumberEnv('ACCESS_FAILURE_WINDOW_MS', 10 * 60 * 1000, { min: 1000 })
const ACCESS_MAX_FAILURES = readNumberEnv('ACCESS_MAX_FAILURES', 8, { integer: true, min: 1 })
const ACCESS_TOKEN_TTL_MS = readNumberEnv('ACCESS_TOKEN_TTL_MS', 7 * 24 * 60 * 60 * 1000, { min: 60 * 1000 })
const OPS_ALERT_WEBHOOK_URL = process.env.OPS_ALERT_WEBHOOK_URL ?? ''
const OPS_ALERT_MIN_INTERVAL_MS = readNumberEnv('OPS_ALERT_MIN_INTERVAL_MS', 60 * 60 * 1000, { min: 60 * 1000 })
const OPS_BACKUP_MAX_AGE_HOURS = readNumberEnv('OPS_BACKUP_MAX_AGE_HOURS', 48, { min: 1 })
const ACCESS_PASSWORD_ALGORITHM = 'pbkdf2-sha256'
const ACCESS_PASSWORD_ITERATIONS = 120000
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])
const RESULT_DISPLAY_MODES = new Set(['auto', 'card', 'list', 'table', 'raw'])
const RESULT_DENSITIES = new Set(['comfortable', 'standard', 'compact', 'presentation'])
const DISPLAY_CONFIG_VERSION = 4
const DEFAULT_MARKDOWN_RENDER_CHARS = 30000
const DISPLAY_PRESET_IDS = new Set(['default', 'exam', 'workflow', 'knowledge', 'quote', 'longform', 'media', 'table', 'code'])
const DEFAULT_GROUP_DISPLAY_CONFIG = {
  version: DISPLAY_CONFIG_VERSION,
  presetId: 'default',
  defaultMode: 'auto',
  preferReaderForLongText: true,
  forceRawWhenLowConfidence: false,
  actionWords: [],
  resultWords: [],
  fieldLabels: [],
  fieldMappings: [],
  fieldSource: {
    type: 'auto',
    separator: 'auto',
    customSeparator: '',
    pattern: '',
  },
  templates: {},
  reader: {
    fontScale: 'standard',
    lineHeight: 'standard',
    highlightKeywords: [],
    showOutline: false,
  },
  markdown: {
    enabled: true,
    autoDetect: true,
    renderMermaid: true,
    maxRenderChars: DEFAULT_MARKDOWN_RENDER_CHARS,
  },
  featureFlags: {
    diagnostics: false,
    visualScoring: true,
    worker: true,
    safeRenderer: true,
  },
  algorithmVariant: 'stable',
}

const EMPTY_MEMORY_DATA = {
  summary: {
    totalPlans: 0,
    totalReviews: 0,
    reviewedCount: 0,
    pendingCount: 0,
    dueCount: 0,
    overdueCount: 0,
    todayDueCount: 0,
    completionRate: 0,
    shouldNotify: false,
    notificationDate: '',
    notificationText: '',
  },
  dueReviews: [],
  upcomingReviews: [],
  dayCounts: [],
}

const PUBLIC_COMMANDS = new Set(['access_status', 'verify_access'])
const READ_COMMANDS = new Set([
  'access_status',
  'load_history',
  'load_history_page',
  'load_app_data',
  'load_history_detail',
  'load_history_result',
  'load_material_page',
  'load_material_versions',
  'load_items_for_groups',
  'list_background_assets',
  'pick_background_asset',
  'load_operation_journal',
  'load_recycle_bin',
  'generate_random_selection',
  'load_random_stats',
  'load_memory_timeline',
  'test_connection',
])

const mimeTypes = new Map([
  ['.html', 'text/html;charset=utf-8'],
  ['.js', 'text/javascript;charset=utf-8'],
  ['.mjs', 'text/javascript;charset=utf-8'],
  ['.css', 'text/css;charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json;charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
])
const HASHED_ASSET_PATH_PATTERN = /^assets\/([^/]+-)[A-Za-z0-9_-]+\.(js|mjs|css|png|jpg|jpeg|webp|gif|svg|ico|json|wasm|woff|woff2|ttf|otf)$/

// 中文注释：是什么：readNumberEnv 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readNumberEnv 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readNumberEnv(name, fallback, options = {}) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback

  const value = Number(raw)
  const min = options.min ?? Number.NEGATIVE_INFINITY
  const max = options.max ?? Number.POSITIVE_INFINITY
  const normalized = options.integer ? Math.trunc(value) : value
  if (!Number.isFinite(value) || normalized < min || normalized > max) {
    console.warn(`[config] ${name}=${raw} 无效，已使用默认值 ${fallback}`)
    return fallback
  }
  return normalized
}

// 中文注释：是什么：readDbEnvOverrides 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readDbEnvOverrides 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readDbEnvOverrides() {
  const overrides = {}
  const dbEnvNames = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：defaultDbConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 defaultDbConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function defaultDbConfig(overrides = readDbEnvOverrides()) {
  return { ...DEFAULT_DB_CONFIG, ...overrides }
}

// 中文注释：是什么：isPathInside 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isPathInside 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isPathInside(basePath, targetPath) {
  const relativePath = path.relative(path.resolve(basePath), path.resolve(targetPath))
  return !relativePath || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath))
}

// 中文注释：是什么：readDbConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readDbConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readDbConfig() {
  const envOverrides = readDbEnvOverrides()
  const envDefaults = defaultDbConfig(envOverrides)
  try {
    const content = await readFile(configPath, 'utf8')
    return { ...envDefaults, ...JSON.parse(content), ...envOverrides }
  } catch {
    return envDefaults
  }
}

// 中文注释：是什么：writeDbConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeDbConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function writeDbConfig(config) {
  await mkdir(dataDir, { recursive: true })
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

// 中文注释：是什么：legacyHashPassword 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 legacyHashPassword 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function legacyHashPassword(password, salt) {
  return createHash('sha256').update(`${salt}:${password}`).digest('hex')
}

// 中文注释：是什么：hashPassword 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hashPassword 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hashPassword(password, salt, iterations = ACCESS_PASSWORD_ITERATIONS) {
  return pbkdf2Sync(`${password}`, salt, iterations, 32, 'sha256').toString('hex')
}

// 中文注释：是什么：timingSafeCompare 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 timingSafeCompare 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function timingSafeCompare(left, right) {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

// 中文注释：是什么：verifyPasswordHash 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verifyPasswordHash 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function verifyPasswordHash(password, config) {
  if (config.algorithm === ACCESS_PASSWORD_ALGORITHM) {
    const iterations = Number(config.iterations) || ACCESS_PASSWORD_ITERATIONS
    return timingSafeCompare(hashPassword(password, config.salt, iterations), config.passwordHash)
  }
  return timingSafeCompare(legacyHashPassword(password, config.salt), config.passwordHash)
}

// 中文注释：是什么：createAccessConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createAccessConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function createAccessConfig(password, source) {
  const salt = randomBytes(16).toString('hex')
  return {
    required: true,
    source,
    salt,
    algorithm: ACCESS_PASSWORD_ALGORITHM,
    iterations: ACCESS_PASSWORD_ITERATIONS,
    passwordHash: hashPassword(password, salt),
    ...(source === 'generated' ? { createdAt: new Date().toISOString() } : {}),
  }
}

// 中文注释：是什么：normalizeStoredAccessConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeStoredAccessConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeStoredAccessConfig(value) {
  if (!value || typeof value !== 'object') return null
  if (value.required === false) {
    return {
      required: false,
      source: `${value.source ?? 'file'}`.slice(0, 40),
    }
  }
  if (value.required !== true) return null

  const salt = typeof value.salt === 'string' ? value.salt : ''
  const passwordHash = typeof value.passwordHash === 'string' ? value.passwordHash : ''
  if (!salt || !/^[a-f0-9]{32,}$/i.test(passwordHash)) return null

  const algorithm = value.algorithm === ACCESS_PASSWORD_ALGORITHM ? ACCESS_PASSWORD_ALGORITHM : 'legacy-sha256'
  const iterations = algorithm === ACCESS_PASSWORD_ALGORITHM
    ? Math.max(1, Math.trunc(Number(value.iterations) || ACCESS_PASSWORD_ITERATIONS))
    : undefined
  return {
    required: true,
    source: `${value.source ?? 'file'}`.slice(0, 40),
    salt,
    algorithm,
    ...(iterations ? { iterations } : {}),
    passwordHash,
    ...(value.createdAt ? { createdAt: `${value.createdAt}` } : {}),
  }
}

// 中文注释：是什么：readAccessConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readAccessConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readAccessConfig() {
  const envPassword = process.env.MOBILE_ACCESS_PASSWORD
  if (envPassword) {
    return createAccessConfig(envPassword, 'env')
  }

  try {
    const content = await readFile(accessPath, 'utf8')
    const normalized = normalizeStoredAccessConfig(JSON.parse(content))
    if (normalized) return normalized
    console.warn('[config] server-data/access.json 无效，已重新生成手机访问密码')
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn(`[config] 无法读取访问配置，已重新生成手机访问密码：${errorMessage(error)}`)
    }
  }

  const password = randomBytes(4).toString('hex')
  const config = createAccessConfig(password, 'generated')
  await mkdir(dataDir, { recursive: true })
  await writeFile(accessPath, `${JSON.stringify(config, null, 2)}\n`)
  return {
    ...config,
    generatedPassword: password,
  }
}

// 中文注释：是什么：verifyAccessPassword 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verifyAccessPassword 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function verifyAccessPassword(password) {
  if (!accessConfig?.required) return true
  return verifyPasswordHash(`${password ?? ''}`, accessConfig)
}

// 中文注释：是什么：issueAccessToken 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 issueAccessToken 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function issueAccessToken() {
  const token = randomBytes(32).toString('hex')
  sessionTokens.set(token, Date.now() + ACCESS_TOKEN_TTL_MS)
  return token
}

// 中文注释：是什么：verifyAccessToken 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verifyAccessToken 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function verifyAccessToken(token) {
  const expiresAt = token ? sessionTokens.get(token) : null
  if (!expiresAt) return false
  if (expiresAt < Date.now()) {
    sessionTokens.delete(token)
    return false
  }
  return true
}

// 中文注释：是什么：trustedForwardedHeader 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 trustedForwardedHeader 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function trustedForwardedHeader(req, name) {
  if (!TRUST_PROXY_HEADERS) return ''
  const header = req.headers[name]
  return `${Array.isArray(header) ? header[0] : header ?? ''}`.split(',')[0].trim()
}

// 中文注释：是什么：accessClientKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 accessClientKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function accessClientKey(req) {
  return trustedForwardedHeader(req, 'x-forwarded-for') || req.socket.remoteAddress || 'unknown'
}

// 中文注释：是什么：accessFailureInfo 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 accessFailureInfo 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function accessFailureInfo(req) {
  const key = accessClientKey(req)
  const now = Date.now()
  const current = accessFailures.get(key)
  if (!current || current.expiresAt <= now) {
    return { key, count: 0, expiresAt: now + ACCESS_FAILURE_WINDOW_MS }
  }
  return { key, ...current }
}

// 中文注释：是什么：assertAccessNotLocked 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertAccessNotLocked 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertAccessNotLocked(req) {
  const info = accessFailureInfo(req)
  if (info.count < ACCESS_MAX_FAILURES) return
  const retryAfterSeconds = Math.max(1, Math.ceil((info.expiresAt - Date.now()) / 1000))
  const error = new Error(`访问密码错误次数过多，请 ${retryAfterSeconds} 秒后再试`)
  error.statusCode = 429
  throw error
}

// 中文注释：是什么：recordAccessFailure 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recordAccessFailure 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function recordAccessFailure(req) {
  const info = accessFailureInfo(req)
  accessFailures.set(info.key, {
    count: info.count + 1,
    expiresAt: info.expiresAt,
  })
}

// 中文注释：是什么：clearAccessFailures 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearAccessFailures 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clearAccessFailures(req) {
  accessFailures.delete(accessClientKey(req))
}

// 中文注释：是什么：requestAccessToken 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestAccessToken 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function requestAccessToken(req) {
  const header = req.headers['x-access-token']
  const headerToken = Array.isArray(header) ? header[0] : header
  if (headerToken) return headerToken
  const cookie = `${req.headers.cookie ?? ''}`
    .split(';')
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((part) => part.trim())
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .find((part) => part.startsWith('rst_access='))
  if (!cookie) return ''
  try {
    return decodeURIComponent(cookie.slice('rst_access='.length))
  } catch {
    return ''
  }
}

// 中文注释：是什么：setAccessCookie 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 setAccessCookie 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function setAccessCookie(res, token) {
  res.extraHeaders = {
    ...(res.extraHeaders ?? {}),
    'set-cookie': `rst_access=${encodeURIComponent(token)}; Max-Age=${Math.floor(ACCESS_TOKEN_TTL_MS / 1000)}; Path=/; HttpOnly; SameSite=Lax`,
  }
}

// 中文注释：是什么：requestId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function requestId(req) {
  const header = req.headers['x-request-id']
  const id = Array.isArray(header) ? header[0] : header
  return id && /^[A-Za-z0-9._:-]{8,80}$/.test(id) ? id : randomBytes(8).toString('hex')
}

// 中文注释：是什么：appendJsonLog 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appendJsonLog 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function appendJsonLog(filePath, entry) {
  try {
    await mkdir(logsDir, { recursive: true })
    await rotateLogIfNeeded(filePath)
    await appendFile(filePath, `${JSON.stringify(entry)}\n`)
  } catch {
    // 日志失败不能影响主流程。
  }
}

// 中文注释：是什么：rotateLogIfNeeded 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rotateLogIfNeeded 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function rotateLogIfNeeded(filePath) {
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const fileStat = await stat(filePath).catch(() => null)
  if (!fileStat || fileStat.size < MAX_LOG_BYTES) return
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await rename(filePath, `${filePath}.${stamp}`).catch(() => undefined)
}

// 中文注释：是什么：logAccess 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 logAccess 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function logAccess(req, res, requestIdValue, startedAtMs) {
  // 中文注释：是什么：on 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 on 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  res.on('finish', () => {
    void appendJsonLog(accessLogPath, {
      time: new Date().toISOString(),
      requestId: requestIdValue,
      method: req.method,
      path: req.url?.split('?')[0] ?? '/',
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAtMs,
      ip: req.socket.remoteAddress ?? '',
      userAgent: req.headers['user-agent'] ?? '',
    })
  })
}

// 中文注释：是什么：logError 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 logError 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function logError(error, req, requestIdValue) {
  void appendJsonLog(errorLogPath, {
    time: new Date().toISOString(),
    requestId: requestIdValue,
    method: req.method,
    path: req.url?.split('?')[0] ?? '/',
    message: errorMessage(error),
    stack: error instanceof Error ? error.stack : '',
  })
}

// 中文注释：是什么：logAudit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 logAudit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function logAudit(req, command, requestIdValue) {
  if (READ_COMMANDS.has(command)) return
  void appendJsonLog(auditLogPath, {
    time: new Date().toISOString(),
    requestId: requestIdValue,
    command,
    ip: accessClientKey(req),
    userAgent: req.headers['user-agent'] ?? '',
  })
}

// 中文注释：是什么：requestOriginAllowed 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestOriginAllowed 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function requestOriginAllowed(req) {
  const origin = req.headers.origin
  if (!origin) return true
  return Boolean(responseCorsOrigin(req))
}

// 中文注释：是什么：requestIpAllowed 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestIpAllowed 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function requestIpAllowed(req) {
  if (!ACCESS_ALLOWED_IPS.length) return true
  const ip = accessClientKey(req)
  return ACCESS_ALLOWED_IPS.includes(ip)
}

// 中文注释：是什么：responseCorsOrigin 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 responseCorsOrigin 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function responseCorsOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return ''
  if (ACCESS_CONTROL_ALLOW_ORIGIN === '*') return '*'
  const allowedOrigins =
    ACCESS_CONTROL_ALLOW_ORIGIN === 'same-origin'
      ? [requestHostOrigin(req)]
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      : ACCESS_CONTROL_ALLOW_ORIGIN.split(',').map((value) => value.trim()).filter(Boolean)
  return allowedOrigins.includes(origin) ? origin : ''
}

// 中文注释：是什么：requestHostOrigin 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestHostOrigin 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function requestHostOrigin(req) {
  const proto = trustedForwardedHeader(req, 'x-forwarded-proto') || 'http'
  const host = trustedForwardedHeader(req, 'x-forwarded-host') || req.headers.host
  return host ? `${proto}://${Array.isArray(host) ? host[0] : host}` : ''
}

// 中文注释：是什么：publicDbConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 publicDbConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function publicDbConfig(config) {
  return {
    ...config,
    password: '',
  }
}

// 中文注释：是什么：sameConnection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sameConnection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function sameConnection(left, right) {
  return (
    left.host?.trim() === right.host?.trim() &&
    Number(left.port) === Number(right.port) &&
    left.user?.trim() === right.user?.trim() &&
    left.database?.trim() === right.database?.trim()
  )
}

// 中文注释：是什么：mergeStoredPassword 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeStoredPassword 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function mergeStoredPassword(config) {
  const saved = await readDbConfig()
  if (!config.password && saved.password && sameConnection(config, saved)) {
    return {
      ...config,
      password: saved.password,
    }
  }
  return config
}

// 中文注释：是什么：validateConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 validateConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function validateConfig(config) {
  if (!config?.host?.trim()) throw new Error('MySQL 主机不能为空')
  if (!config?.user?.trim()) throw new Error('MySQL 用户名不能为空')
  if (!config?.database?.trim()) throw new Error('数据库名称不能为空')
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) {
    throw new Error('数据库名称只能包含英文字母、数字和下划线')
  }
}

// 中文注释：是什么：mysqlConn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mysqlConn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function mysqlConn(config, includeDatabase = true) {
  validateConfig(config)
  return mysql.createConnection({
    host: config.host.trim(),
    port: Number(config.port),
    user: config.user.trim(),
    password: config.password || undefined,
    database: includeDatabase ? config.database.trim() : undefined,
    charset: 'utf8mb4',
    dateStrings: true,
  })
}

// 中文注释：是什么：createSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_groups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      display_config_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_group_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE material_groups ADD COLUMN display_config_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NOT NULL,
      item_type VARCHAR(20) NOT NULL DEFAULT 'text',
      title VARCHAR(200) NULL,
      value LONGTEXT NOT NULL,
      tags_json LONGTEXT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      weight DOUBLE NOT NULL DEFAULT 1,
      content_hash CHAR(64) NULL,
      source_meta_json LONGTEXT NULL,
      import_session_id BIGINT UNSIGNED NULL,
      client_request_id VARCHAR(80) NULL,
      client_request_hash CHAR(64) NULL,
      client_request_index INT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_material_items_group_id (group_id),
      KEY idx_material_items_type (item_type),
      KEY idx_material_items_content_hash (content_hash),
      KEY idx_material_items_import_session (import_session_id),
      UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index),
      CONSTRAINT fk_material_items_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS display_observations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(40) NOT NULL,
      item_key VARCHAR(160) NULL,
      kind VARCHAR(40) NULL,
      preferred_mode VARCHAR(40) NULL,
      layout_hint VARCHAR(40) NULL,
      quality_score INT NULL,
      risk_flags_json LONGTEXT NULL,
      rules_json LONGTEXT NULL,
      diagnostics_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_display_observations_event_type (event_type),
      KEY idx_display_observations_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE material_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query("ALTER TABLE material_items ADD COLUMN item_type VARCHAR(20) NOT NULL DEFAULT 'text'")
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN title VARCHAR(200) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN content_hash CHAR(64) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN source_meta_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN import_session_id BIGINT UNSIGNED NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_id VARCHAR(80) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_hash CHAR(64) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_index INT UNSIGNED NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN tags_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_type (item_type)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_content_hash (content_hash)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      item_id BIGINT UNSIGNED NOT NULL,
      asset_type VARCHAR(20) NOT NULL DEFAULT 'image',
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      source_meta_json LONGTEXT NULL,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_material_assets_item_id (item_id),
      KEY idx_material_assets_content_hash (content_hash),
      KEY idx_material_assets_thumbnail_path (thumbnail_path(191)),
      CONSTRAINT fk_material_assets_item
        FOREIGN KEY (item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS background_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      title VARCHAR(200) NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      palette_json LONGTEXT NULL,
      tags_json LONGTEXT NULL,
      weight DOUBLE NOT NULL DEFAULT 1,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_background_assets_enabled (enabled, weight, updated_at),
      KEY idx_background_assets_content_hash (content_hash),
      KEY idx_background_assets_thumbnail_path (thumbnail_path(191))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_sessions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_key VARCHAR(80) NOT NULL,
      target_group_id BIGINT UNSIGNED NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      source_type VARCHAR(24) NOT NULL DEFAULT 'document',
      source_file_name VARCHAR(255) NULL,
      source_file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      source_file_hash CHAR(64) NULL,
      config_json LONGTEXT NULL,
      target_policy_json LONGTEXT NULL,
      priority INT UNSIGNED NOT NULL DEFAULT 0,
      locked_by VARCHAR(80) NULL,
      locked_at TIMESTAMP NULL,
      heartbeat_at TIMESTAMP NULL,
      pause_requested TINYINT(1) NOT NULL DEFAULT 0,
      cancel_requested TINYINT(1) NOT NULL DEFAULT 0,
      next_retry_at TIMESTAMP NULL,
      retry_count INT UNSIGNED NOT NULL DEFAULT 0,
      total_count INT UNSIGNED NOT NULL DEFAULT 0,
      prepared_count INT UNSIGNED NOT NULL DEFAULT 0,
      uploaded_count INT UNSIGNED NOT NULL DEFAULT 0,
      saved_count INT UNSIGNED NOT NULL DEFAULT 0,
      skipped_count INT UNSIGNED NOT NULL DEFAULT 0,
      failed_count INT UNSIGNED NOT NULL DEFAULT 0,
      estimated_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
      checkpoint_json LONGTEXT NULL,
      error_message TEXT NULL,
      started_at TIMESTAMP NULL,
      completed_at TIMESTAMP NULL,
      deleted_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_import_sessions_key (session_key),
      KEY idx_import_sessions_status (status),
      KEY idx_import_sessions_queue (status, priority, updated_at),
      KEY idx_import_sessions_target_group (target_group_id),
      KEY idx_import_sessions_created_at (created_at),
      CONSTRAINT fk_import_sessions_group
        FOREIGN KEY (target_group_id)
        REFERENCES material_groups(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      client_item_id VARCHAR(120) NOT NULL,
      target_group_id BIGINT UNSIGNED NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'draft',
      item_type VARCHAR(24) NOT NULL DEFAULT 'text',
      title VARCHAR(200) NULL,
      text_preview TEXT NULL,
      text_content LONGTEXT NULL,
      tags_json LONGTEXT NULL,
      source_meta_json LONGTEXT NULL,
      content_hash CHAR(64) NULL,
      perceptual_hash VARCHAR(80) NULL,
      image_width INT UNSIGNED NULL,
      image_height INT UNSIGNED NULL,
      original_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      compressed_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      staging_file_path VARCHAR(512) NULL,
      material_item_id BIGINT UNSIGNED NULL,
      error_message TEXT NULL,
      retry_count INT UNSIGNED NOT NULL DEFAULT 0,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_import_items_client (session_id, client_item_id),
      KEY idx_import_items_session_status (session_id, status),
      KEY idx_import_items_material (material_item_id),
      CONSTRAINT fk_import_items_session
        FOREIGN KEY (session_id)
        REFERENCES import_sessions(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_import_items_material
        FOREIGN KEY (material_item_id)
        REFERENCES material_items(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_item_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      item_id BIGINT UNSIGNED NOT NULL,
      client_item_id VARCHAR(120) NOT NULL,
      asset_index INT UNSIGNED NOT NULL DEFAULT 0,
      file_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      staging_file_path VARCHAR(512) NOT NULL,
      thumbnail_staging_file_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      image_width INT UNSIGNED NULL,
      image_height INT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_import_item_asset (session_id, client_item_id, asset_index),
      KEY idx_import_item_assets_item (item_id),
      KEY idx_import_item_assets_hash (content_hash),
      CONSTRAINT fk_import_item_assets_session
        FOREIGN KEY (session_id)
        REFERENCES import_sessions(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_import_item_assets_item
        FOREIGN KEY (item_id)
        REFERENCES import_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_audit_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      item_id BIGINT UNSIGNED NULL,
      actor_label VARCHAR(120) NULL,
      action VARCHAR(40) NOT NULL,
      from_status VARCHAR(24) NULL,
      to_status VARCHAR(24) NULL,
      payload_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_import_audit_session (session_id),
      KEY idx_import_audit_created_at (created_at),
      CONSTRAINT fk_import_audit_session
        FOREIGN KEY (session_id)
        REFERENCES import_sessions(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_import_audit_item
        FOREIGN KEY (item_id)
        REFERENCES import_items(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query("UPDATE material_items SET item_type = 'text' WHERE item_type IS NULL OR item_type = ''")
  await conn.query(
    "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE content_hash IS NULL OR content_hash = ''",
  )

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NULL,
      source_label VARCHAR(120) NULL,
      count_requested INT UNSIGNED NOT NULL,
      allow_repeat TINYINT(1) NOT NULL,
      output_format VARCHAR(40) NOT NULL,
      include_index TINYINT(1) NOT NULL,
      result LONGTEXT NOT NULL,
      result_payload LONGTEXT NULL,
      rule_snapshot LONGTEXT NULL,
      favorite TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_generation_history_created_at (created_at),
      KEY idx_generation_history_group_id (group_id),
      CONSTRAINT fk_generation_history_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE generation_history ADD COLUMN source_label VARCHAR(120) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn
    .query('ALTER TABLE generation_history ADD COLUMN result_payload LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN rule_snapshot LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN favorite TINYINT(1) NOT NULL DEFAULT 0')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_history_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      history_id BIGINT UNSIGNED NOT NULL,
      source_item_id BIGINT UNSIGNED NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_generation_history_assets_history_id (history_id),
      KEY idx_generation_history_assets_file_path (file_path(191)),
      KEY idx_generation_history_assets_thumbnail_path (thumbnail_path(191)),
      CONSTRAINT fk_generation_history_assets_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await createRandomStatsSchema(conn)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key VARCHAR(80) NOT NULL,
      setting_value TEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (setting_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_presets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      count_requested INT UNSIGNED NOT NULL,
      allow_repeat TINYINT(1) NOT NULL,
      output_format VARCHAR(40) NOT NULL,
      include_index TINYINT(1) NOT NULL,
      output_template TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_generation_preset_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE generation_presets ADD COLUMN output_template TEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS quote_groups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_quote_group_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS quote_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NOT NULL,
      value TEXT NOT NULL,
      tags_json LONGTEXT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      weight DOUBLE NOT NULL DEFAULT 1,
      pinned TINYINT(1) NOT NULL DEFAULT 0,
      click_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
      last_clicked_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_quote_items_group_id (group_id),
      CONSTRAINT fk_quote_items_group
        FOREIGN KEY (group_id)
        REFERENCES quote_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE quote_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn
    .query('ALTER TABLE quote_items ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN tags_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN click_count BIGINT UNSIGNED NOT NULL DEFAULT 0')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN last_clicked_at TIMESTAMP NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await createFormalTagSchema(conn)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_plans (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      history_id BIGINT UNSIGNED NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_plan_history (history_id),
      CONSTRAINT fk_memory_plan_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_reviews (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      plan_id BIGINT UNSIGNED NOT NULL,
      history_id BIGINT UNSIGNED NOT NULL,
      stage INT UNSIGNED NOT NULL,
      interval_minutes INT UNSIGNED NOT NULL,
      interval_label VARCHAR(40) NOT NULL,
      due_at DATETIME NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      reviewed_at DATETIME NULL,
      postponed_until DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_review_stage (plan_id, stage),
      KEY idx_memory_reviews_due (status, due_at),
      KEY idx_memory_reviews_history (history_id),
      CONSTRAINT fk_memory_review_plan
        FOREIGN KEY (plan_id)
        REFERENCES memory_plans(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_memory_review_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('memory_plans', "state VARCHAR(20) NOT NULL DEFAULT 'learning'")
  await addColumn('memory_plans', 'difficulty DOUBLE NOT NULL DEFAULT 5')
  await addColumn('memory_plans', 'stability_days DOUBLE NOT NULL DEFAULT 1')
  await addColumn('memory_plans', 'desired_retention DOUBLE NOT NULL DEFAULT 0.9')
  await addColumn('memory_plans', 'review_count INT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('memory_plans', 'lapse_count INT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('memory_plans', 'last_reviewed_at DATETIME NULL')
  await addColumn('memory_plans', 'due_at DATETIME NULL')
  await addColumn(
    'memory_plans',
    `algorithm_version VARCHAR(40) NOT NULL DEFAULT '${MEMORY_ALGORITHM_VERSION}'`,
  )

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_review_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      request_id VARCHAR(64) NOT NULL,
      plan_id BIGINT UNSIGNED NOT NULL,
      review_id BIGINT UNSIGNED NULL,
      next_review_id BIGINT UNSIGNED NULL,
      history_id BIGINT UNSIGNED NOT NULL,
      rating VARCHAR(12) NOT NULL,
      elapsed_days DOUBLE NOT NULL,
      previous_state VARCHAR(20) NOT NULL,
      previous_difficulty DOUBLE NOT NULL,
      previous_stability_days DOUBLE NOT NULL,
      previous_review_count INT UNSIGNED NOT NULL,
      previous_lapse_count INT UNSIGNED NOT NULL,
      previous_due_at DATETIME NULL,
      next_state VARCHAR(20) NOT NULL,
      next_difficulty DOUBLE NOT NULL,
      next_stability_days DOUBLE NOT NULL,
      next_due_at DATETIME NOT NULL,
      undone TINYINT(1) NOT NULL DEFAULT 0,
      reviewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_review_request (request_id),
      KEY idx_memory_logs_plan (plan_id, reviewed_at),
      CONSTRAINT fk_memory_log_plan
        FOREIGN KEY (plan_id) REFERENCES memory_plans(id) ON DELETE CASCADE,
      CONSTRAINT fk_memory_log_history
        FOREIGN KEY (history_id) REFERENCES generation_history(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await conn.query('ALTER TABLE memory_review_logs DROP INDEX uniq_memory_review_log_review').catch((error) => {
    if (error?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error
  })

  await conn.query(`
    UPDATE memory_plans p
    SET p.due_at = (
      SELECT MIN(COALESCE(r.postponed_until, r.due_at))
      FROM memory_reviews r
      WHERE r.plan_id = p.id AND r.status IN ('pending', 'postponed')
    )
    WHERE p.due_at IS NULL
  `)

  await conn.query(`
    UPDATE memory_reviews r
    INNER JOIN memory_reviews keep ON keep.plan_id = r.plan_id
      AND keep.status IN ('pending', 'postponed')
      AND r.status IN ('pending', 'postponed')
      AND (
        COALESCE(keep.postponed_until, keep.due_at) < COALESCE(r.postponed_until, r.due_at)
        OR (
          COALESCE(keep.postponed_until, keep.due_at) = COALESCE(r.postponed_until, r.due_at)
          AND keep.stage < r.stage
        )
        OR (
          COALESCE(keep.postponed_until, keep.due_at) = COALESCE(r.postponed_until, r.due_at)
          AND keep.stage = r.stage
          AND keep.id < r.id
        )
      )
    SET r.status = 'superseded', r.postponed_until = NULL
  `)

  await conn.execute('INSERT IGNORE INTO material_groups (name) VALUES (?)', ['默认素材库'])
  await conn.execute('INSERT IGNORE INTO quote_groups (name) VALUES (?)', ['默认语录库'])
}

// 中文注释：是什么：addBackupMetadataSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addBackupMetadataSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addBackupMetadataSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('material_items', 'tags_json LONGTEXT NULL')
  await addColumn('generation_history', 'rule_snapshot LONGTEXT NULL')
  await addColumn('generation_history', 'favorite TINYINT(1) NOT NULL DEFAULT 0')
  await addColumn('quote_items', 'tags_json LONGTEXT NULL')
}

// 中文注释：是什么：addFormalTagSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addFormalTagSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addFormalTagSchema(conn) {
  await createFormalTagSchema(conn)
  await rebuildTagIndex(conn)
}

// 中文注释：是什么：addDisplayConfigSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addDisplayConfigSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addDisplayConfigSchema(conn) {
  await conn
    .query('ALTER TABLE material_groups ADD COLUMN display_config_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
}

// 中文注释：是什么：addDisplayObservationSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addDisplayObservationSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addDisplayObservationSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS display_observations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(40) NOT NULL,
      item_key VARCHAR(160) NULL,
      kind VARCHAR(40) NULL,
      preferred_mode VARCHAR(40) NULL,
      layout_hint VARCHAR(40) NULL,
      quality_score INT NULL,
      risk_flags_json LONGTEXT NULL,
      rules_json LONGTEXT NULL,
      diagnostics_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_display_observations_event_type (event_type),
      KEY idx_display_observations_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：是什么：addComplexRequestSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addComplexRequestSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addComplexRequestSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE material_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('client_request_id VARCHAR(80) NULL')
  await addColumn('client_request_hash CHAR(64) NULL')
  await addColumn('client_request_index INT UNSIGNED NULL')
  await conn
    .query('ALTER TABLE material_items ADD UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
}

// 中文注释：是什么：addImportTaskSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addImportTaskSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addImportTaskSchema(conn) {
  await createSchema(conn)
}

// 中文注释：是什么：addImportStagingSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addImportStagingSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addImportStagingSchema(conn) {
  // 中文注释：是什么：addMaterialColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addMaterialColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addMaterialColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE material_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addMaterialColumn('source_meta_json LONGTEXT NULL')
  await addMaterialColumn('import_session_id BIGINT UNSIGNED NULL')
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await createSchema(conn)
}

// 中文注释：是什么：addImportQueueSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addImportQueueSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addImportQueueSchema(conn) {
  // 中文注释：是什么：addSessionColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addSessionColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addSessionColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE import_sessions ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  await addSessionColumn('priority INT UNSIGNED NOT NULL DEFAULT 0')
  await addSessionColumn('locked_by VARCHAR(80) NULL')
  await addSessionColumn('locked_at TIMESTAMP NULL')
  await addSessionColumn('heartbeat_at TIMESTAMP NULL')
  await addSessionColumn('pause_requested TINYINT(1) NOT NULL DEFAULT 0')
  await addSessionColumn('cancel_requested TINYINT(1) NOT NULL DEFAULT 0')
  await addSessionColumn('next_retry_at TIMESTAMP NULL')
  await addSessionColumn('retry_count INT UNSIGNED NOT NULL DEFAULT 0')
  await conn
    .query('ALTER TABLE import_sessions ADD KEY idx_import_sessions_queue (status, priority, updated_at)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
}

// 中文注释：是什么：addDataGovernanceSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addDataGovernanceSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addDataGovernanceSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} ADD ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  for (const table of ['material_groups', 'material_items', 'quote_groups', 'quote_items', 'generation_history']) {
    await addColumn(table, 'deleted_at TIMESTAMP NULL')
    await addColumn(table, 'deleted_by VARCHAR(120) NULL')
    await addIndex(table, `KEY idx_${table}_deleted_at (deleted_at)`)
  }

  await conn.query(`
    CREATE TABLE IF NOT EXISTS operation_journal (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      operation_key VARCHAR(80) NOT NULL,
      action VARCHAR(60) NOT NULL,
      target_type VARCHAR(40) NOT NULL,
      actor_label VARCHAR(120) NULL,
      reversible TINYINT(1) NOT NULL DEFAULT 1,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      summary VARCHAR(240) NULL,
      payload_json LONGTEXT NULL,
      before_json LONGTEXT NULL,
      after_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      undone_at TIMESTAMP NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_operation_key (operation_key),
      KEY idx_operation_status (status, created_at),
      KEY idx_operation_action (action, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS data_versions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      target_type VARCHAR(40) NOT NULL,
      target_id BIGINT UNSIGNED NOT NULL,
      action VARCHAR(60) NOT NULL,
      operation_key VARCHAR(80) NULL,
      actor_label VARCHAR(120) NULL,
      before_json LONGTEXT NULL,
      after_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_data_versions_target (target_type, target_id, created_at),
      KEY idx_data_versions_operation (operation_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS media_consistency_reports (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      status VARCHAR(20) NOT NULL,
      referenced_file_count INT UNSIGNED NOT NULL DEFAULT 0,
      checked_file_count INT UNSIGNED NOT NULL DEFAULT 0,
      missing_count INT UNSIGNED NOT NULL DEFAULT 0,
      orphan_count INT UNSIGNED NOT NULL DEFAULT 0,
      report_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_media_reports_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：是什么：addActiveGroupNameIndexes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addActiveGroupNameIndexes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addActiveGroupNameIndexes(conn) {
  // 中文注释：是什么：addGeneratedNameColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addGeneratedNameColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addGeneratedNameColumn = async (table) => {
    await conn
      .query(`ALTER TABLE ${table} ADD COLUMN active_name VARCHAR(120) GENERATED ALWAYS AS (CASE WHEN deleted_at IS NULL THEN name ELSE NULL END) STORED`)
      // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .catch((error) => {
        if (error?.code !== 'ER_DUP_FIELDNAME') throw error
      })
  }
  // 中文注释：是什么：dropIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 dropIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const dropIndex = async (table, indexName) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} DROP INDEX ${indexName}`).catch((error) => {
      if (error?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error
    })
  }
  // 中文注释：是什么：addUniqueIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addUniqueIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addUniqueIndex = async (table, indexName) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} ADD UNIQUE KEY ${indexName} (active_name)`).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addGeneratedNameColumn('material_groups')
  await dropIndex('material_groups', 'uniq_material_group_name')
  await addUniqueIndex('material_groups', 'uniq_material_group_active_name')
  await addGeneratedNameColumn('quote_groups')
  await dropIndex('quote_groups', 'uniq_quote_group_name')
  await addUniqueIndex('quote_groups', 'uniq_quote_group_active_name')
}

// 中文注释：是什么：addScalePerformanceIndexes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addScalePerformanceIndexes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addScalePerformanceIndexes(conn) {
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_updated (group_id, updated_at, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_created (group_id, created_at, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_weight (group_id, weight, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_type_enabled (group_id, item_type, enabled, id)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_group_created (group_id, created_at, id)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_favorite_created (favorite, created_at, id)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_count_created (count_requested, created_at, id)')
  await addIndex('ALTER TABLE item_tags ADD KEY idx_item_tags_type_tag_item (target_type, tag_id, item_id)')
}

// 中文注释：是什么：createRandomStatsSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createRandomStatsSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createRandomStatsSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS random_item_stats (
      item_id BIGINT UNSIGNED NOT NULL,
      group_id BIGINT UNSIGNED NULL,
      unique_key VARCHAR(191) NULL,
      hit_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
      miss_rounds INT UNSIGNED NOT NULL DEFAULT 0,
      last_hit_history_id BIGINT UNSIGNED NULL,
      last_hit_at TIMESTAMP NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (item_id),
      KEY idx_random_item_stats_group (group_id),
      KEY idx_random_item_stats_unique_key (unique_key),
      KEY idx_random_item_stats_last_hit (last_hit_history_id),
      CONSTRAINT fk_random_item_stats_item
        FOREIGN KEY (item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_random_item_stats_history
        FOREIGN KEY (last_hit_history_id)
        REFERENCES generation_history(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：是什么：createBackgroundAssetSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createBackgroundAssetSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createBackgroundAssetSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS background_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      title VARCHAR(200) NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      palette_json LONGTEXT NULL,
      tags_json LONGTEXT NULL,
      weight DOUBLE NOT NULL DEFAULT 1,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_background_assets_enabled (enabled, weight, updated_at),
      KEY idx_background_assets_content_hash (content_hash),
      KEY idx_background_assets_thumbnail_path (thumbnail_path(191))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE background_assets ADD COLUMN thumbnail_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE background_assets ADD COLUMN palette_json LONGTEXT NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN tags_json LONGTEXT NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
  await addColumn('ALTER TABLE background_assets ADD COLUMN enabled TINYINT(1) NOT NULL DEFAULT 1')
  await addColumn("ALTER TABLE background_assets ADD COLUMN motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft'")
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_enabled (enabled, weight, updated_at)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_content_hash (content_hash)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_thumbnail_path (thumbnail_path(191))')
}

// 中文注释：是什么：addThumbnailCacheSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addThumbnailCacheSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addThumbnailCacheSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE material_assets ADD COLUMN thumbnail_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE material_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE material_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE material_assets ADD COLUMN source_meta_json LONGTEXT NULL')
  await addIndex('ALTER TABLE material_assets ADD KEY idx_material_assets_thumbnail_path (thumbnail_path(191))')
  await addColumn('ALTER TABLE generation_history_assets ADD COLUMN thumbnail_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE generation_history_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE generation_history_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addIndex('ALTER TABLE generation_history_assets ADD KEY idx_generation_history_assets_thumbnail_path (thumbnail_path(191))')
  await addColumn('ALTER TABLE import_item_assets ADD COLUMN thumbnail_staging_file_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE import_item_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE import_item_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
}

// 中文注释：是什么：addMaterialSourceMetaSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addMaterialSourceMetaSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addMaterialSourceMetaSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('ALTER TABLE material_items ADD COLUMN source_meta_json LONGTEXT NULL')
  await addColumn('ALTER TABLE material_assets ADD COLUMN source_meta_json LONGTEXT NULL')
}

// 中文注释：是什么：addLongMaterialTextSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addLongMaterialTextSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addLongMaterialTextSchema(conn) {
  await conn.query('ALTER TABLE material_items MODIFY COLUMN value LONGTEXT NOT NULL')
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await conn.query('ALTER TABLE import_items ADD COLUMN text_content LONGTEXT NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
  await conn.query(`
    UPDATE import_items
    SET text_content = text_preview
    WHERE text_content IS NULL
      AND text_preview IS NOT NULL
  `)
}

// 中文注释：是什么：addQuoteClickStatsSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addQuoteClickStatsSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addQuoteClickStatsSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE quote_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('click_count BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('last_clicked_at TIMESTAMP NULL')
}

const SCHEMA_MIGRATIONS = [
  {
    version: 1,
    name: 'baseline_schema',
    up: createSchema,
  },
  {
    version: 2,
    name: 'backup_metadata_fields',
    up: addBackupMetadataSchema,
  },
  {
    version: 3,
    name: 'formal_tag_index',
    up: addFormalTagSchema,
  },
  {
    version: 4,
    name: 'material_group_display_config',
    up: addDisplayConfigSchema,
  },
  {
    version: 5,
    name: 'complex_material_request_keys',
    up: addComplexRequestSchema,
  },
  {
    version: 6,
    name: 'display_observations',
    up: addDisplayObservationSchema,
  },
  {
    version: 7,
    name: 'import_task_schema',
    up: addImportTaskSchema,
  },
  {
    version: 8,
    name: 'import_staging_assets',
    up: addImportStagingSchema,
  },
  {
    version: 9,
    name: 'import_queue_controls',
    up: addImportQueueSchema,
  },
  {
    version: 10,
    name: 'data_governance',
    up: addDataGovernanceSchema,
  },
  {
    version: 11,
    name: 'scale_performance_indexes',
    up: addScalePerformanceIndexes,
  },
  {
    version: 12,
    name: 'random_item_stats',
    up: createRandomStatsSchema,
  },
  {
    version: 13,
    name: 'thumbnail_cache_assets',
    up: addThumbnailCacheSchema,
  },
  {
    version: 14,
    name: 'background_asset_library',
    up: createBackgroundAssetSchema,
  },
  {
    version: 15,
    name: 'material_source_meta_columns',
    up: addMaterialSourceMetaSchema,
  },
  {
    version: 16,
    name: 'long_material_text_content',
    up: addLongMaterialTextSchema,
  },
  {
    version: 17,
    name: 'quote_click_stats',
    up: addQuoteClickStatsSchema,
  },
  {
    version: 18,
    name: 'active_group_name_indexes',
    up: addActiveGroupNameIndexes,
  },
]

// 中文注释：是什么：ensureSchemaMigrationsTable 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 ensureSchemaMigrationsTable 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function ensureSchemaMigrationsTable(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INT UNSIGNED NOT NULL,
      name VARCHAR(120) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：是什么：runSchemaMigrations 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runSchemaMigrations 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function runSchemaMigrations(conn) {
  await ensureSchemaMigrationsTable(conn)
  const [rows] = await conn.query('SELECT version FROM schema_migrations')
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const appliedVersions = new Set(rows.map((row) => Number(row.version)))

  for (const migration of SCHEMA_MIGRATIONS) {
    if (appliedVersions.has(migration.version)) continue
    await migration.up(conn)
    await conn.execute(
      'INSERT INTO schema_migrations (version, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)',
      [migration.version, migration.name],
    )
  }
}

// 中文注释：是什么：ensureDatabase 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 ensureDatabase 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function ensureDatabase(config) {
  let serverConn
  let conn
  try {
    serverConn = await mysqlConn(config, false)
    await serverConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    )

    conn = await mysqlConn(config)
    await runSchemaMigrations(conn)
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
    await saveSettingsToDb(conn, settings)
  } finally {
    await serverConn?.end()
    await conn?.end()
  }
}

// 中文注释：是什么：testMysqlConnection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 testMysqlConnection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function testMysqlConnection(config) {
  let conn
  try {
    conn = await mysqlConn(config, false)
    await conn.query('SELECT 1')
    const [rows] = await conn.execute(
      'SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?',
      [config.database.trim()],
    )
    return rows.length ? '连接成功，数据库已存在' : '连接成功，数据库尚未初始化'
  } finally {
    await conn?.end()
  }
}

// 中文注释：是什么：loadSettings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadSettings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadSettings(conn) {
  const [rows] = await conn.query('SELECT setting_key, setting_value FROM app_settings')
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const values = new Map(rows.map((row) => [row.setting_key, row.setting_value]))
  const settings = { ...DEFAULT_SETTINGS }

  const defaultGroupId = values.get('default_group_id')
  settings.defaultGroupId = defaultGroupId ? Number(defaultGroupId) : null
  settings.defaultAllowRepeat =
    values.get('default_allow_repeat') === undefined
      ? settings.defaultAllowRepeat
      : values.get('default_allow_repeat') === 'true'
  settings.defaultOutputFormat =
    values.get('default_output_format') ?? settings.defaultOutputFormat
  settings.autoDeduplicate =
    values.get('auto_deduplicate') === undefined
      ? settings.autoDeduplicate
      : values.get('auto_deduplicate') === 'true'
  settings.includeIndex =
    values.get('include_index') === undefined
      ? settings.includeIndex
      : values.get('include_index') === 'true'
  settings.resultDisplayMode = normalizeResultDisplayMode(
    values.get('result_display_mode') ?? settings.resultDisplayMode,
  )
  settings.resultDensity = normalizeResultDensity(
    values.get('result_density') ?? settings.resultDensity,
  )
  settings.theme = values.get('theme') ?? settings.theme
  settings.language = values.get('language') ?? settings.language
  settings.memoryEnabled =
    values.get('memory_enabled') === undefined
      ? settings.memoryEnabled
      : values.get('memory_enabled') === 'true'
  settings.memoryAutoAddHistory =
    values.get('memory_auto_add_history') === undefined
      ? settings.memoryAutoAddHistory
      : values.get('memory_auto_add_history') === 'true'
  settings.memoryNotifyTime = normalizeNotifyTime(
    values.get('memory_notify_time') ?? settings.memoryNotifyTime,
  )
  settings.memoryMaxDailyReviews = normalizeDailyReviewLimit(
    values.get('memory_max_daily_reviews') ?? settings.memoryMaxDailyReviews,
  )
  settings.memoryDesiredRetention = normalizeDesiredRetention(
    values.get('memory_desired_retention') ?? settings.memoryDesiredRetention,
  )

  if (settings.defaultGroupId === null) {
    const [groupRows] = await conn.query('SELECT id FROM material_groups WHERE deleted_at IS NULL ORDER BY id LIMIT 1')
    settings.defaultGroupId = groupRows[0]?.id ? Number(groupRows[0].id) : null
  }

  return settings
}

// 中文注释：是什么：saveSettingsToDb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveSettingsToDb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function saveSettingsToDb(conn, settings) {
  const pairs = [
    ['default_group_id', settings.defaultGroupId?.toString() ?? ''],
    ['default_allow_repeat', Boolean(settings.defaultAllowRepeat).toString()],
    ['default_output_format', settings.defaultOutputFormat ?? 'lines'],
    ['auto_deduplicate', Boolean(settings.autoDeduplicate).toString()],
    ['include_index', Boolean(settings.includeIndex).toString()],
    ['result_display_mode', normalizeResultDisplayMode(settings.resultDisplayMode)],
    ['result_density', normalizeResultDensity(settings.resultDensity)],
    ['theme', settings.theme ?? 'system'],
    ['language', settings.language ?? 'zh-CN'],
    ['memory_enabled', Boolean(settings.memoryEnabled).toString()],
    ['memory_auto_add_history', Boolean(settings.memoryAutoAddHistory).toString()],
    ['memory_notify_time', normalizeNotifyTime(settings.memoryNotifyTime)],
    [
      'memory_max_daily_reviews',
      normalizeDailyReviewLimit(settings.memoryMaxDailyReviews).toString(),
    ],
    ['memory_desired_retention', normalizeDesiredRetention(settings.memoryDesiredRetention).toString()],
  ]

  for (const [key, value] of pairs) {
    await conn.execute(
      `
      INSERT INTO app_settings (setting_key, setting_value)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)
      `,
      [key, value],
    )
  }
}

// 中文注释：是什么：loadGroups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadGroups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadGroups(conn) {
  const [rows] = await conn.query(`
    SELECT
      g.id,
      g.name,
      g.display_config_json,
      DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
      COUNT(i.id) AS item_count,
      SUM(CASE WHEN i.enabled = 1 THEN 1 ELSE 0 END) AS enabled_item_count
    FROM material_groups g
    LEFT JOIN material_items i ON i.group_id = g.id AND i.deleted_at IS NULL
    WHERE g.deleted_at IS NULL
    GROUP BY g.id, g.name, g.display_config_json, g.created_at, g.updated_at
    ORDER BY g.id ASC
  `)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    displayConfig: normalizeGroupDisplayConfig(parseJsonObject(row.display_config_json)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    itemCount: Number(row.item_count),
    enabledCount: Number(row.enabled_item_count ?? 0),
  }))
}

// 中文注释：是什么：groupExists 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 groupExists 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function groupExists(conn, groupId) {
  const [rows] = await conn.execute('SELECT COUNT(*) AS count FROM material_groups WHERE id = ? AND deleted_at IS NULL', [
    groupId,
  ])
  return Number(rows[0]?.count ?? 0) > 0
}

// 中文注释：是什么：itemGroupId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 itemGroupId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function itemGroupId(conn, itemId) {
  const [rows] = await conn.execute(
    `SELECT i.group_id
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id = ? AND i.deleted_at IS NULL AND g.deleted_at IS NULL`,
    [itemId],
  )
  if (!rows.length) throw new Error('素材不存在')
  return Number(rows[0].group_id)
}

// 中文注释：是什么：resolveActiveGroupId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveActiveGroupId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function resolveActiveGroupId(conn, requestedGroupId, settings) {
  if (requestedGroupId && (await groupExists(conn, requestedGroupId))) return requestedGroupId
  if (settings.defaultGroupId && (await groupExists(conn, settings.defaultGroupId))) {
    return settings.defaultGroupId
  }

  const [rows] = await conn.query('SELECT id FROM material_groups WHERE deleted_at IS NULL ORDER BY id LIMIT 1')
  return rows[0]?.id ? Number(rows[0].id) : null
}

// 中文注释：是什么：pageLimit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pageLimit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pageLimit(value, fallback, max) {
  const limit = Math.trunc(safeNumber(value) ?? NaN)
  if (!Number.isFinite(limit) || limit <= 0) return fallback
  return Math.min(max, limit)
}

// 中文注释：是什么：pageOffset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pageOffset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pageOffset(value) {
  const offset = Math.trunc(safeNumber(value) ?? NaN)
  return Number.isFinite(offset) && offset > 0 ? offset : 0
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

// 中文注释：是什么：pagedResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pagedResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pagedResult(items, total, limit, offset) {
  return {
    items,
    total,
    limit,
    offset,
    hasMore: offset + items.length < total,
  }
}

// 中文注释：是什么：mapMaterialItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mapMaterialItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mapMaterialItem(row) {
  return {
    id: Number(row.id),
    groupId: Number(row.group_id),
    itemType: row.item_type || 'text',
    title: row.title,
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    contentHash: row.content_hash,
    sourceMeta: parseJsonObject(row.source_meta_json),
    importSessionId: row.import_session_id ? Number(row.import_session_id) : null,
    assetCount: Number(row.asset_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// 中文注释：是什么：loadItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadItems(conn, groupId) {
  if (!groupId) return []
  const [rows] = await conn.execute(
    `
    SELECT
      id,
      group_id,
      item_type,
      title,
      value,
      tags_json,
      enabled,
      weight,
      content_hash,
      source_meta_json,
      import_session_id,
      (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = material_items.id) AS asset_count,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items
    WHERE group_id = ? AND deleted_at IS NULL
    ORDER BY id DESC
    `,
    [groupId],
  )

  return rows.map(mapMaterialItem)
}

// 中文注释：是什么：loadItemsForGroups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadItemsForGroups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadItemsForGroups(conn, groupIds) {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const ids = [...new Set((groupIds ?? []).map(Number).filter((id) => Number.isFinite(id) && id > 0))]
  if (!ids.length) return []
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const placeholders = ids.map(() => '?').join(',')
  const [rows] = await conn.query(
    `
    SELECT
      id,
      group_id,
      item_type,
      title,
      value,
      tags_json,
      enabled,
      weight,
      content_hash,
      source_meta_json,
      import_session_id,
      (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = material_items.id) AS asset_count,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items
    WHERE group_id IN (${placeholders}) AND enabled = 1 AND deleted_at IS NULL
    ORDER BY group_id ASC, id DESC
    `,
    ids,
  )

  return rows.map(mapMaterialItem)
}

// 中文注释：是什么：normalizeMaterialQuery 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMaterialQuery 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMaterialQuery(payload = {}) {
  const groupId = safeNumber(payload.groupId)
  return {
    groupId: Number.isFinite(groupId) && groupId > 0 ? groupId : null,
    searchTerm: `${payload.searchTerm ?? ''}`.trim().toLowerCase().slice(0, 120),
    statusFilter: ['enabled', 'disabled'].includes(payload.statusFilter) ? payload.statusFilter : 'all',
    typeFilter: ['text', 'multiline', 'image', 'gallery', 'mixed'].includes(payload.typeFilter) ? payload.typeFilter : 'all',
    weightFilter: ['zero', 'positive', 'heavy'].includes(payload.weightFilter) ? payload.weightFilter : 'all',
    tagFilter: `${payload.tagFilter ?? ''}`.trim().replace(/^#+/, '').toLowerCase().slice(0, 64),
    sortMode: ['created_desc', 'weight_desc', 'weight_asc', 'type_asc'].includes(payload.sortMode)
      ? payload.sortMode
      : 'updated_desc',
    limit: pageLimit(payload.limit, DEFAULT_MATERIAL_PAGE_SIZE, MAX_MATERIAL_PAGE_SIZE),
    offset: pageOffset(payload.offset),
  }
}

// 中文注释：是什么：materialOrderBy 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialOrderBy 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialOrderBy(sortMode) {
  if (sortMode === 'created_desc') return 'i.created_at DESC, i.id DESC'
  if (sortMode === 'weight_desc') return 'i.weight DESC, i.updated_at DESC, i.id DESC'
  if (sortMode === 'weight_asc') return 'i.weight ASC, i.updated_at DESC, i.id DESC'
  if (sortMode === 'type_asc') return 'i.item_type ASC, i.updated_at DESC, i.id DESC'
  return 'i.updated_at DESC, i.id DESC'
}

// 中文注释：是什么：materialWhereClause 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialWhereClause 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialWhereClause(filters = {}) {
  const query = normalizeMaterialQuery(filters)
  const conditions = [
    'i.deleted_at IS NULL',
    'EXISTS (SELECT 1 FROM material_groups g WHERE g.id = i.group_id AND g.deleted_at IS NULL)',
  ]
  const params = []

  if (!query.groupId) conditions.push('1 = 0')
  else {
    conditions.push('i.group_id = ?')
    params.push(query.groupId)
  }
  if (query.statusFilter === 'enabled') conditions.push('i.enabled = 1')
  if (query.statusFilter === 'disabled') conditions.push('i.enabled = 0')
  if (query.typeFilter === 'multiline') {
    conditions.push("(i.item_type = 'text' AND (i.value LIKE ? OR i.value LIKE ?))")
    params.push('%\n%', '%\r%')
  } else if (query.typeFilter !== 'all') {
    conditions.push('i.item_type = ?')
    params.push(query.typeFilter)
  }
  if (query.weightFilter === 'zero') conditions.push('i.weight = 0')
  if (query.weightFilter === 'positive') conditions.push('i.weight > 0')
  if (query.weightFilter === 'heavy') conditions.push('i.weight >= 2')
  if (query.tagFilter) {
    conditions.push(`EXISTS (
      SELECT 1
      FROM item_tags it
      INNER JOIN tags t ON t.id = it.tag_id
      WHERE it.target_type = 'material' AND it.item_id = i.id AND t.name = ?
    )`)
    params.push(query.tagFilter)
  }
  if (query.searchTerm) {
    const keyword = historyLikePattern(query.searchTerm)
    const tagKeyword = historyLikePattern(query.searchTerm.replace(/^#/, ''))
    conditions.push(`(
      LOWER(i.value) LIKE ? ESCAPE '\\\\'
      OR LOWER(COALESCE(i.title, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(i.item_type) LIKE ? ESCAPE '\\\\'
      OR LOWER(COALESCE(i.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
      OR CAST(COALESCE(i.import_session_id, 0) AS CHAR) LIKE ? ESCAPE '\\\\'
      OR EXISTS (
        SELECT 1
        FROM item_tags it
        INNER JOIN tags t ON t.id = it.tag_id
        WHERE it.target_type = 'material' AND it.item_id = i.id AND t.name LIKE ? ESCAPE '\\\\'
      )
    )`)
    params.push(keyword, keyword, keyword, keyword, keyword, tagKeyword)
  }

  return {
    sql: `WHERE ${conditions.join(' AND ')}`,
    params,
    limit: query.limit,
    offset: query.offset,
    sortMode: query.sortMode,
  }
}

// 中文注释：是什么：loadMaterialPage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMaterialPage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadMaterialPage(conn, filters = {}) {
  const where = materialWhereClause(filters)
  const limit = where.limit
  const offset = where.offset
  const [countRows] = await conn.query(
    `SELECT COUNT(*) AS count FROM material_items i ${where.sql}`,
    where.params,
  )
  const total = Number(countRows[0]?.count ?? 0)
  const [rows] = await conn.query(
    `
    SELECT
      i.id,
      i.group_id,
      i.item_type,
      i.title,
      i.value,
      i.tags_json,
      i.enabled,
      i.weight,
      i.content_hash,
      i.source_meta_json,
      i.import_session_id,
      (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
      DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    ${where.sql}
    ORDER BY ${materialOrderBy(where.sortMode)}
    LIMIT ${limit} OFFSET ${offset}
    `,
    where.params,
  )
  return pagedResult(rows.map(mapMaterialItem), total, limit, offset)
}

// 中文注释：是什么：loadMaterialItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMaterialItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadMaterialItem(conn, id) {
  const [rows] = await conn.execute(
    `
    SELECT
      i.id,
      i.group_id,
      i.item_type,
      i.title,
      i.value,
      i.tags_json,
      i.enabled,
      i.weight,
      i.content_hash,
      i.source_meta_json,
      i.import_session_id,
      (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
      DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    INNER JOIN material_groups g ON g.id = i.group_id
    WHERE i.id = ? AND i.deleted_at IS NULL AND g.deleted_at IS NULL
    LIMIT 1
    `,
    [id],
  )
  return rows[0] ? mapMaterialItem(rows[0]) : null
}

// 中文注释：是什么：normalizeHistoryQuery 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeHistoryQuery 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeHistoryQuery(payload = {}) {
  const groupFilter = `${payload.groupFilter ?? 'all'}`.trim() || 'all'
  const selectedGroupId = payload.selectedGroupId === null || payload.selectedGroupId === undefined
    ? null
    : safeNumber(payload.selectedGroupId)
  const date = `${payload.date ?? ''}`.trim()
  return {
    groupFilter,
    selectedGroupId: Number.isFinite(selectedGroupId) ? selectedGroupId : null,
    searchTerm: `${payload.searchTerm ?? ''}`.trim().toLowerCase(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    favoriteOnly: Boolean(payload.favoriteOnly),
    sortMode: `${payload.sortMode ?? 'newest'}`.trim(),
    limit: pageLimit(payload.limit, DEFAULT_HISTORY_PAGE_SIZE, MAX_HISTORY_PAGE_SIZE),
    offset: pageOffset(payload.offset),
  }
}

// 中文注释：是什么：historyLikePattern 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyLikePattern 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyLikePattern(value) {
  return `%${value.replace(/[\\%_]/g,
    /* 中文注释：是什么：replace 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 replace 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
    (part) => `\\${part}`)}%`
}

// 中文注释：是什么：historyWhereClause 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyWhereClause 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyWhereClause(filters = {}) {
  const query = normalizeHistoryQuery(filters)
  const conditions = ['h.deleted_at IS NULL']
  const params = []

  if (query.groupFilter === 'current') {
    if (query.selectedGroupId === null) conditions.push('1 = 0')
    else {
      conditions.push('h.group_id = ?')
      params.push(query.selectedGroupId)
    }
  } else if (query.groupFilter === 'mixed') {
    conditions.push('h.source_label IS NOT NULL')
  } else if (query.groupFilter.startsWith('group:')) {
    const groupId = Number(query.groupFilter.slice(6))
    if (Number.isFinite(groupId)) {
      conditions.push('h.group_id = ?')
      params.push(groupId)
    }
  }

  if (query.favoriteOnly) conditions.push('h.favorite = 1')
  if (query.date) {
    conditions.push('DATE(h.created_at) = ?')
    params.push(query.date)
  }
  if (query.searchTerm) {
    const keyword = historyLikePattern(query.searchTerm)
    conditions.push(`(
      LOWER(COALESCE(h.source_label, g.name, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(h.result) LIKE ? ESCAPE '\\\\'
      OR LOWER(h.output_format) LIKE ? ESCAPE '\\\\'
    )`)
    params.push(keyword, keyword, keyword)
  }

  return {
    sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
    sortMode: query.sortMode,
    limit: query.limit,
    offset: query.offset,
  }
}

// 中文注释：是什么：historyOrderBy 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyOrderBy 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyOrderBy(sortMode) {
  if (sortMode === 'oldest') return 'h.created_at ASC, h.id ASC'
  if (sortMode === 'count_desc') return 'h.count_requested DESC, h.created_at DESC, h.id DESC'
  if (sortMode === 'length_desc') return 'CHAR_LENGTH(h.result) DESC, h.created_at DESC, h.id DESC'
  return 'h.created_at DESC, h.id DESC'
}

// 中文注释：是什么：mapHistoryRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mapHistoryRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mapHistoryRow(row) {
  return {
    id: Number(row.id),
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.name,
    sourceLabel: row.source_label,
    countRequested: Number(row.count_requested),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    includeIndex: Number(row.include_index) !== 0,
    favorite: Number(row.favorite ?? 0) !== 0,
    ruleSnapshot: parseJsonObject(row.rule_snapshot),
    hasMedia: Number(row.has_media) !== 0,
    resultPreview: row.result_preview,
    resultLength: Number(row.result_length),
    createdAt: row.created_at,
  }
}

// 中文注释：是什么：loadHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadHistory(conn, filters = {}) {
  const where = historyWhereClause(filters)
  const [rows] = await conn.query(`
    SELECT
      h.id,
      h.group_id,
      g.name,
      h.source_label,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.favorite,
      h.rule_snapshot,
      EXISTS (
        SELECT 1 FROM generation_history_assets a WHERE a.history_id = h.id
      ) AS has_media,
      CASE
        WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
        ELSE h.result
      END AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ${where.sql}
    ORDER BY ${historyOrderBy(where.sortMode)}
  `, where.params)

  return rows.map(mapHistoryRow)
}

// 中文注释：是什么：loadHistoryPage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistoryPage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadHistoryPage(conn, filters = {}) {
  const where = historyWhereClause(filters)
  const limit = where.limit
  const offset = where.offset
  const [countRows] = await conn.query(
    `SELECT COUNT(*) AS count
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     ${where.sql}`,
    where.params,
  )
  const total = Number(countRows[0]?.count ?? 0)
  const [rows] = await conn.query(`
    SELECT
      h.id,
      h.group_id,
      g.name,
      h.source_label,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.favorite,
      h.rule_snapshot,
      EXISTS (
        SELECT 1 FROM generation_history_assets a WHERE a.history_id = h.id
      ) AS has_media,
      CASE
        WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
        ELSE h.result
      END AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ${where.sql}
    ORDER BY ${historyOrderBy(where.sortMode)}
    LIMIT ${limit} OFFSET ${offset}
  `, where.params)

  return pagedResult(rows.map(mapHistoryRow), total, limit, offset)
}

// 中文注释：是什么：loadPresets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadPresets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadPresets(conn) {
  const [rows] = await conn.query(`
    SELECT
      id,
      name,
      count_requested,
      allow_repeat,
      output_format,
      COALESCE(output_template, '') AS output_template,
      include_index,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM generation_presets
    ORDER BY updated_at DESC, id DESC
  `)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    countRequested: Number(row.count_requested),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    outputTemplate: row.output_template,
    includeIndex: Number(row.include_index) !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

// 中文注释：是什么：loadQuoteGroups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadQuoteGroups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadQuoteGroups(conn) {
  const [rows] = await conn.query(`
    SELECT
      g.id,
      g.name,
      DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
      COUNT(i.id) AS item_count
    FROM quote_groups g
    LEFT JOIN quote_items i ON i.group_id = g.id AND i.deleted_at IS NULL
    WHERE g.deleted_at IS NULL
    GROUP BY g.id, g.name, g.created_at, g.updated_at
    ORDER BY g.id ASC
  `)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    itemCount: Number(row.item_count),
  }))
}

// 中文注释：是什么：loadQuoteItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadQuoteItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadQuoteItems(conn) {
  const [rows] = await conn.query(`
    SELECT
      q.id,
      q.group_id,
      q.value,
      q.tags_json,
      q.enabled,
      q.weight,
      q.pinned,
      q.click_count,
      DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at,
      DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM quote_items q
    INNER JOIN quote_groups g ON g.id = q.group_id
    WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
    ORDER BY q.group_id ASC, q.id DESC
  `)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    groupId: Number(row.group_id),
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    pinned: Number(row.pinned ?? 0) !== 0,
    clickCount: Number(row.click_count ?? 0),
    lastClickedAt: row.last_clicked_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

// 中文注释：是什么：quoteGroupExists 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quoteGroupExists 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function quoteGroupExists(conn, groupId) {
  const [rows] = await conn.execute('SELECT COUNT(*) AS count FROM quote_groups WHERE id = ? AND deleted_at IS NULL', [
    groupId,
  ])
  return Number(rows[0]?.count ?? 0) > 0
}

// 中文注释：是什么：quoteGroupId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quoteGroupId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function quoteGroupId(conn, quoteId) {
  const [rows] = await conn.execute(
    `SELECT q.group_id
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id
     WHERE q.id = ? AND q.deleted_at IS NULL AND g.deleted_at IS NULL`,
    [quoteId],
  )
  if (!rows.length) throw new Error('语录不存在')
  return Number(rows[0].group_id)
}

// 中文注释：是什么：connectedAppData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 connectedAppData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function connectedAppData(config, requestedGroupId, options = {}) {
  let conn
  try {
    conn = await mysqlConn(config)
    await runSchemaMigrations(conn)
    const settings = await loadSettings(conn)
    const activeGroupId = await resolveActiveGroupId(conn, requestedGroupId, settings)
    const groups = await loadGroups(conn)
    const materialPage = await loadMaterialPage(conn, {
      ...(options.materialQuery ?? {}),
      groupId: activeGroupId,
      offset: options.materialQuery?.offset ?? 0,
    })
    const historyPage = await loadHistoryPage(conn, {
      groupFilter: 'current',
      selectedGroupId: activeGroupId,
      ...(options.historyQuery ?? {}),
      offset: options.historyQuery?.offset ?? 0,
    })
    const presets = await loadPresets(conn)
    const quoteGroups = await loadQuoteGroups(conn)
    const quoteItems = await loadQuoteItems(conn)
    const tagStats = await loadTagStats(conn)
    const memory = await loadMemoryData(conn, settings)

    return {
      dbConfig: publicDbConfig(config),
      status: { ok: true, message: 'MySQL 已连接' },
      settings,
      groups,
      activeGroupId,
      items: materialPage.items,
      materialPage: {
        total: materialPage.total,
        limit: materialPage.limit,
        offset: materialPage.offset,
        hasMore: materialPage.hasMore,
      },
      history: historyPage.items,
      historyPage: {
        total: historyPage.total,
        limit: historyPage.limit,
        offset: historyPage.offset,
        hasMore: historyPage.hasMore,
      },
      presets,
      quoteGroups,
      quoteItems,
      tagStats,
      memory,
    }
  } finally {
    await conn?.end()
  }
}

// 中文注释：是什么：appData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function appData(requestedGroupId, options = {}) {
  const config = await readDbConfig()
  try {
    return await connectedAppData(config, requestedGroupId, options)
  } catch (error) {
    return {
      dbConfig: publicDbConfig(config),
      status: { ok: false, message: errorMessage(error) },
      settings: DEFAULT_SETTINGS,
      groups: [],
      activeGroupId: null,
      items: [],
      materialPage: { total: 0, limit: DEFAULT_MATERIAL_PAGE_SIZE, offset: 0, hasMore: false },
      history: [],
      historyPage: { total: 0, limit: DEFAULT_HISTORY_PAGE_SIZE, offset: 0, hasMore: false },
      presets: [],
      quoteGroups: [],
      quoteItems: [],
      tagStats: [],
      memory: EMPTY_MEMORY_DATA,
    }
  }
}

// 中文注释：是什么：nonEmptyName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 nonEmptyName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function nonEmptyName(value, field) {
  const name = `${value ?? ''}`.trim()
  if (!name) throw new Error(`${field}不能为空`)
  return name
}

// 中文注释：是什么：parseLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function parseLines(rawText) {
  return `${rawText ?? ''}`
    .split(/\r\n|\r|\n/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((line) => line.trim())
    .filter(Boolean)
}

// 中文注释：是什么：normalizedWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizedWeight(value) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

// 中文注释：是什么：materialRandomCandidates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialRandomCandidates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialRandomCandidates(items) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return items.map((item) => ({
    id: item.id,
    groupId: item.groupId,
    value: item.value,
    weight: item.weight,
    enabled: item.enabled,
    uniqueKey: item.contentHash || `${item.itemType}:${item.value}`,
    item,
  }))
}

// 中文注释：是什么：normalizeRandomRulePayload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRandomRulePayload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRandomRulePayload(rule = {}) {
  if (!rule || typeof rule !== 'object') rule = {}
  const groupRatios = {}
  if (rule.groupRatios && typeof rule.groupRatios === 'object' && !Array.isArray(rule.groupRatios)) {
    for (const [groupId, ratio] of Object.entries(rule.groupRatios)) {
      const id = Number(groupId)
      if (Number.isFinite(id) && id > 0) groupRatios[id] = normalizedWeight(ratio)
    }
  }

  return {
    count: Math.min(MAX_GENERATION_COUNT, Math.max(1, Math.floor(safeNumber(rule.count) ?? 1))),
    allowRepeat: Boolean(rule.allowRepeat),
    seed: optionalLabel(rule.seed) ?? undefined,
    weightMode: ['item', 'groupRatio', 'equal'].includes(rule.weightMode) ? rule.weightMode : 'item',
    groupRatios,
    excludePrevious: Boolean(rule.excludePrevious),
    excludeScope: ['itemId', 'uniqueKey', 'both'].includes(rule.excludeScope) ? rule.excludeScope : 'itemId',
    fairness: normalizeRandomFairnessPayload(rule.fairness),
    engine: 'server',
  }
}

// 中文注释：是什么：normalizeRandomFairnessPayload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRandomFairnessPayload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRandomFairnessPayload(fairness = {}) {
  if (!fairness || typeof fairness !== 'object') fairness = {}
  const mode = ['off', 'cooldown', 'decay', 'pity', 'balanced'].includes(fairness.mode)
    ? fairness.mode
    : 'off'
  return {
    enabled: Boolean(fairness.enabled && mode !== 'off'),
    mode,
    cooldownRounds: Math.max(0, Math.floor(safeNumber(fairness.cooldownRounds) ?? 1)),
    recentPenalty: Math.min(0.95, Math.max(0, safeNumber(fairness.recentPenalty) ?? 0.5)),
    longMissedBoost: Math.max(0, safeNumber(fairness.longMissedBoost) ?? 0.2),
    maxBoost: Math.min(MAX_RANDOM_WEIGHT, Math.max(1, safeNumber(fairness.maxBoost) ?? 3)),
    pityAfterMisses: Math.max(1, Math.floor(safeNumber(fairness.pityAfterMisses) ?? 8)),
  }
}

// 中文注释：是什么：normalizeRandomPreviousPayload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRandomPreviousPayload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRandomPreviousPayload(previous = {}) {
  if (!previous || typeof previous !== 'object') previous = {}
  return {
    selectedItemIds: Array.isArray(previous.selectedItemIds) ? previous.selectedItemIds : [],
    selectedUniqueKeys: Array.isArray(previous.selectedUniqueKeys) ? previous.selectedUniqueKeys : [],
  }
}

// 中文注释：是什么：loadRandomItemStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRandomItemStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadRandomItemStats(conn, itemIds) {
  const stats = {}
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const trackedIds = new Set(itemIds.map((id) => String(id)))
  if (!trackedIds.size) return stats

  for (const id of trackedIds) {
    stats[id] = { hitCount: 0, missRounds: 0 }
  }

  try {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const placeholders = [...trackedIds].map(() => '?').join(',')
    const [rows] = await conn.query(
      `SELECT item_id, hit_count, miss_rounds, last_hit_history_id,
        DATE_FORMAT(last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at
       FROM random_item_stats
       WHERE item_id IN (${placeholders})`,
      [...trackedIds],
    )
    for (const row of rows) {
      const id = String(row.item_id)
      stats[id] = {
        hitCount: Number(row.hit_count ?? 0),
        missRounds: Number(row.miss_rounds ?? 0),
        lastHitRound: row.last_hit_history_id ? Number(row.miss_rounds ?? 0) : undefined,
        lastHitAt: row.last_hit_at ?? undefined,
      }
      trackedIds.delete(id)
    }
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error
  }

  if (trackedIds.size) {
    Object.assign(stats, await loadRecentRandomItemStatsFromHistory(conn, [...trackedIds]))
  }
  return stats
}

// 中文注释：是什么：loadRecentRandomItemStatsFromHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRecentRandomItemStatsFromHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadRecentRandomItemStatsFromHistory(conn, itemIds) {
  const stats = {}
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const trackedIds = new Set(itemIds.map((id) => String(id)))
  if (!trackedIds.size) return stats

  const [rows] = await conn.query(`
    SELECT id, result_payload, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history
    WHERE result_payload IS NOT NULL AND deleted_at IS NULL
    ORDER BY id DESC
    LIMIT 200
  `)

  for (const id of trackedIds) {
    stats[id] = { hitCount: 0, missRounds: rows.length }
  }

  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  rows.forEach((row, round) => {
    const payload = parseJsonObject(row.result_payload)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const sequence = Array.isArray(payload?.sequence) ? [...new Set(payload.sequence.map((id) => String(id)))] : []
    // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    sequence.forEach((id) => {
      if (!trackedIds.has(id)) return
      const current = stats[id]
      current.hitCount += 1
      if (current.lastHitRound === undefined) {
        current.lastHitRound = round
        current.missRounds = round
        current.lastHitAt = row.created_at
      }
    })
  })

  return stats
}

// 中文注释：是什么：loadRandomStatsRows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRandomStatsRows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadRandomStatsRows(conn, payload = {}) {
  const groupId = Number(payload.groupId)
  const params = []
  const groupClause = Number.isFinite(groupId) && groupId > 0 ? 'AND i.group_id = ?' : ''
  if (groupClause) params.push(groupId)
  const [rows] = await conn.query(
    `
    SELECT
      i.id AS item_id,
      i.group_id,
      i.item_type,
      i.title,
      i.value,
      i.enabled,
      i.weight,
      COALESCE(s.unique_key, COALESCE(NULLIF(i.content_hash, ''), CONCAT(i.item_type, ':', i.value))) AS unique_key,
      COALESCE(s.hit_count, 0) AS hit_count,
      COALESCE(s.miss_rounds, 0) AS miss_rounds,
      s.last_hit_history_id,
      DATE_FORMAT(s.last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at,
      DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    LEFT JOIN random_item_stats s ON s.item_id = i.id
    WHERE i.deleted_at IS NULL ${groupClause}
    ORDER BY hit_count DESC, miss_rounds DESC, i.id DESC
    LIMIT 1000
    `,
    params,
  )
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    itemId: Number(row.item_id),
    groupId: Number(row.group_id),
    itemType: row.item_type || 'text',
    title: row.title,
    value: row.value,
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    uniqueKey: row.unique_key || '',
    hitCount: Number(row.hit_count ?? 0),
    missRounds: Number(row.miss_rounds ?? 0),
    lastHitHistoryId: row.last_hit_history_id ? Number(row.last_hit_history_id) : null,
    lastHitAt: row.last_hit_at ?? null,
    updatedAt: row.updated_at ?? null,
  }))
}

// 中文注释：是什么：clearRandomStatsRows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearRandomStatsRows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function clearRandomStatsRows(conn, payload = {}) {
  const groupId = Number(payload.groupId)
  if (Number.isFinite(groupId) && groupId > 0) {
    const [result] = await conn.execute(
      `DELETE s FROM random_item_stats s
       INNER JOIN material_items i ON i.id = s.item_id
       WHERE i.group_id = ?`,
      [groupId],
    )
    return {
      deletedCount: Number(result?.affectedRows ?? 0),
      message: '已清空当前素材库随机统计',
    }
  }
  const [result] = await conn.execute('DELETE FROM random_item_stats')
  return {
    deletedCount: Number(result?.affectedRows ?? 0),
    message: '已清空全部随机统计',
  }
}

// 中文注释：是什么：randomStatsGroupIds 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 randomStatsGroupIds 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function randomStatsGroupIds(groupId, ruleSnapshot) {
  if (ruleSnapshot?.useMixedGroups && Array.isArray(ruleSnapshot.activeMixedGroupIds)) {
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return [...new Set(ruleSnapshot.activeMixedGroupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
  }
  const id = Number(groupId)
  return Number.isFinite(id) && id > 0 ? [id] : []
}

// 中文注释：是什么：syncRandomItemStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncRandomItemStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function syncRandomItemStats(conn, historyId, resultItemIds, ruleSnapshot, groupId) {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const selectedIds = resultItemIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)
  const selectedSet = new Set(selectedIds)
  const groupIds = randomStatsGroupIds(groupId, ruleSnapshot)
  let candidateIds = [...selectedSet]

  if (groupIds.length) {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const placeholders = groupIds.map(() => '?').join(',')
    const [rows] = await conn.query(
      `SELECT id FROM material_items
       WHERE group_id IN (${placeholders}) AND enabled = 1 AND deleted_at IS NULL`,
      groupIds,
    )
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    candidateIds = [...new Set([...candidateIds, ...rows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id))])]
  }

  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const missedIds = candidateIds.filter((id) => !selectedSet.has(id))
  if (missedIds.length) {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const placeholders = missedIds.map(() => '?').join(',')
    await conn.query(
      `INSERT INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds)
       SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 0, 1
       FROM material_items
       WHERE id IN (${placeholders})
       ON DUPLICATE KEY UPDATE
         group_id = VALUES(group_id),
         unique_key = VALUES(unique_key),
         miss_rounds = miss_rounds + 1,
         updated_at = CURRENT_TIMESTAMP`,
      missedIds,
    )
  }

  for (const itemId of selectedIds) {
    await conn.execute(
      `INSERT INTO random_item_stats
        (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_history_id, last_hit_at)
       SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 1, 0, ?, CURRENT_TIMESTAMP
       FROM material_items
       WHERE id = ?
       ON DUPLICATE KEY UPDATE
         group_id = VALUES(group_id),
         unique_key = VALUES(unique_key),
         hit_count = hit_count + 1,
         miss_rounds = 0,
         last_hit_history_id = VALUES(last_hit_history_id),
         last_hit_at = VALUES(last_hit_at),
         updated_at = CURRENT_TIMESTAMP`,
      [historyId, itemId],
    )
  }
}

// 中文注释：是什么：optionalLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 optionalLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function optionalLabel(value) {
  const label = `${value ?? ''}`.trim().slice(0, 120)
  return label || null
}

// 中文注释：是什么：parseJsonObject 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseJsonObject 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function parseJsonObject(value) {
  if (!value) return null
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

// 中文注释：是什么：jsonText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 jsonText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function jsonText(value) {
  if (value === undefined || value === null) return null
  return JSON.stringify(value)
}

// 中文注释：是什么：assetSourceMeta 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assetSourceMeta 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assetSourceMeta(sourceMeta, index) {
  if (!sourceMeta || typeof sourceMeta !== 'object' || Array.isArray(sourceMeta)) return null
  const sources = Array.isArray(sourceMeta.sources) ? sourceMeta.sources : []
  const source = sources[index] && typeof sources[index] === 'object' && !Array.isArray(sources[index])
    ? sources[index]
    : null
  if (source) {
    return {
      ...source,
      imageIndex: index,
      sourceLabel: source.sourceLabel ?? sourceMeta.sourceLabel ?? null,
    }
  }
  return {
    ...sourceMeta,
    imageIndex: index,
  }
}

// 中文注释：是什么：withAssetSourceMeta 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 withAssetSourceMeta 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function withAssetSourceMeta(asset, sourceMeta, index) {
  return {
    ...asset,
    sourceMeta: assetSourceMeta(sourceMeta, index),
  }
}

// 中文注释：是什么：actorLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 actorLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function actorLabel(req, payload = {}) {
  const explicit = optionalLabel(payload.actorLabel)
  if (explicit) return explicit
  if (!req) return 'system'
  return `browser:${accessClientKey(req)}`.slice(0, 120)
}

// 中文注释：是什么：newOperationKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 newOperationKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function newOperationKey(action) {
  return `${action}-${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`.slice(0, 80)
}

// 中文注释：是什么：writeOperationJournal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeOperationJournal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function writeOperationJournal(conn, entry) {
  const operationKey = entry.operationKey ?? newOperationKey(entry.action ?? 'operation')
  await conn.execute(
    `INSERT INTO operation_journal
      (operation_key, action, target_type, actor_label, reversible, status, summary, payload_json, before_json, after_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      operationKey,
      `${entry.action ?? 'operation'}`.slice(0, 60),
      `${entry.targetType ?? 'system'}`.slice(0, 40),
      optionalLabel(entry.actorLabel),
      entry.reversible === false ? 0 : 1,
      entry.status ?? 'active',
      optionalLabel(entry.summary),
      jsonText(entry.payload),
      jsonText(entry.before),
      jsonText(entry.after),
    ],
  )
  return operationKey
}

// 中文注释：是什么：backupManifestStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backupManifestStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backupManifestStats(backup) {
  const groups = Array.isArray(backup?.groups) ? backup.groups : []
  return {
    version: backup?.version ?? null,
    groups: groups.length,
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    items: groups.reduce((count, group) => count + (Array.isArray(group?.items) ? group.items.length : 0), 0),
    history: Array.isArray(backup?.history) ? backup.history.length : 0,
    quoteGroups: Array.isArray(backup?.quoteGroups) ? backup.quoteGroups.length : 0,
    backgroundAssets: Array.isArray(backup?.backgroundAssets) ? backup.backgroundAssets.length : 0,
    assetBytes: Number(backup?.assetBytes ?? 0) || 0,
  }
}

// 中文注释：是什么：writeRestoreOperationJournal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeRestoreOperationJournal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function writeRestoreOperationJournal(conn, { actorLabel, backup, source }) {
  try {
    await writeOperationJournal(conn, {
      action: 'restore_backup',
      targetType: 'backup',
      actorLabel,
      reversible: false,
      summary: source === 'zip' ? '恢复 ZIP 备份' : '恢复 JSON 备份',
      payload: { source, ...backupManifestStats(backup) },
      after: { restoredAt: new Date().toISOString(), source, version: backup.version ?? null },
    })
  } catch (error) {
    console.warn('[operation-journal] 恢复备份日志写入失败：', error?.message ?? error)
  }
}

// 中文注释：是什么：writeDataVersion 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeDataVersion 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function writeDataVersion(conn, targetType, targetId, action, before, after, operationKey, actor) {
  await conn.execute(
    `INSERT INTO data_versions
      (target_type, target_id, action, operation_key, actor_label, before_json, after_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      `${targetType}`.slice(0, 40),
      Number(targetId),
      `${action}`.slice(0, 60),
      operationKey ?? null,
      optionalLabel(actor),
      jsonText(before),
      jsonText(after),
    ],
  )
}

// 中文注释：是什么：deletedAtSelect 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deletedAtSelect 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function deletedAtSelect(alias = '') {
  const prefix = alias ? `${alias}.` : ''
  return `DATE_FORMAT(${prefix}deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at`
}

// 中文注释：是什么：uniquePositiveIds 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uniquePositiveIds 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function uniquePositiveIds(ids) {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...new Set((ids ?? []).map(Number).filter((id) => Number.isFinite(id) && id > 0))]
}

// 中文注释：是什么：loadMaterialSnapshots 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMaterialSnapshots 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadMaterialSnapshots(conn, ids) {
  const itemIds = uniquePositiveIds(ids)
  if (!itemIds.length) return []
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const placeholders = itemIds.map(() => '?').join(',')
  const [itemRows] = await conn.query(
    `SELECT
       i.id, i.group_id, g.name AS group_name, i.item_type, i.title, i.value, i.tags_json,
       i.enabled, i.weight, i.content_hash, i.source_meta_json, i.import_session_id,
       i.client_request_id, i.client_request_hash, i.client_request_index,
       ${deletedAtSelect('i')},
       DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM material_items i
     LEFT JOIN material_groups g ON g.id = i.group_id
     WHERE i.id IN (${placeholders})
     ORDER BY i.id ASC`,
    itemIds,
  )
  const [assetRows] = await conn.query(
    `SELECT id, item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json,
       thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order,
       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM material_assets
     WHERE item_id IN (${placeholders})
     ORDER BY item_id ASC, sort_order ASC, id ASC`,
    itemIds,
  )
  const assetsByItem = new Map()
  for (const row of assetRows) {
    const itemId = Number(row.item_id)
    const current = assetsByItem.get(itemId) ?? []
    current.push({
      id: Number(row.id),
      itemId,
      assetType: row.asset_type,
      fileName: row.file_name,
      filePath: row.file_path,
      mimeType: row.mime_type,
      fileSize: Number(row.file_size ?? 0),
      contentHash: row.content_hash,
      sourceMeta: parseJsonObject(row.source_meta_json),
      thumbnailPath: row.thumbnail_path ?? null,
      thumbnailMimeType: row.thumbnail_mime_type ?? null,
      thumbnailSize: Number(row.thumbnail_size ?? 0),
      sortOrder: Number(row.sort_order ?? 0),
      createdAt: row.created_at,
    })
    assetsByItem.set(itemId, current)
  }
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return itemRows.map((row) => ({
    id: Number(row.id),
    groupId: Number(row.group_id),
    groupName: row.group_name,
    itemType: row.item_type || 'text',
    title: row.title,
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    contentHash: row.content_hash,
    sourceMeta: parseJsonObject(row.source_meta_json),
    importSessionId: row.import_session_id ? Number(row.import_session_id) : null,
    clientRequestId: row.client_request_id,
    clientRequestHash: row.client_request_hash,
    clientRequestIndex: row.client_request_index === null ? null : Number(row.client_request_index),
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    assets: assetsByItem.get(Number(row.id)) ?? [],
  }))
}

// 中文注释：是什么：loadQuoteSnapshots 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadQuoteSnapshots 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadQuoteSnapshots(conn, ids) {
  const quoteIds = uniquePositiveIds(ids)
  if (!quoteIds.length) return []
  const [rows] = await conn.query(
    `SELECT q.id, q.group_id, g.name AS group_name, q.value, q.tags_json, q.enabled, q.weight, q.pinned,
       ${deletedAtSelect('q')},
       DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM quote_items q
     LEFT JOIN quote_groups g ON g.id = q.group_id
     WHERE q.id IN (${quoteIds.map(
       /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
       () => '?').join(',')})
     ORDER BY q.id ASC`,
    quoteIds,
  )
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    groupId: Number(row.group_id),
    groupName: row.group_name,
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    pinned: Number(row.pinned ?? 0) !== 0,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

// 中文注释：是什么：loadHistorySnapshots 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistorySnapshots 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadHistorySnapshots(conn, ids) {
  const historyIds = uniquePositiveIds(ids)
  if (!historyIds.length) return []
  const [rows] = await conn.query(
    `SELECT h.id, h.group_id, g.name AS group_name, h.source_label, h.count_requested,
       h.allow_repeat, h.output_format, h.include_index, h.result, h.result_payload,
       h.rule_snapshot, h.favorite, ${deletedAtSelect('h')},
       DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     WHERE h.id IN (${historyIds.map(
       /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
       () => '?').join(',')})
     ORDER BY h.id ASC`,
    historyIds,
  )
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.group_name,
    sourceLabel: row.source_label,
    countRequested: Number(row.count_requested ?? 0),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    includeIndex: Number(row.include_index) !== 0,
    favorite: Number(row.favorite ?? 0) !== 0,
    ruleSnapshot: parseJsonObject(row.rule_snapshot),
    resultPayload: parseJsonObject(row.result_payload),
    resultLength: `${row.result ?? ''}`.length,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
  }))
}

// 中文注释：是什么：softDeleteRows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 softDeleteRows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function softDeleteRows(conn, table, ids, actor, extraWhere = '', extraParams = []) {
  const rowIds = uniquePositiveIds(ids)
  if (!rowIds.length) return 0
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const placeholders = rowIds.map(() => '?').join(',')
  const [result] = await conn.query(
    `UPDATE ${table}
     SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?
     WHERE id IN (${placeholders}) AND deleted_at IS NULL ${extraWhere}`,
    [optionalLabel(actor), ...rowIds, ...extraParams],
  )
  return Number(result.affectedRows ?? 0)
}

// 中文注释：是什么：restoreRows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreRows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function restoreRows(conn, table, ids) {
  const rowIds = uniquePositiveIds(ids)
  if (!rowIds.length) return 0
  const [result] = await conn.query(
    `UPDATE ${table}
     SET deleted_at = NULL, deleted_by = NULL
     WHERE id IN (${rowIds.map(
       /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
       () => '?').join(',')})`,
    rowIds,
  )
  return Number(result.affectedRows ?? 0)
}

// 中文注释：是什么：loadRecycleBin 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadRecycleBin 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadRecycleBin(conn, limit = 80) {
  const safeLimit = boundedPositiveInteger(limit, 80, 200)
  const [rows] = await conn.query(
    `
    SELECT * FROM (
      SELECT 'material_group' AS target_type, g.id AS target_id, g.name AS label,
        CONCAT(COUNT(i.id), ' 条素材') AS summary, g.deleted_by,
        DATE_FORMAT(g.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
      FROM material_groups g
      LEFT JOIN material_items i ON i.group_id = g.id
      WHERE g.deleted_at IS NOT NULL
      GROUP BY g.id, g.name, g.deleted_by, g.deleted_at
      UNION ALL
      SELECT 'material_item' AS target_type, i.id AS target_id,
        COALESCE(i.title, SUBSTRING(i.value, 1, 80), '素材') AS label,
        g.name AS summary, i.deleted_by,
        DATE_FORMAT(i.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
      FROM material_items i
      LEFT JOIN material_groups g ON g.id = i.group_id
      WHERE i.deleted_at IS NOT NULL
      UNION ALL
      SELECT 'quote_group' AS target_type, g.id AS target_id, g.name AS label,
        CONCAT(COUNT(i.id), ' 条语录') AS summary, g.deleted_by,
        DATE_FORMAT(g.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
      FROM quote_groups g
      LEFT JOIN quote_items i ON i.group_id = g.id
      WHERE g.deleted_at IS NOT NULL
      GROUP BY g.id, g.name, g.deleted_by, g.deleted_at
      UNION ALL
      SELECT 'quote_item' AS target_type, q.id AS target_id, SUBSTRING(q.value, 1, 80) AS label,
        g.name AS summary, q.deleted_by,
        DATE_FORMAT(q.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
      FROM quote_items q
      LEFT JOIN quote_groups g ON g.id = q.group_id
      WHERE q.deleted_at IS NOT NULL
      UNION ALL
      SELECT 'history' AS target_type, h.id AS target_id,
        COALESCE(h.source_label, g.name, '历史记录') AS label,
        CONCAT(h.count_requested, ' 条 · ', DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s')) AS summary,
        h.deleted_by,
        DATE_FORMAT(h.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
      FROM generation_history h
      LEFT JOIN material_groups g ON g.id = h.group_id
      WHERE h.deleted_at IS NOT NULL
    ) recycle_entries
    ORDER BY deleted_at DESC
    LIMIT ${safeLimit}
    `,
  )
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    targetType: row.target_type,
    targetId: Number(row.target_id),
    label: row.label ?? '',
    summary: row.summary ?? '',
    deletedBy: row.deleted_by ?? null,
    deletedAt: row.deleted_at,
  }))
}

// 中文注释：是什么：restoreRecycleEntry 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreRecycleEntry 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function restoreRecycleEntry(conn, targetType, targetId) {
  const id = Number(targetId)
  if (!id) throw new Error('回收站条目不存在')
  if (targetType === 'material_group') return restoreRows(conn, 'material_groups', [id])
  if (targetType === 'material_item') {
    const [rows] = await conn.execute('SELECT group_id FROM material_items WHERE id = ?', [id])
    if (rows[0]?.group_id) await restoreRows(conn, 'material_groups', [Number(rows[0].group_id)])
    return restoreRows(conn, 'material_items', [id])
  }
  if (targetType === 'quote_group') return restoreRows(conn, 'quote_groups', [id])
  if (targetType === 'quote_item') {
    const [rows] = await conn.execute('SELECT group_id FROM quote_items WHERE id = ?', [id])
    if (rows[0]?.group_id) await restoreRows(conn, 'quote_groups', [Number(rows[0].group_id)])
    return restoreRows(conn, 'quote_items', [id])
  }
  if (targetType === 'history') return restoreRows(conn, 'generation_history', [id])
  throw new Error('不支持的回收站类型')
}

// 中文注释：是什么：loadOperationJournal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadOperationJournal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadOperationJournal(conn, limit = 30) {
  const safeLimit = boundedPositiveInteger(limit, 30, 100)
  const [rows] = await conn.query(
    `SELECT id, operation_key, action, target_type, actor_label, reversible, status, summary,
       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(undone_at, '%Y-%m-%d %H:%i:%s') AS undone_at
     FROM operation_journal
     ORDER BY created_at DESC, id DESC
     LIMIT ${safeLimit}`,
  )
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    operationKey: row.operation_key,
    action: row.action,
    targetType: row.target_type,
    actorLabel: row.actor_label,
    reversible: Number(row.reversible) !== 0,
    status: row.status,
    summary: row.summary,
    createdAt: row.created_at,
    undoneAt: row.undone_at,
  }))
}

// 中文注释：是什么：undoOperation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undoOperation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function undoOperation(conn, operationId, actor) {
  const [rows] = await conn.execute('SELECT * FROM operation_journal WHERE id = ? LIMIT 1', [operationId])
  const operation = rows[0]
  if (!operation) throw new Error('操作记录不存在')
  if (Number(operation.reversible) === 0) throw new Error('该操作不支持撤销')
  if (operation.status !== 'active') throw new Error('该操作已经处理过')
  const before = parseJsonObject(operation.before_json) ?? {}
  const after = parseJsonObject(operation.after_json) ?? {}

  if (operation.action === 'restore_backup') {
    if (!before.backup) throw new Error('恢复前快照缺失，无法回滚')
    const defaultGroupId = await restoreBackupData(conn, before.backup)
    await conn.execute(
      "UPDATE operation_journal SET status = 'undone', undone_at = CURRENT_TIMESTAMP WHERE id = ?",
      [operationId],
    )
    await writeOperationJournal(conn, {
      action: 'undo_restore_backup',
      targetType: 'backup',
      actorLabel: actor,
      reversible: false,
      summary: '已回滚备份恢复',
      payload: { operationId },
    })
    return { defaultGroupId, message: '已回滚备份恢复' }
  }

  await conn.beginTransaction()
  try {
    let message = '操作已撤销'
    if (['add_items', 'add_complex_items', 'commit_import_session'].includes(operation.action)) {
      const count = await softDeleteRows(conn, 'material_items', after.itemIds ?? [], actor)
      message = `已撤销新增素材 ${count} 条`
    } else if (operation.action === 'add_quotes') {
      const count = await softDeleteRows(conn, 'quote_items', after.itemIds ?? [], actor)
      message = `已撤销新增语录 ${count} 条`
    } else if (['delete_item', 'batch_delete_items', 'clear_group_items', 'rollback_import_session'].includes(operation.action)) {
      const count = await restoreRows(conn, 'material_items', before.itemIds ?? [])
      message = `已恢复素材 ${count} 条`
    } else if (operation.action === 'delete_group') {
      const count = await restoreRows(conn, 'material_groups', before.groupIds ?? [])
      message = `已恢复素材库 ${count} 个`
    } else if (operation.action === 'delete_quote_group') {
      const count = await restoreRows(conn, 'quote_groups', before.groupIds ?? [])
      message = `已恢复语录库 ${count} 个`
    } else if (operation.action === 'delete_quote') {
      const count = await restoreRows(conn, 'quote_items', before.itemIds ?? [])
      message = `已恢复语录 ${count} 条`
    } else if (['delete_history', 'clear_history'].includes(operation.action)) {
      const count = await restoreRows(conn, 'generation_history', before.historyIds ?? [])
      message = `已恢复历史 ${count} 条`
    } else {
      throw new Error('该操作暂无撤销实现')
    }
    await conn.execute(
      "UPDATE operation_journal SET status = 'undone', undone_at = CURRENT_TIMESTAMP WHERE id = ?",
      [operationId],
    )
    await writeOperationJournal(conn, {
      action: `undo_${operation.action}`,
      targetType: operation.target_type,
      actorLabel: actor,
      reversible: false,
      summary: message,
      payload: { operationId },
    })
    await conn.commit()
    return { defaultGroupId: null, message }
  } catch (error) {
    await conn.rollback()
    throw error
  }
}

// 中文注释：是什么：normalizeImportStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImportStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeImportStatus(value, fallback = 'pending') {
  const status = `${value ?? ''}`.trim()
  return [
    'pending',
    'preparing',
    'queued',
    'running',
    'paused',
    'cancelled',
    'failed',
    'completed',
    'rolled_back',
  ].includes(status) ? status : fallback
}

// 中文注释：是什么：normalizeImportItemStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImportItemStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeImportItemStatus(value, fallback = 'draft') {
  const status = `${value ?? ''}`.trim()
  return [
    'draft',
    'rendered',
    'compressed',
    'uploaded',
    'saved',
    'skipped',
    'failed',
    'rolled_back',
  ].includes(status) ? status : fallback
}

// 中文注释：是什么：normalizeImportCleanupStatuses 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImportCleanupStatuses 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeImportCleanupStatuses(value) {
  const allowed = new Set(['completed', 'cancelled', 'failed', 'rolled_back'])
  const statuses = Array.isArray(value)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? value.map((item) => `${item ?? ''}`.trim()).filter((item) => allowed.has(item))
    : []
  return statuses.length ? [...new Set(statuses)] : ['completed', 'cancelled', 'rolled_back']
}

// 中文注释：是什么：normalizeSessionKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSessionKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSessionKey(value) {
  const key = `${value ?? ''}`.trim().slice(0, 80)
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new Error('导入任务编号无效')
  return key
}

// 中文注释：是什么：normalizeImportSourceType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImportSourceType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeImportSourceType(value) {
  const sourceType = `${value ?? 'document'}`.trim().slice(0, 24)
  return sourceType || 'document'
}

// 中文注释：是什么：normalizeImportItemType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeImportItemType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeImportItemType(value) {
  const itemType = `${value ?? 'text'}`.trim().slice(0, 24)
  return itemType || 'text'
}

// 中文注释：是什么：numberOrZero 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 numberOrZero 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function numberOrZero(value) {
  const number = safeNumber(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

// 中文注释：是什么：importTextPreview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importTextPreview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importTextPreview(text) {
  return `${text ?? ''}`.trim().slice(0, IMPORT_TEXT_PREVIEW_CHARS)
}

// 中文注释：是什么：boundedPositiveInteger 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 boundedPositiveInteger 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function boundedPositiveInteger(value, fallback, max) {
  const number = safeNumber(value)
  const safeFallback = Math.min(max, Math.max(1, Math.floor(safeNumber(fallback) ?? 1)))
  if (!Number.isFinite(number)) return safeFallback
  return Math.min(max, Math.max(1, Math.floor(number)))
}

// 中文注释：是什么：importWorkerLockPid 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importWorkerLockPid 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importWorkerLockPid(lockLabel) {
  const label = `${lockLabel ?? ''}`.trim()
  const legacyMatch = /^lan-(\d+)$/.exec(label)
  if (legacyMatch) return Number(legacyMatch[1])
  const hostMatch = /^lan-(.*)-(\d+)$/.exec(label)
  if (!hostMatch || hostMatch[1] !== importQueueWorkerHost) return 0
  return Number(hostMatch[2])
}

// 中文注释：是什么：processIsRunning 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 processIsRunning 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function processIsRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

// 中文注释：是什么：isDeadLocalImportWorker 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isDeadLocalImportWorker 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isDeadLocalImportWorker(lockLabel) {
  const pid = importWorkerLockPid(lockLabel)
  return Boolean(pid && pid !== process.pid && !processIsRunning(pid))
}

// 中文注释：是什么：importSessionFromRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSessionFromRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importSessionFromRow(row) {
  return {
    id: Number(row.id),
    sessionKey: row.session_key,
    targetGroupId: row.target_group_id ? Number(row.target_group_id) : null,
    targetGroupName: row.target_group_name ?? null,
    status: row.status,
    sourceType: row.source_type,
    sourceFileName: row.source_file_name ?? '',
    sourceFileSize: Number(row.source_file_size ?? 0),
    sourceFileHash: row.source_file_hash ?? '',
    config: parseJsonObject(row.config_json),
    targetPolicy: parseJsonObject(row.target_policy_json),
    priority: Number(row.priority ?? 0),
    lockedBy: row.locked_by ?? null,
    lockedAt: row.locked_at ?? null,
    heartbeatAt: row.heartbeat_at ?? null,
    nextRetryAt: row.next_retry_at ?? null,
    retryCount: Number(row.retry_count ?? 0),
    totalCount: Number(row.total_count ?? 0),
    preparedCount: Number(row.prepared_count ?? 0),
    uploadedCount: Number(row.uploaded_count ?? 0),
    savedCount: Number(row.saved_count ?? 0),
    skippedCount: Number(row.skipped_count ?? 0),
    failedCount: Number(row.failed_count ?? 0),
    estimatedBytes: Number(row.estimated_bytes ?? 0),
    checkpoint: parseJsonObject(row.checkpoint_json),
    errorMessage: row.error_message ?? '',
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// 中文注释：是什么：importItemFromRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importItemFromRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importItemFromRow(row, options = {}) {
  const item = {
    id: Number(row.id),
    sessionId: Number(row.session_id),
    clientItemId: row.client_item_id,
    targetGroupId: row.target_group_id ? Number(row.target_group_id) : null,
    status: row.status,
    itemType: row.item_type,
    title: row.title ?? '',
    textPreview: row.text_preview ?? importTextPreview(row.text_content),
    tags: parseJsonStringArray(row.tags_json),
    sourceMeta: parseJsonObject(row.source_meta_json),
    contentHash: row.content_hash ?? '',
    perceptualHash: row.perceptual_hash ?? '',
    imageWidth: row.image_width ? Number(row.image_width) : null,
    imageHeight: row.image_height ? Number(row.image_height) : null,
    originalSize: Number(row.original_size ?? 0),
    compressedSize: Number(row.compressed_size ?? 0),
    stagingFilePath: row.staging_file_path ?? '',
    materialItemId: row.material_item_id ? Number(row.material_item_id) : null,
    errorMessage: row.error_message ?? '',
    retryCount: Number(row.retry_count ?? 0),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
  if (options.includeTextContent) {
    item.textContent = row.text_content ?? row.text_preview ?? ''
  }
  return item
}

// 中文注释：是什么：loadImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadImportSession(conn, sessionId) {
  const [rows] = await conn.execute(
    `SELECT
       s.*,
       g.name AS target_group_name,
       DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
       DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
       DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
       DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
       DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
       DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
       DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM import_sessions s
     LEFT JOIN material_groups g ON g.id = s.target_group_id
     WHERE s.id = ?
     LIMIT 1`,
    [sessionId],
  )
  if (!rows.length) throw new Error('导入任务不存在')
  return importSessionFromRow(rows[0])
}

// 中文注释：是什么：writeImportAudit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeImportAudit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function writeImportAudit(conn, sessionId, action, fromStatus, toStatus, payload = null, itemId = null) {
  await conn.execute(
    `INSERT INTO import_audit_logs
      (session_id, item_id, actor_label, action, from_status, to_status, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      sessionId,
      itemId,
      'system',
      `${action ?? 'update'}`.slice(0, 40),
      fromStatus || null,
      toStatus || null,
      jsonText(payload),
    ],
  )
}

// 中文注释：是什么：loadImportAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadImportAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadImportAssets(conn, sessionId, clientItemIds = []) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const ids = clientItemIds.map((id) => `${id}`.trim()).filter(Boolean)
  const params = [sessionId]
  const filter = ids.length ? ` AND client_item_id IN (${ids.map(
    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
    () => '?').join(',')})` : ''
  params.push(...ids)
  const [rows] = await conn.query(
    `SELECT *
     FROM import_item_assets
     WHERE session_id = ?${filter}
     ORDER BY client_item_id ASC, asset_index ASC, id ASC`,
    params,
  )
  const assetsByClientId = new Map()
  for (const row of rows) {
    const list = assetsByClientId.get(row.client_item_id) ?? []
    list.push({
      id: Number(row.id),
      fileName: row.file_name,
      mimeType: row.mime_type,
      fileSize: Number(row.file_size ?? 0),
      contentHash: row.content_hash ?? '',
      stagingFilePath: row.staging_file_path,
      thumbnailStagingFilePath: row.thumbnail_staging_file_path ?? '',
      thumbnailMimeType: row.thumbnail_mime_type ?? '',
      thumbnailSize: Number(row.thumbnail_size ?? 0),
      sortOrder: Number(row.asset_index ?? 0),
    })
    assetsByClientId.set(row.client_item_id, list)
  }
  return assetsByClientId
}

// 中文注释：是什么：stagedAssetToMaterialImage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stagedAssetToMaterialImage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function stagedAssetToMaterialImage(asset) {
  const buffer = await readFile(resolveImportStagingPath(asset.stagingFilePath))
  if (!buffer.length) throw new Error(`暂存图片为空：${asset.fileName}`)
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error(`图片超过 10MB：${asset.fileName}`)
  return {
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    buffer,
    hash: asset.contentHash || sha256(buffer),
    thumbnail: asset.thumbnailStagingFilePath
      ? {
          mimeType: asset.thumbnailMimeType,
          buffer: await readFile(resolveImportStagingPath(asset.thumbnailStagingFilePath)),
          hash: '',
        }
      : null,
  }
}

// 中文注释：是什么：parseJsonStringArray 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseJsonStringArray 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function parseJsonStringArray(value) {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      ? parsed.map((item) => `${item}`.trim().toLowerCase()).filter(Boolean)
      : []
  } catch {
    return []
  }
}

// 中文注释：是什么：normalizeGroupDisplayConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeGroupDisplayConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeGroupDisplayConfig(config = null) {
  const source = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  return {
    version: DISPLAY_CONFIG_VERSION,
    presetId: DISPLAY_PRESET_IDS.has(`${source.presetId ?? ''}`) ? `${source.presetId}` : 'default',
    defaultMode: normalizeResultDisplayMode(source.defaultMode ?? DEFAULT_GROUP_DISPLAY_CONFIG.defaultMode),
    preferReaderForLongText: source.preferReaderForLongText !== false,
    forceRawWhenLowConfidence: Boolean(source.forceRawWhenLowConfidence ?? DEFAULT_GROUP_DISPLAY_CONFIG.forceRawWhenLowConfidence),
    actionWords: normalizeStringList(source.actionWords, 80),
    resultWords: normalizeStringList(source.resultWords, 80),
    fieldLabels: normalizeStringList(source.fieldLabels, 12),
    fieldMappings: normalizeFieldMappings(source.fieldMappings),
    fieldSource: normalizeFieldSource(source.fieldSource),
    templates: normalizeDisplayTemplates(source.templates),
    reader: normalizeReaderConfig(source.reader),
    markdown: normalizeMarkdownConfig(source.markdown),
    featureFlags: normalizeDisplayFeatureFlags(source.featureFlags),
    algorithmVariant: source.algorithmVariant === 'next' ? 'next' : 'stable',
  }
}

// 中文注释：是什么：normalizeStringList 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeStringList 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeStringList(value, limit) {
  if (!Array.isArray(value)) return []
  return value
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => `${item ?? ''}`.trim())
    .filter(Boolean)
    .slice(0, limit)
}

// 中文注释：是什么：normalizeFieldMappings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldMappings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldMappings(value) {
  if (!Array.isArray(value)) return []
  const mappings = []
  for (const item of value) {
    const source = item && typeof item === 'object' && !Array.isArray(item) ? item : {}
    const index = Number(source.index)
    const label = `${source.label ?? ''}`.trim()
    if (!Number.isInteger(index) || index < 0 || index > 63 || !label) continue
    mappings.push({
      index,
      label,
      role: normalizeFieldRole(source.role),
      sourceKey: `${source.sourceKey ?? ''}`.trim().slice(0, 80) || undefined,
      visible: source.visible !== false,
      maxLines: normalizeFieldMaxLines(source.maxLines),
    })
    if (mappings.length >= 24) break
  }
  return mappings
}

// 中文注释：是什么：normalizeFieldSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldSource(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    type: ['separator', 'line', 'regex', 'json'].includes(source.type) ? source.type : 'auto',
    separator: ['tab', 'space', 'comma', 'pipe', 'custom'].includes(source.separator) ? source.separator : 'auto',
    customSeparator: `${source.customSeparator ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 12),
    pattern: `${source.pattern ?? ''}`.trim().slice(0, 400),
  }
}

// 中文注释：是什么：normalizeFieldMaxLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldMaxLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldMaxLines(value) {
  const lines = safeNumber(value)
  return Number.isInteger(lines) && lines > 0 && lines <= 12 ? lines : undefined
}

// 中文注释：是什么：normalizeFieldRole 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldRole 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldRole(value) {
  return ['id', 'title', 'module', 'action', 'object', 'result', 'note'].includes(value) ? value : undefined
}

// 中文注释：是什么：normalizeDisplayTemplates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDisplayTemplates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeDisplayTemplates(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    title: normalizeTemplateValue(source.title),
    summary: normalizeTemplateValue(source.summary),
    copy: normalizeTemplateValue(source.copy),
  }
}

// 中文注释：是什么：normalizeTemplateValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeTemplateValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeTemplateValue(value) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim()
  return text.length > 240 ? text.slice(0, 240) : text
}

// 中文注释：是什么：normalizeReaderConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeReaderConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeReaderConfig(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    fontScale: ['small', 'standard', 'large'].includes(source.fontScale) ? source.fontScale : 'standard',
    lineHeight: ['compact', 'standard', 'relaxed'].includes(source.lineHeight) ? source.lineHeight : 'standard',
    highlightKeywords: normalizeStringList(source.highlightKeywords, 24),
    showOutline: Boolean(source.showOutline),
  }
}

// 中文注释：是什么：normalizeMarkdownConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMarkdownConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMarkdownConfig(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const maxRenderChars = Math.floor(safeNumber(source.maxRenderChars) ?? DEFAULT_MARKDOWN_RENDER_CHARS)
  return {
    enabled: source.enabled !== false,
    autoDetect: source.autoDetect !== false,
    renderMermaid: source.renderMermaid !== false,
    maxRenderChars: Math.max(1000, Math.min(100000, maxRenderChars)),
  }
}

// 中文注释：是什么：normalizeDisplayFeatureFlags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDisplayFeatureFlags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeDisplayFeatureFlags(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    diagnostics: Boolean(source.diagnostics),
    visualScoring: source.visualScoring !== false,
    worker: source.worker !== false,
    safeRenderer: source.safeRenderer !== false,
  }
}

// 中文注释：是什么：extractTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 extractTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function extractTags(...parts) {
  const tags = new Set()
  const pattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
  for (const part of parts) {
    const text = `${part ?? ''}`
    let match = pattern.exec(text)
    while (match) {
      tags.add(match[2].toLowerCase())
      match = pattern.exec(text)
    }
    pattern.lastIndex = 0
  }
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...tags].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

// 中文注释：是什么：normalizeTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeTags(tags, ...fallbackParts) {
  const values = Array.isArray(tags)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? tags.map((tag) => `${tag}`.trim().toLowerCase()).filter(Boolean)
    : []
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return values.length ? [...new Set(values)].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN')) : extractTags(...fallbackParts)
}

// 中文注释：是什么：tagsJsonFromBackup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tagsJsonFromBackup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function tagsJsonFromBackup(tags, ...fallbackParts) {
  return JSON.stringify(normalizeTags(tags, ...fallbackParts))
}

// 中文注释：是什么：mergedTagsJson 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergedTagsJson 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mergedTagsJson(tags, ...fallbackParts) {
  return JSON.stringify(normalizeTags([...normalizeTags(tags), ...extractTags(...fallbackParts)]))
}

// 中文注释：是什么：importSourceTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSourceTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importSourceTags(sourceMeta) {
  const tags = ['导入']
  const sourceLabel = `${sourceMeta?.sourceLabel ?? ''}`.toLowerCase()
  if (sourceLabel.endsWith('.pdf')) tags.push('来源_pdf')
  if (sourceLabel.endsWith('.md') || sourceLabel.endsWith('.markdown')) tags.push('来源_md')
  const pageNumber = Number(sourceMeta?.pageNumber)
  if (Number.isFinite(pageNumber) && pageNumber > 0) tags.push(`第${pageNumber}页`)
  const ocr = sourceMeta?.ocr && typeof sourceMeta.ocr === 'object' ? sourceMeta.ocr : null
  if (ocr) {
    tags.push('来源_ocr')
    const status = `${ocr.status ?? ''}`
    if (status === 'failed') tags.push('OCR失败')
    if (status === 'unsupported') tags.push('OCR不可用')
    if (ocr.needsReview) tags.push('OCR待校对')
    if (ocr.reviewed) tags.push('OCR人工确认')
    const confidence = Number(ocr.confidence)
    if (Number.isFinite(confidence)) tags.push(`OCR置信度${Math.round(Math.max(0, Math.min(1, confidence)) * 100)}`)
  }
  return tags
}

// 中文注释：是什么：createFormalTagSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createFormalTagSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createFormalTagSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS tags (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(64) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_tags_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS item_tags (
      target_type VARCHAR(20) NOT NULL,
      item_id BIGINT UNSIGNED NOT NULL,
      tag_id BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (target_type, item_id, tag_id),
      KEY idx_item_tags_tag_id (tag_id),
      KEY idx_item_tags_target (target_type, item_id),
      CONSTRAINT fk_item_tags_tag
        FOREIGN KEY (tag_id)
        REFERENCES tags(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：是什么：tagId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tagId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function tagId(conn, tag) {
  await conn.execute('INSERT IGNORE INTO tags (name) VALUES (?)', [tag])
  const [rows] = await conn.execute('SELECT id FROM tags WHERE name = ? LIMIT 1', [tag])
  return Number(rows[0]?.id)
}

// 中文注释：是什么：syncItemTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncItemTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function syncItemTags(conn, targetType, itemId, tags) {
  const normalized = normalizeTags(tags)
  await conn.execute('DELETE FROM item_tags WHERE target_type = ? AND item_id = ?', [
    targetType,
    itemId,
  ])
  for (const tag of normalized) {
    const id = await tagId(conn, tag)
    if (!id) continue
    await conn.execute(
      'INSERT IGNORE INTO item_tags (target_type, item_id, tag_id) VALUES (?, ?, ?)',
      [targetType, itemId, id],
    )
  }
}

// 中文注释：是什么：syncMaterialGroupTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncMaterialGroupTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function syncMaterialGroupTags(conn, groupId) {
  await conn.execute(
    `DELETE FROM item_tags
     WHERE target_type = 'material'
       AND item_id IN (SELECT id FROM material_items WHERE group_id = ?)`,
    [groupId],
  )
  const [rows] = await conn.execute(
    'SELECT id, title, value, tags_json FROM material_items WHERE group_id = ? AND deleted_at IS NULL',
    [groupId],
  )
  for (const row of rows) {
    await syncItemTags(
      conn,
      'material',
      Number(row.id),
      normalizeTags(parseJsonStringArray(row.tags_json), row.title, row.value),
    )
  }
}

// 中文注释：是什么：syncQuoteGroupTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncQuoteGroupTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function syncQuoteGroupTags(conn, groupId) {
  await conn.execute(
    `DELETE FROM item_tags
     WHERE target_type = 'quote'
       AND item_id IN (SELECT id FROM quote_items WHERE group_id = ?)`,
    [groupId],
  )
  const [rows] = await conn.execute(
    'SELECT id, value, tags_json FROM quote_items WHERE group_id = ? AND deleted_at IS NULL',
    [groupId],
  )
  for (const row of rows) {
    await syncItemTags(
      conn,
      'quote',
      Number(row.id),
      normalizeTags(parseJsonStringArray(row.tags_json), row.value),
    )
  }
}

// 中文注释：是什么：rebuildTagIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rebuildTagIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function rebuildTagIndex(conn) {
  await conn.query('DELETE FROM item_tags')
  const [materialRows] = await conn.query(`
    SELECT DISTINCT i.group_id
    FROM material_items i
    INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
    WHERE i.deleted_at IS NULL
  `)
  for (const row of materialRows) {
    await syncMaterialGroupTags(conn, Number(row.group_id))
  }
  const [quoteRows] = await conn.query(`
    SELECT DISTINCT q.group_id
    FROM quote_items q
    INNER JOIN quote_groups g ON g.id = q.group_id AND g.deleted_at IS NULL
    WHERE q.deleted_at IS NULL
  `)
  for (const row of quoteRows) {
    await syncQuoteGroupTags(conn, Number(row.group_id))
  }
}

// 中文注释：是什么：loadTagStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadTagStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadTagStats(conn) {
  const [rows] = await conn.query(`
    SELECT
      t.name,
      SUM(CASE WHEN it.target_type = 'material' AND mi.id IS NOT NULL THEN 1 ELSE 0 END) AS material_count,
      SUM(CASE WHEN it.target_type = 'quote' AND qi.id IS NOT NULL THEN 1 ELSE 0 END) AS quote_count
    FROM tags t
    LEFT JOIN item_tags it ON it.tag_id = t.id
    LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
    LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
    LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
    LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
    WHERE (it.target_type = 'material' AND mg.id IS NOT NULL)
       OR (it.target_type = 'quote' AND qg.id IS NOT NULL)
    GROUP BY t.id, t.name
    HAVING material_count > 0 OR quote_count > 0
    ORDER BY material_count + quote_count DESC, t.name ASC
    LIMIT 200
  `)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    name: row.name,
    materialCount: Number(row.material_count ?? 0),
    quoteCount: Number(row.quote_count ?? 0),
  }))
}

// 中文注释：是什么：optionalTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 optionalTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function optionalTitle(value) {
  const title = `${value ?? ''}`.trim().slice(0, 200)
  return title || null
}

// 中文注释：是什么：remapRuleSnapshotGroupIds 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remapRuleSnapshotGroupIds 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function remapRuleSnapshotGroupIds(ruleSnapshot, groupIdByBackupKey) {
  if (!ruleSnapshot || typeof ruleSnapshot !== 'object' || Array.isArray(ruleSnapshot)) return null
  // 中文注释：是什么：remapGroupId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remapGroupId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const remapGroupId = (id) => groupIdByBackupKey.get(`group-${Number(id)}`) ?? null
  const next = { ...ruleSnapshot }

  if (next.groupId !== null && next.groupId !== undefined) {
    next.groupId = remapGroupId(next.groupId)
  }

  if (Array.isArray(next.activeMixedGroupIds)) {
    next.activeMixedGroupIds = next.activeMixedGroupIds
      .map(remapGroupId)
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((id) => Number.isFinite(id) && id > 0)
  }

  if (next.groupRatios && typeof next.groupRatios === 'object' && !Array.isArray(next.groupRatios)) {
    const remappedRatios = {}
    for (const [oldId, ratio] of Object.entries(next.groupRatios)) {
      const newId = remapGroupId(oldId)
      if (newId) remappedRatios[newId] = normalizedWeight(ratio)
    }
    next.groupRatios = remappedRatios
  }

  return next
}

// 中文注释：是什么：sha256 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sha256 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

// 中文注释：是什么：normalizeClientRequestId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeClientRequestId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeClientRequestId(value) {
  const requestId = `${value ?? ''}`.trim()
  if (!requestId) return ''
  if (!/^[A-Za-z0-9._:-]{8,80}$/.test(requestId)) {
    throw new Error('保存请求编号不正确')
  }
  return requestId
}

// 中文注释：是什么：imageExtension 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 imageExtension 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function imageExtension(mimeType) {
  if (mimeType === 'image/jpeg') return '.jpg'
  if (mimeType === 'image/png') return '.png'
  if (mimeType === 'image/webp') return '.webp'
  if (mimeType === 'image/gif') return '.gif'
  return '.img'
}

// 中文注释：是什么：sniffImageMimeType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sniffImageMimeType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function sniffImageMimeType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp'
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif'
  }
  return null
}

// 中文注释：是什么：assertImageMimeMatches 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertImageMimeMatches 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertImageMimeMatches(buffer, mimeType, fileName) {
  if (sniffImageMimeType(buffer) !== mimeType) {
    throw new Error(`图片内容与格式不一致：${fileName}`)
  }
}

// 中文注释：是什么：decodeImageBase64 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 decodeImageBase64 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function decodeImageBase64(dataBase64, fileName, mimeType, maxBytes) {
  const rawBase64 = `${dataBase64 ?? ''}`.replace(/^data:[^;]+;base64,/, '')
  const buffer = Buffer.from(rawBase64, 'base64')
  if (!buffer.length) throw new Error(`图片内容为空：${fileName}`)
  if (buffer.length > maxBytes) throw new Error(`图片超过 ${Math.round(maxBytes / 1024 / 1024)}MB：${fileName}`)
  assertImageMimeMatches(buffer, mimeType, fileName)
  return buffer
}

// 中文注释：是什么：decodeImageUpload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 decodeImageUpload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function decodeImageUpload(image) {
  const fileName = `${image?.fileName ?? 'image'}`.trim().slice(0, 255) || 'image'
  const mimeType = `${image?.mimeType ?? ''}`.trim().toLowerCase()
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new Error(`不支持的图片格式：${fileName}`)
  }

  const buffer = decodeImageBase64(image?.dataBase64, fileName, mimeType, MAX_IMAGE_BYTES)
  const thumbnailMimeType = `${image?.thumbnailMimeType ?? ''}`.trim().toLowerCase()
  let thumbnail = null
  if (image?.thumbnailDataBase64 && ALLOWED_IMAGE_MIME_TYPES.has(thumbnailMimeType)) {
    const thumbnailBuffer = decodeImageBase64(
      image.thumbnailDataBase64,
      `${fileName} 缩略图`,
      thumbnailMimeType,
      MAX_THUMBNAIL_BYTES,
    )
    if (thumbnailBuffer.length < buffer.length) {
      thumbnail = {
        mimeType: thumbnailMimeType,
        buffer: thumbnailBuffer,
        hash: sha256(thumbnailBuffer),
      }
    }
  }

  return {
    fileName,
    mimeType,
    buffer,
    hash: sha256(buffer),
    thumbnail,
  }
}

// 中文注释：是什么：decodeBackupImage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 decodeBackupImage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function decodeBackupImage(asset, dataBase64) {
  const image = decodeImageUpload({
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    dataBase64,
  })
  const expectedHash = `${asset.contentHash ?? ''}`.trim().toLowerCase()
  if (expectedHash && image.hash !== expectedHash) {
    throw new Error(`备份图片哈希校验失败：${image.fileName}`)
  }
  const expectedSize = Number(asset.fileSize)
  if (Number.isFinite(expectedSize) && expectedSize > 0 && image.buffer.length !== expectedSize) {
    throw new Error(`备份图片大小校验失败：${image.fileName}`)
  }
  return image
}

// 中文注释：是什么：materialItemType 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialItemType 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialItemType(text, imageCount) {
  if (imageCount && text) return 'mixed'
  if (imageCount > 1) return 'gallery'
  if (imageCount === 1) return 'image'
  return 'text'
}

// 中文注释：是什么：materialValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialValue(text, images) {
  if (text) return text
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return images.map((image) => image.fileName).join('\n')
}

// 中文注释：是什么：materialTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialTitle(title, text, images) {
  const explicitTitle = optionalTitle(title)
  if (explicitTitle) return explicitTitle
  const firstLine = text
    .split(/\r\n|\r|\n/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((line) => line.trim())
    .find(Boolean)
  if (firstLine) return firstLine.slice(0, 80)
  if (images.length === 1) return images[0].fileName
  if (images.length > 1) return `图片组 ${images.length} 张`
  return null
}

// 中文注释：是什么：saveMaterialAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveMaterialAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function saveMaterialAsset(itemId, image, sortOrder) {
  const date = new Date()
  // 中文注释：是什么：pad 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pad 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const pad = (value) => value.toString().padStart(2, '0')
  const dateFolder = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const fileName = `${image.hash.slice(0, 24)}-${randomBytes(4).toString('hex')}${imageExtension(
    image.mimeType,
  )}`
  const thumbnailFileName = image.thumbnail
    ? `${image.hash.slice(0, 24)}-${randomBytes(4).toString('hex')}-thumb${imageExtension(
        image.thumbnail.mimeType,
      )}`
    : ''
  const relativePath = path.posix.join('uploads', 'materials', dateFolder, fileName)
  const thumbnailPath = thumbnailFileName
    ? path.posix.join('uploads', 'materials', dateFolder, thumbnailFileName)
    : null
  const absoluteDir = path.join(materialUploadDir, dateFolder)
  const absolutePath = path.join(absoluteDir, fileName)
  await mkdir(absoluteDir, { recursive: true })
  await writeFile(absolutePath, image.buffer)
  if (image.thumbnail && thumbnailFileName) {
    await writeFile(path.join(absoluteDir, thumbnailFileName), image.thumbnail.buffer)
  }
  return {
    itemId,
    assetType: 'image',
    fileName: image.fileName,
    filePath: relativePath,
    mimeType: image.mimeType,
    fileSize: image.buffer.length,
    contentHash: image.hash,
    thumbnailPath,
    thumbnailMimeType: image.thumbnail?.mimeType ?? null,
    thumbnailSize: image.thumbnail?.buffer.length ?? 0,
    sortOrder,
  }
}

// 中文注释：是什么：saveBackgroundAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveBackgroundAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function saveBackgroundAsset(image) {
  const date = new Date()
  // 中文注释：是什么：pad 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pad 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const pad = (value) => value.toString().padStart(2, '0')
  const dateFolder = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const fileName = `${image.hash.slice(0, 24)}-${randomBytes(4).toString('hex')}${imageExtension(
    image.mimeType,
  )}`
  const thumbnailFileName = image.thumbnail
    ? `${image.hash.slice(0, 24)}-${randomBytes(4).toString('hex')}-thumb${imageExtension(
        image.thumbnail.mimeType,
      )}`
    : ''
  const relativePath = path.posix.join('uploads', 'backgrounds', dateFolder, fileName)
  const thumbnailPath = thumbnailFileName
    ? path.posix.join('uploads', 'backgrounds', dateFolder, thumbnailFileName)
    : null
  const absoluteDir = path.join(backgroundUploadDir, dateFolder)
  await mkdir(absoluteDir, { recursive: true })
  await writeFile(path.join(absoluteDir, fileName), image.buffer)
  if (image.thumbnail && thumbnailFileName) {
    await writeFile(path.join(absoluteDir, thumbnailFileName), image.thumbnail.buffer)
  }
  return {
    fileName: image.fileName,
    filePath: relativePath,
    mimeType: image.mimeType,
    fileSize: image.buffer.length,
    contentHash: image.hash,
    thumbnailPath,
    thumbnailMimeType: image.thumbnail?.mimeType ?? null,
    thumbnailSize: image.thumbnail?.buffer.length ?? 0,
  }
}

// 中文注释：是什么：materialAssetInsertValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialAssetInsertValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialAssetInsertValues(asset) {
  return [
    asset.itemId,
    asset.assetType,
    asset.fileName,
    asset.filePath,
    asset.mimeType,
    asset.fileSize,
    asset.contentHash,
    jsonText(asset.sourceMeta),
    asset.thumbnailPath,
    asset.thumbnailMimeType,
    asset.thumbnailSize,
    asset.sortOrder,
  ]
}

// 中文注释：是什么：insertMaterialAssetsFromImages 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 insertMaterialAssetsFromImages 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function insertMaterialAssetsFromImages(conn, itemId, images, sourceMeta) {
  const assets = []
  const writtenPaths = []
  for (const [index, image] of images.entries()) {
    const asset = withAssetSourceMeta(await saveMaterialAsset(itemId, image, index), sourceMeta, index)
    writtenPaths.push(...assetStoredPaths(asset))
    assets.push(asset)
  }
  if (!assets.length) return { assets, writtenPaths }
  try {
    await conn.query(
      `INSERT INTO material_assets
        (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
         source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
       VALUES ?`,
      [assets.map(materialAssetInsertValues)],
    )
  } catch (error) {
    await removeMaterialFiles(writtenPaths)
    throw error
  }
  return { assets, writtenPaths }
}

// Repair interrupted imports that created material rows before asset rows were committed.
// 中文注释：是什么：restoreMissingImportMaterialAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreMissingImportMaterialAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function restoreMissingImportMaterialAssets(conn, limit = 50) {
  const [rows] = await conn.query(
    `SELECT
       mi.id AS material_item_id,
       mi.import_session_id,
       mi.client_request_index,
       mi.value AS material_value,
       mi.tags_json AS material_tags_json,
       mi.source_meta_json AS material_source_meta_json,
       ii.id AS import_item_id,
       ii.client_item_id,
       ii.status AS import_item_status,
       ii.staging_file_path AS import_staging_file_path,
       ii.original_size AS import_original_size,
       ii.compressed_size AS import_compressed_size,
       ii.content_hash AS import_content_hash,
       ii.tags_json AS import_tags_json,
       ii.source_meta_json AS import_source_meta_json
     FROM material_items mi
     INNER JOIN import_sessions s ON s.id = mi.import_session_id
     INNER JOIN import_items ii
       ON ii.session_id = mi.import_session_id
      AND ii.sort_order = mi.client_request_index
     WHERE mi.deleted_at IS NULL
       AND mi.item_type IN ('image', 'gallery', 'mixed')
       AND mi.import_session_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM material_assets ma WHERE ma.item_id = mi.id)
       AND (
         ii.staging_file_path IS NOT NULL
         OR EXISTS (
         SELECT 1
         FROM import_item_assets ia
         WHERE ia.session_id = ii.session_id
           AND ia.client_item_id = ii.client_item_id
         )
       )
     ORDER BY mi.id ASC
     LIMIT ${Math.max(1, Math.min(200, Number(limit) || 50))}`,
  )
  const repaired = []
  for (const row of rows) {
    const materialItemId = Number(row.material_item_id)
    const sessionId = Number(row.import_session_id)
    const clientItemId = row.client_item_id
    const assetsByClientId = await loadImportAssets(conn, sessionId, [clientItemId])
    const stagedAssets = assetsByClientId.get(clientItemId) ?? []
    if (!stagedAssets.length && row.import_staging_file_path) {
      const fallbackFileName =
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        `${row.material_value ?? ''}`.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ||
        path.basename(row.import_staging_file_path)
      stagedAssets.push({
        fileName: fallbackFileName,
        mimeType: mimeTypes.get(path.extname(row.import_staging_file_path).toLowerCase()) ?? 'image/webp',
        fileSize: Number(row.import_compressed_size || row.import_original_size || 0),
        contentHash: row.import_content_hash ?? '',
        stagingFilePath: row.import_staging_file_path,
        thumbnailStagingFilePath: '',
        thumbnailMimeType: '',
        thumbnailSize: 0,
        sortOrder: 0,
      })
    }
    if (!stagedAssets.length) continue
    const images = []
    for (const asset of stagedAssets) {
      images.push(await stagedAssetToMaterialImage(asset))
    }
    const sourceMeta =
      parseJsonObject(row.material_source_meta_json) ??
      parseJsonObject(row.import_source_meta_json) ??
      {}
    const { assets } = await insertMaterialAssetsFromImages(conn, materialItemId, images, sourceMeta)
    const tags = parseJsonStringArray(row.material_tags_json).length
      ? parseJsonStringArray(row.material_tags_json)
      : parseJsonStringArray(row.import_tags_json)
    await syncItemTags(conn, 'material', materialItemId, tags)
    await conn.execute(
      `UPDATE import_items
       SET status = 'saved',
           material_item_id = ?,
           error_message = NULL
       WHERE id = ?`,
      [materialItemId, Number(row.import_item_id)],
    )
    repaired.push({ sessionId, clientItemId, materialItemId, assetCount: assets.length })
  }
  if (!repaired.length) return repaired
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const sessionIds = [...new Set(repaired.map((item) => item.sessionId))]
  for (const sessionId of sessionIds) {
    const [countRows] = await conn.execute(
      `SELECT
         SUM(status = 'saved') AS saved_count,
         SUM(status = 'skipped') AS skipped_count,
         SUM(status = 'failed') AS failed_count,
         SUM(status NOT IN ('saved', 'skipped', 'rolled_back')) AS remaining_count
       FROM import_items
       WHERE session_id = ?`,
      [sessionId],
    )
    const savedCount = Number(countRows[0]?.saved_count ?? 0)
    const skippedCount = Number(countRows[0]?.skipped_count ?? 0)
    const failedCount = Number(countRows[0]?.failed_count ?? 0)
    const remainingCount = Number(countRows[0]?.remaining_count ?? 0)
    const status = remainingCount === 0 && failedCount === 0 ? 'completed' : failedCount ? 'failed' : 'running'
    await conn.execute(
      `UPDATE import_sessions
       SET status = ?,
           saved_count = ?,
           skipped_count = ?,
           failed_count = ?,
           checkpoint_json = ?,
           error_message = CASE WHEN ? = 0 THEN NULL ELSE error_message END,
           completed_at = CASE WHEN ? IN ('completed', 'failed') THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE completed_at END
       WHERE id = ?`,
      [
        status,
        savedCount,
        skippedCount,
        failedCount,
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        jsonText({ savedCount, skippedCount, failedCount, remainingCount, repairedAssetCount: repaired.filter((item) => item.sessionId === sessionId).length }),
        failedCount,
        status,
        sessionId,
      ],
    )
    await writeImportAudit(conn, sessionId, 'repair_assets', null, status, {
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      repaired: repaired.filter((item) => item.sessionId === sessionId),
    })
  }
  return repaired
}

// 中文注释：是什么：repairMissingImportMaterialAssetsOnce 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 repairMissingImportMaterialAssetsOnce 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function repairMissingImportMaterialAssetsOnce() {
  if (importAssetRepairRunning) return
  importAssetRepairRunning = true
  try {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await withConfiguredConn(async (conn) => {
      const repaired = await restoreMissingImportMaterialAssets(conn)
      if (repaired.length) {
        console.log(`[import-repair] restored ${repaired.reduce(
          /* 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          (sum, item) => sum + item.assetCount, 0)} asset(s) for ${repaired.length} material item(s)`)
      }
    })
  } catch (error) {
    console.error(`[import-repair] ${errorMessage(error)}`)
  } finally {
    importAssetRepairRunning = false
  }
}

// 中文注释：是什么：historyAssetInsertValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyAssetInsertValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyAssetInsertValues(historyId, sourceItemId, asset) {
  return [
    historyId,
    sourceItemId,
    asset.fileName ?? asset.file_name,
    asset.filePath ?? asset.file_path,
    asset.mimeType ?? asset.mime_type,
    Number(asset.fileSize ?? asset.file_size ?? 0),
    asset.thumbnailPath ?? asset.thumbnail_path ?? null,
    asset.thumbnailMimeType ?? asset.thumbnail_mime_type ?? null,
    Number(asset.thumbnailSize ?? asset.thumbnail_size ?? 0),
    Number(asset.sortOrder ?? asset.sort_order ?? 0),
  ]
}

// 中文注释：是什么：materialTitleFromNames 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialTitleFromNames 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function materialTitleFromNames(title, text, imageNames) {
  const explicitTitle = optionalTitle(title)
  if (explicitTitle) return explicitTitle
  const firstLine = text
    .split(/\r\n|\r|\n/)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((line) => line.trim())
    .find(Boolean)
  if (firstLine) return firstLine.slice(0, 80)
  if (imageNames.length === 1) return imageNames[0].slice(0, 200)
  if (imageNames.length > 1) return `图片组 ${imageNames.length} 张`
  return null
}

// 中文注释：是什么：resolveMaterialAssetPath 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveMaterialAssetPath 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function resolveMaterialAssetPath(filePath) {
  const base = path.resolve(dataDir)
  const resolved = path.resolve(base, filePath)
  if (!isPathInside(base, resolved)) {
    throw new Error('素材图片路径无效')
  }
  return resolved
}

// 中文注释：是什么：materialAssetDataUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialAssetDataUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function materialAssetDataUrl(filePath, mimeType) {
  const cacheKey = `${mimeType}:${filePath}`
  const cached = assetDataUrlCache.get(cacheKey)
  if (cached !== undefined) {
    assetDataUrlCache.delete(cacheKey)
    assetDataUrlCache.set(cacheKey, cached)
    return cached
  }

  try {
    const content = await readFile(resolveMaterialAssetPath(filePath))
    const dataUrl = `data:${mimeType};base64,${content.toString('base64')}`
    assetDataUrlCache.set(cacheKey, dataUrl)
    while (assetDataUrlCache.size > ASSET_DATA_URL_CACHE_LIMIT) {
      assetDataUrlCache.delete(assetDataUrlCache.keys().next().value)
    }
    return dataUrl
  } catch {
    assetDataUrlCache.set(cacheKey, null)
    while (assetDataUrlCache.size > ASSET_DATA_URL_CACHE_LIMIT) {
      assetDataUrlCache.delete(assetDataUrlCache.keys().next().value)
    }
    return null
  }
}

// 中文注释：是什么：assetMediaVersion 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assetMediaVersion 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assetMediaVersion(row, variant) {
  if (variant === 'thumbnail' && row.thumbnail_path) {
    return `${row.thumbnail_size ?? 0}`
  }
  return `${row.content_hash ?? row.file_size ?? 0}`
}

// 中文注释：是什么：assetMediaPath 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assetMediaPath 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assetMediaPath(scope, row, variant) {
  const version = encodeURIComponent(assetMediaVersion(row, variant))
  return `/api/media/${scope}/${Number(row.id)}/${variant}?v=${version}`
}

// 中文注释：是什么：mediaMissingCacheKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mediaMissingCacheKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mediaMissingCacheKey(scope, id, variant) {
  return `${scope}:${Number(id)}:${variant}`
}

// 中文注释：是什么：hasCachedMissingMedia 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hasCachedMissingMedia 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hasCachedMissingMedia(cacheKey) {
  const expiresAt = missingMediaCache.get(cacheKey)
  if (!expiresAt) return false
  if (expiresAt > Date.now()) return true
  missingMediaCache.delete(cacheKey)
  return false
}

// 中文注释：是什么：rememberMissingMedia 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rememberMissingMedia 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function rememberMissingMedia(cacheKey) {
  missingMediaCache.set(cacheKey, Date.now() + MEDIA_MISSING_CACHE_SECONDS * 1000)
  while (missingMediaCache.size > MEDIA_MISSING_CACHE_LIMIT) {
    missingMediaCache.delete(missingMediaCache.keys().next().value)
  }
}

// 中文注释：是什么：clearMediaRuntimeCaches 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearMediaRuntimeCaches 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clearMediaRuntimeCaches(scope = '') {
  const prefix = scope ? `${scope}:` : ''
  for (const key of mediaAssetRowCache.keys()) {
    if (!prefix || key.startsWith(prefix)) mediaAssetRowCache.delete(key)
  }
  for (const key of missingMediaCache.keys()) {
    if (!prefix || key.startsWith(prefix)) missingMediaCache.delete(key)
  }
  // Data URL cache is path keyed, so a scoped mutation still has to drop it globally.
  assetDataUrlCache.clear()
  if (!scope || scope === 'background') backgroundSummaryCache = null
}

// 中文注释：是什么：mediaAssetFromRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mediaAssetFromRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mediaAssetFromRow(row, scope) {
  const thumbnailVariant = row.thumbnail_path ? 'thumbnail' : 'original'
  return {
    id: Number(row.id),
    itemId: Number(row.item_id ?? row.source_item_id),
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size),
    sortOrder: Number(row.sort_order),
    sourceMeta: parseJsonObject(row.source_meta_json),
    dataUrl: null,
    url: assetMediaPath(scope, row, 'original'),
    thumbnailUrl: assetMediaPath(scope, row, thumbnailVariant),
  }
}

// 中文注释：是什么：normalizeBackgroundMotionPreset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeBackgroundMotionPreset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeBackgroundMotionPreset(value) {
  return ['still', 'slow', 'soft'].includes(value) ? value : 'soft'
}

// 中文注释：是什么：normalizeBackgroundPalette 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeBackgroundPalette 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeBackgroundPalette(value) {
  const source = typeof value === 'string' ? parseJsonObject(value) : value
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
  // 中文注释：是什么：color 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 color 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const color = (key) => {
    const text = `${source[key] ?? ''}`.trim()
    if (!text || text.length > 96) return ''
    return /^[a-z0-9#(),.%\s/-]+$/i.test(text) ? text : ''
  }
  const palette = {
    primary: color('primary'),
    secondary: color('secondary'),
    accent: color('accent'),
    primarySoft: color('primarySoft'),
    secondarySoft: color('secondarySoft'),
    accentSoft: color('accentSoft'),
    surface: color('surface'),
    ink: color('ink'),
  }
  return Object.values(palette).every(Boolean) ? palette : null
}

// 中文注释：是什么：backgroundAssetFromRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundAssetFromRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backgroundAssetFromRow(row) {
  const thumbnailVariant = row.thumbnail_path ? 'thumbnail' : 'original'
  return {
    id: Number(row.id),
    title: row.title ?? '',
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size ?? 0),
    contentHash: row.content_hash ?? '',
    palette: normalizeBackgroundPalette(row.palette_json),
    tags: parseJsonStringArray(row.tags_json),
    weight: Number(row.weight ?? 1),
    enabled: Number(row.enabled) !== 0,
    motionPreset: normalizeBackgroundMotionPreset(row.motion_preset),
    url: assetMediaPath('background', row, 'original'),
    thumbnailUrl: assetMediaPath('background', row, thumbnailVariant),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  }
}

// 中文注释：是什么：normalizeBackgroundQuery 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeBackgroundQuery 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeBackgroundQuery(payload = {}) {
  return {
    searchTerm: `${payload.searchTerm ?? ''}`.trim().toLowerCase().slice(0, 120),
    statusFilter: ['enabled', 'disabled'].includes(payload.statusFilter) ? payload.statusFilter : 'all',
    motionFilter: ['still', 'slow', 'soft'].includes(payload.motionFilter) ? payload.motionFilter : 'all',
    sortMode: ['created_desc', 'weight_desc', 'weight_asc', 'title_asc'].includes(payload.sortMode)
      ? payload.sortMode
      : 'updated_desc',
    limit: pageLimit(payload.limit, DEFAULT_BACKGROUND_PAGE_SIZE, MAX_BACKGROUND_PAGE_SIZE),
    offset: pageOffset(payload.offset),
  }
}

// 中文注释：是什么：backgroundWhereClause 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundWhereClause 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backgroundWhereClause(filters = {}) {
  const query = normalizeBackgroundQuery(filters)
  const conditions = []
  const params = []

  if (query.statusFilter === 'enabled') conditions.push('enabled = 1')
  if (query.statusFilter === 'disabled') conditions.push('enabled = 0')
  if (query.motionFilter !== 'all') {
    conditions.push('motion_preset = ?')
    params.push(query.motionFilter)
  }
  if (query.searchTerm) {
    const keyword = historyLikePattern(query.searchTerm)
    conditions.push(`(
      LOWER(COALESCE(title, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(file_name) LIKE ? ESCAPE '\\\\'
      OR LOWER(mime_type) LIKE ? ESCAPE '\\\\'
      OR LOWER(COALESCE(content_hash, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(COALESCE(tags_json, '')) LIKE ? ESCAPE '\\\\'
    )`)
    params.push(keyword, keyword, keyword, keyword, keyword)
  }

  return {
    sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
    limit: query.limit,
    offset: query.offset,
    sortMode: query.sortMode,
  }
}

// 中文注释：是什么：backgroundOrderBy 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundOrderBy 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backgroundOrderBy(sortMode) {
  if (sortMode === 'created_desc') return 'created_at DESC, id DESC'
  if (sortMode === 'weight_desc') return 'weight DESC, updated_at DESC, id DESC'
  if (sortMode === 'weight_asc') return 'weight ASC, updated_at DESC, id DESC'
  if (sortMode === 'title_asc') return "COALESCE(NULLIF(title, ''), file_name) ASC, id ASC"
  return 'updated_at DESC, id DESC'
}

// 中文注释：是什么：backgroundAssetSummary 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundAssetSummary 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function backgroundAssetSummary(conn) {
  if (backgroundSummaryCache) return backgroundSummaryCache
  const [rows] = await conn.query(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN enabled = 1 AND weight > 0 THEN 1 ELSE 0 END), 0) AS enabled_count,
      COALESCE(SUM(CASE WHEN enabled = 0 THEN 1 ELSE 0 END), 0) AS disabled_count,
      COALESCE(SUM(CASE WHEN enabled = 1 AND weight > 0 THEN weight ELSE 0 END), 0) AS total_weight
    FROM background_assets
  `)
  const row = rows[0] ?? {}
  backgroundSummaryCache = {
    total: Number(row.total ?? 0),
    enabledCount: Number(row.enabled_count ?? 0),
    disabledCount: Number(row.disabled_count ?? 0),
    totalWeight: Number(row.total_weight ?? 0),
  }
  return backgroundSummaryCache
}

// 中文注释：是什么：backgroundRandomCandidates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundRandomCandidates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backgroundRandomCandidates(assets) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return assets.map((asset) => ({
    id: asset.id,
    groupId: null,
    value: asset.title || asset.fileName || `background-${asset.id}`,
    weight: asset.weight,
    enabled: asset.enabled,
    uniqueKey: asset.contentHash || `background:${asset.id}`,
    item: asset,
  }))
}

// 中文注释：是什么：mediaAssetRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mediaAssetRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function mediaAssetRow(conn, scope, id) {
  if (scope === 'material') {
    const [rows] = await conn.execute(
      `SELECT id, file_path, mime_type, file_size, content_hash,
         thumbnail_path, thumbnail_mime_type, thumbnail_size
       FROM material_assets
       WHERE id = ?
       LIMIT 1`,
      [id],
    )
    return rows[0] ?? null
  }
  if (scope === 'history') {
    const [rows] = await conn.execute(
      `SELECT id, file_path, mime_type, file_size, NULL AS content_hash,
         thumbnail_path, thumbnail_mime_type, thumbnail_size
       FROM generation_history_assets
       WHERE id = ?
       LIMIT 1`,
      [id],
    )
    return rows[0] ?? null
  }
  if (scope === 'background') {
    const [rows] = await conn.execute(
      `SELECT id, file_path, mime_type, file_size, content_hash,
         thumbnail_path, thumbnail_mime_type, thumbnail_size
       FROM background_assets
       WHERE id = ?
       LIMIT 1`,
      [id],
    )
    return rows[0] ?? null
  }
  return null
}

// 中文注释：是什么：cachedMediaAssetRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cachedMediaAssetRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function cachedMediaAssetRow(conn, scope, id) {
  const cacheKey = `${scope}:${Number(id)}`
  const cached = mediaAssetRowCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    mediaAssetRowCache.delete(cacheKey)
    mediaAssetRowCache.set(cacheKey, cached)
    return cached.row
  }
  mediaAssetRowCache.delete(cacheKey)
  const row = await mediaAssetRow(conn, scope, id)
  mediaAssetRowCache.set(cacheKey, { row, expiresAt: Date.now() + MEDIA_ROW_CACHE_MS })
  while (mediaAssetRowCache.size > MEDIA_ROW_CACHE_LIMIT) {
    mediaAssetRowCache.delete(mediaAssetRowCache.keys().next().value)
  }
  return row
}

// 中文注释：是什么：resolveImportStagingPath 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveImportStagingPath 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function resolveImportStagingPath(filePath) {
  const base = path.resolve(importStagingDir)
  const resolved = path.resolve(dataDir, filePath)
  if (!isPathInside(base, resolved)) {
    throw new Error('导入暂存路径无效')
  }
  return resolved
}

// 中文注释：是什么：importStagingRelativePath 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importStagingRelativePath 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importStagingRelativePath(sessionKey, clientItemId, assetIndex, image, variant = '') {
  const safeSession = `${sessionKey}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'session'
  const safeItem = `${clientItemId}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120) || 'item'
  const suffix = variant ? `-${variant}` : ''
  const fileName = `${safeItem}-${assetIndex}-${image.hash.slice(0, 24)}${suffix}${imageExtension(image.mimeType)}`
  return path.posix.join('uploads', 'import-staging', safeSession, fileName)
}

// 中文注释：是什么：removeImportStagingFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 removeImportStagingFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function removeImportStagingFiles(filePaths) {
  await Promise.allSettled(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    [...new Set(filePaths.filter(Boolean))].map((filePath) => unlink(resolveImportStagingPath(filePath))),
  )
}

// 中文注释：是什么：removeImportSessionStaging 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 removeImportSessionStaging 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function removeImportSessionStaging(conn, sessionId) {
  const [rows] = await conn.execute(
    'SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = ?',
    [sessionId],
  )
  // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await removeImportStagingFiles(rows.flatMap((row) => [row.staging_file_path, row.thumbnail_staging_file_path]))
  await conn.execute('DELETE FROM import_item_assets WHERE session_id = ?', [sessionId])
}

// 中文注释：是什么：cleanupExpiredImportStaging 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanupExpiredImportStaging 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function cleanupExpiredImportStaging() {
  try {
    await mkdir(importStagingDir, { recursive: true })
    const entries = await readdir(importStagingDir, { withFileTypes: true })
    const deadline = Date.now() - IMPORT_STAGING_TTL_MS
    await Promise.allSettled(
      entries
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .filter((entry) => entry.isDirectory())
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .map(async (entry) => {
          const fullPath = path.join(importStagingDir, entry.name)
          const info = await stat(fullPath)
          if (info.mtimeMs < deadline) await rm(fullPath, { recursive: true, force: true })
        }),
    )
  } catch {
    // 暂存目录清理是后台维护动作，失败不阻断用户保存。
  }
}

// 中文注释：是什么：directorySize 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 directorySize 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function directorySize(dir) {
  let total = 0
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        total += await directorySize(fullPath)
      } else if (entry.isFile()) {
        total += (await stat(fullPath)).size
      }
    }
  } catch {
    return total
  }
  return total
}

// 中文注释：是什么：formatBytes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatBytes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)}GB`
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)}MB`
  if (value >= 1024) return `${(value / 1024).toFixed(1)}KB`
  return `${value}B`
}

// 中文注释：是什么：importStorageStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importStorageStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function importStorageStatus(requiredBytes = 0) {
  await mkdir(dataDir, { recursive: true })
  const stats = await statfs(dataDir)
  const freeBytes = Number(stats.bavail) * Number(stats.bsize)
  const totalBytes = Number(stats.blocks) * Number(stats.bsize)
  const materialBytes = await directorySize(materialUploadDir)
  const stagingBytes = await directorySize(importStagingDir)
  const required = Math.ceil(Number(requiredBytes) || 0)
  const diskOk = freeBytes - required > IMPORT_DISK_WATERMARK_BYTES
  const quotaOk = !IMPORT_LIBRARY_QUOTA_BYTES || materialBytes + stagingBytes + required <= IMPORT_LIBRARY_QUOTA_BYTES
  const ok = diskOk && quotaOk
  const warning = !diskOk
    ? `磁盘剩余空间不足，预计需要 ${formatBytes(required)}，需保留 ${formatBytes(IMPORT_DISK_WATERMARK_BYTES)} 安全水位`
    : quotaOk
      ? ''
      : `素材库配额不足，当前素材 ${formatBytes(materialBytes)}、暂存 ${formatBytes(stagingBytes)}，本次预计 ${formatBytes(required)}，配额 ${formatBytes(IMPORT_LIBRARY_QUOTA_BYTES)}`
  return {
    ok,
    freeBytes,
    totalBytes,
    materialBytes,
    stagingBytes,
    requiredBytes: required,
    watermarkBytes: IMPORT_DISK_WATERMARK_BYTES,
    quotaBytes: IMPORT_LIBRARY_QUOTA_BYTES,
    warning,
  }
}

// 中文注释：是什么：assetStoredPaths 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assetStoredPaths 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assetStoredPaths(asset) {
  return [
    asset?.filePath ?? asset?.file_path,
    asset?.thumbnailPath ?? asset?.thumbnail_path,
  ].filter(Boolean)
}

// 中文注释：是什么：removeMaterialFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 removeMaterialFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function removeMaterialFiles(filePaths) {
  await Promise.allSettled(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    filePaths.map((filePath) => unlink(resolveMaterialAssetPath(filePath))),
  )
}

// 中文注释：是什么：removeUnreferencedMaterialFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 removeUnreferencedMaterialFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function removeUnreferencedMaterialFiles(conn, filePaths) {
  const uniquePaths = [...new Set(filePaths.filter(Boolean))]
  const removable = []
  for (const filePath of uniquePaths) {
    const [rows] = await conn.execute(
      `SELECT
         (SELECT COUNT(*) FROM material_assets WHERE file_path = ? OR thumbnail_path = ?) +
         (SELECT COUNT(*) FROM generation_history_assets WHERE file_path = ? OR thumbnail_path = ?) +
         (SELECT COUNT(*) FROM background_assets WHERE file_path = ? OR thumbnail_path = ?) AS reference_count`,
      [filePath, filePath, filePath, filePath, filePath, filePath],
    )
    if (Number(rows[0]?.reference_count ?? 0) === 0) removable.push(filePath)
  }
  await removeMaterialFiles(removable)
}

// 中文注释：是什么：normalizeResultMeta 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeResultMeta 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeResultMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined
  const diagnostics = {}
  if (meta.diagnostics && typeof meta.diagnostics === 'object') {
    for (const [key, value] of Object.entries(meta.diagnostics)) {
      if (Number.isFinite(Number(value))) diagnostics[key] = Number(value)
    }
  }
  return {
    algorithm: optionalLabel(meta.algorithm) ?? undefined,
    generatedAt: optionalLabel(meta.generatedAt) ?? undefined,
    engine: optionalLabel(meta.engine) ?? undefined,
    rng: optionalLabel(meta.rng) ?? undefined,
    allowRepeat: typeof meta.allowRepeat === 'boolean' ? meta.allowRepeat : undefined,
    mixedMode: typeof meta.mixedMode === 'boolean' ? meta.mixedMode : undefined,
    weightMode: optionalLabel(meta.weightMode) ?? undefined,
    fairnessMode: optionalLabel(meta.fairnessMode) ?? undefined,
    excludeScope: optionalLabel(meta.excludeScope) ?? undefined,
    candidateCount: Number.isFinite(Number(meta.candidateCount)) ? Number(meta.candidateCount) : undefined,
    uniqueCandidateCount: Number.isFinite(Number(meta.uniqueCandidateCount)) ? Number(meta.uniqueCandidateCount) : undefined,
    sourceGroupCount: Number.isFinite(Number(meta.sourceGroupCount)) ? Number(meta.sourceGroupCount) : undefined,
    seed: optionalLabel(meta.seed) ?? undefined,
    excludePreviousResult: typeof meta.excludePreviousResult === 'boolean' ? meta.excludePreviousResult : undefined,
    poolHash: optionalLabel(meta.poolHash) ?? undefined,
    poolSnapshot: normalizeRandomPoolSnapshot(meta.poolSnapshot),
    selectionPoolSnapshot: normalizeRandomPoolSnapshot(meta.selectionPoolSnapshot),
    ...(Object.keys(diagnostics).length ? { diagnostics } : {}),
  }
}

// 中文注释：是什么：normalizeRandomPoolSnapshot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRandomPoolSnapshot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRandomPoolSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return undefined
  const items = Array.isArray(snapshot.items)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? snapshot.items.slice(0, 200).map((item) => ({
        id: typeof item?.id === 'number' ? item.id : optionalLabel(item?.id) ?? '',
        groupId: Number.isFinite(Number(item?.groupId)) ? Number(item.groupId) : null,
        uniqueKey: optionalLabel(item?.uniqueKey) ?? '',
        baseWeight: Number.isFinite(Number(item?.baseWeight)) ? Number(item.baseWeight) : 0,
        effectiveWeight: Number.isFinite(Number(item?.effectiveWeight)) ? Number(item.effectiveWeight) : 0,
        fairnessMultiplier: Number.isFinite(Number(item?.fairnessMultiplier)) ? Number(item.fairnessMultiplier) : 1,
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      })).filter((item) => item.uniqueKey)
    : []
  if (!items.length) return undefined
  return {
    sampleSize: Number.isFinite(Number(snapshot.sampleSize)) ? Number(snapshot.sampleSize) : items.length,
    truncatedCount: Number.isFinite(Number(snapshot.truncatedCount)) ? Number(snapshot.truncatedCount) : 0,
    totalEffectiveWeight: Number.isFinite(Number(snapshot.totalEffectiveWeight))
      ? Number(snapshot.totalEffectiveWeight)
      // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      : items.reduce((sum, item) => sum + item.effectiveWeight, 0),
    items,
  }
}

// 中文注释：是什么：createHistoryMediaSnapshot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createHistoryMediaSnapshot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createHistoryMediaSnapshot(conn, historyId, resultItemIds, resultMeta) {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const sequence = resultItemIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)
  if (!sequence.length) return null
  const uniqueIds = [...new Set(sequence)]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const placeholders = uniqueIds.map(() => '?').join(',')
  const [itemRows] = await conn.query(
    `SELECT id, group_id, item_type, title, value
     FROM material_items
     WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
    uniqueIds,
  )
  if (itemRows.length !== uniqueIds.length) {
    throw new Error('部分素材已发生变化，请重新生成')
  }
  const [assetRows] = await conn.query(
    `SELECT item_id, file_name, file_path, mime_type, file_size,
       thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
     FROM material_assets
     WHERE item_id IN (${placeholders})
     ORDER BY item_id ASC, sort_order ASC, id ASC`,
    uniqueIds,
  )
  const assetsByItem = new Map()
  for (const row of assetRows) {
    const itemId = Number(row.item_id)
    const [insert] = await conn.execute(
      `INSERT INTO generation_history_assets
        (history_id, source_item_id, file_name, file_path, mime_type, file_size,
         thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      historyAssetInsertValues(historyId, itemId, row),
    )
    const current = assetsByItem.get(itemId) ?? []
    current.push(Number(insert.insertId))
    assetsByItem.set(itemId, current)
  }

  const items = {}
  for (const row of itemRows) {
    const itemId = Number(row.id)
    const itemType = row.item_type || 'text'
    items[itemId] = {
      itemId,
      groupId: Number(row.group_id),
      itemType,
      title: row.title,
      text: itemType === 'image' || itemType === 'gallery' ? '' : row.value,
      assetIds: assetsByItem.get(itemId) ?? [],
    }
  }
  const meta = normalizeResultMeta(resultMeta)
  return JSON.stringify({ version: 2, sequence, items, ...(meta ? { meta } : {}) })
}

// 中文注释：是什么：normalizeNotifyTime 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeNotifyTime 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeNotifyTime(value) {
  const text = `${value ?? ''}`.trim()
  return /^\d{2}:\d{2}$/.test(text) ? text : '19:00'
}

// 中文注释：是什么：normalizeResultDisplayMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeResultDisplayMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeResultDisplayMode(value) {
  const text = `${value ?? ''}`.trim()
  return RESULT_DISPLAY_MODES.has(text) ? text : DEFAULT_SETTINGS.resultDisplayMode
}

// 中文注释：是什么：normalizeResultDensity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeResultDensity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeResultDensity(value) {
  const text = `${value ?? ''}`.trim()
  return RESULT_DENSITIES.has(text) ? text : DEFAULT_SETTINGS.resultDensity
}

// 中文注释：是什么：normalizeDailyReviewLimit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDailyReviewLimit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeDailyReviewLimit(value) {
  const limit = Math.floor(safeNumber(value) ?? NaN)
  if (!Number.isFinite(limit)) return 50
  return Math.min(500, Math.max(10, limit))
}

// 中文注释：是什么：normalizeDesiredRetention 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDesiredRetention 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeDesiredRetention(value) {
  const retention = finiteMemoryNumber(value, 0.9)
  return Math.min(0.95, Math.max(0.8, Math.round(retention * 100) / 100))
}

// 中文注释：是什么：normalizeMemoryRating 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryRating 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryRating(value) {
  const rating = `${value ?? ''}`.trim()
  if (['again', 'hard', 'good', 'easy'].includes(rating)) return rating
  throw new Error('记忆反馈不正确')
}

// 中文注释：是什么：memoryRetrievability 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryRetrievability 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryRetrievability(elapsedDays, stabilityDays) {
  const elapsed = normalizeMemoryElapsedDays(elapsedDays)
  const stability = normalizeMemoryStabilityDays(stabilityDays)
  return Math.pow(1 + MEMORY_FORGETTING_FACTOR * (elapsed / stability), -0.5)
}

// 中文注释：是什么：adaptiveMemoryOutcome 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 adaptiveMemoryOutcome 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function adaptiveMemoryOutcome(plan, rating) {
  const previousDifficulty = normalizeMemoryDifficulty(plan.difficulty)
  const previousStability = normalizeMemoryStabilityDays(plan.stability_days)
  const reviewCount = normalizeMemoryCounter(plan.review_count)
  const lapseCount = normalizeMemoryCounter(plan.lapse_count)
  const retrievability = memoryRetrievability(plan.elapsed_days, previousStability)
  const desiredRetention = normalizeDesiredRetention(plan.desired_retention)

  let difficulty = previousDifficulty
  let stability = previousStability
  let intervalMinutes

  if (reviewCount === 0) {
    const initial = {
      again: { difficulty: 6, stability: 0.15, minutes: 10 },
      hard: { difficulty: 5.5, stability: 0.5, minutes: 30 },
      good: { difficulty: 5, stability: 1, minutes: 24 * 60 },
      easy: { difficulty: 4, stability: 3, minutes: 3 * 24 * 60 },
    }[rating]
    difficulty = initial.difficulty
    stability = initial.stability
    intervalMinutes = initial.minutes
  } else if (rating === 'again') {
    difficulty = Math.min(10, previousDifficulty + 0.8)
    stability = Math.min(MAX_MEMORY_STABILITY_DAYS, Math.max(0.15, previousStability * 0.45))
    intervalMinutes = 10
  } else {
    const difficultyChange = rating === 'hard' ? 0.3 : rating === 'good' ? -0.15 : -0.45
    difficulty = Math.min(10, Math.max(1, previousDifficulty + difficultyChange))
    const recallGap = Math.max(0, 1 - retrievability)
    const ease = Math.max(0.1, (11 - difficulty) / 10)
    const growth =
      rating === 'hard'
        ? 1.15 + 0.25 * recallGap
        : rating === 'good'
          ? 1.7 + 1.5 * recallGap * ease
          : 2.6 + 2 * recallGap * ease
    stability = Math.min(MAX_MEMORY_STABILITY_DAYS, Math.max(previousStability, previousStability * growth))
    const targetDays =
      (stability / MEMORY_FORGETTING_FACTOR) * (Math.pow(desiredRetention, -2) - 1)
    const modifier = rating === 'hard' ? 0.7 : rating === 'easy' ? 1.2 : 1
    intervalMinutes = Math.round(targetDays * modifier * 24 * 60)
    intervalMinutes = Math.min(MAX_MEMORY_INTERVAL_MINUTES, Math.max(rating === 'hard' ? 30 : 24 * 60, intervalMinutes))
  }

  intervalMinutes = normalizeMemoryIntervalMinutes(intervalMinutes)
  return {
    difficulty: Math.round(difficulty * 1000) / 1000,
    stabilityDays: Math.round(stability * 1000) / 1000,
    intervalMinutes,
    intervalLabel: memoryIntervalLabel(intervalMinutes),
    state: rating === 'again' ? 'relearning' : 'review',
    reviewCount: incrementMemoryCounter(reviewCount),
    lapseCount: rating === 'again' ? incrementMemoryCounter(lapseCount) : lapseCount,
    retrievability,
  }
}

// 中文注释：是什么：finiteMemoryNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 finiteMemoryNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function finiteMemoryNumber(value, fallback) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : fallback
  } catch {
    return fallback
  }
}

// 中文注释：是什么：normalizeMemoryDifficulty 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryDifficulty 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryDifficulty(value) {
  return Math.min(10, Math.max(1, finiteMemoryNumber(value, 5)))
}

// 中文注释：是什么：normalizeMemoryStabilityDays 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryStabilityDays 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryStabilityDays(value) {
  return Math.min(MAX_MEMORY_STABILITY_DAYS, Math.max(0.05, finiteMemoryNumber(value, 1)))
}

// 中文注释：是什么：normalizeMemoryElapsedDays 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryElapsedDays 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryElapsedDays(value) {
  return Math.max(0, finiteMemoryNumber(value, 0))
}

// 中文注释：是什么：normalizeMemoryCounter 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryCounter 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryCounter(value) {
  const count = Math.floor(finiteMemoryNumber(value, 0))
  return Math.min(MAX_MEMORY_COUNTER, Math.max(0, count))
}

// 中文注释：是什么：incrementMemoryCounter 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 incrementMemoryCounter 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function incrementMemoryCounter(value) {
  return Math.min(MAX_MYSQL_UNSIGNED_INT, normalizeMemoryCounter(value) + 1)
}

// 中文注释：是什么：normalizeMemoryIntervalMinutes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryIntervalMinutes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryIntervalMinutes(value) {
  const minutes = Math.round(finiteMemoryNumber(value, 24 * 60))
  return Math.min(MAX_MEMORY_INTERVAL_MINUTES, Math.max(1, minutes))
}

// 中文注释：是什么：memoryIntervalLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryIntervalLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryIntervalLabel(minutes) {
  if (minutes < 60) return `${minutes} 分钟`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} 小时`
  return `${Math.round(minutes / (24 * 60))} 天`
}

// 中文注释：是什么：memoryRatingLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryRatingLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryRatingLabel(rating) {
  return {
    again: '忘记',
    hard: '困难',
    good: '记得',
    easy: '熟练',
  }[rating] ?? rating
}

// 中文注释：是什么：normalizeMemoryStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMemoryStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMemoryStatus(status) {
  const value = `${status ?? ''}`.trim()
  if (['pending', 'reviewed', 'skipped', 'postponed'].includes(value)) return value
  throw new Error('复习状态不正确')
}

// 中文注释：是什么：memoryReviewSelectSql 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryReviewSelectSql 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function memoryReviewSelectSql(whereSql, orderSql, limitSql = '') {
  return `
    SELECT
      r.id,
      r.plan_id,
      r.history_id,
      r.stage,
      r.interval_minutes,
      r.interval_label,
      DATE_FORMAT(r.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      r.status,
      DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
      DATE_FORMAT(r.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until,
      DATE_FORMAT(COALESCE(r.postponed_until, r.due_at), '%Y-%m-%d %H:%i:%s') AS effective_due_at,
      h.group_id,
      g.name AS group_name,
      h.source_label,
      h.count_requested,
      h.output_format,
      h.include_index,
      p.state AS memory_state,
      p.difficulty,
      p.stability_days,
      p.desired_retention,
      p.review_count,
      p.lapse_count,
      p.algorithm_version,
      ROUND(
        100 * POW(
          1 + ${MEMORY_FORGETTING_FACTOR} * (
            GREATEST(0, TIMESTAMPDIFF(SECOND, COALESCE(p.last_reviewed_at, p.created_at), NOW())) / 86400
          ) / LEAST(${MAX_MEMORY_STABILITY_DAYS}, GREATEST(0.05, p.stability_days)),
          -0.5
        ),
        1
      ) AS retrievability,
      l.rating,
      h.result AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS history_created_at
    FROM memory_reviews r
    INNER JOIN memory_plans p ON p.id = r.plan_id
    INNER JOIN generation_history h ON h.id = r.history_id
    LEFT JOIN material_groups g ON g.id = h.group_id
    LEFT JOIN memory_review_logs l ON l.review_id = r.id AND l.undone = 0
    WHERE p.enabled = 1 AND h.deleted_at IS NULL ${whereSql}
    ${orderSql}
    ${limitSql}
  `
}

// 中文注释：是什么：mapMemoryReview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mapMemoryReview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mapMemoryReview(row) {
  return {
    id: Number(row.id),
    planId: Number(row.plan_id),
    historyId: Number(row.history_id),
    stage: Number(row.stage),
    intervalMinutes: Number(row.interval_minutes),
    intervalLabel: row.interval_label,
    dueAt: row.due_at,
    status: row.status,
    reviewedAt: row.reviewed_at,
    postponedUntil: row.postponed_until,
    effectiveDueAt: row.effective_due_at,
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.group_name,
    sourceLabel: row.source_label,
    countRequested: Number(row.count_requested),
    outputFormat: row.output_format,
    includeIndex: Number(row.include_index) !== 0,
    memoryState: row.memory_state,
    difficulty: Number(row.difficulty),
    stabilityDays: Number(row.stability_days),
    desiredRetention: Number(row.desired_retention),
    reviewCount: Number(row.review_count),
    lapseCount: Number(row.lapse_count),
    algorithmVersion: row.algorithm_version,
    retrievability: Number(row.retrievability),
    rating: row.rating,
    resultPreview: row.result_preview,
    resultLength: Number(row.result_length),
    historyCreatedAt: row.history_created_at,
  }
}

// 中文注释：是什么：createMemoryPlanForHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createMemoryPlanForHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createMemoryPlanForHistory(conn, historyId, desiredRetention = 0.9) {
  const [insertResult] = await conn.execute(
    `INSERT IGNORE INTO memory_plans
      (history_id, desired_retention, due_at, algorithm_version)
     SELECT ?, ?, DATE_ADD(created_at, INTERVAL 10 MINUTE), ?
     FROM generation_history WHERE id = ? AND deleted_at IS NULL`,
    [historyId, normalizeDesiredRetention(desiredRetention), MEMORY_ALGORITHM_VERSION, historyId],
  )
  const [planRows] = await conn.execute('SELECT id FROM memory_plans WHERE history_id = ?', [
    historyId,
  ])
  const planId = Number(planRows[0]?.id)
  if (!planId) throw new Error('无法创建记忆计划')

  if (insertResult.affectedRows) {
    await conn.execute(
      `INSERT INTO memory_reviews
        (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
       SELECT ?, ?, 1, 10, '10 分钟', DATE_ADD(created_at, INTERVAL 10 MINUTE)
       FROM generation_history WHERE id = ?`,
      [planId, historyId, historyId],
    )
  }
}

// 中文注释：是什么：backfillMemoryPlans 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfillMemoryPlans 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function backfillMemoryPlans(conn) {
  const [rows] = await conn.query(`
    SELECT h.id
    FROM generation_history h
    LEFT JOIN memory_plans p ON p.history_id = h.id
    WHERE p.id IS NULL AND h.deleted_at IS NULL
    ORDER BY h.created_at ASC, h.id ASC
  `)

  const settings = await loadSettings(conn)
  for (const row of rows) {
    await createMemoryPlanForHistory(conn, Number(row.id), settings.memoryDesiredRetention)
  }

  return rows.length
}

// 中文注释：是什么：loadMemoryData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadMemoryData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadMemoryData(conn, settings) {
  if (!settings.memoryEnabled) return EMPTY_MEMORY_DATA
  const limit = normalizeDailyReviewLimit(settings.memoryMaxDailyReviews)
  const notifyTime = normalizeNotifyTime(settings.memoryNotifyTime)

  const [dueRows] = await conn.query(
    memoryReviewSelectSql(
      `AND r.status IN ('pending', 'postponed')
       AND COALESCE(r.postponed_until, r.due_at) <= NOW()
       AND r.id = (
         SELECT r2.id FROM memory_reviews r2
         WHERE r2.plan_id = r.plan_id AND r2.status IN ('pending', 'postponed')
         ORDER BY COALESCE(r2.postponed_until, r2.due_at) ASC, r2.id ASC LIMIT 1
       )`,
      'ORDER BY p.lapse_count DESC, COALESCE(r.postponed_until, r.due_at) ASC',
      `LIMIT ${limit}`,
    ),
  )
  const [upcomingRows] = await conn.query(
    memoryReviewSelectSql(
      `AND r.status IN ('pending', 'postponed')
       AND COALESCE(r.postponed_until, r.due_at) > NOW()
       AND r.id = (
         SELECT r2.id FROM memory_reviews r2
         WHERE r2.plan_id = r.plan_id AND r2.status IN ('pending', 'postponed')
         ORDER BY COALESCE(r2.postponed_until, r2.due_at) ASC, r2.id ASC LIMIT 1
       )`,
      'ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC',
      'LIMIT 20',
    ),
  )

  const [[totals]] = await conn.query(`
    SELECT
      (SELECT COUNT(*) FROM memory_plans p INNER JOIN generation_history h ON h.id = p.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL) AS total_plans,
      (SELECT COUNT(*) FROM memory_review_logs l INNER JOIN generation_history h ON h.id = l.history_id WHERE l.undone = 0 AND h.deleted_at IS NULL) AS total_reviews,
      (SELECT COUNT(*) FROM memory_review_logs l INNER JOIN generation_history h ON h.id = l.history_id WHERE l.undone = 0 AND h.deleted_at IS NULL) AS reviewed_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed')) AS pending_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW()) AS due_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) < CURDATE()) AS overdue_count,
      (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id INNER JOIN generation_history h ON h.id = r.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND r.status IN ('pending', 'postponed') AND DATE(COALESCE(r.postponed_until, r.due_at)) = CURDATE()) AS today_due_count,
      (SELECT COUNT(*) FROM memory_plans p INNER JOIN generation_history h ON h.id = p.history_id WHERE p.enabled = 1 AND h.deleted_at IS NULL AND p.lapse_count >= 5) AS leech_count,
      (SELECT COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) FROM memory_review_logs l INNER JOIN generation_history h ON h.id = l.history_id WHERE l.undone = 0 AND h.deleted_at IS NULL) AS recall_rate,
      DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS notification_date,
      NOW() >= STR_TO_DATE(CONCAT(CURDATE(), ' ', ?), '%Y-%m-%d %H:%i') AS after_notify_time
  `, [notifyTime])

  const [dayRows] = await conn.query(`
    SELECT
      DATE_FORMAT(day_date, '%Y-%m-%d') AS date,
      COUNT(DISTINCT plan_id) AS count
    FROM (
      SELECT r.plan_id, DATE(COALESCE(r.postponed_until, r.due_at)) AS day_date
      FROM memory_reviews r
      INNER JOIN memory_plans p ON p.id = r.plan_id
      INNER JOIN generation_history h ON h.id = r.history_id
      WHERE p.enabled = 1
        AND h.deleted_at IS NULL
        AND r.status IN ('pending', 'postponed')
        AND DATE(COALESCE(r.postponed_until, r.due_at)) BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 29 DAY)
    ) AS due_days
    GROUP BY day_date
    ORDER BY day_date ASC
  `)

  const totalReviews = Number(totals.total_reviews ?? 0)
  const reviewedCount = Number(totals.reviewed_count ?? 0)
  const dueCount = Number(totals.due_count ?? 0)
  const overdueCount = Number(totals.overdue_count ?? 0)
  const shouldNotify = Boolean(Number(totals.after_notify_time)) && dueCount > 0
  const notificationText = shouldNotify
    ? `记忆提醒：今天有 ${dueCount} 条历史记录需要复习，其中 ${overdueCount} 条已逾期`
    : ''

  return {
    summary: {
      totalPlans: Number(totals.total_plans ?? 0),
      totalReviews,
      reviewedCount,
      pendingCount: Number(totals.pending_count ?? 0),
      dueCount,
      overdueCount,
      todayDueCount: Number(totals.today_due_count ?? 0),
      leechCount: Number(totals.leech_count ?? 0),
      recallRate: Number(totals.recall_rate ?? 0),
      completionRate: totalReviews ? Math.round((reviewedCount / totalReviews) * 100) : 0,
      shouldNotify,
      notificationDate: totals.notification_date ?? '',
      notificationText,
    },
    dueReviews: dueRows.map(mapMemoryReview),
    upcomingReviews: upcomingRows.map(mapMemoryReview),
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    dayCounts: dayRows.map((row) => ({
      date: row.date,
      count: Number(row.count),
    })),
  }
}

// 中文注释：是什么：withConfiguredConn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 withConfiguredConn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function withConfiguredConn(handler) {
  const config = await readDbConfig()
  let conn
  try {
    conn = await mysqlConn(config)
    await runSchemaMigrations(conn)
    return await handler(conn)
  } finally {
    await conn?.end()
  }
}

// 中文注释：是什么：diskHealth 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 diskHealth 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function diskHealth() {
  await mkdir(dataDir, { recursive: true })
  const stats = await statfs(dataDir)
  const freeBytes = Number(stats.bavail) * Number(stats.bsize)
  const totalBytes = Number(stats.blocks) * Number(stats.bsize)
  return {
    ok: freeBytes > 1024 * 1024 * 1024,
    freeBytes,
    totalBytes,
    usedPercent: totalBytes ? Math.round(((totalBytes - freeBytes) / totalBytes) * 100) : 0,
  }
}

// 中文注释：是什么：databaseHealth 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 databaseHealth 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function databaseHealth() {
  const config = await readDbConfig()
  let conn
  try {
    const started = Date.now()
    conn = await mysqlConn(config)
    await conn.query('SELECT 1')
    return {
      ok: true,
      latencyMs: Date.now() - started,
      host: config.host,
      database: config.database,
    }
  } catch (error) {
    return {
      ok: false,
      message: errorMessage(error),
      host: config.host,
      database: config.database,
    }
  } finally {
    await conn?.end()
  }
}

// 中文注释：是什么：readBackupStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readBackupStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readBackupStatus() {
  try {
    return JSON.parse(await readFile(backupStatePath, 'utf8'))
  } catch {
    return null
  }
}

// 中文注释：是什么：readBackupFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readBackupFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readBackupFiles() {
  try {
    const names = await readdir(backupDir)
    const archives = await Promise.all(
      names
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .filter((name) => /^random_token_studio_full-.*\.tar\.gz$/.test(name))
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .map(async (name) => {
          const filePath = path.join(backupDir, name)
          const fileStat = await stat(filePath)
          return {
            name,
            path: filePath,
            sizeBytes: fileStat.size,
            modifiedAt: fileStat.mtime.toISOString(),
            hasChecksum: names.includes(`${name}.sha256`),
          }
        }),
    )
    return archives
      // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .sort((left, right) => Date.parse(right.modifiedAt) - Date.parse(left.modifiedAt))
      .slice(0, 20)
  } catch {
    return []
  }
}

// 中文注释：是什么：readRestoreDrills 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readRestoreDrills 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readRestoreDrills() {
  try {
    const content = await readFile(path.join(backupDir, 'restore-drills.log'), 'utf8')
    return content
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-20)
      .reverse()
  } catch {
    return []
  }
}

// 中文注释：是什么：readAlertHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readAlertHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readAlertHistory() {
  try {
    const content = await readFile(path.join(logsDir, 'ops-alert-history.log'), 'utf8')
    return content
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-20)
      .reverse()
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

// 中文注释：是什么：imageStorageStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 imageStorageStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function imageStorageStatus() {
  let conn
  try {
    conn = await mysqlConn(await readDbConfig())
    const [rows] = await conn.query(`
      SELECT COUNT(*) AS file_count, COALESCE(SUM(file_size), 0) AS total_bytes
      FROM (
        SELECT file_path, MAX(file_size) AS file_size FROM (
          SELECT file_path, file_size FROM material_assets
          UNION ALL
          SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM material_assets WHERE thumbnail_path IS NOT NULL
          UNION ALL
          SELECT file_path, file_size FROM generation_history_assets
          UNION ALL
          SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
          UNION ALL
          SELECT file_path, file_size FROM background_assets
          UNION ALL
          SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM background_assets WHERE thumbnail_path IS NOT NULL
        ) image_files
        GROUP BY file_path
      ) unique_files
    `)
    return {
      ok: true,
      fileCount: Number(rows[0]?.file_count ?? 0),
      totalBytes: Number(rows[0]?.total_bytes ?? 0),
    }
  } catch (error) {
    return { ok: false, fileCount: 0, totalBytes: 0, message: errorMessage(error) }
  } finally {
    await conn?.end()
  }
}

// 中文注释：是什么：scanDiskFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanDiskFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function scanDiskFiles(rootDir) {
  const files = []
  // 中文注释：是什么：walk 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 walk 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function walk(dir) {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
      } else if (entry.isFile()) {
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const fileStat = await stat(fullPath).catch(() => null)
        if (!fileStat) continue
        files.push({
          path: path.relative(dataDir, fullPath).split(path.sep).join(path.posix.sep),
          sizeBytes: fileStat.size,
          modifiedAt: fileStat.mtime.toISOString(),
        })
      }
    }
  }
  await walk(rootDir)
  return files
}

// 中文注释：是什么：runMediaConsistencyCheck 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runMediaConsistencyCheck 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function runMediaConsistencyCheck(conn) {
  const [referenceRows] = await conn.query(`
    SELECT file_path, MAX(file_size) AS file_size, COUNT(*) AS reference_count
    FROM (
      SELECT file_path, file_size FROM material_assets
      UNION ALL
      SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM material_assets WHERE thumbnail_path IS NOT NULL
      UNION ALL
      SELECT file_path, file_size FROM generation_history_assets
      UNION ALL
      SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
      UNION ALL
      SELECT file_path, file_size FROM background_assets
      UNION ALL
      SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM background_assets WHERE thumbnail_path IS NOT NULL
    ) refs
    GROUP BY file_path
  `)
  const references = new Map(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    referenceRows.map((row) => [
      row.file_path,
      {
        filePath: row.file_path,
        fileSize: Number(row.file_size ?? 0),
        referenceCount: Number(row.reference_count ?? 0),
      },
    ]),
  )
  const diskFiles = [
    ...(await scanDiskFiles(materialUploadDir)),
    ...(await scanDiskFiles(backgroundUploadDir)),
  ]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const diskByPath = new Map(diskFiles.map((file) => [file.path, file]))
  const missingFiles = []
  const sizeMismatches = []
  for (const reference of references.values()) {
    const diskFile = diskByPath.get(reference.filePath)
    if (!diskFile) {
      missingFiles.push(reference)
      continue
    }
    if (reference.fileSize && diskFile.sizeBytes !== reference.fileSize) {
      sizeMismatches.push({
        ...reference,
        diskSize: diskFile.sizeBytes,
      })
    }
  }
  const orphanFiles = diskFiles
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((file) => !references.has(file.path))
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((file) => ({
      filePath: file.path,
      fileSize: file.sizeBytes,
      modifiedAt: file.modifiedAt,
    }))
  const status = missingFiles.length || orphanFiles.length || sizeMismatches.length ? 'warning' : 'ok'
  const report = {
    status,
    referencedFileCount: references.size,
    checkedFileCount: diskFiles.length,
    missingCount: missingFiles.length,
    orphanCount: orphanFiles.length,
    sizeMismatchCount: sizeMismatches.length,
    missingFiles: missingFiles.slice(0, 200),
    orphanFiles: orphanFiles.slice(0, 200),
    sizeMismatches: sizeMismatches.slice(0, 200),
    checkedAt: new Date().toISOString(),
  }
  await conn.execute(
    `INSERT INTO media_consistency_reports
      (status, referenced_file_count, checked_file_count, missing_count, orphan_count, report_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      report.status,
      report.referencedFileCount,
      report.checkedFileCount,
      report.missingCount,
      report.orphanCount,
      JSON.stringify(report),
    ],
  )
  return report
}

// 中文注释：是什么：latestMediaConsistencyReport 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 latestMediaConsistencyReport 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function latestMediaConsistencyReport() {
  let conn
  try {
    conn = await mysqlConn(await readDbConfig())
    await runSchemaMigrations(conn)
    const [rows] = await conn.query(`
      SELECT status, referenced_file_count, checked_file_count, missing_count, orphan_count, report_json,
        DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
      FROM media_consistency_reports
      ORDER BY id DESC
      LIMIT 1
    `)
    if (!rows.length) {
      return {
        ok: true,
        status: 'pending',
        referencedFileCount: 0,
        checkedFileCount: 0,
        missingCount: 0,
        orphanCount: 0,
        sizeMismatchCount: 0,
        createdAt: null,
      }
    }
    const parsed = parseJsonObject(rows[0].report_json) ?? {}
    return {
      ok: rows[0].status === 'ok',
      status: rows[0].status,
      referencedFileCount: Number(rows[0].referenced_file_count ?? 0),
      checkedFileCount: Number(rows[0].checked_file_count ?? 0),
      missingCount: Number(rows[0].missing_count ?? 0),
      orphanCount: Number(rows[0].orphan_count ?? 0),
      sizeMismatchCount: Number(parsed.sizeMismatchCount ?? 0),
      createdAt: rows[0].created_at,
      missingFiles: Array.isArray(parsed.missingFiles) ? parsed.missingFiles.slice(0, 20) : [],
      orphanFiles: Array.isArray(parsed.orphanFiles) ? parsed.orphanFiles.slice(0, 20) : [],
    }
  } catch (error) {
    return { ok: false, status: 'error', message: errorMessage(error), referencedFileCount: 0, checkedFileCount: 0, missingCount: 0, orphanCount: 0 }
  } finally {
    await conn?.end()
  }
}

// 中文注释：是什么：displayObservationStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayObservationStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function displayObservationStatus() {
  let conn
  try {
    conn = await mysqlConn(await readDbConfig())
    await runSchemaMigrations(conn)
    const [[summary]] = await conn.query(`
      SELECT
        COUNT(*) AS total_count,
        SUM(event_type = 'feedback') AS feedback_count,
        SUM(event_type = 'expand') AS expand_count,
        SUM(quality_score < 75) AS low_quality_count,
        ROUND(AVG(quality_score)) AS average_score
      FROM display_observations
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
    `)
    const [riskRows] = await conn.query(`
      SELECT risk_flags_json
      FROM display_observations
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      ORDER BY id DESC
      LIMIT 500
    `)
    const [recentRows] = await conn.query(`
      SELECT event_type, item_key, kind, preferred_mode, quality_score, risk_flags_json,
        DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
      FROM display_observations
      ORDER BY id DESC
      LIMIT 8
    `)
    const riskCounts = new Map()
    for (const row of riskRows) {
      for (const flag of parseJsonStringArray(row.risk_flags_json)) {
        riskCounts.set(flag, (riskCounts.get(flag) ?? 0) + 1)
      }
    }
    return {
      ok: true,
      totalCount: Number(summary.total_count ?? 0),
      feedbackCount: Number(summary.feedback_count ?? 0),
      expandCount: Number(summary.expand_count ?? 0),
      lowQualityCount: Number(summary.low_quality_count ?? 0),
      averageScore: Number(summary.average_score ?? 0),
      topRiskFlags: [...riskCounts.entries()]
        // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .sort((left, right) => right[1] - left[1])
        .slice(0, 6)
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .map(([flag, count]) => ({ flag, count })),
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      recent: recentRows.map((row) => ({
        eventType: row.event_type,
        itemKey: row.item_key,
        kind: row.kind,
        preferredMode: row.preferred_mode,
        qualityScore: Number(row.quality_score ?? 0),
        riskFlags: parseJsonStringArray(row.risk_flags_json),
        createdAt: row.created_at,
      })),
    }
  } catch (error) {
    return { ok: false, totalCount: 0, feedbackCount: 0, lowQualityCount: 0, averageScore: 0, topRiskFlags: [], recent: [], message: errorMessage(error) }
  } finally {
    await conn?.end()
  }
}

// 中文注释：是什么：writeBackupStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeBackupStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function writeBackupStatus(status) {
  await mkdir(dataDir, { recursive: true })
  await writeFile(backupStatePath, `${JSON.stringify(status, null, 2)}\n`)
}

// 中文注释：是什么：buildOpsAlerts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildOpsAlerts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function buildOpsAlerts(status) {
  const alerts = []
  if (!status.database.ok) {
    alerts.push({ code: 'database_unhealthy', level: 'critical', message: status.database.message ?? '数据库连接异常' })
  }
  if (!status.disk.ok) {
    alerts.push({ code: 'disk_low', level: 'warning', message: status.disk.message ?? '磁盘空间不足' })
  }
  if (!status.backup?.successfulAt) {
    alerts.push({ code: 'backup_missing', level: 'warning', message: '还没有成功备份记录' })
  } else {
    const backupAgeHours = (Date.now() - Date.parse(status.backup.successfulAt)) / 36e5
    if (Number.isFinite(backupAgeHours) && backupAgeHours > OPS_BACKUP_MAX_AGE_HOURS) {
      alerts.push({ code: 'backup_stale', level: 'warning', message: `最近备份已超过 ${OPS_BACKUP_MAX_AGE_HOURS} 小时` })
    }
  }
  if (status.mediaConsistency && status.mediaConsistency.status !== 'pending' && !status.mediaConsistency.ok) {
    alerts.push({
      code: 'media_inconsistent',
      level: 'warning',
      message: `媒体巡检异常：缺失 ${status.mediaConsistency.missingCount ?? 0}，孤儿 ${status.mediaConsistency.orphanCount ?? 0}`,
    })
  }
  return alerts
}

// 中文注释：是什么：notifyOpsAlerts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 notifyOpsAlerts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function notifyOpsAlerts(status) {
  if (!OPS_ALERT_WEBHOOK_URL || !status.alerts.length) return
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const key = status.alerts.map((alert) => alert.code).sort().join('|')
  const now = Date.now()
  const previous = await readFile(alertStatePath, 'utf8')
    // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .then((content) => JSON.parse(content))
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch(() => null)
  if (previous?.key === key && now - Number(previous.sentAtMs ?? 0) < OPS_ALERT_MIN_INTERVAL_MS) {
    return
  }

  const response = await fetch(OPS_ALERT_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      service: status.service,
      time: status.time,
      alerts: status.alerts,
    }),
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  }).catch(() => undefined)
  await mkdir(dataDir, { recursive: true })
  await appendJsonLog(path.join(logsDir, 'ops-alert-history.log'), {
    time: new Date().toISOString(),
    ok: Boolean(response?.ok),
    statusCode: response?.status ?? 0,
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    alerts: status.alerts.map((alert) => alert.code),
  })
  if (!response?.ok) return
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await writeFile(alertStatePath, `${JSON.stringify({ key, sentAtMs: now }, null, 2)}\n`).catch(() => undefined)
}

// 中文注释：是什么：opsStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 opsStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function opsStatus() {
  const [database, disk, backup, backupFiles, restoreDrills, alertHistory, imageStorage, mediaConsistency, displayObservations] = await Promise.all([
    databaseHealth(),
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    diskHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    readBackupStatus(),
    readBackupFiles(),
    readRestoreDrills(),
    readAlertHistory(),
    imageStorageStatus(),
    latestMediaConsistencyReport(),
    displayObservationStatus(),
  ])
  const status = {
    ok: Boolean(database.ok && disk.ok),
    service: 'random-token-studio',
    startedAt,
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database,
    disk,
    backup,
    backupFiles,
    restoreDrills,
    alertHistory,
    imageStorage,
    mediaConsistency,
    displayObservations,
    logs: {
      accessLogPath,
      errorLogPath,
      auditLogPath,
    },
  }
  return {
    ...status,
    alerts: buildOpsAlerts(status),
  }
}

// 中文注释：是什么：uniqueGroupName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uniqueGroupName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function uniqueGroupName(name, usedNames) {
  const baseName = nonEmptyName(name || '素材库', '素材库名称')
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName)
    return baseName
  }

  let index = 2
  let nextName = `${baseName} ${index}`
  while (usedNames.has(nextName)) {
    index += 1
    nextName = `${baseName} ${index}`
  }
  usedNames.add(nextName)
  return nextName
}

// 中文注释：是什么：backupAssetArchivePath 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backupAssetArchivePath 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backupAssetArchivePath(asset, content) {
  const hash = `${asset.content_hash ?? ''}`.trim() || sha256(content)
  return `assets/${hash}${imageExtension(asset.mime_type)}`
}

const crcTable = new Uint32Array(256)
for (let index = 0; index < 256; index += 1) {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  crcTable[index] = value >>> 0
}

// 中文注释：是什么：crc32 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 crc32 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

// 中文注释：是什么：zipDateTime 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 zipDateTime 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function zipDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear())
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, day }
}

// 中文注释：是什么：safeZipPath 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeZipPath 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeZipPath(filePath) {
  const normalized = `${filePath ?? ''}`.replace(/\\/g, '/').replace(/^\/+/, '')
  if (
    !normalized ||
    normalized.includes('\0') ||
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    normalized.split('/').some((part) => part === '..')
  ) {
    throw new Error(`备份包路径不安全：${filePath}`)
  }
  return normalized
}

// 中文注释：是什么：createZipArchive 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createZipArchive 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function createZipArchive(entries) {
  const fileParts = []
  const centralParts = []
  let offset = 0
  const { time, day } = zipDateTime()

  for (const [rawName, rawContent] of entries) {
    const name = safeZipPath(rawName)
    const content = Buffer.isBuffer(rawContent) ? rawContent : Buffer.from(rawContent)
    const nameBuffer = Buffer.from(name)
    const checksum = crc32(content)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(0, 8)
    localHeader.writeUInt16LE(time, 10)
    localHeader.writeUInt16LE(day, 12)
    localHeader.writeUInt32LE(checksum, 14)
    localHeader.writeUInt32LE(content.length, 18)
    localHeader.writeUInt32LE(content.length, 22)
    localHeader.writeUInt16LE(nameBuffer.length, 26)
    localHeader.writeUInt16LE(0, 28)
    fileParts.push(localHeader, nameBuffer, content)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(0, 10)
    centralHeader.writeUInt16LE(time, 12)
    centralHeader.writeUInt16LE(day, 14)
    centralHeader.writeUInt32LE(checksum, 16)
    centralHeader.writeUInt32LE(content.length, 20)
    centralHeader.writeUInt32LE(content.length, 24)
    centralHeader.writeUInt16LE(nameBuffer.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)
    centralParts.push(centralHeader, nameBuffer)
    offset += localHeader.length + nameBuffer.length + content.length
  }

  const centralDirectory = Buffer.concat(centralParts)
  const end = Buffer.alloc(22)
  const entryCount = entries.size
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entryCount, 8)
  end.writeUInt16LE(entryCount, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...fileParts, centralDirectory, end])
}

// 中文注释：是什么：assertZipRange 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertZipRange 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertZipRange(buffer, offset, length, message) {
  if (
    !Number.isInteger(offset) ||
    !Number.isInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > buffer.length
  ) {
    throw new Error(message)
  }
}

// 中文注释：是什么：parseZipArchive 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseZipArchive 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function parseZipArchive(buffer) {
  let eocdOffset = -1
  for (let offset = buffer.length - 22; offset >= 0; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset
      break
    }
  }
  if (eocdOffset < 0) throw new Error('备份 ZIP 格式不正确')

  const entryCount = buffer.readUInt16LE(eocdOffset + 10)
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16)
  const files = new Map()
  let offset = centralOffset
  let totalUncompressed = 0

  for (let index = 0; index < entryCount; index += 1) {
    assertZipRange(buffer, offset, 46, '备份 ZIP 目录损坏')
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('备份 ZIP 目录损坏')
    const method = buffer.readUInt16LE(offset + 10)
    const expectedChecksum = buffer.readUInt32LE(offset + 16)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const uncompressedSize = buffer.readUInt32LE(offset + 24)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    assertZipRange(buffer, offset + 46, nameLength + extraLength + commentLength, '备份 ZIP 目录损坏')
    const name = safeZipPath(buffer.subarray(offset + 46, offset + 46 + nameLength).toString())
    offset += 46 + nameLength + extraLength + commentLength
    if (name.endsWith('/')) continue
    totalUncompressed += uncompressedSize
    if (totalUncompressed > MAX_ZIP_RESTORE_BYTES) throw new Error('备份 ZIP 解压后文件过大')
    assertZipRange(buffer, localOffset, 30, '备份 ZIP 文件头损坏')
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('备份 ZIP 文件头损坏')
    const localMethod = buffer.readUInt16LE(localOffset + 8)
    const localChecksum = buffer.readUInt32LE(localOffset + 14)
    const localCompressedSize = buffer.readUInt32LE(localOffset + 18)
    const localUncompressedSize = buffer.readUInt32LE(localOffset + 22)
    if (
      localMethod !== method ||
      localChecksum !== expectedChecksum ||
      localCompressedSize !== compressedSize ||
      localUncompressedSize !== uncompressedSize
    ) {
      throw new Error(`备份 ZIP 文件头不一致：${name}`)
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength
    assertZipRange(buffer, localOffset + 30, localNameLength + localExtraLength, '备份 ZIP 文件头损坏')
    assertZipRange(buffer, dataOffset, compressedSize, `备份 ZIP 内容损坏：${name}`)
    const compressed = buffer.subarray(dataOffset, dataOffset + compressedSize)
    const content =
      method === 0
        ? compressed
        : method === 8
          ? inflateRawSync(compressed, { maxOutputLength: Math.max(1, Math.min(uncompressedSize, MAX_ZIP_RESTORE_BYTES)) })
          : null
    if (!content) throw new Error(`不支持的 ZIP 压缩方式：${method}`)
    if (content.length !== uncompressedSize) throw new Error(`ZIP 文件大小校验失败：${name}`)
    if (crc32(content) !== expectedChecksum) throw new Error(`ZIP 文件 CRC 校验失败：${name}`)
    files.set(name, content)
  }

  return files
}

// 中文注释：是什么：createBackupZip 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createBackupZip 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createBackupZip(conn) {
  const assetFiles = new Map()
  const backup = await createBackupData(conn, { assetMode: 'path', zipFiles: assetFiles })
  const entries = new Map()
  entries.set('manifest.json', Buffer.from(JSON.stringify(backup, null, 2)))
  for (const entry of assetFiles) entries.set(entry[0], entry[1])
  return {
    buffer: createZipArchive(entries),
    assetBytes: backup.assetBytes ?? 0,
    warningCount: backup.warnings?.length ?? 0,
  }
}

// 中文注释：是什么：restoreBackupZip 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreBackupZip 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function restoreBackupZip(conn, buffer) {
  const files = parseZipArchive(buffer)
  const manifest = files.get('manifest.json')
  if (!manifest) throw new Error('备份 ZIP 缺少 manifest.json')
  let backup
  try {
    backup = JSON.parse(manifest.toString('utf8'))
  } catch {
    throw new Error('备份 ZIP manifest.json 格式不正确')
  }
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
    throw new Error('备份 ZIP manifest.json 内容不正确')
  }
  const defaultGroupId = await restoreBackupData(conn, backup, {
    // 中文注释：是什么：readAssetBase64 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readAssetBase64 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    readAssetBase64: async (asset) => {
      const assetPath = safeZipPath(asset.assetPath)
      const content = files.get(assetPath)
      if (!content) throw new Error(`备份 ZIP 缺少图片文件：${assetPath}`)
      return content.toString('base64')
    },
  })
  return { defaultGroupId, backup }
}

// 中文注释：是什么：createBackupData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createBackupData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createBackupData(conn, options = {}) {
  const assetMode = options.assetMode ?? 'base64'
  const zipFiles = options.zipFiles
  const settings = await loadSettings(conn)
  const [backupSizeRows] = await conn.query(`
    SELECT COALESCE(SUM(file_size), 0) AS total_bytes
    FROM (
      SELECT file_path, MAX(file_size) AS file_size
      FROM (
        SELECT a.file_path, a.file_size
        FROM material_assets a
        INNER JOIN material_items i ON i.id = a.item_id
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
        UNION ALL
        SELECT a.file_path, a.file_size
        FROM generation_history_assets a
        INNER JOIN generation_history h ON h.id = a.history_id
        WHERE h.deleted_at IS NULL
        UNION ALL
        SELECT a.file_path, a.file_size
        FROM background_assets a
        WHERE a.enabled IN (0, 1)
      ) asset_files
      GROUP BY file_path
    ) unique_files
  `)
  const estimatedAssetBytes = Number(backupSizeRows[0]?.total_bytes ?? 0)
  if (estimatedAssetBytes > MAX_BACKUP_ASSET_BYTES) {
    throw new Error(`图片数据超过 ${formatBytes(MAX_BACKUP_ASSET_BYTES)}，请分批导出素材或先清理不需要的图片`)
  }
  const [groupRows] = await conn.query('SELECT id, name, display_config_json FROM material_groups WHERE deleted_at IS NULL ORDER BY id ASC')
  const [itemRows] = await conn.query(
    `SELECT i.id, i.group_id, i.item_type, i.title, i.value, i.tags_json, i.enabled, i.weight, i.content_hash
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY i.group_id ASC, i.id ASC`,
  )
  const [assetRows] = await conn.query(
    `SELECT a.item_id, a.file_name, a.file_path, a.mime_type, a.file_size, a.content_hash, a.sort_order
     FROM material_assets a
     INNER JOIN material_items i ON i.id = a.item_id
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY a.item_id ASC, a.sort_order ASC, a.id ASC`,
  )
  const [historyRows] = await conn.query(`
    SELECT
      h.id,
      g.name AS group_name,
      h.source_label,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.result,
      h.result_payload,
      h.rule_snapshot,
      h.favorite,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    WHERE h.deleted_at IS NULL
    ORDER BY h.created_at ASC, h.id ASC
  `)
  const [historyAssetRows] = await conn.query(`
    SELECT a.id, a.history_id, a.source_item_id, a.file_name, a.file_path, a.mime_type, a.file_size, a.sort_order
    FROM generation_history_assets a
    INNER JOIN generation_history h ON h.id = a.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY a.history_id ASC, a.source_item_id ASC, a.sort_order ASC, a.id ASC
  `)
  const [backgroundAssetRows] = await conn.query(`
    SELECT id, title, file_name, file_path, mime_type, file_size, content_hash, palette_json,
      tags_json, weight, enabled, motion_preset, created_at, updated_at
    FROM background_assets
    ORDER BY id ASC
  `)
  const [quoteGroupRows] = await conn.query(
    'SELECT id, name FROM quote_groups WHERE deleted_at IS NULL ORDER BY id ASC',
  )
  const [quoteItemRows] = await conn.query(
    `SELECT
       q.group_id,
       q.value,
       q.tags_json,
       q.enabled,
       q.weight,
       q.pinned,
       q.click_count,
       DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id
     WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY q.group_id ASC, q.id ASC`,
  )
  const [memoryPlanRows] = await conn.query(`
    SELECT p.id, p.history_id, p.enabled, p.state, p.difficulty, p.stability_days, p.desired_retention,
      review_count, lapse_count,
      DATE_FORMAT(p.last_reviewed_at, '%Y-%m-%d %H:%i:%s') AS last_reviewed_at,
      DATE_FORMAT(p.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      p.algorithm_version,
      DATE_FORMAT(p.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(p.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY p.id ASC
  `)
  const [memoryReviewRows] = await conn.query(`
    SELECT r.id, r.plan_id, r.history_id, r.stage, r.interval_minutes, r.interval_label,
      DATE_FORMAT(r.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      r.status,
      DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
      DATE_FORMAT(r.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until,
      DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(r.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM memory_reviews r
    INNER JOIN generation_history h ON h.id = r.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY r.id ASC
  `)
  const [memoryLogRows] = await conn.query(`
    SELECT l.id, l.request_id, l.plan_id, l.review_id, l.next_review_id, l.history_id, l.rating,
      l.elapsed_days, l.previous_state, l.previous_difficulty, l.previous_stability_days,
      l.previous_review_count, l.previous_lapse_count,
      DATE_FORMAT(l.previous_due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at,
      l.next_state, l.next_difficulty, l.next_stability_days,
      DATE_FORMAT(l.next_due_at, '%Y-%m-%d %H:%i:%s') AS next_due_at,
      l.undone,
      DATE_FORMAT(l.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at
    FROM memory_review_logs l
    INNER JOIN generation_history h ON h.id = l.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY l.id ASC
  `)
  const presets = await loadPresets(conn)

  const groupsById = new Map(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    groupRows.map((group) => [
      Number(group.id),
      {
        backupId: `group-${group.id}`,
        name: group.name,
        displayConfig: normalizeGroupDisplayConfig(parseJsonObject(group.display_config_json)),
        items: [],
      },
    ]),
  )
  const assetsByItemId = new Map()
  const itemIdToBackupId = new Map()
  const warnings = []
  const fileCache = new Map()
  let assetBytes = 0

  // 中文注释：是什么：readBackupFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readBackupFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const readBackupFile = async (filePath, label) => {
    if (!fileCache.has(filePath)) {
      fileCache.set(
        filePath,
        readFile(resolveMaterialAssetPath(filePath))
          // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .then((content) => {
            assetBytes += content.length
            return content
          })
          // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .catch(() => {
            warnings.push(`图片文件缺失：${label}`)
            return null
          }),
      )
    }
    return fileCache.get(filePath)
  }

  // 中文注释：是什么：backupAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backupAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const backupAsset = async (asset) => {
    const content = await readBackupFile(asset.file_path, asset.file_name)
    if (!content) return null
    const contentHash = `${asset.content_hash ?? ''}`.trim() || sha256(content)
    const baseAsset = {
      fileName: asset.file_name,
      mimeType: asset.mime_type,
      fileSize: Number(asset.file_size),
      contentHash,
      sortOrder: Number(asset.sort_order),
    }
    if (assetMode === 'path') {
      const assetPath = backupAssetArchivePath({ ...asset, content_hash: contentHash }, content)
      zipFiles?.set(assetPath, content)
      return { ...baseAsset, assetPath }
    }
    return { ...baseAsset, dataBase64: content.toString('base64') }
  }

  const backgroundAssets = []
  for (const asset of backgroundAssetRows) {
    const savedAsset = await backupAsset({ ...asset, sort_order: 0 })
    if (!savedAsset) continue
    backgroundAssets.push({
      backupId: `background-${asset.id}`,
      title: asset.title,
      ...savedAsset,
      palette: normalizeBackgroundPalette(asset.palette_json),
      tags: parseJsonStringArray(asset.tags_json),
      enabled: Number(asset.enabled) !== 0,
      weight: Number(asset.weight ?? 1),
      motionPreset: normalizeBackgroundMotionPreset(asset.motion_preset),
      createdAt: asset.created_at,
      updatedAt: asset.updated_at,
    })
  }

  for (const asset of assetRows) {
    const itemId = Number(asset.item_id)
    const savedAsset = await backupAsset(asset)
    if (!savedAsset) continue
    const current = assetsByItemId.get(itemId) ?? []
    current.push(savedAsset)
    assetsByItemId.set(itemId, current)
  }

  for (const item of itemRows) {
    const itemId = Number(item.id)
    const backupId = `item-${itemId}`
    itemIdToBackupId.set(itemId, backupId)
    groupsById.get(Number(item.group_id))?.items.push({
      backupId,
      itemType: item.item_type || 'text',
      title: item.title,
      value: item.value,
      tags: parseJsonStringArray(item.tags_json),
      enabled: Number(item.enabled) !== 0,
      weight: Number(item.weight ?? 1),
      contentHash: item.content_hash,
      assets: assetsByItemId.get(itemId) ?? [],
    })
  }

  const defaultGroupName =
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    groupRows.find((group) => Number(group.id) === Number(settings.defaultGroupId))?.name ?? null

  const quoteItemsByGroupId = new Map()
  for (const item of quoteItemRows) {
    const groupId = Number(item.group_id)
    const current = quoteItemsByGroupId.get(groupId) ?? []
    current.push({
      value: item.value,
      tags: parseJsonStringArray(item.tags_json),
      enabled: Number(item.enabled) !== 0,
      weight: Number(item.weight ?? 1),
      pinned: Number(item.pinned) !== 0,
      clickCount: Number(item.click_count ?? 0),
      lastClickedAt: item.last_clicked_at ?? null,
    })
    quoteItemsByGroupId.set(groupId, current)
  }
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const quoteGroups = quoteGroupRows.map((group) => ({
    name: group.name,
    items: quoteItemsByGroupId.get(Number(group.id)) ?? [],
  }))

  const historyAssetsById = new Map(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    historyAssetRows.map((asset) => [Number(asset.id), asset]),
  )
  const historyIdToBackupId = new Map()
  const history = []
  for (const row of historyRows) {
    const historyId = Number(row.id)
    const backupId = `history-${historyId}`
    historyIdToBackupId.set(historyId, backupId)
    let resultItemKeys = []
    let media = null
    if (row.result_payload) {
      try {
        const payload = JSON.parse(row.result_payload)
        resultItemKeys = Array.isArray(payload?.sequence)
          ? payload.sequence
              // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              .map((itemId) => itemIdToBackupId.get(Number(itemId)))
              .filter(Boolean)
          : []
        if (Array.isArray(payload?.sequence) && payload?.items) {
          const mediaItems = []
          const sourceKeyByItemId = new Map()
          for (const itemId of [...new Set(payload.sequence.map(Number))]) {
            const item = payload.items[String(itemId)]
            if (!item) continue
            const sourceKey = `history-${historyId}-item-${itemId}`
            sourceKeyByItemId.set(itemId, sourceKey)
            const mediaAssets = []
            for (const assetId of item.assetIds ?? []) {
              const sourceAsset = historyAssetsById.get(Number(assetId))
              if (!sourceAsset) continue
              const savedAsset = await backupAsset(sourceAsset)
              if (savedAsset) mediaAssets.push(savedAsset)
            }
            mediaItems.push({
              sourceKey,
              itemType: item.itemType || 'text',
              title: item.title ?? null,
              text: item.text ?? '',
              assets: mediaAssets,
            })
          }
          media = {
            sequence: payload.sequence
              // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              .map((itemId) => sourceKeyByItemId.get(Number(itemId)))
              .filter(Boolean),
            items: mediaItems,
          }
        }
      } catch {
        warnings.push(`历史媒体数据无法解析：${row.source_label ?? row.group_name ?? historyId}`)
      }
    }
    history.push({
      backupId,
      groupName: row.group_name,
      sourceLabel: row.source_label,
      countRequested: Number(row.count_requested),
      allowRepeat: Number(row.allow_repeat) !== 0,
      outputFormat: row.output_format,
      includeIndex: Number(row.include_index) !== 0,
      result: row.result,
      resultItemKeys,
      media,
      favorite: Number(row.favorite ?? 0) !== 0,
      ruleSnapshot: parseJsonObject(row.rule_snapshot),
      createdAt: row.created_at,
    })
  }

  const planIdToBackupId = new Map(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    memoryPlanRows.map((plan) => [Number(plan.id), `memory-plan-${plan.id}`]),
  )
  const reviewIdToBackupId = new Map(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    memoryReviewRows.map((review) => [Number(review.id), `memory-review-${review.id}`]),
  )
  const memoryPlans = memoryPlanRows
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((plan) => ({
      backupId: planIdToBackupId.get(Number(plan.id)),
      historyBackupId: historyIdToBackupId.get(Number(plan.history_id)),
      enabled: Number(plan.enabled) !== 0,
      state: plan.state,
      difficulty: Number(plan.difficulty),
      stabilityDays: Number(plan.stability_days),
      desiredRetention: Number(plan.desired_retention),
      reviewCount: Number(plan.review_count),
      lapseCount: Number(plan.lapse_count),
      lastReviewedAt: plan.last_reviewed_at,
      dueAt: plan.due_at,
      algorithmVersion: plan.algorithm_version,
      createdAt: plan.created_at,
      updatedAt: plan.updated_at,
    }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((plan) => plan.historyBackupId)
  const memoryReviews = memoryReviewRows
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((review) => ({
      backupId: reviewIdToBackupId.get(Number(review.id)),
      planBackupId: planIdToBackupId.get(Number(review.plan_id)),
      historyBackupId: historyIdToBackupId.get(Number(review.history_id)),
      stage: Number(review.stage),
      intervalMinutes: Number(review.interval_minutes),
      intervalLabel: review.interval_label,
      dueAt: review.due_at,
      status: review.status,
      reviewedAt: review.reviewed_at,
      postponedUntil: review.postponed_until,
      createdAt: review.created_at,
      updatedAt: review.updated_at,
    }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((review) => review.planBackupId && review.historyBackupId)
  const memoryReviewLogs = memoryLogRows
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((log) => ({
      requestId: log.request_id,
      planBackupId: planIdToBackupId.get(Number(log.plan_id)),
      reviewBackupId: log.review_id === null ? null : reviewIdToBackupId.get(Number(log.review_id)),
      nextReviewBackupId:
        log.next_review_id === null ? null : reviewIdToBackupId.get(Number(log.next_review_id)),
      historyBackupId: historyIdToBackupId.get(Number(log.history_id)),
      rating: log.rating,
      elapsedDays: Number(log.elapsed_days),
      previousState: log.previous_state,
      previousDifficulty: Number(log.previous_difficulty),
      previousStabilityDays: Number(log.previous_stability_days),
      previousReviewCount: Number(log.previous_review_count),
      previousLapseCount: Number(log.previous_lapse_count),
      previousDueAt: log.previous_due_at,
      nextState: log.next_state,
      nextDifficulty: Number(log.next_difficulty),
      nextStabilityDays: Number(log.next_stability_days),
      nextDueAt: log.next_due_at,
      undone: Number(log.undone) !== 0,
      reviewedAt: log.reviewed_at,
    }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((log) => log.planBackupId && log.historyBackupId)

  return {
    version: assetMode === 'path' ? 5 : 4,
    exportedAt: new Date().toISOString(),
    assetBytes,
    warnings,
    defaultGroupName,
    settings,
    groups: [...groupsById.values()],
    quoteGroups,
    backgroundAssets,
    presets,
    history,
    memoryPlans,
    memoryReviews,
    memoryReviewLogs,
  }
}

// 中文注释：是什么：restoreBackupData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreBackupData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function restoreBackupData(conn, backup, options = {}) {
  if (!backup || !Array.isArray(backup.groups)) {
    throw new Error('备份文件格式不正确')
  }

  const [oldAssetRows] = await conn.query(`
    SELECT file_path FROM material_assets
    UNION
    SELECT thumbnail_path AS file_path FROM material_assets WHERE thumbnail_path IS NOT NULL
    UNION
    SELECT file_path FROM generation_history_assets
    UNION
    SELECT thumbnail_path AS file_path FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
    UNION
    SELECT file_path FROM background_assets
    UNION
    SELECT thumbnail_path AS file_path FROM background_assets WHERE thumbnail_path IS NOT NULL
  `)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const oldFilePaths = oldAssetRows.map((row) => row.file_path)
  const writtenPaths = []
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const readAssetBase64 = options.readAssetBase64 ?? (async () => null)
  // 中文注释：是什么：backupAssetDataBase64 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backupAssetDataBase64 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const backupAssetDataBase64 = async (asset) => {
    if (asset?.dataBase64) return asset.dataBase64
    if (asset?.assetPath) return readAssetBase64(asset)
    return null
  }

  await conn.beginTransaction()
  try {
    await conn.query('DELETE FROM generation_history')
    await conn.query('DELETE FROM material_items')
    await conn.query('DELETE FROM generation_presets')
    await conn.query('DELETE FROM material_groups')
    await conn.query('DELETE FROM background_assets')
    if (Array.isArray(backup.quoteGroups)) {
      await conn.query('DELETE FROM quote_items')
      await conn.query('DELETE FROM quote_groups')
    }

    const usedNames = new Set()
    const groupNameToId = new Map()
    const itemKeyToId = new Map()
    const historyKeyToId = new Map()
    const groups = backup.groups.length ? backup.groups : [{ name: '默认素材库', items: [] }]

    for (const group of groups) {
      const groupName = uniqueGroupName(group.name, usedNames)
      const displayConfig = normalizeGroupDisplayConfig(group.displayConfig)
      const [result] = await conn.execute('INSERT INTO material_groups (name, display_config_json) VALUES (?, ?)', [
        groupName,
        JSON.stringify(displayConfig),
      ])
      const groupId = Number(result.insertId)
      groupNameToId.set(group.name, groupId)
      groupNameToId.set(groupName, groupId)
      if (group.backupId) groupNameToId.set(`${group.backupId}`.trim(), groupId)

      const items = Array.isArray(group.items) ? group.items : []
      for (const [itemIndex, item] of items.entries()) {
        const backupAssets = Array.isArray(item.assets) ? item.assets : []
        const value =
          `${item.value ?? ''}`.trim() ||
          backupAssets
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .map((asset) => `${asset?.fileName ?? ''}`.trim())
            .filter(Boolean)
            .join('\n')
        if (!value && !backupAssets.length) continue

        const itemType = `${item.itemType ?? 'text'}`.trim() || 'text'
        const [itemResult] = await conn.execute(
          `INSERT INTO material_items
            (group_id, item_type, title, value, tags_json, enabled, weight, content_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            groupId,
            itemType,
            optionalTitle(item.title),
            value,
            tagsJsonFromBackup(item.tags, item.title, value),
            item.enabled === false ? 0 : 1,
            normalizedWeight(item.weight ?? 1),
            `${item.contentHash ?? ''}`.trim() || null,
          ],
        )
        const itemId = Number(itemResult.insertId)
        const backupId = `${item.backupId ?? `legacy-${group.name}-${itemIndex}`}`.trim()
        itemKeyToId.set(backupId, itemId)

        for (const [assetIndex, asset] of backupAssets.entries()) {
          const dataBase64 = await backupAssetDataBase64(asset)
          if (!dataBase64) continue
          const image = decodeBackupImage(asset, dataBase64)
          const savedAsset = await saveMaterialAsset(
            itemId,
            image,
            Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
          )
          writtenPaths.push(...assetStoredPaths(savedAsset))
          await conn.execute(
            `INSERT INTO material_assets
              (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
               source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            materialAssetInsertValues(savedAsset),
          )
        }
      }
    }

    await conn.query(
      "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE item_type = 'text' AND (content_hash IS NULL OR content_hash = '')",
    )

    const firstGroupId = [...groupNameToId.values()][0] ?? null
    const restoredSettings = {
      ...DEFAULT_SETTINGS,
      ...backup.settings,
      defaultGroupId: groupNameToId.get(backup.defaultGroupName) ?? firstGroupId,
    }
    await saveSettingsToDb(conn, restoredSettings)

    const presets = Array.isArray(backup.presets) ? backup.presets : []
    for (const preset of presets) {
      const name = `${preset.name ?? ''}`.trim()
      if (!name) continue
      const countRequested = Math.min(
        MAX_GENERATION_COUNT,
        Math.max(1, Number(preset.countRequested) || 1),
      )
      await conn.execute(
        `
        INSERT INTO generation_presets
          (name, count_requested, allow_repeat, output_format, output_template, include_index)
        VALUES
          (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          count_requested = VALUES(count_requested),
          allow_repeat = VALUES(allow_repeat),
          output_format = VALUES(output_format),
          output_template = VALUES(output_template),
          include_index = VALUES(include_index)
        `,
        [
          name,
          countRequested,
          preset.allowRepeat ? 1 : 0,
          preset.outputFormat || 'lines',
          preset.outputTemplate || '',
          preset.includeIndex ? 1 : 0,
        ],
      )
    }

    const backgroundAssets = Array.isArray(backup.backgroundAssets) ? backup.backgroundAssets : []
    for (const asset of backgroundAssets) {
      const dataBase64 = await backupAssetDataBase64(asset)
      if (!dataBase64) continue
      const image = decodeBackupImage(asset, dataBase64)
      const savedAsset = await saveBackgroundAsset(image)
      writtenPaths.push(...assetStoredPaths(savedAsset))
      await conn.execute(
        `INSERT INTO background_assets
          (title, file_name, file_path, mime_type, file_size, content_hash,
           thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
           weight, enabled, motion_preset)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          optionalTitle(asset.title) ?? savedAsset.fileName,
          savedAsset.fileName,
          savedAsset.filePath,
          savedAsset.mimeType,
          savedAsset.fileSize,
          savedAsset.contentHash,
          savedAsset.thumbnailPath,
          savedAsset.thumbnailMimeType,
          savedAsset.thumbnailSize,
          jsonText(normalizeBackgroundPalette(asset.palette)),
          JSON.stringify(normalizeTags(asset.tags)),
          normalizedWeight(asset.weight ?? 1),
          asset.enabled === false ? 0 : 1,
          normalizeBackgroundMotionPreset(asset.motionPreset),
        ],
      )
    }

    const history = Array.isArray(backup.history) ? backup.history : []
    for (const [historyIndex, entry] of history.entries()) {
      if (!`${entry.result ?? ''}`.trim()) continue
      const [historyResult] = await conn.execute(
        `
        INSERT INTO generation_history
          (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot, favorite, created_at)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          groupNameToId.get(entry.groupName) ?? null,
          optionalLabel(entry.sourceLabel),
          Number(entry.countRequested) || 0,
          entry.allowRepeat ? 1 : 0,
          entry.outputFormat || 'lines',
          entry.includeIndex ? 1 : 0,
          entry.result,
          entry.ruleSnapshot
            ? JSON.stringify(remapRuleSnapshotGroupIds(entry.ruleSnapshot, groupNameToId))
            : null,
          entry.favorite ? 1 : 0,
          entry.createdAt || new Date().toISOString().slice(0, 19).replace('T', ' '),
        ],
      )
      const historyId = Number(historyResult.insertId)
      const historyBackupId = `${entry.backupId ?? `history-${historyIndex}`}`.trim()
      historyKeyToId.set(historyBackupId, historyId)

      let resultPayload = null
      if (entry.media && Array.isArray(entry.media.sequence) && Array.isArray(entry.media.items)) {
        const sourceIdByKey = new Map()
        const payloadItems = {}
        for (const [mediaIndex, mediaItem] of entry.media.items.entries()) {
          const sourceKey = `${mediaItem.sourceKey ?? `media-${mediaIndex}`}`.trim()
          const sourceItemId = historyId * 100000 + mediaIndex + 1
          sourceIdByKey.set(sourceKey, sourceItemId)
          const assetIds = []
          for (const [assetIndex, asset] of (mediaItem.assets ?? []).entries()) {
            const dataBase64 = await backupAssetDataBase64(asset)
            if (!dataBase64) continue
            const image = decodeBackupImage(asset, dataBase64)
            const savedAsset = await saveMaterialAsset(
              sourceItemId,
              image,
              Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
            )
            writtenPaths.push(...assetStoredPaths(savedAsset))
            const [assetResult] = await conn.execute(
              `INSERT INTO generation_history_assets
                (history_id, source_item_id, file_name, file_path, mime_type, file_size,
                 thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              historyAssetInsertValues(historyId, sourceItemId, savedAsset),
            )
            assetIds.push(Number(assetResult.insertId))
          }
          payloadItems[sourceItemId] = {
            itemId: sourceItemId,
            itemType: mediaItem.itemType || 'text',
            title: optionalTitle(mediaItem.title),
            text: `${mediaItem.text ?? ''}`,
            assetIds,
          }
        }
        resultPayload = JSON.stringify({
          version: 2,
          sequence: entry.media.sequence
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .map((sourceKey) => sourceIdByKey.get(`${sourceKey ?? ''}`.trim()))
            .filter(Boolean),
          items: payloadItems,
        })
      } else {
        const resultItemKeys = Array.isArray(entry.resultItemKeys) ? entry.resultItemKeys : []
        const resultItemIds = resultItemKeys
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .map((key) => itemKeyToId.get(`${key ?? ''}`.trim()))
          .filter(Boolean)
        if (resultItemIds.length && resultItemIds.length === resultItemKeys.length) {
          resultPayload = await createHistoryMediaSnapshot(conn, historyId, resultItemIds)
        }
      }
      if (resultPayload) {
        await conn.execute(
          'UPDATE generation_history SET result_payload = ? WHERE id = ?',
          [resultPayload, historyId],
        )
      }
    }

    if (Array.isArray(backup.quoteGroups)) {
      const quoteGroups = backup.quoteGroups.length
        ? backup.quoteGroups
        : [{ name: '默认语录库', items: [] }]
      const quoteNames = new Set()
      for (const group of quoteGroups) {
        const name = uniqueGroupName(group.name, quoteNames)
        const [groupResult] = await conn.execute('INSERT INTO quote_groups (name) VALUES (?)', [
          name,
        ])
        const quoteGroupId = Number(groupResult.insertId)
        for (const item of Array.isArray(group.items) ? group.items : []) {
          const value = `${item.value ?? ''}`.trim()
          if (!value) continue
          const clickCount = Math.max(0, Math.floor(Number(item.clickCount ?? 0) || 0))
          const lastClickedAt = typeof item.lastClickedAt === 'string' && item.lastClickedAt.trim()
            ? item.lastClickedAt.trim()
            : null
          await conn.execute(
            `INSERT INTO quote_items
              (group_id, value, tags_json, enabled, weight, pinned, click_count, last_clicked_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              quoteGroupId,
              value,
              tagsJsonFromBackup(item.tags, value),
              item.enabled === false ? 0 : 1,
              normalizedWeight(item.weight ?? 1),
              item.pinned ? 1 : 0,
              clickCount,
              lastClickedAt,
            ],
          )
        }
      }
    }

    const memoryPlans = Array.isArray(backup.memoryPlans) ? backup.memoryPlans : []
    const memoryReviews = Array.isArray(backup.memoryReviews) ? backup.memoryReviews : []
    const memoryReviewLogs = Array.isArray(backup.memoryReviewLogs)
      ? backup.memoryReviewLogs
      : []
    const planKeyToId = new Map()
    const reviewKeyToId = new Map()
    for (const plan of memoryPlans) {
      const historyId = historyKeyToId.get(`${plan.historyBackupId ?? ''}`.trim())
      if (!historyId) continue
      await conn.execute(
        `INSERT INTO memory_plans
          (history_id, enabled, state, difficulty, stability_days, desired_retention,
           review_count, lapse_count, last_reviewed_at, due_at, algorithm_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          historyId,
          plan.enabled === false ? 0 : 1,
          plan.state || 'learning',
          Number(plan.difficulty) || 5,
          Number(plan.stabilityDays) || 1,
          normalizeDesiredRetention(plan.desiredRetention),
          Number(plan.reviewCount) || 0,
          Number(plan.lapseCount) || 0,
          plan.lastReviewedAt || null,
          plan.dueAt || null,
          plan.algorithmVersion || MEMORY_ALGORITHM_VERSION,
          plan.createdAt || new Date().toISOString().slice(0, 19).replace('T', ' '),
          plan.updatedAt || new Date().toISOString().slice(0, 19).replace('T', ' '),
        ],
      )
      const [planRows] = await conn.execute('SELECT id FROM memory_plans WHERE history_id = ?', [
        historyId,
      ])
      planKeyToId.set(`${plan.backupId ?? ''}`.trim(), Number(planRows[0]?.id))
    }
    for (const review of memoryReviews) {
      const planId = planKeyToId.get(`${review.planBackupId ?? ''}`.trim())
      const historyId = historyKeyToId.get(`${review.historyBackupId ?? ''}`.trim())
      if (!planId || !historyId) continue
      const [reviewResult] = await conn.execute(
        `INSERT INTO memory_reviews
          (plan_id, history_id, stage, interval_minutes, interval_label, due_at, status,
           reviewed_at, postponed_until, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          planId,
          historyId,
          Number(review.stage) || 1,
          Number(review.intervalMinutes) || 10,
          review.intervalLabel || memoryIntervalLabel(Number(review.intervalMinutes) || 10),
          review.dueAt,
          review.status || 'pending',
          review.reviewedAt || null,
          review.postponedUntil || null,
          review.createdAt || review.dueAt,
          review.updatedAt || review.dueAt,
        ],
      )
      reviewKeyToId.set(`${review.backupId ?? ''}`.trim(), Number(reviewResult.insertId))
    }
    for (const log of memoryReviewLogs) {
      const planId = planKeyToId.get(`${log.planBackupId ?? ''}`.trim())
      const historyId = historyKeyToId.get(`${log.historyBackupId ?? ''}`.trim())
      if (!planId || !historyId || !log.requestId) continue
      await conn.execute(
        `INSERT INTO memory_review_logs
          (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days,
           previous_state, previous_difficulty, previous_stability_days, previous_review_count,
           previous_lapse_count, previous_due_at, next_state, next_difficulty,
           next_stability_days, next_due_at, undone, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          log.requestId,
          planId,
          log.reviewBackupId
            ? reviewKeyToId.get(`${log.reviewBackupId}`.trim()) ?? null
            : null,
          log.nextReviewBackupId
            ? reviewKeyToId.get(`${log.nextReviewBackupId}`.trim()) ?? null
            : null,
          historyId,
          log.rating,
          Number(log.elapsedDays) || 0,
          log.previousState,
          Number(log.previousDifficulty) || 5,
          Number(log.previousStabilityDays) || 1,
          Number(log.previousReviewCount) || 0,
          Number(log.previousLapseCount) || 0,
          log.previousDueAt || null,
          log.nextState,
          Number(log.nextDifficulty) || 5,
          Number(log.nextStabilityDays) || 1,
          log.nextDueAt,
          log.undone ? 1 : 0,
          log.reviewedAt,
        ],
      )
    }
    if (!memoryPlans.length && Number(backup.version ?? 1) < 3 && restoredSettings.memoryEnabled) {
      await backfillMemoryPlans(conn)
    }

    await rebuildTagIndex(conn)
    await conn.commit()
    clearMediaRuntimeCaches()
    await removeMaterialFiles(oldFilePaths)
    return restoredSettings.defaultGroupId
  } catch (error) {
    await conn.rollback()
    await removeMaterialFiles(writtenPaths)
    throw error
  }
}

const accessCommands = {
  // 中文注释：是什么：access_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 access_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async access_status(_payload, req) {
    return {
      required: Boolean(accessConfig?.required),
      authenticated: verifyAccessToken(requestAccessToken(req)),
    }
  },

  // 中文注释：是什么：verify_access 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verify_access 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async verify_access(payload, req) {
    assertAccessNotLocked(req)
    if (!accessConfig?.required) {
      return { token: issueAccessToken(), message: '无需访问密码' }
    }
    if (!verifyAccessPassword(payload.password)) {
      recordAccessFailure(req)
      const error = new Error('访问密码不正确')
      error.statusCode = 401
      throw error
    }
    clearAccessFailures(req)
    return {
      token: issueAccessToken(),
      message: '验证成功',
    }
  },
}

const appCommands = {
  // 中文注释：是什么：load_app_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_app_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_app_data(payload) {
    return appData(payload.groupId ?? null, {
      materialQuery: payload.materialQuery,
      historyQuery: payload.historyQuery,
    })
  },
}

const opsCommands = {
  // 中文注释：是什么：load_recycle_bin 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_recycle_bin 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_recycle_bin(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => loadRecycleBin(conn, payload.limit))
  },

  // 中文注释：是什么：restore_recycle_entry 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restore_recycle_entry 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async restore_recycle_entry(payload, req) {
    const targetType = `${payload.targetType ?? ''}`.trim()
    const targetId = Number(payload.targetId)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      await conn.beginTransaction()
      try {
        const restoredCount = await restoreRecycleEntry(conn, targetType, targetId)
        if (!restoredCount) throw new Error('回收站条目不存在或已恢复')
        await writeOperationJournal(conn, {
          action: 'restore_recycle_entry',
          targetType,
          actorLabel: actor,
          reversible: false,
          summary: `恢复回收站条目：${targetType}#${targetId}`,
          payload: { targetType, targetId },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '已从回收站恢复',
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  // 中文注释：是什么：load_operation_journal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_operation_journal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_operation_journal(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => loadOperationJournal(conn, payload.limit))
  },

  // 中文注释：是什么：undo_operation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undo_operation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async undo_operation(payload, req) {
    const operationId = Number(payload.operationId)
    if (!operationId) throw new Error('操作记录不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const result = await undoOperation(conn, operationId, actorLabel(req, payload))
      return {
        message: result.message,
        data: await appData(payload.groupId ?? result.defaultGroupId ?? null),
      }
    })
  },

  // 中文注释：是什么：load_material_versions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_material_versions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_material_versions(payload) {
    const targetType = `${payload.targetType ?? 'material_item'}`.trim().slice(0, 40)
    const targetId = Number(payload.targetId)
    const limit = boundedPositiveInteger(payload.limit, 30, 80)
    if (!targetId) throw new Error('版本记录目标不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.execute(
        `SELECT id, target_type, target_id, action, operation_key, actor_label, before_json, after_json,
           DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM data_versions
         WHERE target_type = ? AND target_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ${limit}`,
        [targetType, targetId],
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return rows.map((row) => ({
        id: Number(row.id),
        targetType: row.target_type,
        targetId: Number(row.target_id),
        action: row.action,
        operationKey: row.operation_key,
        actorLabel: row.actor_label,
        before: parseJsonObject(row.before_json),
        after: parseJsonObject(row.after_json),
        createdAt: row.created_at,
      }))
    })
  },

  // 中文注释：是什么：run_media_consistency_check 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 run_media_consistency_check 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async run_media_consistency_check(payload, req) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const report = await runMediaConsistencyCheck(conn)
      await writeOperationJournal(conn, {
        action: 'run_media_consistency_check',
        targetType: 'media',
        actorLabel: actorLabel(req, payload),
        reversible: false,
        summary: `媒体巡检：缺失 ${report.missingCount}，孤儿 ${report.orphanCount}`,
        after: report,
      })
      return report
    })
  },
}

const importCommands = {
  // 中文注释：是什么：check_import_capacity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 check_import_capacity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async check_import_capacity(payload) {
    return importStorageStatus(numberOrZero(payload.estimatedBytes ?? payload.requiredBytes))
  },

  // 中文注释：是什么：list_import_sessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 list_import_sessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async list_import_sessions(payload) {
    const limit = boundedPositiveInteger(payload.limit, 30, 100)
    const searchTerm = `${payload.searchTerm ?? ''}`.trim().toLowerCase().slice(0, 120)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const params = []
      let searchSql = ''
      if (searchTerm) {
        const keyword = historyLikePattern(searchTerm)
        searchSql = ` AND (
          CAST(s.id AS CHAR) LIKE ? ESCAPE '\\\\'
          OR LOWER(s.session_key) LIKE ? ESCAPE '\\\\'
          OR LOWER(s.status) LIKE ? ESCAPE '\\\\'
          OR LOWER(COALESCE(s.source_file_name, '')) LIKE ? ESCAPE '\\\\'
          OR LOWER(COALESCE(s.source_file_hash, '')) LIKE ? ESCAPE '\\\\'
          OR LOWER(COALESCE(g.name, '')) LIKE ? ESCAPE '\\\\'
          OR EXISTS (
            SELECT 1
            FROM import_items ii
            WHERE ii.session_id = s.id
              AND (
                LOWER(ii.client_item_id) LIKE ? ESCAPE '\\\\'
                OR LOWER(ii.status) LIKE ? ESCAPE '\\\\'
                OR LOWER(COALESCE(ii.title, '')) LIKE ? ESCAPE '\\\\'
                OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE ? ESCAPE '\\\\'
                OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
                OR CAST(COALESCE(ii.material_item_id, 0) AS CHAR) LIKE ? ESCAPE '\\\\'
              )
          )
        )`
        params.push(keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword)
      }
      const [sessionRows] = await conn.query(
        `SELECT
           s.*,
           g.name AS target_group_name,
           DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
           DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
           DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
           DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
           DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
           DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
           DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
           DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
         FROM import_sessions s
         LEFT JOIN material_groups g ON g.id = s.target_group_id
         WHERE s.deleted_at IS NULL
           ${searchSql}
         ORDER BY s.updated_at DESC, s.id DESC
         LIMIT ${limit}`,
        params,
      )
      const sessions = sessionRows.map(importSessionFromRow)
      if (!sessions.length) return []
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const ids = sessions.map((session) => session.id)
      const [itemRows] = await conn.query(
        `SELECT
           *,
           DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
           DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
         FROM import_items
         WHERE session_id IN (${ids.map(
           /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
           () => '?').join(',')})
         ORDER BY session_id ASC, sort_order ASC, id ASC`,
        ids,
      )
      const itemsBySession = new Map()
      for (const item of itemRows.map(importItemFromRow)) {
        const list = itemsBySession.get(item.sessionId) ?? []
        list.push(item)
        itemsBySession.set(item.sessionId, list)
      }
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return sessions.map((session) => ({
        ...session,
        items: itemsBySession.get(session.id) ?? [],
      }))
    })
  },

  // 中文注释：是什么：create_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async create_import_session(payload) {
    const sessionKey = normalizeSessionKey(payload.sessionKey)
    const targetGroupId = Number(payload.targetGroupId)
    const sourceFileName = `${payload.sourceFileName ?? ''}`.trim().slice(0, 255) || null
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      if (targetGroupId && !(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
      await conn.execute(
        `INSERT INTO import_sessions
          (session_key, target_group_id, status, source_type, source_file_name, source_file_size,
           source_file_hash, config_json, target_policy_json, total_count, estimated_bytes, checkpoint_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           target_group_id = VALUES(target_group_id),
           status = VALUES(status),
           source_type = VALUES(source_type),
           source_file_name = VALUES(source_file_name),
           source_file_size = VALUES(source_file_size),
           source_file_hash = VALUES(source_file_hash),
           config_json = VALUES(config_json),
           target_policy_json = VALUES(target_policy_json),
           total_count = VALUES(total_count),
           estimated_bytes = VALUES(estimated_bytes),
           checkpoint_json = VALUES(checkpoint_json),
           deleted_at = NULL`,
        [
          sessionKey,
          targetGroupId || null,
          normalizeImportStatus(payload.status, 'pending'),
          normalizeImportSourceType(payload.sourceType),
          sourceFileName,
          numberOrZero(payload.sourceFileSize),
          `${payload.sourceFileHash ?? ''}`.trim().slice(0, 64) || null,
          jsonText(payload.config),
          jsonText(payload.targetPolicy),
          numberOrZero(payload.totalCount),
          numberOrZero(payload.estimatedBytes),
          jsonText(payload.checkpoint),
        ],
      )
      const [rows] = await conn.execute('SELECT id, status FROM import_sessions WHERE session_key = ? LIMIT 1', [sessionKey])
      const sessionId = Number(rows[0].id)
      await writeImportAudit(conn, sessionId, 'create', null, rows[0].status, payload)
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：stage_import_item_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stage_import_item_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async stage_import_item_asset(payload) {
    const sessionId = Number(payload.sessionId)
    const clientItemId = `${payload.clientItemId ?? ''}`.trim().slice(0, 120)
    const assetIndex = numberOrZero(payload.assetIndex)
    if (!sessionId || !clientItemId) throw new Error('导入明细不存在')
    const image = decodeImageUpload({
      fileName: payload.fileName,
      mimeType: payload.mimeType,
      dataBase64: payload.dataBase64,
      thumbnailMimeType: payload.thumbnailMimeType,
      thumbnailDataBase64: payload.thumbnailDataBase64,
    })
    const capacity = await importStorageStatus(image.buffer.length + (image.thumbnail?.buffer.length ?? 0))
    if (!capacity.ok) throw new Error(capacity.warning)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const session = await loadImportSession(conn, sessionId)
      const [itemRows] = await conn.execute(
        'SELECT id FROM import_items WHERE session_id = ? AND client_item_id = ? LIMIT 1',
        [sessionId, clientItemId],
      )
      if (!itemRows.length) throw new Error('导入明细不存在')
      const itemId = Number(itemRows[0].id)
      const relativePath = importStagingRelativePath(session.sessionKey, clientItemId, assetIndex, image)
      const thumbnailRelativePath = image.thumbnail
        ? importStagingRelativePath(session.sessionKey, clientItemId, assetIndex, {
            hash: image.thumbnail.hash,
            mimeType: image.thumbnail.mimeType,
          }, 'thumb')
        : null
      const absolutePath = resolveImportStagingPath(relativePath)
      const writtenPaths = [relativePath, thumbnailRelativePath].filter(Boolean)
      let committed = false
      try {
        await mkdir(path.dirname(absolutePath), { recursive: true })
        await writeFile(absolutePath, image.buffer)
        if (image.thumbnail && thumbnailRelativePath) {
          await writeFile(resolveImportStagingPath(thumbnailRelativePath), image.thumbnail.buffer)
        }
        await conn.beginTransaction()
        const [oldRows] = await conn.execute(
          'SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = ? AND client_item_id = ? AND asset_index = ?',
          [sessionId, clientItemId, assetIndex],
        )
        await conn.execute(
          `INSERT INTO import_item_assets
            (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size,
             content_hash, staging_file_path, thumbnail_staging_file_path, thumbnail_mime_type,
             thumbnail_size, image_width, image_height)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             item_id = VALUES(item_id),
             file_name = VALUES(file_name),
             mime_type = VALUES(mime_type),
             file_size = VALUES(file_size),
             content_hash = VALUES(content_hash),
             staging_file_path = VALUES(staging_file_path),
             thumbnail_staging_file_path = VALUES(thumbnail_staging_file_path),
             thumbnail_mime_type = VALUES(thumbnail_mime_type),
             thumbnail_size = VALUES(thumbnail_size),
             image_width = VALUES(image_width),
             image_height = VALUES(image_height)`,
          [
            sessionId,
            itemId,
            clientItemId,
            assetIndex,
            image.fileName,
            image.mimeType,
            image.buffer.length,
            image.hash,
            relativePath,
            thumbnailRelativePath,
            image.thumbnail?.mimeType ?? null,
            image.thumbnail?.buffer.length ?? 0,
            numberOrZero(payload.imageWidth) || null,
            numberOrZero(payload.imageHeight) || null,
          ],
        )
        await conn.execute(
          `UPDATE import_items
           SET status = 'uploaded',
               staging_file_path = COALESCE(staging_file_path, ?),
               compressed_size = GREATEST(compressed_size, ?)
           WHERE id = ?`,
          [relativePath, image.buffer.length, itemId],
        )
        await writeImportAudit(conn, sessionId, 'stage_asset', null, 'uploaded', {
          clientItemId, assetIndex, fileName: image.fileName, fileSize: image.buffer.length,
        }, itemId)
        await conn.commit()
        committed = true
        await removeImportStagingFiles(
          oldRows
            // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .flatMap((row) => [row.staging_file_path, row.thumbnail_staging_file_path])
            // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .filter((filePath) => filePath && filePath !== relativePath && filePath !== thumbnailRelativePath),
        )
        return { clientItemId, assetIndex, fileName: image.fileName, mimeType: image.mimeType, fileSize: image.buffer.length, contentHash: image.hash, stagingFilePath: relativePath }
      } catch (error) {
        if (!committed) await Promise.allSettled([conn.rollback(), removeImportStagingFiles(writtenPaths)])
        throw error
      }
    })
  },

  // 中文注释：是什么：get_import_item_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 get_import_item_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async get_import_item_asset(payload) {
    const sessionId = Number(payload.sessionId)
    const clientItemId = `${payload.clientItemId ?? ''}`.trim().slice(0, 120)
    if (!sessionId || !clientItemId) throw new Error('导入明细不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await loadImportSession(conn, sessionId)
      const [rows] = await conn.execute(
        `SELECT file_name, mime_type, file_size, content_hash, staging_file_path, asset_index
         FROM import_item_assets
         WHERE session_id = ? AND client_item_id = ?
         ORDER BY asset_index ASC, id ASC`,
        [sessionId, clientItemId],
      )
      return {
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        assets: await Promise.all(rows.map(async (row) => ({
          fileName: row.file_name,
          mimeType: row.mime_type,
          fileSize: Number(row.file_size ?? 0),
          contentHash: row.content_hash ?? '',
          assetIndex: Number(row.asset_index ?? 0),
          dataUrl: `data:${row.mime_type};base64,${(await readFile(resolveImportStagingPath(row.staging_file_path))).toString('base64')}`,
        }))),
      }
    })
  },

  // 中文注释：是什么：cleanup_import_session_staging 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup_import_session_staging 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async cleanup_import_session_staging(payload) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await loadImportSession(conn, sessionId)
      await removeImportSessionStaging(conn, sessionId)
      await cleanupExpiredImportStaging()
      await writeImportAudit(conn, sessionId, 'cleanup_staging', null, null, null)
      return { ok: true }
    })
  },

  // 中文注释：是什么：cleanup_import_sessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup_import_sessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async cleanup_import_sessions(payload) {
    const statuses = normalizeImportCleanupStatuses(payload.statuses)
    const olderThanDays = numberOrZero(payload.olderThanDays)
    const includeStaging = payload.includeStaging !== false
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const params = [...statuses]
      const where = [
        'deleted_at IS NULL',
        `status IN (${statuses.map(
          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          () => '?').join(',')})`,
      ]
      if (olderThanDays) {
        where.push('updated_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)')
        params.push(olderThanDays)
      }
      const [rows] = await conn.query(
        `SELECT id FROM import_sessions WHERE ${where.join(' AND ')} ORDER BY updated_at ASC, id ASC`,
        params,
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const sessionIds = rows.map((row) => Number(row.id)).filter(Boolean)
      if (!sessionIds.length) {
        return { deletedCount: 0, message: '没有可清理的导入任务' }
      }
      if (includeStaging) {
        for (const sessionId of sessionIds) await removeImportSessionStaging(conn, sessionId)
      }
      await conn.query(
        `UPDATE import_sessions
         SET deleted_at = CURRENT_TIMESTAMP,
             locked_by = NULL,
             locked_at = NULL,
             heartbeat_at = NULL
         WHERE id IN (${sessionIds.map(
           /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
           () => '?').join(',')})`,
        sessionIds,
      )
      for (const sessionId of sessionIds) {
        await writeImportAudit(conn, sessionId, 'cleanup_session', null, null, {
          statuses,
          olderThanDays,
          includeStaging,
        })
      }
      return {
        deletedCount: sessionIds.length,
        message: `已清理 ${sessionIds.length} 个导入任务`,
      }
    })
  },

  // 中文注释：是什么：enqueue_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 enqueue_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async enqueue_import_session(payload) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const current = await loadImportSession(conn, sessionId)
      await conn.execute(
        `UPDATE import_sessions
         SET status = 'queued',
             priority = ?,
             pause_requested = 0,
             cancel_requested = 0,
             locked_by = NULL,
             locked_at = NULL,
             heartbeat_at = NULL,
             error_message = NULL,
             next_retry_at = NULL
         WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
        [numberOrZero(payload.priority), sessionId],
      )
      await writeImportAudit(conn, sessionId, 'enqueue', current.status, 'queued', payload)
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：update_import_session_priority 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_session_priority 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_import_session_priority(payload) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const current = await loadImportSession(conn, sessionId)
      const priority = numberOrZero(payload.priority)
      await conn.execute(
        "UPDATE import_sessions SET priority = ? WHERE id = ? AND status NOT IN ('completed', 'rolled_back')",
        [priority, sessionId],
      )
      await writeImportAudit(conn, sessionId, 'update_priority', current.status, current.status, { priority })
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：pause_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pause_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async pause_import_session(payload) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const current = await loadImportSession(conn, sessionId)
      await conn.execute(
        "UPDATE import_sessions SET status = 'paused', pause_requested = 1, locked_by = NULL, locked_at = NULL WHERE id = ? AND status NOT IN ('completed', 'rolled_back')",
        [sessionId],
      )
      await writeImportAudit(conn, sessionId, 'pause', current.status, 'paused', payload)
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：cancel_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancel_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async cancel_import_session(payload) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const current = await loadImportSession(conn, sessionId)
      await conn.execute(
        `UPDATE import_sessions
         SET status = 'cancelled',
             cancel_requested = 1,
             locked_by = NULL,
             locked_at = NULL,
             completed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
        [sessionId],
      )
      await writeImportAudit(conn, sessionId, 'cancel', current.status, 'cancelled', payload)
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：retry_failed_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retry_failed_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async retry_failed_import_items(payload) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const current = await loadImportSession(conn, sessionId)
      await conn.execute(
        "UPDATE import_items SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END, error_message = NULL WHERE session_id = ? AND status = 'failed'",
        [sessionId],
      )
      await conn.execute(
        `UPDATE import_sessions
         SET status = 'queued',
             failed_count = 0,
             error_message = NULL,
             pause_requested = 0,
             cancel_requested = 0,
             retry_count = retry_count + 1,
             next_retry_at = NULL,
             completed_at = NULL
         WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
        [sessionId],
      )
      await writeImportAudit(conn, sessionId, 'retry_failed', current.status, 'queued', payload)
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：retry_import_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retry_import_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async retry_import_item(payload) {
    const sessionId = Number(payload.sessionId)
    const itemId = Number(payload.itemId)
    if (!sessionId || !itemId) throw new Error('导入明细不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const current = await loadImportSession(conn, sessionId)
      const [result] = await conn.execute(
        `UPDATE import_items
         SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END,
             error_message = NULL
         WHERE session_id = ? AND id = ? AND status = 'failed'`,
        [sessionId, itemId],
      )
      if (!Number(result.affectedRows ?? 0)) throw new Error('该失败项已不存在或不需要重试')
      const [countRows] = await conn.execute(
        "SELECT COUNT(*) AS failed_count FROM import_items WHERE session_id = ? AND status = 'failed'",
        [sessionId],
      )
      const failedCount = Number(countRows[0]?.failed_count ?? 0)
      await conn.execute(
        `UPDATE import_sessions
         SET status = 'queued',
             failed_count = ?,
             error_message = CASE WHEN ? = 0 THEN NULL ELSE error_message END,
             pause_requested = 0,
             cancel_requested = 0,
             retry_count = retry_count + 1,
             next_retry_at = NULL,
             completed_at = NULL
         WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
        [failedCount, failedCount, sessionId],
      )
      await writeImportAudit(conn, sessionId, 'retry_item', current.status, 'queued', {
        ...payload,
        failedCount,
      })
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：commit_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commit_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async commit_import_session(payload, req) {
    const sessionId = Number(payload.sessionId)
    const requestedClientIds = Array.isArray(payload.clientItemIds)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      ? payload.clientItemIds.map((id) => `${id}`.trim().slice(0, 120)).filter(Boolean)
      : []
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const session = await loadImportSession(conn, sessionId)
      const requestId = normalizeClientRequestId(
        payload.requestId ?? `${session.sessionKey}-commit`,
      )
      const defaultGroupId = Number(payload.defaultGroupId) || session.targetGroupId || null
      const params = [sessionId]
      const filter = requestedClientIds.length
        ? ` AND client_item_id IN (${requestedClientIds.map(
          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          () => '?').join(',')})`
        : ''
      params.push(...requestedClientIds)
      const [rows] = await conn.query(
        `SELECT *
         FROM import_items
         WHERE session_id = ?
           AND status NOT IN ('saved', 'skipped', 'rolled_back')
           ${filter}
         ORDER BY sort_order ASC, id ASC`,
        params,
      )
      if (!rows.length) {
        return {
          message: '没有需要继续保存的导入项',
          data: await appData(defaultGroupId),
          savedItems: [],
          skippedItems: [],
          failedItems: [],
          savedCount: session.savedCount,
          skippedCount: session.skippedCount,
          failedCount: session.failedCount,
        }
      }

      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const items = rows.map((row) => importItemFromRow(row, { includeTextContent: true }))
      const assetsByClientId = await loadImportAssets(
        conn,
        sessionId,
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        requestedClientIds.length ? requestedClientIds : items.map((item) => item.clientItemId),
      )
      const targetGroupIds = [
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ...new Set(items.map((item) => item.targetGroupId || defaultGroupId).filter(Boolean)),
      ]
      for (const groupId of targetGroupIds) {
        if (!(await groupExists(conn, groupId))) throw new Error(`目标素材库不存在：${groupId}`)
      }

      const seenByGroup = new Map()
      for (const groupId of targetGroupIds) {
        const [hashRows] = await conn.execute(
          'SELECT content_hash FROM material_items WHERE group_id = ? AND content_hash IS NOT NULL AND deleted_at IS NULL',
          [groupId],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        seenByGroup.set(groupId, new Set(hashRows.map((row) => row.content_hash)))
      }

      const savedItems = []
      const skippedItems = []
      const failedItems = []
      const touchedGroups = new Set()
      const writtenPaths = []
      let committed = false
      await conn.beginTransaction()
      try {
        await conn.execute(
          "UPDATE import_sessions SET status = 'running', started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = ?",
          [sessionId],
        )
        for (const item of items) {
          const targetGroupId = item.targetGroupId || defaultGroupId
          const itemWrittenPaths = []
          let itemId = 0
          let createdMaterialItem = false
          try {
            if (!targetGroupId) throw new Error('导入项缺少目标素材库')
            const stagedAssets = assetsByClientId.get(item.clientItemId) ?? []
            const needsImage = item.itemType !== 'text'
            if (needsImage && !stagedAssets.length) throw new Error('图片暂存文件缺失，请重新导入该项')
            const images = []
            for (const asset of stagedAssets) {
              images.push(await stagedAssetToMaterialImage(asset))
            }
            const text = `${item.textContent ?? item.textPreview ?? ''}`.trim()
            if (!text && !images.length) {
              await conn.execute(
                "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = ?",
                [item.id],
              )
              skippedItems.push({ clientItemId: item.clientItemId, status: 'skipped', targetGroupId })
              continue
            }

            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            const imageHashes = images.map((image) => image.hash)
            const itemType = materialItemType(text, images.length)
            const title = materialTitle(item.title, text, images)
            const value = materialValue(text, images)
            const contentHash = sha256(JSON.stringify({ text, imageHashes }))
            const sourceMeta = item.sourceMeta ?? {}
            const tags = normalizeTags(
              [...(item.tags ?? []), ...importSourceTags(sourceMeta)],
              title,
              value,
            )
            const seen = seenByGroup.get(targetGroupId) ?? new Set()
            if (payload.autoDeduplicate !== false && seen.has(contentHash)) {
              await conn.execute(
                "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = ?",
                [item.id],
              )
              skippedItems.push({ clientItemId: item.clientItemId, status: 'skipped', targetGroupId })
              continue
            }
            seen.add(contentHash)
            seenByGroup.set(targetGroupId, seen)

            const requestHash = requestId
              ? sha256(JSON.stringify({ sessionId, targetGroupId, clientItemId: item.clientItemId, contentHash }))
              : ''
            try {
              const [result] = await conn.execute(
                `INSERT INTO material_items
                  (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
                   source_meta_json, import_session_id, client_request_id, client_request_hash, client_request_index)
                 VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)`,
                [
                  targetGroupId,
                  itemType,
                  title,
                  value,
                  JSON.stringify(tags),
                  contentHash,
                  jsonText({
                    ...sourceMeta,
                    importSessionId: sessionId,
                    importSessionKey: session.sessionKey,
                    sourceFileName: session.sourceFileName,
                  }),
                  sessionId,
                  requestId || null,
                  requestHash || null,
                  requestId ? item.sortOrder : null,
                ],
              )
              itemId = Number(result.insertId)
              createdMaterialItem = true
            } catch (error) {
              if (error?.code !== 'ER_DUP_ENTRY') throw error
              const [existingRows] = await conn.execute(
                `SELECT id
                 FROM material_items
                 WHERE client_request_id = ? AND client_request_index = ?
                 LIMIT 1`,
                [requestId, item.sortOrder],
              )
              itemId = Number(existingRows[0]?.id ?? 0)
              if (!itemId) throw error
            }

            const { writtenPaths: savedAssetPaths } = await insertMaterialAssetsFromImages(conn, itemId, images, sourceMeta)
            itemWrittenPaths.push(...savedAssetPaths)
            writtenPaths.push(...savedAssetPaths)
            await syncItemTags(conn, 'material', itemId, tags)
            await conn.execute(
              "UPDATE import_items SET status = 'saved', material_item_id = ?, target_group_id = ?, error_message = NULL WHERE id = ?",
              [itemId, targetGroupId, item.id],
            )
            touchedGroups.add(targetGroupId)
            savedItems.push({ clientItemId: item.clientItemId, materialItemId: itemId, status: 'saved', targetGroupId })
          } catch (error) {
            const message = errorMessage(error)
            if (itemId && createdMaterialItem) {
              await conn.execute('DELETE FROM material_items WHERE id = ?', [itemId])
            }
            if (itemWrittenPaths.length) {
              await removeMaterialFiles(itemWrittenPaths)
            }
            await conn.execute(
              "UPDATE import_items SET status = 'failed', error_message = ?, retry_count = retry_count + 1 WHERE id = ?",
              [message.slice(0, 2000), item.id],
            )
            failedItems.push({ clientItemId: item.clientItemId, status: 'failed', errorMessage: message })
          }
        }

        const [countRows] = await conn.execute(
          `SELECT
             SUM(status = 'saved') AS saved_count,
             SUM(status = 'skipped') AS skipped_count,
             SUM(status = 'failed') AS failed_count,
             SUM(status NOT IN ('saved', 'skipped', 'rolled_back')) AS remaining_count
           FROM import_items
           WHERE session_id = ?`,
          [sessionId],
        )
        const savedCount = Number(countRows[0]?.saved_count ?? 0)
        const skippedCount = Number(countRows[0]?.skipped_count ?? 0)
        const failedCount = Number(countRows[0]?.failed_count ?? 0)
        const remainingCount = Number(countRows[0]?.remaining_count ?? 0)
        const nextStatus = remainingCount === 0 && failedCount === 0 ? 'completed' : failedItems.length ? 'failed' : 'running'
        await conn.execute(
          `UPDATE import_sessions
           SET status = ?,
               uploaded_count = GREATEST(uploaded_count, ?),
               saved_count = ?,
               skipped_count = ?,
               failed_count = ?,
               checkpoint_json = ?,
               error_message = ?,
               locked_by = CASE WHEN ? = 'running' THEN locked_by ELSE NULL END,
               locked_at = CASE WHEN ? = 'running' THEN locked_at ELSE NULL END,
               heartbeat_at = CASE WHEN ? = 'running' THEN heartbeat_at ELSE NULL END,
               completed_at = CASE WHEN ? IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE completed_at END
           WHERE id = ?`,
          [
            nextStatus,
            savedCount + skippedCount + failedCount,
            savedCount,
            skippedCount,
            failedCount,
            jsonText({ savedCount, skippedCount, failedCount, remainingCount }),
            failedItems[0]?.errorMessage?.slice(0, 2000) ?? null,
            nextStatus,
            nextStatus,
            nextStatus,
            nextStatus,
            sessionId,
          ],
        )
        await writeImportAudit(conn, sessionId, 'commit', session.status, nextStatus, {
          requestedCount: items.length,
          savedCount: savedItems.length,
          skippedCount: skippedItems.length,
          failedCount: failedItems.length,
        })
        if (savedItems.length) {
          await writeOperationJournal(conn, {
            action: 'commit_import_session',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `导入保存 ${savedItems.length} 条素材`,
            payload: { sessionId, sessionKey: session.sessionKey },
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            after: { itemIds: savedItems.map((item) => item.materialItemId).filter(Boolean) },
          })
        }
        for (const groupId of touchedGroups) await syncMaterialGroupTags(conn, groupId)
        await conn.commit()
        committed = true
        // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        if (savedItems.length) await Promise.resolve().then(() => clearMediaRuntimeCaches('material')).catch((error) => console.warn(`[import-session] 素材缓存清理失败：${errorMessage(error)}`))
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        if (nextStatus === 'completed') await removeImportSessionStaging(conn, sessionId).catch((error) => console.warn(`[import-session] 暂存清理失败：${errorMessage(error)}`))
        return {
          message: failedItems.length
            ? `已保存 ${savedItems.length} 条，跳过 ${skippedItems.length} 条，失败 ${failedItems.length} 条`
            : `已保存 ${savedItems.length} 条，跳过 ${skippedItems.length} 条`,
          data: await appData(defaultGroupId),
          savedItems,
          skippedItems,
          failedItems,
          savedCount,
          skippedCount,
          failedCount,
        }
      } catch (error) {
        if (!committed) {
          await conn.rollback()
          await removeMaterialFiles(writtenPaths)
        }
        throw error
      }
    })
  },

  // 中文注释：是什么：upsert_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upsert_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async upsert_import_items(payload) {
    const sessionId = Number(payload.sessionId)
    const items = Array.isArray(payload.items) ? payload.items : []
    if (!sessionId) throw new Error('导入任务不存在')
    if (!items.length) return { savedCount: 0 }
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await loadImportSession(conn, sessionId)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const values = items.map((item, index) => {
        const textContent = `${item.text ?? item.textPreview ?? ''}`.trim()
        const textPreview = importTextPreview(item.textPreview || textContent)
        return [
          sessionId,
          `${item.clientItemId ?? ''}`.trim().slice(0, 120) || `item-${index}`,
          Number(item.targetGroupId) || null,
          normalizeImportItemStatus(item.status),
          normalizeImportItemType(item.itemType),
          optionalTitle(item.title),
          textPreview || null,
          textContent || null,
          JSON.stringify(normalizeTags(item.tags)),
          jsonText(item.sourceMeta),
          `${item.contentHash ?? ''}`.trim().slice(0, 64) || null,
          `${item.perceptualHash ?? ''}`.trim().slice(0, 80) || null,
          numberOrZero(item.imageWidth) || null,
          numberOrZero(item.imageHeight) || null,
          numberOrZero(item.originalSize),
          numberOrZero(item.compressedSize),
          `${item.stagingFilePath ?? ''}`.trim().slice(0, 512) || null,
          Number(item.materialItemId) || null,
          `${item.errorMessage ?? ''}`.trim().slice(0, 2000) || null,
          numberOrZero(item.retryCount),
          Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : index,
        ]
      })
      await conn.query(
        `INSERT INTO import_items
          (session_id, client_item_id, target_group_id, status, item_type, title, text_preview, text_content, tags_json,
           source_meta_json, content_hash, perceptual_hash, image_width, image_height, original_size,
           compressed_size, staging_file_path, material_item_id, error_message, retry_count, sort_order)
         VALUES ?
         ON DUPLICATE KEY UPDATE
           target_group_id = VALUES(target_group_id),
           status = VALUES(status),
           item_type = VALUES(item_type),
           title = VALUES(title),
           text_preview = VALUES(text_preview),
           text_content = VALUES(text_content),
           tags_json = VALUES(tags_json),
           source_meta_json = VALUES(source_meta_json),
           content_hash = VALUES(content_hash),
           perceptual_hash = VALUES(perceptual_hash),
           image_width = VALUES(image_width),
           image_height = VALUES(image_height),
           original_size = VALUES(original_size),
           compressed_size = VALUES(compressed_size),
           staging_file_path = VALUES(staging_file_path),
           material_item_id = VALUES(material_item_id),
           error_message = VALUES(error_message),
           retry_count = VALUES(retry_count),
           sort_order = VALUES(sort_order)`,
        [values],
      )
      await writeImportAudit(conn, sessionId, 'upsert_items', null, null, { count: items.length })
      return { savedCount: values.length }
    })
  },

  // 中文注释：是什么：update_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_import_session(payload) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const current = await loadImportSession(conn, sessionId)
      const nextStatus = normalizeImportStatus(payload.status, current.status)
      await conn.execute(
        `UPDATE import_sessions
         SET status = ?,
             prepared_count = ?,
             uploaded_count = ?,
             saved_count = ?,
             skipped_count = ?,
             failed_count = ?,
             checkpoint_json = ?,
             error_message = ?,
             started_at = CASE WHEN ? = 'running' AND started_at IS NULL THEN CURRENT_TIMESTAMP ELSE started_at END,
             completed_at = CASE WHEN ? IN ('completed', 'cancelled', 'failed', 'rolled_back') THEN CURRENT_TIMESTAMP ELSE completed_at END
         WHERE id = ?`,
        [
          nextStatus,
          numberOrZero(payload.preparedCount ?? current.preparedCount),
          numberOrZero(payload.uploadedCount ?? current.uploadedCount),
          numberOrZero(payload.savedCount ?? current.savedCount),
          numberOrZero(payload.skippedCount ?? current.skippedCount),
          numberOrZero(payload.failedCount ?? current.failedCount),
          payload.checkpoint === undefined ? jsonText(current.checkpoint) : jsonText(payload.checkpoint),
          `${payload.errorMessage ?? current.errorMessage ?? ''}`.trim().slice(0, 2000) || null,
          nextStatus,
          nextStatus,
          sessionId,
        ],
      )
      await writeImportAudit(conn, sessionId, 'update_session', current.status, nextStatus, payload)
      return loadImportSession(conn, sessionId)
    })
  },

  // 中文注释：是什么：update_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_import_items(payload) {
    const sessionId = Number(payload.sessionId)
    const items = Array.isArray(payload.items) ? payload.items : []
    if (!sessionId) throw new Error('导入任务不存在')
    if (!items.length) return { updatedCount: 0 }
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await loadImportSession(conn, sessionId)
      let updatedCount = 0
      for (const item of items) {
        const clientItemId = `${item.clientItemId ?? ''}`.trim().slice(0, 120)
        if (!clientItemId) continue
        const status = normalizeImportItemStatus(item.status)
        const [result] = await conn.execute(
          `UPDATE import_items
           SET status = ?,
               material_item_id = ?,
               target_group_id = COALESCE(?, target_group_id),
               error_message = ?,
               retry_count = retry_count + ?
           WHERE session_id = ? AND client_item_id = ?`,
          [
            status,
            Number(item.materialItemId) || null,
            Number(item.targetGroupId) || null,
            `${item.errorMessage ?? ''}`.trim().slice(0, 2000) || null,
            numberOrZero(item.retryDelta),
            sessionId,
            clientItemId,
          ],
        )
        updatedCount += Number(result.affectedRows ?? 0)
      }
      await writeImportAudit(conn, sessionId, 'update_items', null, null, { count: updatedCount })
      return { updatedCount }
    })
  },

  // 中文注释：是什么：rollback_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rollback_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async rollback_import_session(payload, req) {
    const sessionId = Number(payload.sessionId)
    if (!sessionId) throw new Error('导入任务不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const session = await loadImportSession(conn, sessionId)
      const [itemRows] = await conn.execute(
        'SELECT material_item_id FROM import_items WHERE session_id = ? AND material_item_id IS NOT NULL',
        [sessionId],
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const ids = [...new Set(itemRows.map((row) => Number(row.material_item_id)).filter(Boolean))]
      let deletedCount = 0
      if (ids.length) {
        const before = await loadMaterialSnapshots(conn, ids)
        deletedCount = await softDeleteRows(conn, 'material_items', ids, actor)
        await writeOperationJournal(conn, {
          action: 'rollback_import_session',
          targetType: 'material_item',
          actorLabel: actor,
          summary: `撤回导入 ${deletedCount} 条素材`,
          payload: { sessionId, sessionKey: session.sessionKey },
          before: { itemIds: ids, items: before },
          after: { deletedAt: new Date().toISOString() },
        })
      }
      await conn.execute(
        "UPDATE import_items SET status = 'rolled_back' WHERE session_id = ? AND material_item_id IS NOT NULL",
        [sessionId],
      )
      await conn.execute(
        "UPDATE import_sessions SET status = 'rolled_back', completed_at = CURRENT_TIMESTAMP WHERE id = ?",
        [sessionId],
      )
      await removeImportSessionStaging(conn, sessionId)
      await writeImportAudit(conn, sessionId, 'rollback', session.status, 'rolled_back', { deletedCount })
      return {
        message: `已撤回 ${deletedCount} 条导入素材`,
        data: await appData(session.targetGroupId ?? null),
      }
    })
  },
}

const historyListCommands = {
  // 中文注释：是什么：load_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_history(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => loadHistory(conn, payload))
  },

  // 中文注释：是什么：load_history_page 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_page 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_history_page(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => loadHistoryPage(conn, payload))
  },
}

const appConfigCommands = {
  // 中文注释：是什么：initialize_database 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 initialize_database 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async initialize_database(payload) {
    const config = await mergeStoredPassword(payload.config)
    await ensureDatabase(config)
    await writeDbConfig(config)
    return appData(null)
  },

  // 中文注释：是什么：test_connection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 test_connection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async test_connection(payload) {
    try {
      return { ok: true, message: await testMysqlConnection(await mergeStoredPassword(payload.config)) }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  },

  // 中文注释：是什么：save_app_settings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_app_settings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async save_app_settings(payload) {
    const settings = { ...DEFAULT_SETTINGS, ...payload.settings }
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await saveSettingsToDb(conn, settings)
      await conn.execute('UPDATE memory_plans SET desired_retention = ? WHERE enabled = 1', [
        normalizeDesiredRetention(settings.memoryDesiredRetention),
      ])
      return appData(settings.defaultGroupId)
    })
  },
}

const materialGroupCommands = {
  // 中文注释：是什么：create_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async create_group(payload) {
    const name = nonEmptyName(payload.name, '素材库名称')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [result] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', [name])
      return {
        message: `已创建素材库：${name}`,
        data: await appData(Number(result.insertId)),
      }
    })
  },

  // 中文注释：是什么：rename_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rename_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async rename_group(payload) {
    const id = Number(payload.id)
    const name = nonEmptyName(payload.name, '素材库名称')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
      await conn.execute('UPDATE material_groups SET name = ? WHERE id = ?', [name, id])
      return {
        message: '素材库已重命名',
        data: await appData(id),
      }
    })
  },

  // 中文注释：是什么：save_group_display_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_group_display_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async save_group_display_config(payload) {
    const id = Number(payload.id)
    const displayConfig = normalizeGroupDisplayConfig(payload.displayConfig)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
      await conn.execute('UPDATE material_groups SET display_config_json = ? WHERE id = ?', [
        JSON.stringify(displayConfig),
        id,
      ])
      return {
        message: '素材库展示配置已保存',
        data: await appData(id),
      }
    })
  },

  // 中文注释：是什么：record_display_observation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_display_observation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async record_display_observation(payload) {
    const eventType = `${payload.eventType ?? ''}`.trim().slice(0, 40) || 'unknown'
    const itemKey = `${payload.itemKey ?? ''}`.trim().slice(0, 160) || null
    const kind = `${payload.kind ?? ''}`.trim().slice(0, 40) || null
    const preferredMode = `${payload.preferredMode ?? ''}`.trim().slice(0, 40) || null
    const layoutHint = `${payload.layoutHint ?? ''}`.trim().slice(0, 40) || null
    const qualityScore = Number.isFinite(Number(payload.qualityScore)) ? Math.round(Number(payload.qualityScore)) : null
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await conn.execute(
        `INSERT INTO display_observations
          (event_type, item_key, kind, preferred_mode, layout_hint, quality_score, risk_flags_json, rules_json, diagnostics_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          eventType,
          itemKey,
          kind,
          preferredMode,
          layoutHint,
          qualityScore,
          JSON.stringify(Array.isArray(payload.riskFlags) ? payload.riskFlags.slice(0, 40) : []),
          JSON.stringify(Array.isArray(payload.rules) ? payload.rules.slice(0, 40) : []),
          JSON.stringify(payload.diagnostics && typeof payload.diagnostics === 'object' ? payload.diagnostics : {}),
        ],
      )
      return { ok: true }
    })
  },

  // 中文注释：是什么：delete_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async delete_group(payload, req) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const [countRows] = await conn.query('SELECT COUNT(*) AS count FROM material_groups WHERE deleted_at IS NULL')
      if (Number(countRows[0]?.count ?? 0) <= 1) throw new Error('至少需要保留一个素材库')
      const [fallbackRows] = await conn.execute(
        'SELECT id FROM material_groups WHERE id <> ? AND deleted_at IS NULL ORDER BY id LIMIT 1',
        [id],
      )
      const fallbackGroupId = fallbackRows[0]?.id ? Number(fallbackRows[0].id) : null
      const [groupRows] = await conn.execute(
        'SELECT id, name FROM material_groups WHERE id = ? AND deleted_at IS NULL',
        [id],
      )
      if (!groupRows.length) throw new Error('素材库不存在')
      await conn.beginTransaction()
      try {
        const [result] = await conn.execute(
          'UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL',
          [actor, id],
        )
        if (result.affectedRows === 0) throw new Error('素材库不存在')
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
        if (Number(settings.defaultGroupId) === id) {
          await saveSettingsToDb(conn, {
            ...settings,
            defaultGroupId: fallbackGroupId,
          })
        }
        await writeOperationJournal(conn, {
          action: 'delete_group',
          targetType: 'material_group',
          actorLabel: actor,
          summary: `删除素材库：${groupRows[0].name}`,
          before: { groupIds: [id], groups: groupRows },
          after: { deletedAt: new Date().toISOString() },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '素材库已移入回收站',
        data: await appData(fallbackGroupId),
      }
    })
  },
}

const quoteCommands = {
  // 中文注释：是什么：create_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async create_quote_group(payload) {
    const name = nonEmptyName(payload.name, '语录库名称')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await conn.execute('INSERT INTO quote_groups (name) VALUES (?)', [name])
      return {
        message: `已创建语录库：${name}`,
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  // 中文注释：是什么：rename_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rename_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async rename_quote_group(payload) {
    const id = Number(payload.id)
    const name = nonEmptyName(payload.name, '语录库名称')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      if (!(await quoteGroupExists(conn, id))) throw new Error('语录库不存在')
      await conn.execute('UPDATE quote_groups SET name = ? WHERE id = ?', [name, id])
      return {
        message: '语录库已重命名',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  // 中文注释：是什么：delete_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async delete_quote_group(payload, req) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const [countRows] = await conn.query('SELECT COUNT(*) AS count FROM quote_groups WHERE deleted_at IS NULL')
      if (Number(countRows[0]?.count ?? 0) <= 1) throw new Error('至少需要保留一个语录库')
      const [groupRows] = await conn.execute(
        'SELECT id, name FROM quote_groups WHERE id = ? AND deleted_at IS NULL',
        [id],
      )
      if (!groupRows.length) throw new Error('语录库不存在')
      await conn.beginTransaction()
      try {
        const [result] = await conn.execute(
          'UPDATE quote_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL',
          [actor, id],
        )
        if (result.affectedRows === 0) throw new Error('语录库不存在')
        await writeOperationJournal(conn, {
          action: 'delete_quote_group',
          targetType: 'quote_group',
          actorLabel: actor,
          summary: `删除语录库：${groupRows[0].name}`,
          before: { groupIds: [id], groups: groupRows },
          after: { deletedAt: new Date().toISOString() },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '语录库已移入回收站',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  // 中文注释：是什么：add_quotes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_quotes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async add_quotes(payload, req) {
    const groupId = Number(payload.groupId)
    const lines = parseLines(payload.rawText)
    if (!lines.length) throw new Error('没有可保存的语录')

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      if (!(await quoteGroupExists(conn, groupId))) throw new Error('语录库不存在')

      let values = lines
      if (payload.autoDeduplicate) {
        const [existingRows] = await conn.execute(
          'SELECT value FROM quote_items WHERE group_id = ? AND deleted_at IS NULL',
          [groupId],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const seen = new Set(existingRows.map((row) => row.value))
        const seenInInput = new Set()
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        values = lines.filter((line) => {
          if (seen.has(line) || seenInInput.has(line)) return false
          seen.add(line)
          seenInInput.add(line)
          return true
        })
      }

      if (!values.length) {
        return {
          message: '没有新增语录，重复内容已跳过',
          data: await appData(payload.materialGroupId ?? null),
        }
      }

      let insertedIds = []
      await conn.beginTransaction()
      try {
        const [result] = await conn.query('INSERT INTO quote_items (group_id, value, tags_json) VALUES ?', [
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          values.map((value) => [groupId, value, JSON.stringify(extractTags(value))]),
        ])
        const firstId = Number(result.insertId ?? 0)
        insertedIds = firstId
          // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          ? Array.from({ length: Number(result.affectedRows ?? values.length) }, (_item, index) => firstId + index)
          : []
        await syncQuoteGroupTags(conn, groupId)
        await writeOperationJournal(conn, {
          action: 'add_quotes',
          targetType: 'quote_item',
          actorLabel: actor,
          summary: `新增 ${values.length} 条语录`,
          payload: { groupId },
          after: { itemIds: insertedIds },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }

      return {
        message: `已新增 ${values.length} 条语录`,
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  // 中文注释：是什么：update_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_quote(payload, req) {
    const id = Number(payload.id)
    const value = nonEmptyName(payload.value, '语录内容')
    const enabled = payload.enabled ? 1 : 0
    const weight = normalizedWeight(payload.weight ?? 1)
    const pinned = payload.pinned ? 1 : 0
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      await quoteGroupId(conn, id)
      const before = await loadQuoteSnapshots(conn, [id])
      await conn.beginTransaction()
      try {
        await conn.execute(
          'UPDATE quote_items SET value = ?, tags_json = ?, enabled = ?, weight = ?, pinned = ? WHERE id = ? AND deleted_at IS NULL',
          [value, JSON.stringify(extractTags(value)), enabled, weight, pinned, id],
        )
        await syncItemTags(conn, 'quote', id, extractTags(value))
        const after = await loadQuoteSnapshots(conn, [id])
        await writeDataVersion(conn, 'quote_item', id, 'update_quote', before[0] ?? null, after[0] ?? null, null, actor)
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '语录已更新',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  // 中文注释：是什么：record_quote_click 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_quote_click 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async record_quote_click(payload) {
    const id = Number(payload.id)
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('语录不存在')

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await quoteGroupId(conn, id)
      await conn.execute(
        `UPDATE quote_items
         SET click_count = click_count + 1,
             last_clicked_at = CURRENT_TIMESTAMP
         WHERE id = ? AND deleted_at IS NULL`,
        [id],
      )
      const [rows] = await conn.execute(
        `SELECT
           id,
           click_count,
           DATE_FORMAT(last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
         FROM quote_items
         WHERE id = ? AND deleted_at IS NULL`,
        [id],
      )
      const row = rows[0]
      if (!row) throw new Error('语录不存在')
      return {
        id: Number(row.id),
        clickCount: Number(row.click_count ?? 0),
        lastClickedAt: row.last_clicked_at ?? null,
      }
    })
  },

  // 中文注释：是什么：delete_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async delete_quote(payload, req) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      await quoteGroupId(conn, id)
      const before = await loadQuoteSnapshots(conn, [id])
      await conn.beginTransaction()
      try {
        const count = await softDeleteRows(conn, 'quote_items', [id], actor)
        if (!count) throw new Error('语录不存在')
        await writeOperationJournal(conn, {
          action: 'delete_quote',
          targetType: 'quote_item',
          actorLabel: actor,
          summary: '删除语录',
          before: { itemIds: [id], items: before },
          after: { deletedAt: new Date().toISOString() },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '语录已移入回收站',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },
}

const materialCommands = {
  // 中文注释：是什么：add_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async add_items(payload, req) {
    const groupId = Number(payload.groupId)
    const lines = parseLines(payload.rawText)
    if (!lines.length) throw new Error('没有可保存的素材')

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')

      let values = lines
      if (payload.autoDeduplicate) {
        const [existingRows] = await conn.execute(
          "SELECT value FROM material_items WHERE group_id = ? AND item_type = 'text' AND deleted_at IS NULL",
          [groupId],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const seen = new Set(existingRows.map((row) => row.value))
        const seenInInput = new Set()
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        values = lines.filter((line) => {
          if (seen.has(line) || seenInInput.has(line)) return false
          seen.add(line)
          seenInInput.add(line)
          return true
        })
      }

      if (!values.length) {
        return {
          message: '没有新增素材，重复内容已跳过',
          data: await appData(groupId),
        }
      }

      let insertedIds = []
      await conn.beginTransaction()
      try {
        const [result] = await conn.query(
          "INSERT INTO material_items (group_id, item_type, title, value, tags_json, content_hash) VALUES ?",
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          [values.map((value) => [groupId, 'text', null, value, JSON.stringify(extractTags(value)), null])],
        )
        const firstId = Number(result.insertId ?? 0)
        insertedIds = firstId
          // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          ? Array.from({ length: Number(result.affectedRows ?? values.length) }, (_item, index) => firstId + index)
          : []
        await conn.query(
          "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE group_id = ? AND item_type = 'text' AND deleted_at IS NULL AND (content_hash IS NULL OR content_hash = '')",
          [groupId],
        )
        await syncMaterialGroupTags(conn, groupId)
        await writeOperationJournal(conn, {
          action: 'add_items',
          targetType: 'material_item',
          actorLabel: actor,
          summary: `新增 ${values.length} 条素材`,
          payload: { groupId },
          after: { itemIds: insertedIds },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }

      return {
        message: `已新增 ${values.length} 条素材`,
        data: await appData(groupId),
      }
    })
  },

  // 中文注释：是什么：add_complex_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_complex_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async add_complex_items(payload, req) {
    const groupId = Number(payload.groupId)
    const entries = Array.isArray(payload.entries) ? payload.entries : []
    const requestId = normalizeClientRequestId(payload.requestId)
    if (!entries.length) throw new Error('没有可保存的复杂素材')
    if (entries.length > MAX_COMPLEX_MATERIAL_ITEMS) {
      throw new Error(`一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材`)
    }

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')
      const [existingRows] = await conn.execute(
        'SELECT content_hash FROM material_items WHERE group_id = ? AND content_hash IS NOT NULL AND deleted_at IS NULL',
        [groupId],
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const seen = new Set(existingRows.map((row) => row.content_hash))
      const normalizedEntries = []
      const requestEntries = []
      const duplicateTitles = []

      for (const [requestIndex, entry] of entries.entries()) {
        const text = `${entry?.text ?? ''}`.trim()
        const images = Array.isArray(entry?.images) ? entry.images.map(decodeImageUpload) : []
        if (!text && !images.length) continue
        if (images.length > MAX_IMAGES_PER_MATERIAL) {
          throw new Error(`单条素材最多保存 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
        }

        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const imageHashes = images.map((image) => image.hash)
        const itemType = materialItemType(text, images.length)
        const title = materialTitle(entry?.title, text, images)
        const value = materialValue(text, images)
        const sourceMeta = entry?.sourceMeta && typeof entry.sourceMeta === 'object' && !Array.isArray(entry.sourceMeta)
          ? entry.sourceMeta
          : null
        const contentHash = sha256(
          JSON.stringify({
            text,
            imageHashes,
          }),
        )
        const tagsJson = mergedTagsJson(entry?.tags, title, value)
        requestEntries.push({
          requestIndex,
          itemType,
          title,
          value,
          tagsJson,
          contentHash,
          imageHashes,
          sourceMeta,
        })
        if (payload.autoDeduplicate && seen.has(contentHash)) {
          duplicateTitles.push(title ?? value.slice(0, 40) ?? '复杂素材')
          continue
        }
        seen.add(contentHash)
        normalizedEntries.push({
          requestIndex,
          itemType,
          title,
          value,
          tagsJson,
          contentHash,
          sourceMeta,
          images,
        })
      }

      const requestHash = requestId
        ? sha256(JSON.stringify({ groupId, autoDeduplicate: Boolean(payload.autoDeduplicate), entries: requestEntries }))
        : ''
      if (requestId) {
        const [requestRows] = await conn.execute(
          `SELECT id, client_request_hash
           FROM material_items
           WHERE group_id = ? AND client_request_id = ?
           ORDER BY client_request_index ASC, id ASC`,
          [groupId, requestId],
        )
        if (requestRows.length) {
          // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          if (requestRows.some((row) => row.client_request_hash !== requestHash)) {
            throw new Error('保存请求编号已被不同内容使用')
          }
          return {
            message: `已保存 ${requestRows.length} 条素材`,
            data: await appData(groupId),
          }
        }
      }

      if (!normalizedEntries.length) {
        return {
          message: duplicateTitles.length ? `没有新增素材，跳过重复 ${duplicateTitles.length} 条` : '没有可保存的素材',
          data: await appData(groupId),
        }
      }

      await conn.beginTransaction()
      const writtenPaths = []
      let committed = false
      try {
        const insertedIds = []
        for (const entry of normalizedEntries) {
          const [result] = await conn.execute(
            `INSERT INTO material_items
              (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
               source_meta_json, client_request_id, client_request_hash, client_request_index)
             VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?)`,
            [
              groupId,
              entry.itemType,
              entry.title,
              entry.value,
              entry.tagsJson,
              entry.contentHash,
              jsonText(entry.sourceMeta),
              requestId || null,
              requestHash || null,
              requestId ? entry.requestIndex : null,
            ],
          )
          const itemId = Number(result.insertId)
          insertedIds.push(itemId)

          const assets = []
          for (const [index, image] of entry.images.entries()) {
            const asset = withAssetSourceMeta(await saveMaterialAsset(itemId, image, index), entry.sourceMeta, index)
            writtenPaths.push(...assetStoredPaths(asset))
            assets.push(asset)
          }
          if (assets.length) {
            await conn.query(
              `INSERT INTO material_assets
                (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                 source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
               VALUES ?`,
              [assets.map(materialAssetInsertValues)],
            )
          }
        }
        await writeOperationJournal(conn, {
          action: 'add_complex_items',
          targetType: 'material_item',
          actorLabel: actor,
          summary: `新增 ${insertedIds.length} 条复杂素材`,
          payload: { groupId, requestId: requestId || null },
          after: { itemIds: insertedIds },
        })
        await syncMaterialGroupTags(conn, groupId)
        await conn.commit()
        committed = true
        clearMediaRuntimeCaches('material')
        return {
          message: duplicateTitles.length
            ? `已新增 ${insertedIds.length} 条复杂素材，跳过重复 ${duplicateTitles.length} 条`
            : `已新增 ${insertedIds.length} 条复杂素材`,
          data: await appData(groupId),
        }
      } catch (error) {
        if (!committed) {
          // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          await conn.rollback().catch(() => {})
          await removeMaterialFiles(writtenPaths)
        }
        throw error
      }
    })
  },

  // 中文注释：是什么：get_material_detail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 get_material_detail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async get_material_detail(payload) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const item = await loadMaterialItem(conn, id)
      if (!item) throw new Error('素材不存在')
      const [rows] = await conn.execute(
        `SELECT id, item_id, file_name, file_path, mime_type, file_size, content_hash, source_meta_json,
           thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
         FROM material_assets
         WHERE item_id = ?
         ORDER BY sort_order ASC, id ASC`,
        [id],
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const assets = rows.map((row) => mediaAssetFromRow(row, 'material'))
      return { item, assets }
    })
  },

  // 中文注释：是什么：update_complex_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_complex_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_complex_item(payload, req) {
    const id = Number(payload.id)
    const text = `${payload.text ?? ''}`.trim()
    const enabled = payload.enabled ? 1 : 0
    const weight = normalizedWeight(payload.weight ?? 1)
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const keepAssetIds = [...new Set((payload.keepAssetIds ?? []).map(Number).filter((value) => value > 0))]
    const newImages = Array.isArray(payload.newImages)
      ? payload.newImages.map(decodeImageUpload)
      : []

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const groupId = await itemGroupId(conn, id)
      const before = await loadMaterialSnapshots(conn, [id])
      const [existingAssets] = await conn.execute(
        `SELECT id, file_name, file_path, mime_type, file_size, content_hash,
           thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
         FROM material_assets
         WHERE item_id = ?
         ORDER BY sort_order ASC, id ASC`,
        [id],
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const existingById = new Map(existingAssets.map((asset) => [Number(asset.id), asset]))
      // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      if (keepAssetIds.some((assetId) => !existingById.has(assetId))) {
        throw new Error('素材图片已发生变化，请重新打开后再保存')
      }
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const keptAssets = keepAssetIds.map((assetId) => existingById.get(assetId))
      if (keptAssets.length + newImages.length > MAX_IMAGES_PER_MATERIAL) {
        throw new Error(`单条素材最多保存 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
      }
      if (!text && !keptAssets.length && !newImages.length) {
        throw new Error('素材必须包含文本或图片')
      }

      const imageNames = [
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ...keptAssets.map((asset) => asset.file_name),
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ...newImages.map((image) => image.fileName),
      ]
      const imageHashes = [
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ...keptAssets.map((asset) => asset.content_hash).filter(Boolean),
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ...newImages.map((image) => image.hash),
      ]
      const contentHash = sha256(JSON.stringify({ text, imageHashes }))
      if (payload.autoDeduplicate !== false) {
        const [duplicates] = await conn.execute(
          'SELECT id FROM material_items WHERE group_id = ? AND content_hash = ? AND id <> ? AND deleted_at IS NULL LIMIT 1',
          [groupId, contentHash, id],
        )
        if (duplicates.length) throw new Error('当前素材库已存在相同内容')
      }

      const itemType = materialItemType(text, imageNames.length)
      const title = materialTitleFromNames(payload.title, text, imageNames)
      const value = text || imageNames.join('\n')
      const removedAssets = existingAssets.filter(
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        (asset) => !keepAssetIds.includes(Number(asset.id)),
      )
      const writtenPaths = []

      await conn.beginTransaction()
      try {
        let sortOrder = 0
        for (const asset of keptAssets) {
          await conn.execute(
            'UPDATE material_assets SET sort_order = ? WHERE id = ? AND item_id = ?',
            [sortOrder, asset.id, id],
          )
          sortOrder += 1
        }

        for (const image of newImages) {
          const asset = await saveMaterialAsset(id, image, sortOrder)
          writtenPaths.push(...assetStoredPaths(asset))
          await conn.execute(
            `INSERT INTO material_assets
              (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
               source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            materialAssetInsertValues(asset),
          )
          sortOrder += 1
        }

        if (removedAssets.length) {
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          const placeholders = removedAssets.map(() => '?').join(',')
          await conn.query(
            `DELETE FROM material_assets WHERE item_id = ? AND id IN (${placeholders})`,
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            [id, ...removedAssets.map((asset) => Number(asset.id))],
          )
        }
        await conn.execute(
          `UPDATE material_items
           SET item_type = ?, title = ?, value = ?, tags_json = ?, enabled = ?, weight = ?, content_hash = ?
           WHERE id = ? AND deleted_at IS NULL`,
          [itemType, title, value, JSON.stringify(extractTags(title, value)), enabled, weight, contentHash, id],
        )
        await syncItemTags(conn, 'material', id, extractTags(title, value))
        const after = await loadMaterialSnapshots(conn, [id])
        await writeDataVersion(conn, 'material_item', id, 'update_complex_item', before[0] ?? null, after[0] ?? null, null, actor)
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        await removeMaterialFiles(writtenPaths)
        throw error
      }

      await removeUnreferencedMaterialFiles(conn, removedAssets.flatMap(assetStoredPaths))
      clearMediaRuntimeCaches('material')
      return {
        message: '复杂素材已更新',
        data: await appData(groupId),
      }
    })
  },

  // 中文注释：是什么：load_items_for_groups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_items_for_groups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_items_for_groups(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => loadItemsForGroups(conn, payload.groupIds))
  },

  // 中文注释：是什么：load_material_page 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_material_page 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_material_page(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => loadMaterialPage(conn, payload))
  },
}

const backgroundCommands = {
  // 中文注释：是什么：list_background_assets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 list_background_assets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async list_background_assets(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const where = backgroundWhereClause(payload)
      const [countRows] = await conn.query(
        `SELECT COUNT(*) AS count FROM background_assets ${where.sql}`,
        where.params,
      )
      const total = Number(countRows[0]?.count ?? 0)
      const [rows] = await conn.query(`
        SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
          thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
          weight, enabled, motion_preset,
          DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
          DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM background_assets
        ${where.sql}
        ORDER BY ${backgroundOrderBy(where.sortMode)}
        LIMIT ${where.limit} OFFSET ${where.offset}
      `, where.params)
      return {
        ...pagedResult(rows.map(backgroundAssetFromRow), total, where.limit, where.offset),
        summary: await backgroundAssetSummary(conn),
      }
    })
  },

  // 中文注释：是什么：pick_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pick_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async pick_background_asset(payload) {
    const previousId = Number(payload.previousId)
    const seed = `${payload.seed ?? ''}`.trim()
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.query(`
        SELECT id, title, file_name, content_hash, weight, enabled
        FROM background_assets
        WHERE enabled = 1 AND weight > 0
        ORDER BY id ASC
      `)
      if (!rows.length) return null
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const candidates = rows.map((asset) => ({
        id: Number(asset.id),
        groupId: null,
        value: asset.title || asset.file_name || `background-${asset.id}`,
        weight: Number(asset.weight) || 0,
        enabled: Boolean(asset.enabled),
        uniqueKey: asset.content_hash || `background:${asset.id}`,
        item: { id: Number(asset.id) },
      }))
      const previous = Number.isFinite(previousId) && previousId > 0
        ? { selectedItemIds: [previousId] }
        : {}
      const rule = {
        count: 1,
        allowRepeat: false,
        seed,
        weightMode: 'item',
        excludePrevious: Boolean(previous.selectedItemIds),
        excludeScope: 'itemId',
        engine: 'server',
      }
      let selected = null
      try {
        selected = generateRandomSelection(rule, candidates, previous).selections[0]?.item ?? null
      } catch (error) {
        if (!previous.selectedItemIds) throw error
        selected = generateRandomSelection(
          { ...rule, allowRepeat: true, excludePrevious: false },
          candidates,
        ).selections[0]?.item ?? null
      }
      if (!selected?.id) return null
      const [assetRows] = await conn.query(`
        SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
          thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
          weight, enabled, motion_preset,
          DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
          DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM background_assets
        WHERE id = ?
        LIMIT 1
      `, [selected.id])
      return assetRows[0] ? backgroundAssetFromRow(assetRows[0]) : null
    })
  },

  // 中文注释：是什么：upload_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upload_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async upload_background_asset(payload) {
    const image = decodeImageUpload(payload.image)
    const title = optionalTitle(payload.title) ?? image.fileName.replace(/\.[^.]+$/, '').slice(0, 200)
    const savedAsset = await saveBackgroundAsset(image)
    const writtenPaths = assetStoredPaths(savedAsset)
    try {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const uploaded = await withConfiguredConn(async (conn) => {
        const [result] = await conn.execute(
          `INSERT INTO background_assets
            (title, file_name, file_path, mime_type, file_size, content_hash,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
             weight, enabled, motion_preset)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            title,
            savedAsset.fileName,
            savedAsset.filePath,
            savedAsset.mimeType,
            savedAsset.fileSize,
            savedAsset.contentHash,
            savedAsset.thumbnailPath,
            savedAsset.thumbnailMimeType,
            savedAsset.thumbnailSize,
            jsonText(normalizeBackgroundPalette(payload.palette)),
            JSON.stringify(normalizeTags(payload.tags)),
            normalizedWeight(payload.weight ?? 1),
            payload.enabled === false ? 0 : 1,
            normalizeBackgroundMotionPreset(payload.motionPreset),
          ],
        )
        const [rows] = await conn.execute(
          `SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
            thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
            weight, enabled, motion_preset,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
           FROM background_assets
           WHERE id = ?
           LIMIT 1`,
          [Number(result.insertId)],
        )
        return backgroundAssetFromRow(rows[0])
      })
      clearMediaRuntimeCaches('background')
      return uploaded
    } catch (error) {
      await removeMaterialFiles(writtenPaths)
      throw error
    }
  },

  // 中文注释：是什么：update_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_background_asset(payload) {
    const id = Number(payload.id)
    if (!Number.isFinite(id) || id <= 0) throw new Error('背景图片不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const fields = []
      const values = []
      if (Object.hasOwn(payload, 'title')) {
        fields.push('title = ?')
        values.push(optionalTitle(payload.title))
      }
      if (Object.hasOwn(payload, 'enabled')) {
        fields.push('enabled = ?')
        values.push(payload.enabled === false ? 0 : 1)
      }
      if (Object.hasOwn(payload, 'weight')) {
        fields.push('weight = ?')
        values.push(normalizedWeight(payload.weight ?? 1))
      }
      if (Object.hasOwn(payload, 'motionPreset')) {
        fields.push('motion_preset = ?')
        values.push(normalizeBackgroundMotionPreset(payload.motionPreset))
      }
      if (Object.hasOwn(payload, 'palette')) {
        fields.push('palette_json = ?')
        values.push(jsonText(normalizeBackgroundPalette(payload.palette)))
      }
      if (Object.hasOwn(payload, 'tags')) {
        fields.push('tags_json = ?')
        values.push(JSON.stringify(normalizeTags(payload.tags)))
      }
      if (fields.length) {
        await conn.execute(
          `UPDATE background_assets SET ${fields.join(', ')} WHERE id = ?`,
          [...values, id],
        )
      }
      const [rows] = await conn.execute(
        `SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
          thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
          weight, enabled, motion_preset,
          DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
          DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
         FROM background_assets
         WHERE id = ?
         LIMIT 1`,
        [id],
      )
      if (!rows[0]) throw new Error('背景图片不存在')
      clearMediaRuntimeCaches('background')
      return backgroundAssetFromRow(rows[0])
    })
  },

  // 中文注释：是什么：delete_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async delete_background_asset(payload) {
    const id = Number(payload.id)
    if (!Number.isFinite(id) || id <= 0) throw new Error('背景图片不存在')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.execute(
        'SELECT file_path, thumbnail_path FROM background_assets WHERE id = ? LIMIT 1',
        [id],
      )
      if (!rows[0]) return { deletedCount: 0, message: '背景图片不存在' }
      await conn.execute('DELETE FROM background_assets WHERE id = ?', [id])
      await removeMaterialFiles(assetStoredPaths(rows[0]))
      clearMediaRuntimeCaches('background')
      return { deletedCount: 1, message: '已删除背景图片' }
    })
  },
}

const randomCommands = {
  // 中文注释：是什么：generate_random_selection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generate_random_selection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async generate_random_selection(payload = {}) {
    if (!payload || typeof payload !== 'object') payload = {}
    const rule = normalizeRandomRulePayload(payload.rule)
    const requestedGroupIds = Array.isArray(payload.groupIds)
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      ? [...new Set(payload.groupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
      : []
    const requestedGroupId = Number(payload.groupId)

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      let items
      if (requestedGroupIds.length) {
        items = await loadItemsForGroups(conn, requestedGroupIds)
      } else {
        const settings = await loadSettings(conn)
        const groupId = Number.isFinite(requestedGroupId) && requestedGroupId > 0
          ? requestedGroupId
          : settings.defaultGroupId
        items = await loadItems(conn, groupId)
      }
      const previous = normalizeRandomPreviousPayload(payload.previous)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      previous.statsByItemId = await loadRandomItemStats(conn, items.map((item) => item.id))
      return generateRandomSelection(rule, materialRandomCandidates(items), previous)
    })
  },

  // 中文注释：是什么：load_random_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_random_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_random_stats(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => loadRandomStatsRows(conn, payload))
  },

  // 中文注释：是什么：clear_random_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_random_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async clear_random_stats(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn((conn) => clearRandomStatsRows(conn, payload))
  },
}

const materialMutationCommands = {
  // 中文注释：是什么：update_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_item(payload, req) {
    const id = Number(payload.id)
    const value = nonEmptyName(payload.value, '素材内容')
    const enabled = payload.enabled ? 1 : 0
    const weight = normalizedWeight(payload.weight ?? 1)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const groupId = await itemGroupId(conn, id)
      const before = await loadMaterialSnapshots(conn, [id])
      await conn.beginTransaction()
      try {
        await conn.execute(
          "UPDATE material_items SET value = ?, tags_json = ?, enabled = ?, weight = ?, content_hash = CASE WHEN item_type = 'text' THEN SHA2(CONCAT('text:', ?), 256) ELSE content_hash END WHERE id = ? AND deleted_at IS NULL",
          [value, JSON.stringify(extractTags(value)), enabled, weight, value, id],
        )
        await syncItemTags(conn, 'material', id, extractTags(value))
        const after = await loadMaterialSnapshots(conn, [id])
        await writeDataVersion(conn, 'material_item', id, 'update_item', before[0] ?? null, after[0] ?? null, null, actor)
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '素材已更新',
        data: await appData(groupId),
      }
    })
  },

  // 中文注释：是什么：delete_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async delete_item(payload, req) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const groupId = await itemGroupId(conn, id)
      const before = await loadMaterialSnapshots(conn, [id])
      await conn.beginTransaction()
      try {
        const count = await softDeleteRows(conn, 'material_items', [id], actor)
        if (!count) throw new Error('素材不存在')
        await writeOperationJournal(conn, {
          action: 'delete_item',
          targetType: 'material_item',
          actorLabel: actor,
          summary: '删除素材',
          before: { itemIds: [id], items: before },
          after: { deletedAt: new Date().toISOString() },
        })
        await writeDataVersion(conn, 'material_item', id, 'delete_item', before[0] ?? null, { deleted: true }, null, actor)
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '素材已移入回收站',
        data: await appData(groupId),
      }
    })
  },

  // 中文注释：是什么：batch_update_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batch_update_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async batch_update_items(payload) {
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const ids = [...new Set((payload.ids ?? []).map(Number).filter((id) => id > 0))]
    if (!ids.length) throw new Error('请先选择素材')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const placeholders = ids.map(() => '?').join(',')
      const groupId = Number(payload.groupId)
      const hasGroupId = Number.isFinite(groupId) && groupId > 0
      const [result] = await conn.query(
        `UPDATE material_items SET enabled = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
        hasGroupId
          ? [payload.enabled ? 1 : 0, ...ids, groupId]
          : [payload.enabled ? 1 : 0, ...ids],
      )
      return {
        message: `已${payload.enabled ? '启用' : '停用'} ${Number(result.affectedRows ?? 0)} 条素材`,
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  // 中文注释：是什么：batch_delete_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batch_delete_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async batch_delete_items(payload, req) {
    const ids = uniquePositiveIds(payload.ids)
    if (!ids.length) throw new Error('请先选择素材')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const placeholders = ids.map(() => '?').join(',')
      const groupId = Number(payload.groupId)
      const hasGroupId = Number.isFinite(groupId) && groupId > 0
      const before = await loadMaterialSnapshots(conn, ids)
      await conn.beginTransaction()
      try {
        const [result] = await conn.query(
          `UPDATE material_items
           SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?
           WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
          hasGroupId ? [actor, ...ids, groupId] : [actor, ...ids],
        )
        const deletedIds = before
          // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .filter((item) => ids.includes(item.id) && (!hasGroupId || item.groupId === groupId))
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .map((item) => item.id)
        await writeOperationJournal(conn, {
          action: 'batch_delete_items',
          targetType: 'material_item',
          actorLabel: actor,
          summary: `批量删除 ${Number(result.affectedRows ?? 0)} 条素材`,
          before: { itemIds: deletedIds, items: before },
          after: { deletedAt: new Date().toISOString() },
        })
        await conn.commit()
        return {
          message: `已移入回收站 ${Number(result.affectedRows ?? 0)} 条素材`,
          data: await appData(payload.groupId ?? null),
        }
      } catch (error) {
        await conn.rollback()
        throw error
      }
    })
  },

  // 中文注释：是什么：move_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 move_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async move_items(payload) {
    const ids = uniquePositiveIds(payload.ids)
    const targetGroupId = Number(payload.targetGroupId)
    if (!ids.length) throw new Error('请先选择素材')
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      if (!(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const placeholders = ids.map(() => '?').join(',')
      const groupId = Number(payload.groupId)
      const hasGroupId = Number.isFinite(groupId) && groupId > 0
      const [result] = await conn.query(
        `UPDATE material_items SET group_id = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
        hasGroupId ? [targetGroupId, ...ids, groupId] : [targetGroupId, ...ids],
      )
      return {
        message: `已移动 ${Number(result.affectedRows ?? 0)} 条素材`,
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  // 中文注释：是什么：clear_group_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_group_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async clear_group_items(payload, req) {
    const groupId = Number(payload.groupId)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')
      const [itemRows] = await conn.execute(
        'SELECT id FROM material_items WHERE group_id = ? AND deleted_at IS NULL ORDER BY id ASC',
        [groupId],
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const itemIds = itemRows.map((row) => Number(row.id)).filter(Boolean)
      const before = await loadMaterialSnapshots(conn, itemIds)
      await conn.beginTransaction()
      try {
        const count = await softDeleteRows(conn, 'material_items', itemIds, actor)
        await writeOperationJournal(conn, {
          action: 'clear_group_items',
          targetType: 'material_item',
          actorLabel: actor,
          summary: `清空素材库 ${count} 条素材`,
          payload: { groupId },
          before: { itemIds, items: before },
          after: { deletedAt: new Date().toISOString() },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return {
        message: '素材已移入回收站',
        data: await appData(groupId),
      }
    })
  },
}

const generationCommands = {
  // 中文注释：是什么：save_generation_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_generation_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async save_generation_history(payload) {
    const countRequested = Number(payload.countRequested)
    if (!`${payload.result ?? ''}`.trim()) throw new Error('生成结果为空，无法保存历史')
    if (countRequested > MAX_GENERATION_COUNT) {
      throw new Error(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
    }

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await conn.beginTransaction()
      try {
        const [insertResult] = await conn.execute(
          `
          INSERT INTO generation_history
            (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot)
          VALUES
            (?, ?, ?, ?, ?, ?, ?, ?)
          `,
          [
            payload.groupId ?? null,
            optionalLabel(payload.sourceLabel),
            countRequested,
            payload.allowRepeat ? 1 : 0,
            payload.outputFormat,
            payload.includeIndex ? 1 : 0,
            payload.result,
            payload.ruleSnapshot ? JSON.stringify(payload.ruleSnapshot) : null,
          ],
        )
        const historyId = Number(insertResult.insertId)
        const resultPayload = await createHistoryMediaSnapshot(
          conn,
          historyId,
          payload.resultItemIds ?? [],
          payload.resultMeta,
        )
        if (resultPayload) {
          await conn.execute(
            'UPDATE generation_history SET result_payload = ? WHERE id = ?',
            [resultPayload, historyId],
          )
        }
        await syncRandomItemStats(
          conn,
          historyId,
          payload.resultItemIds ?? [],
          payload.ruleSnapshot,
          payload.groupId ?? null,
        )
        const settings = await loadSettings(conn)
        if (settings.memoryEnabled && settings.memoryAutoAddHistory) {
          await createMemoryPlanForHistory(
            conn,
            historyId,
            settings.memoryDesiredRetention,
          )
        }
        await conn.commit()
        if (resultPayload) clearMediaRuntimeCaches('history')
        return {
          historyId,
          data: await appData(payload.groupId ?? null),
        }
      } catch (error) {
        await conn.rollback()
        throw error
      }
    })
  },

  // 中文注释：是什么：save_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async save_preset(payload) {
    const name = nonEmptyName(payload.name, '预设名称')
    const countRequested = Math.min(
      MAX_GENERATION_COUNT,
      Math.max(1, Number(payload.countRequested) || 1),
    )
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await conn.execute(
        `
        INSERT INTO generation_presets
          (name, count_requested, allow_repeat, output_format, output_template, include_index)
        VALUES
          (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          count_requested = VALUES(count_requested),
          allow_repeat = VALUES(allow_repeat),
          output_format = VALUES(output_format),
          output_template = VALUES(output_template),
          include_index = VALUES(include_index)
        `,
        [
          name,
          countRequested,
          payload.allowRepeat ? 1 : 0,
          payload.outputFormat || 'lines',
          payload.outputTemplate || '',
          payload.includeIndex ? 1 : 0,
        ],
      )
      return {
        message: `规则预设已保存：${name}`,
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  // 中文注释：是什么：delete_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async delete_preset(payload) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [result] = await conn.execute('DELETE FROM generation_presets WHERE id = ?', [id])
      if (result.affectedRows === 0) throw new Error('规则预设不存在')
      return {
        message: '规则预设已删除',
        data: await appData(payload.groupId ?? null),
      }
    })
  },
}

const historyDetailCommands = {
  // 中文注释：是什么：load_history_result 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_result 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_history_result(payload) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.execute('SELECT result FROM generation_history WHERE id = ? AND deleted_at IS NULL', [id])
      if (!rows.length) throw new Error('历史记录不存在')
      return rows[0].result
    })
  },

  // 中文注释：是什么：load_history_detail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_detail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_history_detail(payload) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.execute(
        'SELECT result, result_payload FROM generation_history WHERE id = ? AND deleted_at IS NULL',
        [id],
      )
      if (!rows.length) throw new Error('历史记录不存在')
      let resultPayload = null
      if (rows[0].result_payload) {
        try {
          resultPayload = JSON.parse(rows[0].result_payload)
        } catch {
          resultPayload = null
        }
      }
      const [assetRows] = await conn.execute(
        `SELECT id, source_item_id, file_name, file_path, mime_type, file_size,
           thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
         FROM generation_history_assets
         WHERE history_id = ?
         ORDER BY source_item_id ASC, sort_order ASC, id ASC`,
        [id],
      )
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const assets = assetRows.map((row) => mediaAssetFromRow(row, 'history'))
      return {
        text: rows[0].result,
        payload: resultPayload,
        assets,
      }
    })
  },

  // 中文注释：是什么：toggle_history_favorite 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggle_history_favorite 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async toggle_history_favorite(payload) {
    const id = Number(payload.id)
    const favorite = payload.favorite ? 1 : 0
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [result] = await conn.execute(
        'UPDATE generation_history SET favorite = ? WHERE id = ? AND deleted_at IS NULL',
        [favorite, id],
      )
      if (result.affectedRows === 0) throw new Error('历史记录不存在')
      return {
        message: favorite ? '历史已收藏' : '历史已取消收藏',
        data: await appData(payload.groupId ?? null),
      }
    })
  },
}

const memoryCommands = {
  // 中文注释：是什么：backfill_memory_plans 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfill_memory_plans 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async backfill_memory_plans(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const count = await backfillMemoryPlans(conn)
      return {
        message: count ? `已将 ${count} 条旧历史加入记忆计划` : '没有需要补建的旧历史',
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  // 中文注释：是什么：update_memory_review_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_memory_review_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async update_memory_review_status(payload) {
    const id = Number(payload.id)
    const status = normalizeMemoryStatus(payload.status)
    const postponedUntil = `${payload.postponedUntil ?? ''}`.trim() || null
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      if (status === 'reviewed') {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = ?",
          [id],
        )
      } else if (status === 'skipped') {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'skipped', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
          [id],
        )
      } else if (status === 'postponed') {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'postponed', reviewed_at = NULL, postponed_until = COALESCE(?, DATE_ADD(NOW(), INTERVAL 2 HOUR)) WHERE id = ?",
          [postponedUntil, id],
        )
      } else {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
          [id],
        )
      }

      return {
        message:
          status === 'reviewed'
            ? '已完成本次复习'
            : status === 'skipped'
              ? '已跳过本次复习'
              : status === 'postponed'
                ? '已推迟到稍后复习'
                : '已恢复为待复习',
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  // 中文注释：是什么：rate_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rate_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async rate_memory_review(payload) {
    const id = Number(payload.id)
    const rating = normalizeMemoryRating(payload.rating)
    const requestId = `${payload.requestId ?? ''}`.trim()
    if (!requestId || requestId.length > 64) throw new Error('复习请求编号不正确')

    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await conn.beginTransaction()
      try {
        const [existingLogs] = await conn.execute(
          'SELECT id FROM memory_review_logs WHERE request_id = ?',
          [requestId],
        )
        if (existingLogs.length) {
          await conn.commit()
          return {
            message: '本次复习已经记录',
            data: await appData(payload.groupId ?? null),
          }
        }

        const [rows] = await conn.execute(
          `SELECT
             r.id, r.plan_id, r.history_id, r.stage, r.status,
             p.state, p.difficulty, p.stability_days, p.desired_retention,
             p.review_count, p.lapse_count,
             DATE_FORMAT(p.due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at,
             GREATEST(0, TIMESTAMPDIFF(SECOND, COALESCE(p.last_reviewed_at, p.created_at), NOW())) / 86400 AS elapsed_days
           FROM memory_reviews r
           INNER JOIN memory_plans p ON p.id = r.plan_id
           WHERE r.id = ? AND p.enabled = 1
           FOR UPDATE`,
          [id],
        )
        const row = rows[0]
        if (!row) throw new Error('复习任务不存在')
        if (!['pending', 'postponed'].includes(row.status)) throw new Error('该复习任务已经处理')

        const outcome = adaptiveMemoryOutcome(row, rating)
        const [[stageRow]] = await conn.execute(
          'SELECT COALESCE(MAX(stage), 0) AS max_stage FROM memory_reviews WHERE plan_id = ?',
          [row.plan_id],
        )
        const nextStage = Math.min(
          MAX_MYSQL_UNSIGNED_INT,
          Math.max(
            incrementMemoryCounter(stageRow?.max_stage),
            incrementMemoryCounter(row.stage),
            incrementMemoryCounter(outcome.reviewCount),
          ),
        )

        await conn.execute(
          "UPDATE memory_reviews SET status = 'superseded', postponed_until = NULL WHERE plan_id = ? AND id <> ? AND status IN ('pending', 'postponed')",
          [row.plan_id, id],
        )
        await conn.execute(
          "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = ?",
          [id],
        )
        const [nextResult] = await conn.execute(
          `INSERT INTO memory_reviews
             (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
           VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
          [
            row.plan_id,
            row.history_id,
            nextStage,
            outcome.intervalMinutes,
            outcome.intervalLabel,
            outcome.intervalMinutes,
          ],
        )
        await conn.execute(
          `UPDATE memory_plans SET
             state = ?, difficulty = ?, stability_days = ?, review_count = ?, lapse_count = ?,
             last_reviewed_at = NOW(), due_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
             algorithm_version = ?
           WHERE id = ?`,
          [
            outcome.state,
            outcome.difficulty,
            outcome.stabilityDays,
            outcome.reviewCount,
            outcome.lapseCount,
            outcome.intervalMinutes,
            MEMORY_ALGORITHM_VERSION,
            row.plan_id,
          ],
        )
        await conn.execute(
          `INSERT INTO memory_review_logs
             (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days,
              previous_state, previous_difficulty, previous_stability_days,
              previous_review_count, previous_lapse_count, previous_due_at,
              next_state, next_difficulty, next_stability_days, next_due_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
          [
            requestId,
            row.plan_id,
            id,
            nextResult.insertId,
            row.history_id,
            rating,
            normalizeMemoryElapsedDays(row.elapsed_days),
            row.state,
            normalizeMemoryDifficulty(row.difficulty),
            normalizeMemoryStabilityDays(row.stability_days),
            normalizeMemoryCounter(row.review_count),
            normalizeMemoryCounter(row.lapse_count),
            row.previous_due_at,
            outcome.state,
            outcome.difficulty,
            outcome.stabilityDays,
            outcome.intervalMinutes,
          ],
        )
        await conn.commit()
        return {
          message: `已记录“${memoryRatingLabel(rating)}”，下次复习：${outcome.intervalLabel}后`,
          data: await appData(payload.groupId ?? null),
        }
      } catch (error) {
        await conn.rollback()
        throw error
      }
    })
  },

  // 中文注释：是什么：undo_last_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undo_last_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async undo_last_memory_review(payload) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      await conn.beginTransaction()
      try {
        const [rows] = await conn.query(`
          SELECT * FROM memory_review_logs
          WHERE undone = 0
          ORDER BY reviewed_at DESC, id DESC
          LIMIT 1 FOR UPDATE
        `)
        const log = rows[0]
        if (!log) throw new Error('没有可以撤销的记忆反馈')

        if (log.next_review_id) {
          await conn.execute(
            "DELETE FROM memory_reviews WHERE id = ? AND status IN ('pending', 'postponed')",
            [log.next_review_id],
          )
        }
        await conn.execute(
          `UPDATE memory_plans SET
             state = ?, difficulty = ?, stability_days = ?, review_count = ?, lapse_count = ?,
             last_reviewed_at = (
               SELECT MAX(reviewed_at) FROM memory_review_logs
               WHERE plan_id = ? AND undone = 0 AND id <> ?
             ),
             due_at = ?
           WHERE id = ?`,
          [
            log.previous_state,
            log.previous_difficulty,
            log.previous_stability_days,
            log.previous_review_count,
            log.previous_lapse_count,
            log.plan_id,
            log.id,
            log.previous_due_at,
            log.plan_id,
          ],
        )
        await conn.execute(
          "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
          [log.review_id],
        )
        await conn.execute('UPDATE memory_review_logs SET undone = 1 WHERE id = ?', [log.id])
        await conn.commit()
        return {
          message: `已撤销“${memoryRatingLabel(log.rating)}”反馈`,
          data: await appData(payload.groupId ?? null),
        }
      } catch (error) {
        await conn.rollback()
        throw error
      }
    })
  },

  // 中文注释：是什么：load_memory_timeline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_memory_timeline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async load_memory_timeline(payload) {
    const historyId = Number(payload.historyId)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.query(
        memoryReviewSelectSql(
          'AND r.history_id = ?',
          'ORDER BY r.stage ASC',
        ),
        [historyId],
      )
      return rows.map(mapMemoryReview)
    })
  },
}

const historyMutationCommands = {
  // 中文注释：是什么：delete_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async delete_history(payload, req) {
    const id = Number(payload.id)
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const before = await loadHistorySnapshots(conn, [id])
      await conn.beginTransaction()
      try {
        const count = await softDeleteRows(conn, 'generation_history', [id], actor)
        if (!count) throw new Error('历史记录不存在')
        await writeOperationJournal(conn, {
          action: 'delete_history',
          targetType: 'history',
          actorLabel: actor,
          summary: '删除历史记录',
          before: { historyIds: [id], history: before },
          after: { deletedAt: new Date().toISOString() },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return appData(payload.groupId ?? null)
    })
  },

  // 中文注释：是什么：clear_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async clear_history(payload, req) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const where = historyWhereClause(payload)
      const [historyRows] = await conn.query(`
        SELECT h.id
        FROM generation_history h
        LEFT JOIN material_groups g ON g.id = h.group_id
        ${where.sql}
      `, where.params)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const historyIds = historyRows.map((row) => Number(row.id)).filter(Boolean)
      const before = await loadHistorySnapshots(conn, historyIds)
      await conn.beginTransaction()
      try {
        await conn.query(`
          UPDATE generation_history h
          LEFT JOIN material_groups g ON g.id = h.group_id
          SET h.deleted_at = CURRENT_TIMESTAMP, h.deleted_by = ?
          ${where.sql}
        `, [actor, ...where.params])
        await writeOperationJournal(conn, {
          action: 'clear_history',
          targetType: 'history',
          actorLabel: actor,
          summary: `清空历史 ${historyIds.length} 条`,
          payload: normalizeHistoryQuery(payload),
          before: { historyIds, history: before },
          after: { deletedAt: new Date().toISOString() },
        })
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      }
      return appData(payload.groupId ?? null)
    })
  },
}

const backupCommands = {
  // 中文注释：是什么：create_backup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_backup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async create_backup() {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const backup = await createBackupData(conn)
      await writeBackupStatus({
        kind: 'json',
        successfulAt: new Date().toISOString(),
        assetBytes: backup.assetBytes ?? 0,
        warningCount: backup.warnings?.length ?? 0,
      })
      return backup
    })
  },

  // 中文注释：是什么：restore_backup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restore_backup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async restore_backup(payload, req) {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return withConfiguredConn(async (conn) => {
      const actor = actorLabel(req, payload)
      const backup = payload?.backup
      if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
        throw new Error('备份文件格式不正确')
      }
      const defaultGroupId = await restoreBackupData(conn, backup)
      await writeRestoreOperationJournal(conn, { actorLabel: actor, backup, source: 'json' })
      return {
        message: '备份已恢复',
        data: await appData(defaultGroupId),
      }
    })
  },
}

// 中文注释：是什么：mergeCommandDomains 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeCommandDomains 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mergeCommandDomains(domains) {
  const merged = {}
  for (const [domain, domainCommands] of Object.entries(domains)) {
    for (const [name, handler] of Object.entries(domainCommands)) {
      if (Object.hasOwn(merged, name)) throw new Error(`命令重复注册：${domain}.${name}`)
      merged[name] = handler
    }
  }
  return merged
}

// Browser 后端按业务域组合命令，路由层仍只依赖扁平 commands 表。
const commands = mergeCommandDomains({
  access: accessCommands,
  app: appCommands,
  ops: opsCommands,
  import: importCommands,
  historyList: historyListCommands,
  appConfig: appConfigCommands,
  materialGroup: materialGroupCommands,
  quote: quoteCommands,
  material: materialCommands,
  background: backgroundCommands,
  random: randomCommands,
  materialMutation: materialMutationCommands,
  generation: generationCommands,
  historyDetail: historyDetailCommands,
  memory: memoryCommands,
  historyMutation: historyMutationCommands,
  backup: backupCommands,
})

// 中文注释：是什么：claimQueuedImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 claimQueuedImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function claimQueuedImportSession() {
  // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return withConfiguredConn(async (conn) => {
    const workerId = importQueueWorkerId
    await recoverStaleImportSessions(conn)
    const [rows] = await conn.execute(
      `SELECT id, session_key, target_group_id
       FROM import_sessions
       WHERE status = 'queued'
         AND pause_requested = 0
         AND cancel_requested = 0
         AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)
       ORDER BY priority DESC, updated_at ASC, id ASC
       LIMIT 1`,
    )
    const row = rows[0]
    if (!row) return null
    const [result] = await conn.execute(
      `UPDATE import_sessions
       SET status = 'running',
           locked_by = ?,
           locked_at = CURRENT_TIMESTAMP,
           heartbeat_at = CURRENT_TIMESTAMP,
           started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
       WHERE id = ? AND status = 'queued'`,
      [workerId, row.id],
    )
    if (!Number(result.affectedRows ?? 0)) return null
    return {
      id: Number(row.id),
      sessionKey: row.session_key,
      targetGroupId: row.target_group_id ? Number(row.target_group_id) : null,
    }
  })
}

// 中文注释：是什么：recoverStaleImportSessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recoverStaleImportSessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function recoverStaleImportSessions(conn) {
  await conn.execute(
    `UPDATE import_sessions
     SET status = 'queued',
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         error_message = '导入队列心跳超时，已自动恢复排队',
         retry_count = retry_count + 1
     WHERE status = 'running'
       AND (
         (heartbeat_at IS NOT NULL AND heartbeat_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND))
         OR (heartbeat_at IS NULL AND locked_at IS NOT NULL AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND))
       )`,
    [IMPORT_QUEUE_STALE_SECONDS, IMPORT_QUEUE_STALE_SECONDS],
  )
  const [rows] = await conn.query(
    `SELECT id, locked_by
     FROM import_sessions
     WHERE status = 'running'
       AND locked_by LIKE 'lan-%'
       AND pause_requested = 0
       AND cancel_requested = 0`,
  )
  const staleLocalIds = rows
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((row) => isDeadLocalImportWorker(row.locked_by))
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((row) => Number(row.id))
    .filter(Boolean)
  if (!staleLocalIds.length) return
  await conn.query(
    `UPDATE import_sessions
     SET status = 'queued',
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         error_message = '导入队列进程已重启，已自动恢复排队',
         retry_count = retry_count + 1
     WHERE id IN (${staleLocalIds.map(
       /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
       () => '?').join(',')})
       AND status = 'running'`,
    staleLocalIds,
  )
}

// 中文注释：是什么：nextQueuedImportBatch 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 nextQueuedImportBatch 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function nextQueuedImportBatch(sessionId, limit = 80) {
  // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return withConfiguredConn(async (conn) => {
    const batchLimit = boundedPositiveInteger(limit, IMPORT_QUEUE_BATCH_LIMIT, 200)
    const session = await loadImportSession(conn, sessionId)
    const [controlRows] = await conn.execute(
      'SELECT pause_requested, cancel_requested FROM import_sessions WHERE id = ? LIMIT 1',
      [sessionId],
    )
    const controls = controlRows[0] ?? {}
    if (Number(controls.cancel_requested ?? 0)) {
      await conn.execute(
        "UPDATE import_sessions SET status = 'cancelled', locked_by = NULL, locked_at = NULL, completed_at = CURRENT_TIMESTAMP WHERE id = ?",
        [sessionId],
      )
      return null
    }
    if (Number(controls.pause_requested ?? 0)) {
      await conn.execute(
        "UPDATE import_sessions SET status = 'paused', locked_by = NULL, locked_at = NULL WHERE id = ?",
        [sessionId],
      )
      return null
    }
    await conn.execute('UPDATE import_sessions SET heartbeat_at = CURRENT_TIMESTAMP WHERE id = ?', [sessionId])
    const [rows] = await conn.execute(
      `SELECT client_item_id
       FROM import_items
       WHERE session_id = ?
         AND status NOT IN ('saved', 'skipped', 'rolled_back')
       ORDER BY sort_order ASC, id ASC
       LIMIT ${batchLimit}`,
      [sessionId],
    )
    return {
      session,
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      clientItemIds: rows.map((row) => row.client_item_id),
    }
  })
}

// 中文注释：是什么：commitQueuedImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commitQueuedImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function commitQueuedImportSession(session) {
  while (true) {
    const batch = await nextQueuedImportBatch(session.id, IMPORT_QUEUE_BATCH_LIMIT)
    if (!batch?.clientItemIds.length) return
    const result = await commands.commit_import_session({
      sessionId: session.id,
      clientItemIds: batch.clientItemIds,
      defaultGroupId: batch.session.targetGroupId,
      requestId: `${batch.session.sessionKey}-commit`,
      autoDeduplicate: true,
    })
    if (result.failedItems?.length) return
  }
}

// 中文注释：是什么：runImportQueueOnce 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runImportQueueOnce 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function runImportQueueOnce() {
  if (importQueueRunning) return
  importQueueRunning = true
  try {
    const session = await claimQueuedImportSession()
    if (!session) return
    await commitQueuedImportSession(session)
  } catch (error) {
    console.error(`[import-queue] ${errorMessage(error)}`)
  } finally {
    importQueueRunning = false
  }
}

// 中文注释：是什么：sendJson 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sendJson 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function sendJson(res, statusCode, body) {
  if (res.destroyed || res.writableEnded) return
  if (res.headersSent) {
    res.end()
    return
  }
  try {
    res.writeHead(statusCode, {
      ...SECURITY_HEADERS,
      'content-type': 'application/json;charset=utf-8',
      'cache-control': 'no-store',
      ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
      ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type, x-access-token, x-request-id',
      'access-control-expose-headers': 'x-request-id',
      ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
      ...(res.extraHeaders ?? {}),
    })
    const responseBody =
      body && typeof body === 'object' && !Array.isArray(body)
        ? { ...body, requestId: res.requestId }
        : body
    res.end(JSON.stringify(responseBody))
  } catch (error) {
    if (!res.destroyed) res.destroy(error instanceof Error ? error : undefined)
  }
}

// 中文注释：是什么：sendBinary 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sendBinary 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function sendBinary(res, statusCode, body, headers = {}) {
  if (res.destroyed || res.writableEnded) return
  if (res.headersSent) {
    res.end(body)
    return
  }
  try {
    res.writeHead(statusCode, {
      ...SECURITY_HEADERS,
      ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
      ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
      'access-control-expose-headers': 'content-disposition, x-backup-asset-bytes, x-backup-warning-count, x-request-id',
      ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
      ...(res.extraHeaders ?? {}),
      ...headers,
    })
    res.end(body)
  } catch (error) {
    if (!res.destroyed) res.destroy(error instanceof Error ? error : undefined)
  }
}

// 中文注释：是什么：pipeFileResponse 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pipeFileResponse 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pipeFileResponse(filePath, res) {
  const stream = createReadStream(filePath)
  // 中文注释：是什么：closeStream 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 closeStream 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const closeStream = () => {
    if (!res.writableEnded && !stream.destroyed) stream.destroy()
  }
  res.once('close', closeStream)
  // 中文注释：是什么：on 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 on 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  stream.on('error', () => {
    res.off('close', closeStream)
    if (res.destroyed || res.writableEnded) return
    if (!res.headersSent) {
      res.writeHead(404, {
        ...SECURITY_HEADERS,
        'content-type': 'text/plain;charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end('Not Found')
      return
    }
    res.destroy()
  })
  // 中文注释：是什么：on 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 on 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  stream.on('end', () => res.off('close', closeStream))
  stream.pipe(res)
}

// 中文注释：是什么：sendMissingMedia 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sendMissingMedia 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function sendMissingMedia(res, message) {
  res.extraHeaders = {
    ...(res.extraHeaders ?? {}),
    'cache-control': `private, max-age=${MEDIA_MISSING_CACHE_SECONDS}`,
  }
  sendJson(res, 404, { error: message })
}

// 中文注释：是什么：serveMediaAsset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 serveMediaAsset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function serveMediaAsset(req, res, url) {
  const match = url.pathname.match(/^\/api\/media\/(material|history|background)\/(\d+)\/(original|thumbnail)$/)
  if (!match) return false
  const [, scope, idText, variant] = match
  const id = Number(idText)
  if (!id) {
    sendMissingMedia(res, '图片不存在')
    return true
  }

  const cacheKey = mediaMissingCacheKey(scope, id, variant)
  if (hasCachedMissingMedia(cacheKey)) {
    sendMissingMedia(res, '图片文件缺失')
    return true
  }

  // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const row = await withConfiguredConn((conn) => cachedMediaAssetRow(conn, scope, id))
  if (!row) {
    rememberMissingMedia(cacheKey)
    sendMissingMedia(res, '图片不存在')
    return true
  }

  const useThumbnail = variant === 'thumbnail' && row.thumbnail_path
  const filePath = useThumbnail ? row.thumbnail_path : row.file_path
  const mimeType = useThumbnail ? row.thumbnail_mime_type || row.mime_type : row.mime_type
  const absolutePath = resolveMaterialAssetPath(filePath)
  let fileStat
  try {
    fileStat = await stat(absolutePath)
    if (!fileStat.isFile()) throw new Error('not a file')
  } catch {
    rememberMissingMedia(cacheKey)
    sendMissingMedia(res, '图片文件缺失')
    return true
  }

  const etag = `"${scope}-${id}-${variant}-${fileStat.size}-${Math.trunc(fileStat.mtimeMs)}"`
  const headers = {
    ...SECURITY_HEADERS,
    ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
    ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
    'content-type': mimeType,
    'content-length': String(fileStat.size),
    'cache-control': `private, max-age=${MEDIA_CACHE_SECONDS}`,
    etag,
    ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers)
    res.end()
    return true
  }
  res.writeHead(200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return true
  }
  pipeFileResponse(absolutePath, res)
  return true
}

// 中文注释：是什么：readLimitedBody 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readLimitedBody 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readLimitedBody(req, limitBytes) {
  const header = req.headers['content-length']
  const contentLength = Number(Array.isArray(header) ? header[0] : header ?? 0)
  if (Number.isFinite(contentLength) && contentLength > limitBytes) {
    throw httpError('请求内容过大', 413)
  }

  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limitBytes) throw httpError('请求内容过大', 413)
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

// 中文注释：是什么：readJsonBody 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readJsonBody 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readJsonBody(req) {
  const body = await readLimitedBody(req, MAX_JSON_BODY_BYTES)
  if (!body.length) return {}
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    throw httpError('请求 JSON 格式不正确', 400)
  }
}

// 中文注释：是什么：readRawBody 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readRawBody 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readRawBody(req, limitBytes) {
  return readLimitedBody(req, limitBytes)
}

// 中文注释：是什么：resolveHashedAssetFallback 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveHashedAssetFallback 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function resolveHashedAssetFallback(normalized) {
  const match = normalized.match(HASHED_ASSET_PATH_PATTERN)
  if (!match) return null

  const [, prefix, extension] = match
  const assetsDir = path.join(distDir, 'assets')
  let entries
  try {
    entries = await readdir(assetsDir, { withFileTypes: true })
  } catch {
    return null
  }

  const candidates = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith(prefix) || !entry.name.endsWith(`.${extension}`)) {
      continue
    }
    const candidatePath = path.join(assetsDir, entry.name)
    try {
      const candidateStat = await stat(candidatePath)
      if (candidateStat.isFile()) candidates.push({ filePath: candidatePath, mtimeMs: candidateStat.mtimeMs })
    } catch {
      // A rebuild can replace files while the LAN server is running.
    }
  }

  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs)
  return candidates[0]?.filePath ?? null
}

// 中文注释：是什么：serveStatic 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 serveStatic 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function serveStatic(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
  const requestedPath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)
  const normalized = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]/, '')
  const filePath = path.join(distDir, normalized)

  if (!isPathInside(distDir, filePath)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }

  let actualFilePath = filePath
  let usedHashedAssetFallback = false
  try {
    let fileStat
    try {
      fileStat = await stat(actualFilePath)
      if (!fileStat.isFile()) throw new Error('not a file')
    } catch (error) {
      const fallbackPath = normalized.startsWith('assets/') ? await resolveHashedAssetFallback(normalized) : null
      if (!fallbackPath) throw error
      actualFilePath = fallbackPath
      usedHashedAssetFallback = true
      fileStat = await stat(actualFilePath)
      if (!fileStat.isFile()) throw new Error('not a file')
    }

    const cacheControl =
      usedHashedAssetFallback || normalized === 'index.html' || normalized === 'sw.js'
        ? 'no-store'
        : normalized.startsWith('assets/')
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600'

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': mimeTypes.get(path.extname(actualFilePath)) ?? 'application/octet-stream',
      'cache-control': cacheControl,
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    pipeFileResponse(actualFilePath, res)
  } catch {
    if (normalized.startsWith('assets/')) {
      res.writeHead(404, {
        ...SECURITY_HEADERS,
        'content-type': 'text/plain;charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end('Not Found')
      return
    }

    const indexPath = path.join(distDir, 'index.html')
    try {
      const indexStat = await stat(indexPath)
      if (!indexStat.isFile()) throw new Error('not a file')
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'content-type': 'text/html;charset=utf-8',
        'cache-control': 'no-store',
      })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      pipeFileResponse(indexPath, res)
    } catch {
      res.writeHead(404)
      res.end('dist not found. Run npm run build first.')
    }
  }
}

// 中文注释：是什么：errorMessage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 errorMessage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function errorMessage(error) {
  return error instanceof Error ? error.message : '操作失败'
}

// 中文注释：是什么：httpError 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 httpError 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function httpError(message, statusCode = 400) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

// 中文注释：是什么：lanUrls 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 lanUrls 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function lanUrls(port) {
  const urls = [`http://127.0.0.1:${port}`]
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`)
      }
    }
  }
  return urls
}

// 中文注释：是什么：createServer 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createServer 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
const server = http.createServer(async (req, res) => {
  const requestIdValue = requestId(req)
  const startedAtMs = Date.now()
  res.requestId = requestIdValue
  res.corsOrigin = responseCorsOrigin(req)
  logAccess(req, res, requestIdValue, startedAtMs)

  if (req.method === 'OPTIONS') {
    sendJson(res, 204, null)
    return
  }

  try {
    if (!requestOriginAllowed(req)) {
      sendJson(res, 403, { error: '请求来源不允许' })
      return
    }
    if (!requestIpAllowed(req)) {
      sendJson(res, 403, { error: '访问 IP 不允许' })
      return
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/api/media/')) {
      if (accessConfig?.required && !verifyAccessToken(requestAccessToken(req))) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      if (await serveMediaAsset(req, res, url)) return
    }

    if (url.pathname === '/api/health' && req.method === 'GET') {
      const status = await opsStatus()
      // 中文注释：是什么：runBackgroundTask 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runBackgroundTask 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      runBackgroundTask('ops-alert', () => notifyOpsAlerts(status))
      sendJson(res, 200, {
        ok: status.ok,
        service: 'random-token-studio',
        time: status.time,
      })
      return
    }

    if (url.pathname === '/api/ops_status' && req.method === 'GET') {
      if (accessConfig?.required && !verifyAccessToken(requestAccessToken(req))) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      const status = await opsStatus()
      // 中文注释：是什么：runBackgroundTask 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runBackgroundTask 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      runBackgroundTask('ops-alert', () => notifyOpsAlerts(status))
      sendJson(res, 200, status)
      return
    }

    if (url.pathname === '/api/download_backup_zip' && req.method === 'GET') {
      if (accessConfig?.required && !verifyAccessToken(requestAccessToken(req))) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const backup = await withConfiguredConn((conn) => createBackupZip(conn))
      await writeBackupStatus({
        kind: 'zip',
        successfulAt: new Date().toISOString(),
        assetBytes: backup.assetBytes,
        warningCount: backup.warningCount,
      })
      const fileName = `random-token-backup-${new Date().toISOString().slice(0, 10)}.zip`
      sendBinary(res, 200, backup.buffer, {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'cache-control': 'no-store',
        'x-backup-asset-bytes': String(backup.assetBytes),
        'x-backup-warning-count': String(backup.warningCount),
      })
      return
    }

    if (url.pathname === '/api/restore_backup_zip' && req.method === 'POST') {
      if (accessConfig?.required && !verifyAccessToken(requestAccessToken(req))) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      const body = await readRawBody(req, MAX_ZIP_RESTORE_BYTES)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const result = await withConfiguredConn(async (conn) => {
        const restored = await restoreBackupZip(conn, body)
        await writeRestoreOperationJournal(conn, { actorLabel: actorLabel(req), backup: restored.backup, source: 'zip' })
        return {
          message: '完整备份已恢复',
          data: await appData(restored.defaultGroupId),
        }
      })
      sendJson(res, 200, result)
      return
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const command = decodeURIComponent(url.pathname.slice('/api/'.length))
      const handler = commands[command]
      if (!handler) {
        sendJson(res, 404, { error: `未知接口：${command}` })
        return
      }
      if (
        accessConfig?.required &&
        !PUBLIC_COMMANDS.has(command) &&
        !verifyAccessToken(requestAccessToken(req))
      ) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }

      const payload = await readJsonBody(req)
      const result = await handler(payload, req)
      if (command === 'verify_access' && result?.token) {
        setAccessCookie(res, result.token)
      }
      logAudit(req, command, requestIdValue)
      sendJson(res, 200, result)
      return
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res)
      return
    }

    sendJson(res, 405, { error: '不支持的请求方式' })
  } catch (error) {
    logError(error, req, requestIdValue)
    sendJson(res, error.statusCode ?? 400, { error: errorMessage(error) })
  }
})

// 中文注释：是什么：runBackgroundTask 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runBackgroundTask 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function runBackgroundTask(label, task) {
  Promise.resolve()
    .then(task)
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      console.error(`[${label}] ${errorMessage(error)}`)
    })
}

// 中文注释：是什么：on 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 on 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
server.on('clientError', (_error, socket) => {
  if (!socket.writable) return
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
})

// 中文注释：是什么：on 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 on 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
server.on('error', (error) => {
  console.error(`[server] ${errorMessage(error)}`)
  process.exit(1)
})

accessConfig = await readAccessConfig()
runBackgroundTask('import-staging-cleanup', cleanupExpiredImportStaging)
runBackgroundTask('import-repair', repairMissingImportMaterialAssetsOnce)
runBackgroundTask('import-queue', runImportQueueOnce)
// 中文注释：是什么：setInterval 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setInterval 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
setInterval(() => runBackgroundTask('import-queue', runImportQueueOnce), 3000)
// 中文注释：是什么：setInterval 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setInterval 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
setInterval(() => runBackgroundTask('import-staging-cleanup', cleanupExpiredImportStaging), 60 * 60 * 1000)

// 中文注释：是什么：listen 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 listen 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
server.listen(PORT, HOST, () => {
  console.log('蓍蔡手机服务已启动')
  if (accessConfig.required) {
    if (accessConfig.generatedPassword) {
      console.log(`本次生成的手机访问密码：${accessConfig.generatedPassword}`)
    } else if (accessConfig.source === 'env') {
      console.log('手机访问密码来自 MOBILE_ACCESS_PASSWORD 环境变量')
    } else {
      console.log('手机访问密码已配置。如需重置，可删除 server-data/access.json 后重启服务。')
    }
  }
  console.log('请确保手机和电脑连接同一个 Wi-Fi，然后在 iPhone Safari 打开：')
  for (const url of lanUrls(PORT)) {
    console.log(`  ${url}`)
  }
  console.log('此服务仅建议在可信局域网内个人使用。')
})
