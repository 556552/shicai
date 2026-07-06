import { readPublicDbConfig } from '../db/config.mjs'
import { DEFAULT_SETTINGS, loadSettings, normalizeResultDisplayMode } from '../db/settings.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { safeNumber } from '../utils/numbers.mjs'
import { withConfiguredConn } from './schema.mjs'
import { DEFAULT_MATERIAL_PAGE_SIZE, loadMaterialPage, resolveActiveGroupId } from './material-helpers.mjs'
import { DEFAULT_HISTORY_PAGE_SIZE, loadHistoryPage } from './history-helpers.mjs'
import { loadTagStats } from './tags.mjs'
import { EMPTY_MEMORY_DATA, loadMemoryData } from './memory-helpers.mjs'

const DISPLAY_CONFIG_VERSION = 4
const DEFAULT_MARKDOWN_RENDER_CHARS = 30000
const DISPLAY_FEEDBACK_WINDOW_DAYS = 7
const DISPLAY_LOW_QUALITY_SCORE = 75
const DISPLAY_PRESET_IDS = new Set(['default', 'exam', 'workflow', 'knowledge', 'quote', 'longform', 'media', 'table', 'code'])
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
    showOutline: false,
  },
  markdown: {
    enabled: true,
    autoDetect: true,
    renderMermaid: true,
    maxRenderChars: DEFAULT_MARKDOWN_RENDER_CHARS,
  },
  featureFlags: {
    diagnostics: false,
    visualScoring: true,
    worker: true,
    safeRenderer: true,
  },
  algorithmVariant: 'stable',
}
// 中文注释：是什么：normalizeGroupDisplayConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeGroupDisplayConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeGroupDisplayConfig(config = null) {
  const source = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  return {
    version: DISPLAY_CONFIG_VERSION,
    presetId: DISPLAY_PRESET_IDS.has(`${source.presetId ?? ''}`) ? `${source.presetId}` : 'default',
    defaultMode: normalizeResultDisplayMode(source.defaultMode ?? DEFAULT_GROUP_DISPLAY_CONFIG.defaultMode),
    preferReaderForLongText: source.preferReaderForLongText !== false,
    forceRawWhenLowConfidence: Boolean(source.forceRawWhenLowConfidence ?? DEFAULT_GROUP_DISPLAY_CONFIG.forceRawWhenLowConfidence),
    actionWords: normalizeStringList(source.actionWords, 80),
    resultWords: normalizeStringList(source.resultWords, 80),
    fieldLabels: normalizeStringList(source.fieldLabels, 12),
    fieldMappings: normalizeFieldMappings(source.fieldMappings),
    fieldSource: normalizeFieldSource(source.fieldSource),
    templates: normalizeDisplayTemplates(source.templates),
    reader: normalizeReaderConfig(source.reader),
    markdown: normalizeMarkdownConfig(source.markdown),
    featureFlags: normalizeDisplayFeatureFlags(source.featureFlags),
    algorithmVariant: source.algorithmVariant === 'next' ? 'next' : 'stable',
  }
}

// 中文注释：是什么：normalizeStringList 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeStringList 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeStringList(value, limit) {
  if (!Array.isArray(value)) return []
  return value
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => `${item ?? ''}`.trim())
    .filter(Boolean)
    .slice(0, limit)
}

