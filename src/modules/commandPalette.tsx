import { Command, Copy, ImagePlus, Layers, Moon, Quote, RefreshCw, Settings, Shuffle, Sparkles, Upload } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { WorkspaceIcon } from './workspaceIdentity'
import { LIBRARY_NOT_READY } from './readinessCopy'
import { openWorkflowLauncher } from './workflowEvents'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  WORKSPACE_MODULE_REGISTRY,
  normalizeWorkspaceModuleOrder,
  workspaceModuleAllowed,
  workspaceModuleDescription,
  type WorkspaceModule,
} from './workspaceRegistry'

export type CommandPaletteItem = {
  id: string
  title: string
  section: string
  description?: string
  keywords?: string[]
  shortcut?: string
  icon?: ReactNode
  disabled?: boolean
  disabledReason?: string
  action: () => void | Promise<void>
}

const WORKSPACE_SHORTCUT_MODULES: CommandWorkspaceModule[] = [...DEFAULT_WORKSPACE_MODULE_ORDER]
const WORKSPACE_SHORTCUT_MODULE_SET = new Set<CommandWorkspaceModule>(WORKSPACE_SHORTCUT_MODULES)

export type CommandWorkspaceModule = WorkspaceModule

export type CommandPaletteMaterialGroup = {
  id: number
  name: string
  itemCount: number
  enabledCount?: number | null
}

export type BuildAppCommandPaletteItemsOptions = {
  busy: boolean
  currentQuoteValue: string
  fallbackResultCount: number
  historyTotal: number | undefined
  materialGroups: CommandPaletteMaterialGroup[]
  memoryDueCount: number
  moduleOrder?: CommandWorkspaceModule[]
  onOpenWidgetPreview?: () => void
  permissions?: ReadonlySet<string>
  randomCandidateSummary: string
  randomPoolError?: string
  resultCount: number
  resultText: string
  selectedGroup: CommandPaletteMaterialGroup | null
  selectedGroupId: number | null
  selectedQuoteGroupName: string
  statusMessage: string
  statusOk: boolean
  onCopyCurrentQuote: () => void | Promise<void>
  onCopyResult: () => void | Promise<void>
  onCreateStarterData?: () => void | Promise<void>
  onGenerate: () => void | Promise<void>
  onOpenDocumentImport: () => void
  onOpenGlobalSearch: () => void
  onOpenMaterialLibrary: (groupId: number) => void | Promise<void>
  onOpenQuoteManager: () => void
  onOpenPersonalizationSettings: () => void
  onOpenSystemSettings: () => void
  onOpenWorkspace: (module: CommandWorkspaceModule) => void
  onRefreshData: () => void | Promise<void>
  onToggleThemeMode?: () => void | Promise<void>
}

export type UseCommandPaletteShortcutsOptions = {
  accessUnlocked: boolean
  busy: boolean
  canGenerate: boolean
  moduleOrder?: CommandWorkspaceModule[]
  resultText: string
  selectedGroupId: number | null
  statusOk: boolean
  onCopyResult: () => void | Promise<void>
  onGenerate: () => void | Promise<void>
  onOpenDocumentImport: () => void
  onOpenGlobalSearch: () => void
  onOpenMaterialLibrary: (groupId: number) => void | Promise<void>
  onOpenWorkspace: (module: CommandWorkspaceModule) => void
  onToggleThemeMode?: () => void | Promise<void>
  onTogglePalette: () => void
}

function isEditableShortcutTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function workspaceCommandMeta({
  historyTotal,
  materialGroups,
  memoryDueCount,
  randomCandidateSummary,
}: Pick<
  BuildAppCommandPaletteItemsOptions,
  'historyTotal' | 'materialGroups' | 'memoryDueCount' | 'randomCandidateSummary'
>): Record<CommandWorkspaceModule, Pick<CommandPaletteItem, 'title' | 'section' | 'description' | 'shortcut' | 'icon' | 'keywords'>> {
  const metrics = {
    history: typeof historyTotal === 'number' ? `${historyTotal} 条历史` : '生成记录',
    materials: `${materialGroups.length} 个素材库，${materialGroups.reduce((total, group) => total + group.itemCount, 0)} 条素材`,
    memory: `${memoryDueCount} 条待复习`,
    random: randomCandidateSummary,
  }
  return Object.fromEntries(
    WORKSPACE_MODULE_REGISTRY.map((registration) => {
      const module = registration.id
      return [module, {
        title: registration.commandTitle,
        section: registration.section,
        description: workspaceModuleDescription(module, metrics),
        icon: <WorkspaceIcon module={module} size="compact" />,
        keywords: [...registration.keywords],
      }]
    }),
  ) as Record<CommandWorkspaceModule, Pick<CommandPaletteItem, 'title' | 'section' | 'description' | 'shortcut' | 'icon' | 'keywords'>>
}

function normalizeCommandModuleOrder(order?: CommandWorkspaceModule[]) {
  return normalizeWorkspaceModuleOrder(order)
    .filter((module): module is CommandWorkspaceModule => WORKSPACE_SHORTCUT_MODULE_SET.has(module))
}

