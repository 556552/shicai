import { MoreHorizontal, Settings } from 'lucide-react'
import { useCallback, useState } from 'react'
import type { MobileView } from './appSupport'
import { useDialogA11y } from './dialogA11y'
import {
  preloadWorkspaceModule,
  registeredMobileWorkspaceModules,
  type WorkspaceModule,
  workspaceRegistration,
} from './workspaceRegistry'
import { WorkspaceIcon } from './workspaceIdentity'
import { DialogPortal, MobileTabBar, NativeButton, NativeSheet } from '../ui/native'

const MOBILE_SHEET_ROOT_SELECTORS = ['.native-sheet-overlay']

function mobileMoreTrigger() {
  return document.querySelector<HTMLElement>('[data-mobile-tab-value="more"]')
}

export function MobileWorkspaceNavigation({
  backgroundCount,
  mobileView,
  runningImportCount,
  onOpenSettings,
  onOpenWorkspace,
}: {
  backgroundCount: number
  mobileView: MobileView
  runningImportCount: number
  onOpenSettings: () => void
  onOpenWorkspace: (module: WorkspaceModule) => void
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  const primaryModules = registeredMobileWorkspaceModules('primary')
  const activeValue = mobileView === 'groups'
    ? 'materials'
    : primaryModules.includes(mobileView as WorkspaceModule)
      ? mobileView as WorkspaceModule
      : 'more'
  const closeMore = useCallback(() => setMoreOpen(false), [])

  useDialogA11y({
    active: moreOpen,
    activeKey: String(moreOpen),
    onEscape: closeMore,
    resolveRestoreFocusTarget: mobileMoreTrigger,
    rootSelectors: MOBILE_SHEET_ROOT_SELECTORS,
  })

  return (
    <>
      <MobileTabBar<WorkspaceModule | 'more'>
        activeValue={activeValue}
        onChange={(view) => view === 'more' ? setMoreOpen(true) : onOpenWorkspace(view)}
        items={[
          ...primaryModules.map((module) => ({
            value: module,
            label: workspaceRegistration(module).label.replace('库', '').replace('任务', ''),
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
            title="更多"
            description="工具与低频工作区"
            onClose={closeMore}
          >
            <div className="mobile-more-grid">
              {registeredMobileWorkspaceModules('more').map((module) => (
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
                    <small>{workspaceRegistration(module).describe({
                      backgrounds: backgroundCount,
                      imports: runningImportCount,
                    })}</small>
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
