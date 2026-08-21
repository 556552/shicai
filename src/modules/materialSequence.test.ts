import { describe, expect, it } from 'vitest'
import type { MaterialItem } from './appSupport'
import {
  attachMaterialSequenceNumbers,
  compareMaterialListOrder,
  DEFAULT_MATERIAL_SORT_MODE,
} from './materialSequence'

function material(overrides: Partial<MaterialItem>): MaterialItem {
  return {
    assetCount: 0,
    contentHash: null,
    createdAt: '2026-08-01 10:00:00',
    enabled: true,
    groupId: 1,
    id: 1,
    itemType: 'text',
    revision: 1,
    tags: [],
    title: null,
    updatedAt: '2026-08-01 10:00:00',
    value: '',
    weight: 1,
    ...overrides,
  }
}

function sortEntry(item: MaterialItem) {
  return {
    createdAt: Date.parse(item.createdAt.replace(' ', 'T')),
    favorite: item.favorite,
    id: item.id,
    pinned: item.pinned,
    typeLabel: item.itemType,
    updatedAt: Date.parse(item.updatedAt.replace(' ', 'T')),
    weight: item.weight,
  }
}

describe('material sequence numbers', () => {
  it('numbers items by input order within each library', () => {
    const items = [
      material({ id: 30, groupId: 2, value: '后库先写入' }),
      material({ id: 10, value: '先写入' }),
      material({ id: 20, value: '后写入' }),
      material({ id: 40, groupId: 2, value: '后库后写入' }),
    ]
    const numbered = attachMaterialSequenceNumbers(items)
    expect(numbered.map((item) => [item.id, item.sequenceNumber])).toEqual([
      [30, 1],
      [10, 1],
      [20, 2],
      [40, 2],
    ])
  })

  it('keeps the same number after search or favorite changes', () => {
    const items = attachMaterialSequenceNumbers([
      material({ id: 1, value: '甲' }),
      material({ id: 2, value: '乙', favorite: true }),
      material({ id: 3, value: '甲补充' }),
    ])
    const searched = items.filter((item) => item.value.includes('甲'))
    expect(searched.map((item) => item.sequenceNumber)).toEqual([1, 3])
    expect(items.find((item) => item.favorite)?.sequenceNumber).toBe(2)
  })
})

describe('material list order', () => {
  it('defaults to newest input first so the earliest item stays at the bottom', () => {
    expect(DEFAULT_MATERIAL_SORT_MODE).toBe('created_desc')
    const first = material({ id: 1, createdAt: '2026-08-01 10:00:00' })
    const second = material({ id: 2, createdAt: '2026-08-01 10:00:00' })
    const later = material({ id: 3, createdAt: '2026-08-01 10:00:01' })
    const ordered = [first, later, second].sort((left, right) => (
      compareMaterialListOrder(sortEntry(left), sortEntry(right), 'created_desc')
    ))
    expect(ordered.map((item) => item.id)).toEqual([3, 2, 1])
  })

  it('inserts pinned and favorited items at the front without changing sequence numbers', () => {
    const items = attachMaterialSequenceNumbers([
      material({ id: 1, value: '最早' }),
      material({ id: 2, value: '中间', favorite: true }),
      material({ id: 3, value: '最晚', pinned: true }),
    ])
    const ordered = [...items].sort((left, right) => (
      compareMaterialListOrder(sortEntry(left), sortEntry(right), 'created_desc')
    ))
    expect(ordered.map((item) => item.id)).toEqual([3, 2, 1])
    expect(ordered.map((item) => item.sequenceNumber)).toEqual([3, 2, 1])
  })
})