import { MAX_ARRAY_LENGTH } from '../../shared/commandSchemaUtils.mjs'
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

/** UI 与实际请求共用同一份就绪判断，避免空池按钮可点但提交后才报错。 */
export function generationHierarchyReadiness(
  target: MaterialNodeDrawRequest['target'], options: GenerationHierarchyOptions, candidates: MaterialGroup[],
) {
  const count = Number(options.count)
  const noun = target === 'library' ? '素材库' : '模块素材库'
  const selection = resolveMaterialHierarchySelection(candidates, options.selectedIds, target)
  let message: string | null = null
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_GENERATION_COUNT) message = `抽取数量必须为 1 至 ${MAX_GENERATION_COUNT} 的整数`
  else if (options.selectedIds !== null && options.selectedIds.length > MAX_ARRAY_LENGTH) message = `指定${noun}最多选择 ${MAX_ARRAY_LENGTH} 个，请缩小选择范围`
  else if (selection.unavailableIds.length) message = `有 ${selection.unavailableIds.length} 个已选${noun}已失效，请重新确认候选范围`
  else if (!selection.nodes.length) message = `请至少选择一个可用${noun}`
  else if (!options.allowRepeat && count > selection.nodes.length) message = `不重复模式最多抽取 ${selection.nodes.length} 个${noun}`
  return { count, selection, message, canDraw: message === null }
}

export function generationHierarchyRequest(
  source: MaterialNodeDrawRequest['source'], target: MaterialNodeDrawRequest['target'],
  options: GenerationHierarchyOptions, candidates: MaterialGroup[],
): MaterialNodeDrawRequest {
  const readiness = generationHierarchyReadiness(target, options, candidates)
  if (readiness.message) throw new Error(readiness.message)
  return {
    source, target, count: readiness.count, allowRepeat: options.allowRepeat, seed: options.seed.trim() || undefined,
    ...(options.selectedIds === null ? {} : { candidateIds: readiness.selection.nodes.map((group) => group.id) }),
  }
}

/** 标记同轮重复命中，展示次序不改变抽取结果或路径快照。 */
export function generationHierarchyOccurrences(nodes: ReadonlyArray<Pick<MaterialGroup, 'id'>>) {
  const totals = new Map<number, number>()
  const seen = new Map<number, number>()
  for (const node of nodes) totals.set(node.id, (totals.get(node.id) ?? 0) + 1)
  return nodes.map((node, index) => {
    const occurrence = (seen.get(node.id) ?? 0) + 1
    seen.set(node.id, occurrence)
    return { order: index + 1, occurrence, total: totals.get(node.id) ?? 1 }
  })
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