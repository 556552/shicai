import { canStoreMaterialItems } from '../../shared/materialHierarchy.mjs'
import type { ComponentProps, MouseEvent, RefObject } from 'react'
import { formatTextStats, type AppData, type AppSettings, type DbConfig, type LastSave, type MaterialGroup, type MaterialItem } from './appSupport'
import type { useMaterialBatchState, useMaterialComposerState } from './appStateHelpers'
import type { useMaterialComposerActions } from './useMaterialComposerActions'
import type { useMaterialItemActions } from './useMaterialItemActions'
import type { useMaterialLibraryActions } from './useMaterialLibraryActions'
import type { WorkspaceQueries } from './useWorkspaceQueries'
import type { WorkspaceModule } from './workspaceRegistry'
import { AppMaterialsRoute } from './appMaterialsRoute'
import { MATERIAL_LIBRARY_PAGE_SIZE } from './appStateHelpers'
import { MaterialListRow, type MaterialListRowProps } from './materialListRow'

type MaterialsRouteProps = ComponentProps<typeof AppMaterialsRoute>
type MaterialsOverview = MaterialsRouteProps['overview']
type MaterialsLibraryDialog = NonNullable<MaterialsRouteProps['libraryDialog']>
type MaterialComposerController = ReturnType<typeof useMaterialComposerActions>
type MaterialComposerState = ReturnType<typeof useMaterialComposerState>
type MaterialBatchState = ReturnType<typeof useMaterialBatchState>
type MaterialItemActions = ReturnType<typeof useMaterialItemActions>
type MaterialLibraryActions = ReturnType<typeof useMaterialLibraryActions>

export type AppMaterialsRoutePresenterOptions = {
  runtime: {
    activeWorkspaceModule: WorkspaceModule
    busy: boolean
    data: AppData | null
    dbConfig: DbConfig
    selectedGroupId: number | null
  }
  metrics: {
    backgroundAssetTotalCount: number
    runningImportCount: number
  }
  queries: WorkspaceQueries
  library: {
    actions: MaterialLibraryActions
    closeDialog: () => void
    dialogOpen: boolean
    requestedLibrary?: MaterialsOverview['requestedLibrary']
    openBackgrounds: MaterialsOverview['onOpenBackgrounds']
    openGroup: (groupId: number, event?: MouseEvent<HTMLElement>) => unknown
    rowHeight: number
    setImportTasksSheetOpen: (open: boolean) => void
    setPendingDeleteGroup: (group: MaterialGroup | null) => void
  }
  composer: {
    controller: MaterialComposerController
    lastSave: LastSave | null
    refs: {
      bulkTextarea: RefObject<HTMLTextAreaElement | null>
      complexImageInput: RefObject<HTMLInputElement | null>
      complexTextarea: RefObject<HTMLTextAreaElement | null>
    }
    state: MaterialComposerState
  }
  settings: {
    autoDeduplicate: boolean
    persist: (partial: Partial<AppSettings>) => unknown
    setAutoDeduplicate: (value: boolean) => void
  }
  imports: {
    onNotice?: (message: string) => void
    openLibraryFileImport?: (file: File) => void
    importText: MaterialsLibraryDialog['composer']['onImportText']
    openDocumentImport: (event?: MouseEvent<HTMLButtonElement>) => unknown
  }
  items: {
    actions: MaterialItemActions
    batch: MaterialBatchState
    beginEdit: MaterialListRowProps['onEdit']
    editingItemId: number | null
    markdownConfig: MaterialListRowProps['markdownConfig']
    openDetail: MaterialListRowProps['onOpen']
    setEditingItemId: (itemId: number | null) => void
  }
  pagination: {
    loadMore: NonNullable<MaterialsLibraryDialog['list']['pagination']>['onLoadMore']
  }
  samples: {
    load: MaterialsLibraryDialog['list']['emptyState']['onLoadSampleMaterials']
  }
}

