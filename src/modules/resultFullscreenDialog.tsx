import { PreviewExtensionControl } from './PreviewExtensionControl'
import { useResultFullscreenMarking } from './resultFullscreenMarking'
import moreAsset from '../assets/common/more-horizontal.svg'
import { BookOpen, Copy, FileText, LayoutGrid, List, Sparkles, Table2 } from 'lucide-react'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DisplayItem, MaterialGroupDisplayConfig, ResultDisplayMode } from '../displayEngine'
import {
  LoadMoreButton,
  MediaResultGrid,
  ResultDensityToggle,
  ResultDisplayModeToggle,
  TextResultPreview,
} from '../resultView'
import type { MaterialAsset, MediaHistoryPayload, PreviewImage, ResultDensity } from '../resultTypes'
import { DialogPortal, NativeButton, NativePopover, NativeSelectField, useDismissTransition } from '../ui/native'
import type { BackgroundAsset } from './backgrounds'
import type { BackgroundRenderProfile, BackgroundRenderQuality } from './backgroundColorPipeline'
import type { BackgroundEngineState } from './backgroundEngine'
import { MOBILE_CHROME_QUERY, MOBILE_TAB_BAR_QUERY } from './useAppEnvironment'
import '../styles/apple-effects.css'

function FullscreenBackgroundFallback({ fallbackGradient }: { fallbackGradient?: string }) {
  return <div className="fullscreen-background" style={{ backgroundImage: fallbackGradient }} aria-hidden="true" />
}

// 背景独立加载；请求失败也保留静态背景及预览操作，刷新页面后可重新加载。
const FullscreenDynamicBackground = lazy(() => import('./FullscreenDynamicBackground')
  .then((module) => ({ default: module.FullscreenDynamicBackground }))
  .catch(() => ({ default: FullscreenBackgroundFallback })))

export type ResultFullscreenDialogProps = {
  activeDisplayConfig: MaterialGroupDisplayConfig | null
  background: BackgroundAsset | null
  backgroundClassName: string
  backgroundLoading: boolean
  backgroundMotionActive: boolean
  backgroundProfile: BackgroundRenderProfile
  backgroundQuality: BackgroundRenderQuality
  backgroundStyle: CSSProperties
  backgroundFallbackGradient?: string
  backgroundViewportFallback: boolean
  /** 控制条静止后自动隐藏的毫秒数，默认 2800。 */
  controlsAutoHideMs?: number
  density: ResultDensity
  diagnosticsVisible: boolean
  displayMode: ResultDisplayMode
  expandedKeys: Set<string>
  fallbackItems: string[]
  groupDisplayConfigs: Map<number, MaterialGroupDisplayConfig>
  sourceGroupNames?: Map<number, string>
  hasStructuredResult: boolean
  hiddenResultCount: number
  mediaAssets: MaterialAsset[]
  mediaPayload: MediaHistoryPayload | null
  resultCount: number
  resultPageSize: number
  resultText: string
  statusOk: boolean
  visibleLimit: number
  onClose: () => void
  onCopy: () => void
  onCopyDisplay: (display: DisplayItem) => void
  onDensityChange: (density: ResultDensity) => void
  onDiagnosticsToggle: () => void
  onDisplayModeChange: (mode: ResultDisplayMode) => void
  onExport: () => void
  onFeedback?: (display: DisplayItem) => void
  onLoadMore: () => void
  onOpenBackgroundLibrary: () => void
  onOpenImage: (images: PreviewImage[], index: number) => void
  onPickBackground: () => void
  onToggleExpanded: (key: string, display?: DisplayItem) => void
  onToggleMotion: () => void
}

// 中文注释：控制条静止后自动隐藏的默认毫秒数，可经 controlsAutoHideMs 覆盖。
const DEFAULT_CONTROLS_AUTO_HIDE_MS = 2800
const DEFAULT_RESULT_COLUMNS = 40
const RESULT_ROW_LAYOUT_OPTIONS = [
  { value: 'auto', label: '自适应' },
  { value: 'compact', label: '紧凑' },
  ...[10, 20, 30, 40, 50].map((count) => ({ value: String(count), label: `一行 ${count} 个` })),
]

