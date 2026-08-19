const HIGHLIGHT_ALL = 'display-find-match'
const HIGHLIGHT_ACTIVE = 'display-find-active'
// 超长正文不做全文标注：命中太多时高亮本身就失去了指引作用，扫描成本也不该由输入的每一次按键承担。
const FIND_SCAN_MAX_CHARS = 400_000
const FIND_MAX_MATCHES = 500

export type FindInPageResult = {
  ranges: Range[]
  truncated: boolean
}

/** 浏览器是否支持 CSS Custom Highlight API。不支持时调用方应隐藏搜索入口而不是退化成改 DOM。 */
export function supportsTextHighlight() {
  return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function'
}

/**
 * 在容器里找出关键词的所有出现位置。
 *
 * 逐个文本节点各自匹配会漏掉跨节点的词——正文里一个词常被 `<em>`、`<code>` 或软换行切开。这里先把所有
 * 文本节点拼成一整条字符串、在整条上匹配，再按偏移量映射回 Range，跨标签的命中也能圈准。
 */
export function findTextRanges(root: HTMLElement, query: string): FindInPageResult {
  const keyword = query.trim().toLowerCase()
  if (!keyword) return { ranges: [], truncated: false }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      // 跳过不可见分支：源码折叠区、被 hidden 的图表源等不该参与检索。
      const parent = node.parentElement
      if (!parent || parent.closest('[hidden]')) return NodeFilter.FILTER_REJECT
      return node.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })

  const nodes: Text[] = []
  const offsets: number[] = []
  let text = ''
  let current = walker.nextNode()
  while (current) {
    const value = current.nodeValue ?? ''
    nodes.push(current as Text)
    offsets.push(text.length)
    text += value
    if (text.length > FIND_SCAN_MAX_CHARS) break
    current = walker.nextNode()
  }

  const haystack = text.toLowerCase()
  const ranges: Range[] = []
  let truncated = false
  let cursor = haystack.indexOf(keyword)
  while (cursor !== -1) {
    if (ranges.length >= FIND_MAX_MATCHES) {
      truncated = true
      break
    }
    const range = rangeForSpan(nodes, offsets, cursor, keyword.length)
    if (range) ranges.push(range)
    cursor = haystack.indexOf(keyword, cursor + keyword.length)
  }
  return { ranges, truncated }
}

/** 把全文偏移区间还原成跨节点的 Range。 */
function rangeForSpan(nodes: Text[], offsets: number[], start: number, length: number) {
  const startIndex = nodeIndexAt(offsets, start)
  const endIndex = nodeIndexAt(offsets, start + length - 1)
  const startNode = nodes[startIndex]
  const endNode = nodes[endIndex]
  if (!startNode || !endNode) return null
  const range = document.createRange()
  range.setStart(startNode, start - offsets[startIndex])
  range.setEnd(endNode, start + length - offsets[endIndex])
  return range
}

/** 二分定位偏移量落在第几个文本节点上。 */
function nodeIndexAt(offsets: number[], offset: number) {
  let low = 0
  let high = offsets.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (offsets[middle] <= offset) low = middle
    else high = middle - 1
  }
  return low
}

/**
 * 把命中交给 CSS Custom Highlight API。
 *
 * 相比往正文里插 `<mark>`，这条路不改动 DOM：React 的渲染结果不会被外力篡改，取消搜索也不需要复原，
 * 长文里反复输入也不会一遍遍重排。
 */
export function paintTextHighlights(ranges: Range[], activeIndex: number) {
  if (!supportsTextHighlight()) return
  if (!ranges.length) {
    clearTextHighlights()
    return
  }
  const active = ranges[activeIndex]
  CSS.highlights.set(HIGHLIGHT_ALL, new Highlight(...ranges))
  if (active) CSS.highlights.set(HIGHLIGHT_ACTIVE, new Highlight(active))
  else CSS.highlights.delete(HIGHLIGHT_ACTIVE)
}

export function clearTextHighlights() {
  if (!supportsTextHighlight()) return
  CSS.highlights.delete(HIGHLIGHT_ALL)
  CSS.highlights.delete(HIGHLIGHT_ACTIVE)
}

/** 把当前命中滚到视野里。Range 自身没有 scrollIntoView，借它的矩形定位最近的元素。 */
export function revealTextRange(range: Range, reducedMotion: boolean) {
  const target = range.startContainer.parentElement
  if (!target) return
  const rect = range.getBoundingClientRect()
  const withinViewport = rect.top >= 0 && rect.bottom <= (window.innerHeight || 0)
  if (withinViewport) return
  target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' })
}
