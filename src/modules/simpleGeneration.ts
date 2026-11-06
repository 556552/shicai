import { createWeightedSampler, randomFloat, weightedSampleWithoutRepeat, type RandomSource } from '../random'
import { MAX_COMPLEX_BATCH_BYTES, MAX_GENERATION_COUNT, MAX_IMAGES_PER_MATERIAL } from './appSupport'
import { TEMPORARY_TEXT_LIMIT } from './appRuntimeConstants'

export type TemporaryMaterial = { id: number; value: string; title: string; images: File[]; imageKey?: string | null }
export { TEMPORARY_TEXT_LIMIT }

/** 文件元数据不代表内容；无法取得摘要时保守保留图片，避免错误丢弃候选。 */
export async function temporaryImageIdentity(images: File[], shouldContinue: () => boolean = () => true) {
  const hashes: string[] = []
  try {
    if (!globalThis.crypto?.subtle) return null
    for (const file of images) {
      // 页面关闭后停止后续读取；已经进入浏览器摘要的当前文件只能等待其完成。
      if (!shouldContinue()) return null
      const bytes = await file.arrayBuffer()
      if (!shouldContinue()) return null
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
      if (!shouldContinue()) return null
      hashes.push(Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''))
    }
  } catch { return null }
  return hashes.join(':')
}

export function temporaryMaterialKey(item: Omit<TemporaryMaterial, 'id'>) {
  if (item.images.length && !item.imageKey) return null
  return JSON.stringify([item.title, item.value, item.imageKey ?? ''])
}

/** 先限制新增条数与文本预算，再构造条目；超量粘贴不能先物化整份行数组。 */
export function prepareTemporaryMaterialLines(rawText: string, items: TemporaryMaterial[], autoDeduplicate: boolean) {
  const entries: Array<Omit<TemporaryMaterial, 'id'>> = []
  // 按行内容只与无标题、无图片的纯文本同身份，直接比较字符串即可避免逐行序列化。
  const seen = new Set(autoDeduplicate ? items.filter((item) => !item.title && !item.images.length && !item.imageKey).map((item) => item.value) : [])
  let textLength = items.reduce((sum, item) => sum + item.title.length + item.value.length, 0)
  let totalCount = 0
  const lines = /[^\r\n]+/g
  let match: RegExpExecArray | null
  while ((match = lines.exec(rawText))) {
    const value = match[0].trim()
    if (!value) continue
    totalCount += 1
    if (autoDeduplicate && seen.has(value)) continue
    if (items.length + entries.length >= MAX_GENERATION_COUNT) throw new Error(`临时素材最多 ${MAX_GENERATION_COUNT} 条，请先删除部分素材`)
    textLength += value.length
    if (textLength > TEMPORARY_TEXT_LIMIT) throw new Error('临时素材容量已满，请减少文本或图片后重试')
    if (autoDeduplicate) seen.add(value)
    entries.push({ value, title: '', images: [] })
  }
  return { entries, totalCount }
}

/** 编辑只替换当前编号，容量与去重在提交前统一检查，失败时完整保留原池。 */
export function replaceTemporaryMaterial(items: TemporaryMaterial[], replacement: TemporaryMaterial, autoDeduplicate: boolean): TemporaryMaterial[] {
  const index = items.findIndex((item) => item.id === replacement.id)
  if (index < 0) throw new Error('这条临时素材已不存在，请重新打开编辑')
  const nextItem = { ...replacement, title: replacement.title.trim(), value: replacement.value.trim(), images: [...replacement.images], imageKey: replacement.images.length ? replacement.imageKey : undefined }
  if (!nextItem.value && !nextItem.images.length) throw new Error('请输入文本或选择图片')
  if (nextItem.images.length > MAX_IMAGES_PER_MATERIAL) throw new Error(`单条素材最多选择 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
  const identity = autoDeduplicate ? temporaryMaterialKey(nextItem) : null
  if (identity !== null && items.some((item, itemIndex) => itemIndex !== index && temporaryMaterialKey(item) === identity)) throw new Error('修改后的内容与其他临时素材重复，请调整内容或关闭自动去重')
  const next = items.map((item, itemIndex) => itemIndex === index ? nextItem : item)
  let textLength = 0
  let imageBytes = 0
  for (const item of next) {
    textLength += item.title.length + item.value.length
    for (const file of item.images) imageBytes += file.size
  }
  if (textLength > TEMPORARY_TEXT_LIMIT || imageBytes > MAX_COMPLEX_BATCH_BYTES) throw new Error('临时素材容量已满，请减少文本或图片后重试')
  return next
}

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