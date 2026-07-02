import { readFile } from 'node:fs/promises'

const serverSource = await readFile(new URL('../server/lan-server.mjs', import.meta.url), 'utf8')
const tauriSource = await readFile(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8')
const displaySource = await readFile(new URL('../src/displayEngine.ts', import.meta.url), 'utf8')
const appSupportSource = await readFile(new URL('../src/modules/appSupport.ts', import.meta.url), 'utf8')
const frontendRandomSource = await readFile(new URL('../src/randomEngine.ts', import.meta.url), 'utf8')
const serverRandomSource = await readFile(new URL('../server/random-engine.mjs', import.meta.url), 'utf8')
const operationsDoc = await readFile(new URL('../docs/operations.md', import.meta.url), 'utf8')

const commandBlockStart = serverSource.indexOf('const commands = {')
const commandBlockEnd = serverSource.indexOf('\n}\n\nfunction sendJson', commandBlockStart)
if (commandBlockStart < 0 || commandBlockEnd < 0) {
  throw new Error('无法定位浏览器服务 commands 对象')
}

const serverCommandBlock = serverSource.slice(commandBlockStart, commandBlockEnd)
const serverCommands = new Set(
  [...serverCommandBlock.matchAll(/\n\s+async\s+([a-z_]+)\s*\(/g)].map((match) => match[1]),
)

const handlerMatch = tauriSource.match(/tauri::generate_handler!\[([\s\S]*?)\]/)
if (!handlerMatch) {
  throw new Error('无法定位 Tauri generate_handler 列表')
}

const tauriCommands = new Set(
  handlerMatch[1]
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean),
)

const browserOnly = new Set([
  'access_status',
  'verify_access',
  'load_material_versions',
  'load_operation_journal',
  'load_recycle_bin',
  'restore_recycle_entry',
  'run_media_consistency_check',
  'undo_operation',
])
const tauriOnly = new Set(['import_text_file', 'export_text_file'])

const missingInTauri = [...serverCommands]
  .filter((name) => !browserOnly.has(name) && !tauriCommands.has(name))
  .sort()
const missingInServer = [...tauriCommands]
  .filter((name) => !tauriOnly.has(name) && !serverCommands.has(name))
  .sort()

if (missingInTauri.length || missingInServer.length) {
  if (missingInTauri.length) {
    console.error(`Tauri 缺少命令：${missingInTauri.join(', ')}`)
  }
  if (missingInServer.length) {
    console.error(`浏览器服务缺少命令：${missingInServer.join(', ')}`)
  }
  process.exit(1)
}

const checkedConstants = [
  ['MAX_GENERATION_COUNT', /const MAX_GENERATION_COUNT = (\d+)/, /const MAX_GENERATION_COUNT: u64 = ([\d_]+);/],
  ['MAX_RANDOM_WEIGHT', /const MAX_RANDOM_WEIGHT = ([\d_]+)/, /const MAX_RANDOM_WEIGHT: f64 = ([\d_]+)\.0;/],
  ['MAX_COMPLEX_MATERIAL_ITEMS', /const MAX_COMPLEX_MATERIAL_ITEMS = (\d+)/, /const MAX_COMPLEX_MATERIAL_ITEMS: usize = ([\d_]+);/],
  ['MAX_IMAGES_PER_MATERIAL', /const MAX_IMAGES_PER_MATERIAL = (\d+)/, /const MAX_IMAGES_PER_MATERIAL: usize = ([\d_]+);/],
  ['MAX_IMAGE_BYTES', /const MAX_IMAGE_BYTES = ([\d *]+)/, /const MAX_IMAGE_BYTES: usize = ([\d_ *]+);/],
  ['DEFAULT_BACKUP_ASSET_BYTES', /const DEFAULT_BACKUP_ASSET_BYTES = ([\d *]+)/, /const DEFAULT_BACKUP_ASSET_BYTES: u64 = ([\d_ *]+);/],
  ['DISPLAY_CONFIG_VERSION', /const DISPLAY_CONFIG_VERSION = (\d+)/, /const DISPLAY_CONFIG_VERSION: u64 = (\d+);/],
  ['MAX_MYSQL_UNSIGNED_INT', /const MAX_MYSQL_UNSIGNED_INT = ([\d_]+)/, /const MAX_MYSQL_UNSIGNED_INT: u64 = ([\d_]+);/],
  ['MEMORY_FORGETTING_FACTOR', /const MEMORY_FORGETTING_FACTOR = ([\d.]+)/, /const MEMORY_FORGETTING_FACTOR: f64 = ([\d_.]+);/],
  ['MAX_MEMORY_STABILITY_DAYS', /const MAX_MEMORY_STABILITY_DAYS = ([\d_]+)/, /const MAX_MEMORY_STABILITY_DAYS: f64 = ([\d_]+)\.0;/],
  ['MAX_MEMORY_INTERVAL_MINUTES', /const MAX_MEMORY_INTERVAL_MINUTES = ([\d *]+)/, /const MAX_MEMORY_INTERVAL_MINUTES: u64 = ([\d_ *]+);/],
]

function normalizedNumber(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  return Number(match[1].replaceAll('_', '').split('*').map((part) => part.trim()).filter(Boolean).reduce((value, part) => value * Number(part), 1))
}

for (const [name, serverPattern, tauriPattern] of checkedConstants) {
  const serverValue = normalizedNumber(serverSource, serverPattern, `browser ${name}`)
  const tauriValue = normalizedNumber(tauriSource, tauriPattern, `tauri ${name}`)
  if (serverValue !== tauriValue) {
    console.error(`${name} 不一致：browser=${serverValue}, tauri=${tauriValue}`)
    process.exit(1)
  }
}

function quotedValue(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  const quoted = match[1].match(/['"]([^'"]+)['"]/)
  if (!quoted) throw new Error(`无法读取 ${label}`)
  return quoted[1]
}

const serverBackupLimitEnv = quotedValue(
  serverSource,
  /const MAX_BACKUP_ASSET_BYTES = readNumberEnv\((['"][^'"]+['"]), DEFAULT_BACKUP_ASSET_BYTES/,
  'browser backup asset limit env',
)
const tauriBackupLimitEnv = quotedValue(
  tauriSource,
  /const BACKUP_ASSET_LIMIT_ENV: &str = (["'][^"']+["']);/,
  'tauri backup asset limit env',
)
if (serverBackupLimitEnv !== tauriBackupLimitEnv) {
  console.error(`备份资产上限环境变量不一致：browser=${serverBackupLimitEnv}, tauri=${tauriBackupLimitEnv}`)
  process.exit(1)
}

function normalizedExpression(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  return match[1].replaceAll('_', '').replace(/\s+/g, '')
}

const serverMaxMemoryCounter = normalizedExpression(serverSource, /const MAX_MEMORY_COUNTER = ([^\n]+)/, 'browser MAX_MEMORY_COUNTER')
const tauriMaxMemoryCounter = normalizedExpression(tauriSource, /const MAX_MEMORY_COUNTER: u64 = ([^;]+);/, 'tauri MAX_MEMORY_COUNTER')
if (serverMaxMemoryCounter !== tauriMaxMemoryCounter) {
  console.error(`MAX_MEMORY_COUNTER 不一致：browser=${serverMaxMemoryCounter}, tauri=${tauriMaxMemoryCounter}`)
  process.exit(1)
}

const frontendEngineMaxRandomWeight = normalizedNumber(frontendRandomSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'frontend random MAX_RANDOM_WEIGHT')
const frontendMaxRandomWeight = normalizedNumber(appSupportSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'frontend MAX_RANDOM_WEIGHT')
const serverMaxRandomWeight = normalizedNumber(serverSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'browser MAX_RANDOM_WEIGHT')
const serverEngineMaxRandomWeight = normalizedNumber(serverRandomSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'server random MAX_RANDOM_WEIGHT')
if (
  frontendEngineMaxRandomWeight !== serverMaxRandomWeight ||
  frontendMaxRandomWeight !== serverMaxRandomWeight ||
  serverEngineMaxRandomWeight !== serverMaxRandomWeight
) {
  console.error(`MAX_RANDOM_WEIGHT 前后端不一致：random=${frontendEngineMaxRandomWeight}, frontend=${frontendMaxRandomWeight}, backend=${serverMaxRandomWeight}, serverRandom=${serverEngineMaxRandomWeight}`)
  process.exit(1)
}

const displayConfigVersion = normalizedNumber(displaySource, /export const DISPLAY_CONFIG_VERSION = (\d+)/, 'frontend DISPLAY_CONFIG_VERSION')
const serverDisplayConfigVersion = normalizedNumber(serverSource, /const DISPLAY_CONFIG_VERSION = (\d+)/, 'browser DISPLAY_CONFIG_VERSION')
if (displayConfigVersion !== serverDisplayConfigVersion) {
  console.error(`DISPLAY_CONFIG_VERSION 前后端不一致：frontend=${displayConfigVersion}, backend=${serverDisplayConfigVersion}`)
  process.exit(1)
}

const memoryAlgorithmVersion = (source, label) => {
  const match = source.match(/MEMORY_ALGORITHM_VERSION(?:: &str)? = ['"]([^'"]+)['"]/)
  if (!match) throw new Error(`无法读取 ${label} MEMORY_ALGORITHM_VERSION`)
  return match[1]
}

if (memoryAlgorithmVersion(serverSource, 'browser') !== memoryAlgorithmVersion(tauriSource, 'tauri')) {
  console.error('MEMORY_ALGORITHM_VERSION 不一致')
  process.exit(1)
}

function quotedValues(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((entry) => entry[1]).sort()
}

function assertSameList(label, left, right) {
  if (left.join('\n') === right.join('\n')) return
  console.error(`${label} 不一致：left=${left.join(', ')}, right=${right.join(', ')}`)
  process.exit(1)
}

const frontendRandomVersion = quotedValues(
  frontendRandomSource,
  /RANDOM_ENGINE_VERSION = (['"][^'"]+['"])/,
  'frontend RANDOM_ENGINE_VERSION',
)[0]
const serverRandomVersion = quotedValues(
  serverRandomSource,
  /RANDOM_ENGINE_VERSION = (['"][^'"]+['"])/,
  'server RANDOM_ENGINE_VERSION',
)[0]
if (frontendRandomVersion !== serverRandomVersion) {
  console.error(`RANDOM_ENGINE_VERSION 不一致：frontend=${frontendRandomVersion}, server=${serverRandomVersion}`)
  process.exit(1)
}

assertSameList(
  'RandomFairnessMode',
  quotedValues(frontendRandomSource, /export type RandomFairnessMode = ([^\n]+)/, 'frontend RandomFairnessMode'),
  quotedValues(serverRandomSource, /const mode = \[([^\]]+)\]\.includes\((?:safeFairness|fairness)\.mode\)/, 'server RandomFairnessMode'),
)
assertSameList(
  'RandomWeightMode',
  quotedValues(frontendRandomSource, /export type RandomWeightMode = ([^\n]+)/, 'frontend RandomWeightMode'),
  quotedValues(serverRandomSource, /weightMode: \[([^\]]+)\]\.includes\((?:safeRule|rule)\.weightMode\)/, 'server RandomWeightMode'),
)
assertSameList(
  'RandomExcludeScope',
  quotedValues(frontendRandomSource, /export type RandomExcludeScope = ([^\n]+)/, 'frontend RandomExcludeScope'),
  quotedValues(serverRandomSource, /excludeScope: \[([^\]]+)\]\.includes\((?:safeRule|rule)\.excludeScope\)/, 'server RandomExcludeScope'),
)