function createMaterialListRowRenderer({
  actions,
  batch,
  beginEdit,
  editingItemId,
  fieldSchema,
  markdownConfig,
  openDetail,
  setEditingItemId,
}: AppMaterialsRoutePresenterOptions['items'] & {
  fieldSchema: MaterialListRowProps['fieldSchema']
}): MaterialsLibraryDialog['list']['renderRow'] {
  const cancelEdit = () => setEditingItemId(null)
  const deleteItem = (item: MaterialItem) => actions.requestDeleteItem(item)
  const favoriteItem = (item: MaterialItem) => actions.updateMaterialMeta(item, { favorite: !item.favorite })
  const pinItem = (item: MaterialItem) => actions.updateMaterialMeta(item, { pinned: !item.pinned })

  return (item) => (
    <MaterialListRow
      key={`${item.id}:${item.revision}:${editingItemId === item.id ? 'edit' : 'view'}`}
      editing={editingItemId === item.id}
      fieldSchema={fieldSchema}
      item={item}
      markdownConfig={markdownConfig}
      selected={batch.selectedItemIds.has(item.id)}
      onCancelEdit={cancelEdit}
      onDelete={deleteItem}
      onEdit={beginEdit}
      onFavorite={favoriteItem}
      onOpen={openDetail}
      onPin={pinItem}
      onSave={(item, value, weight) => actions.saveItem(item.id, item.enabled, value, weight)}
      onSelect={actions.toggleSelectItem}
      onToggle={actions.toggleItem}
    />
  )
}

