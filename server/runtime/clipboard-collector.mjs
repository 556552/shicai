import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { MAX_JSON_BODY_BYTES } from './config.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

const day = 86400000
const maxQueueAgeDays = readNumberEnv('CLIPBOARD_COLLECTOR_QUEUE_DAYS', 30, { integer: true, min: 1, max: 365 })
export const CLIPBOARD_COLLECTOR_LIMITS = Object.freeze({
  maxBatchRecords: readNumberEnv('CLIPBOARD_COLLECTOR_BATCH_RECORDS', 20, { integer: true, min: 1, max: 50 }),
  maxBatchBytes: Math.min(MAX_JSON_BODY_BYTES - 4096, readNumberEnv('CLIPBOARD_COLLECTOR_BATCH_BYTES', 16 * 1024 * 1024, { integer: true, min: 64 * 1024, max: 32 * 1024 * 1024 })),
  maxQueueAgeDays,
  receiptRetentionDays: readNumberEnv('CLIPBOARD_COLLECTOR_RECEIPT_DAYS', Math.max(90, maxQueueAgeDays + 1), { integer: true, min: maxQueueAgeDays + 1, max: 3650 }),
  maxDevices: readNumberEnv('CLIPBOARD_COLLECTOR_MAX_DEVICES', 50, { integer: true, min: 1, max: 1000 }),
  maxLedgerEntries: readNumberEnv('CLIPBOARD_COLLECTOR_MAX_LEDGER', 500000, { integer: true, min: 100, max: 10000000 }),
  accessTokenTtlMs: readNumberEnv('CLIPBOARD_COLLECTOR_ACCESS_TTL_MS', 7 * day, { integer: true, min: 60000, max: 30 * day }),
  refreshTokenTtlMs: readNumberEnv('CLIPBOARD_COLLECTOR_REFRESH_TTL_MS', 180 * day, { integer: true, min: day, max: 3650 * day }),
})
export const CLIPBOARD_COLLECTOR_PUBLIC_COMMANDS = new Set([
  'claim_clipboard_collector_pairing', 'refresh_clipboard_collector_token',
  'clipboard_collector_status', 'append_clipboard_captures',
])
// 设备端点绕过网页登录，仍严格遵守管理员的全局只读状态。
export function assertClipboardCollectorCommandWritable(command, readOnly) {
  if (readOnly && CLIPBOARD_COLLECTOR_PUBLIC_COMMANDS.has(command) && command !== 'clipboard_collector_status') throw collectorError('CLIPBOARD_COLLECTOR_READ_ONLY', '管理员已禁用写入，请保留本机队列', 403)
}
export const captureDigest = (value) => createHash('sha256').update(value).digest('hex')
export const collectorToken = () => randomBytes(32).toString('base64url')
export function collectorSecretMatches(expectedHash, secret) {
  const expected = Buffer.from(expectedHash ?? '0'.repeat(64))
  const actual = Buffer.from(captureDigest(`${secret ?? ''}`))
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
export function collectorError(code, message, statusCode = 400, details) {
  const error = new Error(message)
  Object.assign(error, { code, statusCode, ...(details ? { details } : {}) })
  return error
}
// 公开设备端点具有独立的小型限流器，不让猜配对码的流量占据数据库写锁。
export function createClipboardCollectorRateLimiter({ limit = 120, windowMs = 60000, maxBuckets = 4000, clock = Date.now } = {}) {
  const buckets = new Map()
  return {
    check(command, clientKey) {
      if (!CLIPBOARD_COLLECTOR_PUBLIC_COMMANDS.has(command)) return
      const now = clock()
      for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key)
      const key = `${command}:${clientKey}`
      const bucket = buckets.get(key) ?? { until: now + windowMs, count: 0 }
      if (bucket.count >= limit || !buckets.has(key) && buckets.size >= maxBuckets) throw collectorError('CLIPBOARD_COLLECTOR_RATE_LIMITED', '剪贴板助手请求过于频繁，请稍后重试', 429)
      bucket.count += 1
      buckets.set(key, bucket)
    },
  }
}