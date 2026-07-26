import { Brain, CalendarRange, History, ImagePlus, Layers, Shuffle, Upload, type LucideIcon } from 'lucide-react'

export type WorkspaceModule = 'generator' | 'history' | 'memory' | 'materials' | 'backgrounds' | 'imports' | 'bazi'
export type WorkspacePermission = `workspace.${WorkspaceModule}.view`

export type WorkspaceModuleMetrics = Partial<Record<
  'backgrounds' | 'history' | 'imports' | 'materials' | 'memory' | 'random',
  number | string
>>

export type WorkspaceModuleRegistration = {
  commandTitle: string
  describe: (metrics: WorkspaceModuleMetrics) => string
  icon: LucideIcon
  id: WorkspaceModule
  keywords: readonly string[]
  label: string
  load: () => Promise<unknown>
  mobile: boolean
  mobilePlacement: 'primary' | 'more' | null
  permission: WorkspacePermission
  primary: boolean
  section: string
}

function metricDescription(value: number | string | undefined, suffix: string, fallback: number | string = 0) {
  return typeof value === 'string' ? value : `${value ?? fallback}${suffix}`
}

const registrations = [
  {
    id: 'generator',
    label: '生成',
    commandTitle: '切换到生成',
    section: '工作区',
    keywords: ['generate', 'random', '抽取'],
    permission: 'workspace.generator.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'primary',
    icon: Shuffle,
    describe: (metrics) => metricDescription(metrics.random, '', '准备生成'),
    load: () => import('./generatorInspector'),
  },
  {
    id: 'materials',
    label: '素材库',
    commandTitle: '切换到素材库',
    section: '工作区',
    keywords: ['material', 'library', '素材'],
    permission: 'workspace.materials.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'primary',
    icon: Layers,
    describe: (metrics) => metricDescription(metrics.materials, ' 条素材'),
    load: () => import('./materialLibraryWorkspace'),
  },
  {
    id: 'history',
    label: '历史',
    commandTitle: '切换到历史',
    section: '工作区',
    keywords: ['history', 'record', '历史'],
    permission: 'workspace.history.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'primary',
    icon: History,
    describe: (metrics) => metricDescription(metrics.history, ' 条历史'),
    load: () => import('./historyPanel'),
  },
  {
    id: 'memory',
    label: '记忆',
    commandTitle: '切换到记忆',
    section: '工作区',
    keywords: ['memory', 'review', '复习'],
    permission: 'workspace.memory.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'primary',
    icon: Brain,
    describe: (metrics) => metricDescription(metrics.memory, ' 待复习'),
    load: () => import('./memoryWorkspace'),
  },
  {
    id: 'imports',
    label: '导入任务',
    commandTitle: '切换到导入任务',
    section: '工作区',
    keywords: ['import', 'task', '导入'],
    permission: 'workspace.imports.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'more',
    icon: Upload,
    describe: (metrics) => typeof metrics.imports === 'string' ? metrics.imports : `活动 ${metrics.imports ?? 0}`,
    load: () => import('./importsWorkspacePage'),
  },
  // 中文注释：核心叙事（生成 → 素材库 → 历史）优先，工具类模块排在其后，避免小众入口打断主线。
  {
    id: 'bazi',
    label: '历法',
    commandTitle: '打开生辰候选排盘',
    section: '工具',
    keywords: ['bazi', 'calendar', '八字', '生辰', '时辰', '历法'],
    permission: 'workspace.bazi.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'more',
    icon: CalendarRange,
    describe: () => '未知时辰候选排盘',
    load: () => import('./baziWorkspace'),
  },
  {
    id: 'backgrounds',
    label: '背景库',
    commandTitle: '打开背景库',
    section: '素材库',
    keywords: ['background', 'image', '背景'],
    permission: 'workspace.backgrounds.view',
    primary: false,
    mobile: true,
    mobilePlacement: 'more',
    icon: ImagePlus,
    describe: (metrics) => metricDescription(metrics.backgrounds, ' 张背景'),
    load: () => import('./backgroundsWorkspacePage'),
  },
] as const satisfies readonly WorkspaceModuleRegistration[]

export const WORKSPACE_MODULE_REGISTRY: readonly WorkspaceModuleRegistration[] = Object.freeze(registrations)
const REGISTRATION_BY_ID = new Map(WORKSPACE_MODULE_REGISTRY.map((registration) => [registration.id, registration]))
const LOAD_PROMISES = new Map<WorkspaceModule, Promise<unknown>>()

export const DEFAULT_WORKSPACE_MODULE_ORDER = WORKSPACE_MODULE_REGISTRY
  .filter((registration) => registration.primary)
  .map((registration) => registration.id)

export function workspaceRegistration(module: WorkspaceModule) {
  const registration = REGISTRATION_BY_ID.get(module)
  if (!registration) throw new Error(`工作区模块未注册：${module}`)
  return registration
}

export function registeredWorkspaceModules(options: { mobile?: boolean; primary?: boolean } = {}) {
  return WORKSPACE_MODULE_REGISTRY
    .filter((registration) => options.primary === undefined || registration.primary === options.primary)
    .filter((registration) => options.mobile === undefined || registration.mobile === options.mobile)
    .map((registration) => registration.id)
}

/** Keeps the five-item tab bar and its overflow destinations driven by the module registry. */
export function registeredMobileWorkspaceModules(placement: 'primary' | 'more') {
  return WORKSPACE_MODULE_REGISTRY
    .filter((registration) => registration.mobile && registration.mobilePlacement === placement)
    .map((registration) => registration.id)
}

export function normalizeWorkspaceModuleOrder(value: unknown): WorkspaceModule[] {
  const primaryModules = new Set(registeredWorkspaceModules({ primary: true }))
  const requested = Array.isArray(value)
    ? value.filter((item): item is WorkspaceModule => primaryModules.has(item as WorkspaceModule))
    : []
  return [...new Set([...requested, ...DEFAULT_WORKSPACE_MODULE_ORDER])]
}

export function isWorkspaceModule(value: unknown): value is WorkspaceModule {
  return typeof value === 'string' && REGISTRATION_BY_ID.has(value as WorkspaceModule)
}

export function workspaceModuleLabel(module: WorkspaceModule) {
  return workspaceRegistration(module).label
}

export function workspaceModuleDescription(module: WorkspaceModule, metrics: WorkspaceModuleMetrics = {}) {
  return workspaceRegistration(module).describe(metrics)
}

export function workspaceModuleAllowed(module: WorkspaceModule, permissions?: ReadonlySet<string>) {
  return !permissions || permissions.has('*') || permissions.has(workspaceRegistration(module).permission)
}

/** Starts one cached feature import; navigation and commands share this lazy-loading boundary. */
export function preloadWorkspaceModule(module: WorkspaceModule) {
  const existing = LOAD_PROMISES.get(module)
  if (existing) return existing
  const pending = workspaceRegistration(module).load()
  LOAD_PROMISES.set(module, pending)
  pending.catch(() => LOAD_PROMISES.delete(module))
  return pending
}
