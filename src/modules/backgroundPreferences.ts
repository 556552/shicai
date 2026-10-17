import type { BackgroundAsset } from './backgrounds'

export const BACKGROUND_SELECTION_KEY = 'random-token-studio-background-selection-v1'
export type BackgroundSelection = Pick<BackgroundAsset, 'id' | 'contentHash'>

export function normalizeBackgroundSelection(value: unknown): BackgroundSelection | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const candidate = value as Partial<BackgroundSelection>
  return Number.isSafeInteger(candidate.id) && Number(candidate.id) > 0
    && typeof candidate.contentHash === 'string' && candidate.contentHash.length > 0 && candidate.contentHash.length <= 256
    ? { id: Number(candidate.id), contentHash: candidate.contentHash }
    : null
}

export function backgroundSelectionMatches(selection: BackgroundSelection, asset: BackgroundAsset | null) {
  return asset?.id === selection.id && asset.contentHash === selection.contentHash
}

export function readBackgroundSelection(scope: string): BackgroundSelection | null {
  if (typeof window === 'undefined') return null
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(BACKGROUND_SELECTION_KEY) ?? 'null')
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null
    const record = stored as { scope?: unknown; selection?: unknown }
    return record.scope === scope ? normalizeBackgroundSelection(record.selection) : null
  } catch {
    return null
  }
}

export function writeBackgroundSelection(scope: string, selection: BackgroundSelection | null) {
  if (typeof window === 'undefined') return
  try {
    // 只保存当前认证/数据集内的 ID 与内容指纹；图片地址和色板必须经服务端重新授权读取。
    if (selection) window.localStorage.setItem(BACKGROUND_SELECTION_KEY, JSON.stringify({ scope, selection }))
    else if (readBackgroundSelection(scope)) window.localStorage.removeItem(BACKGROUND_SELECTION_KEY)
  } catch {
    // 本地存储被禁用时仍可选图，仅下次刷新无法恢复。
  }
}