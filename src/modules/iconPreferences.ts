import { WORKSPACE_MODULE_REGISTRY, type WorkspaceModule } from './workspaceRegistry'

export type IconPreferences = Readonly<{
  weight: 'regular' | 'fine' | 'strong'
  tone: 'module' | 'accent' | 'monochrome'
  badge: 'soft-square' | 'circle' | 'plain'
  symbols: Readonly<Partial<Record<WorkspaceModule, WorkspaceModule>>>
}>

export const ICON_PREFERENCES_STORAGE_KEY = 'random-token-studio:icons:v1'
export const DEFAULT_ICON_PREFERENCES: IconPreferences = Object.freeze({
  weight: 'regular', tone: 'module', badge: 'soft-square', symbols: Object.freeze({}),
})
const MODULE_IDS = new Set(WORKSPACE_MODULE_REGISTRY.map(({ id }) => id))
const STORAGE_LIMIT = 2048

/** 只选注册表已有符号；去掉默认映射并固定顺序，等价配置共享同一快照。 */
export function normalizeIconPreferences(value: unknown): IconPreferences | null {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const { weight, tone, badge, symbols: sourceSymbols } = value as IconPreferences
    if (!['regular', 'fine', 'strong'].includes(weight)
      || !['module', 'accent', 'monochrome'].includes(tone)
      || !['soft-square', 'circle', 'plain'].includes(badge)
      || !sourceSymbols || typeof sourceSymbols !== 'object' || Array.isArray(sourceSymbols)) return null
    const mappings = new Map(Object.entries(sourceSymbols))
    if ([...mappings].some(([module, symbol]) => !MODULE_IDS.has(module as WorkspaceModule) || !MODULE_IDS.has(symbol))) return null
    const symbols: Partial<Record<WorkspaceModule, WorkspaceModule>> = {}
    for (const { id } of WORKSPACE_MODULE_REGISTRY) {
      const symbol = mappings.get(id)
      if (symbol && symbol !== id) symbols[id] = symbol
    }
    if (weight === 'regular' && tone === 'module' && badge === 'soft-square' && !Object.keys(symbols).length) return DEFAULT_ICON_PREFERENCES
    return Object.freeze({ weight, tone, badge, symbols: Object.freeze(symbols) })
  } catch {
    return null
  }
}

export function iconStrokeWidth(weight: IconPreferences['weight']) {
  return weight === 'fine' ? 1.6 : weight === 'strong' ? 2.3 : 1.9
}

let snapshot = DEFAULT_ICON_PREFERENCES
let snapshotKey = JSON.stringify(snapshot)
const listeners = new Set<() => void>()
let listeningWindow: Window | null = null

function readIconPreferences(): IconPreferences | undefined {
  if (typeof window === 'undefined') return undefined
  let raw: string | null
  try { raw = window.localStorage.getItem(ICON_PREFERENCES_STORAGE_KEY) } catch { return undefined }
  if (raw === null || typeof raw !== 'string' || raw.length > STORAGE_LIMIT) return DEFAULT_ICON_PREFERENCES
  try {
    const stored = JSON.parse(raw) as { version?: unknown } | null
    return stored?.version === 1 ? normalizeIconPreferences(stored) ?? DEFAULT_ICON_PREFERENCES : DEFAULT_ICON_PREFERENCES
  } catch {
    return DEFAULT_ICON_PREFERENCES
  }
}

function applyIconPreferences(next: IconPreferences) {
  const key = JSON.stringify(next)
  const changed = key !== snapshotKey
  if (changed) { snapshot = next; snapshotKey = key }
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    // 默认不覆盖原有线宽：普通图标是 2，工作区图标是 1.9；只管理本功能的两个入口。
    if (snapshot.weight === 'regular') {
      delete root.dataset.iconWeight
      root.style.removeProperty('--user-icon-stroke')
    } else {
      root.dataset.iconWeight = snapshot.weight
      root.style.setProperty('--user-icon-stroke', String(iconStrokeWidth(snapshot.weight)))
    }
  }
  if (changed) listeners.forEach((listener) => listener())
}

/** 读取拒绝保留最近快照；明确缺失、损坏或版本不兼容才恢复默认。 */
export function refreshIconPreferences() {
  applyIconPreferences(readIconPreferences() ?? snapshot)
}

export function getIconPreferencesSnapshot() {
  return snapshot
}

function onStorage(event: StorageEvent) {
  if (event.key === ICON_PREFERENCES_STORAGE_KEY || event.key === null) refreshIconPreferences()
}

/** 所有 glyph 共用一次原生监听；先监听再补读，覆盖模块载入与首个订阅之间的变化。 */
export function subscribeIconPreferences(listener: () => void) {
  const subscription = () => listener()
  listeners.add(subscription)
  if (!listeningWindow && typeof window !== 'undefined') {
    listeningWindow = window
    listeningWindow.addEventListener('storage', onStorage)
    refreshIconPreferences()
  }
  return () => {
    listeners.delete(subscription)
    if (!listeners.size && listeningWindow) {
      listeningWindow.removeEventListener('storage', onStorage)
      listeningWindow = null
    }
  }
}

/** 写入成功直接应用已校验记录；后续读取拒绝不会撤销本次保存。 */
export function saveIconPreferences(value: unknown): boolean {
  const next = normalizeIconPreferences(value)
  if (!next || typeof window === 'undefined') return false
  try {
    if (next === DEFAULT_ICON_PREFERENCES) window.localStorage.removeItem(ICON_PREFERENCES_STORAGE_KEY)
    else window.localStorage.setItem(ICON_PREFERENCES_STORAGE_KEY, JSON.stringify({ version: 1, ...next }))
  } catch {
    return false
  }
  applyIconPreferences(next)
  return true
}

// 模块初始化只读一次；useSyncExternalStore 的快照读取不访问同步存储。
refreshIconPreferences()