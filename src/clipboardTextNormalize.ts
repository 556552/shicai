import { hasChineseOutlineSignal, hasMathSignal, hasMermaidSignal, hasStructuredDocumentSignal, isStandaloneMermaidSource, normalizeMathDelimiters, unwrapHardWrappedMarkdown } from './markdownUtils'

export { hasChineseOutlineSignal }

const INVISIBLE_MARKDOWN_NOISE = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g
const MARKDOWN_LOOKING_PATTERN = /(?:^|\n)\s{0,3}(?:#{1,6}\s+\S|```|>\s+\S|\|.+\||[-*+]\s+\[[ xX]\]|[-*+]\s+\S|\d+[.)]\s+\S)/

export function looksLikeAuthoredMarkdown(text: string) {
  const source = String(text ?? '')
  if (!source.trim()) return false
  return MARKDOWN_LOOKING_PATTERN.test(source) ||
    hasMathSignal(source) ||
    hasMermaidSignal(source) ||
    /(?:\*\*|__|~~)[^\n]+?(?:\*\*|__|~~)/.test(source) ||
    /!\[[^\]]*\]\([^)]+\)/.test(source)
}

export function looksLikeLectureDocument(text: string) {
  const source = String(text ?? '')
  return hasStructuredDocumentSignal(source) || looksLikeAuthoredMarkdown(source)
}

export function stripInvisibleMarkdownNoise(text: string) {
  return String(text ?? '')
    .replace(INVISIBLE_MARKDOWN_NOISE, '')
    .replace(/\u00A0/g, ' ')
}

