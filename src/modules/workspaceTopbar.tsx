import {
  Clipboard, BookOpen, Command as CommandIcon, Download, MessageCircleHeart, Moon, PanelRight, Quote, RefreshCw, Settings, Sun,
  Search,
  X,
} from 'lucide-react'
import {
  type ComponentProps,
  type Dispatch,
  lazy,
  type Ref,
  Suspense,
  type SetStateAction,
  useEffect,
  useState,
  useRef,
} from 'react'
import { AppToolbar, DialogPortal, NativeButton, NativeDialog, NativeSheet } from '../ui/native'
import { EntryBrand } from '../ui/EntryBrand'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import layersAsset from '../assets/common/header-layers.svg'
import moreAsset from '../assets/common/more-horizontal.svg'
import type { QuoteSpotlightProps } from './QuoteSpotlight'
import { MOBILE_CHROME_QUERY, useMobileTabBarLayout } from './useAppEnvironment'
import type { ResolvedThemeMode } from './userExperience'
import { WorkspaceIcon } from './workspaceIdentity'
import { workspaceRegistration, type WorkspaceModule } from './workspaceRegistry'

// 下载界面按点击加载，顶栏不引入全屏控制器或扩展下载请求。
const BrowserExtensionDownload = lazy(() => import('./BrowserExtensionDownload').then((module) => ({ default: module.BrowserExtensionDownload })))

const WorkspaceMoreMenu = lazy(() => import('./workspaceMoreMenu').then((module) => ({ default: module.WorkspaceMoreMenu })))

const QuoteSpotlight = lazy(() =>
  import('./QuoteSpotlight').then((module) => ({ default: module.QuoteSpotlight })),
)
const SystemStatusNotice = lazy(() =>
  import('./systemStatusNotice').then((module) => ({ default: module.SystemStatusNotice })),
)
const TimerWidget = lazy(() =>
  import('./TimerWidget').then((module) => ({ default: module.TimerWidget })),
)
const ActionCounterWidget = lazy(() =>
  import('./ActionCounterWidget').then((module) => ({ default: module.ActionCounterWidget })),
)

function warmupActionCounterStyles() {
  void import('./actionCounterStyleLoader').catch(() => undefined)
}

