import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateResultDraftMedia } from './appStateHelpers'
import { createTemporaryGenerationResult } from './temporaryGenerationResult'
import type { TemporaryMaterial } from './simpleGeneration'

const options = { count: 1, allowRepeat: false, outputFormat: 'lines' as const, includeIndex: false, outputTemplate: '', seed: 'temporary-result' }
const material = (id: number, value = '素材', images: File[] = []): TemporaryMaterial => ({ id, value, title: '', images })
const image = (name = 'local.png') => new File(['local-image'], name, { type: 'image/png' })

afterEach(() => vi.restoreAllMocks())

describe('temporary generation result protocol', () => {
  it('preserves duplicate candidates with distinct negative identities and stable seeded selections', () => {
    const items = [material(12, '111'), material(20, '111')]
    const first = createTemporaryGenerationResult(items, { ...options, count: 2 })
    const second = createTemporaryGenerationResult(items, { ...options, count: 2 })
    expect(new Set(first.rows.map((row) => row.selection.item.id))).toEqual(new Set([-1, -2]))
    expect(new Set(first.rows.map((row) => row.selection.uniqueKey))).toEqual(new Set(['temporary:12', 'temporary:20']))
    expect(first.rows.map((row) => row.selection.id)).toEqual(second.rows.map((row) => row.selection.id))
    expect(first.rows.every((row) => row.value === '111' && row.selection.item.groupId === 0 && row.selection.resultAssets?.length === 0)).toBe(true)
    expect(first.meta).toMatchObject({ candidateCount: 2, sourceGroupCount: 0, engine: 'client', rng: 'seeded', seed: options.seed })
    first.dispose()
    second.dispose()
  })

  it('reuses one URL and hydrated asset set for repeated image selections without loading the backend', async () => {
    const file = image()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:temporary-image')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const result = createTemporaryGenerationResult([material(1, '', [file])], { ...options, count: 5, allowRepeat: true })
    const loadMaterialDetail = vi.fn(() => Promise.reject(new Error('temporary results must not load server media')))
    const media = await hydrateResultDraftMedia({ rows: result.rows, meta: result.meta, loadMaterialDetail, statusOk: true })
    expect(create).toHaveBeenCalledExactlyOnceWith(file)
    expect(loadMaterialDetail).not.toHaveBeenCalled()
    expect(media.payload.sequence).toEqual([-1, -1, -1, -1, -1])
    expect(media.assets).toEqual([expect.objectContaining({ id: -1, itemId: -1, fileName: file.name, dataUrl: null, url: 'blob:temporary-image' })])
    expect(media.payload.items['-1']).toMatchObject({ itemType: 'image', assetIds: [-1] })
    result.dispose()
    result.dispose()
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:temporary-image')
  })

  it('shares a file URL across different candidate items while retaining their asset ownership', () => {
    const file = image()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:shared')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const result = createTemporaryGenerationResult([material(1, '甲', [file]), material(2, '乙', [file])], { ...options, count: 2 })
    expect(create).toHaveBeenCalledOnce()
    const assets = result.rows.flatMap((row) => row.selection.resultAssets ?? [])
    expect(new Set(assets.map((asset) => asset.itemId))).toEqual(new Set([-1, -2]))
    expect(new Set(assets.map((asset) => asset.id)).size).toBe(2)
    expect(assets.every((asset) => asset.url === 'blob:shared')).toBe(true)
    result.dispose()
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:shared')
  })

  it('creates local URLs only for selected candidates', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:selected')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const result = createTemporaryGenerationResult([material(1, '', [image('first.png')]), material(2, '', [image('second.png')])], options)
    expect(create).toHaveBeenCalledOnce()
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: result.rows[0].selection.resultAssets?.[0].fileName }))
    result.dispose()
  })

  it('preserves complete multiline text and derives text, mixed and gallery types', () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => `blob:${(blob as File).name}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const items = [material(1, '第一行\n第二行'), material(2, '图文正文', [image()]), material(3, '', [image('a.png'), image('b.png')])]
    items[1].title = '图文标题'
    const result = createTemporaryGenerationResult(items, { ...options, count: 3 })
    const byId = new Map(result.rows.map((row) => [row.selection.item.id, row.selection.item]))
    expect(byId.get(-1)).toMatchObject({ itemType: 'text', value: '第一行\n第二行' })
    expect(byId.get(-2)).toMatchObject({ itemType: 'mixed', title: '图文标题', value: '图文正文', assetCount: 1 })
    expect(byId.get(-3)).toMatchObject({ itemType: 'gallery', assetCount: 2 })
    result.dispose()
  })

  it('releases already-created URLs if another local image cannot be prepared', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:prepared').mockImplementationOnce(() => { throw new Error('image URL unavailable') })
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    expect(() => createTemporaryGenerationResult([material(1, '', [image('a.png'), image('b.png')])], options)).toThrow('image URL unavailable')
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:prepared')
  })
})