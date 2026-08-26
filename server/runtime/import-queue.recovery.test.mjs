import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('stale import recovery uses the same heartbeat fallback as ops alerts', async () => {
  const source = await readFile(new URL('./import-queue.mjs', import.meta.url), 'utf8')
  assert.match(source, /COALESCE\(heartbeat_at, locked_at, updated_at\) < DATE_SUB\(CURRENT_TIMESTAMP, INTERVAL \? SECOND\)/)
  assert.doesNotMatch(source, /heartbeat_at IS NULL AND locked_at IS NOT NULL AND locked_at </)
})
