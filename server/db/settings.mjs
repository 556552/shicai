import { validateGenerationSourceOptions } from '../../shared/generationCommandSchemas.mjs'
import { safeNumber } from '../utils/numbers.mjs'
import { normalizeMaterialGroupOrderIds } from '../../shared/materialGroupOrdering.mjs'
import { normalizePinnedMaterialCategoryIds } from '../../shared/materialCategoryPins.mjs'

export const DEFAULT_SETTINGS = {
  defaultGroupId: null,
  generationSourceScope: null,
  defaultAllowRepeat: true,
  defaultOutputFormat: 'lines',
  autoDeduplicate: true,
  includeIndex: false,
  resultDisplayMode: 'auto',
  resultDensity: 'standard',
  theme: 'system',
  language: 'zh-CN',
  memoryEnabled: true,
  memoryAutoAddHistory: false,
  memoryNotifyTime: '19:00',
  memoryWebPushEnabled: false,
  memoryDesktopNotificationsEnabled: false,
  memoryAppleNotificationsEnabled: false,
  memoryQuietHoursEnabled: false,
  memoryQuietStart: '22:00',
  memoryQuietEnd: '08:00',
  memorySnoozeMinutes: 120,
  memoryReminderSnoozedUntil: null,
  memoryMaxDailyReviews: 50,
  memoryAlgorithmMode: 'standard',
  memoryDesiredRetention: 0.9,
  memoryPlanGroupIds: [],
  memoryPlanTags: [],
  memoryPausedStates: [],
  memoryPausedGroupIds: [],
  pinnedMaterialGroupIds: [],
  materialGroupOrderIds: [],
  pinnedMaterialCategoryIds: [],
  quoteSpotlightMode: 'daily',
  quoteSpotlightVisibility: 'auto',
  quoteSpotlightGroupId: null,
  quoteSpotlightFixedQuoteId: null,
  quoteSpotlightUpdatedAt: null,
}

export const RESULT_DISPLAY_MODES = new Set(['auto', 'document', 'card', 'list', 'table', 'raw'])
export const RESULT_DENSITIES = new Set(['comfortable', 'standard', 'compact', 'presentation'])
export const THEME_MODES = new Set(['system', 'light', 'dark'])
const MEMORY_PAUSE_STATES = new Set(['learning', 'review', 'relearning', 'leech'])
const MEMORY_ALGORITHM_MODES = new Set(['light', 'standard', 'intensive'])
const QUOTE_SPOTLIGHT_MODES = new Set(['daily', 'random', 'fixed'])
const QUOTE_SPOTLIGHT_VISIBILITIES = new Set(['auto', 'compact', 'hidden'])

