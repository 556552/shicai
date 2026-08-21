import { describe, expect, it } from 'vitest'
import { readableMarkdownPreview, readableMarkdownTitle } from './markdownUtils'

describe('readable markdown display text', () => {
  it('keeps title cleanup limited to a single line', () => {
    expect(readableMarkdownTitle('## **图形推理** [详情](https://example.com)')).toBe('图形推理 详情')
    expect(readableMarkdownTitle('build__value')).toBe('build__value')
  })

  it('turns candidate snippets into readable text without markdown markers', () => {
    const source = [
      '当然可以。这张图里的三个小题型——**直接找数、简单加减计算、排序类**——可以理解成资料分析里最基础的“送分区”。',
      '它们通常**不要求你背复杂公式**，真正考的是：',
      '> **看清题目** -> **找对位置** -> **别抄错数** -> **别把比较方向搞反**。',
      '***',
    ].join('\n')

    expect(readableMarkdownPreview(source)).toBe(
      '当然可以。这张图里的三个小题型——直接找数、简单加减计算、排序类——可以理解成资料分析里最基础的“送分区”。 它们通常不要求你背复杂公式，真正考的是： 看清题目 -> 找对位置 -> 别抄错数 -> 别把比较方向搞反。',
    )
  })

  it('drops heading markers and list prefixes from section previews', () => {
    const source = [
      '# 二、第一类：直接找数',
      '## 1. 什么叫“直接找数”？',
      '题目问什么，材料里**已经直接写着答案**。',
      '> 2025年，A省粮食产量为820万吨。',
      '- 苹果有多少箱？',
    ].join('\n')

    expect(readableMarkdownPreview(source)).toBe(
      '二、第一类：直接找数 1. 什么叫“直接找数”？ 题目问什么，材料里已经直接写着答案。 2025年，A省粮食产量为820万吨。 苹果有多少箱？',
    )
  })
})
