import { createWeightedSampler, randomFloat, weightedSampleWithoutRepeat, type RandomSource } from '../random'
import { MAX_GENERATION_COUNT } from './appSupport'

export type TemporaryMaterial = { id: number; value: string; title: string; images: File[] }
export const TEMPORARY_TEXT_LIMIT = 8 * 1024 * 1024

/** 临时池只使用本机随机源，不进入素材写入、离线队列或历史保存链路。 */
export function drawTemporaryMaterials(items: TemporaryMaterial[], count: number, allowRepeat: boolean, random: RandomSource = randomFloat) {
  if (!items.length) throw new Error('请先添加临时素材')
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_GENERATION_COUNT) throw new Error(`生成数量须为 1 至 ${MAX_GENERATION_COUNT} 的整数`)
  if (!allowRepeat && count > items.length) throw new Error(`不允许重复时，最多生成 ${items.length} 条`)
  const candidates = items.map((item) => ({ ...item, weight: 1 }))
  const sampler = allowRepeat ? createWeightedSampler(candidates, random) : null
  const selected = allowRepeat
    ? Array.from({ length: count }, () => sampler!.pick())
    : weightedSampleWithoutRepeat(candidates, count, random)
  // 重复抽取长文本同样受预算约束，避免少量输入放大为超大结果。
  let length = 0
  for (const item of selected) {
    length += temporaryMaterialText(item).length + 32
    if (length > TEMPORARY_TEXT_LIMIT) throw new Error('生成结果过长，请减少生成数量')
  }
  return selected
}

export function temporaryMaterialText(item: TemporaryMaterial) {
  return [item.title, item.value || item.images.map((file) => file.name).join('、')].filter(Boolean).join('\n')
}