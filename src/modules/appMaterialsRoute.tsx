import { Suspense, type ComponentProps, type ReactNode } from 'react'
import { NativeButton } from '../ui/native'
import { MaterialLibraryWorkspace } from './appLazyComponents'
import { MATERIAL_PAGE_SIZE } from './appStateHelpers'
import type { MaterialItem } from './appSupport'
import { IMPORT_REPORT_OVERSCAN, MATERIAL_VIRTUAL_THRESHOLD } from './appRuntimeConstants'
import { MaterialListEmptyState } from './generatorEmptyGuide'
import { MaterialComposerPanel } from './materialComposerPanel'
import { MaterialLibraryDialog, MaterialToolsPanel } from './materialPanels'
import { VirtualFixedList } from './VirtualFixedList'
import { WorkspaceModuleLoading } from './workspaceIdentity'

export type AppMaterialListPagination = {
  currentCount: number
  loading: boolean
  onLoadMore: () => void | Promise<unknown>
  totalCount: number
}

export type AppMaterialListView = {
  emptyState: ComponentProps<typeof MaterialListEmptyState>
  items: MaterialItem[]
  pagination: AppMaterialListPagination | null
  renderRow: (item: MaterialItem, index: number) => ReactNode
  rowHeight: number
  virtualizationEnabled: boolean
}

export type AppMaterialLibraryDialogView = {
  composer: ComponentProps<typeof MaterialComposerPanel>
  dialog: Omit<ComponentProps<typeof MaterialLibraryDialog>, 'children'>
  list: AppMaterialListView
  tools: ComponentProps<typeof MaterialToolsPanel> | null
}

export type AppMaterialsRouteProps = {
  active: boolean
  libraryDialog: AppMaterialLibraryDialogView | null
  overview: ComponentProps<typeof MaterialLibraryWorkspace>
}

/** Materials workspace route; behavior stays in controllers while list composition stays local. */
export function AppMaterialsRoute({ active, libraryDialog, overview }: AppMaterialsRouteProps) {
  if (!active) return null

  const pagination = libraryDialog?.list.pagination
  return (
    <>
      <Suspense fallback={<WorkspaceModuleLoading module="materials" />}>
        <MaterialLibraryWorkspace {...overview} />
      </Suspense>

      {libraryDialog ? (
        <MaterialLibraryDialog {...libraryDialog.dialog}>
          <MaterialComposerPanel {...libraryDialog.composer} />
          {libraryDialog.tools ? <MaterialToolsPanel {...libraryDialog.tools} /> : null}

          {/* 中文注释：虚拟列表继续自持滚动窗口 state，避免高频滚动传回 App 编排层。 */}
          <VirtualFixedList
            items={libraryDialog.list.items}
            threshold={MATERIAL_VIRTUAL_THRESHOLD}
            virtualizationEnabled={libraryDialog.list.virtualizationEnabled}
            rowHeight={libraryDialog.list.rowHeight}
            overscan={IMPORT_REPORT_OVERSCAN}
            className="material-list"
            emptyState={<MaterialListEmptyState {...libraryDialog.list.emptyState} />}
            renderRow={libraryDialog.list.renderRow}
            footer={pagination ? (
              <NativeButton className="load-more-button" onClick={pagination.onLoadMore} disabled={pagination.loading}>
                {pagination.loading
                  ? '加载中'
                  : `继续加载 ${Math.min(MATERIAL_PAGE_SIZE, Math.max(0, pagination.totalCount - pagination.currentCount))} 条`}
              </NativeButton>
            ) : null}
          />
        </MaterialLibraryDialog>
      ) : null}
    </>
  )
}
