import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownDisplay } from '../MarkdownDisplay'
import type { LibraryFileResource } from '../libraryFileTypes'
import { createLibraryResourceResolver, libraryFileContentIdentity, libraryMarkdownOutline, libraryMarkdownSourceLines, libraryReadingOutline, libraryOutlineNodes, libraryResourceTree } from './libraryFileOutline'

const resource = (path: string, id = 1): LibraryFileResource => ({ id, fileId: 1, role: 'resource', relativePath: path, fileName: path.split('/').at(-1)!, mimeType: 'image/png', fileSize: 10, url: `/resource/${id}` })
describe('完整文件目录与关联资源', () => {
  it('图片编码路径经过完整 Markdown 展示链仍映射到已保存资源', () => {
    const resolve = createLibraryResourceResolver([resource('assets/中文 #?%/图.png')], 'readme.md', (url) => url)
    const requested: string[] = []
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '![中文图片](assets/中文%20%23%3F%25/图.png)',
      resourceResolver: (url) => { requested.push(url); return resolve(url) },
    }))
    expect(html, JSON.stringify(requested)).toContain('src="/resource/1"')
  })
  it('尚未保存的图片显示占位，不生成空 src 或重新请求当前页面', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source: '![未上传图片](missing.png)', resourceResolver: () => '' }))
      expect(html).not.toContain('<img')
      expect(html).toContain('图片地址不可用')
      expect(error).not.toHaveBeenCalled()
    } finally { error.mockRestore() }
  })
  it('保留全文 H1 到 H6、重复标题和 Setext，并跳过代码围栏', () => {
    const source = '# 标题\n## 子标题\n### 子标题\n#### 四级\n##### 五级\n###### 六级\n```md\n# 代码示例\n```\n下一章\n===\n'
    const entries = libraryMarkdownOutline(source)
    expect(entries.map((entry) => entry.level)).toEqual([1, 2, 3, 4, 5, 6, 1])
    expect(entries.at(-1)?.target).toBe('line:10')
    const nodes = libraryOutlineNodes(entries, new Set())
    expect(nodes[5].depth).toBe(5)
    expect(nodes.every((node) => node.expanded)).toBe(true)
    expect(nodes[1].parentKey).toBe(nodes[0].key)
    expect(libraryOutlineNodes(entries, new Set([entries[0].id]))[0].expanded).toBe(false)
  })
  it('目录包括引用、列表及跨行 HTML 内的实际标题，使用原文行号', () => {
    const source = '# 普通\n\n> ## 引用标题\n\n- ### 列表标题\n\n<h4>\nHTML 标题\n</h4>'
    expect(libraryMarkdownOutline(source).map(({ level, target }) => ({ level, target }))).toEqual([
      { level: 1, target: 'line:1' }, { level: 2, target: 'line:3' }, { level: 3, target: 'line:5' }, { level: 4, target: 'line:7' },
    ])
  })
  it('Markdown 文件阅读保留公式规范化且目录锚点仍为源行号', () => {
    const source = '# 公式\n\n行内：\\(x^2\\)。\n\n\\[y=z\\]\n\n## 末章'
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source, headingAnchorPrefix: 'formula', sourceLineMapping: libraryMarkdownSourceLines }))
    expect(html).toContain('katex')
    expect(html).toContain('id="formula-line-7"')
  })
  it('公式归一化后 Word 表格行锚点仍指向源位置', () => {
    const source = '# 正文\n\n\\[y=z\\]\n\n| 列 |\n| -- |\n| 表格标题 |\n\n## 末章'
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source, headingAnchorPrefix: 'table-word', sourceLineMapping: libraryMarkdownSourceLines }))
    expect(html).toContain('<tr data-source-line="7">')
    expect(html).toContain('id="table-word-line-9"')
  })
  it('合法目录名的井号问号百分号不会变成 URL 语法', () => {
    for (const name of ['资料#1', '资料?1', '资料%1', '资料%20']) {
      const resolve = createLibraryResourceResolver([resource(`${name}/image.png`)], `${name}/readme.md`, (url) => url)
      expect(resolve('image.png')).toBe('/resource/1')
    }
  })
  it('Word 阅读副本保留源九级标题，普通 Markdown 继续使用六级解析', () => {
    const source = Array.from({ length: 9 }, (_, index) => `${'#'.repeat(Math.min(index + 1, 6))} 源标题 ${index + 1}`).join('\n')
    const entries = Array.from({ length: 9 }, (_, index) => ({ id: `word-${index}`, title: `源标题 ${index + 1}`, level: index + 1, target: `line:${index + 1}`, parentId: index ? `word-${index - 1}` : null }))
    const detail = { outline: [], metadata: { documentOutline: entries } }
    expect(libraryReadingOutline(source, detail, 'reading.md')).toEqual(entries)
    expect(libraryOutlineNodes(libraryReadingOutline(source, detail, 'reading.md'), new Set()).at(-1)?.depth).toBe(8)
    expect(libraryReadingOutline(source, detail, 'ordinary.md').at(-1)?.level).toBe(6)
  })
  it('短期票据续期保持内容标识，实际版本路径改变仍可重新读取', () => {
    expect(libraryFileContentIdentity('/api/library-files/1/original?ticket=old')).toBe(libraryFileContentIdentity('/api/library-files/1/original?ticket=new'))
    expect(libraryFileContentIdentity('/api/library-files/1/resources/2?ticket=new')).not.toBe(libraryFileContentIdentity('/api/library-files/1/original?ticket=new'))
  })
  it('不截断两千条以后的目录', () => {
    const entries = libraryMarkdownOutline(Array.from({ length: 2500 }, (_, index) => `## 标题 ${index}`).join('\n'))
    expect(entries).toHaveLength(2500)
    expect(entries.at(-1)?.target).toBe('line:2500')
  })
  it('保留所有资源目录层级，并按文档目录解析包含空格的相对链接', () => {
    const files = [resource('资料/正文/images/a b.png'), resource('资料/附件/深入/更多/图.png', 2)]
    const tree = libraryResourceTree(files)
    expect(tree[0].children[1].children[0].children[0].children[0].resources?.[0].id).toBe(2)
    const resolve = createLibraryResourceResolver(files, '资料/正文/index.md', (url) => `https://host.test${url}`)
    expect(resolve('./images/a%20b.png')).toBe('https://host.test/resource/1')
    expect(resolve('../附件/深入/更多/图.png')).toBe('https://host.test/resource/2')
    expect(resolve('https://example.test/image.png')).toBe('https://example.test/image.png')
    expect(resolve('javascript:alert(1)')).toBe('')
    expect(resolve('file:///etc/passwd')).toBe('')
    expect(resolve('./missing.png')).toBe('')
  })
  it('外链归档映射优先读取永久资源，并保留 ZIP 空目录', () => {
    const files = [resource('_remote/photo.png')]
    const resolve = createLibraryResourceResolver(files, 'readme.md', (url) => `https://host.test${url}`, { 'https://expired.example/photo.png': '_remote/photo.png' })
    expect(resolve('https://expired.example/photo.png')).toBe('https://host.test/resource/1')
    const tree = libraryResourceTree(files, ['empty/inside/deeper/'])
    expect(tree[0].name).toBe('empty')
    expect(tree[0].children[0].children[0]).toMatchObject({ name: 'deeper', directory: true, children: [] })
  })
  it('完整 Markdown 标题使用原文行号锚点，资源映射不改变正文与默认素材渲染', () => {
    const source = '# 文档\n\n![图片](images/a.png)\n\n## 下一章\n'
    const resolve = createLibraryResourceResolver([resource('images/a.png')], 'readme.md', (url) => `https://host.test${url}`)
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source, headingAnchorPrefix: 'library-file-1', resourceResolver: resolve }))
    expect(html).toContain('id="library-file-1-line-1"')
    expect(html).toContain('id="library-file-1-line-5"')
    expect(html).toContain('src="https://host.test/resource/1"')
    const ordinary = renderToStaticMarkup(createElement(MarkdownDisplay, { source: '# 普通素材' }))
    expect(ordinary).not.toContain('library-file-')
  })
  it('跳转到尚未渐进渲染的标题时保留全局行号', () => {
    const source = `# 开始\n\n${'段落内容 '.repeat(18000)}\n\n## 末章\n`
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source, headingAnchorPrefix: 'library-file-9', headingTargetLine: 5 }))
    expect(html).toContain('id="library-file-9-line-5"')
    expect(html).toContain('末章')
  })
})