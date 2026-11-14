import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { prepareIsolatedRuntimeRoot } from './import-test-runtime.mjs'

const projectRoot = path.resolve(import.meta.dirname, '..')
const root = await mkdtemp(path.join(os.tmpdir(), 'random-token-import-soak-'))
const dataDir = path.join(root, 'server-data')
const sqlitePath = path.join(dataDir, 'soak.sqlite3')
const durationMs = Math.max(10_000, Number(process.env.IMPORT_SOAK_MINUTES || 2) * 60_000)
const reportPath = path.join(projectRoot, 'test-results', 'import-soak-report.json')
const report = { startedAt: new Date().toISOString(), requestedDurationMs: durationMs, samples: [] }
let service

try {
  await prepareIsolatedRuntimeRoot(root, 'import-soak')
  service = await startService()
  const group = await service.post('create_group', { name: `持续导入 ${Date.now()}` })
  const groupId = Number(group.data.activeGroupId)
  const deadline = Date.now() + durationMs
  let completedSessions = 0
  let savedItems = 0
  let nextSampleAt = 0
  while (Date.now() < deadline) {
    const session = await createSession(service, groupId, completedSessions)
    await service.post('enqueue_import_session', { sessionId: session.id, priority: 1 })
    const completed = await waitForSession(service, session.id, 30_000)
    assert.equal(completed.failedCount, 0)
    completedSessions += 1
    savedItems += completed.savedCount
    if (Date.now() >= nextSampleAt) {
      report.samples.push(await sample(service, completedSessions, savedItems))
      nextSampleAt = Date.now() + 5000
    }
    await sleep(150)
  }
  report.samples.push(await sample(service, completedSessions, savedItems))
  const first = report.samples[0]
  const last = report.samples.at(-1)
  assert.ok(last.rssBytes - first.rssBytes < 192 * 1024 * 1024, `RSS grew by ${last.rssBytes - first.rssBytes} bytes`)
  if (first.openFiles !== null && last.openFiles !== null) {
    assert.ok(last.openFiles - first.openFiles <= 8, `Open files grew from ${first.openFiles} to ${last.openFiles}`)
  }
  assert.equal(last.stagingBytes, 0)
  assert.equal(last.failedImports, 0)
  assert.equal(await countTemporaryFiles(dataDir), 0)
  await stopService(service)
  service = null
  const databaseCounts = sqliteCounts()
  assert.equal(databaseCounts.savedItems, savedItems)
  assert.equal(databaseCounts.materialItems, savedItems)
  report.summary = { completedSessions, savedItems, databaseCounts, rssGrowthBytes: last.rssBytes - first.rssBytes }
  report.completedAt = new Date().toISOString()
  await writeReport()
  console.log(`Import soak checks passed: ${reportPath}`)
} catch (error) {
  report.failedAt = new Date().toISOString()
  report.error = error instanceof Error ? error.stack : String(error)
  await writeReport().catch(() => undefined)
  throw error
} finally {
  await stopService(service).catch(() => undefined)
  if (process.env.KEEP_IMPORT_STRESS !== '1') await rm(root, { recursive: true, force: true })
  else console.log(`Kept soak artifacts: ${root}`)
}

