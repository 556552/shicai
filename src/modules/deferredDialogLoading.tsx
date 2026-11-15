import { DialogPortal, NativeButton, NativeDialog } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import closeAsset from '../assets/generator/close.svg'
import fileAsset from '../assets/generator/file-text.svg'
import { useEffect, type ReactNode } from 'react'
import { DeferredComponent, type DeferredComponentProps } from '../ui/DeferredComponent'
import { useMobileTabBarLayout } from './useAppEnvironment'

/** Preserves immediate feedback while a low-frequency dialog chunk is fetched. */
export function DeferredDialogLoading({ label, onReady, onClose, loading = true, children, leaveWorkspaceChrome: preserveChrome }: { label: string; onReady?: () => void; onClose?: () => void; loading?: boolean; children?: ReactNode; leaveWorkspaceChrome?: boolean }) {
  const mobileChrome = useMobileTabBarLayout()
  const leaveWorkspaceChrome = preserveChrome ?? mobileChrome
  useEffect(() => () => {
    if (onReady) window.setTimeout(onReady, 0)
  }, [onReady])

  const title = loading ? `正在打开${label}` : label
  return (
    <DialogPortal>
      <NativeDialog className="generator-core-dialog deferred-dialog-loading" label={title} title={title} leaveWorkspaceChrome={leaveWorkspaceChrome} closeIcon={<NativeAssetIcon asset={closeAsset} size={18} />} onClose={onClose} aria-busy={loading}>
        <section className="deferred-dialog-loading-card" role={loading ? 'status' : 'alert'} aria-live={loading ? 'polite' : 'assertive'}>
          <NativeAssetIcon asset={fileAsset} size={24} />
          {loading ? <><strong>正在打开{label}</strong><p>此工具仅在需要时加载。</p></> : children}
        </section>
      </NativeDialog>
    </DialogPortal>
  )
}

/** 冷加载、失败重试与取消共用弹窗外壳，完成后交接给实际工具并恢复同一入口。 */
export function DeferredDialog<Props extends object>({ load, componentProps, label, onClose, leaveWorkspaceChrome = false }: Pick<DeferredComponentProps<Props>, 'load' | 'componentProps' | 'label'> & { onClose: () => void; leaveWorkspaceChrome?: boolean }) {
  return <DeferredComponent load={load} componentProps={componentProps} label={label} restoreFocusOnRetry
    fallback={<DeferredDialogLoading label={label} onClose={onClose} leaveWorkspaceChrome={leaveWorkspaceChrome} />}
    errorFallback={(retry) => <DeferredDialogLoading label={label} onClose={onClose} loading={false} leaveWorkspaceChrome={leaveWorkspaceChrome}>
      <strong>{label}暂时无法打开</strong>
      <p>{retry ? '可以重试，或取消后继续当前工作。' : '重试仍未成功，请关闭后稍后再试。'}</p>
      <div className="button-row">
        {retry ? <NativeButton className="native-action-button" onClick={retry}>重试打开{label}</NativeButton> : null}
        <NativeButton className="native-action-button" onClick={onClose}>取消</NativeButton>
      </div>
    </DeferredDialogLoading>} />
}
