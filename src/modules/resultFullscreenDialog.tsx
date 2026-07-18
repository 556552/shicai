import { Copy, Download, Eye, EyeOff, ImagePlus, MoreHorizontal, RefreshCw, Settings, Sparkles, X } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { DisplayItem, MaterialGroupDisplayConfig, ResultDisplayMode } from '../displayEngine'
import {
  LoadMoreButton,
  MediaResultGrid,
  ResultDensityToggle,
  ResultDisplayModeToggle,
  TextResultPreview,
} from '../resultView'
import type { MaterialAsset, MediaHistoryPayload, PreviewImage, ResultDensity } from '../resultTypes'
import { DialogPortal, NativeButton, NativePopover } from '../ui/native'
import type { BackgroundAsset } from './backgrounds'
import type { BackgroundRenderProfile, BackgroundRenderQuality } from './backgroundColorPipeline'
import { FullscreenDynamicBackground } from './FullscreenDynamicBackground'

export type ResultFullscreenDialogProps = {
  activeDisplayConfig: MaterialGroupDisplayConfig | null
  background: BackgroundAsset | null
  backgroundClassName: string
  backgroundLoading: boolean
  backgroundMotionActive: boolean
  backgroundProfile: BackgroundRenderProfile
  backgroundQuality: BackgroundRenderQuality
  backgroundStyle: CSSProperties
  backgroundViewportFallback: boolean
  controlsVisible: boolean
  density: ResultDensity
  diagnosticsVisible: boolean
  displayMode: ResultDisplayMode
  expandedKeys: Set<string>
  fallbackItems: string[]
  groupDisplayConfigs: Map<number, MaterialGroupDisplayConfig>
  hasStructuredResult: boolean
  hiddenResultCount: number
  mediaAssets: MaterialAsset[]
  mediaDetailsVisible: boolean
  mediaPayload: MediaHistoryPayload | null
  moreOpen: boolean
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
  onFeedback: (display: DisplayItem) => void
  onLoadMore: () => void
  onMediaDetailsToggle: () => void
  onMoreOpenChange: (open: boolean) => void
  onOpenBackgroundLibrary: () => void
  onOpenImage: (images: PreviewImage[], index: number) => void
  onPickBackground: () => void
  onRevealControls: () => void
  onToggleExpanded: (key: string, display?: DisplayItem) => void
  onToggleMotion: () => void
}

