import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeBlock } from './CodeBlock'
import {
  codeLineNumbers,
  codeThemeForColorScheme,
  normalizeCodeLanguage,
  writeCodeBlockClipboardText,
} from './codeBlockUtils'

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('CodeBlock', () => {
  // 中文注释：是什么：afterEach 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('renders a readable fallback block with header, copy button and line numbers', () => {
    const html = renderToStaticMarkup(createElement(CodeBlock, {
      source: 'const value = 1\nconsole.log(value)',
      language: 'tsx',
      highlightCode: false,
      showLineNumbers: true,
      showCodeHeader: true,
      maxHighlightChars: 20000,
    }))

    expect(html).toContain('display-code-block')
    expect(html).toContain('display-code-language">tsx')
    expect(html).toContain('aria-label="复制代码"')
    expect(html).toContain('<li>1</li>')
    expect(html).toContain('<li>2</li>')
    expect(html).toContain('display-code-plain')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes code language aliases without dropping punctuation', () => {
    expect(normalizeCodeLanguage(' c++ ')).toBe('c++')
    expect(normalizeCodeLanguage('C#')).toBe('c#')
    expect(normalizeCodeLanguage('f#')).toBe('f#')
    expect(normalizeCodeLanguage('objective-c')).toBe('objective-c')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('selects a Shiki theme from the active color scheme', () => {
    expect(codeThemeForColorScheme(false)).toBe('github-light')
    expect(codeThemeForColorScheme(true)).toBe('github-dark')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps line numbers aligned with normalized source lines', () => {
    expect(codeLineNumbers('a\r\nb\nc')).toEqual([1, 2, 3])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('uses the Clipboard API for copy actions when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await writeCodeBlockClipboardText('copy me')

    expect(writeText).toHaveBeenCalledWith('copy me')
  })
})
