import type { Link, Parent, PhrasingContent, Root, RootContent } from 'mdast'
import type { Plugin } from 'unified'
import { splitDisplayLinkSegments, type DisplayLinkSegment } from './displayLinkify'

export type DisplayAutolinkRemarkOptions = {
  enabled?: boolean
}

const SKIP_PARENT_TYPES = new Set(['code', 'definition', 'image', 'inlineCode', 'inlineMath', 'link', 'math'])

export const remarkDisplayAutolink: Plugin<[DisplayAutolinkRemarkOptions?], Root> = function remarkDisplayAutolink(options = {}) {
  if (options.enabled === false) return
  return (tree) => {
    repairAutolinkNodes(tree)
    linkifyTextNodes(tree)
  }
}

function repairAutolinkNodes(parent: Parent) {
  const children: RootContent[] = []
  // GFM 可能把同一条记录切成错误的邮箱链接和零散文本，先还原相邻自动链接。
  const merged: RootContent[] = []
  for (const child of parent.children) {
    const label = child.type === 'link' ? linkText(child) : ''
    const previous = merged.at(-1)
    const raw = child.type === 'text' ? child.value
      : child.type === 'link' && (child.url === 'mailto:' + label || child.url === label) ? label : null
    if (raw !== null && previous?.type === 'text' && (previous.value.includes('----') || raw.includes('----'))) {
      previous.value += raw
    } else if (child.type === 'link' && raw?.includes('----')) merged.push({ type: 'text', value: raw })
    else merged.push(child)
  }
  merged.forEach((child) => {
    if (child.type === 'link' && isAutolinkLike(child)) {
      const text = linkText(child)
      const segments = splitDisplayLinkSegments(text)
      const unchanged = segments.length === 1 && segments[0]?.type === 'link' && segments[0].text === text
      if (unchanged && segments[0]?.type === 'link') {
        child.url = segments[0].href
        children.push(child)
        return
      }
      children.push(...nodesFromSegments(segments))
      return
    }
    if (!SKIP_PARENT_TYPES.has(child.type) && hasChildren(child)) repairAutolinkNodes(child)
    children.push(child)
  })
  parent.children = children
}

function linkifyTextNodes(parent: Parent) {
  const children: RootContent[] = []
  parent.children.forEach((child) => {
    if (child.type === 'text') {
      const segments = splitDisplayLinkSegments(child.value)
      if (segments.length === 1 && segments[0]?.type === 'text') children.push(child)
      else children.push(...nodesFromSegments(segments))
      return
    }
    if (!SKIP_PARENT_TYPES.has(child.type) && hasChildren(child)) linkifyTextNodes(child)
    children.push(child)
  })
  parent.children = children
}

function isAutolinkLike(node: Link) {
  if (node.children.length !== 1 || node.children[0]?.type !== 'text') return false
  const text = node.children[0].value
  if (!/^(?:https?:\/\/|www\.|mailto:)/i.test(text) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return false
  try {
    const decoded = decodeURI(node.url)
    const firstAsciiRun = text.match(/^(?:https?:\/\/|www\.|mailto:)[\x21-\x7E]+/i)?.[0] ?? text
    if (decoded === text || decoded.startsWith(firstAsciiRun) || text.startsWith(node.url)) return true
    return /%[0-9A-F]{2}/i.test(node.url) && text !== node.url
  } catch {
    return true
  }
}

function linkText(node: Link) {
  return node.children.map((child) => child.type === 'text' ? child.value : '').join('')
}

function nodesFromSegments(segments: DisplayLinkSegment[]): PhrasingContent[] {
  return segments.map((segment) => (
    segment.type === 'link'
      ? { type: 'link', url: segment.href, children: [{ type: 'text', value: segment.text }] }
      : segment.type === 'field'
        ? { type: 'emphasis', data: { hName: 'span', hProperties: { className: ['display-copy-field'] } }, children: [{ type: 'text', value: segment.text }] }
        : { type: 'text', value: segment.text }
  ))
}

function hasChildren(node: RootContent): node is RootContent & Parent {
  return 'children' in node && Array.isArray(node.children)
}
