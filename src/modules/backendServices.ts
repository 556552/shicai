import { callBackend } from '../backend'
import type {
  RandomPreviousState,
  RandomSelectionResult,
  RandomSelectionRule,
} from '../randomEngine'
import type {
  GenerationHistory,
  HistoryQueryPayload,
  MaterialItem,
  MaterialQueryPayload,
  PagedResult,
} from './appSupport'

export type GenerateRandomSelectionPayload = {
  groupId: number | null
  groupIds?: number[]
  rule: RandomSelectionRule
  previous: RandomPreviousState
}

export function loadMaterialPage(query: MaterialQueryPayload) {
  return callBackend<PagedResult<MaterialItem>>('load_material_page', query)
}

export function loadHistoryPage(query: HistoryQueryPayload) {
  return callBackend<PagedResult<GenerationHistory>>('load_history_page', query)
}

export function generateServerRandomSelection(payload: GenerateRandomSelectionPayload) {
  return callBackend<RandomSelectionResult<MaterialItem>>('generate_random_selection', payload)
}
