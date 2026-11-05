import { describe, expect, it, vi } from 'vitest'
import type { AppSettings } from './appSupport'
import { createMaterialGroupOrderActions, type MaterialGroupOrderSavePatch } from './materialGroupOrderActions'

function fixture(pins: number[] = [], order: number[] = []) {
  const settings = { pinnedMaterialGroupIds: pins, materialGroupOrderIds: order } as AppSettings
  const saveSettingsInOrder = vi.fn<(patch: MaterialGroupOrderSavePatch) => Promise<unknown>>().mockResolvedValue(undefined)
  const setNotice = vi.fn()
  const options = {
    groups: [{ id: 1, categoryId: 10 }, { id: 2, categoryId: 10 }, { id: 3, categoryId: 20 }],
    settings, saveSettingsInOrder, setNotice, statusOk: true,
    runAction: async (action: () => Promise<void>) => {
      try { await action(); return true } catch { return false }
    },
  }
  return { actions: createMaterialGroupOrderActions(() => options), options, saveSettingsInOrder, setNotice }
}

describe('material group order actions', () => {
  it('serializes pinning and shortcut reordering against the last successful save', async () => {
    const context = fixture([1])
    const pin = context.actions.toggle(2)
    const move = context.actions.reorderPinned(1, 2, 'before')
    expect(await pin).toBe(true)
    expect(await move).toBe(true)
    expect(context.saveSettingsInOrder.mock.calls.map(([patch]) => patch)).toEqual([
      { pinnedMaterialGroupIds: [2, 1], materialGroupPinChange: { groupId: 2, pinned: true } },
      { pinnedMaterialGroupIds: [1, 2], materialGroupOrderMove: { sourceId: 1, targetId: 2, position: 'before', globalPinnedOrder: true } },
    ])
    expect(await context.actions.toggle(1)).toBe(true)
    expect(context.saveSettingsInOrder).toHaveBeenLastCalledWith({ pinnedMaterialGroupIds: [2], materialGroupPinChange: { groupId: 1, pinned: false } })
  })

  it('uses both order lists merged by the server for the next queued changes', async () => {
    const context = fixture([], [1, 2, 3])
    context.saveSettingsInOrder.mockResolvedValueOnce({ settings: { pinnedMaterialGroupIds: [3], materialGroupOrderIds: [3, 2, 1] } })
    const first = context.actions.reorder(2, 1, 'before')
    const second = context.actions.reorder(1, 2, 'before')
    const pin = context.actions.toggle(1)
    expect(await Promise.all([first, second, pin])).toEqual([true, true, true])
    expect(context.saveSettingsInOrder.mock.calls.map(([patch]) => patch)).toEqual([
      { materialGroupOrderIds: [2, 1, 3], materialGroupOrderMove: { sourceId: 2, targetId: 1, position: 'before', globalPinnedOrder: false } },
      { materialGroupOrderIds: [3, 1, 2], materialGroupOrderMove: { sourceId: 1, targetId: 2, position: 'before', globalPinnedOrder: false } },
      { pinnedMaterialGroupIds: [1, 3], materialGroupPinChange: { groupId: 1, pinned: true } },
    ])
  })

  it('does not report success or cache failed pin changes and allows the next operation', async () => {
    const context = fixture([1])
    context.saveSettingsInOrder.mockRejectedValueOnce(new Error('保存失败'))
    expect(await context.actions.toggle(2)).toBe(false)
    expect(context.setNotice).not.toHaveBeenCalled()
    expect(await context.actions.toggle(3)).toBe(true)
    expect(context.saveSettingsInOrder).toHaveBeenLastCalledWith({ pinnedMaterialGroupIds: [3, 1], materialGroupPinChange: { groupId: 3, pinned: true } })
  })

  it('reads updated settings and rejects invalid, disconnected or cross-category operations', async () => {
    const context = fixture()
    context.options.settings = { pinnedMaterialGroupIds: [3, 1] } as AppSettings
    expect(await context.actions.reorder(1, 3, 'before')).toBe(false)
    expect(await context.actions.reorderPinned(1, 3, 'before')).toBe(true)
    expect(context.saveSettingsInOrder).toHaveBeenLastCalledWith({
      pinnedMaterialGroupIds: [1, 3], materialGroupOrderMove: { sourceId: 1, targetId: 3, position: 'before', globalPinnedOrder: true },
    })
    expect(await context.actions.toggle(99)).toBe(false)
    context.options.statusOk = false
    expect(await context.actions.toggle(2)).toBe(false)
    expect(context.saveSettingsInOrder).toHaveBeenCalledTimes(1)
  })

  it('retains the eight-pin limit while allowing unpinning', async () => {
    const context = fixture([1, 2, 3, 4, 5, 6, 7, 8])
    context.options.groups = Array.from({ length: 9 }, (_, index) => ({ id: index + 1, categoryId: 10 }))
    expect(await context.actions.toggle(9)).toBe(false)
    expect(context.saveSettingsInOrder).not.toHaveBeenCalled()
    expect(context.setNotice).toHaveBeenCalledWith('最多置顶 8 个素材库，请先取消一个')
    expect(await context.actions.toggle(1)).toBe(true)
  })

  it('cleans deleted and invalid references from both order lists', async () => {
    const context = fixture([1, 2, 99], [3, 99, 2, 1])
    await context.actions.remove(2)
    expect(context.saveSettingsInOrder).toHaveBeenCalledWith({
      pinnedMaterialGroupIds: [1], materialGroupOrderIds: [3, 1], materialGroupOrderRemove: { groupId: 2 },
    })
    context.saveSettingsInOrder.mockClear()
    await context.actions.remove(99)
    expect(context.saveSettingsInOrder).not.toHaveBeenCalled()
  })
})