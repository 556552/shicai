import { describe, expect, it } from 'vitest'
import {
  OfflineEditQueueCapacityError,
  appendOfflineEditQueue,
  isOfflineQueueableError,
  readOfflineEditQueue,
} from './modules/offlineEditQueue'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem(key: string) {
      return values.get(key) ?? null
    },
    setItem(key: string, value: string) {
      values.set(key, value)
    },
  }
}

describe('offline edit queue', () => {
  it('rejects a new entry at capacity without discarding older edits', () => {
    const storage = memoryStorage()
    const payload = { target: 'material' as const, groupId: 1, rawText: '保留内容', autoDeduplicate: true }
    appendOfflineEditQueue(payload, 'request-0001', { maxEntries: 2, storage })
    appendOfflineEditQueue(payload, 'request-0002', { maxEntries: 2, storage })

    expect(() => appendOfflineEditQueue(payload, 'request-0003', { maxEntries: 2, storage }))
      .toThrow(OfflineEditQueueCapacityError)
    expect(readOfflineEditQueue(storage).map((entry) => entry.id)).toEqual(['request-0001', 'request-0002'])
  })

  it('treats a repeated request id as the same queued edit', () => {
    const storage = memoryStorage()
    const payload = { target: 'quote' as const, groupId: 2, rawText: '同一请求', autoDeduplicate: true, materialGroupId: null }
    appendOfflineEditQueue(payload, 'request-0001', { maxEntries: 1, storage })

    const result = appendOfflineEditQueue(payload, 'request-0001', { maxEntries: 1, storage })
    expect(result.queue).toHaveLength(1)
  })

  it('handles non-error runtime values without throwing', () => {
    expect(isOfflineQueueableError('NetworkError')).toBe(true)
    expect(isOfflineQueueableError(Symbol('offline'))).toBe(false)
    expect(isOfflineQueueableError({ message: 'offline' })).toBe(false)
  })
})
