import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { chooseConvertedClipboardText, finalizePastedMarkdown, looksLikeAuthoredMarkdown } from './clipboardTextNormalize'
import { yieldToMainThread } from './modules/appRuntime'
import { isStandaloneMermaidSource } from './markdownUtils'
import { unicodeMathToTex } from './unicodeMath'
import { safeMarkdownUrl } from './markdownSecurity'

export type RichClipboardResult = {
  text: string
  usedHtml: boolean
  structured: boolean
  mathCount: number
  htmlTooLarge?: boolean
}

type ClipboardTextSource = Pick<DataTransfer, 'getData'>

const STRUCTURED_HTML_PATTERN = /<(?:article|aside|blockquote|br|details|div|figure|figcaption|h[1-6]|hr|img|li|math|mjx-container|ol|p|pre|section|summary|table|ul)\b/i
const MATH_CLASS_PATTERN = /\b(?:katex(?:-display|-mathml|-html)?|MathJax(?:_Display|_SVG|_CHTML)?|mathjax|mjx-container|math-inline|math-display)\b/i
const MATH_ROOT_SELECTOR = '.katex, .katex-display, .MathJax, .MathJax_Display, .mathjax, mjx-container, .math-inline, .math-display, math'
const CALLOUT_PATTERN = /\b(?:note|warning|tip|caution|important|info|callout|alert|admonition)\b/i
const KNOWN_CODE_LANGUAGES = /(?:language-|lang-|highlight-source-|highlight-)([A-Za-z0-9_+-]+)/i
const DEFAULT_MAX_RICH_HTML_BYTES = 8 * 1024 * 1024
export const MAX_RICH_HTML_BYTES = Math.max(
  64 * 1024,
  Number(import.meta.env.VITE_RICH_PASTE_MAX_HTML_BYTES) || DEFAULT_MAX_RICH_HTML_BYTES,
)

export function clipboardTextExceedsBudget(value: string, maxBytes = MAX_RICH_HTML_BYTES) {
  const limit = Math.max(0, maxBytes)
  if (!value || !limit) return false
  // 长度已超过字节上限时 UTF-8 必然超限，避免先为超大字符串分配 Blob。
  if (value.length > limit) return true
  return new Blob([value]).size > limit
}

function oversizedPlaintextResult(): RichClipboardResult {
  return {
    text: '',
    usedHtml: false,
    structured: false,
    mathCount: 0,
    htmlTooLarge: true,
  }
}

const HTML_YIELD_CHARS = 32 * 1024

export function truncateUtf8ToBytes(value: string, maxBytes: number) {
  const limit = Number.isFinite(maxBytes) ? Math.max(0, Math.trunc(maxBytes)) : 0
  if (!value || !limit) return ''
  const buffer = new Uint8Array(limit)
  const { read } = new TextEncoder().encodeInto(value, buffer)
  return value.slice(0, read)
}

export async function htmlToMarkdownAsync(html: string) {
  if (String(html ?? '').length >= HTML_YIELD_CHARS) await yieldToMainThread()
  const converted = htmlToMarkdown(html)
  if (String(html ?? '').length >= HTML_YIELD_CHARS) await yieldToMainThread()
  return converted
}

