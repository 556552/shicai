import { useEffect, useEffectEvent, useRef } from 'react'
import { withoutSearchDetailHistory } from './useSearchResultReturn'
import { isTauriRuntime } from '../backend'
import { isWorkspaceModule, workspaceModuleAllowed, type WorkspaceModule } from './workspaceRegistry'

/** 只同步工作区目的地；筛选、生成会话和弹层继续由原有控制器保留。 */
export function useWorkspaceBrowserHistory({ activeModule, permissions, onRestore }: {
  activeModule: WorkspaceModule
  permissions?: ReadonlySet<string>
  onRestore: (module: WorkspaceModule) => void
}) {
  const initialized = useRef(false)
  const restore = useEffectEvent(() => {
    const requested = new URL(window.location.href).searchParams.get('workspace')
    // 历史地址可能已失效或失去访问权限；留在当前工作区，不制造新的前进记录。
    if (!isWorkspaceModule(requested) || !workspaceModuleAllowed(requested, permissions)) {
      writeWorkspaceLocation(activeModule, 'replaceState')
      return
    }
    if (requested !== activeModule) onRestore(requested)
  })

  useEffect(() => {
    if (typeof window === 'undefined' || isTauriRuntime()) return
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || isTauriRuntime()) return
    // 首次访问只补齐当前地址；返回/前进后的 URL 已匹配，不再 push，避免循环及重复记录。
    writeWorkspaceLocation(activeModule, initialized.current ? 'pushState' : 'replaceState')
    initialized.current = true
  }, [activeModule])
}

function writeWorkspaceLocation(module: WorkspaceModule, method: 'pushState' | 'replaceState') {
  const url = new URL(window.location.href)
  if (url.searchParams.get('workspace') === module) return
  url.searchParams.set('workspace', module)
  try {
    // 保留其他查询参数、锚点及宿主 history.state，通知链接与页面锚点仍然有效。
    window.history[method](withoutSearchDetailHistory(window.history.state), '', url)
  } catch {
    // 浏览器限制 History API 时仍允许原有工作区导航，不让地址同步阻断操作。
  }
}