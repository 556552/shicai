import { describe, expect, it } from 'vitest'
import { displayMaterialHeading, hasChineseOutlineSignal, hasMathSignal, hasStructuredDocumentSignal, normalizeMathDelimiters, prepareMarkdownDisplaySource, readableMarkdownPreview, readableMarkdownTitle, unwrapHardWrappedMarkdown, visibleMarkdownCopyText } from './markdownUtils'

describe('readable markdown display text', () => {
  it('keeps title cleanup limited to a single line', () => {
    expect(readableMarkdownTitle('## **图形推理** [详情](https://example.com)')).toBe('图形推理 详情')
    expect(readableMarkdownTitle('build__value')).toBe('build__value')
    expect(readableMarkdownTitle('## 三十二、为什么还多了一个 $(r_1r_2)$?')).toBe('三十二、为什么还多了一个 (r₁r₂)?')
    expect(readableMarkdownTitle('\\frac{1}{2}')).toBe('1/2')
    expect(readableMarkdownTitle('a \\times b')).toBe('a × b')
    expect(displayMaterialHeading('数资4+林凡 #来源_pdf #第35页')).toBe('数资4+林凡')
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

describe('visible markdown copy text', () => {
  it('unwraps a standalone fenced command block for the terminal', () => {
    const source = [
      '```bash',
      'unset DEMO_API_KEY',
      'export DEMO_BASE_URL="https://example.test"',
      'export DEMO_MODEL="demo"',
      '```',
    ].join('\n')

    expect(visibleMarkdownCopyText(source)).toBe([
      'unset DEMO_API_KEY',
      'export DEMO_BASE_URL="https://example.test"',
      'export DEMO_MODEL="demo"',
    ].join('\n'))
  })

  it('keeps fenced code intact even when it looks like markdown', () => {
    expect(visibleMarkdownCopyText('```text\necho **keep**\n# not a heading\n```')).toBe('echo **keep**\n# not a heading')
  })

  it('strips markers outside fences and leaves plain text unchanged', () => {
    expect(visibleMarkdownCopyText('## 标题\n\n正文 **加粗** 与 `code`')).toBe('标题\n\n正文 加粗 与 code')
    expect(visibleMarkdownCopyText('普通纯文本')).toBe('普通纯文本')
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

  it('preserves Markdown destinations and HTML attributes while repairing adjacent math', () => {
    const destinations = [
      '![中文图片](assets/中文%20%23%3F%25/图.png)',
      '[文件](assets/x²/file_a^2(副本).png "标题")',
      '[资源]: assets/中文%20%23%3F%25/图.png',
      '<img src="assets/x²/file_a^2.png">',
      'https://example.test/x².png?q=20%23%3F%25',
      '`assets/x².png`',
    ]
    for (const destination of destinations) {
      expect(normalizeMathDelimiters(destination)).toBe(destination)
      expect(normalizeMathDelimiters(`公式 \\(x^2\\) ${destination}`)).toBe(`公式 $x^2$ ${destination}`)
    }
  })

  it('wraps Chinese-labeled equations as a single formula', () => {
    expect(normalizeMathDelimiters('2021年=\\frac{15625}{1.25^2}=10000')).toBe(
      '$$\n2021年=\\frac{15625}{1.25^2}=10000\n$$',
    )
  })

  it('keeps sum, percent, integral and escaped commands in one formula', () => {
    expect(normalizeMathDelimiters('\\sum_{i=1}^{n} a_i')).toBe('$$\n\\sum_{i=1}^{n} a_i\n$$')
    expect(normalizeMathDelimiters('r_1=10\\%')).toBe('$$\nr_1=10\\%\n$$')
    expect(normalizeMathDelimiters('\\int_0^1 x dx')).toBe('$$\n\\int_0^1 x dx\n$$')
    expect(normalizeMathDelimiters('\\\\frac{1}{2}')).toBe('$$\n\\frac{1}{2}\n$$')
  })

  it('wraps imported operators, scripts and delimiters without swallowing prose', () => {
    expect(normalizeMathDelimiters('a \\times b')).toBe('$$\na \\times b\n$$')
    expect(normalizeMathDelimiters('\\alpha + \\beta')).toBe('$$\n\\alpha + \\beta\n$$')
    expect(normalizeMathDelimiters('\\left(1+r\\right)')).toBe('$$\n\\left(1+r\\right)\n$$')
    expect(normalizeMathDelimiters('x^2 + y^2')).toBe('$$\nx^2 + y^2\n$$')
    expect(normalizeMathDelimiters('C_n^2')).toBe('$C_n^2$')
    expect(normalizeMathDelimiters('{a \\over b}')).toBe('$$\n{a \\over b}\n$$')
    expect(normalizeMathDelimiters('1+1=2')).toBe('1+1=2')
    expect(normalizeMathDelimiters('增长率=现期/基期-1')).toBe('增长率=现期/基期-1')
    expect(normalizeMathDelimiters('a + b')).toBe('a + b')
    expect(normalizeMathDelimiters('v_max')).toBe('v_max')
  })
})

describe('math signal detection', () => {
  it('recognizes imported bare formulas without treating ordinary identifiers as math', () => {
    expect(hasMathSignal('r_1 + r_2')).toBe(true)
    expect(hasMathSignal('r_1=10%')).toBe(true)
    expect(hasMathSignal('\\sum_{i=1}^{n} a_i')).toBe(true)
    expect(hasMathSignal('a \\times b')).toBe(true)
    expect(hasMathSignal('x^2 + y^2')).toBe(true)
    expect(hasMathSignal('boxed{r_1 + r_2}')).toBe(true)
    expect(hasMathSignal('三十二、为什么还多了一个 (r_1r_2)?')).toBe(true)
    expect(hasMathSignal('file_1 and file_2')).toBe(false)
    expect(hasMathSignal('the boxed gift')).toBe(false)
    expect(hasMathSignal('1+1=2')).toBe(false)
    expect(hasMathSignal('普通纯文本')).toBe(false)
    expect(hasMathSignal('x² + ½')).toBe(true)
    expect(hasChineseOutlineSignal('一、总体要求\n正文')).toBe(true)
    expect(hasStructuredDocumentSignal('苹果\n香蕉\n梨')).toBe(false)
    expect(hasStructuredDocumentSignal('当然可以。这张图讲的是图形推理里最基础的送分题，先看组成。\n\n再回到材料里核对年份和数量。')).toBe(true)
  })
})

describe('imported display math environments and hard wraps', () => {
  it('wraps multiline align and recovers unicode superscripts', () => {
    expect(normalizeMathDelimiters('\\begin{align}\nx &= 1 \\\\\ny &= 2\n\\end{align}')).toContain('$$')
    expect(normalizeMathDelimiters('\\begin{align}\nx &= 1 \\\\\ny &= 2\n\\end{align}')).toContain('\\begin{align}')
    expect(normalizeMathDelimiters('x² + ½')).toContain('x^{2}')
    expect(normalizeMathDelimiters('x² + ½')).toContain('\\frac{1}{2}')
  })

  it('rejoins ChatGPT-style hard wraps without touching lists or fences', () => {
    const wrapped = [
      '这是一段被模型按固定列宽硬折到下一行的中文讲义正文会继续',
      '写完这个句子。',
      '',
      '- 列表项保持独立',
      '',
      '```text',
      'line one',
      'line two',
      '```',
    ].join('\n')

    const unwrapped = unwrapHardWrappedMarkdown(wrapped)
    expect(unwrapped).toContain('这是一段被模型按固定列宽硬折到下一行的中文讲义正文会继续写完这个句子。')
    expect(unwrapped).toContain('- 列表项保持独立')
    expect(unwrapped).toContain('```text\nline one\nline two\n```')
  })
})

describe('prepare markdown display source', () => {
  it('preserves shorter and non-closing fences inside literal code', () => {
    for (const marker of ['`', '~']) {
      const outer = marker.repeat(4)
      const inner = marker.repeat(3)
      const source = [
        `${outer}example`,
        `${inner}tex`,
        '\\frac{a}{b}',
        inner,
        `${outer}not-a-closer`,
        '\\begin{aligned}',
        'x &= 1',
        '\\end{aligned}',
        'this line is deliberately long enough to trigger hard wrap joining',
        'and must remain on its own line inside the code example',
        outer,
      ].join('\n')
      expect(prepareMarkdownDisplaySource(`${source}\n\n\\frac{1}{2}`)).toBe(`${source}\n\n$$\n\\frac{1}{2}\n$$`)
    }
  })

  it('keeps indented LaTeX and long code lines intact', () => {
    for (const indent of ['    ', '\t']) {
      const source = [
        `${indent}\\frac{a}{b}`,
        `${indent}\\begin{aligned}`,
        `${indent}x &= 1`,
        `${indent}\\end{aligned}`,
        `${indent}this line is deliberately long enough to trigger hard wrap joining`,
        `${indent}and must remain on its own line inside the code example`,
      ].join('\n')
      expect(prepareMarkdownDisplaySource(`${source}\n\n\\frac{1}{2}`)).toBe(`${source}\n\n$$\n\\frac{1}{2}\n$$`)
    }
  })

  it('preserves code in quote and list containers and still renders following prose math', () => {
    for (const [opening, body, closing] of [
      ['> ```tex', '> \\frac{a}{b}', '> ```'],
      ['- ```tex', '  \\frac{a}{b}', '  ```'],
      ['> - ```tex', '>   \\frac{a}{b}', '>   ```'],
      ['- > ```tex', '  > \\frac{a}{b}', '  > ```'],
      ['>     \\frac{a}{b}', '>     \\sqrt{x}', '>'],
    ]) {
      const source = [opening, body, closing].join('\n')
      expect(prepareMarkdownDisplaySource(`${source}\n\n\\sqrt{x}`)).toBe(`${source}\n\n$$\n\\sqrt{x}\n$$`)
    }
  })

  it('distinguishes list paragraphs from indented code when normalizing formulas', () => {
    expect(prepareMarkdownDisplaySource('- 公式\n\n    \\(x^2\\)')).toBe('- 公式\n\n    $x^2$')
    expect(prepareMarkdownDisplaySource('- 公式\n\n    \\frac{a}{b}')).toBe('- 公式\n\n    $$\n    \\frac{a}{b}\n    $$')
    expect(prepareMarkdownDisplaySource('- 示例\n\n      \\frac{a}{b}')).toBe('- 示例\n\n      \\frac{a}{b}')
  })

  it('keeps list and quote containers around display formula delimiters', () => {
    for (const prefix of ['    ', '> ', '> > ']) {
      const lead = prefix.startsWith(' ') ? '- 公式\n\n' : ''
      expect(prepareMarkdownDisplaySource(`${lead}${prefix}\\[\\frac{a}{b}\\]`)).toBe(`${lead}${prefix}$$\n${prefix}\\frac{a}{b}\n${prefix}$$`)
      expect(prepareMarkdownDisplaySource(`${lead}${prefix}\\[\n${prefix}\\frac{a}{b}\n${prefix}\\]`)).toBe(`${lead}${prefix}$$\n${prefix}\\frac{a}{b}\n${prefix}$$`)
    }
  })

  it('does not unwrap text-fence examples inside literal outer code', () => {
    for (const prefix of ['', '- ']) {
      const indent = prefix ? '  ' : ''
      const source = [`${prefix}\`\`\`\`\`example`, `${indent}\`\`\`text`, `${indent}\`\`\`python`, `${indent}a = 1`, `${indent}\`\`\``, `${indent}\`\`\``, `${indent}\`\`\`\`\``].join('\n')
      expect(prepareMarkdownDisplaySource(source)).toBe(source)
    }
  })

  it('keeps raw HTML code literal while formatting adjacent formulas', () => {
    const source = '<pre>\n\\frac{a}{b}\nthis long code line must not be joined with the following code line\nnext line\n</pre>'
    expect(prepareMarkdownDisplaySource(source)).toBe(source)
    expect(prepareMarkdownDisplaySource('<code>\\frac{a}{b}</code> 和 \\sqrt{x}')).toBe('<code>\\frac{a}{b}</code> 和 $\\sqrt{x}$')
  })

  it('keeps multiline math environments inside HTML table code unchanged', () => {
    const source = '<table><tr><td><pre><code class="language-math">\\begin{aligned}\na &amp;= b\\\\\nc &amp;= d\n\\end{aligned}</code></pre></td></tr></table>'
    expect(prepareMarkdownDisplaySource(source)).toBe(source)
    expect(normalizeMathDelimiters('`\\begin{matrix}a\\end{matrix}`')).toBe('`\\begin{matrix}a\\end{matrix}`')
  })

  it('wraps standalone mermaid and still normalizes math after fence unwrap', () => {
    const prepared = prepareMarkdownDisplaySource('flowchart LR\nA-->B', true)
    expect(prepared).toContain('```mermaid')
    expect(prepareMarkdownDisplaySource('\\frac{1}{2}')).toContain('$$')
  })
})
