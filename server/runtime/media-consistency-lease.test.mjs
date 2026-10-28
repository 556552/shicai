import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'

test('media consistency releases database leases before filesystem traversal and hashing', async () => {
  const source = await readFile(new URL('./ops.mjs', import.meta.url), 'utf8')
  const start = source.indexOf('async function runMediaConsistencyCheck(')
  const end = source.indexOf('\nasync function ', start + 1)
  let leases = 0
  let diskCalls = 0
  let saved
  const content = Buffer.from('media')
  const context = {
    dataDir: '/virtual', materialUploadDir: '/virtual/materials', backgroundUploadDir: '/virtual/backgrounds', path, createHash,
    scanDiskFiles: async (directory) => {
      assert.equal(leases, 0)
      diskCalls += 1
      return directory.endsWith('materials') ? [{ path: 'materials/a', sizeBytes: content.length }] : []
    },
    readFile: async () => { assert.equal(leases, 0); diskCalls += 1; return content },
  }
  const run = new Function(...Object.keys(context), `return (${source.slice(start, end).trim()})`)(...Object.values(context))
  const withConnection = async (handler) => {
    leases += 1
    try {
      return await handler({
        query: async () => [[{ file_path: 'materials/a', file_size: content.length, content_hash: createHash('sha256').update(content).digest('hex'), reference_count: 2 }]],
        execute: async (_sql, params) => { saved = JSON.parse(params.at(-1)); return [{ affectedRows: 1 }] },
      })
    } finally { leases -= 1 }
  }
  const report = await run(withConnection, withConnection)
  assert.equal(report.status, 'ok')
  assert.equal(report.referencedFileCount, 1)
  assert.equal(report.checkedFileCount, 1)
  assert.equal(diskCalls, 3)
  assert.deepEqual(saved, report)
  assert.equal(leases, 0)
})