import { isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { GenerationRuleSnapshot } from './appSupport'
import type { ExtendedOutputFormat } from '../random'
import type { GenerationSelectionPath } from './generationSelectionPath'

export type GenerationItemSelection = { mode: 'all' } | { mode: 'selected'; itemIds: number[] }

export type { GenerationSelectionPath } from './generationSelectionPath'

type GenerationSourceOptions = {
  includeDescendants?: boolean
  includeModules?: boolean
  itemSelection?: GenerationItemSelection
  selectionPath?: GenerationSelectionPath
}

export type GenerationSourceScope = (
  | { kind: 'group'; categoryId: number | null; groupId: number }
  | { kind: 'category'; categoryId: number | null }
  | { kind: 'custom'; groupIds: number[] }
  | { kind: 'smartView'; smartViewId: number }
) & GenerationSourceOptions

export type GenerationPreset = {
  id: number
  name: string
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  includeIndex: boolean
  sourceScope?: GenerationSourceScope | null
  ruleSnapshot?: GenerationRuleSnapshot | null
  createdAt: string
  updatedAt: string
}

type SourceGroup = { id: number; categoryId?: number | null; enabledCount?: number; parentGroupId?: number | null; contentMode?: 'direct' | 'modules'; archived?: boolean; deletedAt?: string | null }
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
  const options = normalizeSourceOptions(source)
  const knownGroupIds = new Set(groups.map((group) => group.id))
  const fallbackGroup = groups.find((group) => group.id === fallbackGroupId) ?? groups[0] ?? null
  if (source?.kind === 'group') {
    const groupId = Number(source.groupId)
    const group = groups.find((entry) => entry.id === groupId)
    if (group) return { ...options, kind: 'group', categoryId: group.categoryId ?? null, groupId: group.id }
  }
  if (source?.kind === 'category') {
    const categoryId = source.categoryId === null ? null : Number(source.categoryId)
    if (categoryId === null || (Number.isSafeInteger(categoryId) && categoryId > 0 && categories.some((category) => category.id === categoryId))) {
      return { ...options, kind: 'category', categoryId }
    }
  }
  if (source?.kind === 'custom') {
    const groupIds = Array.isArray(source.groupIds)
      ? [...new Set(source.groupIds.map(Number).filter((id) => knownGroupIds.has(id)))]
      : []
    return { ...options, kind: 'custom', groupIds }
  }
  if (source?.kind === 'smartView') {
    const smartViewId = Number(source.smartViewId)
    if (Number.isSafeInteger(smartViewId) && smartViewId > 0) return { ...options, kind: 'smartView', smartViewId }
  }
  // 显式候选和层级路径失效时不能悄悄改抽默认库。
  if (options.itemSelection?.mode === 'selected' || options.selectionPath) return null
  return fallbackGroup
    ? { kind: 'group', categoryId: fallbackGroup.categoryId ?? null, groupId: fallbackGroup.id }
    : null
}

/** 复用已保存的规则必须保留完整来源，不能回退默认库或静默缩小自定义范围。 */
export function restoreGenerationSourceScope(value: unknown, groups: SourceGroup[], categories: SourceCategory[] = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as GenerationSourceScope
  const byId = new Map(groups.map((group) => [group.id, group]))
  const usable = (id: number) => isMaterialGroupUsable(byId.get(id), byId)
  if (source.kind === 'group' && !usable(source.groupId)) return null
  if (source.kind === 'custom' && (!Array.isArray(source.groupIds) || !source.groupIds.length || source.groupIds.some((id) => !usable(id)))) return null
  if (source.kind === 'category' && source.categoryId !== null && !categories.some((category) => category.id === source.categoryId)) return null
  if (!['group', 'custom', 'category', 'smartView'].includes(source.kind)) return null
  const path = source.selectionPath
  if (path && (!usable(path.libraryId) || (path.moduleId != null && !usable(path.moduleId))
    || [path.libraryCandidateIds, path.moduleCandidateIds].some((ids) => ids !== undefined && (!Array.isArray(ids) || ids.some((id) => !usable(id)))))) return null
  const normalized = normalizeGenerationSourceScope(source, groups, categories)
  return normalized?.kind === source.kind ? normalized : null
}

