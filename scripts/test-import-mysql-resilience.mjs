import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import mysql from 'mysql2/promise'
import { prepareIsolatedRuntimeRoot } from './import-test-runtime.mjs'

const projectRoot = path.resolve(import.meta.dirname, '..')
const root = await mkdtemp(path.join(os.tmpdir(), 'random-token-mysql-resilience-'))
const dataDir = path.join(root, 'server-data')
const databaseName = `rts_resilience_${Date.now()}`
const reportPath = path.join(projectRoot, 'test-results', 'import-mysql-resilience-report.json')
const mysqlHost = process.env.MYSQL_TEST_HOST || '127.0.0.1'
const mysqlPort = Number(process.env.MYSQL_TEST_PORT || 3306)
const mysqlUser = process.env.MYSQL_TEST_USER || 'root'
const mysqlPassword = process.env.MYSQL_TEST_PASSWORD || ''
// 本机可缩小夹具快速验证故障路径，CI 默认仍保留原压力规模。
const reconnectItemCount = Math.max(100, Math.min(10000, Math.trunc(Number(process.env.MYSQL_TEST_RECONNECT_ITEMS) || 2500)))
const concurrentItemCount = Math.max(100, Math.min(10000, Math.trunc(Number(process.env.MYSQL_TEST_CONCURRENT_ITEMS) || 300)))
const password = randomBytes(32).toString('hex')
const report = { startedAt: new Date().toISOString(), databaseName, checks: {} }
let admin
let proxy
let browser
let peer

async function main() {
  try {
  await prepareIsolatedRuntimeRoot(root, 'mysql-resilience')
  admin = await mysql.createConnection({ host: mysqlHost, port: mysqlPort, user: mysqlUser, password: mysqlPassword })
  await admin.query(`CREATE DATABASE \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  const baselineConnections = await connectedThreads(admin)
  proxy = new TcpProxy(mysqlHost, mysqlPort)
  await proxy.start()
  browser = await startService({ port: await availablePort(), databasePort: proxy.port })
  report.checks.mysqlReconnect = await verifyMysqlReconnect(browser, admin, proxy)

  // Web 多实例共库验收直接启动 Node，不依赖已停止维护的桌面打包产物。
  peer = await startService({
    port: await availablePort(),
    databasePort: proxy.port,
  })
  report.checks.webServiceConcurrency = await verifyConcurrentWorkers(browser, admin)
  await stopService(peer)
  peer = null
  await stopService(browser)
  browser = null
  await sleep(1000)
  const finalConnections = await connectedThreads(admin)
  assert.ok(finalConnections <= baselineConnections + 1, `MySQL connections remained elevated from ${baselineConnections} to ${finalConnections}`)
  report.checks.mysqlConnections = { baseline: baselineConnections, final: finalConnections }
  report.completedAt = new Date().toISOString()
  await writeReport()
  console.log(`MySQL resilience checks passed: ${reportPath}`)
  } catch (error) {
    report.failedAt = new Date().toISOString()
    report.error = error instanceof Error ? error.stack : String(error)
    await writeReport().catch(() => undefined)
    throw error
  } finally {
    await stopService(peer).catch(() => undefined)
    await stopService(browser).catch(() => undefined)
    await proxy?.stop().catch(() => undefined)
    if (admin) {
      await admin.query(`DROP DATABASE IF EXISTS \`${databaseName}\``).catch(() => undefined)
      await admin.end().catch(() => undefined)
    }
    if (process.env.KEEP_IMPORT_STRESS !== '1') await rm(root, { recursive: true, force: true })
    else console.log(`Kept MySQL stress artifacts: ${root}`)
  }
}

