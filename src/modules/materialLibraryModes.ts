import { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex } from '../../shared/materialHierarchy.mjs'
import { offlineQueueScope } from './offlineQueueScope'
import type { MaterialGroup } from './appSupport'

export type MaterialLibraryMode = 'direct' | 'modules' | 'mixed'
export type MaterialLibraryModeChange = (id: number, mode: MaterialLibraryMode, expectedMode: MaterialLibraryMode, requestId: string) => Promise<boolean>
export const MATERIAL_LIBRARY_MODES = [
  { value: 'mixed', label: '素材与子库', description: '可保存素材，也可继续创建子素材库' },
  { value: 'direct', label: '仅保存素材', description: '专门存放素材，不创建子库' },
  { value: 'modules', label: '仅包含子库', description: '用于组织子素材库，本库不直接保存素材' },
] as const

/** 仅控制新界面默认值，不改变旧库或省略 contentMode 的接口语义。 */
export function newMaterialLibraryMode(intent: 'items' | 'children' | 'any' = 'any'): MaterialLibraryMode {
  let mode: MaterialLibraryMode = 'mixed'
  try {
    const saved = window.localStorage.getItem(`material-library-create-mode:${offlineQueueScope()}`)
    if (MATERIAL_LIBRARY_MODES.some((entry) => entry.value === saved)) mode = saved as MaterialLibraryMode
  } catch { /* 私密浏览继续使用产品默认值。 */ }
  if (intent === 'items' && !canStoreMaterialItems({ contentMode: mode }) || intent === 'children' && !canContainMaterialGroups({ contentMode: mode })) return 'mixed'
  return mode
}

export function rememberMaterialLibraryMode(mode: MaterialLibraryMode) {
  try { window.localStorage.setItem(`material-library-create-mode:${offlineQueueScope()}`, mode) } catch { /* 默认偏好保存失败不阻止新建。 */ }
}

export function materialLibraryCountLabel(group: MaterialGroup, compact = false) {
  // 浏览时只显示总量和差异，完整统计仍供详情提示使用。
  if (compact) {
    const nested = canContainMaterialGroups(group)
    const total = nested ? group.aggregateItemCount ?? group.itemCount : group.itemCount
    const children = group.moduleCount ?? 0
    const unavailable = !nested && group.enabledCount != null && group.enabledCount < total
    return `${total} 条素材${children ? ` · ${children} 个子库` : ''}${unavailable ? ` · ${group.enabledCount} 可用` : ''}`
  }
  if (!canContainMaterialGroups(group)) return `${group.enabledCount ?? 0} 可用 / ${group.itemCount} 条素材`
  return `${group.moduleCount ?? 0} 个子库 · ${canStoreMaterialItems(group) ? `本库 ${group.itemCount} 条 · ` : ''}共 ${group.aggregateItemCount ?? 0} 条素材`
}

/** 导入、文件移动共用可写目标及完整父库路径，容器只用于组织而不接收素材。 */
export function writableMaterialLibraryTargets<T extends { id: number; name: string; parentGroupId?: number | null; contentMode?: MaterialLibraryMode; archived?: boolean }>(groups: readonly T[]) {
  const hierarchy = createMaterialGroupIndex(groups)
  return groups.filter((group) => canStoreMaterialItems(group) && hierarchy.isUsable(group.id)).map((group) => ({
    ...group, path: hierarchy.pathIds(group.id).map((id) => hierarchy.byId.get(id)?.name).filter(Boolean).join(' › '),
  }))
}