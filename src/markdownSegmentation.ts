const MARKDOWN_SEGMENT_TARGET_CHARS = 64 * 1024

// 段落之间可以随便切，块级结构中间不行：在这些行前面切开，列表会重新编号、引用块和表格会断成两截。
const BLOCK_CONTINUATION = /^(?:\s{4,}|\t|[-*+]\s|\d+[.)]\s|>|\||:{3,}|<\/?[a-zA-Z])/

/**
 * 把超长 Markdown 切成可以分别渲染的片段。
 *
 * 分片的代价是跨片段的结构会断开，所以只在能确保安全时才切：
 * - 源码里出现脚注引用或链接引用定义时整篇返回——定义常在文末、引用在文中，切开就变成死链；
 * - 只在代码围栏之外切，否则围栏不配对，后面的正文会整段被当成代码；
 * - 切点必须是真正的段落边界：空行之后紧跟的那一行不能是列表项、引用、表格行、缩进代码或 HTML 块的
 *   延续，否则一个列表会被切成两个、有序列表还会从 1 重新数。
 */
export function segmentMarkdownSource(source: string, targetChars = MARKDOWN_SEGMENT_TARGET_CHARS) {
  if (source.length <= targetChars || /\[\^[^\]]+\]|^\s*\[[^\]]+\]:/m.test(source)) return [source]
  const segments: string[] = []
  let start = 0
  let cursor = 0
  let fence: { marker: string; length: number } | null = null
  while (cursor < source.length) {
    const lineEnd = source.indexOf('\n', cursor)
    const end = lineEnd < 0 ? source.length : lineEnd + 1
    const line = source.slice(cursor, lineEnd < 0 ? source.length : lineEnd)
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = { marker: marker[0], length: marker.length }
      else if (marker[0] === fence.marker && marker.length >= fence.length) fence = null
    }
    if (!fence && !line.trim() && end - start >= targetChars && isParagraphBoundary(source, end)) {
      segments.push(source.slice(start, end))
      start = end
    }
    cursor = end
  }
  if (start < source.length) segments.push(source.slice(start))
  return segments.length > 1 ? segments : [source]
}

/** 判断 offset 处是否为安全切点：下一个有内容的行必须是新块的开头，而不是某个块级结构的延续。 */
function isParagraphBoundary(source: string, offset: number) {
  let cursor = offset
  while (cursor < source.length) {
    const lineEnd = source.indexOf('\n', cursor)
    const line = source.slice(cursor, lineEnd < 0 ? source.length : lineEnd)
    if (line.trim()) return !BLOCK_CONTINUATION.test(line)
    cursor = lineEnd < 0 ? source.length : lineEnd + 1
  }
  // 后面只剩空白，切在这里等于不切，交给调用方的收尾逻辑。
  return true
}
