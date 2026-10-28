import {
  BookOpen,
  Bell,
  Command as CommandIcon,
  Download,
  Moon,
  MoreHorizontal,
  MessageCircleHeart,
  PanelRight,
  Quote,
  RefreshCw,
  Search,
  Settings,
  Sun,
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
  useRef,
  useState,
} from 'react'
import { AppToolbar, DialogPortal, NativeButton, NativePopover, NativeSheet } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import entrySettingsGlyph from '../assets/entry/settings.svg?inline'
import { EntryBrand } from '../ui/EntryBrand'
import type { QuoteSpotlightProps } from './QuoteSpotlight'
import { MOBILE_CHROME_QUERY } from './useAppEnvironment'
import type { ResolvedThemeMode } from './userExperience'
import { WorkspaceIcon } from './workspaceIdentity'
import { workspaceRegistration, type WorkspaceModule } from './workspaceRegistry'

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
  const moreAnchorRef = useRef<HTMLSpanElement | null>(null)
  const mobile = useMobileTopbarLayout()
  const compactEntry = mobile && module === 'generator'
  useIdleActionCounterStyles()

  useEffect(() => {
    if (!moreOpen || mobile) return
    const handlePointerDown = (event: PointerEvent) => {
      if (moreAnchorRef.current?.contains(event.target as Node)) return
      setMoreOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      setMoreOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [mobile, moreOpen, setMoreOpen])

  const moreTrigger = (
    <NativeButton
      className="native-icon-action"
      // 窄屏检查器入口位于更多菜单，关闭后应回到可见的更多按钮。
      ref={mobile ? inspectorTriggerRef : undefined}
      data-topbar-primary-action
      title={mobile ? '更多操作' : '更多'}
      aria-label={mobile ? '更多操作' : '更多'}
      aria-expanded={moreOpen}
      onClick={(event) => {
        // 与底栏更多一致，触摸 Safari 也能在关闭弹层后回到入口。
        event.currentTarget.focus({ preventScroll: true })
        setMoreOpen((open) => !open)
      }}
    >
      {compactEntry ? <NativeAssetIcon asset={entrySettingsGlyph} size={24} /> : <MoreHorizontal size={18} />}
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
    <div className={`topbar-more-menu${compactEntry ? ' topbar-entry-menu' : ''}`}>
      {compactEntry ? (
        <>
          <NativeButton aria-pressed={globalSearchOpen} onClick={() => { setMoreOpen(false); onOpenGlobalSearch() }}>
            <Search size={17} /><span>{globalSearchOpen ? '关闭全局搜索' : '全局搜索'}</span>
          </NativeButton>
          {clipboard ? (
            <NativeButton onClick={() => { setMoreOpen(false); clipboard.onOpen() }}>
              <Bell size={17} /><span>读取并保存剪贴板内容</span>
              {clipboard.pendingCount ? <small className="topbar-menu-badge">{clipboard.pendingCount > 99 ? '99+' : clipboard.pendingCount}</small> : null}
            </NativeButton>
          ) : null}
          <section className="topbar-entry-tools" aria-label="计时与计数">
            <h3>计时与计数</h3>
            {activityRail}
          </section>
        </>
      ) : null}
      {module !== 'exam' ? (
        <NativeButton
          aria-pressed={inspectorVisible}
          onClick={() => { setMoreOpen(false); onToggleInspector() }}
        >
          <PanelRight size={17} /><span>检查器</span>
        </NativeButton>
      ) : null}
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
      {browserMode ? (
        <NativeButton onClick={() => { setMoreOpen(false); void onInstallPwa() }}>
          <Download size={17} /><span>安装</span>
        </NativeButton>
      ) : null}
      <NativeButton onClick={() => { setMoreOpen(false); void onRefreshData() }} disabled={busy}>
        <RefreshCw size={17} /><span>刷新</span>
      </NativeButton>
    </div>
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
          <small>{module === 'generator' || module === 'materials'
            ? workspaceRegistration(module).label
            : workspaceRegistration(module).section}</small>
          <strong>{module === 'generator' || module === 'materials'
            ? selectedGroupName ?? '尚未选择素材库'
            : workspaceRegistration(module).label}</strong>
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
        {!compactEntry && clipboard ? (
          <NativeButton className={clipboard.pendingCount ? 'native-icon-action active' : 'native-icon-action'} data-topbar-primary-action title={clipboard.pendingCount ? `剪贴板待保存 ${clipboard.pendingCount} 条` : '读取并保存剪贴板内容'} aria-label={clipboard.pendingCount ? `剪贴板待保存 ${clipboard.pendingCount} 条` : '读取并保存剪贴板内容'} onClick={clipboard.onOpen}>
            <Bell size={18}>{clipboard.pendingCount ? <circle cx="18" cy="5" r="3" fill="var(--apple-danger)" stroke="var(--apple-surface)" strokeWidth="1" /> : null}</Bell>
          </NativeButton>
        ) : null}
        {!compactEntry ? <>
        <NativeButton
          className={globalSearchOpen ? 'native-icon-action active' : 'native-icon-action'}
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
        {module !== 'exam' ? (
          <NativeButton
            className="native-icon-action"
            data-topbar-primary-action
            data-mobile-secondary-action
            ref={mobile ? undefined : inspectorTriggerRef}
            title="打开或关闭检查器（⌘⌥I）"
            aria-label={inspectorVisible ? '关闭检查器' : '打开检查器'}
            aria-expanded={inspectorVisible}
            aria-controls="workspace-inspector"
            onClick={onToggleInspector}
          >
            <PanelRight size={18} />
          </NativeButton>
        ) : null}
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
            <NativePopover
              open={moreOpen}
              placement="bottom-end"
              aria-label="更多应用操作"
              anchor={moreTrigger}
            >
              {moreMenu}
            </NativePopover>
          )}
        </span>
      </div>
    </AppToolbar>
  )
}