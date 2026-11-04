import { MAX_GENERATION_COUNT, type MaterialGroup } from './appSupport'
import { createMaterialHierarchyStage, resolveMaterialHierarchySelection, type MaterialHierarchyStage } from './materialHierarchy'
import type { MaterialHierarchyTrace, MaterialNodeDrawRequest, MaterialNodeDrawResult } from './materialHierarchyTypes'

export type GenerationHierarchyOptions = Omit<MaterialHierarchyStage, 'result'>
export type GenerationHierarchyDraw = {
  request: MaterialNodeDrawRequest
  stage: MaterialHierarchyStage
  libraryTrace?: MaterialHierarchyTrace
}
export type GenerationHierarchyStage = {
  options: GenerationHierarchyOptions
  /** 成功结果与可编辑配置分开，返回旧结果时仍使用当轮规则和抽取证据。 */
  draw: GenerationHierarchyDraw | null
}

export function createGenerationHierarchyStage(): GenerationHierarchyStage {
  const { selectedIds, count, seed, allowRepeat } = createMaterialHierarchyStage()
  return { options: { selectedIds, count, seed, allowRepeat }, draw: null }
}

export function generationHierarchyRequest(
  source: MaterialNodeDrawRequest['source'], target: MaterialNodeDrawRequest['target'],
  options: GenerationHierarchyOptions, candidates: MaterialGroup[],
): MaterialNodeDrawRequest {
  const count = Number(options.count)
  const noun = target === 'library' ? '素材库' : '模块素材库'
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_GENERATION_COUNT) throw new Error(`抽取数量必须为 1 至 ${MAX_GENERATION_COUNT} 的整数`)
  const selection = resolveMaterialHierarchySelection(candidates, options.selectedIds)
  if (selection.unavailableIds.length) throw new Error(`有 ${selection.unavailableIds.length} 个已选${noun}已失效，请重新确认候选范围`)
  if (!selection.nodes.length) throw new Error(`请至少选择一个可用${noun}`)
  if (!options.allowRepeat && count > selection.nodes.length) throw new Error(`不重复模式最多抽取 ${selection.nodes.length} 个${noun}`)
  return {
    source, target, count, allowRepeat: options.allowRepeat, seed: options.seed.trim() || undefined,
    ...(options.selectedIds === null ? {} : { candidateIds: selection.nodes.map((group) => group.id) }),
  }
}

export function completeGenerationHierarchyDraw(
  request: MaterialNodeDrawRequest, response: MaterialNodeDrawResult, libraryTrace?: MaterialHierarchyTrace,
): GenerationHierarchyDraw {
  return {
    request: { ...request, source: { ...request.source }, ...(request.candidateIds ? { candidateIds: [...request.candidateIds] } : {}) },
    stage: { count: String(request.count), seed: request.seed ?? '', allowRepeat: request.allowRepeat === true,
      selectedIds: request.candidateIds === undefined ? null : [...request.candidateIds], result: response },
    ...(libraryTrace ? { libraryTrace } : {}),
  }
}