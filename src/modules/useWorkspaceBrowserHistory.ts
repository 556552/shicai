import { useEffect, useEffectEvent, useRef } from 'react'
import { SEARCH_DETAIL_HISTORY_KEY, WORKSPACE_HISTORY_INDEX_KEY, withoutSearchDetailHistory, workspaceHistoryIndex } from './useSearchResultReturn'
import { requestWorkspaceLeave } from './workspaceLeaveGuard'
import { isTauriRuntime } from '../backend'
import { isWorkspaceModule, workspaceModuleAllowed, type WorkspaceModule } from './workspaceRegistry'

type HistoryLocation = { url: string; state: unknown; index: number | null }
const currentLocation = (): HistoryLocation => ({ url: window.location.href, state: window.history.state, index: workspaceHistoryIndex() })

/** 只同步工作区目的地；筛选、生成会话和弹层继续由原有控制器保留。 */
export function useWorkspaceBrowserHistory({ activeModule, permissions, onRestore }: {
  activeModule: WorkspaceModule
  permissions?: ReadonlySet<string>
  onRestore: (module: WorkspaceModule) => void
}) {
  const initialized = useRef(false)
  const accepted = useRef<HistoryLocation | null>(null)
  const restoring = useRef<{ source: HistoryLocation; ready: () => void } | null>(null)
  const approved = useRef<string | null>(null)
  const restore = useEffectEvent(() => {
    const pending = restoring.current
    restoring.current = null
    if (pending && pending.source.index === workspaceHistoryIndex()) {
      // 同一历史项允许锚点变化，连续后退则由最新的目标重新走离开确认。
      if (window.location.href.split('#')[0] === pending.source.url.split('#')[0]) {
        pending.ready()
        return
      }
    }
    const requested = new URL(window.location.href).searchParams.get('workspace')
    // 历史地址可能已失效或失去访问权限；留在当前工作区，不制造新的前进记录。
    if (!isWorkspaceModule(requested) || !workspaceModuleAllowed(requested, permissions)) {
      writeWorkspaceLocation(activeModule, 'replaceState')
      accepted.current = currentLocation()
      return
    }
    if (requested !== activeModule && accepted.current) {
      const source = accepted.current
      const destination = currentLocation()
      const approvedKey = `${destination.index}:${destination.url}`
      if (approved.current === approvedKey) approved.current = null
      else {
        let ready = false
        let confirmed = false
        const delta = source.index !== null && destination.index !== null ? source.index - destination.index : 0
        const proceed = () => {
          confirmed = true
          if (!ready) return
          if (delta) {
            approved.current = approvedKey
            window.history.go(-delta)
          } else {
            window.history.replaceState(destination.state, '', destination.url)
            accepted.current = destination
            onRestore(requested)
          }
        }
        if (requestWorkspaceLeave(proceed)) {
          // popstate 已改变地址；先回到原历史记录，确认放弃后再重放该次返回/前进。
          if (delta) {
            restoring.current = { source, ready: () => { ready = true; if (confirmed) proceed() } }
            window.history.go(delta)
          } else {
            window.history.replaceState(source.state, '', source.url)
            ready = true
            if (confirmed) proceed()
          }
          return
        }
      }
    }
    accepted.current = currentLocation()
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
    accepted.current = currentLocation()
    initialized.current = true
  }, [activeModule])
}

function writeWorkspaceLocation(module: WorkspaceModule, method: 'pushState' | 'replaceState') {
  const url = new URL(window.location.href)
  const index = workspaceHistoryIndex()
  const state = window.history.state as Record<string, unknown> | null
  try {
    if (url.searchParams.get('workspace') === module) {
      if (index === null) window.history.replaceState({ ...state, [WORKSPACE_HISTORY_INDEX_KEY]: 0 }, '')
      return
    }
    url.searchParams.set('workspace', module)
    // 从搜索详情开始学习等跳转复用临时记录，返回仍只有一个搜索工作区。
    const operation = state?.[SEARCH_DETAIL_HISTORY_KEY] ? 'replaceState' : method
    window.history[operation]({ ...(withoutSearchDetailHistory(state) as Record<string, unknown> | null), [WORKSPACE_HISTORY_INDEX_KEY]: (index ?? 0) + (operation === 'pushState' ? 1 : 0) }, '', url)
  } catch {
    // 浏览器限制 History API 时仍允许原有工作区导航，不让地址同步阻断操作。
  }
}