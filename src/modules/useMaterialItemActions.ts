import type { Dispatch, SetStateAction } from 'react'
import { mergeTaggedText } from '../importPreview'
import { offlineQueueScope } from './offlineQueueScope'
import { confirmedMaterialPatch, normalizeMaterialMetaPatch } from './materialMutationPatch'
import {
  materialTypeLabel,
  normalizeTagInput,
  normalizedWeight,
  type AppData,
  type ConfirmAction,
  type MaterialDetailViewer,
  type MaterialGroup,
  type MaterialItem,
  type MaterialItemMetaPatch,
} from './appSupport'
import type { useMaterialBackend } from './backendHooks'
import type { useOfflineEditQueue } from './useOfflineEditQueue'

type MaterialItemBackend = Pick<ReturnType<typeof useMaterialBackend>,
  | 'batchDeleteItems'
  | 'batchReplaceItems'
  | 'batchUpdateItems'
  | 'batchUpdateItemWeights'
  | 'clearGroupItems'
  | 'deleteItem'
  | 'moveItems'
  | 'moveItemsToNewGroup'
  | 'updateItem'
  | 'updateItemMeta'
>

/** 移动成功后保留独立回执；选择清空或切换素材库不会丢失结果。 */
export type MaterialMoveReceipt = {
  count: number
  source: MaterialGroup
  target: MaterialGroup
}

type MaterialItemOfflineEdits = Pick<ReturnType<typeof useOfflineEditQueue>, 'runMutation'>

type MaterialItemActionSetters = {
  setBatchReplaceFind: Dispatch<SetStateAction<string>>
  setBatchReplaceValue: Dispatch<SetStateAction<string>>
  setBatchTagValue: Dispatch<SetStateAction<string>>
  setBatchWeightValue: Dispatch<SetStateAction<string>>
  setEditingItemId: Dispatch<SetStateAction<number | null>>
  setMaterialDetailViewer: Dispatch<SetStateAction<MaterialDetailViewer | null>>
  setMoveNewGroupName: Dispatch<SetStateAction<string>>
  setPendingBatchDeleteIds: Dispatch<SetStateAction<number[]>>
  setPendingClearGroup: Dispatch<SetStateAction<MaterialGroup | null>>
  setSelectedItemIds: Dispatch<SetStateAction<Set<number>>>
}

type MaterialItemActionState = {
  batchReplaceFind: string
  batchReplaceValue: string
  batchTagValue: string
  batchWeightValue: string
  browserMode: boolean
  currentItems: MaterialItem[]
  filteredItems: MaterialItem[]
  isOnline: boolean
  moveNewGroupName: string
  moveTargetGroupId: number | null
  pendingBatchDeleteIds: number[]
  pendingClearGroup: MaterialGroup | null
  selectedGroup: MaterialGroup | null
  selectedGroupId: number | null
  selectedItemIds: Set<number>
}

type UseMaterialItemActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: MaterialItemBackend
  offlineEdits: MaterialItemOfflineEdits
  patchOfflineMaterialItem: (id: number, patch: Partial<MaterialItem>) => void
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
  setUndoableBatchNotice: (message: string) => void
  setters: MaterialItemActionSetters
  state: MaterialItemActionState
}

