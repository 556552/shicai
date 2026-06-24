import { readFile } from 'node:fs/promises'

const serverSource = await readFile(new URL('../server/lan-server.mjs', import.meta.url), 'utf8')
const tauriSource = await readFile(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8')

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

console.log(`后端命令一致：${serverCommands.size} browser commands, ${tauriCommands.size} tauri commands`)
