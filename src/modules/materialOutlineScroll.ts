export type OutlineScrollRect = {
  top: number
  bottom: number
}

type OutlineScrollList = {
  scrollTop: number
  getBoundingClientRect: () => OutlineScrollRect
}

type OutlineScrollItem = {
  getBoundingClientRect: () => OutlineScrollRect
}

/** 目录项相对列表视口需要滚动的增量；已完全可见则为 0。 */
export function outlineListScrollDelta(list: OutlineScrollRect, item: OutlineScrollRect) {
  if (item.top < list.top) return item.top - list.top
  if (item.bottom > list.bottom) return item.bottom - list.bottom
  return 0
}

/** 只改目录列表 scrollTop，避免 scrollIntoView 带动正文或弹层。 */
export function syncOutlineListToActive(list: OutlineScrollList | null, active: OutlineScrollItem | null) {
  if (!list || !active) return
  const delta = outlineListScrollDelta(list.getBoundingClientRect(), active.getBoundingClientRect())
  if (delta === 0) return
  list.scrollTop += delta
}
