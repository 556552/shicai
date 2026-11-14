import { appendFile, mkdir, open as openFile, readFile, readdir, rename, stat, unlink } from 'node:fs/promises'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash, createHmac, pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { createAccessFailureStore } from './access-failure-store.mjs'
import { readLogTail } from './log-tail.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { currentDatabaseRequestMetrics, finishDatabaseRequestMetrics, snapshotDatabaseRequestMetrics } from '../db/request-metrics.mjs'
import { ensurePrivateFileMode, writePrivateTextFileAtomic } from '../utils/private-files.mjs'
import {
  ACCESS_ALLOWED_IPS,
  ACCESS_COOKIE_SECURE_MODE,
  ACCESS_CONTROL_ALLOW_ORIGIN,
  ACCESS_FAILURE_HISTORY_LIMIT,
  ACCESS_FAILURE_SOURCE_LIMIT,
  ACCESS_FAILURE_WINDOW_MS,
  ACCESS_MAX_FAILURES,
  ACCESS_PASSWORD_ALGORITHM,
  ACCESS_PASSWORD_ITERATIONS,
  ACCESS_PASSWORD_MAX_CONCURRENT,
  ACCESS_PASSWORD_MAX_INFLIGHT_PER_IP,
  ACCESS_READ_ONLY_DEFAULT,
  ACCESS_SESSION_HISTORY_LIMIT,
  ACCESS_TOKEN_TTL_MS,
  LOG_ARCHIVE_MAX_BYTES,
  LOG_ARCHIVE_MAX_FILES,
  LOG_RETENTION_DAYS,
  MAX_LOG_BYTES,
  PUBLIC_ORIGIN,
  TRUST_PROXY_HEADERS,
  dataDir,
  accessLogPath,
  accessPath,
  auditLogPath,
  errorLogPath,
} from './config.mjs'

const sessionTokens = new Map()
const accessFailures = createAccessFailureStore({ maxSources: ACCESS_FAILURE_SOURCE_LIMIT, windowMs: ACCESS_FAILURE_WINDOW_MS, maxFailures: ACCESS_MAX_FAILURES })
const accessFailureRecords = []
const accessPasswordVerifications = new Map()
const WEAK_ACCESS_PASSWORD_PLACEHOLDERS = new Set(['change-this-mobile-access-password'])
const ACCESS_PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
let accessConfig = null
const logWriteQueues = new Map()
const logWriteDepths = new Map()
const logWriteBytes = new Map()
const MAX_PENDING_LOG_WRITES = Math.max(1, Number(process.env.LOG_MAX_PENDING_WRITES) || 2000)
const MAX_PENDING_LOG_BYTES = Math.max(1024, Number(process.env.LOG_MAX_PENDING_BYTES) || 16 * 1024 * 1024)
const logRetentionChecked = new Set()
const logByteEstimates = new Map()
let logArchiveSequence = 0
let activeAccessPasswordVerifications = 0
let accessConfigWriteQueue = Promise.resolve()

export const PUBLIC_COMMANDS = new Set(['access_status', 'verify_access', 'claim_clipboard_collector_pairing', 'refresh_clipboard_collector_token', 'clipboard_collector_status', 'append_clipboard_captures'])
const READ_COMMANDS = new Set([
  'load_personal_knowledge',
  'load_competition_trend',
  'load_competition_cohort',
  'list_competition_runs',
  'get_competition_run',
  'access_status',
  'load_clipboard_state',
  'list_clipboard_collector_devices',
  'load_action_counter',
  'load_open_capabilities',
  'load_object_versions',
  'load_webhook_deliveries',
  'load_workflow_launcher_state',
  'load_automation_state',
  'load_local_automation_state',
  'load_history',
  'load_history_page',
  'load_app_data',
  'load_app_resources',
  'load_config_templates',
  'load_history_detail',
  'load_history_result',
  'load_material_page',
  'load_archived_material_groups',
  'load_quote_page',
  // 文件详情续签短期阅读票据，仍属于读取能力，不修改业务内容。
  'list_library_files',
  'get_library_file',
  'load_library_file_capabilities',
  'load_material_graph',
  'load_material_group_graph',
  'load_material_relations',
  'load_material_relation_learning_plan',
  'load_material_relation_summary',
  'load_material_relation_suggestions',
  'load_material_relation_health',
  'load_material_versions',
  'load_items_for_groups',
  'get_material_detail',
  'get_reading_workspace',
  'get_web_push_config',
  'check_import_capacity',
  'list_import_sessions',
  'list_managed_backups',
  'load_import_session_detail',
  'get_background_asset',
  'list_background_assets',
  'pick_background_asset',
  'load_tag_center',
  'load_tag_suggestions',
  'list_auto_tag_rules',
  'list_smart_views',
  'list_material_relation_types',
  'load_smart_view_items',
  'preview_smart_view',
  'record_product_event',
  'load_operation_journal',
  'load_recycle_bin',
  'load_release_center',
  'load_search_index_status',
  'load_sync_conflict_snapshots',
  'fetch_web_document',
  'generate_random_selection',
  'load_random_stats',
  'load_memory_card_candidates',
  'load_memory_card_detail',
  'load_memory_timeline',
  'load_learning_overview',
  'load_feedback_state',
  'load_timer_state',
  'list_timer_records',
  'load_learning_source',
  'graph_projection_status',
  'search_material_relation_targets',
  'find_material_relation_path',
  'preview_managed_backup',
  'run_release_preflight',
  'verify_managed_backup',
  'check_for_updates',
])
const READ_ONLY_AUDITED_COMMANDS = new Set([
  'create_backup',
  'export_memory_reviews',
  'global_search',
])
// 独立设备凭据允许的写端点也留审计；日志仅存命令/来源，不存剪贴板或令牌。
const DEVICE_AUDITED_COMMANDS = new Set(['claim_clipboard_collector_pairing', 'refresh_clipboard_collector_token', 'append_clipboard_captures'])
const READ_ONLY_ELEVATED_COMMANDS = new Set([
  'issue_api_token',
  'revoke_access_sessions',
  'export_diagnostic_bundle',
  'get_import_item_asset',
  'load_access_audit',
  'load_analytics_report',
  'load_data_diagnostics',
  'save_access_mode',
  'test_connection',
  'test_open_webhook',
])

