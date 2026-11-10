const MARKDOWN_SEGMENT_TARGET_CHARS = 64 * 1024
export const MARKDOWN_HTML_BLOCK_MAX_CHARS = 256 * 1024

// 段落之间可以随便切，块级结构中间不行：在这些行前面切开，列表会重新编号、引用块和表格会断成两截。
const BLOCK_CONTINUATION = /^(?:\s{4,}|\t|[-*+]\s|\d+[.)]\s|>|\||:{3,}|<\/?[a-zA-Z])/
const HTML_CONTAINER_START = /^\s*<(address|article|aside|blockquote|details|dialog|div|dl|fieldset|figure|footer|form|header|main|nav|ol|section|summary|table|ul)(?:\s|>|\/)/i
const HTML_RAW_START = /^\s*<(pre|script|style|textarea)(?:\s|>|\/)/i

type HtmlBlockState =
  | { kind: 'container'; depth: number; tag: string }
  | { kind: 'raw'; tag: string }
  | { kind: 'until'; terminator: string }

/**
 * 把超长 Markdown 切成可以分别渲染的片段。
 *
 * 分片的代价是跨片段的结构会断开，所以只在能确保安全时才切：
 * - 源码里出现脚注引用或链接引用定义时整篇返回——定义常在文末、引用在文中，切开就变成死链；
 * - 只在代码围栏和块公式之外切，否则闭合边界与正文结构会被破坏；
 * - 切点必须是真正的段落边界：空行之后紧跟的那一行不能是列表项、引用、表格行、缩进代码或 HTML 块的
 *   延续，否则一个列表会被切成两个、有序列表还会从 1 重新数。
 */
export function segmentMarkdownSource(source: string, targetChars = MARKDOWN_SEGMENT_TARGET_CHARS) {
  if (source.length <= targetChars || hasMarkdownReferences(source)) return [source]
  const segments: string[] = []
  let start = 0
  let cursor = 0
  let fence: { marker: string; length: number } | null = null
  let mathClosing: RegExp | null = null
  let htmlBlock: HtmlBlockState | null = null
  let htmlBlockStartedAt = 0
  let nextBoundary = { offset: -1, safe: true }
  while (cursor < source.length) {
    const lineEnd = source.indexOf('\n', cursor)
    const end = lineEnd < 0 ? source.length : lineEnd + 1
    const line = source.slice(cursor, lineEnd < 0 ? source.length : lineEnd)
    if (!fence && !htmlBlock) {
      if (mathClosing) {
        if (mathClosing.test(line)) mathClosing = null
        cursor = end
        continue
      }
      // 公式中的空行仍属于同一数学块；逐段渲染时拆开会丢失闭合符及后半段结构。
      const dollars = /^ {0,3}(\${2,})[^$]*$/.exec(line)?.[1]
      const environment = /^ {0,3}\\begin\{([A-Za-z]+\*?)\}/.exec(line)?.[1]
      if (dollars) mathClosing = new RegExp(`^ {0,3}[$]{${dollars.length},}[ \\t]*\\r?$`)
      else if (/^ {0,3}\\\[[ \t]*\r?$/.test(line)) mathClosing = /^ {0,3}\\\][ \t]*\r?$/
      else if (environment) {
        const closing = new RegExp(`\\\\end\\{${environment.replace('*', '\\*')}\\}`)
        if (!closing.test(line)) mathClosing = closing
      }
      if (mathClosing) { cursor = end; continue }
    }
    const fenceLine = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!htmlBlock && fenceLine) {
      const marker = fenceLine[1]
      if (!fence) {
        if (marker[0] !== '`' || !fenceLine[2].includes('`')) {
          fence = { marker: marker[0], length: marker.length }
          htmlBlock = null
        }
      } else if (
        marker[0] === fence.marker
        && marker.length >= fence.length
        && /^[ \t]*$/.test(fenceLine[2])
      ) {
        fence = null
      }
    }
    if (!fence) {
      const nextHtmlBlock = nextHtmlBlockState(line, htmlBlock)
      if (!htmlBlock && nextHtmlBlock) htmlBlockStartedAt = cursor
      htmlBlock = nextHtmlBlock
      // 畸形或刻意不闭合的 HTML 不能让后续整篇永久失去分片；仅在超预算后的空行降级切开。
      if (htmlBlock && !line.trim() && end - htmlBlockStartedAt > MARKDOWN_HTML_BLOCK_MAX_CHARS) htmlBlock = null
    }
    if (!fence && !htmlBlock && !line.trim() && end - start >= targetChars) {
      // 同一串空行共享下个非空行的判定，避免块延续前的空行造成平方级前瞻。
      if (end > nextBoundary.offset) nextBoundary = findParagraphBoundary(source, end)
      if (nextBoundary.safe) {
        segments.push(source.slice(start, end))
        start = end
      }
    }
    cursor = end
  }
  if (start < source.length) segments.push(source.slice(start))
  return segments.length > 1 ? segments : [source]
}

