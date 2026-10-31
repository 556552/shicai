import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readNumberEnv } from '../utils/numbers.mjs'
import { resolveContentSecurityPolicy } from './inline-script-csp.mjs'

export const LOCAL_DESKTOP = /^(1|true|yes)$/i.test(process.env.LOCAL_DESKTOP ?? '')
// 桌面 sidecar 使用端口 0，由操作系统在 listen 时原子分配可用端口。
export const PORT = readNumberEnv('MOBILE_PORT', LOCAL_DESKTOP ? 0 : 4174, { integer: true, min: LOCAL_DESKTOP ? 0 : 1, max: 65535 })
export const HOST = `${process.env.MOBILE_HOST ?? '0.0.0.0'}`.trim() || '0.0.0.0'
export const projectRoot = path.resolve(process.env.APP_RESOURCE_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'))
export const distDir = path.resolve(process.env.APP_STATIC_DIR || path.join(projectRoot, 'dist'))
// 桌面 sidecar 的应用资源目录只读，数据必须落到 Tauri 分配的用户数据目录。
export const dataDir = path.resolve(process.env.APP_DATA_DIR || path.join(projectRoot, 'server-data'))
export const accessPath = path.join(dataDir, 'access.json')
export const importStagingDir = path.join(dataDir, 'uploads', 'import-staging')
// ZIP 恢复写到已挂卷的 server-data，避免容器只读根文件系统上的 /tmp tmpfs。
export const restoreStagingDir = path.join(dataDir, 'tmp', 'restore')
export const automationBackupDir = path.resolve(process.env.AUTOMATION_BACKUP_DIR || path.join(dataDir, 'automation-backups'))
export const automationImportRoots = (process.env.AUTOMATION_IMPORT_ALLOWED_ROOTS ?? path.join(dataDir, 'automation-inbox'))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
  .map((value) => path.resolve(value))
export const logsDir = path.join(dataDir, 'logs')
export const accessLogPath = path.join(logsDir, 'access.log')
export const errorLogPath = path.join(logsDir, 'error.log')
export const auditLogPath = path.join(logsDir, 'audit.log')
export const performanceMetricsLogPath = path.join(logsDir, 'performance-metrics.log')
export const productAnalyticsLogPath = path.join(logsDir, 'product-analytics.log')
export const productAnalyticsSettingsPath = path.join(dataDir, 'product-analytics.json')
export const PRODUCT_ANALYTICS_REPORT_MAX_ROWS = readNumberEnv('PRODUCT_ANALYTICS_REPORT_MAX_ROWS', 50_000, { integer: true, min: 1000, max: 250_000 })
export const PRODUCT_ANALYTICS_REPORT_MAX_BYTES = readNumberEnv('PRODUCT_ANALYTICS_REPORT_MAX_BYTES', 16 * 1024 * 1024, { integer: true, min: 1024 * 1024, max: 64 * 1024 * 1024 })
export const backupStatePath = path.join(dataDir, 'backup-status.json')
export const remoteBackupStatePath = path.join(dataDir, 'remote-backup-status.json')
export const alertStatePath = path.join(dataDir, 'ops-alert-status.json')
export const openCapabilitiesPath = path.join(dataDir, 'open-capabilities.json')
export const releaseCenterStatePath = path.join(dataDir, 'release-center.json')
export const backupDir = process.env.BACKUP_DIR ?? path.join(projectRoot, 'backups')
export const MAX_LOG_BYTES = 10 * 1024 * 1024
export const LOG_RETENTION_DAYS = readNumberEnv('LOG_RETENTION_DAYS', 30, { integer: true, min: 1, max: 3650 })
export const LOG_ARCHIVE_MAX_FILES = readNumberEnv('LOG_ARCHIVE_MAX_FILES', 60, { integer: true, min: 1, max: 10000 })
export const LOG_ARCHIVE_MAX_BYTES = readNumberEnv('LOG_ARCHIVE_MAX_BYTES', 512 * 1024 * 1024, { integer: true, min: 1024 * 1024 })
export const HTTP_HEADERS_TIMEOUT_MS = readNumberEnv('HTTP_HEADERS_TIMEOUT_MS', 15_000, { integer: true, min: 1000, max: 120_000 })
export const HTTP_REQUEST_TIMEOUT_MS = readNumberEnv('HTTP_REQUEST_TIMEOUT_MS', 5 * 60_000, { integer: true, min: 10_000, max: 60 * 60_000 })
export const HTTP_KEEP_ALIVE_TIMEOUT_MS = readNumberEnv('HTTP_KEEP_ALIVE_TIMEOUT_MS', 5_000, { integer: true, min: 1000, max: 120_000 })
export const MAINTENANCE_DRAIN_TIMEOUT_MS = readNumberEnv('RTS_MAINTENANCE_DRAIN_TIMEOUT_MS', 2 * 60_000, { integer: true, min: 1000, max: 30 * 60_000 })
export const WEB_PUSH_TIMEOUT_MS = readNumberEnv('WEB_PUSH_TIMEOUT_MS', 15_000, { integer: true, min: 1000, max: 120_000 })

export const IMPORT_ASSET_RESPONSE_MAX_BYTES = readNumberEnv('IMPORT_ASSET_RESPONSE_MAX_BYTES', 32 * 1024 * 1024, { integer: true, min: 1024, max: 128 * 1024 * 1024 })
export const IMPORT_DISK_WATERMARK_BYTES = readNumberEnv('IMPORT_DISK_WATERMARK_BYTES', 512 * 1024 * 1024, { min: 0 })
export const IMPORT_LIBRARY_QUOTA_BYTES = readNumberEnv('IMPORT_LIBRARY_QUOTA_BYTES', 0, { min: 0 })
export const IMPORT_STAGING_TTL_MS = readNumberEnv('IMPORT_STAGING_TTL_MS', 7 * 24 * 60 * 60 * 1000, { min: 60 * 1000 })
export const IMPORT_QUEUE_POLL_MS = readNumberEnv('RTS_IMPORT_QUEUE_POLL_MS', 3000, { integer: true, min: 50, max: 60000 })
export const IMPORT_CLEANUP_BATCH_SIZE = readNumberEnv('RTS_IMPORT_CLEANUP_BATCH_SIZE', 200, { integer: true, min: 1, max: 1000 })
export const AUTOMATION_POLL_MS = readNumberEnv('RTS_AUTOMATION_POLL_MS', 5000, { integer: true, min: 250, max: 60000 })
export const AUTOMATION_IDLE_MAX_POLL_MS = readNumberEnv('RTS_AUTOMATION_IDLE_MAX_POLL_MS', 60000, { integer: true, min: 250, max: 300000 })
export const CHANGE_EVENTS_ENABLED = !/^(0|false|no)$/i.test(process.env.RTS_CHANGE_EVENTS_ENABLED ?? '1')
export const CHANGE_EVENTS_HEARTBEAT_MS = readNumberEnv('RTS_CHANGE_EVENTS_HEARTBEAT_MS', 20000, { integer: true, min: 1000, max: 60000 })
export const CHANGE_EVENTS_REPLAY_LIMIT = readNumberEnv('RTS_CHANGE_EVENTS_REPLAY_LIMIT', 200, { integer: true, min: 1, max: 10000 })
export const CHANGE_EVENTS_MAX_CLIENTS = readNumberEnv('RTS_CHANGE_EVENTS_MAX_CLIENTS', 200, { integer: true, min: 1, max: 10000 })
export const CHANGE_EVENTS_SHARED_ENABLED = !/^(0|false|no)$/i.test(
  process.env.RTS_CHANGE_EVENTS_SHARED_ENABLED ?? (LOCAL_DESKTOP ? '0' : '1'),
)
export const CHANGE_EVENTS_SHARED_POLL_MS = readNumberEnv('RTS_CHANGE_EVENTS_SHARED_POLL_MS', 750, { integer: true, min: 250, max: 60000 })
export const CHANGE_EVENTS_SHARED_IDLE_MAX_POLL_MS = readNumberEnv('RTS_CHANGE_EVENTS_SHARED_IDLE_MAX_POLL_MS', 5000, { integer: true, min: 250, max: 60000 })
export const CHANGE_EVENTS_SHARED_RETENTION_DAYS = readNumberEnv('RTS_CHANGE_EVENTS_SHARED_RETENTION_DAYS', 7, { integer: true, min: 1, max: 90 })
export const AUTOMATION_RETRY_BASE_MS = readNumberEnv('RTS_AUTOMATION_RETRY_BASE_MS', 60000, { integer: true, min: 1000, max: 86400000 })
export const AUTOMATION_RETRY_MAX_MS = readNumberEnv('RTS_AUTOMATION_RETRY_MAX_MS', 3600000, { integer: true, min: 1000, max: 86400000 })
export const AUTOMATION_STALE_MS = readNumberEnv('RTS_AUTOMATION_STALE_MS', 900000, { integer: true, min: 60000, max: 86400000 })
export const AUTOMATION_RUN_HISTORY_DAYS = readNumberEnv('RTS_AUTOMATION_RUN_HISTORY_DAYS', 90, { integer: true, min: 1, max: 3650 })
export const AUTOMATION_IMPORT_MAX_FILES = readNumberEnv('RTS_AUTOMATION_IMPORT_MAX_FILES', 50, { integer: true, min: 1, max: 1000 })
export const AUTOMATION_IMPORT_MAX_FILE_BYTES = readNumberEnv('RTS_AUTOMATION_IMPORT_MAX_FILE_BYTES', 10 * 1024 * 1024, { integer: true, min: 1024, max: 128 * 1024 * 1024 })
export const AUTOMATION_IMPORT_MAX_EXPANDED_BYTES = readNumberEnv('RTS_AUTOMATION_IMPORT_MAX_EXPANDED_BYTES', 64 * 1024 * 1024, { integer: true, min: 1024 * 1024, max: 512 * 1024 * 1024 })
export const AUTOMATION_IMPORT_MAX_ARCHIVE_ENTRIES = readNumberEnv('RTS_AUTOMATION_IMPORT_MAX_ARCHIVE_ENTRIES', 2_000, { integer: true, min: 1, max: 100_000 })
export const MUTATION_REQUEST_TTL_DAYS = readNumberEnv('MUTATION_REQUEST_TTL_DAYS', 30, { integer: true, min: 1, max: 365 })
export const DEFAULT_BACKUP_ASSET_BYTES = 128 * 1024 * 1024
export const MAX_BACKUP_ASSET_BYTES = readNumberEnv('MAX_BACKUP_ASSET_BYTES', DEFAULT_BACKUP_ASSET_BYTES, { integer: true, min: 1024 * 1024 })
// 文件域使用独立的流式备份预算，保留既有图片预算与通用 JSON 上限。
export const LIBRARY_FILE_BACKUP_MAX_BYTES = readNumberEnv('LIBRARY_FILE_BACKUP_MAX_BYTES', 1024 * 1024 * 1024, { integer: true, min: 1024 * 1024 })
// 通用命令避免接受会在解析阶段形成多份副本的超大 JSON；大型备份/媒体使用流式专用入口。
export const MAX_JSON_BODY_BYTES = readNumberEnv('MAX_JSON_BODY_BYTES', 32 * 1024 * 1024, {
  integer: true,
  min: 1024 * 1024,
  max: 128 * 1024 * 1024,
})
export const MAX_ZIP_RESTORE_BYTES = readNumberEnv('MAX_ZIP_RESTORE_BYTES',
  MAX_BACKUP_ASSET_BYTES + LIBRARY_FILE_BACKUP_MAX_BYTES + MAX_JSON_BODY_BYTES, { integer: true, min: 1024 * 1024 })
export const MAX_RANDOM_CANDIDATE_ITEMS = readNumberEnv('MAX_RANDOM_CANDIDATE_ITEMS', 50_000, {
  integer: true,
  min: 1000,
  max: 1_000_000,
})
export const MAX_PERFORMANCE_METRICS_BODY_BYTES = readNumberEnv('MAX_PERFORMANCE_METRICS_BODY_BYTES', 32 * 1024, { integer: true, min: 1024, max: 1024 * 1024 })
export const WEB_DOCUMENT_MAX_BYTES = readNumberEnv('WEB_DOCUMENT_MAX_BYTES', 4 * 1024 * 1024, { integer: true, min: 64 * 1024, max: 32 * 1024 * 1024 })
export const WEB_DOCUMENT_FETCH_TIMEOUT_MS = readNumberEnv('WEB_DOCUMENT_FETCH_TIMEOUT_MS', 15000, { integer: true, min: 1000, max: 60000 })
export const WEB_DOCUMENT_MAX_REDIRECTS = readNumberEnv('WEB_DOCUMENT_MAX_REDIRECTS', 5, { integer: true, min: 0, max: 10 })
export const WEB_DOCUMENT_ALLOWED_PORTS = new Set(
  (process.env.WEB_DOCUMENT_ALLOWED_PORTS ?? '80,443')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0 && value <= 65535),
)
export const MAX_ZIP_RESTORE_ENTRIES = readNumberEnv('MAX_ZIP_RESTORE_ENTRIES', 10000, { integer: true, min: 1, max: 100000 })
// ZIP 目录在解压前读取，必须独立限制，不能仅依赖正文/解压后的字节预算。
export const MAX_ZIP_DIRECTORY_BYTES = readNumberEnv('MAX_ZIP_DIRECTORY_BYTES', 16 * 1024 * 1024, { integer: true, min: 64 * 1024 })
export const MAX_ZIP_ENTRY_BYTES = readNumberEnv('MAX_ZIP_ENTRY_BYTES', Math.max(MAX_BACKUP_ASSET_BYTES, LIBRARY_FILE_BACKUP_MAX_BYTES), { integer: true, min: 1024 * 1024 })
export const MAX_ZIP_MANIFEST_BYTES = readNumberEnv('MAX_ZIP_MANIFEST_BYTES', MAX_JSON_BODY_BYTES, { integer: true, min: 1024 * 1024 })
// 备份装配仍需要业务对象映射，先用源数据预算给这一阶段设置明确上限。
export const MAX_BACKUP_ARTIFACT_SNAPSHOT_BYTES = readNumberEnv('MAX_BACKUP_ARTIFACT_SNAPSHOT_BYTES', 64 * 1024 * 1024, { integer: true, min: 1024 * 1024 })
export const MAX_BACKUP_SOURCE_BYTES = readNumberEnv('MAX_BACKUP_SOURCE_BYTES', 24 * 1024 * 1024, {
  integer: true,
  min: 1024 * 1024,
  max: 256 * 1024 * 1024,
})
// 首屏只携带语录摘要窗口，完整数据继续通过 load_quote_page 分页读取。
export const MAX_APP_QUOTE_ITEMS = readNumberEnv('MAX_APP_QUOTE_ITEMS', 500, { integer: true, min: 100, max: 10000 })
export const APP_INITIAL_LOAD_CONCURRENCY = readNumberEnv('APP_INITIAL_LOAD_CONCURRENCY', 4, { integer: true, min: 1, max: 16 })

