import { assetMediaPath } from './assets.mjs'
import { getBackgroundSummaryCache, setBackgroundSummaryCache } from './cache.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { pageLimit, pageOffset } from '../utils/numbers.mjs'

const DEFAULT_BACKGROUND_PAGE_SIZE = 80
const MAX_BACKGROUND_PAGE_SIZE = 240

export function normalizeBackgroundMotionPreset(value) {
  return ['still', 'slow', 'soft'].includes(value) ? value : 'soft'
}

// 中文注释：是什么：背景调色板归一化；为什么：背景图配置可能来自上传、导入或旧备份；用处：背景列表、上传、更新和恢复；目的：保持可控的颜色字段格式。
export function normalizeBackgroundPalette(value) {
  const source = typeof value === 'string' ? parseJsonObject(value) : value
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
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

export function backgroundAssetFromRow(row) {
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

function backgroundLikePattern(value) {
  return `%${value.replace(/[\\%_]/g, (part) => `\\${part}`)}%`
}

export function normalizeBackgroundQuery(payload = {}) {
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

// 中文注释：是什么：生成背景图库筛选 SQL；为什么：列表接口需要统一搜索、状态、动效和分页规则；用处：list_background_assets；目的：让背景命令不重复拼接查询条件。
export function backgroundWhereClause(filters = {}) {
  const query = normalizeBackgroundQuery(filters)
  const conditions = ['deleted_at IS NULL']
  const params = []

  if (query.statusFilter === 'enabled') conditions.push('enabled = 1 AND weight > 0')
  if (query.statusFilter === 'disabled') conditions.push('(enabled = 0 OR weight <= 0)')
  if (query.motionFilter !== 'all') {
    conditions.push('motion_preset = ?')
    params.push(query.motionFilter)
  }
  if (query.searchTerm) {
    const keyword = backgroundLikePattern(query.searchTerm)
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

export function backgroundOrderBy(sortMode) {
  if (sortMode === 'created_desc') return 'created_at DESC, id DESC'
  if (sortMode === 'weight_desc') return 'weight DESC, updated_at DESC, id DESC'
  if (sortMode === 'weight_asc') return 'weight ASC, updated_at DESC, id DESC'
  if (sortMode === 'title_asc') return "COALESCE(NULLIF(title, ''), file_name) ASC, id ASC"
  return 'updated_at DESC, id DESC'
}

// 中文注释：是什么：读取背景图库摘要；为什么：列表和随机选择需要总量、启用数和权重信息；用处：背景图库接口；目的：通过媒体缓存层统一摘要缓存失效。
export async function backgroundAssetSummary(conn) {
  const cached = getBackgroundSummaryCache()
  if (cached) return cached
  const [rows] = await conn.query(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN enabled = 1 AND weight > 0 THEN 1 ELSE 0 END), 0) AS enabled_count,
      COALESCE(SUM(CASE WHEN enabled = 0 OR weight <= 0 THEN 1 ELSE 0 END), 0) AS disabled_count,
      COALESCE(SUM(CASE WHEN enabled = 1 AND weight > 0 THEN weight ELSE 0 END), 0) AS total_weight
    FROM background_assets
    WHERE deleted_at IS NULL
  `)
  const row = rows[0] ?? {}
  const summary = {
    total: Number(row.total ?? 0),
    enabledCount: Number(row.enabled_count ?? 0),
    disabledCount: Number(row.disabled_count ?? 0),
    totalWeight: Number(row.total_weight ?? 0),
  }
  setBackgroundSummaryCache(summary)
  return summary
}

export function backgroundRandomCandidates(assets) {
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
