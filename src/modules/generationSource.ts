import type { ExtendedOutputFormat } from '../random'

export type GenerationSourceScope =
  | { kind: 'group'; categoryId: number | null; groupId: number }
  | { kind: 'category'; categoryId: number | null }
  | { kind: 'custom'; groupIds: number[] }

export type GenerationPreset = {
  id: number
  name: string
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  includeIndex: boolean
  sourceScope?: GenerationSourceScope | null
  createdAt: string
  updatedAt: string
}

type SourceGroup = { id: number; categoryId?: number | null; enabledCount?: number }
type SourceCategory = { id: number; name?: string }

/** Normalizes persisted and historical source scopes against the current workspace catalog. */
export function normalizeGenerationSourceScope(
  value: unknown,
  groups: SourceGroup[],
  categories: SourceCategory[] = [],
  fallbackGroupId: number | null = null,
): GenerationSourceScope | null {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
  const knownGroupIds = new Set(groups.map((group) => group.id))
  const fallbackGroup = groups.find((group) => group.id === fallbackGroupId) ?? groups[0] ?? null
  if (source?.kind === 'group') {
    const groupId = Number(source.groupId)
    const group = groups.find((entry) => entry.id === groupId)
    if (group) return { kind: 'group', categoryId: group.categoryId ?? null, groupId: group.id }
  }
  if (source?.kind === 'category') {
    const categoryId = source.categoryId === null ? null : Number(source.categoryId)
    if (categoryId === null || (Number.isSafeInteger(categoryId) && categoryId > 0 && categories.some((category) => category.id === categoryId))) {
      return { kind: 'category', categoryId }
    }
  }
  if (source?.kind === 'custom') {
    const groupIds = Array.isArray(source.groupIds)
      ? [...new Set(source.groupIds.map(Number).filter((id) => knownGroupIds.has(id)))]
      : []
    return { kind: 'custom', groupIds }
  }
  return fallbackGroup
    ? { kind: 'group', categoryId: fallbackGroup.categoryId ?? null, groupId: fallbackGroup.id }
    : null
}

export function generationSourceGroupIds(
  scope: GenerationSourceScope | null,
  groups: SourceGroup[],
  groupRatios: Record<number, number>,
  legacyGroupIds: ReadonlySet<number>,
) {
  if (scope?.kind === 'category') {
    return groups
      .filter((group) => (group.categoryId ?? null) === scope.categoryId && (group.enabledCount ?? 0) > 0)
      .map((group) => group.id)
  }
  const selectedIds = scope?.kind === 'custom' ? new Set(scope.groupIds) : legacyGroupIds
  return groups
    .filter((group) => selectedIds.has(group.id) && normalizedSourceRatio(groupRatios[group.id]) > 0)
    .map((group) => group.id)
}

export function generationSourceName(
  scope: GenerationSourceScope | null,
  groups: Array<SourceGroup & { name?: string }>,
  categories: SourceCategory[],
  activeGroupCount: number,
) {
  if (scope?.kind === 'category') {
    const categoryName = scope.categoryId === null
      ? '未分类'
      : categories.find((category) => category.id === scope.categoryId)?.name ?? '未知大类'
    return `${categoryName} · 整个大类`
  }
  if (scope?.kind === 'custom') return `自定义组合 · ${activeGroupCount} 个素材库`
  return groups.find((group) => group.id === scope?.groupId)?.name ?? '当前素材库'
}

function normalizedSourceRatio(value: unknown) {
  const number = Number(value ?? 1)
  return Number.isFinite(number) && number > 0 ? number : 0
}
