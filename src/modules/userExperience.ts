import type { ComplexMaterialPayload } from './appSupport'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  isWorkspaceModule,
  normalizeWorkspaceModuleOrder,
  workspaceModuleLabel,
  type WorkspaceModule,
} from './workspaceRegistry'

export type UserThemeMode = 'system' | 'light' | 'dark'
export type ResolvedThemeMode = Exclude<UserThemeMode, 'system'>
export type InspectorMode = 'auto' | 'open' | 'closed'

export type RecentOpenEntry = {
  id: string
  kind: 'module' | 'material_group' | 'global_search'
  title: string
  subtitle?: string
  module?: WorkspaceModule
  groupId?: number
  query?: string
  openedAt: string
}

const RECENT_OPEN_LIMIT = 10
const RECENT_OPEN_ENTRIES_KEY = 'random-token-studio:recent-open:v1'
const WORKSPACE_MODULE_ORDER_KEY = 'random-token-studio:workspace-module-order:v1'
const INSPECTOR_MODES_KEY = 'random-token-studio:inspector-modes:v1'
/** 键名与 index.html 首帧脚本里的字面量必须一致，由 check:ui-system 的 first-paint-theme 守住。 */
export const THEME_MODE_KEY = 'random-token-studio:theme-mode:v1'

export { DEFAULT_WORKSPACE_MODULE_ORDER, normalizeWorkspaceModuleOrder, workspaceModuleLabel }

export const THEME_OPTIONS: Array<{ value: UserThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

export const STARTER_MATERIAL_GROUP_NAME = '新手示例素材库'
export const STARTER_QUOTE_GROUP_NAME = '新手示例语录'

export const STARTER_MATERIAL_EXAMPLES: ComplexMaterialPayload[] = [
  {
    title: '产品调研问题',
    text: '用户当前最耗时的一步是什么？\n如果只能保留一个功能，用户会优先保留哪一个？\n上线前最需要验证的风险是什么？',
    tags: ['示例', '调研', '产品'],
    sourceMeta: { source: 'starter_example', category: 'product_research' },
    images: [],
  },
  {
    title: '内容选题池',
    text: '面向新用户的入门指南\n一次真实使用场景拆解\n常见误区和最佳实践对比',
    tags: ['示例', '内容', '选题'],
    sourceMeta: { source: 'starter_example', category: 'content' },
    images: [],
  },
  {
    title: '随机抽取测试样本',
    text: '高权重重点素材\n普通素材\n低频补充素材\n需要长期观察的边界素材',
    tags: ['示例', '随机', '测试'],
    sourceMeta: { source: 'starter_example', category: 'random_pool' },
    images: [],
  },
  {
    title: '复习卡片样例',
    text: '正面：什么情况下应该使用展示模板？\n背面：当不同素材库需要稳定复用字段映射、显示密度或结果样式时。',
    tags: ['示例', '复习', '卡片'],
    sourceMeta: { source: 'starter_example', category: 'memory' },
    images: [],
  },
]

export const STARTER_QUOTE_LINES = [
  '先让流程可重复，再追求局部精致。',
  '一个好模板应该减少决策成本，而不是增加配置负担。',
  '长期公共产品要优先处理可迁移、可恢复、可审计。',
  '随机不是无规则，公平性需要被观察和解释。',
]

const THEME_MODE_SET = new Set<UserThemeMode>(THEME_OPTIONS.map((option) => option.value))

function readLocalStorageJson(key: string): unknown {
  if (typeof window === 'undefined') return null
  try {
    const value = window.localStorage.getItem(key)
    return value ? JSON.parse(value) : null
  } catch {
    return null
  }
}

function writeLocalStorageJson(key: string, value: unknown) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 本机偏好写入失败不应影响主流程。
  }
}

export function normalizeThemeMode(value: unknown): UserThemeMode {
  const mode = safeText(value).trim() as UserThemeMode
  return THEME_MODE_SET.has(mode) ? mode : 'system'
}

export function resolveThemeMode(mode: UserThemeMode, systemPrefersDark: boolean): ResolvedThemeMode {
  return mode === 'system' ? (systemPrefersDark ? 'dark' : 'light') : mode
}

export function readStoredThemeMode(): UserThemeMode {
  return normalizeThemeMode(readLocalStorageJson(THEME_MODE_KEY))
}

export function writeStoredThemeMode(mode: UserThemeMode) {
  writeLocalStorageJson(THEME_MODE_KEY, mode)
}

/**
 * 服务端设置是主题的真相源，但它要等一次请求才到。这段等待期用本地镜像兜底，
 * 与 index.html 首帧脚本读的是同一个键，否则会出现「首帧深色 → React 挂载转浅 →
 * 设置到达再转深」的两次跳变，比单纯闪一帧更难看。
 */
export function resolveBootThemeMode(settingsTheme: unknown, settingsLoaded: boolean): UserThemeMode {
  return settingsLoaded ? normalizeThemeMode(settingsTheme) : readStoredThemeMode()
}

/** 顶栏快捷操作必须每次都产生可见的外观变化，跟随系统仍保留在完整设置中。 */
export function quickToggleThemeMode(mode: UserThemeMode, systemPrefersDark: boolean): ResolvedThemeMode {
  return resolveThemeMode(mode, systemPrefersDark) === 'dark' ? 'light' : 'dark'
}

