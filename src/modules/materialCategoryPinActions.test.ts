import { describe, expect, it, vi } from 'vitest'
import { createMaterialCategoryPinActions } from './materialCategoryPinActions'

function fixture(ids: unknown = [1, 99], statusOk = true) {
  const saveSettingsInOrder = vi.fn<(settings: unknown) => Promise<void>>().mockResolvedValue(undefined)
  const setNotice = vi.fn()
  const actions = createMaterialCategoryPinActions({
    categories: [{ id: 1 }, { id: 2 }], ids, statusOk, saveSettingsInOrder, setNotice,
    runAction: async (action) => {
      try { await action(); return true } catch { return false }
    },
  })
  return { ...actions, saveSettingsInOrder, setNotice }
}

describe('material category pin actions', () => {
  it('persists new pins while pruning deleted references', async () => {
    const context = fixture()
    expect(await context.toggle(2)).toBe(true)
    expect(context.saveSettingsInOrder).toHaveBeenCalledWith({ pinnedMaterialCategoryIds: [1, 2] })
    expect(context.setNotice).toHaveBeenCalledWith('分类已置顶', 'status')
  })

  it('unpins an existing category without touching other pins', async () => {
    const context = fixture([1, 2])
    expect(await context.toggle(1)).toBe(true)
    expect(context.saveSettingsInOrder).toHaveBeenCalledWith({ pinnedMaterialCategoryIds: [2] })
    expect(context.setNotice).toHaveBeenCalledWith('已取消分类置顶', 'status')
  })

  it('does not save unavailable categories or disconnected changes', async () => {
    const missing = fixture()
    expect(await missing.toggle(99)).toBe(false)
    expect(missing.saveSettingsInOrder).not.toHaveBeenCalled()
    const disconnected = fixture([], false)
    expect(await disconnected.toggle(2)).toBe(false)
    expect(disconnected.saveSettingsInOrder).not.toHaveBeenCalled()
  })

  it('returns failure without a success notice when saving fails', async () => {
    const context = fixture([])
    context.saveSettingsInOrder.mockRejectedValueOnce(new Error('保存失败'))
    expect(await context.toggle(2)).toBe(false)
    expect(context.setNotice).not.toHaveBeenCalled()
  })

  it('removes a deleted pin and leaves unpinned deletions untouched', async () => {
    const context = fixture([1, 2])
    await context.remove(1)
    expect(context.saveSettingsInOrder).toHaveBeenCalledWith({ pinnedMaterialCategoryIds: [2] })
    context.saveSettingsInOrder.mockClear()
    await context.remove(3)
    expect(context.saveSettingsInOrder).not.toHaveBeenCalled()
  })
})