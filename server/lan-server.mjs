import { createReadStream } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

const MAX_GENERATION_COUNT = 10000
const MEMORY_INTERVALS = [
  { stage: 1, label: '5 分钟', minutes: 5 },
  { stage: 2, label: '30 分钟', minutes: 30 },
  { stage: 3, label: '12 小时', minutes: 12 * 60 },
  { stage: 4, label: '1 天', minutes: 24 * 60 },
  { stage: 5, label: '2 天', minutes: 2 * 24 * 60 },
  { stage: 6, label: '4 天', minutes: 4 * 24 * 60 },
  { stage: 7, label: '7 天', minutes: 7 * 24 * 60 },
  { stage: 8, label: '15 天', minutes: 15 * 24 * 60 },
  { stage: 9, label: '30 天', minutes: 30 * 24 * 60 },
  { stage: 10, label: '60 天', minutes: 60 * 24 * 60 },
  { stage: 11, label: '90 天', minutes: 90 * 24 * 60 },
  { stage: 12, label: '180 天', minutes: 180 * 24 * 60 },
]
const PORT = Number(process.env.MOBILE_PORT ?? 4174)
const HOST = '0.0.0.0'
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(projectRoot, 'dist')
const dataDir = path.join(projectRoot, 'server-data')
const configPath = path.join(dataDir, 'mysql-config.json')
const accessPath = path.join(dataDir, 'access.json')
const sessionTokens = new Map()
let accessConfig = null

const DEFAULT_DB_CONFIG = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
}

const DEFAULT_SETTINGS = {
  defaultGroupId: null,
  defaultAllowRepeat: true,
  defaultOutputFormat: 'lines',
  autoDeduplicate: true,
  includeIndex: false,
  theme: 'system',
  language: 'zh-CN',
  memoryEnabled: true,
  memoryAutoAddHistory: true,
  memoryNotifyTime: '19:00',
  memoryMaxDailyReviews: 50,
}

const EMPTY_MEMORY_DATA = {
  summary: {
    totalPlans: 0,
    totalReviews: 0,
    reviewedCount: 0,
    pendingCount: 0,
    dueCount: 0,
    overdueCount: 0,
    todayDueCount: 0,
    completionRate: 0,
    shouldNotify: false,
    notificationDate: '',
    notificationText: '',
  },
  dueReviews: [],
  upcomingReviews: [],
  dayCounts: [],
}

const PUBLIC_COMMANDS = new Set(['access_status', 'verify_access'])

const mimeTypes = new Map([
  ['.html', 'text/html;charset=utf-8'],
  ['.js', 'text/javascript;charset=utf-8'],
  ['.css', 'text/css;charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json;charset=utf-8'],
])

async function readDbConfig() {
  try {
    const content = await readFile(configPath, 'utf8')
    return { ...DEFAULT_DB_CONFIG, ...JSON.parse(content) }
  } catch {
    return DEFAULT_DB_CONFIG
  }
}

