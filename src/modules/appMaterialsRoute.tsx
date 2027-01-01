import { canContainMaterialGroups } from '../../shared/materialHierarchy.mjs'
import { writableMaterialLibraryTargets } from './materialLibraryModes'
import { Activity, lazy, Suspense, useCallback, useRef, useState, useMemo, useEffect, type ComponentProps, type ReactNode } from 'react'
import { NativeButton } from '../ui/native'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import { NativePopover } from '../ui/NativePopover'
import moreAsset from '../assets/common/more-horizontal.svg'
import { NativeIconButton } from '../ui/NativeIconButton'
import { MaterialLibraryWorkspace } from './appLazyComponents'
import { MATERIAL_PAGE_SIZE } from './appStateHelpers'
import type { MaterialItem } from './appSupport'
import type { MaterialLibraryChildrenBrowseCache } from './MaterialLibraryChildren'
import { IMPORT_REPORT_OVERSCAN, MATERIAL_VIRTUAL_THRESHOLD } from './appRuntimeConstants'
import { MaterialListEmptyState } from './generatorEmptyGuide'
import { DeferredComponent } from '../ui/DeferredComponent'
import { MaterialLibraryDialog, MaterialToolsPanel } from './materialPanels'
import { VirtualFixedList } from './VirtualFixedList'
import { WorkspaceModuleLoading } from './workspaceIdentity'

const MaterialLibraryChildren = lazy(() => import('./MaterialLibraryChildren').then((module) => ({ default: module.MaterialLibraryChildren })))
const LibraryFilesPanel = lazy(() => import('./libraryFilesPanel').then((module) => ({ default: module.LibraryFilesPanel })))
const loadMaterialComposer = (retry: boolean) => retry
  ? import('./materialComposerPanel?retry').then((module) => module.MaterialComposerPanel)
  : import('./materialComposerPanel').then((module) => module.MaterialComposerPanel)

// 录入界面只在打开素材库内容时加载；模块失败局部重试，草稿继续由上层状态保留。
function MaterialComposerPanel(props: ComponentProps<(typeof import('./materialComposerPanel'))['MaterialComposerPanel']>) {
  return <DeferredComponent load={loadMaterialComposer} componentProps={props} label="素材录入" errorClassName="native-empty-state" />
}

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
  files?: { onNotice: (message: string) => void; onExtract: (file: File) => Promise<void>; maxExtractBytes?: number }
}

export type AppMaterialsRouteProps = {
  active: boolean
  libraryDialog: AppMaterialLibraryDialogView | null
  overview: ComponentProps<typeof MaterialLibraryWorkspace>
}

/** Materials workspace route; behavior stays in controllers while list composition stays local. */
export function AppMaterialsRoute({ active, libraryDialog, overview }: AppMaterialsRouteProps) {
  const [visited, setVisited] = useState(active)
  const currentLibraryId = useRef<number | null>(null)
  const rememberCurrentLibrary = useCallback((id: number | null) => { currentLibraryId.current = id }, [])
  function returnToParent(id: number) {
    // 背景管理页已在父库时只收起内容层，保留搜索、续显和阅读位置；其他入口仍按 ID 导航。
    if (libraryDialog && currentLibraryId.current === id && overview.groups.find((group) => group.id === id)?.contentMode === 'modules') libraryDialog.dialog.onClose()
    else void overview.onOpenGroup(id)
  }
  if (active && !visited) setVisited(true)
  return (
    <>
      {/* 首次打开后保留素材库管理位置；隐藏时暂停 effects，返回时继续整理。 */}
      {visited || active ? <Activity mode={active ? 'visible' : 'hidden'}><Suspense fallback={<WorkspaceModuleLoading module="materials" />}>
        <MaterialLibraryWorkspace {...overview} onCurrentLibraryChange={rememberCurrentLibrary} />
      </Suspense></Activity> : null}

      {active && libraryDialog ? (
        <MaterialLibrarySurface view={libraryDialog} workspace={overview} onReturnToParent={returnToParent} />
      ) : null}
    </>
  )
}

