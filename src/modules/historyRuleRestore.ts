import type { AppData, GenerationHistory } from './appSupport'
import { restoreGenerationSourceScope, type GenerationSourceScope } from './generationSource'

export type SavedGenerationRule = Pick<GenerationHistory, 'groupId' | 'ruleSnapshot' | 'countRequested' | 'allowRepeat' | 'outputFormat' | 'includeIndex'>

/** 先校验快照并解析兼容范围、设置补丁，调用方确认成功后再修改界面状态。 */
export function resolveHistoryRuleRestore(
  entry: SavedGenerationRule,
  data: Pick<AppData, 'groups' | 'categories'> | null,
) {
  const snapshot = entry.ruleSnapshot
  const typeFilter = snapshot?.randomTypeFilter ?? ''
  if (typeFilter !== '' && typeFilter !== 'text' && typeFilter !== 'image' && typeFilter !== 'gallery' && typeFilter !== 'mixed') return null
  const groupId = snapshot?.groupId ?? entry.groupId
  const groups = data?.groups ?? []
  const legacySourceScope: GenerationSourceScope | null = snapshot?.useMixedGroups
    ? { kind: 'custom', groupIds: snapshot.activeMixedGroupIds ?? [] }
    : groupId
      ? { kind: 'group', categoryId: groups.find((group) => group.id === groupId)?.categoryId ?? null, groupId }
      : null
  const sourceScope = restoreGenerationSourceScope(
    snapshot?.sourceScope ?? legacySourceScope,
    groups,
    data?.categories ?? [],
  )
  if (!sourceScope) return null
  return {
    groupId: sourceScope.kind === 'group' ? sourceScope.groupId : groupId,
    knownGroupIds: new Set(groups.map((group) => group.id)),
    sourceScope,
    typeFilter,
    defaults: {
      defaultAllowRepeat: snapshot?.allowRepeat ?? entry.allowRepeat,
      defaultOutputFormat: snapshot?.outputFormat ?? entry.outputFormat,
      includeIndex: snapshot?.includeIndex ?? entry.includeIndex,
    },
  } as const
}