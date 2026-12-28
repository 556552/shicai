import { describe, expect, it } from 'vitest'
import {
  DISPLAY_ALGORITHM_VERSION,
  buildPendingDisplayItem,
  buildDisplayItem,
  compareDisplayAlgorithms,
  displayCopyText,
  displayVisibleCopyText,
  displayOutlineMode,
  displayModeLabel,
  forcedMarkdownDisplayConfig,
  markdownFallbackNotice,
  markdownRenderDecision,
  normalizeDisplayConfig,
  resolveResultDisplayMode,
  richTextPreviewMarkdownConfig,
  shouldRenderMarkdownDisplay,
  summarizeDisplayQuality,
  visibleRawText,
  type DisplayInput,
} from './displayEngine'
import { DISPLAY_FIXTURES } from './displayFixtures'
import { hasMermaidSignal, isStandaloneMermaidSource, readableMarkdownTitle } from './markdownUtils'

const rendererSourceFiles = import.meta.glob<string>('./{resultView,MarkdownDisplay}.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const item = (text: string, extra: Partial<DisplayInput> = {}) =>
  buildDisplayItem({
    id: extra.id ?? 'fixture',
    index: extra.index ?? 0,
    text,
    itemType: extra.itemType ?? 'text',
    title: extra.title,
    assetCount: extra.assetCount,
    missing: extra.missing,
    config: extra.config,
  })

describe('display engine', () => {
  it('classifies the golden display fixture library', () => {
    for (const fixture of DISPLAY_FIXTURES) {
      const display = buildDisplayItem(fixture.input)
      expect(display.kind, fixture.name).toBe(fixture.expectedKind)
      if (fixture.expectedMode) {
        expect(display.preferredMode, fixture.name).toBe(fixture.expectedMode)
      }
    }
  })

  it('deduplicates plain title and body', () => {
    const display = item('知识库', { title: '知识库' })

    expect(display.kind).toBe('plain')
    expect(display.duplicateBody).toBe(true)
    expect(display.body).toBe('知识库')
    expect(visibleRawText(display)).toBe('知识库')
  })

  it('extracts structured Chinese business fields', () => {
    const source = '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习'
    const display = item(source)

    expect(display.kind).toBe('structured')
    expect(display.title).toBe('33 知识库')
    expect(display.fields.map((field) => field.label)).toContain('编号')
    expect(display.fields.map((field) => field.label)).toContain('动作')
    expect(display.duplicateBody).toBe(true)
    expect(display.body).toBe(source)
    expect(displayCopyText(display)).toBe(source)
    expect(displayVisibleCopyText(display)).toBe(source)
  })

  it('recognizes tabular data without forcing business field labels', () => {
    const display = item('编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库')

    expect(display.kind).toBe('table')
    expect(display.fields.length).toBeGreaterThanOrEqual(4)
    expect(display.quality.score).toBeGreaterThan(60)
  })

  it('keeps code and JSON in raw body instead of structured chips', () => {
    const display = item('{"name":"demo","items":[1,2,3]}')

    expect(display.kind).toBe('code')
    expect(display.fields).toEqual([])
    expect(display.body).toContain('"items"')
  })

  it('keeps long titled narratives readable before raw expansion', () => {
    const display = item([
      '五、状态',
      '状态流转说明：待提交、待审核、已通过、已驳回和已归档。',
      '这里继续补充各状态的触发条件、处理人、处理时间和异常回退方式。',
      '这类内容应该按长文本展示，而不是只显示标题后把正文全部折叠。',
    ].join('\n').repeat(3))

    expect(display.kind).toBe('longText')
    expect(display.duplicateBody).toBe(true)
    expect(display.body).toContain('状态流转说明')
    expect(display.preferredMode).toBe('reader')
  })

  it('applies group display config for labels and raw fallback', () => {
    const display = item('1 备份 校验 报告', {
      config: {
        defaultMode: 'raw',
        fieldLabels: ['编号', '模块', '动作', '产物'],
        actionWords: ['校验'],
        resultWords: ['生成'],
      },
    })

    expect(display.preferredMode).toBe('raw')
    expect(display.fields.map((field) => field.label)).toContain('产物')
  })

  it('normalizes versioned presets, field mappings, and template copy text', () => {
    const config = normalizeDisplayConfig({
      presetId: 'workflow',
      fieldMappings: [
        { index: 0, label: '编号' },
        { index: 1, label: '模块' },
        { index: 2, label: '动作' },
        { index: 3, label: '结果' },
      ],
      templates: {
        title: '{{编号}} {{模块}}',
        copy: '{{编号}} {{模块}} - {{动作}} -> {{结果}}',
      },
    })
    const display = item('9 风险管理 登记风险 形成风险台账', { config })

    expect(config.version).toBe(6)
    expect(config.presetId).toBe('workflow')
    expect(display.title).toBe('9 风险管理')
    expect(displayCopyText(display, config)).toBe('9 风险管理 - 登记风险 -> 形成风险台账')
    expect(display.rules.some((rule) => rule.id === 'field-mappings')).toBe(true)
  })

  it('detects markdown and Mermaid rendering candidates with configurable limits', () => {
    const mermaid = '```mermaid\nflowchart TD\n  A --> B\n```'
    const display = item(mermaid)

    expect(display.kind).toBe('code')
    expect(display.preferredMode).toBe('reader')
    expect(display.body).toContain('flowchart TD')
    expect(shouldRenderMarkdownDisplay(display.body, display.kind)).toBe(true)
    expect(shouldRenderMarkdownDisplay(display.body, display.kind, { enabled: false })).toBe(false)
    expect(shouldRenderMarkdownDisplay(display.body, display.kind, { maxRenderChars: 1000 })).toBe(true)
    expect(shouldRenderMarkdownDisplay(display.body.repeat(1000), display.kind, { maxRenderChars: 1000 })).toBe(false)
    expect(displayCopyText(display)).toBe(mermaid)
    expect(displayVisibleCopyText(display)).toBe('flowchart TD\n  A --> B')
  })

  it('keeps lossless copy as source while visible copy drops command fences', () => {
    const source = '```bash\nunset DEMO_API_KEY\nexport DEMO_MODEL="demo"\n```'
    const display = item(source)
    expect(displayCopyText(display)).toBe(source)
    expect(displayVisibleCopyText(display)).toBe('unset DEMO_API_KEY\nexport DEMO_MODEL="demo"')
  })

  it('does not report a complete scrollable Markdown reader as clipped or too narrow', () => {
    const source = [
      '# 接雨水',
      '',
      '完整讲解。'.repeat(100),
      '',
      '```text',
      'height = [0,1,0,2,1,0,1,3,2,1,2,1]',
      '```',
    ].join('\n')
    const display = item(source, { config: { featureFlags: { visualScoring: true } } })

    expect(display.kind).toBe('longText')
    expect(display.preferredMode).toBe('reader')
    expect(display.quality.score).toBeGreaterThanOrEqual(75)
    expect(display.riskFlags).not.toContain('body_too_long')
    expect(display.riskFlags).not.toContain('too_narrow')
    expect(display.riskFlags).not.toContain('important_text_clipped')
  })

  it('keeps standalone fenced source classified as code', () => {
    const display = item('```java\nclass Warehouse {}\n```')

    expect(display.kind).toBe('code')
    expect(display.body).toContain('class Warehouse')
  })

  it('accepts CommonMark closing fences that are longer than their opening fence', () => {
    expect(item('```java\nclass Warehouse {}\n````').kind).toBe('code')
    expect(item('~~~text\n库存记录\n~~~~~').kind).toBe('code')
  })

  it('keeps a dominant fenced implementation as code when it has a short introduction', () => {
    const implementation = Array.from({ length: 120 }, (_, index) => `const value${index} = ${index};`).join('\n')
    expect(item(`下面是完整实现：\n\n\`\`\`ts\n${implementation}\n\`\`\``).kind).toBe('code')
  })

  it('detects standalone Mermaid with leading comments but avoids loading renderers eagerly', () => {
    const mermaid = '%% comment\nflowchart TD\n  A --> B'

    expect(hasMermaidSignal(mermaid)).toBe(true)
    expect(isStandaloneMermaidSource(mermaid)).toBe(true)
    expect(hasMermaidSignal('~~~mmd\nkanban\n  todo[待处理]\n~~~')).toBe(true)
    expect(isStandaloneMermaidSource('architecture-beta\n  service db(database)[数据库]')).toBe(true)
    expect(isStandaloneMermaidSource('info')).toBe(true)
    expect(isStandaloneMermaidSource('sequenceDiagram;A->>B: 请求')).toBe(true)
    expect(isStandaloneMermaidSource('ishikawa-beta\n  root((问题))')).toBe(true)
    expect(isStandaloneMermaidSource('swimlane-beta\n  lane User')).toBe(true)
    expect(isStandaloneMermaidSource('treeView-beta\n  root')).toBe(true)
    expect(hasMermaidSignal('graph paper summary')).toBe(false)
    for (const code of [
      'info.getDept()',
      'info = getInfo()',
      'sequenceDiagram.getValue()',
      'classDiagram::build()',
      'stateDiagram-v2.reset()',
      'erDiagram[0]',
      'gantt()',
      'C4Context.builder()',
    ]) {
      expect(hasMermaidSignal(code)).toBe(false)
      expect(isStandaloneMermaidSource(code)).toBe(false)
    }
  })

  it('routes math-only content and rich Markdown through the shared renderer', () => {
    expect(shouldRenderMarkdownDisplay('\\[x=\\frac{1}{2}\\]', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('r_1 + r_2', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('\\sum_{i=1}^{n} a_i', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('a \\times b', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('boxed{r_1 + r_2 + r_1r_2}', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('答案是 **B**', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('<details><summary>说明</summary>内容</details>', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('普通纯文本', 'plain')).toBe(false)
    expect(shouldRenderMarkdownDisplay('<script>示例代码</script>', 'plain')).toBe(false)
    expect(shouldRenderMarkdownDisplay('一、总体要求\n\n坚持通用实现，避免写死项目。', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('x² + ½', 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay([
      '当然可以。这张图讲的是图形推理里最基础的送分题。',
      '',
      '先看第一问在问什么。',
      '',
      '再回到材料里找对应的年份。',
    ].join('\n'), 'plain')).toBe(true)
    expect(shouldRenderMarkdownDisplay('普通纯文本', 'longText', { autoDetect: true }, { allowComplex: true })).toBe(true)
    expect(markdownFallbackNotice(markdownRenderDecision('普通纯文本', 'plain'))).toBeNull()
    expect(markdownFallbackNotice(markdownRenderDecision('第一行\n第二行\n第三行', 'plain'))).toEqual({ message: '', canForce: true })
    expect(markdownFallbackNotice(markdownRenderDecision(
      Array.from({ length: 2100 }, (_, index) => `- 第 ${index + 1} 项`).join('\n'),
      'longText',
      { maxRenderChars: 100_000 },
    ))).toEqual({
      message: '正文结构较复杂，已显示完整原文。',
      canForce: true,
    })
  })

  it('falls back before automatic Markdown rendering exceeds its safe complexity budget', () => {
    const source = Array.from({ length: 2100 }, (_, index) => `- 第 ${index + 1} 项`).join('\n')
    const decision = markdownRenderDecision(source, 'longText', { maxRenderChars: 100_000 })

    expect(decision).toEqual({ render: false, reason: 'complexity', canForce: true })
    expect(markdownRenderDecision(source, 'longText', { maxRenderChars: 100_000 }, { allowComplex: true }).render).toBe(true)
    expect(markdownRenderDecision(source, 'longText', { maxRenderChars: 1000 })).toEqual({ render: false, reason: 'max_chars', canForce: false })
  })

  it('also budgets dense inline formulas, wide tables, and raw HTML nodes', () => {
    const inlineMath = Array.from({ length: 600 }, () => '$x$').join(' ')
    const wideTable = `|${Array.from({ length: 2100 }, () => '值').join('|')}|\n|${Array.from({ length: 2100 }, () => '---').join('|')}|`
    const rawHtml = Array.from({ length: 1100 }, () => '<mark>值</mark>').join('')

    for (const source of [inlineMath, wideTable, rawHtml]) {
      expect(markdownRenderDecision(source, 'longText', { maxRenderChars: 100_000 })).toEqual({
        render: false,
        reason: 'complexity',
        canForce: true,
      })
    }
  })

  it('does not offer Markdown forcing for unsupported long plain text', () => {
    const source = '普通正文。'.repeat(220_000)

    expect(markdownRenderDecision(source, 'longText', { maxRenderChars: 2_000_000 })).toEqual({
      render: false,
      reason: 'unsupported',
      canForce: false,
    })
  })

  it('never renders an oversized single math expression', () => {
    const source = `$${'x+'.repeat(7000)}x$`
    const bracketedSource = `\\(${'x+'.repeat(7000)}x\\)`

    for (const mathSource of [source, bracketedSource]) {
      expect(markdownRenderDecision(mathSource, 'longText', { maxRenderChars: 100_000 })).toEqual({
        render: false,
        reason: 'complexity',
        canForce: false,
      })
      expect(markdownRenderDecision(mathSource, 'longText', { maxRenderChars: 100_000 }, { allowComplex: true })).toEqual({
        render: false,
        reason: 'complexity',
        canForce: false,
      })
    }
  })

  it('keeps an absolute node budget when complex Markdown is forced', () => {
    const sources = [
      '- 列表项\n'.repeat(13000),
      '普通段落\n\n'.repeat(7000),
      '`x` '.repeat(7000),
      '*x* '.repeat(7000),
      Array.from({ length: 2100 }, () => '$x$').join(' '),
    ]

    for (const source of sources) {
      expect(markdownRenderDecision(source, 'mixed', { maxRenderChars: 1_000_000 })).toEqual({
        render: false,
        reason: 'complexity',
        canForce: false,
      })
      expect(markdownRenderDecision(source, 'mixed', { maxRenderChars: 1_000_000 }, { allowComplex: true, force: true })).toEqual({
        render: false,
        reason: 'complexity',
        canForce: false,
      })
    }
  })

  it('keeps mixed Markdown as one readable body instead of extracting broken fields', () => {
    const source = [
      '您好！这张图讲的是**图形推理**。',
      '# 一、观察组成',
      '> 先看图里有什么。',
      '## 二、寻找规律',
    ].join('\n')
    const display = item(source, { itemType: 'mixed', assetCount: 1, title: source.split('\n')[0] })

    expect(display.kind).toBe('mixed')
    expect(display.fields).toEqual([])
    expect(display.body).toBe(source)
    expect(display.rawText).toBe(source)
    expect(display.title).toBe('您好！这张图讲的是图形推理。')
    expect(shouldRenderMarkdownDisplay(display.body, display.kind)).toBe(true)
    expect(readableMarkdownTitle('## **图形推理** [详情](https://example.com)')).toBe('图形推理 详情')
    expect(readableMarkdownTitle('build__value')).toBe('build__value')
  })

  it('reflows legacy text items with image assets without rewriting stored data', () => {
    const source = '您好！这张图讲的是**图形推理**。\n# 一、观察组成\n> 先看图里有什么。'

    for (const itemType of ['text', 'mixed'] as const) {
      const display = item(source, {
        itemType,
        assetCount: 1,
        title: '您好！这张图讲的是**图形推理',
        config: { version: 4, presetId: 'media', markdown: { maxRenderChars: 30000 } },
      })

      expect(display.kind).toBe('mixed')
      expect(display.fields).toEqual([])
      expect(display.body).toBe(source)
      expect(display.rawText).toBe(source)
      expect(display.title).toBe('您好！这张图讲的是图形推理')
      expect(display.diagnostics.algorithmVersion).toBe(DISPLAY_ALGORITHM_VERSION)
      expect(shouldRenderMarkdownDisplay(display.body, display.kind)).toBe(true)
    }
  })

  it('renders mixed material detail Markdown despite legacy display restrictions', () => {
    const config = richTextPreviewMarkdownConfig({
      enabled: false,
      autoDetect: false,
      maxRenderChars: 1000,
    })
    const source = '# **黑白球图形的对称性**\n\n完整图文说明。'

    expect(config).toMatchObject({ enabled: true, autoDetect: true, maxRenderChars: 1000 })
    expect(shouldRenderMarkdownDisplay(source, 'mixed', config)).toBe(true)
    expect(forcedMarkdownDisplayConfig({ enabled: false, autoDetect: false, maxRenderChars: 1200 })).toMatchObject({
      enabled: true,
      autoDetect: true,
      maxRenderChars: 1200,
    })
  })

  it('normalizes configurable outline modes while preserving legacy booleans', () => {
    expect(normalizeDisplayConfig({ reader: {} }).reader.outlineMode).toBe('auto')
    expect(normalizeDisplayConfig({ presetId: 'exam' }).reader.outlineMode).toBe('always')
    expect(normalizeDisplayConfig({ presetId: 'longform' }).reader.outlineMode).toBe('always')
    expect(normalizeDisplayConfig({ reader: { showOutline: true } }).reader.outlineMode).toBe('always')
    expect(normalizeDisplayConfig({ reader: { showOutline: false } }).reader.outlineMode).toBe('off')
    expect(displayOutlineMode({ outlineMode: 'off', showOutline: true })).toBe('off')
    expect(normalizeDisplayConfig({ reader: {} }).reader.linkify).toBe(true)
    expect(normalizeDisplayConfig({ reader: { linkify: false } }).reader.linkify).toBe(false)
  })

  it('keeps legacy mixed Markdown while removing only its repeated title line', () => {
    const source = [
      '您好！ 😊',
      '',
      '# **黑白球图形的对称性**',
      '',
      '我继续按照您喜欢的方式讲解。',
    ].join('\n')
    const legacyMarkdownConfig = { enabled: false, autoDetect: false, maxRenderChars: 1000 }
    const display = item(source, {
      itemType: 'mixed',
      assetCount: 1,
      title: '您好！😊',
      config: { markdown: legacyMarkdownConfig },
    })

    expect(display.kind).toBe('mixed')
    expect(display.fields).toEqual([])
    expect(display.duplicateBody).toBe(true)
    expect(display.body).toBe(source)
    expect(display.rawText).toBe(source)
    expect(shouldRenderMarkdownDisplay(
      display.body,
      display.kind,
      richTextPreviewMarkdownConfig(legacyMarkdownConfig),
    )).toBe(true)
  })

  it('migrates only the legacy Markdown default to the long-form rendering budget', () => {
    expect(normalizeDisplayConfig({ version: 4, markdown: { maxRenderChars: 30000 } }).markdown.maxRenderChars).toBe(8 * 1024 * 1024)
    expect(normalizeDisplayConfig({ version: 5, markdown: { maxRenderChars: 500000 } }).markdown.maxRenderChars).toBe(8 * 1024 * 1024)
    expect(normalizeDisplayConfig({ version: 6, markdown: { maxRenderChars: 30000 } }).markdown.maxRenderChars).toBe(30000)
    expect(normalizeDisplayConfig({
      defaultMode: 'document',
      markdown: { highlightCode: false, showLineNumbers: false, showCodeHeader: false, maxHighlightChars: 1200 },
    })).toMatchObject({
      defaultMode: 'document',
      markdown: { highlightCode: false, showLineNumbers: false, showCodeHeader: false, maxHighlightChars: 1200 },
    })
    expect(displayModeLabel('document')).toBe('连续阅读')
  })

  it('keeps markdown and Mermaid renderers out of the eager result view graph', () => {
    const resultViewSource = rendererSourceFiles['./resultView.tsx'] ?? ''
    const markdownSource = rendererSourceFiles['./MarkdownDisplay.tsx'] ?? ''

    expect(resultViewSource).not.toContain("from './MarkdownDisplay'")
    expect(resultViewSource).toContain("import('./MarkdownDisplay')")
    expect(resultViewSource).not.toContain("from './DisplayLinkifiedText'")
    expect(resultViewSource).toContain("import('./DisplayLinkifiedText')")
    expect(markdownSource).not.toContain("from 'mermaid'")
    expect(markdownSource).toContain("import('mermaid')")
  })

  it('ignores unsafe runtime display mapping numbers', () => {
    const throwingNumber = {
      valueOf() {
        throw new Error('bad display number')
      },
    }
    const throwingText = {
      toString() {
        throw new Error('bad display text')
      },
    }
    const config = normalizeDisplayConfig({
      fieldMappings: [
        { index: Symbol('bad-index'), label: '坏字段' },
        { index: 0, label: '编号', maxLines: throwingNumber },
        { index: 1, label: throwingText, sourceKey: throwingText },
      ],
      fieldSource: { type: 'regex', pattern: throwingText, customSeparator: throwingText },
      templates: { title: throwingText, copy: throwingText },
    } as never)

    expect(config.fieldMappings).toHaveLength(1)
    expect(config.fieldMappings[0]).toMatchObject({ index: 0, label: '编号', visible: true })
    expect(normalizeDisplayConfig(Symbol('bad-config') as never).presetId).toBe('default')
    expect(normalizeDisplayConfig(Object.create(null, {
      presetId: { get: () => { throw new Error('bad preset') } },
    }) as never).presetId).toBe('default')
    expect(config.fieldSource.pattern).toBe('')
    expect(config.templates.title).toBe('')
  })

  it('keeps unsafe runtime display inputs from crashing public helpers', () => {
    const throwingValue = {
      toString() {
        throw new Error('bad display text')
      },
      valueOf() {
        throw new Error('bad display number')
      },
    }
    const display = buildDisplayItem({
      id: throwingValue,
      index: Symbol('bad-index'),
      text: throwingValue,
      assetCount: throwingValue,
    } as never)
    const pending = buildPendingDisplayItem(null as never)
    const comparison = compareDisplayAlgorithms(null as never, { totalCount: Symbol('bad-count') } as never)

    expect(display.id).toBe('display-item')
    expect(display.index).toBe(0)
    expect(pending.title).toBe('正在排版')
    expect(buildDisplayItem({ id: throwingValue, index: throwingValue, missing: true } as never).id).toBe('display-item')
    expect(resolveResultDisplayMode('auto', null as never)).toBe('card')
    expect(summarizeDisplayQuality(null as never).total).toBe(0)
    expect(comparison.total).toBe(0)
  })

  it('isolates a throwing display item and preserves a readable fallback', () => {
    const input = Object.create(null, {
      id: { value: 'unsafe-item' },
      index: { value: 3 },
      missing: { get: () => { throw new Error('bad missing flag') } },
      text: { value: '仍然保留的原文' },
    }) as DisplayInput
    const display = buildDisplayItem(input)

    expect(display.id).toBe('unsafe-item')
    expect(display.preferredMode).toBe('raw')
    expect(display.rawText).toBe('仍然保留的原文')
    expect(display.quality.reasons).toContain('algorithm_fallback')
  })

  it('keeps complete raw text while bounding analysis work for oversized content', () => {
    const text = `超长内容\n${'正文段落'.repeat(60000)}`
    const display = item(text)

    expect(display.rawText).toBe(text)
    expect(display.diagnostics.metrics.charCount).toBe(text.length)
    expect(display.preferredMode).toBe('reader')
  })

  it('uses explicit field source config before automatic field splitting', () => {
    const config = normalizeDisplayConfig({
      fieldSource: { type: 'json' },
      fieldMappings: [
        { index: 0, label: '编号', sourceKey: 'id' },
        { index: 1, label: '模块', sourceKey: 'module' },
        { index: 2, label: '动作', sourceKey: 'action' },
      ],
    })
    const display = item('{"id":"42","module":"知识库","action":"查询"}', { config })

    expect(config.featureFlags.worker).toBe(true)
    expect(display.fields.map((field) => `${field.label}:${field.value}`)).toEqual([
      '编号:42',
      '模块:知识库',
      '动作:查询',
    ])
  })

  it('keeps custom regex field extraction on a safe subset', () => {
    const config = normalizeDisplayConfig({
      fieldSource: { type: 'regex', pattern: '^([^:]+):([^:]+)$' },
      fieldMappings: [
        { index: 0, label: '编号' },
        { index: 1, label: '内容' },
      ],
    })
    const display = item('A001:安全解析', { config })

    expect(display.fields.map((field) => `${field.label}:${field.value}`)).toEqual([
      '编号:A001',
      '内容:安全解析',
    ])
  })

  it('rejects unsafe custom regex field patterns before execution', () => {
    const config = normalizeDisplayConfig({
      fieldSource: { type: 'regex', pattern: '^(a+)+:(.+)$' },
      fieldMappings: [
        { index: 0, label: '重复段' },
        { index: 1, label: '内容' },
      ],
    })
    const display = item('aaa:secret', { config })
    const optionalRepeat = item('aaaa:secret', {
      config: normalizeDisplayConfig({
        fieldSource: { type: 'regex', pattern: '^([a-z]?)+:(.+)$' },
        fieldMappings: [
          { index: 0, label: '重复段' },
          { index: 1, label: '内容' },
        ],
      }),
    })

    expect(display.fields.map((field) => field.value)).not.toEqual(['aaa', 'secret'])
    expect(optionalRepeat.fields.map((field) => field.value)).not.toEqual(['a', 'secret'])
  })

  it('falls back to list for many plain items without downgrading complete long-text readers', () => {
    const manyPlain = Array.from({ length: 130 }, (_, index) => item(`第 ${index + 1} 条`))
    expect(resolveResultDisplayMode('auto', manyPlain)).toBe('list')

    const visibleSlice = Array.from({ length: 100 }, (_, index) => item(`第 ${index + 1} 条`))
    expect(resolveResultDisplayMode('auto', visibleSlice, 1000)).toBe('list')

    const lowQuality = Array.from({ length: 5 }, (_, index) =>
      item(`复杂长文本 ${index} `.repeat(80)),
    )
    expect(lowQuality.every((display) => display.preferredMode === 'reader')).toBe(true)
    expect(lowQuality.every((display) => display.quality.score >= 75)).toBe(true)
    expect(resolveResultDisplayMode('auto', lowQuality)).toBe('card')
  })

  it('uses continuous reading for a result set dominated by rich documents', () => {
    const documents = [
      item('# 实施结果\n\n- 保留原文\n- 支持链接'),
      item('```text\nnew TextValue("项目部")\n```'),
    ]

    expect(documents.every((display) => display.preferredMode === 'reader')).toBe(true)
    expect(resolveResultDisplayMode('auto', documents)).toBe('document')
    expect(resolveResultDisplayMode('card', documents)).toBe('card')
  })

  it('summarizes display quality for regression gates and observability', () => {
    const displays = [
      item('编号\t模块\t动作\t结果\n1\t备份\t校验\t形成报告'),
      item('复杂长文本 '.repeat(120)),
      item('{"name":"demo","items":[1,2,3]}'),
    ]
    const summary = summarizeDisplayQuality(displays, 1000)

    expect(summary.total).toBe(1000)
    expect(summary.averageScore).toBeGreaterThanOrEqual(0)
    expect(summary.averageScore).toBeLessThanOrEqual(100)
    expect(summary.kindCounts.table).toBe(1)
    expect(summary.kindCounts.code).toBe(1)
    expect(summary.recommendedMode).toBe('list')
    expect(summary.rawFallbackCount).toBeGreaterThanOrEqual(1)
  })

  it('treats missing payload entries as safe display items', () => {
    const display = item('', { missing: true })

    expect(display.kind).toBe('missing')
    expect(display.quality.recommendedFallback).toBe('raw')
  })

  it('survives deterministic fuzz inputs without empty or invalid display output', () => {
    const samples = fuzzDisplaySamples()
    for (const [index, text] of samples.entries()) {
      const display = item(text, { id: `fuzz-${index}`, index })
      expect(display.title, `fuzz ${index}`).not.toBe('')
      expect(display.quality.score, `fuzz ${index}`).toBeGreaterThanOrEqual(0)
      expect(display.quality.score, `fuzz ${index}`).toBeLessThanOrEqual(100)
      expect(visibleRawText(display), `fuzz ${index}`).not.toBeUndefined()
      expect(display.rules.length, `fuzz ${index}`).toBeGreaterThan(0)
    }
  })
})

function fuzzDisplaySamples() {
  const atoms = [
    '',
    '    ',
    '！！！！！！！！',
    'a'.repeat(280),
    '超长无空格文本'.repeat(80),
    '编号\t模块\t动作\t结果\n1\t备份\t校验\t形成报告',
    '| A | B |\n| --- | --- |\n| 1 | 2 |',
    '{"broken": [1, 2,}',
    'SELECT * FROM table WHERE id = 1;',
    '问题：A？\n答案：B。',
    'A B C D E F G H I J',
    '字段: 值\n备注: '.repeat(12),
  ]
  return Array.from({ length: 72 }, (_, index) => {
    const left = atoms[index % atoms.length]
    const right = atoms[(index * 7 + 3) % atoms.length]
    return index % 3 === 0 ? `${left}\n${right}` : `${left} ${right}`.trim()
  })
}
