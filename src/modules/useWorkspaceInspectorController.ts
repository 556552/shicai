import { useCallback, useLayoutEffect, useRef } from 'react'
import type { MobileView } from './appSupport'
import { useInspectorKeyboardControls } from './useAppEnvironment'
import type { InspectorMode } from './userExperience'
import type { WorkspaceModule } from './workspaceRegistry'

const MOBILE_WORKSPACE_BREAKPOINT = 781

export type WorkspaceInspectorControllerOptions = {
  layout: {
    activeModule: WorkspaceModule
    mobileView: MobileView
    viewportWidthBucket: number
  }
  preferences: {
    modeFor: (module: WorkspaceModule) => InspectorMode
    updateMode: (module: WorkspaceModule, mode: InspectorMode) => void
  }
}

/** 中文注释：集中处理 Inspector 可见性、键盘快捷键、关闭后焦点和移动端切页回顶。 */
export function useWorkspaceInspectorController({
  layout,
  preferences,
}: WorkspaceInspectorControllerOptions) {
  const inspectorTriggerRef = useRef<HTMLButtonElement | null>(null)
  const workspaceScrollRef = useRef<HTMLElement | null>(null)
  const previousMobileView = useRef(layout.mobileView)
  const mode = preferences.modeFor(layout.activeModule)
  const visible = mode === 'open' || (mode === 'auto' && layout.viewportWidthBucket >= 1680)
  const usesSheet = visible && layout.viewportWidthBucket < 1440

  const close = useCallback(() => {
    preferences.updateMode(layout.activeModule, 'closed')
    window.requestAnimationFrame(() => inspectorTriggerRef.current?.focus({ preventScroll: true }))
  }, [layout.activeModule, preferences])

  const toggle = useCallback(() => {
    preferences.updateMode(layout.activeModule, visible ? 'closed' : 'open')
  }, [layout.activeModule, preferences, visible])

  useLayoutEffect(() => {
    const changed = previousMobileView.current !== layout.mobileView
    previousMobileView.current = layout.mobileView
    if (!changed || layout.viewportWidthBucket >= MOBILE_WORKSPACE_BREAKPOINT) return
    // 仅切页时在绘制前回顶；视口跨断点保留阅读位置，也不沿用平滑滚动造成二次跳动。
    workspaceScrollRef.current?.scrollTo({ left: 0, top: 0, behavior: 'instant' })
  }, [layout.mobileView, layout.viewportWidthBucket])

  useInspectorKeyboardControls({
    closeInspector: close,
    inspectorUsesSheet: usesSheet,
    inspectorVisible: visible,
    toggleInspector: toggle,
  })

  return {
    actions: { close, toggle },
    refs: { inspectorTriggerRef, workspaceScrollRef },
    view: { mode, usesSheet, visible },
  }
}

export type WorkspaceInspectorController = ReturnType<typeof useWorkspaceInspectorController>
