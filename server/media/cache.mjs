const ASSET_DATA_URL_CACHE_LIMIT = 300
const MEDIA_MISSING_CACHE_LIMIT = 500
const MEDIA_ROW_CACHE_MS = 30 * 1000
const MEDIA_ROW_CACHE_LIMIT = 1000

export const MEDIA_CACHE_SECONDS = 30 * 24 * 60 * 60
export const MEDIA_MISSING_CACHE_SECONDS = 60

const assetDataUrlCache = new Map()
const missingMediaCache = new Map()
const mediaScopeGenerations = { material: 0, history: 0, background: 0 }
const mediaAssetRowCache = new Map()
let backgroundSummaryCache = null

export function getCachedAssetDataUrl(cacheKey) {
  const cached = assetDataUrlCache.get(cacheKey)
  if (cached !== undefined) {
    assetDataUrlCache.delete(cacheKey)
    assetDataUrlCache.set(cacheKey, cached)
  }
  return cached
}

export function setCachedAssetDataUrl(cacheKey, value) {
  assetDataUrlCache.set(cacheKey, value)
  while (assetDataUrlCache.size > ASSET_DATA_URL_CACHE_LIMIT) {
    assetDataUrlCache.delete(assetDataUrlCache.keys().next().value)
  }
}

export function mediaMissingCacheKey(scope, id, variant) {
  return `${scope}:${Number(id)}:${variant}:${mediaScopeGenerations[scope] ?? 0}`
}

export function hasCachedMissingMedia(cacheKey) {
  const expiresAt = missingMediaCache.get(cacheKey)
  if (!expiresAt) return false
  if (expiresAt > Date.now()) return true
  missingMediaCache.delete(cacheKey)
  return false
}

export function rememberMissingMedia(cacheKey) {
  missingMediaCache.set(cacheKey, Date.now() + MEDIA_MISSING_CACHE_SECONDS * 1000)
  while (missingMediaCache.size > MEDIA_MISSING_CACHE_LIMIT) {
    missingMediaCache.delete(missingMediaCache.keys().next().value)
  }
}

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
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [id],
    )
    return rows[0] ?? null
  }
  return null
}

export async function cachedMediaAssetRow(withConnection, scope, id) {
  const cacheKey = `${scope}:${Number(id)}`
  const cached = mediaAssetRowCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    mediaAssetRowCache.delete(cacheKey)
    mediaAssetRowCache.set(cacheKey, cached)
    return cached.promise
  }
  mediaAssetRowCache.delete(cacheKey)
  // 先登记在途请求：相同图片只租一次连接，命中缓存完全不占连接池。
  const entry = { expiresAt: Infinity, promise: null }
  entry.promise = Promise.resolve().then(() => withConnection((conn) => mediaAssetRow(conn, scope, id)))
    .then((row) => {
      entry.expiresAt = Date.now() + MEDIA_ROW_CACHE_MS
      return row
    }).catch((error) => {
      // 失效或淘汰后的旧任务不能清除后来建立的新缓存。
      if (mediaAssetRowCache.get(cacheKey) === entry) mediaAssetRowCache.delete(cacheKey)
      throw error
    })
  mediaAssetRowCache.set(cacheKey, entry)
  while (mediaAssetRowCache.size > MEDIA_ROW_CACHE_LIMIT) {
    mediaAssetRowCache.delete(mediaAssetRowCache.keys().next().value)
  }
  return entry.promise
}

export function cachedBackgroundSummary(loader) {
  if (!backgroundSummaryCache) {
    // Promise 本身就是代际标识，清理后旧查询结束也不会重新填回缓存。
    const pending = Promise.resolve().then(loader).catch((error) => {
      if (backgroundSummaryCache === pending) backgroundSummaryCache = null
      throw error
    })
    backgroundSummaryCache = pending
  }
  return backgroundSummaryCache
}

export function clearMediaRuntimeCaches(scope = '') {
  const prefix = scope ? `${scope}:` : ''
  // 缺失检查跨越异步 SQL / stat，旧请求只能写入已失效的代际键。
  for (const key of Object.keys(mediaScopeGenerations)) {
    if (!scope || scope === key) mediaScopeGenerations[key] += 1
  }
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
