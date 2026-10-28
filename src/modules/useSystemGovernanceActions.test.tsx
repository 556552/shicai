import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { useSystemGovernanceActions } from './useSystemGovernanceActions'
import type { RecycleEntry } from './appSupport'

type Options = Parameters<typeof useSystemGovernanceActions>[0]
function actionsForBatch(failIds: number[] = []) {
  const restore = vi.fn((_type: string, id: number) => {
    if (failIds.includes(id)) return Promise.reject(new Error(`failed ${id}`))
    return Promise.resolve({ message: `restored ${id}`, data: { current: id } })
  })
  const loadRecycleBin = vi.fn(() => Promise.resolve([]))
  const loadOperationJournal = vi.fn(() => Promise.resolve([]))
  const runAction = vi.fn(async (action: () => Promise<void>) => { await action(); return true })
  const applyData = vi.fn()
  const setNotice = vi.fn()
  const options = {
    applyData, runAction, setNotice, statusOk: true, selectedGroupId: 8,
    opsBackend: { restoreRecycleEntry: restore, undoOperation: (id: number) => restore('operation', id), loadRecycleBin, loadOperationJournal },
    setters: { setRecycleBin: vi.fn(), setOperationJournal: vi.fn() },
  } as unknown as Options
  let actions: ReturnType<typeof useSystemGovernanceActions>
  function Harness() { actions = useSystemGovernanceActions(options); return null }
  renderToStaticMarkup(createElement(Harness))
  return { actions: actions!, restore, loadRecycleBin, loadOperationJournal, runAction, applyData, setNotice }
}
const entries = [1, 2, 3].map((targetId) => ({ targetId, targetType: 'material' })) as RecycleEntry[]

describe('batch governance actions', () => {
  it('uses one busy cycle and one refresh while preserving failed selections', async () => {
    const test = actionsForBatch([2])
    expect(await test.actions.restoreRecycleEntry(entries)).toEqual([entries[0], entries[2]])
    expect(test.restore.mock.calls.map((call) => call[1])).toEqual([1, 2, 3])
    expect(test.runAction).toHaveBeenCalledTimes(1)
    expect(test.loadRecycleBin).toHaveBeenCalledTimes(1)
    expect(test.loadOperationJournal).toHaveBeenCalledTimes(1)
    expect(test.applyData).toHaveBeenCalledExactlyOnceWith({ current: 3 })
    expect(test.setNotice).toHaveBeenCalledWith('已完成 2 项，失败 1 项：failed 2')
  })

  it('returns no successful entries when all mutations fail and still refreshes once', async () => {
    const test = actionsForBatch([1, 2, 3])
    expect(await test.actions.restoreRecycleEntry(entries)).toEqual([])
    expect(test.applyData).not.toHaveBeenCalled()
    expect(test.loadRecycleBin).toHaveBeenCalledTimes(1)
    expect(test.setNotice).toHaveBeenCalledWith('已完成 0 项，失败 3 项：failed 1')
  })

  it('keeps single-entry feedback and applies the same batching to undo', async () => {
    const test = actionsForBatch()
    expect(await test.actions.restoreRecycleEntry(entries[0])).toEqual([entries[0]])
    expect(test.setNotice).toHaveBeenCalledWith('restored 1')
    const operations = [{ id: 1 }, { id: 3 }] as Parameters<typeof test.actions.undoOperationEntry>[0]
    expect(await test.actions.undoOperationEntry(operations)).toEqual(operations)
    expect(test.loadRecycleBin).toHaveBeenCalledTimes(2)
  })
})