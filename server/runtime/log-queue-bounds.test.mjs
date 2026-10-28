import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { appendJsonLog } from './access.mjs'

test('required logs fail explicitly at queue capacity and capacity recovers after draining', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-log-bounds-'))
  const target = path.join(directory, 'audit.log')
  try {
    const first = appendJsonLog(target, { id: 1 }, { required: true, maxPendingWrites: 1 })
    await assert.rejects(appendJsonLog(target, { id: 2 }, { required: true, maxPendingWrites: 1 }), { code: 'LOG_WRITE_QUEUE_FULL', statusCode: 503 })
    await first
    await appendJsonLog(target, { id: 3 }, { required: true, maxPendingWrites: 1 })
    assert.deepEqual((await readFile(target, 'utf8')).trim().split('\n').map(JSON.parse), [{ id: 1 }, { id: 3 }])
  } finally {
    await rm(directory, { force: true, recursive: true })
  }
})

test('log admission counts bytes as well as entries without dropping accepted required records', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-log-bytes-'))
  const target = path.join(directory, 'audit.log')
  try {
    const first = appendJsonLog(target, { text: 'a'.repeat(60) }, { required: true, maxPendingBytes: 100 })
    await assert.rejects(appendJsonLog(target, { text: 'b'.repeat(60) }, { required: true, maxPendingBytes: 100 }), { code: 'LOG_WRITE_QUEUE_FULL' })
    await appendJsonLog(target, { text: 'c'.repeat(100) }, { maxPendingBytes: 100 })
    await first
    assert.equal((await readFile(target, 'utf8')).trim(), JSON.stringify({ text: 'a'.repeat(60) }))
  } finally {
    await rm(directory, { force: true, recursive: true })
  }
})