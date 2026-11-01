import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Math.max(1, Math.min(65_535, Math.trunc(Number(process.argv[2]) || 4_197)))
// 每次运行同时隔离数据库、文件和后台任务目录，避免空测试库回收真实用户的导入文件。
const temporaryRoot = mkdtempSync(path.join(os.tmpdir(), 'random-token-studio-e2e-'))
process.once('exit', () => {
  try { rmSync(temporaryRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }) } catch (error) {
    console.error(`[e2e] 无法清理临时数据目录 ${temporaryRoot}: ${error.message}`)
    process.exitCode = process.exitCode || 1
  }
})
const dataDir = path.join(temporaryRoot, 'data')
Object.assign(process.env, {
  APP_RESOURCE_ROOT: projectRoot,
  APP_STATIC_DIR: path.join(projectRoot, 'dist'),
  APP_DATA_DIR: dataDir,
  BACKUP_DIR: path.join(temporaryRoot, 'backups'),
  SQLITE_PATH: path.join(dataDir, 'random-token-studio.sqlite3'),
  AUTOMATION_BACKUP_DIR: path.join(dataDir, 'automation-backups'),
  AUTOMATION_IMPORT_ALLOWED_ROOTS: path.join(dataDir, 'automation-inbox'),
  SOURCE_SNAPSHOT_DIR: path.join(dataDir, 'source-snapshots'),
  SEARCH_MODEL_CACHE_DIR: path.join(dataDir, 'search-models'),
  CODE_REPOSITORY_ALLOWED_ROOTS: path.join(dataDir, 'code-repositories'),
  CLIPBOARD_HELPER_RELEASE_DIR: path.join(dataDir, 'clipboard-helper-release'),
  MOBILE_PORT: `${port}`,
  MOBILE_HOST: '127.0.0.1',
  MOBILE_ACCESS_PASSWORD: 'e2e-test',
  DB_DRIVER: 'sqlite',
  LOCAL_DESKTOP: '0',
  RTS_GRAPH_ENGINE: 'sql',
  SEARCH_EMBEDDING_PROVIDER: 'disabled',
  SEARCH_RERANK_PROVIDER: 'disabled',
  SEARCH_ALLOW_MODEL_DOWNLOAD: '0',
  TRUST_PROXY_HEADERS: '0',
  ACCESS_CONTROL_ALLOW_ORIGIN: 'same-origin',
  ACCESS_READ_ONLY: '0',
  ACCESS_COOKIE_SECURE: 'auto',
})
// 不继承维护机的凭据文件、发布/告警地址或访问限制；测试保留其余显式预算配置。
for (const key of [
  'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_PASSWORD_FILE', 'DB_NAME',
  'PUBLIC_ORIGIN', 'ACCESS_ALLOWED_IPS', 'OPS_ALERT_WEBHOOK_URL', 'BACKUP_REMOTE_DEST',
  'APP_UPDATE_MANIFEST_URL', 'APP_RELEASE_SHA', 'APP_RELEASE_ID', 'LIBRARY_FILE_PREVIEW_SECRET',
  'DESKTOP_ACCESS_PASSWORD', 'TAURI_PARENT_PID',
]) delete process.env[key]

// 服务接管信号前的启动失败/中断也必须清理；正常退出交给服务先关闭连接，再由 exit 回收。
const interruptStartup = () => process.exit(130)
const terminateStartup = () => process.exit(143)
process.once('SIGINT', interruptStartup)
process.once('SIGTERM', terminateStartup)
try {
  await import('../server/lan-server.mjs')
} finally {
  process.removeListener('SIGINT', interruptStartup)
  process.removeListener('SIGTERM', terminateStartup)
}