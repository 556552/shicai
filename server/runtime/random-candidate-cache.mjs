import { readNumberEnv } from '../utils/numbers.mjs'

const RANDOM_CANDIDATE_CACHE_LIMIT = readNumberEnv('RANDOM_CANDIDATE_CACHE_LIMIT', 24, { integer: true, min: 1, max: 500 })
const RANDOM_CANDIDATE_CACHE_TTL_MS = readNumberEnv('RANDOM_CANDIDATE_CACHE_TTL_MS', 60_000, { integer: true, min: 100, max: 60 * 60_000 })

const entries = new Map()
let generation = 0

export function clearRandomCandidateCache() {
  generation += 1
  entries.clear()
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
    if (generation !== loadGeneration) entries.delete(key)
    return value
  } catch (error) {
    if (entries.get(key) === entry) entries.delete(key)
    throw error
  }
}
