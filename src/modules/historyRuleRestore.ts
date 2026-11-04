import type { AppData, GenerationHistory } from './appSupport'
import { normalizeGenerationSourceScope, type GenerationSourceScope } from './generationSource'

/** 先校验快照并解析兼容范围、设置补丁，调用方确认成功后再修改界面状态。 */
export function resolveHistoryRuleRestore(
  entry: GenerationHistory,
  data: Pick<AppData, 'groups' | 'categories'> | null,
  selectedGroupId: number | null,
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
  const sourceScope = normalizeGenerationSourceScope(
    snapshot?.sourceScope ?? legacySourceScope,
    groups,
    data?.categories ?? [],
    groupId ?? selectedGroupId,
  )
  if (!sourceScope && (snapshot?.sourceScope?.itemSelection || snapshot?.sourceScope?.selectionPath)) return null
  return {
    groupId,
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