/** Keeps the presentation-only runtime out of the primary generation bundle. */
export function ResultFullscreenDialog(props: ResultFullscreenDialogProps) {
  const closeMenuAndRun = (action: () => void) => {
    props.onMoreOpenChange(false)
    action()
  }

  return (
    <DialogPortal>
      <section
        className={`${props.backgroundClassName} ${props.controlsVisible || props.moreOpen ? 'controls-visible' : 'controls-hidden'}`}
        style={props.backgroundStyle}
        role="dialog"
        aria-modal="true"
        aria-label="结果预览"
        onPointerMove={props.onRevealControls}
        onTouchEnd={props.onRevealControls}
        onKeyDownCapture={(event) => {
          if (event.key === 'Tab') props.onRevealControls()
        }}
      >
        <FullscreenDynamicBackground
          asset={props.background}
          motionEnabled={props.backgroundMotionActive}
          profile={props.backgroundProfile}
          quality={props.backgroundQuality}
        />
        <div className="result-fullscreen-panel">
          <header className="result-fullscreen-header">
            <div><span className="eyebrow">结果预览</span><strong>{props.resultCount} 条</strong></div>
            <div className="button-row result-fullscreen-toolbar" role="toolbar" aria-label="结果预览工具栏">
              <NativeButton className="native-action-button" type="button" title="复制结果" onClick={props.onCopy} disabled={!props.resultText}>
                <Copy size={17} /><span>复制</span>
              </NativeButton>
              <span className="result-fullscreen-more-anchor" onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) props.onMoreOpenChange(false)
              }}>
                <NativePopover
                  open={props.moreOpen}
                  placement="bottom-end"
                  aria-label="更多结果操作"
                  anchor={(
                    <NativeButton className="native-icon-action" type="button" title="更多结果操作" aria-label="更多结果操作" aria-expanded={props.moreOpen} onClick={() => props.onMoreOpenChange(!props.moreOpen)}>
                      <MoreHorizontal size={19} />
                    </NativeButton>
                  )}
                >
                  <div className="result-fullscreen-menu">
                    <NativeButton onClick={() => closeMenuAndRun(props.onExport)} disabled={!props.resultText}><Download size={17} /><span>导出</span></NativeButton>
                    <section>
                      <small>展示方式</small>
                      <ResultDisplayModeToggle mode={props.displayMode} onChange={props.onDisplayModeChange} />
                      <ResultDensityToggle density={props.density} onChange={props.onDensityChange} />
                      {props.mediaAssets.length ? (
                        <NativeButton aria-pressed={props.mediaDetailsVisible} onClick={props.onMediaDetailsToggle}>
                          {props.mediaDetailsVisible ? <EyeOff size={17} /> : <Eye size={17} />}<span>图片信息</span>
                        </NativeButton>
                      ) : null}
                    </section>
                    <section>
                      <small>外观</small>
                      <NativeButton onClick={props.onPickBackground} disabled={!props.statusOk || props.backgroundLoading}><RefreshCw size={17} /><span>换背景</span></NativeButton>
                      <NativeButton onClick={() => closeMenuAndRun(props.onOpenBackgroundLibrary)}><ImagePlus size={17} /><span>背景库</span></NativeButton>
                      <NativeButton aria-pressed={props.backgroundMotionActive} onClick={props.onToggleMotion} disabled={props.backgroundViewportFallback}><Sparkles size={17} /><span>动态背景</span></NativeButton>
                    </section>
                    {import.meta.env.DEV || props.diagnosticsVisible ? (
                      <section><small>高级</small><NativeButton aria-pressed={props.diagnosticsVisible} onClick={props.onDiagnosticsToggle}><Settings size={17} /><span>展示诊断</span></NativeButton></section>
                    ) : null}
                  </div>
                </NativePopover>
              </span>
              <NativeButton className="native-icon-action" type="button" title="关闭全屏预览" aria-label="关闭全屏预览" onClick={props.onClose}><X size={20} /></NativeButton>
            </div>
          </header>

          <div className="result-fullscreen-body">
            <div className="result-fullscreen-stream">
              {props.hasStructuredResult && props.mediaPayload ? (
                <div className="result-fullscreen-media">
                  <MediaResultGrid
                    payload={props.mediaPayload}
                    assets={props.mediaAssets}
                    visibleLimit={props.visibleLimit}
                    density={props.density}
                    displayMode={props.displayMode}
                    displayConfig={props.activeDisplayConfig}
                    displayConfigs={props.groupDisplayConfigs}
                    expandedKeys={props.expandedKeys}
                    showDiagnostics={props.diagnosticsVisible}
                    showMediaDetails={props.mediaDetailsVisible}
                    onFeedback={props.onFeedback}
                    onCopyDisplay={props.onCopyDisplay}
                    onToggleExpanded={props.onToggleExpanded}
                    fullscreen
                    onOpenImage={props.onOpenImage}
                  />
                  <LoadMoreButton hiddenCount={props.hiddenResultCount} pageSize={props.resultPageSize} onLoad={props.onLoadMore} />
                </div>
              ) : (
                <>
                  <TextResultPreview
                    items={props.fallbackItems}
                    visibleLimit={props.visibleLimit}
                    density={props.density}
                    displayMode={props.displayMode}
                    displayConfig={props.activeDisplayConfig}
                    expandedKeys={props.expandedKeys}
                    showDiagnostics={props.diagnosticsVisible}
                    onFeedback={props.onFeedback}
                    onCopyDisplay={props.onCopyDisplay}
                    onToggleExpanded={props.onToggleExpanded}
                    fullscreen
                  />
                  <LoadMoreButton hiddenCount={props.hiddenResultCount} pageSize={props.resultPageSize} onLoad={props.onLoadMore} />
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    </DialogPortal>
  )
}
