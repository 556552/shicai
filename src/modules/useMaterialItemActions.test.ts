import { describe, expect, it, vi } from 'vitest'
import type { MaterialItem } from './appSupport'
import { useMaterialItemActions as createMaterialItemActions } from './useMaterialItemActions'

type Options = Parameters<typeof createMaterialItemActions>[0]

function item(id: number, value = `素材 ${id}`, itemType: MaterialItem['itemType'] = 'text'): MaterialItem {
  return { id, value, itemType, revision: 1, groupId: 1, title: null, enabled: true, weight: 1,
    contentHash: null, assetCount: 0, createdAt: '', updatedAt: '' }
}

function fixture(items: MaterialItem[], results: boolean[] = [], tag = '复习') {
  const unexpectedBackend = vi.fn(() => Promise.reject(new Error('批量标签应使用共享离线写入入口')))
  const runMutation = vi.fn<Options['offlineEdits']['runMutation']>(() => Promise.resolve(results.shift() ?? true))
  const options: Options = {
    applyData: vi.fn(),
    backend: { batchDeleteItems: unexpectedBackend, batchReplaceItems: unexpectedBackend,
      batchUpdateItems: unexpectedBackend, batchUpdateItemWeights: unexpectedBackend,
      clearGroupItems: unexpectedBackend, deleteItem: unexpectedBackend, moveItems: unexpectedBackend,
      moveItemsToNewGroup: unexpectedBackend, updateItem: unexpectedBackend, updateItemMeta: unexpectedBackend },
    offlineEdits: { runMutation },
    patchOfflineMaterialItem: vi.fn(),
    requestConfirm: vi.fn(() => Promise.resolve(true)),
    runAction: vi.fn(() => Promise.resolve(true)),
    setNotice: vi.fn(),
    setUndoableBatchNotice: vi.fn(),
    setters: { setBatchReplaceFind: vi.fn(), setBatchReplaceValue: vi.fn(), setBatchTagValue: vi.fn(),
      setBatchWeightValue: vi.fn(), setEditingItemId: vi.fn(), setMaterialDetailViewer: vi.fn(),
      setMoveNewGroupName: vi.fn(), setPendingBatchDeleteIds: vi.fn(), setPendingClearGroup: vi.fn(),
      setSelectedItemIds: vi.fn() },
    state: { batchReplaceFind: '', batchReplaceValue: '', batchTagValue: tag, batchWeightValue: '',
      browserMode: true, currentItems: items, filteredItems: items, isOnline: true,
      moveNewGroupName: '', moveTargetGroupId: null, pendingBatchDeleteIds: [], pendingClearGroup: null,
      selectedGroup: null, selectedGroupId: 1, selectedItemIds: new Set(items.map((entry) => entry.id)) },
  }
  return { options, runMutation, actions: createMaterialItemActions(options) }
}

