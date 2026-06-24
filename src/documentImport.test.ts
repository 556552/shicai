import { describe, expect, it } from 'vitest'
import {
  splitDocumentText,
  shuffleDocumentItems,
  type DocumentSplitOptions,
} from './documentImport'

const baseOptions: DocumentSplitOptions = {
  mode: 'auto',
  separator: '---',
  minChars: 0,
  maxChars: 2000,
  sourceType: 'markdown',
}

describe('document import splitting', () => {
  it('splits markdown by headings in auto mode', () => {
    const blocks = splitDocumentText(
      '# 第一章\n内容一\n\n## 第二节\n内容二',
      'notes.md',
      baseOptions,
    )

    expect(blocks).toHaveLength(2)
    expect(blocks[0].title).toBe('第一章')
    expect(blocks[1].text).toContain('第二节')
  })

  it('splits by custom separator', () => {
    const blocks = splitDocumentText('A\n---\nB\n---\nC', 'items.txt', {
      ...baseOptions,
      mode: 'separator',
    })

    expect(blocks.map((block) => block.text)).toEqual(['A', 'B', 'C'])
  })

  it('keeps pdf page source labels', () => {
    const blocks = splitDocumentText('第一页\f第二页', 'scan.pdf', {
      ...baseOptions,
      mode: 'page',
      sourceType: 'pdf-text',
    })

    expect(blocks.map((block) => block.pageNumber)).toEqual([1, 2])
    expect(blocks[0].sourceLabel).toContain('第 1 页')
  })

  it('splits long blocks at readable boundaries', () => {
    const text = '第一段内容很长，需要在可读边界切开。'.repeat(12)
    const blocks = splitDocumentText(text, 'long.txt', {
      ...baseOptions,
      mode: 'fixed',
      maxChars: 80,
    })

    expect(blocks.length).toBeGreaterThan(1)
    expect(blocks.every((block) => block.text.length <= 80)).toBe(true)
  })

  it('uses deterministic shuffle when seed is fixed', () => {
    const values = [1, 2, 3, 4, 5]

    expect(shuffleDocumentItems(values, 'seed')).toEqual(shuffleDocumentItems(values, 'seed'))
    expect(shuffleDocumentItems(values, 'seed')).not.toEqual(values)
  })
})