const MOBILE_CHROME_BOTTOM = 'calc(var(--mobile-nav-height) + max(var(--apple-space-2), env(safe-area-inset-bottom, 0px)))'

function useMatchMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

/** 窄屏预览让出顶栏/底栏。apple-effects 的 inset:0 后于 apple-mobile 加载，底边必须写进 inline style。 */
function useMobileChromeInset(): { mobile: boolean; style?: CSSProperties } {
  const mobile = useMatchMedia(MOBILE_CHROME_QUERY)
  const tabBar = useMatchMedia(MOBILE_TAB_BAR_QUERY)
  const [topState, setTopState] = useState<{ mobile: boolean; value: number } | null>(null)
  const top = topState?.mobile === mobile ? topState.value : null

  useLayoutEffect(() => {
    if (!mobile) return

    const apply = () => {
      const topbar = document.querySelector<HTMLElement>('.topbar')
      const next = Math.round(topbar?.getBoundingClientRect().bottom ?? 0)
      setTopState((current) => current?.mobile && current.value === next ? current : { mobile: true, value: next })
      const appRoot = document.getElementById('root')
      if (appRoot) {
        appRoot.removeAttribute('inert')
        if (appRoot.getAttribute('aria-hidden') === 'true') appRoot.removeAttribute('aria-hidden')
      }
    }
    apply()
    const topbar = document.querySelector<HTMLElement>('.topbar')
    if (!topbar || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(apply)
    observer.observe(topbar)
    window.addEventListener('resize', apply)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', apply)
    }
  }, [mobile])

  return {
    mobile,
    style: mobile && top !== null
      ? { top, ...(tabBar ? { bottom: MOBILE_CHROME_BOTTOM } : {}) }
      : undefined,
  }
}

