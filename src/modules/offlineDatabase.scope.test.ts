import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type QueueRecord = { id: string; scope?: string; createdAt: string; payload: { rawText: string } }

// 仅模拟异步 IndexedDB 请求与事务，不访问浏览器或持久化数据。
function fakeQueueDatabase(records: QueueRecord[]) {
  const rows = new Map(records.map((record) => [record.id, record]))
  const reads: string[] = []
  function request<T>(result: T) {
    const event = Object.assign(new EventTarget(), { result: structuredClone(result) })
    queueMicrotask(() => event.dispatchEvent(new Event('success')))
    return event
  }
  const store = {
    count: () => request(rows.size),
    get: (id: string) => { reads.push(`id:${id}`); return request(rows.get(id)) },
    getAll: () => { reads.push('all'); return request([...rows.values()]) },
    getAllKeys: () => { reads.push('keys'); return request([...rows.keys()]) },
    delete: (id: string) => rows.delete(id),
    index: () => ({
      count: (scope?: string) => request([...rows.values()].filter((record) => scope === undefined ? typeof record.scope === 'string' : record.scope === scope).length),
      getAll: (scope: string) => {
        reads.push(`scope:${scope}`)
        return request([...rows.values()].filter((record) => record.scope === scope))
      },
    }),
  }
  const database = {
    transaction: () => {
      const transaction = { objectStore: () => store, oncomplete: null as (() => void) | null }
      setTimeout(() => transaction.oncomplete?.(), 0)
      return transaction
    },
  }
  vi.stubGlobal('indexedDB', { open: () => {
    const opening = { result: database, onsuccess: null as (() => void) | null }
    queueMicrotask(() => opening.onsuccess?.())
    return opening
  } })
  return { reads, rows }
}

const record = (id: string, scope?: string): QueueRecord => ({ id, scope, createdAt: id, payload: { rawText: '正文' } })
beforeEach(() => vi.resetModules())
afterEach(() => vi.unstubAllGlobals())

describe('offline queue scope reads', () => {
  it('reads only active payloads while counting isolated entries', async () => {
    const database = fakeQueueDatabase([record('active', 'current'), ...Array.from({ length: 400 }, (_, index) => record(`old-${index}`, 'old'))])
    const { readOfflineQueueStateRecords } = await import('./offlineDatabase')
    expect(await readOfflineQueueStateRecords('current')).toEqual({ records: [record('active', 'current')], isolatedCount: 400 })
    expect(database.reads).toEqual(['scope:current'])
  })

  it('keeps initial and repeated queue-state reads confined to the active scope', async () => {
    const records = [record('current', 'current'), record('old', 'old')].map((entry) => ({
      ...entry, target: 'material', command: 'add_items', description: '新增素材', payload: { rawText: '正文', groupId: 1 },
    }))
    const database = fakeQueueDatabase(records)
    const { readOfflineEditQueueState } = await import('./offlineEditQueue')
    for (let index = 0; index < 2; index += 1) {
      const state = await readOfflineEditQueueState('current')
      expect(state.entries.map((entry) => entry.id)).toEqual(['current'])
      expect(state.isolatedCount).toBe(1)
    }
    expect(database.reads).toEqual(['scope:current', 'scope:current'])
  })

  it('checks migration using counts and reads only keys for local storage collision protection', async () => {
    const database = fakeQueueDatabase([record('current', 'current'), record('old', 'old')])
    const { readOfflineQueueMigrationRecords } = await import('./offlineDatabase')
    expect(await readOfflineQueueMigrationRecords(false)).toEqual({ records: [], ids: [] })
    expect(database.reads).toEqual([])
    expect(await readOfflineQueueMigrationRecords(true)).toEqual({ records: [], ids: ['current', 'old'] })
    expect(database.reads).toEqual(['keys'])
  })

  it('still loads genuinely unscoped legacy records for quarantine', async () => {
    const records = [record('current', 'current'), record('legacy'), record('empty', '')]
    const database = fakeQueueDatabase(records)
    const { readOfflineQueueMigrationRecords } = await import('./offlineDatabase')
    expect((await readOfflineQueueMigrationRecords(false)).records).toEqual(records)
    expect(database.reads).toEqual(['all'])
  })

  it('deletes selected active records without cloning or deleting isolated payloads', async () => {
    const database = fakeQueueDatabase([record('active', 'current'), record('keep', 'current'), record('old', 'old')])
    const { deleteOfflineQueueRecords } = await import('./offlineDatabase')
    expect(await deleteOfflineQueueRecords(['active', 'old'], 'current')).toEqual([record('keep', 'current')])
    expect(database.rows.has('old')).toBe(true)
    expect(database.reads).toEqual(['id:active', 'id:old', 'scope:current'])
  })
})