export function normalizeGenerationSourceScope(value) {
  let source = value
  if (typeof source === 'string') {
    try { source = JSON.parse(source) } catch { source = null }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
  let options
  try { options = validateGenerationSourceOptions(source) } catch {
    // 损坏的指定候选不得退回全库；保留空选择，后续生成明确提示重新选择。
    options = source.itemSelection?.mode === 'selected' ? { itemSelection: { mode: 'selected', itemIds: [] } } : {}
  }
  if (source.kind === 'group') {
    const groupId = positiveSettingsId(source.groupId)
    if (!groupId) return null
    return { ...options, kind: 'group', categoryId: positiveSettingsId(source.categoryId), groupId }
  }
  if (source.kind === 'category') {
    return { ...options, kind: 'category', categoryId: positiveSettingsId(source.categoryId) }
  }
  if (source.kind === 'custom') {
    const groupIds = Array.isArray(source.groupIds)
      ? [...new Set(source.groupIds.map(positiveSettingsId).filter(Boolean))].slice(0, 5000)
      : []
    return { ...options, kind: 'custom', groupIds }
  }
  if (source.kind === 'smartView') {
    const smartViewId = positiveSettingsId(source.smartViewId)
    return smartViewId ? { ...options, kind: 'smartView', smartViewId } : null
  }
  return null
}

export function normalizeQuoteSpotlightPreference(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const mode = `${source.mode ?? source.quoteSpotlightMode ?? ''}`.trim()
  const visibility = `${source.visibility ?? source.quoteSpotlightVisibility ?? ''}`.trim()
  const updatedAt = `${source.updatedAt ?? source.quoteSpotlightUpdatedAt ?? ''}`.trim()
  const normalizedUpdatedAt = updatedAt && Number.isFinite(Date.parse(updatedAt))
    ? new Date(updatedAt).toISOString()
    : null
  return {
    mode: QUOTE_SPOTLIGHT_MODES.has(mode) ? mode : DEFAULT_SETTINGS.quoteSpotlightMode,
    visibility: QUOTE_SPOTLIGHT_VISIBILITIES.has(visibility) ? visibility : DEFAULT_SETTINGS.quoteSpotlightVisibility,
    selectedGroupId: positiveSettingsId(source.selectedGroupId ?? source.quoteSpotlightGroupId),
    fixedQuoteId: positiveSettingsId(source.fixedQuoteId ?? source.quoteSpotlightFixedQuoteId),
    updatedAt: normalizedUpdatedAt,
  }
}

export function normalizeNotifyTime(value, fallback = DEFAULT_SETTINGS.memoryNotifyTime) {
  const text = `${value ?? ''}`.trim()
  if (!/^\d{2}:\d{2}$/.test(text)) return fallback
  // 中文注释：小时和分钟必须在合法范围内，否则 STR_TO_DATE 会返回 NULL，提醒会静默失效。
  const [hours, minutes] = text.split(':').map(Number)
  return hours < 24 && minutes < 60 ? text : fallback
}

export function normalizeMemorySnoozeMinutes(value) {
  const minutes = Math.floor(safeNumber(value) ?? NaN)
  if (!Number.isFinite(minutes)) return DEFAULT_SETTINGS.memorySnoozeMinutes
  return Math.min(1440, Math.max(5, minutes))
}

export function normalizeMemoryReminderSnoozedUntil(value) {
  const text = `${value ?? ''}`.trim()
  return text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : null
}

export function normalizeResultDisplayMode(value) {
  const text = `${value ?? ''}`.trim()
  return RESULT_DISPLAY_MODES.has(text) ? text : DEFAULT_SETTINGS.resultDisplayMode
}

export function normalizeResultDensity(value) {
  const text = `${value ?? ''}`.trim()
  return RESULT_DENSITIES.has(text) ? text : DEFAULT_SETTINGS.resultDensity
}

export function normalizeThemeMode(value) {
  const text = `${value ?? ''}`.trim()
  return THEME_MODES.has(text) ? text : DEFAULT_SETTINGS.theme
}

export function normalizeDailyReviewLimit(value) {
  const limit = Math.floor(safeNumber(value) ?? NaN)
  if (!Number.isFinite(limit)) return DEFAULT_SETTINGS.memoryMaxDailyReviews
  return Math.min(500, Math.max(10, limit))
}

export function normalizeMemoryAlgorithmMode(value) {
  const mode = `${value ?? ''}`.trim()
  return MEMORY_ALGORITHM_MODES.has(mode) ? mode : DEFAULT_SETTINGS.memoryAlgorithmMode
}

export function normalizeDesiredRetention(value) {
  const retention = finiteSettingsNumber(value, DEFAULT_SETTINGS.memoryDesiredRetention)
  return Math.min(0.95, Math.max(0.8, Math.round(retention * 100) / 100))
}

/** 中文注释：记忆聚合只跟这些键有关；打开库改 defaultGroupId 不应让记忆缓存失效。 */
export function memorySettingsFingerprint(settings) {
  const source = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {}
  return JSON.stringify({
    memoryEnabled: source.memoryEnabled !== false,
    memoryAutoAddHistory: Boolean(source.memoryAutoAddHistory),
    memoryNotifyTime: normalizeNotifyTime(source.memoryNotifyTime),
    memoryWebPushEnabled: Boolean(source.memoryWebPushEnabled),
    memoryDesktopNotificationsEnabled: Boolean(source.memoryDesktopNotificationsEnabled),
    memoryAppleNotificationsEnabled: Boolean(source.memoryAppleNotificationsEnabled),
    memoryQuietHoursEnabled: Boolean(source.memoryQuietHoursEnabled),
    memoryQuietStart: normalizeNotifyTime(source.memoryQuietStart, DEFAULT_SETTINGS.memoryQuietStart),
    memoryQuietEnd: normalizeNotifyTime(source.memoryQuietEnd, DEFAULT_SETTINGS.memoryQuietEnd),
    memorySnoozeMinutes: normalizeMemorySnoozeMinutes(source.memorySnoozeMinutes),
    memoryReminderSnoozedUntil: normalizeMemoryReminderSnoozedUntil(source.memoryReminderSnoozedUntil),
    memoryMaxDailyReviews: normalizeDailyReviewLimit(source.memoryMaxDailyReviews),
    memoryAlgorithmMode: normalizeMemoryAlgorithmMode(source.memoryAlgorithmMode),
    memoryDesiredRetention: normalizeDesiredRetention(source.memoryDesiredRetention),
    memoryPlanGroupIds: normalizeMemoryPlanGroupIds(source.memoryPlanGroupIds),
    memoryPlanTags: normalizeMemoryPlanTags(source.memoryPlanTags),
    memoryPausedStates: normalizeMemoryPausedStates(source.memoryPausedStates),
    memoryPausedGroupIds: normalizeMemoryPlanGroupIds(source.memoryPausedGroupIds),
  })
}

export function settingsAffectMemoryData(previous, next) {
  return memorySettingsFingerprint(previous) !== memorySettingsFingerprint(next)
}

export function settingsAffectMemoryPlans(previous, next) {
  return normalizeDesiredRetention(previous?.memoryDesiredRetention) !== normalizeDesiredRetention(next?.memoryDesiredRetention)
    || normalizeMemoryAlgorithmMode(previous?.memoryAlgorithmMode) !== normalizeMemoryAlgorithmMode(next?.memoryAlgorithmMode)
}

function parseSettingsList(value) {
  if (Array.isArray(value)) return value
  const text = `${value ?? ''}`.trim()
  if (!text) return []
  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed
  } catch {
    return text.split(/[\n,，、;；|]/)
  }
  return []
}

