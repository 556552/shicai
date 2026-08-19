/*
 * 富文本「复制出去」的方向。
 *
 * 刻意与 richClipboard.ts 分开：那边处理「粘贴进来」，依赖 Turndown 做 HTML → Markdown 转换，是个不小
 * 的库。复制方向只用 DOM 与 Clipboard API，两者放在一个模块里会让所有引用复制能力的懒加载分包都白白
 * 背上 Turndown 的体积。
 */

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
 * 粘贴方向一直做得很完整，复制方向却只有 writeText，粘到 Word 或邮件里格式全丢。双写之后支持富文本的
 * 目标拿到排版、纯文本目标拿到原文，两边都不用将就；写富文本被拒时退回纯文本，复制这个动作本身不允许
 * 失败。返回值表示是否真的写出了富文本，便于调用方给出准确反馈。
 */
/** 承载单条展示内容的容器。菜单项从自身往上找最近的一个，就不必为每张卡片再传一个 ref。 */
export const DISPLAY_CARD_SELECTOR = '.media-result-card, .text-result-card, .result-document-item'

/** 复制某个已渲染容器的排版。传入的元素为空或不是元素节点时直接放弃，不抛错打断菜单交互。 */
export async function copyRenderedElement(element: Element | null | undefined, plainText: string) {
  if (!(element instanceof HTMLElement)) return false
  return writeRichClipboard(richHtmlFromElement(element), plainText)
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