function objectKeys(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  return [...match[1].matchAll(/^\s+([a-zA-Z][a-zA-Z0-9_]*)(?:\s*:|,)/gm)].map((entry) => entry[1]).sort()
}

assertSameList(
  'RandomSelectionDiagnostics 字段',
  objectKeys(frontendRandomSource, /const diagnostics: RandomSelectionDiagnostics = \{([\s\S]*?)\n\s+\}/, 'frontend diagnostics'),
  objectKeys(serverRandomSource, /const diagnostics = \{([\s\S]*?)\n\s+\}/, 'server diagnostics'),
)
assertSameList(
  'RandomSelectionMeta 字段',
  objectKeys(frontendRandomSource, /const meta: RandomSelectionMeta = \{([\s\S]*?)\n  \}/, 'frontend meta'),
  objectKeys(serverRandomSource, /const meta = \{([\s\S]*?)\n  \}/, 'server meta'),
)

const serverMigrations = [...serverSource.matchAll(/version:\s*(\d+),\s*\n\s*name:\s*'([^']+)'/g)]
  .map((match) => ({ version: Number(match[1]), name: match[2] }))
  .sort((left, right) => left.version - right.version)
const tauriMigrations = [...tauriSource.matchAll(/const ([A-Z_]+)_SCHEMA_VERSION: u64 = (\d+);\s*\nconst \1_SCHEMA_NAME: &str = "([^"]+)";/g)]
  .map((match) => ({ version: Number(match[2]), name: match[3] }))
  .sort((left, right) => left.version - right.version)
