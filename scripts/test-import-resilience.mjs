import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const projectRoot = path.resolve(import.meta.dirname, '..')
const root = await mkdtemp(path.join(os.tmpdir(), 'random-token-import-resilience-'))
const fixtureDir = path.join(root, 'fixtures')
const dataDir = path.join(root, 'server-data')
const sqlitePath = path.join(dataDir, 'resilience.sqlite3')
const reportPath = path.join(projectRoot, 'test-results', 'import-resilience-report.json')
const keepArtifacts = process.env.KEEP_IMPORT_STRESS === '1'
const report = { startedAt: new Date().toISOString(), environment: { platform: process.platform, arch: process.arch, node: process.version }, checks: {} }
let service

try {
  await generateFixtures()
  service = await startService()
  report.checks.productionAssets = await verifyProductionAssets(service)
  report.checks.real2000Images = await verifyReal2000ImageImport(service)
  const interruptedSession = await prepareInterruptedSession(service)
  await waitForSqliteStatus(interruptedSession.id, 'running', 20_000)
  await killService(service)
  service = null
  service = await startService()
  const interruptedResult = await waitForSession(service, interruptedSession.id, new Set(['completed']), 120_000)
  assert.equal(interruptedResult.savedCount, 2500)
  assert.ok(interruptedResult.retryCount >= 1)
  report.checks.abruptRestart = { savedCount: interruptedResult.savedCount, retryCount: interruptedResult.retryCount }
  const migrationSessions = await prepareMigrationSessions(service)
  await stopService(service)
  mutateLegacySessions(migrationSessions)
  service = await startService()
  report.checks.legacyRecovery = await verifyMigrationRecovery(service, migrationSessions)
  report.checks.operations = await verifyOperationsStatus(service)
  await stopService(service)
  service = null
  service = await startService({
    IMPORT_DISK_WATERMARK_BYTES: '999999999999999',
    OPS_DISK_MIN_FREE_BYTES: '999999999999999',
    OPS_IMPORT_STAGING_MAX_BYTES: '1',
  })
  report.checks.capacityGuards = await verifyCapacityGuards(service)
  report.completedAt = new Date().toISOString()
  await writeReport()
  console.log(`Import resilience checks passed: ${reportPath}`)
} catch (error) {
  report.failedAt = new Date().toISOString()
  report.error = error instanceof Error ? error.stack : String(error)
  await writeReport().catch(() => undefined)
  throw error
} finally {
  if (service) await stopService(service).catch(() => undefined)
  if (!keepArtifacts) await rm(root, { recursive: true, force: true })
  else console.log(`Kept stress artifacts: ${root}`)
}

async function generateFixtures() {
  await run(process.execPath, [
    path.join(projectRoot, 'scripts', 'generate-import-stress-fixtures.mjs'),
    '--out', fixtureDir,
    '--text-count', '1',
    '--small-count', '2000',
    '--large-count', '1',
    '--pdf-pages', '1',
  ])
}

