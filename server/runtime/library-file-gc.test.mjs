import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const root = await mkdtemp(path.join(os.tmpdir(), 'shicai-file-gc-'))
process.env.APP_DATA_DIR = root
process.env.LIBRARY_FILE_GC_BATCH_SIZE = '2'
process.env.LIBRARY_FILE_GC_BATCHES_PER_RUN = '1'
process.env.LIBRARY_FILE_GC_RETRY_MS = '250'
const { deferLibraryFileGc, drainLibraryFileGc, startLibraryFileGcRetry } = await import('./library-file-gc.mjs')
const markers = async () => (await readdir(path.join(root, 'tmp/library-file-gc'))).filter((name) => name.endsWith('.json'))
after(() => rm(root, { recursive: true, force: true }))

async function until(condition) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await condition()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('延迟回收重试超时')
}

test('durable bounded GC batches survive a busy lease and automatically retry without another upload', async () => {
  const paths = ['uploads/library-files/first/original.bin', 'uploads/library-files/second/original.bin', 'uploads/library-files/third/original.bin']
  await deferLibraryFileGc(paths)
  await deferLibraryFileGc(paths)
  assert.equal((await markers()).length, 2)
  await drainLibraryFileGc(async () => false)
  assert.equal((await markers()).length, 2)
  let available = false
  let attempts = 0
  const processed = []
  startLibraryFileGcRetry(async (batch) => {
    attempts += 1
    if (!available) return false
    assert.ok(batch.length <= 2)
    processed.push(...batch)
    return true
  })
  await until(() => attempts > 0)
  assert.equal((await markers()).length, 2)
  available = true
  await until(async () => (await markers()).length === 0)
  assert.deepEqual(processed.sort(), paths.sort())
})