import { describe, expect, it } from 'vitest'
import { highlightTextTone } from './highlightContrast'

describe('custom highlight contrast', () => {
  it('keeps pale highlights readable in dark mode and dark highlights readable in light mode', () => {
    expect(highlightTextTone('#f2dda6', 'rgb(28, 28, 30)')).toBe('dark')
    expect(highlightTextTone('#fff')).toBe('dark')
    expect(highlightTextTone('#000')).toBe('light')
    expect(highlightTextTone('#777')).toBe('dark')
    expect(highlightTextTone('#0000ff')).toBe('light')
    expect(highlightTextTone('#00ff00')).toBe('dark')
  })

  it('composites alpha against the actual reading surface before choosing text', () => {
    expect(highlightTextTone('#fff0', 'rgb(28, 28, 30)')).toBe('light')
    expect(highlightTextTone('#0000', 'rgb(255, 255, 255)')).toBe('dark')
    expect(highlightTextTone('#ffffff80', 'rgb(0, 0, 0)')).toBe('dark')
    expect(highlightTextTone('#00000080', 'rgb(28, 28, 30)')).toBe('light')
    expect(highlightTextTone('#abcd')).toBe(highlightTextTone('#aabbccdd'))
  })

  it('rejects malformed colors and expressions without expanding the saved color format', () => {
    for (const color of ['', '#12', '#12345', '#1234567', '#gggggg', 'red', 'var(--apple-highlight-color)', 'url(example)']) {
      expect(highlightTextTone(color)).toBeNull()
    }
  })
})