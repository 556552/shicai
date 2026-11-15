import { describe, expect, it } from 'vitest'
import type { AppData, MaterialItem } from './appSupport'
import { confirmedMaterialPatch, mergeMaterialMutationPatch } from './materialMutationPatch'

const item = { id: 1, revision: 3, title: '保留的新标题', favorite: false, note: '旧备注' } as MaterialItem

describe('confirmed material mutations', () => {
  it('merges only the changed fields and confirmed revision from legacy full responses', () => {
    const patch = confirmedMaterialPatch({ message: '已保存', revision: 4,
      data: { activeGroupId: 999, items: [{ ...item, title: '旧快照标题', note: '裁剪后的备注' }] } as AppData,
    }, 1, { note: '  裁剪后的备注  ' })
    expect(patch).toEqual({ note: '裁剪后的备注', revision: 4 })
    expect(mergeMaterialMutationPatch(item, patch)).toEqual({ ...item, note: '裁剪后的备注', revision: 4 })
  })

  it('accepts invalidation receipts without requiring a full page refresh', () => {
    expect(confirmedMaterialPatch({ message: '已收藏', revision: 4 }, 1, { favorite: true })).toEqual({ favorite: true, revision: 4 })
  })

  it('does not overwrite a newer server event with a late response', () => {
    expect(mergeMaterialMutationPatch(item, { favorite: true, revision: 2 })).toBe(item)
    expect(mergeMaterialMutationPatch(item, { favorite: true })).toEqual({ ...item, favorite: true })
  })
})