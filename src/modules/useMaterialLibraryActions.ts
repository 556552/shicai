import { newMaterialLibraryMode } from './materialLibraryModes'
import type { MaterialGroupCreationOptions } from './materialHierarchyTypes'
import { canContainMaterialGroups, canStoreMaterialItems } from '../../shared/materialHierarchy.mjs'
import type { Dispatch, SetStateAction } from 'react'
import { createMaterialCategoryPinActions } from './materialCategoryPinActions'
import { exportCustomFieldCsv, type CustomFieldImportEntry } from '../customFieldImport'
import type { MaterialFieldSchema } from '../customFields'
import type { MaterialGroupDisplayConfig } from '../displayEngine'
import {
  dateStamp,
  editableDisplayConfig,
  type AppData,
  type AppSettings,
  type ConfirmAction,
  type MaterialCategory,
  type MaterialGroup,
  type MobileView,
} from './appSupport'
import { useMaterialGroupOrderActions } from './useMaterialGroupOrderActions'
import type { useMaterialBackend, useQuoteBackend } from './backendHooks'
import { createMaterialHierarchyActions } from './createMaterialHierarchyActions'
import { loadMaterialLibraryStarterExample } from './createMaterialLibraryStarterExample'
import type { GenerationSourceScope } from './generationSource'
import type { WorkspaceModule } from './workspaceRegistry'

type MaterialLibraryBackend = Pick<ReturnType<typeof useMaterialBackend>,
  | 'addComplexItems'
  | 'addItemsWithFields'
  | 'archiveGroup'
  | 'assignGroupsToCategory'
  | 'copyGroup'
  | 'createGroup'
  | 'setGroupContentMode'
  | 'createMaterialCategory'
  | 'deleteGroup'
  | 'deleteMaterialCategory'
  | 'loadItemsForGroupsPage'
  | 'mergeGroups'
  | 'moveMaterialCategory'
  | 'moveMaterialGroup'
  | 'renameGroup'
  | 'renameMaterialCategory'
  | 'saveGroupDisplayConfig'
  | 'saveGroupFieldSchema'
>

type StarterQuoteBackend = Pick<ReturnType<typeof useQuoteBackend>, 'addQuotes' | 'createQuoteGroup'>

type MaterialLibraryActionSetters = {
  selectQuoteGroup: (groupId: number | null) => void
  setCustomFieldsDialogOpen: Dispatch<SetStateAction<boolean>>
  setGenerationSourceScope: Dispatch<SetStateAction<GenerationSourceScope | null>>
  setGroupDisplayConfigDraft: Dispatch<SetStateAction<{
    groupId: number
    config: MaterialGroupDisplayConfig
  } | null>>
  setMaterialLibraryDialogOpen: Dispatch<SetStateAction<boolean>>
  setMobileView: Dispatch<SetStateAction<MobileView>>
  setPendingDeleteGroup: Dispatch<SetStateAction<MaterialGroup | null>>
}

type MaterialLibraryActionState = {
  activeGroupDisplayConfig: MaterialGroupDisplayConfig | null
  autoDeduplicate: boolean
  data: AppData | null
  materialLibraryGroups: MaterialGroup[]
  mergeTargetGroupId: number | null
  pendingDeleteGroup: MaterialGroup | null
  selectedGroup: MaterialGroup | null
}

type UseMaterialLibraryActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: MaterialLibraryBackend
  persistSettings: (partial: Partial<AppSettings>) => Promise<void>
  saveSettingsInOrder: (partial: Partial<AppSettings>) => Promise<unknown>
  quoteBackend: StarterQuoteBackend
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
  setters: MaterialLibraryActionSetters
  state: MaterialLibraryActionState
  statusOk: boolean
  updateActiveWorkspaceModule: (module: WorkspaceModule) => void
}

