import assert from 'node:assert/strict'
import test from 'node:test'
import { decodePageCursor, encodePageCursor, pageCursorSeek } from './page-cursor.mjs'

test('page cursor preserves stable sort values and snapshot totals', () => {
  const encoded = encodePageCursor({ kind: 'materials', sortMode: 'updated_desc', values: [1, 0, '2026-08-09', 42], offset: 120, total: 9000 })
  assert.deepEqual(decodePageCursor(encoded, { kind: 'materials', sortMode: 'updated_desc', valueCount: 4 }), {
    values: [1, 0, '2026-08-09', 42],
    offset: 120,
    total: 9000,
  })
  assert.throws(() => decodePageCursor(encoded, { kind: 'history', sortMode: 'updated_desc', valueCount: 4 }), /不匹配/)
})

test('page cursor seek expands mixed direction lexicographic order', () => {
  const seek = pageCursorSeek([
    { expression: 'pinned', direction: 'desc' },
    { expression: 'weight', direction: 'asc' },
    { expression: 'id', direction: 'desc' },
  ], [1, 2, 9])
  assert.match(seek.sql, /pinned < \?/)
  assert.match(seek.sql, /weight > \?/)
  assert.match(seek.sql, /id < \?/)
  assert.deepEqual(seek.params, [1, 1, 2, 1, 2, 9])
})
