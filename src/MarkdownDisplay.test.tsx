import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownDisplay } from './MarkdownDisplay'
import { segmentMarkdownSource } from './markdownSegmentation'
import { safeMarkdownUrl } from './markdownSecurity'
import { enqueueCancelableTask } from './mermaidRenderQueue'
import { buildDisplayItem, normalizeDisplayConfig } from './displayEngine'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const markdownStyles = readFileSync(new URL('./styles/apple-markdown.css', import.meta.url), 'utf8')

describe('MarkdownDisplay', () => {
  it('keeps long formulas as escaped source when no background renderer is available', () => {
    vi.stubGlobal('Worker', undefined)
    try {
      const tex = 'x+'.repeat(200)
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source: `$$\n${tex}\n$$` }))
      expect(html).toContain(tex)
      expect(html).not.toContain('class="katex"')
    } finally { vi.unstubAllGlobals() }
  })

  it('segments long documents at safe paragraph boundaries without splitting code fences', () => {
    const fenced = `\`\`\`text\n${'x'.repeat(80)}\n\`\`\``
    const source = `${'a'.repeat(70)}\n\n${fenced}\n\n${'b'.repeat(70)}`
    const segments = segmentMarkdownSource(source, 64)

    expect(segments.length).toBeGreaterThan(1)
    expect(segments.join('')).toBe(source)
    expect(segments.some((segment) => segment.includes(fenced))).toBe(true)
  })

  it('never cuts between list items, quotes or table rows', () => {
    // 松散列表项之间有空行，切在那里会让有序列表从 1 重新数、引用块与表格断成两截。
    const looseList = ['1. one', '', '2. two', '', '3. three'].join('\n')
    const quote = ['> first', '', '> second'].join('\n')
    const table = ['| a | b |', '| - | - |', '| 1 | 2 |'].join('\n')
    const source = `${'a'.repeat(70)}\n\n${looseList}\n\n${quote}\n\n${table}\n\n${'b'.repeat(70)}`

    for (const segment of segmentMarkdownSource(source, 64)) {
      expect(segment.trimStart()).not.toMatch(/^(?:\d+[.)]\s|[-*+]\s|>|\|)/)
    }
  })

  it('keeps footnote documents whole so references never outlive their definitions', () => {
    // 脚注定义通常在文末、引用在文中；一旦分片，引用就会指向另一段里不存在的锚点。
    const source = `${'a'.repeat(200)}\n\n正文引用[^1]\n\n${'b'.repeat(200)}\n\n[^1]: 脚注内容`

    expect(segmentMarkdownSource(source, 64)).toEqual([source])
  })

  it('routes fenced code blocks to CodeBlock and preserves punctuation languages', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```c++\nint main() { return 0; }\n```',
      config: { highlightCode: false },
    }))

    expect(html).toContain('display-code-block')
    expect(html).toContain('display-code-language">c++')
    expect(html).not.toContain('display-code-lines')
    expect(html).toContain('int main()')
  })

  it('renders nested fence examples and indented LaTeX without rewriting their code', () => {
    for (const source of [
      '````example\n```tex\n\\frac{a}{b}\n```\n````',
      '    \\frac{a}{b}\n    \\sqrt{x}',
    ]) {
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
        source,
        config: { highlightCode: false },
      }))
      expect(html).toContain('display-code-block')
      expect(html).toContain('\\frac{a}{b}')
      expect(html).not.toContain('$$')
      expect(html).not.toContain('katex')
    }
  })

  it('preserves nested container code and HTML code as literal text', () => {
    for (const source of [
      '> ```tex\n> \\frac{a}{b}\n> ```',
      '- ```tex\n  \\frac{a}{b}\n  ```',
      '>     \\frac{a}{b}',
      '<pre>\n\\frac{a}{b}\n</pre>',
      '<code>\\frac{a}{b}</code>',
    ]) {
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source, config: { highlightCode: false } }))
      expect(html).toContain('\\frac{a}{b}')
      expect(html).not.toContain('$')
      expect(html).not.toContain('class="katex"')
    }
  })

  it('keeps display formulas inside their list and quote containers', () => {
    for (const [source, container] of [
      ['- 公式\n\n    \\[\\frac{a}{b}\\]', 'li'],
      ['> \\[\n> \\frac{a}{b}\n> \\]', 'blockquote'],
    ]) {
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source }))
      const containerHtml = html.slice(html.indexOf(`<${container}>`), html.indexOf(`</${container}>`))
      expect(containerHtml).toContain('class="katex-display"')
      expect(containerHtml).toContain('\\frac{a}{b}')
      expect(html.match(/class="katex-display"/g)).toHaveLength(1)
    }
  })

  it('keeps Mermaid fenced blocks on the diagram renderer path', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```mermaid\nflowchart TD\n  A --> B\n```',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('display-mermaid')
    expect(html).not.toContain('display-code-block')
    expect(html).toContain('flowchart TD')
  })

  it('unwraps redundant text fences around Mermaid blocks', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '说明\n\n````text\n```mermaid\nflowchart TD\n  A --> B\n```\n````',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('<p>说明</p>')
    expect(html).toContain('display-mermaid')
    expect(html).not.toContain('display-code-language">text')
  })

  it('recovers Mermaid from equal-length text fences produced by AI responses', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '说明\n\n```text\n```mermaid\nflowchart TD\n  A --> B\n```\n```\n\n## 后续内容',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('display-mermaid')
    expect(html).not.toContain('display-code-language">text')
    expect(html).toContain('<h2>后续内容</h2>')
  })

  it('recovers Mermaid when one fence closes both pasted wrappers', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```text\n```mermaid\nflowchart TD\n  A --> B\n```',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('display-mermaid')
    expect(html).not.toContain('display-code-language">text')
  })

  it('recovers Mermaid fenced blocks parsed as indented code', () => {
    const spaces = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '    ```mermaid\n    flowchart TD\n      A --> B\n    ```',
      config: { renderMermaid: true, highlightCode: false },
    }))
    const tab = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '\t```mermaid\n\tflowchart TD\n\t  A --> B\n\t```',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(spaces).toContain('display-mermaid')
    expect(spaces).not.toContain('display-code-language">text')
    expect(tab).toContain('display-mermaid')
    expect(tab).not.toContain('display-code-language">text')
  })

  it('normalizes BOM and case variants in wrapped Mermaid fences', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```text\n\uFEFF```Mermaid\nflowchart TD\n  A --> B\n```',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('display-mermaid')
    expect(html).not.toContain('display-code-language">text')
  })

  it('unwraps multiple Mermaid blocks and prose from one Markdown wrapper', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: [
        '````markdown',
        '```mermaid',
        'flowchart TD',
        '  A --> B',
        '```',
        '',
        '## 中间说明',
        '',
        '```mermaid',
        'sequenceDiagram',
        '  A->>B: 请求',
        '```',
        '````',
      ].join('\n'),
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html.match(/<figure class="display-mermaid/g)).toHaveLength(2)
    expect(html).toContain('<h2>中间说明</h2>')
    expect(html).not.toContain('display-code-language">markdown')
  })

  it('routes modern Mermaid diagram types inside Markdown wrappers', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```text\n```mermaid\nkanban\n  todo[待处理]\n```',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('display-mermaid')
    expect(html).toContain('kanban')
    expect(html).not.toContain('display-code-language">text')
  })

  it('keeps Mermaid-like application code inside explicit text blocks', () => {
    for (const code of [
      'info',
      'info.getDept()',
      'info = getInfo()',
      'sequenceDiagram',
      'sequenceDiagram.getValue()',
      'classDiagram::build()',
      'stateDiagram-v2.reset()',
      'erDiagram[0]',
    ]) {
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
        source: `\`\`\`text\n${code}\n\`\`\``,
        config: { renderMermaid: true, highlightCode: false },
      }))
      expect(html).not.toContain('display-mermaid')
      expect(html).toContain('display-code-language">text')
      expect(html).toContain(code)
    }
  })

  it('labels major Mermaid diagram types with specific accessible names', () => {
    const diagrams = [
      ['flowchart TD\nA --> B', 'flowchart', '流程图'],
      ['sequenceDiagram\nA->>B: 请求', 'sequence', '时序图'],
      ['classDiagram\nclass User', 'class', '类图'],
      ['stateDiagram-v2\n[*] --> Ready', 'state', '状态图'],
      ['gantt\ntitle 发布计划', 'gantt', '甘特图'],
    ]

    for (const [source, kind, label] of diagrams) {
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
        source: `\`\`\`mermaid\n${source}\n\`\`\``,
        config: { renderMermaid: true, highlightCode: false },
      }))
      expect(html).toContain(`data-mermaid-kind="${kind}"`)
      expect(html).toContain(`<span>${label}</span>`)
    }
  })

  it('keeps oversized Mermaid source without sending it to the diagram renderer', () => {
    const source = `flowchart TD\n${Array.from({ length: 1501 }, (_, index) => `N${index} --> N${index + 1}`).join('\n')}`
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: `\`\`\`mermaid\n${source}\n\`\`\``,
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('超过安全渲染上限')
    expect(html).toContain('已保留 Mermaid 源码')
    expect(html).not.toContain('display-mermaid-loading')
  })

  it('rejects single-line Mermaid statement and relation floods', () => {
    const sources = [
      `flowchart LR;${Array.from({ length: 1601 }, (_, index) => `N${index}-->N${index + 1}`).join(';')}`,
      `flowchart LR;${Array.from({ length: 1602 }, (_, index) => `N${index}`).join('-->')}`,
      `flowchart LR;${Array.from({ length: 1602 }, (_, index) => `N${index}`).join(' & ')} --> Z`,
      `erDiagram\nA { ${Array.from({ length: 3100 }, (_, index) => `string f${index}`).join(' ')} }`,
    ]

    sources.forEach((source) => {
      expect(source.length).toBeLessThan(100_000)
      const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
        source: `\`\`\`mermaid\n${source}\n\`\`\``,
        config: { renderMermaid: true, highlightCode: false },
      }))
      expect(html).toContain('超过安全渲染上限')
      expect(html).not.toContain('display-mermaid-loading')
    })
  })

  it('skips a cancelled Mermaid task before it starts in the render queue', async () => {
    let releaseFirst: () => void = () => undefined
    const firstGate = new Promise<void>((resolve) => { releaseFirst = () => resolve() })
    const firstTask = vi.fn(async () => {
      await firstGate
      return 'first'
    })
    const first = enqueueCancelableTask(Promise.resolve(), firstTask, () => false)
    let cancelled = false
    const secondTask = vi.fn(() => Promise.resolve('second'))
    const second = enqueueCancelableTask(first.tail, secondTask, () => cancelled)

    await vi.waitFor(() => expect(firstTask).toHaveBeenCalledOnce())
    cancelled = true
    releaseFirst()

    await expect(first.result).resolves.toBe('first')
    await expect(second.result).resolves.toBeNull()
    expect(secondTask).not.toHaveBeenCalled()
  })

  it('keeps Mermaid accessibility and large-canvas style contracts', () => {
    expect(markdownStyles).toContain('@media (prefers-reduced-transparency: reduce)')
    expect(markdownStyles).toContain('@media (prefers-contrast: more)')
    expect(markdownStyles).toContain('@media (forced-colors: active)')
    expect(markdownStyles).toContain('touch-action: pan-x pan-y')
  })

  it('preserves indented Mermaid source when diagram rendering is disabled', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '    ```mermaid\n    flowchart TD\n      A --> B\n    ```',
      config: { renderMermaid: false, highlightCode: false },
    }))

    expect(html).not.toContain('display-mermaid')
    expect(html).toContain('display-code-language">text')
    expect(html).toContain('```mermaid')
  })

  it('unwraps alternate Markdown wrappers but preserves ordinary text code', () => {
    const nested = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '~~~markdown\r\n```ts\r\nconst value = 1\r\n```\r\n~~~',
      config: { highlightCode: false },
    }))
    const ordinary = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```text\n普通文本\n```',
      config: { highlightCode: false },
    }))

    expect(nested).toContain('display-code-language">ts')
    expect(nested).not.toContain('display-code-language">markdown')
    expect(ordinary).toContain('display-code-language">text')
    expect(ordinary).toContain('普通文本')
  })

  it('renders ChatGPT-style inline and display equations with accessible MathML', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '增长率为 \\(r_1=10\\%\\)。\n\n\\[2021年=\\frac{15625}{1.25^2}=10000\\]',
    }))

    expect(html).toContain('class="katex"')
    expect(html).toContain('class="katex-display"')
    expect(html).toContain('<math')
    expect(html).toContain('mfrac')
    expect(html).toContain('15625')
  })

  it('keeps safe rich HTML while removing executable content', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '<details open><summary>说明</summary><mark>重点</mark><script>alert(1)</script></details>',
    }))

    expect(html).toContain('<details open="">')
    expect(html).toContain('<summary>说明</summary>')
    expect(html).toContain('<mark>重点</mark>')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('alert(1)')
  })

  it('wraps wide tables and hardens remote media defaults', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '| 年份 | 数值 |\n| --- | --- |\n| 2024 | 100 |\n\n![图](https://example.com/chart.png)',
    }))

    expect(html).toContain('class="display-markdown-table"')
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('referrerPolicy="no-referrer"')
    expect(html).toContain('https://example.com/chart.png')
  })

  it('separates email, literal fields and URL for independent copying', () => {
    const source = '邮箱 user@example.com----demo@999----https://example.org/path'
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source }))
    expect(html).toContain('href="mailto:user@example.com"')
    expect(html).toContain('<span class="display-copy-field">demo@999</span>')
    expect(html).toContain('href="https://example.org/path"')
  })

  it('repairs CJK-swallowed autolinks and leaves fenced URLs alone', () => {
    const swallowed = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '验证码链接https://2fa.live/tok/后面接秘钥',
      config: { highlightCode: false },
    }))
    expect(swallowed).toContain('href="https://2fa.live/tok/"')
    expect(swallowed).not.toContain('%E5%90%8E')
    expect(swallowed).toContain('后面接秘钥')

    const labeled = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '[资料](https://example.com/guide)',
      config: { highlightCode: false },
    }))
    expect(labeled).toContain('href="https://example.com/guide"')
    expect(labeled).toContain('资料')

    const fenced = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```\nhttps://example.com/secret\n```',
      config: { highlightCode: false },
    }))
    expect(fenced).not.toContain('href="https://example.com/secret"')
  })

  it('keeps same-page fragments local while opening external links separately', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '[跳转章节](#chapter) · [外部资料](https://example.com)\n\n## 章节',
    }))

    expect(html).toContain('<a href="#chapter">跳转章节</a>')
    expect(html).toContain('href="https://example.com" target="_blank" rel="noreferrer"')
    expect(safeMarkdownUrl('#user-content-fn-1', 'href', undefined, 'tauri://localhost/')).toBe('#user-content-fn-1')
    expect(safeMarkdownUrl('guide.html', 'href', undefined, 'tauri://localhost/')).toBe('')
    expect(safeMarkdownUrl('javascript:alert(1)', 'href', undefined, 'tauri://localhost/')).toBe('')
    expect(safeMarkdownUrl('https://example.com/guide', 'href', undefined, 'tauri://localhost/')).toBe('https://example.com/guide')
  })

  it('uses bounded loading defaults for Markdown audio and video', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '<audio src="https://example.com/audio.mp3"></audio><video src="https://example.com/video.mp4"></video>',
    }))

    expect(html).toContain('<audio src="https://example.com/audio.mp3" controls="" preload="metadata"></audio>')
    expect(html).toContain('<video src="https://example.com/video.mp4" controls="" preload="metadata" playsInline=""></video>')
  })

  it('preserves task lists and citation-style footnotes', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '- [x] 已完成\n- [ ] 待处理\n\n结论来源[^1]\n\n[^1]: 官方资料',
    }))

    expect(html).toContain('class="contains-task-list"')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('data-footnotes=""')
    expect(html).toContain('href="#user-content-fn-1"')
    expect(html).toContain('id="user-content-fn-1"')
    expect(html).toContain('官方资料')
  })

  it('renders the interval base-period exercise without flattening fractions', () => {
    const source = [
      '## 第4题',
      '',
      '年均增长25%，两年就是连续乘两次1.25：',
      '',
      '$$',
      '2021年=\\frac{15625}{1.25^2}=10000',
      '$$',
      '',
      '---',
      '',
      '## 第7题',
      '',
      '$$',
      '2022年=\\frac{21120}{1.1\\times1.2\\times1.25}=12800',
      '$$',
      '',
      '答案：$\\boxed{B}$',
    ].join('\n')
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source }))

    expect(html.match(/class="katex-display"/g)).toHaveLength(2)
    expect(html.match(/<mfrac>/g)).toHaveLength(2)
    expect(html).toContain('15625')
    expect(html).toContain('21120')
    expect(html).toContain('boxed')
  })

  it('renders an existing database value through the legacy v4 display config', () => {
    const source = '历史素材\n\n\\[2021年=\\frac{15625}{1.25^2}=10000\\]\n\n答案：**B**'
    const config = { version: 4, markdown: { maxRenderChars: 30000 } }
    const display = buildDisplayItem({ id: 'database:1', index: 0, text: source, itemType: 'text', config })
    const normalized = normalizeDisplayConfig(config)
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: display.body,
      config: normalized.markdown,
    }))

    expect(display.rawText).toBe(source)
    expect(normalized.markdown.maxRenderChars).toBe(8 * 1024 * 1024)
    expect(html).toContain('class="katex-display"')
    expect(html).toContain('<mfrac>')
    expect(html).toContain('<strong>B</strong>')
  })

  it('does not treat Vue $t() as math that swallows a file path', () => {
    const path = 'applyDialog.vue(line53)(/Users/lishihe/Desktop/未命名文件夹2/zhitai-plus/front/zhitai-vue/src/views/fieldTest/fieldTest/applyDialog.vue:53)'
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: `对照 $t('fieldTest.fields.workDept', '前往单位') 文件: ${path} 以及 $t('fieldTest.fields.workUser')`,
      config: { highlightCode: false },
    }))

    expect(html).toContain(path)
    expect(html).toContain('$t(&#x27;fieldTest.fields.workDept&#x27;')
    expect(html).not.toContain('class="katex"')
    expect(html).not.toContain('<mi>a</mi><mi>p</mi><mi>p</mi><mi>l</mi><mi>y</mi>')
  })

  it('still renders real single-dollar and function-style math', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '未知数是 $x$，映射是 $f(x)=x^2$。',
    }))

    expect(html).toContain('class="katex"')
    expect(html).toContain('<mi>x</mi>')
    expect(html).toContain('<mi>f</mi>')
  })

  it('renders imported interval-growth notes that omit math delimiters', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: [
        '\\frac{现期}{(1+r_1)(1+r_2)(1+r_3)}',
        '',
        '两年总增长率不是:',
        'r_1 + r_2',
        '',
        '而是:',
        'boxed{r_1 + r_2 + r_1r_2}',
        '',
        '## 三十二、为什么还多了一个 (r_1r_2)?',
      ].join('\n'),
    }))

    expect(html.match(/class="katex-display"/g)).toHaveLength(3)
    expect(html).toContain('<mfrac>')
    expect(html).toContain('现期')
    expect(html).toContain('notation="box"')
    expect(html).toContain('<msub>')
    expect(html).toContain('<h2>')
    expect(html).toContain('三十二、为什么还多了一个')
  })

  it('renders imported operators, sums and superscripts that omit delimiters', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: [
        '\\sum_{i=1}^{n} a_i',
        '',
        'a \\times b',
        '',
        'x^2 + y^2',
        '',
        '\\left(1+r\\right)',
      ].join('\n'),
    }))

    expect(html.match(/class="katex-display"/g)?.length).toBeGreaterThanOrEqual(3)
    expect(html).toContain('<msub>')
    expect(html).toContain('<msup>')
    expect(html).toContain('×')
  })
})