async function verifyReal2000ImageImport(client) {
  const group = await client.post('create_group', { name: `2000 张真实图片 ${Date.now()}` })
  const groupId = Number(group.data.activeGroupId)
  const imageDir = path.join(fixtureDir, 'images-small')
  const files = (await readdir(imageDir)).filter((name) => name.endsWith('.png')).sort()
  assert.equal(files.length, 2000)
  const sizes = await Promise.all(files.map(async (name) => (await stat(path.join(imageDir, name))).size))
  const totalBytes = sizes.reduce((sum, size) => sum + size, 0)
  const session = await client.post('create_import_session', {
    sessionKey: `stress-images-${Date.now()}`,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document-media',
    sourceFileName: 'real-2000-images.pdf',
    sourceFileSize: totalBytes,
    totalCount: 1,
    estimatedBytes: totalBytes,
    config: { test: 'real-2000-image-save' },
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  await client.post('upsert_import_items', {
    sessionId: session.id,
    items: [{
      clientItemId: 'gallery-2000',
      targetGroupId: groupId,
      status: 'compressed',
      itemType: 'image',
      title: '真实 2000 图素材',
      text: '',
      textPreview: '',
      tags: ['压力测试', '2000图'],
      sourceMeta: { fileName: 'real-2000-images.pdf', imageCount: 2000 },
      originalSize: totalBytes,
      compressedSize: totalBytes,
      sortOrder: 0,
    }],
  })

  const rssBeforeBytes = await processRssBytes(client.child.pid)
  const stagedAt = Date.now()
  for (let index = 0; index < files.length; index += 1) {
    const fileName = files[index]
    const buffer = await readFile(path.join(imageDir, fileName))
    await client.post('stage_import_item_asset', {
      sessionId: session.id,
      clientItemId: 'gallery-2000',
      assetIndex: index,
      fileName,
      mimeType: 'image/png',
      dataBase64: buffer.toString('base64'),
      imageWidth: 64,
      imageHeight: 64,
    })
    if ((index + 1) % 100 === 0) console.log(`Staged real images ${index + 1}/2000`)
  }
  const stagingSeconds = (Date.now() - stagedAt) / 1000
  const stagedFileCount = await countFiles(path.join(dataDir, 'uploads', 'import-staging'))
  assert.equal(stagedFileCount, 2000)

  const savedAt = Date.now()
  await client.post('enqueue_import_session', { sessionId: session.id, priority: 100 })
  const completed = await waitForSession(client, session.id, new Set(['completed']), 10 * 60_000)
  assert.equal(completed.savedCount, 1)
  assert.equal(completed.failedCount, 0)
  const saveSeconds = (Date.now() - savedAt) / 1000
  const appData = await client.post('load_app_data', { groupId })
  const gallery = appData.items.find((item) => item.title === '真实 2000 图素材')
  assert.equal(gallery?.assetCount, 2000)
  const detail = await client.post('get_material_detail', { id: gallery.id })
  assert.equal(detail.assets.length, 2000)
  assert.deepEqual(detail.assets.map((asset) => asset.sortOrder), Array.from({ length: 2000 }, (_, index) => index))
  assert.equal(await countFiles(path.join(dataDir, 'uploads', 'materials')), 2000)
  assert.equal(await countFiles(path.join(dataDir, 'uploads', 'import-staging')), 0)
  const rssAfterBytes = await processRssBytes(client.child.pid)
  return { totalImages: 2000, totalBytes, stagingSeconds, saveSeconds, rssBeforeBytes, rssAfterBytes, materialId: gallery.id }
}

async function verifyProductionAssets(client) {
  const assetNames = await readdir(path.join(projectRoot, 'dist', 'assets'))
  const workerName = assetNames.find((name) => /^pdf\.worker-.*\.mjs$/.test(name))
  assert.ok(workerName, 'Production PDF worker asset is missing')
  const response = await fetch(`${client.baseUrl}/assets/${workerName}`)
  assert.equal(response.ok, true)
  assert.match(response.headers.get('content-type') || '', /^text\/javascript/i)
  assert.match(response.headers.get('cache-control') || '', /immutable/i)
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  const body = await response.arrayBuffer()
  assert.ok(body.byteLength > 1024 * 1024)
  const buildInfoResponse = await fetch(`${client.baseUrl}/build-info.json`)
  assert.equal(buildInfoResponse.ok, true)
  const buildInfo = await buildInfoResponse.json()
  assert.ok(buildInfo.buildId && buildInfo.sourceFingerprint)
  return {
    workerName,
    workerBytes: body.byteLength,
    contentType: response.headers.get('content-type'),
    cacheControl: response.headers.get('cache-control'),
    buildId: buildInfo.buildId,
  }
}

async function prepareMigrationSessions(client) {
  const group = await client.post('create_group', { name: `旧任务迁移 ${Date.now()}` })
  const groupId = Number(group.data.activeGroupId)
  const definitions = ['queued', 'running', 'known-failed', 'generic-failed']
  const sessions = {}
  for (const [index, label] of definitions.entries()) {
    const session = await client.post('create_import_session', {
      sessionKey: `legacy-${label}-${Date.now()}-${index}`,
      targetGroupId: groupId,
      status: 'preparing',
      sourceType: 'document',
      sourceFileName: `${label}.md`,
      sourceFileSize: 32,
      totalCount: 1,
      estimatedBytes: 32,
      config: { test: 'legacy-recovery', label },
      targetPolicy: { mode: 'single', fallbackGroupId: groupId },
      checkpoint: {},
    })
    await client.post('upsert_import_items', {
      sessionId: session.id,
      items: [{
        clientItemId: `${label}-item`,
        targetGroupId: groupId,
        status: 'draft',
        itemType: 'text',
        title: `旧任务 ${label}`,
        text: `旧任务恢复 ${label}`,
        textPreview: `旧任务恢复 ${label}`,
        tags: ['迁移测试'],
        sourceMeta: { imageCount: 0 },
        originalSize: 32,
        compressedSize: 32,
        sortOrder: index,
      }],
    })
    sessions[label] = Number(session.id)
  }
  return sessions
}

async function prepareInterruptedSession(client) {
  const group = await client.post('create_group', { name: `强制关闭恢复 ${Date.now()}` })
  const groupId = Number(group.data.activeGroupId)
  const session = await client.post('create_import_session', {
    sessionKey: `abrupt-restart-${Date.now()}`,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document',
    sourceFileName: 'abrupt-restart.md',
    sourceFileSize: 100_000,
    totalCount: 2500,
    estimatedBytes: 100_000,
    config: { test: 'abrupt-restart' },
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  const items = Array.from({ length: 2500 }, (_, index) => ({
    clientItemId: `abrupt-${index}`,
    targetGroupId: groupId,
    status: 'draft',
    itemType: 'text',
    title: `强制关闭恢复 ${index}`,
    text: `强制关闭恢复内容 ${index}-${randomBytes(4).toString('hex')}`,
    textPreview: `强制关闭恢复内容 ${index}`,
    tags: ['强制关闭测试'],
    sourceMeta: { imageCount: 0 },
    originalSize: 40,
    compressedSize: 40,
    sortOrder: index,
  }))
  await client.post('upsert_import_items', { sessionId: session.id, items })
  await client.post('enqueue_import_session', { sessionId: session.id, priority: 100 })
  return session
}

function mutateLegacySessions(sessions) {
  const db = new DatabaseSync(sqlitePath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.prepare("UPDATE import_sessions SET status = 'queued', locked_by = NULL, locked_at = NULL, heartbeat_at = NULL WHERE id = ?").run(sessions.queued)
    db.prepare("UPDATE import_sessions SET status = 'running', locked_by = 'lan-localhost-999999', locked_at = '2000-01-01 00:00:00', heartbeat_at = '2000-01-01 00:00:00' WHERE id = ?").run(sessions.running)
    db.prepare("UPDATE import_sessions SET status = 'failed', error_message = 'normalizeClientRequestId is not a function' WHERE id = ?").run(sessions['known-failed'])
    db.prepare("UPDATE import_sessions SET status = 'failed', error_message = '文件内容损坏' WHERE id = ?").run(sessions['generic-failed'])
    db.prepare("UPDATE import_items SET status = 'failed', error_message = '文件内容损坏' WHERE session_id = ?").run(sessions['generic-failed'])
  } finally {
    db.close()
  }
}

async function verifyMigrationRecovery(client, sessions) {
  const recovered = {}
  for (const label of ['queued', 'running', 'known-failed']) {
    const detail = await waitForSession(client, sessions[label], new Set(['completed']), 90_000)
    recovered[label] = { status: detail.status, retryCount: detail.retryCount }
  }
  const generic = await client.post('load_import_session_detail', { sessionId: sessions['generic-failed'] })
  assert.equal(generic.status, 'failed')
  assert.equal(generic.errorMessage, '文件内容损坏')
  return { recovered, preservedGenericFailure: true }
}

async function verifyOperationsStatus(client) {
  const status = await client.get('/api/ops_status')
  assert.equal(status.database.ok, true)
  assert.equal(status.importStorage.stagingBytes, 0)
  assert.equal(Array.isArray(status.alerts), true)
  return {
    databaseOk: status.database.ok,
    diskOk: status.disk.ok,
    stagingBytes: status.importStorage.stagingBytes,
    alertCodes: status.alerts.map((alert) => alert.code),
  }
}

async function verifyCapacityGuards(client) {
  const capacity = await client.post('check_import_capacity', { estimatedBytes: 1 })
  assert.equal(capacity.ok, false)
  assert.match(capacity.warning, /磁盘剩余空间不足/)
  const group = await client.post('create_group', { name: `低磁盘保护 ${Date.now()}` })
  const groupId = Number(group.data.activeGroupId)
  const session = await client.post('create_import_session', {
    sessionKey: `low-disk-${Date.now()}`,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document-media',
    sourceFileName: 'low-disk.pdf',
    sourceFileSize: 1,
    totalCount: 1,
    estimatedBytes: 1,
    config: {},
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  await client.post('upsert_import_items', {
    sessionId: session.id,
    items: [{
      clientItemId: 'low-disk-image', targetGroupId: groupId, status: 'compressed', itemType: 'image',
      title: '低磁盘保护', text: '', textPreview: '', tags: [], sourceMeta: { imageCount: 1 },
      originalSize: 1, compressedSize: 1, sortOrder: 0,
    }],
  })
  const image = await readFile(path.join(fixtureDir, 'images-small', 'small-0001.png'))
  const failedStage = await client.request('stage_import_item_asset', {
    sessionId: session.id,
    clientItemId: 'low-disk-image',
    assetIndex: 0,
    fileName: 'low-disk.png',
    mimeType: 'image/png',
    dataBase64: image.toString('base64'),
  })
  assert.equal(failedStage.response.ok, false)
  assert.match(failedStage.body.error, /磁盘剩余空间不足/)
  const stagingProbe = path.join(dataDir, 'uploads', 'import-staging', 'alert-probe', 'probe.bin')
  await mkdir(path.dirname(stagingProbe), { recursive: true })
  await writeFile(stagingProbe, 'probe')
  const status = await client.get('/api/ops_status')
  const alertCodes = status.alerts.map((alert) => alert.code)
  assert.equal(alertCodes.includes('disk_low'), true)
  assert.equal(alertCodes.includes('import_staging_backlog'), true)
  return { capacityRejected: true, stageRejected: true, alertCodes }
}

async function startService(extraEnv = {}) {
  const port = await availablePort()
  const password = randomBytes(24).toString('hex')
  let output = ''
  const child = spawn(process.execPath, [path.join(projectRoot, 'server', 'lan-server.mjs')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      MOBILE_HOST: '127.0.0.1',
      MOBILE_PORT: String(port),
      MOBILE_ACCESS_PASSWORD: password,
      DB_DRIVER: 'sqlite',
      SQLITE_PATH: sqlitePath,
      APP_DATA_DIR: dataDir,
      BACKUP_DIR: path.join(root, 'backups'),
      IMPORT_DISK_WATERMARK_BYTES: '0',
      OPS_DISK_MIN_FREE_BYTES: '0',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const appendOutput = (chunk) => { output = `${output}${chunk}`.slice(-40_000) }
  child.stdout.on('data', appendOutput)
  child.stderr.on('data', appendOutput)
  const baseUrl = `http://127.0.0.1:${port}`
  await waitForHealth(child, baseUrl, () => output)
  const client = {
    baseUrl,
    child,
    get output() { return output },
    token: '',
    async post(command, payload = {}) {
      const result = await this.request(command, payload)
      assert.equal(result.response.ok, true, `${command} failed (${result.response.status}): ${JSON.stringify(result.body)}\n${output}`)
      return result.body
    },
    async request(command, payload = {}) {
      const response = await fetch(`${baseUrl}/api/${command}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(this.token ? { 'x-access-token': this.token } : {}) },
        body: JSON.stringify(payload),
      })
      const body = await response.json().catch(() => null)
      return { response, body }
    },
    async get(urlPath) {
      const response = await fetch(`${baseUrl}${urlPath}`, { headers: this.token ? { 'x-access-token': this.token } : {} })
      const body = await response.json().catch(() => null)
      assert.equal(response.ok, true, `${urlPath} failed (${response.status}): ${JSON.stringify(body)}\n${output}`)
      return body
    },
  }
  const login = await client.post('verify_access', { password })
  client.token = login.token
  return client
}

async function stopService(client) {
  if (!client || client.child.exitCode !== null) return
  client.child.kill('SIGTERM')
  await Promise.race([
    new Promise((resolve) => client.child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ])
  if (client.child.exitCode === null) client.child.kill('SIGKILL')
}

async function killService(client) {
  if (!client || client.child.exitCode !== null) return
  client.child.kill('SIGKILL')
  await new Promise((resolve) => client.child.once('exit', resolve))
}

async function waitForSqliteStatus(sessionId, expectedStatus, timeoutMs) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true })
  const query = db.prepare('SELECT status FROM import_sessions WHERE id = ?')
  const deadline = Date.now() + timeoutMs
  try {
    while (Date.now() < deadline) {
      if (query.get(sessionId)?.status === expectedStatus) return
      await sleep(2)
    }
  } finally {
    db.close()
  }
  throw new Error(`SQLite import ${sessionId} never reached ${expectedStatus}`)
}

async function waitForHealth(child, baseUrl, output) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Service exited before health check:\n${output()}`)
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch {
      // Wait for schema migration and listener startup.
    }
    await sleep(100)
  }
  throw new Error(`Service health check timed out:\n${output()}`)
}

async function waitForSession(client, sessionId, acceptedStatuses, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let latest
  while (Date.now() < deadline) {
    try {
      latest = await client.post('load_import_session_detail', { sessionId })
    } catch (error) {
      // SQLite intentionally applies bounded backpressure while a large import owns its single connection.
      if (Date.now() + 1000 >= deadline) throw error
      await sleep(250)
      continue
    }
    if (acceptedStatuses.has(latest.status)) return latest
    if (latest.status === 'failed' && !acceptedStatuses.has('failed')) {
      throw new Error(`Import ${sessionId} failed: ${latest.errorMessage}`)
    }
    await sleep(250)
  }
  throw new Error(`Import ${sessionId} timed out in status ${latest?.status ?? 'unknown'}`)
}

async function countFiles(directory) {
  let count = 0
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return 0
    throw error
  }
  for (const entry of entries) {
    if (entry.isDirectory()) count += await countFiles(path.join(directory, entry.name))
    else if (entry.isFile()) count += 1
  }
  return count
}

async function processRssBytes(pid) {
  const result = await run('ps', ['-o', 'rss=', '-p', String(pid)], { capture: true })
  return Number.parseInt(result.trim(), 10) * 1024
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

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    let output = ''
    const child = spawn(command, args, { cwd: projectRoot, stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit' })
    if (options.capture) {
      child.stdout.on('data', (chunk) => { output += chunk })
      child.stderr.on('data', (chunk) => { output += chunk })
    }
    child.once('error', reject)
    child.once('exit', (code) => code === 0 ? resolve(output) : reject(new Error(`${command} exited with ${code}${output ? `\n${output}` : ''}`)))
  })
}

async function writeReport() {
  await mkdir(path.dirname(reportPath), { recursive: true })
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
