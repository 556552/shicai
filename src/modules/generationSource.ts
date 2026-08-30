import type { ExtendedOutputFormat } from '../random'

export type GenerationSourceScope =
  | { kind: 'group'; categoryId: number | null; groupId: number }
  | { kind: 'category'; categoryId: number | null }
  | { kind: 'custom'; groupIds: number[] }
  | { kind: 'smartView'; smartViewId: number }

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
type SourceCategory = { id: number; name?: string; parentId?: number | null }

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
  if (source?.kind === 'smartView') {
    const smartViewId = Number(source.smartViewId)
    if (Number.isSafeInteger(smartViewId) && smartViewId > 0) return { kind: 'smartView', smartViewId }
  }
  return fallbackGroup
    ? { kind: 'group', categoryId: fallbackGroup.categoryId ?? null, groupId: fallbackGroup.id }
    : null
}

/** applyData 时组合/大类/智能集合保持用户选择；单库范围跟当前库和已持久化设置对齐。 */
export function resolveGenerationSourceScopeOnApply(
  current: GenerationSourceScope | null,
  settingsScope: unknown,
  groups: SourceGroup[],
  categories: SourceCategory[],
  activeGroupId: number | null,
) {
  if (current && current.kind !== 'group') {
    return normalizeGenerationSourceScope(current, groups, categories, activeGroupId)
  }
  const fromSettings = normalizeGenerationSourceScope(settingsScope, groups, categories, activeGroupId)
  if (fromSettings?.kind === 'group' && fromSettings.groupId === activeGroupId) return fromSettings
  return normalizeGenerationSourceScope(current ?? fromSettings, groups, categories, activeGroupId)
}

export function generationSourceGroupIds(
  scope: GenerationSourceScope | null,
  groups: SourceGroup[],
  categories: SourceCategory[],
  groupRatios: Record<number, number>,
  legacyGroupIds: ReadonlySet<number>,
) {
  if (scope?.kind === 'category') {
    const categoryIds = scope.categoryId === null
      ? null
      : sourceCategoryDescendantIds(categories, scope.categoryId)
    return groups
      .filter((group) => (
        categoryIds === null
          ? group.categoryId == null
          : group.categoryId != null && categoryIds.has(group.categoryId)
      ) && (group.enabledCount ?? 0) > 0)
      .map((group) => group.id)
  }
  if (scope?.kind === 'smartView') return []
  if (scope?.kind === 'group') {
    return groups.some((group) => group.id === scope.groupId) ? [scope.groupId] : []
  }
  const selectedIds = scope?.kind === 'custom' ? new Set(scope.groupIds) : legacyGroupIds
  return groups
    .filter((group) => selectedIds.has(group.id) && normalizedSourceRatio(groupRatios[group.id]) > 0)
    .map((group) => group.id)
}

/** 单库生成把历史挂到实际来源库；组合/大类/智能集合不绑定单一 groupId。 */
export function generationHistoryGroupId(
  scope: GenerationSourceScope | null,
  selectedGroupId: number | null,
  mixed: boolean,
) {
  if (mixed) return null
  return scope?.kind === 'group' ? scope.groupId : selectedGroupId
}

export function generationSourceName(
  scope: GenerationSourceScope | null,
  groups: Array<SourceGroup & { name?: string }>,
  categories: SourceCategory[],
  activeGroupCount: number,
  smartViews: Array<{ id: number; name: string }> = [],
) {
  if (scope?.kind === 'category') {
    const categoryName = scope.categoryId === null
      ? '未分类'
      : sourceCategoryPath(categories, scope.categoryId)
    return `${categoryName} · 整个大类`
  }
  if (scope?.kind === 'custom') return `自定义组合 · ${activeGroupCount} 个素材库`
  if (scope?.kind === 'smartView') {
    return smartViews.find((view) => view.id === scope.smartViewId)?.name ?? '智能集合已失效'
  }
  return groups.find((group) => group.id === scope?.groupId)?.name ?? '当前素材库'
}

export function sourceCategoryDescendantIds(categories: SourceCategory[], categoryId: number) {
  const children = new Map<number, number[]>()
  for (const category of categories) {
    if (category.parentId == null) continue
    const siblings = children.get(category.parentId) ?? []
    siblings.push(category.id)
    children.set(category.parentId, siblings)
  }
  const ids = new Set<number>()
  const stack = [categoryId]
  while (stack.length) {
    const currentId = stack.pop()
    if (currentId === undefined || ids.has(currentId)) continue
    ids.add(currentId)
    for (const childId of children.get(currentId) ?? []) stack.push(childId)
  }
  return ids
}

export function sourceCategoryPath(categories: SourceCategory[], categoryId: number) {
  const byId = new Map(categories.map((category) => [category.id, category]))
  const names: string[] = []
  const visited = new Set<number>()
  let current = byId.get(categoryId)
  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    names.unshift(current.name ?? '未命名分类')
    current = current.parentId == null ? undefined : byId.get(current.parentId)
  }
  return names.join(' › ') || '未知大类'
}

function normalizedSourceRatio(value: unknown) {
  const number = Number(value ?? 1)
  return Number.isFinite(number) && number > 0 ? number : 0
}
