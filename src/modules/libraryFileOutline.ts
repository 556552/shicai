import type { LibraryFileDetail, LibraryFileOutlineEntry, LibraryFileResource } from '../libraryFileTypes'
import { htmlFileOutline, libraryMarkdownTree, markdownFileOutline, markdownTreeOutline } from '../../shared/libraryFileOutline.mjs'
import type { CategoryOutlineNode } from '../ui/categoryOutlineModel'

/** 扫描整篇标题而非当前显示片段，避免长文渐进渲染时目录缺失。 */
export function libraryMarkdownOutline(source: string): LibraryFileOutlineEntry[] {
  return markdownFileOutline(source)
}

/** 默认全部展开；缺级标题依然按原始顺序挂到最近的上级标题。 */
export function libraryOutlineNodes(entries: readonly LibraryFileOutlineEntry[], collapsed: ReadonlySet<string>): CategoryOutlineNode[] {
  const stack: Array<{ id: string; level: number; depth: number }> = []
  const nodes: CategoryOutlineNode[] = []
  const byId = new Map<string, CategoryOutlineNode>()
  for (const entry of entries) {
    while (stack.length && stack.at(-1)!.level >= entry.level) stack.pop()
    const parent = entry.parentId ? byId.get(entry.parentId) : undefined
    const parentKey = parent?.key ?? stack.at(-1)?.id ?? null
    const depth = parent ? parent.depth + 1 : (stack.at(-1)?.depth ?? -1) + 1
    const node: CategoryOutlineNode = { key: entry.id, parentKey, depth, expanded: !collapsed.has(entry.id), hasChildren: false, label: entry.title, description: `第 ${entry.level} 级标题` }
    if (parentKey) { const parentNode = byId.get(parentKey); if (parentNode) parentNode.hasChildren = true }
    nodes.push(node)
    byId.set(entry.id, node)
    stack.push({ id: entry.id, level: entry.level, depth })
  }
  return nodes
}

export type LibraryResourceTreeNode = { path: string; name: string; resources?: LibraryFileResource[]; directory?: boolean; children: LibraryResourceTreeNode[] }
export function libraryResourceTree(resources: readonly LibraryFileResource[], directories: readonly string[] = []) {
  const root: LibraryResourceTreeNode = { path: '', name: '', children: [] }
  const index = new Map<string, LibraryResourceTreeNode>([['', root]])
  for (const entry of [...directories.map((path) => ({ path, resource: undefined })), ...resources.map((resource) => ({ path: resource.relativePath || resource.fileName, resource }))]) {
    const parts = normalizedLibraryPath(entry.path).split('/').filter(Boolean)
    let parent = root
    let path = ''
    for (const name of parts) {
      path = path ? `${path}/${name}` : name
      let node = index.get(path)
      if (!node) { node = { path, name, children: [] }; index.set(path, node); parent.children.push(node) }
      parent = node
    }
    if (parent !== root) { if (entry.resource) (parent.resources ??= []).push(entry.resource); else parent.directory = true }
  }
  return root.children
}