describe('batch material tags', () => {
  it('clears inputs only after all text mutations succeed and reports skipped complex items', async () => {
    const { actions, options, runMutation } = fixture([item(1), item(2, '图片', 'image'), item(3)])
    await actions.tagSelectedItems()

    expect(runMutation).toHaveBeenCalledTimes(2)
    expect(runMutation.mock.calls.map(([mutation]) => mutation.payload.id)).toEqual([1, 3])
    expect(options.setters.setSelectedItemIds).toHaveBeenCalledWith(new Set())
    expect(options.setters.setBatchTagValue).toHaveBeenCalledWith('')
    expect(options.setUndoableBatchNotice).toHaveBeenCalledWith('已给 2 条素材打标签，跳过 1 条复杂素材')
  })

  it.each([0, 1])('preserves selection and tag after failure following %i completed mutations', async (completed) => {
    const { actions, options, runMutation } = fixture([item(1), item(2), item(3)],
      [...Array<boolean>(completed).fill(true), false])
    await actions.tagSelectedItems()

    // 保留已完成写入，但停止后续请求；输入与选择留给用户恢复，而不是伪报全部成功。
    expect(runMutation).toHaveBeenCalledTimes(completed + 1)
    expect(options.setters.setSelectedItemIds).not.toHaveBeenCalled()
    expect(options.setters.setBatchTagValue).not.toHaveBeenCalled()
    expect(options.setUndoableBatchNotice).not.toHaveBeenCalled()
    expect(options.setNotice).toHaveBeenCalledOnce()
  })

  it('does not rewrite entries that already contain the same tag', async () => {
    const { actions, options, runMutation } = fixture([item(1, '已标记 #复习'), item(2)])
    await actions.tagSelectedItems()

    expect(runMutation).toHaveBeenCalledOnce()
    expect(runMutation.mock.calls[0][0].payload.id).toBe(2)
    expect(options.setters.setSelectedItemIds).toHaveBeenCalledWith(new Set())
    expect(options.setUndoableBatchNotice).toHaveBeenCalledWith('已给 1 条素材打标签')
  })

  it('keeps selections and asks for a tag before issuing any mutations', async () => {
    const { actions, options, runMutation } = fixture([item(1)], [], ' ')
    await actions.tagSelectedItems()

    expect(runMutation).not.toHaveBeenCalled()
    expect(options.setters.setSelectedItemIds).not.toHaveBeenCalled()
    expect(options.setters.setBatchTagValue).not.toHaveBeenCalled()
    expect(options.setNotice).toHaveBeenCalledWith('请输入标签')
  })

  it.each([',', '，', '、', ';', '；', '/', ' '])('adds each separated tag with one item mutation for %s', async (separator) => {
    const { actions, runMutation } = fixture([item(1, '正文')], [], `学习方法${separator}复习`)
    await actions.tagSelectedItems()
    expect(runMutation).toHaveBeenCalledOnce()
    expect(runMutation.mock.calls[0][0].payload.value).toBe('正文 #复习 #学习方法')
  })

  it('normalizes hash prefixes and case and does not duplicate existing or repeated tags', async () => {
    const { actions, runMutation } = fixture([item(1, '正文 #复习 #old')], [], '学习方法、#复习 #AI,学习方法/ai')
    await actions.tagSelectedItems()
    expect(runMutation).toHaveBeenCalledOnce()
    expect(runMutation.mock.calls[0][0].payload.value).toBe('正文 #复习 #old #学习方法 #ai')
  })

  it.each(['有效,不可@用', '#', `${'a'.repeat(33)};复习`])('rejects an invalid token before any material is changed: %s', async (tags) => {
    const { actions, options, runMutation } = fixture([item(1), item(2)], [], tags)
    await actions.tagSelectedItems()
    expect(runMutation).not.toHaveBeenCalled()
    expect(options.setters.setSelectedItemIds).not.toHaveBeenCalled()
    expect(options.setters.setBatchTagValue).not.toHaveBeenCalled()
    expect(options.setNotice).toHaveBeenCalledWith(expect.stringContaining('标签格式无效'))
  })

})

describe('nonblocking material controls', () => {
  it.each(['  备注正文  ', '   '])('uses the same normalized note in queued, confirmed and offline patches: %s', async (note) => {
    const value = item(1)
    const { actions, options, runMutation } = fixture([value])
    options.backend.updateItemMeta = vi.fn().mockResolvedValue({ message: '已保存', revision: 2 })
    runMutation.mockImplementation(async (mutation, action, optimistic) => {
      expect(mutation.payload.note).toBe(note.trim() || null)
      optimistic()
      await action('request-1')
      return true
    })
    await actions.updateMaterialMeta(value, { note })
    expect(options.backend.updateItemMeta).toHaveBeenCalledWith(1, { note: note.trim() || null }, 1, 'request-1')
    expect(options.patchOfflineMaterialItem).toHaveBeenNthCalledWith(1, 1, { note: note.trim() || null })
    expect(options.patchOfflineMaterialItem).toHaveBeenNthCalledWith(2, 1, { note: note.trim() || null, revision: 2 })
  })

  it.each(['toggle', 'favorite'] as const)('keeps navigation and selection while applying a confirmed %s change', async (kind) => {
    const value = item(1)
    const { actions, options, runMutation } = fixture([value])
    runMutation.mockImplementation(async (_mutation, action) => { await action('request-1'); return true })
    options.backend.updateItem = vi.fn().mockResolvedValue({ message: '已停用', revision: 2 })
    options.backend.updateItemMeta = vi.fn().mockResolvedValue({ message: '已收藏', revision: 2 })
    if (kind === 'toggle') await actions.toggleItem(value)
    else await actions.updateMaterialMeta(value, { favorite: true })
    expect(runMutation.mock.calls[0][3]).toEqual({ blocking: false })
    expect(options.patchOfflineMaterialItem).toHaveBeenCalledWith(1, { ...(kind === 'toggle' ? { enabled: false } : { favorite: true }), revision: 2 })
    expect(options.applyData).not.toHaveBeenCalled()
    expect(options.setters.setSelectedItemIds).not.toHaveBeenCalled()
  })
})