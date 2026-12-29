import { describe, expect, it } from 'vitest'
import {
  documentSourceType,
  previewSmartDocumentText,
  readingDocumentBlocks,
  saveDocumentDraftBatches,
  smartInsertSeparators,
  splitDocumentText,
  shuffleDocumentItems,
  normalizeDocumentText,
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
  it('keeps already queued counts when an unlimited document save batch fails', async () => {
    const batches: number[][] = []
    const result = await saveDocumentDraftBatches([1, 2, 3, 4, 5], 2, (batch) => {
      batches.push(batch)
      return Promise.resolve(batches.length === 1
        ? { ok: true, savedCount: 0, queuedCount: 2 }
        : { ok: false, savedCount: 0, failedMessage: 'failed' })
    })

    expect(batches).toEqual([[1, 2], [3, 4]])
    expect(result).toEqual({ ok: false, savedCount: 0, queuedCount: 2, failedMessage: 'failed' })
  })

  it('saves beyond the legacy single-task item count without truncation', async () => {
    const batchSizes: number[] = []
    const drafts = Array.from({ length: 2501 }, (_, index) => index)
    const result = await saveDocumentDraftBatches(drafts, 2500, (batch) => {
      batchSizes.push(batch.length)
      return Promise.resolve({ ok: true, savedCount: 0, queuedCount: batch.length })
    })

    expect(batchSizes).toEqual([2500, 1])
    expect(result).toEqual({ ok: true, savedCount: 0, queuedCount: 2501 })
  })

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

  // 中文注释：标题分段的「块是否为空」判定已从 lines.join('\n').trim() 改为 hasMeaningfulLine，
  // 这里锁定判空改写不会造成静默的内容增减。注意标题行本身就在块内，因此正文为空的标题块仍会保留，
  // 判空实际只会丢掉首个标题之前那个纯空白的前置块。
  it('keeps heading blocks even when their body is blank, because the heading line is content', () => {
    const blocks = splitDocumentText(
      '# 空正文\n   \n\t\n\n# 有内容\n正文\n\n# 末块\n收尾',
      'notes.md',
      baseOptions,
    )

    expect(blocks.map((block) => block.title)).toEqual(['空正文', '有内容', '末块'])
    expect(blocks[0].text).toBe('# 空正文')
    expect(blocks[1].text).toContain('正文')
    expect(blocks[2].text).toContain('收尾')
  })

  it('keeps a leading block that appears before the first heading', () => {
    const blocks = splitDocumentText('前言正文\n\n# 第一章\n章内容', 'notes.md', baseOptions)

    expect(blocks).toHaveLength(2)
    expect(blocks[0].text).toContain('前言正文')
    expect(blocks[1].title).toBe('第一章')
  })

  it('drops a whitespace-only leading block before the first heading', () => {
    const blocks = splitDocumentText('   \n\t\n# 第一章\n章内容', 'notes.md', baseOptions)

    expect(blocks).toHaveLength(1)
    expect(blocks[0].title).toBe('第一章')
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

  it('detects image files as OCR sources', () => {
    expect(documentSourceType('scan.JPG')).toBe('image-ocr')
    expect(documentSourceType('page.webp')).toBe('image-ocr')
  })

  it('detects readable document formats and preserves them as long-form blocks', () => {
    expect(documentSourceType('report.docx')).toBe('docx')
    expect(documentSourceType('book.epub')).toBe('epub')
    expect(documentSourceType('article.HTML')).toBe('html')
    const blocks = readingDocumentBlocks('# 标题\n\n完整正文', 'article.html', 'html', '文章')

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ title: '文章', sourceType: 'html', text: '# 标题\n\n完整正文' })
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

  it('keeps punctuation on the limit and Unicode pairs inside bounded document blocks', () => {
    for (const text of ['a'.repeat(80) + '。tail', 'a'.repeat(79) + '😀tail', 'a'.repeat(79) + '\n\ntail']) {
      const blocks = splitDocumentText(text, 'bounded.txt', { ...baseOptions, mode: 'fixed', maxChars: 80 })
      expect(blocks.every((block) => block.text.length <= 80)).toBe(true)
      expect(blocks.every((block) => !/[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/.test(block.text))).toBe(true)
      expect(blocks.map((block) => block.text).join('')).toBe(text.replace(/\n/g, ''))
    }
  })

  it('smart inserts separators between numbered materials without splitting options', () => {
    const result = smartInsertSeparators(
      '1. 第一题\nA. MySQL\nB. Redis\n答案：A\n2. 第二题\nA. 文本\nB. 图片\n答案：B',
      { separator: '---' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.insertedCount).toBe(1)
    expect(result.blocks[0]).toContain('B. Redis')
    expect(result.blocks[0]).toContain('答案：A')
    expect(result.text).toContain('\n---\n2. 第二题')
    expect(result.blockDetails[1].reason).toBe('numbered-title')
  })

  it('smart does not split ordinary ordered steps', () => {
    const result = smartInsertSeparators(
      '操作步骤\n1. 打开页面\n2. 点击保存\n3. 检查提示',
      { smartMode: 'aggressive' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.text).not.toContain('\n---\n')
  })

  it('smart does not split Chinese action steps as separate materials', () => {
    const result = smartInsertSeparators(
      '操作步骤\n一、打开页面\n二、点击保存\n三、检查提示',
      { smartMode: 'aggressive' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.text).not.toContain('\n---\n')
  })

  it('smart keeps question and answer together across blank lines', () => {
    const result = smartInsertSeparators(
      '问题：如何连接 MySQL？\n\n答案：填写连接参数后点击刷新。\n\n问题：如何导入素材？\n\n答案：选择文档或粘贴文本。',
      { separator: '---' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[0]).toContain('答案：填写连接参数后点击刷新。')
    expect(result.blocks[1]).toContain('问题：如何导入素材？')
  })

  it.each(['auto', 'blank'] as const)('keeps blank lines inside fenced code in %s mode', (mode) => {
    const code = '```js\nconst x = 1\n\n```'
    const blocks = splitDocumentText(`前言\n\n${code}\n\n正文`, 'test.md', { ...baseOptions, mode })
    expect(blocks.map((block) => block.text)).toEqual(['前言', code, '正文'])
  })

  it('smart does not split markdown headings inside fenced code', () => {
    const result = smartInsertSeparators(
      '# 第一章\n内容一\n```ts\n# not a heading\nconst value = 1\n```\n# 第二章\n内容二',
      { separator: '---' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[0]).toContain('# not a heading')
    expect(result.text).toContain('\n---\n# 第二章')
  })

  it('requires a matching closing fence before recognizing headings and separators', () => {
    const text = '# 第一章\n正文\n````md\n```\n~~~\n# 代码中的标题\n---\n```` trailing\n# 仍在代码中\n````\n# 第二章\n正文'
    const smart = smartInsertSeparators(text)
    expect(smart.blockCount).toBe(2)
    expect(smart.insertedCount).toBe(1)
    expect(smart.blocks[0]).toContain('# 仍在代码中')
    const headings = splitDocumentText(text, 'fences.md', { ...baseOptions, mode: 'heading' })
    expect(headings.map((block) => block.title)).toEqual(['第一章', '第二章'])
    expect(headings[0].text).toContain('# 代码中的标题')
  })

  it('smart keeps existing separators without counting them as new insertions', () => {
    const result = smartInsertSeparators('第一段\n---\n第二段', { separator: '---' })

    expect(result.blockCount).toBe(2)
    expect(result.insertedCount).toBe(0)
    expect(result.text).toBe('第一段\n---\n第二段')
  })

  it('smart modes control blank and short-title splitting', () => {
    const text = '引言\n短内容\n\n方法\n短内容'
    const conservative = smartInsertSeparators(text, { smartMode: 'conservative' }).blockCount
    const balanced = smartInsertSeparators(text, { smartMode: 'balanced' }).blockCount
    const aggressive = smartInsertSeparators(text, { smartMode: 'aggressive' }).blockCount

    expect(conservative).toBe(1)
    expect(balanced).toBe(1)
    expect(aggressive).toBeGreaterThan(balanced)
  })

  it('smart splits official-document Chinese section levels', () => {
    const result = smartInsertSeparators(
      '一、总体要求\n坚持通用实现，避免写死项目。\n二、工作安排\n先验证规则，再接入界面。',
      { smartMode: 'conservative' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[0]).toContain('总体要求')
    expect(result.blocks[1]).toContain('工作安排')
  })

  it('smart supports Chinese question numbers and circled numbers', () => {
    const result = smartInsertSeparators(
      '第十二题 说明原因\n答案：略\n① 第一项材料\n内容一\n② 第二项材料\n内容二',
      { smartMode: 'conservative' },
    )

    expect(result.blockCount).toBe(3)
    expect(result.blockDetails.map((block) => block.reason)).toEqual([
      'start',
      'numbered-title',
      'numbered-title',
    ])
  })

  it('smart keeps copied pdf soft line breaks in one block', () => {
    const result = smartInsertSeparators(
      '这是一段从 PDF 复制出来的文字\n因为版式原因被拆成多行\n但这些行仍然属于同一条素材',
      { smartMode: 'balanced' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.confidence).toBe('low')
  })

  it('smart keeps natural prose paragraphs together in balanced mode', () => {
    const result = smartInsertSeparators(
      '第一段用于说明背景，文本比较长，但仍然属于同一条素材。\n\n第二段继续补充同一个素材的上下文，不应该因为自然段落被拆开。',
      { smartMode: 'balanced' },
    )

    expect(result.blockCount).toBe(1)
  })

  it('smart protects tables urls dates and decimals from false splitting', () => {
    const result = smartInsertSeparators(
      '数据表\n| 日期 | 倍数 |\n| --- | --- |\n| 2026.06.25 | 1.5 |\nhttps://example.com/a.b\n1.5 倍增长保持稳定',
      { smartMode: 'aggressive' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.text).not.toContain('\n---\n')
  })

  it('smart splits hierarchical numbered headings but keeps decimals inline', () => {
    const result = smartInsertSeparators(
      '1.1 总体要求\n内容一\n1.2 工作安排\n2026.06.25 记录\n1.5 倍增长保持稳定',
      { smartMode: 'conservative' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[1]).toContain('2026.06.25 记录')
    expect(result.blocks[1]).toContain('1.5 倍增长保持稳定')
    expect(result.blockDetails[1].reason).toBe('numbered-title')
  })

  it('smart does not split on roman choice options or measure lines', () => {
    const result = smartInsertSeparators(
      [
        '十二、基期计算怎么快速估算？',
        '考试不用算到小数点后十位。',
        'A. 396',
        'C. 577',
        'I. 增长量大于现期',
        '3.14 圆周率',
        '10 万人',
        '十三、增长率小时，还有一个粗估技巧',
        '后面才是下一节正文。',
      ].join('\n'),
      { smartMode: 'conservative', splitLongBlocks: false },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blockDetails[1]?.reason).toBe('numbered-title')
    expect(result.blocks[0]).toContain('C. 577')
    expect(result.blocks[0]).toContain('I. 增长量大于现期')
    expect(result.blocks[1]).toContain('十三、增长率小时，还有一个粗估技巧')
  })

  it('smart still treats 1.2 分级要求 as a hierarchical heading', () => {
    const result = smartInsertSeparators(
      '一、总体要求\n正文一\n1.2 分级要求\n说明文字',
      { smartMode: 'conservative', splitLongBlocks: false },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[1]).toContain('1.2 分级要求')
    expect(result.blockDetails[1]?.reason).toBe('numbered-title')
  })

  it('smart supports roman numbered sections', () => {
    const result = smartInsertSeparators(
      'I. 背景\n内容一\nII. 方法\n内容二',
      { smartMode: 'conservative' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blockDetails[1].reason).toBe('numbered-title')
  })

  it('smart keeps fullwidth choice options with their question', () => {
    const result = smartInsertSeparators(
      '1. 第一题\n（A）MySQL\n(B) Redis\nC) SQLite\n正确答案：A\n2．第二题\nA 文字\nB 图片\n答案：B',
      { smartMode: 'balanced' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[0]).toContain('（A）MySQL')
    expect(result.blocks[0]).toContain('C) SQLite')
    expect(result.blocks[1]).toContain('A 文字')
    expect(result.blocks[1]).toContain('答案：B')
  })

  it('document import supports smart split mode', () => {
    const blocks = splitDocumentText(
      '材料一：背景信息\n内容一\n材料二：处理方式\n内容二',
      'shenlun.txt',
      {
        ...baseOptions,
        mode: 'smart',
        smartMode: 'balanced',
        sourceType: 'text',
      },
    )

    expect(blocks).toHaveLength(2)
    expect(blocks[0].title).toContain('材料一')
    expect(blocks[1].text).toContain('材料二')
  })

  it('document smart split reuses the same preview result as smart separator insertion', () => {
    const text = '1. 第一题\nA. MySQL\n答案：A\n2. 第二题\nB. Redis\n答案：B'
    const options = {
      ...baseOptions,
      mode: 'smart' as const,
      smartMode: 'balanced' as const,
      sourceType: 'text' as const,
    }
    const preview = previewSmartDocumentText(text, 'questions.txt', options)
    const blocks = splitDocumentText(text, 'questions.txt', options)

    expect(blocks.map((block) => block.text)).toEqual(preview.result.blocks)
    expect(blocks.map((block) => block.text)).toEqual(preview.blocks.map((block) => block.text))
    expect(preview.result.blockDetails[1].reasonLabel).toBe('编号标题')
  })

  it('keeps unsafe runtime document import inputs from crashing split helpers', () => {
    const throwingValue = {
      toString() {
        throw new Error('bad import text')
      },
      valueOf() {
        throw new Error('bad import number')
      },
    }
    const split = splitDocumentText(throwingValue as never, throwingValue as never, {
      ...baseOptions,
      mode: Symbol('bad-mode') as never,
      minChars: throwingValue as never,
      maxChars: Symbol('bad-max') as never,
      separator: throwingValue as never,
      sourceType: Symbol('bad-source') as never,
    })
    const smart = smartInsertSeparators('1. 第一题\n答案：A\n2. 第二题\n答案：B', {
      separator: throwingValue as never,
      minChars: throwingValue as never,
      maxChars: Symbol('bad-max') as never,
    })

    expect(split).toEqual([])
    expect(smart.separator).toBe('---')
    expect(smart.blockCount).toBe(2)
    expect(previewSmartDocumentText('正文', throwingValue as never).blocks[0].sourceLabel).toBe('导入文档')
    expect(shuffleDocumentItems(null as never, throwingValue as never)).toEqual([])
  })

  it('smart handles common real-world regression samples conservatively', () => {
    const samples = [
      {
        name: 'official mixed levels',
        text: '一、总体要求\n围绕通用产品能力建设，优先保障文本拆分稳定可靠。\n（一）执行原则\n规则应保持可解释，用户确认后再应用到素材文本。\n二、保障措施\n补充回归测试，持续约束边界输入不被误拆。',
        mode: 'conservative' as const,
        blocks: 3,
      },
      {
        name: 'interview choice with analysis',
        text: '1. 关于索引的说法正确的是？\nA. 一定更快\nB. 需要结合查询\n答案：B\n解析：索引并非越多越好。\n2. Redis 常见结构有哪些？\nA. String\nB. Hash\n答案：AB',
        mode: 'balanced' as const,
        blocks: 2,
      },
      {
        name: 'pdf soft breaks with url and date',
        text: '材料一：系统说明\n这是一段 PDF 复制文本\n因为版式被拆成多行\nhttps://example.com/doc\n2026.06.25 更新记录\n材料二：处理建议\n保持人工可检查',
        mode: 'balanced' as const,
        blocks: 2,
      },
      {
        name: 'markdown table protected',
        text: '# 数据说明\n| 日期 | 倍数 |\n| --- | --- |\n| 2026.06.25 | 1.5 |\n# 结论\n表格内部不应该被拆坏，后续结论作为独立素材保存。',
        mode: 'conservative' as const,
        blocks: 2,
      },
    ]

    for (const sample of samples) {
      const result = smartInsertSeparators(sample.text, { smartMode: sample.mode })
      expect(result.blockCount, sample.name).toBe(sample.blocks)
      expect(result.warning, sample.name).not.toBe('拆分结果可能过碎，建议检查预览后再应用')
    }
  })

  it('uses deterministic shuffle when seed is fixed', () => {
    const values = [1, 2, 3, 4, 5]

    expect(shuffleDocumentItems(values, 'seed')).toEqual(shuffleDocumentItems(values, 'seed'))
    expect(shuffleDocumentItems(values, 'seed')).not.toEqual(values)
  })

  it('returns the same string when document text is already normalized', () => {
    const ready = '已经是干净正文\n第二行'
    expect(normalizeDocumentText(ready)).toBe(ready)
    expect(normalizeDocumentText('\uFEFF第一行  \r\n第二行\u00a0')).toBe('第一行\n第二行')
  })
})

it('auto splitting ignores headings inside fenced examples when choosing a mode', () => {
  const content = ['导言段落。', '', '~~~markdown', '# 示例标题', '## 仅是代码', '~~~', '', '后续段落。'].join('\n')
  const expected = splitDocumentText(content, 'example.md', { ...baseOptions, mode: 'blank' })
  expect(splitDocumentText(content, 'example.md', baseOptions)).toEqual(expected)
  const withHeading = '# 实际标题\n' + content
  expect(splitDocumentText(withHeading, 'example.md', baseOptions)).toEqual(
    splitDocumentText(withHeading, 'example.md', { ...baseOptions, mode: 'heading' }),
  )
})