assertSameList(
  '数据库迁移版本',
  serverMigrations.map((migration) => `${migration.version}:${migration.name}`),
  tauriMigrations.map((migration) => `${migration.version}:${migration.name}`),
)
for (const migration of serverMigrations) {
  const expected = `\`${migration.version} ${migration.name}\``
  if (!operationsDoc.includes(expected)) {
    console.error(`数据库迁移文档缺少：${migration.version} ${migration.name}`)
    process.exit(1)
  }
}

const serverHistoryBlock = serverSource.slice(
  serverSource.indexOf('async function loadHistory'),
  serverSource.indexOf('\nasync function loadPresets', serverSource.indexOf('async function loadHistory')),
)
if (/WHERE\s+h\.group_id\s*=/.test(serverHistoryBlock)) {
  console.error('浏览器服务历史列表不应只返回当前素材库')
  process.exit(1)
}
if (/LIMIT\s+50\b/.test(serverHistoryBlock)) {
  console.error('浏览器服务历史列表不应先截断再交给前端筛选')
  process.exit(1)
}

const serverClearHistoryBlock = serverSource.slice(
  serverSource.indexOf('async clear_history'),
  serverSource.indexOf('\n\n  async create_backup', serverSource.indexOf('async clear_history')),
)
if (!serverClearHistoryBlock.includes('historyWhereClause')) {
  console.error('浏览器服务清空历史必须复用历史筛选条件')
  process.exit(1)
}

const tauriClearHistoryBlock = tauriSource.slice(
  tauriSource.indexOf('fn clear_history'),
  tauriSource.indexOf('\n\n#[tauri::command]\nfn create_backup', tauriSource.indexOf('fn clear_history')),
)
if (!tauriClearHistoryBlock.includes('history_where_clause')) {
  console.error('Tauri 清空历史必须复用历史筛选条件')
  process.exit(1)
}

console.log(`后端契约一致：${serverCommands.size} browser commands, ${tauriCommands.size} tauri commands`)
