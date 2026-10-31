import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownDisplay } from './MarkdownDisplay'
import { referenceMarkdownSourceLines } from './__fixtures__/libraryMarkdownSourceLinesBaseline'
import { prepareMarkdownDisplaySource } from './markdownUtils'
import { libraryMarkdownSourceLines, libraryReadingOutline } from './modules/libraryFileOutline'
import { useWorkspaceDerivedView, type WorkspaceDerivedViewOptions } from './modules/useWorkspaceDerivedView'

const parsing = vi.hoisted(() => ({ count: 0 }))
vi.mock('../shared/libraryFileOutline.mjs', async (original) => {
  const actual = await original<typeof import('../shared/libraryFileOutline.mjs')>()
  return { ...actual,
    libraryMarkdownTree: (...args: Parameters<typeof actual.libraryMarkdownTree>) => { parsing.count++; return actual.libraryMarkdownTree(...args) },
    markdownFileOutline: (...args: Parameters<typeof actual.markdownFileOutline>) => { parsing.count++; return actual.markdownFileOutline(...args) },
  }
})

describe('文件与工作区性能回归', () => {
  it('文件复杂度保护在解析前显示完整原文，不丢弃跨文档引用', () => {
    const source = `${'# 标题\n\n正文 **加粗**。\n\n'.repeat(2100)}[末尾][ref]\n\n[ref]: https://example.test/final`
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source, guardComplexity: true } as Parameters<typeof MarkdownDisplay>[0]))
    expect(html).toContain('已显示完整原文')
    expect(html).toContain('[末尾][ref]')
    expect(html).toContain('[ref]: https://example.test/final')
    expect(html).not.toContain('<h1>')
  })
  it('短文件引用与脚注照常解析，保护不改写文档语义', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source: '[链接][ref] 和脚注[^a]\n\n[ref]: https://example.test/\n[^a]: 脚注正文', guardComplexity: true } as Parameters<typeof MarkdownDisplay>[0]))
    expect(html).toContain('href="https://example.test/"')
    expect(html).toContain('user-content-fn-a')
  })
  it('主文件复用服务端完整目录，空目录也是有效结果', () => {
    parsing.count = 0
    const outline = [{ id: 'outline-1', title: '服务目录', level: 1, target: 'line:1', parentId: null }]
    expect(libraryReadingOutline('# 本文', { outline, metadata: {} }, 'ordinary.md', true)).toBe(outline)
    expect(libraryReadingOutline('# 本文', { outline: [], metadata: {} }, 'ordinary.md', true)).toEqual([])
    expect(parsing.count).toBe(0)
  })
  it('源码映射每个版本只解析一次，保留重复正文的对应位置', () => {
    parsing.count = 0
    const mapping = libraryMarkdownSourceLines('# 标题\n\n正文\n\n正文', '# 标题\n\n\n正文\n\n正文')
    expect([...mapping]).toEqual([[1, 1], [4, 3], [6, 5]])
    expect(parsing.count).toBe(2)
  })
  it('混合库汇总只线性读取素材库 ID', () => {
    let reads = 0
    const groups = Array.from({ length: 500 }, (_, i) => ({ get id() { reads++; return i + 1 }, name: `组${i}`, itemCount: 3, enabledCount: 2 }))
    const options = { complex: { text: '', editorText: '' }, data: { groups, settings: {}, status: {}, categories: [], memory: { dueReviews: [], upcomingReviews: [] } }, generation: { activeMixedGroupIds: groups.map((g) => g.id), availableUniqueValueCount: 0, includeIndex: false, outputFormat: 'lines', resultText: '', scope: { kind: 'custom', groupIds: [] }, smartViews: [] }, materials: { currentItemCount: 0, filteredItemCount: 0, enabledItems: [], selectedGroup: null }, recentOpenEntries: [] } as unknown as WorkspaceDerivedViewOptions
    reads = 0
    function View() { const view = useWorkspaceDerivedView(options); return createElement('span', null, view.randomCandidateSummary) }
    expect(renderToStaticMarkup(createElement(View))).toContain('1000 条可用素材')
    expect(reads).toBeLessThanOrEqual(groups.length * 3)
  })
  it.each(Array.from({ length: 80 }, (_, seed) => seed))('公式/段落/表格/HTML 源行映射与旧实现一致（样本 %i）', (seed) => {
    const blocks = ['# 标题', '> ## 引用', '- 项目', '| 列 |\n| -- |\n| 单元格 |', '正文 **强调**', '\\[x=y\\]', '行内 \\(x+y\\)', '<h3>HTML</h3>', '下一章\n===', '```md\n# 代码\n```']
      const source = Array.from({ length: 12 }, (_, i) => blocks[(seed * 7 + i * (seed % 7 + 1)) % blocks.length]).join('\n\n')
      const prepared = prepareMarkdownDisplaySource(source)
      expect([...libraryMarkdownSourceLines(source, prepared)], `seed=${seed}`).toEqual([...referenceMarkdownSourceLines(source, prepared)])
  })

  it.each(Array.from({ length: 40 }, (_, seed) => seed))('混合库计数与旧 find/reduce 一致（样本 %i）', (seed) => {
    const groups = Array.from({ length: 40 }, (_, i) => ({ id: (i * 7 + seed) % 31, name: `组${i}`, itemCount: i, enabledCount: i % 5 ? i % 7 : undefined }))
    const ids = Array.from({ length: 30 }, (_, i) => (i * 3 + seed) % 43)
    const expected = ids.reduce((sum, id) => sum + (groups.find((group) => group.id === id)?.enabledCount ?? 0), 0)
    const options = { complex: { text: '', editorText: '' }, data: { groups, settings: {}, status: {}, categories: [], memory: { dueReviews: [], upcomingReviews: [] } }, generation: { activeMixedGroupIds: ids, availableUniqueValueCount: 0, includeIndex: false, outputFormat: 'lines', resultText: '', scope: { kind: 'custom', groupIds: [] }, smartViews: [] }, materials: { currentItemCount: 0, filteredItemCount: 0, enabledItems: [], selectedGroup: null }, recentOpenEntries: [] } as unknown as WorkspaceDerivedViewOptions
    function View() { const view = useWorkspaceDerivedView(options); expect(view.libraryMaterialTotalCount).toBe(groups.reduce((sum, group) => sum + group.itemCount, 0)); return createElement('span', null, view.randomCandidateSummary) }
    expect(renderToStaticMarkup(createElement(View))).toContain(` · ${expected} 条可用素材`)
  })

})