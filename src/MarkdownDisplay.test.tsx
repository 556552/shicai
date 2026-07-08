import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarkdownDisplay } from './MarkdownDisplay'

describe('MarkdownDisplay', () => {
  it('routes fenced code blocks to CodeBlock and preserves punctuation languages', () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```c++\nint main() { return 0; }\n```',
      config: { highlightCode: false },
    }))

    expect(html).toContain('display-code-block')
    expect(html).toContain('display-code-language">c++')
    expect(html).toContain('display-code-lines')
    expect(html).toContain('int main()')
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
})
