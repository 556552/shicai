import { useEffect } from 'react'
import { Settings } from 'lucide-react'
import { DialogPortal } from '../ui/native'
import { useMobileTabBarLayout } from './useAppEnvironment'

// 中文注释：系统设置弹窗的懒加载占位。抽出为独立模块，给 App.tsx 结构预算腾出空间；
// 行为与原内联组件完全一致：卸载时在下一帧通知 onReady，供上层刷新弹窗内容键。
export function SystemSettingsLoadingDialog({ onReady }: { onReady: () => void }) {
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  useEffect(() => () => { window.setTimeout(onReady, 0) }, [onReady])
  return (
    <DialogPortal>
      <section
        className="system-settings-overlay"
        role="dialog"
        aria-modal={!leaveWorkspaceChrome}
        {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
        aria-label="正在打开系统设置"
        aria-busy="true"
      >
        <div className="system-settings-drawer">
          <section className="workspace-module-loading" role="status" aria-live="polite">
            <Settings size={24} />
            <span><strong>正在打开设置</strong><small>管理工具仅在需要时加载。</small></span>
          </section>
        </div>
      </section>
    </DialogPortal>
  )
}
