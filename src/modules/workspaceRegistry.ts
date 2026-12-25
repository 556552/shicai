import { BookOpenCheck, BookOpenText, Brain, CalendarRange, History, Layers, Shuffle, Trophy, type LucideIcon } from 'lucide-react'
import { loadDeferredModule } from '../ui/deferredModule'

export type WorkspaceModule = 'generator' | 'history' | 'memory' | 'materials' | 'exam' | 'knowledge' | 'bazi' | 'competition'
export type WorkspacePermission = `workspace.${WorkspaceModule}.view`

export type WorkspaceModuleMetrics = Partial<Record<
  'history' | 'materials' | 'memory' | 'random',
  number | string
>>

export type WorkspaceModuleRegistration = {
  commandTitle: string
  describe: (metrics: WorkspaceModuleMetrics) => string
  icon: LucideIcon
  id: WorkspaceModule
  keywords: readonly string[]
  label: string
  load: (retry?: boolean) => Promise<unknown>
  mobile: boolean
  mobilePlacement: 'primary' | 'more' | null
  permission: WorkspacePermission
  primary: boolean
  section: string
  /** 中文注释：侧栏归属——核心叙事（生成/素材库/历史）常驻顶层，其余收进「更多」折叠分组。 */
  sidebarPlacement: 'primary' | 'more'
}

function metricDescription(value: number | string | undefined, suffix: string, fallback: number | string = 0) {
  return typeof value === 'string' ? value : `${value ?? fallback}${suffix}`
}

export function navigationHistoryCount(data?: {
  deferredResources?: readonly string[]
  historyCatalogTotal?: number
  historyPage?: { total?: number }
} | null) {
  if (typeof data?.historyCatalogTotal === 'number') return data.historyCatalogTotal
  if (data?.deferredResources?.includes('history')) return undefined
  return typeof data?.historyPage?.total === 'number' ? data.historyPage.total : undefined
}

