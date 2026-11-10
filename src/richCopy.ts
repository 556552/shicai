/*
 * 富文本「复制出去」的方向。
 *
 * 刻意与 richClipboard.ts 分开：那边处理「粘贴进来」，依赖 Turndown 做 HTML → Markdown 转换，是个不小
 * 的库。复制方向只用 DOM 与 Clipboard API，两者放在一个模块里会让所有引用复制能力的懒加载分包都白白
 * 背上 Turndown 的体积。
 */

import { visibleMarkdownCopyText } from './markdownUtils'

// 复制时要剔除的纯交互元素：它们是界面的一部分，不是内容。行号虽不可选中，innerText 仍会读到。
const RICH_COPY_EXCLUDED = [
  '.display-code-header',
  '.display-code-lines',
  '.display-code-expand',
  '.display-mermaid-header',
  '.display-mermaid-toolbar',
  '.display-card-menu-anchor',
  '.display-document-menu-anchor',
  '.display-markdown-media-error',
  '.display-diagnostics',
  '.result-expand-button',
  '.material-text-view-toolbar',
  '.material-text-export-anchor',
  '.material-relation-summary',
  '.material-source-panel',
  '.media-result-card-meta',
  '.display-quality-note',
].join(',')

function cloneCopyableElement(element: HTMLElement) {
  const clone = element.cloneNode(true) as HTMLElement
  // 标题/工具栏即将移除，先把语言写回语义 code；保留高亮 span，供外部文档与 HTML 导出展示。
  clone.querySelectorAll<HTMLElement>('.display-code-block').forEach((block) => {
    const language = block.querySelector('.display-code-language')?.textContent?.trim()
      || block.querySelector('.display-code-body')?.getAttribute('aria-label')?.replace(/ 代码内容$/, '')
    if (language && /^[a-z0-9_+-]+$/i.test(language)) {
      block.querySelectorAll('pre code').forEach((code) => code.classList.add(`language-${language}`))
    }
  })
  // 折叠代码的打印副本才是全文；复制时只保留这一份，且不能把 hidden 一起带出去。
  clone.querySelectorAll<HTMLElement>('.display-code-print').forEach((full) => {
    full.removeAttribute('hidden')
    full.classList.remove('display-code-print')
    const block = full.closest('.display-code-block')
    block?.classList.remove('is-collapsed')
    block?.querySelector('.display-code-body')?.replaceWith(full)
  })
  // KaTeX 的视觉层依赖应用 CSS；使用其语义 MathML，离开应用仍能展示且不重复公式。
  clone.querySelectorAll('.katex').forEach((formula) => {
    const math = formula.querySelector('math')
    if (math) formula.replaceWith(math)
  })
  clone.querySelectorAll(RICH_COPY_EXCLUDED).forEach((node) => node.remove())
  clone.querySelectorAll('[hidden]').forEach((node) => node.remove())
  return clone
}

/** 脱离文档的 innerText 等同 textContent；按语义边界提取，不挂载副本或触发布局。 */
function plainFromClone(clone: HTMLElement) {
  let text = ''
  const lineBreak = () => { if (text && !text.endsWith('\n')) text += '\n' }
  const read = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = (node.textContent ?? '').replace(/[\t\n\r ]+/g, ' ')
      text += !text || text.endsWith('\n') ? value.trimStart() : value
      return
    }
    if (!(node instanceof Element)) return
    if (node.tagName === 'BR') { text += '\n'; return }
    const block = /^(?:ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DIV|DL|DT|DD|FIGURE|FIGCAPTION|H[1-6]|HR|LI|OL|P|PRE|SECTION|TABLE|TR|UL)$/.test(node.tagName)
    if (block) lineBreak()
    if (node.tagName === 'PRE') text += node.textContent ?? ''
    else if (node.localName === 'math') {
      const display = node.getAttribute('display') === 'block'
      if (display) lineBreak()
      text += node.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? node.textContent ?? ''
      if (display) lineBreak()
    } else {
      if (/^(?:TD|TH)$/.test(node.tagName) && node.previousElementSibling) text += '\t'
      node.childNodes.forEach(read)
    }
    if (block) lineBreak()
  }
  clone.childNodes.forEach(read)
  return text.replace(/\u00a0/g, ' ').replace(/^\n+|\n+$/g, '')
}

/**
 * 把已渲染的正文取成可粘贴的 HTML。
 *
 * 保留语义标签（标题、列表、表格、强调）与 Shiki 的内联高亮；折叠代码和公式共用完整内容转换。
 */
export function richHtmlFromElement(element: HTMLElement) {
  if (element.querySelector('.display-markdown-pending')) throw new Error('正文仍在排版，请稍后再导出 HTML，或先导出 Markdown 保留全文。')
  return cloneCopyableElement(element).innerHTML
}

/** 与 HTML 同一份 clone：纯文本是看见的字，不是库里存的 Markdown 源。 */
export function richPlainFromElement(element: HTMLElement) {
  return plainFromClone(cloneCopyableElement(element))
}

/**
 * 同时写入 HTML 与纯文本两种剪贴板格式。
 *
 * 粘贴方向一直做得很完整，复制方向却只有 writeText，粘到 Word 或邮件里格式全丢。双写之后支持富文本的
 * 目标拿到排版、纯文本目标拿到看见的字（不含 ``` 等标记）；富文本被拒时尝试纯文本，均无法写入时交由
 * 调用方反馈失败。布尔返回值表示是否写出富文本，null 表示没有内容、未执行复制。
 */
/** 承载单条展示内容的容器。菜单项从自身往上找最近的一个，就不必为每张卡片再传一个 ref。 */
export const DISPLAY_CARD_SELECTOR = '.media-result-card, .text-result-card, .result-document-item'

/** 复制某个已渲染容器的排版。纯文本取可见文字；没有 DOM 时再退回把 Markdown 源收成可见文本。 */
export async function copyRenderedElement(element: Element | null | undefined, fallbackPlain = '') {
  const fallback = visibleMarkdownCopyText(fallbackPlain)
  // 渐进排版尚未挂载全文时，必须以完整源文后备，不能把已渲染片段当成完整内容复制。
  if (!(element instanceof HTMLElement) || element.querySelector('.display-markdown-pending')) {
    return writeRichClipboard('', fallback)
  }
  const clone = cloneCopyableElement(element)
  const text = plainFromClone(clone) || fallback
  return writeRichClipboard(clone.innerHTML, text)
}

export async function writeRichClipboard(html: string, text: string) {
  // 空内容不触碰剪贴板，也不能让调用方把“未执行”当成纯文本复制成功。
  if (!html.trim() && !text.trim()) return null
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
  const canWriteRich = typeof ClipboardItem === 'function' &&
    typeof clipboard?.write === 'function'
  if (canWriteRich && html.trim()) {
    try {
      await clipboard.write([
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
  if (typeof clipboard?.writeText !== 'function') throw new Error('当前环境无法写入剪贴板，请检查浏览器权限。')
  if (!text.trim()) throw new Error('当前环境无法复制此富文本内容，请使用支持富文本复制的浏览器。')
  await clipboard.writeText(text)
  return false
}
