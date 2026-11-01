import assert from 'node:assert/strict'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { parseJsonBuffer } from './json-parse.mjs'
import { createBackupZip, inspectBackupZip, inspectBackupZipFile, restoreBackupZip, restoreBackupZipFile } from './backup-zip.mjs'

test('all ZIP manifest entry points parse large payloads off-thread without detaching the archive', async (t) => {
  const backup = { version: 1, groups: [], text: '中文😀'.repeat(200000) }
  const { buffer } = await createBackupZip({}, { includeMedia: false, createBackupData: async () => backup })
  const hash = () => createHash('sha256').update(buffer).digest('hex')
  const originalHash = hash()
  const directory = await mkdtemp(path.join(os.tmpdir(), 'manifest-perf-'))
  const file = path.join(directory, 'backup.zip')
  let parses = 0
  const original = Worker.prototype.postMessage
  t.mock.method(Worker.prototype, 'postMessage', function (message, transfers) {
    if (message.payload?.chunks) parses++
    return original.call(this, message, transfers)
  })
  const options = { restoreBackupData: async (_conn, actual) => { assert.deepEqual(actual, backup); return 7 } }
  try {
    await writeFile(file, buffer)
    assert.deepEqual((await inspectBackupZip(buffer)).backup, backup)
    assert.deepEqual((await inspectBackupZipFile(file)).backup, backup)
    assert.equal((await restoreBackupZip({}, buffer, options)).defaultGroupId, 7)
    assert.equal((await restoreBackupZipFile({}, file, options)).defaultGroupId, 7)
    assert.equal(hash(), originalHash)
    assert.equal(parses, 4)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('buffer parsing preserves ZIP lenient UTF-8, strict HTTP validation and cancellation', async () => {
  const invalidUtf8 = Buffer.from([123, 34, 120, 34, 58, 34, 255, 34, 125])
  assert.deepEqual(await parseJsonBuffer(invalidUtf8, { fatal: false }), JSON.parse(invalidUtf8.toString('utf8')))
  await assert.rejects(parseJsonBuffer(invalidUtf8))
  await assert.rejects(parseJsonBuffer(Buffer.alloc(0)), SyntaxError)
  await assert.rejects(parseJsonBuffer(Buffer.from('\ufeff{}')), SyntaxError)
  await assert.rejects(parseJsonBuffer(Buffer.from('\ufeff{"text":"' + 'x'.repeat(1100000) + '"}')))
  const buffer = Buffer.from(JSON.stringify({ value: '中'.repeat(400000) }))
  const original = Buffer.from(buffer)
  const controller = new AbortController()
  const pending = parseJsonBuffer(buffer, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.deepEqual(buffer, original)
})