async function createSession(client, groupId, sequence) {
  const itemCount = 20
  const session = await client.post('create_import_session', {
    sessionKey: `soak-${Date.now()}-${sequence}`,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document',
    sourceFileName: `soak-${sequence}.md`,
    sourceFileSize: itemCount * 48,
    totalCount: itemCount,
    estimatedBytes: itemCount * 48,
    config: { test: 'soak', sequence },
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  const items = Array.from({ length: itemCount }, (_, index) => ({
    clientItemId: `soak-${sequence}-${index}`,
    targetGroupId: groupId,
    status: 'draft',
    itemType: 'text',
    title: `持续导入 ${sequence}-${index}`,
    text: `持续导入内容 ${sequence}-${index}-${randomBytes(4).toString('hex')}`,
    textPreview: `持续导入内容 ${sequence}-${index}`,
    tags: ['soak'],
    sourceMeta: { imageCount: 0 },
    originalSize: 48,
    compressedSize: 48,
    sortOrder: index,
  }))
  await client.post('upsert_import_items', { sessionId: session.id, items })
  return session
}

async function sample(client, completedSessions, savedItems) {
  const status = await client.get('/api/ops_status')
  return {
    at: new Date().toISOString(),
    completedSessions,
    savedItems,
    rssBytes: await processRssBytes(client.child.pid),
    openFiles: await openFileCount(client.child.pid),
    stagingBytes: status.importStorage.stagingBytes,
    queuedImports: status.importQueue.queued,
    runningImports: status.importQueue.running,
    failedImports: status.importQueue.failed,
  }
}

async function startService() {
  const port = await availablePort()
  const password = randomBytes(32).toString('hex')
  let output = ''
  const child = spawn(process.execPath, [path.join(projectRoot, 'server', 'lan-server.mjs')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      APP_RESOURCE_ROOT: root,
      MOBILE_HOST: '127.0.0.1',
      MOBILE_PORT: String(port),
      MOBILE_ACCESS_PASSWORD: password,
      DB_DRIVER: 'sqlite',
      SQLITE_PATH: sqlitePath,
      APP_DATA_DIR: dataDir,
      BACKUP_DIR: path.join(root, 'backups'),
      IMPORT_DISK_WATERMARK_BYTES: '0',
      OPS_DISK_MIN_FREE_BYTES: '0',
      RTS_IMPORT_QUEUE_POLL_MS: '50',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const append = (chunk) => { output = `${output}${chunk}`.slice(-40_000) }
  child.stdout.on('data', append)
  child.stderr.on('data', append)
  const baseUrl = `http://127.0.0.1:${port}`
  await waitForHealth(child, baseUrl, () => output)
  const client = {
    child,
    baseUrl,
    token: '',
    async post(command, payload = {}) {
      const response = await fetch(`${baseUrl}/api/${command}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(this.token ? { 'x-access-token': this.token } : {}) },
        body: JSON.stringify(payload),
      })
      const body = await response.json().catch(() => null)
      assert.equal(response.ok, true, `${command} failed (${response.status}): ${JSON.stringify(body)}\n${output}`)
      return body
    },
    async get(urlPath) {
      const response = await fetch(`${baseUrl}${urlPath}`, { headers: { 'x-access-token': this.token } })
      const body = await response.json().catch(() => null)
      assert.equal(response.ok, true, `${urlPath} failed (${response.status}): ${JSON.stringify(body)}\n${output}`)
      return body
    },
  }
  const login = await client.post('verify_access', { password })
  client.token = login.token
  return client
}

async function waitForSession(client, sessionId, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let detail
  while (Date.now() < deadline) {
    detail = await client.post('load_import_session_detail', { sessionId })
    if (detail.status === 'completed') return detail
    if (detail.status === 'failed') throw new Error(`Soak import failed: ${detail.errorMessage}`)
    await sleep(50)
  }
  throw new Error(`Soak import timed out in ${detail?.status ?? 'unknown'} status`)
}

function sqliteCounts() {
  const db = new DatabaseSync(sqlitePath, { readOnly: true })
  try {
    const savedItems = Number(db.prepare("SELECT COUNT(*) AS count FROM import_items WHERE status = 'saved'").get().count)
    const materialItems = Number(db.prepare('SELECT COUNT(*) AS count FROM material_items WHERE deleted_at IS NULL').get().count)
    return { savedItems, materialItems }
  } finally {
    db.close()
  }
}

async function countTemporaryFiles(directory) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return 0
    throw error
  }
  let count = 0
  for (const entry of entries) {
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) count += await countTemporaryFiles(target)
    else if (entry.isFile() && entry.name.includes('.tmp-')) count += 1
  }
  return count
}

async function processRssBytes(pid) {
  const output = await commandOutput('ps', ['-o', 'rss=', '-p', String(pid)])
  return Number.parseInt(output.trim(), 10) * 1024
}

async function openFileCount(pid) {
  try {
    const output = await commandOutput('lsof', ['-nP', '-p', String(pid), '-F', 'f'])
    // lsof 的 cwd/txt/mem 是映射而非文件描述符，懒加载原生库不应被计为句柄泄漏。
    return output.split('\n').filter((field) => /^f\d+$/.test(field)).length
  } catch {
    return null
  }
}

function commandOutput(command, args) {
  return new Promise((resolve, reject) => {
    let output = ''
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.once('error', reject)
    child.once('exit', (code) => code === 0 ? resolve(output) : reject(new Error(`${command} exited with ${code}: ${output}`)))
  })
}

async function waitForHealth(child, baseUrl, output) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Service exited before health check:\n${output()}`)
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch {
      // Wait for schema initialization.
    }
    await sleep(100)
  }
  throw new Error(`Service health check timed out:\n${output()}`)
}

async function stopService(client) {
  if (!client || client.child.exitCode !== null) return
  client.child.kill('SIGTERM')
  await Promise.race([new Promise((resolve) => client.child.once('exit', resolve)), sleep(5000)])
  if (client.child.exitCode === null) client.child.kill('SIGKILL')
}

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close((error) => error ? reject(error) : resolve(port))
    })
  })
}

async function writeReport() {
  await mkdir(path.dirname(reportPath), { recursive: true })
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
