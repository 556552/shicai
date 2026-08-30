import { describe, expect, it } from 'vitest'
import {
  PINNED_MATERIAL_GROUP_LIMIT,
  normalizePinnedMaterialGroupIds,
  prunePinnedMaterialGroupIds,
  resolvePinnedMaterialGroups,
  togglePinnedMaterialGroupId,
} from './materialGroupPinPreference'

const groups = [
  { id: 3, name: '梁文锋', itemCount: 2 },
  { id: 5, name: '算法', itemCount: 12 },
  { id: 9, name: '工作', itemCount: 4 },
]

describe('material group pin preference', () => {
  it('normalizes ids by keeping first-seen order and dropping invalid values', () => {
    expect(normalizePinnedMaterialGroupIds(null)).toEqual([])
    expect(normalizePinnedMaterialGroupIds({ ids: [3] })).toEqual([])
    expect(normalizePinnedMaterialGroupIds('not-json')).toEqual([])
    expect(normalizePinnedMaterialGroupIds(['3', 3, -1, 0, 5.8, 9, 9])).toEqual([3, 5, 9])
    expect(normalizePinnedMaterialGroupIds('[9,5,3]')).toEqual([9, 5, 3])
    expect(normalizePinnedMaterialGroupIds(Array.from({ length: 12 }, (_, index) => index + 1))).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8],
    )
    expect(PINNED_MATERIAL_GROUP_LIMIT).toBe(8)
  })

  it('toggles a group to the front and refuses a ninth pin', () => {
    expect(togglePinnedMaterialGroupId([5, 9], 3)).toEqual({ ok: true, ids: [3, 5, 9], pinned: true })
    expect(togglePinnedMaterialGroupId([3, 5, 9], 5)).toEqual({ ok: true, ids: [3, 9], pinned: false })
    expect(togglePinnedMaterialGroupId([5], 0)).toEqual({ ok: false, reason: 'invalid', ids: [5] })
    const full = [1, 2, 3, 4, 5, 6, 7, 8]
    expect(togglePinnedMaterialGroupId(full, 9)).toEqual({ ok: false, reason: 'limit', ids: full })
    expect(togglePinnedMaterialGroupId(full, 3)).toEqual({
      ok: true,
      ids: [1, 2, 4, 5, 6, 7, 8],
      pinned: false,
    })
  })

  it('resolves live group names and drops deleted or archived ids', () => {
    expect(resolvePinnedMaterialGroups([9, 99, 3], groups)).toEqual([
      { id: 9, name: '工作', itemCount: 4 },
      { id: 3, name: '梁文锋', itemCount: 2 },
    ])
    expect(prunePinnedMaterialGroupIds([9, 99, 3], groups)).toEqual([9, 3])
  })
})