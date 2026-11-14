import assert from 'node:assert/strict'
import test from 'node:test'
import { memoryStreaks } from './memory-helpers.mjs'

test('memory streaks follow the database calendar day instead of the process timezone', () => {
  const rows = [{ date: '2026-11-14' }, { date: '2026-11-15' }]
  assert.equal(memoryStreaks(rows, '2026-11-15').currentStreak, 2)
  assert.equal(memoryStreaks(rows, '2026-11-14').currentStreak, 1)
})
