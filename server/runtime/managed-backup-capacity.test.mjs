import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { Worker } from 'node:worker_threads'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const directory = await mkdtemp(path.join(os.tmpdir(), 'managed-backup-capacity-'))
process.env.APP_DATA_DIR = directory
const { createBackupZip } = await import('./backup-zip.mjs')
const { createManagedBackup, verifyManagedBackup } = await import('./managed-backups.mjs')
const { automationBackupDir } = await import('./config.mjs')
after(() => rm(directory, { recursive: true, force: true }))

test('temporary parser saturation preserves completed ZIPs and their previous verification', async (t) => {
  await mkdir(automationBackupDir, { recursive: true })
  const { buffer } = await createBackupZip({}, { createBackupData: async () => ({ version: 1, groups: [], text: 'x'.repeat(1100000) }) })
  const name = 'random-token-automation-existing.zip'
  const target = path.join(automationBackupDir, name)
  const metadata = { verification: { status: 'valid', checkedAt: '2026-01-01T00:00:00Z', checksum: 'previous' } }
  await writeFile(target, buffer)
  await writeFile(`${target}.meta.json`, JSON.stringify(metadata))
  const original = Worker.prototype.postMessage
  t.mock.method(Worker.prototype, 'postMessage', function (message, transfers) {
    if (message.payload?.chunks) throw new Error('JSON 解析队列已满，请稍后重试')
    return original.call(this, message, transfers)
  })
  await assert.rejects(verifyManagedBackup(name), { statusCode: 503 })
  assert.deepEqual(JSON.parse(await readFile(`${target}.meta.json`, 'utf8')), metadata)
  assert.deepEqual(await readFile(target), buffer)
  let statusWritten = false
  await assert.rejects(createManagedBackup({
    withConfiguredConn: () => { throw new Error('fixture does not need database') },
    createBackupZipFile: async (_connection, file) => { await writeFile(file, buffer); return { checksum: 'new-checksum', sizeBytes: buffer.length } },
    writeBackupStatus: async () => { statusWritten = true },
  }, { backupRetentionCount: 1 }), { statusCode: 503 })
  const files = await readdir(automationBackupDir)
  assert.equal(files.filter((file) => file.endsWith('.zip')).length, 2, 'a completed ZIP remains available for later verification')
  assert.equal(files.some((file) => file.endsWith('.tmp')), false)
  assert.equal(statusWritten, false, 'an unverified backup must not be reported successful')
  t.mock.restoreAll()
  assert.equal((await verifyManagedBackup(name)).verification.status, 'valid')
  await writeFile(target, Buffer.from('broken archive'))
  assert.equal((await verifyManagedBackup(name)).verification.status, 'invalid', 'actual corruption still updates the verification status')
})