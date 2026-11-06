import { describe, expect, it, vi } from 'vitest'
import { createSeededRandom } from '../random'
import { drawTemporaryMaterials, prepareTemporaryMaterialLines, replaceTemporaryMaterial, TEMPORARY_TEXT_LIMIT, temporaryImageIdentity, temporaryMaterialKey, type TemporaryMaterial } from './simpleGeneration'

import { MAX_COMPLEX_BATCH_BYTES, MAX_GENERATION_COUNT, MAX_IMAGES_PER_MATERIAL, parseMaterialLines } from './appSupport'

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

describe('temporary line admission', () => {
  it('matches the original line parsing and identity rules across mixed whitespace, line endings and duplicates', () => {
    const random = createSeededRandom('temporary-line-admission')
    const pool: TemporaryMaterial[] = [
      { ...items[0], value: '甲' },
      { ...items[1], value: '乙', title: '标题' },
      { ...items[2], value: '丙', images: [new File(['image'], 'local.png', { type: 'image/png' })] },
    ]
    const choices = ['', ' ', '\t', '甲', '乙', '丙', '  内容  ', '\ufeff字', 'a b']
    const separators = ['\n', '\r', '\r\n']
    for (let sample = 0; sample < 200; sample += 1) {
      const raw = Array.from({ length: 40 }, () => choices[Math.floor(random() * choices.length)] + separators[Math.floor(random() * separators.length)]).join('')
      const all = parseMaterialLines(raw).map((value) => ({ value, title: '', images: [] as File[] }))
      for (const deduplicate of [false, true]) {
        const seen = new Set(deduplicate ? pool.map(temporaryMaterialKey) : [])
        const expected = all.filter((entry) => {
          if (!deduplicate) return true
          const key = temporaryMaterialKey(entry)
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        expect(prepareTemporaryMaterialLines(raw, pool, deduplicate)).toEqual({ entries: expected, totalCount: all.length })
      }
    }
  })

  it('rejects a million input rows at the candidate boundary while preserving the existing pool', () => {
    const raw = '素材\n'.repeat(1_000_000)
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 保留原方法，下面通过 apply 显式传入 this。
    const originalSplit = String.prototype.split
    const split = vi.spyOn(String.prototype, 'split').mockImplementation(function (this: string, ...args) {
      // 入场上限之前不能物化整份百万行数组；有界 split 仍可供其他实现复用。
      if (String(this) === raw && args[1] === undefined) throw new Error('不能先展开整份输入')
      return originalSplit.apply(this, args)
    })
    let failure: unknown
    try {
      // 原解析路径在相同资源保护下确实失败，避免回归测试只锁住最终错误文案。
      expect(() => parseMaterialLines(raw)).toThrow('不能先展开整份输入')
      try { prepareTemporaryMaterialLines(raw, items, false) } catch (cause) { failure = cause }
    } finally { split.mockRestore() }
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toContain(`最多 ${MAX_GENERATION_COUNT} 条`)
    expect(items.map((item) => item.value)).toEqual(['素材 1', '素材 2', '素材 3'])
    expect(prepareTemporaryMaterialLines('新素材', Array<TemporaryMaterial>(MAX_GENERATION_COUNT - 1).fill(items[0]), false).entries).toHaveLength(1)
  })

  it('folds a million duplicate rows without consuming candidate capacity and retains the original skipped count', () => {
    const raw = '重复\r\n'.repeat(1_000_000)
    const fullPool = Array<TemporaryMaterial>(MAX_GENERATION_COUNT).fill({ ...items[0], value: '重复' })
    expect(prepareTemporaryMaterialLines(raw, fullPool, true)).toEqual({ entries: [], totalCount: 1_000_000 })
    expect(prepareTemporaryMaterialLines('重复\n重复\n重复', [], true)).toEqual({ entries: [{ value: '重复', title: '', images: [] }], totalCount: 3 })
  })

  it('checks text capacity before applying any entries and accepts an exact remaining budget', () => {
    const pool = [{ ...items[0], value: '字'.repeat(TEMPORARY_TEXT_LIMIT - 1) }]
    expect(prepareTemporaryMaterialLines('甲', pool, false).entries).toHaveLength(1)
    expect(() => prepareTemporaryMaterialLines('甲\n乙', pool, false)).toThrow('容量已满')
    expect(pool[0].value.length).toBe(TEMPORARY_TEXT_LIMIT - 1)
  })
})

describe('temporary image cancellation', () => {
  it('stops before hashing a canceled read or reading the remaining image files', async () => {
    const first = new File(['first'], 'first.png', { type: 'image/png' })
    const second = new File(['second'], 'second.png', { type: 'image/png' })
    let complete!: (bytes: ArrayBuffer) => void
    const read = vi.spyOn(first, 'arrayBuffer').mockImplementation(() => new Promise((resolve) => { complete = resolve }))
    const nextRead = vi.spyOn(second, 'arrayBuffer')
    const digest = vi.spyOn(crypto.subtle, 'digest')
    let active = true
    try {
      const identity = temporaryImageIdentity([first, second], () => active)
      active = false
      complete(new ArrayBuffer(5))
      await expect(identity).resolves.toBeNull()
      expect(read).toHaveBeenCalledOnce()
      expect(digest).not.toHaveBeenCalled()
      expect(nextRead).not.toHaveBeenCalled()
    } finally { read.mockRestore(); nextRead.mockRestore(); digest.mockRestore() }
  })
})

describe('temporary material editing', () => {
  it('replaces one item in place with trimmed fields without mutating the pool or supplied images', () => {
    const image = new File(['local-image'], 'local.png', { type: 'image/png' })
    const replacement = { ...items[1], title: ' 标题 ', value: ' 第一行\n第二行 ', images: [image], imageKey: 'image-digest' }
    const next = replaceTemporaryMaterial(items, replacement, false)
    expect(next.map((item) => item.id)).toEqual([1, 2, 3])
    expect(next[0]).toBe(items[0])
    expect(next[2]).toBe(items[2])
    expect(next[1]).toEqual({ ...replacement, title: '标题', value: '第一行\n第二行' })
    expect(next[1]).not.toBe(replacement)
    expect(next[1].images).not.toBe(replacement.images)
    expect(next[1].images[0]).toBe(image)
    expect(items[1].value).toBe('素材 2')
    expect(replacement.value).toBe(' 第一行\n第二行 ')
  })

  it('rejects missing items and empty text without images while allowing image-only material', () => {
    expect(() => replaceTemporaryMaterial(items, { ...items[0], id: 999 }, false)).toThrow('不存在')
    expect(() => replaceTemporaryMaterial(items, { ...items[0], title: '只有标题', value: ' \n ' }, false)).toThrow('文本或选择图片')
    const image = new File(['image'], 'only.png', { type: 'image/png' })
    expect(replaceTemporaryMaterial(items, { ...items[0], value: ' ', images: [image] }, false)[0].value).toBe('')
  })

  it('compares duplicates against other items only and permits identical rows when deduplication is off', () => {
    expect(replaceTemporaryMaterial(items, { ...items[0], value: ' 素材 1 ' }, true)[0].value).toBe('素材 1')
    const replacement = { ...items[0], value: ' 素材 2 ', imageKey: 'obsolete-image-digest' }
    expect(() => replaceTemporaryMaterial(items, replacement, true)).toThrow('重复')
    expect(replaceTemporaryMaterial(items, replacement, false).slice(0, 2).map((item) => item.value)).toEqual(['素材 2', '素材 2'])
    expect(items.map((item) => item.value)).toEqual(['素材 1', '素材 2', '素材 3'])
  })

  it('uses image hashes for duplicate validation and preserves images with unknown content identity', () => {
    const image = new File(['image'], 'same.png', { type: 'image/png' })
    const pool = items.map((item) => ({ ...item, value: '', images: [image], imageKey: `digest-${item.id}` }))
    expect(() => replaceTemporaryMaterial(pool, { ...pool[0], imageKey: pool[1].imageKey }, true)).toThrow('重复')
    expect(replaceTemporaryMaterial(pool, { ...pool[0] }, true)[0].imageKey).toBe('digest-1')
    expect(replaceTemporaryMaterial(pool, { ...pool[0], imageKey: null }, true)[0].images).toEqual([image])
  })

  it('checks aggregate text length after replacing the old text and accepts the exact budget', () => {
    const pool = items.slice(0, 2)
    const replacement = { ...pool[0], title: '标题', value: '字'.repeat(TEMPORARY_TEXT_LIMIT - pool[1].value.length - 2) }
    expect(replaceTemporaryMaterial(pool, replacement, false)[0].value).toBe(replacement.value)
    expect(() => replaceTemporaryMaterial(pool, { ...replacement, value: replacement.value + '字' }, false)).toThrow('容量')
    expect(pool[0].value).toBe('素材 1')
  })

  it('checks per-item image count and total bytes without counting the replaced images twice', () => {
    const image = new File(['image'], 'local.png', { type: 'image/png' })
    const large = new File(['image'], 'large.png', { type: 'image/png' })
    Object.defineProperty(large, 'size', { value: MAX_COMPLEX_BATCH_BYTES - image.size })
    const pool = [{ ...items[0], images: [large] }, { ...items[1], images: [image] }]
    expect(replaceTemporaryMaterial(pool, { ...pool[0] }, false)[0].images).toEqual([large])
    expect(() => replaceTemporaryMaterial(pool, { ...pool[0], images: [large, image] }, false)).toThrow('容量')
    expect(() => replaceTemporaryMaterial(items, { ...items[0], images: Array<File>(MAX_IMAGES_PER_MATERIAL + 1).fill(image) }, false)).toThrow('张图片')
    expect(replaceTemporaryMaterial(items, { ...items[0], images: Array<File>(MAX_IMAGES_PER_MATERIAL).fill(image) }, false)[0].images).toHaveLength(MAX_IMAGES_PER_MATERIAL)
  })
})