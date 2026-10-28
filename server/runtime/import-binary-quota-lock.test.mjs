import assert from 'node:assert/strict'
import test from 'node:test'

process.env.IMPORT_LIBRARY_QUOTA_BYTES = '1024'
const { withImportQuotaLock } = await import('./import-binary.mjs')

test('quota operations wait for prior stage and lock releases after failure', async () => {
  const events = []
  let finish
  const gate = new Promise((resolve) => { finish = resolve })
  const first = withImportQuotaLock(async () => { events.push('start'); await gate; events.push('end'); throw new Error('failed') })
  const second = withImportQuotaLock(async () => { events.push('next'); return 7 })
  await Promise.resolve()
  assert.deepEqual(events, ['start'])
  finish()
  await assert.rejects(first, /failed/)
  assert.equal(await second, 7)
  assert.deepEqual(events, ['start', 'end', 'next'])
})