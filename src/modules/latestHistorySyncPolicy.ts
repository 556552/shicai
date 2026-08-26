export type LatestHistorySyncDecision = 'skip' | 'idle' | 'restore'

/** 有当次结果时不覆盖；结果空了且历史已到才回放最近一条。 */
export function decideLatestHistorySync(input: {
  alreadyLoadedGroupId: number | null
  hasCurrentResult: boolean
  hasLatestHistory: boolean
  selectedGroupId: number
}): LatestHistorySyncDecision {
  if (input.hasCurrentResult) return 'skip'
  if (input.hasLatestHistory) return 'restore'
  if (input.alreadyLoadedGroupId === input.selectedGroupId) return 'skip'
  return 'idle'
}
