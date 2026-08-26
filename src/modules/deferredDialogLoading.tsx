import { DialogPortal } from '../ui/native'
import { useEffect } from 'react'
import { useMobileTabBarLayout } from './useAppEnvironment'

/** Preserves immediate feedback while a low-frequency dialog chunk is fetched. */
export function DeferredDialogLoading({ label, onReady }: { label: string; onReady?: () => void }) {
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  useEffect(() => () => {
    if (onReady) window.setTimeout(onReady, 0)
  }, [onReady])

  return (
    <DialogPortal>
      <section
        className="native-dialog-overlay"
        role="dialog"
        aria-modal={!leaveWorkspaceChrome}
        {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
        aria-label={`正在打开${label}`}
        aria-busy="true"
      >
        <div className="native-dialog deferred-dialog-loading">
          <section className="workspace-module-loading" role="status" aria-live="polite">
            <span><strong>正在打开{label}</strong><small>此工具仅在需要时加载。</small></span>
            <i aria-hidden="true"><b /><b /><b /></i>
          </section>
        </div>
      </section>
    </DialogPortal>
  )
}
