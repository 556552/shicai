import { describe, expect, it } from 'vitest'
import { ensurePdfRuntimeCompatibility } from './pdfRuntimeCompat'

type MapWithRuntimeMethods = Map<string, number> & {
  getOrInsertComputed: (key: string, callback: (key: string) => number) => number
}

type WeakMapWithRuntimeMethods = WeakMap<object, number> & {
  getOrInsertComputed: (key: object, callback: (key: object) => number) => number
}

describe('pdf runtime compatibility', () => {
  it('installs getOrInsertComputed methods required by pdfjs 6', () => {
    ensurePdfRuntimeCompatibility()
    const map = new Map<string, number>() as MapWithRuntimeMethods
    const key = {}
    const weakMap = new WeakMap<object, number>() as WeakMapWithRuntimeMethods

    expect(map.getOrInsertComputed('page', () => 1)).toBe(1)
    expect(map.getOrInsertComputed('page', () => 2)).toBe(1)
    expect(weakMap.getOrInsertComputed(key, () => 3)).toBe(3)
    expect(weakMap.getOrInsertComputed(key, () => 4)).toBe(3)
  })
})