export function normalizeMemoryPlanGroupIds(value) {
  return [...new Set(parseSettingsList(value)
    .map((item) => Math.floor(Number(item)))
    .filter((item) => Number.isFinite(item) && item > 0))]
    .slice(0, 80)
}

const PINNED_MATERIAL_GROUP_LIMIT = 8

/** 中文注释：置顶名单保序去重，上限 8；非法输入回落为空数组。 */
export function normalizePinnedMaterialGroupIds(value) {
  return [...new Set(parseSettingsList(value)
    .map((item) => Math.floor(Number(item)))
    .filter((item) => Number.isSafeInteger(item) && item > 0))]
    .slice(0, PINNED_MATERIAL_GROUP_LIMIT)
}

export function normalizeMemoryPlanTags(value) {
  return [...new Set(parseSettingsList(value)
    .map((item) => `${item ?? ''}`.trim().replace(/^#/, '').toLowerCase())
    .filter(Boolean))]
    .slice(0, 80)
}

export function normalizeMemoryPausedStates(value) {
  return [...new Set(parseSettingsList(value)
    .map((item) => `${item ?? ''}`.trim())
    .filter((item) => MEMORY_PAUSE_STATES.has(item)))]
}

function finiteSettingsNumber(value, fallback) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : fallback
  } catch {
    return fallback
  }
}

