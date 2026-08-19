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

// 复制时要剔除的纯交互元素：它们是界面的一部分，不是内容。
const RICH_COPY_EXCLUDED = [
  '.display-code-header',
  '.display-mermaid-header',
  '.display-mermaid-toolbar',
  '.display-body-clamp-toggle',
  '.display-card-menu-anchor',
  '.display-document-menu-anchor',
  '.display-markdown-media-error',
  '.result-expand-button',
].join(',')

/**
 * 把已渲染的正文取成可粘贴的 HTML。
 *
 * 直接取 innerHTML 就够用且保真：语义标签（标题、列表、表格、强调）会被 Word、Notion 这类目标正确识别，
 * Shiki 的高亮色本来就是内联 style，一并保留。只需要先摘掉工具栏、展开按钮这些界面元素。
 */
export function richHtmlFromElement(element: HTMLElement) {
  const clone = element.cloneNode(true) as HTMLElement
  clone.querySelectorAll(RICH_COPY_EXCLUDED).forEach((node) => node.remove())
  // 截断只是屏幕上的取舍，复制出去的应该是完整正文。
  clone.querySelectorAll<HTMLElement>('.display-body-clamp-content').forEach((node) => {
    node.style.maxHeight = ''
    node.style.overflow = ''
    node.style.maskImage = ''
  })
  return clone.innerHTML
}

/**
 * 同时写入 HTML 与纯文本两种剪贴板格式。
 *
 * 粘贴方向（HTML → Markdown）一直做得很完整，复制方向却只有 writeText，粘到 Word 或邮件里格式全丢。
 * 双写之后支持富文本的目标拿到排版、纯文本目标拿到原文，两边都不用将就；写富文本被拒时退回纯文本，
 * 复制这个动作本身不允许失败。返回值表示是否真的写出了富文本，便于调用方给出准确反馈。
 */
export async function writeRichClipboard(html: string, text: string) {
  const canWriteRich = typeof ClipboardItem === 'function' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  if (canWriteRich && html.trim()) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ])
      return true
    } catch {
      // 权限不足或格式被拒时继续走纯文本。
    }
  }
  await navigator.clipboard.writeText(text)
  return false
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
