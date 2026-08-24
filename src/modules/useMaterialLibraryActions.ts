import type { Dispatch, SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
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
import {
  PINNED_MATERIAL_GROUP_LIMIT_NOTICE,
  normalizePinnedMaterialGroupIds,
  prunePinnedMaterialGroupIds,
  togglePinnedMaterialGroupId,
} from './materialGroupPinPreference'
import type { useMaterialBackend, useQuoteBackend } from './backendHooks'
import type { GenerationSourceScope } from './generationSource'
import {
  STARTER_MATERIAL_EXAMPLES,
  STARTER_MATERIAL_GROUP_NAME,
  STARTER_QUOTE_GROUP_NAME,
  STARTER_QUOTE_LINES,
} from './userExperience'
import type { WorkspaceModule } from './workspaceRegistry'

type MaterialLibraryBackend = Pick<ReturnType<typeof useMaterialBackend>,
  | 'addComplexItems'
  | 'addItemsWithFields'
  | 'archiveGroup'
  | 'assignGroupsToCategory'
  | 'copyGroup'
  | 'createGroup'
  | 'createMaterialCategory'
  | 'deleteGroup'
  | 'deleteMaterialCategory'
  | 'loadItemsForGroups'
  | 'mergeGroups'
  | 'moveMaterialCategory'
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

  async function createMaterialGroup(name: string, categoryId: number | null) {
    return runAction(async () => {
      const result = await backend.createGroup(name, categoryId)
      applyData(result.data)
      const createdId = result.data.activeGroupId
      const created = result.data.groups.find((group) => group.id === createdId)
      if (created) {
        const scope: GenerationSourceScope = {
          kind: 'group',
          categoryId: created.categoryId ?? categoryId,
          groupId: created.id,
        }
        setGenerationSourceScope(scope)
        await persistSettings({ defaultGroupId: created.id, generationSourceScope: scope })
      }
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
      let nextData = data
      if (!nextData) throw new Error('数据尚未加载完成')
      let materialGroup = nextData.groups.find((group) => group.name === STARTER_MATERIAL_GROUP_NAME)
      if (!materialGroup) {
        const created = await backend.createGroup(STARTER_MATERIAL_GROUP_NAME)
        materialGroup = created.data.groups.find((group) => group.name === STARTER_MATERIAL_GROUP_NAME)
          ?? created.data.groups.find((group) => group.id === created.data.activeGroupId)
      }
      if (!materialGroup) throw new Error('示例素材库创建失败')

      const savedMaterials = await backend.addComplexItems(materialGroup.id, STARTER_MATERIAL_EXAMPLES, true)
      nextData = savedMaterials.data

      let quoteGroup = nextData.quoteGroups.find((group) => group.name === STARTER_QUOTE_GROUP_NAME)
      if (!quoteGroup) {
        const createdQuoteGroup = await quoteBackend.createQuoteGroup(STARTER_QUOTE_GROUP_NAME, materialGroup.id)
        nextData = createdQuoteGroup.data
        quoteGroup = createdQuoteGroup.data.quoteGroups.find((group) => group.name === STARTER_QUOTE_GROUP_NAME)
      }
      if (quoteGroup) {
        const savedQuotes = await quoteBackend.addQuotes(
          quoteGroup.id,
          STARTER_QUOTE_LINES.join('\n'),
          true,
          materialGroup.id,
        )
        nextData = savedQuotes.data
      }

      // 中文注释：示例写进新库后，当前素材库/生成范围/语录库仍会停在空的默认库；这里一次切过去。
      const starterScope: GenerationSourceScope = {
        kind: 'group',
        categoryId: materialGroup.categoryId ?? null,
        groupId: materialGroup.id,
      }
      applyData({
        ...nextData,
        activeGroupId: materialGroup.id,
        settings: {
          ...nextData.settings,
          defaultGroupId: materialGroup.id,
          generationSourceScope: starterScope,
        },
      })
      setGenerationSourceScope(starterScope)
      if (quoteGroup) selectQuoteGroup(quoteGroup.id)
      await persistSettings({
        defaultGroupId: materialGroup.id,
        generationSourceScope: starterScope,
      })
      updateActiveWorkspaceModule('materials')
      setMobileView('materials')
      setMaterialLibraryDialogOpen(false)
      setNotice(`已载入新手示例数据：${STARTER_MATERIAL_GROUP_NAME} / ${STARTER_QUOTE_GROUP_NAME}`)
    })
  }

  async function renameMaterialGroup(groupId: number, name: string) {
    return runAction(async () => {
      const result = await backend.renameGroup(groupId, name)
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
      const items = await backend.loadItemsForGroups([selectedGroup.id], true)
      const fileName = `${selectedGroup.name}-自定义字段-${dateStamp()}.csv`
      downloadTextFileFromBrowser(fileName, exportCustomFieldCsv(items, selectedGroup.fieldSchema))
      setNotice(`已导出 ${items.length} 条素材：${fileName}`)
    })
  }

  async function confirmDeleteGroup() {
    if (!pendingDeleteGroup) return
    const deletedGroupId = pendingDeleteGroup.id
    await runAction(async () => {
      const result = await backend.deleteGroup(deletedGroupId)
      setPendingDeleteGroup(null)
      applyData(result.data)
      const currentIds = normalizePinnedMaterialGroupIds(data?.settings.pinnedMaterialGroupIds)
      const nextIds = currentIds.filter((id) => id !== deletedGroupId)
      if (nextIds.length !== currentIds.length) {
        await persistSettings({ pinnedMaterialGroupIds: nextIds })
      }
      setNotice(result.message)
    })
  }

  async function togglePinnedMaterialGroup(groupId: number) {
    if (!statusOk) return false
    const liveIds = prunePinnedMaterialGroupIds(
      data?.settings.pinnedMaterialGroupIds,
      materialLibraryGroups,
    )
    const result = togglePinnedMaterialGroupId(liveIds, groupId)
    if (!result.ok) {
      if (result.reason === 'limit') setNotice(PINNED_MATERIAL_GROUP_LIMIT_NOTICE)
      return false
    }
    await persistSettings({ pinnedMaterialGroupIds: result.ids })
    return true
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

  function requestArchiveGroup(group = selectedGroup) {
    if (!group) return
    void requestConfirm({
      eyebrow: '归档素材库',
      title: group.name,
      description: '归档后素材库会从当前列表隐藏，素材和历史记录不会被删除。',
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
    renameMaterialCategory,
    renameMaterialGroup,
    requestArchiveGroup,
    requestDeleteMaterialCategory,
    requestMergeSelectedGroup,
    saveGroupDisplayConfig,
    saveGroupFieldSchema,
    togglePinnedMaterialGroup,
  }
}