/** 文件入口复用同一个弹层，仅切换标题和内容，录入草稿保持挂载。 */
function MaterialLibrarySurface({ view, workspace, onReturnToParent }: { view: AppMaterialLibraryDialogView; workspace: AppMaterialsRouteProps['overview']; onReturnToParent: (id: number) => void }) {
  const currentGroup = workspace.groups.find((group) => group.id === view.composer.selectedGroupId)
  const closeContent = view.dialog.onClose
  useEffect(() => {
    if (currentGroup?.contentMode === 'modules') closeContent()
  }, [currentGroup?.contentMode, closeContent])
  const groups = useMemo(() => writableMaterialLibraryTargets(workspace.groups), [workspace.groups])
  const groupId = view.composer.selectedGroupId
  const [renderedGroupId, setRenderedGroupId] = useState(groupId)
  const [filesOpen, setFilesOpen] = useState(false)
  const [fileTools, setFileTools] = useState(false)
  const [fileMenu, setFileMenu] = useState(false)
  const filesOpener = useRef<HTMLElement | null>(null)
  // 浏览缓存随弹窗关闭释放，滚动仅更新缓存，不驱动父层渲染。
  const [childrenBrowseCache] = useState<MaterialLibraryChildrenBrowseCache>(() => new Map())
  if (groupId !== renderedGroupId) {
    // 切库保留弹层外壳，只重置库内状态；提交前复位，避免新库短暂显示旧文件工具。
    setRenderedGroupId(groupId)
    setFilesOpen(false)
    setFileTools(false)
    setFileMenu(false)
  }
  const closeFiles = () => { setFilesOpen(false); if (filesOpen) window.requestAnimationFrame(() => filesOpener.current?.focus({ preventScroll: true })) }
  // 同一弹层始终自管焦点，文件与素材切换时不交接 Escape 监听。
  if (currentGroup?.contentMode === 'modules') return null
  // 只有启用入口时复用标题栏，目录和父库导航仍留在正文。
  const compact = currentGroup && currentGroup.parentGroupId == null && !canContainMaterialGroups(currentGroup)
  const libraryTools = !filesOpen && groupId !== null ? <MaterialLibraryChildren key={groupId} groupId={groupId} workspace={workspace} browseCache={childrenBrowseCache} onReturnToParent={onReturnToParent} onCloseContent={view.dialog.onClose} /> : null
  return <MaterialLibraryDialog {...view.dialog} headerActions={compact && libraryTools ? <Suspense fallback={null}>{libraryTools}</Suspense> : null} manageFocus contentKey={groupId ?? undefined} closeBehavior={filesOpen ? 'navigate' : 'dismiss'} className={filesOpen ? 'library-files-dialog' : undefined} label={filesOpen ? '文件保存中转' : undefined} onClose={filesOpen ? closeFiles : view.dialog.onClose} header={filesOpen ? <><div><strong>文件保存中转</strong></div><span className="library-file-button-row" onKeyDownCapture={(event) => { if (event.key === 'Escape' && fileMenu) { event.preventDefault(); event.stopPropagation(); setFileMenu(false); event.currentTarget.querySelector<HTMLButtonElement>('[aria-label="更多文件工具"]')?.focus({ preventScroll: true }) } }}>
    <NativePopover data-dialog-escape="local" open={fileMenu} placement="bottom-end" role="menu" aria-label="文件工具" onBlur={(event) => { if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) setFileMenu(false) }} anchor={<NativeIconButton icon={<NativeAssetIcon asset={moreAsset} size={18} />} label="更多文件工具" data-dialog-escape={fileMenu ? 'local' : undefined} aria-expanded={fileMenu} onClick={() => setFileMenu((value) => !value)} />}><NativeButton role="menuitem" data-dialog-autofocus onClick={() => { setFileTools((value) => !value); setFileMenu(false) }}>{fileTools ? '隐藏搜索与文件工具' : '显示搜索与文件工具'}</NativeButton></NativePopover><NativeIconButton icon={<NativeCloseIcon />} label="关闭文件保存中转" onClick={closeFiles} disabled={view.dialog.busy} />
  </span></> : undefined}>
    <MaterialLibraryContents key={groupId} view={view} groups={groups} libraryTools={compact ? null : libraryTools} filesOpen={filesOpen} showFileTools={fileTools} onOpenFiles={() => { filesOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setFilesOpen(true) }} onOpenMaterials={closeFiles} />
  </MaterialLibraryDialog>
}

/** 文件视图单独挂载，旧素材分页、随机候选和列表状态不接收文件记录。 */
function MaterialLibraryContents({ view, groups, libraryTools, filesOpen, showFileTools, onOpenFiles, onOpenMaterials }: { view: AppMaterialLibraryDialogView; groups: AppMaterialsRouteProps['overview']['groups']; libraryTools: ReactNode; filesOpen: boolean; showFileTools: boolean; onOpenFiles: () => void; onOpenMaterials: () => void }) {
  const pagination = view.list.pagination
  const groupId = view.composer.selectedGroupId
  // 子库目录与正文一起显示，避免目录迟到把已展开的录入区推到屏外。
  return (
    <Suspense fallback={<span role="status">正在加载子素材库…</span>}>
      {libraryTools}
      <MaterialComposerPanel {...view.composer} filesOpen={filesOpen} onOpenFiles={onOpenFiles} onOpenMaterials={onOpenMaterials} />
      {filesOpen && groupId !== null ? (
        <Suspense fallback={<div className="native-loading-status" role="status">正在加载文件库…</div>}>
          <LibraryFilesPanel showFileTools={showFileTools} groupId={groupId} groups={groups} disabled={view.composer.busy || !view.composer.statusOk} {...view.files} />
        </Suspense>
      ) : (
        <>
          {view.tools ? <MaterialToolsPanel {...view.tools} /> : null}

          {/* 中文注释：虚拟列表继续自持滚动窗口 state，避免高频滚动传回 App 编排层。 */}
          <VirtualFixedList
            items={view.list.items}
            threshold={MATERIAL_VIRTUAL_THRESHOLD}
            virtualizationEnabled={view.list.virtualizationEnabled}
            rowHeight={view.list.rowHeight}
            overscan={IMPORT_REPORT_OVERSCAN}
            className="material-list"
            emptyState={<MaterialListEmptyState {...view.list.emptyState} />}
            renderRow={view.list.renderRow}
            footer={pagination ? (
              <NativeButton className="load-more-button" onClick={pagination.onLoadMore} disabled={pagination.loading}>
                {pagination.loading
                  ? '加载中'
                  : `继续加载 ${Math.min(MATERIAL_PAGE_SIZE, Math.max(0, pagination.totalCount - pagination.currentCount))} 条`}
              </NativeButton>
            ) : null}
          />
        </>
      )}
    </Suspense>
  )
}