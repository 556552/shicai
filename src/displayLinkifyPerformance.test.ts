import { describe, expect, it } from 'vitest'
import { findDisplayLinks } from './displayLinkify'
import { findDisplayLinks as referenceLinks } from './__fixtures__/displayLinkifyBaseline'

// 用字符读取次数约束复杂度，避免把机器负载造成的时间波动当成回归。
function observedSource(text: string) {
  let inspectedChars = 0
  const source = new Proxy(new String(text), {
    get(target, property) {
      if (typeof property === 'string' && /^-?\d+$/.test(property)) inspectedChars += 1
      if (property === 'indexOf') return (search: string, offset = 0) => {
        const found = text.indexOf(search, offset)
        inspectedChars += Math.max(0, (found < 0 ? text.length : found + search.length) - offset)
        return found
      }
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
    },
  }) as unknown as string
  return { source, reads: () => inspectedChars }
}

describe('display link scanning remains linear', () => {
  it('does not rescan the remaining document for each invalid mailto prefix', () => {
    const text = 'mailto: '.repeat(2000)
    const observed = observedSource(text)
    expect(findDisplayLinks(observed.source)).toEqual(referenceLinks(text))
    expect(observed.reads()).toBeLessThan(text.length * 8)
  })

  it('counts bracket balance once while trimming long punctuation tails', () => {
    const text = `https://example.com/${')].'.repeat(200)}`
    const observed = observedSource(text)
    expect(findDisplayLinks(observed.source)).toEqual(referenceLinks(text))
    expect(observed.reads()).toBeLessThan(text.length * 10)
  })

  it('keeps mailto, overlapping email and balanced punctuation behavior', () => {
    const fixtures = [
      '', 'mailto:', 'mailto:@example.com', 'mailto:bad content next@example.com',
      'mailto:user@example.com', 'MAILTO:user+tag@example.com',
      'mailto:mailto:user@example.com', 'mailto:foo@bar@example.com',
      'a@mailto:user@example.com', 'mailto: a@example.com',
      `mailto:${'a'.repeat(5000)}@example.com`,
      `mailto:${'a'.repeat(5000)} next@example.com`,
      'https://example.com/a(b))', 'https://example.com/a[b]]',
      'https://example.com/a(b]c).', 'https://example.com/a[b)c].',
      'https://example.com/a(b[))]].', 'https://example.com/)))',
      'https://example.com/[[()]]', 'https://example.com/a(]x)',
      '<https://example.com/a(b))>', 'www.example.com/a[b]]',
      '$mailto:user@example.com$ $https://example.com/a(b)$',
    ]
    for (const source of fixtures) {
      expect(findDisplayLinks(source), source).toEqual(referenceLinks(source))
      expect(findDisplayLinks(source, { maxChars: 24, maxMatches: 1 }), source)
        .toEqual(referenceLinks(source, { maxChars: 24, maxMatches: 1 }))
    }
  })

  it('matches the original implementation across reproducible mixed text', () => {
    const fragments = ['mailto:', 'MAILTO:', 'www.', 'https://', 'http://', 'example.com',
      'user+tag', '@', '@@', ' ', '\n', '中', '$', '\\', '(', ')', '[', ']', '.', ';', '/', '?']
    let seed = 20261028
    const pick = (length: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % length
    }
    for (let sample = 0; sample < 500; sample += 1) {
      const source = Array.from({ length: 1 + pick(60) }, () => fragments[pick(fragments.length)]).join('')
      expect(findDisplayLinks(source), source).toEqual(referenceLinks(source))
    }
  })
})