import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarkdownDisplay } from './MarkdownDisplay'

describe('MarkdownDisplay', /* 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
  it('routes fenced code blocks to CodeBlock and preserves punctuation languages', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```c++\nint main() { return 0; }\n```',
      config: { highlightCode: false },
    }))

    expect(html).toContain('display-code-block')
    expect(html).toContain('display-code-language">c++')
    expect(html).toContain('display-code-lines')
    expect(html).toContain('int main()')
  })

  it('keeps Mermaid fenced blocks on the diagram renderer path', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source: '```mermaid\nflowchart TD\n  A --> B\n```',
      config: { renderMermaid: true, highlightCode: false },
    }))

    expect(html).toContain('display-mermaid')
    expect(html).not.toContain('display-code-block')
    expect(html).toContain('flowchart TD')
  })
})