export function normalizePublicOrigin(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return ''
  let url
  try {
    url = new URL(text)
  } catch {
    throw new Error('PUBLIC_ORIGIN 必须是完整的 HTTP 或 HTTPS 来源，例如 https://example.com')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('PUBLIC_ORIGIN 只能包含协议、域名和可选端口，例如 https://example.com')
  }
  return url.origin
}

export const PUBLIC_ORIGIN = normalizePublicOrigin(process.env.PUBLIC_ORIGIN)
export const ACCESS_CONTROL_ALLOW_ORIGIN = process.env.ACCESS_CONTROL_ALLOW_ORIGIN ?? 'same-origin'
export const TRUST_PROXY_HEADERS = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY_HEADERS ?? '')
export const ACCESS_ALLOWED_IPS = (process.env.ACCESS_ALLOWED_IPS ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
export const ACCESS_FAILURE_SOURCE_LIMIT = readNumberEnv('ACCESS_FAILURE_SOURCE_LIMIT', 10_000, { integer: true, min: 1, max: 100_000 })
export const ACCESS_FAILURE_WINDOW_MS = readNumberEnv('ACCESS_FAILURE_WINDOW_MS', 10 * 60 * 1000, { min: 1000 })
export const ACCESS_MAX_FAILURES = readNumberEnv('ACCESS_MAX_FAILURES', 8, { integer: true, min: 1 })
export const ACCESS_TOKEN_TTL_MS = readNumberEnv('ACCESS_TOKEN_TTL_MS', 7 * 24 * 60 * 60 * 1000, { min: 60 * 1000 })
// 收藏脚本 token 权限虽受限，仍采用更短且可配置的生命周期，降低复制泄露后的暴露窗口。
export const BOOKMARK_TOKEN_TTL_MS = readNumberEnv('BOOKMARK_TOKEN_TTL_MS', Math.min(24 * 60 * 60 * 1000, ACCESS_TOKEN_TTL_MS), {
  min: 60 * 1000,
  max: ACCESS_TOKEN_TTL_MS,
})
export const ACCESS_SESSION_HISTORY_LIMIT = readNumberEnv('ACCESS_SESSION_HISTORY_LIMIT', 80, { integer: true, min: 1, max: 500 })
export const ACCESS_FAILURE_HISTORY_LIMIT = readNumberEnv('ACCESS_FAILURE_HISTORY_LIMIT', 120, { integer: true, min: 1, max: 1000 })
export const ACCESS_PASSWORD_ALGORITHM = 'pbkdf2-sha256'
// PBKDF2-SHA256 迭代次数对齐 OWASP 现行下限；配置内保存 iterations，历史摘要仍按各自迭代次数校验。
export const ACCESS_PASSWORD_ITERATIONS = 600000
export const ACCESS_PASSWORD_MAX_CONCURRENT = readNumberEnv('ACCESS_PASSWORD_MAX_CONCURRENT', 4, { integer: true, min: 1, max: 64 })
export const ACCESS_PASSWORD_MAX_INFLIGHT_PER_IP = readNumberEnv('ACCESS_PASSWORD_MAX_INFLIGHT_PER_IP', 1, { integer: true, min: 1, max: 16 })
export const ACCESS_READ_ONLY_DEFAULT = /^(1|true|yes)$/i.test(process.env.ACCESS_READ_ONLY ?? '')
export const ACCESS_COOKIE_SECURE_MODE = `${process.env.ACCESS_COOKIE_SECURE ?? 'auto'}`.trim().toLowerCase()
const DEFAULT_CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
export const CONTENT_SECURITY_POLICY = resolveContentSecurityPolicy(
  process.env.CONTENT_SECURITY_POLICY,
  DEFAULT_CONTENT_SECURITY_POLICY,
  [path.join(distDir, 'index.html'), path.join(projectRoot, 'index.html')],
)

export const OPS_ALERT_WEBHOOK_URL = process.env.OPS_ALERT_WEBHOOK_URL ?? ''
export const OPS_ALERT_MIN_INTERVAL_MS = readNumberEnv('OPS_ALERT_MIN_INTERVAL_MS', 60 * 60 * 1000, { min: 60 * 1000 })
export const OPS_ALERT_TIMEOUT_MS = readNumberEnv('OPS_ALERT_TIMEOUT_MS', 5000, { integer: true, min: 500, max: 60000 })
// 与定时备份共用周期；允许一天调度宽限，显式阈值仍可覆盖。
export const OPS_BACKUP_MAX_AGE_HOURS = readNumberEnv('OPS_BACKUP_MAX_AGE_HOURS',
  readNumberEnv('BACKUP_INTERVAL_DAYS', 14, { integer: true, min: 1 }) * 24
    + readNumberEnv('OPS_BACKUP_GRACE_HOURS', 24, { min: 0 }), { min: 1 })
export const OPS_DISK_MIN_FREE_BYTES = readNumberEnv('OPS_DISK_MIN_FREE_BYTES', 1024 * 1024 * 1024, { min: 0 })
export const OPS_DISK_MAX_USED_PERCENT = readNumberEnv('OPS_DISK_MAX_USED_PERCENT', 90, { integer: true, min: 1, max: 100 })
export const OPS_MEMORY_MIN_FREE_BYTES = readNumberEnv('OPS_MEMORY_MIN_FREE_BYTES', 256 * 1024 * 1024, { min: 0 })
export const OPS_MEMORY_MAX_USED_PERCENT = readNumberEnv('OPS_MEMORY_MAX_USED_PERCENT', 90, { integer: true, min: 1, max: 100 })
export const OPS_IMPORT_STAGING_MAX_BYTES = readNumberEnv('OPS_IMPORT_STAGING_MAX_BYTES', 2 * 1024 * 1024 * 1024, { min: 0 })
export const OPS_IMPORT_RETRY_ALERT_THRESHOLD = readNumberEnv('OPS_IMPORT_RETRY_ALERT_THRESHOLD', 3, { integer: true, min: 1, max: 100 })
export const PERFORMANCE_METRICS_ENABLED = !/^(0|false|no)$/i.test(process.env.PERFORMANCE_METRICS_ENABLED ?? '1')
export const PERFORMANCE_METRICS_RETENTION_DAYS = readNumberEnv('PERFORMANCE_METRICS_RETENTION_DAYS', 14, { integer: true, min: 1, max: 90 })
export const PERFORMANCE_METRICS_MIN_SAMPLES = readNumberEnv('PERFORMANCE_METRICS_MIN_SAMPLES', 20, { integer: true, min: 1, max: 10000 })
export const PERFORMANCE_METRICS_POOR_RATE = readNumberEnv('PERFORMANCE_METRICS_POOR_RATE', 0.2, { min: 0.01, max: 1 })
export const OPERATION_JOURNAL_RETENTION_DAYS = readNumberEnv('OPERATION_JOURNAL_RETENTION_DAYS', 365, { integer: true, min: 30, max: 3650 })
export const DATA_VERSION_RETENTION_DAYS = readNumberEnv('DATA_VERSION_RETENTION_DAYS', 365, { integer: true, min: 30, max: 3650 })
export const OPERATION_JOURNAL_JSON_MAX_BYTES = readNumberEnv('OPERATION_JOURNAL_JSON_MAX_BYTES', 256 * 1024, { integer: true, min: 8192, max: 16 * 1024 * 1024 })
export const PRODUCT_ANALYTICS_MODE = `${process.env.PRODUCT_ANALYTICS_MODE ?? 'local'}`.trim().toLowerCase() === 'disabled'
  ? 'disabled'
  : 'local'
export const PRODUCT_ANALYTICS_RETENTION_DAYS = readNumberEnv('PRODUCT_ANALYTICS_RETENTION_DAYS', 365, { integer: true, min: 60, max: 730 })
export const BACKUP_REMOTE_DEST = `${process.env.BACKUP_REMOTE_DEST ?? ''}`.trim()
export const APP_CURRENT_VERSION = `${process.env.APP_CURRENT_VERSION ?? ''}`.trim().slice(0, 64)
export const APP_LATEST_VERSION = `${process.env.APP_LATEST_VERSION ?? ''}`.trim()
export const APP_RELEASE_NOTES_URL = `${process.env.APP_RELEASE_NOTES_URL ?? ''}`.trim()
export const APP_RELEASE_SHA = `${process.env.APP_RELEASE_SHA ?? ''}`.trim().slice(0, 64)
export const APP_RELEASE_ID = `${process.env.APP_RELEASE_ID ?? ''}`.trim().slice(0, 120)
export const APP_RELEASE_CHANNEL = process.env.APP_RELEASE_CHANNEL === 'beta' ? 'beta' : 'stable'
export const APP_UPDATE_MANIFEST_URL = `${process.env.APP_UPDATE_MANIFEST_URL ?? ''}`.trim()
export const APP_UPDATE_REQUEST_TIMEOUT_MS = readNumberEnv('APP_UPDATE_REQUEST_TIMEOUT_MS', 10000, { integer: true, min: 1000, max: 60000 })
export const RELEASE_UPDATE_POLL_MS = readNumberEnv('RTS_RELEASE_UPDATE_POLL_MS', 15 * 60 * 1000, { integer: true, min: 60000, max: 24 * 60 * 60 * 1000 })
export const OPEN_WEBHOOK_TIMEOUT_MS = readNumberEnv('OPEN_WEBHOOK_TIMEOUT_MS', 5000, { integer: true, min: 500, max: 60000 })
export const OPEN_CAPABILITIES_CACHE_MS = readNumberEnv('OPEN_CAPABILITIES_CACHE_MS', 1000, { integer: true, min: 0, max: 60000 })
export const OPEN_WEBHOOK_ALLOWED_HOSTS = (process.env.OPEN_WEBHOOK_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((value) => value.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\.$/, ''))
  .filter(Boolean)
export const WEBHOOK_DELIVERY_POLL_MS = readNumberEnv('RTS_WEBHOOK_DELIVERY_POLL_MS', 1000, { integer: true, min: 250, max: 60000 })
export const WEBHOOK_DELIVERY_IDLE_MAX_POLL_MS = readNumberEnv('RTS_WEBHOOK_DELIVERY_IDLE_MAX_POLL_MS', 30000, { integer: true, min: 250, max: 300000 })
export const WEBHOOK_DELIVERY_BATCH_LIMIT = readNumberEnv('RTS_WEBHOOK_DELIVERY_BATCH_LIMIT', 20, { integer: true, min: 1, max: 1000 })
export const WEBHOOK_DELIVERY_MAX_ATTEMPTS = readNumberEnv('RTS_WEBHOOK_DELIVERY_MAX_ATTEMPTS', 8, { integer: true, min: 1, max: 100 })
export const WEBHOOK_DELIVERY_RETRY_BASE_MS = readNumberEnv('RTS_WEBHOOK_DELIVERY_RETRY_BASE_MS', 5000, { integer: true, min: 500, max: 86400000 })
export const WEBHOOK_DELIVERY_RETRY_MAX_MS = readNumberEnv('RTS_WEBHOOK_DELIVERY_RETRY_MAX_MS', 3600000, { integer: true, min: 500, max: 86400000 })
export const WEBHOOK_DELIVERY_STALE_MS = readNumberEnv('RTS_WEBHOOK_DELIVERY_STALE_MS', 120000, { integer: true, min: 10000, max: 86400000 })
export const WEBHOOK_DELIVERY_RETENTION_DAYS = readNumberEnv('RTS_WEBHOOK_DELIVERY_RETENTION_DAYS', 90, { integer: true, min: 1, max: 3650 })

export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  ...(CONTENT_SECURITY_POLICY ? { 'content-security-policy': CONTENT_SECURITY_POLICY } : {}),
}

export const mimeTypes = new Map([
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
  ['.txt', 'text/plain;charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.xml', 'application/xml;charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
])
export const HASHED_ASSET_PATH_PATTERN = /^assets\/([^/]+-)[A-Za-z0-9_-]+\.(js|mjs|css|png|jpg|jpeg|webp|gif|svg|ico|json|wasm|woff|woff2|ttf|otf)$/
