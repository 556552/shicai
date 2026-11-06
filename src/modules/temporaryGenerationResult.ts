import { createSeededRandom, type ExtendedOutputFormat } from '../random'
import { RANDOM_ENGINE_VERSION, type RandomSelection } from '../randomEngine'
import type { MaterialAsset, ResultPayloadMeta } from '../resultTypes'
import type { ResultDraftRow } from './appStateHelpers'
import type { MaterialItem } from './appSupport'
import { drawTemporaryMaterials, type TemporaryMaterial } from './simpleGeneration'

type TemporaryGenerationOptions = {
  count: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  outputTemplate: string
  seed?: string
}

/** 临时抽取接入主结果协议；格式由主结果统一处理，图片只使用本地 URL。 */
export function createTemporaryGenerationResult(items: TemporaryMaterial[], options: TemporaryGenerationOptions): { rows: ResultDraftRow[]; meta: ResultPayloadMeta; dispose: () => void } {
  const seed = options.seed?.trim() ?? ''
  const selected = drawTemporaryMaterials(items, options.count, options.allowRepeat, seed ? createSeededRandom(seed) : undefined)
  const generatedAt = new Date().toISOString()
  const localIds = new Map(items.map((item, index) => [item.id, -(index + 1)]))
  const urls = new Map<File, string>()
  const prepared = new Map<number, RandomSelection<MaterialItem> & { resultAssets: MaterialAsset[] }>()
  let assetId = 0

  // 一个文件只创建一次 URL；替换结果或关闭临时会话时由调用方统一释放。
  function dispose() {
    for (const url of urls.values()) URL.revokeObjectURL(url)
    urls.clear()
  }

  try {
    const rows = selected.map((source, index): ResultDraftRow => {
      let selection = prepared.get(source.id)
      if (!selection) {
        const id = localIds.get(source.id)!
        const itemType = !source.images.length ? 'text' : source.value.trim() ? 'mixed' : source.images.length === 1 ? 'image' : 'gallery'
        const value = source.value || source.title || source.images.map((file) => file.name).join('、')
        const item: MaterialItem = {
          id, revision: 1, groupId: 0, itemType, title: source.title || null, value,
          tags: [], enabled: true, weight: 1, contentHash: null, assetCount: source.images.length,
          createdAt: generatedAt, updatedAt: generatedAt,
        }
        const resultAssets = source.images.map((file, sortOrder): MaterialAsset => {
          let url = urls.get(file)
          if (!url) { url = URL.createObjectURL(file); urls.set(file, url) }
          return { id: --assetId, itemId: id, fileName: file.name, mimeType: file.type, fileSize: file.size, sortOrder, dataUrl: null, url }
        })
        selection = { id, groupId: 0, uniqueKey: `temporary:${source.id}`, item, value, weight: 1, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1, resultAssets }
        prepared.set(source.id, selection)
      }
      return { key: `${selection.uniqueKey}:${index}`, selection, value: selection.value, locked: false }
    })
    return {
      rows,
      meta: {
        algorithm: RANDOM_ENGINE_VERSION, generatedAt, allowRepeat: options.allowRepeat,
        candidateCount: items.length, uniqueCandidateCount: items.length, sourceGroupCount: 0,
        engine: 'client', rng: seed ? 'seeded' : 'crypto', ...(seed ? { seed } : {}),
        weightMode: 'equal', fairnessMode: 'off',
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}