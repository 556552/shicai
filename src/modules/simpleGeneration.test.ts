import { describe, expect, it, vi } from 'vitest'
import { createSeededRandom } from '../random'
import { drawTemporaryMaterials, TEMPORARY_TEXT_LIMIT, temporaryImageIdentity, temporaryMaterialKey, type TemporaryMaterial } from './simpleGeneration'

const items: TemporaryMaterial[] = [1, 2, 3].map((id) => ({ id, value: `素材 ${id}`, title: '', images: [] }))

describe('temporary generation', () => {
  it('draws each candidate once without changing the temporary pool', () => {
    const result = drawTemporaryMaterials(items, 3, false, createSeededRandom('temporary'))
    expect(new Set(result.map((item) => item.id))).toEqual(new Set([1, 2, 3]))
    expect(items.map((item) => item.id)).toEqual([1, 2, 3])
  })

  it('keeps duplicate rows independently eligible when input deduplication is disabled', () => {
    const duplicates = items.map((item) => ({ ...item, value: '同一内容' }))
    expect(drawTemporaryMaterials(duplicates, 3, false).map((item) => item.id).sort()).toEqual([1, 2, 3])
    expect(drawTemporaryMaterials(items.slice(0, 1), 5, true).map((item) => item.id)).toEqual([1, 1, 1, 1, 1])
  })

  it('rejects empty, fractional, over-limit and unavailable no-repeat draws', () => {
    for (const count of [NaN, 0, -1, 1.5, 10001, Infinity]) expect(() => drawTemporaryMaterials(items, count, true)).toThrow('整数')
    expect(() => drawTemporaryMaterials([], 1, true)).toThrow('添加临时素材')
    expect(() => drawTemporaryMaterials(items, 4, false)).toThrow('最多生成 3 条')
  })

  it('limits repeated long text before creating the formatted output', () => {
    const long = [{ ...items[0], value: '字'.repeat(TEMPORARY_TEXT_LIMIT / 2) }]
    expect(() => drawTemporaryMaterials(long, 3, true)).toThrow('结果过长')
  })

  it('identifies images by bytes rather than matching names, sizes and modification dates', async () => {
    const file = (bytes: number[], name = 'same.png') => new File([new Uint8Array(bytes)], name, { type: 'image/png', lastModified: 123 })
    const first = await temporaryImageIdentity([file([1, 2, 3])])
    const different = await temporaryImageIdentity([file([3, 2, 1])])
    const renamed = await temporaryImageIdentity([file([1, 2, 3], 'renamed.png')])
    expect(first).toMatch(/^[a-f0-9]{64}$/)
    expect(first).not.toBe(different)
    expect(first).toBe(renamed)
  })

  it('retains image candidates when a secure digest is unavailable or rejected', async () => {
    const images = [new File(['image'], 'same.png', { type: 'image/png' })]
    try {
      vi.stubGlobal('crypto', undefined)
      await expect(temporaryImageIdentity(images)).resolves.toBeNull()
      expect(temporaryMaterialKey({ title: '', value: '', images, imageKey: null })).toBeNull()
      vi.stubGlobal('crypto', { subtle: { digest: () => Promise.reject(new Error('unavailable')) } })
      await expect(temporaryImageIdentity(images)).resolves.toBeNull()
    } finally { vi.unstubAllGlobals() }
    expect(temporaryMaterialKey({ title: '', value: '普通文本', images: [] })).not.toBeNull()
  })
})