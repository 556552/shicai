import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MaterialItem, MutationResult } from './appSupport'
import { saveMaterialText, type MaterialTextWriteAttempt } from './materialTextWriter'

const scope = vi.hoisted(() => ({ current: 'writer-dataset-a' }))
vi.mock('./offlineQueueScope', () => ({ offlineQueueScope: () => scope.current }))

type WriteCall = { groupId: number; rawText: string; autoDeduplicate: boolean; requestId: string | undefined }
const receipt = (ids = [11], values = ['1']): MutationResult => ({ message: 'fixture', insertedIds: ids, insertedValues: values, data: {} as never })

function harness(autoDeduplicate = false) {
  let sequence = 0
  const calls: WriteCall[] = []
  const runIds: string[] = []
  const enqueued: Array<{ payload: unknown; requestId?: string }> = []
  const mode = { offline: false, failQueue: false }
  const behavior: { write: (call: WriteCall) => Promise<MutationResult> } = { write: () => Promise.resolve(receipt()) }
  const options = {
    autoDeduplicate,
    attempt: { current: null as MaterialTextWriteAttempt | null },
    library: { currentItems: [] as MaterialItem[], itemInventoryComplete: true },
    backend: { addItems: async (groupId: number, rawText: string, deduplicate: boolean, requestId?: string) => {
      const call = { groupId, rawText, autoDeduplicate: deduplicate, requestId }
      calls.push(call)
      return behavior.write(call)
    } },
    offline: {
      enqueue: (payload: unknown, _count: number, _duplicates: string[], requestId?: string) => {
        if (mode.failQueue) return Promise.reject(new Error('本机暂存失败'))
        enqueued.push({ payload, requestId })
        return Promise.resolve()
      },
      // 只控制网络/暂存边界，真实回执、去重决定和 attempt 由实际 writer 负责。
      runQueueableSave: async (action: (requestId?: string) => Promise<void>, fallback: (requestId?: string) => Promise<void> | void, requestId?: string) => {
        const id = requestId ?? `writer-test-request-${++sequence}`
        runIds.push(id)
        try { if (mode.offline) await fallback(id); else await action(id); return true }
        catch { return false }
      },
    },
    onSaved: vi.fn(),
    onNotice: vi.fn(),
  }
  return { options, calls, runIds, enqueued, mode, behavior }
}

afterEach(() => { scope.current = 'writer-dataset-a' })

