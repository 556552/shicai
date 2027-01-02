import { normalizeMaterialGroupMode } from '../../shared/materialHierarchy.mjs'
import { projectMaterialGroupHierarchy, usableMaterialGroupSql } from './material-hierarchy.mjs'
import { requiresMaterialCustomFieldIndex, syncMaterialCustomFieldIndexInBatches } from './custom-field-index.mjs'
import { readPublicDbConfig } from '../db/config.mjs'
import { DEFAULT_SETTINGS, loadSettings, normalizeResultDisplayMode } from '../db/settings.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { safeNumber } from '../utils/numbers.mjs'
import { withConfiguredConn, withConfiguredReadConn } from './schema.mjs'
import { APP_INITIAL_LOAD_CONCURRENCY, MAX_APP_QUOTE_ITEMS } from './config.mjs'
import { DEFAULT_MATERIAL_PAGE_SIZE, loadMaterialPage, resolveActiveGroupId } from './material-helpers.mjs'
import { DEFAULT_HISTORY_PAGE_SIZE, countAllHistory, loadHistoryPage } from './history-helpers.mjs'
import { loadTagStats } from './tags.mjs'
import { EMPTY_MEMORY_DATA, loadMemoryData } from './memory-helpers.mjs'
import { publicDocumentImportPolicy } from './import-policy.mjs'
import { normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'
import { invalidationResponseRequested } from './command-response-mode.mjs'

const DISPLAY_CONFIG_VERSION = 6
const DEFAULT_MARKDOWN_RENDER_CHARS = 8 * 1024 * 1024
const DEFAULT_MARKDOWN_CODE_HIGHLIGHT_CHARS = 20000
const DISPLAY_FEEDBACK_WINDOW_DAYS = 7
const DISPLAY_LOW_QUALITY_SCORE = 75
const DISPLAY_PRESET_IDS = new Set(['default', 'exam', 'workflow', 'knowledge', 'quote', 'longform', 'media', 'table', 'code'])
const APP_DATA_RESOURCES = new Set(['history', 'materials', 'memory', 'quotes', 'settings', 'tags'])
// 中文注释：单批最多占用 3 条连接，既并行缩短延迟，也避免局部刷新挤满共享连接池。
const APP_RESOURCE_LOAD_CONCURRENCY = 3
const DEFAULT_GROUP_DISPLAY_CONFIG = {
  version: DISPLAY_CONFIG_VERSION,
  presetId: 'default',
  defaultMode: 'auto',
  preferReaderForLongText: true,
  forceRawWhenLowConfidence: false,
  actionWords: [],
  resultWords: [],
  fieldLabels: [],
  fieldMappings: [],
  fieldSource: {
    type: 'auto',
    separator: 'auto',
    customSeparator: '',
    pattern: '',
  },
  templates: {},
  reader: {
    fontScale: 'standard',
    lineHeight: 'standard',
    highlightKeywords: [],
    outlineMode: 'auto',
  },
  markdown: {
    enabled: true,
    autoDetect: true,
    renderMermaid: true,
    maxRenderChars: DEFAULT_MARKDOWN_RENDER_CHARS,
    highlightCode: true,
    showLineNumbers: false,
    showCodeHeader: true,
    maxHighlightChars: DEFAULT_MARKDOWN_CODE_HIGHLIGHT_CHARS,
  },
  featureFlags: {
    diagnostics: false,
    visualScoring: true,
    worker: true,
    safeRenderer: true,
  },
  algorithmVariant: 'stable',
}
function normalizeGroupDisplayConfig(config = null) {
  const source = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  const presetId = DISPLAY_PRESET_IDS.has(`${source.presetId ?? ''}`) ? `${source.presetId}` : 'default'
  const presetReader = presetId === 'exam' || presetId === 'longform'
    ? { lineHeight: 'relaxed', outlineMode: 'always' }
    : undefined
  return {
    version: DISPLAY_CONFIG_VERSION,
    presetId,
    defaultMode: normalizeResultDisplayMode(source.defaultMode ?? DEFAULT_GROUP_DISPLAY_CONFIG.defaultMode),
    preferReaderForLongText: source.preferReaderForLongText !== false,
    forceRawWhenLowConfidence: Boolean(source.forceRawWhenLowConfidence ?? DEFAULT_GROUP_DISPLAY_CONFIG.forceRawWhenLowConfidence),
    actionWords: normalizeStringList(source.actionWords, 80),
    resultWords: normalizeStringList(source.resultWords, 80),
    fieldLabels: normalizeStringList(source.fieldLabels, 12),
    fieldMappings: normalizeFieldMappings(source.fieldMappings),
    fieldSource: normalizeFieldSource(source.fieldSource),
    templates: normalizeDisplayTemplates(source.templates),
    reader: normalizeReaderConfig(source.reader ?? presetReader),
    markdown: normalizeMarkdownConfig(source.markdown, Number(source.version ?? 0) < DISPLAY_CONFIG_VERSION),
    featureFlags: normalizeDisplayFeatureFlags(source.featureFlags),
    algorithmVariant: source.algorithmVariant === 'next' ? 'next' : 'stable',
  }
}

function normalizeStringList(value, limit) {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => `${item ?? ''}`.trim())
    .filter(Boolean)
    .slice(0, limit)
}

