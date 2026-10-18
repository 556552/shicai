import { resolveResultDisplayMode, type DisplayItem, type ResultDisplayMode } from './displayEngine'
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

export function initialResultGridWidth(fullscreen: boolean, density: ResultDensity) {
  if (!fullscreen || typeof window === 'undefined') return 0
  const width = Math.max(0, window.innerWidth - 96)
  return density === 'compact' ? width : Math.min(1480, width)
}

export function resultGridColumnCount(
  fullscreen: boolean,
  mode: Exclude<ResultDisplayMode, 'auto'>,
  density: ResultDensity,
  width: number,
) {
  if (!fullscreen || mode !== 'card' || width <= 0) return 1
  const minWidth = density === 'compact' ? 320 : density === 'presentation' ? 720 : density === 'comfortable' ? 520 : 440
  const gap = density === 'compact' ? 8 : density === 'presentation' ? 22 : density === 'comfortable' ? 18 : 14
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
  // 紧凑模式与 CSS 自适应网格共用列宽；虚拟行不能仍受四列上限限制。
  return density === 'compact' ? columns : Math.min(4, columns)
}
