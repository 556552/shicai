import { createHash } from 'node:crypto'
import { readNumberEnv } from '../utils/numbers.mjs'

const RANDOM_CANDIDATE_CACHE_LIMIT = readNumberEnv('RANDOM_CANDIDATE_CACHE_LIMIT', 24, { integer: true, min: 1, max: 500 })
const RANDOM_CANDIDATE_CACHE_TTL_MS = readNumberEnv('RANDOM_CANDIDATE_CACHE_TTL_MS', 60_000, { integer: true, min: 100, max: 60 * 60_000 })
const RANDOM_CANDIDATE_CACHE_MAX_BYTES = readNumberEnv('RANDOM_CANDIDATE_CACHE_MAX_BYTES', 64 * 1024 * 1024, {
  integer: true,
  min: 1024 * 1024,
  max: 2 * 1024 * 1024 * 1024,
})

const entries = new Map()
let generation = 0
let cachedBytes = 0

const sweepTimer = setInterval(() => sweepExpiredEntries(Date.now()), Math.min(30_000, RANDOM_CANDIDATE_CACHE_TTL_MS))
sweepTimer.unref?.()

export function clearRandomCandidateCache() {
  generation += 1
  entries.clear()
  cachedBytes = 0
}

export async function randomCandidateDataVersion(conn) {
  const [versionRows] = await conn.query(`SELECT
    (SELECT scope_uid FROM clipboard_states WHERE id = 1) AS dataset_scope,
    (SELECT COALESCE(MAX(id), 0) FROM data_versions WHERE target_type IN ('material_item', 'material_group')) AS data_version,
    (SELECT COALESCE(MAX(updated_at), '') FROM material_items) AS material_updated_at,
    (SELECT COALESCE(MAX(id), 0) FROM material_items) AS material_id,
    (SELECT COALESCE(MAX(updated_at), '') FROM material_groups) AS group_updated_at`)
  const version = versionRows[0] ?? {}
  return createHash('sha256').update(JSON.stringify([
    version.dataset_scope,
    version.data_version,
    version.material_updated_at,
    version.material_id,
    version.group_updated_at,
  ])).digest('hex').slice(0, 24)
}

export async function cachedRandomCandidateBundle(key, loader, options = {}) {
  const now = Date.now()
  sweepExpiredEntries(now)
  const cached = entries.get(key)
  if (cached && cached.expiresAt > now) {
    entries.delete(key)
    entries.set(key, cached)
    return cached.promise
  }
  if (cached) deleteEntry(key, cached)

  const loadGeneration = generation
  const promise = Promise.resolve().then(loader)
  const entry = { bytes: 0, expiresAt: now + RANDOM_CANDIDATE_CACHE_TTL_MS, promise }
  entries.set(key, entry)
  trimEntries()
  try {
    const value = await promise
    if (generation !== loadGeneration) {
      if (entries.get(key) === entry) deleteEntry(key, entry)
      // 中文注释：失效期间完成的旧查询不能返回给调用方；复用新代加载或重新读取一次。
      return cachedRandomCandidateBundle(key, loader, options)
    }
    if (entries.get(key) === entry) {
      entry.bytes = Math.max(0, Math.floor(Number(options.estimateBytes?.(value)) || 0))
      cachedBytes += entry.bytes
      trimEntries()
    }
    return value
  } catch (error) {
    if (entries.get(key) === entry) deleteEntry(key, entry)
    throw error
  }
}

function sweepExpiredEntries(now) {
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= now) deleteEntry(key, entry)
  }
}

function trimEntries() {
  while (entries.size > RANDOM_CANDIDATE_CACHE_LIMIT || cachedBytes > RANDOM_CANDIDATE_CACHE_MAX_BYTES) {
    const oldestKey = entries.keys().next().value
    if (oldestKey === undefined) break
    deleteEntry(oldestKey, entries.get(oldestKey))
  }
}

function deleteEntry(key, entry) {
  if (!entry || entries.get(key) !== entry) return
  entries.delete(key)
  cachedBytes = Math.max(0, cachedBytes - (entry.bytes || 0))
}
