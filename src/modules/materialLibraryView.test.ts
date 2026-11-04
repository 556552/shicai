import { describe, expect, it } from 'vitest'
import type { MaterialGroup } from './appSupport'
import { normalizeMaterialLibraryViewPreference, sortMaterialLibraryGroups } from './materialLibraryView'

const group = (id: number, values: Partial<MaterialGroup> = {}): MaterialGroup => ({
  id, name: `资料${id}`, createdAt: '2026-11-01 10:00:00', updatedAt: '2026-11-01 10:00:00',
  itemCount: 0, displayConfig: {}, ...values,
})
const ids = (groups: MaterialGroup[]) => groups.map((entry) => entry.id)

describe('material library views', () => {
  it('normalizes damaged or obsolete preferences without losing valid fields', () => {
    expect(normalizeMaterialLibraryViewPreference(null)).toEqual({ view: 'grid', sort: 'manual' })
    expect(normalizeMaterialLibraryViewPreference({ view: 'list', sort: 'removed' })).toEqual({ view: 'list', sort: 'manual' })
    expect(normalizeMaterialLibraryViewPreference({ view: 'other', sort: 'size-asc' })).toEqual({ view: 'grid', sort: 'size-asc' })
  })

  it('keeps manual and equal-key ordering stable without mutating the input', () => {
    const groups = [group(10), group(2), group(1)]
    expect(ids(sortMaterialLibraryGroups(groups, 'manual', new Set()))).toEqual([10, 2, 1])
    expect(ids(sortMaterialLibraryGroups(groups, 'created-desc', new Set()))).toEqual([10, 2, 1])
    expect(ids(sortMaterialLibraryGroups(groups, 'name-asc', new Set()))).toEqual([1, 2, 10])
    expect(ids(groups)).toEqual([10, 2, 1])
  })

  it('sorts numeric bytes and counts independently, with unknown sizes last in either direction', () => {
    const groups = [group(1), group(2, { sizeBytes: 0, itemCount: 30 }), group(3, { sizeBytes: 10240, itemCount: 2 }), group(4, { sizeBytes: 512, itemCount: 10 })]
    expect(ids(sortMaterialLibraryGroups(groups, 'size-asc', new Set()))).toEqual([2, 4, 3, 1])
    expect(ids(sortMaterialLibraryGroups(groups, 'size-desc', new Set()))).toEqual([3, 4, 2, 1])
    expect(ids(sortMaterialLibraryGroups(groups, 'count-desc', new Set()))).toEqual([2, 4, 3, 1])
    expect(ids(sortMaterialLibraryGroups([group(5, { sizeBytes: NaN }), group(6, { sizeBytes: -1 }), ...groups], 'size-asc', new Set()))).toEqual([2, 4, 3, 5, 6, 1])
  })

  it('uses full update timestamps, falls back for old services, and places invalid dates last', () => {
    const groups = [
      group(1, { lastUpdatedAt: '2026-11-04 10:00:01' }),
      group(2, { updatedAt: '2026-11-04 10:00:00' }),
      group(3, { updatedAt: 'invalid' }),
    ]
    expect(ids(sortMaterialLibraryGroups(groups, 'updated-desc', new Set()))).toEqual([1, 2, 3])
    expect(ids(sortMaterialLibraryGroups(groups, 'updated-asc', new Set()))).toEqual([2, 1, 3])
    expect(ids(sortMaterialLibraryGroups(groups, 'updated-asc', new Set([3])))).toEqual([3, 2, 1])
  })
})