// 中文注释：是什么：normalizeFieldMappings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldMappings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：normalizeFieldSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldSource(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    type: ['separator', 'line', 'regex', 'json'].includes(source.type) ? source.type : 'auto',
    separator: ['tab', 'space', 'comma', 'pipe', 'custom'].includes(source.separator) ? source.separator : 'auto',
    customSeparator: `${source.customSeparator ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 12),
    pattern: `${source.pattern ?? ''}`.trim().slice(0, 400),
  }
}

// 中文注释：是什么：normalizeFieldMaxLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldMaxLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldMaxLines(value) {
  const lines = safeNumber(value)
  return Number.isInteger(lines) && lines > 0 && lines <= 12 ? lines : undefined
}

// 中文注释：是什么：normalizeFieldRole 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldRole 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldRole(value) {
  return ['id', 'title', 'module', 'action', 'object', 'result', 'note'].includes(value) ? value : undefined
}

// 中文注释：是什么：normalizeDisplayTemplates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDisplayTemplates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeDisplayTemplates(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    title: normalizeTemplateValue(source.title),
    summary: normalizeTemplateValue(source.summary),
    copy: normalizeTemplateValue(source.copy),
  }
}

// 中文注释：是什么：normalizeTemplateValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeTemplateValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeTemplateValue(value) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim()
  return text.length > 240 ? text.slice(0, 240) : text
}

// 中文注释：是什么：normalizeReaderConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeReaderConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeReaderConfig(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    fontScale: ['small', 'standard', 'large'].includes(source.fontScale) ? source.fontScale : 'standard',
    lineHeight: ['compact', 'standard', 'relaxed'].includes(source.lineHeight) ? source.lineHeight : 'standard',
    highlightKeywords: normalizeStringList(source.highlightKeywords, 24),
    showOutline: Boolean(source.showOutline),
  }
}

// 中文注释：是什么：normalizeMarkdownConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMarkdownConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMarkdownConfig(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const maxRenderChars = Math.floor(safeNumber(source.maxRenderChars) ?? DEFAULT_MARKDOWN_RENDER_CHARS)
  return {
    enabled: source.enabled !== false,
    autoDetect: source.autoDetect !== false,
    renderMermaid: source.renderMermaid !== false,
    maxRenderChars: Math.max(1000, Math.min(100000, maxRenderChars)),
  }
}

// 中文注释：是什么：normalizeDisplayFeatureFlags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDisplayFeatureFlags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

async function loadDisplayFeedbackStats(conn) {
  const [rows] = await conn.query(`
    SELECT
      i.group_id,
      o.event_type,
      o.kind,
      o.preferred_mode,
      o.quality_score,
      o.risk_flags_json
    FROM (
      SELECT event_type, item_key, kind, preferred_mode, quality_score, risk_flags_json
      FROM display_observations
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${DISPLAY_FEEDBACK_WINDOW_DAYS} DAY)
      ORDER BY id DESC
      LIMIT 2000
    ) o
    INNER JOIN material_items i ON i.deleted_at IS NULL AND (
      o.item_key = CONCAT('material:', i.id)
      OR o.item_key = CONCAT('item:', i.id)
      OR (o.item_key LIKE 'media-%-%' AND CAST(SUBSTRING_INDEX(o.item_key, '-', -1) AS UNSIGNED) = i.id)
    )
    INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
  `)
  const statsByGroup = new Map()
  for (const row of rows) {
    const groupId = Number(row.group_id)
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

// 中文注释：是什么：loadGroups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadGroups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadGroups(conn) {
  const [rows] = await conn.query(`
    SELECT
      g.id,
      g.name,
      g.display_config_json,
      g.archived,
      DATE_FORMAT(g.archived_at, '%Y-%m-%d %H:%i:%s') AS archived_at,
      DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
      COUNT(i.id) AS item_count,
      SUM(CASE WHEN i.enabled = 1 THEN 1 ELSE 0 END) AS enabled_item_count
    FROM material_groups g
    LEFT JOIN material_items i ON i.group_id = g.id AND i.deleted_at IS NULL
    WHERE g.deleted_at IS NULL AND g.archived = 0
    GROUP BY g.id, g.name, g.display_config_json, g.archived, g.archived_at, g.created_at, g.updated_at
    ORDER BY g.id ASC
  `)
  const displayFeedbackStats = await loadDisplayFeedbackStats(conn)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => {
    const id = Number(row.id)
    const displayConfig = normalizeGroupDisplayConfig(parseJsonObject(row.display_config_json))
    return {
      id,
      name: row.name,
      displayConfig,
      displayFeedback: buildDisplayFeedbackSuggestion(displayFeedbackStats.get(id) ?? createDisplayFeedbackStats(id), displayConfig),
      archived: Number(row.archived ?? 0) !== 0,
      archivedAt: row.archived_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      itemCount: Number(row.item_count),
      enabledCount: Number(row.enabled_item_count ?? 0),
    }
  })
}
// 中文注释：是什么：loadPresets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadPresets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadPresets(conn) {
  const [rows] = await conn.query(`
    SELECT
      id,
      name,
      count_requested,
      allow_repeat,
      output_format,
      COALESCE(output_template, '') AS output_template,
      include_index,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM generation_presets
    ORDER BY updated_at DESC, id DESC
  `)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    countRequested: Number(row.count_requested),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    outputTemplate: row.output_template,
    includeIndex: Number(row.include_index) !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

// 中文注释：是什么：loadQuoteGroups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadQuoteGroups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    itemCount: Number(row.item_count),
  }))
}

// 中文注释：是什么：loadQuoteItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadQuoteItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadQuoteItems(conn) {
  const [rows] = await conn.query(`
    SELECT
      q.id,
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
    ORDER BY q.group_id ASC, q.id DESC
  `)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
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
  }))
}

// 中文注释：是什么：quoteGroupExists 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quoteGroupExists 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function quoteGroupExists(conn, groupId) {
  const [rows] = await conn.execute('SELECT COUNT(*) AS count FROM quote_groups WHERE id = ? AND deleted_at IS NULL', [
    groupId,
  ])
  return Number(rows[0]?.count ?? 0) > 0
}

// 中文注释：是什么：quoteGroupId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quoteGroupId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function quoteGroupId(conn, quoteId) {
  const [rows] = await conn.execute(
    `SELECT q.group_id
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id
     WHERE q.id = ? AND q.deleted_at IS NULL AND g.deleted_at IS NULL`,
    [quoteId],
  )
  if (!rows.length) throw new Error('语录不存在')
  return Number(rows[0].group_id)
}

// 中文注释：是什么：connectedAppData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 connectedAppData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function connectedAppData(conn, dbConfig, requestedGroupId, options = {}) {
  const settings = await loadSettings(conn)
  const activeGroupId = await resolveActiveGroupId(conn, requestedGroupId, settings)
  const groups = await loadGroups(conn)
  const materialPage = await loadMaterialPage(conn, {
    ...(options.materialQuery ?? {}),
    groupId: activeGroupId,
    offset: options.materialQuery?.offset ?? 0,
  })
  const historyPage = await loadHistoryPage(conn, {
    groupFilter: 'current',
    selectedGroupId: activeGroupId,
    ...(options.historyQuery ?? {}),
    offset: options.historyQuery?.offset ?? 0,
  })
  const presets = await loadPresets(conn)
  const quoteGroups = await loadQuoteGroups(conn)
  const quoteItems = await loadQuoteItems(conn)
  const tagStats = await loadTagStats(conn)
  const memory = await loadMemoryData(conn, settings)

  return {
    dbConfig,
    status: { ok: true, message: 'MySQL 已连接' },
    settings,
    groups,
    activeGroupId,
    items: materialPage.items,
    materialPage: {
      total: materialPage.total,
      limit: materialPage.limit,
      offset: materialPage.offset,
      hasMore: materialPage.hasMore,
    },
    history: historyPage.items,
    historyPage: {
      total: historyPage.total,
      limit: historyPage.limit,
      offset: historyPage.offset,
      hasMore: historyPage.hasMore,
    },
    presets,
    quoteGroups,
    quoteItems,
    tagStats,
    memory,
  }
}

// 中文注释：是什么：appData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function appData(requestedGroupId, options = {}) {
  const dbConfig = await readPublicDbConfig()
  try {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：首屏数据只需要已迁移连接；用处：读取完整 appData；目的：避免业务层直接读取数据库配置或创建连接。
    return await withConfiguredConn((conn) => connectedAppData(conn, dbConfig, requestedGroupId, options))
  } catch (error) {
    return {
      dbConfig,
      status: { ok: false, message: errorMessage(error) },
      settings: DEFAULT_SETTINGS,
      groups: [],
      activeGroupId: null,
      items: [],
      materialPage: { total: 0, limit: DEFAULT_MATERIAL_PAGE_SIZE, offset: 0, hasMore: false },
      history: [],
      historyPage: { total: 0, limit: DEFAULT_HISTORY_PAGE_SIZE, offset: 0, hasMore: false },
      presets: [],
      quoteGroups: [],
      quoteItems: [],
      tagStats: [],
      memory: EMPTY_MEMORY_DATA,
    }
  }
}

export {
  appData,
  loadGroups,
  loadPresets,
  loadQuoteGroups,
  loadQuoteItems,
  normalizeGroupDisplayConfig,
  quoteGroupExists,
  quoteGroupId,
}
