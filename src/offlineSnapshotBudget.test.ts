import { describe, expect, it } from 'vitest'

const fsSpecifier = 'node:fs', vmSpecifier = 'node:vm'
const { readFileSync } = await import(/* @vite-ignore */ fsSpecifier) as { readFileSync: (path: URL, encoding: 'utf8') => string }
const { runInNewContext } = await import(/* @vite-ignore */ vmSpecifier) as { runInNewContext: (source: string, context: Record<string, unknown>) => unknown }
const workerSource = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const databaseSource = readFileSync(new URL('./modules/offlineDatabase.ts', import.meta.url), 'utf8')

type Snapshot = { key: string; savedAt: string; byteSize?: number; payload: { id: number }; data: string }
function worker() {
  const rows = new Map<string, Snapshot>()
  const stores: string[] = []
  function request<T>(value: T) {
    const result = { result: value, onsuccess: null as (() => void) | null }
    queueMicrotask(() => result.onsuccess?.())
    return result
  }
  const database = { close() {}, transaction(name: string) {
    stores.push(name)
    const transaction = { oncomplete: null as (() => void) | null, objectStore: () => ({
      put(record: Snapshot) { rows.set(record.key, record) },
      count: () => request(rows.size),
      delete(key: string) { rows.delete(key) },
      index(field: 'savedAt' | 'byteSize') { return {
        getAllKeys: (since: string) => request([...rows.values()].filter((row) => row.savedAt >= since).map((row) => row.key)),
        openKeyCursor() {
        const sorted = [...rows.values()].filter((r) => r[field] !== undefined).sort((a, b) => String(a[field]).localeCompare(String(b[field])))
        let index = 0
        const cursorRequest = { result: null as unknown, onsuccess: null as (() => void) | null }
        const advance = () => { const row = sorted[index++]; cursorRequest.result = row ? { key: row[field], primaryKey: row.key, continue: () => queueMicrotask(advance) } : null; cursorRequest.onsuccess?.() }
        queueMicrotask(advance)
        return cursorRequest
      } } },
    }) }
    setTimeout(() => transaction.oncomplete?.(), 0)
    return transaction
  } }
  const context = { IDBKeyRange: { lowerBound: (value: string) => value }, self: { location: { href: 'https://example.test/sw.js?snapshotBytes=16384&snapshotTotalBytes=24576' }, registration: { scope: 'https://example.test/' }, addEventListener() {} }, URL, Response, Request, Blob, TextEncoder, TextDecoder, indexedDB: { open: () => request(database) } }
  runInNewContext(workerSource, context)
  const save = async (id: number, data: string, started?: string) => {
    Object.assign(context, { incoming: new Request('https://example.test/api/load_history_result', { method: 'POST', headers: { 'x-offline-scope': 'audit', ...(started ? { 'x-offline-start': started } : {}) }, body: JSON.stringify({ id }) }), response: new Response(JSON.stringify(data)) })
    await runInNewContext('writeApiSnapshot(incoming, "load_history_result", response)', context)
  }
  return { rows, stores, save }
}

describe('离线 API 快照总字节预算', () => {
  it('同一键迟到的旧请求不会覆盖新的响应', async () => {
    const test = worker()
    await test.save(1, '新', '2026-12-01T01:00:00.002Z')
    await test.save(1, '旧', '2026-12-01T01:00:00.001Z')
    expect([...test.rows.values()].map((row) => row.data)).toEqual(['新'])
  })
  it('连续写入只保留总预算内的新快照，不打开业务 queue', async () => {
    const test = worker()
    for (let id = 0; id < 8; id++) await test.save(id, '正文'.repeat(1000))
    expect([...test.rows.values()].reduce((sum, row) => sum + new TextEncoder().encode(JSON.stringify(row)).byteLength, 0)).toBeLessThanOrEqual(24576)
    expect([...test.rows.values()].map((row) => row.payload.id)).toEqual([5, 6, 7])
    expect(new Set(test.stores)).toEqual(new Set(['snapshots']))
  })
  it('更新已有键会重新计量且单条超限不会写入截断内容', async () => {
    const test = worker()
    await test.save(1, '中'.repeat(1000)); await test.save(1, '新'.repeat(2000))
    expect(test.rows.size).toBe(1)
    expect([...test.rows.values()][0].data).toBe('新'.repeat(2000))
    await test.save(2, '中'.repeat(20000))
    expect(test.rows.size).toBe(1)
  })
  it('页面与 SW 淘汰算法、版本一致，升级只清除可重建快照', () => {
    const extract = (source: string) => source.slice(source.indexOf('async function trimOfflineSnapshots('), source.indexOf('\n}', source.indexOf('async function trimOfflineSnapshots(')) + 2)
      .replace(': IDBObjectStore', '').replace('<IDBValidKey, number>', '').replaceAll('<void>', '').replaceAll('MAX_OFFLINE_SNAPSHOT_ENTRIES', 'MAX_OFFLINE_SNAPSHOTS')
    expect(extract(databaseSource)).toBe(extract(workerSource))
    for (const source of [databaseSource, workerSource]) {
      expect(source).toContain('const OFFLINE_DATABASE_VERSION = 6')
      expect(source).toContain("snapshots.createIndex('byteSize', 'byteSize')")
      expect(source).toContain('snapshots.clear()')
      expect(source).not.toContain('queue.clear()')
    }
  })
})