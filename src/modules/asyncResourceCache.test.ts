import { describe, expect, it, vi } from 'vitest'
import dialogSource from '../DocumentImportDialog.tsx?raw'
import { AsyncResourceCache } from './asyncResourceCache'

function deferred<Value>() {
  let resolve!: (value: Value) => void
  let reject!: (error: Error) => void
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

function fixture() {
  const dispose = vi.fn<(resource: { id: number }) => void>()
  const cache = new AsyncResourceCache<string, object, { id: number }>(dispose)
  return { cache, dispose, identity: {} }
}

describe('shared asynchronous resource lifecycle', () => {
  it('shares one in-flight load and reuses its successful result', async () => {
    const { cache, identity, dispose } = fixture()
    const pending = deferred<{ id: number }>()
    const create = vi.fn(() => pending.promise)
    const requests = Array.from({ length: 32 }, () => cache.load('pdf', identity, create))
    await Promise.resolve()
    expect(create).toHaveBeenCalledOnce()
    expect(requests.every((request) => request === requests[0])).toBe(true)
    const resource = { id: 1 }
    pending.resolve(resource)
    expect((await Promise.all(requests)).every((result) => result === resource)).toBe(true)
    await expect(cache.load('pdf', identity, create)).resolves.toBe(resource)
    expect(cache.get('pdf')).toBe(resource)
    expect(create).toHaveBeenCalledOnce()
    cache.clear()
    expect(dispose).toHaveBeenCalledExactlyOnceWith(resource)
  })

  it.each(['delete', 'clear'] as const)('releases a late result after %s instead of resurrecting it', async (operation) => {
    const { cache, identity, dispose } = fixture()
    const pending = deferred<{ id: number }>()
    const request = cache.load('pdf', identity, () => pending.promise)
    await Promise.resolve()
    if (operation === 'clear') cache.clear()
    else cache.delete('pdf')
    const rejected = expect(request).rejects.toMatchObject({ name: 'AbortError' })
    const resource = { id: 1 }
    pending.resolve(resource)
    await rejected
    expect(cache.get('pdf')).toBeUndefined()
    expect(dispose).toHaveBeenCalledExactlyOnceWith(resource)
    cache.clear()
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('does not start a load cleared during the same turn', async () => {
    const { cache, identity, dispose } = fixture()
    const create = vi.fn(() => Promise.resolve({ id: 1 }))
    const request = cache.load('pdf', identity, create)
    cache.clear()
    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    expect(create).not.toHaveBeenCalled()
    expect(dispose).not.toHaveBeenCalled()
  })

  it.each([false, true])('isolates late generations even when file identity is reused: %s', async (sameIdentity) => {
    const { cache, identity, dispose } = fixture()
    const old = deferred<{ id: number }>()
    const first = cache.load('pdf', identity, () => old.promise)
    await Promise.resolve()
    if (sameIdentity) cache.clear()
    const replacement = { id: 2 }
    await expect(cache.load('pdf', sameIdentity ? identity : {}, () => Promise.resolve(replacement))).resolves.toBe(replacement)
    const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' })
    old.resolve({ id: 1 })
    await rejected
    expect(cache.get('pdf')).toBe(replacement)
    expect(dispose).toHaveBeenCalledExactlyOnceWith({ id: 1 })
    cache.clear()
    expect(dispose).toHaveBeenLastCalledWith(replacement)
  })

  it('releases a ready resource when the same key receives a different file', async () => {
    const { cache, identity, dispose } = fixture()
    await cache.load('pdf', identity, () => Promise.resolve({ id: 1 }))
    await cache.load('pdf', {}, () => Promise.resolve({ id: 2 }))
    expect(cache.get('pdf')).toEqual({ id: 2 })
    expect(dispose).toHaveBeenCalledExactlyOnceWith({ id: 1 })
  })

  it('retries failed loads and does not let old failures erase a replacement', async () => {
    const { cache, identity } = fixture()
    const error = new Error('corrupt PDF')
    await expect(cache.load('pdf', identity, () => Promise.reject(error))).rejects.toBe(error)
    const old = deferred<{ id: number }>()
    const first = cache.load('pdf', identity, () => old.promise)
    await Promise.resolve()
    const replacement = { id: 2 }
    await cache.load('pdf', {}, () => Promise.resolve(replacement))
    const rejected = expect(first).rejects.toBe(error)
    old.reject(error)
    await rejected
    expect(cache.get('pdf')).toBe(replacement)
  })

  it('continues releasing all resources when a disposer fails', async () => {
    const dispose = vi.fn((resource: number) => {
      if (resource === 1) throw new Error('synchronous cleanup failure')
      return Promise.reject(new Error('asynchronous cleanup failure'))
    })
    const cache = new AsyncResourceCache<string, number, number>(dispose)
    await cache.load('one', 1, () => Promise.resolve(1))
    await cache.load('two', 2, () => Promise.resolve(2))
    expect(() => cache.clear()).not.toThrow()
    await Promise.resolve()
    expect(dispose).toHaveBeenCalledTimes(2)
    expect(cache.get('one')).toBeUndefined()
    expect(cache.get('two')).toBeUndefined()
  })

  it('routes initial PDF fallback and concurrent previews through the same lifecycle cache', () => {
    expect(dialogSource).toContain('pdf = await ensureMainThreadPdfDocument(sourceId)')
    expect(dialogSource).toContain('pdfDocumentsRef.current.load(sourceId, file, () => loadPdfDocument(file, importPolicy.rangeChunkBytes))')
    expect(dialogSource).toContain('if (pdfFilesRef.current.get(sourceId) !== file) { releasePdfRenderSource(sourceId); return }')
    expect(dialogSource).not.toContain('pdfDocumentsRef.current.set(')
    expect(dialogSource).toContain('pdfFilesRef.current.delete(sourceId); releasePdfRenderSource(sourceId)')
  })
})