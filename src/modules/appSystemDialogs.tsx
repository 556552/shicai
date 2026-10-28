import { Suspense, type ComponentProps } from 'react'
import {
  AppleWidgetPreviewDialog,
  CommandPaletteDialog,
  FeedbackCenter,
  ResultFullscreenDialog,
  SyncConflictCenter,
  SystemSettingsDialog,
} from './appLazyComponents'
import { BackgroundAssetDetailDialog, BackgroundLibraryPanel } from './backgrounds'
import { DeferredDialogLoading } from './deferredDialogLoading'
import { SystemSettingsLoadingDialog } from './systemSettingsLoadingDialog'

export type AppSystemDialogsProps = {
  backgroundDetail: ComponentProps<typeof BackgroundAssetDetailDialog> | null
  backgroundLibrary: ComponentProps<typeof BackgroundLibraryPanel> | null
  commandPalette: ComponentProps<typeof CommandPaletteDialog> | null
  conflictCenter: ComponentProps<typeof SyncConflictCenter> | null
  feedbackCenter: ComponentProps<typeof FeedbackCenter> | null
  onDeferredReady: () => void
  resultFullscreen: ComponentProps<typeof ResultFullscreenDialog> | null
  systemSettings: ComponentProps<typeof SystemSettingsDialog> | null
  widgetPreview: ComponentProps<typeof AppleWidgetPreviewDialog> | null
}

/** Application-level dialogs kept in their original portal order. */
export function AppSystemDialogs({
  backgroundDetail,
  backgroundLibrary,
  commandPalette,
  conflictCenter,
  feedbackCenter,
  onDeferredReady,
  resultFullscreen,
  systemSettings,
  widgetPreview,
}: AppSystemDialogsProps) {
  return (
    <>
      {conflictCenter ? <SyncConflictCenter {...conflictCenter} /> : null}
      {commandPalette ? <CommandPaletteDialog {...commandPalette} /> : null}
      {widgetPreview ? <AppleWidgetPreviewDialog {...widgetPreview} /> : null}
      {feedbackCenter ? <FeedbackCenter {...feedbackCenter} /> : null}

      {systemSettings ? (
        <Suspense fallback={<SystemSettingsLoadingDialog onReady={onDeferredReady} onClose={systemSettings.onClose} />}>
          <SystemSettingsDialog {...systemSettings} />
        </Suspense>
      ) : null}

      {resultFullscreen ? (
        <Suspense fallback={<DeferredDialogLoading label="全屏结果" onReady={onDeferredReady} onClose={resultFullscreen.onClose} />}>
          <ResultFullscreenDialog {...resultFullscreen} />
        </Suspense>
      ) : null}

      {backgroundLibrary ? <BackgroundLibraryPanel {...backgroundLibrary} /> : null}
      {backgroundDetail ? <BackgroundAssetDetailDialog {...backgroundDetail} /> : null}
    </>
  )
}