function legacyHashPassword(password, salt) {
  return createHash('sha256').update(`${salt}:${password}`).digest('hex')
}

function hashPassword(password, salt, iterations = ACCESS_PASSWORD_ITERATIONS) {
  return new Promise((resolve, reject) => {
    // 高迭代摘要交给 libuv 线程池，避免登录请求阻塞整个 HTTP 事件循环。
    pbkdf2(`${password}`, salt, iterations, 32, 'sha256', (error, derivedKey) => {
      if (error) reject(error)
      else resolve(derivedKey.toString('hex'))
    })
  })
}

function timingSafeCompare(left, right) {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

function normalizeAccessPassword(password, config) {
  return config.credentialFormat === 'pairing-code-v1'
    ? `${password}`.replace(/[^A-Za-z0-9]/g, '').toUpperCase().match(/.{1,4}/g)?.join('-') ?? ''
    : `${password}`
}

async function verifyPasswordHash(password, config) {
  const normalizedPassword = normalizeAccessPassword(password, config)
  if (config.algorithm === ACCESS_PASSWORD_ALGORITHM) {
    const iterations = Number(config.iterations) || ACCESS_PASSWORD_ITERATIONS
    return timingSafeCompare(await hashPassword(normalizedPassword, config.salt, iterations), config.passwordHash)
  }
  return timingSafeCompare(legacyHashPassword(normalizedPassword, config.salt), config.passwordHash)
}

async function createAccessConfig(password, source) {
  const salt = randomBytes(16).toString('hex')
  return {
    required: true,
    source,
    readOnly: ACCESS_READ_ONLY_DEFAULT,
    salt,
    algorithm: ACCESS_PASSWORD_ALGORITHM,
    iterations: ACCESS_PASSWORD_ITERATIONS,
    passwordHash: await hashPassword(password, salt),
    ...(source === 'generated' ? { createdAt: new Date().toISOString(), credentialFormat: 'pairing-code-v1' } : {}),
  }
}

function normalizeStoredAccessConfig(value) {
  if (!value || typeof value !== 'object') return null
  const readOnly = typeof value.readOnly === 'boolean' ? value.readOnly : ACCESS_READ_ONLY_DEFAULT
  if (value.required === false) {
    // 免密文件会打开全部 API。只有显式打开时才接受，避免手工改 access.json 关掉登录。
    if (!/^(1|true|yes)$/i.test(process.env.ALLOW_OPEN_ACCESS ?? '')) return null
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
    ...(value.credentialFormat === 'pairing-code-v1' ? { credentialFormat: 'pairing-code-v1' } : {}),
    ...(value.createdAt ? { createdAt: `${value.createdAt}` } : {}),
  }
}

async function readStoredAccessConfig({ warn = true } = {}) {
  try {
    const content = await readFile(accessPath, 'utf8')
    await ensurePrivateFileMode(accessPath)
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

async function readAccessConfig({ allowGeneratedPassword = false, resetGenerated = false } = {}) {
  const envPassword = process.env.MOBILE_ACCESS_PASSWORD
  if (envPassword) {
    if (resetGenerated) {
      throw new Error('当前密码来自 MOBILE_ACCESS_PASSWORD；请修改该环境变量后重新启动服务')
    }
    if (WEAK_ACCESS_PASSWORD_PLACEHOLDERS.has(`${envPassword}`.trim().toLowerCase())) {
      throw new Error('MOBILE_ACCESS_PASSWORD 仍是示例占位值，请替换为独立强密码')
    }
    const stored = await readStoredAccessConfig({ warn: false })
    return {
      ...await createAccessConfig(envPassword, 'env'),
      readOnly: stored?.readOnly ?? ACCESS_READ_ONLY_DEFAULT,
    }
  }

  const stored = resetGenerated ? null : await readStoredAccessConfig()
  if (stored) return stored

  if (!allowGeneratedPassword) {
    throw new Error('未配置 MOBILE_ACCESS_PASSWORD，且当前为非交互启动；请设置环境变量后重启服务')
  }

  const password = generateAccessPairingCode()
  const config = await createAccessConfig(password, 'generated')
  await writePrivateTextFileAtomic(accessPath, `${JSON.stringify(config, null, 2)}\n`)
  return {
    ...config,
    generatedPassword: password,
  }
}

export function generateAccessPairingCode() {
  // 32 字符字母表避免取模偏差，同时排除易混淆字符，兼顾移动端输入和足够熵值。
  const bytes = randomBytes(16)
  const characters = [...bytes].map((value) => ACCESS_PAIRING_CODE_ALPHABET[value & 31]).join('')
  return characters.match(/.{4}/g).join('-')
}

function acquireAccessPasswordVerification(req) {
  const key = req ? accessClientKey(req) : 'local'
  const activeForKey = accessPasswordVerifications.get(key) ?? 0
  if (
    activeForKey >= ACCESS_PASSWORD_MAX_INFLIGHT_PER_IP
    || activeAccessPasswordVerifications >= ACCESS_PASSWORD_MAX_CONCURRENT
  ) {
    const error = new Error('访问密码正在校验，请稍后重试')
    error.statusCode = 429
    error.retryAfterSeconds = 1
    throw error
  }
  accessPasswordVerifications.set(key, activeForKey + 1)
  activeAccessPasswordVerifications += 1
  return () => {
    const remaining = (accessPasswordVerifications.get(key) ?? 1) - 1
    if (remaining > 0) accessPasswordVerifications.set(key, remaining)
    else accessPasswordVerifications.delete(key)
    activeAccessPasswordVerifications = Math.max(0, activeAccessPasswordVerifications - 1)
  }
}

async function verifyAccessPassword(password, req) {
  if (!accessConfig?.required) return true
  const release = acquireAccessPasswordVerification(req)
  try {
    const normalizedPassword = normalizeAccessPassword(`${password ?? ''}`, accessConfig)
    if (!await verifyPasswordHash(normalizedPassword, accessConfig)) return false

    if (
      accessConfig.source !== 'env' &&
      accessConfig.source !== 'desktop' &&
      (accessConfig.algorithm !== ACCESS_PASSWORD_ALGORITHM || Number(accessConfig.iterations) < ACCESS_PASSWORD_ITERATIONS)
    ) {
      const salt = randomBytes(16).toString('hex')
      const passwordHash = await hashPassword(normalizedPassword, salt)
      // 摘要升级与模式设置共用写队列；失败保留已落盘配置，下次登录继续尝试。
      await updateAccessConfig((current) => ({
        ...current,
        salt,
        algorithm: ACCESS_PASSWORD_ALGORITHM,
        iterations: ACCESS_PASSWORD_ITERATIONS,
        passwordHash,
        updatedAt: new Date().toISOString(),
      })).catch((error) => {
        console.warn(`[config] 无法升级访问密码摘要：${errorMessage(error)}`)
      })
    }
    return true
  } finally {
    release()
  }
}

function issueAccessToken(req, options = {}) {
  const token = randomBytes(32).toString('hex')
  const now = Date.now()
  const ttlMs = Number.isFinite(Number(options.ttlMs))
    ? Math.max(60 * 1000, Number(options.ttlMs))
    : ACCESS_TOKEN_TTL_MS
  const createdIp = req ? accessClientKey(req) : 'local'
  const createdUserAgent = req ? requestUserAgent(req) : ''
  purgeAccessSessions(now)
  if (options.replaceScope && options.scope) {
    for (const [existingToken, session] of sessionTokens.entries()) {
      if (typeof session === 'object' && session.scope === options.scope) sessionTokens.delete(existingToken)
    }
  }
  sessionTokens.set(token, {
    id: accessSessionId(token),
    writable: typeof options.writable === 'boolean' ? options.writable : !accessReadOnly(),
    allowedCommands: Array.isArray(options.allowedCommands) ? options.allowedCommands.map((command) => `${command}`) : null,
    scope: options.scope ? `${options.scope}`.slice(0, 40) : 'session',
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + ttlMs,
    createdIp,
    createdUserAgent,
    lastIp: createdIp,
    lastUserAgent: createdUserAgent,
  })
  trimAccessSessions()
  return token
}

function readOrCreateWatchSecret() {
  const secretPath = path.join(dataDir, 'feedback-watch-secret')
  try {
    const existing = readFileSync(secretPath, 'utf8').trim()
    if (/^[a-f0-9]{64}$/i.test(existing)) return Buffer.from(existing, 'hex')
  } catch (error) {
    if (error?.code !== 'ENOENT') return null
  }
  try {
    mkdirSync(dataDir, { recursive: true })
    const secret = randomBytes(32).toString('hex')
    writeFileSync(secretPath, `${secret}\n`, { flag: 'wx', mode: 0o600 })
    return Buffer.from(secret, 'hex')
  } catch (error) {
    if (error?.code !== 'EEXIST') return null
    try {
      const existing = readFileSync(secretPath, 'utf8').trim()
      return /^[a-f0-9]{64}$/i.test(existing) ? Buffer.from(existing, 'hex') : null
    } catch {
      return null
    }
  }
}

function feedbackWatchTokenSecret() {
  const explicit = `${process.env.FEEDBACK_WATCH_TOKEN_SECRET ?? ''}`
  if (explicit) return explicit.length >= 32 ? createHash('sha256').update(explicit).digest() : null
  const persisted = readOrCreateWatchSecret()
  if (persisted) return persisted
  const configured = `${process.env.MOBILE_ACCESS_PASSWORD ?? ''}`
  if (configured.length >= 16) return createHash('sha256').update(configured).digest()
  const fallback = `${accessConfig?.passwordHash ?? ''}:${accessConfig?.salt ?? ''}`
  return fallback.length > 1 ? createHash('sha256').update(fallback).digest() : null
}

function signedFeedbackWatchSession(token) {
  const parts = `${token ?? ''}`.split('.')
  if (parts.length !== 3 || parts[0] !== 'fwt1') return null
  const secret = feedbackWatchTokenSecret()
  if (!secret) return null
  const expected = createHmac('sha256', secret).update(`fwt1.${parts[1]}`).digest('base64url')
  if (!timingSafeCompare(expected, parts[2])) return null
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    const expiresAt = claims?.exp
    const createdAt = claims?.iat
    if (
      claims?.scope !== 'feedback-watch' ||
      !/^[A-Za-z0-9._:-]{8,120}$/.test(`${claims.deviceId ?? ''}`) ||
      !/^[a-f0-9]{32}$/i.test(`${claims.jti ?? ''}`) ||
      // 签名认证内容来源，时间字段仍须有效，NaN 不应绕过到期比较。
      !Number.isFinite(expiresAt) || !Number.isFinite(createdAt) ||
      createdAt < 0 || expiresAt <= createdAt || expiresAt <= Date.now()
    ) return null
    return {
      id: `watch-${claims.jti}`,
      writable: true,
      allowedCommands: ['sync_feedback_watch_actions'],
      scope: 'feedback-watch',
      createdAt,
      lastSeenAt: Date.now(),
      expiresAt,
      deviceId: `${claims.deviceId}`,
      tokenId: `${claims.jti}`,
    }
  } catch {
    return null
  }
}

function issueFeedbackWatchAccessToken(deviceId, ttlMs = ACCESS_TOKEN_TTL_MS) {
  const secret = feedbackWatchTokenSecret()
  if (!secret) throw new Error('无法签发 Apple Watch 连接：缺少稳定的访问密钥')
  const now = Date.now()
  const claims = {
    deviceId: `${deviceId}`.slice(0, 120),
    exp: now + Math.max(60_000, Number(ttlMs) || ACCESS_TOKEN_TTL_MS),
    iat: now,
    jti: randomBytes(16).toString('hex'),
    scope: 'feedback-watch',
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const signature = createHmac('sha256', secret).update(`fwt1.${payload}`).digest('base64url')
  return { claims, token: `fwt1.${payload}.${signature}` }
}

function verifyAccessToken(token, req) {
  if (signedFeedbackWatchSession(token)) return true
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
      session.lastIp = accessClientKey(req)
      session.lastUserAgent = requestUserAgent(req)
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
  const signed = signedFeedbackWatchSession(token)
  return signed?.id ?? (token && sessionTokens.has(token) ? accessSessionId(token) : null)
}

function summarizeAccessSessions(req, limit = 50) {
  purgeAccessSessions()
  const safeLimit = Math.max(1, Math.min(ACCESS_SESSION_HISTORY_LIMIT, Number(limit) || 50))
  const currentSessionId = currentAccessSessionId(req)
  return [...sessionTokens.values()]
    .map((session) => {
      const normalized = typeof session === 'number'
        ? { id: '', writable: false, createdAt: session, lastSeenAt: session, expiresAt: session, createdIp: '', createdUserAgent: '', lastIp: '', lastUserAgent: '' }
        : session
      return {
        id: normalized.id,
        current: normalized.id === currentSessionId,
        writable: Boolean(normalized.writable),
        scope: normalized.scope || 'session',
        // ip/userAgent 保留为兼容字段，含义固定为最近一次访问来源。
        ip: normalized.lastIp || normalized.ip || '',
        userAgent: normalized.lastUserAgent || normalized.userAgent || '',
        createdIp: normalized.createdIp || normalized.ip || '',
        createdUserAgent: normalized.createdUserAgent || normalized.userAgent || '',
        lastIp: normalized.lastIp || normalized.ip || '',
        lastUserAgent: normalized.lastUserAgent || normalized.userAgent || '',
        createdAt: new Date(Number(normalized.createdAt)).toISOString(),
        lastSeenAt: new Date(Number(normalized.lastSeenAt)).toISOString(),
        expiresAt: new Date(Number(normalized.expiresAt)).toISOString(),
      }
    })
    .sort((left, right) => Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt))
    .slice(0, safeLimit)
}

function trustedForwardedHeader(req, name, trustProxyHeaders = TRUST_PROXY_HEADERS) {
  if (!trustProxyHeaders) return ''
  const header = req.headers[name]
  const parts = `${Array.isArray(header) ? header[0] : header ?? ''}`.split(',').map((part) => part.trim()).filter(Boolean)
  // 代理通常把真实客户端追加在末尾；取第一段会信任调用方自己写的地址。
  if (name === 'x-forwarded-for') return parts.at(-1) ?? ''
  return parts[0] ?? ''
}

function accessClientKey(req) {
  return trustedForwardedHeader(req, 'x-forwarded-for') || req.socket.remoteAddress || 'unknown'
}

function accessFailureInfo(req) {
  const info = accessFailures.info(accessClientKey(req))
  if (info.saturated) {
    // 新来源短暂退避，不能靠轮换来源挤掉仍有效的锁定记录。
    const error = new Error('访问来源过多，请稍后重试')
    error.statusCode = 429
    error.retryAfterSeconds = Math.max(1, Math.ceil((info.expiresAt - Date.now()) / 1000))
    throw error
  }
  return info
}

function assertAccessNotLocked(req) {
  const info = accessFailureInfo(req)
  if (info.count < ACCESS_MAX_FAILURES) return
  const retryAfterSeconds = Math.max(1, Math.ceil((info.expiresAt - Date.now()) / 1000))
  const error = new Error(`访问密码错误次数过多，请 ${retryAfterSeconds} 秒后再试`)
  error.statusCode = 429
  throw error
}

function recordAccessFailure(req, reason = 'password') {
  const info = accessFailureInfo(req)
  const count = info.count + 1
  accessFailures.record(info)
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
  const signed = signedFeedbackWatchSession(token)
  if (signed) return true
  const session = sessionTokens.get(token)
  return typeof session === 'object' && Boolean(session.writable)
}

function accessTokenAllowsCommand(token, command, req) {
  if (!accessConfig?.required) return true
  if (!token || !verifyAccessToken(token, req)) return false
  const signed = signedFeedbackWatchSession(token)
  if (signed) return signed.allowedCommands.includes(`${command ?? ''}`)
  const session = sessionTokens.get(token)
  if (!session || typeof session !== 'object') return false
  return !Array.isArray(session.allowedCommands) || session.allowedCommands.includes(`${command ?? ''}`)
}

function accessTokenHasScope(token, scope, req) {
  if (!token || !verifyAccessToken(token, req)) return false
  const signed = signedFeedbackWatchSession(token)
  if (signed) return signed.scope === `${scope ?? ''}`
  const session = sessionTokens.get(token)
  return typeof session === 'object' && session?.scope === `${scope ?? ''}`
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

async function updateAccessConfig(update) {
  const pendingWrite = accessConfigWriteQueue.then(async () => {
    const next = update(accessConfig ?? await readAccessConfig())
    const persisted = { ...next }
    delete persisted.generatedPassword
    await writePrivateTextFileAtomic(accessPath, `${JSON.stringify(persisted, null, 2)}\n`)
    // 原子保存成功后才发布内存配置，失败不能提前解除只读限制；排队更新读取最新已提交状态。
    accessConfig = next
  })
  // 中文注释：写入失败只影响当前调用，队列必须恢复，后续配置仍可安全持久化。
  accessConfigWriteQueue = pendingWrite.catch(() => undefined)
  return pendingWrite
}

async function saveAccessMode(options = {}) {
  const readOnly = Boolean(options.readOnly ?? options.read_only)
  await updateAccessConfig((current) => ({
    ...current,
    readOnly,
    source: current.source === 'env' ? 'env' : `${current.source ?? 'file'}`.slice(0, 40),
    updatedAt: new Date().toISOString(),
  }))
  return {
    readOnly,
    message: readOnly ? '只读访问模式已开启' : '只读访问模式已关闭',
  }
}

function requestAccessToken(req) {
  const header = req.headers['x-access-token']
  const headerToken = Array.isArray(header) ? header[0] : header
  if (headerToken) return headerToken
  const cookie = `${req.headers.cookie ?? ''}`
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('rst_access='))
  if (!cookie) return ''
  try {
    return decodeURIComponent(cookie.slice('rst_access='.length))
  } catch {
    return ''
  }
}

function requestIsSecure(req, { publicOrigin = PUBLIC_ORIGIN, trustProxyHeaders = TRUST_PROXY_HEADERS } = {}) {
  if (publicOrigin) return new URL(publicOrigin).protocol === 'https:'
  const forwardedProto = req ? trustedForwardedHeader(req, 'x-forwarded-proto', trustProxyHeaders).toLowerCase() : ''
  return forwardedProto === 'https' || Boolean(req?.socket?.encrypted)
}

function accessCookieSecureAttribute(req, { secureMode = ACCESS_COOKIE_SECURE_MODE, ...options } = {}) {
  if (/^(1|true|yes)$/i.test(secureMode)) return '; Secure'
  if (/^(0|false|no)$/i.test(secureMode)) return ''
  return requestIsSecure(req, options) ? '; Secure' : ''
}

function setAccessCookie(res, token, req) {
  res.extraHeaders = {
    ...(res.extraHeaders ?? {}),
    'set-cookie': `rst_access=${encodeURIComponent(token)}; Max-Age=${Math.floor(ACCESS_TOKEN_TTL_MS / 1000)}; Path=/; HttpOnly; SameSite=Lax${accessCookieSecureAttribute(req)}`,
  }
}

function requestId(req) {
  const header = req.headers['x-request-id']
  const id = Array.isArray(header) ? header[0] : header
  return id && /^[A-Za-z0-9._:-]{8,80}$/.test(id) ? id : randomBytes(8).toString('hex')
}

function desktopServiceProof(challenge) {
  const value = `${challenge ?? ''}`
  const secret = `${process.env.DESKTOP_ACCESS_PASSWORD ?? ''}`
  if (
    !/^(1|true|yes)$/i.test(process.env.LOCAL_DESKTOP ?? '')
    || !/^[A-Za-z0-9._:-]{8,80}$/.test(value)
    || !/^[a-f0-9]{64}$/i.test(secret)
  ) {
    return ''
  }
  return createHmac('sha256', Buffer.from(secret, 'hex')).update(value).digest('hex')
}

function appendJsonLog(filePath, entry, options = {}) {
  const depth = logWriteDepths.get(filePath) ?? 0
  const maxPendingWrites = Math.max(1, Number(options.maxPendingWrites) || MAX_PENDING_LOG_WRITES)
  const maxPendingBytes = Math.max(1, Number(options.maxPendingBytes) || MAX_PENDING_LOG_BYTES)
  const full = () => options.required
    ? Promise.reject(Object.assign(new Error('日志写入队列已满，请稍后重试'), { code: 'LOG_WRITE_QUEUE_FULL', statusCode: 503 }))
    : Promise.resolve()
  // 中文注释：必达日志不能静默丢弃，也不能绕过队列上限；明确拒绝让调用方保留失败语义。
  if (depth >= maxPendingWrites) return full()
  const line = `${JSON.stringify(entry)}\n`
  const lineBytes = Buffer.byteLength(line)
  const queuedBytes = logWriteBytes.get(filePath) ?? 0
  if (queuedBytes + lineBytes > maxPendingBytes) return full()
  logWriteDepths.set(filePath, depth + 1)
  logWriteBytes.set(filePath, queuedBytes + lineBytes)
  const previous = logWriteQueues.get(filePath) ?? Promise.resolve()
  const pending = previous.catch(() => undefined).then(async () => {
    try {
      await mkdir(path.dirname(filePath), { recursive: true })
      if (!logRetentionChecked.has(filePath)) {
        await cleanupRotatedLogs(filePath, options)
        logRetentionChecked.add(filePath)
      }
      let currentBytes = logByteEstimates.get(filePath)
      if (currentBytes === undefined) {
        currentBytes = Number((await stat(filePath).catch(() => null))?.size ?? 0)
      }
      if (currentBytes >= Number(options.maxBytes ?? MAX_LOG_BYTES)) {
        await rotateLogIfNeeded(filePath, options)
        currentBytes = 0
      }
      await appendFile(filePath, line)
      logByteEstimates.set(filePath, currentBytes + lineBytes)
    } catch (error) {
      if (options.required) throw error
      // 日志失败不能影响主流程。
    }
  })
  logWriteQueues.set(filePath, pending)
  void pending.finally(() => {
    const remaining = Math.max(0, (logWriteDepths.get(filePath) ?? 1) - 1)
    if (remaining) {
      logWriteDepths.set(filePath, remaining)
      logWriteBytes.set(filePath, Math.max(0, (logWriteBytes.get(filePath) ?? lineBytes) - lineBytes))
    } else {
      logWriteDepths.delete(filePath)
      logWriteBytes.delete(filePath)
    }
    if (logWriteQueues.get(filePath) === pending) logWriteQueues.delete(filePath)
  }).catch(() => undefined)
  return pending
}

async function rotateLogIfNeeded(filePath, options = {}) {
  const fileStat = await stat(filePath).catch(() => null)
  if (!fileStat || fileStat.size < Number(options.maxBytes ?? MAX_LOG_BYTES)) return
  logArchiveSequence = (logArchiveSequence + 1) % 1_000_000
  const sequence = `${logArchiveSequence}`.padStart(6, '0')
  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}.${process.pid}.${sequence}.${randomBytes(3).toString('hex')}`
  await rename(filePath, `${filePath}.${stamp}`).catch((error) => {
    if (error?.code !== 'ENOENT') throw error
  })
  await cleanupRotatedLogs(filePath, options)
}

async function cleanupRotatedLogs(filePath, options = {}) {
  const directory = path.dirname(filePath)
  const baseName = path.basename(filePath)
  const retentionDays = Math.max(1, Number(options.retentionDays ?? LOG_RETENTION_DAYS))
  const maxFiles = Math.max(1, Number(options.archiveMaxFiles ?? LOG_ARCHIVE_MAX_FILES))
  const maxBytes = Math.max(1024 * 1024, Number(options.archiveMaxBytes ?? LOG_ARCHIVE_MAX_BYTES))
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000
  const names = await readdir(directory).catch(() => [])
  const archives = (await Promise.all(names
    .filter((name) => name.startsWith(`${baseName}.`))
    .map(async (name) => {
      const target = path.join(directory, name)
      const fileStat = await stat(target).catch(() => null)
      return fileStat?.isFile() ? { name, target, modifiedAt: fileStat.mtimeMs, size: fileStat.size } : null
    })))
    .filter(Boolean)
    // 归档名包含时间和递增序号，不依赖文件系统时间精度判断新旧。
    .sort((left, right) => right.name.localeCompare(left.name))
  let keptBytes = 0
  await Promise.all(archives.map(async (archive, index) => {
    keptBytes += archive.size
    if (archive.modifiedAt >= cutoff && index < maxFiles && keptBytes <= maxBytes) return
    await unlink(archive.target).catch(() => undefined)
  }))
}

async function readJsonLogLines(filePath, options = {}) {
  const directory = path.dirname(filePath)
  const baseName = path.basename(filePath)
  const retentionDays = Math.max(1, Number(options.retentionDays ?? LOG_RETENTION_DAYS))
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000
  const names = await readdir(directory).catch(() => [])
  const targets = (await Promise.all(names
    .filter((name) => name === baseName || name.startsWith(`${baseName}.`))
    .map(async (name) => {
      const target = path.join(directory, name)
      const fileStat = await stat(target).catch(() => null)
      return fileStat?.isFile() && fileStat.mtimeMs >= cutoff
        ? { name, target, modifiedAt: fileStat.mtimeMs, size: fileStat.size }
        : null
    })))
    .filter(Boolean)
    // 活动文件必然晚于所有归档；Docker 文件系统中的 mtime 不能稳定表达快速轮转顺序。
    .sort((left, right) => {
      if (left.name === baseName) return 1
      if (right.name === baseName) return -1
      return left.name.localeCompare(right.name)
    })
    .slice(-Math.max(1, Number(options.maxFiles ?? LOG_ARCHIVE_MAX_FILES) + 1))
  const maxLines = Math.max(1, Number(options.maxLines ?? 10_000))
  const maxBytes = Math.max(64 * 1024, Number(options.maxBytes ?? Math.min(64 * 1024 * 1024, maxLines * 2048)))
  const groups = []
  let remainingLines = maxLines
  let remainingBytes = maxBytes
  // 中文注释：从活动文件向旧归档反向读取，满足任一上限即停；避免先 read/join/split 数百 MB 日志。
  for (let index = targets.length - 1; index >= 0 && remainingLines > 0 && remainingBytes > 0; index -= 1) {
    const { target, size } = targets[index]
    const readSize = Math.min(size, remainingBytes)
    if (!readSize) continue
    let handle
    try {
      handle = await openFile(target, 'r')
      const { lines, bytesRead } = await readLogTail(handle, size, readSize, remainingLines)
      remainingBytes -= bytesRead
      if (lines.length) groups.unshift(lines)
      remainingLines -= lines.length
    } catch {
      // 日志可能在枚举后立即轮转；跳过该文件并继续读取其他归档。
    } finally {
      await handle?.close().catch(() => undefined)
    }
  }
  return groups.flat().slice(-maxLines)
}

function logAccess(req, res, requestIdValue, startedAtMs) {
  // 捕获本次请求，不能依赖 finish/close 触发时的异步上下文；断连也只结算一次。
  const databaseContext = currentDatabaseRequestMetrics()
  let logged = false
  const complete = (aborted = false) => {
    if (logged) return
    logged = true
    const database = databaseContext ? finishDatabaseRequestMetrics(databaseContext) : undefined
    void appendJsonLog(accessLogPath, {
      time: new Date().toISOString(),
      requestId: requestIdValue,
      method: req.method,
      path: req.url?.split('?')[0] ?? '/',
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAtMs,
      ip: accessClientKey(req),
      userAgent: req.headers['user-agent'] ?? '',
      ...(database ? { database } : {}),
      ...(aborted ? { aborted: true } : {}),
    })
  }
  res.once('finish', () => complete())
  res.once('close', () => complete(!res.writableFinished))
}

function logError(error, req, requestIdValue) {
  const database = snapshotDatabaseRequestMetrics()
  void appendJsonLog(errorLogPath, {
    time: new Date().toISOString(),
    requestId: requestIdValue,
    method: req.method,
    path: req.url?.split('?')[0] ?? '/',
    message: errorMessage(error),
    stack: error instanceof Error ? error.stack : '',
    ...(database ? { database } : {}),
  })
}

// 中文注释：outcome 缺省表示成功；失败的写操作传入 { status: 'error', error, httpStatus }，
// 与成功路径共用同一套「只审计写入类命令」的过滤规则，避免审计流水只有成功的半边视角。
function logAudit(req, command, requestIdValue, outcome = undefined) {
  const name = `${command ?? ''}`
  if (
    commandAllowedInReadOnly(command, req) &&
    !READ_ONLY_AUDITED_COMMANDS.has(name) &&
    !READ_ONLY_ELEVATED_COMMANDS.has(name) &&
    !DEVICE_AUDITED_COMMANDS.has(name)
  ) return
  const failed = outcome?.status === 'error'
  void appendJsonLog(auditLogPath, {
    time: new Date().toISOString(),
    requestId: requestIdValue,
    command,
    status: failed ? 'error' : 'ok',
    ...(failed
      ? {
          error: `${outcome.error ?? ''}`.slice(0, 500),
          httpStatus: Number.isFinite(Number(outcome.httpStatus)) ? Number(outcome.httpStatus) : null,
        }
      : {}),
    ip: accessClientKey(req),
    userAgent: req.headers['user-agent'] ?? '',
  })
}

function requestOriginAllowed(req) {
  const origin = req.headers.origin
  if (!origin) return true
  return Boolean(responseCorsOrigin(req))
}

function requestIpAllowed(req) {
  if (!ACCESS_ALLOWED_IPS.length) return true
  const ip = accessClientKey(req)
  return ACCESS_ALLOWED_IPS.includes(ip)
}

function responseCorsOrigin(req, { publicOrigin = PUBLIC_ORIGIN, trustProxyHeaders = TRUST_PROXY_HEADERS } = {}) {
  const origin = req.headers.origin
  if (!origin) return ''
  if (ACCESS_CONTROL_ALLOW_ORIGIN === '*') return '*'
  const allowedOrigins =
    ACCESS_CONTROL_ALLOW_ORIGIN === 'same-origin'
      ? [requestHostOrigin(req, { publicOrigin, trustProxyHeaders })]
      : ACCESS_CONTROL_ALLOW_ORIGIN.split(',').map((value) => value.trim()).filter(Boolean)
  return allowedOrigins.includes(origin) ? origin : ''
}

function requestHostOrigin(req, { publicOrigin = PUBLIC_ORIGIN, trustProxyHeaders = TRUST_PROXY_HEADERS } = {}) {
  if (publicOrigin) return publicOrigin
  const proto = trustedForwardedHeader(req, 'x-forwarded-proto', trustProxyHeaders) || 'http'
  const host = trustedForwardedHeader(req, 'x-forwarded-host', trustProxyHeaders) || req.headers.host
  return host ? `${proto}://${Array.isArray(host) ? host[0] : host}` : ''
}

export async function initializeAccessConfig(options) {
  if (/^(1|true|yes)$/i.test(process.env.LOCAL_DESKTOP ?? '')) {
    const desktopPassword = `${process.env.DESKTOP_ACCESS_PASSWORD ?? ''}`
    if (!/^[a-f0-9]{64}$/i.test(desktopPassword)) {
      throw new Error('桌面本地服务缺少有效的临时访问密钥')
    }
    // loopback 并非进程隔离边界；每次桌面启动均使用只存在于内存中的独立密钥。
    accessConfig = { ...await createAccessConfig(desktopPassword, 'desktop'), readOnly: false }
    return getAccessConfig()
  }
  accessConfig = await readAccessConfig(options)
  return getAccessConfig()
}

export function getAccessConfig() {
  if (!accessConfig) return null
  return {
    required: Boolean(accessConfig.required),
    readOnly: Boolean(accessConfig.readOnly),
    source: `${accessConfig.source ?? 'unknown'}`.slice(0, 40),
  }
}

export function consumeGeneratedAccessPassword() {
  const password = accessConfig?.generatedPassword ?? ''
  if (accessConfig) delete accessConfig.generatedPassword
  return password
}

export {
  accessClientKey,
  accessCookieSecureAttribute,
  accessReadOnly,
  accessTokenCanWrite,
  accessTokenAllowsCommand,
  accessTokenHasScope,
  appendJsonLog,
  assertCommandWritable,
  assertAccessNotLocked,
  clearAccessFailures,
  commandAllowedInReadOnly,
  desktopServiceProof,
  issueAccessToken,
  issueFeedbackWatchAccessToken,
  readJsonLogLines,
  loadAccessAudit,
  logAccess,
  logAudit,
  logError,
  recordAccessFailure,
  revokeAccessSessions,
  requestAccessToken,
  signedFeedbackWatchSession,
  requestId,
  requestIpAllowed,
  requestHostOrigin,
  requestIsSecure,
  requestOriginAllowed,
  responseCorsOrigin,
  requestAccessCanWrite,
  saveAccessMode,
  setAccessCookie,
  summarizeAccessFailures,
  verifyAccessPassword,
  verifyAccessToken,
}
