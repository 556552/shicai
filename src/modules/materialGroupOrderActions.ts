import { normalizeMaterialGroupOrderIds } from '../../shared/materialGroupOrdering.mjs'
import type { AppSettings } from './appSupport'
import { materialGroupReorder, type MaterialGroupOrderEntry, type MaterialGroupOrderPatch, type MaterialGroupOrderPosition } from './materialGroupOrdering'
import { PINNED_MATERIAL_GROUP_LIMIT_NOTICE, normalizePinnedMaterialGroupIds, prunePinnedMaterialGroupIds, togglePinnedMaterialGroupId } from './materialGroupPinPreference'

export type MaterialGroupOrderSavePatch = MaterialGroupOrderPatch & {
  materialGroupOrderMove?: { sourceId: number; targetId: number; position: MaterialGroupOrderPosition; globalPinnedOrder: boolean }
  materialGroupPinChange?: { groupId: number; pinned: boolean }
  materialGroupOrderRemove?: { groupId: number }
}

export type MaterialGroupOrderActionsOptions = {
  groups: MaterialGroupOrderEntry[]
  settings: AppSettings | null | undefined
  saveSettingsInOrder: (partial: MaterialGroupOrderSavePatch) => Promise<unknown>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
  statusOk: boolean
}

/** 在轮到操作时才读取配置；已保存快照补上 React 尚未提交的状态，连续操作不会互相覆盖。 */
export function createMaterialGroupOrderActions(read: () => MaterialGroupOrderActionsOptions) {
  let queue = Promise.resolve()
  let observed: AppSettings | null | undefined
  let saved: MaterialGroupOrderPatch = {}
  function current() {
    const options = read()
    if (options.settings !== observed) {
      observed = options.settings
      saved = { pinnedMaterialGroupIds: options.settings?.pinnedMaterialGroupIds, materialGroupOrderIds: options.settings?.materialGroupOrderIds }
    }
    return { ...options, settings: saved }
  }
  function enqueue<T>(action: () => Promise<T>) {
    const pending = queue.then(action)
    queue = pending.then(() => undefined, () => undefined)
    return pending
  }
  async function persist(patch: MaterialGroupOrderSavePatch) {
    const response = await read().saveSettingsInOrder(patch)
    const merged = response && typeof response === 'object' && 'settings' in response
      ? response.settings as MaterialGroupOrderPatch | undefined : undefined
    const { settings } = current()
    // 服务器合并结果优先；只返回失效标记的响应沿用本次排序补丁。
    saved = {
      pinnedMaterialGroupIds: merged?.pinnedMaterialGroupIds ?? patch.pinnedMaterialGroupIds ?? settings.pinnedMaterialGroupIds,
      materialGroupOrderIds: merged?.materialGroupOrderIds ?? patch.materialGroupOrderIds ?? settings.materialGroupOrderIds,
    }
  }
  function change(createPatch: (options: ReturnType<typeof current>) => MaterialGroupOrderSavePatch | null, message: string) {
    return enqueue(async () => {
      const options = current()
      if (!options.statusOk) return false
      const patch = createPatch(options)
      if (!patch) return false
      return options.runAction(async () => {
        await persist(patch)
        options.setNotice(message)
      })
    })
  }
  function toggle(groupId: number) {
    return change(({ groups, settings, setNotice }) => {
      if (!groups.some((group) => group.id === groupId)) return null
      const result = togglePinnedMaterialGroupId(prunePinnedMaterialGroupIds(settings.pinnedMaterialGroupIds, groups), groupId)
      if (!result.ok) {
        if (result.reason === 'limit') setNotice(PINNED_MATERIAL_GROUP_LIMIT_NOTICE)
        return null
      }
      return { pinnedMaterialGroupIds: result.ids, materialGroupPinChange: { groupId, pinned: result.pinned } }
    }, '素材库置顶已更新')
  }
  function reorder(sourceId: number, targetId: number, position: MaterialGroupOrderPosition, globalPinnedOrder = false) {
    return change(({ groups, settings }) => {
      const patch = materialGroupReorder(
        groups, sourceId, targetId, position, settings.pinnedMaterialGroupIds, settings.materialGroupOrderIds, globalPinnedOrder,
      )
      return patch && { ...patch, materialGroupOrderMove: { sourceId, targetId, position, globalPinnedOrder } }
    }, '素材库顺序已更新')
  }
  function remove(groupId: number) {
    return enqueue(async () => {
      const { groups, settings } = current()
      const liveIds = new Set(groups.filter((group) => group.id !== groupId).map((group) => group.id))
      const patch: MaterialGroupOrderPatch = {}
      for (const key of ['pinnedMaterialGroupIds', 'materialGroupOrderIds'] as const) {
        const ids = key === 'pinnedMaterialGroupIds' ? normalizePinnedMaterialGroupIds(settings[key]) : normalizeMaterialGroupOrderIds(settings[key])
        const next = ids.filter((id) => liveIds.has(id))
        if (next.length !== ids.length) patch[key] = next
      }
      if (Object.keys(patch).length) await persist({ ...patch, materialGroupOrderRemove: { groupId } })
    })
  }
  return { toggle, reorder, reorderPinned: (sourceId: number, targetId: number, position: MaterialGroupOrderPosition) => reorder(sourceId, targetId, position, true), remove }
}