/** 管理素材库分类、库级配置、合并归档和新手示例数据。 */
export function useMaterialLibraryActions({
  applyData,
  backend,
  persistSettings,
  saveSettingsInOrder,
  quoteBackend,
  requestConfirm,
  runAction,
  setNotice,
  setters,
  state,
  statusOk,
  updateActiveWorkspaceModule,
}: UseMaterialLibraryActionsOptions) {
  const {
    selectQuoteGroup,
    setCustomFieldsDialogOpen,
    setGenerationSourceScope,
    setGroupDisplayConfigDraft,
    setMaterialLibraryDialogOpen,
    setMobileView,
    setPendingDeleteGroup,
  } = setters
  const {
    activeGroupDisplayConfig,
    autoDeduplicate,
    data,
    materialLibraryGroups,
    mergeTargetGroupId,
    pendingDeleteGroup,
    selectedGroup,
  } = state
  const categoryPins = createMaterialCategoryPinActions({
    categories: data?.categories ?? [], ids: data?.settings.pinnedMaterialCategoryIds,
    saveSettingsInOrder, runAction, setNotice, statusOk,
  })

  const groupOrder = useMaterialGroupOrderActions({
    groups: materialLibraryGroups, settings: data?.settings,
    saveSettingsInOrder, runAction, setNotice, statusOk,
  })

  async function createMaterialGroup(name: string, categoryId: number | null, description = '', options?: MaterialGroupCreationOptions) {
    return runAction(async () => {
      const { openAfterCreate, onCreated, ...creationOptions } = options ?? {}
      const result = await backend.createGroup(name, categoryId, description, { ...creationOptions, contentMode: creationOptions.contentMode ?? newMaterialLibraryMode() })
      applyData(result.data)
      const createdId = result.groupId ?? result.data.activeGroupId
      const created = result.data.groups.find((group) => group.id === createdId)
      if (created && openAfterCreate !== false && canStoreMaterialItems(created)) {
        const scope: GenerationSourceScope = {
          kind: 'group',
          categoryId: created.categoryId ?? categoryId,
          groupId: created.id,
        }
        setGenerationSourceScope(scope)
        await persistSettings({ defaultGroupId: created.id, generationSourceScope: scope })
        // 创建成功后进入新库，后续添加和导入继续复用当前素材库上下文。
        setMaterialLibraryDialogOpen(true)
        setMobileView('materials')
      }
      if (created) onCreated?.(created)
      setNotice(result.message)
    })
  }

  async function createMaterialCategory(name: string, parentId: number | null) {
    let createdCategoryId: number | null = null
    const succeeded = await runAction(async () => {
      const result = await backend.createMaterialCategory(name, parentId)
      createdCategoryId = result.createdCategoryId
        ?? result.data.categories?.find((category) => category.name === name && category.parentId === parentId)?.id
        ?? null
      applyData(result.data)
      setNotice(result.message)
    })
    return succeeded ? createdCategoryId : null
  }

  async function renameMaterialCategory(categoryId: number, name: string) {
    return runAction(async () => {
      const result = await backend.renameMaterialCategory(categoryId, name)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function moveMaterialCategory(categoryId: number, parentId: number | null, beforeCategoryId: number | null = null) {
    return runAction(async () => {
      const result = await backend.moveMaterialCategory(categoryId, parentId, beforeCategoryId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeleteMaterialCategory(category: MaterialCategory) {
    void requestConfirm({
      eyebrow: '删除素材库大类',
      title: category.name,
      description: `删除后，${category.childCount ? `${category.childCount} 个直属子分类会提升一级，` : ''}${category.directGroupCount} 个直属素材库会转移到父分类或“未分类”；素材库和素材不会删除。`,
      confirmText: '删除大类',
      danger: true,
      onConfirm: async () => {
        await runAction(async () => {
          const result = await backend.deleteMaterialCategory(category.id, 'promote')
          applyData(result.data)
          await categoryPins.remove(category.id)
          setNotice(result.message)
        })
      },
    })
  }

  async function assignMaterialGroups(groupIds: number[], categoryId: number | null) {
    return runAction(async () => {
      const result = await backend.assignGroupsToCategory(groupIds, categoryId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function createStarterExampleData() {
    if (!statusOk) return
    await runAction(async () => {
      await loadMaterialLibraryStarterExample({
        applyData,
        backend,
        data,
        persistSettings,
        quoteBackend,
        selectQuoteGroup,
        setGenerationSourceScope,
        setMaterialLibraryDialogOpen,
        setMobileView,
        setNotice,
        updateActiveWorkspaceModule,
      })
    })
  }

  async function renameMaterialGroup(groupId: number, name: string, description?: string) {
    return runAction(async () => {
      const result = await backend.renameGroup(groupId, name, description)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function saveGroupDisplayConfig() {
    if (!selectedGroup || !activeGroupDisplayConfig) return
    await runAction(async () => {
      const displayConfig = editableDisplayConfig(activeGroupDisplayConfig)
      const result = await backend.saveGroupDisplayConfig(selectedGroup.id, displayConfig)
      setGroupDisplayConfigDraft(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function saveGroupFieldSchema(fieldSchema: MaterialFieldSchema) {
    if (!selectedGroup) return
    await runAction(async () => {
      const result = await backend.saveGroupFieldSchema(selectedGroup.id, fieldSchema)
      applyData(result.data)
      setCustomFieldsDialogOpen(false)
      setNotice(result.message)
    })
  }

  async function importCustomFieldEntries(entries: CustomFieldImportEntry[], fieldSchema: MaterialFieldSchema) {
    if (!selectedGroup) return
    await runAction(async () => {
      await backend.saveGroupFieldSchema(selectedGroup.id, fieldSchema)
      const result = await backend.addItemsWithFields(selectedGroup.id, entries, autoDeduplicate)
      applyData(result.data)
      setCustomFieldsDialogOpen(false)
      setNotice(result.message)
    })
  }

  async function exportCurrentGroupCustomFields() {
    if (!selectedGroup) return
    await runAction(async () => {
      const parts: BlobPart[] = []
      let cursor: string | null = null
      let count = 0
      let bytes = 0
      do {
        const page = await backend.loadItemsForGroupsPage([selectedGroup.id], true, cursor)
        const csv = exportCustomFieldCsv(page.items, selectedGroup.fieldSchema, parts.length === 0)
        const part = new Blob([parts.length ? (page.items.length ? `\r\n${csv}` : '') : csv])
        count += page.items.length
        bytes += part.size
        if (count > page.limits.items || bytes > page.limits.bytes) throw new Error('导出内容超过读取预算，请缩小范围或调整服务端素材集合预算')
        parts.push(part)
        cursor = page.nextCursor
      } while (cursor)
      const fileName = `${selectedGroup.name}-自定义字段-${dateStamp()}.csv`
      const { downloadClipboardBlob } = await import('./sourceArtifactDownload')
      downloadClipboardBlob(new Blob(parts, { type: 'text/csv;charset=utf-8' }), fileName)
      setNotice(`已导出 ${count} 条素材：${fileName}`)
    })
  }

  async function confirmDeleteGroup() {
    if (!pendingDeleteGroup) return
    const deletedGroupId = pendingDeleteGroup.id
    await runAction(async () => {
      const result = await backend.deleteGroup(deletedGroupId)
      setPendingDeleteGroup(null)
      applyData(result.data)
      await groupOrder.remove(deletedGroupId)
      setNotice(result.message)
    })
  }

  async function copyMaterialGroup(group = selectedGroup) {
    if (!group) return
    await runAction(async () => {
      const result = await backend.copyGroup(group.id)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function archiveMaterialGroup(group = selectedGroup) {
    if (!group) return
    await runAction(async () => {
      const result = await backend.archiveGroup(group.id, true)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function restoreArchivedMaterialGroup(id: number) {
    return runAction(async () => {
      const result = await backend.archiveGroup(id, false)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestArchiveGroup(group = selectedGroup) {
    if (!group) return
    void requestConfirm({
      eyebrow: '归档素材库',
      title: group.name,
      description: canContainMaterialGroups(group) ? '归档后本库及全部下级暂停生成和导入，保留各子库原有的归档状态。' : '归档后从当前列表隐藏，素材和历史记录保留，可在“已归档”中恢复。',
      confirmText: '确认归档',
      danger: true,
      onConfirm: () => archiveMaterialGroup(group),
    })
  }

  async function mergeSelectedGroup() {
    if (!selectedGroup || mergeTargetGroupId === null) return
    await runAction(async () => {
      const result = await backend.mergeGroups([selectedGroup.id], mergeTargetGroupId, true)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestMergeSelectedGroup() {
    if (!selectedGroup || mergeTargetGroupId === null) return
    const target = materialLibraryGroups.find((group) => group.id === mergeTargetGroupId)
    void requestConfirm({
      eyebrow: '合并素材库',
      title: `${selectedGroup.name} -> ${target?.name ?? mergeTargetGroupId}`,
      description: '合并会把当前素材库的素材移动到目标素材库，并归档当前素材库。',
      confirmText: '确认合并',
      danger: true,
      onConfirm: mergeSelectedGroup,
    })
  }

  return {
    assignMaterialGroups,
    confirmDeleteGroup,
    copyMaterialGroup,
    createMaterialCategory,
    createMaterialGroup,
    createStarterExampleData,
    exportCurrentGroupCustomFields,
    importCustomFieldEntries,
    moveMaterialCategory,
    ...createMaterialHierarchyActions({ applyData, backend, runAction, setNotice }),
    renameMaterialCategory,
    renameMaterialGroup,
    requestArchiveGroup,
    restoreArchivedMaterialGroup,
    requestDeleteMaterialCategory,
    requestMergeSelectedGroup,
    saveGroupDisplayConfig,
    saveGroupFieldSchema,
    togglePinnedMaterialGroup: groupOrder.toggle,
    reorderMaterialGroup: groupOrder.reorder,
    reorderPinnedMaterialGroup: groupOrder.reorderPinned,
    togglePinnedMaterialCategory: categoryPins.toggle,
  }
}