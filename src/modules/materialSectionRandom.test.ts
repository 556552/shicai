import { describe, expect, it } from 'vitest'
import panelSource from './materialSectionRandomPanel.tsx?raw'
import {
  analyzeMaterialSections,
  extractMaterialOutlineHeadings,
  generateMaterialSectionSelection,
  materialSectionExport,
  parseMaterialSectionHeadingRules,
  type MaterialSectionSplitOptions,
} from './materialSectionRandom'

const majorOptions: MaterialSectionSplitOptions = {
  mode: 'major',
  smartMode: 'conservative',
  separator: '---',
}

describe('material section random', () => {
  it('pages large generated result sets through the shared result loader', () => {
    expect(panelSource).toContain('useState(MEDIA_RESULT_PAGE_SIZE)')
    expect(panelSource).toContain('<LoadMoreButton')
    expect(panelSource).toContain('visibleLimit={visibleResultCount}')
    expect(panelSource).toContain('Math.min(results.length, current + MEDIA_RESULT_PAGE_SIZE)')
    expect(panelSource).not.toContain('visibleLimit={results.length}')
  })

  it('extracts the complete heading hierarchy while ignoring fenced examples', () => {
    const headings = extractMaterialOutlineHeadings([
      '# 使用说明',
      '一、总体要求',
      '（一）执行原则',
      '```text',
      '二、代码中的伪标题',
      '```',
      '1.2 分级要求',
    ].join('\n'))

    expect(headings).toEqual([
      { text: '使用说明', level: 1, lineNumber: 1 },
      { text: '一、总体要求', level: 1, lineNumber: 2 },
      { text: '（一）执行原则', level: 2, lineNumber: 3 },
      { text: '1.2 分级要求', level: 2, lineNumber: 7 },
    ])
  })

  it('does not treat Markdown ordered-list items as outline headings', () => {
    const headings = extractMaterialOutlineHeadings([
      '一、操作步骤',
      '1. 打开设置',
      '2) 保存配置',
      '1.2 高级设置',
      '3、补充说明',
    ].join('\n'))

    expect(headings).toEqual([
      { text: '一、操作步骤', level: 1, lineNumber: 1 },
      { text: '1.2 高级设置', level: 2, lineNumber: 4 },
      { text: '3、补充说明', level: 1, lineNumber: 5 },
    ])
  })

  it('does not treat choice options or percentage notes as outline headings', () => {
    const headings = extractMaterialOutlineHeadings([
      '十二、基期计算怎么快速估算？',
      '考试不用算到小数点后十位。',
      'A. 396',
      'B. 498',
      'C. 577',
      'D. 635',
      '直接选 B。',
      '12.5% = 1/8',
      '33.3%左右 ≈ 1/3',
      '十三、增长率小时，还有一个粗估技巧',
      'I. 先看增长方向',
      'II. 再估算幅度',
      'V. 结论',
      '1.2 分级要求',
    ].join('\n'))

    expect(headings.map((heading) => heading.text)).toEqual([
      '十二、基期计算怎么快速估算？',
      '十三、增长率小时，还有一个粗估技巧',
      'I. 先看增长方向',
      'II. 再估算幅度',
      'V. 结论',
      '1.2 分级要求',
    ])
  })

  it('does not treat roman options, circled answers, or measure phrases as headings', () => {
    const headings = extractMaterialOutlineHeadings([
      '十二、基期计算怎么快速估算？',
      'I. 增长量大于现期',
      'II. Both A and C',
      'IV. 只有①②',
      'i. 增长量',
      '① 396',
      '② 正确',
      '①正确',
      '（1）577',
      '（2）正确',
      '3.14 圆周率',
      '1.08 约等于 1',
      '2.5 万人',
      '10 万人',
      '20 个',
      '3 种方法',
      '99 分',
      '537 ÷ 1.082',
      '1.2.3 发布说明',
      '24.12.25 记录',
      '两、注意误差',
      'I. 先看增长方向',
      'II. 再估算幅度',
      'V. 结论',
      'X. 附录',
      '① 第一项材料',
      '1.2 分级要求',
      '3、补充说明',
      '十三、增长率小时，还有一个粗估技巧',
    ].join('\n'))

    expect(headings.map((heading) => heading.text)).toEqual([
      '十二、基期计算怎么快速估算？',
      'I. 先看增长方向',
      'II. 再估算幅度',
      'V. 结论',
      'X. 附录',
      '① 第一项材料',
      '1.2 分级要求',
      '3、补充说明',
      '十三、增长率小时，还有一个粗估技巧',
    ])
  })

  it('does not treat isolated numeric answers or measure lines as headings', () => {
    const headings = extractMaterialOutlineHeadings([
      '一、例题',
      'C. 577',
      'D. 635',
      '（C）增长量',
      'I. 396',
      '1.5 倍增长保持稳定',
      '12.5 = 1/8',
      '二、总结',
    ].join('\n'))

    expect(headings.map((heading) => heading.text)).toEqual([
      '一、例题',
      '二、总结',
    ])
  })

  it('keeps headings hidden until a valid longer closing fence', () => {
    const headings = extractMaterialOutlineHeadings([
      '~~~text',
      '一、代码中的标题',
      '~~~not-a-close',
      '二、仍在代码中',
      '~~~~',
      '三、正文标题',
    ].join('\n'))

    expect(headings).toEqual([{ text: '三、正文标题', level: 1, lineNumber: 6 }])
  })

  it('stops outline extraction at the configured safety limit', () => {
    const source = Array.from({ length: 100 }, (_, index) => `## 标题 ${index + 1}`).join('\n')
    expect(extractMaterialOutlineHeadings(source, 12)).toHaveLength(12)
  })

  it('keeps nested Chinese headings inside their major section', () => {
    const analysis = analyzeMaterialSections(
      '一、总体要求\n正文一\n（一）执行原则\n原则正文\n二、保障措施\n正文二',
      majorOptions,
    )

    expect(analysis.sections).toHaveLength(2)
    expect(analysis.sections[0].text).toContain('（一）执行原则')
    expect(analysis.sections[0].text).toContain('原则正文')
    expect(analysis.sections[1].title).toBe('二、保障措施')
    expect(analysis.headingLabel).toBe('中文大标题')
  })

  it('can expose every smart heading when requested', () => {
    const analysis = analyzeMaterialSections(
      '一、总体要求\n正文一\n（一）执行原则\n原则正文\n二、保障措施\n正文二',
      { ...majorOptions, mode: 'all' },
    )

    expect(analysis.sections).toHaveLength(3)
    expect(analysis.sections[1].title).toBe('（一）执行原则')
  })

  it('stores readable titles without leftover markdown markers', () => {
    const analysis = analyzeMaterialSections(
      [
        '当然可以。这张图里的三个小题型——**直接找数、简单加减计算、排序类**——',
        '# 一、先认识这三种题到底在考什么',
        '正文一',
        '# 二、第一类：直接找数',
        '正文二',
      ].join('\n'),
      majorOptions,
    )

    expect(analysis.sections[0].title).toBe('当然可以。这张图里的三个小题型——直接找数、简单加减计算、排序类——')
    expect(analysis.sections[1].title).toBe('一、先认识这三种题到底在考什么')
    expect(analysis.sections[1].text).toContain('# 一、先认识这三种题到底在考什么')
  })

  it('uses repeated markdown depth below a single document title', () => {
    const analysis = analyzeMaterialSections(
      '# 使用说明\n导言\n## 第一部分\n正文一\n### 注意事项\n说明\n## 第二部分\n正文二',
      majorOptions,
    )

    expect(analysis.sections).toHaveLength(3)
    expect(analysis.sections[0].reasonLabel).toBe('前置内容')
    expect(analysis.sections[1].text).toContain('### 注意事项')
    expect(analysis.sections[2].title).toBe('第二部分')
    expect(analysis.headingLabel).toBe('Markdown H2')
  })

  it('does not split a long major section by character count', () => {
    const longText = '这是需要保留在同一标题下的长正文。'.repeat(300)
    const analysis = analyzeMaterialSections(
      `一、第一部分\n${longText}\n二、第二部分\n正文二`,
      majorOptions,
    )

    expect(analysis.sections).toHaveLength(2)
    expect(analysis.sections[0].text).toContain(longText)
  })

  it('supports exact custom separators without splitting fenced code', () => {
    const analysis = analyzeMaterialSections(
      '第一段\n---\n```text\n---\n```\n第二段\n---\n第三段',
      { ...majorOptions, mode: 'separator' },
    )

    expect(analysis.sections).toHaveLength(3)
    expect(analysis.sections[1].text).toContain('```text\n---\n```')
  })

  it.each(['```', '~~~', '```` trailing'])('keeps %s inside a longer code fence when splitting sections', (innerFence) => {
    const code = ['````markdown', innerFence, '---', '代码里的分隔符', '````'].join('\n')
    const analysis = analyzeMaterialSections(`前言\n${code}\n---\n正文`, { ...majorOptions, mode: 'separator' })
    expect(analysis.sections.map((section) => section.text)).toEqual([`前言\n${code}`, '正文'])
  })

  it('keeps custom heading matches inside a longer fence as code', () => {
    const parsed = parseMaterialSectionHeadingRules('1|模块标题|^\\[模块(?:A|B)\\]$')
    const code = ['````markdown', '~~~', '[模块B]', '~~~', '````'].join('\n')
    const analysis = analyzeMaterialSections(`[模块A]\n正文一\n${code}\n[模块B]\n正文二`, {
      ...majorOptions, customHeadingRules: parsed.rules,
    })
    expect(analysis.sections).toHaveLength(2)
    expect(analysis.sections[0].text).toContain(code)
    expect(analysis.sections[1].text).toBe('[模块B]\n正文二')
  })

  it('adds configurable heading boundaries while protecting fenced code', () => {
    const parsed = parseMaterialSectionHeadingRules('1|模块标题|^\\[模块(?:A|B)\\]$')
    const analysis = analyzeMaterialSections(
      '说明\n[模块A]\n正文一\n```text\n[模块B]\n```\n[模块B]\n正文二',
      { ...majorOptions, customHeadingRules: parsed.rules },
    )

    expect(parsed.errors).toEqual([])
    expect(analysis.sections).toHaveLength(3)
    expect(analysis.sections[1].text).toContain('```text\n[模块B]\n```')
    expect(analysis.sections[2].title).toBe('[模块B]')
    expect(analysis.headingLabel).toBe('自定义 · 模块标题')
  })

  it('reports malformed configurable heading rules without executing them', () => {
    const parsed = parseMaterialSectionHeadingRules('0|错误层级|^A\n1|无效正则|[')

    expect(parsed.rules).toEqual([])
    expect(parsed.errors).toHaveLength(2)
  })

  it('rejects unsafe configurable heading rules before execution', () => {
    const parsed = parseMaterialSectionHeadingRules('1|危险规则|^(a+)+$')
    const analysis = analyzeMaterialSections('说明\nZZZZ\n正文', {
      ...majorOptions,
      mode: 'all',
      customHeadingRules: [{ id: 'unsafe', name: '危险规则', level: 1, pattern: '^(Z+)+$' }],
    })

    expect(parsed.rules).toEqual([])
    expect(parsed.errors).toEqual(['第 1 行正则表达式存在高风险重复匹配'])
    expect(analysis.sections).toHaveLength(1)
  })

  it('exports generated sections as text, JSON, and spreadsheet-safe CSV', () => {
    const sections = analyzeMaterialSections(
      '一、第一部分\n包含,逗号\n二、第二部分\n正文二',
      majorOptions,
    ).sections

    expect(materialSectionExport(sections, 'txt', 7, '样例').content).toContain('\n\n---\n\n')
    const json = JSON.parse(materialSectionExport(sections, 'json', 7, '样例').content) as {
      results: unknown[]
    }
    expect(json.results).toHaveLength(2)
    expect(materialSectionExport(sections, 'csv', 7, '样例').content).toContain('"一、第一部分')
  })

  it('uses the existing engine for deterministic no-repeat selections', () => {
    const sections = analyzeMaterialSections(
      '一、第一部分\n正文一\n二、第二部分\n正文二\n三、第三部分\n正文三',
      majorOptions,
    ).sections
    const first = generateMaterialSectionSelection(sections, 2, false, 'fixed-seed')
    const second = generateMaterialSectionSelection(sections, 2, false, 'fixed-seed')

    expect(first.itemIds).toEqual(second.itemIds)
    expect(new Set(first.itemIds).size).toBe(2)
    expect(first.meta.engine).toBe('client')
    expect(first.meta.weightMode).toBe('equal')
  })
})