function positiveSettingsId(value) {
  const id = Math.floor(Number(value))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export async function loadSettings(conn, options = {}) {
  const [rows] = await conn.query(`SELECT setting_key, setting_value FROM app_settings${options.forUpdate ? ' FOR UPDATE' : ''}`)
  const values = new Map(rows.map((row) => [row.setting_key, row.setting_value]))
  const settings = { ...DEFAULT_SETTINGS }

  const defaultGroupId = values.get('default_group_id')
  settings.defaultGroupId = defaultGroupId ? Number(defaultGroupId) : null
  settings.generationSourceScope = normalizeGenerationSourceScope(values.get('generation_source_scope'))
  settings.defaultAllowRepeat =
    values.get('default_allow_repeat') === undefined
      ? settings.defaultAllowRepeat
      : values.get('default_allow_repeat') === 'true'
  settings.defaultOutputFormat =
    values.get('default_output_format') ?? settings.defaultOutputFormat
  settings.autoDeduplicate =
    values.get('auto_deduplicate') === undefined
      ? settings.autoDeduplicate
      : values.get('auto_deduplicate') === 'true'
  settings.includeIndex =
    values.get('include_index') === undefined
      ? settings.includeIndex
      : values.get('include_index') === 'true'
  settings.resultDisplayMode = normalizeResultDisplayMode(
    values.get('result_display_mode') ?? settings.resultDisplayMode,
  )
  settings.resultDensity = normalizeResultDensity(
    values.get('result_density') ?? settings.resultDensity,
  )
  settings.theme = normalizeThemeMode(values.get('theme') ?? settings.theme)
  settings.language = values.get('language') ?? settings.language
  settings.memoryEnabled =
    values.get('memory_enabled') === undefined
      ? settings.memoryEnabled
      : values.get('memory_enabled') === 'true'
  settings.memoryAutoAddHistory =
    values.get('memory_auto_add_history') === undefined
      ? settings.memoryAutoAddHistory
      : values.get('memory_auto_add_history') === 'true'
  settings.memoryNotifyTime = normalizeNotifyTime(
    values.get('memory_notify_time') ?? settings.memoryNotifyTime,
  )
  settings.memoryWebPushEnabled =
    values.get('memory_web_push_enabled') === undefined
      ? settings.memoryWebPushEnabled
      : values.get('memory_web_push_enabled') === 'true'
  settings.memoryDesktopNotificationsEnabled =
    values.get('memory_desktop_notifications_enabled') === undefined
      ? settings.memoryDesktopNotificationsEnabled
      : values.get('memory_desktop_notifications_enabled') === 'true'
  settings.memoryAppleNotificationsEnabled =
    values.get('memory_apple_notifications_enabled') === undefined
      ? settings.memoryAppleNotificationsEnabled
      : values.get('memory_apple_notifications_enabled') === 'true'
  settings.memoryQuietHoursEnabled =
    values.get('memory_quiet_hours_enabled') === undefined
      ? settings.memoryQuietHoursEnabled
      : values.get('memory_quiet_hours_enabled') === 'true'
  settings.memoryQuietStart = normalizeNotifyTime(
    values.get('memory_quiet_start') ?? settings.memoryQuietStart,
    DEFAULT_SETTINGS.memoryQuietStart,
  )
  settings.memoryQuietEnd = normalizeNotifyTime(
    values.get('memory_quiet_end') ?? settings.memoryQuietEnd,
    DEFAULT_SETTINGS.memoryQuietEnd,
  )
  settings.memorySnoozeMinutes = normalizeMemorySnoozeMinutes(
    values.get('memory_snooze_minutes') ?? settings.memorySnoozeMinutes,
  )
  settings.memoryReminderSnoozedUntil = normalizeMemoryReminderSnoozedUntil(
    values.get('memory_reminder_snoozed_until') ?? settings.memoryReminderSnoozedUntil,
  )
  settings.memoryMaxDailyReviews = normalizeDailyReviewLimit(
    values.get('memory_max_daily_reviews') ?? settings.memoryMaxDailyReviews,
  )
  settings.memoryAlgorithmMode = normalizeMemoryAlgorithmMode(
    values.get('memory_algorithm_mode') ?? settings.memoryAlgorithmMode,
  )
  settings.memoryDesiredRetention = normalizeDesiredRetention(
    values.get('memory_desired_retention') ?? settings.memoryDesiredRetention,
  )
  settings.memoryPlanGroupIds = normalizeMemoryPlanGroupIds(
    values.get('memory_plan_group_ids') ?? settings.memoryPlanGroupIds,
  )
  settings.memoryPlanTags = normalizeMemoryPlanTags(
    values.get('memory_plan_tags') ?? settings.memoryPlanTags,
  )
  settings.memoryPausedStates = normalizeMemoryPausedStates(
    values.get('memory_paused_states') ?? settings.memoryPausedStates,
  )
  settings.memoryPausedGroupIds = normalizeMemoryPlanGroupIds(
    values.get('memory_paused_group_ids') ?? settings.memoryPausedGroupIds,
  )
  settings.materialGroupOrderIds = normalizeMaterialGroupOrderIds(values.get('material_group_order_ids'))
  settings.pinnedMaterialGroupIds = normalizePinnedMaterialGroupIds(
    values.get('material_pinned_group_ids') ?? settings.pinnedMaterialGroupIds,
  )
  settings.materialOutline = normalizeMaterialOutline(values.get('material_outline'))
  settings.pinnedMaterialCategoryIds = normalizePinnedMaterialCategoryIds(
    values.get('material_pinned_category_ids') ?? settings.pinnedMaterialCategoryIds,
  )
  const quoteSpotlight = normalizeQuoteSpotlightPreference({
    quoteSpotlightMode: values.get('quote_spotlight_mode'),
    quoteSpotlightVisibility: values.get('quote_spotlight_visibility'),
    quoteSpotlightGroupId: values.get('quote_spotlight_group_id'),
    quoteSpotlightFixedQuoteId: values.get('quote_spotlight_fixed_quote_id'),
    quoteSpotlightUpdatedAt: values.get('quote_spotlight_updated_at'),
  })
  settings.quoteSpotlightMode = quoteSpotlight.mode
  settings.quoteSpotlightVisibility = quoteSpotlight.visibility
  settings.quoteSpotlightGroupId = quoteSpotlight.selectedGroupId
  settings.quoteSpotlightFixedQuoteId = quoteSpotlight.fixedQuoteId
  settings.quoteSpotlightUpdatedAt = quoteSpotlight.updatedAt

  if (settings.defaultGroupId === null) {
    const [groupRows] = await conn.query('SELECT id FROM material_groups WHERE deleted_at IS NULL ORDER BY id LIMIT 1')
    settings.defaultGroupId = groupRows[0]?.id ? Number(groupRows[0].id) : null
  }

  return settings
}

// 仅保存目录节点标识，不把分类名称或设备布局写入共享设置。
function normalizeMaterialOutline(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return null }
  }
  if (!Array.isArray(value?.collapsedIds)) return null
  const branches = Object.entries(value.branches ?? {}).filter(([key, expanded]) =>
    /^(unclassified|library:[1-9]\d*)$/.test(key) && typeof expanded === 'boolean')
  return { collapsedIds: normalizePinnedMaterialCategoryIds(value.collapsedIds), branches: Object.fromEntries(branches) }
}