function normalizedLibraryPath(value: string) {
  const parts: string[] = []
  for (const part of value.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

/** 相对图片/链接按原目录解析，只向已保存资源映射，不读取客户端任意文件。 */
export function createLibraryResourceResolver(resources: readonly LibraryFileResource[], basePath: string, resolveUrl: (path: string) => string, resourceLinks: Readonly<Record<string, string>> = {}) {
  const resourceByPath = new Map<string, LibraryFileResource>()
  for (const resource of resources) { const path = normalizedLibraryPath(resource.relativePath || resource.fileName); if (!resourceByPath.has(path) || resource.role === 'resource') resourceByPath.set(path, resource) }
  const directory = basePath.includes('/') ? basePath.slice(0, basePath.lastIndexOf('/') + 1) : ''
  return (value: string) => {
    const archivedPath = resourceLinks[value] || resourceLinks[value.split('#')[0]]
    if (archivedPath) {
      const archived = resourceByPath.get(normalizedLibraryPath(archivedPath))
      if (archived) return resolveUrl(archived.url)
    }
    if (!value || value.startsWith('#') || /^(?:https?:|data:|blob:|asset:|mailto:)/i.test(value)) return value
    if (/^[a-z][a-z\d+.-]*:/i.test(value) || value.startsWith('//')) return ''
    try {
      const encodedDirectory = directory.split('/').map(encodeURIComponent).join('/')
      const url = new URL(value, `https://library.invalid/${encodedDirectory}`)
      const path = normalizedLibraryPath(decodeURIComponent(url.pathname))
      const resource = resourceByPath.get(path)
      return resource ? `${resolveUrl(resource.url)}${url.hash}` : ''
    } catch { return '' }
  }
}

/** 短期票据续期不代表内容变化，避免长时间阅读时重载正文或 PDF 文档。 */
export function libraryFileContentIdentity(path: string) {
  try { const url = new URL(path, 'https://library.invalid'); url.searchParams.delete('ticket'); url.searchParams.delete('download'); return `${url.origin}${url.pathname}${url.search}${url.hash}` }
  catch { return path }
}

/** Word 阅读副本保留源文档全部标题级别；Markdown 渲染本身最多只有六级。 */
export function libraryReadingOutline(source: string, detail?: Partial<Pick<LibraryFileDetail, 'metadata' | 'outline'>>, resourcePath = '', usePreviewOutline = false) {
  if (/(?:^|\/)reading\.md$/i.test(resourcePath)) {
    if (detail?.metadata?.documentOutline?.length) return detail.metadata.documentOutline
    if (detail?.outline?.length) return detail.outline
  }
  // 主预览的目录已由服务端后台任务生成，空数组同样是完整结果。
  return usePreviewOutline && detail?.outline ? detail.outline : libraryMarkdownOutline(source)
}

/** 规范化只作用于展示片段；目录锚点用原 AST 的位置，不让公式/硬换行移动源行号。 */
export function libraryMarkdownSourceLines(source: string, prepared: string): ReadonlyMap<number, number> {
  if (source === prepared) return new Map()
  const originalTree = libraryMarkdownTree(source)
  const preparedTree = libraryMarkdownTree(prepared)
  const original = markdownTreeOutline(originalTree)
  const normalized = markdownTreeOutline(preparedTree)
  const lines = new Map(normalized.map((heading, index) => [Number(heading.target.slice(5)), Number((original[index] ?? heading).target.slice(5))]))
  type SourceNode = { type: string; value?: string; children?: SourceNode[]; position?: { start: { line: number } } }
  const text = (node: SourceNode): string => node.value ?? node.children?.map(text).join('') ?? ''
  const key = (node: SourceNode) => `${node.type}:${text(node).replace(/[\\\s()[\]$]/g, '')}`
  const originals = new Map<string, number[]>()
  const visit = (node: SourceNode, callback: (node: SourceNode) => void) => { if (['paragraph', 'tableRow', 'listItem'].includes(node.type) && node.position) callback(node); node.children?.forEach((child) => visit(child, callback)) }
  visit(originalTree, (node) => { const value = key(node); const positions = originals.get(value) ?? []; positions.push(node.position!.start.line); originals.set(value, positions) })
  visit(preparedTree, (node) => { const line = originals.get(key(node))?.shift(); if (line) lines.set(node.position!.start.line, line) })
  return lines
}

/** 在包内优先使用明确的原资源；相同路径的快照只用于用户显式选择。 */
export function libraryResourceLink(resources: readonly LibraryFileResource[], url: string) {
  const parsed = new URL(url, 'https://library.invalid')
  const identity = libraryFileContentIdentity(parsed.href.split('#')[0])
  const entry = resources.find((resource) => libraryFileContentIdentity(new URL(resource.url, parsed.origin).href) === identity)
  return entry ? { resource: entry, fragment: new URL(url, 'https://library.invalid').hash } : null
}

export const libraryHtmlOutline = htmlFileOutline
export function libraryFragmentTarget(outline: readonly LibraryFileOutlineEntry[], fragment: string) {
  let requested: string
  try { requested = decodeURIComponent(fragment.replace(/^#/, '')) } catch { return undefined }
  const seen = new Map<string, number>()
  return outline.find((entry) => {
    const slug = entry.title.toLowerCase().trim().replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/\s/g, '-')
    const count = seen.get(slug) ?? 0; seen.set(slug, count + 1)
    return requested === entry.id || entry.target === `#${requested}` || requested === (count ? `${slug}-${count}` : slug)
  })
}