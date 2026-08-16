import { useCallback, useEffect, useRef } from 'react'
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
  const mode = preferences.modeFor(layout.activeModule)
  const visible = mode === 'open' || (mode === 'auto' && layout.viewportWidthBucket >= 1680)
  const usesSheet = visible && layout.viewportWidthBucket < 1440

  const close = useCallback(() => {
    preferences.updateMode(layout.activeModule, 'closed')
    window.requestAnimationFrame(() => inspectorTriggerRef.current?.focus())
  }, [layout.activeModule, preferences])

  const toggle = useCallback(() => {
    preferences.updateMode(layout.activeModule, visible ? 'closed' : 'open')
  }, [layout.activeModule, preferences, visible])

  useEffect(() => {
    if (layout.viewportWidthBucket >= MOBILE_WORKSPACE_BREAKPOINT) return
    // 中文注释：移动端工作区共用滚动容器，切页后回到首屏入口。
    const frame = window.requestAnimationFrame(() =>
      workspaceScrollRef.current?.scrollTo({ left: 0, top: 0 }),
    )
    return () => window.cancelAnimationFrame(frame)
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