export function buildAppCommandPaletteItems(options: BuildAppCommandPaletteItemsOptions): CommandPaletteItem[] {
  const blockedReason = !options.statusOk ? LIBRARY_NOT_READY : options.busy ? '正在执行其他操作' : ''
  const workspaceMeta = workspaceCommandMeta(options)
  const shortcutModules = normalizeCommandModuleOrder(options.moduleOrder)
    .filter((module) => workspaceModuleAllowed(module, options.permissions))
  return [
    {
      id: 'quick-generate',
      title: '快速生成',
      section: '生成',
      description: options.randomPoolError ?? options.randomCandidateSummary,
      shortcut: '⌘ Enter',
      icon: <Shuffle size={17} />,
      keywords: ['generate', 'random', '抽取', '随机'],
      disabled: !options.statusOk || options.busy || Boolean(options.randomPoolError),
      disabledReason: blockedReason || options.randomPoolError,
      action: options.onGenerate,
    },
    {
      id: 'copy-result',
      title: '复制当前结果',
      section: '结果',
      description: options.resultText ? `${options.resultCount || options.fallbackResultCount} 条结果` : '当前没有可复制结果',
      shortcut: '⌘ ⇧ C',
      icon: <Copy size={17} />,
      keywords: ['copy', 'result', '复制'],
      disabled: !options.resultText.trim(),
      disabledReason: '当前没有可复制结果',
      action: options.onCopyResult,
    },
    {
      id: 'global-search-focus',
      title: '打开全局搜索',
      section: '搜索',
      description: '搜索素材、语录、历史、导入任务和标签',
      shortcut: '⌘ ⇧ F',
      icon: <Command size={17} />,
      keywords: ['search', 'find', '全局'],
      action: options.onOpenGlobalSearch,
    },
    {
      id: 'start-workflow',
      title: '开始工作流',
      section: '开始',
      description: '从抽签、点名、题库、阅读、会议等场景直接开始',
      icon: <Sparkles size={17} />,
      keywords: ['start', 'workflow', 'scene', '开始', '工作流', '场景', '抽签', '题库'],
      disabled: !options.statusOk || options.busy,
      disabledReason: blockedReason,
      action: openWorkflowLauncher,
    },
    {
      id: 'toggle-theme-mode',
      title: '切换深色 / 浅色模式',
      section: '体验',
      description: '在深色、浅色和跟随系统之间切换',
      shortcut: '⌘ ⇧ L',
      icon: <Moon size={17} />,
      keywords: ['theme', 'dark', 'light', '主题', '深色', '浅色'],
      disabled: !options.onToggleThemeMode,
      disabledReason: '当前环境不支持主题切换',
      action: () => options.onToggleThemeMode?.(),
    },
    {
      id: 'create-starter-data',
      title: '载入新手示例数据',
      section: '体验',
      description: '创建示例素材库和示例语录，便于快速试用',
      icon: <Sparkles size={17} />,
      keywords: ['starter', 'demo', 'example', '示例', '新手'],
      disabled: !options.statusOk || options.busy || !options.onCreateStarterData,
      disabledReason: blockedReason || '当前环境不支持创建示例数据',
      action: () => options.onCreateStarterData?.(),
    },
    {
      id: 'document-import',
      title: '导入文档或素材',
      section: '导入',
      description: '打开 Markdown / PDF / 文本导入入口',
      shortcut: '⌘ ⇧ I',
      icon: <Upload size={17} />,
      keywords: ['import', 'pdf', 'markdown', '导入'],
      disabled: !options.statusOk || options.busy,
      disabledReason: blockedReason,
      action: options.onOpenDocumentImport,
    },
    {
      id: 'open-current-material-library',
      title: `打开当前素材库${options.selectedGroup ? `：${options.selectedGroup.name}` : ''}`,
      section: '素材库',
      description: options.selectedGroup
        ? `${options.selectedGroup.itemCount} 条素材，${options.selectedGroup.enabledCount ?? 0} 条可用`
        : '当前没有选中素材库',
      shortcut: '⌘ ⇧ M',
      icon: <Layers size={17} />,
      keywords: ['material', 'library', '素材库'],
      disabled: !options.statusOk || options.busy || !options.selectedGroupId,
      disabledReason: blockedReason || '当前没有选中素材库',
      action: () => options.selectedGroupId ? options.onOpenMaterialLibrary(options.selectedGroupId) : undefined,
    },
    {
      id: 'quote-manager',
      title: '管理语录库',
      section: '语录',
      description: options.currentQuoteValue ? options.selectedQuoteGroupName || '当前语录库' : '打开语录管理',
      icon: <Quote size={17} />,
      keywords: ['quote', '语录'],
      disabled: !options.statusOk || options.busy,
      disabledReason: blockedReason,
      action: options.onOpenQuoteManager,
    },
    {
      id: 'copy-current-quote',
      title: '复制当前语录',
      section: '语录',
      description: options.currentQuoteValue || '当前没有语录',
      icon: <Copy size={17} />,
      keywords: ['quote', 'copy', '语录', '复制'],
      disabled: !options.currentQuoteValue.trim(),
      disabledReason: '当前没有可复制语录',
      action: options.onCopyCurrentQuote,
    },
    {
      id: 'refresh-data',
      title: '刷新数据',
      section: '系统',
      description: options.statusMessage,
      icon: <RefreshCw size={17} />,
      keywords: ['refresh', 'reload', '刷新'],
      disabled: options.busy,
      disabledReason: '正在执行其他操作',
      action: options.onRefreshData,
    },
    {
      id: 'system-settings',
      title: '打开设置',
      section: '系统',
      description: '数据库、标签、模板、自动化和数据治理',
      icon: <Settings size={17} />,
      keywords: ['settings', 'ops', '设置', '运维'],
      disabled: options.busy,
      disabledReason: '正在执行其他操作',
      action: options.onOpenSystemSettings,
    },
    {
      id: 'background-library',
      title: '打开背景库',
      section: '个性化',
      description: '在系统设置的个性化页签中管理全屏背景',
      icon: <ImagePlus size={17} />,
      keywords: ['background', 'image', '背景', '个性化'],
      disabled: options.busy,
      disabledReason: '正在执行其他操作',
      action: options.onOpenPersonalizationSettings,
    },
    ...(import.meta.env.DEV && options.onOpenWidgetPreview ? [{
      id: 'widget-preview',
      title: '桌面 Widget 挂件与 3D 星图测试工坊',
      section: '高级',
      description: '测试与预览 Small/Medium/Large 3 尺寸挂件及 3D 星图',
      shortcut: '⌘W',
      icon: <Sparkles size={17} />,
      keywords: ['widget', '3d', '挂件', '预览', '测试', '星图'],
      action: () => options.onOpenWidgetPreview?.(),
    } satisfies CommandPaletteItem] : []),
    ...shortcutModules.map((module, index) => ({
      id: `workspace:${module}`,
      ...workspaceMeta[module],
      shortcut: `⌘ ${index + 1}`,
      action: () => options.onOpenWorkspace(module),
    })),
    ...options.materialGroups.map((group) => ({
      id: `material-group:${group.id}`,
      title: `打开素材库：${group.name}`,
      section: '素材库',
      description: `${group.itemCount} 条素材，${group.enabledCount ?? 0} 条可用`,
      icon: <Layers size={17} />,
      keywords: ['material', 'library', '素材库', group.name],
      disabled: !options.statusOk || options.busy,
      disabledReason: blockedReason,
      action: () => options.onOpenMaterialLibrary(group.id),
    })),
  ]
}

