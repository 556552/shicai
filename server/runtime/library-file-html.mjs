import { parseFragment, serialize } from 'parse5'
import postcss from 'postcss'
import { visitLibraryTree } from '../../shared/libraryFileOutline.mjs'

function cssValue(value) {
  return value.replace(/\\([0-9a-f]{1,6})\s?|\\([^\n])/gi, (_match, code, literal) => code ? String.fromCodePoint(Math.min(0x10ffff, parseInt(code, 16)) || 0xfffd) : literal)
}
const CSS_URL = /url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^)'"\s][^)]*?))\s*\)/gi
const quoted = (value) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

// PostCSS 只改声明/导入中的 URL，不在注释或 HTML 文本上做全局正则替换。
export function transformLibraryCss(source, transform) {
  const tree = postcss.parse(source)
  const urls = (value) => value.replace(CSS_URL, (_match, double, single, plain) => `url(${quoted(transform(cssValue(double ?? single ?? plain.trim())))})`)
  tree.walkDecls((declaration) => { declaration.value = urls(declaration.value) })
  tree.walkAtRules('import', (rule) => {
    rule.params = rule.params.replace(/^\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/, (_match, double, single) => quoted(transform(cssValue(double ?? single))))
    rule.params = urls(rule.params)
  })
  return tree.toString()
}

export function libraryCssLinks(source, baseUrl) {
  const links = new Set()
  transformLibraryCss(source, (value) => {
    try { const resolved = baseUrl ? new URL(value, baseUrl).href : value.startsWith('//') ? `https:${value}` : value; if (/^https?:\/\//i.test(resolved)) links.add(resolved) } catch { /* 无效样式地址不加入归档队列。 */ }
    return value
  })
  return [...links]
}

export function libraryHtmlLinks(source, includeAttachment = () => false) {
  const links = new Set()
  const add = (value) => { const url = value.startsWith('//') ? `https:${value}` : value; if (/^https?:\/\//i.test(url)) links.add(url) }
  visitLibraryTree(parseFragment(source), (node) => {
    for (const attribute of node.attrs || []) {
      if (['src', 'href', 'poster'].includes(attribute.name) && ['img', 'link', 'source', 'audio', 'video'].includes(node.tagName)) add(attribute.value)
      if (node.tagName === 'a' && attribute.name === 'href' && includeAttachment(attribute.value)) add(attribute.value)
      if (attribute.name === 'srcset') for (const candidate of attribute.value.split(',')) add(candidate.trim().split(/\s+/)[0])
      if (attribute.name === 'style') for (const link of libraryCssLinks(attribute.value)) add(link)
    }
    if (node.tagName === 'style') for (const link of libraryCssLinks(node.childNodes?.map((child) => child.value || '').join('') || '')) add(link)
  })
  return [...links]
}

const removedTags = new Set(['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'base', 'meta'])
function safeUrl(value, image = false) {
  return !/^(?:[a-z][a-z0-9+.-]*):/i.test(value) || /^(?:https?:|mailto:|#)/i.test(value) || image && /^data:image\//i.test(value)
}

// 安全阅读副本只保留静态内容与样式；原件下载不经过这条路径。
export function transformLibraryHtml(source, transform) {
  const tree = parseFragment(source)
  let headingIndex = 0
  const walk = (node) => {
    if (node.childNodes) node.childNodes = node.childNodes.filter((child) => !removedTags.has(child.tagName))
    if (node.tagName === 'style') for (const child of node.childNodes || []) if (child.nodeName === '#text') child.value = transformLibraryCss(child.value, transform)
    if (/^h[1-6]$/.test(node.tagName || '')) {
      headingIndex += 1
      if (!node.attrs.some((attribute) => attribute.name === 'id')) node.attrs.push({ name: 'id', value: `library-heading-${headingIndex}` })
    }
    if (node.attrs) node.attrs = node.attrs.filter((attribute) => !/^on/i.test(attribute.name) && !['srcdoc', 'action', 'formaction'].includes(attribute.name))
    for (const attribute of node.attrs || []) {
      if (['src', 'href', 'poster', 'xlink:href'].includes(attribute.name)) attribute.value = safeUrl(attribute.value, ['img', 'image'].includes(node.tagName)) ? transform(attribute.value) : ''
      if (attribute.name === 'style') attribute.value = transformLibraryCss(attribute.value, transform)
      if (attribute.name === 'srcset' && !/^data:/i.test(attribute.value)) attribute.value = attribute.value.split(',').map((candidate) => {
        const parts = candidate.trim().split(/\s+/); return [safeUrl(parts[0], true) ? transform(parts[0]) : '', ...parts.slice(1)].join(' ')
      }).join(', ')
    }
    for (const child of node.childNodes || []) walk(child)
  }
  walk(tree)
  return serialize(tree)
}