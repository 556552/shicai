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

export function initialResultGridWidth(fullscreen: boolean, density: ResultDensity = 'comfortable') {
  if (!fullscreen || typeof window === 'undefined') return 0
  const width = Math.max(0, window.innerWidth - 160)
  return density === 'compact' ? width : Math.min(1280, width)
}

export function resultGridColumnCount(
  fullscreen: boolean,
  mode: Exclude<ResultDisplayMode, 'auto'>,
  density: ResultDensity,
  width: number,
  columnCount?: number,
) {
  if (!fullscreen || mode !== 'card') return 1
  // 手动列数与容器宽度解耦，普通网格和虚拟行始终采用同一配置。
  if (columnCount !== undefined && Number.isInteger(columnCount) && columnCount > 0) return columnCount
  if (width <= 0) return 1
  // 与 Figma 全屏舞台及 CSS 共享 16px 行列间距，避免虚拟列表切换时列数跳变。
  const minWidth = density === 'compact' ? 416 : density === 'presentation' ? 1280 : 632
  const gap = 16
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
  // 紧凑模式铺满可用宽度，不限列数；其他密度保留阅读宽度，不缩小内容字体。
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