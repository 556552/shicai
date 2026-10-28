import { describe, expect, it } from 'vitest'
import { segmentMarkdownSource } from './markdownSegmentation'
import { segmentMarkdownSource as referenceSegments } from './__fixtures__/markdownSegmentationBaseline'

describe('Markdown 分片扫描复杂度', () => {
  it('连续空行只前瞻一次，不为每个空行重扫剩余段落', () => {
    const text = `${'x'.repeat(64 * 1024)}${'\n'.repeat(4000)}> continued`
    let scannedChars = 0
    const source = new Proxy(new String(text), {
      get(target, property) {
        if (property === 'indexOf') return (search: string, offset = 0) => {
          const found = text.indexOf(search, offset)
          scannedChars += Math.max(0, (found < 0 ? text.length : found + search.length) - offset)
          return found
        }
        const value: unknown = Reflect.get(target, property, target)
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
      },
    }) as unknown as string
    expect(segmentMarkdownSource(source).map(String)).toEqual(referenceSegments(text))
    expect(scannedChars).toBeLessThan(text.length * 4)
  })

  it('保持跨行引用、空标签、Unicode 空白与脚注的保护语义', () => {
    const markers = [
      '[name]: /target', '[name\ncontinued]: /target', '[^note]', '[^]: /target',
      '[]: /target', '[^]', '[unclosed', '[^unclosed', 'text [^note]',
      'text [name]: /target', '[a] [b]: /target', '[name] : /target',
      '[^]\n[name]: /target', '[^] [^note]', '[foo[^note]',
    ]
    const separators = ['\n', '\r\n', '\r', '\u2028', '\u2029']
    for (const marker of markers) for (const separator of separators) {
      const source = `opening\n\n${separator} \t\v\f\u00a0${marker}\n\nending`
      expect(segmentMarkdownSource(source, 4), source).toEqual(referenceSegments(source, 4))
    }
  })

  it('与原实现逐项比对分片位置，包括块延续和畸形引用', () => {
    const lines = ['', ' ', '\t', 'text', '# heading', '> quote', '- item', '1. item', '    code',
      '```', '~~~', '<div>', '</div>', '<!--', '-->', '<pre>', '</pre>', '|a|b|',
      '[name]: /target', '[^note]', '[unclosed', '[^', '[]:', '[^]: /target', '] :', ']:',
      '\u2028', '\u2029', '\v\f', '<![CDATA[', ']]>']
    let seed = 20261028
    const pick = (length: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % length
    }
    for (let sample = 0; sample < 500; sample += 1) {
      const source = Array.from({ length: 1 + pick(40) }, () => lines[pick(lines.length)]).join('\n')
      for (const target of [1, 8, 32, 256]) {
        expect(segmentMarkdownSource(source, target), source).toEqual(referenceSegments(source, target))
      }
    }
  })
})