/** 管理素材条目的在线/离线编辑、批量操作和删除确认。 */
export function useMaterialItemActions({
  applyData,
  backend,
  offlineEdits,
  patchOfflineMaterialItem,
  requestConfirm,
  runAction,
  setNotice,
  setUndoableBatchNotice,
  setters,
  state,
}: UseMaterialItemActionsOptions) {
  const {
    setBatchReplaceFind,
    setBatchReplaceValue,
    setBatchTagValue,
    setBatchWeightValue,
    setEditingItemId,
    setMoveNewGroupName,
    setPendingBatchDeleteIds,
    setPendingClearGroup,
    setSelectedItemIds,
  } = setters
  const {
    batchReplaceFind,
    batchReplaceValue,
    batchTagValue,
    batchWeightValue,
    browserMode,
    currentItems,
    filteredItems,
    isOnline,
    moveNewGroupName,
    moveTargetGroupId,
    pendingBatchDeleteIds,
    pendingClearGroup,
    selectedGroup,
    selectedGroupId,
    selectedItemIds,
  } = state

  async function saveItem(id: number, enabled: boolean, draftValue: string, draftWeight: number) {
    if (!draftValue.trim()) return
    const item = currentItems.find((current) => current.id === id)
    if (!item) return
    const value = draftValue
    const weight = normalizedWeight(draftWeight)
    await offlineEdits.runMutation({
      target: 'material',
      command: 'update_item',
      payload: { id, value, enabled, weight },
      description: '素材编辑',
      entityKey: `material:${id}`,
      expectedRevision: item.revision,
      ancestor: { ...item },
    }, async (requestId) => {
      const result = await backend.updateItem(id, value, enabled, weight, item.revision, requestId)
      setEditingItemId(null)
      applyData(result.data)
      setNotice(result.message)
    }, () => {
      setEditingItemId(null)
      patchOfflineMaterialItem(id, { value, enabled, weight })
    })
  }

  async function toggleItem(item: MaterialItem) {
    const scope = offlineQueueScope()
    const enabled = !item.enabled
    await offlineEdits.runMutation({
      target: 'material',
      command: 'update_item',
      payload: { id: item.id, value: item.value, enabled, weight: item.weight },
      description: enabled ? '启用素材' : '停用素材',
      entityKey: `material:${item.id}`,
      expectedRevision: item.revision,
      ancestor: { ...item },
    }, async (requestId) => {
      const result = await backend.updateItem(
        item.id,
        item.value,
        enabled,
        item.weight,
        item.revision,
        requestId,
      )
      if (offlineQueueScope() !== scope) return
      patchOfflineMaterialItem(item.id, confirmedMaterialPatch(result, item.id, { enabled }))
      setNotice(result.message)
    }, () => {
      patchOfflineMaterialItem(item.id, { enabled })
    }, { blocking: false })
  }

  async function updateMaterialMeta(item: MaterialItem, inputPatch: MaterialItemMetaPatch) {
    const patch = normalizeMaterialMetaPatch(inputPatch)
    const scope = offlineQueueScope()
    await offlineEdits.runMutation({
      target: 'material',
      command: 'update_item_meta',
      payload: { id: item.id, ...patch },
      description: '素材收藏或信息',
      entityKey: `material:${item.id}`,
      expectedRevision: item.revision,
      ancestor: { ...item },
    }, async (requestId) => {
      const result = await backend.updateItemMeta(item.id, patch, item.revision, requestId)
      if (offlineQueueScope() !== scope) return
      patchOfflineMaterialItem(item.id, confirmedMaterialPatch(result, item.id, patch))
      setNotice(result.message)
    }, () => {
      patchOfflineMaterialItem(item.id, patch)
    }, { blocking: false })
  }

  async function deleteItem(item: MaterialItem) {
    await runAction(async () => {
      const result = await backend.deleteItem(item.id)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeleteItem(item: MaterialItem) {
    void requestConfirm({
      eyebrow: '删除素材',
      title: item.title || item.value.split(/\r\n|\r|\n/)[0] || materialTypeLabel(item),
      description: '确认删除这条素材？已有历史记录会保留，但素材列表中将不再显示。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteItem(item),
    })
  }

  function toggleSelectItem(id: number) {
    setSelectedItemIds((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  function selectAllFilteredItems() {
    setSelectedItemIds(new Set(filteredItems.map((item) => item.id)))
  }

  async function batchUpdateItems(enabled: boolean) {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    await runAction(async () => {
      const result = await backend.batchUpdateItems(ids, enabled, selectedGroupId)
      setSelectedItemIds(new Set())
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  async function batchReplaceItems() {
    const ids = [...selectedItemIds]
    const findText = batchReplaceFind.trim()
    if (!ids.length || !findText) return null
    let receipt: { checkedCount: number; updatedCount?: number } | null = null
    const success = await runAction(async () => {
      const result = await backend.batchReplaceItems(ids, selectedGroupId, findText, batchReplaceValue)
      const counts = result as typeof result & { checkedCount?: number; updatedCount?: number }
      receipt = { checkedCount: counts.checkedCount ?? ids.length, updatedCount: counts.updatedCount }
      setSelectedItemIds(new Set())
      setBatchReplaceFind('')
      setBatchReplaceValue('')
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
    return success ? receipt : null
  }

  async function batchUpdateItemWeights() {
    const ids = [...selectedItemIds]
    const weight = Number(batchWeightValue)
    if (!ids.length || !Number.isFinite(weight)) {
      setNotice('请输入有效权重')
      return
    }
    if (browserMode && !isOnline) {
      const items = currentItems.filter((item) => selectedItemIds.has(item.id))
      let queuedCount = 0
      for (const item of items) {
        const queued = await offlineEdits.runMutation({
          target: 'material',
          command: 'update_item',
          payload: {
            id: item.id,
            value: item.value,
            enabled: item.enabled,
            weight,
          },
          description: '素材权重',
          entityKey: `material:${item.id}`,
          expectedRevision: item.revision,
          ancestor: { ...item },
        }, async (requestId) => {
          await backend.updateItem(
            item.id,
            item.value,
            item.enabled,
            weight,
            item.revision,
            requestId,
          )
        }, () => {
          patchOfflineMaterialItem(item.id, { weight })
        })
        if (queued) queuedCount += 1
      }
      setSelectedItemIds(new Set())
      setBatchWeightValue('')
      setNotice(`已离线暂存 ${queuedCount} 条素材权重修改`)
      return
    }
    await runAction(async () => {
      const result = await backend.batchUpdateItemWeights(ids, selectedGroupId, weight)
      setSelectedItemIds(new Set())
      setBatchWeightValue('')
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  function requestBatchDeleteItems() {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    setPendingBatchDeleteIds(ids)
  }

  async function confirmBatchDeleteItems() {
    const ids = pendingBatchDeleteIds
    if (!ids.length) return
    await runAction(async () => {
      const result = await backend.batchDeleteItems(ids, selectedGroupId)
      setPendingBatchDeleteIds([])
      setSelectedItemIds(new Set())
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  async function moveSelectedItems() {
    const ids = [...selectedItemIds]
    if (!ids.length || moveTargetGroupId === null) return null
    let receipt: MaterialMoveReceipt | null = null
    const succeeded = await runAction(async () => {
      const result = await backend.moveItems(ids, moveTargetGroupId, selectedGroupId)
      const count = (result as typeof result & { movedCount?: number }).movedCount
      const source = result.data?.groups.find((group) => group.id === selectedGroupId)
      const target = result.data?.groups.find((group) => group.id === moveTargetGroupId)
      // 仅使用服务端实际改动数和库统计，旧端没有回执时仍保留原有成功通知。
      if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 && source && target) receipt = { count, source, target }
      setSelectedItemIds(new Set())
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
    return succeeded ? receipt : null
  }

  async function moveSelectedItemsToNewGroup() {
    const ids = [...selectedItemIds]
    const name = moveNewGroupName.trim()
    if (!ids.length || !name) return null
    let receipt: MaterialMoveReceipt | null = null
    const succeeded = await runAction(async () => {
      const result = await backend.moveItemsToNewGroup(ids, selectedGroupId, name)
      const moved = result as typeof result & { movedCount?: number; targetGroupId?: number }
      const source = result.data?.groups.find((group) => group.id === selectedGroupId)
      const target = result.data?.groups.find((group) => group.id === moved.targetGroupId)
      if (typeof moved.movedCount === 'number' && Number.isSafeInteger(moved.movedCount) && moved.movedCount >= 0 && source && target) receipt = { count: moved.movedCount, source, target }
      setSelectedItemIds(new Set())
      setMoveNewGroupName('')
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
    return succeeded ? receipt : null
  }

  async function tagSelectedItems() {
    const rawTags = batchTagValue.trim().split(/[,，、;；/\s]+/).filter(Boolean)
    const normalizedTags = rawTags.map(normalizeTagInput)
    // 先完整校验，避免非法标签夹在有效项中时发生部分写入。
    if (normalizedTags.some((tag) => !tag)) {
      setNotice('标签格式无效：每个标签限 1～32 个汉字、字母、数字、下划线或短横线，可用逗号或空格分隔')
      return
    }
    const tags = [...new Set(normalizedTags)]
    const items = currentItems.filter((item) => selectedItemIds.has(item.id))
    const textItems = items.filter((item) => item.itemType === 'text')
    if (!tags.length || !textItems.length) {
      setNotice(tags.length ? '请选择文本素材后再打标签' : '请输入标签')
      return
    }
    let updatedCount = 0
    const incomingTags = tags.map((tag) => `#${tag}`).join(' ')
    for (const item of textItems) {
      const nextValue = mergeTaggedText(item.value, incomingTags)
      if (nextValue.trim() === item.value.trim()) continue
      const updated = await offlineEdits.runMutation({
        target: 'material',
        command: 'update_item',
        payload: {
          id: item.id,
          value: nextValue,
          enabled: item.enabled,
          weight: item.weight,
        },
        description: '素材标签',
        entityKey: `material:${item.id}`,
        expectedRevision: item.revision,
        ancestor: { ...item },
      }, async (requestId) => {
        const result = await backend.updateItem(
          item.id,
          nextValue,
          item.enabled,
          item.weight,
          item.revision,
          requestId,
        )
        applyData(result.data)
      }, () => {
        patchOfflineMaterialItem(item.id, { value: nextValue })
      })
      if (!updated) {
        // 部分成功无需回滚；保留草稿与选择，重试时合并标签会跳过已完成项。
        setNotice(`标签未全部更新${updatedCount ? `（已更新 ${updatedCount} 条）` : ''}，已保留选择和输入，请重试`)
        return
      }
      updatedCount += 1
    }
    setSelectedItemIds(new Set())
    setBatchTagValue('')
    const skippedCount = items.length - textItems.length
    setUndoableBatchNotice(`已给 ${updatedCount} 条素材打标签${skippedCount ? `，跳过 ${skippedCount} 条复杂素材` : ''}`)
  }

  function requestClearGroupItems() {
    if (selectedGroupId === null) return
    if (selectedItemIds.size) {
      requestBatchDeleteItems()
      return
    }
    if (selectedGroup) setPendingClearGroup(selectedGroup)
  }

  async function confirmClearGroupItems() {
    if (!pendingClearGroup) return
    await runAction(async () => {
      const result = await backend.clearGroupItems(pendingClearGroup.id)
      setPendingClearGroup(null)
      applyData(result.data)
      setUndoableBatchNotice(result.message)
    })
  }

  return {
    batchReplaceItems,
    batchUpdateItems,
    batchUpdateItemWeights,
    confirmBatchDeleteItems,
    confirmClearGroupItems,
    moveSelectedItems,
    moveSelectedItemsToNewGroup,
    requestBatchDeleteItems,
    requestClearGroupItems,
    requestDeleteItem,
    saveItem,
    selectAllFilteredItems,
    tagSelectedItems,
    toggleItem,
    toggleSelectItem,
    updateMaterialMeta,
  }
}