async function verifyMysqlReconnect(client, directDb, databaseProxy) {
  const groupId = await createGroup(client, `MySQL 断线恢复 ${Date.now()}`)
  const items = Array.from({ length: reconnectItemCount }, (_, index) => ({
    clientItemId: `mysql-fault-${index}`,
    targetGroupId: groupId,
    status: 'draft',
    itemType: 'text',
    title: `MySQL 断线素材 ${index}`,
    text: `MySQL 断线恢复内容 ${index}-${randomBytes(4).toString('hex')}`,
    textPreview: `MySQL 断线恢复内容 ${index}`,
    tags: ['mysql-fault'],
    sourceMeta: { imageCount: 0 },
    originalSize: 40,
    compressedSize: 40,
    sortOrder: index,
  }))
  const session = await createTextSession(client, groupId, 'mysql-fault', items)
  await client.post('enqueue_import_session', { sessionId: session.id, priority: 100 })
  await waitForDatabaseStatus(directDb, session.id, 'running', 20_000)
  await databaseProxy.stop()
  await sleep(1500)
  await databaseProxy.start()
  const completed = await waitForSession(client, session.id, 120_000)
  assert.equal(completed.status, 'completed')
  assert.equal(completed.savedCount, reconnectItemCount)
  assert.equal(completed.failedCount, 0)
  assert.ok(completed.retryCount >= 1, `Expected a retry after network loss, got ${completed.retryCount}`)
  const [rows] = await directDb.query(
    `SELECT COUNT(*) AS total, COUNT(DISTINCT material_item_id) AS distinct_items
     FROM \`${databaseName}\`.import_items WHERE session_id = ? AND status = 'saved'`,
    [session.id],
  )
  assert.equal(Number(rows[0].total), reconnectItemCount)
  assert.equal(Number(rows[0].distinct_items), reconnectItemCount)
  return { savedCount: completed.savedCount, retryCount: completed.retryCount, uniqueMaterialItems: Number(rows[0].distinct_items) }
}

async function verifyConcurrentWorkers(client, directDb) {
  const groupId = await createGroup(client, `Web 服务并发 ${Date.now()}`)
  const items = Array.from({ length: concurrentItemCount }, (_, index) => ({
    clientItemId: `concurrent-${index}`,
    targetGroupId: groupId,
    status: 'draft',
    itemType: 'text',
    title: `并发素材 ${index}`,
    text: `Web 服务共库并发 ${index}-${randomBytes(4).toString('hex')}`,
    textPreview: `Web 服务共库并发 ${index}`,
    tags: ['multi-instance'],
    sourceMeta: { imageCount: 0 },
    originalSize: 48,
    compressedSize: 48,
    sortOrder: index,
  }))
  const session = await createTextSession(client, groupId, 'multi-instance', items)
  await client.post('enqueue_import_session', { sessionId: session.id, priority: 100 })
  const completed = await waitForSession(client, session.id, 120_000)
  assert.equal(completed.savedCount, concurrentItemCount)
  assert.equal(completed.failedCount, 0)
  const [rows] = await directDb.query(
    `SELECT COUNT(*) AS total, COUNT(DISTINCT material_item_id) AS distinct_items
     FROM \`${databaseName}\`.import_items WHERE session_id = ? AND status = 'saved'`,
    [session.id],
  )
  assert.equal(Number(rows[0].total), concurrentItemCount)
  assert.equal(Number(rows[0].distinct_items), concurrentItemCount)
  return { workers: ['web-service-1', 'web-service-2'], savedCount: completed.savedCount, duplicateMaterialLinks: 0 }
}

