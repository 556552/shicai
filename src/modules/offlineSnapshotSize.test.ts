import { describe, expect, it, vi } from 'vitest'
import { offlineSnapshotSize } from './offlineSnapshotSize'

const reference = (record: object) => new TextEncoder().encode(JSON.stringify(record)).byteLength + 32

describe('offline snapshot byte budget', () => {
  it('matches complete UTF-8 JSON including escapes, surrogate boundaries and the exact limit', () => {
    for (const value of ['短', 'a'.repeat(65535) + '🌱', '\ud800', '换\n行\t"\\', '中文🌲', 'x'.repeat(4096)]) {
      const long = value.repeat(Math.ceil(131072 / value.length))
      const record = { data: { items: [{ value: long }, { value }], quoteItems: [{ value: long, clickCount: 1 }] } }
      const bytes = reference(record)
      expect(offlineSnapshotSize(record, bytes)).toBe(bytes)
      expect(offlineSnapshotSize(record, bytes - 1)).toBeGreaterThan(bytes - 1)
      record.data.items[0].value = 'a'.repeat(long.length)
      record.data.quoteItems[0].clickCount += 10
      expect(offlineSnapshotSize(record, Infinity)).toBe(reference(record))
    }
  })

  it('short-circuits over budget and reuses only unchanged long strings', () => {
    const item = { value: '测'.repeat(10000) }
    let reads = 0
    const record = { data: { items: [item, { get value() { reads++; return 'later' } }] } }
    expect(offlineSnapshotSize(record, 1024)).toBeGreaterThan(1024)
    expect(reads).toBe(0)
    const encode = vi.spyOn(TextEncoder.prototype, 'encode')
    try {
      offlineSnapshotSize(record, Infinity)
      encode.mockClear()
      expect(offlineSnapshotSize(record, Infinity)).toBeGreaterThan(30000)
      expect(encode.mock.calls.every(([text]) => (text?.length ?? 0) < 10000)).toBe(true)
    } finally { encode.mockRestore() }
  })
})