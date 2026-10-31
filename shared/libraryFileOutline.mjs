import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { parseFragment } from 'parse5'

const markdownParser = unified().use(remarkParse).use(remarkGfm).use(remarkMath)
export function libraryMarkdownTree(content) { return markdownParser.parse(`${content}`) }
export function libraryNodeText(node) {
  if (node.nodeName === '#text') return node.value || ''
  if (node.type === 'html') return libraryNodeText(parseFragment(node.value || ''))
  if (node.value !== undefined) return node.value
  return (node.children || node.childNodes || []).map(libraryNodeText).join('')
}
export function visitLibraryTree(node, visitor) {
  visitor(node)
  for (const child of node.children || node.childNodes || []) visitLibraryTree(child, visitor)
}

// Markdown AST 与显示器采用相同 CommonMark/GFM 语法，引用、列表、围栏、Setext 标题均保留真实源行。
export function markdownFileOutline(content) { return markdownTreeOutline(libraryMarkdownTree(content)) }
export function markdownTreeOutline(tree) {
  const headings = []
  visitLibraryTree(tree, (node) => {
    if (node.type === 'heading') headings.push({ title: libraryNodeText(node), level: node.depth, target: `line:${node.position.start.line}` })
    if (node.type === 'html') {
      visitLibraryTree(parseFragment(node.value, { sourceCodeLocationInfo: true }), (element) => {
        if (/^h[1-6]$/.test(element.tagName || '')) headings.push({ title: libraryNodeText(element).trim(), level: Number(element.tagName[1]),
          target: `line:${node.position.start.line + (element.sourceCodeLocation?.startLine || 1) - 1}` })
      })
    }
  })
  return hierarchicalFileOutline(headings)
}

export function hierarchicalFileOutline(headings) {
  const stack = []
  return headings.map((heading, index) => {
    const level = Math.max(1, Number(heading.level) || 1)
    while (stack.length && stack.at(-1).level >= level) stack.pop()
    const item = { id: `outline-${index + 1}`, title: heading.title, level, parentId: stack.at(-1)?.id ?? null, target: heading.target }
    stack.push(item)
    return item
  })
}

export function htmlFileOutline(content) {
  const headings = []
  visitLibraryTree(parseFragment(`${content}`), (element) => {
    if (!/^h[1-6]$/.test(element.tagName || '')) return
    const id = element.attrs?.find((attribute) => attribute.name === 'id')?.value || `library-heading-${headings.length + 1}`
    headings.push({ title: libraryNodeText(element).trim(), level: Number(element.tagName[1]), target: `#${id}` })
  })
  return hierarchicalFileOutline(headings)
}