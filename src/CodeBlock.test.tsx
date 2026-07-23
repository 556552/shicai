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

describe('CodeBlock', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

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

  it('normalizes code language aliases without dropping punctuation', () => {
    expect(normalizeCodeLanguage(' c++ ')).toBe('c++')
    expect(normalizeCodeLanguage('C#')).toBe('c#')
    expect(normalizeCodeLanguage('f#')).toBe('f#')
    expect(normalizeCodeLanguage('objective-c')).toBe('objective-c')
  })

  it('selects a Shiki theme from the active color scheme', () => {
    expect(codeThemeForColorScheme(false)).toBe('github-light')
    expect(codeThemeForColorScheme(true)).toBe('github-dark')
  })

  it('keeps line numbers aligned with normalized source lines', () => {
    expect(codeLineNumbers('a\r\nb\nc')).toEqual([1, 2, 3])
  })

  it('uses the Clipboard API for copy actions when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await writeCodeBlockClipboardText('copy me')

    expect(writeText).toHaveBeenCalledWith('copy me')
  })

  it('reports a rejected textarea fallback instead of claiming copy succeeded', async () => {
    const textarea = {
      focus: vi.fn(),
      select: vi.fn(),
      setAttribute: vi.fn(),
      style: {},
      value: '',
    }
    const removeChild = vi.fn()
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('document', {
      body: { appendChild: vi.fn(), removeChild },
      createElement: vi.fn(() => textarea),
      execCommand: vi.fn(() => false),
    })

    await expect(writeCodeBlockClipboardText('copy me')).rejects.toThrow('Clipboard copy was rejected')
    expect(removeChild).toHaveBeenCalledWith(textarea)
  })
})