export function readStoredWorkspaceModuleOrder(): WorkspaceModule[] {
  return normalizeWorkspaceModuleOrder(readLocalStorageJson(WORKSPACE_MODULE_ORDER_KEY))
}

export function writeStoredWorkspaceModuleOrder(order: WorkspaceModule[]) {
  writeLocalStorageJson(WORKSPACE_MODULE_ORDER_KEY, normalizeWorkspaceModuleOrder(order))
}

export function readStoredInspectorModes(): Partial<Record<WorkspaceModule, InspectorMode>> {
  const value = readLocalStorageJson(INSPECTOR_MODES_KEY)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter(([module, mode]) =>
      isWorkspaceModule(module as WorkspaceModule) && (mode === 'auto' || mode === 'open' || mode === 'closed')),
  )
}

export function writeStoredInspectorModes(modes: Partial<Record<WorkspaceModule, InspectorMode>>) {
  writeLocalStorageJson(INSPECTOR_MODES_KEY, modes)
}

export function moveWorkspaceModuleInOrder(
  order: WorkspaceModule[],
  module: WorkspaceModule,
  direction: -1 | 1,
) {
  const next = normalizeWorkspaceModuleOrder(order)
  const index = next.indexOf(module)
  const targetIndex = index + direction
  if (index < 0 || targetIndex < 0 || targetIndex >= next.length) return next
  const [item] = next.splice(index, 1)
  next.splice(targetIndex, 0, item)
  return next
}

/** 一次插入即可完成任意距离拖动，避免连续上/下移触发多次本机保存。 */
export function reorderWorkspaceModuleInOrder(
  order: WorkspaceModule[],
  source: WorkspaceModule,
  target: WorkspaceModule,
  position: 'before' | 'after',
) {
  const next = normalizeWorkspaceModuleOrder(order)
  if (source === target || !next.includes(source) || !next.includes(target)) return next
  next.splice(next.indexOf(source), 1)
  next.splice(next.indexOf(target) + (position === 'after' ? 1 : 0), 0, source)
  return next
}

function normalizeRecentOpenEntry(value: unknown): RecentOpenEntry | null {
  if (!value || typeof value !== 'object') return null
  const title = safeText(safeGet(value, 'title')).trim()
  const id = safeText(safeGet(value, 'id')).trim()
  const kind = safeText(safeGet(value, 'kind'))
  const module = safeGet(value, 'module') as WorkspaceModule
  if (!id || !title) return null
  return {
    id,
    kind: kind === 'material_group' || kind === 'global_search' ? kind : 'module',
    title,
    subtitle: safeText(safeGet(value, 'subtitle')) || undefined,
    module: isWorkspaceModule(module) ? module : undefined,
    groupId: safePositiveNumber(safeGet(value, 'groupId')),
    query: safeText(safeGet(value, 'query')) || undefined,
    openedAt: safeText(safeGet(value, 'openedAt')) || new Date().toISOString(),
  }
}

export function readRecentOpenEntries(): RecentOpenEntry[] {
  const value = readLocalStorageJson(RECENT_OPEN_ENTRIES_KEY)
  return Array.isArray(value)
    ? value.map(normalizeRecentOpenEntry).filter((entry): entry is RecentOpenEntry => entry !== null).slice(0, RECENT_OPEN_LIMIT)
    : []
}

export function writeRecentOpenEntries(entries: RecentOpenEntry[]) {
  const sourceEntries = Array.isArray(entries) ? entries : []
  writeLocalStorageJson(RECENT_OPEN_ENTRIES_KEY, sourceEntries.slice(0, RECENT_OPEN_LIMIT))
}

export function rememberRecentOpenEntry(entries: RecentOpenEntry[], entry: RecentOpenEntry) {
  const normalized = normalizeRecentOpenEntry(entry)
  const sourceEntries = Array.isArray(entries) ? entries : []
  if (!normalized) return sourceEntries
  return [
    { ...normalized, openedAt: new Date().toISOString() },
    ...sourceEntries.filter((item) => {
      if (item.id === normalized.id) return false
      if (
        normalized.kind === 'material_group'
        && item.kind === 'material_group'
        && normalized.groupId
        && item.groupId === normalized.groupId
      ) return false
      return true
    }),
  ].slice(0, RECENT_OPEN_LIMIT)
}

export function resolveRecentOpenEntries(
  entries: RecentOpenEntry[],
  materialGroups: Array<{ id: number; name: string; itemCount: number }>,
) {
  const groups = new Map(materialGroups.map((group) => [group.id, group]))
  return entries.map((entry) => {
    if (entry.kind !== 'material_group' || !entry.groupId) return entry
    const group = groups.get(entry.groupId)
    if (!group) return entry
    return {
      ...entry,
      title: group.name,
      subtitle: `${group.itemCount} 条素材`,
    }
  })
}

function safeGet(value: unknown, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  try {
    return (value as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
}

function safeText(value: unknown) {
  if (typeof value === 'object' || typeof value === 'function') return ''
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- 结构化对象已在上方排除。
  return value == null ? '' : String(value)
}

function safePositiveNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) && number > 0 ? number : undefined
  } catch {
    return undefined
  }
}