async function createTextSession(client, groupId, label, items) {
  const key = `${label}-${Date.now()}-${randomBytes(3).toString('hex')}`
  const session = await client.post('create_import_session', {
    sessionKey: key,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document',
    sourceFileName: `${label}.md`,
    sourceFileSize: items.length * 48,
    totalCount: items.length,
    estimatedBytes: items.length * 48,
    config: { test: label },
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  await client.post('upsert_import_items', { sessionId: session.id, items })
  return session
}

async function createGroup(client, name) {
  const result = await client.post('create_group', { name })
  const groupId = Number(result.data.activeGroupId)
  assert.ok(groupId > 0)
  return groupId
}

async function startService({ port, databasePort }) {
  let output = ''
  const child = spawn(process.execPath, [path.join(projectRoot, 'server', 'lan-server.mjs')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      APP_RESOURCE_ROOT: root,
      MOBILE_HOST: '127.0.0.1',
      MOBILE_PORT: String(port),
      MOBILE_ACCESS_PASSWORD: password,
      LOCAL_DESKTOP: '0',
      DB_DRIVER: 'mysql',
      DB_HOST: '127.0.0.1',
      DB_PORT: String(databasePort),
      DB_USER: mysqlUser,
      DB_PASSWORD: mysqlPassword,
      DB_PASSWORD_FILE: '',
      DB_NAME: databaseName,
      DB_POOL_CONNECTION_LIMIT: '4',
      APP_DATA_DIR: dataDir,
      BACKUP_DIR: path.join(root, 'backups'),
      IMPORT_DISK_WATERMARK_BYTES: '0',
      OPS_DISK_MIN_FREE_BYTES: '0',
      RTS_IMPORT_QUEUE_POLL_MS: '50',
      RTS_IMPORT_QUEUE_RETRY_BASE_MS: '1000',
      RTS_IMPORT_QUEUE_RETRY_MAX_MS: '2000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const append = (chunk) => { output = `${output}${chunk}`.slice(-60_000) }
  child.stdout.on('data', append)
  child.stderr.on('data', append)
  const baseUrl = `http://127.0.0.1:${port}`
  await waitForHealth(child, baseUrl, () => output)
  const client = {
    child,
    baseUrl,
    token: '',
    get output() { return output },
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
  }
  const login = await client.post('verify_access', { password })
  client.token = login.token
  return client
}

async function waitForSession(client, sessionId, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let latest
  while (Date.now() < deadline) {
    try {
      latest = await client.post('load_import_session_detail', { sessionId })
      if (latest.status === 'completed') return latest
      if (latest.status === 'failed') throw new Error(`Import failed: ${latest.errorMessage}`)
    } catch (error) {
      if (Date.now() + 1000 >= deadline) throw error
    }
    await sleep(100)
  }
  throw new Error(`Import timed out in ${latest?.status ?? 'unknown'} status`)
}

async function waitForDatabaseStatus(connection, sessionId, expected, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const [rows] = await connection.query(`SELECT status FROM \`${databaseName}\`.import_sessions WHERE id = ?`, [sessionId])
    if (rows[0]?.status === expected) return
    await sleep(5)
  }
  throw new Error(`Session ${sessionId} never reached ${expected}`)
}

async function connectedThreads(connection) {
  const [rows] = await connection.query("SHOW STATUS LIKE 'Threads_connected'")
  return Number(rows[0]?.Value ?? 0)
}

async function waitForHealth(child, baseUrl, output) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Service exited before health check:\n${output()}`)
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch {
      // Wait for database migrations and listener startup.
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

class TcpProxy {
  constructor(targetHost, targetPort) {
    this.targetHost = targetHost
    this.targetPort = targetPort
    this.port = 0
    this.server = null
    this.sockets = new Set()
  }

  async start() {
    const requestedPort = this.port
    this.server = net.createServer((client) => {
      const upstream = net.createConnection({ host: this.targetHost, port: this.targetPort })
      this.sockets.add(client)
      this.sockets.add(upstream)
      const cleanup = () => { this.sockets.delete(client); this.sockets.delete(upstream) }
      client.once('close', cleanup)
      upstream.once('close', cleanup)
      client.once('error', () => upstream.destroy())
      upstream.once('error', () => client.destroy())
      client.pipe(upstream).pipe(client)
    })
    await new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(requestedPort, '127.0.0.1', resolve)
    })
    const address = this.server.address()
    this.port = typeof address === 'object' && address ? address.port : requestedPort
  }

  async stop() {
    for (const socket of this.sockets) socket.destroy()
    this.sockets.clear()
    if (!this.server) return
    const server = this.server
    this.server = null
    await new Promise((resolve) => server.close(() => resolve()))
  }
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

await main()
