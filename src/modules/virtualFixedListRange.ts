export type ExpandedVirtualRow = { index: number; extraHeight: number }

export type VirtualRange = { start: number; end: number; before: number; after: number }

type VirtualRangeOptions = {
  total: number
  rowHeight: number
  overscan: number
  viewportHeight: number
  scrollTop: number
  expandedRow?: ExpandedVirtualRow
}

function validExpandedRow(total: number, expandedRow?: ExpandedVirtualRow) {
  return expandedRow && Number.isInteger(expandedRow.index) && expandedRow.index >= 0 && expandedRow.index < total && Number.isFinite(expandedRow.extraHeight) && expandedRow.extraHeight > 0 ? expandedRow : undefined
}

// 占位始终使用当前配置推导，选中项变化时不能沿用 state 中的旧高度。
export function virtualFixedListSpacers(total: number, rowHeight: number, { start, end }: Pick<VirtualRange, 'start' | 'end'>, expandedRow?: ExpandedVirtualRow) {
  const expanded = validExpandedRow(total, expandedRow)
  const extraHeight = expanded?.extraHeight ?? 0
  return {
    before: start * rowHeight + (expanded && expanded.index < start ? extraHeight : 0),
    after: Math.max(0, (total - end) * rowHeight) + (expanded && expanded.index >= end ? extraHeight : 0),
  }
}

// 中文注释：只允许一条额外高度，换算仍为 O(1)，不为全列表建立高度索引。
export function virtualFixedListRange({ total, rowHeight, overscan, viewportHeight, scrollTop, expandedRow }: VirtualRangeOptions): VirtualRange {
  const expanded = validExpandedRow(total, expandedRow)
  const extraHeight = expanded?.extraHeight ?? 0
  const expandedTop = (expanded?.index ?? 0) * rowHeight
  const top = Math.max(0, scrollTop)
  const firstVisible = expanded && top >= expandedTop
    ? top < expandedTop + rowHeight + extraHeight ? expanded.index : Math.floor((top - extraHeight) / rowHeight)
    : Math.floor(top / rowHeight)
  const visible = Math.ceil(viewportHeight / rowHeight) + overscan * 2
  // 筛选后总数可能缩短，回退起点以免旧 scrollTop 留下空白窗口。
  const start = Math.min(Math.max(0, firstVisible - overscan), Math.max(0, total - visible))
  const end = Math.min(total, start + visible)
  return { start, end, ...virtualFixedListSpacers(total, rowHeight, { start, end }, expanded) }
}