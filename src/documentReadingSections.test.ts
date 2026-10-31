import { describe, expect, it } from 'vitest'
import { readingDocumentSectionBlocks, type DocumentReadingSections } from './documentReadingSections'

function documentWithSections(sections: DocumentReadingSections['sections']): DocumentReadingSections {
  return { fileName: 'conversations.json', content: sections.map((section) => section.content).join('\n\n'), sections }
}

describe('structured document reading preview', () => {
  it('preserves conversation boundaries, source titles and complete tool code', () => {
    const code = '```html\n<script>const separator = "---"</script>\n---\n```'
    const source = documentWithSections([
      { title: '设计讨论', content: `## 用户\n问题\n---\n## 助手\n${code}\n\n结尾` },
      { title: '后续讨论', content: '短答' },
    ])
    const blocks = readingDocumentSectionBlocks(source.content, source.fileName, 'markdown', source)

    expect(blocks).toHaveLength(2)
    expect(blocks?.map((block) => block.text)).toEqual(source.sections.map((section) => section.content))
    expect(blocks?.map((block) => block.title)).toEqual(['设计讨论', '后续讨论'])
    expect(blocks?.map((block) => block.sourceTitle)).toEqual(['设计讨论', '后续讨论'])
    expect(blocks?.map((block) => [block.id, block.order])).toEqual([['doc-block-1', 0], ['doc-block-2', 1]])
  })

  it('does not reuse sections after editing the source text or changing files', () => {
    const source = documentWithSections([{ title: '原对话', content: '原正文' }])

    expect(readingDocumentSectionBlocks('修改后的正文', source.fileName, 'markdown', source)).toBeNull()
    expect(readingDocumentSectionBlocks(source.content, 'other.json', 'markdown', source)).toBeNull()
  })

  it('leaves documents without sections on the existing reading path', () => {
    expect(readingDocumentSectionBlocks('普通文档', 'notes.md', 'markdown', null)).toBeNull()
    const source = documentWithSections([])
    expect(readingDocumentSectionBlocks(source.content, source.fileName, 'markdown', source)).toBeNull()
  })

  it('volumes oversized conversations without losing text or duplicating preview IDs', () => {
    const source = documentWithSections([
      { title: '长对话', content: '甲'.repeat(180_010) },
      { title: '下一对话', content: '独立正文' },
    ])
    const blocks = readingDocumentSectionBlocks(source.content, source.fileName, 'markdown', source)

    expect(blocks).toHaveLength(3)
    expect(blocks?.slice(0, 2).map((block) => block.text).join('')).toBe(source.sections[0].content)
    expect(blocks?.map((block) => block.title)).toEqual(['长对话 (1/2)', '长对话 (2/2)', '下一对话'])
    expect(blocks?.map((block) => block.sourceTitle)).toEqual(['长对话', '长对话', '下一对话'])
    expect(blocks?.map((block) => [block.id, block.order])).toEqual([['doc-block-1', 0], ['doc-block-2', 1], ['doc-block-3', 2]])
  })
})