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
})
