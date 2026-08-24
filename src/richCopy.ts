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
].join(',')

function cloneCopyableElement(element: HTMLElement) {
  const clone = element.cloneNode(true) as HTMLElement
  clone.querySelectorAll(RICH_COPY_EXCLUDED).forEach((node) => node.remove())
  return clone
}

/**
 * 把已渲染的正文取成可粘贴的 HTML。
 *
 * 直接取 innerHTML 就够用且保真：语义标签（标题、列表、表格、强调）会被 Word、Notion 这类目标正确识别，
 * Shiki 的高亮色本来就是内联 style，一并保留。只需要先摘掉工具栏、展开按钮这些界面元素。
 */
export function richHtmlFromElement(element: HTMLElement) {
  return cloneCopyableElement(element).innerHTML
}

/** 与 HTML 同一份 clone：纯文本是看见的字，不是库里存的 Markdown 源。 */
export function richPlainFromElement(element: HTMLElement) {
  return (cloneCopyableElement(element).innerText || '').replace(/\u00a0/g, ' ')
}

/**
 * 同时写入 HTML 与纯文本两种剪贴板格式。
 *
 * 粘贴方向一直做得很完整，复制方向却只有 writeText，粘到 Word 或邮件里格式全丢。双写之后支持富文本的
 * 目标拿到排版、纯文本目标拿到看见的字（不含 ``` 等标记）；写富文本被拒时退回纯文本，复制这个动作本身
 * 不允许失败。返回值表示是否真的写出了富文本，便于调用方给出准确反馈。
 */
/** 承载单条展示内容的容器。菜单项从自身往上找最近的一个，就不必为每张卡片再传一个 ref。 */
export const DISPLAY_CARD_SELECTOR = '.media-result-card, .text-result-card, .result-document-item'

/** 复制某个已渲染容器的排版。纯文本取可见文字；没有 DOM 时再退回把 Markdown 源收成可见文本。 */
export async function copyRenderedElement(element: Element | null | undefined, fallbackPlain = '') {
  const fallback = visibleMarkdownCopyText(fallbackPlain)
  if (!(element instanceof HTMLElement)) {
    if (!fallback) return false
    await navigator.clipboard.writeText(fallback)
    return false
  }
  const clone = cloneCopyableElement(element)
  const text = (clone.innerText || '').replace(/\u00a0/g, ' ') || fallback
  return writeRichClipboard(clone.innerHTML, text)
}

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