// 与 viewportWidthBucket < 1024 对齐。这一档 html/body overflow:hidden，absolute Popover 会被裁掉。
function useMobileTopbarLayout() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_CHROME_QUERY).matches)
  useEffect(() => {
    const query = window.matchMedia(MOBILE_CHROME_QUERY)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}

function useIdleActionCounterStyles() {
  useEffect(() => {
    const warmUp = () => warmupActionCounterStyles()
    if (typeof window.requestIdleCallback !== 'function') {
      const timer = window.setTimeout(warmUp, 1200)
      return () => window.clearTimeout(timer)
    }
    const idle = window.requestIdleCallback(warmUp, { timeout: 4000 })
    return () => window.cancelIdleCallback(idle)
  }, [])
}

export type WorkspaceTopbarProps = {
  clipboard?: { pendingCount: number; onOpen: () => void }
  browserMode: boolean
  busy: boolean
  feedback: {
    closedToday: number
    onOpen: () => void
    pendingCount: number
  }
  inspectorTriggerRef: Ref<HTMLButtonElement>
  inspectorVisible: boolean
  globalSearchOpen: boolean
  module: WorkspaceModule
  moreOpen: boolean
  onInstallPwa: () => void | Promise<unknown>
  onOpenCommandPalette: () => void
  onOpenGlobalSearch: () => void
  onOpenQuoteManager: () => void
  onOpenSystemSettings: () => void
  onRefreshData: () => void | Promise<unknown>
  onToggleInspector: () => void
  onToggleThemeMode: () => void
  quoteSpotlight: QuoteSpotlightProps
  resolvedThemeMode: ResolvedThemeMode
  selectedGroupName: string | null
  setMoreOpen: Dispatch<SetStateAction<boolean>>
  statusNotice: ComponentProps<typeof SystemStatusNotice>
  statusOk: boolean
}

export function WorkspaceTopbar({
  clipboard,
  browserMode,
  busy,
  feedback,
  inspectorTriggerRef,
  inspectorVisible,
  globalSearchOpen,
  module,
  moreOpen,
  onInstallPwa,
  onOpenCommandPalette,
  onOpenGlobalSearch,
  onOpenQuoteManager,
  onOpenSystemSettings,
  onRefreshData,
  onToggleInspector,
  onToggleThemeMode,
  quoteSpotlight,
  resolvedThemeMode,
  selectedGroupName,
  setMoreOpen,
  statusNotice,
  statusOk,
}: WorkspaceTopbarProps) {
  const [extensionDownloadOpen, setExtensionDownloadOpen] = useState(false)
  const openExtensionDownload = () => { setMoreOpen(false); setExtensionDownloadOpen(true) }
  const moreAnchorRef = useRef<HTMLSpanElement | null>(null)
  const mobile = useMobileTopbarLayout()
  // 首页紧凑品牌栏跟随底部导航；平板仍保留双行工具栏与独立语录。
  const compactEntry = useMobileTabBarLayout() && module === 'generator'
  useIdleActionCounterStyles()

  const moreTrigger = (
    <NativeButton
      className="native-icon-action"
      // 窄屏检查器入口位于更多菜单，关闭后应回到可见的更多按钮。
      ref={mobile ? inspectorTriggerRef : undefined}
      data-topbar-primary-action
      title={mobile ? '更多操作' : '更多'}
      aria-label={mobile ? '更多操作' : '更多'}
      aria-expanded={moreOpen}
      aria-haspopup="dialog"
      onClick={(event) => {
        // 与底栏更多一致，触摸 Safari 也能在关闭弹层后回到入口。
        event.currentTarget.focus({ preventScroll: true })
        setMoreOpen((open) => !open)
      }}
    >
      {/* 综合操作统一使用更多图标，设置仍由菜单中的独立入口进入。 */}
      <NativeAssetIcon asset={moreAsset} size={18} />
    </NativeButton>
  )

  // 工具逻辑只挂载一份；手机首页收进常驻 Sheet，倒计时提醒和待提交计数仍继续工作。
  const activityRail = (
    <div className="topbar-activity-rail" role="group" aria-label="顶栏活动">
        <Suspense fallback={<span className="timer-widget timer-widget-placeholder" aria-hidden="true" />}>
          <TimerWidget
            contextLabel={selectedGroupName ?? workspaceRegistration(module).label}
            contextModule={module}
            enabled={statusOk}
          />
          <ActionCounterWidget enabled={statusOk} scopeKey="topbar" scopeType="global" />
        </Suspense>
      </div>
  )

  const moreMenu = (
    compactEntry ? (
    <div className={`topbar-more-menu${compactEntry ? ' topbar-entry-menu' : ''}`}>
      {compactEntry ? (
        <>
          <NativeButton aria-pressed={globalSearchOpen} onClick={() => { setMoreOpen(false); onOpenGlobalSearch() }}>
            <Search size={17} /><span>{globalSearchOpen ? '关闭全局搜索' : '全局搜索'}</span>
          </NativeButton>
          {clipboard ? (
            <NativeButton onClick={() => { setMoreOpen(false); clipboard.onOpen() }}>
              <Clipboard size={17} /><span>读取并保存剪贴板内容</span>
              {clipboard.pendingCount ? <small className="topbar-menu-badge">{clipboard.pendingCount > 99 ? '99+' : clipboard.pendingCount}</small> : null}
            </NativeButton>
          ) : null}
          <section className="topbar-entry-tools" aria-label="计时与计数">
            <h3>计时与计数</h3>
            {activityRail}
          </section>
        </>
      ) : null}
      <NativeButton
          aria-pressed={inspectorVisible}
          onClick={() => { setMoreOpen(false); onToggleInspector() }}
        >
          <PanelRight size={17} /><span>检查器</span>
        </NativeButton>
      <NativeButton onClick={() => { setMoreOpen(false); onOpenCommandPalette() }}>
        <CommandIcon size={17} /><span>命令面板</span>
      </NativeButton>
      <NativeButton onClick={() => { setMoreOpen(false); onOpenSystemSettings() }} disabled={busy}>
        <Settings size={17} /><span>设置</span>
      </NativeButton>
      <NativeButton aria-label={resolvedThemeMode === 'dark' ? '切换到浅色模式' : '切换到深色模式'} onClick={() => { setMoreOpen(false); onToggleThemeMode() }} disabled={!statusOk || busy}>
        {resolvedThemeMode === 'dark' ? <Sun size={17} /> : <Moon size={17} />}<span>{resolvedThemeMode === 'dark' ? '浅色模式' : '深色模式'}</span>
      </NativeButton>
      <NativeButton onClick={() => { setMoreOpen(false); onOpenQuoteManager() }} disabled={!statusOk || busy}>
        <BookOpen size={17} /><span>语录管理</span>
      </NativeButton>
      <NativeButton onClick={() => { setMoreOpen(false); feedback.onOpen() }} disabled={busy}>
        <MessageCircleHeart size={17} /><span>反馈中心</span>
        {feedback.pendingCount ? <small className="topbar-menu-badge">{feedback.pendingCount > 99 ? '99+' : feedback.pendingCount}</small> : null}
      </NativeButton>
      {quoteSpotlight.visibility === 'hidden' ? (
        <NativeButton onClick={() => { setMoreOpen(false); quoteSpotlight.onVisibilityChange('auto') }}>
          <Quote size={17} /><span>显示顶栏语录</span>
        </NativeButton>
      ) : null}
      <NativeButton onClick={openExtensionDownload}><Download size={17} /><span>下载安装浏览器扩展</span></NativeButton>
      {browserMode ? (
        <NativeButton onClick={() => { setMoreOpen(false); void onInstallPwa() }}>
          <Download size={17} /><span>安装</span>
        </NativeButton>
      ) : null}
      <NativeButton onClick={() => { setMoreOpen(false); void onRefreshData() }} disabled={busy}>
        <RefreshCw size={17} /><span>刷新</span>
      </NativeButton>
    </div>
    ) : (
    <Suspense fallback={<p role="status">正在打开更多操作…</p>}>
      <WorkspaceMoreMenu {...{ clipboard, globalSearchOpen, onOpenGlobalSearch, module, inspectorVisible, onToggleInspector, onOpenCommandPalette, onOpenSystemSettings, busy, resolvedThemeMode, onToggleThemeMode, statusOk, onOpenQuoteManager, feedback, quoteSpotlight, browserMode, onInstallPwa, onRefreshData, setMoreOpen }} onOpenBrowserExtension={openExtensionDownload} />
    </Suspense>
    )
  )

  return (
    <AppToolbar className={compactEntry ? 'topbar-entry' : undefined}>
      {compactEntry ? (
        <div className="topbar-entry-context">
          <EntryBrand />
          <Suspense fallback={null}>
            <SystemStatusNotice {...statusNotice} />
          </Suspense>
        </div>
      ) : <div className="topbar-context">
        <WorkspaceIcon module={module} size="card" />
        <span className="topbar-context-copy">
          <small hidden={!mobile && !selectedGroupName}>{workspaceRegistration(module).label}</small>
          <strong>{selectedGroupName ?? workspaceRegistration(module).label}</strong>
        </span>
        <Suspense fallback={null}>
          <SystemStatusNotice {...statusNotice} />
        </Suspense>
      </div>}
      {quoteSpotlight.visibility !== 'hidden' ? (
        compactEntry ? <div className="topbar-entry-quote"><QuoteSpotlight {...quoteSpotlight} /></div>
          : <QuoteSpotlight {...quoteSpotlight} />
      ) : null}
      {compactEntry ? null : activityRail}
      <div className="topbar-actions" role="toolbar" aria-label="全局操作">
        {!compactEntry ? <>
        {/* 剪贴板读取须留在用户点击链路。 */}
        {clipboard ? <NativeButton className="native-icon-action" data-topbar-primary-action title={clipboard.pendingCount ? `剪贴板待保存 ${clipboard.pendingCount} 条` : '读取并保存剪贴板内容'} aria-label="读取并保存剪贴板内容" aria-description={clipboard.pendingCount ? `待保存 ${clipboard.pendingCount} 条` : undefined} disabled={busy} onClick={clipboard.onOpen}>
          <Clipboard size={18} />
          {clipboard.pendingCount > 0 ? <span className="topbar-pending-dot" aria-hidden="true" /> : null}
        </NativeButton> : null}
        <NativeButton className="native-icon-action" data-topbar-primary-action data-mobile-secondary-action title={feedback.pendingCount ? `反馈中心，${feedback.pendingCount} 条待处理` : '反馈中心'} aria-label="反馈中心" aria-description={feedback.pendingCount ? `待处理 ${feedback.pendingCount} 条` : undefined} disabled={busy} onClick={feedback.onOpen}>
          <MessageCircleHeart size={18} />
          {feedback.pendingCount > 0 ? <span className="topbar-pending-dot" aria-hidden="true" /> : null}
        </NativeButton>
        <NativeButton
          className={`native-icon-action topbar-search-action${globalSearchOpen ? ' active' : ''}`}
          data-topbar-primary-action
          title={globalSearchOpen ? '关闭全局搜索' : '全局搜索'}
          aria-label={globalSearchOpen ? '关闭全局搜索' : '全局搜索'}
          aria-pressed={globalSearchOpen}
          onClick={onOpenGlobalSearch}
        >
          {globalSearchOpen ? <X size={18} /> : <Search size={18} />}
        </NativeButton>
        <NativeButton className="native-icon-action" data-topbar-primary-action data-mobile-secondary-action title="命令面板" aria-label="命令面板" onClick={onOpenCommandPalette}>
          <CommandIcon size={18} />
        </NativeButton>
        {module !== 'exam' && module !== 'bazi' ? (
          <NativeButton
            className="native-icon-action"
            data-topbar-primary-action
            data-mobile-secondary-action
            ref={mobile ? undefined : inspectorTriggerRef}
            title={typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '打开或关闭检查器（⌘⌥I）' : '打开或关闭检查器（Ctrl+Alt+I）'}
            aria-label={inspectorVisible ? '关闭检查器' : '打开检查器'}
            aria-expanded={inspectorVisible}
            aria-controls="workspace-inspector"
            onClick={onToggleInspector}
          >
            <NativeAssetIcon asset={layersAsset} size={18} />
          </NativeButton>
        ) : null}
        {/* 扩展安装保留在更多菜单，避免重复常驻入口挤占五项主操作预算。 */}
        </> : null}
        <span
          className="topbar-more-anchor"
          ref={moreAnchorRef}
        >
          {mobile ? (
            <>
              {moreTrigger}
              {moreOpen || compactEntry ? (
                <DialogPortal>
                  <NativeSheet
                    active={moreOpen}
                    resolveRestoreFocusTarget={() => moreAnchorRef.current?.querySelector('button') ?? null}
                    className="topbar-more-sheet"
                    label="更多应用操作"
                    overlayClassName="topbar-more-sheet-overlay"
                    title="更多操作"
                    onClose={() => setMoreOpen(false)}
                  >
                    {moreMenu}
                  </NativeSheet>
                </DialogPortal>
              ) : null}
            </>
          ) : (
            <>
              {moreTrigger}
              {moreOpen ? <DialogPortal><NativeDialog className="topbar-more-dialog" label="更多" title="更多" closeIcon={<NativeCloseIcon />} onClose={() => setMoreOpen(false)}>{moreMenu}</NativeDialog></DialogPortal> : null}
            </>
          )}
        </span>
      </div>
      {extensionDownloadOpen ? <DialogPortal>
        <NativeDialog label="下载安装浏览器扩展" title="下载安装浏览器扩展" onClose={() => setExtensionDownloadOpen(false)}>
          <Suspense fallback={<p role="status">正在读取安装信息…</p>}><BrowserExtensionDownload showInstructions /></Suspense>
        </NativeDialog>
      </DialogPortal> : null}
    </AppToolbar>
  )
}