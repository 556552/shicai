import { MoreHorizontal, Settings } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { MobileView } from './appSupport'
import {
  preloadWorkspaceModule,
  registeredMobileWorkspaceModules,
  type WorkspaceModule,
  type WorkspaceModuleMetrics,
  workspaceModuleAllowed,
  workspaceRegistration,
} from './workspaceRegistry'
import { WorkspaceIcon } from './workspaceIdentity'
import { DialogPortal, MobileTabBar, NativeButton, NativeSheet } from '../ui/native'
import '../styles/apple-mobile.css'

// 中文注释：移动端无 hover，onPointerEnter 与点击同一时刻触发等于无预取，首点工作区仍要现场下载 chunk。
// 这里按审计结论在挂载后空闲预取高频模块 generator/materials/history/exam；明确排除 bazi（约 1.1MB 低频大包），避免浪费流量。
const MOBILE_IDLE_PREFETCH_MODULES: readonly WorkspaceModule[] = ['generator', 'materials', 'history', 'exam']

export function MobileWorkspaceNavigation({
  activeModule,
  mobileView,
  metrics,
  permissions,
  onOpenSettings,
  onOpenWorkspace,
}: {
  activeModule: WorkspaceModule
  mobileView: MobileView
  metrics: WorkspaceModuleMetrics
  permissions?: ReadonlySet<string>
  onOpenSettings: () => void
  onOpenWorkspace: (module: WorkspaceModule) => void
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  const primaryModules = registeredMobileWorkspaceModules('primary')
    .filter((module) => workspaceModuleAllowed(module, permissions))
  // 全局搜索占用 mobileView=groups，不能把底栏误亮成「素材」。
  const activeValue = mobileView === 'groups'
    ? (primaryModules.includes(activeModule) ? activeModule : 'more')
    : primaryModules.includes(mobileView as WorkspaceModule)
      ? mobileView as WorkspaceModule
      : 'more'
  const closeMore = useCallback(() => setMoreOpen(false), [])

  // 中文注释：挂载后在空闲时间串行预取有权限的高频模块，避免慢网络下多个 chunk 同时抢带宽；
  // 不支持 requestIdleCallback 的环境退化为 2000ms 定时器；用户开启省流量（saveData）时整体跳过。
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    if (connection?.saveData) return
    const supportsIdle = typeof window.requestIdleCallback === 'function'
    let cancelled = false
    let idleHandle: number | undefined
    let timerHandle: ReturnType<typeof setTimeout> | undefined
    const schedule = (task: () => void) => {
      if (supportsIdle) idleHandle = window.requestIdleCallback(task)
      else timerHandle = setTimeout(task, 2000)
    }
    const prefetchFrom = (index: number) => {
      if (cancelled || index >= MOBILE_IDLE_PREFETCH_MODULES.length) return
      const module = MOBILE_IDLE_PREFETCH_MODULES[index]
      if (!workspaceModuleAllowed(module, permissions)) { schedule(() => prefetchFrom(index + 1)); return }
      void preloadWorkspaceModule(module).catch(() => undefined).then(() => {
        if (!cancelled) schedule(() => prefetchFrom(index + 1))
      })
    }
    schedule(() => prefetchFrom(0))
    return () => {
      cancelled = true
      if (idleHandle !== undefined) window.cancelIdleCallback(idleHandle)
      if (timerHandle !== undefined) clearTimeout(timerHandle)
    }
  }, [permissions])

  // 可编辑控件聚焦且 visualViewport 缩小时让出底栏，关闭键盘后恢复既有导航与占位。
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.documentElement
    let frame = 0
    const sync = () => {
      frame = 0
      const focused = document.activeElement
      const editable = focused instanceof HTMLElement && (
        focused.isContentEditable ||
        (focused instanceof HTMLTextAreaElement && !focused.disabled && !focused.readOnly) ||
        (focused instanceof HTMLInputElement && !focused.disabled && !focused.readOnly &&
          ['email', 'number', 'password', 'search', 'tel', 'text', 'url'].includes(focused.type))
      )
      root.toggleAttribute('data-mobile-editing-viewport',
        editable && viewport.scale === 1 && viewport.height < window.innerHeight - 1)
    }
    // 焦点切换与视口动画合并到下一帧，focusout 后读取最终 activeElement。
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(sync) }
    sync()
    document.addEventListener('focusin', schedule)
    document.addEventListener('focusout', schedule)
    viewport.addEventListener('resize', schedule)
    viewport.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('focusin', schedule)
      document.removeEventListener('focusout', schedule)
      viewport.removeEventListener('resize', schedule)
      viewport.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      root.removeAttribute('data-mobile-editing-viewport')
    }
  }, [])

  // NativeSheet 自管焦点与恢复入口，外层重复拦截会让每次 Tab 跳过一个按钮。
  return (
    <>
      <MobileTabBar<WorkspaceModule | 'more'>
        activeValue={activeValue}
        onChange={(view) => {
          if (view !== 'more') return onOpenWorkspace(view)
          // Safari 触摸按钮不会自动聚焦，先确定入口再让 Sheet 记录恢复目标。
          document.querySelector<HTMLButtonElement>('[data-mobile-tab-value="more"]')?.focus({ preventScroll: true })
          setMoreOpen(true)
        }}
        items={[
          ...primaryModules.map((module) => ({
            value: module,
            label: workspaceRegistration(module).label.replace('库', ''),
            icon: <WorkspaceIcon module={module} />,
          })),
          { value: 'more' as const, label: '更多', icon: <MoreHorizontal size={19} /> },
        ]}
      />

      {moreOpen ? (
        <DialogPortal>
          <NativeSheet
            className="mobile-more-sheet"
            label="更多工作区"
            overlayClassName="mobile-more-sheet-overlay"
            title="更多"
            description="工具与低频工作区"
            onClose={closeMore}
          >
            <div className="mobile-more-grid">
              {registeredMobileWorkspaceModules('more').filter((module) => workspaceModuleAllowed(module, permissions)).map((module) => (
                <NativeButton
                  key={module}
                  data-mobile-more-module={module}
                  onFocus={() => void preloadWorkspaceModule(module)}
                  onPointerEnter={() => void preloadWorkspaceModule(module)}
                  onClick={() => {
                    closeMore()
                    onOpenWorkspace(module)
                  }}
                >
                  <WorkspaceIcon module={module} size="page" />
                  <span>
                    <strong>{workspaceRegistration(module).label}</strong>
                    <small>{workspaceRegistration(module).describe(metrics)}</small>
                  </span>
                </NativeButton>
              ))}
              <NativeButton onClick={() => { closeMore(); onOpenSettings() }}>
                <Settings size={22} />
                <span><strong>设置</strong><small>主题、数据与应用偏好</small></span>
              </NativeButton>
            </div>
          </NativeSheet>
        </DialogPortal>
      ) : null}
    </>
  )
}
