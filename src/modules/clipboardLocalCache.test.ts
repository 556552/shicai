import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyClipboardState } from './clipboardState'

type RequestStub<T> = { result: T; error: Error | null; onsuccess?: () => void; onerror?: () => void }
type OpenStub = RequestStub<IDBDatabase> & { onblocked?: () => void; onupgradeneeded?: () => void; transaction?: { abort: () => void } }

function indexedDBFixture(seed: unknown) {
  const stored = new Map<string, unknown>([['scope', seed]])
  const opens: OpenStub[] = []
  const handles: Array<{ close: ReturnType<typeof vi.fn>; onversionchange?: () => void }> = []
  const transactions: Array<{ mode: IDBTransactionMode; abort: ReturnType<typeof vi.fn>; complete: () => void }> = []
  const open = vi.fn(() => {
    const handle = { close: vi.fn(), onversionchange: undefined as (() => void) | undefined,
      createObjectStore: vi.fn(), transaction: (_store: string, mode: IDBTransactionMode) => {
        let aborted = false
        let key = ''
        let pending: unknown
        const request: RequestStub<unknown> = { result: undefined, error: null }
        const transaction = { error: null, oncomplete: undefined as (() => void) | undefined, onerror: undefined as (() => void) | undefined, onabort: undefined as (() => void) | undefined,
          abort: vi.fn(() => { aborted = true; transaction.onabort?.() }),
          objectStore: () => ({ get: (input: string) => { key = input; return request }, put: (value: unknown, input: string) => { key = input; pending = value; return request } }),
        }
        transactions.push({ mode, abort: transaction.abort, complete: () => {
          if (aborted) return
          request.result = mode === 'readwrite' ? key : stored.get(key)
          request.onsuccess?.()
          if (mode === 'readwrite') stored.set(key, pending)
          transaction.oncomplete?.()
        } })
        return transaction
      },
    }
    handles.push(handle)
    const request: OpenStub = { result: handle as unknown as IDBDatabase, error: null }
    opens.push(request)
    return request
  })
  vi.stubGlobal('indexedDB', { open })
  return { stored, opens, handles, transactions, open, resolveOpen: (index = 0) => opens[index].onsuccess?.() }
}

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); vi.stubEnv('VITE_CLIPBOARD_READ_TIMEOUT_MS', '1000') })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('剪贴板本机缓存等待边界', () => {
  it('未开放存储时立即报错并清理等待预算', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const { readRawClipboardCache } = await import('./clipboardLocalCache')
    await expect(readRawClipboardCache('scope')).rejects.toThrow('未开放本机存储')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('打开挂起后可重试，迟到旧句柄关闭且不能替换成功的新连接', async () => {
    const fixture = indexedDBFixture({ original: '旧草稿' })
    const { readRawClipboardCache } = await import('./clipboardLocalCache')
    const first = readRawClipboardCache('scope')
    const failure = expect(first).rejects.toThrow('打开剪贴板缓存超时')
    await vi.advanceTimersByTimeAsync(1000); await failure
    const second = readRawClipboardCache('scope')
    expect(fixture.open).toHaveBeenCalledTimes(2)
    fixture.resolveOpen(1); await vi.advanceTimersByTimeAsync(0)
    fixture.resolveOpen(0)
    expect(fixture.handles[0].close).toHaveBeenCalledOnce()
    expect(fixture.handles[1].close).not.toHaveBeenCalled()
    fixture.transactions[0].complete()
    await expect(second).resolves.toEqual({ original: '旧草稿' })
    const third = readRawClipboardCache('scope')
    await vi.advanceTimersByTimeAsync(0); fixture.transactions[1].complete()
    await expect(third).resolves.toEqual({ original: '旧草稿' })
    expect(fixture.open).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('打开被其他页面阻塞后保留数据，迟到成功关闭并允许新请求', async () => {
    const fixture = indexedDBFixture('旧正文')
    const { readRawClipboardCache } = await import('./clipboardLocalCache')
    const first = readRawClipboardCache('scope')
    const failure = expect(first).rejects.toThrow('其他页面阻塞')
    fixture.opens[0].onblocked?.(); await failure
    fixture.resolveOpen()
    expect(fixture.handles[0].close).toHaveBeenCalledOnce()
    const second = readRawClipboardCache('scope')
    fixture.resolveOpen(1); await vi.advanceTimersByTimeAsync(0)
    fixture.transactions[0].complete()
    await expect(second).resolves.toBe('旧正文')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('迟到升级会取消事务，不创建或清空原存储', async () => {
    const fixture = indexedDBFixture('旧正文')
    const { readRawClipboardCache } = await import('./clipboardLocalCache')
    const failure = expect(readRawClipboardCache('scope')).rejects.toThrow('超时')
    await vi.advanceTimersByTimeAsync(1000); await failure
    const abort = vi.fn()
    fixture.opens[0].transaction = { abort }
    fixture.opens[0].onupgradeneeded?.()
    expect(abort).toHaveBeenCalledOnce()
    expect(fixture.stored.get('scope')).toBe('旧正文')
  })

  it('读取挂起会取消事务，重试仍能完整读出原草稿', async () => {
    const fixture = indexedDBFixture('完整旧正文')
    const { readRawClipboardCache } = await import('./clipboardLocalCache')
    const first = readRawClipboardCache('scope')
    const failure = expect(first).rejects.toThrow('读取剪贴板缓存超时')
    fixture.resolveOpen(); await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1000); await failure
    expect(fixture.transactions[0].abort).toHaveBeenCalledOnce()
    const second = readRawClipboardCache('scope')
    await vi.advanceTimersByTimeAsync(0); fixture.transactions[1].complete()
    await expect(second).resolves.toBe('完整旧正文')
    expect(fixture.open).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('写入挂起会取消未提交事务，旧草稿保留且后续重试正常提交', async () => {
    const old = { revision: 1, scope: 'workspace', dirty: true, state: emptyClipboardState() }
    const next = { ...old, revision: 2 }
    const fixture = indexedDBFixture(old)
    const { readClipboardCache, writeClipboardCache } = await import('./clipboardLocalCache')
    const first = writeClipboardCache('scope', next)
    const failure = expect(first).rejects.toThrow('保存剪贴板缓存超时')
    fixture.resolveOpen(); await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1000); await failure
    fixture.transactions[0].complete()
    expect(fixture.transactions[0].abort).toHaveBeenCalledOnce()
    expect(fixture.stored.get('scope')).toEqual(old)
    const second = writeClipboardCache('scope', next)
    await vi.advanceTimersByTimeAsync(0); fixture.transactions[1].complete()
    await second
    const recovered = readClipboardCache('scope')
    await vi.advanceTimersByTimeAsync(0); fixture.transactions[2].complete()
    await expect(recovered).resolves.toMatchObject({ revision: 2, state: next.state })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('损坏缓存只报告验证失败，原始数据仍可导出', async () => {
    const fixture = indexedDBFixture({ revision: 1, scope: 'workspace', dirty: true, state: { broken: '旧内容仍保留' } })
    const { readClipboardCache, readRawClipboardCache } = await import('./clipboardLocalCache')
    const first = readClipboardCache('scope')
    const failure = expect(first).rejects.toThrow('格式损坏')
    fixture.resolveOpen(); await vi.advanceTimersByTimeAsync(0); fixture.transactions[0].complete(); await failure
    const raw = readRawClipboardCache('scope')
    await vi.advanceTimersByTimeAsync(0); fixture.transactions[1].complete()
    await expect(raw).resolves.toEqual({ revision: 1, scope: 'workspace', dirty: true, state: { broken: '旧内容仍保留' } })
    expect(fixture.transactions.every((transaction) => transaction.mode === 'readonly')).toBe(true)
  })

  it('版本变化关闭旧句柄，后续读取重新打开而不删除已有草稿', async () => {
    const fixture = indexedDBFixture('原始草稿')
    const { readRawClipboardCache } = await import('./clipboardLocalCache')
    const first = readRawClipboardCache('scope')
    fixture.resolveOpen(); await vi.advanceTimersByTimeAsync(0); fixture.transactions[0].complete(); await first
    fixture.handles[0].onversionchange?.()
    expect(fixture.handles[0].close).toHaveBeenCalledOnce()
    const second = readRawClipboardCache('scope')
    fixture.resolveOpen(1); await vi.advanceTimersByTimeAsync(0); fixture.transactions[1].complete()
    await expect(second).resolves.toBe('原始草稿')
    expect(fixture.open).toHaveBeenCalledTimes(2)
  })
})