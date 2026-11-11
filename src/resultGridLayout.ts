import { resolveResultDisplayMode, type DisplayItem, type ResultDisplayMode, type ResultItemDisplayMode } from './displayEngine'
import type { ResultDensity } from './resultTypes'

// 展示模式与虚拟网格共用布局规则，结果视图只保留状态和渲染编排。
export function resolveResultViewMode(
  requestedMode: ResultDisplayMode,
  items: DisplayItem[],
  totalCount: number,
  fullscreen: boolean,
  density: ResultDensity,
) {
  const mode = resolveResultDisplayMode(requestedMode, items, totalCount)
  // 紧凑全屏的自动展示优先铺开卡片，避免大批量短内容又被收回窄列表。
  return fullscreen && density === 'compact' && requestedMode === 'auto' && mode === 'list' ? 'card' : mode
}

export function initialResultGridWidth(fullscreen: boolean) {
  if (!fullscreen || typeof window === 'undefined') return 0
  return Math.max(0, window.innerWidth - 48)
}

/** 复用既有文本分析，整组采用可容纳最宽内容的列宽，避免长文和图片被挤成细条。 */
export function resultGridContentMinWidth(items: readonly DisplayItem[], hasMedia = false) {
  let minimum = hasMedia ? 360 : 36
  for (const item of items) {
    const { charCount, lineCount } = item.diagnostics.metrics
    if (item.kind !== 'plain' || charCount > 180 || lineCount > 4) return 360
    if (charCount > 12 || lineCount > 3) minimum = Math.max(minimum, 180)
  }
  return minimum
}

export function resultGridColumnCount(
  fullscreen: boolean,
  mode: Exclude<ResultDisplayMode, 'auto'>,
  density: ResultDensity,
  width: number,
  columnCount?: number,
  contentMinWidth = 36,
  measured?: { minWidth: number; gap: number },
) {
  if (!fullscreen || mode !== 'card') return 1
  const requested = columnCount !== undefined && Number.isInteger(columnCount) && columnCount > 0 ? columnCount : undefined
  if (width <= 0) return requested ?? 1
  // 列数是上限；窄屏和长内容保留可读宽度，普通网格与虚拟行共用实际列数。
  const densityMinWidth = requested !== undefined ? 36 : density === 'compact' ? 96 : density === 'presentation' ? 1280 : 632
  const minWidth = Math.max(densityMinWidth, contentMinWidth, measured && Number.isFinite(measured.minWidth) ? measured.minWidth : 0)
  const gap = measured && Number.isFinite(measured.gap) && measured.gap >= 0 ? measured.gap : requested !== undefined ? 8 : 16
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
  if (requested !== undefined) return Math.min(requested, columns)
  return density === 'compact' ? columns : Math.min(density === 'presentation' ? 1 : 2, columns)
}

export function virtualRowHeight(mode: Exclude<ResultDisplayMode, 'auto'>, density: ResultDensity) {
  const densityOffset = density === 'compact' ? -18 : density === 'presentation' ? 48 : density === 'comfortable' ? 18 : 0
  const base = mode === 'document' ? 260 : mode === 'raw' ? 190 : mode === 'table' ? 150 : 104
  return Math.max(72, base + densityOffset)
}

export function resolveItemDisplayMode(
  requestedMode: ResultDisplayMode,
  resolvedMode: Exclude<ResultDisplayMode, 'auto'>,
  display: DisplayItem,
): ResultItemDisplayMode {
  if (requestedMode !== 'auto') return resolvedMode
  if (resolvedMode === 'document') return 'document'
  if (display.preferredMode === 'raw' || resolvedMode === 'raw') return 'raw'
  if (resolvedMode === 'list') return 'list'
  return display.preferredMode
}