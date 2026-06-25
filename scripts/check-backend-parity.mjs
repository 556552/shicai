import { readFile } from 'node:fs/promises'

const serverSource = await readFile(new URL('../server/lan-server.mjs', import.meta.url), 'utf8')
const tauriSource = await readFile(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8')
const displaySource = await readFile(new URL('../src/displayEngine.ts', import.meta.url), 'utf8')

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

const browserOnly = new Set(['access_status', 'verify_access'])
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
  ['MAX_COMPLEX_MATERIAL_ITEMS', /const MAX_COMPLEX_MATERIAL_ITEMS = (\d+)/, /const MAX_COMPLEX_MATERIAL_ITEMS: usize = ([\d_]+);/],
  ['MAX_IMAGES_PER_MATERIAL', /const MAX_IMAGES_PER_MATERIAL = (\d+)/, /const MAX_IMAGES_PER_MATERIAL: usize = ([\d_]+);/],
  ['MAX_IMAGE_BYTES', /const MAX_IMAGE_BYTES = ([\d *]+)/, /const MAX_IMAGE_BYTES: usize = ([\d_ *]+);/],
  ['MAX_BACKUP_ASSET_BYTES', /const MAX_BACKUP_ASSET_BYTES = ([\d *]+)/, /const MAX_BACKUP_ASSET_BYTES: u64 = ([\d_ *]+);/],
  ['DISPLAY_CONFIG_VERSION', /const DISPLAY_CONFIG_VERSION = (\d+)/, /const DISPLAY_CONFIG_VERSION: u64 = (\d+);/],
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
