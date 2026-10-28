import path from 'node:path'
import { parseFragment } from 'parse5'
import { unified } from 'unified'
import remarkRehype from 'remark-rehype'
import rehypeRaw from 'rehype-raw'
import { toHtml } from 'hast-util-to-html'
import { libraryMarkdownTree, hierarchicalFileOutline } from '../../shared/libraryFileOutline.mjs'

export const ATTACHMENT_URL_PATTERN = /\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|rtf|epub|zip|7z|rar|tar|gz|png|jpe?g|gif|webp|avif|svg|bmp|ico|heic|mp[34]|m4a|wav|ogg|webm|mov|flac|csv|txt|md|markdown)(?:[?#]|$)/i

const htmlProcessor = unified().use(remarkRehype, { allowDangerousHtml: true }).use(rehypeRaw)
const omitted = new Set(['script', 'style', 'link', 'meta', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'base'])
const nativeTags = { p: 'paragraph', em: 'emphasis', i: 'emphasis', strong: 'strong', b: 'strong', del: 'delete', s: 'delete', a: 'link', img: 'image',
  ul: 'list', ol: 'list', li: 'listItem', blockquote: 'blockquote', table: 'table', tr: 'tableRow', td: 'tableCell', th: 'tableCell', br: 'break', hr: 'thematicBreak' }

export function libraryMarkdownHtml(content) { return toHtml(htmlProcessor.runSync(libraryMarkdownTree(content))) }

// 与原件分开的阅读协议：仅传可渲染静态节点和源行，任何脚本/事件/嵌入对象都不会进入原生客户端。
export function libraryNativeDocument(content, mimeType, resolveUrl = (value) => value) {
  const markdown = /(?:markdown|x-markdown)/i.test(mimeType)
  const tree = markdown ? htmlProcessor.runSync(libraryMarkdownTree(content)) : mimeType === 'text/html' ? parseFragment(content, { sourceCodeLocationInfo: true }) : null
  const sourceLine = (node, inherited) => node.position?.start?.line || node.sourceCodeLocation?.startLine || inherited || 1
  const text = (node) => node.value || (node.children || node.childNodes || []).map(text).join('')
  const attributes = (node) => node.properties || Object.fromEntries((node.attrs || []).map((attribute) => [attribute.name, attribute.value]))
  const convert = (node, inherited) => {
    const line = sourceLine(node, inherited), position = { start: { line } }
    if (node.type === 'text' || node.nodeName === '#text') return [{ type: 'text', value: node.value, position }]
    const tag = node.tagName || ''
    if (omitted.has(tag)) return []
    const props = attributes(node)
    if (tag === 'pre') {
      const code = (node.children || node.childNodes || []).find((child) => child.tagName === 'code')
      const classes = attributes(code || {}).className || []
      return [{ type: (Array.isArray(classes) ? classes : `${classes}`.split(/\s+/)).includes('math-display') ? 'math' : 'code', value: text(code || node), lang: (Array.isArray(classes) ? classes : `${classes}`.split(/\s+/)).find((value) => value.startsWith('language-'))?.slice(9), position }]
    }
    if (tag === 'code') {
      const classes = props.className || []
      const math = (Array.isArray(classes) ? classes : `${classes}`.split(/\s+/)).includes('math-inline')
      return [{ type: math ? 'inlineMath' : 'inlineCode', value: text(node), position }]
    }
    const children = (node.children || node.childNodes || []).flatMap((child) => convert(child, line))
    if (!tag || ['thead', 'tbody', 'tfoot'].includes(tag)) return children
    let type = nativeTags[tag] || (/^h[1-6]$/.test(tag) ? 'heading' : ['audio', 'video', 'source'].includes(tag) ? 'media' : ['div', 'section', 'article'].includes(tag) ? 'paragraph' : '')
    if (!type) return children
    const result = { type, position }
    if (type === 'heading') result.depth = Number(tag[1])
    if (type === 'list') { result.ordered = tag === 'ol'; if (props.start) result.start = Number(props.start) }
    if (type === 'image' || type === 'link' || type === 'media') {
      const value = props.src || props.href || ''
      result.url = /^(?:https?:|mailto:|#|\/)|^[^:]+$/i.test(value) || type === 'image' && /^data:image\//i.test(value) ? resolveUrl(`${value}`) : ''
      if (type === 'media' && !result.url) result.url = children.find((child) => child.type === 'media' && child.url)?.url || ''
      if (type === 'image') result.alt = `${props.alt || ''}`
      if (type === 'media') result.mimeType = props.type || (tag === 'audio' ? 'audio/*' : 'video/*')
    }
    if (children.length) result.children = children
    return [result]
  }
  const nodes = tree ? convert(tree, 1) : [{ type: 'code', value: content, position: { start: { line: 1 } } }]
  const headings = []
  const visit = (node) => { if (node.type === 'heading') headings.push({ title: nativeText(node), level: node.depth, target: `line:${node.position.start.line}` }); for (const child of node.children || []) visit(child) }
  for (const node of nodes) visit(node)
  return { nodes, outline: hierarchicalFileOutline(headings) }
}
function nativeText(node) { return node.value || (node.children || []).map(nativeText).join('') }

export function libraryReadingUrlResolver(row, resources, ticket, local = false) {
  const byPath = new Map()
  for (const role of ['preview', 'resource', 'snapshot']) for (const resource of resources.filter((entry) => entry.role === role)) byPath.set(resource.relative_path, resource)
  return (value) => {
    if (!value || value.startsWith('#') || /^data:/i.test(value)) return value
    const fragment = value.includes('#') ? `#${value.split('#').slice(1).join('#')}` : ''
    const unfragmented = value.split('#')[0]
    const canonical = unfragmented.startsWith('//') ? `https:${unfragmented}` : unfragmented
    if (/^[a-z][a-z0-9+.-]*:/i.test(canonical) && !/^(?:https?:|mailto:|data:)/i.test(canonical)) return ''
    let mapped = row.resource_links?.[value] || row.resource_links?.[unfragmented] || row.resource_links?.[canonical]
    if (!mapped && row.source_url) {
      try { mapped = row.resource_links?.[new URL(unfragmented, row.source_url).href] } catch { return '' }
    }
    if (!mapped && /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return canonical + fragment
    if (!mapped) {
      let decoded
      try { decoded = decodeURIComponent(unfragmented.split('?')[0]) } catch { return '' }
      mapped = path.posix.normalize(decoded.startsWith('/') ? decoded.slice(1) : path.posix.join(path.posix.dirname(row.relative_path), decoded))
    }
    if (mapped === '..' || mapped.startsWith('../') || mapped.startsWith('/')) return ''
    const resource = byPath.get(mapped)
    if (local) return `${path.posix.relative(path.posix.dirname(row.relative_path), mapped).split('/').map((segment) => encodeURIComponent(segment)).join('/')}${fragment}`
    const route = resource ? `resources/${Number(resource.id)}` : `package/${mapped.split('/').map(encodeURIComponent).join('/')}`
    return `/api/library-files/${row.file_id}/${route}?ticket=${encodeURIComponent(ticket)}${fragment}`
  }
}