export async function richClipboardResultAsync(
  clipboardData: ClipboardTextSource | null | undefined,
  maxHtmlBytes = MAX_RICH_HTML_BYTES,
): Promise<RichClipboardResult> {
  const plainText = clipboardData?.getData('text/plain') ?? ''
  const html = clipboardData?.getData('text/html') ?? ''
  // 纯文本按 8MiB 量级拦截，不跟测试里刻意压低的 HTML 上限绑死。
  if (clipboardTextExceedsBudget(plainText)) return oversizedPlaintextResult()
  if (!html.trim()) {
    const text = finalizePastedMarkdown(plainText)
    return {
      text,
      usedHtml: false,
      structured: looksLikeAuthoredMarkdown(text) || text.includes('\n'),
      mathCount: countMathSpans(text),
    }
  }
  if (clipboardTextExceedsBudget(html, maxHtmlBytes)) {
    // 完整纯文本已经通过预算检查，优先降级保全内容，不用截断 HTML 替换它。
    const plainFallback = finalizePastedMarkdown(plainText)
    if (plainFallback.trim()) return { text: plainFallback, usedHtml: false, structured: looksLikeAuthoredMarkdown(plainFallback) || plainFallback.includes('\n'), mathCount: countMathSpans(plainFallback), htmlTooLarge: true }
    if (maxHtmlBytes >= 64 * 1024) {
      try {
        const conversion = await htmlToMarkdownAsync(truncateUtf8ToBytes(html, maxHtmlBytes))
        if (conversion.text.trim()) {
          const chosen = chooseConvertedClipboardText(conversion.text, plainText, conversion.mathCount, { htmlAlreadyFinalized: true })
          return {
            text: `${chosen.text}\n\n> 原文过长，已截取前半部分转换。`,
            usedHtml: chosen.usedHtml,
            structured: true,
            mathCount: conversion.mathCount,
            htmlTooLarge: true,
          }
        }
      } catch {
        // 截取转换失败时仍走纯文本，避免粘贴直接丢失。
      }
    }
    const text = finalizePastedMarkdown(plainText)
    return { text, usedHtml: false, structured: looksLikeAuthoredMarkdown(text), mathCount: countMathSpans(text), htmlTooLarge: true }
  }

  try {
    const conversion = await htmlToMarkdownAsync(html)
    if (!conversion.text.trim() && !plainText.trim()) {
      return { text: '', usedHtml: false, structured: false, mathCount: 0 }
    }
    const chosen = chooseConvertedClipboardText(conversion.text, plainText, conversion.mathCount, { htmlAlreadyFinalized: true })
    return {
      text: chosen.text,
      usedHtml: chosen.usedHtml,
      structured: conversion.structured || chosen.text.includes('\n') || looksLikeAuthoredMarkdown(chosen.text),
      mathCount: chosen.usedHtml ? conversion.mathCount : countMathSpans(chosen.text),
    }
  } catch {
    const text = finalizePastedMarkdown(plainText)
    return { text, usedHtml: false, structured: looksLikeAuthoredMarkdown(text), mathCount: countMathSpans(text) }
  }
}

export function richClipboardResult(
  clipboardData: ClipboardTextSource | null | undefined,
  maxHtmlBytes = MAX_RICH_HTML_BYTES,
): RichClipboardResult {
  const plainText = clipboardData?.getData('text/plain') ?? ''
  const html = clipboardData?.getData('text/html') ?? ''
  // 纯文本按 8MiB 量级拦截，不跟测试里刻意压低的 HTML 上限绑死。
  if (clipboardTextExceedsBudget(plainText)) return oversizedPlaintextResult()
  if (!html.trim()) {
    const text = finalizePastedMarkdown(plainText)
    return {
      text,
      usedHtml: false,
      structured: looksLikeAuthoredMarkdown(text) || text.includes('\n'),
      mathCount: countMathSpans(text),
    }
  }
  if (clipboardTextExceedsBudget(html, maxHtmlBytes)) {
    // 完整纯文本已经通过预算检查，优先降级保全内容，不用截断 HTML 替换它。
    const plainFallback = finalizePastedMarkdown(plainText)
    if (plainFallback.trim()) return { text: plainFallback, usedHtml: false, structured: looksLikeAuthoredMarkdown(plainFallback) || plainFallback.includes('\n'), mathCount: countMathSpans(plainFallback), htmlTooLarge: true }
    // 过小的上限（测试/极端配置）截取后 DOM 会“补全”残缺标签，反而丢掉更干净的纯文本。
    if (maxHtmlBytes >= 64 * 1024) {
      try {
        const conversion = htmlToMarkdown(truncateUtf8ToBytes(html, maxHtmlBytes))
        if (conversion.text.trim()) {
          const chosen = chooseConvertedClipboardText(conversion.text, plainText, conversion.mathCount, { htmlAlreadyFinalized: true })
          return {
            text: `${chosen.text}\n\n> 原文过长，已截取前半部分转换。`,
            usedHtml: chosen.usedHtml,
            structured: true,
            mathCount: conversion.mathCount,
            htmlTooLarge: true,
          }
        }
      } catch {
        // 截取转换失败时仍走纯文本，避免粘贴直接丢失。
      }
    }
    const text = finalizePastedMarkdown(plainText)
    return { text, usedHtml: false, structured: looksLikeAuthoredMarkdown(text), mathCount: countMathSpans(text), htmlTooLarge: true }
  }

  try {
    const conversion = htmlToMarkdown(html)
    if (!conversion.text.trim() && !plainText.trim()) {
      return { text: '', usedHtml: false, structured: false, mathCount: 0 }
    }
    const chosen = chooseConvertedClipboardText(conversion.text, plainText, conversion.mathCount, { htmlAlreadyFinalized: true })
    return {
      text: chosen.text,
      usedHtml: chosen.usedHtml,
      structured: conversion.structured || chosen.text.includes('\n') || looksLikeAuthoredMarkdown(chosen.text),
      mathCount: chosen.usedHtml ? conversion.mathCount : countMathSpans(chosen.text),
    }
  } catch {
    // 富文本解析失败时保留浏览器提供的纯文本，粘贴操作不能因此丢失内容。
    const text = finalizePastedMarkdown(plainText)
    return { text, usedHtml: false, structured: looksLikeAuthoredMarkdown(text), mathCount: countMathSpans(text) }
  }
}

