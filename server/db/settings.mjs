import { safeNumber } from '../utils/numbers.mjs'

export const DEFAULT_SETTINGS = {
  defaultGroupId: null,
  defaultAllowRepeat: true,
  defaultOutputFormat: 'lines',
  autoDeduplicate: true,
  includeIndex: false,
  resultDisplayMode: 'auto',
  resultDensity: 'standard',
  theme: 'system',
  language: 'zh-CN',
  memoryEnabled: true,
  memoryAutoAddHistory: true,
  memoryNotifyTime: '19:00',
  memoryMaxDailyReviews: 50,
  memoryAlgorithmMode: 'standard',
  memoryDesiredRetention: 0.9,
  memoryPlanGroupIds: [],
  memoryPlanTags: [],
  memoryPausedStates: [],
  memoryPausedGroupIds: [],
}

export const RESULT_DISPLAY_MODES = new Set(['auto', 'card', 'list', 'table', 'raw'])
export const RESULT_DENSITIES = new Set(['comfortable', 'standard', 'compact', 'presentation'])
export const THEME_MODES = new Set(['system', 'light', 'dark'])
const MEMORY_PAUSE_STATES = new Set(['learning', 'review', 'relearning', 'leech'])
const MEMORY_ALGORITHM_MODES = new Set(['light', 'standard', 'intensive'])

// 中文注释：是什么：通知时间归一化；为什么：设置可能来自旧数据、导入或接口 payload；用处：设置读取、保存和记忆提醒；目的：统一设置字段边界。
export function normalizeNotifyTime(value) {
  const text = `${value ?? ''}`.trim()
  return /^\d{2}:\d{2}$/.test(text) ? text : DEFAULT_SETTINGS.memoryNotifyTime
}

// 中文注释：是什么：结果展示模式归一化；为什么：前端模式集合会迭代扩展；用处：分组展示配置和全局设置；目的：避免无效模式进入数据库。
export function normalizeResultDisplayMode(value) {
  const text = `${value ?? ''}`.trim()
  return RESULT_DISPLAY_MODES.has(text) ? text : DEFAULT_SETTINGS.resultDisplayMode
}

// 中文注释：是什么：结果密度归一化；为什么：展示密度需要固定枚举；用处：分组展示配置和全局设置；目的：统一设置校验。
export function normalizeResultDensity(value) {
  const text = `${value ?? ''}`.trim()
  return RESULT_DENSITIES.has(text) ? text : DEFAULT_SETTINGS.resultDensity
}

export function normalizeThemeMode(value) {
  const text = `${value ?? ''}`.trim()
  return THEME_MODES.has(text) ? text : DEFAULT_SETTINGS.theme
}

// 中文注释：是什么：每日复习上限归一化；为什么：接口和导入数据可能传入非法数字；用处：设置保存和记忆复习查询；目的：集中限制复习负载。
export function normalizeDailyReviewLimit(value) {
  const limit = Math.floor(safeNumber(value) ?? NaN)
  if (!Number.isFinite(limit)) return DEFAULT_SETTINGS.memoryMaxDailyReviews
  return Math.min(500, Math.max(10, limit))
}

export function normalizeMemoryAlgorithmMode(value) {
  const mode = `${value ?? ''}`.trim()
  return MEMORY_ALGORITHM_MODES.has(mode) ? mode : DEFAULT_SETTINGS.memoryAlgorithmMode
}

// 中文注释：是什么：期望记忆保持率归一化；为什么：记忆算法只支持安全范围内的小数；用处：设置保存和复习计划计算；目的：避免业务算法重复处理边界。
export function normalizeDesiredRetention(value) {
  const retention = finiteSettingsNumber(value, DEFAULT_SETTINGS.memoryDesiredRetention)
  return Math.min(0.95, Math.max(0.8, Math.round(retention * 100) / 100))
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

// 中文注释：是什么：读取应用设置；为什么：设置表字段需要统一默认值和类型转换；用处：首屏数据、备份和业务命令；目的：让 domain 不直接维护设置表解析规则。
export async function loadSettings(conn) {
  const [rows] = await conn.query('SELECT setting_key, setting_value FROM app_settings')
  const values = new Map(rows.map((row) => [row.setting_key, row.setting_value]))
  const settings = { ...DEFAULT_SETTINGS }

  const defaultGroupId = values.get('default_group_id')
  settings.defaultGroupId = defaultGroupId ? Number(defaultGroupId) : null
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

  if (settings.defaultGroupId === null) {
    const [groupRows] = await conn.query('SELECT id FROM material_groups WHERE deleted_at IS NULL ORDER BY id LIMIT 1')
    settings.defaultGroupId = groupRows[0]?.id ? Number(groupRows[0].id) : null
  }

  return settings
}

// 中文注释：是什么：保存应用设置；为什么：设置写入需要同步枚举、布尔和数字归一化；用处：设置命令、备份恢复和数据库初始化；目的：集中设置表写入规则。
export async function saveSettingsToDb(conn, settings) {
  const pairs = [
    ['default_group_id', settings.defaultGroupId?.toString() ?? ''],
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
  ]

  for (const [key, value] of pairs) {
    await conn.execute(
      `
      INSERT INTO app_settings (setting_key, setting_value)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)
      `,
      [key, value],
    )
  }
}