describe('material text write stability', () => {
  it.each(['onSaved', 'onNotice'] as const)('keeps a committed save acknowledged when %s throws', async (callback) => {
    const test = harness()
    test.options[callback].mockImplementation(() => { throw new Error('界面回调失败') })
    const result = await saveMaterialText(['1'], 4, test.options)
    expect(result).toMatchObject({ status: 'saved', savedCount: 1, skippedCount: 0 })
    expect(test.calls).toHaveLength(1)
    expect(test.options.attempt.current).toBeNull()
  })

  it('retries an already committed non-deduplicated batch with its original request instead of inserting twice', async () => {
    const test = harness(false)
    const committed = new Map<string, MutationResult>()
    let insertedBatches = 0
    let loseFirstResponse = true
    test.behavior.write = (call) => {
      const id = call.requestId ?? `untracked-${insertedBatches}`
      if (!committed.has(id)) { insertedBatches += 1; committed.set(id, receipt([20 + insertedBatches], ['1'])) }
      if (loseFirstResponse) { loseFirstResponse = false; throw new Error('HTTP 500 after commit') }
      return Promise.resolve(committed.get(id)!)
    }
    expect(await saveMaterialText(['1'], 4, test.options)).toMatchObject({ status: 'failed' })
    expect(await saveMaterialText(['1'], 4, test.options)).toMatchObject({ status: 'saved', savedCount: 1 })
    expect(test.calls[0].requestId).toBeTruthy()
    expect(test.calls[1]).toEqual(test.calls[0])
    expect(insertedBatches).toBe(1)
    expect(test.options.attempt.current).toBeNull()
  })

  it('replays the original receipt even when refreshed inventory would now locally deduplicate the failed batch', async () => {
    const test = harness(true)
    let failedResponse = true
    test.behavior.write = () => {
      if (failedResponse) { failedResponse = false; throw new Error('HTTP 500 after commit') }
      return Promise.resolve(receipt([31], ['1']))
    }
    expect(await saveMaterialText(['1', '1'], 4, test.options)).toMatchObject({ status: 'failed' })
    test.options.library.currentItems = [{ id: 31, groupId: 4, value: '1' }] as MaterialItem[]
    const replay = await saveMaterialText(['1', '1'], 4, test.options)
    expect(replay).toMatchObject({ status: 'saved', savedCount: 1, skippedCount: 1 })
    expect(test.calls).toHaveLength(2)
    expect(test.calls[1]).toEqual(test.calls[0])
    expect(test.options.onSaved.mock.calls.at(-1)?.[1]).toMatchObject({ groupId: 4, itemIds: [31], values: ['1'] })
    expect(test.options.attempt.current).toBeNull()
  })

  it('refuses malformed receipts instead of consuming the batch as empty or saved', async () => {
    for (const invalid of [
      { message: 'missing IDs', insertedValues: ['1'], data: {} },
      receipt([41, 41], ['1', '2']),
      receipt([41, 42, 43], ['1', '2', '3']),
    ]) {
      const test = harness(false)
      test.behavior.write = () => Promise.resolve(invalid as MutationResult)
      expect(await saveMaterialText(['1', '2'], 4, test.options)).toMatchObject({ status: 'failed' })
      expect(test.options.onSaved).not.toHaveBeenCalled()
      expect(test.options.attempt.current).not.toBeNull()
      test.behavior.write = () => Promise.resolve(receipt([41, 42], ['1', '2']))
      expect(await saveMaterialText(['1', '2'], 4, test.options)).toMatchObject({ status: 'saved', savedCount: 2 })
      expect(test.calls[1]).toEqual(test.calls[0])
      expect(test.options.attempt.current).toBeNull()
    }
  })

  it('retries failed local queue persistence with the same request and clears only after durable queueing', async () => {
    const test = harness(true)
    test.mode.offline = true
    test.mode.failQueue = true
    expect(await saveMaterialText(['1'], 4, test.options)).toMatchObject({ status: 'failed' })
    expect(test.options.attempt.current).not.toBeNull()
    const originalAttempt = test.options.attempt.current
    test.mode.failQueue = false
    expect(await saveMaterialText(['1'], 4, test.options)).toMatchObject({ status: 'queued', savedCount: 0 })
    expect(test.calls).toHaveLength(0)
    expect(test.enqueued).toHaveLength(1)
    expect(test.enqueued[0].requestId).toBeTruthy()
    expect(test.runIds).toHaveLength(2)
    expect(test.runIds[1]).toBe(test.runIds[0])
    expect(test.enqueued[0].requestId).toBe(test.runIds[0])
    expect(test.enqueued[0].payload).toMatchObject({ target: 'material', groupId: 4, rawText: '1', autoDeduplicate: true })
    expect(originalAttempt).not.toBeNull()
    expect(test.options.attempt.current).toBeNull()
  })

  it('starts a distinct request when input, group, deduplication policy or dataset identity changes', async () => {
    for (const changed of ['input', 'group', 'policy', 'scope']) {
      const test = harness(false)
      test.behavior.write = () => Promise.reject(new Error('未收到有效回执'))
      await saveMaterialText(['1'], 4, test.options)
      if (changed === 'policy') test.options.autoDeduplicate = true
      if (changed === 'scope') scope.current = 'writer-dataset-b'
      test.behavior.write = (call) => Promise.resolve(receipt([51], call.rawText.split('\n')))
      expect(await saveMaterialText(changed === 'input' ? ['2'] : ['1'], changed === 'group' ? 5 : 4, test.options)).toMatchObject({ status: 'saved' })
      expect(test.calls[1].requestId).not.toBe(test.calls[0].requestId)
      expect(test.options.attempt.current).toBeNull()
      scope.current = 'writer-dataset-a'
    }
    const localDuplicate = harness(true)
    localDuplicate.behavior.write = () => Promise.reject(new Error('原请求失败'))
    await saveMaterialText(['1'], 4, localDuplicate.options)
    localDuplicate.options.library.currentItems = [{ id: 61, groupId: 4, value: '2' }] as MaterialItem[]
    expect(await saveMaterialText(['2'], 4, localDuplicate.options)).toMatchObject({ status: 'empty', savedCount: 0, skippedCount: 1 })
    expect(localDuplicate.calls).toHaveLength(1)
    expect(localDuplicate.options.attempt.current).toBeNull()
  })
})