export function markdownFidelityScore(text: string) {
  const source = String(text ?? '')
  if (!source.trim()) return 0
  let score = 0
  if (/(^|\n)#{1,6} /.test(source)) score += 8
  if (/\$\$|\\\(|\\\[/.test(source)) score += 12
  score += Math.min(12, (source.match(/(^|[^\\])\$[^$\n]+\$/g) ?? []).length * 2)
  if (/```/.test(source)) score += 8
  if (/(^|\n)\s*[-*+] /.test(source)) score += 4
  if (/(^|\n)\s*\d+[.)] /.test(source)) score += 3
  if (/\|.+\|/.test(source)) score += 4
  if (/\*\*[^*\n]+\*\*/.test(source)) score += 3
  if (hasChineseOutlineSignal(source)) score += 6
  if (/<span class="(?:katex-html|MathJax)|flattened duplicate/i.test(source)) score -= 24
  if (/^\d+\s+\S/m.test(source) && /```/.test(source)) score -= 6
  score -= Math.min(8, (source.match(/\n{3,}/g) ?? []).length)
  return score
}

export function chooseConvertedClipboardText(
  htmlText: string,
  plainText: string,
  htmlMathCount = 0,
  options?: { htmlAlreadyFinalized?: boolean },
) {
  // htmlToMarkdown 已经 finalize 过；再跑一遍是近乎幂等的整篇扫描，粘贴大文会白跑 10+ 趟。
  const htmlNormalized = options?.htmlAlreadyFinalized ? String(htmlText ?? '') : finalizePastedMarkdown(htmlText)
  const plainNormalized = finalizePastedMarkdown(plainText)
  const htmlScore = markdownFidelityScore(htmlNormalized) + Math.max(0, htmlMathCount) * 8
  const plainScore = markdownFidelityScore(plainNormalized)
  // ChatGPT「复制」按钮的 text/plain 经常已经是干净 Markdown；全选网页则 HTML 更完整。
  if (plainNormalized && plainScore >= htmlScore && (plainScore >= 8 || looksLikeAuthoredMarkdown(plainNormalized))) {
    return { text: plainNormalized, usedHtml: false }
  }
  if (htmlNormalized.trim()) return { text: htmlNormalized, usedHtml: true }
  return { text: plainNormalized, usedHtml: false }
}

export function finalizePastedMarkdown(text: string) {
  const protectedCode = protectMarkdownCode(String(text ?? ''))
  const cleaned = collapseLooseListMarkdown(
    unwrapHardWrappedMarkdown(
      convertTaskListEmoji(
        wrapTikzAsCode(
          stripInvisibleMarkdownNoise(protectedCode.text),
        ),
      ),
    ),
  )
    .replace(/^(\s*[-+*])\s{2,}/gm, '$1 ')
  return promoteMermaidFences(protectedCode.restore(normalizeMathDelimiters(cleaned)))
}

/** 正文排版修复不触碰代码字节；保留围栏，让既有换行和公式识别继续认识代码边界。 */
export function protectMarkdownCode(text: string) {
  let prefix = '\uE000clipboard-code-'
  while (text.includes(prefix)) prefix += '-'
  const parts: string[] = []
  const protect = (value: string) => `${prefix}${parts.push(value) - 1}\uE001`
  const lines = text.split('\n')
  const output: string[] = []
  const prose: string[] = []
  let inlineMarker = 0
  const indentedPrefix = (line: string) => {
    // 记录最深的有效缩进，保留原先贪婪引用匹配失败后回退到前一层的行为。
    let offset = 0
    let end = 0
    for (;;) {
      const rest = line.slice(offset)
      const indent = (offset ? /^[ \t]?(?: {4}|\t)/ : /^(?: {4}|\t)/).exec(rest)
      if (indent) end = offset + indent[0].length
      const quote = (offset ? /^[ \t]{0,4}>/ : /^[ \t]{0,3}>/).exec(rest)
      if (!quote) return end ? line.slice(0, end) : undefined
      offset += quote[0].length
    }
  }
  const blankLine = (line: string) => /^[ \t]*(?:>[ \t]*)*\r?$/.test(line)
  const fenceOpening = (line: string) => {
    // 逐个消费引用/列表容器，避免嵌套重复量词在没有围栏的行上指数回溯。
    const container = /[ \t]*(?:>[ \t]?|(?:[-+*]|\d+[.)])[ \t]+)/y
    let offset = 0
    while (container.exec(line)) offset = container.lastIndex
    const opening = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(line.slice(offset))
    if (opening) opening[1] = line.slice(0, offset) + opening[1]
    return opening
  }
  const flushProse = () => {
    if (!prose.length) return
    // Code spans can cross a soft line break; exact runs avoid pairing part of a longer delimiter.
    output.push(prose.join('\n').replace(/(?<!`)(`+)(?!`)([\s\S]*?)\1(?!`)/g, (match, marker: string, content: string, offset: number, source: string) => {
      let escaped = 0
      while (source[offset - escaped - 1] === '\\') escaped += 1
      return escaped % 2 ? match : `${marker}${protect(content)}${marker}`
    }))
    prose.length = 0
    inlineMarker = 0
  }
  for (let index = 0; index < lines.length; index += 1) {
    // Retain quote/list containers as written; their fenced bodies must stay opaque to prose repair.
    const opening = fenceOpening(lines[index])
    if (opening && !(opening[2][0] === '`' && opening[3].includes('`'))) {
      flushProse()
      const marker = opening[2]
      const quoteDepth = (opening[1].match(/>/g) ?? []).length
      const closing = new RegExp(`^[ \\t]*${marker[0]}{${marker.length},}[ \\t]*\\r?$`)
      const closesFence = (line: string) => {
        // 结束围栏同样逐层读取，固定层数的重复引用正则也会因空白分配产生回溯。
        const quote = /[ \t]*>[ \t]?/y
        let offset = 0
        for (let depth = 0; depth < quoteDepth; depth += 1) {
          if (!quote.exec(line)) return false
          offset = quote.lastIndex
        }
        return closing.test(line.slice(offset))
      }
      let end = index + 1
      while (end < lines.length && !closesFence(lines[end])) end += 1
      output.push(lines[index])
      if (end > index + 1) output.push(protect(lines.slice(index + 1, end).join('\n')))
      if (end < lines.length) output.push(lines[end])
      index = end
      continue
    }
    const indentation = indentedPrefix(lines[index])
    // An indented continuation of a paragraph may belong to a multiline code span.
    if (indentation && !inlineMarker) {
      flushProse()
      let end = index + 1
      while (end < lines.length && (indentedPrefix(lines[end]) || blankLine(lines[end]))) end += 1
      output.push(`${indentation}${protect(lines.slice(index, end).join('\n').slice(indentation.length))}`)
      index = end - 1
      continue
    }
    prose.push(lines[index])
    // Track only the delimiter while buffering prose, so indented soft breaks stay in the span.
    for (const run of lines[index].matchAll(/`+/g)) {
      if (inlineMarker) { if (run[0].length === inlineMarker) inlineMarker = 0; continue }
      let escaped = 0
      while (lines[index][run.index - escaped - 1] === '\\') escaped += 1
      if (!(escaped % 2)) inlineMarker = run[0].length
    }
  }
  flushProse()
  return {
    text: output.join('\n'),
    restore: (value: string) => value.replace(new RegExp(`${prefix}(\\d+)\uE001`, 'g'), (_match, index: string) => parts[Number(index)]),
  }
}

export function collapseLooseListMarkdown(text: string) {
  return String(text ?? '')
    .replace(/^(\s*(?:[-*+]|\d+[.)])\s+\S[^\n]*)\n\n+(?=\s*(?:[-*+]|\d+[.)])\s+)/gm, '$1\n')
    .replace(/\n{3,}/g, '\n\n')
}

function convertTaskListEmoji(text: string) {
  return text
    .replace(/^(\s*[-*+]\s+)(?:✅|☑️|✔|☒)\s+/gm, '$1[x] ')
    .replace(/^(\s*[-*+]\s+)(?:☐|⬜|□)\s+/gm, '$1[ ] ')
}

function wrapTikzAsCode(text: string) {
  return text.replace(/\\begin\{tikzpicture\}([\s\S]*?)\\end\{tikzpicture\}/g, (_match, body: string) => (
    `\n\n\`\`\`tikz\n\\begin{tikzpicture}${body}\\end{tikzpicture}\n\`\`\`\n\n`
  ))
}

function promoteMermaidFences(text: string) {
  return text.replace(/(^|\n)(```|~~~)([^\n]*)\n([\s\S]*?)\n\2/g, (match, prefix: string, fence: string, info: string, body: string) => {
    if (/\b(?:mermaid|mmd)\b/i.test(info) || !isStandaloneMermaidSource(body)) return match
    return `${prefix}${fence}mermaid\n${body}\n${fence}`
  })
}
