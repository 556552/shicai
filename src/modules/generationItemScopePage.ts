import { isMaterialGenerationPathUsable } from '../../shared/materialGenerationPath.mjs'
import { canStoreMaterialItems, isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { MaterialCategory, MaterialGroup, MaterialItem, MaterialQueryPayload, PagedResult } from './appSupport'
import { generationSourceGroupIds, type GenerationSourceScope } from './generationSource'

/** 浏览库必须仍在当前来源中；草稿中已选素材由对话框独立保留。 */
export function generationItemScopeBrowse(scope: GenerationSourceScope, groups: MaterialGroup[], categories: MaterialCategory[], preferredGroupId: number | null, query: string) {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const ids = new Set(scope.kind === 'smartView' ? groups.map((group) => group.id)
    : generationSourceGroupIds(scope, groups, categories, {}, new Set()))
  const path = scope.selectionPath
  const pathUsable = isMaterialGenerationPathUsable(path, groups)
  const leaves = pathUsable ? groups.filter((group) => ids.has(group.id) && canStoreMaterialItems(group) && isMaterialGroupUsable(group, byId)) : []
  const groupId = leaves.some((group) => group.id === preferredGroupId) ? preferredGroupId : leaves[0]?.id ?? null
  const source = scope.kind === 'group' ? scope.groupId : scope.kind === 'category' ? scope.categoryId
    : scope.kind === 'smartView' ? scope.smartViewId : scope.groupIds
  const group = groupId === null ? null : byId.get(groupId)
  const key = JSON.stringify([scope.kind, source, path, scope.version, scope.contentScope, scope.includeModules === true, scope.includeDescendants !== false,
    leaves.map((group) => group.id).sort((left, right) => left - right), groupId, query,
    group?.parentGroupId, group?.updatedAt, group?.lastUpdatedAt, group?.itemCount, group?.enabledCount])
  return { leaves, groupId, key }
}

/** 追加和失败重试共用同一分页位置，不能把追加错误重试成第一页。 */
export function generationItemScopePageQuery(groupId: number, query: string, previous: PagedResult<MaterialItem> | null = null): MaterialQueryPayload {
  return { groupId, searchTerm: query, statusFilter: 'enabled', typeFilter: 'all', weightFilter: 'all',
    tagFilter: '', sortMode: 'created_desc', limit: 200, offset: previous?.items.length ?? 0,
    ...(previous?.nextCursor ? { cursor: previous.nextCursor } : {}),
  }
}