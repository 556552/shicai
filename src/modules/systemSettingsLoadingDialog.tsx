import { useEffect } from 'react'
import { DialogPortal, NativeDialog, NativeEmptyState } from '../ui/native'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import { useMobileTabBarLayout } from './useAppEnvironment'

// 中文注释：系统设置弹窗的懒加载占位。抽出为独立模块，给 App.tsx 结构预算腾出空间；
// 行为与原内联组件完全一致：卸载时在下一帧通知 onReady，供上层刷新弹窗内容键。
export function SystemSettingsLoadingDialog({ onReady, onClose }: { onReady: () => void; onClose: () => void }) {
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  useEffect(() => () => { window.setTimeout(onReady, 0) }, [onReady])
  return (
    <DialogPortal>
      <NativeDialog
        className="system-settings-drawer system-settings-loading-drawer"
        overlayClassName="system-settings-overlay"
        label="正在打开设置"
        title="正在打开设置"
        onClose={onClose}
        leaveWorkspaceChrome={leaveWorkspaceChrome}
        aria-busy="true"
      >
        <NativeEmptyState className="system-settings-loading-state" role="status" aria-live="polite" icon={<DesignStateIcon name="file" />} title="正在打开设置" description="管理工具仅在需要时加载。" />
      </NativeDialog>
    </DialogPortal>
  )
}