function nextHtmlBlockState(line: string, current: HtmlBlockState | null): HtmlBlockState | null {
  if (current?.kind === 'until') return line.includes(current.terminator) ? null : current
  if (current?.kind === 'raw') {
    return new RegExp(String.raw`</${current.tag}\s*>`, 'i').test(line) ? null : current
  }
  if (!current) {
    const until = htmlTerminatedBlockStart(line)
    if (until) return line.slice(until.offset).includes(until.terminator) ? null : { kind: 'until', terminator: until.terminator }
    const rawTag = HTML_RAW_START.exec(line)?.[1]?.toLowerCase()
    if (rawTag) return new RegExp(String.raw`</${rawTag}\s*>`, 'i').test(line) ? null : { kind: 'raw', tag: rawTag }
  }
  const tag = current?.tag ?? HTML_CONTAINER_START.exec(line)?.[1]?.toLowerCase()
  if (!tag) return null
  const tags = line.match(new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi')) ?? []
  let depth = current?.depth ?? 0
  for (const token of tags) {
    if (new RegExp(`^<\\/${tag}\\b`, 'i').test(token)) depth -= 1
    else if (!/\/\s*>$/.test(token)) depth += 1
  }
  return depth > 0 ? { kind: 'container', depth, tag } : null
}

function htmlTerminatedBlockStart(line: string) {
  const trimmed = line.trimStart()
  const offset = line.length - trimmed.length
  const starts: Array<{ marker: string; terminator: string }> = [
    { marker: '<!--', terminator: '-->' },
    { marker: '<?', terminator: '?>' },
    { marker: '<![CDATA[', terminator: ']]>' },
  ]
  for (const entry of starts) {
    if (trimmed.startsWith(entry.marker)) return { ...entry, offset }
  }
  const declaration = /^\s*<![A-Z]/.exec(line)
  return declaration ? { marker: declaration[0], terminator: '>', offset: declaration.index } : null
}

/** 判断 offset 处是否为安全切点：下一个有内容的行必须是新块的开头，而不是某个块级结构的延续。 */
function findParagraphBoundary(source: string, offset: number) {
  let cursor = offset
  while (cursor < source.length) {
    const lineEnd = source.indexOf('\n', cursor)
    const line = source.slice(cursor, lineEnd < 0 ? source.length : lineEnd)
    if (line.trim()) return { offset: cursor, safe: !BLOCK_CONTINUATION.test(line) }
    cursor = lineEnd < 0 ? source.length : lineEnd + 1
  }
  // 后面只剩空白，切在这里等于不切，交给调用方的收尾逻辑。
  return { offset: source.length, safe: true }
}

function hasMarkdownReferences(source: string) {
  // 空白只在本行消费；多个候选共享下一个闭括号，避免跨行空白和未闭合标签反复回溯。
  const starts = /(^[^\S\r\n\u2028\u2029]*\[)|\[\^/gm
  let closingBracket = -1
  for (const match of source.matchAll(starts)) {
    const labelStart = match.index + match[0].length
    if (closingBracket < labelStart) closingBracket = source.indexOf(']', labelStart)
    if (closingBracket < 0) return false
    if (match[1]) {
      if (closingBracket > labelStart && source[closingBracket + 1] === ':') return true
      if (source[labelStart] === '^' && closingBracket > labelStart + 1) return true
    } else if (closingBracket > labelStart) return true
  }
  return false
}
