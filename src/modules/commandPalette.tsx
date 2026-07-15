import { ArrowRight, Command, Copy, Layers, Moon, Quote, RefreshCw, Settings, Shuffle, Sparkles, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState, NativeSearchField } from '../ui/native'
import { WorkspaceIcon } from './workspaceIdentity'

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

export type CommandPaletteProps = {
  commands: CommandPaletteItem[]
  open: boolean
  onClose: () => void
  onSearch: (query: string) => void
}

const COMMAND_RESULT_LIMIT = 14
const WORKSPACE_SHORTCUT_MODULES: CommandWorkspaceModule[] = ['generator', 'materials', 'history', 'memory', 'imports']
const WORKSPACE_SHORTCUT_MODULE_SET = new Set<CommandWorkspaceModule>(WORKSPACE_SHORTCUT_MODULES)

export type CommandWorkspaceModule = 'generator' | 'history' | 'memory' | 'materials' | 'backgrounds' | 'imports'

export type CommandPaletteMaterialGroup = {
  id: number
  name: string
  itemCount: number
  enabledCount?: number | null
}

export type BuildAppCommandPaletteItemsOptions = {
  backgroundAssetTotalCount: number
  busy: boolean
  currentQuoteValue: string
  fallbackResultCount: number
  historyTotal: number
  materialGroups: CommandPaletteMaterialGroup[]
  memoryDueCount: number
  moduleOrder?: CommandWorkspaceModule[]
  randomCandidateSummary: string
  randomPoolError?: string
  resultCount: number
  resultText: string
  runningImportCount: number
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
  backgroundAssetTotalCount,
  historyTotal,
  materialGroups,
  memoryDueCount,
  randomCandidateSummary,
  runningImportCount,
}: Pick<
  BuildAppCommandPaletteItemsOptions,
  'backgroundAssetTotalCount' | 'historyTotal' | 'materialGroups' | 'memoryDueCount' | 'randomCandidateSummary' | 'runningImportCount'
>): Record<CommandWorkspaceModule, Pick<CommandPaletteItem, 'title' | 'section' | 'description' | 'shortcut' | 'icon' | 'keywords'>> {
  return {
    generator: {
      title: '切换到生成',
      section: '工作区',
      description: randomCandidateSummary,
      shortcut: '⌘ 1',
      icon: <WorkspaceIcon module="generator" size="compact" />,
      keywords: ['generate', 'random', '抽取'],
    },
    materials: {
      title: '切换到素材库',
      section: '工作区',
      description: `${materialGroups.length} 个素材库，${materialGroups.reduce((total, group) => total + group.itemCount, 0)} 条素材`,
      shortcut: '⌘ 2',
      icon: <WorkspaceIcon module="materials" size="compact" />,
      keywords: ['material', 'library', '素材'],
    },
    history: {
      title: '切换到历史',
      section: '工作区',
      description: `${historyTotal} 条历史`,
      shortcut: '⌘ 3',
      icon: <WorkspaceIcon module="history" size="compact" />,
      keywords: ['history', 'record', '历史'],
    },
    memory: {
      title: '切换到记忆',
      section: '工作区',
      description: `${memoryDueCount} 条待复习`,
      shortcut: '⌘ 4',
      icon: <WorkspaceIcon module="memory" size="compact" />,
      keywords: ['memory', 'review', '复习'],
    },
    backgrounds: {
      title: '打开背景库',
      section: '素材库',
      description: `${backgroundAssetTotalCount} 张背景`,
      icon: <WorkspaceIcon module="backgrounds" size="compact" />,
      keywords: ['background', 'image', '背景'],
    },
    imports: {
      title: '切换到导入任务',
      section: '工作区',
      description: `活动任务 ${runningImportCount}`,
      shortcut: '⌘ 5',
      icon: <WorkspaceIcon module="imports" size="compact" />,
      keywords: ['import', 'task', '导入'],
    },
  }
}

function normalizeCommandModuleOrder(order?: CommandWorkspaceModule[]) {
  const customOrder = Array.isArray(order)
    ? order.filter((module): module is CommandWorkspaceModule => WORKSPACE_SHORTCUT_MODULE_SET.has(module))
    : []
  return [...new Set([...customOrder, ...WORKSPACE_SHORTCUT_MODULES])]
}

