import { describe, expect, it } from 'vitest'
import {
  buildPendingDisplayItem,
  buildDisplayItem,
  compareDisplayAlgorithms,
  displayCopyText,
  normalizeDisplayConfig,
  resolveResultDisplayMode,
  shouldRenderMarkdownDisplay,
  summarizeDisplayQuality,
  visibleRawText,
  type DisplayInput,
} from './displayEngine'
import { DISPLAY_FIXTURES } from './displayFixtures'
import { hasMermaidSignal, isStandaloneMermaidSource } from './markdownUtils'

const rendererSourceFiles = import.meta.glob('./{resultView,MarkdownDisplay}.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// 中文注释：是什么：item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('display engine', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('classifies the golden display fixture library', () => {
    for (const fixture of DISPLAY_FIXTURES) {
      const display = buildDisplayItem(fixture.input)
      expect(display.kind, fixture.name).toBe(fixture.expectedKind)
      if (fixture.expectedMode) {
        expect(display.preferredMode, fixture.name).toBe(fixture.expectedMode)
      }
    }
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('deduplicates plain title and body', () => {
    const display = item('知识库', { title: '知识库' })

    expect(display.kind).toBe('plain')
    expect(display.duplicateBody).toBe(true)
    expect(display.body).toBe('')
    expect(visibleRawText(display)).toBe('知识库')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('extracts structured Chinese business fields', () => {
    const display = item(
      '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
    )

    expect(display.kind).toBe('structured')
    expect(display.title).toBe('33 知识库')
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(display.fields.map((field) => field.label)).toContain('编号')
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(display.fields.map((field) => field.label)).toContain('动作')
    expect(display.duplicateBody).toBe(true)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('recognizes tabular data without forcing business field labels', () => {
    const display = item('编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库')

    expect(display.kind).toBe('table')
    expect(display.fields.length).toBeGreaterThanOrEqual(4)
    expect(display.quality.score).toBeGreaterThan(60)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps code and JSON in raw body instead of structured chips', () => {
    const display = item('{"name":"demo","items":[1,2,3]}')

    expect(display.kind).toBe('code')
    expect(display.fields).toEqual([])
    expect(display.body).toContain('"items"')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(display.fields.map((field) => field.label)).toContain('产物')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

    expect(config.version).toBe(4)
    expect(config.presetId).toBe('workflow')
    expect(display.title).toBe('9 风险管理')
    expect(displayCopyText(display, config)).toBe('9 风险管理 - 登记风险 -> 形成风险台账')
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(display.rules.some((rule) => rule.id === 'field-mappings')).toBe(true)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('detects standalone Mermaid with leading comments but avoids loading renderers eagerly', () => {
    const mermaid = '%% comment\nflowchart TD\n  A --> B'

    expect(hasMermaidSignal(mermaid)).toBe(true)
    expect(isStandaloneMermaidSource(mermaid)).toBe(true)
    expect(hasMermaidSignal('graph paper summary')).toBe(false)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps markdown and Mermaid renderers out of the eager result view graph', () => {
    const resultViewSource = rendererSourceFiles['./resultView.tsx'] ?? ''
    const markdownSource = rendererSourceFiles['./MarkdownDisplay.tsx'] ?? ''

    expect(resultViewSource).not.toContain("from './MarkdownDisplay'")
    expect(resultViewSource).toContain("import('./MarkdownDisplay')")
    expect(markdownSource).not.toContain("from 'mermaid'")
    expect(markdownSource).toContain("import('mermaid')")
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('ignores unsafe runtime display mapping numbers', () => {
    const throwingNumber = {
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      valueOf() {
        throw new Error('bad display number')
      },
    }
    const throwingText = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    expect(config.fieldSource.pattern).toBe('')
    expect(config.templates.title).toBe('')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps unsafe runtime display inputs from crashing public helpers', () => {
    const throwingValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('bad display text')
      },
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(display.fields.map((field) => `${field.label}:${field.value}`)).toEqual([
      '编号:42',
      '模块:知识库',
      '动作:查询',
    ])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps custom regex field extraction on a safe subset', () => {
    const config = normalizeDisplayConfig({
      fieldSource: { type: 'regex', pattern: '^([^:]+):([^:]+)$' },
      fieldMappings: [
        { index: 0, label: '编号' },
        { index: 1, label: '内容' },
      ],
    })
    const display = item('A001:安全解析', { config })

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(display.fields.map((field) => `${field.label}:${field.value}`)).toEqual([
      '编号:A001',
      '内容:安全解析',
    ])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('rejects unsafe custom regex field patterns before execution', () => {
    const config = normalizeDisplayConfig({
      fieldSource: { type: 'regex', pattern: '^(a+)+:(.+)$' },
      fieldMappings: [
        { index: 0, label: '重复段' },
        { index: 1, label: '内容' },
      ],
    })
    const display = item('aaa:secret', { config })

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(display.fields.map((field) => field.value)).not.toEqual(['aaa', 'secret'])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('falls back to list for many plain items and raw for low quality items', () => {
    // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const manyPlain = Array.from({ length: 130 }, (_, index) => item(`第 ${index + 1} 条`))
    expect(resolveResultDisplayMode('auto', manyPlain)).toBe('list')

    // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const visibleSlice = Array.from({ length: 100 }, (_, index) => item(`第 ${index + 1} 条`))
    expect(resolveResultDisplayMode('auto', visibleSlice, 1000)).toBe('list')

    // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const lowQuality = Array.from({ length: 5 }, (_, index) =>
      item(`复杂长文本 ${index} `.repeat(80)),
    )
    expect(resolveResultDisplayMode('auto', lowQuality)).toBe('raw')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('treats missing payload entries as safe display items', () => {
    const display = item('', { missing: true })

    expect(display.kind).toBe('missing')
    expect(display.quality.recommendedFallback).toBe('raw')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

// 中文注释：是什么：fuzzDisplaySamples 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 fuzzDisplaySamples 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return Array.from({ length: 72 }, (_, index) => {
    const left = atoms[index % atoms.length]
    const right = atoms[(index * 7 + 3) % atoms.length]
    return index % 3 === 0 ? `${left}\n${right}` : `${left} ${right}`.trim()
  })
}
