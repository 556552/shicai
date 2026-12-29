import { SectionBoundary } from '../ui/SectionBoundary'
import { ArrowRight, RefreshCw, X } from 'lucide-react'
import { scrollableKeyDown } from '../ui/scrollableKeyboard'
import { Suspense, type ComponentProps, type Ref, useEffect, useRef, useState } from 'react'
import {
  AppShell,
  ContentPane,
  NativeButton,
  NativeProgressBar,
  Workspace,
} from '../ui/native'
import { AppGeneratorRoute, type AppGeneratorRouteProps } from './appGeneratorRoute'
import { AppImportDialogs } from './appImportDialogs'
import { AppLibraryDialogs } from './appLibraryDialogs'
import { AppMaterialsRoute } from './appMaterialsRoute'
import { AppMemoryDialogs } from './appMemoryDialogs'
import { AppSystemDialogs } from './appSystemDialogs'
import { AppWorkspaceInspector, type AppWorkspaceInspectorProps } from './appWorkspaceInspector'
import {
  ExamWorkspace,
  HistoryPanel,
  MemoryWorkspace,
  MobileWorkspaceNavigation,
} from './appLazyComponents'
import { DeferredDialogLoading } from './deferredDialogLoading'
import { AuxiliaryWorkspaceSurface } from './auxiliaryWorkspaceSurface'
import { MaterialGroupPanel } from './materialPanels'
import type { MobileView, UploadProgress } from './appSupport'
import { WorkspaceTopbar } from './workspaceTopbar'
import {
  WorkspaceNavigation,
  WorkspaceSystemButton,
} from './workspaceShell'
import {
  AppInitialLoading,
  WorkspaceModuleLoading,
} from './workspaceIdentity'
import { preloadWorkspaceModule, workspaceModuleLabel, workspaceRetryExhausted, type WorkspaceModule } from './workspaceRegistry'
import type { ClipboardWorkspaceFeatureProps } from './ClipboardWorkspaceFeature'
import { primeClipboardRead, type ClipboardReader } from './clipboardReadRequest'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { useGeneratorWorkspaceModule } from './useGeneratorWorkspaceModule'
import { useDeferredNavigation } from '../ui/useDeferredNavigation'
import { DeferredComponent } from '../ui/DeferredComponent'
import { useSearchResultReturn } from './useSearchResultReturn'
import { ReadingPlaybackHost } from './ReadingPlaybackHost'

const loadClipboardWorkspaceFeature = (retry: boolean) => retry
  ? import('./ClipboardWorkspaceFeature?retry').then((module) => module.ClipboardWorkspaceFeature)
  : import('./ClipboardWorkspaceFeature').then((module) => module.ClipboardWorkspaceFeature)

// 闲时分包断网只影响剪贴板入口，不能卸载正在编辑的工作区与离线队列。
function ClipboardWorkspaceFeature(props: ClipboardWorkspaceFeatureProps) {
  return <DeferredComponent load={loadClipboardWorkspaceFeature} componentProps={props} label="剪贴板" fallback={<></>} errorClassName="connection-banner" />
}

type OfflineEditStats = {
  conflict: number
  failed: number
  history: number
  isolated: number
  material: number
  pending: number
  quote: number
  total: number
}

type ConnectionView = {
  browserMode: boolean
  busy: boolean
  isOnline: boolean
  offlineEdits: {
    paused: boolean
    syncing: boolean
    sync: (retryFailed?: boolean) => Promise<unknown>
  }
  stats: OfflineEditStats
  onOpenConflictCenter: () => void
  onRefresh: () => void | Promise<unknown>
}

type UploadView = {
  progress: UploadProgress
  onCancel: () => void
}

type WorkspaceRoutes = {
  activeModule: WorkspaceModule
  generator: AppGeneratorRouteProps
  history: ComponentProps<typeof HistoryPanel>
  materials: ComponentProps<typeof AppMaterialsRoute>
  memory: ComponentProps<typeof MemoryWorkspace>
}

type WorkspaceView = {
  inspector: AppWorkspaceInspectorProps
  inspectorUsesSheet: boolean
  navigation: ComponentProps<typeof WorkspaceNavigation>
  routes: WorkspaceRoutes
  systemButton: ComponentProps<typeof WorkspaceSystemButton>
}

type AppDialogsView = {
  import: ComponentProps<typeof AppImportDialogs>
  library: ComponentProps<typeof AppLibraryDialogs>
  memory: ComponentProps<typeof AppMemoryDialogs>
  onDeferredReady: () => void
  system: ComponentProps<typeof AppSystemDialogs>
}