async function writeDbConfig(config) {
  await mkdir(dataDir, { recursive: true })
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

function hashPassword(password, salt) {
  return createHash('sha256').update(`${salt}:${password}`).digest('hex')
}

function timingSafeCompare(left, right) {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

async function readAccessConfig() {
  const envPassword = process.env.MOBILE_ACCESS_PASSWORD
  if (envPassword) {
    const salt = 'env'
    return {
      required: true,
      source: 'env',
      salt,
      passwordHash: hashPassword(envPassword, salt),
    }
  }

  try {
    const content = await readFile(accessPath, 'utf8')
    return JSON.parse(content)
  } catch {
    const password = randomBytes(4).toString('hex')
    const salt = randomBytes(16).toString('hex')
    const config = {
      required: true,
      source: 'generated',
      salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString(),
    }
    await mkdir(dataDir, { recursive: true })
    await writeFile(accessPath, `${JSON.stringify(config, null, 2)}\n`)
    return {
      ...config,
      generatedPassword: password,
    }
  }
}

function verifyAccessPassword(password) {
  if (!accessConfig?.required) return true
  const nextHash = hashPassword(`${password ?? ''}`, accessConfig.salt)
  return timingSafeCompare(nextHash, accessConfig.passwordHash)
}

function issueAccessToken() {
  const token = randomBytes(32).toString('hex')
  sessionTokens.set(token, Date.now() + 7 * 24 * 60 * 60 * 1000)
  return token
}

function verifyAccessToken(token) {
  const expiresAt = token ? sessionTokens.get(token) : null
  if (!expiresAt) return false
  if (expiresAt < Date.now()) {
    sessionTokens.delete(token)
    return false
  }
  return true
}

function requestAccessToken(req) {
  const header = req.headers['x-access-token']
  return Array.isArray(header) ? header[0] : header
}

function publicDbConfig(config) {
  return {
    ...config,
    password: '',
  }
}

function sameConnection(left, right) {
  return (
    left.host?.trim() === right.host?.trim() &&
    Number(left.port) === Number(right.port) &&
    left.user?.trim() === right.user?.trim() &&
    left.database?.trim() === right.database?.trim()
  )
}

async function mergeStoredPassword(config) {
  const saved = await readDbConfig()
  if (!config.password && saved.password && sameConnection(config, saved)) {
    return {
      ...config,
      password: saved.password,
    }
  }
  return config
}

function validateConfig(config) {
  if (!config?.host?.trim()) throw new Error('MySQL 主机不能为空')
  if (!config?.user?.trim()) throw new Error('MySQL 用户名不能为空')
  if (!config?.database?.trim()) throw new Error('数据库名称不能为空')
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) {
    throw new Error('数据库名称只能包含英文字母、数字和下划线')
  }
}

async function mysqlConn(config, includeDatabase = true) {
  validateConfig(config)
  return mysql.createConnection({
    host: config.host.trim(),
    port: Number(config.port),
    user: config.user.trim(),
    password: config.password || undefined,
    database: includeDatabase ? config.database.trim() : undefined,
    charset: 'utf8mb4',
    dateStrings: true,
  })
}

async function createSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_groups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_group_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NOT NULL,
      value TEXT NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      weight DOUBLE NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_material_items_group_id (group_id),
      CONSTRAINT fk_material_items_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE material_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NULL,
      source_label VARCHAR(120) NULL,
      count_requested INT UNSIGNED NOT NULL,
      allow_repeat TINYINT(1) NOT NULL,
      output_format VARCHAR(40) NOT NULL,
      include_index TINYINT(1) NOT NULL,
      result LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_generation_history_created_at (created_at),
      KEY idx_generation_history_group_id (group_id),
      CONSTRAINT fk_generation_history_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE generation_history ADD COLUMN source_label VARCHAR(120) NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key VARCHAR(80) NOT NULL,
      setting_value TEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (setting_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_presets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      count_requested INT UNSIGNED NOT NULL,
      allow_repeat TINYINT(1) NOT NULL,
      output_format VARCHAR(40) NOT NULL,
      include_index TINYINT(1) NOT NULL,
      output_template TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_generation_preset_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE generation_presets ADD COLUMN output_template TEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS quote_groups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_quote_group_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS quote_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NOT NULL,
      value TEXT NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      weight DOUBLE NOT NULL DEFAULT 1,
      pinned TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_quote_items_group_id (group_id),
      CONSTRAINT fk_quote_items_group
        FOREIGN KEY (group_id)
        REFERENCES quote_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE quote_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn
    .query('ALTER TABLE quote_items ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_plans (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      history_id BIGINT UNSIGNED NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_plan_history (history_id),
      CONSTRAINT fk_memory_plan_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_reviews (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      plan_id BIGINT UNSIGNED NOT NULL,
      history_id BIGINT UNSIGNED NOT NULL,
      stage INT UNSIGNED NOT NULL,
      interval_minutes INT UNSIGNED NOT NULL,
      interval_label VARCHAR(40) NOT NULL,
      due_at DATETIME NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      reviewed_at DATETIME NULL,
      postponed_until DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_review_stage (plan_id, stage),
      KEY idx_memory_reviews_due (status, due_at),
      KEY idx_memory_reviews_history (history_id),
      CONSTRAINT fk_memory_review_plan
        FOREIGN KEY (plan_id)
        REFERENCES memory_plans(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_memory_review_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.execute('INSERT IGNORE INTO material_groups (name) VALUES (?)', ['默认素材库'])
  await conn.execute('INSERT IGNORE INTO quote_groups (name) VALUES (?)', ['默认语录库'])
}

async function ensureDatabase(config) {
  let serverConn
  let conn
  try {
    serverConn = await mysqlConn(config, false)
    await serverConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    )

    conn = await mysqlConn(config)
    await createSchema(conn)
    const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
    await saveSettingsToDb(conn, settings)
  } finally {
    await serverConn?.end()
    await conn?.end()
  }
}

async function testMysqlConnection(config) {
  let conn
  try {
    conn = await mysqlConn(config, false)
    await conn.query('SELECT 1')
    const [rows] = await conn.execute(
      'SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?',
      [config.database.trim()],
    )
    return rows.length ? '连接成功，数据库已存在' : '连接成功，数据库尚未初始化'
  } finally {
    await conn?.end()
  }
}

async function loadSettings(conn) {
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
  settings.theme = values.get('theme') ?? settings.theme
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

  if (settings.defaultGroupId === null) {
    const [groupRows] = await conn.query('SELECT id FROM material_groups ORDER BY id LIMIT 1')
    settings.defaultGroupId = groupRows[0]?.id ? Number(groupRows[0].id) : null
  }

  return settings
}

async function saveSettingsToDb(conn, settings) {
  const pairs = [
    ['default_group_id', settings.defaultGroupId?.toString() ?? ''],
    ['default_allow_repeat', Boolean(settings.defaultAllowRepeat).toString()],
    ['default_output_format', settings.defaultOutputFormat ?? 'lines'],
    ['auto_deduplicate', Boolean(settings.autoDeduplicate).toString()],
    ['include_index', Boolean(settings.includeIndex).toString()],
    ['theme', settings.theme ?? 'system'],
    ['language', settings.language ?? 'zh-CN'],
    ['memory_enabled', Boolean(settings.memoryEnabled).toString()],
    ['memory_auto_add_history', Boolean(settings.memoryAutoAddHistory).toString()],
    ['memory_notify_time', normalizeNotifyTime(settings.memoryNotifyTime)],
    [
      'memory_max_daily_reviews',
      normalizeDailyReviewLimit(settings.memoryMaxDailyReviews).toString(),
    ],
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

async function loadGroups(conn) {
  const [rows] = await conn.query(`
    SELECT
      g.id,
      g.name,
      DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
      COUNT(i.id) AS item_count
    FROM material_groups g
    LEFT JOIN material_items i ON i.group_id = g.id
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

async function groupExists(conn, groupId) {
  const [rows] = await conn.execute('SELECT COUNT(*) AS count FROM material_groups WHERE id = ?', [
    groupId,
  ])
  return Number(rows[0]?.count ?? 0) > 0
}

async function itemGroupId(conn, itemId) {
  const [rows] = await conn.execute('SELECT group_id FROM material_items WHERE id = ?', [itemId])
  if (!rows.length) throw new Error('素材不存在')
  return Number(rows[0].group_id)
}

async function resolveActiveGroupId(conn, requestedGroupId, settings) {
  if (requestedGroupId && (await groupExists(conn, requestedGroupId))) return requestedGroupId
  if (settings.defaultGroupId && (await groupExists(conn, settings.defaultGroupId))) {
    return settings.defaultGroupId
  }

  const [rows] = await conn.query('SELECT id FROM material_groups ORDER BY id LIMIT 1')
  return rows[0]?.id ? Number(rows[0].id) : null
}

async function loadItems(conn, groupId) {
  if (!groupId) return []
  const [rows] = await conn.execute(
    `
    SELECT
      id,
      group_id,
      value,
      enabled,
      weight,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items
    WHERE group_id = ?
    ORDER BY id DESC
    `,
    [groupId],
  )

  return rows.map((row) => ({
    id: Number(row.id),
    groupId: Number(row.group_id),
    value: row.value,
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

async function loadItemsForGroups(conn, groupIds) {
  const ids = [...new Set((groupIds ?? []).map(Number).filter((id) => Number.isFinite(id) && id > 0))]
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const [rows] = await conn.query(
    `
    SELECT
      id,
      group_id,
      value,
      enabled,
      weight,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items
    WHERE group_id IN (${placeholders}) AND enabled = 1
    ORDER BY group_id ASC, id DESC
    `,
    ids,
  )

  return rows.map((row) => ({
    id: Number(row.id),
    groupId: Number(row.group_id),
    value: row.value,
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

async function loadHistory(conn) {
  const [rows] = await conn.query(`
    SELECT
      h.id,
      h.group_id,
      g.name,
      h.source_label,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      CASE
        WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
        ELSE h.result
      END AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ORDER BY h.created_at DESC, h.id DESC
    LIMIT 50
  `)

  return rows.map((row) => ({
    id: Number(row.id),
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.name,
    sourceLabel: row.source_label,
    countRequested: Number(row.count_requested),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    includeIndex: Number(row.include_index) !== 0,
    resultPreview: row.result_preview,
    resultLength: Number(row.result_length),
    createdAt: row.created_at,
  }))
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
    LEFT JOIN quote_items i ON i.group_id = g.id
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
      id,
      group_id,
      value,
      enabled,
      weight,
      pinned,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM quote_items
    ORDER BY group_id ASC, id DESC
  `)

  return rows.map((row) => ({
    id: Number(row.id),
    groupId: Number(row.group_id),
    value: row.value,
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    pinned: Number(row.pinned ?? 0) !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

async function quoteGroupExists(conn, groupId) {
  const [rows] = await conn.execute('SELECT COUNT(*) AS count FROM quote_groups WHERE id = ?', [
    groupId,
  ])
  return Number(rows[0]?.count ?? 0) > 0
}

async function quoteGroupId(conn, quoteId) {
  const [rows] = await conn.execute('SELECT group_id FROM quote_items WHERE id = ?', [quoteId])
  if (!rows.length) throw new Error('语录不存在')
  return Number(rows[0].group_id)
}

async function connectedAppData(config, requestedGroupId) {
  let conn
  try {
    conn = await mysqlConn(config)
    await createSchema(conn)
    const settings = await loadSettings(conn)
    const activeGroupId = await resolveActiveGroupId(conn, requestedGroupId, settings)
    const groups = await loadGroups(conn)
    const items = await loadItems(conn, activeGroupId)
    const history = await loadHistory(conn)
    const presets = await loadPresets(conn)
    const quoteGroups = await loadQuoteGroups(conn)
    const quoteItems = await loadQuoteItems(conn)
    const memory = await loadMemoryData(conn, settings)

    return {
      dbConfig: publicDbConfig(config),
      status: { ok: true, message: 'MySQL 已连接' },
      settings,
      groups,
      activeGroupId,
      items,
      history,
      presets,
      quoteGroups,
      quoteItems,
      memory,
    }
  } finally {
    await conn?.end()
  }
}

async function appData(requestedGroupId) {
  const config = await readDbConfig()
  try {
    return await connectedAppData(config, requestedGroupId)
  } catch (error) {
    return {
      dbConfig: publicDbConfig(config),
      status: { ok: false, message: errorMessage(error) },
      settings: DEFAULT_SETTINGS,
      groups: [],
      activeGroupId: null,
      items: [],
      history: [],
      presets: [],
      quoteGroups: [],
      quoteItems: [],
      memory: EMPTY_MEMORY_DATA,
    }
  }
}

function nonEmptyName(value, field) {
  const name = `${value ?? ''}`.trim()
  if (!name) throw new Error(`${field}不能为空`)
  return name
}

function parseLines(rawText) {
  return `${rawText ?? ''}`
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function normalizedWeight(value) {
  const weight = Number(value)
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(weight * 1000) / 1000
}

function optionalLabel(value) {
  const label = `${value ?? ''}`.trim().slice(0, 120)
  return label || null
}

function normalizeNotifyTime(value) {
  const text = `${value ?? ''}`.trim()
  return /^\d{2}:\d{2}$/.test(text) ? text : '19:00'
}

function normalizeDailyReviewLimit(value) {
  const limit = Math.floor(Number(value))
  if (!Number.isFinite(limit)) return 50
  return Math.min(500, Math.max(10, limit))
}

function normalizeMemoryStatus(status) {
  const value = `${status ?? ''}`.trim()
  if (['pending', 'reviewed', 'skipped', 'postponed'].includes(value)) return value
  throw new Error('复习状态不正确')
}

function memoryReviewSelectSql(whereSql, orderSql, limitSql = '') {
  return `
    SELECT
      r.id,
      r.plan_id,
      r.history_id,
      r.stage,
      r.interval_minutes,
      r.interval_label,
      DATE_FORMAT(r.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      r.status,
      DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
      DATE_FORMAT(r.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until,
      DATE_FORMAT(COALESCE(r.postponed_until, r.due_at), '%Y-%m-%d %H:%i:%s') AS effective_due_at,
      h.group_id,
      g.name AS group_name,
      h.source_label,
      h.count_requested,
      CASE
        WHEN CHAR_LENGTH(h.result) > 240 THEN CONCAT(SUBSTRING(h.result, 1, 240), '...')
        ELSE h.result
      END AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS history_created_at
    FROM memory_reviews r
    INNER JOIN memory_plans p ON p.id = r.plan_id
    INNER JOIN generation_history h ON h.id = r.history_id
    LEFT JOIN material_groups g ON g.id = h.group_id
    WHERE p.enabled = 1 ${whereSql}
    ${orderSql}
    ${limitSql}
  `
}

function mapMemoryReview(row) {
  return {
    id: Number(row.id),
    planId: Number(row.plan_id),
    historyId: Number(row.history_id),
    stage: Number(row.stage),
    intervalMinutes: Number(row.interval_minutes),
    intervalLabel: row.interval_label,
    dueAt: row.due_at,
    status: row.status,
    reviewedAt: row.reviewed_at,
    postponedUntil: row.postponed_until,
    effectiveDueAt: row.effective_due_at,
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.group_name,
    sourceLabel: row.source_label,
    countRequested: Number(row.count_requested),
    resultPreview: row.result_preview,
    resultLength: Number(row.result_length),
    historyCreatedAt: row.history_created_at,
  }
}

async function createMemoryPlanForHistory(conn, historyId) {
  await conn.execute('INSERT IGNORE INTO memory_plans (history_id) VALUES (?)', [historyId])
  const [planRows] = await conn.execute('SELECT id FROM memory_plans WHERE history_id = ?', [
    historyId,
  ])
  const planId = Number(planRows[0]?.id)
  if (!planId) throw new Error('无法创建记忆计划')

  for (const interval of MEMORY_INTERVALS) {
    await conn.execute(
      `
      INSERT IGNORE INTO memory_reviews
        (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
      SELECT ?, ?, ?, ?, ?, DATE_ADD(created_at, INTERVAL ${interval.minutes} MINUTE)
      FROM generation_history
      WHERE id = ?
      `,
      [planId, historyId, interval.stage, interval.minutes, interval.label, historyId],
    )
  }
}

async function backfillMemoryPlans(conn) {
  const [rows] = await conn.query(`
    SELECT h.id
    FROM generation_history h
    LEFT JOIN memory_plans p ON p.history_id = h.id
    WHERE p.id IS NULL
    ORDER BY h.created_at ASC, h.id ASC
  `)

  for (const row of rows) {
    await createMemoryPlanForHistory(conn, Number(row.id))
  }

  return rows.length
}

async function loadMemoryData(conn, settings) {
  if (!settings.memoryEnabled) return EMPTY_MEMORY_DATA
  const limit = normalizeDailyReviewLimit(settings.memoryMaxDailyReviews)
  const notifyTime = normalizeNotifyTime(settings.memoryNotifyTime)

  const [dueRows] = await conn.query(
    memoryReviewSelectSql(
      "AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW()",
      'ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC',
      `LIMIT ${limit}`,
    ),
  )
  const [upcomingRows] = await conn.query(
    memoryReviewSelectSql(
      "AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) > NOW()",
      'ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC',
      'LIMIT 20',
    ),
  )

  const [[totals]] = await conn.query(`
    SELECT
      (SELECT COUNT(*) FROM memory_plans WHERE enabled = 1) AS total_plans,
      (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1) AS total_reviews,
      (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status = 'reviewed') AS reviewed_count,
      (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed')) AS pending_count,
      (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW()) AS due_count,
      (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) < CURDATE()) AS overdue_count,
      (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND DATE(COALESCE(r.postponed_until, r.due_at)) = CURDATE()) AS today_due_count,
      DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS notification_date,
      NOW() >= STR_TO_DATE(CONCAT(CURDATE(), ' ', ?), '%Y-%m-%d %H:%i') AS after_notify_time
  `, [notifyTime])

  const [dayRows] = await conn.query(`
    SELECT
      DATE_FORMAT(day_date, '%Y-%m-%d') AS date,
      COUNT(*) AS count
    FROM (
      SELECT DATE(COALESCE(r.postponed_until, r.due_at)) AS day_date
      FROM memory_reviews r
      INNER JOIN memory_plans p ON p.id = r.plan_id
      WHERE p.enabled = 1
        AND r.status IN ('pending', 'postponed')
        AND DATE(COALESCE(r.postponed_until, r.due_at)) BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 29 DAY)
    ) AS due_days
    GROUP BY day_date
    ORDER BY day_date ASC
  `)

  const totalReviews = Number(totals.total_reviews ?? 0)
  const reviewedCount = Number(totals.reviewed_count ?? 0)
  const dueCount = Number(totals.due_count ?? 0)
  const overdueCount = Number(totals.overdue_count ?? 0)
  const shouldNotify = Boolean(Number(totals.after_notify_time)) && dueCount > 0
  const notificationText = shouldNotify
    ? `记忆提醒：今天有 ${dueCount} 条历史记录需要复习，其中 ${overdueCount} 条已逾期`
    : ''

  return {
    summary: {
      totalPlans: Number(totals.total_plans ?? 0),
      totalReviews,
      reviewedCount,
      pendingCount: Number(totals.pending_count ?? 0),
      dueCount,
      overdueCount,
      todayDueCount: Number(totals.today_due_count ?? 0),
      completionRate: totalReviews ? Math.round((reviewedCount / totalReviews) * 100) : 0,
      shouldNotify,
      notificationDate: totals.notification_date ?? '',
      notificationText,
    },
    dueReviews: dueRows.map(mapMemoryReview),
    upcomingReviews: upcomingRows.map(mapMemoryReview),
    dayCounts: dayRows.map((row) => ({
      date: row.date,
      count: Number(row.count),
    })),
  }
}

async function withConfiguredConn(handler) {
  const config = await readDbConfig()
  let conn
  try {
    conn = await mysqlConn(config)
    return await handler(conn)
  } finally {
    await conn?.end()
  }
}

function uniqueGroupName(name, usedNames) {
  const baseName = nonEmptyName(name || '素材库', '素材库名称')
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName)
    return baseName
  }

  let index = 2
  let nextName = `${baseName} ${index}`
  while (usedNames.has(nextName)) {
    index += 1
    nextName = `${baseName} ${index}`
  }
  usedNames.add(nextName)
  return nextName
}

async function createBackupData(conn) {
  const settings = await loadSettings(conn)
  const [groupRows] = await conn.query('SELECT id, name FROM material_groups ORDER BY id ASC')
  const [itemRows] = await conn.query(
    'SELECT group_id, value, enabled, weight FROM material_items ORDER BY group_id ASC, id ASC',
  )
  const [historyRows] = await conn.query(`
    SELECT
      g.name AS group_name,
      h.source_label,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.result,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ORDER BY h.created_at ASC, h.id ASC
  `)
  const presets = await loadPresets(conn)

  const groupsById = new Map(
    groupRows.map((group) => [
      Number(group.id),
      {
        name: group.name,
        items: [],
      },
    ]),
  )

  for (const item of itemRows) {
    groupsById.get(Number(item.group_id))?.items.push({
      value: item.value,
      enabled: Number(item.enabled) !== 0,
      weight: Number(item.weight ?? 1),
    })
  }

  const defaultGroupName =
    groupRows.find((group) => Number(group.id) === Number(settings.defaultGroupId))?.name ?? null

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    defaultGroupName,
    settings,
    groups: [...groupsById.values()],
    presets,
    history: historyRows.map((row) => ({
      groupName: row.group_name,
      sourceLabel: row.source_label,
      countRequested: Number(row.count_requested),
      allowRepeat: Number(row.allow_repeat) !== 0,
      outputFormat: row.output_format,
      includeIndex: Number(row.include_index) !== 0,
      result: row.result,
      createdAt: row.created_at,
    })),
  }
}

async function restoreBackupData(conn, backup) {
  if (!backup || !Array.isArray(backup.groups)) {
    throw new Error('备份文件格式不正确')
  }

  await conn.beginTransaction()
  try {
    await conn.query('DELETE FROM generation_history')
    await conn.query('DELETE FROM material_items')
    await conn.query('DELETE FROM generation_presets')
    await conn.query('DELETE FROM material_groups')

    const usedNames = new Set()
    const groupNameToId = new Map()
    const groups = backup.groups.length ? backup.groups : [{ name: '默认素材库', items: [] }]

    for (const group of groups) {
      const groupName = uniqueGroupName(group.name, usedNames)
      const [result] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', [
        groupName,
      ])
      const groupId = Number(result.insertId)
      groupNameToId.set(group.name, groupId)
      groupNameToId.set(groupName, groupId)

      const items = Array.isArray(group.items) ? group.items : []
      if (items.length) {
        const itemValues = items
          .map((item) => ({
            value: `${item.value ?? ''}`.trim(),
            enabled: item.enabled === false ? 0 : 1,
            weight: normalizedWeight(item.weight ?? 1),
          }))
          .filter((item) => item.value)

        if (itemValues.length) {
          await conn.query('INSERT INTO material_items (group_id, value, enabled, weight) VALUES ?', [
            itemValues.map((item) => [groupId, item.value, item.enabled, item.weight]),
          ])
        }
      }
    }

    const firstGroupId = [...groupNameToId.values()][0] ?? null
    const restoredSettings = {
      ...DEFAULT_SETTINGS,
      ...backup.settings,
      defaultGroupId: groupNameToId.get(backup.defaultGroupName) ?? firstGroupId,
    }
    await saveSettingsToDb(conn, restoredSettings)

    const presets = Array.isArray(backup.presets) ? backup.presets : []
    for (const preset of presets) {
      const name = `${preset.name ?? ''}`.trim()
      if (!name) continue
      const countRequested = Math.min(
        MAX_GENERATION_COUNT,
        Math.max(1, Number(preset.countRequested) || 1),
      )
      await conn.execute(
        `
        INSERT INTO generation_presets
          (name, count_requested, allow_repeat, output_format, output_template, include_index)
        VALUES
          (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          count_requested = VALUES(count_requested),
          allow_repeat = VALUES(allow_repeat),
          output_format = VALUES(output_format),
          output_template = VALUES(output_template),
          include_index = VALUES(include_index)
        `,
        [
          name,
          countRequested,
          preset.allowRepeat ? 1 : 0,
          preset.outputFormat || 'lines',
          preset.outputTemplate || '',
          preset.includeIndex ? 1 : 0,
        ],
      )
    }

    const history = Array.isArray(backup.history) ? backup.history : []
    for (const entry of history) {
      if (!`${entry.result ?? ''}`.trim()) continue
      await conn.execute(
        `
        INSERT INTO generation_history
          (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result, created_at)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          groupNameToId.get(entry.groupName) ?? null,
          optionalLabel(entry.sourceLabel),
          Number(entry.countRequested) || 0,
          entry.allowRepeat ? 1 : 0,
          entry.outputFormat || 'lines',
          entry.includeIndex ? 1 : 0,
          entry.result,
          entry.createdAt || new Date().toISOString().slice(0, 19).replace('T', ' '),
        ],
      )
    }

    await conn.commit()
    return restoredSettings.defaultGroupId
  } catch (error) {
    await conn.rollback()
    throw error
  }
}

const commands = {
  async access_status(_payload, req) {
    return {
      required: Boolean(accessConfig?.required),
      authenticated: verifyAccessToken(requestAccessToken(req)),
    }
  },

  async verify_access(payload) {
    if (!accessConfig?.required) {
      return { token: issueAccessToken(), message: '无需访问密码' }
    }
    if (!verifyAccessPassword(payload.password)) {
      const error = new Error('访问密码不正确')
      error.statusCode = 401
      throw error
    }
    return {
      token: issueAccessToken(),
      message: '验证成功',
    }
  },

  async load_app_data(payload) {
    return appData(payload.groupId ?? null)
  },

  async initialize_database(payload) {
    const config = await mergeStoredPassword(payload.config)
    await ensureDatabase(config)
    await writeDbConfig(config)
    return appData(null)
  },

  async test_connection(payload) {
    try {
      return { ok: true, message: await testMysqlConnection(await mergeStoredPassword(payload.config)) }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  },

  async save_app_settings(payload) {
    const settings = { ...DEFAULT_SETTINGS, ...payload.settings }
    return withConfiguredConn(async (conn) => {
      await saveSettingsToDb(conn, settings)
      return appData(settings.defaultGroupId)
    })
  },

  async create_group(payload) {
    const name = nonEmptyName(payload.name, '素材库名称')
    return withConfiguredConn(async (conn) => {
      const [result] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', [name])
      return {
        message: `已创建素材库：${name}`,
        data: await appData(Number(result.insertId)),
      }
    })
  },

  async rename_group(payload) {
    const id = Number(payload.id)
    const name = nonEmptyName(payload.name, '素材库名称')
    return withConfiguredConn(async (conn) => {
      if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
      await conn.execute('UPDATE material_groups SET name = ? WHERE id = ?', [name, id])
      return {
        message: '素材库已重命名',
        data: await appData(id),
      }
    })
  },

  async delete_group(payload) {
    const id = Number(payload.id)
    return withConfiguredConn(async (conn) => {
      const [countRows] = await conn.query('SELECT COUNT(*) AS count FROM material_groups')
      if (Number(countRows[0]?.count ?? 0) <= 1) throw new Error('至少需要保留一个素材库')
      const [fallbackRows] = await conn.execute(
        'SELECT id FROM material_groups WHERE id <> ? ORDER BY id LIMIT 1',
        [id],
      )
      const fallbackGroupId = fallbackRows[0]?.id ? Number(fallbackRows[0].id) : null
      const [result] = await conn.execute('DELETE FROM material_groups WHERE id = ?', [id])
      if (result.affectedRows === 0) throw new Error('素材库不存在')
      const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
      if (Number(settings.defaultGroupId) === id) {
        await saveSettingsToDb(conn, {
          ...settings,
          defaultGroupId: fallbackGroupId,
        })
      }
      return {
        message: '素材库已删除',
        data: await appData(fallbackGroupId),
      }
    })
  },

  async create_quote_group(payload) {
    const name = nonEmptyName(payload.name, '语录库名称')
    return withConfiguredConn(async (conn) => {
      await conn.execute('INSERT INTO quote_groups (name) VALUES (?)', [name])
      return {
        message: `已创建语录库：${name}`,
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  async rename_quote_group(payload) {
    const id = Number(payload.id)
    const name = nonEmptyName(payload.name, '语录库名称')
    return withConfiguredConn(async (conn) => {
      if (!(await quoteGroupExists(conn, id))) throw new Error('语录库不存在')
      await conn.execute('UPDATE quote_groups SET name = ? WHERE id = ?', [name, id])
      return {
        message: '语录库已重命名',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  async delete_quote_group(payload) {
    const id = Number(payload.id)
    return withConfiguredConn(async (conn) => {
      const [countRows] = await conn.query('SELECT COUNT(*) AS count FROM quote_groups')
      if (Number(countRows[0]?.count ?? 0) <= 1) throw new Error('至少需要保留一个语录库')
      const [result] = await conn.execute('DELETE FROM quote_groups WHERE id = ?', [id])
      if (result.affectedRows === 0) throw new Error('语录库不存在')
      return {
        message: '语录库已删除',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  async add_quotes(payload) {
    const groupId = Number(payload.groupId)
    const lines = parseLines(payload.rawText)
    if (!lines.length) throw new Error('没有可保存的语录')

    return withConfiguredConn(async (conn) => {
      if (!(await quoteGroupExists(conn, groupId))) throw new Error('语录库不存在')

      let values = lines
      if (payload.autoDeduplicate) {
        const [existingRows] = await conn.execute(
          'SELECT value FROM quote_items WHERE group_id = ?',
          [groupId],
        )
        const seen = new Set(existingRows.map((row) => row.value))
        const seenInInput = new Set()
        values = lines.filter((line) => {
          if (seen.has(line) || seenInInput.has(line)) return false
          seen.add(line)
          seenInInput.add(line)
          return true
        })
      }

      if (!values.length) {
        return {
          message: '没有新增语录，重复内容已跳过',
          data: await appData(payload.materialGroupId ?? null),
        }
      }

      await conn.query('INSERT INTO quote_items (group_id, value) VALUES ?', [
        values.map((value) => [groupId, value]),
      ])

      return {
        message: `已新增 ${values.length} 条语录`,
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  async update_quote(payload) {
    const id = Number(payload.id)
    const value = nonEmptyName(payload.value, '语录内容')
    const enabled = payload.enabled ? 1 : 0
    const weight = normalizedWeight(payload.weight ?? 1)
    const pinned = payload.pinned ? 1 : 0
    return withConfiguredConn(async (conn) => {
      await quoteGroupId(conn, id)
      await conn.execute(
        'UPDATE quote_items SET value = ?, enabled = ?, weight = ?, pinned = ? WHERE id = ?',
        [value, enabled, weight, pinned, id],
      )
      return {
        message: '语录已更新',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  async delete_quote(payload) {
    const id = Number(payload.id)
    return withConfiguredConn(async (conn) => {
      await quoteGroupId(conn, id)
      await conn.execute('DELETE FROM quote_items WHERE id = ?', [id])
      return {
        message: '语录已删除',
        data: await appData(payload.materialGroupId ?? null),
      }
    })
  },

  async add_items(payload) {
    const groupId = Number(payload.groupId)
    const lines = parseLines(payload.rawText)
    if (!lines.length) throw new Error('没有可保存的素材')

    return withConfiguredConn(async (conn) => {
      if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')

      let values = lines
      if (payload.autoDeduplicate) {
        const [existingRows] = await conn.execute(
          'SELECT value FROM material_items WHERE group_id = ?',
          [groupId],
        )
        const seen = new Set(existingRows.map((row) => row.value))
        const seenInInput = new Set()
        values = lines.filter((line) => {
          if (seen.has(line) || seenInInput.has(line)) return false
          seen.add(line)
          seenInInput.add(line)
          return true
        })
      }

      if (!values.length) {
        return {
          message: '没有新增素材，重复内容已跳过',
          data: await appData(groupId),
        }
      }

      await conn.query('INSERT INTO material_items (group_id, value) VALUES ?', [
        values.map((value) => [groupId, value]),
      ])

      return {
        message: `已新增 ${values.length} 条素材`,
        data: await appData(groupId),
      }
    })
  },

  async load_items_for_groups(payload) {
    return withConfiguredConn((conn) => loadItemsForGroups(conn, payload.groupIds))
  },

  async update_item(payload) {
    const id = Number(payload.id)
    const value = nonEmptyName(payload.value, '素材内容')
    const enabled = payload.enabled ? 1 : 0
    const weight = normalizedWeight(payload.weight ?? 1)
    return withConfiguredConn(async (conn) => {
      const groupId = await itemGroupId(conn, id)
      await conn.execute('UPDATE material_items SET value = ?, enabled = ?, weight = ? WHERE id = ?', [
        value,
        enabled,
        weight,
        id,
      ])
      return {
        message: '素材已更新',
        data: await appData(groupId),
      }
    })
  },

  async delete_item(payload) {
    const id = Number(payload.id)
    return withConfiguredConn(async (conn) => {
      const groupId = await itemGroupId(conn, id)
      await conn.execute('DELETE FROM material_items WHERE id = ?', [id])
      return {
        message: '素材已删除',
        data: await appData(groupId),
      }
    })
  },

  async batch_update_items(payload) {
    const ids = [...new Set((payload.ids ?? []).map(Number).filter((id) => id > 0))]
    if (!ids.length) throw new Error('请先选择素材')
    return withConfiguredConn(async (conn) => {
      const placeholders = ids.map(() => '?').join(',')
      const groupId = Number(payload.groupId)
      const hasGroupId = Number.isFinite(groupId) && groupId > 0
      const [result] = await conn.query(
        `UPDATE material_items SET enabled = ? WHERE id IN (${placeholders})${hasGroupId ? ' AND group_id = ?' : ''}`,
        hasGroupId
          ? [payload.enabled ? 1 : 0, ...ids, groupId]
          : [payload.enabled ? 1 : 0, ...ids],
      )
      return {
        message: `已${payload.enabled ? '启用' : '停用'} ${Number(result.affectedRows ?? 0)} 条素材`,
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  async batch_delete_items(payload) {
    const ids = [...new Set((payload.ids ?? []).map(Number).filter((id) => id > 0))]
    if (!ids.length) throw new Error('请先选择素材')
    return withConfiguredConn(async (conn) => {
      const placeholders = ids.map(() => '?').join(',')
      const groupId = Number(payload.groupId)
      const hasGroupId = Number.isFinite(groupId) && groupId > 0
      const [result] = await conn.query(
        `DELETE FROM material_items WHERE id IN (${placeholders})${hasGroupId ? ' AND group_id = ?' : ''}`,
        hasGroupId ? [...ids, groupId] : ids,
      )
      return {
        message: `已删除 ${Number(result.affectedRows ?? 0)} 条素材`,
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  async move_items(payload) {
    const ids = [...new Set((payload.ids ?? []).map(Number).filter((id) => id > 0))]
    const targetGroupId = Number(payload.targetGroupId)
    if (!ids.length) throw new Error('请先选择素材')
    return withConfiguredConn(async (conn) => {
      if (!(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
      const placeholders = ids.map(() => '?').join(',')
      const groupId = Number(payload.groupId)
      const hasGroupId = Number.isFinite(groupId) && groupId > 0
      const [result] = await conn.query(
        `UPDATE material_items SET group_id = ? WHERE id IN (${placeholders})${hasGroupId ? ' AND group_id = ?' : ''}`,
        hasGroupId ? [targetGroupId, ...ids, groupId] : [targetGroupId, ...ids],
      )
      return {
        message: `已移动 ${Number(result.affectedRows ?? 0)} 条素材`,
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  async clear_group_items(payload) {
    const groupId = Number(payload.groupId)
    return withConfiguredConn(async (conn) => {
      if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')
      await conn.execute('DELETE FROM material_items WHERE group_id = ?', [groupId])
      return {
        message: '素材已清空',
        data: await appData(groupId),
      }
    })
  },

  async save_generation_history(payload) {
    const countRequested = Number(payload.countRequested)
    if (!`${payload.result ?? ''}`.trim()) throw new Error('生成结果为空，无法保存历史')
    if (countRequested > MAX_GENERATION_COUNT) {
      throw new Error(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
    }

    return withConfiguredConn(async (conn) => {
      const [insertResult] = await conn.execute(
        `
        INSERT INTO generation_history
          (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result)
        VALUES
          (?, ?, ?, ?, ?, ?, ?)
        `,
        [
          payload.groupId ?? null,
          optionalLabel(payload.sourceLabel),
          countRequested,
          payload.allowRepeat ? 1 : 0,
          payload.outputFormat,
          payload.includeIndex ? 1 : 0,
          payload.result,
        ],
      )
      const settings = await loadSettings(conn)
      if (settings.memoryEnabled && settings.memoryAutoAddHistory) {
        await createMemoryPlanForHistory(conn, Number(insertResult.insertId))
      }
      return appData(payload.groupId ?? null)
    })
  },

  async save_preset(payload) {
    const name = nonEmptyName(payload.name, '预设名称')
    const countRequested = Math.min(
      MAX_GENERATION_COUNT,
      Math.max(1, Number(payload.countRequested) || 1),
    )
    return withConfiguredConn(async (conn) => {
      await conn.execute(
        `
        INSERT INTO generation_presets
          (name, count_requested, allow_repeat, output_format, output_template, include_index)
        VALUES
          (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          count_requested = VALUES(count_requested),
          allow_repeat = VALUES(allow_repeat),
          output_format = VALUES(output_format),
          output_template = VALUES(output_template),
          include_index = VALUES(include_index)
        `,
        [
          name,
          countRequested,
          payload.allowRepeat ? 1 : 0,
          payload.outputFormat || 'lines',
          payload.outputTemplate || '',
          payload.includeIndex ? 1 : 0,
        ],
      )
      return {
        message: `规则预设已保存：${name}`,
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  async delete_preset(payload) {
    const id = Number(payload.id)
    return withConfiguredConn(async (conn) => {
      const [result] = await conn.execute('DELETE FROM generation_presets WHERE id = ?', [id])
      if (result.affectedRows === 0) throw new Error('规则预设不存在')
      return {
        message: '规则预设已删除',
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  async load_history_result(payload) {
    const id = Number(payload.id)
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.execute('SELECT result FROM generation_history WHERE id = ?', [id])
      if (!rows.length) throw new Error('历史记录不存在')
      return rows[0].result
    })
  },

  async backfill_memory_plans(payload) {
    return withConfiguredConn(async (conn) => {
      const count = await backfillMemoryPlans(conn)
      return {
        message: count ? `已将 ${count} 条旧历史加入记忆计划` : '没有需要补建的旧历史',
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  async update_memory_review_status(payload) {
    const id = Number(payload.id)
    const status = normalizeMemoryStatus(payload.status)
    const postponedUntil = `${payload.postponedUntil ?? ''}`.trim() || null
    return withConfiguredConn(async (conn) => {
      if (status === 'reviewed') {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = ?",
          [id],
        )
      } else if (status === 'skipped') {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'skipped', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
          [id],
        )
      } else if (status === 'postponed') {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'postponed', reviewed_at = NULL, postponed_until = COALESCE(?, DATE_ADD(NOW(), INTERVAL 2 HOUR)) WHERE id = ?",
          [postponedUntil, id],
        )
      } else {
        await conn.execute(
          "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
          [id],
        )
      }

      return {
        message:
          status === 'reviewed'
            ? '已完成本次复习'
            : status === 'skipped'
              ? '已跳过本次复习'
              : status === 'postponed'
                ? '已推迟到稍后复习'
                : '已恢复为待复习',
        data: await appData(payload.groupId ?? null),
      }
    })
  },

  async load_memory_timeline(payload) {
    const historyId = Number(payload.historyId)
    return withConfiguredConn(async (conn) => {
      const [rows] = await conn.query(
        memoryReviewSelectSql(
          'AND r.history_id = ?',
          'ORDER BY r.stage ASC',
        ),
        [historyId],
      )
      return rows.map(mapMemoryReview)
    })
  },

  async delete_history(payload) {
    const id = Number(payload.id)
    return withConfiguredConn(async (conn) => {
      const [result] = await conn.execute('DELETE FROM generation_history WHERE id = ?', [id])
      if (result.affectedRows === 0) throw new Error('历史记录不存在')
      return appData(payload.groupId ?? null)
    })
  },

  async clear_history(payload) {
    return withConfiguredConn(async (conn) => {
      await conn.query('DELETE FROM generation_history')
      return appData(payload.groupId ?? null)
    })
  },

  async create_backup() {
    return withConfiguredConn((conn) => createBackupData(conn))
  },

  async restore_backup(payload) {
    return withConfiguredConn(async (conn) => {
      const defaultGroupId = await restoreBackupData(conn, payload.backup)
      return {
        message: '备份已恢复',
        data: await appData(defaultGroupId),
      }
    })
  },
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'content-type': 'application/json;charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type, x-access-token',
  })
  res.end(JSON.stringify(body))
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 25 * 1024 * 1024) throw new Error('请求内容过大')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function serveStatic(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
  const requestedPath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)
  const normalized = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]/, '')
  const filePath = path.join(distDir, normalized)

  if (!filePath.startsWith(distDir)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }

  try {
    const fileStat = await stat(filePath)
    if (!fileStat.isFile()) throw new Error('not a file')

    res.writeHead(200, {
      'content-type': mimeTypes.get(path.extname(filePath)) ?? 'application/octet-stream',
    })
    createReadStream(filePath).pipe(res)
  } catch {
    const indexPath = path.join(distDir, 'index.html')
    try {
      res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' })
      createReadStream(indexPath).pipe(res)
    } catch {
      res.writeHead(404)
      res.end('dist not found. Run npm run build first.')
    }
  }
}

function errorMessage(error) {
  return error instanceof Error ? error.message : '操作失败'
}

function lanUrls(port) {
  const urls = [`http://127.0.0.1:${port}`]
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`)
      }
    }
  }
  return urls
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, null)
    return
  }

  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const command = decodeURIComponent(url.pathname.slice('/api/'.length))
      const handler = commands[command]
      if (!handler) {
        sendJson(res, 404, { error: `未知接口：${command}` })
        return
      }
      if (
        accessConfig?.required &&
        !PUBLIC_COMMANDS.has(command) &&
        !verifyAccessToken(requestAccessToken(req))
      ) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }

      const payload = await readJsonBody(req)
      sendJson(res, 200, await handler(payload, req))
      return
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res)
      return
    }

    sendJson(res, 405, { error: '不支持的请求方式' })
  } catch (error) {
    sendJson(res, error.statusCode ?? 400, { error: errorMessage(error) })
  }
})

accessConfig = await readAccessConfig()

server.listen(PORT, HOST, () => {
  console.log('随机文本抽取器手机服务已启动')
  if (accessConfig.required) {
    if (accessConfig.generatedPassword) {
      console.log(`本次生成的手机访问密码：${accessConfig.generatedPassword}`)
    } else if (accessConfig.source === 'env') {
      console.log('手机访问密码来自 MOBILE_ACCESS_PASSWORD 环境变量')
    } else {
      console.log('手机访问密码已配置。如需重置，可删除 server-data/access.json 后重启服务。')
    }
  }
  console.log('请确保手机和电脑连接同一个 Wi-Fi，然后在 iPhone Safari 打开：')
  for (const url of lanUrls(PORT)) {
    console.log(`  ${url}`)
  }
  console.log('此服务仅建议在可信局域网内个人使用。')
})
