const ASSET_DATA_URL_CACHE_LIMIT = 300
const MEDIA_MISSING_CACHE_LIMIT = 500
const MEDIA_ROW_CACHE_MS = 30 * 1000
const MEDIA_ROW_CACHE_LIMIT = 1000

export const MEDIA_CACHE_SECONDS = 30 * 24 * 60 * 60
export const MEDIA_MISSING_CACHE_SECONDS = 60

const assetDataUrlCache = new Map()
const missingMediaCache = new Map()
const mediaAssetRowCache = new Map()
let backgroundSummaryCache = null

// 中文注释：是什么：读取 data URL LRU 缓存；为什么：备份导出和媒体预览可能重复读取同一文件；用处：图片 data URL 生成；目的：把缓存淘汰策略集中在媒体层。
export function getCachedAssetDataUrl(cacheKey) {
  const cached = assetDataUrlCache.get(cacheKey)
  if (cached !== undefined) {
    assetDataUrlCache.delete(cacheKey)
    assetDataUrlCache.set(cacheKey, cached)
  }
  return cached
}

// 中文注释：是什么：写入 data URL LRU 缓存；为什么：路径缓存需要统一容量上限；用处：图片 data URL 生成；目的：避免入口层直接操作缓存 Map。
export function setCachedAssetDataUrl(cacheKey, value) {
  assetDataUrlCache.set(cacheKey, value)
  while (assetDataUrlCache.size > ASSET_DATA_URL_CACHE_LIMIT) {
    assetDataUrlCache.delete(assetDataUrlCache.keys().next().value)
  }
}

export function mediaMissingCacheKey(scope, id, variant) {
  return `${scope}:${Number(id)}:${variant}`
}

// 中文注释：是什么：判断缺失媒体短缓存；为什么：同一缺失文件可能被浏览器连续请求；用处：/api/media 响应；目的：减少重复查库和查文件。
export function hasCachedMissingMedia(cacheKey) {
  const expiresAt = missingMediaCache.get(cacheKey)
  if (!expiresAt) return false
  if (expiresAt > Date.now()) return true
  missingMediaCache.delete(cacheKey)
  return false
}

// 中文注释：是什么：记录缺失媒体短缓存；为什么：缺失文件返回 404 后短时间内结果通常不变；用处：/api/media 响应；目的：控制缓存大小并降低重复 I/O。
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

// 中文注释：是什么：读取媒体行缓存；为什么：浏览器加载原图和缩略图会频繁命中同一资产；用处：/api/media 查库；目的：让 HTTP 媒体服务复用短生命周期缓存。
export async function cachedMediaAssetRow(conn, scope, id) {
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

export function getBackgroundSummaryCache() {
  return backgroundSummaryCache
}

export function setBackgroundSummaryCache(value) {
  backgroundSummaryCache = value
}

// 中文注释：是什么：清理媒体运行时缓存；为什么：上传、删除、恢复会让文件和数据库行同时变化；用处：素材、历史、背景图变更后调用；目的：统一缓存失效规则。
export function clearMediaRuntimeCaches(scope = '') {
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
