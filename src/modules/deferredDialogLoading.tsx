import { DialogPortal, NativeDialog } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import closeAsset from '../assets/generator/close.svg'
import fileAsset from '../assets/generator/file-text.svg'
import { useEffect } from 'react'
import { useMobileTabBarLayout } from './useAppEnvironment'

/** Preserves immediate feedback while a low-frequency dialog chunk is fetched. */
export function DeferredDialogLoading({ label, onReady, onClose }: { label: string; onReady?: () => void; onClose?: () => void }) {
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  useEffect(() => () => {
    if (onReady) window.setTimeout(onReady, 0)
  }, [onReady])

  return (
    <DialogPortal>
      <NativeDialog className="generator-core-dialog deferred-dialog-loading" label={`正在打开${label}`} title={`正在打开${label}`} leaveWorkspaceChrome={leaveWorkspaceChrome} closeIcon={<NativeAssetIcon asset={closeAsset} size={18} />} onClose={onClose} aria-busy="true">
        <section className="deferred-dialog-loading-card" role="status" aria-live="polite">
          <NativeAssetIcon asset={fileAsset} size={24} />
          <strong>正在打开{label}</strong>
          <p>此工具仅在需要时加载。</p>
        </section>
      </NativeDialog>
    </DialogPortal>
  )
}
