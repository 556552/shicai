import { libraryMarkdownTree, markdownFileOutline } from '../../shared/libraryFileOutline.mjs'

// 改造前实现原样保留，供源码位置差分验证。
export function referenceMarkdownSourceLines(source: string, prepared: string): ReadonlyMap<number, number> {
  if (source === prepared) return new Map()
  const original = markdownFileOutline(source)
  const normalized = markdownFileOutline(prepared)
  const lines = new Map(normalized.map((heading, index) => [Number(heading.target.slice(5)), Number((original[index] ?? heading).target.slice(5))]))
  type SourceNode = { type: string; value?: string; children?: SourceNode[]; position?: { start: { line: number } } }
  const text = (node: SourceNode): string => node.value ?? node.children?.map(text).join('') ?? ''
  const key = (node: SourceNode) => `${node.type}:${text(node).replace(/[\\\s()[\]$]/g, '')}`
  const originals = new Map<string, number[]>()
  const visit = (node: SourceNode, callback: (node: SourceNode) => void) => { if (['paragraph', 'tableRow', 'listItem'].includes(node.type) && node.position) callback(node); node.children?.forEach((child) => visit(child, callback)) }
  visit(libraryMarkdownTree(source), (node) => { const value = key(node); const positions = originals.get(value) ?? []; positions.push(node.position!.start.line); originals.set(value, positions) })
  visit(libraryMarkdownTree(prepared), (node) => { const line = originals.get(key(node))?.shift(); if (line) lines.set(node.position!.start.line, line) })
  return lines
}