export function htmlToMarkdown(html: string): Omit<RichClipboardResult, 'usedHtml'> {
  let mathCount = 0
  const service = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
  })
  service.use(gfm)
  service.addRule('contiguous-bold', {
    filter: ['strong', 'b'],
    replacement: (content, node) => {
      if (!content || node.parentElement?.closest('strong, b')) return content
      const bold = (sibling: Node | null) => Boolean(sibling && ['STRONG', 'B'].includes(sibling.nodeName) && sibling.textContent?.trim())
      return `${bold(node.previousSibling) ? '' : '**'}${content}${bold(node.nextSibling) ? '' : '**'}`
    },
  })
  service.addRule('non-body-elements', { filter: ['script', 'style', 'iframe', 'object', 'embed', 'noscript'], replacement: () => '' })
  const tableCells = new WeakMap<HTMLElement, string>()
  const preservedTableMath = new Set<string>()
  const preservedTables: string[] = []
  let tableMarker = ''
  service.addRule('paragraph-task-checkbox', {
    filter: (node) => node.nodeName === 'INPUT' && node.getAttribute('type') === 'checkbox' && Boolean(node.closest('li')),
    replacement: (_content, node) => `${(node as HTMLInputElement).checked ? '[x]' : '[ ]'} `,
  })
  service.addRule('table-cell-content', {
    filter: ['th', 'td'],
    replacement: (content, node) => { tableCells.set(node, content.trim().replace(/ *\n/g, '<br>').replace(/\|/g, '\\|')); return content },
  })
  service.addRule('chatgpt-math', {
    filter: (node) => Boolean(mathTexFromNode(node)),
    replacement: (_content, node) => {
      const tex = mathTexFromNode(node)
      if (!tex) return ''
      mathCount += 1
      return isDisplayMathNode(node) ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`
    },
  })
  service.addRule('language-code-block', {
    filter: (node) => node.nodeName === 'PRE' || isLineNumberedCodeTable(node),
    replacement: (_content, node) => fencedCodeBlock(node),
  })
  service.addRule('callout-blockquote', {
    filter: (node) => isCalloutNode(node),
    replacement: (content, node) => {
      const title = calloutTitle(node)
      const body = content.trim().replace(/\n/g, '\n> ')
      return `\n\n> **${title}**\n> ${body}\n\n`
    },
  })
  service.addRule('spanned-table', {
    filter: (node) => node.nodeName === 'TABLE' && !isLineNumberedCodeTable(node) && tableNeedsHtml(node),
    replacement: (_content, node) => {
      // 安全 HTML 已保留排版；正文规范化不能再折叠其中代码空行或移除字面 Unicode。
      if (!tableMarker) {
        tableMarker = '\uE000clipboard-table-'
        const source = typeof prepared === 'string' ? prepared : prepared.outerHTML
        while (source.includes(tableMarker)) tableMarker += '-'
      }
      return `\n\n${tableMarker}${preservedTables.push(safeTableHtml(node, preservedTableMath)) - 1}\uE001\n\n`
    },
  })
  service.addRule('markdown-table', {
    filter: (node) => node.nodeName === 'TABLE' && !isLineNumberedCodeTable(node) && !tableNeedsHtml(node),
    replacement: (_content, node) => tableToMarkdown(node, tableCells),
  })
  // Turndown 原生列表规则已保留 start 与嵌套缩进，不能逐行转成 HTML 破坏行内格式。
  service.addRule('definition-list', {
    filter: ['dl'],
    replacement: (_content, node) => definitionListMarkdown(node),
  })
  service.addRule('footnote-reference', {
    filter: (node) => isFootnoteReference(node),
    replacement: (_content, node) => `[^${footnoteLabel(node)}]`,
  })
  service.addRule('tight-list-paragraph', {
    // 单段列表保持紧凑；同一列表项的复段必须保留段落边界，不能直接拼接文字。
    filter: (node) => node.nodeName === 'P' && node.parentElement?.nodeName === 'LI'
      && Array.from(node.parentElement.children).filter((child) => child.nodeName === 'P').length === 1,
    replacement: (content) => content,
  })
  service.addRule('bold-outline-heading', {
    filter: (node) => isBoldOutlineParagraph(node),
    replacement: (_content, node) => `\n\n## ${node.textContent?.trim() ?? ''}\n\n`,
  })
  service.addRule('passthrough-div', {
    filter: (node) => node.nodeName === 'DIV' && !isCalloutNode(node) && !isLineNumberedCodeTable(node),
    replacement: (content) => content.trim() ? `\n\n${content}\n\n` : '',
  })
  service.addRule('semantic-inline-html', {
    filter: ['mark', 'sub', 'sup', 'u'],
    replacement: (content, node) => {
      const tag = node.nodeName.toLowerCase()
      return `<${tag}>${content}</${tag}>`
    },
  })
  service.addRule('gfm-strikethrough', {
    filter: (node) => node.nodeName === 'DEL' || node.nodeName === 'S' || node.nodeName === 'STRIKE',
    replacement: (content) => content ? `~~${content}~~` : '',
  })

  const prepared = prepareClipboardHtml(html)
  const converted = service.turndown(prepared)
  const recovered = recoverMissingHtmlMath(prepared, converted, preservedTableMath)
  mathCount += recovered.added
  const normalized = finalizePastedMarkdown(recovered.text)
  const text = preservedTables.length ? normalized.replace(new RegExp(`${tableMarker}(\\d+)\uE001`, 'g'), (_match, index: string) => preservedTables[Number(index)]) : normalized
  return {
    text,
    structured: STRUCTURED_HTML_PATTERN.test(html) || MATH_CLASS_PATTERN.test(html),
    mathCount,
  }
}

