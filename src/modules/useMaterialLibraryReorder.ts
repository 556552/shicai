import { useReorderableList } from '../ui/useReorderableList'
import { materialGroupOrderScope, type MaterialGroupOrderEntry, type MaterialGroupOrderPosition } from './materialGroupOrdering'
import type { MaterialLibraryViewPreference } from './materialLibraryView'

export type MaterialLibraryReorderAction = (sourceId: number, targetId: number, position: MaterialGroupOrderPosition) => Promise<boolean>

type Options = {
  visibleGroups: readonly MaterialGroupOrderEntry[]
  pinnedIds: ReadonlySet<number>
  preference: MaterialLibraryViewPreference
  disabled: boolean
  onReorder: MaterialLibraryReorderAction
}

/** 目录只提供可见拖动目标，保存时仍按完整素材库顺序计算。 */
export function useMaterialLibraryReorder({ visibleGroups, pinnedIds, preference, disabled, onReorder }: Options) {
  const nodes = visibleGroups.map((group) => ({
    key: String(group.id),
    parentKey: `${materialGroupOrderScope(group)}:${pinnedIds.has(group.id)}`,
  }))
  const reorder = useReorderableList(nodes, (source, target, position) => {
    void onReorder(Number(source), Number(target), position)
  }, undefined, disabled || preference.sort !== 'manual', preference.view === 'list' ? 'vertical' : 'grid')
  return { ...reorder, nodes }
}