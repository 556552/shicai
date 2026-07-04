import { describe, expect, it } from 'vitest'
import {
  documentSourceType,
  previewSmartDocumentText,
  smartInsertSeparators,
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

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('document import splitting', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('splits by custom separator', () => {
    const blocks = splitDocumentText('A\n---\nB\n---\nC', 'items.txt', {
      ...baseOptions,
      mode: 'separator',
    })

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(blocks.map((block) => block.text)).toEqual(['A', 'B', 'C'])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps pdf page source labels', () => {
    const blocks = splitDocumentText('第一页\f第二页', 'scan.pdf', {
      ...baseOptions,
      mode: 'page',
      sourceType: 'pdf-text',
    })

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(blocks.map((block) => block.pageNumber)).toEqual([1, 2])
    expect(blocks[0].sourceLabel).toContain('第 1 页')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('detects image files as OCR sources', () => {
    expect(documentSourceType('scan.JPG')).toBe('image-ocr')
    expect(documentSourceType('page.webp')).toBe('image-ocr')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('splits long blocks at readable boundaries', () => {
    const text = '第一段内容很长，需要在可读边界切开。'.repeat(12)
    const blocks = splitDocumentText(text, 'long.txt', {
      ...baseOptions,
      mode: 'fixed',
      maxChars: 80,
    })

    expect(blocks.length).toBeGreaterThan(1)
    // 中文注释：是什么：every 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 every 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(blocks.every((block) => block.text.length <= 80)).toBe(true)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart does not split ordinary ordered steps', () => {
    const result = smartInsertSeparators(
      '操作步骤\n1. 打开页面\n2. 点击保存\n3. 检查提示',
      { smartMode: 'aggressive' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.text).not.toContain('\n---\n')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart does not split Chinese action steps as separate materials', () => {
    const result = smartInsertSeparators(
      '操作步骤\n一、打开页面\n二、点击保存\n三、检查提示',
      { smartMode: 'aggressive' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.text).not.toContain('\n---\n')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart keeps question and answer together across blank lines', () => {
    const result = smartInsertSeparators(
      '问题：如何连接 MySQL？\n\n答案：填写连接参数后点击刷新。\n\n问题：如何导入素材？\n\n答案：选择文档或粘贴文本。',
      { separator: '---' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[0]).toContain('答案：填写连接参数后点击刷新。')
    expect(result.blocks[1]).toContain('问题：如何导入素材？')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart does not split markdown headings inside fenced code', () => {
    const result = smartInsertSeparators(
      '# 第一章\n内容一\n```ts\n# not a heading\nconst value = 1\n```\n# 第二章\n内容二',
      { separator: '---' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[0]).toContain('# not a heading')
    expect(result.text).toContain('\n---\n# 第二章')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart keeps existing separators without counting them as new insertions', () => {
    const result = smartInsertSeparators('第一段\n---\n第二段', { separator: '---' })

    expect(result.blockCount).toBe(2)
    expect(result.insertedCount).toBe(0)
    expect(result.text).toBe('第一段\n---\n第二段')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart modes control blank and short-title splitting', () => {
    const text = '引言\n短内容\n\n方法\n短内容'
    const conservative = smartInsertSeparators(text, { smartMode: 'conservative' }).blockCount
    const balanced = smartInsertSeparators(text, { smartMode: 'balanced' }).blockCount
    const aggressive = smartInsertSeparators(text, { smartMode: 'aggressive' }).blockCount

    expect(conservative).toBe(1)
    expect(balanced).toBe(1)
    expect(aggressive).toBeGreaterThan(balanced)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart splits official-document Chinese section levels', () => {
    const result = smartInsertSeparators(
      '一、总体要求\n坚持通用实现，避免写死项目。\n二、工作安排\n先验证规则，再接入界面。',
      { smartMode: 'conservative' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blocks[0]).toContain('总体要求')
    expect(result.blocks[1]).toContain('工作安排')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart supports Chinese question numbers and circled numbers', () => {
    const result = smartInsertSeparators(
      '第十二题 说明原因\n答案：略\n① 第一项材料\n内容一\n② 第二项材料\n内容二',
      { smartMode: 'conservative' },
    )

    expect(result.blockCount).toBe(3)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(result.blockDetails.map((block) => block.reason)).toEqual([
      'start',
      'numbered-title',
      'numbered-title',
    ])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart keeps copied pdf soft line breaks in one block', () => {
    const result = smartInsertSeparators(
      '这是一段从 PDF 复制出来的文字\n因为版式原因被拆成多行\n但这些行仍然属于同一条素材',
      { smartMode: 'balanced' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.confidence).toBe('low')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart keeps natural prose paragraphs together in balanced mode', () => {
    const result = smartInsertSeparators(
      '第一段用于说明背景，文本比较长，但仍然属于同一条素材。\n\n第二段继续补充同一个素材的上下文，不应该因为自然段落被拆开。',
      { smartMode: 'balanced' },
    )

    expect(result.blockCount).toBe(1)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart protects tables urls dates and decimals from false splitting', () => {
    const result = smartInsertSeparators(
      '数据表\n| 日期 | 倍数 |\n| --- | --- |\n| 2026.06.25 | 1.5 |\nhttps://example.com/a.b\n1.5 倍增长保持稳定',
      { smartMode: 'aggressive' },
    )

    expect(result.blockCount).toBe(1)
    expect(result.text).not.toContain('\n---\n')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('smart supports roman numbered sections', () => {
    const result = smartInsertSeparators(
      'I. 背景\n内容一\nII. 方法\n内容二',
      { smartMode: 'conservative' },
    )

    expect(result.blockCount).toBe(2)
    expect(result.blockDetails[1].reason).toBe('numbered-title')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(blocks.map((block) => block.text)).toEqual(preview.result.blocks)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(blocks.map((block) => block.text)).toEqual(preview.blocks.map((block) => block.text))
    expect(preview.result.blockDetails[1].reasonLabel).toBe('编号标题')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps unsafe runtime document import inputs from crashing split helpers', () => {
    const throwingValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('bad import text')
      },
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('uses deterministic shuffle when seed is fixed', () => {
    const values = [1, 2, 3, 4, 5]

    expect(shuffleDocumentItems(values, 'seed')).toEqual(shuffleDocumentItems(values, 'seed'))
    expect(shuffleDocumentItems(values, 'seed')).not.toEqual(values)
  })
})