export function useCommandPaletteShortcuts({
  accessUnlocked,
  busy,
  canGenerate,
  moduleOrder,
  resultText,
  selectedGroupId,
  statusOk,
  onCopyResult,
  onGenerate,
  onOpenDocumentImport,
  onOpenGlobalSearch,
  onOpenMaterialLibrary,
  onOpenWorkspace,
  onToggleThemeMode,
  onTogglePalette,
}: UseCommandPaletteShortcutsOptions) {
  useEffect(() => {
    const shortcutModules = normalizeCommandModuleOrder(moduleOrder)
    const handleCommandShortcut = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || !accessUnlocked) return
      const primaryKey = event.metaKey || event.ctrlKey
      if (!primaryKey || event.altKey) return
      const key = event.key.toLowerCase()

      if (key === 'k' && !event.shiftKey) {
        event.preventDefault()
        onTogglePalette()
        return
      }

      if (isEditableShortcutTarget(event.target)) return

      if (key === 'enter' && !event.shiftKey) {
        event.preventDefault()
        if (!busy && canGenerate) void onGenerate()
        return
      }
      if (key === 'f' && event.shiftKey) {
        event.preventDefault()
        onOpenGlobalSearch()
        return
      }
      if (key === 'i' && event.shiftKey) {
        event.preventDefault()
        if (!busy && statusOk) onOpenDocumentImport()
        return
      }
      if (key === 'm' && event.shiftKey) {
        event.preventDefault()
        if (!busy && statusOk && selectedGroupId) void onOpenMaterialLibrary(selectedGroupId)
        return
      }
      if (key === 'c' && event.shiftKey) {
        event.preventDefault()
        if (resultText.trim()) void onCopyResult()
        return
      }
      if (key === 'l' && event.shiftKey) {
        event.preventDefault()
        void onToggleThemeMode?.()
        return
      }

      const moduleIndex = Number(key) - 1
      const shortcutModule = !event.shiftKey && Number.isInteger(moduleIndex)
        ? shortcutModules[moduleIndex]
        : null
      if (shortcutModule) {
        event.preventDefault()
        onOpenWorkspace(shortcutModule)
      }
    }

    window.addEventListener('keydown', handleCommandShortcut)
    return () => window.removeEventListener('keydown', handleCommandShortcut)
  }, [
    accessUnlocked,
    busy,
    canGenerate,
    moduleOrder,
    onCopyResult,
    onGenerate,
    onOpenDocumentImport,
    onOpenGlobalSearch,
    onOpenMaterialLibrary,
    onOpenWorkspace,
    onToggleThemeMode,
    onTogglePalette,
    resultText,
    selectedGroupId,
    statusOk,
  ])
}
