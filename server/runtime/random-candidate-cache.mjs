import { createHash } from 'node:crypto'
import { readNumberEnv } from '../utils/numbers.mjs'

const RANDOM_CANDIDATE_CACHE_LIMIT = readNumberEnv('RANDOM_CANDIDATE_CACHE_LIMIT', 24, { integer: true, min: 1, max: 500 })
const RANDOM_CANDIDATE_CACHE_TTL_MS = readNumberEnv('RANDOM_CANDIDATE_CACHE_TTL_MS', 60_000, { integer: true, min: 100, max: 60 * 60_000 })

const entries = new Map()
let generation = 0

export function clearRandomCandidateCache() {
  generation += 1
  entries.clear()
}

export async function randomCandidateDataVersion(conn) {
  const [versionRows] = await conn.query(`SELECT
    (SELECT COALESCE(MAX(id), 0) FROM data_versions) AS data_version,
    (SELECT COALESCE(MAX(updated_at), '') FROM material_items) AS material_updated_at,
    (SELECT COALESCE(MAX(id), 0) FROM material_items) AS material_id,
    (SELECT COALESCE(MAX(updated_at), '') FROM material_groups) AS group_updated_at,
    (SELECT COALESCE(MAX(updated_at), '') FROM random_item_stats) AS stats_updated_at,
    (SELECT COALESCE(MAX(last_hit_history_id), 0) FROM random_item_stats) AS stats_history_id`)
  const version = versionRows[0] ?? {}
  return createHash('sha256').update(JSON.stringify([
    version.data_version,
    version.material_updated_at,
    version.material_id,
    version.group_updated_at,
    version.stats_updated_at,
    version.stats_history_id,
  ])).digest('hex').slice(0, 24)
}

export async function cachedRandomCandidateBundle(key, loader) {
  const now = Date.now()
  const cached = entries.get(key)
  if (cached && cached.expiresAt > now) {
    entries.delete(key)
    entries.set(key, cached)
    return cached.promise
  }
  if (cached) entries.delete(key)

  const loadGeneration = generation
  const promise = Promise.resolve().then(loader)
  const entry = { expiresAt: now + RANDOM_CANDIDATE_CACHE_TTL_MS, promise }
  entries.set(key, entry)
  while (entries.size > RANDOM_CANDIDATE_CACHE_LIMIT) entries.delete(entries.keys().next().value)
  try {
    const value = await promise
    if (generation !== loadGeneration) {
      if (entries.get(key) === entry) entries.delete(key)
      // 中文注释：失效期间完成的旧查询不能返回给调用方；复用新代加载或重新读取一次。
      return cachedRandomCandidateBundle(key, loader)
    }
    return value
  } catch (error) {
    if (entries.get(key) === entry) entries.delete(key)
    throw error
  }
}