function settingsPairs(settings) {
  const quoteSpotlight = normalizeQuoteSpotlightPreference(settings)
  return [
    ['default_group_id', settings.defaultGroupId?.toString() ?? ''],
    ['generation_source_scope', JSON.stringify(normalizeGenerationSourceScope(settings.generationSourceScope))],
    ['default_allow_repeat', Boolean(settings.defaultAllowRepeat).toString()],
    ['default_output_format', settings.defaultOutputFormat ?? 'lines'],
    ['auto_deduplicate', Boolean(settings.autoDeduplicate).toString()],
    ['include_index', Boolean(settings.includeIndex).toString()],
    ['result_display_mode', normalizeResultDisplayMode(settings.resultDisplayMode)],
    ['result_density', normalizeResultDensity(settings.resultDensity)],
    ['theme', normalizeThemeMode(settings.theme)],
    ['language', settings.language ?? 'zh-CN'],
    ['memory_enabled', Boolean(settings.memoryEnabled).toString()],
    ['memory_auto_add_history', Boolean(settings.memoryAutoAddHistory).toString()],
    ['memory_notify_time', normalizeNotifyTime(settings.memoryNotifyTime)],
    ['memory_web_push_enabled', Boolean(settings.memoryWebPushEnabled).toString()],
    ['memory_desktop_notifications_enabled', Boolean(settings.memoryDesktopNotificationsEnabled).toString()],
    ['memory_apple_notifications_enabled', Boolean(settings.memoryAppleNotificationsEnabled).toString()],
    ['memory_quiet_hours_enabled', Boolean(settings.memoryQuietHoursEnabled).toString()],
    ['memory_quiet_start', normalizeNotifyTime(settings.memoryQuietStart, DEFAULT_SETTINGS.memoryQuietStart)],
    ['memory_quiet_end', normalizeNotifyTime(settings.memoryQuietEnd, DEFAULT_SETTINGS.memoryQuietEnd)],
    ['memory_snooze_minutes', normalizeMemorySnoozeMinutes(settings.memorySnoozeMinutes).toString()],
    ['memory_reminder_snoozed_until', normalizeMemoryReminderSnoozedUntil(settings.memoryReminderSnoozedUntil) ?? ''],
    [
      'memory_max_daily_reviews',
      normalizeDailyReviewLimit(settings.memoryMaxDailyReviews).toString(),
    ],
    ['memory_algorithm_mode', normalizeMemoryAlgorithmMode(settings.memoryAlgorithmMode)],
    ['memory_desired_retention', normalizeDesiredRetention(settings.memoryDesiredRetention).toString()],
    ['memory_plan_group_ids', JSON.stringify(normalizeMemoryPlanGroupIds(settings.memoryPlanGroupIds))],
    ['memory_plan_tags', JSON.stringify(normalizeMemoryPlanTags(settings.memoryPlanTags))],
    ['memory_paused_states', JSON.stringify(normalizeMemoryPausedStates(settings.memoryPausedStates))],
    ['memory_paused_group_ids', JSON.stringify(normalizeMemoryPlanGroupIds(settings.memoryPausedGroupIds))],
    ['material_pinned_group_ids', JSON.stringify(normalizePinnedMaterialGroupIds(settings.pinnedMaterialGroupIds))],
    ['material_group_order_ids', JSON.stringify(normalizeMaterialGroupOrderIds(settings.materialGroupOrderIds))],
    ...(settings.materialOutline ? [['material_outline', JSON.stringify(normalizeMaterialOutline(settings.materialOutline))]] : []),
    ['material_pinned_category_ids', JSON.stringify(normalizePinnedMaterialCategoryIds(settings.pinnedMaterialCategoryIds))],
    ['quote_spotlight_mode', quoteSpotlight.mode],
    ['quote_spotlight_visibility', quoteSpotlight.visibility],
    ['quote_spotlight_group_id', quoteSpotlight.selectedGroupId?.toString() ?? ''],
    ['quote_spotlight_fixed_quote_id', quoteSpotlight.fixedQuoteId?.toString() ?? ''],
    ['quote_spotlight_updated_at', quoteSpotlight.updatedAt ?? ''],
  ]
}