export function navigationMemoryDueCount(data?: {
  deferredResources?: readonly string[]
  memory?: { dueReviews?: { length: number }; summary?: { dueCount?: number } | null }
} | null) {
  if (data?.deferredResources?.includes('memory')) return undefined
  if (typeof data?.memory?.summary?.dueCount === 'number') return data.memory.summary.dueCount
  if (Array.isArray(data?.memory?.dueReviews)) return data.memory.dueReviews.length
  return undefined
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
    sidebarPlacement: 'primary',
    icon: Shuffle,
    describe: (metrics) => metricDescription(metrics.random, '', '准备生成'),
    load: (retry = false) => retry ? import('./generatorInspector?retry') : import('./generatorInspector'),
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
    sidebarPlacement: 'primary',
    icon: Layers,
    describe: (metrics) => metricDescription(metrics.materials, ' 条素材'),
    load: (retry = false) => retry ? import('./materialLibraryWorkspace?retry') : import('./materialLibraryWorkspace'),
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
    mobilePlacement: 'more',
    sidebarPlacement: 'primary',
    icon: History,
    describe: (metrics) => typeof metrics.history === 'number' || typeof metrics.history === 'string'
      ? metricDescription(metrics.history, ' 条历史')
      : '生成记录',
    load: (retry = false) => retry ? import('./historyPanel?retry') : import('./historyPanel'),
  },
  {
    id: 'memory',
    label: '学习',
    commandTitle: '切换到学习',
    section: '工作区',
    keywords: ['learning', 'memory', 'review', '学习', '复习', '方法'],
    permission: 'workspace.memory.view',
    primary: true,
    mobile: true,
    // 中文注释：学习是每日目标入口；历史只是记录，因此学习常驻主导航，历史收进「更多」。
    mobilePlacement: 'primary',
    sidebarPlacement: 'primary',
    icon: Brain,
    describe: (metrics) => typeof metrics.memory === 'number'
      ? (metrics.memory > 500 ? '500+ 项待学习' : metricDescription(metrics.memory, ' 项待学习'))
      : '待学习项',
    load: (retry = false) => retry ? import('./memoryWorkspace?retry') : import('./memoryWorkspace'),
  },
  {
    id: 'exam',
    label: '应试',
    commandTitle: '打开应试知识库',
    section: '工作区',
    keywords: ['exam', 'test', 'paper', '应试', '考试', '知识库', '技巧', '论文', '百科'],
    permission: 'workspace.exam.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'primary',
    sidebarPlacement: 'primary',
    icon: BookOpenText,
    describe: () => '应试知识与论文证据',
    load: (retry = false) => retry ? import('./examWorkspace?retry') : import('./examWorkspace'),
  },
  {
    id: 'competition',
    label: '模拟排行榜',
    commandTitle: '打开模拟排行榜',
    section: '工作区',
    keywords: ['competition', 'ranking', 'opponent', '模拟', '排行榜', '竞争', '对手'],
    permission: 'workspace.competition.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'more',
    sidebarPlacement: 'more',
    icon: Trophy,
    describe: () => '虚拟对手与分部差距',
    load: (retry = false) => retry ? import('./competitionWorkspace?retry') : import('./competitionWorkspace'),
  },
  {
    id: 'knowledge',
    label: 'AI 知识库',
    commandTitle: '打开 AI 知识库',
    section: '知识',
    keywords: ['AI', 'RAG', 'LLM', 'agent', 'skill', 'harness', 'function calling', '机器学习', '知识库'],
    permission: 'workspace.knowledge.view',
    primary: true,
    mobile: true,
    mobilePlacement: 'more',
    sidebarPlacement: 'more',
    icon: BookOpenCheck,
    describe: () => '可添加与扩展的知识空间',
    load: (retry = false) => retry ? import('./knowledgeWorkspace?retry') : import('./knowledgeWorkspace'),
  },
  // 中文注释：导入任务已按 IA 减法降级为素材库工具栏动词（进度 pill + Sheet 面板）——导入不是目的地。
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
    sidebarPlacement: 'more',
    icon: CalendarRange,
    describe: () => '未知时辰候选排盘',
    load: (retry = false) => retry ? import('./baziWorkspace?retry') : import('./baziWorkspace'),
  },
  // 中文注释：背景库已按 IA 减法并入系统设置「个性化」页签——背景是环境偏好，不是工作对象。
] as const satisfies readonly WorkspaceModuleRegistration[]

export const WORKSPACE_MODULE_REGISTRY: readonly WorkspaceModuleRegistration[] = Object.freeze(registrations)
const REGISTRATION_BY_ID = new Map(WORKSPACE_MODULE_REGISTRY.map((registration) => [registration.id, registration]))
const LOAD_PROMISES = new Map<WorkspaceModule, Promise<unknown>>()
const FAILED_LOADS = new Map<WorkspaceModule, number>()

export function workspaceRetryExhausted(module: WorkspaceModule) {
  return (FAILED_LOADS.get(module) ?? 0) >= 2
}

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

/** Keeps the tab bar and its overflow destinations driven by the module registry. */
export function registeredMobileWorkspaceModules(placement: 'primary' | 'more') {
  return WORKSPACE_MODULE_REGISTRY
    .filter((registration) => registration.mobile && registration.mobilePlacement === placement)
    .map((registration) => registration.id)
}

/** 中文注释：侧栏分组同样由注册表驱动——「更多」分组默认折叠，桌面与移动端共用同一份归属。 */
export function workspaceSidebarPlacement(module: WorkspaceModule) {
  return workspaceRegistration(module).sidebarPlacement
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
  // 预取和点击共用局部错误保护，分包失败不自动刷新仍在使用的页面。
  // 浏览器会缓存失败的模块身份，备用入口沿用 DeferredComponent 的固定 ?retry 契约。
  const pending = loadDeferredModule(() => workspaceRegistration(module).load(FAILED_LOADS.has(module)))
  LOAD_PROMISES.set(module, pending)
  pending.then(() => FAILED_LOADS.delete(module), () => {
    FAILED_LOADS.set(module, (FAILED_LOADS.get(module) ?? 0) + 1)
    LOAD_PROMISES.delete(module)
  })
  return pending
}
