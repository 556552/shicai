import { Brain, History, ImagePlus, Layers, Settings, Shuffle, Upload } from 'lucide-react'
import type { Ref } from 'react'
import { NativeButton } from '../ui/native'
import type { GlobalSearchResponse, GlobalSearchResult, SavedGlobalSearch } from './globalSearchTypes'
import { normalizeWorkspaceModuleOrder, workspaceModuleLabel, type RecentOpenEntry } from './userExperience'

export type WorkspaceModule = 'generator' | 'history' | 'memory' | 'materials' | 'backgrounds' | 'imports'

export type WorkspaceNavigationProps = {
  activeModule: WorkspaceModule
  randomCandidateSummary: string
  historyTotal: number
  memoryDueCount: number
  materialTotalCount: number
  moduleOrder: WorkspaceModule[]
  backgroundTotalCount: number
  runningImportCount: number
  recentOpenEntries: RecentOpenEntry[]
  globalSearchBusy: boolean
  globalSearchQuery: string
  globalSearchResult: GlobalSearchResponse | null
  globalSearchRecent: string[]
  globalSearchSaved: SavedGlobalSearch[]
  globalSearchInputRef?: Ref<HTMLInputElement>
  onOpenModule: (module: WorkspaceModule) => void
  onOpenRecentEntry: (entry: RecentOpenEntry) => void
  onGlobalSearchQueryChange: (value: string) => void
  onSaveGlobalSearch: () => void
  onRemoveSavedGlobalSearch: (id: string) => void
  onOpenGlobalSearchResult: (result: GlobalSearchResult) => void
}

function moduleRowClass(activeModule: WorkspaceModule, module: WorkspaceModule) {
  return activeModule === module ? 'module-nav-row active' : 'module-nav-row'
}

function workspaceModuleIcon(module: WorkspaceModule, size = 20) {
  if (module === 'generator') return <Shuffle size={size} />
  if (module === 'history') return <History size={size} />
  if (module === 'memory') return <Brain size={size} />
  if (module === 'materials') return <Layers size={size} />
  if (module === 'backgrounds') return <ImagePlus size={size} />
  return <Upload size={size} />
}

export function WorkspaceNavigation({
  activeModule,
  randomCandidateSummary,
  historyTotal,
  memoryDueCount,
  materialTotalCount,
  moduleOrder,
  backgroundTotalCount,
  runningImportCount,
  onOpenModule,
}: WorkspaceNavigationProps) {
  const normalizedModuleOrder = normalizeWorkspaceModuleOrder(moduleOrder)
  const moduleDescriptions: Record<WorkspaceModule, string> = {
    generator: randomCandidateSummary,
    history: `${historyTotal} 条`,
    memory: `${memoryDueCount} 待复习`,
    materials: `${materialTotalCount} 条素材`,
    backgrounds: `${backgroundTotalCount} 张背景`,
    imports: `活动 ${runningImportCount}`,
  }

  return (
    <nav className="workspace-module-nav" aria-label="工作区模块">
      <div className="module-nav-group">
        <span>模块</span>
        {normalizedModuleOrder.map((module) => (
          <NativeButton
            className={moduleRowClass(activeModule, module)}
            type="button"
            aria-current={activeModule === module ? 'page' : undefined}
            key={module}
            onClick={
              () => onOpenModule(module)}
          >
            {workspaceModuleIcon(module)}
            <strong>{workspaceModuleLabel(module)}</strong>
            <small>{moduleDescriptions[module]}</small>
          </NativeButton>
        ))}
      </div>
    </nav>
  )
}

export type WorkspaceSystemButtonProps = {
  busy: boolean
  triggerRef: Ref<HTMLButtonElement>
  onOpen: () => void
}

export function WorkspaceSystemButton({
  busy,
  triggerRef,
  onOpen,
}: WorkspaceSystemButtonProps) {
  return (
    <div className="sidebar-system-launcher">
      <NativeButton
        className="native-action-button sidebar-system-button"
        ref={triggerRef}
        type="button"
        title="MySQL 与运维设置"
        aria-label="打开 MySQL 与运维设置"
        onClick={onOpen}
        disabled={busy}
      >
        <Settings size={20} />
        <span>设置 / 运维</span>
      </NativeButton>
    </div>
  )
}
