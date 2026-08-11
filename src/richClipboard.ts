import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'

export type RichClipboardResult = {
  text: string
  usedHtml: boolean
  structured: boolean
  mathCount: number
  htmlTooLarge?: boolean
}

type ClipboardTextSource = Pick<DataTransfer, 'getData'>

const STRUCTURED_HTML_PATTERN = /<(?:article|aside|blockquote|br|details|div|figure|figcaption|h[1-6]|hr|img|li|math|ol|p|pre|section|summary|table|ul)\b/i
const MATH_CLASS_PATTERN = /\b(?:katex(?:-display|-mathml)?|MathJax|mathjax)\b/i
const DEFAULT_MAX_RICH_HTML_BYTES = 8 * 1024 * 1024
export const MAX_RICH_HTML_BYTES = Math.max(
  64 * 1024,
  Number(import.meta.env.VITE_RICH_PASTE_MAX_HTML_BYTES) || DEFAULT_MAX_RICH_HTML_BYTES,
)

export function richClipboardResult(
  clipboardData: ClipboardTextSource | null | undefined,
  maxHtmlBytes = MAX_RICH_HTML_BYTES,
): RichClipboardResult {
  const plainText = clipboardData?.getData('text/plain') ?? ''
  const html = clipboardData?.getData('text/html') ?? ''
  if (!html.trim()) return { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
  if (new Blob([html]).size > Math.max(0, maxHtmlBytes)) {
    return { text: plainText, usedHtml: false, structured: false, mathCount: 0, htmlTooLarge: true }
  }

  try {
    const conversion = htmlToMarkdown(html)
    if (!conversion.text.trim()) return { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
    return {
      ...conversion,
      usedHtml: true,
      structured: conversion.structured || conversion.text.includes('\n'),
    }
  } catch {
    // 富文本解析失败时保留浏览器提供的纯文本，粘贴操作不能因此丢失内容。
    return { text: plainText, usedHtml: false, structured: false, mathCount: 0 }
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
    filter: (node) => node.nodeName === 'PRE',
    replacement: (_content, node) => fencedCodeBlock(node),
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

  const text = normalizeConvertedMarkdown(service.turndown(html))
  return {
    text,
    structured: STRUCTURED_HTML_PATTERN.test(html) || MATH_CLASS_PATTERN.test(html),
    mathCount,
  }
}

function mathTexFromNode(node: HTMLElement) {
  if (node.nodeName === 'SCRIPT' && /^math\/tex/i.test(node.getAttribute('type') ?? '')) {
    return node.textContent?.trim() ?? ''
  }
  const className = typeof node.className === 'string' ? node.className : ''
  const insideDisplayWrapper = Boolean(node.closest('.katex-display')) && !/\bkatex-display\b/i.test(className)
  const insideRenderedFormula = Boolean(node.closest('.katex, .MathJax, .mathjax')) &&
    !/\b(?:katex|MathJax|mathjax)\b/.test(className)
  if (insideDisplayWrapper || insideRenderedFormula) return ''
  const isMathContainer = node.nodeName === 'MATH' ||
    MATH_CLASS_PATTERN.test(className) ||
    node.hasAttribute('data-latex') ||
    node.hasAttribute('data-tex')
  if (!isMathContainer) return ''
  const annotation = node.querySelector('annotation[encoding="application/x-tex"], annotation[encoding="application/x-latex"]')
  return annotation?.textContent?.trim() ||
    node.getAttribute('data-latex')?.trim() ||
    node.getAttribute('data-tex')?.trim() ||
    ''
}

function isDisplayMathNode(node: HTMLElement) {
  const className = typeof node.className === 'string' ? node.className : ''
  const scriptType = node.getAttribute('type') ?? ''
  return /\bkatex-display\b/i.test(className) ||
    node.getAttribute('display') === 'block' ||
    /mode\s*=\s*display/i.test(scriptType) ||
    Boolean(node.closest('.katex-display'))
}

function fencedCodeBlock(node: HTMLElement) {
  const codeNode = node.querySelector('code')
  const source = (codeNode?.textContent ?? node.textContent ?? '').replace(/\n$/, '')
  const languageSource = [
    codeNode?.getAttribute('data-language'),
    node.getAttribute('data-language'),
    codeNode?.className,
    node.className,
  ].filter(Boolean).join(' ')
  const language = /(?:language-|lang-)([^\s]+)/i.exec(languageSource)?.[1] ?? ''
  const longestFence = Math.max(2, ...Array.from(source.matchAll(/`+/g), (match) => match[0].length))
  const fence = '`'.repeat(longestFence + 1)
  return `\n\n${fence}${language}\n${source}\n${fence}\n\n`
}

function normalizeConvertedMarkdown(value: string) {
  return value
    .replace(/^(\s*[-+*])\s{2,}/gm, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    // 只移除 Turndown 在文档边界生成的换行；NBSP、BOM、零宽字符和行尾空格都属于可复制正文。
    .replace(/^\n+|\n+$/g, '')
}