// eslint-disable-next-line react-refresh/only-export-components
export function buildAppCommandPaletteItems(options: BuildAppCommandPaletteItemsOptions): CommandPaletteItem[] {
  const blockedReason = !options.statusOk ? '数据库未连接' : options.busy ? '正在执行其他操作' : ''
  const workspaceMeta = workspaceCommandMeta(options)
  const shortcutModules = normalizeCommandModuleOrder(options.moduleOrder)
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
      ...workspaceMeta.backgrounds,
      action: () => options.onOpenWorkspace('backgrounds'),
    },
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

// eslint-disable-next-line react-refresh/only-export-components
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

function normalizeCommandText(value: string) {
  return value.trim().toLowerCase()
}

function commandSearchText(command: CommandPaletteItem) {
  return [
    command.title,
    command.section,
    command.description,
    command.shortcut,
    ...(command.keywords ?? []),
  ].filter(Boolean).join(' ').toLowerCase()
}

function commandMatches(command: CommandPaletteItem, query: string) {
  const terms = normalizeCommandText(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return true
  const haystack = commandSearchText(command)
  return terms.every((term) => haystack.includes(term))
}

export function CommandPalette({
  commands,
  open,
  onClose,
  onSearch,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const trimmedQuery = query.trim()

  const visibleCommands = useMemo(() => {
    const filtered = commands.filter((command) => commandMatches(command, query)).slice(0, COMMAND_RESULT_LIMIT)
    if (!trimmedQuery) return filtered
    const searchCommand: CommandPaletteItem = {
      id: `global-search:${trimmedQuery}`,
      title: `全局搜索：${trimmedQuery}`,
      section: '搜索',
      description: '搜索素材、语录、历史、导入任务和标签',
      keywords: ['search', 'find', '全局', '搜索'],
      shortcut: 'Enter',
      icon: <Command size={17} />,
      action: () => onSearch(trimmedQuery),
    }
    return [
      searchCommand,
      ...filtered,
    ].slice(0, COMMAND_RESULT_LIMIT)
  }, [commands, onSearch, query, trimmedQuery])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      setQuery('')
      setActiveIndex(0)
      inputRef.current?.focus({ preventScroll: true })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    const timer = window.setTimeout(() => setActiveIndex(0), 0)
    return () => window.clearTimeout(timer)
  }, [query])

  if (!open) return null

  function runCommand(command: CommandPaletteItem) {
    if (command.disabled) return
    onClose()
    void command.action()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (!visibleCommands.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(visibleCommands.length - 1, index + 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(0, index - 1))
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(visibleCommands.length - 1)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      runCommand(visibleCommands[activeIndex] ?? visibleCommands[0])
    }
  }

  return (
    <DialogPortal>
      <NativeDialog
        className="command-palette-dialog"
        label="命令面板"
        overlayClassName="command-palette-overlay"
        title="命令面板"
        eyebrow="Command"
        onClose={onClose}
      >
        <div className="command-palette-search">
          <NativeSearchField
            aria-label="搜索命令"
            placeholder="输入命令、素材库或搜索词"
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>

        {visibleCommands.length ? (
          <div className="command-palette-list" role="listbox" aria-label="可执行命令">
            {visibleCommands.map((command, index) => (
              <NativeButton
                aria-disabled={command.disabled || undefined}
                aria-selected={index === activeIndex}
                className={index === activeIndex ? 'command-palette-row active' : 'command-palette-row'}
                disabled={command.disabled}
                key={command.id}
                onClick={() => runCommand(command)}
                onMouseEnter={() => setActiveIndex(index)}
                role="option"
                title={command.disabled ? command.disabledReason : command.title}
                type="button"
              >
                <span className="command-palette-icon">{command.icon ?? <Command size={17} />}</span>
                <span className="command-palette-copy">
                  <span>
                    <strong>{command.title}</strong>
                    <em>{command.section}</em>
                  </span>
                  <small>{command.disabled ? command.disabledReason : command.description}</small>
                </span>
                {command.shortcut ? <kbd>{command.shortcut}</kbd> : <ArrowRight size={15} />}
              </NativeButton>
            ))}
          </div>
        ) : (
          <NativeEmptyState
            className="command-palette-empty"
            icon={<Command size={22} />}
            title="没有匹配命令"
            description="换一个关键词或直接输入搜索词。"
          />
        )}
      </NativeDialog>
    </DialogPortal>
  )
}