export async function saveSettingsToDb(conn, settings) {
  // 中文注释：全部设置键合并为一条批量 upsert——逐条自动提交实测 60.8ms vs 单语句 0.4ms（150 倍），
  // 且单语句天然原子，无需显式事务。双方言由驱动的 VALUES ? 批量展开与 ON DUPLICATE 翻译承接。
  await conn.query(
    `INSERT INTO app_settings (setting_key, setting_value)
     VALUES ?
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [settingsPairs(settings)],
  )
}

/** 中文注释：启动/建池路径只补缺失键（INSERT IGNORE），不覆盖已有值——避免每次启动都全量回写。 */
export async function seedMissingSettings(conn, settings) {
  await conn.query(
    'INSERT IGNORE INTO app_settings (setting_key, setting_value) VALUES ?',
    [settingsPairs(settings)],
  )
}

/** 高频偏好只更新自己的键，避免覆盖其他设备刚保存的应用设置。 */
export async function saveQuoteSpotlightPreference(conn, value) {
  const preference = normalizeQuoteSpotlightPreference(value)
  const pairs = [
    ['quote_spotlight_mode', preference.mode],
    ['quote_spotlight_visibility', preference.visibility],
    ['quote_spotlight_group_id', preference.selectedGroupId?.toString() ?? ''],
    ['quote_spotlight_fixed_quote_id', preference.fixedQuoteId?.toString() ?? ''],
    ['quote_spotlight_updated_at', preference.updatedAt ?? ''],
  ]
  // 中文注释：与 saveSettingsToDb 同理，5 个键合并为一条原子批量 upsert。
  await conn.query(
    `INSERT INTO app_settings (setting_key, setting_value)
     VALUES ?
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [pairs],
  )
  return preference
}
