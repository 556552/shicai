import { describe, expect, it } from 'vitest'
import { hasMathSignal, normalizeMathDelimiters, readableMarkdownPreview, readableMarkdownTitle } from './markdownUtils'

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

describe('normalize math delimiters for imported notes', () => {
  it('wraps bare LaTeX commands and subscript lines without rewriting fenced code', () => {
    const source = [
      '\\frac{现期}{(1+r_1)(1+r_2)(1+r_3)}',
      '',
      '两年总增长率不是:',
      'r_1 + r_2',
      '',
      '而是:',
      'boxed{r_1 + r_2 + r_1r_2}',
      '',
      '## 三十二、为什么还多了一个 (r_1r_2)?',
      '',
      '```text',
      '\\frac{1}{2}',
      'r_1 + r_2',
      '```',
    ].join('\n')

    expect(normalizeMathDelimiters(source)).toBe([
      '$$',
      '\\frac{现期}{(1+r_1)(1+r_2)(1+r_3)}',
      '$$',
      '',
      '两年总增长率不是:',
      '$$',
      'r_1 + r_2',
      '$$',
      '',
      '而是:',
      '$$',
      '\\boxed{r_1 + r_2 + r_1r_2}',
      '$$',
      '',
      '## 三十二、为什么还多了一个 $(r_1r_2)$?',
      '',
      '```text',
      '\\frac{1}{2}',
      'r_1 + r_2',
      '```',
    ].join('\n'))
  })

  it('keeps already delimited math and Vue $t() intact', () => {
    expect(normalizeMathDelimiters('增长率为 \\(r_1=10\\%\\)。')).toBe('增长率为 $r_1=10\\%$。')
    expect(normalizeMathDelimiters('答案：$\\boxed{B}$')).toBe('答案：$\\boxed{B}$')
    expect(normalizeMathDelimiters('$$\n2021年=\\frac{15625}{1.25^2}=10000\n$$')).toBe(
      '$$\n2021年=\\frac{15625}{1.25^2}=10000\n$$',
    )
    expect(normalizeMathDelimiters("$t('fieldTest.fields.workDept')")).toBe("\\$t('fieldTest.fields.workDept')")
    expect(normalizeMathDelimiters('对照 file_1 与 item_2，以及 build_value')).toBe('对照 file_1 与 item_2，以及 build_value')
  })

  it('wraps Chinese-labeled equations as a single formula', () => {
    expect(normalizeMathDelimiters('2021年=\\frac{15625}{1.25^2}=10000')).toBe(
      '$$\n2021年=\\frac{15625}{1.25^2}=10000\n$$',
    )
  })
})

describe('math signal detection', () => {
  it('recognizes imported bare formulas without treating ordinary identifiers as math', () => {
    expect(hasMathSignal('r_1 + r_2')).toBe(true)
    expect(hasMathSignal('boxed{r_1 + r_2}')).toBe(true)
    expect(hasMathSignal('三十二、为什么还多了一个 (r_1r_2)?')).toBe(true)
    expect(hasMathSignal('file_1 and file_2')).toBe(false)
    expect(hasMathSignal('the boxed gift')).toBe(false)
    expect(hasMathSignal('普通纯文本')).toBe(false)
  })
})