describe('markdown display preprocess stays off the full-document path', () => {
  it('normalizes each segment after splitting instead of scanning the whole source first', () => {
    const source = readFileSync(new URL('./MarkdownDisplay.tsx', import.meta.url), 'utf8')
    expect(source).toContain('prepareMarkdownDisplaySource(source)')
    expect(source).toContain('MarkdownKatex')
    expect(source).not.toContain('rehypeKatex')
    expect(source).not.toContain('isMathHeavySegment')
    expect(source).not.toContain('unwrapHardWrappedMarkdown(normalizeNestedMarkdownFences(deferredSource))')
  })

  it('keys asynchronous KaTeX HTML by the current formula', () => {
    const source = readFileSync(new URL('./MarkdownDisplay.tsx', import.meta.url), 'utf8')

    expect(source).toContain('asyncResult?.key === renderKey && asyncResult.attempt === attempt ? asyncResult : null')
    expect(source).toContain('setAsyncResult({ key: renderKey, attempt, html: result, failed: false })')
  })
})


it('schedules the next Markdown segment after every progress advance', () => {
  const source = readFileSync(new URL('./MarkdownDisplay.tsx', import.meta.url), 'utf8')
  const effect = source.slice(source.indexOf('const pending = visibleCount'), source.indexOf('if (segments.length === 1)'))
  expect(effect).toMatch(/\[pending, revision, segments\.length, visibleCount\]/)
})

it('wraps standalone images in a real button and avoids interactive nesting inside links', () => {
  const standalone = renderToStaticMarkup(createElement(MarkdownDisplay, {
    source: '![图](https://example.com/chart.png)',
  }))
  expect(standalone).toContain('<button')
  expect(standalone).toContain('display-markdown-image-frame')
  expect(standalone).not.toContain('role="button"')

  const linked = renderToStaticMarkup(createElement(MarkdownDisplay, {
    source: '[![封面](https://example.com/cover.png)](https://example.com/post)',
  }))
  expect(linked).toContain('<a href="https://example.com/post"')
  expect(linked).toContain('<span class="display-markdown-image-frame is-loading">')
  expect(linked).not.toContain('<button')
  expect(linked).not.toContain('role="button"')
})
