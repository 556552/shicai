import type { LibraryFileDetail, LibraryFileOutlineEntry, LibraryFileResource } from '../libraryFileTypes'
import type { CategoryOutlineNode } from '../ui/categoryOutlineModel'

/** 扫描整篇标题而非当前显示片段，避免长文渐进渲染时目录缺失。 */
export function libraryMarkdownOutline(source: string): LibraryFileOutlineEntry[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const entries: LibraryFileOutlineEntry[] = []
  let fence: { marker: string; length: number } | null = null
  let htmlBlock = ''
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (marker) {
      if (!fence) fence = { marker: marker[1][0], length: marker[1].length }
      else if (marker[1][0] === fence.marker && marker[1].length >= fence.length && !marker[2].trim()) fence = null
      continue
    }
    if (fence || /^(?: {4}|\t)/.test(line)) continue
    if (htmlBlock) {
      if (line.toLowerCase().includes(`</${htmlBlock}>`)) htmlBlock = ''
      continue
    }
    const raw = /^\s*<(pre|script|style|textarea)\b/i.exec(line)
    if (raw && !line.toLowerCase().includes(`</${raw[1].toLowerCase()}>`)) { htmlBlock = raw[1].toLowerCase(); continue }
    const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*?)|[ \t]*)$/.exec(line)
    const html = /^\s*<h([1-6])\b[^>]*>(.*?)<\/h\1>/i.exec(line)
    const setext = !atx && !html && line.trim() && /^ {0,3}(=+|-+)\s*$/.exec(lines[index + 1] ?? '')
    if (!atx && !html && !setext) continue
    const level = atx ? atx[1].length : html ? Number(html[1]) : String(setext && setext[1])[0] === '=' ? 1 : 2
    const title = (atx ? atx[2] ?? '' : html ? html[2] : line)
      .replace(/[ \t]+#+[ \t]*$/, '').replace(/!?(?:\[([^\]]*)\])\([^)]*\)/g, '$1')
      .replace(/<[^>]*>|[*_`~]/g, '').trim()
    const lineNumber = index + 1
    entries.push({ id: `line-${lineNumber}`, title: title || '无标题', level, target: `line:${lineNumber}` })
    if (setext) index += 1
  }
  return entries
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

export type LibraryResourceTreeNode = { path: string; name: string; resource?: LibraryFileResource; directory?: boolean; children: LibraryResourceTreeNode[] }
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
    if (parent !== root) { parent.resource = entry.resource; parent.directory = !entry.resource }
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
  const resourceByPath = new Map(resources.map((resource) => [normalizedLibraryPath(resource.relativePath || resource.fileName), resource]))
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
      const url = new URL(value, `https://library.invalid/${directory}`)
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
export function libraryReadingOutline(source: string, detail?: Pick<LibraryFileDetail, 'metadata' | 'outline'>, resourcePath = '') {
  if (/(?:^|\/)reading\.md$/i.test(resourcePath)) {
    if (detail?.metadata?.documentOutline?.length) return detail.metadata.documentOutline
    if (detail?.outline.length) return detail.outline
  }
  return libraryMarkdownOutline(source)
}