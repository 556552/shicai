import { appendFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { createHash, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto'
import { errorMessage } from '../utils/errors.mjs'
import {
  ACCESS_ALLOWED_IPS,
  ACCESS_COOKIE_SECURE_MODE,
  ACCESS_CONTROL_ALLOW_ORIGIN,
  ACCESS_FAILURE_HISTORY_LIMIT,
  ACCESS_FAILURE_WINDOW_MS,
  ACCESS_MAX_FAILURES,
  ACCESS_PASSWORD_ALGORITHM,
  ACCESS_PASSWORD_ITERATIONS,
  ACCESS_READ_ONLY_DEFAULT,
  ACCESS_SESSION_HISTORY_LIMIT,
  ACCESS_TOKEN_TTL_MS,
  MAX_LOG_BYTES,
  TRUST_PROXY_HEADERS,
  accessLogPath,
  accessPath,
  auditLogPath,
  dataDir,
  errorLogPath,
  logsDir,
} from './config.mjs'

const sessionTokens = new Map()
const accessFailures = new Map()
const accessFailureRecords = []
const WEAK_ACCESS_PASSWORD_PLACEHOLDERS = new Set(['change-this-mobile-access-password'])
let accessConfig = null

export const PUBLIC_COMMANDS = new Set(['access_status', 'verify_access'])
const READ_COMMANDS = new Set([
  'access_status',
  'load_access_audit',
  'load_open_capabilities',
  'load_history',
  'load_history_page',
  'load_app_data',
  'load_config_templates',
  'load_history_detail',
  'load_history_result',
  'load_material_page',
  'load_material_versions',
  'load_items_for_groups',
  'get_material_detail',
  'check_import_capacity',
  'list_import_sessions',
  'load_import_session_detail',
  'get_import_item_asset',
  'list_background_assets',
  'pick_background_asset',
  'load_tag_center',
  'load_tag_suggestions',
  'list_auto_tag_rules',
  'load_operation_journal',
  'load_recycle_bin',
  'load_data_diagnostics',
  'export_diagnostic_bundle',
  'generate_random_selection',
  'load_random_stats',
  'load_memory_timeline',
  'load_analytics_report',
])
const READ_ONLY_AUDITED_COMMANDS = new Set([
  'create_backup',
  'export_diagnostic_bundle',
  'export_memory_reviews',
  'global_search',
])
const READ_ONLY_ELEVATED_COMMANDS = new Set([
  'issue_api_token',
  'revoke_access_sessions',
  'save_access_mode',
  'test_connection',
  'test_open_webhook',
])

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
    readOnly: ACCESS_READ_ONLY_DEFAULT,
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
  const readOnly = typeof value.readOnly === 'boolean' ? value.readOnly : ACCESS_READ_ONLY_DEFAULT
  if (value.required === false) {
    return {
      required: false,
      source: `${value.source ?? 'file'}`.slice(0, 40),
      readOnly,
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
    readOnly,
    salt,
    algorithm,
    ...(iterations ? { iterations } : {}),
    passwordHash,
    ...(value.createdAt ? { createdAt: `${value.createdAt}` } : {}),
  }
}

async function readStoredAccessConfig({ warn = true } = {}) {
  try {
    const content = await readFile(accessPath, 'utf8')
    const normalized = normalizeStoredAccessConfig(JSON.parse(content))
    if (normalized) return normalized
    if (warn) console.warn('[config] server-data/access.json 无效，已重新生成手机访问密码')
  } catch (error) {
    if (warn && error?.code !== 'ENOENT') {
      console.warn(`[config] 无法读取访问配置，已重新生成手机访问密码：${errorMessage(error)}`)
    }
  }
  return null
}

// 中文注释：是什么：readAccessConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readAccessConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readAccessConfig() {
  const envPassword = process.env.MOBILE_ACCESS_PASSWORD
  if (envPassword) {
    if (WEAK_ACCESS_PASSWORD_PLACEHOLDERS.has(`${envPassword}`.trim().toLowerCase())) {
      throw new Error('MOBILE_ACCESS_PASSWORD 仍是示例占位值，请替换为独立强密码')
    }
    const stored = await readStoredAccessConfig({ warn: false })
    return {
      ...createAccessConfig(envPassword, 'env'),
      readOnly: stored?.readOnly ?? ACCESS_READ_ONLY_DEFAULT,
    }
  }

  const stored = await readStoredAccessConfig()
  if (stored) return stored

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
function issueAccessToken(req, options = {}) {
  const token = randomBytes(32).toString('hex')
  const now = Date.now()
  purgeAccessSessions(now)
  sessionTokens.set(token, {
    id: accessSessionId(token),
    writable: typeof options.writable === 'boolean' ? options.writable : !accessReadOnly(),
    allowedCommands: Array.isArray(options.allowedCommands) ? options.allowedCommands.map((command) => `${command}`) : null,
    scope: options.scope ? `${options.scope}`.slice(0, 40) : 'session',
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + ACCESS_TOKEN_TTL_MS,
    ip: req ? accessClientKey(req) : 'local',
    userAgent: req ? requestUserAgent(req) : '',
  })
  trimAccessSessions()
  return token
}

// 中文注释：是什么：verifyAccessToken 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verifyAccessToken 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function verifyAccessToken(token, req) {
  const session = token ? sessionTokens.get(token) : null
  if (!session) return false
  const now = Date.now()
  const expiresAt = typeof session === 'number' ? session : session.expiresAt
  if (expiresAt < now) {
    sessionTokens.delete(token)
    return false
  }
  if (typeof session === 'object') {
    session.lastSeenAt = now
    if (req) {
      session.ip = accessClientKey(req)
      session.userAgent = requestUserAgent(req)
    }
  }
  return true
}

function accessSessionId(token) {
  return createHash('sha256').update(token).digest('hex').slice(0, 18)
}

function requestUserAgent(req) {
  const header = req.headers['user-agent']
  return `${Array.isArray(header) ? header[0] : header ?? ''}`.slice(0, 220)
}

function purgeAccessSessions(now = Date.now()) {
  for (const [token, session] of sessionTokens.entries()) {
    const expiresAt = typeof session === 'number' ? session : session.expiresAt
    if (Number(expiresAt) < now) sessionTokens.delete(token)
  }
}

function trimAccessSessions() {
  if (sessionTokens.size <= ACCESS_SESSION_HISTORY_LIMIT) return
  const entries = [...sessionTokens.entries()]
    .sort((left, right) => Number(left[1]?.lastSeenAt ?? left[1]) - Number(right[1]?.lastSeenAt ?? right[1]))
  for (const [token] of entries.slice(0, sessionTokens.size - ACCESS_SESSION_HISTORY_LIMIT)) {
    sessionTokens.delete(token)
  }
}

function currentAccessSessionId(req) {
  const token = requestAccessToken(req)
  return token && sessionTokens.has(token) ? accessSessionId(token) : null
}

function summarizeAccessSessions(req, limit = 50) {
  purgeAccessSessions()
  const safeLimit = Math.max(1, Math.min(ACCESS_SESSION_HISTORY_LIMIT, Number(limit) || 50))
  const currentSessionId = currentAccessSessionId(req)
  return [...sessionTokens.values()]
    .map((session) => {
      const normalized = typeof session === 'number'
        ? { id: '', writable: false, createdAt: session, lastSeenAt: session, expiresAt: session, ip: '', userAgent: '' }
        : session
      return {
        id: normalized.id,
        current: normalized.id === currentSessionId,
        writable: Boolean(normalized.writable),
        scope: normalized.scope || 'session',
        ip: normalized.ip || '',
        userAgent: normalized.userAgent || '',
        createdAt: new Date(Number(normalized.createdAt)).toISOString(),
        lastSeenAt: new Date(Number(normalized.lastSeenAt)).toISOString(),
        expiresAt: new Date(Number(normalized.expiresAt)).toISOString(),
      }
    })
    .sort((left, right) => Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt))
    .slice(0, safeLimit)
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
function recordAccessFailure(req, reason = 'password') {
  const info = accessFailureInfo(req)
  const count = info.count + 1
  accessFailures.set(info.key, {
    count,
    expiresAt: info.expiresAt,
  })
  accessFailureRecords.unshift({
    id: `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
    createdAt: new Date().toISOString(),
    ip: info.key,
    userAgent: requestUserAgent(req),
    reason: `${reason || 'password'}`.slice(0, 80),
    count,
    locked: count >= ACCESS_MAX_FAILURES,
    retryAfterSeconds: Math.max(0, Math.ceil((Number(info.expiresAt) - Date.now()) / 1000)),
    expiresAt: new Date(Number(info.expiresAt)).toISOString(),
  })
  if (accessFailureRecords.length > ACCESS_FAILURE_HISTORY_LIMIT) {
    accessFailureRecords.length = ACCESS_FAILURE_HISTORY_LIMIT
  }
}

// 中文注释：是什么：clearAccessFailures 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearAccessFailures 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clearAccessFailures(req) {
  accessFailures.delete(accessClientKey(req))
}

function summarizeAccessFailures(limit = 20) {
  const now = Date.now()
  return [...accessFailures.entries()]
    .filter(([, entry]) => Number(entry.expiresAt) > now)
    .sort((left, right) => Number(right[1].count ?? 0) - Number(left[1].count ?? 0))
    .slice(0, Math.max(1, Math.min(100, Number(limit) || 20)))
    .map(([key, entry]) => ({
      key,
      count: Number(entry.count ?? 0),
      locked: Number(entry.count ?? 0) >= ACCESS_MAX_FAILURES,
      retryAfterSeconds: Math.max(0, Math.ceil((Number(entry.expiresAt) - now) / 1000)),
      expiresAt: new Date(Number(entry.expiresAt)).toISOString(),
    }))
}

function summarizeAccessFailureRecords(limit = 80) {
  const safeLimit = Math.max(1, Math.min(ACCESS_FAILURE_HISTORY_LIMIT, Number(limit) || 80))
  return accessFailureRecords.slice(0, safeLimit)
}

function loadAccessAudit(req, options = {}) {
  return {
    generatedAt: new Date().toISOString(),
    currentSessionId: currentAccessSessionId(req),
    access: {
      required: Boolean(accessConfig?.required),
      readOnly: accessReadOnly(),
      writable: requestAccessCanWrite(req),
      source: `${accessConfig?.source ?? 'unknown'}`.slice(0, 40),
      sessionTtlMs: ACCESS_TOKEN_TTL_MS,
      maxFailures: ACCESS_MAX_FAILURES,
      failureWindowMs: ACCESS_FAILURE_WINDOW_MS,
    },
    sessions: summarizeAccessSessions(req, options.sessionLimit),
    failures: summarizeAccessFailureRecords(options.failureLimit),
    lockedSources: summarizeAccessFailures(options.lockedLimit),
  }
}

function revokeAccessSessions(req, options = {}) {
  purgeAccessSessions()
  const currentToken = requestAccessToken(req)
  const currentId = currentToken ? accessSessionId(currentToken) : null
  const mode = options.mode === 'session' ? 'session' : 'others'
  const targetSessionId = `${options.sessionId ?? options.session_id ?? ''}`
  let revokedCount = 0
  for (const [token, session] of sessionTokens.entries()) {
    const sessionId = typeof session === 'object' ? session.id : accessSessionId(token)
    const shouldRevoke =
      mode === 'session'
        ? sessionId === targetSessionId && sessionId !== currentId
        : sessionId !== currentId
    if (!shouldRevoke) continue
    sessionTokens.delete(token)
    revokedCount += 1
  }
  return {
    revokedCount,
    message: revokedCount ? `已登出 ${revokedCount} 个会话` : '没有需要登出的会话',
  }
}

function accessTokenCanWrite(token, req) {
  if (!accessConfig?.required) return true
  if (!token || !verifyAccessToken(token, req)) return false
  const session = sessionTokens.get(token)
  return typeof session === 'object' && Boolean(session.writable)
}

function accessTokenAllowsCommand(token, command, req) {
  if (!accessConfig?.required) return true
  if (!token || !verifyAccessToken(token, req)) return false
  const session = sessionTokens.get(token)
  if (!session || typeof session !== 'object') return true
  return !Array.isArray(session.allowedCommands) || session.allowedCommands.includes(`${command ?? ''}`)
}

function requestAccessCanWrite(req, token = '') {
  if (!accessReadOnly() || !accessConfig?.required) return true
  return accessTokenCanWrite(token || (req ? requestAccessToken(req) : ''), req)
}

function commandAllowedInReadOnly(command, req, token = '') {
  const name = `${command ?? ''}`
  return (
    PUBLIC_COMMANDS.has(name) ||
    READ_COMMANDS.has(name) ||
    READ_ONLY_AUDITED_COMMANDS.has(name) ||
    (READ_ONLY_ELEVATED_COMMANDS.has(name) && requestAccessCanWrite(req, token))
  )
}

function assertCommandWritable(command, req, token = '') {
  if (!accessReadOnly() || commandAllowedInReadOnly(command, req, token)) return
  const error = new Error('当前处于只读访问模式，写入类操作已被管理员禁用')
  error.statusCode = 403
  throw error
}

function accessReadOnly() {
  return Boolean(accessConfig?.readOnly)
}

async function persistAccessConfig(config) {
  const { generatedPassword: _generatedPassword, ...persisted } = config ?? {}
  await mkdir(dataDir, { recursive: true })
  await writeFile(accessPath, `${JSON.stringify(persisted, null, 2)}\n`)
}

async function saveAccessMode(options = {}) {
  if (!accessConfig) accessConfig = await readAccessConfig()
  const readOnly = Boolean(options.readOnly ?? options.read_only)
  accessConfig = {
    ...accessConfig,
    readOnly,
    source: accessConfig.source === 'env' ? 'env' : `${accessConfig.source ?? 'file'}`.slice(0, 40),
    updatedAt: new Date().toISOString(),
  }
  await persistAccessConfig(accessConfig)
  return {
    readOnly,
    message: readOnly ? '只读访问模式已开启' : '只读访问模式已关闭',
  }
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

function requestIsSecure(req) {
  const forwardedProto = req ? trustedForwardedHeader(req, 'x-forwarded-proto').toLowerCase() : ''
  return forwardedProto === 'https' || Boolean(req?.socket?.encrypted)
}

function accessCookieSecureAttribute(req) {
  if (/^(1|true|yes)$/i.test(ACCESS_COOKIE_SECURE_MODE)) return '; Secure'
  if (/^(0|false|no)$/i.test(ACCESS_COOKIE_SECURE_MODE)) return ''
  return requestIsSecure(req) ? '; Secure' : ''
}

// 中文注释：是什么：setAccessCookie 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 setAccessCookie 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function setAccessCookie(res, token, req) {
  res.extraHeaders = {
    ...(res.extraHeaders ?? {}),
    'set-cookie': `rst_access=${encodeURIComponent(token)}; Max-Age=${Math.floor(ACCESS_TOKEN_TTL_MS / 1000)}; Path=/; HttpOnly; SameSite=Lax${accessCookieSecureAttribute(req)}`,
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
  const name = `${command ?? ''}`
  if (
    commandAllowedInReadOnly(command, req) &&
    !READ_ONLY_AUDITED_COMMANDS.has(name) &&
    !READ_ONLY_ELEVATED_COMMANDS.has(name)
  ) return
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

export async function initializeAccessConfig() {
  accessConfig = await readAccessConfig()
  return accessConfig
}

export function getAccessConfig() {
  return accessConfig
}

export {
  accessClientKey,
  accessReadOnly,
  accessTokenCanWrite,
  accessTokenAllowsCommand,
  appendJsonLog,
  assertCommandWritable,
  assertAccessNotLocked,
  clearAccessFailures,
  commandAllowedInReadOnly,
  issueAccessToken,
  loadAccessAudit,
  logAccess,
  logAudit,
  logError,
  recordAccessFailure,
  revokeAccessSessions,
  requestAccessToken,
  requestId,
  requestIpAllowed,
  requestOriginAllowed,
  responseCorsOrigin,
  requestAccessCanWrite,
  saveAccessMode,
  setAccessCookie,
  summarizeAccessFailures,
  verifyAccessPassword,
  verifyAccessToken,
}