/** 中文注释：只将领域状态与动作投影为素材路由 props，不在 presenter 中执行业务副作用。 */
export function createAppMaterialsRoutePresenter({
  runtime,
  metrics,
  queries,
  library,
  composer,
  settings,
  imports,
  items,
  pagination,
  samples,
}: AppMaterialsRoutePresenterOptions): MaterialsRouteProps {
  const { data } = runtime
  const { material } = queries
  const { selectedGroup, currentItems, filteredItems, tagOptions, sourceOptions } = material.view
  const materialGroups = data?.groups ?? []
  const materialTotalCount = data?.materialPage?.total ?? selectedGroup?.itemCount ?? currentItems.length
  const materialLoadedCount = data?.materialPage ? currentItems.length : filteredItems.length
  const libraryMaterialTotalCount = materialGroups.reduce((total, group) => total + group.itemCount, 0)
  const statusOk = data?.status.ok ?? false
  const composerActions = composer.controller.actions
  const itemActions = items.actions
  const batch = items.batch
  const libraryActions = library.actions
  const renderRow = createMaterialListRowRenderer({
    ...items,
    fieldSchema: selectedGroup?.fieldSchema,
  })

  const resetFilters = () => {
    material.search.setValue('')
    material.setFilters.status('all')
    material.setFilters.type('all')
    material.setFilters.weight('all')
    material.setFilters.tag('')
    material.setFilters.source('')
    material.setFilters.createdWithinDays(null)
    material.setFilters.resetCustomField()
  }

  return {
    active: runtime.activeWorkspaceModule === 'materials',
    overview: {
      backgroundAssetTotalCount: metrics.backgroundAssetTotalCount,
      busy: runtime.busy,
      categories: data?.categories ?? [],
      dbConfig: data?.dbConfig ?? runtime.dbConfig,
      groups: materialGroups,
      libraryMaterialTotalCount,
      pageSize: MATERIAL_LIBRARY_PAGE_SIZE,
      runningImportCount: metrics.runningImportCount,
      selectedGroup,
      selectedGroupId: runtime.selectedGroupId,
      requestedLibrary: library.requestedLibrary,
      statusOk,
      onAssignGroups: libraryActions.assignMaterialGroups,
      onCreateCategory: libraryActions.createMaterialCategory,
      onCreateGroup: libraryActions.createMaterialGroup,
      onMoveGroup: libraryActions.moveMaterialGroup,
      onChangeGroupMode: libraryActions.changeMaterialGroupMode,
      onCopyGroup: libraryActions.copyMaterialGroup,
      onArchiveGroup: libraryActions.requestArchiveGroup,
      onRestoreArchivedGroup: libraryActions.restoreArchivedMaterialGroup,
      onCreateStarterData: libraryActions.createStarterExampleData,
      onDeleteCategory: libraryActions.requestDeleteMaterialCategory,
      onDeleteGroup: library.setPendingDeleteGroup,
      onMoveCategory: libraryActions.moveMaterialCategory,
      onOpenBackgrounds: library.openBackgrounds,
      onOpenGroup: async (groupId, event) => { await library.openGroup(groupId, event) },
      onOpenImportTasks: () => library.setImportTasksSheetOpen(true),
      onRenameCategory: libraryActions.renameMaterialCategory,
      onRenameGroup: libraryActions.renameMaterialGroup,
      onTogglePinGroup: libraryActions.togglePinnedMaterialGroup,
      outlineSync: {
        value: data?.settings.materialOutline,
        save: (materialOutline) => settings.persist({ materialOutline }),
      },
      pinnedGroupIds: data?.settings.pinnedMaterialGroupIds ?? [],
      onReorderGroup: libraryActions.reorderMaterialGroup,
      groupOrderIds: data?.settings.materialGroupOrderIds ?? [],
      onTogglePinCategory: libraryActions.togglePinnedMaterialCategory,
      pinnedCategoryIds: data?.settings.pinnedMaterialCategoryIds ?? [],
    },
    libraryDialog: library.dialogOpen ? {
      files: imports.onNotice && imports.openLibraryFileImport ? { onNotice: imports.onNotice, onExtract: (file) => { imports.openLibraryFileImport?.(file); return Promise.resolve() }, maxExtractBytes: data?.importPolicy?.maxFileBytes ?? undefined } : undefined,
      dialog: {
        busy: runtime.busy,
        title: selectedGroup?.name ?? '未选择素材库',
        description: materialLoadedCount < materialTotalCount ? `已载入 ${materialLoadedCount} / ${materialTotalCount} 条素材` : `${materialTotalCount} 条素材`,
        onClose: library.closeDialog,
      },
      composer: {
        autoDeduplicate: settings.autoDeduplicate,
        bulkTextareaRef: composer.refs.bulkTextarea,
        busy: runtime.busy,
        complexImageInputRef: composer.refs.complexImageInput,
        complexTextAreaRef: composer.refs.complexTextarea,
        complexTextSummary: formatTextStats(composer.state.complexText),
        // 分页加载中和筛选无结果时仍以目录总数判断空库。
        currentItemCount: selectedGroup?.itemCount ?? materialTotalCount,
        lastSave: composer.lastSave,
        model: composer.state,
        selectedGroupId: runtime.selectedGroupId,
        selectedGroupName: selectedGroup?.name ?? '素材库',
        statusOk,
        onAddComplexImages: composerActions.addComplexImages,
        onAddCurrentComplexDraft: composerActions.addCurrentComplexDraft,
        onAddMaterials: composerActions.addMaterials,
        onAutoDeduplicateChange: (value) => {
          settings.setAutoDeduplicate(value)
          void settings.persist({ autoDeduplicate: value })
        },
        onBulkPaste: composerActions.handleBulkMaterialPaste,
        onComplexDraftListKeyDown: composerActions.handleComplexDraftListKeyDown,
        onComplexPaste: composerActions.handleComplexPaste,
        onComplexSeparatorKeyDown: composerActions.handleComplexSeparatorKeyDown,
        onComplexTextKeyDown: composerActions.handleComplexTextKeyDown,
        onComplexTextPaste: composerActions.handleComplexTextPaste,
        onComplexTitleKeyDown: composerActions.handleComplexTitleKeyDown,
        onImportText: imports.importText,
        onOpenDocumentImport: imports.openDocumentImport,
        onRemoveComplexDraft: composerActions.removeComplexDraft,
        onSaveComplexMaterials: composerActions.saveComplexMaterials,
        onSaveSeries: composerActions.saveMaterialValues,
        onSmartSeparateComplexText: composerActions.smartSeparateComplexText,
        onSplitComplexTextIntoDrafts: composerActions.splitComplexTextIntoDrafts,
        onToggleComplexDraftPreview: composerActions.toggleComplexDraftPreview,
        onUndoLastSave: composerActions.undoLastSave,
        onUpdateComplexDraftTitle: composerActions.updateComplexDraftTitle,
      },
      tools: selectedGroup ? {
        groups: materialGroups.filter(canStoreMaterialItems),
        selectedGroupId: runtime.selectedGroupId,
        selectedCount: batch.selectedItemIds.size,
        currentItemCount: currentItems.length,
        filteredItemCount: filteredItems.length,
        statusOk,
        busy: runtime.busy,
        searchTerm: material.search.value,
        materialStatusFilter: material.filters.status,
        materialTypeFilter: material.filters.type,
        materialWeightFilter: material.filters.weight,
        materialTagFilter: material.filters.tag,
        materialTagOptions: tagOptions,
        materialSourceFilter: material.filters.source,
        materialCreatedWithinDays: material.filters.createdWithinDays,
        materialSourceOptions: sourceOptions,
        materialSortMode: material.filters.sort,
        fieldSchema: selectedGroup.fieldSchema ?? { version: 1, fields: [] },
        customFieldFilterText: material.filters.customField.value,
        customFieldSortKey: material.filters.customField.sortKey,
        customFieldGroupBy: material.filters.customField.groupBy,
        moveTargetGroupId: batch.moveTargetGroupId,
        mergeTargetGroupId: batch.mergeTargetGroupId,
        batchTagValue: batch.batchTagValue,
        batchReplaceFind: batch.batchReplaceFind,
        batchReplaceValue: batch.batchReplaceValue,
        batchWeightValue: batch.batchWeightValue,
        moveNewGroupName: batch.moveNewGroupName,
        onSearchTermChange: material.search.setValue,
        onStatusFilterChange: material.setFilters.status,
        onTypeFilterChange: material.setFilters.type,
        onWeightFilterChange: material.setFilters.weight,
        onTagFilterChange: material.setFilters.tag,
        onSourceFilterChange: material.setFilters.source,
        onCreatedWithinDaysChange: material.setFilters.createdWithinDays,
        onSortModeChange: material.setFilters.sort,
        onCustomFieldFilterTextChange: material.setFilters.customFieldValue,
        onCustomFieldSortKeyChange: material.setFilters.customFieldSortKey,
        onCustomFieldGroupByChange: material.setFilters.customFieldGroupBy,
        onManageCustomFields: () => material.customFieldsDialog.setOpen(true),
        onExportCustomFields: libraryActions.exportCurrentGroupCustomFields,
        onSelectAllFiltered: itemActions.selectAllFilteredItems,
        onCopyGroup: () => void libraryActions.copyMaterialGroup(),
        onArchiveGroup: () => void libraryActions.requestArchiveGroup(),
        onMergeTargetGroupChange: batch.setMergeTargetGroupId,
        onMergeGroup: libraryActions.requestMergeSelectedGroup,
        onRequestClearGroupItems: itemActions.requestClearGroupItems,
        onBatchUpdateItems: itemActions.batchUpdateItems,
        onOpenGroup: library.openGroup,
        onOpenTextImport: imports.importText,
        onMoveTargetGroupChange: batch.setMoveTargetGroupId,
        onMoveSelectedItems: itemActions.moveSelectedItems,
        onMoveNewGroupNameChange: batch.setMoveNewGroupName,
        onMoveSelectedItemsToNewGroup: itemActions.moveSelectedItemsToNewGroup,
        onBatchTagValueChange: batch.setBatchTagValue,
        onTagSelectedItems: itemActions.tagSelectedItems,
        onBatchReplaceFindChange: batch.setBatchReplaceFind,
        onBatchReplaceValueChange: batch.setBatchReplaceValue,
        onBatchReplaceItems: itemActions.batchReplaceItems,
        onBatchWeightValueChange: batch.setBatchWeightValue,
        onBatchUpdateItemWeights: itemActions.batchUpdateItemWeights,
        onRequestBatchDeleteItems: itemActions.requestBatchDeleteItems,
        onClearSelectedItems: () => batch.setSelectedItemIds(new Set()),
      } : null,
      list: {
        items: filteredItems,
        rowHeight: library.rowHeight,
        virtualizationEnabled: items.editingItemId === null,
        renderRow,
        emptyState: {
          filtered: currentItems.length > 0,
          loading: material.page.loading,
          onImportDocument: imports.openDocumentImport,
          onLoadSampleMaterials: samples.load,
          onResetFilters: resetFilters,
        },
        pagination: data?.materialPage?.hasMore ? {
          currentCount: currentItems.length,
          loading: material.page.loading,
          onLoadMore: pagination.loadMore,
          totalCount: data.materialPage.total,
        } : null,
      },
    } : null,
  }
}