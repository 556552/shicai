import { describe, expect, it } from 'vitest'
import { MARKDOWN_HTML_BLOCK_MAX_CHARS, segmentMarkdownSource } from './markdownSegmentation'

describe('markdown segmentation boundaries', () => {
  it('does not treat a fenced code line with trailing content as the closing fence', () => {
    const source = `${'前文'.repeat(30)}\n\n\`\`\`js\nconst value = 1\n\`\`\`not-a-close\n\ncode continues\n\`\`\`\n\n${'尾文'.repeat(30)}`
    const segments = segmentMarkdownSource(source, 40)

    expect(segments.join('')).toBe(source)
    expect(segments.some((segment) => segment.startsWith('code continues'))).toBe(false)
    expect(segments.find((segment) => segment.includes('```not-a-close'))).toContain('code continues')
  })

  it('does not close a fence with four-space-indented backticks', () => {
    const source = `${'前文'.repeat(30)}\n\n\`\`\`text\ncode\n    \`\`\`\n\nstill code\n\`\`\`\n\n${'尾文'.repeat(30)}`
    const segments = segmentMarkdownSource(source, 40)

    expect(segments.join('')).toBe(source)
    expect(segments.some((segment) => segment.startsWith('still code'))).toBe(false)
  })

  it('keeps blank lines inside raw HTML containers in the same segment', () => {
    const source = `${'前文'.repeat(30)}\n\n<div>\nfirst\n\nsecond\n</div>\n\n${'尾文'.repeat(30)}`
    const segments = segmentMarkdownSource(source, 40)

    expect(segments.join('')).toBe(source)
    expect(segments.some((segment) => segment.startsWith('second'))).toBe(false)
    expect(segments.find((segment) => segment.includes('<div>'))).toContain('second')
  })

  it.each([
    ['comment', '<!-- open\n\nstill comment\n-->'],
    ['raw tag', '<script>\nconst text = ""\n\nconsole.log(text)\n</script>'],
  ])('keeps blank lines inside an HTML %s block', (_label, block) => {
    const source = `${'前文'.repeat(30)}\n\n${block}\n\n${'尾文'.repeat(30)}`
    const segments = segmentMarkdownSource(source, 40)

    expect(segments.join('')).toBe(source)
    expect(segments.some((segment) => segment.startsWith('still comment'))).toBe(false)
    expect(segments.some((segment) => segment.startsWith('console.log'))).toBe(false)
  })

  it('does not interpret fence-looking lines inside raw HTML as Markdown fences', () => {
    const block = `<pre>\n\`\`\`text\n\nraw content\n\`\`\`\n</pre>`
    const source = `${'前文'.repeat(30)}\n\n${block}\n\n${'尾文'.repeat(30)}`
    const segments = segmentMarkdownSource(source, 40)

    expect(segments.join('')).toBe(source)
    expect(segments.some((segment) => segment.startsWith('raw content'))).toBe(false)
  })

  it.each([
    ['dollar', '$$\n\\begin{aligned}\na &= b\\\\\n\nc &= d\n\\end{aligned}\n$$'],
    ['bracket', '\\[\na = b\n\nc = d\n\\]'],
    ['environment', '\\begin{aligned}\na &= b\\\\\n\nc &= d\n\\end{aligned}'],
  ])('keeps blank lines inside %s formulas in one complete segment', (_label, block) => {
    const source = `${'前文'.repeat(30)}\n\n${block}\n\n${'尾文'.repeat(30)}`
    const segments = segmentMarkdownSource(source, 8)
    expect(segments.join('')).toBe(source)
    expect(segments.some((segment) => segment.includes(block))).toBe(true)
    expect(segments.at(-1)).toContain('尾文')
    expect(segments.at(-1)).not.toContain(block)
  })

  it('recovers segmentation after an unclosed HTML block exceeds its budget', () => {
    const source = `<div>\n${'x'.repeat(MARKDOWN_HTML_BLOCK_MAX_CHARS + 1)}\n\n${'尾文'.repeat(30)}`
    const segments = segmentMarkdownSource(source, 40)

    expect(segments.length).toBeGreaterThan(1)
    expect(segments.join('')).toBe(source)
  })
})