/** Keeps the presentation-only runtime out of the primary generation bundle. */
export function ResultFullscreenDialog(props: ResultFullscreenDialogProps) {
  // 中文注释：控制条显隐、更多菜单与图片信息均为全屏内的局部状态，随对话框挂载重置——
  // 每次进入全屏都优先展示图片内容，详细信息按需开启，避免这些高频状态触发 App 整树重渲染。
  const [controlsVisible, setControlsVisible] = useState(true)
  const [mediaDetailsVisible, setMediaDetailsVisible] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [extensionOpen, setExtensionOpen] = useState(false)
  const [extensionSlot, setExtensionSlot] = useState<HTMLDivElement | null>(null)
  // 默认/卡片模式下打开全屏先按 40 列预览；显式选择的阅读/表格/清单/原文模式保持原样。
  const [columnCount, setColumnCount] = useState<number | undefined>(() =>
    props.displayMode === 'auto' || props.displayMode === 'card' ? DEFAULT_RESULT_COLUMNS : undefined,
  )
  const density = columnCount === undefined ? props.density : 'compact'
  const displayMode = columnCount === undefined ? props.displayMode : 'card'
  const [advancedMenu, setAdvancedMenu] = useState(false)
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false)
  const [backgroundState, setBackgroundState] = useState<BackgroundEngineState | 'loading'>('loading')
  const controlsTimerRef = useRef<number | null>(null)
  const moreRef = useRef<HTMLSpanElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const controlsAutoHideMs = props.controlsAutoHideMs ?? DEFAULT_CONTROLS_AUTO_HIDE_MS
  const chromeInset = useMobileChromeInset()
  // 结果变化时重建标记 store，控制器随之撤销旧连接；无需序列化整份结果。
  const marking = useResultFullscreenMarking(props.resultCount, props.mediaPayload ?? props.resultText)

  // 中文注释：交互后先展示控制条，并重置自动隐藏倒计时。
  const revealControls = useCallback(() => {
    setControlsVisible(true)
    if (controlsTimerRef.current !== null) window.clearTimeout(controlsTimerRef.current)
    controlsTimerRef.current = window.setTimeout(() => setControlsVisible(false), controlsAutoHideMs)
  }, [controlsAutoHideMs])

  // 中文注释：进入全屏即启动自动隐藏倒计时；初始 state 已显示控制条，
  // effect 只同步外部定时器，避免额外的级联渲染。
  useEffect(() => {
    controlsTimerRef.current = window.setTimeout(() => setControlsVisible(false), controlsAutoHideMs)
    return () => {
      if (controlsTimerRef.current !== null) window.clearTimeout(controlsTimerRef.current)
    }
  }, [controlsAutoHideMs])

  const closeMenuAndRun = (action: () => void) => {
    setMoreOpen(false)
    action()
  }

  const changeDisplayMode = (mode: ResultDisplayMode) => {
    setColumnCount(undefined)
    props.onDisplayModeChange(mode)
  }
  const changeDensity = (nextDensity: ResultDensity) => {
    setColumnCount(undefined)
    props.onDensityChange(nextDensity)
  }

  const { closing, requestClose } = useDismissTransition(props.onClose)
  // 窄屏把列数放进展示设置，切换窗口尺寸时沿用同一份选择。
  const rowLayout = (
    <NativeSelectField
      className="result-display-mode"
      label={null}
      aria-label="每行展示数量"
      title="每行展示数量上限，实际列数随窗口和内容调整"
      value={columnCount === undefined ? density === 'compact' && displayMode === 'card' ? 'compact' : 'auto' : String(columnCount)}
      options={RESULT_ROW_LAYOUT_OPTIONS}
      onChange={(value) => {
        setColumnCount(value === 'compact' || value === 'auto' ? undefined : Number(value))
        if (value === 'compact') { props.onDensityChange('compact'); props.onDisplayModeChange('card') }
        else if (value === 'auto') changeDisplayMode('auto')
      }}
    />
  )

  return (
    <DialogPortal>
      <section
        className={`${props.backgroundClassName} ${density} ${controlsVisible || moreOpen || extensionOpen ? 'controls-visible' : 'controls-hidden'}${closing ? ' closing' : ''}`}
        data-result-columns={columnCount}
        style={chromeInset.style ? { ...props.backgroundStyle, ...chromeInset.style } : props.backgroundStyle}
        role="dialog"
        aria-modal={!chromeInset.mobile}
        {...(chromeInset.mobile ? { 'data-leave-workspace-chrome': '' } : {})}
        aria-label="结果预览"
        onPointerMove={revealControls}
        onTouchEnd={revealControls}
        onKeyDownCapture={(event) => {
          if (event.key === 'Tab') revealControls()
        }}
      >
        <Suspense fallback={<FullscreenBackgroundFallback fallbackGradient={props.backgroundFallbackGradient} />}>
          <FullscreenDynamicBackground
            asset={props.background}
            fallbackGradient={props.backgroundFallbackGradient}
            motionEnabled={props.backgroundMotionActive}
            profile={props.backgroundProfile}
            quality={props.backgroundQuality}
            onStateChange={setBackgroundState}
          />
        </Suspense>
        <div className="result-fullscreen-panel">
          <header className="result-fullscreen-header">
            <div><span className="eyebrow">结果预览</span><strong>{props.resultCount} 条</strong></div>
            {/* 横向滚动时将键盘焦点完整带入视野，保留控件的自然触控宽度。 */}
            <div ref={toolbarRef} className="button-row result-fullscreen-toolbar" role="toolbar" aria-label="结果预览工具栏" onKeyDown={(event) => {
              // 第一次 Escape 只退出展示选项，再次按键才由全屏处理。
              if (event.key !== 'Escape' || !moreOpen) return
              event.preventDefault()
              event.stopPropagation()
              setMoreOpen(false)
              moreRef.current?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus()
            }} onBlur={(event) => {
              if (moreOpen && !moreRef.current?.contains(event.relatedTarget)) setMoreOpen(false)
            }} onFocus={(event) => {
              // 浮层管理自己的滚动，避免按下按钮时焦点冒泡把按钮移出原点击位置。
              if (!event.target.closest('[popover]')) event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            }}>
              {chromeInset.mobile ? null : rowLayout}
              <NativeButton className="native-action-button" type="button" title="复制结果" aria-label="复制结果" onClick={props.onCopy} disabled={!props.resultText}>
                <Copy size={16} aria-hidden="true" />
                <span>复制</span>
              </NativeButton>
              <PreviewExtensionControl store={marking.store} count={props.resultCount} visibleLimit={props.visibleLimit} onLoadMore={props.onLoadMore} open={extensionOpen} onOpenChange={setExtensionOpen} alignmentRef={toolbarRef} menuSlot={chromeInset.mobile ? extensionSlot : undefined} />
              <span ref={moreRef} className="result-fullscreen-more-anchor" data-dialog-escape={moreOpen ? 'local' : undefined}>
                <NativePopover
                  open={moreOpen}
                  alignmentRef={toolbarRef}
                  offset={22}
                  placement="bottom-end"
                  aria-label="更多结果操作"
                  anchor={(
                    <NativeButton className="native-icon-action" type="button" title="更多结果操作" aria-label="更多结果操作" aria-expanded={moreOpen} onClick={() => { setAdvancedMenu(false); setMoreOpen((open) => !open) }}>
                      <NativeAssetIcon asset={moreAsset} size={18} />
                    </NativeButton>
                  )}
                >
                  <div className={`result-fullscreen-menu${advancedMenu ? ' is-advanced' : ''}`}>
                    {advancedMenu ? <>
                      <NativeButton onClick={() => setAdvancedMenu(false)}>返回展示选项</NativeButton>
                      <ResultDisplayModeToggle mode={displayMode} onChange={changeDisplayMode} />
                      {props.mediaAssets.length ? <NativeButton aria-pressed={mediaDetailsVisible} onClick={() => setMediaDetailsVisible((visible) => !visible)}>图片信息</NativeButton> : null}
                      {import.meta.env.DEV || props.diagnosticsVisible ? <NativeButton aria-pressed={props.diagnosticsVisible} onClick={props.onDiagnosticsToggle}>展示诊断</NativeButton> : null}
                    </> : <>
                      <div className="result-fullscreen-menu-actions">
                        <strong>展示设置</strong>
                        <NativeButton className="native-icon-action result-fullscreen-advanced-trigger" title="高级展示选项" aria-label="高级展示选项" onClick={() => setAdvancedMenu(true)}><NativeAssetIcon asset={moreAsset} size={18} /></NativeButton>
                      </div>
                      <section aria-label="展示方式">
                        <strong>展示方式</strong>
                        <div className="result-fullscreen-mode-options" role="group" aria-label="结果展示方式">
                          {([{ value: 'card', label: '卡片', icon: LayoutGrid }, { value: 'list', label: '清单', icon: List }, { value: 'table', label: '表格', icon: Table2 }, { value: 'document', label: '阅读', icon: BookOpen }, { value: 'raw', label: '原文', icon: FileText }, { value: 'auto', label: '自动', icon: Sparkles }] as const).map(({ value, label, icon: Icon }) => <NativeButton key={value} aria-pressed={displayMode === value} onClick={() => changeDisplayMode(value)}><Icon size={16} aria-hidden="true" />{label}</NativeButton>)}
                        </div>
                      </section>
                      <section aria-label="布局密度">
                        <strong>布局密度</strong>
                        {chromeInset.mobile ? rowLayout : null}
                        <ResultDensityToggle density={density} onChange={changeDensity} />
                        <small>每行数量为上限，实际列数随窗口和内容调整。</small>
                      </section>
                      <section aria-label="背景外观">
                        <strong>背景</strong>
                        <div className="result-fullscreen-menu-actions">
                          <NativeButton title="从随机池更换背景，并取消固定选图" onClick={props.onPickBackground} disabled={!props.statusOk || props.backgroundLoading}>换背景</NativeButton>
                          <NativeButton onClick={() => closeMenuAndRun(props.onOpenBackgroundLibrary)}>背景库</NativeButton>
                          <NativeButton aria-pressed={props.backgroundMotionActive} onClick={props.onToggleMotion} disabled={props.backgroundViewportFallback}>动态背景</NativeButton>
                        </div>
                      </section>
                      {chromeInset.mobile ? <div ref={setExtensionSlot} /> : null}
                      <NativeButton onClick={() => closeMenuAndRun(props.onExport)} disabled={!props.resultText}>导出</NativeButton>
                    </>}
                  </div>
                </NativePopover>
              </span>
              <NativeButton className="native-icon-action" type="button" data-result-close title="关闭全屏预览" aria-label="关闭全屏预览" onClick={requestClose}><NativeCloseIcon /></NativeButton>
            </div>
          </header>

          <div className="result-fullscreen-body" onClick={marking.onClick}>
            <div className="result-fullscreen-stream">
              {props.backgroundLoading || backgroundState === 'fallback' ? <div className="result-fullscreen-notice" role="status">{props.backgroundLoading ? '正在读取背景…' : '动态背景暂不可用，已显示静态背景'}</div> : null}
              {props.hasStructuredResult && props.mediaPayload ? (
                <div className="result-fullscreen-media">
                  <MediaResultGrid
                    payload={props.mediaPayload}
                    assets={props.mediaAssets}
                    visibleLimit={props.visibleLimit}
                    density={density}
                    columnCount={columnCount}
                    displayMode={displayMode}
                    displayConfig={props.activeDisplayConfig}
                    displayConfigs={props.groupDisplayConfigs}
                    sourceGroupNames={props.sourceGroupNames}
                    expandedKeys={props.expandedKeys}
                    showDiagnostics={props.diagnosticsVisible && diagnosticsExpanded}
                    showMediaDetails={mediaDetailsVisible}
                    onFeedback={props.onFeedback}
                    onCopyDisplay={props.onCopyDisplay}
                    onToggleExpanded={props.onToggleExpanded}
                    fullscreen
                    renderMarker={marking.renderMarker}
                    onOpenImage={props.onOpenImage}
                  />
                  <LoadMoreButton hiddenCount={props.hiddenResultCount} pageSize={props.resultPageSize} onLoad={props.onLoadMore} />
                </div>
              ) : (
                <>
                  <TextResultPreview
                    items={props.fallbackItems}
                    visibleLimit={props.visibleLimit}
                    density={density}
                    columnCount={columnCount}
                    displayMode={displayMode}
                    displayConfig={props.activeDisplayConfig}
                    expandedKeys={props.expandedKeys}
                    showDiagnostics={props.diagnosticsVisible && diagnosticsExpanded}
                    onFeedback={props.onFeedback}
                    onCopyDisplay={props.onCopyDisplay}
                    onToggleExpanded={props.onToggleExpanded}
                    fullscreen
                    renderMarker={marking.renderMarker}
                  />
                  <LoadMoreButton hiddenCount={props.hiddenResultCount} pageSize={props.resultPageSize} onLoad={props.onLoadMore} />
                </>
              )}
              {props.diagnosticsVisible ? <details className="result-fullscreen-diagnostics" onToggle={(event) => setDiagnosticsExpanded(event.currentTarget.open)}>
                <summary>展示诊断 · 共 {props.resultCount} 条结果</summary>
                <p>各条结果的解析与展示信息已展开，可在对应卡片中查看。</p>
              </details> : null}
            </div>
          </div>
        </div>
      </section>
    </DialogPortal>
  )
}