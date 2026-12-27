import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OfflineEditQueueEntry } from './offlineEditQueue'

const harness = vi.hoisted(() => ({
  cleanups: [] as Array<() => void>,
  scope: 'dataset-a',
  readQueue: vi.fn(),
  readState: vi.fn(),
  claim: vi.fn(),
  dispatch: vi.fn<(command: string, payload: Record<string, unknown>, options?: unknown) => Promise<{ revision: number }>>(),
  remove: vi.fn(),
  advance: vi.fn(),
}))
vi.mock('react', () => ({
  useCallback: (callback: unknown) => callback,
  useMemo: (factory: () => unknown) => factory(),
  useRef: (current: unknown) => ({ current }),
  useState: <T,>(initial: T | (() => T)) => [typeof initial === 'function' ? (initial as () => T)() : initial, vi.fn()],
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect()
    if (cleanup) harness.cleanups.push(cleanup)
  },
}))
vi.mock('./backendHooks', () => ({ dispatchOfflineMutationCommandBackend: harness.dispatch }))
vi.mock('./appSupport', () => ({ errorMessage: (error: unknown) => error instanceof Error ? error.message : String(error) }))
vi.mock('../serverEvents', () => ({ subscribeServerChanges: () => () => undefined }))
vi.mock('./offlineQueueScope', () => ({
  OFFLINE_QUEUE_SCOPE_CHANGED_EVENT: 'offline-scope-changed',
  isOfflineDatasetReplacementCommand: () => false,
  offlineQueueScope: () => harness.scope,
  rotateOfflineQueueDatasetScope: vi.fn(),
}))
vi.mock('./offlineEditQueue', async (importOriginal) => ({
  ...await importOriginal<typeof import('./offlineEditQueue')>(),
  readOfflineEditQueue: harness.readQueue,
  readOfflineEditQueueState: harness.readState,
  claimOfflineEditQueueEntry: harness.claim,
  removeOfflineEditQueueEntry: harness.remove,
  advanceOfflineEntityRevision: harness.advance,
}))
import { useOfflineEditQueue } from './useOfflineEditQueue'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const entry = (id: string): OfflineEditQueueEntry => ({
  id, scope: 'dataset-a', compactKey: null, target: 'material', command: 'update_item',
  payload: { id: 1, value: id }, description: '素材编辑', entityKey: 'material:1', expectedRevision: 2,
  status: 'pending', createdAt: '', updatedAt: '', attemptCount: 0,
  lastAttemptAt: null, errorMessage: null, serverRevision: null,
})
function QueueHarness(isOnline = true) {
  const setIsOnline = vi.fn()
  const setNotice = vi.fn()
  const setBusy = vi.fn()
  const clearUploadProgress = vi.fn()
  const loadDataForGroup = vi.fn().mockResolvedValue(true)
  const queue = useOfflineEditQueue({
    browserMode: true, accessUnlocked: true, datasetReady: true, isOnline,
    selectedGroupId: 1, clearUploadProgress, loadDataForGroup,
    setBusy, setIsOnline, setNotice,
  })
  return { ...queue, setIsOnline, setNotice, setBusy, clearUploadProgress, loadDataForGroup }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  harness.scope = 'dataset-a'
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout, localStorage: { getItem: () => null } }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  harness.readQueue.mockResolvedValue([])
  harness.readState.mockResolvedValue({ entries: [], isolatedCount: 0 })
  harness.dispatch.mockResolvedValue({ revision: 3 })
  harness.remove.mockResolvedValue(undefined)
  harness.advance.mockResolvedValue(undefined)
  harness.claim.mockImplementation((id: string, _scope: string, revision: (entry: OfflineEditQueueEntry) => number) => {
    const value = entry(id)
    return Promise.resolve({ ...value, expectedRevision: revision(value) })
  })
})
afterEach(() => {
  harness.cleanups.splice(0).forEach((cleanup) => cleanup())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('offline queue synchronization admission', () => {
  it('checks the service on reconnect and backs off until a live response arrives', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    const queue = QueueHarness(false)
    queue.loadDataForGroup.mockResolvedValueOnce(false)
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(9_999)
    expect(queue.loadDataForGroup).toHaveBeenCalledExactlyOnceWith(1, false, expect.any(AbortSignal))
    expect(queue.setIsOnline).not.toHaveBeenCalled()
    expect(queue.setNotice).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(queue.setIsOnline).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('admits one sync before IndexedDB finishes and keeps entity revisions in order', async () => {
    const reading = deferred<OfflineEditQueueEntry[]>()
    harness.readQueue.mockReturnValue(reading.promise)
    const queue = QueueHarness()
    const first = queue.sync()
    const second = queue.retryEntries(['second'])
    reading.resolve([entry('first'), entry('second')])
    await Promise.all([first, second])
    expect(harness.readQueue).toHaveBeenCalledTimes(1)
    expect(harness.dispatch.mock.calls.map(([, payload]) => [payload.requestId, payload.expectedRevision])).toEqual([
      ['first', 2], ['second', 3],
    ])
    expect(queue.loadDataForGroup).toHaveBeenCalledTimes(1)
  })

  it('releases admission after an empty queue', async () => {
    const queue = QueueHarness()
    await queue.sync()
    await queue.sync()
    expect(harness.readQueue).toHaveBeenCalledTimes(2)
    expect(harness.dispatch).not.toHaveBeenCalled()
  })

  it('reports an IndexedDB read failure and allows a later retry', async () => {
    harness.readQueue.mockRejectedValueOnce(new Error('读取离线队列失败'))
    const queue = QueueHarness()
    await expect(queue.sync()).resolves.toBeUndefined()
    expect(queue.setNotice).toHaveBeenCalledWith('离线队列同步失败：读取离线队列失败')
    await queue.sync()
    expect(harness.readQueue).toHaveBeenCalledTimes(2)
  })

  it.each(['read', 'claim'])('returns a manual retry %s failure to the conflict dialog and releases admission', async (failure) => {
    const error = new Error('本地离线队列暂时不可读')
    harness.readQueue.mockResolvedValue([entry('first')])
    if (failure === 'read') harness.readQueue.mockRejectedValueOnce(error)
    else harness.claim.mockRejectedValueOnce(error)
    const queue = QueueHarness()
    await expect(queue.retryEntries(['first'])).rejects.toBe(error)
    expect(queue.setNotice).toHaveBeenCalledWith('离线队列同步失败：本地离线队列暂时不可读')
    expect(harness.dispatch).not.toHaveBeenCalled()
    await expect(queue.retryEntries(['first'])).resolves.toBeUndefined()
    expect(harness.dispatch).toHaveBeenCalledOnce()
    expect(harness.remove).toHaveBeenCalledWith('first', 'dataset-a')
  })

  it('does not report a cancelled old-scope retry error to the new dataset', async () => {
    let reject!: (error: Error) => void
    harness.readQueue.mockReturnValue(new Promise((_, fail) => { reject = fail }))
    const queue = QueueHarness()
    const pending = queue.retryEntries(['first'])
    harness.scope = 'dataset-b'
    window.dispatchEvent(new Event('offline-scope-changed'))
    reject(new Error('旧队列读取失败'))
    await expect(pending).resolves.toBeUndefined()
    expect(queue.setNotice).not.toHaveBeenCalled()
    expect(harness.dispatch).not.toHaveBeenCalled()
  })

  it('does not dispatch entries when the dataset changes during the read', async () => {
    const reading = deferred<OfflineEditQueueEntry[]>()
    harness.readQueue.mockReturnValue(reading.promise)
    const queue = QueueHarness()
    const pending = queue.sync()
    harness.scope = 'dataset-b'
    window.dispatchEvent(new Event('offline-scope-changed'))
    reading.resolve([entry('first')])
    await pending
    expect(harness.dispatch).not.toHaveBeenCalled()
    expect(queue.loadDataForGroup).not.toHaveBeenCalled()
    expect(queue.setNotice).not.toHaveBeenCalled()
  })
})

describe('local mutation feedback', () => {
  it('keeps unrelated UI usable while preventing a duplicate entity mutation', async () => {
    const result = deferred<void>()
    const queue = QueueHarness()
    const mutation = { ...entry('online'), payload: { id: 1 } }
    const action = vi.fn(() => result.promise)
    const first = queue.runMutation(mutation, action, vi.fn(), { blocking: false })
    expect(action).toHaveBeenCalledOnce()
    expect(queue.setBusy).not.toHaveBeenCalled()
    expect(await queue.runMutation(mutation, action, vi.fn(), { blocking: false })).toBe(false)
    result.resolve()
    expect(await first).toBe(true)
    expect(queue.clearUploadProgress).not.toHaveBeenCalled()
  })

  it('preserves the blocking default and releases it after a failed write', async () => {
    const queue = QueueHarness()
    expect(await queue.runMutation(entry('online'), () => Promise.reject(new Error('版本冲突')), vi.fn())).toBe(false)
    expect(queue.setBusy.mock.calls).toEqual([[true], [false]])
    expect(queue.setNotice).toHaveBeenCalledWith('版本冲突')
  })

  it('does not report an old dataset failure in the newly selected dataset', async () => {
    const queue = QueueHarness()
    let fail!: (error: Error) => void
    const first = queue.runMutation(entry('online'), () => new Promise<void>((_, reject) => { fail = reject }), vi.fn(), { blocking: false })
    harness.scope = 'dataset-b'
    fail(new Error('旧数据集错误'))
    expect(await first).toBe(false)
    expect(queue.setNotice).not.toHaveBeenCalled()
  })
})