function normalizeFieldMappings(value) {
  if (!Array.isArray(value)) return []
  const mappings = []
  for (const item of value) {
    const source = item && typeof item === 'object' && !Array.isArray(item) ? item : {}
    const index = Number(source.index)
    const label = `${source.label ?? ''}`.trim()
    if (!Number.isInteger(index) || index < 0 || index > 63 || !label) continue
    mappings.push({
      index,
      label,
      role: normalizeFieldRole(source.role),
      sourceKey: `${source.sourceKey ?? ''}`.trim().slice(0, 80) || undefined,
      visible: source.visible !== false,
      maxLines: normalizeFieldMaxLines(source.maxLines),
    })
    if (mappings.length >= 24) break
  }
  return mappings
}

function normalizeFieldSource(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    type: ['separator', 'line', 'regex', 'json'].includes(source.type) ? source.type : 'auto',
    separator: ['tab', 'space', 'comma', 'pipe', 'custom'].includes(source.separator) ? source.separator : 'auto',
    customSeparator: `${source.customSeparator ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 12),
    pattern: `${source.pattern ?? ''}`.trim().slice(0, 400),
  }
}

function normalizeFieldMaxLines(value) {
  const lines = safeNumber(value)
  return Number.isInteger(lines) && lines > 0 && lines <= 12 ? lines : undefined
}

function normalizeFieldRole(value) {
  return ['id', 'title', 'module', 'action', 'object', 'result', 'note'].includes(value) ? value : undefined
}

function normalizeDisplayTemplates(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    title: normalizeTemplateValue(source.title),
    summary: normalizeTemplateValue(source.summary),
    copy: normalizeTemplateValue(source.copy),
  }
}

function normalizeTemplateValue(value) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim()
  return text.length > 240 ? text.slice(0, 240) : text
}

function normalizeReaderConfig(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const outlineMode = ['auto', 'always', 'off'].includes(source.outlineMode)
    ? source.outlineMode
    : source.showOutline === true
      ? 'always'
      : source.showOutline === false
        ? 'off'
        : 'auto'
  return {
    fontScale: ['small', 'standard', 'large'].includes(source.fontScale) ? source.fontScale : 'standard',
    lineHeight: ['compact', 'standard', 'relaxed'].includes(source.lineHeight) ? source.lineHeight : 'standard',
    highlightKeywords: normalizeStringList(source.highlightKeywords, 24),
    outlineMode,
    ...(outlineMode === 'auto' ? {} : { showOutline: outlineMode === 'always' }),
  }
}

function normalizeMarkdownConfig(value, migrateLegacyDefault = false) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const configuredRenderChars = Math.floor(safeNumber(source.maxRenderChars) ?? DEFAULT_MARKDOWN_RENDER_CHARS)
  // v4/v5 的历史默认值随显示配置升级，用户显式设置的其他上限保持不变。
  const maxRenderChars = migrateLegacyDefault && (configuredRenderChars === 30000 || configuredRenderChars === 500000)
    ? DEFAULT_MARKDOWN_RENDER_CHARS
    : configuredRenderChars
  const maxHighlightChars = Math.floor(safeNumber(source.maxHighlightChars) ?? DEFAULT_MARKDOWN_CODE_HIGHLIGHT_CHARS)
  return {
    enabled: source.enabled !== false,
    autoDetect: source.autoDetect !== false,
    renderMermaid: source.renderMermaid !== false,
    maxRenderChars: Math.max(1000, Math.min(DEFAULT_MARKDOWN_RENDER_CHARS, maxRenderChars)),
    highlightCode: source.highlightCode !== false,
    showLineNumbers: source.showLineNumbers === true,
    showCodeHeader: source.showCodeHeader !== false,
    maxHighlightChars: Math.max(500, Math.min(100000, maxHighlightChars)),
  }
}

function normalizeDisplayFeatureFlags(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    diagnostics: Boolean(source.diagnostics),
    visualScoring: source.visualScoring !== false,
    worker: source.worker !== false,
    safeRenderer: source.safeRenderer !== false,
  }
}

function incrementCount(map, key) {
  if (!key) return
  map.set(key, (map.get(key) ?? 0) + 1)
}

function topCount(map) {
  return [...map.entries()].sort((left, right) => right[1] - left[1])[0] ?? null
}

function topCounts(map, limit) {
  return [...map.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([flag, count]) => ({ flag, count }))
}

function createDisplayFeedbackStats(groupId) {
  return {
    groupId,
    totalCount: 0,
    feedbackCount: 0,
    expandCount: 0,
    copyCount: 0,
    lowQualityCount: 0,
    scoreTotal: 0,
    scoreCount: 0,
    preferredModeCounts: new Map(),
    kindCounts: new Map(),
    riskFlagCounts: new Map(),
  }
}

function buildDisplayFeedbackSuggestion(stats, config) {
  if (!stats.totalCount) return null
  const averageScore = stats.scoreCount ? Math.round(stats.scoreTotal / stats.scoreCount) : 0
  const topPreferredMode = topCount(stats.preferredModeCounts)
  const topKind = topCount(stats.kindCounts)
  const tableCount = stats.preferredModeCounts.get('table') ?? 0
  const lowStructureCount = stats.riskFlagCounts.get('low_structure_confidence') ?? 0
  const clippedCount = stats.riskFlagCounts.get('important_text_clipped') ?? 0
  const hasFieldConfig = Boolean(config.fieldMappings?.length || config.fieldLabels?.length)
  const suggestions = []

  if (tableCount >= 2 && tableCount / stats.totalCount >= 0.35 && config.defaultMode !== 'table') {
    suggestions.push({
      code: 'table_mode',
      level: 'warning',
      title: '建议切换为表格模式',
      message: `${tableCount} 次展示更适合表格，当前默认模式仍是 ${config.defaultMode ?? 'auto'}。`,
      action: 'set_table_mode',
    })
  }
  if ((lowStructureCount >= 2 || (tableCount >= 2 && !hasFieldConfig)) && !hasFieldConfig) {
    suggestions.push({
      code: 'field_mapping',
      level: 'warning',
      title: '建议设置字段映射',
      message: `字段结构识别不稳定 ${lowStructureCount} 次，可补充字段标签或映射提升表格质量。`,
      action: 'set_field_mapping',
    })
  }
  if (stats.expandCount >= 3 && stats.expandCount / stats.totalCount >= 0.35 && config.preferReaderForLongText === false) {
    suggestions.push({
      code: 'reader_mode',
      level: 'info',
      title: '建议开启长文本阅读模式',
      message: `用户展开原文 ${stats.expandCount} 次，说明当前摘要可能不足以承载长内容。`,
      action: 'enable_reader',
    })
  }
  if ((stats.lowQualityCount >= 2 || clippedCount >= 2) && averageScore < DISPLAY_LOW_QUALITY_SCORE && !config.forceRawWhenLowConfidence) {
    suggestions.push({
      code: 'raw_fallback',
      level: 'warning',
      title: '建议开启低分原文兜底',
      message: `低分展示 ${stats.lowQualityCount} 次，平均 ${averageScore} 分，开启兜底可减少裁剪和误排版。`,
      action: 'enable_raw_fallback',
    })
  }
  if (stats.feedbackCount >= 2 && !config.featureFlags?.diagnostics) {
    suggestions.push({
      code: 'diagnostics',
      level: 'info',
      title: '建议开启默认诊断',
      message: `用户反馈 ${stats.feedbackCount} 次，默认诊断可保留规则命中和质量原因。`,
      action: 'enable_diagnostics',
    })
  }
  if (!suggestions.length && stats.copyCount >= Math.max(3, Math.ceil(stats.totalCount * 0.45)) && averageScore >= 80) {
    suggestions.push({
      code: 'keep_current',
      level: 'info',
      title: '当前配置可保留',
      message: `复制 ${stats.copyCount} 次且平均 ${averageScore} 分，暂未发现明显配置问题。`,
    })
  }

  return {
    observationWindowDays: DISPLAY_FEEDBACK_WINDOW_DAYS,
    totalCount: stats.totalCount,
    feedbackCount: stats.feedbackCount,
    expandCount: stats.expandCount,
    copyCount: stats.copyCount,
    lowQualityCount: stats.lowQualityCount,
    averageScore,
    topPreferredMode: topPreferredMode ? topPreferredMode[0] : null,
    topKind: topKind ? topKind[0] : null,
    topRiskFlags: topCounts(stats.riskFlagCounts, 5),
    suggestions: suggestions.slice(0, 4),
  }
}

/** 中文注释：三种 item_key 形态（material:<id> / item:<id> / media-…-<id>）尾部都是素材 id。 */
function parseObservationItemId(itemKey) {
  const key = `${itemKey ?? ''}`
  const match = /^(?:material|item):(\d+)$/.exec(key) ?? /^media-.+-(\d+)$/.exec(key)
  if (!match) return null
  const id = Number(match[1])
  return Number.isFinite(id) && id > 0 ? id : null
}

/** 中文注释：按 id 批量反查素材所属分组（仅存活素材与存活分组），1000 个占位符一批。 */
async function loadObservationItemGroups(conn, itemIds) {
  const groupByItem = new Map()
  for (let start = 0; start < itemIds.length; start += 1000) {
    const batch = itemIds.slice(start, start + 1000)
    const [rows] = await conn.query(
      `SELECT i.id, i.group_id
       FROM material_items i
       INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
       WHERE i.deleted_at IS NULL AND i.id IN (${batch.map(() => '?').join(', ')})`,
      batch,
    )
    for (const row of rows) groupByItem.set(Number(row.id), Number(row.group_id))
  }
  return groupByItem
}

async function loadDisplayFeedbackStats(conn) {
  // 中文注释：观测与素材的关联拆成两步——先取观测行、JS 解析 item_key，再按 id 批量反查分组。
  // 原表达式 JOIN（CONCAT/SUBSTRING_INDEX 两侧全函数）任何索引都用不上，是 O(观测数×素材数)
  // 的嵌套全表扫；该函数被 71 个返回 appData 的写命令调用，大库下会劣化到秒/分钟级。
  const [observationRows] = await conn.query(`
    SELECT event_type, item_key, kind, preferred_mode, quality_score, risk_flags_json
    FROM display_observations
    WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${DISPLAY_FEEDBACK_WINDOW_DAYS} DAY)
    ORDER BY id DESC
    LIMIT 2000
  `)
  const observations = []
  const itemIds = new Set()
  for (const row of observationRows) {
    const itemId = parseObservationItemId(row.item_key)
    if (itemId === null) continue
    observations.push({ row, itemId })
    itemIds.add(itemId)
  }
  const groupByItem = await loadObservationItemGroups(conn, [...itemIds])
  const statsByGroup = new Map()
  for (const { row, itemId } of observations) {
    const groupId = groupByItem.get(itemId) ?? 0
    if (!Number.isFinite(groupId) || groupId <= 0) continue
    const stats = statsByGroup.get(groupId) ?? createDisplayFeedbackStats(groupId)
    stats.totalCount += 1
    if (row.event_type === 'feedback') stats.feedbackCount += 1
    if (row.event_type === 'expand') stats.expandCount += 1
    if (row.event_type === 'copy') stats.copyCount += 1
    const score = Number(row.quality_score)
    if (Number.isFinite(score)) {
      stats.scoreTotal += score
      stats.scoreCount += 1
      if (score < DISPLAY_LOW_QUALITY_SCORE) stats.lowQualityCount += 1
    }
    incrementCount(stats.preferredModeCounts, `${row.preferred_mode ?? ''}`.trim())
    incrementCount(stats.kindCounts, `${row.kind ?? ''}`.trim())
    for (const flag of parseJsonStringArray(row.risk_flags_json)) {
      incrementCount(stats.riskFlagCounts, flag)
    }
    statsByGroup.set(groupId, stats)
  }
  return statsByGroup
}

async function loadGroups(conn, options = {}) {
  const itemTotals = conn.driver === 'mysql' ? 'material_catalog_totals' : `(
      SELECT
        group_id,
        COUNT(id) AS item_count,
        SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled_item_count,
        SUM(OCTET_LENGTH(value)) AS content_bytes,
        MAX(updated_at) AS updated_at
      FROM material_items
      WHERE deleted_at IS NULL
      GROUP BY group_id
    )`
  // 汇总行缺失时只回查该库，正常请求继续直接读取事务汇总。
  const total = (column, aggregate) => conn.driver === 'mysql'
    ? `COALESCE(c.${column}, (SELECT ${aggregate} FROM material_items m
        WHERE m.group_id = g.id AND m.deleted_at IS NULL), 0)`
    : `COALESCE(c.${column}, 0)`
  const lastItemUpdate = conn.driver === 'mysql' ? `(
    SELECT m.updated_at FROM material_items m
    WHERE m.group_id = g.id AND m.deleted_at IS NULL
    ORDER BY m.updated_at DESC, m.id DESC LIMIT 1
  )` : 'c.updated_at'
  // 正文与有效文件分别聚合，避免附件/资源的一对多关联放大素材数量；同库共享文件按存储路径只计一次。
  const [rows] = await conn.query(`
    SELECT
      g.id,
      g.name,
      g.description,
      g.category_id,
      g.parent_group_id,
      g.content_mode,
      g.sort_order,
      g.display_config_json,
      g.field_schema_json,
      g.archived,
      DATE_FORMAT(g.archived_at, '%Y-%m-%d %H:%i:%s') AS archived_at,
      DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
      ${total('item_count', 'COUNT(*)')} AS item_count,
      ${total('enabled_item_count', 'SUM(m.enabled = 1)')} AS enabled_item_count,
      ${total('content_bytes', 'SUM(OCTET_LENGTH(m.value))')} + COALESCE(f.file_bytes, 0) AS size_bytes,
      DATE_FORMAT(${lastItemUpdate}, '%Y-%m-%d %H:%i:%s') AS item_updated_at,
      DATE_FORMAT(f.updated_at, '%Y-%m-%d %H:%i:%s') AS file_updated_at
    FROM material_groups g
    LEFT JOIN ${itemTotals} c ON c.group_id = g.id
    LEFT JOIN (
      SELECT group_id, SUM(file_size) AS file_bytes, MAX(updated_at) AS updated_at
      FROM (
        SELECT group_id, MAX(file_size) AS file_size, MAX(updated_at) AS updated_at
        FROM (
          SELECT i.group_id, a.file_path, a.file_size,
            CASE WHEN a.created_at > i.updated_at THEN a.created_at ELSE i.updated_at END AS updated_at
          FROM material_assets a
          INNER JOIN material_items i ON i.id = a.item_id
          WHERE i.deleted_at IS NULL
          UNION ALL
          SELECT group_id, file_path, file_size, updated_at
          FROM library_files WHERE deleted_at IS NULL
          UNION ALL
          SELECT lf.group_id, r.file_path, r.file_size,
            CASE WHEN r.created_at > lf.updated_at THEN r.created_at ELSE lf.updated_at END AS updated_at
          FROM library_file_resources r
          INNER JOIN library_files lf ON lf.id = r.file_id
          WHERE lf.deleted_at IS NULL
        ) stored_files
        GROUP BY group_id, HEX(file_path)
      ) unique_files
      GROUP BY group_id
    ) f ON f.group_id = g.id
    WHERE ${usableMaterialGroupSql()}
    ORDER BY g.sort_order ASC, g.id ASC
  `)
  const displayFeedbackStats = options.includeDisplayFeedback === false
    ? new Map()
    : await loadDisplayFeedbackStats(conn)

  return projectMaterialGroupHierarchy(rows.map((row) => {
    const id = Number(row.id)
    const displayConfig = normalizeGroupDisplayConfig(parseJsonObject(row.display_config_json))
    return {
      id,
      name: row.name,
      description: row.description ?? '',
      categoryId: row.category_id === null ? null : Number(row.category_id),
      parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
      contentMode: normalizeMaterialGroupMode(row.content_mode),
      sortOrder: Number(row.sort_order ?? 0),
      displayConfig,
      fieldSchema: normalizeMaterialFieldSchema(parseJsonObject(row.field_schema_json)),
      displayFeedback: buildDisplayFeedbackSuggestion(displayFeedbackStats.get(id) ?? createDisplayFeedbackStats(id), displayConfig),
      archived: Number(row.archived ?? 0) !== 0,
      archivedAt: row.archived_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      itemCount: Number(row.item_count),
      enabledCount: Number(row.enabled_item_count ?? 0),
      sizeBytes: Number(row.size_bytes ?? 0),
      lastUpdatedAt: [row.updated_at, row.item_updated_at, row.file_updated_at].filter(Boolean).sort().at(-1) ?? row.updated_at,
    }
  }))
}

async function loadMaterialCategories(conn, groups = null) {
  if (Array.isArray(groups)) {
    const [rows] = await conn.query(`
      SELECT
        c.id,
        c.name,
        c.parent_id,
        c.sort_order,
        DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
        DATE_FORMAT(c.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
      FROM material_categories c
      ORDER BY c.sort_order ASC, c.id ASC
    `)
    const counts = new Map()
    for (const group of groups) {
      if (group.categoryId === null || group.parentGroupId != null) continue
      const current = counts.get(group.categoryId) ?? { groups: 0, items: 0 }
      current.groups += 1
      current.items += Number(group.aggregateItemCount ?? group.itemCount ?? 0)
      counts.set(group.categoryId, current)
    }
    return projectMaterialCategoryHierarchy(rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      parentId: row.parent_id === null ? null : Number(row.parent_id),
      sortOrder: Number(row.sort_order ?? 0),
      directGroupCount: counts.get(Number(row.id))?.groups ?? 0,
      directItemCount: counts.get(Number(row.id))?.items ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })))
  }
  // 独立分类读取只取节点与本库数量，仍复用同一多层汇总策略。
  const [rows] = await conn.query(`SELECT g.id, g.parent_group_id, g.category_id, g.content_mode, COUNT(i.id) AS item_count
    FROM material_groups g LEFT JOIN material_items i ON i.group_id = g.id AND i.deleted_at IS NULL
    WHERE ${usableMaterialGroupSql()} GROUP BY g.id, g.parent_group_id, g.category_id, g.content_mode`)
  const projected = projectMaterialGroupHierarchy(rows.map((row) => ({ id: Number(row.id),
    parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    categoryId: row.category_id == null ? null : Number(row.category_id), contentMode: row.content_mode,
    itemCount: Number(row.item_count), enabledCount: 0 })))
  return loadMaterialCategories(conn, projected)
}

async function loadMaterialCatalog(conn, options = {}) {
  // 中文注释：分组查询已经计算了素材数，分类统计直接复用，避免同一次首屏加载再次扫描 material_items。
  const groups = await loadGroups(conn, options)
  return { categories: await loadMaterialCategories(conn, groups), groups }
}

/** Builds one stable preorder projection and subtree totals without imposing a business depth limit. */
function projectMaterialCategoryHierarchy(categories) {
  const nodes = categories.map((category) => ({
    ...category,
    groupCount: category.directGroupCount,
    itemCount: category.directItemCount,
    childCount: 0,
    depth: 0,
  }))
  const byId = new Map(nodes.map((category) => [category.id, category]))

  const completed = new Set()
  // 正常祖先链只走一次；历史循环仍按原节点顺序断开，保留异常数据的降级语义。
  for (const category of nodes) {
    if (category.parentId === category.id || (category.parentId !== null && !byId.has(category.parentId))) {
      category.parentId = null
      continue
    }
    const seen = new Set([category.id])
    let parentId = category.parentId
    while (parentId !== null && !completed.has(parentId)) {
      if (seen.has(parentId)) {
        category.parentId = null
        break
      }
      seen.add(parentId)
      parentId = byId.get(parentId)?.parentId ?? null
    }
    if (category.parentId !== null) for (const id of seen) completed.add(id)
    completed.add(category.id)
  }

  const children = new Map()
  for (const category of nodes) {
    const key = category.parentId ?? null
    const siblings = children.get(key) ?? []
    siblings.push(category)
    children.set(key, siblings)
  }
  for (const siblings of children.values()) {
    siblings.sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id)
  }

  const ordered = []
  const orderedIds = new Set()
  const stack = [...(children.get(null) ?? [])].reverse().map((category) => ({ category, depth: 0 }))
  while (stack.length) {
    const current = stack.pop()
    current.category.depth = current.depth
    current.category.childCount = children.get(current.category.id)?.length ?? 0
    ordered.push(current.category)
    orderedIds.add(current.category.id)
    const descendants = children.get(current.category.id) ?? []
    for (let index = descendants.length - 1; index >= 0; index -= 1) {
      stack.push({ category: descendants[index], depth: current.depth + 1 })
    }
  }
  for (const category of nodes) {
    if (!orderedIds.has(category.id)) ordered.push(category)
  }
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const category = ordered[index]
    const parent = category.parentId === null ? null : byId.get(category.parentId)
    if (!parent) continue
    parent.groupCount += category.groupCount
    parent.itemCount += category.itemCount
  }
  return ordered
}
async function loadPresets(conn) {
  const [rows] = await conn.query(`
    SELECT
      id,
      name,
      count_requested,
      allow_repeat,
      output_format,
      COALESCE(output_template, '') AS output_template,
      source_scope_json,
      rule_snapshot_json,
      include_index,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM generation_presets
    ORDER BY updated_at DESC, id DESC
  `)

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    countRequested: Number(row.count_requested),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    outputTemplate: row.output_template,
    sourceScope: row.source_scope_json ? parseJsonObject(row.source_scope_json) : null,
    ruleSnapshot: row.rule_snapshot_json ? parseJsonObject(row.rule_snapshot_json) : null,
    includeIndex: Number(row.include_index) !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

async function loadQuoteGroups(conn) {
  const [rows] = await conn.query(`
    SELECT
      g.id,
      g.name,
      DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
      COUNT(i.id) AS item_count
    FROM quote_groups g
    LEFT JOIN quote_items i ON i.group_id = g.id AND i.deleted_at IS NULL
    WHERE g.deleted_at IS NULL
    GROUP BY g.id, g.name, g.created_at, g.updated_at
    ORDER BY g.id ASC
  `)

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    itemCount: Number(row.item_count),
  }))
}

async function loadQuoteItems(conn) {
  const [rows] = await conn.query(`
    SELECT
      q.id,
      q.revision,
      q.group_id,
      q.value,
      q.tags_json,
      q.enabled,
      q.weight,
      q.pinned,
      q.click_count,
      DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at,
      DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM quote_items q
    INNER JOIN quote_groups g ON g.id = q.group_id
    WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
    ORDER BY q.updated_at DESC, q.id DESC
    LIMIT ${MAX_APP_QUOTE_ITEMS + 1}
  `)

  return {
    truncated: rows.length > MAX_APP_QUOTE_ITEMS,
    items: rows.slice(0, MAX_APP_QUOTE_ITEMS).map((row) => ({
    id: Number(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
    groupId: Number(row.group_id),
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    pinned: Number(row.pinned ?? 0) !== 0,
    clickCount: Number(row.click_count ?? 0),
    lastClickedAt: row.last_clicked_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    })),
  }
}

async function quoteGroupExists(conn, groupId) {
  const [rows] = await conn.execute('SELECT COUNT(*) AS count FROM quote_groups WHERE id = ? AND deleted_at IS NULL', [
    groupId,
  ])
  return Number(rows[0]?.count ?? 0) > 0
}

async function quoteGroupId(conn, quoteId, options = {}) {
  const [rows] = await conn.execute(
    `SELECT q.group_id
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id
     WHERE q.id = ? AND q.deleted_at IS NULL AND g.deleted_at IS NULL${options.forUpdate ? ' FOR UPDATE' : ''}`,
    [quoteId],
  )
  if (!rows.length) throw new Error('语录不存在')
  return Number(rows[0].group_id)
}

async function connectedAppData(dbConfig, requestedGroupId, options = {}) {
  const { settings, activeGroupId } = await withConfiguredReadConn(async (conn) => {
    const loadedSettings = await loadSettings(conn)
    return {
      settings: loadedSettings,
      activeGroupId: await resolveActiveGroupId(conn, requestedGroupId, loadedSettings),
    }
  })
  if (requiresMaterialCustomFieldIndex(options.materialQuery)) await syncMaterialCustomFieldIndexInBatches(withConfiguredConn, activeGroupId)
  if (options.deferResources) {
    // 中文注释：冷启动仍推迟历史、记忆、语录条目和标签。语录库目录给顶栏和管理弹窗用，
    // 不能先回空数组，否则界面会画成「未选择 / 没有语录」。
    const [materialCatalog, materialPage, presets, historyCatalogTotal, quoteGroups] = await runBoundedTasks([
      () => withConfiguredReadConn(loadMaterialCatalog),
      () => withConfiguredReadConn((conn) => loadMaterialPage(conn, {
        ...(options.materialQuery ?? {}),
        groupId: activeGroupId,
        offset: options.materialQuery?.offset ?? 0,
      }, { skipIndexSync: true })),
      () => withConfiguredReadConn(loadPresets),
      () => withConfiguredReadConn(countAllHistory).catch(() => 0),
      () => withConfiguredReadConn(loadQuoteGroups),
    ], APP_INITIAL_LOAD_CONCURRENCY)
    const { categories, groups } = materialCatalog
    return {
      dbConfig,
      importPolicy: publicDocumentImportPolicy(),
      status: { ok: true, message: dbConfig.driver === 'sqlite' ? 'SQLite 已连接' : 'MySQL 已连接' },
      settings,
      categories,
      groups,
      activeGroupId,
      items: materialPage.items,
      materialPage: pageMeta(materialPage),
      history: [],
      historyPage: { total: 0, limit: DEFAULT_HISTORY_PAGE_SIZE, offset: 0, hasMore: false },
      historyCatalogTotal,
      presets,
      quoteGroups,
      quoteItems: [],
      quoteItemsTotal: quoteGroups.reduce((total, group) => total + group.itemCount, 0),
      quoteItemsTruncated: quoteGroups.some((group) => group.itemCount > 0),
      tagStats: [],
      memory: EMPTY_MEMORY_DATA,
      deferredResources: ['history', 'memory', 'quotes', 'tags'],
    }
  }
  // 中文注释：聚合块保持并行，但限制单个冷启动占用的连接数，避免多个客户端互相挤满共享连接池。
  const [
    materialCatalog,
    materialPage,
    historyPage,
    presets,
    quoteGroups,
    quoteItemPage,
    tagStats,
    memory,
    historyCatalogTotal,
  ] = await runBoundedTasks([
    () => withConfiguredReadConn(loadMaterialCatalog),
    () => withConfiguredReadConn((conn) => loadMaterialPage(conn, {
      ...(options.materialQuery ?? {}),
      groupId: activeGroupId,
      offset: options.materialQuery?.offset ?? 0,
    }, { skipIndexSync: true })),
    () => withConfiguredReadConn((conn) => loadHistoryPage(conn, {
      groupFilter: 'all',
      selectedGroupId: activeGroupId,
      ...(options.historyQuery ?? {}),
      offset: options.historyQuery?.offset ?? 0,
    })).catch(() => ({ items: [], total: 0, limit: DEFAULT_HISTORY_PAGE_SIZE, offset: 0, hasMore: false })),
    () => withConfiguredReadConn(loadPresets),
    () => withConfiguredReadConn(loadQuoteGroups),
    () => withConfiguredReadConn(loadQuoteItems),
    () => withConfiguredReadConn(loadTagStats),
    () => withConfiguredReadConn((conn) => loadMemoryData(conn, settings, { summary: options.memorySummary === true })).catch(() => EMPTY_MEMORY_DATA),
    () => withConfiguredReadConn(countAllHistory).catch(() => 0),
  ], APP_INITIAL_LOAD_CONCURRENCY)
  const { categories, groups } = materialCatalog

  return {
    dbConfig,
    importPolicy: publicDocumentImportPolicy(),
    status: { ok: true, message: dbConfig.driver === 'sqlite' ? 'SQLite 已连接' : 'MySQL 已连接' },
    settings,
    categories,
    groups,
    activeGroupId,
    items: materialPage.items,
    materialPage: {
      total: materialPage.total,
      limit: materialPage.limit,
      offset: materialPage.offset,
      hasMore: materialPage.hasMore,
      ...(materialPage.nextCursor ? { nextCursor: materialPage.nextCursor } : {}),
    },
    history: historyPage.items,
    historyPage: {
      total: historyPage.total,
      limit: historyPage.limit,
      offset: historyPage.offset,
      hasMore: historyPage.hasMore,
      ...(historyPage.nextCursor ? { nextCursor: historyPage.nextCursor } : {}),
    },
    historyCatalogTotal,
    presets,
    quoteGroups,
    quoteItems: quoteItemPage.items,
    quoteItemsTotal: quoteGroups.reduce((total, group) => total + group.itemCount, 0),
    quoteItemsTruncated: quoteItemPage.truncated,
    tagStats,
    memory,
  }
}

function pageMeta(page) {
  return {
    total: page.total,
    limit: page.limit,
    offset: page.offset,
    hasMore: page.hasMore,
    ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
  }
}

async function runBoundedTasks(tasks, concurrency) {
  const results = new Array(tasks.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(Math.max(1, concurrency), tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const index = cursor
      cursor += 1
      results[index] = await tasks[index]()
    }
  })
  await Promise.all(workers)
  return results
}

async function runResourceLoaders(resources, load) {
  const queue = [...resources]
  const result = {}
  const workers = Array.from({ length: Math.min(APP_RESOURCE_LOAD_CONCURRENCY, queue.length) }, async () => {
    while (queue.length) {
      const resource = queue.shift()
      result[resource] = await load(resource)
    }
  })
  await Promise.all(workers)
  return result
}

async function appResources(requestedGroupId, options = {}) {
  const resources = [...new Set(options.resources ?? [])].filter((resource) => APP_DATA_RESOURCES.has(resource))
  if (!resources.length) return { resources: {}, versions: {} }
  const needsSettings = resources.some((resource) => ['materials', 'memory', 'settings'].includes(resource))
  const needsActiveGroup = resources.some((resource) => ['history', 'materials'].includes(resource))
  let settings = DEFAULT_SETTINGS
  let activeGroupId = requestedGroupId ?? null
  if (needsSettings || needsActiveGroup) {
    const context = await withConfiguredConn(async (conn) => {
      const loadedSettings = await loadSettings(conn)
      return {
        settings: loadedSettings,
        activeGroupId: needsActiveGroup
          ? await resolveActiveGroupId(conn, requestedGroupId, loadedSettings)
          : requestedGroupId ?? null,
      }
    })
    settings = context.settings
    activeGroupId = context.activeGroupId
  }

  const data = await runResourceLoaders(resources, async (resource) => {
    if (resource === 'materials') {
      const materialQuery = options.materialQuery ?? {}
      if (requiresMaterialCustomFieldIndex(materialQuery)) await syncMaterialCustomFieldIndexInBatches(withConfiguredConn, activeGroupId)
      const includeCatalog = options.includeCatalog !== false
      return withConfiguredReadConn(async (conn) => {
        if (!includeCatalog) {
          if (options.includeMaterialPage === false) return { activeGroupId }
          const materialPage = await loadMaterialPage(conn, {
            ...(options.materialQuery ?? {}),
            groupId: activeGroupId,
            offset: options.materialQuery?.offset ?? 0,
          }, { skipIndexSync: true })
          return {
            activeGroupId,
            items: materialPage.items,
            materialPage: pageMeta(materialPage),
          }
        }
        const { categories, groups } = await loadMaterialCatalog(conn, {
          includeDisplayFeedback: options.includeDisplayFeedback !== false,
        })
        if (options.includeMaterialPage === false) return { categories, groups, activeGroupId }
        const materialPage = await loadMaterialPage(conn, {
          ...(options.materialQuery ?? {}),
          groupId: activeGroupId,
          offset: options.materialQuery?.offset ?? 0,
        }, { skipIndexSync: true })
        return {
          categories,
          groups,
          activeGroupId,
          items: materialPage.items,
          materialPage: pageMeta(materialPage),
        }
      })
    }
    if (resource === 'history') {
      return withConfiguredReadConn(async (conn) => {
        const historyQuery = options.historyQuery ?? {}
        const historyPage = await loadHistoryPage(conn, {
          ...historyQuery,
          groupFilter: historyQuery.groupFilter ?? 'all',
          selectedGroupId: (historyQuery.groupFilter ?? 'all') === 'current'
            ? activeGroupId
            : historyQuery.selectedGroupId,
          offset: historyQuery.offset ?? 0,
        })
        return {
          history: historyPage.items,
          historyPage: pageMeta(historyPage),
          historyCatalogTotal: await countAllHistory(conn),
        }
      })
    }
    if (resource === 'quotes') {
      return withConfiguredReadConn(async (conn) => {
        const quoteGroups = await loadQuoteGroups(conn)
        const quoteItemPage = await loadQuoteItems(conn)
        return {
          quoteGroups,
          quoteItems: quoteItemPage.items,
          quoteItemsTotal: quoteGroups.reduce((total, group) => total + group.itemCount, 0),
          quoteItemsTruncated: quoteItemPage.truncated,
        }
      })
    }
    if (resource === 'tags') {
      return withConfiguredReadConn(async (conn) => ({ tagStats: await loadTagStats(conn) }))
    }
    if (resource === 'memory') {
      return withConfiguredReadConn(async (conn) => ({ memory: await loadMemoryData(conn, settings, { summary: options.memorySummary === true }) }))
    }
    return withConfiguredReadConn(async (conn) => ({ settings, presets: await loadPresets(conn) }))
  })
  return { resources: data, versions: options.versions ?? {} }
}

async function appData(requestedGroupId, options = {}) {
  // 中文注释：增量写响应由命令失效事件驱动客户端重载，跳过这次最昂贵且会被立即丢弃的全量聚合查询。
  if (invalidationResponseRequested()) return undefined
  const dbConfig = await readPublicDbConfig()
  try {
    return await connectedAppData(dbConfig, requestedGroupId, options)
  } catch (error) {
    return {
      dbConfig,
      importPolicy: publicDocumentImportPolicy(),
      status: { ok: false, message: errorMessage(error) },
      settings: DEFAULT_SETTINGS,
      categories: [],
      groups: [],
      activeGroupId: null,
      items: [],
      materialPage: { total: 0, limit: DEFAULT_MATERIAL_PAGE_SIZE, offset: 0, hasMore: false },
      history: [],
      historyPage: { total: 0, limit: DEFAULT_HISTORY_PAGE_SIZE, offset: 0, hasMore: false },
      historyCatalogTotal: 0,
      presets: [],
      quoteGroups: [],
      quoteItems: [],
      quoteItemsTotal: 0,
      quoteItemsTruncated: false,
      tagStats: [],
      memory: EMPTY_MEMORY_DATA,
    }
  }
}

export {
  appData,
  appResources,
  loadMaterialCategories,
  loadMaterialCatalog,
  loadGroups,
  loadPresets,
  loadQuoteGroups,
  loadQuoteItems,
  normalizeGroupDisplayConfig,
  projectMaterialCategoryHierarchy,
  quoteGroupExists,
  quoteGroupId,
}