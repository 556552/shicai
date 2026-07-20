import {
  normalizeGenerationSourceScope,
  type GenerationSourceScope,
} from './generationSource'

type SourceGroup = { id: number; categoryId?: number | null }
type SourceCategory = { id: number }

/** Applies a source change atomically across selection, persistence, and the active library. */
export async function commitGenerationSource(
  nextScope: GenerationSourceScope,
  options: {
    groups: SourceGroup[]
    categories: SourceCategory[]
    selectedGroupId: number | null
    selectGroup: (groupId: number) => Promise<boolean>
    persist: (scope: GenerationSourceScope) => void
    update: (scope: GenerationSourceScope) => void
    onInvalid: () => void
  },
) {
  const normalized = normalizeGenerationSourceScope(nextScope, options.groups, options.categories, options.selectedGroupId)
  if (!normalized) {
    options.onInvalid()
    return false
  }
  if (normalized.kind === 'group' && normalized.groupId !== options.selectedGroupId && !(await options.selectGroup(normalized.groupId))) return false
  options.update(normalized)
  options.persist(normalized)
  return true
}

export function generationMixedScope(
  enabled: boolean,
  scope: GenerationSourceScope | null,
  activeGroupIds: number[],
  selectedGroup: SourceGroup | null | undefined,
): GenerationSourceScope | null {
  if (!enabled) return selectedGroup
    ? { kind: 'group', categoryId: selectedGroup.categoryId ?? null, groupId: selectedGroup.id }
    : null
  const groupIds = scope?.kind === 'category'
    ? activeGroupIds
    : scope?.kind === 'custom'
      ? scope.groupIds
      : selectedGroup
        ? [selectedGroup.id]
        : []
  return { kind: 'custom', groupIds }
}

export function toggleGenerationSourceGroup(
  scope: GenerationSourceScope | null,
  legacyGroupIds: ReadonlySet<number>,
  groupId: number,
  selected: boolean,
): Extract<GenerationSourceScope, { kind: 'custom' }> {
  const next = new Set(scope?.kind === 'custom' ? scope.groupIds : legacyGroupIds)
  if (selected) next.add(groupId)
  else next.delete(groupId)
  return { kind: 'custom', groupIds: [...next] }
}
