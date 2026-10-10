import { describe, expect, it } from 'vitest'
import {
  chooseConvertedClipboardText,
  finalizePastedMarkdown,
  looksLikeLectureDocument,
  markdownFidelityScore,
  stripInvisibleMarkdownNoise,
} from './clipboardTextNormalize'

describe('clipboard markdown normalize', () => {
  it('strips zero-width and soft-hyphen noise that breaks Markdown tokens', () => {
    expect(stripInvisibleMarkdownNoise('**粗\u200b体**')).toBe('**粗体**')
    expect(stripInvisibleMarkdownNoise('A\u00a0B\u00adC\ufeffD')).toBe('A BCD')
  })

  it('does not re-finalize HTML that htmlToMarkdown already cleaned', () => {
    const already = finalizePastedMarkdown('# 增长率\n\n两年总增长是 $(1+r)^2-1$。')
    const chosen = chooseConvertedClipboardText(already, '增长率', 0, { htmlAlreadyFinalized: true })
    expect(chosen.usedHtml).toBe(true)
    expect(chosen.text).toBe(already)
  })

  it('prefers authored plain Markdown when HTML conversion is flatter', () => {
    const chosen = chooseConvertedClipboardText(
      '增长率\n\n两年总增长是 (1+r)^2-1。',
      '# 增长率\n\n两年总增长是 $(1+r)^2-1$。',
      0,
    )
    expect(chosen.usedHtml).toBe(false)
    expect(chosen.text).toContain('# 增长率')
    expect(chosen.text).toContain('$(1+r)^2-1$')
  })

  it('treats Chinese lectures as documents and persists math delimiters on paste', () => {
    expect(looksLikeLectureDocument('一、总体要求\n坚持通用实现。\n二、工作安排\n先验证再接入。')).toBe(true)
    expect(markdownFidelityScore('# 标题\n\n$$\\frac{1}{2}$$')).toBeGreaterThan(markdownFidelityScore('标题 1/2'))
    expect(finalizePastedMarkdown('\\frac{1}{2}')).toContain('$$')
    expect(finalizePastedMarkdown('- ✅ 已核对\n- ☐ 待核对')).toContain('- [x] 已核对')
  })

  it('keeps code whitespace and literal symbols while cleaning surrounding prose', () => {
    const code = '```python\n*    values\n\n\ntext = "**粗\u200b体**"\nresult = price * quantity\n```'
    const normalized = finalizePastedMarkdown(`正文 **粗\u200b体**\n\n${code}`)
    expect(normalized).toContain('正文 **粗体**')
    expect(normalized).toContain(code)
  })

  it('preserves inline code, longer fences and unclosed code blocks', () => {
    expect(finalizePastedMarkdown('示例 `a\u200bb *  2` 与 **重点**')).toBe('示例 `a\u200bb *  2` 与 **重点**')
    const code = '````text\n```\n*    unchanged\n\n\n\\* literal\n````'
    expect(finalizePastedMarkdown(code)).toBe(code)
    expect(finalizePastedMarkdown('```text\n*    unchanged\n\n\n')).toBe('```text\n*    unchanged\n\n\n')
    const indented = '    result = price * quantity\n\n\n    text = "**粗\u200b体**"'
    expect(finalizePastedMarkdown(indented)).toBe(indented)
  })

  it('preserves quoted and listed fences and multiline code spans', () => {
    const examples = [
      '> ```text\n> value = "a\u200bb"\n> *    literal\n> ```',
      '- ```text\n  value = "a\u200bb"\n  *    literal\n  ```',
      '> - ~~~~text\n>   *    literal\n>   ~~~~',
      '>\n>     value = "a\u200bb"\n>\n>     *    literal',
      '示例 ``value = "a\u200bb"\n*    literal`` 正文',
      '示例 ``value = "a\u200bb"\n    *    literal\nend`` 正文',
    ]
    for (const source of examples) expect(finalizePastedMarkdown(source)).toBe(source)
  })
})