export type AppWorkspaceViewProps = {
  clipboard: Pick<ClipboardWorkspaceFeatureProps, 'groups' | 'onSaved'> & { enabled: boolean }
  connection: ConnectionView
  dialogs: AppDialogsView
  loading: ComponentProps<typeof AppInitialLoading> | null
  mobileNavigation: ComponentProps<typeof MobileWorkspaceNavigation> | null
  shell: {
    activeModule: WorkspaceModule
    busy: boolean
    hasData: boolean
    mobileView: MobileView
  }
  topbar: ComponentProps<typeof WorkspaceTopbar>
  upload: UploadView | null
  workspace: WorkspaceView
  workspaceRef: Ref<HTMLElement>
}

/** Pure application shell: runtime controllers supply stable, domain-sized prop bags. */
export function AppWorkspaceView({
  clipboard,
  connection,
  dialogs,
  loading,
  mobileNavigation,
  shell,
  topbar,
  upload,
  workspace,
  workspaceRef,
}: AppWorkspaceViewProps) {
  const { activeModule, busy, hasData, mobileView } = shell
  const { offlineEdits, stats } = connection
  const { routes } = workspace
  const searchReturn = useSearchResultReturn(Boolean(dialogs.library.materialDetail), activeModule, dialogs.library.materialDetail?.onClose)
  const navigation = useDeferredNavigation(activeModule, preloadWorkspaceModule)
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false)
  const generatorLoad = useGeneratorWorkspaceModule(activeModule === 'generator')
  const [clipboardReady, setClipboardReady] = useState(false)
  const [clipboardOpen, setClipboardOpen] = useState(false)
  const [clipboardPendingCount, setClipboardPendingCount] = useState(0)
  const openClipboard = useRef<((reader?: ClipboardReader) => void) | null>(null)
  const pendingClipboardRead = useRef<(ReturnType<typeof primeClipboardRead> & { scope: string }) | null>(null)
  useEffect(() => {
    if (activeModule === 'generator') return () => setCategoryPickerOpen(false)
  }, [activeModule])
  useEffect(() => {
    if (!clipboard.enabled) return
    // 让首屏先完成；后台只读取待处理数，打开窗口后才取正文与图片。
    const timer = window.setTimeout(() => setClipboardReady(true), 1200)
    const onScope = () => {
      // 懒加载领域尚未注册身份监听时，壳层也必须废弃上一工作区的读取快照。
      pendingClipboardRead.current?.cancel(); pendingClipboardRead.current = null
      setClipboardOpen(false); setClipboardPendingCount(0)
    }
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onScope)
    return () => {
      window.clearTimeout(timer); pendingClipboardRead.current?.cancel(); pendingClipboardRead.current = null
      window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onScope)
    }
  }, [clipboard.enabled])

  // 只有用户点击导航才请求打开分类，历史复用等程序化跳转沿用自己的入口。
  function openModuleFromNavigation(module: WorkspaceModule, navigate: (module: WorkspaceModule) => void) {
    navigation.navigate(module, () => {
      // 已在生成工作台时只打开范围，避免重复切页、写入最近记录和重置结果浮层。
      if (module !== 'generator' || activeModule !== module || mobileView !== module) navigate(module)
      setCategoryPickerOpen(module === 'generator')
    })
  }

  return (
    <AppShell
      className={`ambient-workbench workspace-module-${activeModule} mobile-view-${mobileView} ${hasData ? 'app-ready' : 'app-loading'} ${busy ? 'app-busy' : ''}`}
      aria-busy={!hasData || busy}
      data-app-focus-root
      data-active-workspace={activeModule}
      tabIndex={-1}
    >
      <WorkspaceTopbar {...topbar} clipboard={clipboard.enabled ? { pendingCount: clipboardPendingCount, onOpen: () => {
        if (openClipboard.current) openClipboard.current()
        else {
          // 点击时同步调用原生读取；轻量租约覆盖懒加载等待，不把富文本模块带入首屏。
          pendingClipboardRead.current?.cancel()
          const scope = offlineQueueScope()
          pendingClipboardRead.current = navigator.clipboard ? { ...primeClipboardRead(navigator.clipboard), scope } : null
          setClipboardReady(true); setClipboardOpen(true)
        }
      } } : undefined} />
      {clipboardReady && clipboard.enabled ? <Suspense fallback={null}><ClipboardWorkspaceFeature groups={clipboard.groups} onSaved={clipboard.onSaved} open={clipboardOpen} onOpenChange={(open) => { if (!open) { pendingClipboardRead.current?.cancel(); pendingClipboardRead.current = null } setClipboardOpen(open) }} onPendingCountChange={setClipboardPendingCount} onReady={(action) => {
        openClipboard.current = action
        if (action && pendingClipboardRead.current) {
          const reader = pendingClipboardRead.current; pendingClipboardRead.current = null
          if (reader.scope === offlineQueueScope()) action(reader.reader)
          else { reader.cancel(); setClipboardOpen(false) }
        }
      }} /></Suspense> : null}

      <ReadingPlaybackHost />
      {loading ? <AppInitialLoading {...loading} /> : null}

      {!connection.isOnline ? (
        <div className="connection-banner offline" role="alert" aria-live="polite">
          <span tabIndex={0} onKeyDown={scrollableKeyDown}>
            网络已断开，当前使用 IndexedDB 快照；素材、语录、标签、收藏和权重修改会先暂存到本机。
            {stats.total ? ` 待同步 ${stats.total} 项。` : ''}
          </span>
          <NativeButton className="native-action-button" onClick={connection.onRefresh} disabled={connection.busy}>
            <RefreshCw size={17} />
            <span>重试</span>
          </NativeButton>
        </div>
      ) : null}

      {connection.browserMode && (stats.total || stats.isolated) ? (
        <div className="connection-banner" role="status" aria-live="polite">
          <span tabIndex={0} onKeyDown={scrollableKeyDown}>
            {offlineEdits.syncing
              ? `正在同步离线队列：待处理 ${stats.pending} 项`
              : `${offlineEdits.paused ? '离线队列已暂停' : '离线队列'}：待同步 ${stats.pending} 项，冲突 ${stats.conflict} 项，失败 ${stats.failed} 项（素材 ${stats.material}，语录 ${stats.quote}，历史 ${stats.history}）${stats.isolated ? `；另有 ${stats.isolated} 项属于其他登录或数据集，已隔离且不会自动同步` : ''}`}
          </span>
          {/* 键盘聚焦时完整露出横向操作，避免浏览器保留只显示一部分的按钮。 */}
          <div className="connection-banner-actions" role="group" aria-label="同步队列操作" onFocus={(event) => event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })}>
            {stats.pending ? (
              <NativeButton className="native-action-button" onClick={() => void offlineEdits.sync()} disabled={connection.busy || !connection.isOnline || offlineEdits.syncing}>
                <RefreshCw size={17} />
                <span>{offlineEdits.syncing ? '同步中' : '同步'}</span>
              </NativeButton>
            ) : null}
            {stats.failed ? (
              <NativeButton className="native-action-button" onClick={() => void offlineEdits.sync(true)} disabled={connection.busy || !connection.isOnline || offlineEdits.syncing}>
                <RefreshCw size={17} />
                <span>重试失败</span>
              </NativeButton>
            ) : null}
            {stats.conflict ? (
              <NativeButton className="native-action-button" onClick={connection.onOpenConflictCenter} disabled={connection.busy || offlineEdits.syncing}>
                <ArrowRight size={17} />
                <span>处理冲突</span>
              </NativeButton>
            ) : null}
            {!stats.conflict ? (
              <NativeButton className="native-action-button" onClick={connection.onOpenConflictCenter} disabled={connection.busy || offlineEdits.syncing}>
                <ArrowRight size={17} />
                <span>队列管理</span>
              </NativeButton>
            ) : null}
          </div>
        </div>
      ) : null}

      {upload ? (
        <div className="upload-progress" role="status" aria-live="polite">
          <span>
            {upload.progress.phase ?? '正在处理图片'} {upload.progress.done} / {upload.progress.total}
            {upload.progress.label ? `：${upload.progress.label}` : ''}
          </span>
          <NativeProgressBar aria-label="上传进度" value={upload.progress.done / Math.max(1, upload.progress.total)} />
          {upload.progress.cancelable ? (
            <NativeButton className="native-action-button quiet" onClick={upload.onCancel}>
              <X size={15} />
              <span>取消</span>
            </NativeButton>
          ) : null}
        </div>
      ) : null}

      {mobileNavigation ? (
        <Suspense fallback={null}>
          <MobileWorkspaceNavigation {...mobileNavigation} onOpenWorkspace={(module) => openModuleFromNavigation(module, mobileNavigation.onOpenWorkspace)} />
        </Suspense>
      ) : null}

      <Workspace
        ref={workspaceRef}
        className={`${workspace.inspector.visible ? 'inspector-visible' : 'inspector-hidden'} ${workspace.inspectorUsesSheet ? 'inspector-sheet' : ''}`}
      >
        <MaterialGroupPanel
          navigation={<WorkspaceNavigation {...workspace.navigation} onOpenGlobalSearchResult={(result, trigger) => {
            searchReturn.capture(result.kind === 'material' ? trigger : undefined)
            workspace.navigation.onOpenGlobalSearchResult(result, trigger)
          }} onOpenModule={(module) => openModuleFromNavigation(module, workspace.navigation.onOpenModule)} />}
          footer={<WorkspaceSystemButton {...workspace.systemButton} />}
        />
        <ContentPane aria-busy={navigation.pendingKey !== null}>
          {navigation.pendingKey || navigation.failedKey ? <div className="workspace-navigation-status" role={navigation.failedKey ? 'alert' : 'status'}>
            <span>{navigation.failedKey ? `打开${workspaceModuleLabel(navigation.failedKey)}失败，当前页面已保留` : `正在打开${workspaceModuleLabel(navigation.pendingKey!)}…`}</span>
            {navigation.failedKey && workspaceRetryExhausted(navigation.failedKey) ? <>
              <span>请先保存草稿，联网后刷新页面。</span>
              <NativeButton className="native-action-button compact" onClick={() => window.location.reload()}>刷新页面</NativeButton>
            </> : navigation.failedKey ? <NativeButton className="native-action-button compact" onClick={navigation.retry}>重试打开{workspaceModuleLabel(navigation.failedKey)}</NativeButton> : null}
            <NativeButton className="native-action-button quiet compact" aria-label={navigation.failedKey ? '关闭切换提示' : '取消页面切换'} onClick={navigation.cancel}>{navigation.failedKey ? '关闭' : '取消'}</NativeButton>
          </div> : null}
          <SectionBoundary><AppMaterialsRoute {...routes.materials} /></SectionBoundary>

          {activeModule === 'bazi' ? <SectionBoundary><AuxiliaryWorkspaceSurface surface="bazi" /></SectionBoundary> : null}

          <SectionBoundary><AppGeneratorRoute {...routes.generator} generatorLoad={generatorLoad} onCloseScopePicker={categoryPickerOpen ? () => setCategoryPickerOpen(false) : undefined} /></SectionBoundary>

          <SectionBoundary key={activeModule}>
          {activeModule === 'history' ? (
            <Suspense fallback={<WorkspaceModuleLoading module="history" />}>
              <HistoryPanel {...routes.history} />
            </Suspense>
          ) : null}

          {activeModule === 'memory' ? (
            <Suspense fallback={<WorkspaceModuleLoading module="memory" />}>
              <MemoryWorkspace {...routes.memory} />
            </Suspense>
          ) : null}
          {activeModule === 'exam' ? <Suspense fallback={<WorkspaceModuleLoading module="exam" />}><ExamWorkspace /></Suspense> : null}
          {activeModule === 'knowledge' ? <AuxiliaryWorkspaceSurface surface="knowledge" /> : null}
          {activeModule === 'competition' ? <AuxiliaryWorkspaceSurface surface="competition" /> : null}
          </SectionBoundary>
        </ContentPane>

        <SectionBoundary><AppWorkspaceInspector {...workspace.inspector} GeneratorInspector={generatorLoad.workspace?.GeneratorInspector} generatorFailed={generatorLoad.failed} /></SectionBoundary>
      </Workspace>

      <Suspense fallback={<DeferredDialogLoading label="工具" onReady={dialogs.onDeferredReady} />}>
        <SectionBoundary><AppSystemDialogs {...dialogs.system} /></SectionBoundary>
        <SectionBoundary><AppLibraryDialogs {...dialogs.library} materialDetail={dialogs.library.materialDetail ? {
          ...dialogs.library.materialDetail,
          onReturnToSearch: searchReturn.available ? dialogs.library.materialDetail.onClose : undefined,
        } : null} /></SectionBoundary>
        <SectionBoundary><AppImportDialogs {...dialogs.import} /></SectionBoundary>
        <SectionBoundary><AppMemoryDialogs {...dialogs.memory} /></SectionBoundary>
      </Suspense>
    </AppShell>
  )
}