/** applyData 时组合/大类/智能集合保持用户选择；单库范围跟当前库和已持久化设置对齐。 */
export function resolveGenerationSourceScopeOnApply(
  current: GenerationSourceScope | null,
  settingsScope: unknown,
  groups: SourceGroup[],
  categories: SourceCategory[],
  activeGroupId: number | null,
) {
  const explicit = current ?? (settingsScope && typeof settingsScope === 'object' && !Array.isArray(settingsScope)
    ? settingsScope as GenerationSourceScope : null)
  // 已选条目或完整层级路径失效时保留原范围，交由可用池校验提示；不能变回默认全库。
  if (explicit && (explicit.itemSelection?.mode === 'selected' || explicit.selectionPath)) {
    return normalizeGenerationSourceScope(explicit, groups, categories, activeGroupId) ?? explicit
  }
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
  const byId = new Map(groups.map((group) => [group.id, group]))
  const usableGroups = groups.filter((group) => isMaterialGroupUsable(group, byId))
  const leafGroups = (roots: SourceGroup[]) => {
    const ids = new Set(roots.map((group) => group.id))
    return usableGroups.filter((group) => (
      ids.has(group.id) && group.contentMode !== 'modules'
    ) || (scope?.includeModules === true && group.parentGroupId != null && ids.has(group.parentGroupId)))
  }
  if (scope?.kind === 'category') {
    const categoryIds = scope.categoryId === null ? null : scope.includeDescendants === false
      ? new Set([scope.categoryId]) : sourceCategoryDescendantIds(categories, scope.categoryId)
    const roots = usableGroups.filter((group) => group.parentGroupId == null && (
      categoryIds === null ? group.categoryId == null : group.categoryId != null && categoryIds.has(group.categoryId)
    ))
    return leafGroups(roots).filter((group) => (group.enabledCount ?? 0) > 0).map((group) => group.id)
  }
  if (scope?.kind === 'smartView') return []
  if (scope?.kind === 'group') return leafGroups(usableGroups.filter((group) => group.id === scope.groupId)).map((group) => group.id)
  const selectedIds = scope?.kind === 'custom' ? new Set(scope.groupIds) : legacyGroupIds
  return leafGroups(usableGroups.filter((group) => selectedIds.has(group.id) && normalizedSourceRatio(groupRatios[group.id]) > 0))
    .filter((group) => normalizedSourceRatio(groupRatios[group.id]) > 0).map((group) => group.id)
}

/** 父库显式合池与分类/组合共用多库流程，页面、执行器和历史使用同一判定。 */
export function isMixedGenerationSource(scope: GenerationSourceScope | null) {
  return scope !== null && (scope.kind !== 'group' || scope.includeModules === true)
}

/** 单库生成把历史挂到实际来源库；组合/大类/智能集合不绑定单一 groupId。 */
export function generationHistoryGroupId(
  scope: GenerationSourceScope | null,
  selectedGroupId: number | null,
  mixed: boolean,
) {
  if (mixed || isMixedGenerationSource(scope)) return null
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
    return `${categoryName} · 整个大类${scope.includeModules ? '（含模块）' : ''}`
  }
  if (scope?.kind === 'custom') return `自定义组合 · ${activeGroupCount} 个素材库`
  if (scope?.kind === 'smartView') {
    return smartViews.find((view) => view.id === scope.smartViewId)?.name ?? '智能集合已失效'
  }
  const group = groups.find((entry) => entry.id === scope?.groupId)
  const parent = groups.find((entry) => entry.id === group?.parentGroupId)
  if (parent) return `${parent.name ?? '素材库'} › ${group?.name ?? '模块'}`
  if (scope?.includeModules && group?.contentMode === 'modules') return `${group.name ?? '素材库'} · 全部模块素材`
  return group?.name ?? '当前素材库'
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


function normalizeSourceOptions(source: Record<string, unknown> | null): GenerationSourceOptions {
  if (!source) return {}
  const selection = source.itemSelection as Record<string, unknown> | undefined
  const selectedIds = (value: unknown) => Array.isArray(value)
    ? [...new Set(value.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))] : []
  const path = source.selectionPath as GenerationSelectionPath | undefined
  return {
    ...(typeof source.includeDescendants === 'boolean' ? { includeDescendants: source.includeDescendants } : {}),
    ...(typeof source.includeModules === 'boolean' ? { includeModules: source.includeModules } : {}),
    ...(selection?.mode === 'selected' ? { itemSelection: { mode: 'selected' as const, itemIds: selectedIds(selection.itemIds) } }
      : selection?.mode === 'all' ? { itemSelection: { mode: 'all' as const } } : {}),
    ...(path && Number.isSafeInteger(path.libraryId) && path.libraryId > 0 ? { selectionPath: {
      ...path,
      categoryId: path.categoryId == null ? null : Number(path.categoryId),
      ...Object.fromEntries(['libraryCandidateIds', 'moduleCandidateIds', 'libraryDrawnIds', 'moduleDrawnIds']
        .filter((key) => Array.isArray(path[key as keyof GenerationSelectionPath]))
        .map((key) => [key, key.includes('Drawn')
          ? (path[key as keyof GenerationSelectionPath] as number[]).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0)
          : selectedIds(path[key as keyof GenerationSelectionPath])])),
    } } : {}),
  }
}
