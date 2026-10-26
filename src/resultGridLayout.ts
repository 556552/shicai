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

export function initialResultGridWidth(fullscreen: boolean) {
  if (!fullscreen || typeof window === 'undefined') return 0
  const width = Math.max(0, window.innerWidth - 160)
  return Math.min(1280, width)
}

export function resultGridColumnCount(
  fullscreen: boolean,
  mode: Exclude<ResultDisplayMode, 'auto'>,
  density: ResultDensity,
  width: number,
) {
  if (!fullscreen || mode !== 'card' || width <= 0) return 1
  // 与 Figma 全屏舞台及 CSS 共享 16px 行列间距，避免虚拟列表切换时列数跳变。
  const minWidth = density === 'compact' ? 416 : density === 'presentation' ? 1280 : 632
  const gap = 16
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
  // 舞台最多三列；宽屏与窄屏均按可用宽度计算，不缩小内容字体。
  return Math.min(density === 'compact' ? 3 : density === 'presentation' ? 1 : 2, columns)
}
