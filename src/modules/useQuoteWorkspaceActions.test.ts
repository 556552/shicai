import { describe, expect, it, vi } from 'vitest'
import { useQuoteWorkspaceActions as createQuoteActions } from './useQuoteWorkspaceActions'

type Options = Parameters<typeof createQuoteActions>[0]

function fixture(input = '首次保存') {
  let draft = input
  let completeSave!: (saved: boolean) => void
  const saveResult = new Promise<boolean>((resolve) => { completeSave = resolve })
  const unexpectedBackend = vi.fn(() => Promise.reject(new Error('写入由离线保存边界处理')))
  const runQueueableSave = vi.fn<Options['offlineEdits']['runQueueableSave']>(() => saveResult)
  const setQuoteInput: Options['setters']['setQuoteInput'] = (value) => {
    draft = typeof value === 'function' ? value(draft) : value
  }
  const options: Options = {
    applyData: vi.fn(),
    backend: { addQuotes: unexpectedBackend, createQuoteGroup: unexpectedBackend,
      deleteQuote: unexpectedBackend, deleteQuoteGroup: unexpectedBackend, exportQuoteGroup: unexpectedBackend,
      recordQuoteClick: unexpectedBackend, renameQuoteGroup: unexpectedBackend, updateQuote: unexpectedBackend },
    copyText: vi.fn(() => Promise.resolve(true)),
    exportTextFile: vi.fn(() => Promise.resolve(null)),
    offlineEdits: { enqueue: vi.fn(() => Promise.resolve()), queue: [],
      runMutation: vi.fn(() => Promise.resolve(true)), runQueueableSave },
    openImportPreview: vi.fn(() => Promise.resolve()),
    patchOfflineQuoteItem: vi.fn(),
    requestConfirm: vi.fn(() => Promise.resolve(true)),
    runAction: vi.fn(() => Promise.resolve(true)),
    selectQuoteGroup: vi.fn(),
    setData: vi.fn(),
    setNotice: vi.fn(),
    setters: { setCurrentQuoteId: vi.fn(), setEditingQuoteId: vi.fn(), setEditingQuoteValue: vi.fn(),
      setEditingQuoteWeight: vi.fn(), setNewQuoteGroupName: vi.fn(), setQuoteInput,
      setRenamingQuoteGroupId: vi.fn(), setRenameQuoteGroupValue: vi.fn() },
    state: { browserMode: true, currentQuote: null, currentQuoteId: null,
      editingQuoteValue: '', editingQuoteWeight: 1, newQuoteGroupName: '', quoteInput: input,
      quoteGroups: [], quoteItemsForGroup: [], renameQuoteGroupValue: '', renamingQuoteGroupId: null,
      selectedMaterialGroupId: null, selectedQuoteGroup: null, selectedQuoteGroupId: 7, statusOk: true },
  }
  return { actions: createQuoteActions(options), completeSave, getDraft: () => draft, runQueueableSave,
    updateDraft: setQuoteInput, enqueue: options.offlineEdits.enqueue }
}

describe('quote draft after a pending save', () => {
  it('clears the submitted draft after a successful save if it is unchanged', async () => {
    const { actions, completeSave, getDraft } = fixture()
    const pending = actions.addQuotes()
    expect(getDraft()).toBe('首次保存')
    completeSave(true)
    await pending
    expect(getDraft()).toBe('')
  })

  it('keeps text entered while the previous save is waiting for its response', async () => {
    const { actions, completeSave, getDraft, updateDraft } = fixture()
    const pending = actions.addQuotes()
    updateDraft('保存等待期间继续输入的下一句')
    completeSave(true)
    await pending
    expect(getDraft()).toBe('保存等待期间继续输入的下一句')
  })

  it('keeps an edited draft after an offline queue confirms the submitted content', async () => {
    const { actions, completeSave, enqueue, getDraft, runQueueableSave, updateDraft } = fixture()
    const pending = actions.addQuotes()
    updateDraft('排队期间的新草稿')
    await runQueueableSave.mock.calls[0][1]('offline-request-1')
    expect(enqueue).toHaveBeenCalledWith({ target: 'quote', groupId: 7, rawText: '首次保存',
      autoDeduplicate: true, materialGroupId: null }, 1, [], 'offline-request-1')
    completeSave(true)
    await pending
    expect(getDraft()).toBe('排队期间的新草稿')
  })

  it('preserves the draft when neither online saving nor offline queueing succeeds', async () => {
    const { actions, completeSave, getDraft } = fixture()
    const pending = actions.addQuotes()
    completeSave(false)
    await pending
    expect(getDraft()).toBe('首次保存')
  })
})