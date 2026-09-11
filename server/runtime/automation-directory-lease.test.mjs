import assert from 'node:assert/strict'
import { access, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

// 单独进程中的临时目录和连接替身：验证真实文件移动，不读取产品数据库。
const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'rts-directory-lease-')))
process.env.AUTOMATION_IMPORT_ALLOWED_ROOTS = root
process.env.RTS_AUTOMATION_IMPORT_MAX_FILE_BYTES = '1024'
after(() => rm(root, { recursive: true, force: true }))
const { executeDirectoryImportTask, guardAutomationServices, withAutomationHeartbeat } = await import('./automation-scheduler.mjs')
const exists = (file) => access(file).then(() => true, () => false)

async function runDirectoryScenario(scenario) {
  const directoryPath = await mkdtemp(path.join(root, `${scenario}-`))
  const filePath = path.join(directoryPath, 'source.txt')
  await writeFile(filePath, scenario.startsWith('oversize-') ? 'x'.repeat(2048) : '有效的待导入正文')
  const modifiedAt = new Date(Date.now() - 60_000)
  await utimes(filePath, modifiedAt, modifiedAt)
  let owned = true
  const persisted = []
  const connection = {
    async query(sql) {
      if (sql.includes('FROM app_settings')) {
        if (scenario === 'oversize-loss') owned = false
        return [[{ setting_key: 'default_group_id', setting_value: '1' }]]
      }
      if (sql.includes('FROM automation_import_files')) {
        return [scenario.startsWith('reconcile-')
          ? [{ file_key: 'queued-file', file_path: filePath, file_size: 10, modified_at: modifiedAt.toISOString(), message: '{"sessionId":1}' }]
          : []]
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
    async execute(sql, args) {
      if (sql.includes('UPDATE automation_tasks')) return [{ affectedRows: owned ? 1 : 0 }]
      if (sql.includes('SELECT kind FROM automation_tasks')) return [owned ? [{ kind: 'directory_import' }] : []]
      if (sql.includes('SELECT file_key')) return [[]]
      if (sql.includes('SELECT status, error_message FROM import_sessions')) {
        if (scenario.endsWith('-loss')) owned = false
        return [[{ status: scenario.includes('error') ? 'failed' : 'completed' }]]
      }
      if (sql.includes('INSERT INTO automation_import_files')) {
        persisted.push({ filePath: args[1], status: args[4] })
        return [{ affectedRows: 1 }]
      }
      throw new Error(`Unexpected execute: ${sql}`)
    },
  }
  const services = { withConfiguredConn: (handler) => handler(connection) }
  const job = { kind: 'directory_import', workerId: 'directory-lease-test', config: {
    directoryPath, directoryStableSeconds: 1, directoryTargetGroupId: 1, directoryRulesJson: '[]',
  } }
  let failure = null
  let result = null
  try {
    result = await withAutomationHeartbeat(job, (lease) => {
      const commands = {
        async create_import_session() {
          if (scenario === 'enqueue-loss') {
            owned = false
            await lease.check()
          }
          if (scenario === 'import-error-loss') owned = false
          if (scenario.startsWith('import-error')) throw new Error('导入内容无效')
          return { id: 1 }
        },
        async upsert_import_items() {},
        async update_import_session() {},
        async enqueue_import_session() {},
      }
      return executeDirectoryImportTask(job, guardAutomationServices(commands, lease), guardAutomationServices(services, lease), lease)
    }, { ...services, heartbeatMs: 1000 })
  } catch (error) {
    failure = error
  }
  return { result, failure, persisted, sourceExists: await exists(filePath),
    errorCopyExists: await exists(path.join(directoryPath, '.error', 'source.txt')),
    archivedCopyExists: await exists(path.join(directoryPath, '.archive', 'source.txt')) }
}

for (const scenario of ['enqueue-loss', 'reconcile-loss', 'reconcile-error-loss', 'oversize-loss', 'import-error-loss']) {
  test(`directory import preserves the source and records when its lease is lost: ${scenario}`, async () => {
    const observed = await runDirectoryScenario(scenario)
    assert.equal(observed.failure?.code, 'AUTOMATION_LEASE_LOST')
    assert.equal(observed.sourceExists, true, '失租约后源文件必须留在原位置供当前持有者处理')
    assert.equal(observed.errorCopyExists, false)
    assert.equal(observed.archivedCopyExists, false)
    assert.deepEqual(observed.persisted.map((row) => row.status), ['enqueue-loss', 'import-error-loss'].includes(scenario) ? ['running'] : [])
  })
}

test('directory import still queues valid files and quarantines ordinary import errors while the lease is owned', async () => {
  const queued = await runDirectoryScenario('success')
  assert.equal(queued.failure, null)
  assert.equal(queued.result.details.importedCount, 1)
  assert.equal(queued.sourceExists, true)
  assert.deepEqual(queued.persisted.map((row) => row.status), ['running', 'queued'])
  const rejected = await runDirectoryScenario('import-error')
  assert.equal(rejected.failure, null)
  assert.equal(rejected.result.details.failedCount, 1)
  assert.equal(rejected.sourceExists, false)
  assert.equal(rejected.errorCopyExists, true)
  assert.deepEqual(rejected.persisted.map((row) => row.status), ['running', 'error'])
})

for (const scenario of ['oversize-valid', 'reconcile-completed', 'reconcile-error']) {
  test(`directory import still moves files when its lease is owned: ${scenario}`, async () => {
    const observed = await runDirectoryScenario(scenario)
    const completed = scenario === 'reconcile-completed'
    assert.equal(observed.failure, null)
    assert.equal(observed.sourceExists, false)
    assert.equal(observed.errorCopyExists, !completed)
    assert.equal(observed.archivedCopyExists, completed)
    assert.deepEqual(observed.persisted.map((row) => row.status), [completed ? 'success' : 'error'])
  })
}