function recoverMissingHtmlMath(html: string | HTMLElement, markdown: string, preserved = new Set<string>()) {
  const found = typeof html === 'string'
    ? [...html.replace(/<(pre|code|script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '').matchAll(/data-(?:tex|latex|formula)\s*=\s*(["'])([\s\S]*?)\1/gi)]
      .map((match) => decodeHtmlAttribute(match[2] ?? ''))
    : Array.from(html.querySelectorAll<HTMLElement>('[data-tex], [data-latex], [data-formula]'))
      .filter((node) => !node.closest('pre, code')).map(mathAttributeTex)
  for (let index = found.length - 1; index >= 0; index -= 1) {
    found[index] = found[index].replaceAll(String.fromCharCode(12), '\\f').trim()
    if (!found[index]) found.splice(index, 1)
  }
  if (!found.length) return { text: markdown, added: 0 }
  const existing = extractMarkdownMathBodies(markdown)
  const missing: string[] = []
  for (const tex of found) {
    if (existing.has(tex) || preserved.has(tex)) continue
    existing.add(tex)
    missing.push(tex)
  }
  if (!missing.length) return { text: markdown, added: 0 }
  return {
    text: `${markdown}\n\n${missing.map((tex) => `$$\n${tex}\n$$`).join('\n\n')}\n\n`,
    added: missing.length,
  }
}

function extractMarkdownMathBodies(markdown: string) {
  const bodies = new Set<string>()
  for (const match of markdown.matchAll(/\$\$([\s\S]+?)\$\$/g)) {
    const body = match[1].trim()
    if (body) bodies.add(body)
  }
  for (const match of markdown.matchAll(/(?<!\$)\$(?!\$)([^$\n]+)\$(?!\$)/g)) {
    const body = match[1].trim()
    if (body) bodies.add(body)
  }
  return bodies
}

function prepareClipboardHtml(html: string) {
  const source = rewriteMathjaxContainers(html)
  if (typeof DOMParser === 'undefined') return source
  const document = new DOMParser().parseFromString(source, 'text/html')
  const fragment = retainClipboardFragment(document)
  normalizeMathContainers(document, fragment)
  Array.from(document.querySelectorAll('script, style, iframe, object, embed, noscript')).forEach((node) => node.remove())
  normalizeBoldNodes(document)
  promoteTableHeaders(document)
  stripDuplicateMathLayers(document)
  stripCodeLineNumbers(document)
  return document.body
}

/** 只信任 DOM 中唯一且顺序正确的片段标记，属性或脚本中的同名字串不是边界。 */
function retainClipboardFragment(document: Document) {
  const walker = document.createTreeWalker(document.body, 128)
  const markers: Comment[] = []
  while (walker.nextNode()) if (/^(?:Start|End)Fragment$/i.test(walker.currentNode.nodeValue?.trim() ?? '')) markers.push(walker.currentNode as Comment)
  if (markers.length !== 2 || !/^StartFragment$/i.test(markers[0].data.trim()) || !/^EndFragment$/i.test(markers[1].data.trim())) return false
  const trim = (marker: Comment, side: 'previousSibling' | 'nextSibling') => {
    for (let current: Node | null = marker; current && current !== document.body; current = current.parentNode) {
      while (current[side]) current.parentNode?.removeChild(current[side])
    }
    marker.remove()
  }
  trim(markers[0], 'previousSibling'); trim(markers[1], 'nextSibling')
  return true
}

/** 去掉重复加粗层级，避免改动用户字面星号、代码或段落标题判断。 */
function normalizeBoldNodes(document: Document) {
  Array.from(document.querySelectorAll('strong, b')).forEach((node) => {
    if (node.parentElement?.closest('strong, b')) { while (node.firstChild) node.parentNode?.insertBefore(node.firstChild, node); node.remove(); return }
  })
}

function rewriteMathjaxContainers(html: string) {
  return String(html ?? '').replace(/<mjx-container\b([^>]*)>([\s\S]*?)<\/mjx-container>/gi, (match, attrs: string) => {
    const tex = /data-(?:tex|latex|formula)\s*=\s*(["'])([\s\S]*?)\1/i.exec(attrs)?.[2]
    if (!tex?.trim()) return match
    const display = /display\s*=\s*(["']?)(?:true|block)\1/i.test(attrs)
    return `<span class="${display ? 'katex-display' : 'katex'}" data-tex="${escapeHtml(decodeHtmlAttribute(tex)).replace(/"/g, '&quot;').replace(/\\/g, '&#92;')}"></span>`
  })
}

function decodeHtmlAttribute(value: string) {
  return value
    .replace(/&#(?:x([\da-f]+)|(\d+));/gi, (entity, hex: string | undefined, decimal: string | undefined) => {
      const codePoint = Number.parseInt(hex ?? decimal ?? '', hex ? 16 : 10)
      return codePoint > 0 && codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff) ? String.fromCodePoint(codePoint) : entity
    })
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function normalizeMathContainers(document: Document, fragment = false) {
  const root = fragment ? document.body : document
  let headMath: HTMLElement | null = null
  Array.from(root.querySelectorAll(`${MATH_ROOT_SELECTOR}, script[type]`)).forEach((node) => {
    const element = node as HTMLElement
    if (element.closest('pre, code')) return
    const script = element.nodeName === 'SCRIPT'
    const scriptType = element.getAttribute('type') ?? ''
    if (script && !/^math\/tex(?:\s*;|$)/i.test(scriptType)) return
    const tex = script ? element.textContent?.trim() ?? '' : mathAttributeTex(element) || mathAnnotationFrom(element)
    if (!tex) return
    const span = document.createElement('span')
    // 归一化前读取块级语义，保留 KaTeX 外层及 MathJax display 容器。
    span.className = isDisplayMathNode(element) ? 'katex-display' : 'katex'
    span.setAttribute('data-tex', tex)
    span.textContent = tex
    if (element.parentElement?.nodeName === 'HEAD') { document.body.insertBefore(span, headMath ? headMath.nextSibling : document.body.firstChild); headMath = span; element.remove() }
    else element.replaceWith(span)
  })
}

function tableToMarkdown(node: HTMLElement, cells: WeakMap<HTMLElement, string>) {
  const rows = Array.from(node.querySelectorAll('tr')).map((row) => (
    Array.from(row.children).map((cell) => cells.get(cell as HTMLElement) ?? (cell.textContent ?? '').trim().replace(/\|/g, '\\|'))
  ))
  if (!rows.length) return ''
  const width = Math.max(...rows.map((row) => row.length))
  const padded = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ''))
  const headerCells = Array.from(node.querySelector('tr')?.children ?? [])
  const aligns = padded[0]?.map((_, index) => {
    const cell = headerCells[index] as HTMLElement | undefined
    const align = `${cell?.getAttribute('align') ?? ''} ${cell?.style.textAlign ?? ''}`
    if (/center/i.test(align)) return ':---:'
    if (/right/i.test(align)) return '---:'
    if (/left/i.test(align)) return ':---'
    return '---'
  }) ?? []
  const lines = [
    `| ${padded[0]?.join(' | ') ?? ''} |`,
    `| ${aligns.join(' | ')} |`,
    ...padded.slice(1).map((row) => `| ${row.join(' | ')} |`),
  ]
  return `\n\n${lines.join('\n')}\n\n`
}

function promoteTableHeaders(document: Document) {
  Array.from(document.querySelectorAll('table')).forEach((table) => {
    // 合并格保留原始表结构；猜测表头会丢掉首行跨度并错误降级成 Markdown 表格。
    if (table.querySelector('th,[colspan],[rowspan]') || isLineNumberedCodeTable(table)) return
    const firstRow = table.querySelector('tr')
    if (!firstRow) return
    Array.from(firstRow.querySelectorAll('td')).forEach((cell) => {
      const header = document.createElement('th')
      header.innerHTML = cell.innerHTML
      const align = cell.getAttribute('align') || cell.style.textAlign
      if (align) header.setAttribute('align', align)
      cell.replaceWith(header)
    })
  })
}

function stripDuplicateMathLayers(document: Document) {
  Array.from(document.querySelectorAll(MATH_ROOT_SELECTOR)).forEach((root) => {
    if (root.closest('pre, code')) return
    if (!mathAnnotationFrom(root as HTMLElement)) return
    Array.from(root.querySelectorAll('.katex-html, .MathJax_SVG, .MathJax_CHTML')).forEach((layer) => layer.remove())
  })
}

function stripCodeLineNumbers(document: Document) {
  Array.from(document.querySelectorAll('.line-number, .linenumber, [class*="line-number"]')).forEach((node) => {
    // 行号属性也可能挂在整条代码上，只删除 PRE 内明确的纯数字行号节点。
    if (node.closest('pre') && /^\d+$/.test(node.textContent?.trim() ?? '')) node.remove()
  })
}

function mathTexFromNode(node: HTMLElement) {
  if (node.closest('pre, code')) return ''
  if (node.nodeName === 'SCRIPT' && /^math\/tex/i.test(node.getAttribute('type') ?? '')) {
    return node.textContent?.trim() ?? ''
  }
  const className = elementClassName(node)
  const mathRoot = node.closest(MATH_ROOT_SELECTOR)
  const ancestorRoot = node.parentElement?.closest(MATH_ROOT_SELECTOR) as HTMLElement | null
  if (ancestorRoot && (mathAnnotationFrom(ancestorRoot) || mathAttributeTex(ancestorRoot))) return ''
  const isSelfRoot = mathRoot === node || MATH_CLASS_PATTERN.test(className) ||
    node.localName === 'math' ||
    node.nodeName === 'MJX-CONTAINER' ||
    node.hasAttribute('data-latex') ||
    node.hasAttribute('data-tex') ||
    node.hasAttribute('data-formula')
  if (!isSelfRoot && node.localName !== 'math' && node.nodeName !== 'MJX-CONTAINER') return ''
  return mathAnnotationFrom(node) ||
    mathAttributeTex(node) ||
    isolatedVisualMathFallback(node)
}

function mathAnnotationFrom(node: HTMLElement) {
  const annotation = node.querySelector('annotation[encoding="application/x-tex"], annotation[encoding="application/x-latex"]')
  return annotation?.textContent?.trim() || ''
}

function mathAttributeTex(node: HTMLElement) {
  return node.getAttribute('data-latex')?.trim() ||
    node.getAttribute('data-tex')?.trim() ||
    node.getAttribute('data-formula')?.trim() ||
    ''
}

function isolatedVisualMathFallback(node: HTMLElement) {
  const visual = (node.getAttribute('aria-label') || node.textContent || '').trim()
  if (!visual) return ''
  if (/[\\^_{}]/.test(visual) && /\\[A-Za-z]/.test(visual)) return visual
  const tex = unicodeMathToTex(visual).replace(/\s+/g, ' ').trim()
  return tex && tex !== visual.replace(/\s+/g, ' ').trim() ? tex : (looksLikeTex(visual) ? visual : tex || visual)
}

function looksLikeTex(value: string) {
  return /\\[A-Za-z]+|[=^_{}]/.test(value)
}

function isDisplayMathNode(node: HTMLElement) {
  const className = elementClassName(node)
  const scriptType = node.getAttribute('type') ?? ''
  return /\bkatex-display\b|math-display|MathJax_Display/i.test(className) ||
    node.getAttribute('display') === 'block' ||
    node.getAttribute('display') === 'true' ||
    /mode\s*=\s*display/i.test(scriptType) ||
    Boolean(node.closest('.katex-display, .math-display, .MathJax_Display'))
}

function fencedCodeBlock(node: HTMLElement) {
  const source = codeBlockSource(node)
  const language = codeBlockLanguage(node, source)
  const longestFence = Math.max(2, ...Array.from(source.matchAll(/`+/g), (match) => match[0].length))
  const fence = '`'.repeat(longestFence + 1)
  return `\n\n${fence}${language}\n${source}\n${fence}\n\n`
}

function codeBlockSource(node: HTMLElement) {
  if (isLineNumberedCodeTable(node)) {
    return Array.from(node.querySelectorAll('tr')).map((row) => {
      const cells = Array.from(row.children)
      const codeCells = cells.length > 1 ? cells.slice(1) : cells
      return codeCells.map((cell) => codeNodeText(cell as HTMLElement)).join('')
    }).join('\n').replace(/\n$/, '')
  }
  const codeNode = node.querySelector('code')
  return codeNodeText(codeNode ?? node).replace(/\n$/, '')
}

function codeNodeText(node: HTMLElement) {
  // 高亮器常把代码每行包在 DIV/P 中；块边界与 BR 都是换行，不能直接 textContent 拼接。
  const read = (entry: Node): string => {
    if (entry.nodeName === 'BR') return '\n'
    let text = ''
    let previousBlock = false
    for (const child of entry.childNodes) {
      const block = child.nodeName === 'DIV' || child.nodeName === 'P'
      const value = child.nodeType === 3 ? child.textContent ?? '' : read(child)
      if ((block || previousBlock) && text && !text.endsWith('\n') && !(child.nodeType === 3 && value.startsWith('\n'))) text += '\n'
      text += block && !value ? '\n' : value
      previousBlock = block
    }
    return text
  }
  return read(node)
}

function codeBlockLanguage(node: HTMLElement, source: string) {
  const codeNode = node.querySelector('code')
  const languageSource = [
    codeNode?.getAttribute('data-language'),
    codeNode?.getAttribute('data-lang'),
    node.getAttribute('data-language'),
    node.getAttribute('data-lang'),
    codeNode?.getAttribute('class'),
    node.getAttribute('class'),
  ].filter(Boolean).join(' ')
  const matched = KNOWN_CODE_LANGUAGES.exec(languageSource)?.[1] ?? ''
  if (matched) return matched
  return isStandaloneMermaidSource(source) ? 'mermaid' : ''
}

function isLineNumberedCodeTable(node: HTMLElement) {
  if (node.nodeName !== 'TABLE') return false
  // 普通数据表也常以 1/2 开头；只有代码容器或明确的行号列才允许去掉第一列。
  const marked = /(?:^|[\s_-])(?:highlight|code|source)(?:[\s_-]|$)/i.test(elementClassName(node))
    || Boolean(node.querySelector('.line-number, .linenumber, [class*="line-number"], [data-line-number], pre'))
  if (!marked) return false
  const rows = Array.from(node.querySelectorAll('tr'))
  if (rows.length < 2) return false
  const first = (rows[0].children[0]?.textContent ?? '').trim()
  const start = Number(first)
  return /^\d+$/.test(first) && Number.isSafeInteger(start) && rows.every((row, index) => row.children.length > 1
    && (row.children[0]?.textContent ?? '').trim() === String(start + index))
}

function isCalloutNode(node: HTMLElement) {
  const className = elementClassName(node)
  const type = node.getAttribute('data-type') ?? node.getAttribute('data-callout') ?? ''
  return CALLOUT_PATTERN.test(className) || CALLOUT_PATTERN.test(type)
}

function calloutTitle(node: HTMLElement) {
  const className = `${elementClassName(node)} ${node.getAttribute('data-type') ?? ''} ${node.getAttribute('data-callout') ?? ''}`
  const matched = /\b(note|warning|tip|caution|important|info|callout|alert|admonition)\b/i.exec(className)?.[1]
  if (!matched) return '说明'
  const labels: Record<string, string> = {
    note: '注意',
    warning: '警告',
    tip: '提示',
    caution: '小心',
    important: '重要',
    info: '说明',
    callout: '说明',
    alert: '提示',
    admonition: '说明',
  }
  return labels[matched.toLowerCase()] ?? '说明'
}

function definitionListMarkdown(node: HTMLElement) {
  const lines: string[] = []
  Array.from(node.children).forEach((child) => {
    const text = (child.textContent ?? '').trim()
    if (!text) return
    if (child.nodeName === 'DT') lines.push(`**${text}**`)
    if (child.nodeName === 'DD') lines.push(`: ${text}`)
  })
  return lines.length ? `\n\n${lines.join('\n')}\n\n` : ''
}

function isFootnoteReference(node: HTMLElement) {
  if (node.nodeName !== 'A' && node.nodeName !== 'SUP') return false
  const href = node.getAttribute('href') ?? ''
  const id = node.getAttribute('id') ?? ''
  return /(?:#fn|footnote|user-content-fn)/i.test(`${href} ${id} ${elementClassName(node)}`)
}

function footnoteLabel(node: HTMLElement) {
  const href = node.getAttribute('href') ?? ''
  const matched = /([\w-]+)\s*$/.exec(href.replace(/^#/, ''))
  return (matched?.[1] ?? node.textContent ?? '1').replace(/^fn-?/, '') || '1'
}

function isBoldOutlineParagraph(node: HTMLElement) {
  if (node.nodeName !== 'P') return false
  const text = node.textContent?.trim() ?? ''
  if (text.length < 2 || text.length > 48) return false
  const strong = node.querySelector('strong, b')
  if (!strong || strong.textContent?.trim() !== text) return false
  return /^(?:[一二三四五六七八九十百千]+、|（[一二三四五六七八九十]+）|第[一二三四五六七八九十百千\d]+[章节部分讲]|[A-Z][\w\s]{1,32})$/.test(text)
}

function tableNeedsHtml(node: HTMLElement) {
  // GFM 单元格只支持行内内容；嵌套表格、复段、列表与代码块沿用安全 HTML 保留结构。
  return Boolean(node.querySelector('[colspan],[rowspan], ul, ol, pre, blockquote, dl, table, td > p ~ p, th > p ~ p'))
}

function safeTableHtml(node: HTMLElement, preservedMath: Set<string>) {
  const clone = node.cloneNode(true) as HTMLElement
  // 重新保存时只保留代码文字；高亮 span 不是源码，不能让渲染器只读到顶层换行。
  Array.from(clone.querySelectorAll('pre code')).forEach((code) => { code.textContent = code.textContent ?? '' })
  // 原始 HTML 表格不经过 Markdown 数学解析；使用既有 code/math 渲染入口保留公式位置。
  for (const element of Array.from(clone.querySelectorAll<HTMLElement>('*'))) {
    const tex = mathTexFromNode(element)
    if (!tex || !clone.contains(element)) continue
    const code = clone.ownerDocument.createElement('code')
    code.className = 'language-math'
    code.textContent = tex
    if (isDisplayMathNode(element)) {
      const pre = clone.ownerDocument.createElement('pre')
      pre.appendChild(code)
      element.replaceWith(pre)
    } else element.replaceWith(code)
    preservedMath.add(tex)
  }
  Array.from(clone.querySelectorAll('script, style, iframe, object, embed')).forEach((entry) => entry.remove())
  const entries = [clone, ...clone.querySelectorAll('*')]
  entries.forEach((entry) => {
    Array.from(entry.attributes).forEach((attribute) => {
      const tagName = entry.tagName.toLowerCase()
      const name = attribute.name.toLowerCase()
      const uri = tagName === 'img' && name === 'src' || tagName === 'a' && name === 'href'
      if (uri) {
        const safe = safeMarkdownUrl(attribute.value, name, { tagName })
        if (safe) entry.setAttribute(name, safe)
        else entry.removeAttribute(name)
      } else if (!(tagName === 'code' && name === 'class' && /^language-[a-z0-9_+-]+$/i.test(attribute.value))
        && !(tagName === 'ol' && /^(?:start|type|reversed)$/.test(name))
        && !(tagName === 'li' && name === 'value')
        && !(tagName === 'input' && entry.getAttribute('type') === 'checkbox' && /^(?:type|checked|disabled)$/.test(name))
        && !/^(?:colspan|rowspan|align|scope)$/i.test(name) && !/^data-/i.test(name)
        && !(name === 'title' && ['a', 'img'].includes(tagName)) && !(name === 'alt' && tagName === 'img')) entry.removeAttribute(name)
    })
    if (entry.tagName.toLowerCase() === 'input' && entry.getAttribute('type') === 'checkbox') entry.setAttribute('disabled', '')
  })
  // CommonMark 遇空行会结束原始 HTML 块；实体换行保留 DOM 文本，又避免表内代码被拆块。
  return clone.outerHTML.replace(/\n/g, '&#10;')
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function elementClassName(node: HTMLElement) {
  return typeof node.className === 'string' ? node.className : ''
}

function countMathSpans(text: string) {
  return (text.match(/\$\$[\s\S]+?\$\$|(?<!\\)\$(?!\$)[^$\n]+\$/g) ?? []).length
}
